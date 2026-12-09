import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import type { RobotLook } from './contract';
import { Palette, V, bbox as kbbox, box as kbox, cyl as kcyl, cylX as kcylX, facetX, frameSeg, gearX, livePiston, plate as kplate, prism as kprism, sph as ksph } from './models/bodyKit';
import { clamp, damp, lerp } from '../core/utils';
import type { LegsAnim, LegsOut, PartModel } from './partModels';
import { royalLegGeo } from './models/boss/royal_legs';
import { hybridLegs } from './hybrid';

/**
 * Leg / chassis models (Agent A owns this file): geometry + procedural animation.
 * Convention: origin = ground centre under the robot, forward = +Z, robot's left = +X.
 * Each model reports `hipHeight` (where the upper body sits) and animates itself via `animate`,
 * returning a LegsOut {bob, pitch, roll} (pitch / roll in the LEGS frame; positive pitch = lean
 * forward, positive roll = lean toward the robot's left).
 *
 * Structure: an inner frame (struts, joints, pistons — never tagged, always stays) plus separate
 * armour plates tagged with tagArmor() (zones pelvis / thigh / shin / foot for bipeds,
 * chassisOuter / chassis for vehicles) that the damage system strips.
 *
 * Resources: geometries are cached module-wide and shared by every robot (meshes flagged
 * `userData.sharedResources`, so disposeObject skips them); materials are created per robot (the
 * rig flashes emissive per material) and released through one hidden "keeper" mesh each.
 */
export type LegsBuilder = (def: PartDef, look: RobotLook) => PartModel;

// ------------------------------------------------------------------ shared resources
const GEO = new Map<string, THREE.BufferGeometry>();
function geo(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let g = GEO.get(key);
  if (!g) { g = make(); GEO.set(key, g); }
  return g;
}

/** Shared-geometry mesh (not disposed with the robot). */
function sm(g: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, shadow = true): THREE.Mesh {
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  m.userData.sharedResources = true;
  return m;
}

/** One hidden mesh per material so disposeObject still releases the per-robot materials. */
function keepMaterials(root: THREE.Object3D, mats: THREE.Material[]) {
  for (const mat of mats) {
    const k = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    k.visible = false;
    k.name = 'matKeeper';
    root.add(k);
  }
}



/** Cone with its base at the origin and its tip along `axis` (length 1; scale that axis to stretch). */
function flameGeo(r: number, axis: 'down' | 'back') {
  return geo(`flame:${r}:${axis}`, () => {
    const g = new THREE.ConeGeometry(r, 1, 8, 1, true);
    if (axis === 'down') g.rotateX(Math.PI).translate(0, -0.5, 0);
    else g.rotateX(-Math.PI / 2).translate(0, 0, -0.5);
    return g;
  });
}

function flameMat(color: number, opacity = 0.85) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

/** Toothed drive sprocket (axis X): disc + teeth merged into one geometry. */
function sprocketGeo(r: number, w: number, teeth: number) {
  return geo(`sprocket:${r}:${w}:${teeth}`, () => {
    const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r, r, w, 16).rotateZ(Math.PI / 2).toNonIndexed()];
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const t = new THREE.BoxGeometry(w * 0.7, 0.07, 0.06).toNonIndexed();
      t.translate(0, r + 0.025, 0);
      t.rotateX(a);
      parts.push(t);
    }
    // hub spokes (shows the spin)
    for (let i = 0; i < 3; i++) {
      const s = new THREE.BoxGeometry(w + 0.03, r * 1.5, 0.05).toNonIndexed();
      s.rotateX((i / 3) * Math.PI);
      parts.push(s);
    }
    return mergeGeos(parts);
  });
}

/** Minimal merge for non-indexed geometries with position + normal (+uv) attributes. */
function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const g of list) n += g.getAttribute('position').count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0;
  for (const g of list) {
    const p = g.getAttribute('position'), q = g.getAttribute('normal'), u = g.getAttribute('uv');
    pos.set(p.array as Float32Array, o * 3);
    nor.set(q.array as Float32Array, o * 3);
    if (u) uv.set(u.array as Float32Array, o * 2);
    o += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere();
  return out;
}


/** Per-robot material set for legs. */
function legMats(def: PartDef, look: RobotLook) {
  const upper = look.tier === 'upper';
  const armorCol = new THREE.Color(look.bodyColor);
  const armor = new THREE.MeshStandardMaterial({ color: armorCol, roughness: upper ? 0.4 : 0.75, metalness: upper ? 0.5 : 0.35 });
  const armor2 = new THREE.MeshStandardMaterial({ color: armorCol.clone().multiplyScalar(0.72), roughness: upper ? 0.45 : 0.8, metalness: 0.4 });
  const frame = new THREE.MeshStandardMaterial({ color: 0x2c2e33, roughness: 0.6, metalness: 0.6 });
  const strut = new THREE.MeshStandardMaterial({ color: 0x4a4e55, roughness: 0.55, metalness: 0.65 });
  const rod = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.9 });
  const accentCol = look.paint ?? def.visual.accent;
  const accent = new THREE.MeshStandardMaterial({ color: accentCol, roughness: 0.55, metalness: 0.4 });
  return { armor, armor2, frame, strut, rod, accent, all: [armor, armor2, frame, strut, rod, accent] as THREE.Material[] };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

// ================================================================== BIPED
/** Biped tunables (m, s, rad). Stride = distance travelled per full gait cycle. */
export const BIPED = {
  hip: 0.95,
  thigh: 0.4,
  shin: 0.4,
  ankleH: 0.09,
  hipX: 0.2,
  /** Stride length L(v) = min(strideBase + stridePerSpeed * v, strideMax); cadence = v / L. */
  strideBase: 0.55,
  stridePerSpeed: 0.28,
  strideMax: 2.3,
  /** Max foot travel during one stance (keeps the leg inside its reach). */
  sweepMax: 0.78,
  /** Duty factor: walk 0.6 -> run 0.38. */
  dutyWalk: 0.6,
  dutyRun: 0.38,
  liftBase: 0.1,
  liftPerSpeed: 0.02,
  minCadence: 1.4,
};

interface LegRig {
  side: 1 | -1;
  hip: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  /** Foot (ankle) position in the legs frame + stance bookkeeping. */
  px: number; pz: number; stance: boolean; sx0: number; sz0: number;
}

// ------------------------------------------------------------------ biped geometry (Phase 6.1 art pass)
// Merged, cached segments (bodyKit) under the animated nodes; palette materials carry userData.mk,
// so welded-on donor leg plates repaint like torso plates. Tier: lower = scrap blocks, strapped
// sheets, pipe shins, flat sheet feet; mid = chunky work boots, hazard bands, hydraulic covers;
// upper = sculpted thigh / calf shells and wedge feet, graphite inlays, glow lines.
type LTag = { id: string; region: 'legs' | 'legL' | 'legR'; zone: 'pelvis' | 'thigh' | 'shin' | 'foot'; order?: number };
const lt = (id: string, region: LTag['region'], zone: LTag['zone'], order = 0): LTag => ({ id, region, zone, order });

function bipedPelvis(pelvis: THREE.Group, pal: Palette, k: string) {
  const t = pal.tk;
  frameSeg(pelvis, pal, k + ':pelvis', (b) => {
    b.add('frame', kbbox(t === 'm' ? 0.38 : t === 'u' ? 0.28 : 0.32, 0.16, 0.24, 0.025), 0, -0.05, 0);
    b.add('frame', kcylX(0.055, 0.5, 10), 0, -0.1, 0);
    b.add(t === 'u' ? 'trim' : 'inner', kcyl(0.12, 0.12, 0.04, 12), 0, 0.03, 0);
    if (t === 'l') b.hose('rubber', [V(0.12, 0.0, 0.1), V(0.2, -0.08, 0.12), V(0.22, -0.18, 0.08)], 0.016, 6);
    if (t === 'm') for (const sx of [1, -1]) b.piston(V(sx * 0.12, 0.02, -0.1), V(sx * 0.2, -0.1, -0.06), 0.022, 'trim');
  });
  kplate(pelvis, pal, k + ':pF', V(0, -0.08, 0.15), lt('pelvis.F', 'legs', 'pelvis'), (b) => {
    if (t === 'u') {
      b.add('armor2', ksph(1, 14, 8), 0, -0.07, 0.13, 0, 0, 0, true, 0.2, 0.11, 0.07);
      b.add('rust', kbox(0.04, 0.16, 0.03), 0, -0.08, 0.19, 0, 0, 0, false);
    } else if (t === 'm') {
      b.add('armor2', kbbox(0.48, 0.2, 0.09, 0.03), 0, -0.08, 0.15);
      b.add('hazard', kbox(0.42, 0.05, 0.02), 0, -0.13, 0.2, 0, 0, 0, false);
    } else {
      b.add('armor2', kbbox(0.4, 0.17, 0.05, 0.01), 0.02, -0.08, 0.15, 0.05, 0.08, 0.04);
      b.bolts('trim', [[-0.15, -0.02, 0.18], [0.17, -0.03, 0.18]], 'z', 0.016);
    }
  });
  kplate(pelvis, pal, k + ':pB', V(0, -0.05, -0.15), lt('pelvis.B', 'legs', 'pelvis', 1), (b) => {
    if (t === 'u') b.add('armor', ksph(1, 14, 8), 0, -0.05, -0.14, 0, 0, 0, true, 0.23, 0.1, 0.08);
    else b.add(t === 'l' ? 'rust' : 'armor', kbbox(0.5, 0.18, 0.09, t === 'm' ? 0.03 : 0.01), 0, -0.05, -0.15, 0, 0, t === 'l' ? -0.05 : 0);
  });
}

