import * as THREE from 'three';
import { SOVEREIGN } from '../../../config/bosses';
import { newArmPose, type ArmPose, type BodyAnimator, type RigClip } from '../../contract';
import type { RobotRig } from '../../rig';
import { SOV_ARM, copyHand, lerpHand, newHandPose, type HandCtl, type HandPose } from './sov_arm';
import type { Coat } from './sov_coat';
import { armIK, copyPose, ease, easeInC, easeOutC, gauss, lerp, lerpPose } from './sov_kit';

/**
 * Sovereign animator (Agent B): idle + named clips (contract.ts RigClip) -> arm poses, finger poses,
 * spine / head offsets, palm / blade / orb glows, hover request for the legs and the coat.
 *
 * - Every clip is a pure function of (name, phase, k, dir) plus the rig clock (idle breathing), so a
 *   cutscene can replay the same clips. Phase ends are continuous: wind k=1 = hold = strike k=0,
 *   strike k=1 = recover k=0, recover k=1 = idle. Any other change (clip switched / interrupted /
 *   cleared) blends from the last output over BLEND s.
 * - Arm targets are authored in UPPER space (forward = aim) and converted into spine space with the
 *   clip's own spine offsets, then solved by 2-bone IK (sov_kit armIK). Spine / head offsets are ADDED
 *   to the rig's body pose (bodyPose writes them absolutely every frame).
 * - Palm beam / sweep / volley / strike use the RIGHT arm (armR); charge uses both palms.
 *   sweepBeam: the palm direction sweeps ±60° around the aim (SOVEREIGN.sweepBeam.arcDeg 120) during
 *   strike, dir +1 = from the robot's right to its left. strike: the blade-hand tip sweeps ±65°
 *   (arcDeg 130) from the right to the left. volley: SOVEREIGN.volley.count finger flicks spread over
 *   ONE strike phase.
 * - Nothing runs while rig.limp (the rig skips the animator); glows fade by themselves (stamps).
 */

type V3 = [number, number, number];

interface ArmSpec { t: V3; pole: V3; w: number; tw: number }

export interface Frame {
  L: ArmPose; R: ArmPose; hL: HandPose; hR: HandPose;
  /** spine additive rotation (x = lean forward, y = twist: + turns the right shoulder forward, z = roll) */
  sx: number; sy: number; sz: number;
  /** upper body height offset */
  lift: number;
  /** head additive pitch (+ = look down) / yaw */
  hx: number; hy: number;
  orb: number;
  hover: number;
  flare: number;
}

const newFrame = (): Frame => ({
  L: newArmPose(), R: newArmPose(), hL: newHandPose(), hR: newHandPose(),
  sx: 0, sy: 0, sz: 0, lift: 0, hx: 0, hy: 0, orb: 0, hover: 0, flare: 0,
});

function copyFrame(a: Frame, o: Frame) {
  copyPose(a.L, o.L); copyPose(a.R, o.R); copyHand(a.hL, o.hL); copyHand(a.hR, o.hR);
  o.sx = a.sx; o.sy = a.sy; o.sz = a.sz; o.lift = a.lift; o.hx = a.hx; o.hy = a.hy;
  o.orb = a.orb; o.hover = a.hover; o.flare = a.flare;
  return o;
}

function mixFrame(a: Frame, b: Frame, t: number, o: Frame) {
  lerpPose(a.L, b.L, t, o.L); lerpPose(a.R, b.R, t, o.R);
  lerpHand(a.hL, b.hL, t, o.hL); lerpHand(a.hR, b.hR, t, o.hR);
  o.sx = lerp(a.sx, b.sx, t); o.sy = lerp(a.sy, b.sy, t); o.sz = lerp(a.sz, b.sz, t);
  o.lift = lerp(a.lift, b.lift, t); o.hx = lerp(a.hx, b.hx, t); o.hy = lerp(a.hy, b.hy, t);
  o.orb = lerp(a.orb, b.orb, t); o.hover = lerp(a.hover, b.hover, t); o.flare = lerp(a.flare, b.flare, t);
  return o;
}

