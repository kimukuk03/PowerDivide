import * as THREE from 'three';
import type { BodyBuild, RobotLook } from '../../contract';
import type { ToolSpec } from '../tools';
import type { LegsBuilder } from '../../legModels';
import { V, cylX, frameSeg, plate, sph, torus } from '../bodyKit';
import { SOV_MATS, SpecialPalette, addMat, gauss, lathe, latheSector, ribbon, sculpt, smooth01 } from './sov_kit';
import { SOV_ARM, buildSovArm } from './sov_arm';
import { buildSovLegs } from './sov_legs';
import { buildCoat, buildFloorCoat } from './sov_coat';
import { SOV_LAYOUT, sovereignAnimator } from './sov_anim';

/**
 * Phase 8 final boss "Sovereign" (Agent B). Original design: a feminine high-end android: long legs,
 * slim waist, sculpted ceramic shells (white / pearl) over a polished silver inner frame, limited
 * gold (circlet, collar edge, bracelets, coat trim), warm glow (eye colour 0xffe0a0).
 * Rig scale 1.35 (config/enemies.ts). Built in rig units: ~2.6 m tall (≈ 3.5 m in the world,
 * ≈ 1.4x the player), hip 1.38 (normal 0.95), shoulders ±0.315 at 0.71 above the waist.
 *
 * Files: sov_kit (palette / helpers / IK), sov_arm (arm + skinned hand), sov_legs (legs + gait),
 * sov_coat (deformable coat + floor coat), sov_anim (idle + clips). This file: torso + head + wiring.
 *
 * Torso (origin = waist): silver spine / ribs / clavicles / neck over a graphite hourglass core
 * (frame, never tagged); shells: chest.L / chest.R (chest), back + shoulder-blade lames (back),
 * gorget with the heart gem (chestOuter), flank lames (chestOuter), shoulder caps (shoulder),
 * abdomen lames (pelvis). Head: silver skull with eye lenses (frame), sculpted faceplate (zone head:
 * falls last), cranium shell (headOuter) and swept ceramic "hair" + gold circlet (headOuter, first).
 * fx: coat (worn coat, torso child; rig.bodyState.coat 1 worn / 0 shed), orb (charge orb), heart.
 */

// ------------------------------------------------------------------ torso
/** Outer shell radius profile [r, y] (x radius; depth = r * ZS). */
const SHELL: [number, number][] = [
  [0.104, 0.04], [0.093, 0.13], [0.095, 0.2], [0.11, 0.28], [0.136, 0.37], [0.16, 0.46], [0.176, 0.55], [0.186, 0.63], [0.181, 0.69], [0.152, 0.75], [0.09, 0.8],
];
const ZS = 0.72;
const cut = (p: [number, number][], y0: number, y1: number, dr = 0) => p.filter(([, y]) => y >= y0 - 1e-6 && y <= y1 + 1e-6).map(([r, y]) => [r + dr, y] as [number, number]);
const CORE: [number, number][] = [[0.085, 0.02], [0.074, 0.14], [0.09, 0.27], [0.13, 0.42], [0.152, 0.55], [0.155, 0.66], [0.11, 0.75], [0.05, 0.8]];

