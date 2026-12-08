import * as THREE from 'three';
import type { LegsStats, TerrainKind } from '../config/parts';
import { BALANCE } from '../config/balance';
import { circleOverlaps, resolveCircle, type AABB, type BoxFilter } from '../core/collision';
import { angleDiff, clamp, damp, yawOf } from '../core/utils';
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
  /** Current lift above the ground (m): thruster hover height (always > 0 for hover frames). */
  airborne: number;
  /** Last position where the robot stood validly on the ground (fallback when a hover leaves a gap). */
  lastSafe: THREE.Vector3;
  /** Free scratch values for per-kind logic. */
  data: Record<string, number>;
}

export interface LocoInput {
  /** Desired move direction in world XZ (unit length or zero). Already zero while locked. */
  move: THREE.Vector3;
  /** Phase 6.1: OVERDRIVE held and powered this step (owner checks battery / core heat). */
  overdrive: boolean;
  /** Installing/removing: no movement. */
  locked: boolean;
  /** External speed multiplier (e.g. shield raised). */
  speedMul: number;
  /** Aim yaw (biped heading when standing still). */
  aimYaw: number;
  /** Robot mass (kg-ish units, see BALANCE.mass). Divided by legs.loadRef here; omitted = comfortable. */
  mass?: number;
}

export interface LocoEnv {
  terrain: Terrain;
  radius: number;
  effects: Effects;
  /** Battery spend callback (movement drain). */
  spend(n: number): void;
  /** Phase 5: multiplier on movement drain. Default 1. */
  moveDrainMul?: number;
  /**
   * Phase 6.1 tracked chassis: called every step while it moves (speed > 1 m/s) with its heading
   * direction; the owner shoves / damages light robots it touches (see LegsStats.push).
   */
  onPush?(dir: THREE.Vector3, speed: number, overdrive: boolean): void;
}

export interface LocoResult {
  speed: number;
  /** speed / maxSpeed (0..~1.5) */
  speed01: number;
  moving: boolean;
  /** Phase 6.1: overdrive active this step (rig: legs anim `abilityActive`, wheels spin, flames). */
  abilityActive: boolean;
  /** Kept for the rig contract; always 0 (the dash is gone). */
  iFrames: number;
  /** Legs yaw for the rig. */
  heading: number;
  /** True if this chassis manages its own heading (rig should not smooth it). */
  instantHeading: boolean;
}

export function createLocoState(pos: THREE.Vector3, heading = Math.PI): LocoState {
  return { vel: new THREE.Vector3(), heading, airborne: 0, lastSafe: pos.clone(), data: {} };
}

const groundFilterCache = new WeakMap<LegsStats, BoxFilter>();
const odFilterCache = new WeakMap<LegsStats, BoxFilter>();

/** Which terrain blocks this chassis on the ground. (Cached per chassis definition.) */
export function groundBlocks(def: LegsStats, overdrive = false): BoxFilter {
  const cache = overdrive && def.overdrive.passes?.length ? odFilterCache : groundFilterCache;
  let f = cache.get(def);
  if (!f) {
    const passes = new Set<TerrainKind>(def.passes);
    if (cache === odFilterCache) for (const k of def.overdrive.passes ?? []) passes.add(k);
    f = (b: AABB) => !passes.has(b.kind ?? 'solid');
    cache.set(def, f);
  }
  return f;
}

export function stepLocomotion(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  switch (def.kind) {
    case 'tracked': return stepTracked(def, s, pos, input, env, dt);
    case 'thruster': return stepThruster(def, s, pos, input, env, dt);
    case 'wheeled': return stepWheeled(def, s, pos, input, env, dt);
    case 'biped':
    default:
      return stepBiped(def, s, pos, input, env, dt);
  }
}

// ------------------------------------------------------------------ shared helpers
const ZERO = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _fx = new THREE.Vector3();
const _dir = new THREE.Vector3();

/** Overlap checks use a hair less than the radius so a circle resting exactly against a wall counts as valid. */
const OVERLAP_EPS = 0.03;