/**
 * Phase 7: knee actuator anchors (hip space -> knee space). Lower = beside the narrow front plate,
 * mid = outside the heavy thigh block. Upper legs have no exposed actuator.
 */
const KNEE_PISTON = { l: { x: 0.075, za: 0.1, zb: 0.115 }, m: { x: 0.16, za: 0.04, zb: 0.06 } } as const;
/** Phase 9: ankle actuator anchor (shin space), on the outside of the shin. */
const ANKLE_PISTON = { x: 0.085, z: 0.075 } as const;

function bipedThigh(hip: THREE.Group, pal: Palette, k: string, side: 1 | -1, T: number) {
  const t = pal.tk;
  const region = side > 0 ? 'legL' : 'legR';
  const sfx = side > 0 ? 'L' : 'R';
  frameSeg(hip, pal, k + ':thighF', (b) => {
    b.add('frame', kcylX(0.085, 0.15, 12), 0, 0, 0);
    b.add('trim', kcylX(0.06, 0.17, 10), 0, 0, 0);
    if (t === 'u') {
      b.add('frame', kcyl(0.05, 0.04, T, 8), 0, -T / 2, 0);
      b.add('inner', kcyl(0.06, 0.045, T * 0.7, 8), 0, -T * 0.45, -0.02, 0, 0, 0, true, 1, 1, 0.8); // muscle bundle
      b.add('glow', kbox(0.016, T * 0.5, 0.016), side * 0.045, -T / 2, 0.045, 0, 0, 0, false);
    } else {
      b.add('frame', kcyl(t === 'm' ? 0.06 : 0.045, t === 'm' ? 0.05 : 0.04, T, 6), 0, -T / 2, 0, 0, Math.PI / 6, 0);
      b.piston(V(0, -0.06, -0.075), V(0, -T + 0.06, -0.07), 0.026, 'frame');
      const P = KNEE_PISTON[t];
      b.add('frame', kbbox(0.05, 0.06, 0.06, 0.01), side * P.x * 0.85, -0.07, P.za - 0.02); // piston lug
    }
    if (t === 'l') b.hose('rubber', [V(-side * 0.05, -0.02, 0.05), V(-side * 0.08, -T * 0.5, 0.07), V(-side * 0.05, -T + 0.03, 0.06)], 0.014, 6);
  });
  kplate(hip, pal, k + ':thigh', V(0, -T * 0.47, 0.01), lt('thigh' + sfx, region, 'thigh'), (b) => {
    const yc = -T * 0.47;
    if (t === 'u') {
      // long tapered thigh shell (wide at the hip)
      b.add('armor', kcyl(0.13, 0.095, T * 0.82, 14), 0, yc + 0.02, 0.0, 0, 0, 0, true, 1, 1, 1.12);
      b.add('rust', kbox(0.02, T * 0.5, 0.1), side * 0.12, yc, 0.0, 0, 0, 0, false);
    } else if (t === 'm') {
      b.add('armor', kbbox(0.26, T * 0.76, 0.28, 0.05), 0, yc + 0.01, 0.0);
      b.add('armor2', kbbox(0.2, 0.06, 0.24, 0.02), 0, yc + T * 0.4, 0.0);
      b.add('hazard', kbox(0.265, 0.045, 0.285), 0, yc - T * 0.26, 0.0, 0, 0, 0, false);
    } else {
      // scrap: outer + rear sheets clamped round the strut (front-outer open for the knee actuator)
      b.add('armor', kbbox(0.16, T * 0.7, 0.2, 0.012), -side * 0.035, yc, -0.01, 0, 0, side * 0.04);
      b.add('armor2', kbbox(0.04, T * 0.6, 0.16, 0.006), side * 0.1, yc + 0.02, -0.05, 0, 0, -side * 0.05);
      for (const dy of [T * 0.22, -T * 0.2]) b.add('trim', kbox(0.2, 0.02, 0.22), -side * 0.02, yc + dy, -0.01, 0, 0, side * 0.04, false);
    }
  });
  kplate(hip, pal, k + ':thighF2', V(0, -T * 0.45, 0.15), lt('thigh' + sfx + '.F', region, 'thigh', 1), (b) => {
    const yc = -T * 0.45;
    if (t === 'u') b.add('armor2', kprism([[-0.02, 0.13], [0.04, 0.1], [0.04, -0.1], [-0.02, -0.14]], 0.15), 0, yc, 0.14);
    else if (t === 'm') {
      b.add('armor2', kbbox(0.2, T * 0.55, 0.05, 0.015), -side * 0.01, yc, 0.16);
      b.bolts('trim', [[-0.07, yc + 0.08, 0.19], [0.05, yc + 0.08, 0.19], [-0.07, yc - 0.08, 0.19], [0.05, yc - 0.08, 0.19]], 'z', 0.014);
    } else {
      b.add(side > 0 ? 'rust' : 'armor2', kbbox(0.13, T * 0.5, 0.035, 0.006), -side * 0.035, yc, 0.12, 0.04, 0, -side * 0.12);
      b.bolts('trim', [[-side * 0.0, yc + 0.08, 0.142], [-side * 0.07, yc - 0.07, 0.142]], 'z', 0.014);
    }
  });
}

function bipedShin(knee: THREE.Group, pal: Palette, k: string, side: 1 | -1, S: number) {
  const t = pal.tk;
  const region = side > 0 ? 'legL' : 'legR';
  const sfx = side > 0 ? 'L' : 'R';
  frameSeg(knee, pal, k + ':shinF', (b) => {
    b.add('frame', kcylX(0.075, 0.16, 12), 0, 0, 0);
    // Phase 9: geared knee (drive ring outside, bearing cap inside) / upper: slim bearing collar
    if (t !== 'u') {
      b.add('frame', gearX(0.085, 0.025, 12, 0.04), side * 0.095, 0, 0, 0, 0, 0, false);
      b.add('inner', kcylX(0.035, 0.03, 8), side * 0.115, 0, 0, 0, 0, 0, false);
      // ankle actuator (static, merged into the shin segment: no extra draw calls) down to the ankle yoke
      b.add('frame', kbbox(0.04, 0.05, 0.05, 0.008), side * ANKLE_PISTON.x, -S * 0.3, ANKLE_PISTON.z - 0.015);
      b.piston(V(side * ANKLE_PISTON.x, -S * 0.32, ANKLE_PISTON.z), V(side * ANKLE_PISTON.x, -S + 0.05, ANKLE_PISTON.z + 0.01), 0.018, 'frame');
    } else b.add('trim', kcylX(0.06, 0.19, 12), 0, 0, 0, 0, 0, 0, false);
    b.add('frame', t === 'u' ? kcyl(0.04, 0.034, S, 8) : kbox(t === 'm' ? 0.09 : 0.07, S, t === 'm' ? 0.09 : 0.07), 0, -S / 2, 0);
    if (t !== 'u') {
      b.piston(V(0, -0.04, -0.07), V(0, -S + 0.06, -0.065), 0.024, 'frame');
      const P = KNEE_PISTON[t];
      b.add('frame', kbbox(0.045, 0.05, 0.05, 0.01), side * P.x * 0.85, -0.06, P.zb - 0.02); // piston lug
    } else b.add('inner', kcyl(0.05, 0.035, S * 0.6, 8), 0, -S * 0.4, -0.03, 0, 0, 0, true, 1, 1, 0.8);
    for (const sx of [1, -1]) b.add('frame', kbox(0.02, 0.1, 0.08), sx * 0.06, -S + 0.04, 0);
  });
  kplate(knee, pal, k + ':knee', V(0, 0.01, 0.1), lt('knee' + sfx, region, 'shin', 1), (b) => {
    if (t === 'u') b.add('armor2', ksph(1, 12, 8), 0, 0.01, 0.1, 0, 0, 0, true, 0.085, 0.08, 0.05);
    else if (t === 'm') b.add('accent', kbbox(0.19, 0.16, 0.08, 0.025), -side * 0.01, 0.01, 0.1, -0.25, 0, 0);
    else b.add('rust', kbbox(0.14, 0.13, 0.045, 0.008), -side * 0.03, 0.01, 0.1, -0.3, 0, side * 0.15);
  });
  kplate(knee, pal, k + ':shin', V(0, -S * 0.52, 0), lt('shin' + sfx, region, 'shin'), (b) => {
    const yc = -S * 0.52;
    if (t === 'u') {
      // calf shell (fuller at the top, slim ankle)
      b.add('armor', kcyl(0.115, 0.075, S * 0.78, 14), 0, yc + 0.02, -0.01, 0, 0, 0, true, 1, 1, 1.18);
      b.add('rust', kbox(0.03, S * 0.5, 0.03), 0, yc, 0.125, 0, 0, 0, false);
    } else if (t === 'm') {
      // heavy work boot shaft (flares toward the foot)
      b.add('armor', kcyl(0.13, 0.155, S * 0.76, 4), 0, yc, 0, 0, Math.PI / 4, 0, true, 1, 1, 1.05);
      b.add('rust', kbbox(0.06, S * 0.5, 0.1, 0.015), side * 0.15, yc, -0.04);
    } else {
      b.add('armor', kcyl(0.11, 0.13, S * 0.7, 6), 0, yc, -0.01, 0, Math.PI / 6, 0);
      b.add('trim', kcyl(0.135, 0.135, 0.03, 6), 0, yc - S * 0.2, -0.01, 0, Math.PI / 6, 0);
    }
  });
  kplate(knee, pal, k + ':shinF2', V(0, -S * 0.45, 0.13), lt('shin' + sfx + '.F', region, 'shin', 2), (b) => {
    const yc = -S * 0.45;
    if (t === 'u') b.add('armor2', kprism([[0, 0.14], [0.05, 0.11], [0.03, -0.12], [0, -0.14]], 0.11), 0, yc, 0.1);
    else if (t === 'm') {
      b.add('armor2', kbbox(0.18, S * 0.5, 0.05, 0.015), 0, yc, 0.15);
      b.add('hazard', kbox(0.17, 0.04, 0.02), 0, yc - S * 0.15, 0.18, 0, 0, 0, false);
    } else {
      b.add('armor2', kbbox(0.13, S * 0.5, 0.03, 0.006), -side * 0.02, yc, 0.12, 0.05, 0, side * 0.08);
      b.bolts('trim', [[-side * 0.02, yc + 0.08, 0.14], [-side * 0.02, yc - 0.08, 0.14]], 'z', 0.014);
    }
  });
}