// ------------------------------------------------------------------ layout (shared with sovereign.ts)
export const SOV_LAYOUT = {
  hipHeight: 1.38,
  head: new THREE.Vector3(0, 0.9, 0),
  core: new THREE.Vector3(0, 0.5, 0.02),
  armL: new THREE.Vector3(0.3, 0.7, -0.01),
  armR: new THREE.Vector3(-0.3, 0.7, -0.01),
  back: new THREE.Vector3(0, 0.45, -0.18),
};
const SH = { L: SOV_LAYOUT.armL, R: SOV_LAYOUT.armR };

// ------------------------------------------------------------------ hands
const H = (c: [number, number, number, number], spread: number, thumb: number, glow = 0, blade = 0): HandPose => ({ c, spread, thumb, glow, blade });
const RELAX = H([0.26, 0.32, 0.4, 0.48], 0.1, 0.3);
const SOFT = H([0.1, 0.16, 0.24, 0.32], 0.24, 0.12);
const OPEN = H([-0.08, -0.06, -0.04, -0.02], 0.42, 0.0, 0.55);
const OPEN_HOT = H([-0.1, -0.08, -0.05, -0.03], 0.46, 0.0, 1);
const LOADED = H([0.62, 0.66, 0.7, 0.75], 0.05, 0.55, 0.35);
const CRADLE = H([0.4, 0.44, 0.48, 0.52], 0.2, 0.22, 0.4);
const GRIP = H([0.6, 0.66, 0.7, 0.74], 0.0, 0.62);
const BLADE = H([0.0, 0.0, 0.02, 0.04], -0.07, 0.9, 0.2, 1);
const POISE = H([0.05, 0.14, 0.24, 0.36], 0.3, 0.1);

// ------------------------------------------------------------------ IK in upper space
const _q = new THREE.Quaternion();
const _eu = new THREE.Euler();
const _t = new THREE.Vector3();
const _p = new THREE.Vector3();

/** Solves one arm: target / pole in upper space, given the frame's spine offsets. */
function solve(side: 1 | -1, s: ArmSpec, f: Frame, out: ArmPose) {
  _q.setFromEuler(_eu.set(f.sx, f.sy, f.sz)).invert();
  _t.set(s.t[0], s.t[1] - f.lift, s.t[2]).applyQuaternion(_q);
  _p.set(s.pole[0], s.pole[1], s.pole[2]).applyQuaternion(_q);
  armIK(side, side > 0 ? SH.L : SH.R, SOV_ARM.upperLen, SOV_ARM.foreLen, _t, _p, out);
  out.wrist = s.w;
  out.wristTwist = side * s.tw;
  return out;
}

interface KeySpec {
  L: ArmSpec; R: ArmSpec; hL?: HandPose; hR?: HandPose;
  sx?: number; sy?: number; sz?: number; lift?: number; hx?: number; hy?: number;
  orb?: number; hover?: number; flare?: number;
}

function key(k: KeySpec): Frame {
  const f = newFrame();
  f.sx = k.sx ?? 0; f.sy = k.sy ?? 0; f.sz = k.sz ?? 0; f.lift = k.lift ?? 0; f.hx = k.hx ?? 0; f.hy = k.hy ?? 0;
  f.orb = k.orb ?? 0; f.hover = k.hover ?? 0; f.flare = k.flare ?? 0;
  solve(1, k.L, f, f.L);
  solve(-1, k.R, f, f.R);
  copyHand(k.hL ?? RELAX, f.hL);
  copyHand(k.hR ?? RELAX, f.hR);
  return f;
}

const HALF = Math.PI / 2;
// idle: regal, restrained. Left forearm resting across the front of the waist, right arm long by the side.
const IDLE_L: ArmSpec = { t: [0.075, 0.15, 0.22], pole: [1, -0.5, -0.5], w: 0.1, tw: -0.25 };
const IDLE_R: ArmSpec = { t: [-0.35, -0.13, 0.1], pole: [-0.25, 0, -1], w: 0.14, tw: HALF };
const IDLE = key({ L: IDLE_L, R: IDLE_R, hL: SOFT, hR: RELAX });