function result(speed: number, maxSpeed: number, moving: boolean, od: boolean, heading: number, instantHeading: boolean): LocoResult {
  return { speed, speed01: speed / maxSpeed, moving, abilityActive: od, iFrames: 0, heading, instantHeading };
}

function onGroundValid(def: LegsStats, pos: THREE.Vector3, env: LocoEnv) {
  return !circleOverlaps(pos, env.radius - OVERLAP_EPS, env.terrain.boxes, groundBlocks(def));
}

function updateLastSafe(def: LegsStats, s: LocoState, pos: THREE.Vector3, env: LocoEnv) {
  if (onGroundValid(def, pos, env)) s.lastSafe.copy(pos);
}

/** Speed / accel / turn multipliers for this step: overdrive x weight. */
function perf(def: LegsStats, input: LocoInput) {
  const od = input.overdrive && !input.locked;
  const M = BALANCE.mass;
  const over = input.mass === undefined ? 0 : Math.max(0, input.mass / def.loadRef - 1) * def.loadSens;
  return {
    od,
    speed: (od ? def.overdrive.speedMul : 1) * (1 - Math.min(M.maxSpeedLoss, over * M.speedLossPerOver)),
    accel: (od ? def.overdrive.accelMul : 1) * Math.max(M.minAccel, 1 / (1 + over)),
    turn: od ? def.overdrive.turnMul : 1,
  };
}

/** Breaks every debris box touching the circle. Returns how many were crushed. */
function crushDebris(pos: THREE.Vector3, r: number, env: LocoEnv): number {
  const boxes = env.terrain.boxes;
  let n = 0;
  // Backwards: breakBox splices the array at the current index.
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    if (b.kind !== 'debris') continue;
    const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    const dx = pos.x - cx, dz = pos.z - cz;
    if (dx * dx + dz * dz < r * r) {
      env.terrain.breakBox(b);
      n++;
    }
  }
  return n;
}

/** Probability helper: an event that happens `perSec` times a second on average (frame-rate independent). */
const chance = (perSec: number, dt: number) => Math.random() < perSec * dt;

/** Overdrive dust / exhaust behind the chassis. */
function odTrail(pos: THREE.Vector3, heading: number, env: LocoEnv, dt: number, color: number) {
  if (!chance(18, dt)) return;
  env.effects.sparks(_fx.set(pos.x - Math.sin(heading) * 0.5, 0.25, pos.z - Math.cos(heading) * 0.5), 1, color, 2);
}

// ------------------------------------------------------------------ biped
/** Precise footwork: instant turns, quick stops. Overdrive: faster legs (and faster melee, see weapons). */
function stepBiped(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  const mv = input.locked ? ZERO : input.move;
  const P = perf(def, input);
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;
  const maxSpeed = def.maxSpeed * input.speedMul * rough * P.speed;
  const rate = (def.accel * P.accel) / Math.max(0.1, def.maxSpeed);
  s.vel.x = damp(s.vel.x, mv.x * maxSpeed, rate, dt);
  s.vel.z = damp(s.vel.z, mv.z * maxSpeed, rate, dt);
  pos.addScaledVector(s.vel, dt);
  resolveCircle(pos, env.radius, env.terrain.boxes as TerrainBox[], groundBlocks(def));
  s.airborne = 0;

  const speed = Math.hypot(s.vel.x, s.vel.z);
  const moving = mv.lengthSq() > 0;
  if (moving) s.heading = yawOf(mv.x, mv.z);
  else if (speed < 0.5) s.heading = input.aimYaw;
  if (moving) env.spend((env.moveDrainMul ?? 1) * def.moveDrain * Math.min(1, speed / def.maxSpeed) * dt);
  if (P.od && moving) odTrail(pos, s.heading, env, dt, 0x9fe8ff);
  updateLastSafe(def, s, pos, env);
  return result(speed, def.maxSpeed, moving, P.od, s.heading, false);
}