function bipedFoot(ankle: THREE.Group, pal: Palette, k: string, side: 1 | -1, ankleH: number) {
  const t = pal.tk;
  const region = side > 0 ? 'legL' : 'legR';
  const sfx = side > 0 ? 'L' : 'R';
  frameSeg(ankle, pal, k + ':footF', (b) => {
    b.add('frame', kcylX(0.055, 0.14, 10), 0, 0, 0);
    // Phase 9 foot structure: ankle yoke -> faceted sole (mid-foot) + hinged split toe + heel spur
    for (const sx of [1, -1]) b.add('frame', facetX([[-0.05, 0.03], [0.06, 0.03], [0.04, -ankleH + 0.05], [-0.07, -ankleH + 0.05]], 0.025, 0.006), sx * 0.08, 0, 0);
    b.add('frame', facetX([[-0.13, 0], [0.2, 0], [0.18, 0.045], [-0.1, 0.06], [-0.13, 0.04]], 0.17, 0.012), 0, -ankleH, 0);
    b.add('inner', kcylX(0.022, 0.19, 8), 0, -ankleH + 0.025, 0.2); // toe hinge pin
    for (const x of [-0.05, 0.05]) b.add(t === 'u' ? 'frame' : 'inner', facetX([[0, 0], [0.12, 0], [0.13, 0.02], [0, 0.045]], 0.07, 0.008), x, -ankleH, 0.2, 0.0, 0, 0);
    b.add('frame', facetX([[0, 0], [-0.08, 0], [-0.06, 0.04], [0, 0.06]], 0.07, 0.008), 0, -ankleH, -0.12); // heel spur
  });
  kplate(ankle, pal, k + ':foot', V(0, -0.04, 0.05), lt('foot' + sfx, region, 'foot'), (b) => {
    if (t === 'u') {
      b.add('armor', kprism([[-0.12, 0.0], [0.3, 0.0], [0.3, 0.04], [0.06, 0.1], [-0.12, 0.08]], 0.22), 0, -ankleH + 0.0, 0);
      b.add('armor2', ksph(1, 10, 6), 0, -0.02, -0.08, 0, 0, 0, true, 0.1, 0.06, 0.06);
      b.add('rust', kbox(0.23, 0.015, 0.36), 0, -ankleH + 0.005, 0.09, 0, 0, 0, false);
    } else if (t === 'm') {
      b.add('armor', kbbox(0.26, 0.11, 0.3, 0.03), 0, -0.03, 0.13);
      b.add('accent', kbbox(0.27, 0.06, 0.08, 0.015), 0, -0.05, 0.28);
      b.add('armor2', kbbox(0.23, 0.09, 0.12, 0.025), 0, -0.04, -0.1);
      b.add('hazard', kbox(0.265, 0.03, 0.2), 0, 0.03, 0.13, 0, 0, 0, false);
    } else {
      b.add('armor', kbbox(0.23, 0.07, 0.27, 0.008), 0, -0.04, 0.13, 0.03, side * 0.04, 0);
      b.add('rust', kbbox(0.21, 0.08, 0.11, 0.008), 0, -0.045, -0.1);
      b.bolts('trim', [[-0.08, -0.002, 0.2], [0.08, -0.002, 0.2]], 'y', 0.015);
    }
  });
}

