import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { DAMAGE } from '../config/damage';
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
import { newUid, type Combatant, type HitInfo } from './combat';
import { BackSystem, type BackOwner } from './back';
import { resolveArmorHit } from './hitResolve';
import type { PartSkin } from '../robot/contract';
import type { Wreck } from './wreck';
import type { GroundPlate } from './armorPickups';
import { moduleSide, type PlateInfo } from '../robot/armorDamage';
/** Phase 7 chain salvage tuning. */
const PLATE_CHAIN = BALANCE.player.plateChain;
import { createLocoState, groundBlocks, stepLocomotion, terrainRideHeight, type LocoResult, type LocoState } from './locomotion';
import {
  WEAPON_BEHAVIORS, applyShield, effectiveWeapon, heatTick, newArmRuntime, shieldMoveMul,
  type ArmRuntime, type ArmSlot, type HeldItems, type Loadout, type WeaponCtx, type WeaponOwner,
} from './weapons';
const _smoke = new THREE.Vector3();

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
  | { kind: 'wreck'; wreck: Wreck }
  /** Phase 6.2: an armour plate lying on the ground. */
  | { kind: 'plate'; plate: GroundPlate };

export const ALL_SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs', 'core'];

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

/** Phase 6.1: battery capacity / cooling of a loadout's core. */
export function coreOf(loadout: Loadout) {
  return PARTS[loadout.core ?? 'core_junk'].core!;
}

/** Phase 6.1: mass of a loadout's parts (armour / frame added by the owner). */
export function partsMass(loadout: Loadout): number {
  let m = 0;
  for (const id of Object.values(loadout)) if (id) m += PARTS[id].weight ?? 0;
  return m;
}

const ARM_BUTTON: Record<ArmSlot, number> = { armL: 0, armR: 2 };

export class Player implements WeaponOwner, Combatant, BackOwner {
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
  /** Phase 6.1 start: one arm missing, junk core, biped, no back part, mostly bare frame. */
  loadout: Loadout = { armL: 'basic_arm', armR: null, extra: null, legs: 'legs_biped', core: 'core_junk' };
  readonly back: BackSystem;
  /** Phase 6.1 overdrive: active this step / core heat 0..1 / forced cooldown. */
  overdrive = false;
  odHeat = 0;
  odLock = false;
  /** Phase 6.1 hold-[E] wreck repair in progress. */
  repairing: Wreck | null = null;
  private eHeld = -1;
  private repairT = 0;
  private lungeT = 0;
  private stunT = 0;
  /** Phase 4: items held in each hand (scrap plate). The arm part stays installed underneath. */
  held: HeldItems = { armL: null, armR: null };
  arms: Record<ArmSlot, ArmRuntime> = { armL: newArmRuntime(), armR: newArmRuntime() };
  /** Phase 7: seconds since either arm last struck / fired (civilians panic when the player attacks nearby). */
  sinceAttack() { return Math.min(this.arms.armL.sinceStrike, this.arms.armR.sinceStrike); }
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
  private clipSkins: Partial<Record<SlotId, PartSkin>> = {};

