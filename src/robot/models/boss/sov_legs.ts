import * as THREE from 'three';
import type { PartDef } from '../../../config/parts';
import type { RobotLook } from '../../contract';
import type { LegsAnim, LegsOut, PartModel } from '../../partModels';
import { V, cylX, frameSeg, plate, sph, torus, type Bucket } from '../bodyKit';
import { SOV_MATS, SpecialPalette, addMat, lathe, latheAt, latheSector, ribbon } from './sov_kit';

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

export function buildSovLegs(_def: PartDef, look: RobotLook): PartModel {
  const B = SOV_LEGS;
  const pal = new SpecialPalette(look, SOV_MATS);
  const g = new THREE.Group();
  const h = B.hip, T = B.thigh, S = B.shin;
  const k = 'sov:legs';

  // ---------------------------------------------------------------- pelvis
  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.y = h;
  g.add(pelvis);
  frameSeg(pelvis, pal, k + ':pelvisF', (b) => {
    b.add('frame', sph(1, 16, 10), 0, -0.07, -0.01, 0, 0, 0, true, 0.12, 0.075, 0.085);
    b.add('inner', sph(1, 14, 8), 0, -0.02, 0, 0, 0, 0, true, 0.095, 0.06, 0.075);
    b.add('frame', cylX(0.032, 0.27, 12), 0, -0.1, 0);
    b.add('trim', torus(0.072, 0.008, 6, 22), 0, 0.03, 0, Math.PI / 2, 0, 0, false);
    b.add('glow', torus(0.06, 0.004, 4, 22), 0, -0.035, 0, Math.PI / 2, 0, 0, false);
    b.add('inner', sph(1, 14, 8), 0, -0.2, -0.01, 0, 0, 0, true, 0.11, 0.08, 0.085);
  });
  // one continuous sculpted hip shell (waist -> wide hips -> under the seat), split into 4 plates
  const HIP: [number, number][] = [[0.13, -0.27], [0.165, -0.21], [0.188, -0.14], [0.182, -0.07], [0.15, -0.0], [0.112, 0.045]];
  const HZ = 0.74;
  const hipSec = (b: Bucket, a0: number, len: number, mat: 'armor' | 'armor2' = 'armor') => b.add(mat, latheSector(HIP, a0, len, Math.max(4, Math.round(len * 9)), HZ), 0, 0, 0);
  plate(pelvis, pal, k + ':pF', V(0, -0.1, 0.12), lt('pelvis.F', 'legs', 'pelvis', 0), (b) => {
    hipSec(b, -0.78, 1.56);
    // V-shaped gold seam line following the shell
    const pts = [-0.62, -0.3, 0, 0.3, 0.62].map((a) => latheAt(HIP, a, -0.045 - (0.62 - Math.abs(a)) * 0.16, HZ, 0.004));
    b.add('gold', ribbon(pts, () => 0.008, 0.005, V(0, 0, 1), 12), 0, 0, 0);
  });
  for (const sx of [1, -1] as const) {
    plate(pelvis, pal, k + ':hip' + sx, V(sx * 0.17, -0.11, 0), lt(sx > 0 ? 'hip.L' : 'hip.R', 'legs', 'pelvis', 1), (b) => {
      hipSec(b, sx > 0 ? 0.76 : -2.04, 1.28);
      // pearl hip lame over the joint
      b.add('armor2', latheSector(HIP.slice(1, 4).map(([r, y]) => [r + 0.008, y] as [number, number]), sx > 0 ? 1.05 : -1.95, 0.9, 8, HZ), 0, 0, 0);
    });
  }
  plate(pelvis, pal, k + ':pB', V(0, -0.11, -0.12), lt('pelvis.B', 'legs', 'pelvis', 2), (b) => {
    hipSec(b, 2.02, Math.PI * 2 - 4.04);
  });

  // ---------------------------------------------------------------- legs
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
    frameSeg(hip, pal, k + ':thighF' + sfx, (b) => {
      b.add('frame', sph(0.05, 12, 8), 0, 0, 0);
      b.add('frame', lathe([[0.022, -T + 0.04], [0.024, -T * 0.5], [0.03, -0.08]], 10), 0, 0, 0);
      b.add('inner', lathe([[0.016, -T + 0.08], [0.045, -T * 0.6], [0.05, -T * 0.3], [0.025, -0.06]], 10, 0.8), 0, 0, -0.008);
      b.add('glow', new THREE.BoxGeometry(0.006, T * 0.5, 0.006), side * 0.02, -T * 0.5, 0.042, 0, 0, 0, false);
      b.add('frame', sph(0.04, 12, 8), 0, -T, 0);
      for (const sx of [1, -1]) b.add('trim', cylX(0.026, 0.012, 12), sx * 0.04, -T, 0, 0, 0, 0, false);
    });
    plate(hip, pal, k + ':thigh' + sfx, V(0, -T * 0.45, 0), lt('thigh' + sfx, region, 'thigh', 0), (b) => {
      b.add('armor', lathe([[0.044, -T + 0.06], [0.05, -T * 0.86], [0.062, -T * 0.62], [0.078, -T * 0.34], [0.089, -0.13], [0.088, -0.05], [0.07, 0.02]], 18, 1.04), 0, 0, 0);
    });
    plate(hip, pal, k + ':thighX' + sfx, V(side * 0.07, -T * 0.4, 0), lt('thigh' + sfx + '.X', region, 'thigh', 1), (b) => {
      b.add('armor2', latheSector([[0.07, -T * 0.62], [0.083, -T * 0.4], [0.09, -T * 0.18], [0.086, -0.06]], side > 0 ? Math.PI / 2 - 0.7 : -Math.PI / 2 - 0.7, 1.4, 10, 1.02), 0, 0, 0);
    });

    const knee = new THREE.Group();
    knee.name = 'knee' + sfx;
    knee.position.y = -T;
    hip.add(knee);
    frameSeg(knee, pal, k + ':shinF' + sfx, (b) => {
      b.add('frame', lathe([[0.017, -S + 0.03], [0.019, -S * 0.5], [0.024, -0.05]], 10), 0, 0, 0);
      b.add('inner', lathe([[0.012, -S + 0.1], [0.036, -S * 0.42], [0.034, -S * 0.22], [0.016, -0.05]], 10, 0.8), 0, 0, -0.012);
      b.add('glow', new THREE.BoxGeometry(0.005, S * 0.4, 0.005), 0, -S * 0.45, 0.028, 0, 0, 0, false);
      b.add('frame', sph(0.03, 10, 8), 0, -S, 0);
    });
    plate(knee, pal, k + ':knee' + sfx, V(0, 0.0, 0.045), lt('knee' + sfx, region, 'shin', 1), (b) => {
      b.add('armor2', sph(1, 12, 8), 0, 0.0, 0.042, 0, 0, 0, true, 0.042, 0.055, 0.028);
      b.add('gold', torus(1, 0.004, 4, 18), 0, 0.0, 0.05, 0, 0, 0, false, 0.034, 0.046, 1);
    });
    plate(knee, pal, k + ':shin' + sfx, V(0, -S * 0.5, 0), lt('shin' + sfx, region, 'shin', 0), (b) => {
      b.add('armor', lathe([[0.029, -S + 0.06], [0.033, -S * 0.8], [0.048, -S * 0.52], [0.061, -S * 0.3], [0.058, -0.13], [0.046, -0.04]], 18, 1.12), 0, 0, -0.01);
      b.add('armor2', lathe([[0.0345, -S * 0.79], [0.037, -S * 0.75], [0.0345, -S * 0.71]], 18, 1.12), 0, 0, -0.006);
    });

    const ankle = new THREE.Group();
    ankle.name = 'ankle' + sfx;
    ankle.rotation.order = 'XZY';
    ankle.position.y = -S;
    knee.add(ankle);
    const aH = B.ankleH;
    frameSeg(ankle, pal, k + ':footF' + sfx, (b) => {
      b.add('frame', sph(0.028, 10, 8), 0, 0, 0);
      // heel spike (silver) + heel emitter
      b.rod('frame', V(0, -0.055, -0.05), V(0, -aH + 0.012, -0.06), 0.011, 8);
      b.add('energy', sph(0.013, 8, 6), 0, -aH + 0.01, -0.06, 0, 0, 0, false);
      b.add('trim', torus(0.016, 0.004, 4, 12), 0, -aH + 0.022, -0.06, Math.PI / 2, 0, 0, false);
      // sole plate under the ball of the foot
      b.add('inner', sph(1, 10, 6), 0, -aH + 0.008, 0.17, 0, 0, 0, true, 0.034, 0.008, 0.08);
    });
    plate(ankle, pal, k + ':foot' + sfx, V(0, -0.08, 0.06), lt('foot' + sfx, region, 'foot', 0), (b) => {
      b.add('armor', sph(1, 18, 10), 0, -0.078, 0.075, 0.6, 0, 0, true, 0.04, 0.036, 0.13);
      b.add('armor', sph(1, 14, 8), 0, -aH + 0.02, 0.2, 0.1, 0, 0, true, 0.034, 0.019, 0.075);
      b.add('armor2', sph(1, 12, 8), 0, -0.02, -0.012, 0, 0, 0, true, 0.04, 0.05, 0.048);
      b.add('gold', torus(1, 0.004, 4, 18), 0, -0.035, 0.0, Math.PI / 2 - 0.3, 0, 0, false, 0.041, 0.05, 1);
    });
    // heel thrust flare (hover)
    const flare = new THREE.Group();
    flare.name = 'hover' + sfx;
    flare.position.set(0, -aH + 0.005, -0.06);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.26, 10, 1, true).rotateX(Math.PI).translate(0, -0.13, 0), addMat(0xffd890, 0.55));
    const bloom = new THREE.Mesh(sph(0.045, 10, 8), addMat(0xffe8c0, 0.7));
    flare.add(cone, bloom);
    flare.visible = false;
    ankle.add(flare);
    flares.push(flare);
    legs.push({ side, hip, knee, ankle, px: side * B.hipX, pz: 0.02, stance: true, sx0: 0, sz0: 0 });
  }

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