function biped(def: PartDef, look: RobotLook): PartModel {
  const B = BIPED;
  const pal = new Palette(look, { accent: look.paint ?? def.visual.accent });
  const t = pal.tk;
  const g = new THREE.Group();
  const h = B.hip;
  const T = B.thigh, S = B.shin;

  // ---- pelvis (bob / sway / twist node)
  const pelvis = new THREE.Group();
  pelvis.position.y = h;
  pelvis.name = 'pelvis';
  g.add(pelvis);
  // Phase 9: look-based mesh variant (royal guard); gait / IK / stats unchanged
  const geoKit = look.body === 'royal' ? royalLegGeo(look) : hybridLegs(look);
  if (geoKit) geoKit.pelvis(pelvis); else bipedPelvis(pelvis, pal, `biped:${t}`);

  const legs: LegRig[] = [];
  for (const side of [1, -1] as const) {
    const sfx = side > 0 ? 'L' : 'R';
    const hip = new THREE.Group();
    hip.name = 'hip' + sfx;
    hip.rotation.order = 'ZXY';
    hip.position.set(side * B.hipX, -0.1, 0);
    pelvis.add(hip);
    if (geoKit) geoKit.thigh(hip, side, T); else bipedThigh(hip, pal, `biped:${t}:${sfx}`, side, T);

    const knee = new THREE.Group();
    knee.name = 'knee' + sfx;
    knee.position.y = -T;
    hip.add(knee);
    if (geoKit) geoKit.shin(knee, side, S); else bipedShin(knee, pal, `biped:${t}:${sfx}`, side, S);
    if (t !== 'u' && !geoKit) {
      // Phase 7: live knee actuator (thigh -> shin), telescopes as the knee bends
      const P = KNEE_PISTON[t];
      livePiston(hip, pal, `knee:${t}`, V(side * P.x, -0.07, P.za), knee, V(side * P.x, -0.06, P.zb), 0.028, 0.25, 0.25, t === 'm' ? 'trim' : 'frame');
    }

    const ankle = new THREE.Group();
    ankle.name = 'ankle' + sfx;
    ankle.rotation.order = 'XZY';
    ankle.position.y = -S;
    knee.add(ankle);
    if (geoKit) geoKit.foot(ankle, side, B.ankleH); else bipedFoot(ankle, pal, `biped:${t}:${sfx}`, side, B.ankleH);
    legs.push({ side, hip, knee, ankle, px: side * (B.hipX + 0.02), pz: 0.02, stance: true, sx0: 0, sz0: 0 });
  }

  // ---- gait state
  let phase = 0, gw = 0, kneel = 0, crouchS = 0, idleT = Math.random() * 10;
  let svx = 0, svz = 0, sw = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };
  const foot = { x: 0, y: 0, z: 0, pitch: 0 };
  const hipW = new THREE.Vector3();

  /** 2-bone IK: places `leg`'s ankle at (tx, ty, tz) given in pelvis space; foot pitch fp (+ = toe down). */
  const solveLeg = (leg: LegRig, tx: number, ty: number, tz: number, fp: number) => {
    hipW.copy(leg.hip.position);
    const dx = tx - hipW.x, dy = ty - hipW.y, dz = tz - hipW.z;
    const roll = Math.atan2(dx, -dy);
    const down = Math.sqrt(dx * dx + dy * dy);
    let dist = Math.sqrt(down * down + dz * dz);
    dist = clamp(dist, 0.12, (T + S) * 0.999);
    const cosK = clamp((T * T + S * S - dist * dist) / (2 * T * S), -1, 1);
    const knee = Math.PI - Math.acos(cosK);
    const cosA = clamp((T * T + dist * dist - S * S) / (2 * T * dist), -1, 1);
    const phi = Math.atan2(dz, down);
    const hipP = -phi - Math.acos(cosA);
    leg.hip.rotation.set(hipP, 0, roll);
    leg.knee.rotation.x = knee;
    leg.ankle.rotation.set(-(hipP + knee) + fp, 0, -roll);
  };

  return {
    object: g, tip: pelvis, glow: [], hipHeight: h,
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      idleT += dt;
      // velocity (legs frame); treadmill fallback when the rig doesn't move but claims speed
      let vx = a.localVel.x, vz = a.localVel.z;
      const vm0 = Math.hypot(vx, vz);
      if (a.speed > 0.3 && vm0 < a.speed * 0.25) { vx = 0; vz = a.speed; }
      svx = damp(svx, vx, 12, dt);
      svz = damp(svz, vz, 12, dt);
      const vm = Math.hypot(svx, svz);
      const w = clamp(a.turnRate, -6, 6);

      // interaction poses
      const act = a.action.kind;
      const kneelT = act === 'salvage' ? 1 : 0;
      // rig.crouch is the generic NPC request; during an action the action decides the pose
      let crouchT = act === 'none' ? a.crouch * 0.8 : 0;
      if (act === 'graftArm' || act === 'graftExtra') crouchT = Math.max(crouchT, 0.35);
      else if (act === 'graftLegs') crouchT = Math.max(crouchT, 0.55);
      else if (act === 'detach') crouchT = Math.max(crouchT, 0.45);
      else if (act === 'repair') crouchT = Math.max(crouchT, 0.15);
      else if (act === 'dormant') crouchT = Math.max(crouchT, 0.6);
      else if (act === 'grab') crouchT = Math.max(crouchT, 0.75 * Math.sin(Math.PI * clamp(a.action.progress / 0.9, 0, 1)));
      kneel = damp(kneel, kneelT, 7, dt);
      crouchS = damp(crouchS, crouchT, 8, dt);

      // gait weight + cadence
      const se = Math.max(vm, Math.abs(w) * 0.35);
      const busy = Math.max(kneel, act !== 'none' && act !== 'grab' ? 1 : 0);
      gw = damp(gw, se > 0.25 && busy < 0.5 ? 1 : 0, se > 0.25 ? 8 : 5, dt);
      const lat = vm > 0.05 ? Math.abs(svx) / vm * (vm / Math.max(se, 1e-3)) : 0;
      const run = clamp((vm - 2) / 4, 0, 1);
      const duty = lerp(B.dutyWalk, B.dutyRun, run);
      const L = Math.min(B.strideBase + B.stridePerSpeed * se, B.strideMax) * (1 - 0.45 * lat);
      // cadence: v / stride, raised when a stance would exceed the leg's reach (no foot sliding)
      const uMax = vm + Math.abs(w) * 0.45;
      const f = Math.max(se / L, uMax * duty / B.sweepMax, gw > 0.02 ? B.minCadence : 0);
      phase = (phase + f * dt) % 1;
      const liftH = (B.liftBase + B.liftPerSpeed * Math.min(vm, 5)) * gw;

      // pelvis: bob, sway, twist
      const bobA = (0.022 + 0.02 * Math.min(vm / 4, 1)) * gw;
      const sway = 0.035 * gw * (1 - run * 0.7);
      const idleShift = Math.sin(idleT * 0.8) * 0.018 * (1 - gw) * (1 - kneel);
      const swayX = sway * Math.cos(2 * Math.PI * (phase - duty / 2)) + idleShift;
      sw = swayX;
      const drop = 0.07 * run * gw + crouchS * 0.27 + kneel * 0.38;
      const pelvisY = h - bobA * Math.cos(4 * Math.PI * phase) - drop + Math.sin(idleT * 1.9) * 0.006 * (1 - gw);
      const twist = -0.12 * gw * Math.cos(2 * Math.PI * phase) * Math.min(vm / 2, 1) * (svz >= 0 ? 1 : -1);
      pelvis.position.set(swayX, pelvisY, 0);
      pelvis.rotation.set(0, twist, 0);
      const cT = Math.cos(-twist), sT = Math.sin(-twist);

      for (const leg of legs) {
        const sx = leg.side;
        const lp = (phase + (sx > 0 ? 0 : 0.5)) % 1;
        const nx = sx * (B.hipX + 0.02 + crouchS * 0.05), nz = 0.02;
        let lift = 0, fp = 0;
        if (lp < duty) {
          // planted: the foot stays fixed on the ground -> in the legs frame it moves by -(v + w x p)
          if (!leg.stance) { leg.stance = true; }
          const ox = leg.px, oz = leg.pz;
          leg.px += (-svx - w * oz) * dt;
          leg.pz += (-svz + w * ox) * dt;
          const s = lp / duty;
          // heel strike -> flat -> toe-off (heel rises late in the stance)
          fp = (s > 0.75 ? (s - 0.75) * 1.4 : 0) * gw * (svz >= -0.1 ? 1 : -1);
        } else {
          if (leg.stance) { leg.stance = false; leg.sx0 = leg.px; leg.sz0 = leg.pz; }
          const s = (lp - duty) / (1 - duty);
          const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, s * 1.08));
          // landing point: ahead of neutral by half a stance travel (foot ground velocity v + w x r)
          const Tc = 1 / Math.max(f, 1e-3);
          const ux = svx + w * nz, uz = svz - w * nx;
          let lx = ux * duty * Tc * 0.5, lz = uz * duty * Tc * 0.5;
          const ll = Math.hypot(lx, lz), lim = B.sweepMax * 0.5;
          if (ll > lim) { lx *= lim / ll; lz *= lim / ll; }
          leg.px = lerp(leg.sx0, nx + lx * gw, e);
          leg.pz = lerp(leg.sz0, nz + lz * gw, e);
          lift = liftH * Math.sin(Math.PI * s);
          fp = -0.35 * Math.sin(Math.PI * s * 0.8 + 0.6) * gw * Math.min(vm / 2, 1);
        }
        // settle to the neutral stance when the gait fades out; never leave the leg's reach
        const settle = 1 - Math.exp(-(1 - gw) * 10 * dt);
        leg.px = lerp(leg.px, nx, settle);
        leg.pz = lerp(leg.pz, nz, settle);
        const ex = leg.px - nx, ez = leg.pz - nz, el = Math.hypot(ex, ez);
        if (el > B.sweepMax * 0.55) { leg.px = nx + ex * B.sweepMax * 0.55 / el; leg.pz = nz + ez * B.sweepMax * 0.55 / el; }
        let fx = leg.px + (lp >= duty ? sx * 0.05 * Math.sin(Math.PI * (lp - duty) / (1 - duty)) * lat : 0);
        // neutral stance (wider when crouching)
        let fy = B.ankleH + lift;
        let fz = leg.pz;
        let fpitch = fp;
        // kneel (salvage): right knee down, left foot forward
        if (kneel > 0.001) {
          const kx = sx > 0 ? 0.22 : -0.2, ky = sx > 0 ? B.ankleH : 0.16, kz = sx > 0 ? 0.3 : -0.42, kp = sx > 0 ? 0 : 0.95;
          const k = smooth(kneel);
          fx = lerp(fx, kx, k); fy = lerp(fy, ky, k); fz = lerp(fz, kz, k); fpitch = lerp(fpitch, kp, k);
        }
        foot.x = fx; foot.y = fy; foot.z = fz; foot.pitch = fpitch;
        // legs space -> pelvis space (undo sway, height, twist)
        const px = foot.x - swayX, py = foot.y - pelvisY, pz = foot.z;
        const tx = px * cT + pz * sT, tz = -px * sT + pz * cT;
        solveLeg(leg, tx, py, tz, foot.pitch);
      }

      out.bob = pelvisY - h;
      out.pitch = 0;
      out.roll = sw * 0.9;
      return out;
    },
  };
}

// ================================================================== TRACKED
/**
 * Long low tread loops with a big toothed drive sprocket (rear), an idler (front), road wheels,
 * return rollers and armoured side skirts. Treads run from localVel.z with left/right differential
 * while turning; the hull pitches on acceleration / braking and bumps when riding obstacles.
 */
