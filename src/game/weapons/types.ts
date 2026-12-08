import type * as THREE from 'three';
import { PARTS, type SlotId, type WeaponKind, type WeaponStats } from '../../config/parts';
import type { RobotRig } from '../../robot/rig';
import type { Game } from '../game';

export type ArmSlot = 'armL' | 'armR';
export type Loadout = Record<SlotId, string | null>;

/** Per-arm runtime state, owned by the player, reset whenever the arm's part changes. */
export interface ArmRuntime {
  cooldown: number;
  /** >= 0 while winding up, -1 otherwise. */
  windup: number;
  windupTotal: number;
  sinceStrike: number;
  /** True while a continuous weapon is active (laser firing, shield raised). */
  active: boolean;
  /** Per-behaviour scratch state (e.g. laser target & ramp). */
  state: Record<string, unknown>;
  /** Phase 6.1 heat 0..1 (weapons with `heat`). */
  heat: number;
  /** Phase 6.1 overheat lockout left (s); > 0 = cannot fire. */
  lock: number;
  sinceShot: number;
}

export function newArmRuntime(cooldown = 0): ArmRuntime {
  return { cooldown, windup: -1, windupTotal: 0, sinceStrike: 9, active: false, state: {}, heat: 0, lock: 0, sinceShot: 9 };
}

/** Phase 6.1: cools an arm (call every step before the behaviour). `coolMul` = core cooling. */
export function heatTick(arm: ArmRuntime, w: WeaponStats, dt: number, coolMul: number) {
  arm.sinceShot += dt;
  const h = w.heat;
  if (!h) { arm.heat = 0; arm.lock = 0; return; }
  if (arm.lock > 0) arm.lock -= dt;
  if (arm.sinceShot >= h.coolDelay || arm.lock > 0) arm.heat = Math.max(0, arm.heat - h.cool * coolMul * dt);
}

/** True while overheated (no shots). */
export const heatLocked = (arm: ArmRuntime) => arm.lock > 0;

/** Adds one shot's heat. Returns true when this shot overheated the weapon. */
export function heatShot(arm: ArmRuntime, w: WeaponStats, mul = 1): boolean {
  arm.sinceShot = 0;
  const h = w.heat;
  if (!h) return false;
  arm.heat += h.perShot * mul;
  if (arm.heat < 1) return false;
  arm.heat = 1;
  arm.lock = h.lockout;
  return true;
}

/** What a weapon needs from its wielder (the player). */
export interface WeaponOwner {
  readonly pos: THREE.Vector3;
  readonly aimYaw: number;
  readonly radius: number;
  readonly rig: RobotRig;
  spend(n: number): void;
  /** Phase 6.1: heat per shot x (overdrive). */
  readonly heatMul?: number;
  /** Phase 6.1: melee step forward (m/s, ~0.18 s). */
  lunge?(speed: number): void;
  /** Phase 6.1: the weapon just overheated (feedback). */
  onOverheat?(slot: ArmSlot): void;
  /** Phase 8: heavy-shot recoil pushes the body back (m/s along -dir, scaled by the legs). */
  recoil?(dir: THREE.Vector3, speed: number): void;
}

export type EffectiveWeapon = WeaponStats & { partId: string; partName: string };

/** Phase 4: what each arm holds (scrap plate) on top of its installed part. */
export type HeldItems = Record<ArmSlot, string | null>;

/**
 * Weapon stats for a slot given a loadout, with extra-slot modifiers applied.
 * Phase 4: if `held` has an item for the slot, the held item's weapon is used instead.
 */
export function effectiveWeapon(loadout: Loadout, slot: ArmSlot, held?: HeldItems | null): EffectiveWeapon {
  const hid = held?.[slot];
  if (hid) {
    const hd = PARTS[hid];
    return { ...hd.weapon!, partId: hid, partName: hd.name };
  }
  const id = loadout[slot] ?? 'stub';
  const def = PARTS[id];
  const w = def.weapon!;
  const mods = loadout.extra ? PARTS[loadout.extra].modifiers : undefined;
  return {
    ...w,
    partId: id,
    partName: def.name,
    damage: w.damage * (mods?.damageMul ?? 1),
    cooldown: w.cooldown / (mods?.rateMul ?? 1),
  };
}

export interface WeaponCtx {
  game: Game;
  owner: WeaponOwner;
  slot: ArmSlot;
  w: EffectiveWeapon;
  arm: ArmRuntime;
  dt: number;
  /** Attack button held AND the slot is usable (not being installed/removed). */
  trigger: boolean;
}

export interface WeaponBehavior {
  /** Advance one fixed step. Returns the arm pivot angle (rotation about X). */
  update(ctx: WeaponCtx): number;
  /** The arm became unusable or its part is being swapped: hide beams, drop shields, etc. */
  stop?(ctx: WeaponCtx): void;
}

export type BehaviorTable = Record<WeaponKind, WeaponBehavior>;
