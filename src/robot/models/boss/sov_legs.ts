import * as THREE from 'three';
import type { PartDef } from '../../../config/parts';
import type { RobotLook } from '../../contract';
import type { LegsAnim, LegsOut, PartModel } from '../../partModels';
import { V, cylX, frameSeg, plate, sph, torus } from '../bodyKit';
import { SOV_MATS, SpecialPalette, addMat, lathe } from './sov_kit';
import { band, gaussK, patch, tab } from './sov_shell';

/**
 * Sovereign legs (Agent B): long sculpted biped legs with heeled feet and heel hover emitters.
 * Gait logic adapted from legModels.ts biped (planted feet, 2-bone IK), retuned for long legs:
 * narrow "catwalk" foot placement, more hip sway / twist, a contrapposto idle (weight on one leg,
 * hip dropped, other foot forward and turned out), and a hover pose.
 *
 * Origin = ground under the robot, +Z forward. hipHeight 1.38 (normal biped 0.95).
 * Nodes: pelvis > hipL/R > kneeL/R > ankleL/R (rotation orders as the normal biped).
 * Hover: the sovereign animator writes `object.userData.sovHover = { w, t }` (w 0..1, t = rig time);
 * also any lift (a.airborne) blends the hover pose in. fx.hoverL / fx.hoverR = heel thrust flares.
 * Armour: pelvis (front / hips / rear, region legs), thigh / knee / shin per side, foot shells.
 */
export const SOV_LEGS = {
  hip: 1.38,
  thigh: 0.58,
  shin: 0.57,
  ankleH: 0.15,
  hipX: 0.11,
  strideBase: 0.8,
  stridePerSpeed: 0.38,
  strideMax: 3.2,
  sweepMax: 1.1,
  dutyWalk: 0.62,
  dutyRun: 0.4,
  liftBase: 0.11,
  liftPerSpeed: 0.025,
  minCadence: 1.0,
};