function buildTorso(torso: THREE.Group, pal: SpecialPalette) {
  const k = 'sov:torso';
  const L = SOV_LAYOUT;
  frameSeg(torso, pal, k + ':frame', (b) => {
    // waist bearing + graphite hourglass core
    b.add('frame', sph(1, 16, 10), 0, 0.03, -0.005, 0, 0, 0, true, 0.08, 0.05, 0.065);
    b.add('trim', torus(0.072, 0.007, 6, 24), 0, 0.07, -0.005, Math.PI / 2, 0, 0, false, 1, 0.8, 1);
    b.add('inner', lathe(CORE, 20, 0.7), 0, 0, -0.01);
    // vertebrae
    for (let y = 0.1; y < 0.84; y += 0.05) b.add('frame', new THREE.CylinderGeometry(0.026, 0.026, 0.026, 10), 0, y, -0.072, 0, 0, 0, false);
    // rib hoops (open at the front), elliptic
    [0.44, 0.5, 0.56, 0.62].forEach((y, i) => {
      const r = [0.118, 0.128, 0.132, 0.13][i];
      b.add('frame', torus(r, 0.0065, 4, 24, Math.PI * 2 * 0.78), 0, y, -0.012, Math.PI / 2, 0, 2.4, false, 1, 0.74, 1);
    });
    // sternum + glow line
    b.add('frame', new THREE.BoxGeometry(0.022, 0.26, 0.012), 0, 0.56, 0.1, -0.12, 0, 0, false);
    b.add('glow', new THREE.BoxGeometry(0.006, 0.24, 0.006), 0, 0.56, 0.108, -0.12, 0, 0, false);
    for (const sx of [1, -1]) b.add('glow', new THREE.BoxGeometry(0.005, 0.2, 0.005), sx * 0.15, 0.53, 0.02, 0, 0, 0, false);
    // clavicles, shoulder sockets
    for (const S of [L.armL, L.armR]) {
      const sx = Math.sign(S.x);
      b.rod('frame', V(sx * 0.04, 0.77, 0.07), V(sx * 0.27, S.y + 0.02, 0.0), 0.011, 8);
      b.rod('frame', V(sx * 0.05, 0.75, -0.08), V(sx * 0.26, S.y + 0.01, -0.03), 0.01, 8);
      b.add('frame', sph(0.05, 12, 8), S.x * 0.86, S.y, S.z);
      b.add('trim', torus(0.045, 0.006, 5, 18), S.x * 0.82, S.y, S.z, 0, Math.PI / 2, 0, false);
    }
    // neck: slender column, rings, front cords
    b.add('frame', lathe([[0.046, 0.76], [0.037, 0.81], [0.033, 0.87], [0.036, 0.91]], 14), 0, 0, -0.005);
    for (const y of [0.8, 0.86]) b.add('trim', torus(0.037, 0.005, 5, 16), 0, y, -0.005, Math.PI / 2, 0, 0, false);
    for (const sx of [1, -1]) b.rod('inner', V(sx * 0.03, 0.775, 0.035), V(sx * 0.012, 0.9, 0.025), 0.0085, 6);
  });
  // ---- chest (bust shells: tasteful, sculpted)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${k}:${id}`, V(sx * 0.09, 0.56, 0.08), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      b.add('armor', latheSector(cut(SHELL, 0.36, 0.76), sx > 0 ? 0.045 : -1.6, 1.555, 14, ZS), 0, 0, 0);
      b.add('armor', sph(1, 18, 12), sx * 0.076, 0.548, 0.082, -0.18, sx * 0.22, 0, true, 0.082, 0.075, 0.068);
      b.add('armor2', ribbon([V(sx * 0.02, 0.485, 0.125), V(sx * 0.09, 0.47, 0.12), V(sx * 0.15, 0.5, 0.07)], () => 0.012, 0.006, V(0, 0, 1), 8), 0, 0, 0);
    });
  }
  // ---- gorget + heart gem (chestOuter, falls first)
  plate(torso, pal, k + ':gorget', V(0, 0.75, 0.09), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor2', latheSector([[0.192, 0.675], [0.172, 0.725], [0.132, 0.772], [0.084, 0.805]], -1.45, 2.9, 18, 0.76), 0, 0, 0);
    b.add('gold', ribbon(Array.from({ length: 9 }, (_, i) => {
      const a = -1.4 + (2.8 * i) / 8;
      return V(Math.sin(a) * 0.081, 0.806, Math.cos(a) * 0.081 * 0.76);
    }), () => 0.007, 0.006, V(0, 1, 0), 16), 0, 0, 0);
    b.add('gold', torus(0.022, 0.005, 6, 16), 0, 0.738, 0.128, -0.55, 0, 0, false, 1, 1.3, 1);
    b.add('energy', sph(1, 12, 8), 0, 0.738, 0.13, -0.55, 0, 0, false, 0.017, 0.024, 0.01);
  });
  // ---- flank lames under the arms (chestOuter)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'flank.L' : 'flank.R';
    plate(torso, pal, `${k}:${id}`, V(sx * 0.17, 0.52, 0), { id, region: 'torso', zone: 'chestOuter', order: 0 }, (b) => {
      const a0 = sx > 0 ? Math.PI / 2 - 0.55 : -Math.PI / 2 - 0.55;
      for (const [y0, y1] of [[0.42, 0.5], [0.51, 0.59]]) b.add('armor2', latheSector(cut(SHELL, y0 - 0.05, y1 + 0.05, 0.012).map(([r, y]) => [r, Math.min(y1, Math.max(y0, y))] as [number, number]), a0, 1.1, 8, ZS), 0, 0, 0);
    });
  }
  // ---- back + shoulder blades
  plate(torso, pal, k + ':back', V(0, 0.56, -0.11), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', latheSector(cut(SHELL, 0.36, 0.8, 0.004), Math.PI / 2 + 0.02, Math.PI - 0.04, 18, ZS), 0, 0, 0);
    for (const sx of [1, -1]) b.add('armor2', sph(1, 14, 8), sx * 0.075, 0.6, -0.118, 0.15, sx * -0.4, sx * 0.25, true, 0.06, 0.08, 0.012);
    b.add('trim', ribbon([V(0, 0.38, -0.104), V(0, 0.56, -0.13), V(0, 0.76, -0.096)], () => 0.012, 0.008, V(0, 0, -1), 10), 0, 0, 0);
  });
  // ---- shoulder caps
  for (const S of [L.armL, L.armR]) {
    const sx = Math.sign(S.x);
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    plate(torso, pal, `${k}:${id}`, V(S.x * 1.05, S.y + 0.05, S.z), { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      b.add('armor', sph(1, 16, 10), S.x * 1.04, S.y + 0.038, S.z, 0, 0, -sx * 0.38, true, 0.072, 0.048, 0.074);
      b.add('armor2', sph(1, 14, 8), S.x * 1.2, S.y + 0.0, S.z, 0, 0, -sx * 0.85, true, 0.058, 0.028, 0.066);
      b.add('gold', torus(1, 0.004, 4, 20), S.x * 1.04, S.y + 0.038, S.z, Math.PI / 2, -sx * 0.38, 0, false, 0.073, 0.075, 1);
    });
  }
  // ---- abdomen lames (pelvis zone)
  plate(torso, pal, k + ':abdU', V(0, 0.31, 0.04), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor', lathe([...cut(SHELL, 0.25, 0.37, 0.006), [0.145, 0.385]], 18, ZS), 0, 0, 0);
  });
  plate(torso, pal, k + ':abdL', V(0, 0.16, 0.04), { id: 'waist', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
    b.add('armor2', lathe([[0.1, 0.06], ...cut(SHELL, 0.1, 0.25, 0.004), [0.118, 0.262]], 18, ZS), 0, 0, 0);
  });
}