const K = {
  // shed: hands to the clasp -> coat swept off the shoulders and back -> settle
  shedW: key({ L: { t: [0.1, 0.62, 0.26], pole: [1, -0.6, -0.2], w: -0.5, tw: -0.9 }, R: { t: [-0.1, 0.62, 0.26], pole: [-1, -0.6, -0.2], w: -0.5, tw: -0.9 }, hL: GRIP, hR: GRIP, hx: 0.22, sx: 0.04 }),
  shedS1: key({ L: { t: [0.66, 0.72, -0.08], pole: [0.3, -1, -0.4], w: -0.1, tw: 0.4 }, R: { t: [-0.66, 0.72, -0.08], pole: [-0.3, -1, -0.4], w: -0.1, tw: 0.4 }, hL: SOFT, hR: SOFT, sx: -0.08, hx: -0.12, lift: 0.02 }),
  shedS: key({ L: { t: [0.5, 0.0, -0.3], pole: [0.4, 0.2, -1], w: 0.3, tw: 0.2 }, R: { t: [-0.5, 0.0, -0.3], pole: [-0.4, 0.2, -1], w: 0.3, tw: 0.2 }, hL: SOFT, hR: SOFT, sx: -0.05, hx: -0.08 }),
  // turn: head leads, arms open like a dancer, cloth flares
  turnW: key({ L: IDLE_L, R: { t: [-0.45, 0.05, 0.12], pole: [-0.3, 0, -1], w: 0.1, tw: HALF }, hL: SOFT, hR: SOFT, sx: 0.02 }),
  turnS: key({ L: { t: [0.72, 0.42, 0.1], pole: [0.2, -1, -0.5], w: -0.2, tw: 0.3 }, R: { t: [-0.72, 0.42, 0.1], pole: [-0.2, -1, -0.5], w: -0.2, tw: 0.3 }, hL: SOFT, hR: SOFT, lift: 0.03, flare: 1, sx: -0.03 }),
  // stance: gather low -> rise into the poise (right palm forward, left hand back by the hip)
  stanceW: key({ L: { t: [0.3, 0.05, 0.12], pole: [0.4, 0, -1], w: 0.2, tw: HALF }, R: { t: [-0.3, 0.05, 0.12], pole: [-0.4, 0, -1], w: 0.2, tw: HALF }, hL: RELAX, hR: RELAX, lift: -0.05, sx: 0.1, hx: 0.15 }),
  stanceS: key({ L: { t: [0.42, 0.12, -0.14], pole: [0.3, 0.1, -1], w: 0.35, tw: 0.9 }, R: { t: [-0.16, 0.6, 0.62], pole: [-0.6, -1, -0.2], w: -0.9, tw: 0.15 }, hL: POISE, hR: POISE, sy: 0.18, sx: 0.04, lift: 0.01, hy: -0.12 }),
  // palm beam (right)
  // Phase 9: readable, elegant draw - right palm drawn back beside the shoulder, torso twisted back,
  // left hand opening out for balance; the strike pushes the palm forward into palmS
  palmW: key({ L: { t: [0.5, 0.3, 0.14], pole: [0.3, -1, -0.4], w: -0.15, tw: 0.5 }, R: { t: [-0.24, 0.8, 0.22], pole: [-0.7, -1, -0.4], w: -1.25, tw: 0 }, hL: SOFT, hR: OPEN, sy: -0.16, hy: 0.1, sx: -0.03, lift: 0.01 }),
  palmS: key({ L: { t: [0.38, 0.08, -0.04], pole: [0.3, 0, -1], w: 0.25, tw: 1.1 }, R: { t: [-0.08, 0.67, 0.93], pole: [-0.3, -1, 0], w: -1.4, tw: 0 }, hL: POISE, hR: OPEN_HOT, sy: 0.22, hy: -0.2, sx: -0.02 }),
  // volley (right): hand raised close, palm out, fingers loaded
  volleyW: key({ L: { t: [0.3, 0.12, 0.12], pole: [0.4, 0, -1], w: 0.15, tw: 1.1 }, R: { t: [-0.16, 0.72, 0.62], pole: [-0.7, -1, -0.1], w: -1.3, tw: 0 }, hL: POISE, hR: LOADED, sy: 0.16, hy: -0.14 }),
  // charge: two-hand gather in front of the chest -> release push
  chargeW0: key({ L: { t: [0.16, 0.5, 0.36], pole: [1, -0.7, -0.3], w: -0.35, tw: 1.25 }, R: { t: [-0.16, 0.5, 0.36], pole: [-1, -0.7, -0.3], w: -0.35, tw: 1.25 }, hL: CRADLE, hR: CRADLE, sx: 0.06, hx: 0.12, lift: -0.02, orb: 0.15 }),
  chargeW1: key({ L: { t: [0.11, 0.58, 0.4], pole: [1, -0.8, -0.2], w: -0.45, tw: 1.3 }, R: { t: [-0.11, 0.58, 0.4], pole: [-1, -0.8, -0.2], w: -0.45, tw: 1.3 }, hL: { ...CRADLE, glow: 1 }, hR: { ...CRADLE, glow: 1 }, sx: 0.1, hx: 0.16, lift: -0.05, orb: 1 }),
  chargeS: key({ L: { t: [0.07, 0.62, 0.82], pole: [0.6, -1, 0], w: -1.35, tw: 0 }, R: { t: [-0.07, 0.62, 0.82], pole: [-0.6, -1, 0], w: -1.35, tw: 0 }, hL: OPEN_HOT, hR: OPEN_HOT, sx: -0.06, lift: 0.0, orb: 0 }),
  chargeR: key({ L: { t: [0.34, 0.0, 0.14], pole: [0.3, 0, -1], w: 0.2, tw: HALF }, R: { t: [-0.34, 0.0, 0.14], pole: [-0.3, 0, -1], w: 0.2, tw: HALF }, hL: RELAX, hR: RELAX, sx: 0.12, hx: 0.3, lift: -0.04 }),
  // blade-hand strike (right): wind high right
  strikeW: key({ L: { t: [0.3, 0.2, 0.2], pole: [0.5, -0.2, -1], w: 0.15, tw: 1.1 }, R: { t: [-0.72, 1.0, -0.08], pole: [-0.4, -0.6, -1], w: 0.2, tw: 0.15 }, hL: POISE, hR: BLADE, sy: -0.32, hy: 0.3, sx: 0.02 }),
  // hover glide: arms out and a little back, leaning into the glide
  hover: key({ L: { t: [0.62, 0.22, -0.2], pole: [0.2, -1, -0.3], w: 0.25, tw: 0.25 }, R: { t: [-0.62, 0.22, -0.2], pole: [-0.2, -1, -0.3], w: 0.25, tw: 0.25 }, hL: SOFT, hR: SOFT, sx: 0.14, hx: -0.12, hover: 1 }),
  // stagger peak: knocked back, arms flung forward-out
  stagger: key({ L: { t: [0.55, 0.3, 0.28], pole: [0.3, -1, -0.4], w: -0.3, tw: 0.6 }, R: { t: [-0.55, 0.3, 0.28], pole: [-0.3, -1, -0.4], w: -0.3, tw: 0.6 }, hL: OPEN, hR: OPEN, sx: -0.26, hx: -0.28, sz: 0.06, lift: -0.03 }),
};
K.hover.hL.glow = 0; K.hover.hR.glow = 0;
K.stagger.hL.glow = 0; K.stagger.hR.glow = 0;