function tracked(def: PartDef, look: RobotLook): PartModel {
  const M = legMats(def, look);
  const g = new THREE.Group();
  const treadMat = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.8, metalness: 0.5 });
  const accent = new THREE.MeshStandardMaterial({ color: def.visual.accent, metalness: 0.5, roughness: 0.5 });
  const h = 0.75;
  const R = 0.2, L = 1.2, C = R + 0.03, X = 0.5, W = 0.3;
  const P = 2 * L + 2 * Math.PI * R;
  const N = 22; // Phase 9: more, shorter links with grousers (instanced: one draw call per side)

  // hull (suspended: pitches on accel / brake)
  const pal = new Palette(look, { part: def.visual.color, accent: def.visual.accent });
  const tk = pal.tk;
  const hull = new THREE.Group();
  g.add(hull);
  frameSeg(hull, pal, `trk:${tk}:hull`, (b) => {
    b.add('frame', kbbox(0.6, 0.3, 1.15, 0.03), 0, 0.48, 0);
    b.add('frame', kbbox(0.42, 0.12, 0.5, 0.02), 0, h - 0.06, 0);
    b.add('inner', kcyl(0.17, 0.17, 0.05, 14), 0, h + 0.005, 0);           // slew ring under the hips
    for (const sx of [1, -1]) {
      b.add('frame', kcyl(0.045, 0.055, 0.34, 8), sx * 0.17, 0.82, -0.52);  // exhaust stacks
      b.add('inner', kcyl(0.05, 0.05, 0.03, 8), sx * 0.17, 0.99, -0.52);
    }
    b.add('rubber', kcylX(0.06, 0.5, 8), 0, 0.42, 0.55);                  // hydraulic line bundle
    if (tk === 'l') b.hose('rubber', [V(0.2, 0.6, -0.4), V(0.32, 0.66, -0.1), V(0.25, 0.7, 0.2)], 0.02, 8);
  });
  kplate(hull, pal, `trk:${tk}:deck`, V(0, h - 0.07, -0.05), { id: 'deck', region: 'legs', zone: 'chassis' }, (b) => {
    b.add('armor', kbbox(0.82, 0.07, 1.0, tk === 'u' ? 0.03 : 0.012), 0, h - 0.07, -0.05);
    if (tk === 'm') b.add('hazard', kbox(0.84, 0.04, 0.06), 0, h - 0.06, 0.45, 0, 0, 0, false);
    else if (tk === 'l') b.add('rust', kbbox(0.3, 0.02, 0.3, 0.005), 0.18, h - 0.025, -0.2, 0, 0.3, 0, false);
    else for (const sx of [1, -1]) b.add('glow', kbox(0.02, 0.012, 0.6), sx * 0.36, h - 0.03, -0.05, 0, 0, 0, false);
    b.bolts('trim', [[-0.36, h - 0.03, 0.38], [0.36, h - 0.03, 0.38], [-0.36, h - 0.03, -0.48], [0.36, h - 0.03, -0.48]], 'y', 0.018);
  });
  kplate(hull, pal, `trk:${tk}:glacis`, V(0, 0.5, 0.7), { id: 'glacis', region: 'legs', zone: 'chassis', order: 1 }, (b) => {
    b.add('accent', kbbox(0.7, 0.32, 0.08, 0.015), 0, 0.5, 0.7, -0.45, 0, 0);
    if (tk === 'm') b.add('hazard', kbox(0.6, 0.08, 0.02), 0, 0.52, 0.745, -0.45, 0, 0, false);
    for (const sx of [1, -1]) {
      b.add('trim', kbbox(0.1, 0.07, 0.08, 0.015), sx * 0.26, 0.64, 0.66);
      b.add('lamp', kcyl(0.028, 0.028, 0.02, 8), sx * 0.26, 0.64, 0.705, Math.PI / 2, 0, 0, false);
    }
  });

  // treads: one instanced mesh per side (N plates, matrices written by layout())
  const plateGeo = geo(`trkLink:${N}`, () => mergeGeos([
    new THREE.BoxGeometry(W + 0.04, 0.035, (P / N) * 0.78).toNonIndexed(),
    new THREE.BoxGeometry(W + 0.04, 0.03, 0.025).translate(0, -0.03, 0).toNonIndexed(), // grouser
    new THREE.BoxGeometry(0.06, 0.03, (P / N) * 0.5).translate(0, 0.03, 0).toNonIndexed(), // guide horn
  ]));
  const sides: { plates: THREE.InstancedMesh; spin: THREE.Object3D[]; off: number }[] = [];
  for (const sx of [1, -1] as const) {
    const t = new THREE.Group();
    t.position.x = sx * X;
    g.add(t);
    frameSeg(t, pal, `trk9:${tk}:run:${sx}`, (b) => {
      b.add('rubber', kbox(W - 0.06, 2 * R - 0.08, L), 0, C, 0);
      for (const z of [-0.42, -0.14, 0.14, 0.42]) {                         // road wheels with hubs
        b.add('rubber', kcylX(0.11, W - 0.02, 12), 0, 0.13, z);
        for (const dx of [1, -1]) b.add('frame', kcylX(0.09, 0.02, 10), dx * (W / 2 - 0.005), 0.13, z, 0, 0, 0, false);
        b.add('trim', kcylX(0.045, W + 0.03, 8), 0, 0.13, z);
        // Phase 9 suspension: trailing swing arm from a hull pivot + coil-over damper
        const ox = -sx * (W / 2 + 0.035); // inner face (the outer face is under the skirt)
        b.add('frame', facetX([[0.0, -0.025], [0.16, -0.02], [0.16, 0.02], [0.0, 0.025]], 0.035, 0.008), ox, 0.13, z, -0.55, 0, 0);
        b.add('inner', kcylX(0.03, 0.06, 8), ox, 0.215, z + 0.13, 0, 0, 0, false);
        b.add('rod', kcyl(0.012, 0.012, 0.15, 6), ox, 0.21, z + 0.05, -0.5, 0, 0, false);
        b.add('trim', kcyl(0.026, 0.026, 0.07, 8), ox, 0.225, z + 0.06, -0.5, 0, 0, false);
      }
      for (const z of [-0.3, 0.3]) b.add('rod', kcylX(0.05, W - 0.06, 8), 0, C + R - 0.04, z);
      b.piston(V(0, C + 0.04, L / 2 - 0.12), V(0, C + 0.06, L / 2 - 0.36), 0.022, 'frame'); // idler tensioner
    });
    const sprocket = sm(sprocketGeo(R - 0.01, W - 0.02, 10), accent, 0, C, -L / 2);
    const idler = sm(geo('trkIdler', () => mergeGeos([
      new THREE.CylinderGeometry(R - 0.04, R - 0.04, W - 0.04, 14).rotateZ(Math.PI / 2).toNonIndexed(),
      new THREE.BoxGeometry(W, R * 1.3, 0.05).toNonIndexed(),
    ])), M.strut, 0, C, L / 2);
    t.add(sprocket, idler);
    const plates = new THREE.InstancedMesh(plateGeo, treadMat, N);
    plates.userData.sharedResources = true; // shared geometry; treadMat released by the keeper
    plates.frustumCulled = false;
    t.add(plates);
    // armoured side skirt over the upper run (tier: scrap sheets / hazard panel / sleek fairing)
    kplate(t, pal, `trk:${tk}:skirt:${sx}`, V(sx * (W / 2 + 0.04), C + 0.12, 0), { id: 'skirt' + (sx > 0 ? 'L' : 'R'), region: 'legs', zone: 'chassisOuter' }, (b) => {
      const x = sx * (W / 2 + 0.04), y = C + 0.12;
      if (tk === 'l') {
        b.add('armor', kbbox(0.05, 0.24, L * 0.6, 0.008), x, y, 0.28, 0.03, 0, 0);
        b.add('rust', kbbox(0.05, 0.22, L * 0.55, 0.008), x + sx * 0.01, y - 0.01, -0.36, -0.04, 0, 0);
        b.bolts('trim', [[x + sx * 0.03, y + 0.08, 0.5], [x + sx * 0.03, y + 0.08, 0.05], [x + sx * 0.04, y + 0.07, -0.25], [x + sx * 0.04, y + 0.07, -0.6]], 'x', 0.016);
      } else {
        b.add('armor', kbbox(0.06, 0.26, L + 0.3, tk === 'u' ? 0.025 : 0.012), x, y, 0);
        if (tk === 'm') b.add('hazard', kbox(0.02, 0.07, L * 0.8), x + sx * 0.035, y + 0.05, 0, 0, 0, 0, false);
        else b.add('rust', kbox(0.02, 0.03, L), x + sx * 0.035, y - 0.04, 0, 0, 0, 0, false);
      }
    });
    sides.push({ plates, spin: [sprocket, idler], off: 0 });
  }
  // overdrive: exhaust flames out of the stacks
  const flame = flameMat(0xff8a30);
  const flames: THREE.Mesh[] = [];
  for (const sx of [1, -1]) {
    const f = sm(flameGeo(0.06, 'down'), flame, sx * 0.17, 1.0, -0.52, false);
    f.rotation.x = Math.PI; // point up
    f.visible = false;
    hull.add(f);
    flames.push(f);
  }
  keepMaterials(g, [...M.all, treadMat, accent, flame]);

  /** Places plate i at arc-length s on the loop (bottom run moves backward as s grows). */
  const dummy = new THREE.Object3D();
  const place = (m: THREE.InstancedMesh, i: number, s: number) => {
    s = ((s % P) + P) % P;
    if (s < L) { dummy.position.set(0, C - R, L / 2 - s); dummy.rotation.x = 0; }
    else if ((s -= L) < Math.PI * R) { const a = s / R; dummy.position.set(0, C - R * Math.cos(a), -L / 2 - R * Math.sin(a)); dummy.rotation.x = a; }
    else if ((s -= Math.PI * R) < L) { dummy.position.set(0, C + R, -L / 2 + s); dummy.rotation.x = Math.PI; }
    else {
      const a = (s - L) / R;
      dummy.position.set(0, C + R * Math.cos(a), L / 2 + R * Math.sin(a));
      dummy.rotation.x = Math.PI + a;
    }
    dummy.updateMatrix();
    m.setMatrixAt(i, dummy.matrix);
  };
  const layout = () => {
    for (const side of sides) {
      for (let i = 0; i < N; i++) place(side.plates, i, side.off + (i / N) * P);
      side.plates.instanceMatrix.needsUpdate = true;
    }
  };
  layout();
  let od = 0;

  let t = 0, sv = 0, acc = 0, pitch = 0, pv = 0, lastAir = 0, rough = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.3, L / 2 + R + 0.2);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      t += dt;
      let vz = a.localVel.z;
      if (a.speed > 0.3 && Math.abs(vz) < a.speed * 0.25) vz = a.speed;
      const nsv = damp(sv, vz, 10, dt);
      if (dt > 0) acc = damp(acc, (nsv - sv) / dt, 5, dt);
      sv = nsv;
      // differential: turning left (turnRate > 0) runs the right tread faster
      const w = clamp(a.turnRate, -8, 8);
      sides[0].off += (sv - w * X) * dt;
      sides[1].off += (sv + w * X) * dt;
      for (const side of sides) {
        side.spin[0].rotation.x = side.off / (R - 0.01);
        side.spin[1].rotation.x = side.off / (R - 0.04);
      }
      layout();
      // suspension: accel -> nose up (lean back), brake -> nose dive; obstacle ride -> bump
      const air = a.airborne;
      const climb = dt > 0 ? (air - lastAir) / dt : 0;
      lastAir = air;
      const target = clamp(-acc * 0.012, -0.09, 0.09) + clamp(-climb * 0.08, -0.12, 0.12) + (a.abilityActive ? 0.05 : 0);
      // damped spring for a heavy feel
      pv += ((target - pitch) * 90 - pv * 12) * dt;
      pitch += pv * dt;
      hull.rotation.x = pitch * 0.6;
      // overdrive: stack flames + heavier tread chatter
      od = damp(od, a.abilityActive ? 1 : 0, a.abilityActive ? 18 : 6, dt);
      for (const f of flames) {
        f.visible = od > 0.05;
        const fl = od * (0.5 + Math.random() * 0.45);
        f.scale.set(1 + od * 0.4, fl, 1 + od * 0.4);
      }
      const work = Math.min(1, Math.abs(sv) / 5 + Math.abs(w) * 0.15);
      rough = air > 0.02 ? Math.sin(t * 23) * 0.012 : 0;
      out.bob = Math.sin(t * 38) * 0.01 * work + rough + (a.abilityActive ? 0.02 : 0);
      out.pitch = pitch;
      out.roll = clamp(-sv * w * 0.006, -0.05, 0.05);
      return out;
    },
  };
}