// ------------------------------------------------------------------ head
/** Head ellipsoid (radii) and centre, head space (origin = neck joint, face +Z). */
const HR = V(0.09, 0.128, 0.108);
const HC = V(0, 0.15, 0.0);

/** Face sculpt on the unit sphere (front = +Z). */
function faceShape(v: THREE.Vector3) {
  let { x, y, z } = v;
  if (y < 0) {
    const t = -y;
    x *= 1 - 0.36 * Math.pow(t, 1.6);
    z *= 1 - 0.08 * t * t;
  }
  if (y > 0.3) x *= 1 + 0.04 * (y - 0.3);
  const wf = smooth01(0.15, 0.7, z);
  const ax = Math.abs(x);
  let dz = 0;
  dz += 0.11 * gauss(x, 0.085) * gauss(y + 0.24, 0.13);       // nose
  dz += 0.035 * gauss(x, 0.07) * gauss(y - 0.0, 0.14);        // bridge
  dz -= 0.075 * gauss(ax - 0.36, 0.15) * gauss(y - 0.07, 0.1); // eye sockets
  dz += 0.028 * gauss(ax - 0.3, 0.22) * gauss(y - 0.22, 0.06); // brow
  dz += 0.035 * gauss(ax - 0.5, 0.15) * gauss(y + 0.1, 0.12); // cheekbones
  dz += 0.04 * gauss(x, 0.19) * gauss(y + 0.54, 0.045);       // upper lip
  dz += 0.045 * gauss(x, 0.16) * gauss(y + 0.65, 0.05);       // lower lip
  dz -= 0.022 * gauss(x, 0.19) * gauss(y + 0.595, 0.016);     // lip line
  dz -= 0.015 * gauss(x, 0.05) * gauss(y + 0.42, 0.05);       // philtrum
  dz += 0.05 * gauss(x, 0.2) * gauss(y + 0.82, 0.09);         // chin
  v.set(x, y, z + dz * wf);
}