// ------------------------------------------------------------------ per-rig state
interface SovState {
  out: Frame;
  from: Frame;
  tmp: Frame;
  tmp2: Frame;
  /** cache key of `out` */
  stamp: string;
  lastClip: RigClip | null;
  lastName: string | null;
  lastPhase: string | null;
  blendAt: number;
  blendDur: number;
  // coat
  coatLatched: boolean;
  lastCoat: number;
  lastPos: THREE.Vector3 | null;
  lagX: number; lagZ: number; flare: number; lastYaw: number;
}
const STATES = new WeakMap<RobotRig, SovState>();
function stateOf(rig: RobotRig): SovState {
  let s = STATES.get(rig);
  if (!s) {
    s = {
      out: copyFrame(IDLE, newFrame()), from: copyFrame(IDLE, newFrame()), tmp: newFrame(), tmp2: newFrame(),
      stamp: '', lastClip: null, lastName: null, lastPhase: null, blendAt: -9, blendDur: 0.2,
      coatLatched: false, lastCoat: 1, lastPos: null, lagX: 0, lagZ: 0, flare: 0, lastYaw: 0,
    };
    STATES.set(rig, s);
  }
  return s;
}

const NEXT: Record<string, string[]> = { wind: ['hold', 'strike'], hold: ['strike'], strike: ['recover'], recover: [] };
const BLEND = 0.2;

