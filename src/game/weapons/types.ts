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
}

export function newArmRuntime(cooldown = 0): ArmRuntime {
  return { cooldown, windup: -1, windupTotal: 0, sinceStrike: 9, active: false, state: {} };
}

/** What a weapon needs from its wielder (the player). */
export interface WeaponOwner {
  readonly pos: THREE.Vector3;
  readonly aimYaw: number;
  readonly radius: number;
  readonly rig: RobotRig;
  spend(n: number): void;
}

export type EffectiveWeapon = WeaponStats & { partId: string; partName: string };

/** Weapon stats for a slot given a loadout, with extra-slot modifiers applied. */
export function effectiveWeapon(loadout: Loadout, slot: ArmSlot): EffectiveWeapon {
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