// ------------------------------------------------------------------ tracked
/**
 * Tank: a speed scalar along the heading. Heading turns toward the input at `turnRate`.
 * Linear (not exponential) accel/decel keeps the speed steady; turning barely costs speed.
 * Rolls over `low` / `debris` (crushing debris), never through `solid` / `gap`. Phase 6.1: shoves
 * light robots it drives into (owner via env.onPush); overdrive = breakthrough (crushes without
 * slowing, stronger shoves).
 */
function stepTracked(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const P = perf(def, input);
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;
  const maxSpeed = def.maxSpeed * input.speedMul * rough * P.speed;

  let hx = Math.sin(s.heading), hz = Math.cos(s.heading);
  // Speed derived from velocity so external resets (vel.set(0,0,0)) work.
  let speed = Math.max(0, s.vel.x * hx + s.vel.z * hz);

  if (moving) {
    const diff = angleDiff(s.heading, yawOf(mv.x, mv.z));
    const tr = def.turnRate * P.turn;
    const step = clamp(diff, -tr * dt, tr * dt);
    s.heading += step;
    speed *= Math.exp(-def.turnPenalty * Math.abs(step));
    hx = Math.sin(s.heading); hz = Math.cos(s.heading);
    // Pivot nearly in place when the input is behind; full speed within 90 degrees.
    const ad = Math.abs(diff);
    const target = maxSpeed * (ad <= Math.PI / 2 ? 1 : Math.max(0.25, 1 + Math.cos(ad)));
    if (speed < target) speed = Math.min(target, speed + def.accel * P.accel * dt);
    else speed = Math.max(target, speed - def.decel * dt);
  } else {
    speed = Math.max(0, speed - def.decel * dt);
  }

  _prev.copy(pos);
  pos.x += hx * speed * dt;
  pos.z += hz * speed * dt;

  if (def.crushes) {
    const crushed = crushDebris(pos, env.radius + 0.05, env);
    if (crushed > 0) {
      if (!P.od) speed *= Math.pow(0.8, crushed);
      env.effects.sparks(_fx.set(pos.x + hx * env.radius, 0.3, pos.z + hz * env.radius), 6, 0xffb040, 5);
    }
  }
  if (speed > 1 && env.onPush) env.onPush(_dir.set(hx, 0, hz), speed, P.od);

  const hits = resolveCircle(pos, env.radius, env.terrain.boxes, groundBlocks(def));
  if (hits) {
    // Keep only the progress actually made along the heading (head-on stops, scraping keeps most).
    const along = ((pos.x - _prev.x) * hx + (pos.z - _prev.z) * hz) / Math.max(dt, 1e-5);
    if (along < speed) speed = Math.max(0, along);
  }
  if (P.od && speed > 1) odTrail(pos, s.heading, env, dt, 0xffc060);

  s.vel.set(hx * speed, 0, hz * speed);
  s.airborne = 0;
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * clamp(speed / def.maxSpeed, 0, 1) * dt);
  updateLastSafe(def, s, pos, env);

  return result(speed, def.maxSpeed, moving, P.od, s.heading, true);
}

// ------------------------------------------------------------------ wheeled
/** Turn rate (rad/s) below which turning costs no speed: circles of r >= ~5.8 m keep full top speed (Phase 6.2: 1.3 -> 1.8). */
const WHEEL_FREE_TURN = 1.8;

/**
 * Simplified vehicle: a speed scalar along the heading; the heading turns toward the input at
 * `turnRate` (quicker when slow). Turning faster than WHEEL_FREE_TURN costs `turnPenalty` of the
 * speed per extra radian (wide circles are free, hairpins are not). A near-reverse input brakes hard
 * while swinging around. Rough ground, scrap and wall scraping slow it; weight hurts acceleration.
 * Phase 6.1 overdrive: higher top speed and acceleration (replaces nitro).
 */