/** Idle with breathing / tiny life (rig clock). */
function idleFrame(t: number, o: Frame) {
  copyFrame(IDLE, o);
  const b = Math.sin(t * 1.5);
  o.sx += 0.012 * b;
  o.hx += -0.01 * b + 0.025 * Math.sin(t * 0.23);
  o.hy += 0.06 * Math.sin(t * 0.17) * Math.sin(t * 0.41);
  o.L.shoulderPitch += 0.015 * b;
  o.R.shoulderPitch += 0.02 * Math.sin(t * 1.5 + 0.7);
  o.R.elbow += -0.03 * (0.5 + 0.5 * Math.sin(t * 0.9));
  o.hR.c[0] += 0.05 * Math.sin(t * 0.7); o.hR.c[3] += 0.04 * Math.sin(t * 0.6 + 1);
  return o;
}

/** wind / hold / strike / recover around three keys (I -> W -> S -> I). */
function threeKey(c: RigClip, I: Frame, W: Frame, S: Frame, o: Frame, curveS = ease) {
  switch (c.phase) {
    case 'wind': return mixFrame(I, W, ease(c.k), o);
    case 'hold': return copyFrame(W, o);
    case 'strike': return mixFrame(W, S, curveS(c.k), o);
    default: return mixFrame(S, I, ease(c.k), o);
  }
}

/** Single-envelope reactions (stagger / hover): 0 -> 1 -> 0 over whatever phases gameplay uses. */
function envelope(c: RigClip, attack = 0.18): number {
  switch (c.phase) {
    case 'wind': return ease(c.k);
    case 'hold': return 1;
    case 'strike': return c.k < attack ? easeOutC(c.k / attack) : 1 - ease((c.k - attack) / (1 - attack));
    default: return 1 - ease(c.k);
  }
}

const _arm: ArmSpec = { t: [0, 0, 0], pole: [0, 0, 0], w: 0, tw: 0 };
function sweepSpec(a: number, h: number, reach: number, w: number, pole: V3): ArmSpec {
  // right shoulder in upper space; direction a (rad, + toward the robot's left)
  const sx = SH.R.x, sy = SH.R.y, sz = SH.R.z;
  _arm.t = [sx + Math.sin(a) * reach + 0.1, sy + h, sz + Math.cos(a) * reach];
  _arm.pole = pole;
  _arm.w = w;
  _arm.tw = 0;
  return _arm;
}