function facePoint(ux: number, uy: number) {
  const v = V(ux, uy, Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy)));
  faceShape(v);
  return v.multiply(HR).add(HC);
}

function buildHead(head: THREE.Group, pal: SpecialPalette) {
  const k = 'sov:head';
  frameSeg(head, pal, k + ':frame', (b) => {
    b.add('frame', new THREE.CylinderGeometry(0.032, 0.036, 0.09, 12), 0, 0.02, -0.005);
    b.add('trim', torus(0.035, 0.005, 5, 16), 0, 0.045, -0.005, Math.PI / 2, 0, 0, false);
    // silver skull + graphite cap (seen only when the shells are gone)
    b.add('frame', sculpt(faceShape, 18, 14), HC.x, HC.y, HC.z - 0.006, 0, 0, 0, true, HR.x * 0.93, HR.y * 0.93, HR.z * 0.9);
    b.add('inner', sph(1, 14, 10), HC.x, HC.y + 0.02, HC.z - 0.02, 0, 0, 0, true, HR.x * 0.96, HR.y * 0.92, HR.z * 0.92);
    for (const sx of [1, -1]) {
      const e = facePoint(sx * 0.36, 0.07);
      b.add('eye', sph(1, 10, 6), e.x * 0.95, e.y, e.z - 0.012, 0, 0, sx * 0.12, false, 0.022, 0.008, 0.008);
    }
  });
  // faceplate (zone head: last to go)
  plate(head, pal, k + ':face', V(0, 0.15, 0.08), { id: 'face', region: 'head', zone: 'head', order: 0 }, (b) => {
    b.add('armor', sculpt(faceShape, 36, 28, 0.12 * Math.PI, 0.76 * Math.PI, 0.2 * Math.PI, 0.72 * Math.PI), HC.x, HC.y, HC.z, 0, 0, 0, true, HR.x, HR.y, HR.z);
    for (const sx of [1, -1]) {
      const e = facePoint(sx * 0.36, 0.07);
      b.add('eye', sph(1, 12, 6), e.x, e.y, e.z - 0.003, 0.15, sx * 0.25, sx * 0.13, false, 0.025, 0.0075, 0.01);
      const l = facePoint(sx * 0.37, 0.155);
      b.add('armor2', ribbon([V(l.x - sx * 0.022, l.y - 0.002, l.z), V(l.x, l.y + 0.003, l.z + 0.002), V(l.x + sx * 0.022, l.y, l.z - 0.006)], () => 0.004, 0.003, V(0, 1, 0), 6), 0, 0, 0);
    }
  });
  // cranium shell + ear pieces (headOuter, second)
  plate(head, pal, k + ':shell', V(0, 0.17, -0.04), { id: 'head.shell', region: 'head', zone: 'headOuter', order: 1 }, (b) => {
    b.add('armor', new THREE.SphereGeometry(1, 22, 14, 0.85 * Math.PI, 1.3 * Math.PI, 0, 0.74 * Math.PI), HC.x, HC.y + 0.004, HC.z - 0.004, 0, 0, 0, true, HR.x * 1.05, HR.y * 1.04, HR.z * 1.06);
    b.add('armor', new THREE.SphereGeometry(1, 22, 6, 0, Math.PI * 2, 0, 0.24 * Math.PI), HC.x, HC.y + 0.004, HC.z - 0.004, 0, 0, 0, true, HR.x * 1.05, HR.y * 1.04, HR.z * 1.06);
    for (const sx of [1, -1]) {
      b.add('armor2', cylX(0.03, 0.014, 18), sx * HR.x * 1.04, HC.y - 0.005, -0.012, 0, 0, 0, true);
      b.add('glow', torus(0.021, 0.0028, 4, 18), sx * (HR.x * 1.04 + 0.0075), HC.y - 0.005, -0.012, 0, Math.PI / 2, 0, false);
    }
  });
  // regal swept-back headdress (elongated sculpted crown shell with flowing grooves) + gold circlet
  plate(head, pal, k + ':crown', V(0, 0.25, -0.07), { id: 'head.crown', region: 'head', zone: 'headOuter', order: 0 }, (b) => {
    // elongated shell rising back from the hairline (tilted ellipsoid over the cranium)
    b.add('armor2', sculpt((v) => {
      // grooves flowing front -> back (like sculpted hair), stronger toward the back
      const a = Math.atan2(v.x, v.y);
      const g = 0.035 * Math.pow(Math.max(0, Math.cos(a * 9)), 6) * Math.max(0, -v.z * 0.6 + 0.4);
      v.multiplyScalar(1 - g);
    }, 28, 16, 0, Math.PI * 2, 0, 0.62 * Math.PI), 0, 0.2, -0.045, -0.62, 0, 0, true, 0.094, 0.15, 0.118);
    // nape sweep: a tapering blade flowing down behind the neck
    b.add('armor2', ribbon([V(0, 0.16, -0.13), V(0, 0.06, -0.135), V(0, -0.04, -0.1), V(0, -0.1, -0.075)], (t) => 0.07 * (1 - 0.7 * t), 0.014, V(0, 0, -1), 14), 0, 0, 0);
    // circlet hugging the brow (front lower than the back), small teardrop gem
    b.add('gold', torus(1, 0.005, 5, 36), 0, 0.226, -0.004, Math.PI / 2 + 0.24, 0, 0, false, HR.x * 0.98, HR.z * 1.02, 1);
    const f = facePoint(0, 0.52);
    b.add('gold', sph(1, 10, 8), 0, f.y + 0.002, f.z + 0.003, -0.3, 0, 0, false, 0.012, 0.017, 0.006);
    b.add('energy', sph(1, 10, 6), 0, f.y + 0.001, f.z + 0.007, -0.3, 0, 0, false, 0.0075, 0.011, 0.005);
  });
}