  constructor(private game: Game, x: number, z: number) {
    this.pos = new THREE.Vector3(x, 0, z);
    this.loco = createLocoState(this.pos);
    this.rig = new RobotRig({ bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0, look: PLAYER_LOOK });
    this.rig.fx = new GameRigFx(game, () => 1);
    for (const s of ALL_SLOTS) this.rig.setPart(s, this.loadout[s]);
    // Phase 6.1: real armour plates; the player starts as a mostly bare frame
    this.rig.armor.armorBudget = BALANCE.durability.max * (DAMAGE.armorToFrame[this.rig.look.tier] ?? 1);
    this.rig.armor.enablePlates();
    this.rig.armor.setCoverage(BALANCE.player.startArmor);
    this.back = new BackSystem(game, this);
    this.back.setPart(this.loadout.extra);
    this.battery = Math.min(this.battery, this.batteryMax);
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
  /** Phase 6.1: overdrive core heat 0..1. */
  coreHeat01() { return this.odHeat; }
  /** Phase 6.1: battery max = the installed core's capacity. */
  get batteryMax() { return coreOf(this.loadout).capacity; }
  battery01() { return Math.max(0, this.battery / this.batteryMax); }
  get vel() { return this.loco.vel; }
  get bodyYaw() { return this.aimYaw; }
  get heatMul() { return this.overdrive ? BALANCE.overdrive.heatMul : 1; }
  mass() { return BALANCE.mass.frame + partsMass(this.loadout) + this.rig.armor.weight(); }
  armor01() { const f = this.rig.armor.fullArmor(); return f > 0 ? this.rig.armor.armor() / f : 0; }
  coolMul() { return coreOf(this.loadout).cooling; }
  spendBack(n: number) { this.drain(n * BALANCE.battery.playerAttackMul); }

  /** Turret / back-shield target: the closest robot that is fighting the player (never neutral ones). */
  backTarget(range: number): Combatant | null {
    let best: Combatant | null = null;
    let bd = range;
    for (const e of this.game.enemies) {
      if (!e.alive || !e.threatTo(this)) continue;
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  /** Moves the player with collision (harpoon drag). */
  displace(dx: number, dz: number) {
    if (this.action) return;
    this.pos.x += dx;
    this.pos.z += dz;
    resolveCircle(this.pos, this.radius, this.game.obstacles, groundBlocks(this.legs, this.overdrive));
  }

  /** Melee step into the strike (bipeds lunge naturally, heavy chassis barely). */
  lunge(speed: number) {
    if (this.action) return;
    const k = this.legs.kind === 'biped' ? 1.5 : this.legs.kind === 'tracked' ? 0.4 : 0.8;
    this.knock.x += Math.sin(this.aimYaw) * speed * k;
    this.knock.z += Math.cos(this.aimYaw) * speed * k;
    this.lungeT = 0.18;
  }

  onOverheat(slot: ArmSlot) {
    const m = new THREE.Vector3();
    this.rig.muzzleWorld(slot, m);
    this.game.effects.smoke(m, 6, 0.22, 0xa8a49a, 1.2, 0.6);
    this.game.audio.play('overheat', 0.3);
    this.game.hud.toast(t('toast.overheat', { slot: slotLabel(slot) }), 'warn');
  }

  recoil(dir: THREE.Vector3, speed: number) {
    if (this.action) return;
    this.knock.addScaledVector(dir, -speed * this.legs.knockbackMul);
  }

  stun(t: number) { this.stunT = Math.max(this.stunT, t * 0.5); }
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
    this.battery = Math.min(this.batteryMax, this.battery + n);
    this.game.hud.toast(t('toast.battery', { n: Math.round(n) }), 'battery');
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
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, _source?: Combatant | null, hit?: HitInfo) {
    if (!this.alive) return;
    // Phase 6.1: short i-frames only after BIG hits (rapid fire must still land)
    const big = amount >= 6;
    if (big && this.iFrames > 0) return;
    // hovering chassis float over ground shockwaves
    if (hit?.shock && this.loco.airborne >= 0.25) return;
    if (this.game.debug.invincible) amount = 0;
    if (_source) this.game.emitNoise(this.pos, 'combat', _source);
    this.back.noteHit(dir);
    let through = applyShield(this.game, this, this.loadout, this.arms, dir, amount, this.held);
    const bf = this.back.blockFactor(dir);
    if (bf < 1 && through > 0) {
      through *= bf;
      const p = this.pos.clone().addScaledVector(dir, -this.radius).setY(1.3);
      this.game.effects.sparks(p, 6, 0x80ffe0, 5);
      this.game.audio.play('block', 0.06);
    }
    const blockedMost = through < amount * 0.5;
    if (through > 0) this.lastHitDir.copy(dir);
    const frame = resolveArmorHit(this.game, this.rig, this.pos, this.height, this.radius, through, dir, hit, 1);
    this.durability -= frame;
    if (big) this.iFrames = BALANCE.player.hurtIFrames;
    if (!blockedMost && frame > 0.3) this.rig.flash = 1;
    else if (!blockedMost) this.rig.flash = Math.max(this.rig.flash, 0.35);
    // Installing/removing robots are bolted down: no knockback, but still take damage.
    if (!this.action) this.knock.addScaledVector(dir, knockback * (blockedMost ? 0.4 : 1) * this.legs.knockbackMul);
    if (through > 0.5) {
      this.game.camera.addShake(0.06 + through * 0.008);
      if (frame > 0.5) this.game.hud.hurt();
    }
  }

  update(dt: number, input: Input) {
    if (!this.alive) {
      this.updateDead(dt);
      return;
    }
    this.iFrames -= dt;
    this.lungeT -= dt;
    this.stunT -= dt;
    this.spentThisStep = 0;

    this.handleInteraction(input, dt);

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
    if (this.action || this.stunT > 0) mv.set(0, 0, 0);
    // moving cancels a wreck repair
    if (this.repairing && mv.lengthSq() > 0) this.stopRepair();
    if (this.repairing) mv.set(0, 0, 0);
    const legs = this.legs;
    this.updateOverdrive(dt, input);
    const loco = stepLocomotion(legs, this.loco, this.pos, {
      move: mv,
      overdrive: this.overdrive,
      locked: !!this.action,
      speedMul: shieldMoveMul(this.loadout, this.arms, this.held),
      aimYaw: this.aimYaw,
      mass: this.mass(),
    }, {
      terrain: this.game.terrain,
      radius: this.radius,
      effects: this.game.effects,
      spend: (n) => this.drain(n),
      moveDrainMul: BALANCE.battery.playerMoveMul,
      onPush: (dir, speed, od) => this.trackPush(dir, speed, od),
    }, dt);
    this.lastLoco = loco;
    if (loco.iFrames > 0) this.iFrames = Math.max(this.iFrames, loco.iFrames);

    // knockback (separate from chassis velocity)
    if (this.knock.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.exp(-9 * dt));
      resolveCircle(this.pos, this.radius, this.game.obstacles, groundBlocks(legs, this.overdrive));
    }

    // Phase 6: legs heading policy (backpedal / strafe twist limit) lives in the rig (anim/bodyPose.ts).
    const legYaw = loco.heading;

    // --- arms ---
    for (const slot of ['armL', 'armR'] as ArmSlot[]) this.updateArm(slot, dt, input);

    // --- Phase 6.1 back attachment ([Q] harpoon) ---
    if (input.wasPressed('KeyQ') && !this.action) {
      if (this.back.kind === 'harpoon') {
        if (!this.back.fireHarpoon(this.game.aimPoint) && this.back.hState === 'idle') this.game.hud.toast(t('toast.harpoonCd'), 'warn');
      }
    }
    this.back.working = !!this.repairing || this.platesIncoming > 0 || (!!this.action && this.action.kind === 'install');
    this.back.update(dt, this.overdrive);
    this.updateRepair(dt);

    // --- battery drain (frame-rate independent: everything scaled by dt) ---
    this.drain(this.upkeep * dt);
    if (this.game.debug.infiniteBattery) this.battery = this.batteryMax;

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
        airborne: legs.kind === 'thruster' ? this.loco.airborne + this.ride : Math.max(this.loco.airborne, this.ride), ability: this.overdrive, instantLegs: loco.instantHeading,
      });
    }
    this.rig.overdrive = damp(this.rig.overdrive, this.overdrive ? 1 : 0, 10, dt);
    this.rig.setCoreLevel(this.battery01());

    // --- death ---
    if (this.battery <= 0) this.die('power');
    else if (this.durability <= 0) this.die('frame');
  }

  /**
   * Phase 6.1 tracked "moving fortress": light robots in front are shoved aside and lightly damaged
   * (per-target cooldown, never repeated every frame). Heavy robots / bosses only stop the tracks.
   */
  private trackPush(dir: THREE.Vector3, speed: number, od: boolean) {
    const push = this.legs.push;
    if (!push || speed < 1.2) return;
    const mul = od ? this.legs.overdrive.pushMul ?? 1 : 1;
    const myMass = this.mass();
    for (const e of this.game.enemies) {
      if (!e.alive || e.ramImmune > 0) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.radius + e.radius + 0.35) continue;
      if ((dx * dir.x + dz * dir.z) / Math.max(0.01, d) < 0.35) continue;
      e.ramImmune = push.cooldown;
      const ratio = e.mass() / myMass;
      if (ratio > 1.3) continue; // too heavy: the tracks just stall against it
      const k = (1 - Math.min(1, ratio) * 0.5) * mul;
      e.takeDamage(push.damage * mul * (speed / Math.max(1, this.legs.maxSpeed)), new THREE.Vector3(dx, 0, dz).normalize(), push.force * k, this, { kind: 'ram' });
      this.game.effects.sparks(e.pos.clone().setY(0.8 * e.def.scale), 8, 0xffc060, 6);
      this.game.audio.play('crush', 0.1);
      this.game.camera.addShake(od ? 0.14 : 0.07);
    }
  }

  /**
   * Phase 6.1 OVERDRIVE (hold Shift): faster legs / attacks / work for heavy battery drain and core
   * heat. Ends at full core heat (forced cooldown) or low battery. No invulnerability.
   */
  private updateOverdrive(dt: number, input: Input) {
    const OD = BALANCE.overdrive;
    const want = input.down('ShiftLeft') || input.down('ShiftRight');
    const cool = this.coolMul();
    if (this.odLock && this.odHeat <= OD.restartBelow) this.odLock = false;
    const can = !this.action && !this.repairing && !this.odLock && this.battery01() > OD.minBattery01;
    const on = want && can;
    if (on && !this.overdrive) { this.game.audio.play('odStart', 0.2); this.game.tutorial?.note('overdrive'); }
    if (!on && this.overdrive) this.game.audio.play('odEnd', 0.2, 0.7);
    this.overdrive = on;
    if (on) {
      this.drain((OD.drainFlat + this.upkeep * OD.upkeepMul) * dt);
      this.odHeat += dt / (OD.maxTime * cool);
      if (this.odHeat >= 1) {
        this.odHeat = 1;
        this.odLock = true;
        this.overdrive = false;
        this.game.audio.play('overheat', 0.3);
        this.game.effects.smoke(this.pos.clone().setY(1.8), 8, 0.3, 0xb0aca4, 1.4, 0.8);
        this.game.hud.toast(t('toast.odOverheat'), 'warn');
      }
    } else {
      this.odHeat = Math.max(0, this.odHeat - OD.coolRate * cool * dt);
      if (want && this.battery01() <= OD.minBattery01 && input.wasPressed('ShiftLeft')) this.game.hud.toast(t('toast.odLowPower'), 'warn');
    }
  }

  /** Install / repair speed x (overdrive + maintenance arms). */
  private get workMul() {
    return this.overdrive ? BALANCE.overdrive.workMul : 1;
  }

  private weaponCtx(slot: ArmSlot, dt: number, trigger: boolean): WeaponCtx {
    let w = this.weaponOf(slot);
    if (this.overdrive) {
      // Phase 6.1: overdrive drives the joints faster (bipeds swing melee even faster)
      const rate = w.kind === 'melee' ? this.legs.overdrive.meleeRateMul ?? BALANCE.overdrive.attackRateMul : BALANCE.overdrive.attackRateMul;
      w = { ...w, cooldown: w.cooldown / rate, windup: w.windup / rate };
    }
    return { game: this.game, owner: this, slot, w, arm: this.arms[slot], dt, trigger };
  }

  /** The arm slot currently being worked on (install / grab), if any. Detaching keeps both arms free. */
  private get busySlot(): SlotId | null {
    return this.action && this.action.kind !== 'detach' ? this.action.slot : null;
  }

  private updateArm(slot: ArmSlot, dt: number, input: Input) {
    const busy = this.busySlot === slot;
    const ctx = this.weaponCtx(slot, dt, !busy && this.stunT <= 0 && input.mouseDown(ARM_BUTTON[slot]));
    const behavior = WEAPON_BEHAVIORS[ctx.w.kind];
    heatTick(ctx.arm, ctx.w, dt, this.coolMul());
    this.rig.setHeat(slot, ctx.w.heat ? { heat: ctx.arm.heat, overheated: ctx.arm.lock > 0 } : null);
    // Phase 8: an overheated barrel keeps smoking until it can fire again
    if (ctx.arm.lock > 0 && Math.random() < dt * 7) {
      this.rig.muzzleWorld(slot, _smoke);
      this.game.effects.smoke(_smoke, 1, 0.12, 0x9a948a, 0.9, 0.45);
    }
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
    const wreck = this.game.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius, (w) => w.scrap > 0 || w.intactSlots().length > 0 || w.plateCount() > 0);
    // Phase 6.2: plates use a shorter reach than wrecks, so standing at a wreck still targets the wreck
    const plate = this.game.plates.nearest(this.pos, BALANCE.player.plateRadius);
    // (tap = salvage panel / take plate, hold = repair / chain plate salvage)
    // Phase 7: closest wins, biased toward where the mouse points (plate lying next to a wreck:
    // point at the one you mean — no extra key). The HUD marker shows the chosen target.
    const aim = this.game.aimPoint;
    let best: InteractTarget | null = null, bd = Infinity;
    const consider = (tg: InteractTarget, x: number, z: number) => {
      const d = (x - this.pos.x) ** 2 + (z - this.pos.z) ** 2;
      const da = Math.min((x - aim.x) ** 2 + (z - aim.z) ** 2, 9);
      const score = d * 0.55 + da * 0.45;
      if (score < bd) { bd = score; best = tg; }
    };
    if (pick) consider({ kind: 'part', pickup: pick }, pick.group.position.x, pick.group.position.z);
    if (wreck) consider({ kind: 'wreck', wreck }, wreck.pos.x, wreck.pos.z);
    if (plate) consider({ kind: 'plate', plate }, plate.pos.x, plate.pos.z);
    return best;
  }

  private menuAnchor(m: Menu): THREE.Vector3 | null {
    if (m.kind === 'wreck') return m.wreck.pos;
    if (m.kind === 'install') return m.source.kind === 'ground' ? m.source.pickup.group.position : m.source.wreck.pos;
    if (m.kind === 'grab') return m.pickup.group.position;
    return null;
  }

  private handleInteraction(input: Input, dt: number) {
    // Phase 6.1 [E]: TAP (< holdTime) = interact / salvage panel, HOLD = weld repair from a wreck.
    if (this.plateConfirm && (this.plateConfirm.t -= dt) <= 0) this.plateConfirm = null;
    if (input.wasPressed('KeyE')) this.eHeld = 0;
    let tapE = false;
    if (this.eHeld >= 0) {
      if (input.down('KeyE')) {
        this.eHeld += dt;
        if (!this.repairing && !this.chain && this.eHeld >= BALANCE.repair.holdTime && !this.action) {
          this.eHeld = 99; // consumed by the hold
          // Phase 7: the hold depends on the target — plate = chain salvage, wreck = weld repair
          const tg = this.interactTarget();
          if (tg?.kind === 'plate') this.startChain(tg.plate);
          else this.startRepair();
        }
        else if (this.chain) this.stepChain(dt);
      } else {
        tapE = this.eHeld < BALANCE.repair.holdTime;
        this.eHeld = -1;
        if (this.repairing) this.stopRepair();
        if (this.chain) this.stopChain();
      }
    }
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
        if (opts.length === 0 && w.plateCount() === 0) this.menu = null;
        else if (opts.length !== this.menu.options.length) this.menu = { kind: 'wreck', wreck: w, options: opts };
      }
    }

    if (tapE) {
      if (this.menu) { this.menu = null; return; }
      const target = this.interactTarget();
      if (target?.kind === 'part' && target.pickup.def.held) {
        const p = target.pickup;
        this.menu = { kind: 'grab', pickup: p, partId: p.partId, options: ['armL', 'armR'] };
      } else if (target?.kind === 'part') {
        const p = target.pickup;
        this.menu = { kind: 'install', source: { kind: 'ground', pickup: p }, partId: p.partId, options: slotsForType(p.def.slotType), allowDetach: false };
      } else if (target?.kind === 'wreck') {
        this.openWreck(target.wreck);
      } else if (target?.kind === 'plate') {
        this.takeGroundPlate(target.plate);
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
      if (n === m.options.length + 1 && m.wreck.plateCount() > 0) { this.salvageWreckPlate(m.wreck); return; }
      if (n > m.options.length) return;
      const wslot = m.options[n - 1];
      this.pickWreckPart(m.wreck, wslot);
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

  /** Salvage panel pick (number key or click): opens the slot choice for that wreck part. */
  pickWreckPart(w: Wreck, wslot: SlotId) {
    const hud = this.game.hud;
    const wp = w.parts[wslot];
    if (!wp || !wp.intact) { this.menu = null; hud.toast(t('toast.partGone'), 'warn'); return; }
    if (wp.reservedBy && wp.reservedBy !== this && wp.reservedBy.alive) { hud.toast(t('toast.partTaken'), 'warn'); return; }
    const def = PARTS[wp.partId];
    this.menu = {
      kind: 'install', source: { kind: 'wreck', wreck: w, slot: wslot }, partId: wp.partId,
      options: slotsForType(def.slotType), allowDetach: def.slotType !== 'core',
    };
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
    if (slot === 'legs' || slot === 'core') return; // legs / core: swap only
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
      const skin = this.rig.partSkin(slot);
      this.loadout[slot] = null;
      this.rig.setPart(slot, null);
      if (slot === 'extra') this.back.setPart(null);
      if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.15);
      g.pickups.addPart(id, from, true, this.ejectVelocity(slot), Math.max(0.6, from.y), skin);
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
    this.action = { kind: 'grab', slot, pickup, partId: pickup.partId, t: 0, total: PARTS[pickup.partId].installTime * this.back.installMul };
    this.game.audio.play('servo', 0.1); // Phase 10A: joints unlock for the graft
    this.loco.vel.set(0, 0, 0);
  }

  /**
   * Phase 6.1 tap [E] on a wreck: opens the salvage panel (parts it still wears, with thumbnails and
   * a comparison against what is installed). Battery flows in automatically; armour / frame repair
   * is HOLD [E].
   */
  private openWreck(w: Wreck) {
    const g = this.game;
    const options = w.intactSlots();
    this.posePulse = { kind: 'salvage', t: 0, total: 0.55, lookYaw: yawOf(w.pos.x - this.pos.x, w.pos.z - this.pos.z) };
    if (options.length) { this.menu = { kind: 'wreck', wreck: w, options }; g.tutorial?.note('inspect'); }
    else if (w.scrap > 0) g.hud.toast(t('toast.holdToRepair', { n: w.scrap }));
    else g.hud.toast(t('toast.wreckEmpty'));
  }

  // ------------------------------------------------------------------ Phase 6.1 hold-E wreck repair
  /** Wreck in reach with repair scrap. */
  private repairWreck(): Wreck | null {
    return this.game.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius, (w) => w.scrap > 0);
  }

  private needsRepair() {
    return this.durability < BALANCE.durability.max - 0.5 || this.rig.armor.canWeld();
  }

  private startRepair() {
    const g = this.game;
    const w = this.repairWreck();
    if (!w) {
      if (this.game.wrecks.nearest(this.pos, BALANCE.wreck.interactRadius)) g.hud.toast(t('toast.repairNoScrap'), 'warn');
      return;
    }
    if (!this.needsRepair()) { g.hud.toast(t('toast.repairFull')); return; }
    this.menu = null;
    this.repairing = w;
    this.repairT = 0.15;
    this.loco.vel.set(0, 0, 0);
    this.game.tutorial?.note('repair');
  }

  stopRepair() {
    this.repairing = null;
    this.posePulse = null;
  }

  /** One weld every interval: frame first while badly damaged, else plates (donor colours), else frame. */
  private updateRepair(dt: number) {
    const w = this.repairing;
    if (!w) return;
    const g = this.game;
    if (!this.alive || this.action || w.disposed || Math.hypot(w.pos.x - this.pos.x, w.pos.z - this.pos.z) > BALANCE.wreck.interactRadius + 0.6) {
      this.stopRepair();
      return;
    }
    const lookYaw = yawOf(w.pos.x - this.pos.x, w.pos.z - this.pos.z);
    this.posePulse = { kind: 'repair', t: 0.2, total: 1, lookYaw };
    this.repairT -= dt * this.back.repairMul * this.workMul;
    if (this.repairT > 0) return;
    this.repairT += BALANCE.repair.interval;
    if (w.scrap < 1) { g.hud.toast(t('toast.repairWreckEmpty'), 'warn'); this.stopRepair(); return; }
    if (!this.needsRepair()) { g.hud.toast(t('toast.repairFull'), 'good'); this.stopRepair(); return; }
    const src = new THREE.Vector3();
    const kind = this.weldUnit(w.donorLook);
    if (!kind) { this.stopRepair(); return; }
    w.corePoint(src);
    w.takeScrap(1);
    g.effects.energyMote(src, this.pos.clone().setY(1.3));
    g.audio.play('weld', 0.05);
  }

  /**
   * One unit of repair material: frame first while badly damaged (or when no attached plate is
   * damaged), else tops up an attached plate. Phase 6.2: never creates a plate (salvage real ones).
   */
  private weldUnit(donor: import('../robot/contract').RobotLook | null): 'frame' | 'topup' | null {
    const g = this.game;
    const R = BALANCE.repair;
    const frameFirst = this.hp01() < R.frameFirstBelow || !this.rig.armor.canWeld();
    if (frameFirst && this.durability < BALANCE.durability.max - 0.5) {
      this.durability = Math.min(BALANCE.durability.max, this.durability + R.framePerScrap);
      g.effects.sparks(this.pos.clone().setY(1.3), 8, 0x9fd8ff, 4);
      return 'frame';
    }
    const res = this.rig.armor.weld(donor, this.rig.fx);
    if (!res) {
      if (this.durability < BALANCE.durability.max - 0.5) {
        this.durability = Math.min(BALANCE.durability.max, this.durability + R.framePerScrap);
        g.effects.sparks(this.pos.clone().setY(1.3), 8, 0x9fd8ff, 4);
        return 'frame';
      }
      return null;
    }
    g.effects.sparks(res.at, 10, 0xfff0b0, 4);
    g.effects.flash(res.at, 0xfff0c0, 0.35, 0.06);
    return 'topup';
  }

  // ------------------------------------------------------------------ Phase 6.2 armour plate salvage
  /** Pending replace confirmation (second [E] on the same plate within t seconds). */
  private plateConfirm: { id: number; t: number } | null = null;
  /** Plates flying to us right now (we never take more than one at a time). */
  private platesIncoming = 0;
  private readonly _chest = new THREE.Vector3();

  private chestPoint = () => this._chest.set(this.pos.x, 1.25 + this.loco.airborne, this.pos.z);

  /**
   * [E] on a ground plate: ONE plate flies onto our body (empty slot of its zone first). If every
   * slot of that zone is full, the first [E] shows the comparison and a second [E] replaces the
   * weakest one (the old plate is knocked off onto the ground — nothing is lost or duplicated).
   */
  takeGroundPlate(g: GroundPlate) {
    const hud = this.game.hud;
    if (this.platesIncoming > 0) return;
    const plan = this.rig.armor.attachPlan(g.zone, g.tagId);
    if (!plan) { hud.toast(t('toast.plateNoSlot', { zone: t(`armorZone.${g.zone}`) }), 'warn'); return; }
    const newHp = this.rig.armor.plateHpFor(g.zone, g.look, g.hp01);
    if (plan.mode === 'replace' && this.plateConfirm?.id !== g.id) {
      this.plateConfirm = { id: g.id, t: 3 };
      hud.toast(t('toast.plateReplace', { zone: t(`armorZone.${g.zone}`), old: Math.round(plan.hp), next: Math.round(newHp) }), 'warn');
      return;
    }
    this.plateConfirm = null;
    // (a tap stays ONE plate; the hold chains — Phase 7)
    this.flyPlate(g, plan.mode === 'replace');
    this.game.tutorial?.note('plate');
  }

  /** Empty slots already promised to plates in flight, per zone+side (so a chain never over-fills a zone). */
  private reserved = new Map<string, number>();
  private resKey(g: { zone: string; module: string }) { return `${g.zone}|${moduleSide(g.module) ?? ''}`; }

  /** Would this ground plate go into an empty slot that no plate in flight has claimed yet? */
  private reservedFit(g: GroundPlate): boolean {
    const armor = this.rig.armor;
    const plan = armor.attachPlan(g.zone, g.tagId, g.module);
    if (!plan || plan.mode !== 'empty') return false;
    const side = moduleSide(g.module);
    const free = side ? armor.emptySlots(g.zone, side) : armor.emptySlots(g.zone);
    return free > (this.reserved.get(this.resKey(g)) ?? 0);
  }

  private flyPlate(g: GroundPlate, replace: boolean) {
    const k = this.resKey(g);
    this.reserved.set(k, (this.reserved.get(k) ?? 0) + 1);
    this.platesIncoming++;
    this.posePulse = { kind: 'salvage', t: 0, total: 0.5, lookYaw: yawOf(g.pos.x - this.pos.x, g.pos.z - this.pos.z) };
    this.game.audio.play('pickup', 0.06);
    this.game.plates.pickUp(g, this.chestPoint, (info) => {
      this.reserved.set(k, Math.max(0, (this.reserved.get(k) ?? 1) - 1));
      this.attachPlate(info, replace);
    });
  }

  // ---- Phase 7: [E] HOLD on a plate = chain salvage (nearby plates for EMPTY slots, one after another)
  private chain: { t: number; n: number } | null = null;

  private startChain(first: GroundPlate) {
    this.menu = null;
    this.chain = { t: 0, n: 0 };
    // the first plate at once, the next one interval later (a short hold = one plate)
    if (this.reservedFit(first)) { this.flyPlate(first, false); this.chain.n++; this.chain.t = PLATE_CHAIN.every; }
    else this.chain.t = 0.05;
    this.game.tutorial?.note('plate');
  }

  private stepChain(dt: number) {
    const c = this.chain!;
    if (this.action || !this.alive) { this.stopChain(); return; }
    c.t -= dt;
    if (c.t > 0) return;
    c.t = PLATE_CHAIN.every;
    // nearest plate that fits a free empty slot (never replaces anything, never duplicates)
    const g = this.game.plates.nearest(this.pos, PLATE_CHAIN.radius, (p) => this.reservedFit(p));
    if (!g) {
      if (this.platesIncoming === 0) {
        this.game.hud.toast(t(c.n ? 'toast.plateChainDone' : 'toast.plateChainNone', { n: c.n }), c.n ? 'good' : 'warn');
        this.stopChain();
      }
      return;
    }
    this.flyPlate(g, false);
    c.n++;
  }

  private stopChain() {
    this.chain = null;
  }

  /** Phase 7: salvageable plates around us (HUD). */
  get platesNearby() { return this.game.plates.nearby; }
  /** Phase 7: chain salvage in progress (HUD). */
  get chaining() { return !!this.chain; }

  /** Wreck panel: take one plate the wreck really still wears (fits an empty slot -> onto us, else onto the ground). */
  salvageWreckPlate(w: Wreck) {
    const hud = this.game.hud;
    if (this.platesIncoming > 0) return;
    // Phase 7: one press takes a whole armour MODULE (the one that fills most of our empty slots);
    // fitting plates fly onto us, the rest is put down next to the wreck (salvageable later).
    const outs: THREE.Vector3[] = [];
    const list = w.salvageModule((zone, id) => {
      const pl = this.rig.armor.attachPlan(zone, id);
      return pl ? (pl.mode === 'empty' ? 2 : 0) : -1;
    }, outs);
    if (!list.length) { hud.toast(t('toast.plateWreckNone'), 'warn'); return; }
    const free = new Map<string, number>();
    let dropped = 0;
    list.forEach((info, i) => {
      const side = moduleSide(info.module);
      const k = `${info.zone}|${side ?? ''}`;
      if (!free.has(k)) free.set(k, (side ? this.rig.armor.emptySlots(info.zone, side) : this.rig.armor.emptySlots(info.zone)) - (this.reserved.get(k) ?? 0));
      if ((free.get(k) ?? 0) > 0) {
        free.set(k, free.get(k)! - 1);
        this.reserved.set(k, (this.reserved.get(k) ?? 0) + 1);
        this.platesIncoming++;
        this.game.plates.fly(info, outs[i], this.chestPoint, (inf) => {
          this.reserved.set(k, Math.max(0, (this.reserved.get(k) ?? 1) - 1));
          this.attachPlate(inf, false);
        });
      } else {
        const at = new THREE.Vector3().lerpVectors(w.pos, this.pos, 0.4 + Math.random() * 0.15);
        at.x += (Math.random() - 0.5) * 0.8; at.z += (Math.random() - 0.5) * 0.8;
        this.game.plates.drop(info, at);
        dropped++;
      }
    });
    if (dropped) hud.toast(t('toast.moduleDropped', { module: t(`armorModule.${list[0].module.split('.')[0]}`), n: dropped }));
    this.game.tutorial?.note('plate');
  }

  /** A plate arrived: weld it on (or put it down if the slot was taken meanwhile / we died). */
  private attachPlate(info: PlateInfo, allowReplace: boolean) {
    this.platesIncoming = Math.max(0, this.platesIncoming - 1);
    const g = this.game;
    const r = this.alive ? this.rig.armor.attach(info, this.rig.fx, this.rig.root.parent, allowReplace) : null;
    if (!r) { g.plates.drop(info, this.pos); return; }
    g.effects.sparks(r.at, 10, 0xfff0b0, 4);
    g.effects.flash(r.at, 0xfff0c0, 0.35, 0.06);
    g.audio.play('plateFit', 0.05); // Phase 10A: clamped on + a short weld
    g.audio.play('weld', 0.05, 0.6);
    const hp = this.rig.armor.plateHpFor(info.zone, info.look, info.hp01);
    g.hud.toast(t(r.replaced ? 'toast.plateSwapped' : 'toast.plateAttached', { zone: t(`armorZone.${info.zone}`), hp: Math.round(hp) }), 'good');
    g.tutorial?.note('plate');
  }

  /** Phase 6.1: loose scrap on the ground is welded on the spot (finite repair material, no stock). */
  addSteel(n: number) {
    let used = 0;
    for (let i = 0; i < n; i++) if (this.weldUnit(null)) used++;
    this.game.hud.toast(used ? t('toast.scrapWelded', { n: used }) : t('toast.repairFull'), 'steel');
    this.game.audio.play(used ? 'weld' : 'pickup', 0.08);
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
    w = g.wrecks.nearest(this.pos, R + 1.5, (x) => x.battery >= 0.5 && inRange(x));
    if (w) {
      const room = this.batteryMax - this.battery;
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
      g.tutorial?.note('absorb');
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
    this.action = { kind: 'install', slot, source, partId, t: 0, total: PARTS[partId].installTime * this.back.installMul };
    this.game.audio.play('servo', 0.1); // Phase 10A: joints unlock for the graft
    if (this.repairing) this.stopRepair();
    this.loco.vel.set(0, 0, 0);
    this.game.hud.toast(t('toast.installing', { part: partName(partId), slot: slotLabel(slot) }));
  }

  private startDetach(source: WreckSource, partId: string) {
    if (!this.claimSource(source)) return;
    this.action = { kind: 'detach', slot: source.slot, source, partId, t: 0, total: Math.max(0.6, PARTS[partId].removeTime) };
    this.game.audio.play('servo', 0.1); // Phase 10A: joints unlock for the graft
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
    act.t += dt * this.workMul;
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
      const dskin = act.source.wreck.skinOf(act.source.slot);
      if (!this.consumeSource(act.source)) { g.hud.toast(t('toast.partGone'), 'warn'); return; }
      const w = act.source.wreck;
      const away = new THREE.Vector3(this.pos.x - w.pos.x, 0, this.pos.z - w.pos.z);
      if (away.lengthSq() < 1e-4) away.set(0, 0, 1);
      away.normalize();
      g.pickups.addPart(act.partId, w.pos.clone().addScaledVector(away, 1.3), true, undefined, 1.2, dskin ?? { look: w.donorLook });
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

    // Phase 6.1: the part keeps where it came from (donor colours, missing plates)
    const newSkin: PartSkin | null = act.source.kind === 'ground'
      ? act.source.pickup.skin
      : act.source.wreck.skinOf(act.source.slot) ?? { look: act.source.wreck.donorLook };
    if (!this.consumeSource(act.source)) { this.action = null; g.hud.toast(t('toast.partGone'), 'warn'); return; }
    const newId = act.partId;
    const oldSkin = old ? this.rig.partSkin(slot) : null;
    // the old arm can't keep holding a plate while it is swapped out
    if ((slot === 'armL' || slot === 'armR') && this.held[slot]) this.dropHeld(slot, false);
    if (old && PARTS[old].droppable) {
      // Phase 6.1: a swapped core goes back into the wreck it came from (empty), else to the ground
      if (slot === 'core' && act.source.kind === 'wreck' && act.source.wreck.storePart('core', old, oldSkin ?? undefined)) { /* stored */ }
      else g.pickups.addPart(old, dropPos(), true, undefined, 1.2, oldSkin);
    }
    this.loadout[slot] = newId;
    g.hud.toast(t('toast.installed', { part: partName(newId), slot: slotLabel(slot) }), 'good');
    if (slot === 'legs') {
      // fresh chassis state; keep heading
      this.loco = createLocoState(this.pos, this.loco.heading);
    }
    if (slot === 'core') {
      // no free energy from swapping: charge is capped to the new capacity, the rest stays in the wreck
      const excess = this.battery - this.batteryMax;
      if (excess > 0) {
        this.battery = this.batteryMax;
        if (act.source.kind === 'wreck') act.source.wreck.battery += excess;
      }
      g.tutorial?.note('core');
    }
    if (slot === 'extra') this.back.setPart(newId);
    if (slot === 'armL' || slot === 'armR') g.tutorial?.note('graft');
    this.rig.setPart(slot, this.loadout[slot], newSkin);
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
    a.newPartLook = null;
    a.lookYaw = null;
    a.slot = undefined;
    if (act) {
      this.posePulse = null;
      a.progress = clamp(act.t / Math.max(0.01, act.total), 0, 1);
      a.slot = act.slot;
      if (act.kind === 'install') {
        a.kind = act.slot === 'legs' ? 'graftLegs' : act.slot === 'extra' ? 'graftExtra' : 'graftArm';
        a.newPartId = act.partId;
        a.newPartLook = act.source.kind === 'ground' ? act.source.pickup.skin?.look ?? null : act.source.wreck.skinOf(act.source.slot)?.look ?? act.source.wreck.donorLook;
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
        for (const s of ALL_SLOTS) this.rig.setPart(s, this.loadout[s], this.clipSkins[s] ?? null);
        for (const s of ['armL', 'armR'] as ArmSlot[]) this.rig.setHeld(s, this.held[s]);
      }
      this.clipPlaying = clip;
      if (clip) for (const s of ALL_SLOTS) this.clipSkins[s] = this.rig.partSkin(s);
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
    if (slot === 'core' && !partId) partId = 'core_junk';
    this.loadout[slot] = partId;
    if (slot === 'legs') this.loco = createLocoState(this.pos, this.loco.heading);
    if (slot === 'extra') this.back.setPart(partId);
    this.rig.setPart(slot, partId);
    if (slot === 'core') this.battery = Math.min(this.battery, this.batteryMax);
    if (slot === 'armL' || slot === 'armR') this.arms[slot] = newArmRuntime(0.1);
  }

  // ------------------------------------------------------------------ death
  private die(reason: 'power' | 'frame') {
    if (!this.alive) return;
    if (this.action) this.cancelAction(true);
    for (const s of ['armL', 'armR'] as ArmSlot[]) this.stopArm(s);
    this.menu = null;
    this.repairing = null;
    this.overdrive = false;
    this.rig.overdrive = 0;
    this.back.setPart(null);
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

  // ------------------------------------------------------------------ Phase 8 boss checkpoint
  /**
   * Snapshot of everything the player carries at a boss entry: parts (with their real plates and
   * donor looks), body plates, held items, battery and frame durability. Restoring it gives back
   * exactly this state (the director removes what was dropped after the snapshot: no duplication).
   */
  snapshot(): PlayerSnapshot {
    const skins: Partial<Record<SlotId, PartSkin>> = {};
    for (const s of ALL_SLOTS) if (this.loadout[s]) skins[s] = this.rig.partSkin(s);
    return {
      loadout: { ...this.loadout }, skins, held: { ...this.held },
      body: { gone: this.rig.armor.goneIds('body'), plates: this.rig.armor.ownerPlates('body') },
      battery: this.battery, durability: this.durability,
    };
  }

  /** Puts the player back to a snapshot at (x, z), alive (see snapshot()). */
  restoreSnapshot(snap: PlayerSnapshot, x: number, z: number) {
    if (this.action) this.cancelAction(true);
    for (const s of ['armL', 'armR'] as ArmSlot[]) this.stopArm(s);
    this.stopChain();
    this.menu = null;
    this.repairing = null;
    this.alive = true;
    this.deathReason = '';
    this.deadT = 0;
    this.iFrames = 1.5;
    this.stunT = 0;
    this.knock.set(0, 0, 0);
    this.overdrive = false;
    this.odHeat = 0;
    this.odLock = false;
    this.posePulse = null;
    this.rig.limp = false;
    this.rig.clearAction();
    this.rig.upper.rotation.x = 0;
    for (const s of ALL_SLOTS) {
      this.loadout[s] = snap.loadout[s];
      this.rig.setPart(s, snap.loadout[s], snap.skins[s] ?? null);
    }
    for (const s of ['armL', 'armR'] as ArmSlot[]) {
      this.held[s] = snap.held[s];
      this.rig.setHeld(s, snap.held[s]);
      this.arms[s] = newArmRuntime(0.3);
    }
    this.rig.armor.resetOwner('body', snap.body.gone, null, snap.body.plates);
    this.rig.armor.rescan();
    this.back.setPart(this.loadout.extra);
    this.battery = Math.min(snap.battery, this.batteryMax);
    this.durability = snap.durability;
    this.pos.set(x, 0, z);
    this.loco = createLocoState(this.pos, this.loco.heading);
    this.rig.root.position.copy(this.pos);
    this.rig.root.visible = true;
  }

  dispose() {
    for (const s of ['armL', 'armR'] as ArmSlot[]) this.stopArm(s);
    this.back.dispose();
    this.rig.dispose();
  }
}

/** Phase 8: what a boss checkpoint restores (Player.snapshot). */
export interface PlayerSnapshot {
  loadout: Loadout;
  skins: Partial<Record<SlotId, PartSkin>>;
  held: HeldItems;
  body: { gone: string[]; plates: Record<string, import('../robot/contract').PlateCarry> };
  battery: number;
  durability: number;
}