function evalClip(rig: RobotRig, c: RigClip, o: Frame) {
  const t = rig.time;
  const I = idleFrame(t, stateOf(rig).tmp2);
  switch (c.name) {
    case 'shed': {
      if (c.phase === 'wind') return mixFrame(I, K.shedW, ease(c.k), o);
      if (c.phase === 'hold') return copyFrame(K.shedW, o);
      if (c.phase === 'strike') {
        return c.k < 0.35 ? mixFrame(K.shedW, K.shedS1, easeOutC(c.k / 0.35), o) : mixFrame(K.shedS1, K.shedS, ease((c.k - 0.35) / 0.65), o);
      }
      return mixFrame(K.shedS, I, ease(c.k), o);
    }
    case 'turn': {
      threeKey(c, I, K.turnW, K.turnS, o);
      const d = Math.sign(c.dir ?? 1) || 1;
      const lead = c.phase === 'wind' ? ease(c.k) : c.phase === 'hold' ? 1 : c.phase === 'strike' ? 1 - ease(c.k) : 0;
      o.hy += 0.45 * d * lead;
      o.sy += -0.12 * d * lead;
      if (c.phase === 'strike') o.flare = Math.sin(Math.PI * c.k);
      return o;
    }
    case 'stance': return threeKey(c, I, K.stanceW, K.stanceS, o);
    case 'palm': {
      threeKey(c, I, K.palmW, K.palmS, o, easeOutC);
      if (c.phase === 'strike') {
        // beam out: fingers tense, small tremor in the hand
        o.R.wrist += 0.02 * Math.sin(t * 47);
        o.R.shoulderPitch += 0.01 * Math.sin(t * 31);
        o.hR.glow = 1;
      }
      if (c.phase === 'wind') o.hR.glow = 0.15 + 0.6 * ease(c.k);
      return o;
    }
    case 'sweepBeam': {
      const d = Math.sign(c.dir ?? 1) || 1;
      const A = THREE.MathUtils.degToRad(SOVEREIGN.sweepBeam.arcDeg / 2);
      const a0 = -d * A, a1 = d * A;
      let a = a0, w = 0;
      if (c.phase === 'wind') { a = a0; w = ease(c.k); }
      else if (c.phase === 'hold') { a = a0; w = 1; }
      else if (c.phase === 'strike') { a = lerp(a0, a1, ease(c.k)); w = 1; }
      else { a = a1; w = 1 - ease(c.k); }
      const S = o; // the sweep frame is built in o, then blended with idle
      copyFrame(K.palmS, S);
      S.sy = a * 0.35;
      S.hy = -a * 0.15;
      solve(-1, sweepSpec(a, -0.04, 0.9, -1.38, [-0.3, -1, 0]), S, S.R);
      solve(1, { t: [0.4, 0.1, -0.08 + 0.05 * Math.sin(a)], pole: [0.3, 0, -1], w: 0.2, tw: 1.1 }, S, S.L);
      S.hR.glow = c.phase === 'strike' ? 1 : 0.2 + 0.7 * w;
      return mixFrame(I, S, w, o);
    }
    case 'volley': {
      const n = Math.max(1, SOVEREIGN.volley.count);
      if (c.phase === 'wind') return mixFrame(I, K.volleyW, ease(c.k), o);
      if (c.phase === 'hold') return copyFrame(K.volleyW, o);
      if (c.phase === 'recover') return mixFrame(K.volleyW, I, ease(c.k), o);
      copyFrame(K.volleyW, o);
      const x = Math.min(n - 1e-4, c.k * n);
      const i = Math.floor(x), p = x - i;
      const flick = p < 0.22 ? easeOutC(p / 0.22) : 1 - ease((p - 0.22) / 0.78);
      const finger = [0, 1, 0, 2, 1, 0][i % 6];
      o.hR.c[finger] = lerp(o.hR.c[finger], -0.12, flick);
      o.hR.glow = 0.4 + 0.6 * flick;
      // tiny aim change per bolt and a kick of the hand
      o.R.shoulderYaw += 0.05 * Math.sin(i * 2.4);
      o.R.wrist += 0.12 * flick;
      o.R.elbow += 0.05 * flick;
      return o;
    }
    case 'charge': {
      if (c.phase === 'wind') {
        const k = c.k;
        if (k < 0.3) mixFrame(I, K.chargeW0, ease(k / 0.3), o);
        else mixFrame(K.chargeW0, K.chargeW1, ease((k - 0.3) / 0.7), o);
        // slow breath of the gathered energy
        o.L.elbow += 0.03 * Math.sin(t * 5) * k;
        o.R.elbow += 0.03 * Math.sin(t * 5 + 0.5) * k;
        return o;
      }
      if (c.phase === 'hold') return copyFrame(K.chargeW1, o);
      if (c.phase === 'strike') {
        mixFrame(K.chargeW1, K.chargeS, easeOutC(Math.min(1, c.k / 0.2)), o);
        o.L.wrist += 0.015 * Math.sin(t * 43); o.R.wrist += 0.015 * Math.sin(t * 41);
        o.sx -= 0.03 * gauss(c.k - 0.15, 0.1);
        return o;
      }
      // long exhausted recover: arms sink, head bows, then she straightens
      const k = c.k;
      if (k < 0.45) return mixFrame(K.chargeS, K.chargeR, ease(k / 0.45), o);
      return mixFrame(K.chargeR, I, ease((k - 0.45) / 0.55), o);
    }
    case 'strike': {
      const A = THREE.MathUtils.degToRad(SOVEREIGN.strike.arcDeg / 2);
      if (c.phase === 'wind') { mixFrame(I, K.strikeW, ease(c.k), o); o.hR.blade = easeInC(c.k); return o; }
      if (c.phase === 'hold') return copyFrame(K.strikeW, o);
      if (c.phase === 'strike') {
        // fast slash right -> left across the front, high -> chest height
        copyFrame(K.strikeW, o);
        const e = ease(c.k);
        const a = lerp(-A, A, e);
        o.sy = lerp(-0.32, 0.38, e);
        o.hy = lerp(0.3, -0.25, e);
        o.sx = 0.06 * Math.sin(Math.PI * c.k);
        solve(-1, sweepSpec(a, lerp(0.2, -0.12, e), 0.93, lerp(0.1, -0.15, e), [-0.2, -1, -0.4]), o, o.R);
        o.R.wristTwist = -1 * lerp(0.4, 1.2, e);
        o.hR.blade = 1;
        if (c.k < 0.04) mixFrame(K.strikeW, o, c.k / 0.04, o);
        return o;
      }
      // recover: from the end of the slash back to idle
      const e = ease(c.k);
      copyFrame(K.strikeW, o);
      o.sy = 0.38; o.hy = -0.25; o.sx = 0;
      solve(-1, sweepSpec(A, -0.12, 0.93, -0.15, [-0.2, -1, -0.4]), o, o.R);
      o.R.wristTwist = -1.2;
      o.hR.blade = 1;
      mixFrame(o, I, e, o);
      o.hR.blade = 1 - easeOutC(c.k * 1.6);
      return o;
    }
    case 'hover': {
      const w = c.phase === 'wind' ? ease(c.k) : c.phase === 'recover' ? 1 - ease(c.k) : 1;
      mixFrame(I, K.hover, w, o);
      // gentle glide sway
      o.sz += 0.03 * Math.sin(t * 3) * w;
      return o;
    }
    case 'stagger': {
      return mixFrame(I, K.stagger, envelope(c), o);
    }
    default:
      return copyFrame(I, o);
  }
}

