import * as THREE from 'three';
import type { LegsStats, TerrainKind } from '../config/parts';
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
  /** Phase 5: multiplier on movement drain only (abilities keep their full energy). Default 1. */
  moveDrainMul?: number;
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

const groundFilterCache = new WeakMap<LegsStats, BoxFilter>();

/** Which terrain blocks this chassis on the ground. (Cached per chassis definition.) */
export function groundBlocks(def: LegsStats): BoxFilter {
  let f = groundFilterCache.get(def);
  if (!f) {
    const passes = new Set<TerrainKind>(def.passes);
    f = (b: AABB) => !passes.has(b.kind ?? 'solid');
    groundFilterCache.set(def, f);
  }
  return f;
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

/** Overlap checks use a hair less than the radius so a circle resting exactly against a wall counts as valid. */
const OVERLAP_EPS = 0.03;

function result(speed: number, maxSpeed: number, moving: boolean, abilityActive: boolean, abilityStarted: boolean,
  iFrames: number, heading: number, instantHeading: boolean): LocoResult {
  return { speed, speed01: speed / maxSpeed, moving, abilityActive, abilityStarted, iFrames, heading, instantHeading };
}

/** Ability direction: the move input if any, else the aim. */
function abilityDirOf(input: LocoInput, mv: THREE.Vector3, out: THREE.Vector3) {
  if (mv.lengthSq() > 0) out.set(mv.x, 0, mv.z).normalize();
  else out.set(Math.sin(input.aimYaw), 0, Math.cos(input.aimYaw));
  return out;
}

function onGroundValid(def: LegsStats, pos: THREE.Vector3, env: LocoEnv) {
  return !circleOverlaps(pos, env.radius - OVERLAP_EPS, env.terrain.boxes, groundBlocks(def));
}

function updateLastSafe(def: LegsStats, s: LocoState, pos: THREE.Vector3, env: LocoEnv) {
  if (s.airborne <= 0 && onGroundValid(def, pos, env)) s.lastSafe.copy(pos);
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

// ------------------------------------------------------------------ biped (Phase 1 behaviour)
function stepBiped(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  s.abilityCd -= dt;
  let iFrames = 0;
  let started = false;
  const mv = input.locked ? ZERO : input.move;
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;
  const maxSpeed = def.maxSpeed * input.speedMul * rough;

  if (input.ability && !input.locked && s.abilityCd <= 0) {
    abilityDirOf(input, mv, s.abilityDir);
    s.vel.copy(s.abilityDir).multiplyScalar(def.ability.speed);
    s.abilityT = def.ability.duration;
    s.abilityCd = def.ability.cooldown;
    env.spend(def.ability.energy);
    iFrames = def.ability.duration;
    started = true;
    env.effects.ringPulse(pos, 0x80e0ff, 1.5, 0.25);
  }

  if (s.abilityT > 0) {
    s.abilityT -= dt;
    if (Math.random() < 0.6) env.effects.sparks(_fx.copy(pos).setY(0.3), 1, 0x80e0ff, 2);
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
  if (moving) env.spend((env.moveDrainMul ?? 1) * def.moveDrain * Math.min(1, speed / def.maxSpeed) * dt);
  updateLastSafe(def, s, pos, env);

  return result(speed, def.maxSpeed, moving, s.abilityT > 0, started, iFrames, s.heading, false);
}

// ------------------------------------------------------------------ tracked
/**
 * Tank: a speed scalar along the heading. Heading turns toward the input at `turnRate`.
 * Linear (not exponential) accel/decel keeps the speed steady; turning barely costs speed.
 * Rolls over `low` / `debris` (crushing debris), never through `solid` / `gap`.
 * Ram: short fixed-direction charge that crushes scrap and lets the owner shove robots (env.onRam).
 */
function stepTracked(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  s.abilityCd -= dt;
  let started = false;
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;
  const maxSpeed = def.maxSpeed * input.speedMul * rough;

  let hx = Math.sin(s.heading), hz = Math.cos(s.heading);
  // Speed derived from velocity so external resets (vel.set(0,0,0)) work.
  let speed = Math.max(0, s.vel.x * hx + s.vel.z * hz);

  if (input.ability && !input.locked && s.abilityCd <= 0 && s.abilityT <= 0) {
    abilityDirOf(input, mv, s.abilityDir);
    s.heading = yawOf(s.abilityDir.x, s.abilityDir.z);
    s.abilityT = def.ability.duration;
    s.abilityCd = def.ability.cooldown;
    env.spend(def.ability.energy);
    started = true;
    env.effects.ringPulse(pos, 0xd0a020, 1.7, 0.3);
    env.effects.sparks(_fx.copy(pos).setY(0.3), 8, 0xffc060, 5);
  }

  const ramming = s.abilityT > 0;
  if (ramming) {
    s.abilityT -= dt;
    hx = s.abilityDir.x; hz = s.abilityDir.z;
    speed = def.ability.speed;
    env.onRam?.(s.abilityDir);
    if (chance(25, dt)) env.effects.sparks(_fx.set(pos.x + hx * env.radius, 0.25, pos.z + hz * env.radius), 2, 0xffc060, 4);
    if (s.abilityT <= 0) speed = Math.min(speed, maxSpeed);
  } else if (moving) {
    const diff = angleDiff(s.heading, yawOf(mv.x, mv.z));
    const step = clamp(diff, -def.turnRate * dt, def.turnRate * dt);
    s.heading += step;
    speed *= Math.exp(-def.turnPenalty * Math.abs(step));
    hx = Math.sin(s.heading); hz = Math.cos(s.heading);
    // Pivot nearly in place when the input is behind; full speed within 90 degrees.
    const ad = Math.abs(diff);
    const target = maxSpeed * (ad <= Math.PI / 2 ? 1 : Math.max(0.25, 1 + Math.cos(ad)));
    if (speed < target) speed = Math.min(target, speed + def.accel * dt);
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
      if (!ramming) speed *= Math.pow(0.75, crushed);
      env.effects.sparks(_fx.set(pos.x + hx * env.radius, 0.3, pos.z + hz * env.radius), 6, 0xffb040, 5);
    }
  }

  const hits = resolveCircle(pos, env.radius, env.terrain.boxes, groundBlocks(def));
  if (hits) {
    // Keep only the progress actually made along the heading (head-on stops, scraping keeps most).
    const along = ((pos.x - _prev.x) * hx + (pos.z - _prev.z) * hz) / Math.max(dt, 1e-5);
    if (along < speed) speed = Math.max(0, along);
    if (ramming && speed < def.ability.speed * 0.3) {
      // Ram slammed into a wall: end the charge with a bang.
      s.abilityT = 0;
      env.effects.sparks(_fx.set(pos.x + hx * env.radius, 0.4, pos.z + hz * env.radius), 12, 0xffd060, 6);
      env.effects.flash(_fx, 0xffe0a0, 0.5, 0.08);
    }
  }

  s.vel.set(hx * speed, 0, hz * speed);
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * clamp(speed / def.maxSpeed, 0, 1) * dt);
  updateLastSafe(def, s, pos, env);

  return result(speed, def.maxSpeed, moving, s.abilityT > 0, started, 0, s.heading, true);
}

// ------------------------------------------------------------------ wheeled
/**
 * Simplified vehicle: a speed scalar along the heading; the heading turns toward the input at
 * `turnRate` (quicker when slow). Each radian turned costs `turnPenalty` of the speed (exp form, so it
 * is frame-rate independent). A near-reverse input brakes hard while swinging around.
 * Rough ground and wall scraping slow it. Nitro: max speed x ability.speed for ability.duration.
 */
function stepWheeled(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  s.abilityCd -= dt;
  let started = false;
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const rough = env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1;

  let hx = Math.sin(s.heading), hz = Math.cos(s.heading);
  let speed = Math.max(0, s.vel.x * hx + s.vel.z * hz);

  if (input.ability && !input.locked && s.abilityCd <= 0 && s.abilityT <= 0) {
    s.abilityT = def.ability.duration;
    s.abilityCd = def.ability.cooldown;
    s.abilityDir.set(hx, 0, hz);
    env.spend(def.ability.energy);
    started = true;
    speed += def.maxSpeed * 0.25; // kick
    env.effects.flash(_fx.set(pos.x - hx * 0.8, 0.5, pos.z - hz * 0.8), 0xff8040, 0.6, 0.1);
    env.effects.ringPulse(pos, 0xff6030, 1.6, 0.3);
  }
  const nitro = s.abilityT > 0;
  if (nitro) s.abilityT -= dt;

  const maxSpeed = def.maxSpeed * input.speedMul * rough * (nitro ? def.ability.speed : 1);
  let turned = 0;
  if (moving) {
    const diff = angleDiff(s.heading, yawOf(mv.x, mv.z));
    const ad = Math.abs(diff);
    const slow = 1 - clamp(speed / def.maxSpeed, 0, 1);
    let rate = def.turnRate * (1 + 1.5 * slow);
    const reverse = ad > 2.2; // ~126 deg: brake and swing around
    if (reverse) {
      rate *= 1.3;
      speed = Math.max(0, speed - (def.decel + def.accel) * dt);
    }
    turned = clamp(diff, -rate * dt, rate * dt);
    s.heading += turned;
    speed *= Math.exp(-def.turnPenalty * Math.abs(turned));
    hx = Math.sin(s.heading); hz = Math.cos(s.heading);
    if (!reverse) {
      const target = ad > Math.PI / 2 ? maxSpeed * 0.5 : maxSpeed;
      // Little throttle until roughly lined up, so a sharp turn really costs speed before re-accelerating.
      const throttle = ad < 0.35 ? 1 : 0.15;
      if (speed < target) speed = Math.min(target, speed + def.accel * throttle * (nitro ? 1.6 : 1) * dt);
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

  // effects: skid sparks on hard turns, dust at speed, nitro trail
  const turnRate = Math.abs(turned) / Math.max(dt, 1e-5);
  if (turnRate > 2.5 && speed > 4 && chance(30, dt)) {
    const side = turned > 0 ? -1 : 1; // outer rear wheel
    env.effects.sparks(_fx.set(pos.x - hx * 0.55 + hz * 0.6 * side, 0.1, pos.z - hz * 0.55 - hx * 0.6 * side), 2, 0xffc060, 3);
  }
  if (speed > def.maxSpeed * 0.7 && chance(10, dt)) env.effects.sparks(_fx.set(pos.x - hx * 0.7, 0.1, pos.z - hz * 0.7), 1, 0x8a8070, 1.5);
  if (nitro && chance(35, dt)) env.effects.sparks(_fx.set(pos.x - hx * 0.85, 0.45, pos.z - hz * 0.85), 2, 0xff7030, 2.5);

  s.vel.set(hx * speed, 0, hz * speed);
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * clamp(speed / def.maxSpeed, 0, 1) * dt);
  updateLastSafe(def, s, pos, env);

  return result(speed, def.maxSpeed, moving, nitro && s.abilityT > 0, started, 0, s.heading, true);
}

// ------------------------------------------------------------------ thruster
/** Peak lift of the boost arc (m). Collision during the whole hop uses airBlocks(BOOST_PEAK). */
const BOOST_PEAK = 1.5;
const BOOST_FILTER = airBlocks(BOOST_PEAK);
/** Extra glide time when the boost would land on something (s). */
const GLIDE_MAX = 0.5;
const GLIDE_LIFT = 1.1;
const GLIDE_SPEED = 0.6; // x ability.speed
/** Fraction of the sine arc used, so the boost ends a little above ground (then drops if valid). */
const ARC_END = 0.88;
const DESCEND_RATE = 9; // m/s

const PH_GROUND = 0, PH_BOOST = 1, PH_GLIDE = 2;

/**
 * Hover chassis. Ground: floaty inertial movement (velocity approaches the target at a limited
 * accel), blocked like a biped. Boost: fixed-direction burst on an airborne arc that only collides
 * with tall solid walls, so it clears low walls, debris and gaps. Landing is validated: if the
 * end point overlaps a ground blocker it glides on for up to GLIDE_MAX, then falls back to lastSafe.
 */
function stepThruster(def: LegsStats, s: LocoState, pos: THREE.Vector3, input: LocoInput, env: LocoEnv, dt: number): LocoResult {
  s.abilityCd -= dt;
  let started = false;
  const d = s.data;
  let phase = d.phase ?? PH_GROUND;
  const mv = input.locked ? ZERO : input.move;
  const moving = mv.lengthSq() > 0;
  const boxes = env.terrain.boxes;

  if (phase === PH_GROUND && s.airborne <= 0 && input.ability && !input.locked && s.abilityCd <= 0) {
    abilityDirOf(input, mv, s.abilityDir);
    s.abilityT = def.ability.duration;
    s.abilityCd = def.ability.cooldown;
    env.spend(def.ability.energy);
    started = true;
    phase = PH_BOOST;
    d.boostT = 0;
    s.heading = yawOf(s.abilityDir.x, s.abilityDir.z);
    env.effects.ringPulse(pos, 0x40c0ff, 1.8, 0.3);
    env.effects.sparks(_fx.copy(pos).setY(0.15), 10, 0x80d0ff, 5);
  }

  if (phase === PH_BOOST) {
    d.boostT = (d.boostT ?? 0) + dt;
    const u = Math.min(1, d.boostT / def.ability.duration);
    s.abilityT = def.ability.duration - d.boostT;
    // sqrt(sin) arc: rises fast, so it is already high when it reaches a wall right in front
    s.airborne = BOOST_PEAK * Math.sqrt(Math.max(0, Math.sin(Math.PI * ARC_END * u)));
    const sp = def.ability.speed * (1 - 0.3 * u * u);
    s.vel.copy(s.abilityDir).multiplyScalar(sp);
    pos.addScaledVector(s.vel, dt);
    resolveCircle(pos, env.radius, boxes, BOOST_FILTER);
    if (chance(30, dt)) env.effects.sparks(_fx.set(pos.x - s.abilityDir.x * 0.5, s.airborne + 0.4, pos.z - s.abilityDir.z * 0.5), 2, 0x80d0ff, 2);
    if (u >= 1) {
      if (onGroundValid(def, pos, env)) phase = land(def, s);
      else { phase = PH_GLIDE; d.glideT = 0; }
    }
  } else if (phase === PH_GLIDE) {
    d.glideT = (d.glideT ?? 0) + dt;
    s.abilityT = Math.max(dt, GLIDE_MAX - d.glideT);
    s.airborne = damp(s.airborne, GLIDE_LIFT, 10, dt);
    s.vel.copy(s.abilityDir).multiplyScalar(def.ability.speed * GLIDE_SPEED);
    pos.addScaledVector(s.vel, dt);
    resolveCircle(pos, env.radius, boxes, BOOST_FILTER);
    if (chance(30, dt)) env.effects.sparks(_fx.set(pos.x, s.airborne + 0.2, pos.z), 1, 0x80d0ff, 2);
    if (onGroundValid(def, pos, env)) {
      phase = land(def, s);
    } else if (d.glideT >= GLIDE_MAX) {
      // No valid landing: thrusters pull back to the last safe spot.
      env.effects.ringPulse(pos, 0x40c0ff, 1.2, 0.25);
      env.effects.sparks(_fx.copy(pos).setY(0.8), 8, 0x80d0ff, 4);
      pos.copy(s.lastSafe);
      s.vel.set(0, 0, 0);
      s.airborne = 0;
      s.abilityT = 0;
      phase = PH_GROUND;
      env.effects.ringPulse(pos, 0x40c0ff, 1.8, 0.3);
      env.effects.flash(_fx.copy(pos).setY(0.6), 0xa0e8ff, 0.6, 0.1);
    }
  } else {
    // Ground (and the short drop after a valid landing).
    s.abilityT = 0;
    const maxSpeed = def.maxSpeed * input.speedMul * (env.terrain.isRough(pos.x, pos.z) ? def.roughMul : 1);
    const tx = mv.x * maxSpeed - s.vel.x, tz = mv.z * maxSpeed - s.vel.z;
    const dv = Math.hypot(tx, tz);
    const maxDv = (moving ? def.accel : def.decel) * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    s.vel.x += tx * k;
    s.vel.z += tz * k;
    _prev.copy(pos);
    pos.addScaledVector(s.vel, dt);
    if (resolveCircle(pos, env.radius, boxes, groundBlocks(def))) {
      // slide along the wall: keep only the motion actually made
      const inv = 1 / Math.max(dt, 1e-5);
      s.vel.set((pos.x - _prev.x) * inv, 0, (pos.z - _prev.z) * inv);
    }
    if (s.airborne > 0) {
      s.airborne = Math.max(0, s.airborne - DESCEND_RATE * dt);
      if (s.airborne === 0) {
        env.effects.ringPulse(pos, 0x40c0ff, 1.5, 0.3);
        env.effects.sparks(_fx.copy(pos).setY(0.1), 8, 0x80d0ff, 4);
      }
    }
    const sp = Math.hypot(s.vel.x, s.vel.z);
    if (sp > 0.4) s.heading = yawOf(s.vel.x, s.vel.z);
    else if (moving) s.heading = yawOf(mv.x, mv.z);
  }
  d.phase = phase;

  const speed = Math.hypot(s.vel.x, s.vel.z);
  env.spend((env.moveDrainMul ?? 1) * def.moveDrain * clamp(speed / def.maxSpeed, 0, 1) * dt);
  if (phase === PH_GROUND) updateLastSafe(def, s, pos, env);

  const active = phase !== PH_GROUND;
  return result(speed, def.maxSpeed, moving, active, started, 0, s.heading, false);
}

/** Valid touchdown: carry some momentum, then the ground branch drops the remaining lift. */
function land(def: LegsStats, s: LocoState) {
  s.vel.copy(s.abilityDir).multiplyScalar(def.maxSpeed);
  s.abilityT = 0;
  return PH_GROUND;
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