// ================================================================== WHEELED
/**
 * Four big exposed wheels on visible suspension arms + shocks around a slim raised chassis.
 * Front wheels steer; the chassis squats on acceleration, dives on braking and rolls in corners
 * (the arms re-aim at the wheel hubs so nothing detaches). Nitro: big twin exhaust flames.
 */
function wheeled(def: PartDef, look: RobotLook): PartModel {
  const M = legMats(def, look);
  const g = new THREE.Group();
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.95, metalness: 0.05 });
  const accent = new THREE.MeshStandardMaterial({ color: def.visual.accent, metalness: 0.4, roughness: 0.45 });
  const flame = flameMat(0xff7a30);
  const flameCore = flameMat(0xffe0a0, 0.9);
  const h = 0.86;
  const R = 0.36, Wd = 0.26, X = 0.64, Zf = 0.56, Zb = -0.56;

  const pal = new Palette(look, { part: def.visual.color, accent: def.visual.accent });
  const tk = pal.tk;
  const chassis = new THREE.Group();
  g.add(chassis);
  frameSeg(chassis, pal, `whl:${tk}:frame`, (b) => {
    b.add('part', kbbox(0.34, 0.2, 1.36, 0.03), 0, 0.6, 0);
    b.add('frame', kbbox(0.4, 0.14, 0.42, 0.02), 0, h - 0.07, 0);
    b.add('inner', kcyl(0.16, 0.16, 0.05, 14), 0, h + 0.005, 0);
    for (const sx of [1, -1]) b.add('frame', kcylX(0.06, 0.26, 8), sx * 0.12, 0.55, -0.78, 0, Math.PI / 2, 0); // exhaust pipes (along Z)
    b.add('frame', kbbox(0.2, 0.12, 0.16, 0.02), 0, 0.72, -0.5);           // engine block
    // Phase 9: axle beams + differentials, drive shaft, suspension towers
    for (const z of [Zf, Zb]) {
      b.add('frame', kcylX(0.045, 0.5, 8), 0, 0.5, z);
      b.add('trim', facetX([[-0.08, -0.07], [0.08, -0.07], [0.06, 0.07], [-0.06, 0.07]], 0.16, 0.012), 0, 0.5, z);
      for (const sx of [1, -1]) b.add('frame', facetX([[-0.06, 0], [0.06, 0], [0.03, 0.22], [-0.03, 0.22]], 0.06, 0.01), sx * 0.16, 0.56, z - Math.sign(z) * 0.12);
    }
    b.add('rod', kcyl(0.03, 0.03, Zf - Zb, 8), 0, 0.5, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 3; i++) b.add('trim', kbox(0.22, 0.012, 0.15), 0, 0.79 + i * 0.012, -0.5, 0, 0, 0, false);
  });
  kplate(chassis, pal, `whl:${tk}:deck`, V(0, h - 0.06, -0.04), { id: 'deck', region: 'legs', zone: 'chassis' }, (b) => {
    b.add('armor', kbbox(0.6, 0.07, 0.72, tk === 'u' ? 0.03 : 0.012), 0, h - 0.06, -0.04);
    if (tk === 'l') b.add('rust', kbbox(0.24, 0.02, 0.26, 0.005), -0.12, h - 0.015, 0.1, 0, 0.25, 0, false);
    else if (tk === 'm') b.add('hazard', kbox(0.6, 0.03, 0.06), 0, h - 0.02, 0.3, 0, 0, 0, false);
    else b.add('glow', kbox(0.5, 0.012, 0.02), 0, h - 0.02, 0.33, 0, 0, 0, false);
  });
  kplate(chassis, pal, `whl:${tk}:nose`, V(0, 0.6, 0.78), { id: 'nose', region: 'legs', zone: 'chassis', order: 1 }, (b) => {
    b.add('accent', kbbox(0.44, 0.14, 0.3, 0.03), 0, 0.6, 0.78);
    b.add('frame', kbox(0.5, 0.05, 0.06), 0, 0.55, 0.95);                    // bumper bar
    for (const sx of [1, -1]) b.add('lamp', kcyl(0.03, 0.03, 0.02, 8), sx * 0.15, 0.63, 0.935, Math.PI / 2, 0, 0, false);
  });
  kplate(chassis, pal, `whl:${tk}:spoiler`, V(0, 0.9, -0.77), { id: 'spoiler', region: 'legs', zone: 'chassisOuter', order: 1 }, (b) => {
    b.add('accent', kbbox(0.9, 0.05, 0.22, 0.012), 0, 0.98, -0.78);
    for (const sx of [1, -1]) b.add('frame', kbox(0.05, 0.26, 0.07), sx * 0.26, 0.84, -0.76);
    b.add('glow', kbox(0.7, 0.02, 0.02), 0, 0.96, -0.895, 0, 0, 0, false);  // tail light bar
  });

  // Phase 9: tyre with tread lugs; hub = dished rim, five spokes, lug nuts, brake disc + caliper, axle stub
  const tireGeo = geo(`whlTire9:${R}:${Wd}`, () => {
    const parts = [new THREE.CylinderGeometry(R * 0.96, R * 0.96, Wd, 18).rotateZ(Math.PI / 2).toNonIndexed()];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      for (const s of [1, -1]) parts.push(new THREE.BoxGeometry(Wd * 0.46, 0.035, 0.07).rotateY(s * 0.35)
        .translate(s * Wd * 0.24, R * 0.97, 0).rotateX(a + (s > 0 ? 0 : Math.PI / 18)).toNonIndexed());
    }
    return mergeGeos(parts);
  });
  const hubGeo = geo('whlHub9', () => {
    const parts = [
      new THREE.CylinderGeometry(R * 0.62, R * 0.62, Wd + 0.02, 10).rotateZ(Math.PI / 2).toNonIndexed(),
      new THREE.CylinderGeometry(R * 0.2, R * 0.24, Wd + 0.12, 8).rotateZ(Math.PI / 2).toNonIndexed(),
      new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.02, 12).rotateZ(Math.PI / 2).translate(-(Wd / 2 + 0.03), 0, 0).toNonIndexed(), // brake disc
    ];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      for (const s of [1, -1]) {
        parts.push(new THREE.BoxGeometry(0.04, R * 0.5, 0.06).translate(s * (Wd / 2 + 0.02), R * 0.32, 0).rotateX(a).toNonIndexed()); // spoke
        parts.push(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6).rotateZ(Math.PI / 2).translate(s * (Wd / 2 + 0.05), R * 0.14, 0).rotateX(a + 0.6).toNonIndexed()); // lug nut
      }
    }
    return mergeGeos(parts);
  });
  const armGeo = geo('whlArm9', () => mergeGeos([
    new THREE.BoxGeometry(1, 0.06, 0.12).translate(0.5, 0, 0).toNonIndexed(),
    new THREE.BoxGeometry(1, 0.03, 0.05).translate(0.5, 0.045, 0).toNonIndexed(), // stiffening rib
  ]));
  // coil-over damper: rod + coil spring (stretches with the shock, like a real spring)
  const shockGeo = geo('whlShock9', () => {
    const parts = [new THREE.CylinderGeometry(0.03, 0.03, 1, 8).translate(0, 0.5, 0).toNonIndexed(),
      new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8).translate(0, 0.82, 0).toNonIndexed()];
    for (let i = 0; i < 6; i++) parts.push(new THREE.TorusGeometry(0.06, 0.012, 4, 10).rotateX(Math.PI / 2 + 0.15).translate(0, 0.12 + i * 0.1, 0).toNonIndexed());
    return mergeGeos(parts);
  });

  interface Corner { steer: THREE.Group; spin: THREE.Group; arm: THREE.Mesh; shock: THREE.Mesh; pivot: THREE.Vector3; top: THREE.Vector3; hub: THREE.Vector3; front: boolean; sx: number }
  const corners: Corner[] = [];
  for (const z of [Zf, Zb]) {
    for (const sx of [1, -1] as const) {
      const hub = new THREE.Vector3(sx * X, R, z);
      const steer = new THREE.Group();
      steer.position.copy(hub);
      g.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);
      spin.add(sm(tireGeo, tireMat));
      spin.add(sm(hubGeo, accent, 0, 0, 0, false));
      // suspension arm + shock live in the legs frame, re-aimed every frame
      const arm = sm(armGeo, M.strut, 0, 0, 0, false);
      arm.rotation.order = 'YZX';
      const shock = sm(shockGeo, M.rod, 0, 0, 0, false);
      g.add(arm, shock);
      // fender (armour): curved mudguard + tier detail
      kplate(g, pal, `whl:${tk}:fender:${z > 0 ? 'F' : 'B'}:${sx}`, V(sx * X, R, z), { id: `fender${z > 0 ? 'F' : 'B'}${sx > 0 ? 'L' : 'R'}`, region: 'legs', zone: 'chassisOuter' }, (b) => {
        b.add('armor', new THREE.CylinderGeometry(R + 0.08, R + 0.08, Wd + 0.06, 12, 1, true, -Math.PI / 2.4, Math.PI / 1.2).rotateZ(Math.PI / 2), sx * X, R, z);
        b.add(tk === 'm' ? 'hazard' : tk === 'l' ? 'rust' : 'trim', new THREE.CylinderGeometry(R + 0.09, R + 0.09, 0.04, 12, 1, true, -Math.PI / 2.4, Math.PI / 1.2).rotateZ(Math.PI / 2), sx * (X + Wd / 2 + 0.01), R, z);
      });
      corners.push({
        steer, spin, arm, shock, front: z > 0, sx,
        pivot: new THREE.Vector3(sx * 0.17, 0.56, z), top: new THREE.Vector3(sx * 0.15, 0.74, z - Math.sign(z) * 0.12), hub,
      });
    }
  }
  const flames: THREE.Mesh[] = [];
  for (const x of [0.12, -0.12]) {
    const f = sm(flameGeo(0.075, 'back'), flame, x, 0.55, -0.92, false);
    const fc = sm(flameGeo(0.04, 'back'), flameCore, x, 0.55, -0.92, false);
    f.visible = fc.visible = false;
    chassis.add(f, fc);
    flames.push(f, fc);
  }
  keepMaterials(g, [...M.all, tireMat, accent, flame, flameCore]);

  const _p = new THREE.Vector3(), _q = new THREE.Vector3();
  let roll = 0, steerA = 0, t = 0, sv = 0, acc = 0, pitch = 0, pv = 0, bank = 0, nitro = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.45, 0.95);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      t += dt;
      let vz = a.localVel.z;
      if (a.speed > 0.3 && Math.abs(vz) < a.speed * 0.25) vz = a.speed;
      const nsv = damp(sv, vz, 10, dt);
      if (dt > 0) acc = damp(acc, (nsv - sv) / dt, 5, dt);
      sv = nsv;
      roll += (sv / R) * dt;
      for (const c of corners) c.spin.rotation.x = roll;
      const w = clamp(a.turnRate, -6, 6);
      steerA = damp(steerA, clamp(w * 0.14 * Math.sign(sv || 1), -0.5, 0.5), 14, dt);
      for (const c of corners) c.steer.rotation.y = c.front ? steerA : -steerA * 0.25;
      // squat / dive (spring) + cornering roll (lean out of the turn)
      const target = clamp(-acc * 0.009, -0.07, 0.07);
      pv += ((target - pitch) * 120 - pv * 14) * dt;
      pitch += pv * dt;
      bank = damp(bank, clamp(-sv * w * 0.012, -0.09, 0.09), 6, dt);
      chassis.rotation.set(pitch * 0.8, 0, -bank * 0.8);
      chassis.updateMatrix();
      // re-aim suspension arms / shocks from the (tilted) chassis to the fixed hubs
      for (const c of corners) {
        _p.copy(c.pivot).applyMatrix4(chassis.matrix);
        const dx = c.hub.x - _p.x, dy = c.hub.y - _p.y, dz = c.hub.z - _p.z;
        c.arm.position.copy(_p);
        c.arm.rotation.set(0, Math.atan2(-dz, Math.abs(dx)) * c.sx, Math.atan2(dy, Math.abs(dx)) * c.sx);
        c.arm.scale.x = Math.hypot(dx, dy, dz) * c.sx;
        _q.copy(c.top).applyMatrix4(chassis.matrix);
        const ex = c.hub.x * 0.75 - _q.x, ey = c.hub.y + 0.05 - _q.y, ez = c.hub.z - _q.z;
        const len = Math.hypot(ex, ey, ez);
        c.shock.position.copy(_q);
        c.shock.scale.set(1, len, 1);
        c.shock.quaternion.setFromUnitVectors(UP, _p.set(ex / len, ey / len, ez / len));
      }
      nitro = damp(nitro, a.abilityActive ? 1 : 0, a.abilityActive ? 20 : 8, dt);
      const len = nitro * (1.6 + Math.random() * 0.9);
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i];
        f.visible = len > 0.05;
        const core = i % 2 === 1;
        f.scale.set(1 + nitro * 0.9, 1 + nitro * 0.9, core ? len * 0.65 : len);
      }
      out.bob = Math.sin(t * 30) * 0.007 * Math.min(1, Math.abs(sv) / 6);
      out.pitch = pitch;
      out.roll = bank;
      return out;
    },
  };
}
const UP = new THREE.Vector3(0, 1, 0);

