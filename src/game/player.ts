import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { PARTS, slotsForType, type LegsStats, type SlotId } from '../config/parts';
import { partName, slotLabel, t } from '../i18n';
import { RobotRig } from '../robot/rig';
import { NO_ACTION, type RigAction } from '../robot/contract';
import { ANIM_CLIPS, type AnimClip } from '../robot/anim/clips';
import { PLAYER_LOOK } from '../config/looks';
import { GameRigFx } from './rigFx';
import { resolveCircle } from '../core/collision';
import { clamp, damp, yawOf } from '../core/utils';
import type { Input } from '../core/input';
import type { PartPickup } from './pickups';
import type { Game } from './game';
import { newUid, type Combatant } from './combat';
import type { Wreck } from './wreck';
import { createLocoState, groundBlocks, stepLocomotion, terrainRideHeight, type LocoResult, type LocoState } from './locomotion';
import {
  WEAPON_BEHAVIORS, applyShield, effectiveWeapon, newArmRuntime, shieldMoveMul,
  type ArmRuntime, type ArmSlot, type HeldItems, type Loadout, type WeaponCtx, type WeaponOwner,
} from './weapons';

export type { ArmSlot, Loadout } from './weapons';
export { effectiveWeapon } from './weapons';

/** Where a part being installed comes from. */
export type PartSource =
  | { kind: 'ground'; pickup: PartPickup }
  | { kind: 'wreck'; wreck: Wreck; slot: SlotId };
export type WreckSource = Extract<PartSource, { kind: 'wreck' }>;

export type Action =
  | { kind: 'install'; slot: SlotId; source: PartSource; partId: string; t: number; total: number }
  /** Phase 4: an arm picks up a held item (scrap plate) from the ground. Short, immobile. */
  | { kind: 'grab'; slot: ArmSlot; pickup: PartPickup; partId: string; t: number; total: number }
  /** Pull a part off a wreck and lay it on the ground (no install). `slot` = the wreck's slot. */
  | { kind: 'detach'; slot: SlotId; source: WreckSource; partId: string; t: number; total: number };

/**
 * Menus. `install.options` are the player's slots; when `allowDetach` is true there is one more
 * numbered option after them: "detach to the ground" (wreck parts only).
 * `wreck.options` are the wreck's slots holding intact parts.
 */
export type Menu =
  | { kind: 'install'; source: PartSource; partId: string; options: SlotId[]; allowDetach: boolean }
  /** Phase 4: instant ejection. Options are installed parts or held items; selecting one ejects it NOW. */
  | { kind: 'remove'; options: RemoveOption[] }
  | { kind: 'wreck'; wreck: Wreck; options: SlotId[] }
  /** Phase 4: pick which arm grabs a held item (scrap plate). */
  | { kind: 'grab'; pickup: PartPickup; partId: string; options: ArmSlot[] };

/** Phase 4: an entry of the eject menu. 'held' = drop what the arm holds (the arm stays). */
export type RemoveOption = { kind: 'part'; slot: SlotId } | { kind: 'held'; slot: ArmSlot };

/** What [E] would interact with right now (also drives the HUD prompt). */
export type InteractTarget =
  | { kind: 'part'; pickup: PartPickup }
  | { kind: 'wreck'; wreck: Wreck };

export const ALL_SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs'];

/** Player's upkeep for one part (Phase 5: x BALANCE.battery.playerUpkeepMul). */
export function partUpkeep(id: string): number {
  return PARTS[id].upkeep * BALANCE.battery.playerUpkeepMul;
}

/** Player's total upkeep for a loadout (frame + parts), per second. */
export function loadoutUpkeep(loadout: Loadout): number {
  let u = BALANCE.battery.baseUpkeep * BALANCE.battery.playerUpkeepMul;
  for (const id of Object.values(loadout)) if (id) u += partUpkeep(id);
  return u;
}

export function legsOf(loadout: Loadout): LegsStats {
  return PARTS[loadout.legs ?? 'legs_biped'].legs!;
}

const ARM_BUTTON: Record<ArmSlot, number> = { armL: 0, armR: 2 };

export class Player implements WeaponOwner, Combatant {
  readonly uid = newUid();
  readonly isPlayer = true;
  faction = 'player';
  readonly height = 2.4;
  readonly rig: RobotRig;
  readonly pos: THREE.Vector3;
  readonly radius = BALANCE.player.radius;
  private knock = new THREE.Vector3();
  battery: number = BALANCE.battery.start;
  durability: number = BALANCE.durability.start;
  steel: number = BALANCE.steel.start;
  loadout: Loadout = { armL: 'basic_arm', armR: 'basic_arm', extra: null, legs: 'legs_biped' };
  /** Phase 4: items held in each hand (scrap plate). The arm part stays installed underneath. */
  held: HeldItems = { armL: null, armR: null };
  arms: Record<ArmSlot, ArmRuntime> = { armL: newArmRuntime(), armR: newArmRuntime() };
  loco: LocoState;
  lastLoco: LocoResult | null = null;
  action: Action | null = null;
  menu: Menu | null = null;
  alive = true;
  deathReason = '';
  /** Smoothed actual consumption (upkeep + movement + attacks), per second. */
  drainRate = 0;
  aimYaw = Math.PI;
  private spentThisStep = 0;
  private iFrames = 0;
  private repairCd = 0;
  private deadT = 0;
  private sparkT = 0;
  private ride = 0;
  /** Phase 6: direction of the last damaging hit (armour strips from that side first). */
  private lastHitDir = new THREE.Vector3();
  /** Phase 6: short cosmetic poses (wreck salvage glance, repair weld): kind + remaining time. */
  private posePulse: { kind: 'salvage' | 'repair'; t: number; total: number; lookYaw: number | null } | null = null;
  private readonly rigAction: RigAction = { kind: 'none', progress: 0, lookYaw: null, newPartId: null };
  /** Phase 6 debug: clip currently force-played on the rig. */
  private clipPlaying: AnimClip | null = null;
  private appliedForce: number | null = null;

