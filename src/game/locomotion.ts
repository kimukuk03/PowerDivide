import * as THREE from 'three';
import type { LegsStats, TerrainKind } from '../config/parts';
import { resolveCircle, type AABB, type BoxFilter } from '../core/collision';
import { damp, yawOf } from '../core/utils';
import type { Effects } from './effects';
import type { Terrain, TerrainBox } from './terrain';

/**
 * Chassis movement. Shared by the player and enemies (no player-specific dependencies).
 * Every chassis kind is driven by its LegsStats data; per-kind behaviour lives in this file.
 */

export interface LocoState {
  /** Horizontal velocity (y unused). */
  vel: THREE.Vector3;
  /** Chassis heading (legs yaw). */
  heading: number;
  /** > 0 while the special ability runs (seconds left). */
  abilityT: number;
  abilityCd: number;
  abilityDir: THREE.Vector3;
  /** Current lift above the ground (m). Non-zero only while a thruster boost is airborne. */
  airborne: number;
  /** Last position where the robot stood validly on the ground (landing fallback). */
  lastSafe: THREE.Vector3;
  /** Free scratch values for per-kind logic. */
  data: Record<string, number>;
}

export interface LocoInput {
  /** Desired move direction in world XZ (unit length or zero). Already zero while locked. */
  move: THREE.Vector3;
  /** Ability key pressed this step (edge). */
  ability: boolean;
  /** Installing/removing: no movement, no ability. */
  locked: boolean;
  /** External speed multiplier (e.g. shield raised). */
  speedMul: number;
  /** Aim yaw, used as the ability direction when not moving. */
  aimYaw: number;
}

export interface LocoEnv {
  terrain: Terrain;
  radius: number;
  effects: Effects;
  /** Battery spend callback (movement + ability energy). */
  spend(n: number): void;
  /** Tracked ram: called each step while ramming with the ram's direction; owner shoves robots it touches. */
  onRam?(dir: THREE.Vector3): void;
}

export interface LocoResult {
  speed: number;
  /** speed / maxSpeed (0..~1.5) */
  speed01: number;
  moving: boolean;
  abilityActive: boolean;
  abilityStarted: boolean;
  /** Invulnerability granted this step (seconds), e.g. dash i-frames. */
  iFrames: number;
  /** Legs yaw for the rig. */
  heading: number;
  /** True if this chassis manages its own heading (rig should not smooth it). */
  instantHeading: boolean;
}

export function createLocoState(pos: THREE.Vector3, heading = Math.PI): LocoState {
  return {
    vel: new THREE.Vector3(), heading, abilityT: 0, abilityCd: 0, abilityDir: new THREE.Vector3(0, 0, 1),
    airborne: 0, lastSafe: pos.clone(), data: {},
  };
}

/** Which terrain blocks this chassis on the ground. */
export function groundBlocks(def: LegsStats): BoxFilter {
  const passes = new Set<TerrainKind>(def.passes);
  return (b: AABB) => !passes.has(b.kind ?? 'solid');
}

/** While airborne (thruster boost) only solid terrain taller than the current lift blocks. */
export function airBlocks(lift: number): BoxFilter {
  return (b: AABB) => (b.kind ?? 'solid') === 'solid' && b.height > lift;
}

/** Ability readiness 0..1 for the HUD. */
export function abilityReady01(def: LegsStats, s: LocoState) {
  return 1 - Math.max(0, s.abilityCd) / def.ability.cooldown;
}

export function stepLocomotion(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  switch (def.kind) {
    case 'biped':
    default:
      return stepBiped(def, s, pos, input, env, dt);
    // Agent A: 'tracked' | 'thruster' | 'wheeled' implementations go here.
  }
}

// ------------------------------------------------------------------ biped (Phase 1 behaviour)
function stepBiped(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  s.abilityCd -= dt;
  let iFrames = 0;
  let started = false;
  const mv = input.locked ? new THREE.Vector3() : input.move;
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;
  const maxSpeed = def.maxSpeed * input.speedMul * rough;

  if (input.ability && !input.locked && s.abilityCd <= 0) {
    const dir = mv.lengthSq() > 0 ? mv.clone() : new THREE.Vector3(Math.sin(input.aimYaw), 0, Math.cos(input.aimYaw));
    s.abilityDir.copy(dir);
    s.vel.copy(dir).multiplyScalar(def.ability.speed);
    s.abilityT = def.ability.duration;
    s.abilityCd = def.ability.cooldown;
    env.spend(def.ability.energy);
    iFrames = def.ability.duration;
    started = true;
    env.effects.ringPulse(pos, 0x80e0ff, 1.5, 0.25);
  }

  if (s.abilityT > 0) {
    s.abilityT -= dt;
    if (Math.random() < 0.6) env.effects.sparks(pos.clone().setY(0.3), 1, 0x80e0ff, 2);
  } else {
    const rate = def.accel / Math.max(0.1, def.maxSpeed);
    s.vel.x = damp(s.vel.x, mv.x * maxSpeed, rate, dt);
    s.vel.z = damp(s.vel.z, mv.z * maxSpeed, rate, dt);
  }
  pos.addScaledVector(s.vel, dt);
  resolveCircle(pos, env.radius, env.terrain.boxes as TerrainBox[], groundBlocks(def));

  const speed = Math.hypot(s.vel.x, s.vel.z);
  const moving = mv.lengthSq() > 0;
  if (moving) s.heading = yawOf(mv.x, mv.z);
  else if (speed < 0.5) s.heading = input.aimYaw;
  if (moving) env.spend(def.moveDrain * Math.min(1, speed / def.maxSpeed) * dt);
  s.lastSafe.copy(pos);

  return {
    speed, speed01: speed / def.maxSpeed, moving, abilityActive: s.abilityT > 0, abilityStarted: started,
    iFrames, heading: s.heading, instantHeading: false,
  };
}