/** Current output frame (cached per rig clock + clip state). */
function frameOf(rig: RobotRig): Frame {
  const s = stateOf(rig);
  const c = rig.clip;
  const stamp = `${rig.time.toFixed(5)}|${c ? `${c.name}:${c.phase}:${c.k.toFixed(4)}:${c.dir ?? ''}` : '-'}`;
  if (stamp === s.stamp) return s.out;
  s.stamp = stamp;
  // transition detection
  const name = c?.name ?? null, phase = c?.phase ?? null;
  const natural = name !== null && name === s.lastName && (phase === s.lastPhase || (s.lastPhase !== null && NEXT[s.lastPhase]?.includes(phase!)));
  const fromIdle = name !== null && s.lastName === null && phase === 'wind' && c!.k < 0.15;
  const toIdle = name === null && s.lastName !== null && s.lastPhase === 'recover';
  if (!natural && (name !== s.lastName || phase !== s.lastPhase) && !fromIdle && !toIdle) {
    copyFrame(s.out, s.from);
    s.blendAt = rig.time;
    s.blendDur = phase === 'strike' ? 0.06 : BLEND;
  }
  s.lastName = name;
  s.lastPhase = phase;
  const target = s.tmp;
  if (c) evalClip(rig, c, target);
  else idleFrame(rig.time, target);
  const b = s.blendDur > 0 ? (rig.time - s.blendAt) / s.blendDur : 1;
  if (b < 1) mixFrame(s.from, target, ease(Math.max(0, b)), s.out);
  else copyFrame(target, s.out);
  return s.out;
}

function handOf(rig: RobotRig, slot: 'armL' | 'armR'): HandCtl | null {
  return (rig.sockets[slot].model?.tool?.object.userData.sovHand as HandCtl | undefined) ?? null;
}

const _w = new THREE.Vector3();
const _w2 = new THREE.Vector3();
const _qi = new THREE.Quaternion();

/**
 * Sovereign BodyAnimator; `coat` / `orb` are this body's own nodes, `conduits` = the torso's glow /
 * energy materials (integrated core): they breathe slowly at rest and build up with every charge.
 */