  constructor(private game: Game, x: number, z: number) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.loco = createLocoState(this.pos);
    this.rig = new RobotRig({ bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0, look: PLAYER_LOOK });
    this.rig.fx = new GameRigFx(game, () => 1);
    for (const s of ALL_SLOTS) this.rig.setPart(s, this.loadout[s]);
    this.rig.root.position.copy(this.pos);
    game.world.add(this.rig.root);
  }

  get upkeep() {
    let u = loadoutUpkeep(this.loadout);
    for (const id of Object.values(this.held)) if (id) u += partUpkeep(id);
    return u;
  }
  /** Weapon an arm currently fights with (held item overrides the arm part). */
  weaponOf(slot: ArmSlot) { return effectiveWeapon(this.loadout, slot, this.held); }
  get isLocked() { return this.action !== null; }
  get legs() { return legsOf(this.loadout); }
  get airborne() { return this.loco.airborne; }

  hp01() { return Math.max(0, this.durability / BALANCE.durability.max); }
  battery01() { return Math.max(0, this.battery / BALANCE.battery.max); }
  /** Rough strength for NPC decisions: durability x sustained DPS of both arms. */
  combatPower() {
    let dps = 0;
    for (const s of ['armL', 'armR'] as ArmSlot[]) {
      const w = this.weaponOf(s);
      if (w.kind === 'shield') continue;
      dps += w.kind === 'laser' ? w.damage * 1.5 : w.damage / Math.max(0.1, w.cooldown);
    }
    return Math.max(1, this.durability) * dps;
  }

  hitTest(p: THREE.Vector3, r: number) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const rr = this.radius + r;
    const lift = this.loco.airborne;
    return dx * dx + dz * dz < rr * rr && p.y >= lift && p.y <= 2.4 + lift;
  }

  addBattery(n: number) {
    this.battery = Math.min(BALANCE.battery.max, this.battery + n);
    this.game.hud.toast(t('toast.battery', { n: Math.round(n) }), 'battery');
    this.game.audio.play('pickup', 0.08);
  }

  addSteel(n: number) {
    this.steel += n;
    this.game.hud.toast(t('toast.steel', { n }), 'steel');
    this.game.audio.play('pickup', 0.08);
  }

  /** Weapon energy (WeaponOwner): Phase 5 x BALANCE.battery.playerAttackMul. */
  spend(n: number) {
    this.drain(n * BALANCE.battery.playerAttackMul);
  }

  /** Raw battery drain (upkeep, movement, abilities). */
  drain(n: number) {
    this.battery -= n;
    this.spentThisStep += n;
  }

  /** @param dir direction the hit travels (attacker -> player). */
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, _source?: Combatant | null) {
    if (!this.alive || this.iFrames > 0) return;
    if (this.game.debug.invincible) amount = 0;
    if (_source) this.game.emitNoise(this.pos, 'combat', _source);
    const through = applyShield(this.game, this, this.loadout, this.arms, dir, amount, this.held);
    const blockedMost = through < amount * 0.5;
    this.durability -= through;
    if (through > 0) this.lastHitDir.copy(dir);
    this.iFrames = BALANCE.player.hurtIFrames;
    if (!blockedMost) this.rig.flash = 1;
    // Installing/removing robots are bolted down: no knockback, but still take damage.
    if (!this.action) this.knock.addScaledVector(dir, knockback * (blockedMost ? 0.4 : 1));
    if (through > 0.5) {
      this.game.camera.addShake(0.1 + through * 0.01);
      this.game.hud.hurt();
    }
  }

  update(dt: number, input: Input) {
    if (!this.alive) {
      this.updateDead(dt);
      return;
    }
    this.iFrames -= dt;
    this.repairCd -= dt;
    this.spentThisStep = 0;

    this.handleInteraction(input);

    // --- aim (independent of movement) ---
    const aim = this.game.aimPoint;
    const ax = aim.x - this.pos.x, az = aim.z - this.pos.z;
    if (ax * ax + az * az > 0.04) this.aimYaw = yawOf(ax, az);

    // --- movement (screen-relative: camera never rotates, so W = world -Z) ---
    const mv = new THREE.Vector3(
      (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0), 0,
      (input.down('KeyS') ? 1 : 0) - (input.down('KeyW') ? 1 : 0),
    );
    if (mv.lengthSq() > 0) mv.normalize();
    if (this.action) mv.set(0, 0, 0);
    const legs = this.legs;
    const loco = stepLocomotion(legs, this.loco, this.pos, {
      move: mv,
      ability: input.wasPressed('ShiftLeft') || input.wasPressed('ShiftRight'),
      locked: !!this.action,
      speedMul: shieldMoveMul(this.loadout, this.arms, this.held),
      aimYaw: this.aimYaw,
    }, {
      terrain: this.game.terrain,
      radius: this.radius,
      effects: this.game.effects,
      spend: (n) => this.drain(n),
      moveDrainMul: BALANCE.battery.playerMoveMul,
      onRam: (dir) => this.ramContact(dir),
    }, dt);
    this.lastLoco = loco;
    if (loco.iFrames > 0) this.iFrames = Math.max(this.iFrames, loco.iFrames);
    if (loco.abilityStarted) this.game.audio.play(legs.ability.kind === 'ram' ? 'crush' : legs.ability.kind === 'dash' ? 'shot' : 'boost');

    // knockback (separate from chassis velocity)
    if (this.knock.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.exp(-9 * dt));
      if (this.loco.airborne <= 0) resolveCircle(this.pos, this.radius, this.game.obstacles, groundBlocks(legs));
    }

    // Phase 6: legs heading policy (backpedal / strafe twist limit) lives in the rig (anim/bodyPose.ts).
    const legYaw = loco.heading;

    // --- arms ---
    for (const slot of ['armL', 'armR'] as ArmSlot[]) this.updateArm(slot, dt, input);

    // --- repair ---
    if (input.wasPressed('KeyR')) this.tryRepair();

    // --- battery drain (frame-rate independent: everything scaled by dt) ---
    this.drain(this.upkeep * dt);
    if (this.game.debug.infiniteBattery) this.battery = BALANCE.battery.max;

    // --- Phase 5: automatic battery absorption from nearby wrecks ---
    this.absorbWrecks(dt);
    this.drainRate = damp(this.drainRate, this.spentThisStep / dt, 1.2, dt);

    // --- install / remove progress ---
    this.updateAction(dt);

    // --- visuals ---
    this.rig.root.position.copy(this.pos);
    this.ride = damp(this.ride, terrainRideHeight(legs, this.pos, this.radius, this.game.obstacles), 12, dt);
    this.rig.action = this.updateRigAction(dt);
    if (this.game.debug.forceArmorStage !== this.appliedForce) {
      this.appliedForce = this.game.debug.forceArmorStage;
      this.rig.armor.forceStage(this.appliedForce);
    }
    this.rig.setDamage(this.hp01(), this.lastHitDir);
    if (!this.stepDebugClip(dt)) {
      this.rig.update(dt, {
        speed: loco.speed, speed01: clamp(loco.speed01, 0, 1.5), moveYaw: legYaw, aimYaw: this.aimYaw,
        airborne: Math.max(this.loco.airborne, this.ride), ability: loco.abilityActive, instantLegs: loco.instantHeading,
      });
    }
    this.rig.setCoreLevel(this.battery / BALANCE.battery.max);
    // blink during dash i-frames
    this.rig.root.visible = !(legs.ability.kind === 'dash' && loco.abilityActive && Math.floor(this.loco.abilityT * 40) % 2 === 0);

    // --- death ---
    if (this.battery <= 0) this.die('power');
    else if (this.durability <= 0) this.die('frame');
  }

  /** Tracked ram: shove and lightly damage robots in front. */
  private ramContact(dir: THREE.Vector3) {
    for (const e of this.game.enemies) {
      if (!e.alive) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.radius + e.radius + 0.4) continue;
      if ((dx * dir.x + dz * dir.z) / Math.max(0.01, d) < 0.3) continue;
      if (e.ramImmune > 0) continue;
      e.ramImmune = 0.5;
      e.takeDamage(8, new THREE.Vector3(dx, 0, dz).normalize(), 9, this);
      this.game.effects.sparks(e.pos.clone().setY(1), 10, 0xffc060, 7);
      this.game.audio.play('heavyHit');
      this.game.camera.addShake(0.15);
    }
  }

  private tryRepair() {
    const S = BALANCE.steel;
    if (this.repairCd > 0) return;
    if (this.durability >= BALANCE.durability.max) { this.game.hud.toast(t('toast.repairFull')); return; }
    if (this.steel < S.repairCost) { this.game.hud.toast(t('toast.repairNeed', { n: S.repairCost }), 'warn'); return; }
    this.steel -= S.repairCost;
    this.durability = Math.min(BALANCE.durability.max, this.durability + S.repairAmount);
    this.repairCd = S.repairCooldown;
    if (!this.action) this.posePulse = { kind: 'repair', t: 0, total: 0.6, lookYaw: null };
    this.game.effects.sparks(this.pos.clone().setY(1.4), 14, 0xc0d0e0, 4);
    this.game.hud.toast(t('toast.repaired', { n: S.repairAmount }), 'steel');
  }

  private weaponCtx(slot: ArmSlot, dt: number, trigger: boolean): WeaponCtx {
    return { game: this.game, owner: this, slot, w: this.weaponOf(slot), arm: this.arms[slot], dt, trigger };
  }

  /** The arm slot currently being worked on (install / grab), if any. Detaching keeps both arms free. */
  private get busySlot(): SlotId | null {
    return this.action && this.action.kind !== 'detach' ? this.action.slot : null;
  }

  private updateArm(slot: ArmSlot, dt: number, input: Input) {
    const busy = this.busySlot === slot;
    const ctx = this.weaponCtx(slot, dt, !busy && input.mouseDown(ARM_BUTTON[slot]));
    const behavior = WEAPON_BEHAVIORS[ctx.w.kind];
    if (busy) {
      // Phase 6: the arm being worked on is posed by the graft / grab animation (rig.action).
      behavior.stop?.(ctx);
      ctx.arm.active = false;
      return;
    }
    this.rig.setArmAngle(slot, behavior.update(ctx), ctx.arm.sinceStrike);
  }

  /** Stops a weapon's continuous effects (before its part is replaced). */
  private stopArm(slot: ArmSlot) {
    const ctx = this.weaponCtx(slot, 0, false);
    WEAPON_BEHAVIORS[ctx.w.kind].stop?.(ctx);
  }

  // ------------------------------------------------------------------ interaction
  /** Nearest thing [E] interacts with: a ground part or a wreck with loot (closest wins). */
  interactTarget(): InteractTarget | null {
    if (!this.alive) return null;
    const pick = this.game.pickups.nearestPart(this.pos, BALANCE.player.interactRadius);
    const wreck = this.game.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius, (w) => w.scrap > 0 || w.intactSlots().length > 0);
    if (pick && wreck) {
      const dp = pick.group.position.distanceToSquared(this.pos);
      const dw = wreck.pos.distanceToSquared(this.pos);
      return dp <= dw ? { kind: 'part', pickup: pick } : { kind: 'wreck', wreck };
    }
    if (pick) return { kind: 'part', pickup: pick };
    if (wreck) return { kind: 'wreck', wreck };
    return null;
  }

  private menuAnchor(m: Menu): THREE.Vector3 | null {
    if (m.kind === 'wreck') return m.wreck.pos;
    if (m.kind === 'install') return m.source.kind === 'ground' ? m.source.pickup.group.position : m.source.wreck.pos;
    if (m.kind === 'grab') return m.pickup.group.position;
    return null;
  }

  private handleInteraction(input: Input) {
    const hud = this.game.hud;
    // ESC: cancel action first, then close menu.
    if (input.wasPressed('Escape')) {
      if (this.menu) { this.menu = null; return; }
      if (this.action) { this.cancelAction(); return; }
    }
    // Phase 4: the eject menu works even mid-install (emergency ejection of another slot).
    if (this.action) {
      if (input.wasPressed('KeyX')) this.toggleEjectMenu();
      const n = input.digitPressed();
      if (n && this.menu?.kind === 'remove' && n <= this.menu.options.length) {
        this.eject(this.menu.options[n - 1]);
        this.menu = null;
      }
      return;
    }

    // Auto-close menus whose object is out of reach (or a wreck that got emptied meanwhile).
    if (this.menu) {
      const a = this.menuAnchor(this.menu);
      if (a && Math.hypot(a.x - this.pos.x, a.z - this.pos.z) > BALANCE.wreck.interactRadius + 1.2) this.menu = null;
      else if (this.menu.kind === 'wreck') {
        const w = this.menu.wreck;
        const opts = w.intactSlots();
        if (opts.length === 0) this.menu = null;
        else if (opts.length !== this.menu.options.length) this.menu = { kind: 'wreck', wreck: w, options: opts };
      }
    }

    if (input.wasPressed('KeyE')) {
      if (this.menu) { this.menu = null; return; }
      if (this.loco.airborne > 0) return;
      const target = this.interactTarget();
      if (target?.kind === 'part' && target.pickup.def.held) {
        const p = target.pickup;
        this.menu = { kind: 'grab', pickup: p, partId: p.partId, options: ['armL', 'armR'] };
      } else if (target?.kind === 'part') {
        const p = target.pickup;
        this.menu = { kind: 'install', source: { kind: 'ground', pickup: p }, partId: p.partId, options: slotsForType(p.def.slotType), allowDetach: false };
      } else if (target?.kind === 'wreck') {
        this.openWreck(target.wreck);
      }
      return;
    }
    if (input.wasPressed('KeyX')) {
      this.toggleEjectMenu();
      return;
    }

    const n = input.digitPressed();
    const m = this.menu;
    if (!n || !m) return;
    if (m.kind === 'wreck') {
      if (n > m.options.length) return;
      const wslot = m.options[n - 1];
      const wp = m.wreck.parts[wslot];
      if (!wp || !wp.intact) { this.menu = null; hud.toast(t('toast.partGone'), 'warn'); return; }
      if (wp.reservedBy && wp.reservedBy !== this && wp.reservedBy.alive) { hud.toast(t('toast.partTaken'), 'warn'); return; }
      this.menu = {
        kind: 'install', source: { kind: 'wreck', wreck: m.wreck, slot: wslot }, partId: wp.partId,
        options: slotsForType(PARTS[wp.partId].slotType), allowDetach: true,
      };
      return;
    }
    if (m.kind === 'grab') {
      if (n > m.options.length) return;
      this.startGrab(m.pickup, m.options[n - 1]);
      this.menu = null;
      return;
    }
    if (m.kind === 'install') {
      if (n <= m.options.length) this.startInstall(m.source, m.partId, m.options[n - 1]);
      else if (m.allowDetach && n === m.options.length + 1 && m.source.kind === 'wreck') this.startDetach(m.source, m.partId);
      else return;
      this.menu = null;
      return;
    }
    if (n <= m.options.length) {
      this.eject(m.options[n - 1]);
      this.menu = null;
    }
  }

  /** Eject menu: installed removable parts (legs: swap only) + held items. The slot being worked on is excluded. */
  private ejectOptions(): RemoveOption[] {
    const busy = this.busySlot;
    const opts: RemoveOption[] = [];
    for (const s of ['armL', 'armR'] as ArmSlot[]) if (this.held[s] && s !== busy) opts.push({ kind: 'held', slot: s });
    for (const s of ALL_SLOTS) {
      if (s === busy || this.loadout[s] === null || !PARTS[this.loadout[s]!].removable) continue;
      opts.push({ kind: 'part', slot: s });
    }
    return opts;
  }

  private toggleEjectMenu() {
    if (this.menu?.kind === 'remove') { this.menu = null; return; }
    const options = this.ejectOptions();
    if (options.length === 0) { this.game.hud.toast(t('toast.nothingToRemove'), 'warn'); return; }
    this.menu = { kind: 'remove', options };
  }

  /** Launch direction for an ejected part: out of the arm's side (back for extra), plus a little forward. */
  private ejectVelocity(slot: SlotId): THREE.Vector3 {
    const side = slot === 'armL' ? 1 : slot === 'armR' ? -1 : 0;
    const yaw = this.aimYaw + (side === 0 ? Math.PI : side * Math.PI * 0.42) + (Math.random() - 0.5) * 0.3;
    const speed = side === 0 ? 4.5 : 6;
    return new THREE.Vector3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
  }

  /**
   * Phase 4 emergency ejection: the part (or held item) blows off INSTANTLY. Its ability and
   * upkeep are gone this step; the robot can move and fight with the rest right away. The part
   * flies out, lands and stays in the world as a normal pickup (re-installing takes the usual time).
   */
  eject(opt: RemoveOption) {
    const g = this.game;
    const slot = opt.slot;
    if (this.busySlot === slot) return;
    const from = new THREE.Vector3();
    if (slot === 'legs') return; // legs: swap only
    if (slot === 'extra') from.copy(this.pos).setY(1.6);
    else this.rig.socketWorld(slot, from);
    if (opt.kind === 'held') {
      const id = this.held[opt.slot];
      if (!id) return;
      this.dropHeld(opt.slot, true);
    } else {
      const id = this.loadout[slot];
      if (!id || !PARTS[id].removable) return;
      if (slot === 'armL' || slot === 'armR') {
        this.stopArm(slot);
        if (this.held[slot]) this.dropHeld(slot, true); // the hand lets go of the plate too
      }
      this.loadout[slot] = null;
      this.rig.setPart(slot, null);
      if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.15);
      g.pickups.addPart(id, from, true, this.ejectVelocity(slot), Math.max(0.6, from.y));
      g.hud.toast(t('toast.ejected', { part: partName(id), slot: slotLabel(slot) }));
    }
    // bolt-cutter burst at the socket
    g.effects.sparks(from, 18, 0xffc060, 8);
    g.effects.sparks(from, 6, 0xffffff, 10);
    g.effects.flash(from, 0xfff0c0, 0.5, 0.06);
    g.effects.debris(from, 3, 0x55585e, 5);
    g.audio.play('eject');
    g.camera.addShake(0.08);
  }

  /** Drops what an arm holds (the arm part stays). `launch` throws it off like an ejection. */
  private dropHeld(slot: ArmSlot, launch: boolean) {
    const id = this.held[slot];
    if (!id) return;
    this.stopArm(slot);
    this.held[slot] = null;
    this.rig.setHeld(slot, null);
    this.arms[slot] = newArmRuntime(0.1);
    const from = new THREE.Vector3();
    this.rig.socketWorld(slot, from);
    this.game.pickups.addPart(id, from, true, launch ? this.ejectVelocity(slot).multiplyScalar(0.6) : undefined, Math.max(0.5, from.y - 0.4));
    this.game.hud.toast(t('toast.droppedHeld', { part: partName(id) }));
  }

  private startGrab(pickup: PartPickup, slot: ArmSlot) {
    if (!this.game.pickups.reservePart(pickup, this)) { this.game.hud.toast(t('toast.partGone'), 'warn'); return; }
    this.action = { kind: 'grab', slot, pickup, partId: pickup.partId, t: 0, total: PARTS[pickup.partId].installTime };
    this.loco.vel.set(0, 0, 0);
  }

  /**
   * [E] on a wreck: battery and scrap are collected instantly (battery only up to max; the rest
   * stays in the wreck), then the part list opens if salvageable parts remain.
   */
  private openWreck(w: Wreck) {
    const g = this.game;
    let got = false;
    // Phase 5: battery is absorbed automatically by standing near the wreck (absorbWrecks).
    if (w.scrap > 0) {
      const n = w.takeScrap();
      this.steel += n;
      g.hud.toast(t('toast.wreckScrap', { n }), 'steel');
      got = true;
    }
    if (got) {
      this.posePulse = { kind: 'salvage', t: 0, total: 0.55, lookYaw: yawOf(w.pos.x - this.pos.x, w.pos.z - this.pos.z) };
      g.effects.ringPulse(w.pos, 0x40e0ff, 1.6);
      g.effects.sparks(w.pos.clone().setY(0.6), 8, 0x9ff0ff, 4);
      g.audio.play('pickup', 0.05);
    }
    const options = w.intactSlots();
    if (options.length) this.menu = { kind: 'wreck', wreck: w, options };
    else if (!got) g.hud.toast(t('toast.wreckEmpty'));
  }

  // ------------------------------------------------------------------ Phase 5 auto absorb
  private absorbAcc = 0;
  private absorbIdle = 0;
  private absorbSfxT = 0;
  private absorbNotified = new WeakSet<Wreck>();
  private readonly _core = new THREE.Vector3();
  private readonly _src = new THREE.Vector3();

  /** Player's own core (energy stream target). */
  private coreWorld(out: THREE.Vector3) {
    return out.set(this.pos.x, 1.35 + this.loco.airborne, this.pos.z);
  }

  /**
   * Phase 5: standing within BALANCE.wreck.absorbRadius of a wreck (its feet or its fallen core)
   * drains its battery into ours at absorbRate/s, up to our max; the rest stays in the wreck.
   * Atomic per step through Wreck.takeBattery, so NPCs and the player never collect the same unit.
   * Empty wrecks explain why once (dead battery / another robot took it / we are full).
   */
  private absorbWrecks(dt: number) {
    const g = this.game;
    const R = BALANCE.wreck.absorbRadius;
    const inRange = (w: Wreck) => {
      if (Math.hypot(w.pos.x - this.pos.x, w.pos.z - this.pos.z) <= R) return true;
      w.corePoint(this._src);
      return Math.hypot(this._src.x - this.pos.x, this._src.z - this.pos.z) <= R;
    };
    let w: Wreck | null = null;
    if (this.loco.airborne <= 0) w = g.wrecks.nearest(this.pos, R + 1.5, (x) => x.battery >= 0.5 && inRange(x));
    if (w) {
      const room = BALANCE.battery.max - this.battery;
      if (room >= 0.5) {
        const n = w.takeBattery(Math.min(room, BALANCE.wreck.absorbRate * dt), this);
        this.battery += n;
        this.absorbAcc += n;
        this.absorbIdle = 0;
        if (Math.random() < 0.7) g.effects.energyMote(w.corePoint(this._src), this.coreWorld(this._core));
        this.absorbSfxT -= dt;
        if (this.absorbSfxT <= 0) { this.absorbSfxT = 0.13; g.audio.play('absorb', 0.1); }
        this.rig.flash = Math.max(this.rig.flash, 0.15);
      } else if (!this.absorbNotified.has(w)) {
        this.absorbNotified.add(w);
        g.hud.toast(t('toast.absorbFull', { n: Math.round(w.battery) }), 'battery');
      }
    } else {
      this.absorbIdle += dt;
      // explain empty wrecks once when the player walks up to them
      const empty = g.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius, (x) => x.battery < 0.5);
      if (empty && !this.absorbNotified.has(empty)) {
        this.absorbNotified.add(empty);
        if (empty.lastBatteryTaker === 'npc') g.hud.toast(t('toast.absorbTaken'));
        else if (empty.lastBatteryTaker !== 'player') g.hud.toast(t('toast.absorbEmpty'));
      }
    }
    if (this.absorbAcc > 0 && (this.absorbIdle > 0.25 || !w)) {
      g.hud.toast(t('toast.absorbed', { n: Math.round(this.absorbAcc) }), 'battery');
      g.hud.batteryGain(this.absorbAcc);
      g.effects.ringPulse(this.pos, 0x40e0ff, 1.4, 0.35);
      this.absorbAcc = 0;
    }
  }

  private claimSource(src: PartSource): boolean {
    if (src.kind === 'ground') return this.game.pickups.reservePart(src.pickup, this);
    if (!src.wreck.reservePart(src.slot, this)) {
      this.game.hud.toast(t('toast.partTaken'), 'warn');
      return false;
    }
    return true;
  }

  private releaseSource(src: PartSource) {
    if (src.kind === 'ground') this.game.pickups.releasePart(src.pickup, this);
    else src.wreck.releasePart(src.slot, this);
  }

  /** Removes the part from its source. Returns false if it vanished meanwhile. */
  private consumeSource(src: PartSource): boolean {
    if (src.kind === 'ground') return this.game.pickups.takePart(src.pickup, this);
    return src.wreck.takePart(src.slot, this) !== null;
  }

  private startInstall(source: PartSource, partId: string, slot: SlotId) {
    if (!this.claimSource(source)) return;
    this.action = { kind: 'install', slot, source, partId, t: 0, total: PARTS[partId].installTime };
    this.loco.vel.set(0, 0, 0);
    this.game.hud.toast(t('toast.installing', { part: partName(partId), slot: slotLabel(slot) }));
  }

  private startDetach(source: WreckSource, partId: string) {
    if (!this.claimSource(source)) return;
    this.action = { kind: 'detach', slot: source.slot, source, partId, t: 0, total: Math.max(0.6, PARTS[partId].removeTime) };
    this.loco.vel.set(0, 0, 0);
    this.game.hud.toast(t('toast.detaching', { part: partName(partId) }));
  }

  /** Cancelling never loses or duplicates parts: nothing changes until completion. */
  cancelAction(silent = false) {
    if (!this.action) return;
    if (this.action.kind === 'grab') this.game.pickups.releasePart(this.action.pickup, this);
    else this.releaseSource(this.action.source);
    this.action = null;
    if (!silent) this.game.hud.toast(t('toast.cancelled'));
  }

  private updateAction(dt: number) {
    const act = this.action;
    if (!act) return;
    act.t += dt;
    // sparks at the socket being worked on
    this.sparkT -= dt;
    if (this.sparkT <= 0) {
      this.sparkT = 0.08;
      const p = new THREE.Vector3();
      if (act.kind === 'detach') p.copy(act.source.wreck.pos).setY(0.5 + Math.random() * 0.3);
      else if (act.slot === 'legs') p.copy(this.pos).setY(0.4 + Math.random() * 0.4);
      else this.rig.socketWorld(act.slot, p);
      this.game.effects.sparks(p, 2, act.kind === 'grab' ? 0xc0b090 : 0x80f0ff, 3);
    }
    if (act.t < act.total) return;

    const g = this.game;
    const fx = (pos: THREE.Vector3) => {
      g.effects.sparks(pos, 16, 0xa0f0ff, 6);
      g.effects.ringPulse(this.pos, 0x80f0ff, 2, 0.4);
      g.audio.play('install');
    };

    if (act.kind === 'grab') {
      this.action = null;
      if (!this.game.pickups.takePart(act.pickup, this)) { g.hud.toast(t('toast.partGone'), 'warn'); return; }
      this.stopArm(act.slot);
      if (this.held[act.slot]) this.dropHeld(act.slot, false); // never lose the plate already in that hand
      this.held[act.slot] = act.partId;
      this.rig.setHeld(act.slot, act.partId);
      this.arms[act.slot] = newArmRuntime(0.1);
      g.hud.toast(t('toast.grabbed', { part: partName(act.partId), slot: slotLabel(act.slot) }), 'good');
      g.audio.play('grab');
      return;
    }

    if (act.kind === 'detach') {
      this.action = null;
      if (!this.consumeSource(act.source)) { g.hud.toast(t('toast.partGone'), 'warn'); return; }
      const w = act.source.wreck;
      const away = new THREE.Vector3(this.pos.x - w.pos.x, 0, this.pos.z - w.pos.z);
      if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
      away.normalize();
      g.pickups.addPart(act.partId, w.pos.clone().addScaledVector(away, 1.3));
      g.hud.toast(t('toast.detached', { part: partName(act.partId) }), 'good');
      fx(w.pos.clone().setY(0.6));
      return;
    }

    const slot = act.slot;
    const old = this.loadout[slot];
    const dropPos = () => {
      const side = slot === 'armL' ? 1 : slot === 'armR' ? -1 : 0;
      const yaw = this.aimYaw + side * Math.PI / 2 + (side === 0 ? Math.PI : 0);
      return new THREE.Vector3(this.pos.x + Math.sin(yaw) * 1.4, 0, this.pos.z + Math.cos(yaw) * 1.4);
    };
    if (slot === 'armL' || slot === 'armR') this.stopArm(slot);

    if (!this.consumeSource(act.source)) { this.action = null; g.hud.toast(t('toast.partGone'), 'warn'); return; }
    const newId = act.partId;
    // the old arm can't keep holding a plate while it is swapped out
    if ((slot === 'armL' || slot === 'armR') && this.held[slot]) this.dropHeld(slot, false);
    if (old && PARTS[old].droppable) g.pickups.addPart(old, dropPos());
    this.loadout[slot] = newId;
    g.hud.toast(t('toast.installed', { part: partName(newId), slot: slotLabel(slot) }), 'good');
    if (slot === 'legs') {
      // fresh chassis state; keep heading
      this.loco = createLocoState(this.pos, this.loco.heading);
    }
    this.rig.setPart(slot, this.loadout[slot]);
    if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.2);
    const p = new THREE.Vector3();
    if (slot === 'legs') p.copy(this.pos).setY(0.5);
    else this.rig.socketWorld(slot, p);
    fx(p);
    this.action = null;
  }

  /** Phase 6: what the rig should show this step (install / grab / detach progress, short salvage / repair poses). */
  private updateRigAction(dt: number): RigAction {
    const a = this.rigAction;
    const act = this.action;
    a.newPartId = null;
    a.lookYaw = null;
    a.slot = undefined;
    if (act) {
      this.posePulse = null;
      a.progress = clamp(act.t / Math.max(0.01, act.total), 0, 1);
      a.slot = act.slot;
      if (act.kind === 'install') {
        a.kind = act.slot === 'legs' ? 'graftLegs' : act.slot === 'extra' ? 'graftExtra' : 'graftArm';
        a.newPartId = act.partId;
        const src = act.source.kind === 'ground' ? act.source.pickup.group.position : act.source.wreck.pos;
        a.lookYaw = yawOf(src.x - this.pos.x, src.z - this.pos.z);
      } else if (act.kind === 'grab') {
        a.kind = 'grab';
        const src = act.pickup.group.position;
        a.lookYaw = yawOf(src.x - this.pos.x, src.z - this.pos.z);
      } else {
        a.kind = 'detach';
        a.lookYaw = yawOf(act.source.wreck.pos.x - this.pos.x, act.source.wreck.pos.z - this.pos.z);
      }
      return a;
    }
    const p = this.posePulse;
    if (p) {
      p.t += dt;
      if (p.t >= p.total) this.posePulse = null;
      else {
        a.kind = p.kind;
        a.progress = p.t / p.total;
        a.lookYaw = p.lookYaw;
        return a;
      }
    }
    return NO_ACTION;
  }

  /**
   * Phase 6 debug: force-plays game.debug.clip on the rig (in place). Returns true while a clip
   * drives the rig. When the clip stops, the rig is rebuilt from the real loadout.
   */
  private stepDebugClip(dt: number): boolean {
    const req = this.game.debug.clip;
    const clip = req ? ANIM_CLIPS.find((c) => c.id === req.id) ?? null : null;
    if (clip !== this.clipPlaying) {
      if (this.clipPlaying) {
        this.clipPlaying.reset?.(this.rig);
        this.rig.action = NO_ACTION;
        this.rig.armor.forceStage(this.game.debug.forceArmorStage);
        for (const s of ALL_SLOTS) this.rig.setPart(s, this.loadout[s]);
        for (const s of ['armL', 'armR'] as ArmSlot[]) this.rig.setHeld(s, this.held[s]);
      }
      this.clipPlaying = clip;
      clip?.setup?.(this.rig);
    }
    if (!clip || !req) return false;
    req.t += dt;
    const t = clip.loop ? req.t % clip.duration : Math.min(req.t, clip.duration);
    clip.step(this.rig, t, dt);
    return true;
  }

  /**
   * Phase 6 debug: installs `partId` (or the slot default when null) instantly. The replaced part is
   * discarded (debug only, no pickup -> no duplication). Cancels any action first.
   */
  debugEquip(slot: SlotId, partId: string | null) {
    if (this.action) this.cancelAction(true);
    this.menu = null;
    if (slot === 'armL' || slot === 'armR') {
      this.stopArm(slot);
      if (this.held[slot]) { this.held[slot] = null; this.rig.setHeld(slot, null); }
    }
    if (slot === 'legs' && !partId) partId = 'legs_biped';
    this.loadout[slot] = partId;
    if (slot === 'legs') this.loco = createLocoState(this.pos, this.loco.heading);
    this.rig.setPart(slot, partId);
    if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.1);
  }

  // ------------------------------------------------------------------ death
  private die(reason: 'power' | 'frame') {
    if (!this.alive) return;
    if (this.action) this.cancelAction(true);
    for (const s of ['armL', 'armR'] as ArmSlot[]) this.stopArm(s);
    this.menu = null;
    this.alive = false;
    this.deathReason = t(`death.${reason}`);
    this.battery = Math.max(0, this.battery);
    this.durability = Math.max(0, this.durability);
    this.loco.airborne = 0;
    this.rig.clearAction();
    this.rig.limp = true;
    const c = this.pos.clone().setY(1.2);
    this.game.effects.sparks(c, 30, reason === 'power' ? 0x40e0ff : 0xffd060, 8);
    this.game.effects.debris(c, 8, 0xc8cdd3, 5);
    this.game.camera.addShake(0.3);
  }

  private updateDead(dt: number) {
    this.deadT += dt;
    const k = Math.min(1, this.deadT / 0.6);
    this.rig.root.visible = true;
    this.rig.setCoreLevel(0);
    this.rig.update(0, { speed: 0, speed01: 0, moveYaw: this.loco.heading, aimYaw: this.aimYaw });
    this.rig.upper.rotation.x = k * 1.2;
    this.rig.upper.position.y -= k * 0.5;
  }

  dispose() {
    for (const s of ['armL', 'armR'] as ArmSlot[]) this.stopArm(s);
    this.rig.dispose();
  }
}