function stepWheeled(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const P = perf(def, input);
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;

  let hx = Math.sin(s.heading), hz = Math.cos(s.heading);
  let speed = Math.max(0, s.vel.x * hx + s.vel.z * hz);

  const maxSpeed = def.maxSpeed * input.speedMul * rough * P.speed;
  const accel = def.accel * P.accel;
  let turned = 0;
  if (moving) {
    const diff = angleDiff(s.heading, yawOf(mv.x, mv.z));
    const ad = Math.abs(diff);
    const slow = 1 - clamp(speed / def.maxSpeed, 0, 1);
    let rate = def.turnRate * P.turn * (1 + 1.5 * slow);
    const reverse = ad > 2.2; // ~126 deg: brake and swing around
    if (reverse) {
      rate *= 1.3;
      speed = Math.max(0, speed - (def.decel + def.accel) * 1.15 * dt);
    }
    turned = clamp(diff, -rate * dt, rate * dt);
    s.heading += turned;
    const excess = Math.max(0, Math.abs(turned) - WHEEL_FREE_TURN * dt);
    speed *= Math.exp(-def.turnPenalty * excess);
    hx = Math.sin(s.heading); hz = Math.cos(s.heading);
    if (!reverse) {
      const target = ad > Math.PI / 2 ? maxSpeed * 0.5 : maxSpeed;
      // Little throttle until roughly lined up, so a sharp turn really costs speed before re-accelerating.
      const throttle = ad < 0.5 ? 1 : 0.2;
      if (speed < target) speed = Math.min(target, speed + accel * throttle * dt);
      else speed = Math.max(target, speed - def.decel * dt);
    }
  } else {
    speed = Math.max(0, speed - def.decel * dt);
  }
  if (!moving && speed > maxSpeed) speed = Math.max(maxSpeed, speed - def.decel * dt);

  _prev.copy(pos);
  pos.x += hx * speed * dt;
  pos.z += hz * speed * dt;
  const hits = resolveCircle(pos, env.radius, env.terrain.boxes, groundBlocks(def));
  if (hits) {
    const along = ((pos.x - _prev.x) * hx + (pos.z - _prev.z) * hz) / Math.max(dt, 1e-5);
    if (along < speed) speed = Math.max(0, along);
    speed *= Math.exp(-2.5 * dt); // scraping
    if (speed > 2 && chance(20, dt)) env.effects.sparks(_fx.set(pos.x + hx * env.radius, 0.3, pos.z + hz * env.radius), 3, 0xffd060, 4);
  }

  // effects: skid sparks on hard turns, dust at speed, overdrive exhaust
  const turnRate = Math.abs(turned) / Math.max(dt, 1e-5);
  if (turnRate > 2.5 && speed > 4 && chance(30, dt)) {
    const side = turned > 0 ? -1 : 1; // outer rear wheel
    env.effects.sparks(_fx.set(pos.x - hx * 0.55 + hz * 0.6 * side, 0.1, pos.z - hz * 0.55 - hx * 0.6 * side), 2, 0xffc060, 3);
  }
  if (speed > def.maxSpeed * 0.7 && chance(10, dt)) env.effects.sparks(_fx.set(pos.x - hx * 0.7, 0.1, pos.z - hz * 0.7), 1, 0x8a8070, 1.5);
  if (P.od && chance(35, dt)) env.effects.sparks(_fx.set(pos.x - hx * 0.85, 0.45, pos.z - hz * 0.85), 2, 0xff7030, 2.5);

  s.vel.set(hx * speed, 0, hz * speed);
  s.airborne = 0;
  // sustained high speed costs extra power (x1 at 70 % of top speed, up to x1.6 flat out)
  const k = clamp(speed / def.maxSpeed, 0, 1.4);
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * k * (1 + Math.max(0, k - 0.7) * 2) * dt);
  updateLastSafe(def, s, pos, env);

  return result(speed, def.maxSpeed, moving, P.od, s.heading, true);
}

// ------------------------------------------------------------------ thruster
/** Normal hover height (m): high enough to dodge ground shockwaves (BALANCE.armor.shockHover). */
const HOVER = 0.32;
/** Seconds a hover may stay over a gap after its overdrive ended before thrusters pull it back. */
const GAP_GRACE = 1.2;

