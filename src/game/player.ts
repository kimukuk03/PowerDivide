import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { PARTS, slotsForType, type LegsStats, type SlotId } from '../config/parts';
import { partName, slotLabel, t } from '../i18n';
import { RobotRig } from '../robot/rig';
import { resolveCircle } from '../core/collision';
import { angleDiff, clamp, damp, yawOf } from '../core/utils';
import type { Input } from '../core/input';
import type { PartPickup } from './pickups';
import type { Game } from './game';
import { newUid, type Combatant } from './combat';
import type { Wreck } from './wreck';
import { createLocoState, groundBlocks, stepLocomotion, terrainRideHeight, type LocoResult, type LocoState } from './locomotion';
import {
  WEAPON_BEHAVIORS, applyShield, effectiveWeapon, newArmRuntime, shieldMoveMul,
  type ArmRuntime, type ArmSlot, type Loadout, type WeaponCtx, type WeaponOwner,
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
  | { kind: 'remove'; slot: SlotId; t: number; total: number }
  /** Pull a part off a wreck and lay it on the ground (no install). `slot` = the wreck's slot. */
  | { kind: 'detach'; slot: SlotId; source: WreckSource; partId: string; t: number; total: number };

/**
 * Menus. `install.options` are the player's slots; when `allowDetach` is true there is one more
 * numbered option after them: "detach to the ground" (wreck parts only).
 * `wreck.options` are the wreck's slots holding intact parts.
 */
export type Menu =
  | { kind: 'install'; source: PartSource; partId: string; options: SlotId[]; allowDetach: boolean }
  | { kind: 'remove'; options: SlotId[] }
  | { kind: 'wreck'; wreck: Wreck; options: SlotId[] };

/** What [E] would interact with right now (also drives the HUD prompt). */
export type InteractTarget =
  | { kind: 'part'; pickup: PartPickup }
  | { kind: 'wreck'; wreck: Wreck };

export const ALL_SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs'];

export function loadoutUpkeep(loadout: Loadout): number {
  let u = BALANCE.battery.baseUpkeep;
  for (const id of Object.values(loadout)) if (id) u += PARTS[id].upkeep;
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

  constructor(private game: Game, x: number, z: number) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.loco = createLocoState(this.pos);
    this.rig = new RobotRig({ bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 });
    for (const s of ALL_SLOTS) this.rig.setPart(s, this.loadout[s]);
    this.rig.root.position.copy(this.pos);
    game.world.add(this.rig.root);
  }

  get upkeep() { return loadoutUpkeep(this.loadout); }
  get isLocked() { return this.action !== null; }
  get legs() { return legsOf(this.loadout); }
  get airborne() { return this.loco.airborne; }

  hp01() { return Math.max(0, this.durability / BALANCE.durability.max); }
  battery01() { return Math.max(0, this.battery / BALANCE.battery.max); }
  /** Rough strength for NPC decisions: durability x sustained DPS of both arms. */
  combatPower() {
    let dps = 0;
    for (const s of ['armL', 'armR'] as ArmSlot[]) {
      const w = effectiveWeapon(this.loadout, s);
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

  spend(n: number) {
    this.battery -= n;
    this.spentThisStep += n;
  }

  /** @param dir direction the hit travels (attacker -> player). */
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, _source?: Combatant | null) {
    if (!this.alive || this.iFrames > 0) return;
    const through = applyShield(this.game, this, this.loadout, this.arms, dir, amount);
    const blockedMost = through < amount * 0.5;
    this.durability -= through;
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
      speedMul: shieldMoveMul(this.loadout, this.arms),
      aimYaw: this.aimYaw,
    }, {
      terrain: this.game.terrain,
      radius: this.radius,
      effects: this.game.effects,
      spend: (n) => this.spend(n),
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

    // Walking backwards (biped): keep legs facing the aim and walk in reverse visually.
    let legYaw = loco.heading;
    if (legs.kind === 'biped' && loco.moving && Math.abs(angleDiff(this.aimYaw, legYaw)) > Math.PI * 0.6) legYaw += Math.PI;

    // --- arms ---
    for (const slot of ['armL', 'armR'] as ArmSlot[]) this.updateArm(slot, dt, input);

    // --- repair ---
    if (input.wasPressed('KeyR')) this.tryRepair();

    // --- battery drain (frame-rate independent: everything scaled by dt) ---
    this.spend(this.upkeep * dt);
    this.drainRate = damp(this.drainRate, this.spentThisStep / dt, 1.2, dt);

    // --- install / remove progress ---
    this.updateAction(dt);

    // --- visuals ---
    this.rig.root.position.copy(this.pos);
    this.rig.crouch = damp(this.rig.crouch, this.action ? 1 : 0, 10, dt);
    this.ride = damp(this.ride, terrainRideHeight(legs, this.pos, this.radius, this.game.obstacles), 12, dt);
    this.rig.update(dt, {
      speed: loco.speed, speed01: clamp(loco.speed01, 0, 1.5), moveYaw: legYaw, aimYaw: this.aimYaw,
      airborne: Math.max(this.loco.airborne, this.ride), ability: loco.abilityActive, instantLegs: loco.instantHeading,
    });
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
    this.game.effects.sparks(this.pos.clone().setY(1.4), 14, 0xc0d0e0, 4);
    this.game.hud.toast(t('toast.repaired', { n: S.repairAmount }), 'steel');
  }

  private weaponCtx(slot: ArmSlot, dt: number, trigger: boolean): WeaponCtx {
    return { game: this.game, owner: this, slot, w: effectiveWeapon(this.loadout, slot), arm: this.arms[slot], dt, trigger };
  }

  /** The arm slot currently being worked on (install / remove), if any. Detaching keeps both arms free. */
  private get busySlot(): SlotId | null {
    return this.action && this.action.kind !== 'detach' ? this.action.slot : null;
  }

  private updateArm(slot: ArmSlot, dt: number, input: Input) {
    const busy = this.busySlot === slot;
    const ctx = this.weaponCtx(slot, dt, !busy && input.mouseDown(ARM_BUTTON[slot]));
    const behavior = WEAPON_BEHAVIORS[ctx.w.kind];
    if (busy) {
      behavior.stop?.(ctx);
      ctx.arm.active = false;
      // the arm being worked on hangs limp and twitches
      this.rig.setArmAngle(slot, -0.1 + Math.sin(performance.now() * 0.03) * 0.05);
      return;
    }
    this.rig.setArmAngle(slot, behavior.update(ctx));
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
    const wreck = this.game.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius, (w) => w.hasLoot());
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
    return null;
  }

  private handleInteraction(input: Input) {
    const hud = this.game.hud;
    // ESC: cancel action first, then close menu.
    if (input.wasPressed('Escape')) {
      if (this.action) { this.cancelAction(); return; }
      if (this.menu) { this.menu = null; return; }
    }
    if (this.action) return;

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
      if (target?.kind === 'part') {
        const p = target.pickup;
        this.menu = { kind: 'install', source: { kind: 'ground', pickup: p }, partId: p.partId, options: slotsForType(p.def.slotType), allowDetach: false };
      } else if (target?.kind === 'wreck') {
        this.openWreck(target.wreck);
      }
      return;
    }
    if (input.wasPressed('KeyX')) {
      if (this.menu?.kind === 'remove') { this.menu = null; return; }
      // Legs can only be swapped, never removed on their own.
      const options = ALL_SLOTS.filter((s) => this.loadout[s] !== null && PARTS[this.loadout[s]!].removable);
      if (options.length === 0) { hud.toast(t('toast.nothingToRemove'), 'warn'); return; }
      this.menu = { kind: 'remove', options };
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
    if (m.kind === 'install') {
      if (n <= m.options.length) this.startInstall(m.source, m.partId, m.options[n - 1]);
      else if (m.allowDetach && n === m.options.length + 1 && m.source.kind === 'wreck') this.startDetach(m.source, m.partId);
      else return;
      this.menu = null;
      return;
    }
    if (n <= m.options.length) {
      this.startRemove(m.options[n - 1]);
      this.menu = null;
    }
  }

  /**
   * [E] on a wreck: battery and scrap are collected instantly (battery only up to max; the rest
   * stays in the wreck), then the part list opens if salvageable parts remain.
   */
  private openWreck(w: Wreck) {
    const g = this.game;
    let got = false;
    if (w.battery > 0) {
      const room = BALANCE.battery.max - this.battery;
      if (room < 0.5) g.hud.toast(t('toast.batteryFull'), 'warn');
      else {
        const n = w.takeBattery(room);
        this.battery = Math.min(BALANCE.battery.max, this.battery + n);
        g.hud.toast(t('toast.wreckBattery', { n: Math.round(n) }), 'battery');
        got = true;
      }
    }
    if (w.scrap > 0) {
      const n = w.takeScrap();
      this.steel += n;
      g.hud.toast(t('toast.wreckScrap', { n }), 'steel');
      got = true;
    }
    if (got) {
      g.effects.ringPulse(w.pos, 0x40e0ff, 1.6);
      g.effects.sparks(w.pos.clone().setY(0.6), 8, 0x9ff0ff, 4);
      g.audio.play('pickup', 0.05);
    }
    const options = w.intactSlots();
    if (options.length) this.menu = { kind: 'wreck', wreck: w, options };
    else if (!got) g.hud.toast(t('toast.wreckEmpty'));
  }

  private claimSource(src: PartSource): boolean {
    if (src.kind === 'ground') {
      if (!this.game.pickups.parts.includes(src.pickup) || src.pickup.reserved) return false;
      src.pickup.reserved = true;
      return true;
    }
    if (!src.wreck.reservePart(src.slot, this)) {
      this.game.hud.toast(t('toast.partTaken'), 'warn');
      return false;
    }
    return true;
  }

  private releaseSource(src: PartSource) {
    if (src.kind === 'ground') src.pickup.reserved = false;
    else src.wreck.releasePart(src.slot, this);
  }

  /** Removes the part from its source. Returns false if it vanished meanwhile. */
  private consumeSource(src: PartSource): boolean {
    if (src.kind === 'ground') {
      if (!this.game.pickups.parts.includes(src.pickup)) return false;
      this.game.pickups.removePart(src.pickup);
      return true;
    }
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

  private startRemove(slot: SlotId) {
    const id = this.loadout[slot];
    if (!id || !PARTS[id].removable) return;
    this.action = { kind: 'remove', slot, t: 0, total: PARTS[id].removeTime };
    this.loco.vel.set(0, 0, 0);
  }

  /** Cancelling never loses or duplicates parts: nothing changes until completion. */
  cancelAction(silent = false) {
    if (!this.action) return;
    if (this.action.kind !== 'remove') this.releaseSource(this.action.source);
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
      this.game.effects.sparks(p, 2, act.kind === 'remove' ? 0xffa040 : 0x80f0ff, 3);
    }
    if (act.t < act.total) return;

    const g = this.game;
    const fx = (pos: THREE.Vector3) => {
      g.effects.sparks(pos, 16, 0xa0f0ff, 6);
      g.effects.ringPulse(this.pos, 0x80f0ff, 2, 0.4);
      g.audio.play('install');
    };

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

    if (act.kind === 'install') {
      if (!this.consumeSource(act.source)) { this.action = null; g.hud.toast(t('toast.partGone'), 'warn'); return; }
      const newId = act.partId;
      if (old && PARTS[old].droppable) g.pickups.addPart(old, dropPos());
      this.loadout[slot] = newId;
      g.hud.toast(t('toast.installed', { part: partName(newId), slot: slotLabel(slot) }), 'good');
      if (slot === 'legs') {
        // fresh chassis state; keep heading
        this.loco = createLocoState(this.pos, this.loco.heading);
      }
    } else {
      if (old) g.pickups.addPart(old, dropPos());
      this.loadout[slot] = null;
      g.hud.toast(t('toast.removed', { part: old ? partName(old) : '', slot: slotLabel(slot) }));
    }
    this.rig.setPart(slot, this.loadout[slot]);
    if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.2);
    const p = new THREE.Vector3();
    if (slot === 'legs') p.copy(this.pos).setY(0.5);
    else this.rig.socketWorld(slot, p);
    fx(p);
    this.action = null;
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