// ================================================================== THRUSTER
/**
 * Hover pod: round skirt with a glowing ring, twin side nacelles with rear and down jets, and a ground
 * glow that stays on the floor while the pod lifts. Tilts toward its velocity, banks in turns,
 * lifts on boost and settles softly (spring) after landing. Flames follow speed / boost.
 */
function thruster(def: PartDef, look: RobotLook): PartModel {
  const M = legMats(def, look);
  const g = new THREE.Group();
  const pod = new THREE.Group();
  g.add(pod);
  const ringMat = new THREE.MeshBasicMaterial({ color: def.visual.accent });
  const flame = flameMat(def.visual.accent);
  const h = 1.0;

  const pal = new Palette(look, { part: def.visual.color, accent: def.visual.accent });
  const tk = pal.tk;
  frameSeg(pod, pal, `thr:${tk}:frame`, (b) => {
    b.add('frame', kcyl(0.42, 0.3, 0.3, 14), 0, 0.6, 0);
    b.add('frame', kcyl(0.36, 0.4, 0.14, 14), 0, h - 0.07, 0);
    b.add('frame', kcyl(0.3, 0.2, 0.2, 12), 0, 0.36, 0);
    for (let i = 0; i < 8; i++) {                                             // intake vanes under the skirt
      const a = (i / 8) * Math.PI * 2;
      b.add('inner', kbox(0.03, 0.14, 0.2), Math.cos(a) * 0.3, 0.42, Math.sin(a) * 0.3, 0, -a, 0);
    }
    for (const sx of [1, -1]) b.add('frame', kbbox(0.24, 0.1, 0.34, 0.02), sx * 0.56, 0.66, -0.05); // nacelle pylons
    // Phase 9: central lift fan (hub + blades) inside the duct, exhaust ring, gimbal actuators
    b.add('inner', kcyl(0.09, 0.09, 0.08, 10), 0, 0.3, 0);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      b.add('frame', kbox(0.2, 0.012, 0.06), Math.cos(a) * 0.15, 0.31, Math.sin(a) * 0.15, 0.4, -a, 0, false);
    }
    b.add('trim', gearX(0.25, 0.03, 16, 0.22), 0, 0.27, 0, 0, 0, Math.PI / 2, false);
    for (const sx of [1, -1]) {
      b.piston(V(sx * 0.3, 0.8, 0.12), V(sx * 0.62, 0.66, 0.16), 0.022, 'frame'); // nacelle gimbal rams
      b.conduit('rubber', [V(sx * 0.2, 0.86, -0.2), V(sx * 0.45, 0.82, -0.3), V(sx * 0.66, 0.7, -0.3)], 0.022, 'trim', 2, 8);
    }
  });
  kplate(pod, pal, `thr:${tk}:skirt`, V(0, 0.64, 0), { id: 'skirt', region: 'legs', zone: 'chassisOuter' }, (b) => {
    b.add('armor', kcyl(0.64, 0.46, 0.26, tk === 'l' ? 9 : 16), 0, 0.64, 0, 0, tk === 'l' ? 0.2 : 0, 0);
    if (tk === 'm') b.add('hazard', kcyl(0.645, 0.6, 0.06, 16), 0, 0.73, 0);
    else if (tk === 'l') {
      b.add('rust', kbbox(0.3, 0.2, 0.05, 0.008), 0.3, 0.64, 0.5, -0.1, 0.55, 0, false);
      b.bolts('trim', [[0.5, 0.74, 0.32], [-0.48, 0.74, 0.34], [0, 0.74, -0.58]], 'y', 0.02);
    } else b.add('rust', kcyl(0.655, 0.655, 0.025, 16), 0, 0.76, 0);
  });
  kplate(pod, pal, `thr:${tk}:collar`, V(0, h - 0.15, 0), { id: 'collar', region: 'legs', zone: 'chassis' }, (b) => {
    b.add('armor2', kcyl(0.5, 0.56, 0.1, 16), 0, h - 0.15, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      b.add('trim', kbox(0.06, 0.03, 0.1), Math.cos(a) * 0.5, h - 0.09, Math.sin(a) * 0.5, 0, -a, 0, false);
    }
  });
  const ring = sm(geo('thrRing', () => new THREE.TorusGeometry(0.62, 0.04, 6, 28).rotateX(Math.PI / 2)), ringMat, 0, 0.62, 0, false);
  pod.add(ring);

  const downFlames: THREE.Mesh[] = [];
  const rearFlames: THREE.Mesh[] = [];
  const main = sm(flameGeo(0.17, 'down'), flame, 0, 0.26, 0, false);
  pod.add(main);
  downFlames.push(main);
  for (const sx of [1, -1]) {
    const n = new THREE.Group();
    n.position.set(sx * 0.74, 0.62, -0.05);
    pod.add(n);
    kplate(n, pal, `thr:${tk}:nacelle`, V(0, 0, 0), { id: 'nacelle' + (sx > 0 ? 'L' : 'R'), region: 'legs', zone: 'chassisOuter', order: 1 }, (b) => {
      b.add('part', kcyl(0.15, 0.17, 0.78, tk === 'l' ? 8 : 12), 0, 0, 0, Math.PI / 2, 0, 0);
      b.add('accent', kcyl(0.155, 0.155, 0.06, 12), 0, 0, 0.18, Math.PI / 2, 0, 0);
      b.add(tk === 'u' ? 'glow' : 'trim', kbox(0.02, 0.02, 0.5), 0, 0.16, 0, 0, 0, 0, false);
    });
    frameSeg(n, pal, `thr9:${tk}:nozzle`, (b) => {
      b.add('frame', kcyl(0.17, 0.12, 0.12, 10), 0, 0, -0.44, Math.PI / 2, 0, 0);
      b.add('inner', kcyl(0.11, 0.11, 0.02, 10), 0, 0, -0.5, Math.PI / 2, 0, 0);
      // Phase 9: petal nozzle flaps + turbine face, down-jet vectoring vanes
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.add('trim', kbox(0.05, 0.012, 0.1), Math.cos(a) * 0.14, Math.sin(a) * 0.14, -0.53, Math.sin(a) * 0.25, -Math.cos(a) * 0.25, a + Math.PI / 2, false);
      }
      b.add('frame', kcyl(0.05, 0.05, 0.03, 8), 0, 0, -0.49, Math.PI / 2, 0, 0, false);
      for (const z of [-0.15, 0, 0.15]) b.add('frame', kbox(0.22, 0.012, 0.06), 0, -0.16, z, 0.3, 0, 0, false);
      b.add('frame', kcyl(0.12, 0.13, 0.05, 10), 0, -0.13, 0, 0, 0, 0, false); // down-jet collar
    });
    const rf = sm(flameGeo(0.11, 'back'), flame, 0, 0, -0.5, false);
    n.add(rf);
    rearFlames.push(rf);
    const df = sm(flameGeo(0.1, 'down'), flame, 0, -0.15, 0, false);
    n.add(df);
    downFlames.push(df);
  }

  // ground glow (outside the pod: it stays on the floor as the robot lifts)
  const glowMat = new THREE.MeshBasicMaterial({ color: def.visual.accent, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
  const groundGlow = sm(geo('thrGlow', () => new THREE.CircleGeometry(0.72, 24).rotateX(-Math.PI / 2)), glowMat, 0, 0.03, 0, false);
  g.add(groundGlow);
  keepMaterials(g, [...M.all, ringMat, flame, glowMat]);

  let t = Math.random() * 10;
  let tiltX = 0, tiltZ = 0, bank = 0, boost = 0, lift = 0, liftV = 0, lastAir = 0, sv = 0, acc = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.5, 0);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      t += dt;
      boost = damp(boost, a.abilityActive ? 1 : 0, a.abilityActive ? 25 : 6, dt);
      let vx = a.localVel.x, vz = a.localVel.z;
      if (a.speed > 0.3 && Math.hypot(vx, vz) < a.speed * 0.25) { vx = 0; vz = a.speed; }
      const nsv = damp(sv, vz, 8, dt);
      if (dt > 0) acc = damp(acc, (nsv - sv) / dt, 5, dt);
      sv = nsv;
      // lift on boost, soft landing settle (spring)
      const air = a.airborne;
      if (lastAir > 0.05 && air < 0.02) liftV -= 0.9;
      lastAir = air;
      liftV += ((boost * 0.12 - lift) * 70 - liftV * 9) * dt;
      lift += liftV * dt;
      const bob = Math.sin(t * 3.1) * 0.045 + Math.sin(t * 7.3) * 0.012;
      pod.position.y = bob + lift;
      // tilt toward the velocity, bank into turns
      tiltX = damp(tiltX, clamp(vz * 0.03 + acc * 0.01, -0.15, 0.22) + boost * 0.12, 6, dt);
      tiltZ = damp(tiltZ, clamp(-vx * 0.03, -0.18, 0.18), 6, dt);
      bank = damp(bank, clamp(-a.turnRate * 0.06 * Math.min(1, Math.abs(sv) / 2 + 0.3), -0.3, 0.3), 6, dt);
      pod.rotation.set(tiltX, 0, tiltZ + bank);
      const sp = Math.min(1, Math.hypot(vx, vz) / 5.5);
      const flick = 0.85 + Math.random() * 0.3;
      const down = (0.3 + 0.2 * sp + boost * 0.95 + Math.max(0, liftV) * 0.3) * flick;
      for (const f of downFlames) f.scale.set(1 + boost * 0.45, down, 1 + boost * 0.45);
      const rear = (0.12 + 0.35 * sp + boost * 1.5) * flick;
      for (const f of rearFlames) f.scale.set(1 + boost * 0.55, 1 + boost * 0.55, rear);
      ring.scale.setScalar(1 + boost * 0.06 * flick);
      groundGlow.position.y = 0.03 - a.airborne;
      groundGlow.scale.setScalar(1 + boost * 0.15);
      glowMat.opacity = (0.16 + boost * 0.14) * (1 - Math.min(0.7, a.airborne * 0.4)) * flick;
      out.bob = bob + lift;
      // upper body follows the pod tilt partially (legs frame)
      out.pitch = tiltX * 0.5;
      out.roll = -(tiltZ + bank) * 0.5;
      return out;
    },
  };
}

export const LEG_BUILDERS: Record<string, LegsBuilder> = {
  legs_biped: biped,
  legs_tracked: tracked,
  legs_thruster: thruster,
  legs_wheeled: wheeled,
};