/**
 * Hover chassis. Floaty inertial movement (velocity approaches the target at a limited accel).
 * Phase 6.1: it always hovers (HOVER m) and glides over low walls and scrap piles (def.passes);
 * overdrive raises the hover (hoverLift) and lets it cross gaps (overdrive.passes). If overdrive
 * ends above a gap it keeps floating for GAP_GRACE s, then the thrusters pull it back to the last
 * safe spot. Tall solid walls always block (no free flight).
 */
function stepThruster(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  const d = s.data;
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const P = perf(def, input);
  const boxes = env.terrain.boxes;
  const overGap = circleOverlaps(pos, env.radius - OVERLAP_EPS, boxes, groundBlocks(def));
  if (P.od) d.gapT = 0;
  else if (overGap) d.gapT = (d.gapT ?? 0) + dt;
  else d.gapT = 0;
  const gapPass = P.od || overGap;

  const maxSpeed = def.maxSpeed * input.speedMul * (env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1) * P.speed;
  const tx = mv.x * maxSpeed - s.vel.x, tz = mv.z * maxSpeed - s.vel.z;
  const dv = Math.hypot(tx, tz);
  const maxDv = (moving ? def.accel * P.accel : def.decel) * dt;
  const k = dv > maxDv ? maxDv / dv : 1;
  s.vel.x += tx * k;
  s.vel.z += tz * k;
  _prev.copy(pos);
  pos.addScaledVector(s.vel, dt);
  if (resolveCircle(pos, env.radius, boxes, groundBlocks(def, gapPass))) {
    // slide along the wall: keep only the motion actually made
    const inv = 1 / Math.max(dt, 1e-5);
    s.vel.set((pos.x - _prev.x) * inv, 0, (pos.z - _prev.z) * inv);
  }
  if ((d.gapT ?? 0) > GAP_GRACE) {
    // stranded above a gap without overdrive: thrusters pull back to the last safe spot
    env.effects.ringPulse(pos, 0x40c0ff, 1.2, 0.25);
    env.effects.sparks(_fx.copy(pos).setY(0.8), 8, 0x80d0ff, 4);
    pos.copy(s.lastSafe);
    s.vel.set(0, 0, 0);
    d.gapT = 0;
    env.effects.ringPulse(pos, 0x40c0ff, 1.8, 0.3);
  }
  const lift = input.locked ? 0.05 : HOVER + (P.od ? def.overdrive.hoverLift ?? 0 : 0);
  s.airborne = damp(s.airborne, lift, 6, dt);
  const sp = Math.hypot(s.vel.x, s.vel.z);
  if (sp > 0.4) s.heading = yawOf(s.vel.x, s.vel.z);
  else if (moving) s.heading = yawOf(mv.x, mv.z);
  if (P.od && chance(25, dt)) env.effects.sparks(_fx.set(pos.x, 0.15, pos.z), 2, 0x80d0ff, 3);

  const speed = Math.hypot(s.vel.x, s.vel.z);
  // hover frames always burn some power just to stay up, more when moving
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * (0.35 + 0.65 * clamp(speed / def.maxSpeed, 0, 1.3)) * dt);
  if (!overGap) updateLastSafe(def, s, pos, env);
  return result(speed, def.maxSpeed, moving, P.od, s.heading, false);
}

/**
 * Visual-only ride height for chassis that drive over low walls / scrap (tracked):
 * the tallest passable box under the footprint, eased so the robot visibly climbs over it.
 */
export function terrainRideHeight(def: LegsStats, pos: { x: number; z: number }, radius: number, boxes: readonly AABB[]): number {
  if (def.passes.length === 0) return 0;
  let h = 0;
  const r = radius * 0.6;
  for (const b of boxes) {
    const k = b.kind ?? 'solid';
    if (!def.passes.includes(k)) continue;
    const cx = Math.max(b.minX, Math.min(pos.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(pos.z, b.maxZ));
    const dx = pos.x - cx, dz = pos.z - cz;
    if (dx * dx + dz * dz < r * r) h = Math.max(h, b.height);
  }
  return h;
}