interface LegRig {
  side: 1 | -1;
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  px: number; pz: number; stance: boolean; sx0: number; sz0: number;
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const damp = (a: number, b: number, k: number, dt: number) => lerp(a, b, 1 - Math.exp(-k * dt));
const smooth = (t: number) => t * t * (3 - 2 * t);

type Region = 'legs' | 'legL' | 'legR';
const lt = (id: string, region: Region, zone: 'pelvis' | 'thigh' | 'shin' | 'foot', order = 0) => ({ id, region, zone, order });

/**
 * Phase 10A hook (set by hybrid/models/sovereign.ts): returns a dresser that puts the Blender GLB
 * exterior (same plate ids / zones / regions) on the leg nodes once they exist, or null = procedural
 * legs (switch off, kit missing). Gait, hover, flares and nodes are the same in both paths.
 */
export interface SovLegNodes { pelvis: THREE.Group; legs: { side: 1 | -1; hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group }[] }
export type SovLegsDresser = (look: RobotLook, pal: SpecialPalette) => ((n: SovLegNodes) => void) | null;
let legsDresser: SovLegsDresser | null = null;
export const setSovLegsDresser = (f: SovLegsDresser | null) => { legsDresser = f; };

export function buildSovLegs(_def: PartDef, look: RobotLook): PartModel {
  const B = SOV_LEGS;
  const pal = new SpecialPalette(look, SOV_MATS);
  const g = new THREE.Group();
  const h = B.hip, T = B.thigh, S = B.shin;
  const k = 'sov:legs';
  const hy = legsDresser?.(look, pal) ?? null;

  // ---------------------------------------------------------------- pelvis
  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.y = h;
  g.add(pelvis);
  // hip surface: waist -> wide hips -> under the seat (pelvis space, origin = waist joint)
  const HIP: [number, number][] = [[-0.27, 0.128], [-0.215, 0.162], [-0.15, 0.186], [-0.08, 0.178], [-0.01, 0.148], [0.05, 0.112]];
  const HZ = 0.74;
  const hr = (_p: number, y: number, dr = 0) => tab(HIP, y) + dr;
  if (!hy) {
  frameSeg(pelvis, pal, k + ':pelvisF', (b) => {
    b.add('inner', band((p, y) => hr(p, y, -0.016), -Math.PI, Math.PI, -0.26, 0.05, { zs: HZ, th: 0.008, nu: 24, nv: 8, bevel: 0 }), 0, 0, 0);
    b.add('frame', cylX(0.032, 0.27, 12), 0, -0.1, 0);
    b.add('trim', torus(0.074, 0.007, 6, 24), 0, 0.03, 0, Math.PI / 2, 0, 0, false, 1, HZ * 1.05, 1);
    b.add('glow', torus(0.066, 0.0035, 4, 24), 0, -0.012, 0, Math.PI / 2, 0, 0, false, 1, HZ * 1.08, 1);
    // hip joint discs (visible in the gap between the hip panels and the thighs)
    for (const sx of [1, -1]) {
      b.add('trim', cylX(0.05, 0.014, 20), sx * 0.155, -0.1, 0);
      b.add('gold', torus(0.04, 0.0035, 4, 20), sx * 0.163, -0.1, 0, 0, Math.PI / 2, 0, false);
    }
  });
  const yTop = (p: number) => 0.04 - 0.035 * Math.cos(p) * Math.cos(p) * (Math.cos(p) > 0 ? 1 : 0);
  plate(pelvis, pal, k + ':pF', V(0, -0.1, 0.12), lt('pelvis.F', 'legs', 'pelvis', 0), (b) => {
    // front V panel: its lower edge follows the leg crease (V), top edge under the waist lames
    const vLow = (p: number) => -0.2 + 0.11 * Math.abs(Math.sin(p)) / 0.73 - 0.035 * gaussK(p, 0.25);
    b.add('armor', band((p, y) => hr(p, y, 0.004), -0.82, 0.82, vLow, yTop, { zs: HZ, th: 0.013, nu: 14, nv: 8 }), 0, 0, 0);
    // gold V seam just above the lower edge
    b.add('gold', band((p, y) => hr(p, y, 0.0075), -0.8, 0.8, (p) => vLow(p) + 0.012, (p) => vLow(p) + 0.018, { zs: HZ, th: 0.004, nu: 16, nv: 1, bevel: 0 }), 0, 0, 0);
  });
  for (const sx of [1, -1] as const) {
    plate(pelvis, pal, k + ':hip' + sx, V(sx * 0.17, -0.11, 0), lt(sx > 0 ? 'hip.L' : 'hip.R', 'legs', 'pelvis', 1), (b) => {
      // side hip panel + a pearl lame layered over the hip joint
      const p0 = sx > 0 ? 0.86 : -2.2, p1 = sx > 0 ? 2.2 : -0.86;
      b.add('armor', band((p, y) => hr(p, y, 0.004), p0, p1, -0.2, yTop, { zs: HZ, th: 0.012, nu: 10, nv: 8 }), 0, 0, 0);
      const q0 = sx > 0 ? 1.12 : -2.0, q1 = sx > 0 ? 2.0 : -1.12;
      b.add('armor2', band((p, y) => hr(p, y, 0.016), q0, q1, -0.215, -0.07, { zs: HZ, th: 0.01, nu: 8, nv: 5 }), 0, 0, 0);
    });
  }
  plate(pelvis, pal, k + ':pB', V(0, -0.11, -0.12), lt('pelvis.B', 'legs', 'pelvis', 2), (b) => {
    b.add('armor', band((p, y) => hr(p, y, 0.004), 2.25, Math.PI * 2 - 2.25, -0.25, yTop, { zs: HZ, th: 0.012, nu: 12, nv: 8 }), 0, 0, 0);
  });
  } // procedural pelvis

  // ---------------------------------------------------------------- legs
  // radius profiles (local y along the bone, origin = joint)
  const TH: [number, number][] = [[-T + 0.06, 0.047], [-T * 0.82, 0.055], [-T * 0.55, 0.069], [-T * 0.3, 0.083], [-0.12, 0.09], [-0.04, 0.086]];
  const SHN: [number, number][] = [[-S + 0.05, 0.03], [-S * 0.8, 0.034], [-S * 0.55, 0.048], [-S * 0.32, 0.058], [-0.14, 0.055], [-0.06, 0.046]];
  const thr = (_p: number, y: number, dr = 0) => tab(TH, y) + dr;
  const shr = (_p: number, y: number, dr = 0) => tab(SHN, y) + dr;
  const legs: LegRig[] = [];
  const flares: THREE.Group[] = [];
  for (const side of [1, -1] as const) {
    const sfx = side > 0 ? 'L' : 'R';
    const region: Region = side > 0 ? 'legL' : 'legR';
    const hip = new THREE.Group();
    hip.name = 'hip' + sfx;
    hip.rotation.order = 'ZXY';
    hip.position.set(side * B.hipX, -0.1, 0);
    pelvis.add(hip);
    if (!hy) {
    frameSeg(hip, pal, k + ':thighF' + sfx, (b) => {
      b.add('frame', sph(0.05, 12, 8), 0, 0, 0);
      b.add('inner', band((p, y) => thr(p, y, -0.015), -Math.PI, Math.PI, -T + 0.05, -0.04, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
      b.add('frame', lathe([[0.022, -T + 0.04], [0.024, -T * 0.5], [0.03, -0.08]], 10), 0, 0, 0);
      // seam conduits on both sides of the thigh
      for (const sx of [1, -1]) b.add('glow', new THREE.BoxGeometry(0.005, T * 0.6, 0.005), sx * 0.074, -T * 0.5, 0, 0, 0, sx * 0.04, false);
      // knee: hub + twin side discs, gold rings, small linkage
      b.add('frame', sph(0.038, 12, 8), 0, -T, 0);
      for (const sx of [1, -1]) {
        b.add('trim', cylX(0.038, 0.012, 18), sx * 0.04, -T, 0);
        b.add('gold', torus(0.029, 0.003, 4, 18), sx * 0.047, -T, 0, 0, Math.PI / 2, 0, false);
      }
      b.rod('rod', V(0, -T + 0.14, -0.05), V(0, -T + 0.02, -0.045), 0.006, 6);
    });
    plate(hip, pal, k + ':thigh' + sfx, V(0, -T * 0.45, 0.02), lt('thigh' + sfx, region, 'thigh', 0), (b) => {
      // front panel + back panel, seams on both sides; top edge rises on the outside (hip line)
      b.add('armor', band(thr, -1.4, 1.4, -T + 0.065, (p) => -0.06 - 0.03 * Math.cos(p) + 0.025 * side * Math.sin(p), { th: 0.012, nu: 12, nv: 10 }), 0, 0, 0);
      b.add('armor', band(thr, Math.PI - 1.45, Math.PI + 1.45, -T + 0.09, -0.07, { th: 0.012, nu: 12, nv: 10 }), 0, 0, 0);
    });
    plate(hip, pal, k + ':thighX' + sfx, V(side * 0.07, -T * 0.4, 0), lt('thigh' + sfx + '.X', region, 'thigh', 1), (b) => {
      // pearl outer lame + gold edge (layered over the outside of the thigh)
      const p0 = side > 0 ? 0.95 : -2.2, p1 = side > 0 ? 2.2 : -0.95;
      b.add('armor2', band((p, y) => thr(p, y, 0.012), p0, p1, -T * 0.7, -0.09, { th: 0.009, nu: 8, nv: 7 }), 0, 0, 0);
      b.add('gold', band((p, y) => thr(p, y, 0.0145), p0, p1, -T * 0.7, -T * 0.7 + 0.007, { th: 0.003, nu: 8, nv: 1, bevel: 0 }), 0, 0, 0);
    });
    } // procedural thigh

    const knee = new THREE.Group();
    knee.name = 'knee' + sfx;
    knee.position.y = -T;
    hip.add(knee);
    if (!hy) {
    frameSeg(knee, pal, k + ':shinF' + sfx, (b) => {
      b.add('inner', band((p, y) => shr(p, y, -0.013), -Math.PI, Math.PI, -S + 0.05, -0.05, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
      b.add('frame', lathe([[0.017, -S + 0.03], [0.019, -S * 0.5], [0.024, -0.05]], 10), 0, 0, 0);
      b.add('glow', new THREE.BoxGeometry(0.005, S * 0.5, 0.005), 0, -S * 0.5, -shr(0, -S * 0.5) + 0.004, 0, 0, 0, false);
      b.add('frame', sph(0.03, 10, 8), 0, -S, 0);
      b.add('trim', torus(0.03, 0.005, 5, 16), 0, -S + 0.03, 0, Math.PI / 2, 0, 0, false);
    });
    plate(knee, pal, k + ':knee' + sfx, V(0, 0.0, 0.045), lt('knee' + sfx, region, 'shin', 1), (b) => {
      // sculpted knee cop (front), pointed downward, gold edge
      const kneeShape = (t: number) => 1 + 0.12 * Math.max(0, t - 1.4);
      b.add('armor2', patch(V(0, -0.005, 0.008), 0.046, 0.065, 0.048, 0.3, 2.3, Math.PI * 0.12, Math.PI * 0.88, { th: 0.01, nu: 10, nv: 8, sx: 1, shape: kneeShape }), 0, 0, 0);
      b.add('gold', patch(V(0, -0.005, 0.008), 0.0475, 0.067, 0.0495, 2.2, 2.27, Math.PI * 0.15, Math.PI * 0.85, { th: 0.003, nu: 10, nv: 1, sx: 1, bevel: 0, shape: kneeShape }), 0, 0, 0);
    });
    plate(knee, pal, k + ':shin' + sfx, V(0, -S * 0.5, 0), lt('shin' + sfx, region, 'shin', 0), (b) => {
      // greave: front shell with a sculpted ridge, separate calf shell (seams at the sides)
      b.add('armor', band((p, y) => shr(p, y) + 0.006 * gaussK(p, 0.25), -1.5, 1.5, -S + 0.06, -0.075, { th: 0.012, nu: 12, nv: 10 }), 0, 0, 0);
      b.add('armor', band((p, y) => shr(p, y, -0.002), Math.PI - 1.5, Math.PI + 1.5, -S + 0.1, -0.09, { th: 0.011, nu: 12, nv: 9 }), 0, 0, 0);
      b.add('gold', band((p, y) => shr(p, y, 0.004), -1.5, Math.PI * 2 - 1.5, -S + 0.07, -S + 0.077, { th: 0.003, nu: 20, nv: 1, bevel: 0 }), 0, 0, 0);
    });
    } // procedural shin

    const ankle = new THREE.Group();
    ankle.name = 'ankle' + sfx;
    ankle.rotation.order = 'XZY';
    ankle.position.y = -S;
    knee.add(ankle);
    const aH = B.ankleH;
    if (!hy) {
    frameSeg(ankle, pal, k + ':footF' + sfx, (b) => {
      b.add('frame', sph(0.028, 10, 8), 0, 0, 0);
      // slim silver stiletto heel + heel emitter
      b.rod('frame', V(0, -0.05, -0.052), V(0, -aH + 0.012, -0.062), 0.0095, 8);
      b.add('energy', sph(0.012, 8, 6), 0, -aH + 0.01, -0.062, 0, 0, 0, false);
      b.add('trim', torus(0.015, 0.0035, 4, 12), 0, -aH + 0.022, -0.062, Math.PI / 2, 0, 0, false);
      b.add('inner', sph(1, 10, 6), 0, -aH + 0.008, 0.17, 0, 0, 0, true, 0.032, 0.008, 0.08);
    });
    plate(ankle, pal, k + ':foot' + sfx, V(0, -0.08, 0.06), lt('foot' + sfx, region, 'foot', 0), (b) => {
      // arched instep shell flowing into a pointed toe cap; ankle cuff with a gold ring
      b.add('armor', sph(1, 20, 12), 0, -0.078, 0.075, 0.62, 0, 0, true, 0.038, 0.034, 0.13);
      b.add('armor', sph(1, 16, 10), 0, -aH + 0.02, 0.2, 0.1, 0, 0, true, 0.032, 0.018, 0.078);
      b.add('armor2', patch(V(0, -0.01, -0.004), 0.042, 0.055, 0.05, 0.9, 2.3, -Math.PI, Math.PI, { th: 0.008, nu: 16, nv: 5 }), 0, 0, 0);
      b.add('gold', torus(1, 0.0035, 4, 22), 0, -0.035, 0.0, Math.PI / 2 - 0.3, 0, 0, false, 0.043, 0.052, 1);
    });
    } // procedural foot
    // heel thrust flare (hover)
    const flare = new THREE.Group();
    flare.name = 'hover' + sfx;
    flare.position.set(0, -aH + 0.005, -0.062);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.26, 10, 1, true).rotateX(Math.PI).translate(0, -0.13, 0), addMat(0xffd890, 0.55));
    const bloom = new THREE.Mesh(sph(0.045, 10, 8), addMat(0xffe8c0, 0.7));
    flare.add(cone, bloom);
    flare.visible = false;
    ankle.add(flare);
    flares.push(flare);
    legs.push({ side, hip, knee, ankle, px: side * B.hipX, pz: 0.02, stance: true, sx0: 0, sz0: 0 });
  }

  hy?.({ pelvis, legs: legs.map((l) => ({ side: l.side, hip: l.hip, knee: l.knee, ankle: l.ankle })) });

  // ---------------------------------------------------------------- gait state
  let phase = 0, gw = 0, kneel = 0, crouchS = 0, hov = 0, idleT = Math.random() * 10;
  let svx = 0, svz = 0, sw = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };

  const solveLeg = (leg: LegRig, tx: number, ty: number, tz: number, fp: number) => {
    const hp = leg.hip.position;
    const dx = tx - hp.x, dy = ty - hp.y, dz = tz - hp.z;
    const roll = Math.atan2(dx, -dy);
    const down = Math.sqrt(dx * dx + dy * dy);
    const dist = clamp(Math.sqrt(down * down + dz * dz), 0.15, (T + S) * 0.999);
    const cosK = clamp((T * T + S * S - dist * dist) / (2 * T * S), -1, 1);
    const kn = Math.PI - Math.acos(cosK);
    const cosA = clamp((T * T + dist * dist - S * S) / (2 * T * dist), -1, 1);
    const phi = Math.atan2(dz, down);
    const hipP = -phi - Math.acos(cosA);
    leg.hip.rotation.set(hipP, 0, roll);
    leg.knee.rotation.x = kn;
    leg.ankle.rotation.set(-(hipP + kn) + fp, 0, -roll);
  };

  return {
    object: g, tip: pelvis, glow: [pal.get('energy')], hipHeight: h,
    fx: { pelvis, hoverL: flares[0], hoverR: flares[1] },
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      idleT += dt;
      let vx = a.localVel.x, vz = a.localVel.z;
      const vm0 = Math.hypot(vx, vz);
      if (a.speed > 0.3 && vm0 < a.speed * 0.25) { vx = 0; vz = a.speed; }
      svx = damp(svx, vx, 12, dt);
      svz = damp(svz, vz, 12, dt);
      const vm = Math.hypot(svx, svz);
      const w = clamp(a.turnRate, -6, 6);

      // hover weight: animator request (fresh) or real lift
      const hq = g.userData.sovHover as { w: number; t: number } | undefined;
      const hReq = hq && a.time - hq.t < 0.25 ? hq.w : 0;
      hov = damp(hov, Math.max(hReq, smooth(clamp(a.airborne / 0.35, 0, 1))), 9, dt);

      const act = a.action.kind;
      const kneelT = act === 'salvage' ? 1 : 0;
      let crouchT = act === 'none' ? a.crouch * 0.8 : 0;
      if (act === 'dormant') crouchT = Math.max(crouchT, 0.6);
      kneel = damp(kneel, kneelT, 7, dt);
      crouchS = damp(crouchS, crouchT, 8, dt);

      const se = Math.max(vm, Math.abs(w) * 0.3);
      const busy = Math.max(kneel, act !== 'none' && act !== 'grab' ? 1 : 0, hov);
      gw = damp(gw, se > 0.25 && busy < 0.5 ? 1 : 0, se > 0.25 ? 7 : 4.5, dt);
      const lat = vm > 0.05 ? Math.abs(svx) / vm * (vm / Math.max(se, 1e-3)) : 0;
      const run = clamp((vm - 2.5) / 4, 0, 1);
      const duty = lerp(B.dutyWalk, B.dutyRun, run);
      const L = Math.min(B.strideBase + B.stridePerSpeed * se, B.strideMax) * (1 - 0.45 * lat);
      const uMax = vm + Math.abs(w) * 0.4;
      const f = Math.max(se / L, uMax * duty / B.sweepMax, gw > 0.02 ? B.minCadence : 0);
      phase = (phase + f * dt) % 1;
      const liftH = (B.liftBase + B.liftPerSpeed * Math.min(vm, 5)) * gw;

      // pelvis: bob, hip sway, twist; contrapposto idle (weight on the left leg, right hip dropped)
      const still = (1 - gw) * (1 - kneel) * (1 - hov);
      const breathe = Math.sin(idleT * 1.6);
      const bobA = (0.022 + 0.02 * Math.min(vm / 4, 1)) * gw;
      const sway = 0.045 * gw * (1 - run * 0.7);
      const cShift = 0.028 * still;
      const swayX = sway * Math.cos(2 * Math.PI * (phase - duty / 2)) + cShift + Math.sin(idleT * 0.5) * 0.006 * still;
      sw = swayX;
      const drop = 0.08 * run * gw + crouchS * 0.32 + kneel * 0.5 + 0.012 * still;
      const pelvisY = h - bobA * Math.cos(4 * Math.PI * phase) - drop + breathe * 0.004 * still;
      const twist = -0.16 * gw * Math.cos(2 * Math.PI * phase) * Math.min(vm / 2, 1) * (svz >= 0 ? 1 : -1) + 0.06 * still;
      const hipRoll = 0.07 * gw * Math.cos(2 * Math.PI * (phase - duty / 2)) * (1 - run * 0.5) - 0.055 * still;
      pelvis.position.set(swayX, pelvisY, 0);
      pelvis.rotation.set(0, twist, hipRoll);
      const cT = Math.cos(-twist), sT = Math.sin(-twist);
      const cR = Math.cos(-hipRoll), sR = Math.sin(-hipRoll);

      for (const leg of legs) {
        const sx = leg.side;
        const lp = (phase + (sx > 0 ? 0 : 0.5)) % 1;
        // neutral: narrow; walking places the feet nearly on one line
        const nx = sx * lerp(B.hipX - 0.005 + crouchS * 0.06, 0.045, gw), nz = 0.02;
        let lift = 0, fp = 0;
        if (lp < duty) {
          leg.stance = true;
          const ox = leg.px, oz = leg.pz;
          leg.px += (-svx - w * oz) * dt;
          leg.pz += (-svz + w * ox) * dt;
          const s = lp / duty;
          fp = (s > 0.72 ? (s - 0.72) * 1.3 : 0) * gw * (svz >= -0.1 ? 1 : -1);
        } else {
          if (leg.stance) { leg.stance = false; leg.sx0 = leg.px; leg.sz0 = leg.pz; }
          const s = (lp - duty) / (1 - duty);
          const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, s * 1.08));
          const Tc = 1 / Math.max(f, 1e-3);
          const ux = svx + w * nz, uz = svz - w * nx;
          let lx = ux * duty * Tc * 0.5, lz = uz * duty * Tc * 0.5;
          const ll = Math.hypot(lx, lz), lim = B.sweepMax * 0.5;
          if (ll > lim) { lx *= lim / ll; lz *= lim / ll; }
          leg.px = lerp(leg.sx0, nx + lx * gw, e);
          leg.pz = lerp(leg.sz0, nz + lz * gw, e);
          lift = liftH * Math.sin(Math.PI * s);
          fp = 0.45 * Math.sin(Math.PI * s) * gw * Math.min(vm / 2, 1); // pointed toe through the swing
        }
        const settle = 1 - Math.exp(-(1 - gw) * 10 * dt);
        leg.px = lerp(leg.px, nx, settle);
        leg.pz = lerp(leg.pz, nz, settle);
        const ex = leg.px - nx, ez = leg.pz - nz, el = Math.hypot(ex, ez);
        if (el > B.sweepMax * 0.55) { leg.px = nx + ex * B.sweepMax * 0.55 / el; leg.pz = nz + ez * B.sweepMax * 0.55 / el; }
        let fx = leg.px;
        let fy = B.ankleH + lift;
        let fz = leg.pz;
        let fpitch = fp;
        // contrapposto: the free (right) foot forward and slightly in, heel lifted a touch
        if (sx < 0 && still > 0.001) {
          fz += 0.11 * still;
          fx += 0.035 * still;
          fpitch += 0.12 * still;
          fy += 0.01 * still;
        }
        if (kneel > 0.001) {
          const kx = sx > 0 ? 0.16 : -0.14, ky = sx > 0 ? B.ankleH : 0.2, kz = sx > 0 ? 0.42 : -0.55, kp = sx > 0 ? 0 : 1.0;
          const kk = smooth(kneel);
          fx = lerp(fx, kx, kk); fy = lerp(fy, ky, kk); fz = lerp(fz, kz, kk); fpitch = lerp(fpitch, kp, kk);
        }
        // to pelvis space (undo sway, height, twist, hip roll)
        let px = fx - swayX, py = fy - pelvisY, pz = fz;
        let tx = px * cT + pz * sT, tz = -px * sT + pz * cT;
        const ty = tx * sR + py * cR;
        tx = tx * cR - py * sR;
        px = tx; py = ty;
        // hover: legs together, toes pointed, the right knee drawn up a little (pelvis space)
        if (hov > 0.001) {
          const hk = smooth(hov);
          const hx = sx * 0.06, hy = sx > 0 ? -1.12 : -1.02, hz = sx > 0 ? -0.04 : 0.1;
          px = lerp(px, hx, hk); py = lerp(py, hy, hk); tz = lerp(tz, hz, hk);
          fpitch = lerp(fpitch, sx > 0 ? 1.1 : 0.95, hk);
        }
        solveLeg(leg, px, py, tz, fpitch);
      }
      // heel flares
      for (const fl of flares) {
        fl.visible = hov > 0.04;
        if (fl.visible) {
          const fk = hov * (0.85 + 0.15 * Math.sin(idleT * 40 + fl.id));
          fl.scale.set(0.7 + 0.3 * fk, fk, 0.7 + 0.3 * fk);
        }
      }

      out.bob = pelvisY - h;
      out.pitch = -0.02 * still;
      out.roll = sw * 0.8 + 0.035 * still;
      return out;
    },
  };
}