// ------------------------------------------------------------------ body build
export function BODY(look: RobotLook): BodyBuild {
  const pal = new SpecialPalette(look, SOV_MATS);
  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  buildTorso(torso, pal);
  const headInner = new THREE.Group();
  buildHead(headInner, pal);
  const head = new THREE.Group();
  head.add(headInner);

  // coat (worn at fight start; animated by the animator)
  const coat = buildCoat(look);
  torso.add(coat.group);
  // charge orb between the palms (positioned by the animator)
  const orb = new THREE.Mesh(sph(0.11, 16, 12), addMat(0xffe6b8, 0.8));
  const orbCore = new THREE.Mesh(sph(0.055, 12, 8), addMat(0xffffff, 0.95));
  orb.add(orbCore);
  orb.name = 'orb';
  orb.visible = false;
  orb.onBeforeRender = () => {
    // self-hide when nobody drives it any more (wreck)
    if (performance.now() - ((orb.userData.stamp as number) ?? 0) > 300) orb.visible = false;
  };
  torso.add(orb);

  // the rig drives coreMat from the battery level (cyan / amber / red): her heart gem keeps its own
  // warm glow, so this material stays unattached
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0xffe0a0 });
  return {
    torso, head, coreMat, manipulator: null,
    layout: {
      hipHeight: SOV_LAYOUT.hipHeight,
      head: SOV_LAYOUT.head.clone(),
      core: SOV_LAYOUT.core.clone(),
      armL: SOV_LAYOUT.armL.clone(),
      armR: SOV_LAYOUT.armR.clone(),
      back: SOV_LAYOUT.back.clone(),
    },
    animator: sovereignAnimator(coat, orb, torso),
    fx: { coat: coat.group, orb, clasp: coat.clasp },
  };
}

export const TOOLS: Record<string, ToolSpec> = {
  sovereign_arm: { frame: SOV_ARM, build: buildSovArm },
};

export const LEGS: Record<string, LegsBuilder> = {
  legs_sovereign: (def, look) => buildSovLegs(def, look),
};

export function buildDroppedCoat(look: RobotLook): THREE.Object3D {
  return buildFloorCoat(look);
}