export function sovereignAnimator(coat: Coat, orb: THREE.Mesh, torso: THREE.Object3D, conduits: THREE.MeshStandardMaterial[]): BodyAnimator {
  const orbMat = orb.material as THREE.MeshBasicMaterial;
  let charge = 0;
  return {
    arm(rig, slot, pose) {
      const f = frameOf(rig);
      copyPose(slot === 'armL' ? f.L : f.R, pose);
      const h = handOf(rig, slot);
      if (h) {
        copyHand(slot === 'armL' ? f.hL : f.hR, h.pose);
        h.apply();
      }
    },
    body(rig, dt) {
      const s = stateOf(rig);
      const f = frameOf(rig);
      rig.spine.rotation.x += f.sx;
      rig.spine.rotation.y += f.sy;
      rig.spine.rotation.z += f.sz;
      rig.upper.position.y += f.lift;
      rig.head.rotation.x += f.hx;
      rig.head.rotation.y += f.hy;
      // the generic core part (tier-5 reactor) is replaced by her integrated core: keep it hidden
      rig.sockets.core.mount.visible = false;
      // integrated core: conduit lines breathe at rest, build up with the charge (hand glow / gather)
      const want = Math.max(f.orb, f.hL.glow * 0.8, f.hR.glow * 0.8, rig.overdrive);
      charge = THREE.MathUtils.damp(charge, want, want > charge ? 6 : 2.5, dt);
      const pulse = 0.5 + 0.5 * Math.sin(rig.time * (1.3 + 6 * charge));
      for (let i = 0; i < conduits.length; i++) conduits[i].emissiveIntensity = (i ? 0.9 : 0.75) + 0.2 * pulse + charge * (i ? 2.4 : 1.8);
      // hover request for the legs
      const legs = rig.sockets.legs.model;
      if (legs) legs.object.userData.sovHover = { w: f.hover, t: rig.time };

      // charge orb between the palms
      if (f.orb > 0.01) {
        const pa = rig.sockets.armL.model?.muzzle, pb = rig.sockets.armR.model?.muzzle;
        if (pa && pb) {
          rig.root.updateMatrixWorld(true);
          pa.getWorldPosition(_w);
          pb.getWorldPosition(_w2);
          _w.add(_w2).multiplyScalar(0.5);
          torso.worldToLocal(_w);
          orb.position.copy(_w);
        }
        orb.visible = true;
        orb.scale.setScalar((0.25 + 0.75 * f.orb) * (1 + 0.06 * Math.sin(rig.time * 23)));
        orbMat.opacity = 0.35 + 0.6 * f.orb;
        orb.userData.stamp = performance.now();
      } else orb.visible = false;

      // ---- coat
      const c = rig.clip;
      const cv = rig.bodyState.coat ?? 1;
      if (cv >= 0.5 && s.lastCoat < 0.5) s.coatLatched = false; // put back on (restart / cutscene)
      s.lastCoat = cv;
      const shed = c?.name === 'shed';
      if (shed && c!.phase === 'wind' && c!.k < 0.1) s.coatLatched = false; // replay
      let release = 0, fall = 0, clasp = true;
      if (shed) {
        const k = c!.k;
        if (c!.phase === 'wind') clasp = k < 0.88;
        else if (c!.phase === 'hold') clasp = false;
        else if (c!.phase === 'strike') {
          clasp = false;
          release = easeOutC(k / 0.35);
          fall = Math.max(0, (k - 0.12) / 0.88);
          if (k >= 0.97) s.coatLatched = true;
        } else s.coatLatched = true;
      }
      const shedShowing = shed && (c!.phase === 'wind' || c!.phase === 'hold' || (c!.phase === 'strike' && c!.k < 0.97));
      const show = !s.coatLatched && (cv >= 0.5 || shedShowing);
      coat.group.visible = show;
      if (show) {
        // lag from the torso's world velocity (in torso space)
        torso.getWorldPosition(_w);
        if (s.lastPos && dt > 0) {
          _w2.subVectors(_w, s.lastPos).divideScalar(dt);
          if (_w2.lengthSq() > 400) _w2.set(0, 0, 0);
          torso.getWorldQuaternion(_qi).invert();
          _w2.applyQuaternion(_qi);
          s.lagX = THREE.MathUtils.damp(s.lagX, THREE.MathUtils.clamp(-_w2.x * 0.05, -0.25, 0.25), 6, dt);
          s.lagZ = THREE.MathUtils.damp(s.lagZ, THREE.MathUtils.clamp(-_w2.z * 0.05, -0.3, 0.3), 6, dt);
        }
        const yawRate = dt > 0 && s.lastPos ? Math.min(12, Math.abs(rig.upper.rotation.y - s.lastYaw) / dt) : 0;
        s.flare = THREE.MathUtils.damp(s.flare, Math.min(1, Math.max(f.flare, yawRate * 0.12)), 5, dt);
        const d = coat.drive;
        d.lagX = s.lagX; d.lagZ = s.lagZ; d.flare = s.flare;
        d.release = release; d.fall = fall; d.clasp = clasp;
        d.time = rig.time;
        d.floorY = -(rig.upper.position.y + rig.body.position.y);
        coat.update();
      }
      s.lastPos = (s.lastPos ?? new THREE.Vector3()).copy(torso.getWorldPosition(_w));
      s.lastYaw = rig.upper.rotation.y;
    },
  };
}
