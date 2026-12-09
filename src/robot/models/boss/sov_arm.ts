import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ArmFrameSpec, ToolCtx, ToolModel } from '../../contract';
import { V, cylX, frameSeg, part, plate, sph, torus, type MatKey } from '../bodyKit';
import { SOV_MATS, SpecialPalette, addMat, lathe } from './sov_kit';
import { band, patch, tab } from './sov_shell';

/**
 * Sovereign arm (Agent B): long slim arm with a custom frame + a delicate jointed hand.
 *
 * GLB-swap contract (keep the names): the part is built through the normal partModels composition
 * (buildArmFrame(spec) + tool on the wrist). The spec asks for a bare 'stump' frame with the real
 * joint lengths (elbow at -0.50, wrist at -0.46 below the elbow); this tool HIDES that stump and
 * draws the whole arm itself:
 *   - upper arm pieces live in a proxy group whose matrix = inverse(elbow * wrist) every matrix update
 *     (so they sit in the shoulder frame), forearm pieces in a proxy = inverse(wrist) (elbow frame).
 *     Armour plates stay real tagged plates (zones upperArm / forearm) inside the tool subtree.
 *   - hand = one SkinnedMesh (16 bones: wrist, 4 fingers x 3 phalanges, thumb x 3), 3 draw calls.
 *     Palm faces -Z (back of the hand +Z), fingers along -Y, thumb on the body side (-side * X).
 *     Wrist pitch NEGATIVE folds the fingers toward the back of the hand (palm-out "stop" gesture
 *     when the arm points forward).
 * Nodes: muzzle = palm emitter (fx.palm), tip = finger tips, fx.blade = energy blade along the fingers,
 * fx.palmGlow = additive palm flare. Finger pose: object.userData.sovHand (HandCtl), written by the
 * sovereign animator (curl / spread / thumb / glow / blade) and applied immediately.
 */
export const SOV_ARM: ArmFrameSpec = { upperLen: 0.5, foreLen: 0.46, forearm: 'stump' };
const U = SOV_ARM.upperLen, F = SOV_ARM.foreLen;

/** Finger pose (0..1 curls; spread rad-ish; thumb 0 open .. 1 folded over the palm). */
export interface HandPose {
  /** index, middle, ring, pinky */
  c: [number, number, number, number];
  spread: number;
  thumb: number;
  /** additive palm flare 0..1 */
  glow: number;
  /** energy blade along the fingers 0..1 */
  blade: number;
}

export const newHandPose = (): HandPose => ({ c: [0.3, 0.35, 0.4, 0.45], spread: 0.05, thumb: 0.25, glow: 0, blade: 0 });

export function lerpHand(a: HandPose, b: HandPose, t: number, out: HandPose) {
  for (let i = 0; i < 4; i++) out.c[i] = a.c[i] + (b.c[i] - a.c[i]) * t;
  out.spread = a.spread + (b.spread - a.spread) * t;
  out.thumb = a.thumb + (b.thumb - a.thumb) * t;
  out.glow = a.glow + (b.glow - a.glow) * t;
  out.blade = a.blade + (b.blade - a.blade) * t;
  return out;
}

export function copyHand(a: HandPose, out: HandPose) {
  return lerpHand(a, a, 0, out);
}

export interface HandCtl {
  pose: HandPose;
  apply(): void;
}

// ------------------------------------------------------------------ hand geometry (cached per side)
interface FingerDef { x: number; y: number; l: [number, number, number]; r: number }
const FINGERS = (s: number): FingerDef[] => [
  { x: -s * 0.029, y: -0.097, l: [0.046, 0.03, 0.024], r: 0.0105 },
  { x: -s * 0.0095, y: -0.1, l: [0.05, 0.033, 0.026], r: 0.0108 },
  { x: s * 0.0095, y: -0.098, l: [0.047, 0.031, 0.024], r: 0.0099 },
  { x: s * 0.028, y: -0.092, l: [0.038, 0.025, 0.02], r: 0.0088 },
];
const THUMB = (s: number) => ({ at: V(-s * 0.032, -0.024, -0.006), rot: new THREE.Euler(0.3, 0, -s * 0.75), l: [0.04, 0.032, 0.026] as [number, number, number], r: 0.0118 });

interface HandRig { root: THREE.Bone; f: THREE.Bone[][]; t: THREE.Bone[]; bones: THREE.Bone[] }

function makeBones(s: number): HandRig {
  const bones: THREE.Bone[] = [];
  const root = new THREE.Bone();
  bones.push(root);
  const f: THREE.Bone[][] = [];
  for (const d of FINGERS(s)) {
    const b1 = new THREE.Bone(); b1.position.set(d.x, d.y, 0);
    const b2 = new THREE.Bone(); b2.position.set(0, -d.l[0], 0);
    const b3 = new THREE.Bone(); b3.position.set(0, -d.l[1], 0);
    root.add(b1); b1.add(b2); b2.add(b3);
    bones.push(b1, b2, b3);
    f.push([b1, b2, b3]);
  }
  const T = THUMB(s);
  const t1 = new THREE.Bone(); t1.position.copy(T.at); t1.rotation.copy(T.rot);
  const t2 = new THREE.Bone(); t2.position.set(0, -T.l[0], 0);
  const t3 = new THREE.Bone(); t3.position.set(0, -T.l[1], 0);
  root.add(t1); t1.add(t2); t2.add(t3);
  bones.push(t1, t2, t3);
  return { root, f, t: [t1, t2, t3], bones };
}

const HAND_MATS: MatKey[] = ['armor', 'frame', 'glow'];
const HAND_GEO = new Map<number, THREE.BufferGeometry>();
const noop = () => {};

/** lite = Phase 10A hybrid sovereign: same bones / weights / shapes with fewer segments (triangle budget). */
function handGeometry(s: number, lite = false): THREE.BufferGeometry {
  const key = lite ? s * 2 : s;
  const hit = HAND_GEO.get(key);
  if (hit) return hit;
  const rig = makeBones(s);
  rig.root.updateMatrixWorld(true);
  const lists: THREE.BufferGeometry[][] = HAND_MATS.map(() => []);
  const put = (mat: MatKey, geo: THREE.BufferGeometry, bone: number, m: THREE.Matrix4) => {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(m);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = bone; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    lists[HAND_MATS.indexOf(mat)].push(g);
  };
  const at = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0) =>
    new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), V(sx, sy, sz));
  const q = (n: number, l: number) => (lite ? l : n);
  // palm (bone 0): back-of-hand ceramic shell, silver palm, palm lens
  put('frame', sph(0.024, q(10, 8), q(8, 6)), 0, at(0, -0.006, 0));
  put('armor', sph(1, q(16, 12), q(10, 8)), 0, at(0, -0.056, 0.006, 0.043, 0.053, 0.015));
  put('armor', sph(1, q(12, 10), q(8, 6)), 0, at(0, -0.088, 0.004, 0.042, 0.018, 0.016));
  put('frame', sph(1, q(14, 10), q(8, 6)), 0, at(0, -0.056, -0.005, 0.04, 0.05, 0.012));
  put('glow', new THREE.CylinderGeometry(0.016, 0.016, 0.004, q(16, 12)), 0, at(0, -0.058, -0.0165, 1, 1, 1, Math.PI / 2));
  put('frame', torus(0.0185, 0.0028, q(5, 4), q(18, 12)), 0, at(0, -0.058, -0.017));
  // wrist ring + tendon ridges on the back
  put('frame', torus(0.026, 0.004, q(5, 4), q(16, 12)), 0, at(0, -0.012, 0, 1, 1, 1, Math.PI / 2));
  for (const d of FINGERS(s)) put('frame', new THREE.CylinderGeometry(0.004, 0.005, 0.07, 5), 0, at(d.x * 0.85, -0.056, 0.019));
  // fingers
  const phal = (bone: THREE.Bone, idx: number, l: number, r0: number, r1: number, last: boolean) => {
    const m = bone.matrixWorld;
    put('frame', sph(r0 * 1.02, q(8, 6), q(6, 4)), idx, m);
    const c = new THREE.CylinderGeometry(r1, r0, Math.max(0.004, l - 0.006), q(8, 6));
    c.translate(0, -l / 2 - 0.0015, 0);
    put('armor', c, idx, m);
    if (last) put('armor', sph(r1, q(8, 6), q(6, 4)).translate(0, -l + 0.002, 0), idx, m);
  };
  FINGERS(s).forEach((d, i) => {
    const [b1, b2, b3] = rig.f[i];
    const base = 1 + i * 3;
    phal(b1, base, d.l[0], d.r, d.r * 0.9, false);
    phal(b2, base + 1, d.l[1], d.r * 0.9, d.r * 0.8, false);
    phal(b3, base + 2, d.l[2], d.r * 0.8, d.r * 0.68, true);
  });
  const T = THUMB(s);
  const tb = 1 + 12;
  phal(rig.t[0], tb, T.l[0], T.r * 1.15, T.r, false);
  phal(rig.t[1], tb + 1, T.l[1], T.r, T.r * 0.88, false);
  phal(rig.t[2], tb + 2, T.l[2], T.r * 0.88, T.r * 0.72, true);
  const merged = lists.map((l) => mergeGeometries(l, false)!);
  for (const l of lists) for (const g of l) g.dispose();
  const geo = mergeGeometries(merged, true)!;
  for (const g of merged) g.dispose();
  geo.computeBoundingSphere();
  geo.dispose = noop; // shared by every sovereign arm of this side
  HAND_GEO.set(key, geo);
  return geo;
}

// ------------------------------------------------------------------ arm
const _m = new THREE.Matrix4();

/**
 * Phase 10A hook (set by hybrid/models/sovereign.ts): dresses the upper-arm proxy (shoulder frame) and
 * the forearm proxy (elbow frame) with the Blender GLB exterior (same plate ids / zones) and returns the
 * emitter vanes (hinge objects, userData.sx = +-1, opened about Y). null = procedural arm (switch off,
 * kit missing). The skeleton, skinned hand, proxies and nodes below are the same in both paths.
 */
export type SovArmDresser = (ctx: ToolCtx, pal: SpecialPalette, upper: THREE.Group, fore: THREE.Group) => THREE.Object3D[] | null;
let armDresser: SovArmDresser | null = null;
export const setSovArmDresser = (f: SovArmDresser | null) => { armDresser = f; };

export function buildSovArm(ctx: ToolCtx): ToolModel {
  const s = ctx.side;
  const pal = new SpecialPalette(ctx.look, SOV_MATS);
  const g = new THREE.Group();
  g.name = 'sovArm';
  const k = `sov:arm:${s}`;

  // ---- upper arm (shoulder frame): silver bone + graphite core, two panel shells split at the sides,
  // a pearl deltoid lame under the pauldron, gold band; precise elbow joint (twin discs + hub)
  const upper = new THREE.Group();
  upper.name = 'upperProxy';
  upper.matrixAutoUpdate = false;
  upper.matrix.makeTranslation(0, U + F, 0);
  g.add(upper);
  const fore = new THREE.Group();
  fore.name = 'foreProxy';
  fore.matrixAutoUpdate = false;
  fore.matrix.makeTranslation(0, F, 0);
  g.add(fore);
  const hyVanes = armDresser?.(ctx, pal, upper, fore) ?? null;
  const vanes: THREE.Object3D[] = hyVanes ?? [];
  if (!hyVanes) {
  const UR: [number, number][] = [[-U + 0.06, 0.041], [-U * 0.78, 0.048], [-U * 0.5, 0.056], [-0.17, 0.061], [-0.08, 0.057], [-0.05, 0.05]];
  const ur = (_p: number, y: number) => tab(UR, y);
  frameSeg(upper, pal, k + ':upperF', (b) => {
    b.add('frame', sph(0.06, 16, 12), 0, 0, 0);
    b.add('trim', torus(0.056, 0.006, 6, 22), 0, -0.036, 0, Math.PI / 2, 0, 0, false);
    b.add('inner', band((p, y) => ur(p, y) - 0.014, -Math.PI, Math.PI, -U + 0.05, -0.05, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
    b.add('frame', lathe([[0.016, -U + 0.03], [0.018, -U * 0.5], [0.022, -0.08]], 10), 0, 0, 0);
    // seam conduits (both sides, show in the panel gaps)
    for (const sx of [1, -1]) b.add('glow', new THREE.BoxGeometry(0.005, U * 0.62, 0.005), sx * 0.049, -U * 0.48, 0, 0, 0, 0, false);
    // elbow: hub + twin side discs with gold rings + a small linkage piston on the back
    b.add('frame', sph(0.036, 12, 10), 0, -U, 0);
    for (const sx of [1, -1]) {
      b.add('trim', cylX(0.034, 0.012, 18), sx * 0.036, -U, 0);
      b.add('gold', torus(0.026, 0.003, 4, 18), sx * 0.043, -U, 0, 0, Math.PI / 2, 0, false);
    }
    b.rod('rod', V(0, -U + 0.13, -0.034), V(0, -U + 0.025, -0.036), 0.0055, 6);
    b.add('frame', new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 8), 0, -U + 0.135, -0.034);
  });
  plate(upper, pal, k + ':ua', V(0, -U * 0.45, 0), { id: 'upperArm', region: 'arm', zone: 'upperArm', order: 0 }, (b) => {
    // front / back panels (seams at the sides), the upper edge dips at the front for the shoulder
    b.add('armor', band(ur, -1.45, 1.45, -U + 0.065, (p) => -0.1 - 0.025 * Math.cos(p), { th: 0.011, nu: 12, nv: 9 }), 0, 0, 0);
    b.add('armor', band(ur, Math.PI - 1.45, Math.PI + 1.45, -U + 0.075, -0.09, { th: 0.011, nu: 12, nv: 9 }), 0, 0, 0);
    // gold band just above the elbow
    b.add('gold', band((p, y) => ur(p, y) + 0.003, -Math.PI, Math.PI, -U + 0.085, -U + 0.093, { th: 0.004, nu: 20, nv: 1, bevel: 0 }), 0, 0, 0);
  });
  plate(upper, pal, k + ':delt', V(s * 0.03, -0.07, 0), { id: 'deltoid', region: 'arm', zone: 'upperArm', order: 1 }, (b) => {
    // pearl deltoid lame on the outer side under the pauldron
    b.add('armor2', patch(V(0, -0.05, 0), 0.07, 0.09, 0.074, 0.55, 1.65, -1.25, 1.25, { sx: s, th: 0.009, nu: 12, nv: 6 }), 0, 0, 0);
  });

  // ---- forearm (elbow frame): C-shaped gauntlet open on the back (+Z), where the integrated emitter
  // sits: a glowing coil channel under two vanes that open with the charge (pose.glow)
  const FR: [number, number][] = [[-F + 0.02, 0.03], [-F * 0.82, 0.034], [-F * 0.55, 0.045], [-F * 0.28, 0.05], [-0.08, 0.046], [-0.05, 0.04]];
  const fr = (_p: number, y: number) => tab(FR, y);
  frameSeg(fore, pal, k + ':foreF', (b) => {
    b.add('inner', band((p, y) => fr(p, y) - 0.013, -Math.PI, Math.PI, -F + 0.03, -0.05, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
    b.add('frame', lathe([[0.016, -F + 0.02], [0.018, -F * 0.5], [0.022, -0.06]], 10), 0, 0, 0);
    // emitter coil channel along the back of the forearm (energy, brightened by the charge)
    b.add('frame', band((p, y) => fr(p, y) - 0.006, -0.42, 0.42, -F + 0.06, -0.09, { th: 0.006, nu: 6, nv: 5, bevel: 0 }), 0, 0, 0);
    for (let i = 0; i < 6; i++) {
      const y = -0.12 - i * 0.042;
      b.add('energy', band((p, yy) => fr(p, yy) - 0.002, -0.3, 0.3, y - 0.007, y + 0.007, { th: 0.005, nu: 5, nv: 1, bevel: 0 }), 0, 0, 0);
    }
    b.add('glow', new THREE.BoxGeometry(0.006, F * 0.62, 0.004), 0, -F * 0.5, fr(0, -F * 0.5) - 0.001, 0, 0, 0, false);
    // wrist ring
    b.add('trim', torus(0.029, 0.0055, 6, 20), 0, -F + 0.014, 0, Math.PI / 2, 0, 0, false);
  });
  plate(fore, pal, k + ':fa', V(0, -F * 0.5, 0), { id: 'forearm', region: 'arm', zone: 'forearm', order: 0 }, (b) => {
    // gauntlet: two panels (inner / outer) leaving the back channel open, gold cuff at the wrist
    b.add('armor', band((p, y) => fr(p, y) + 0.002, 0.46, Math.PI - 0.04, -F + 0.035, -0.07, { th: 0.011, nu: 10, nv: 9 }), 0, 0, 0);
    b.add('armor', band((p, y) => fr(p, y) + 0.002, Math.PI + 0.04, Math.PI * 2 - 0.46, -F + 0.035, -0.07, { th: 0.011, nu: 10, nv: 9 }), 0, 0, 0);
    b.add('gold', band((p, y) => fr(p, y) + 0.005, 0.46, Math.PI * 2 - 0.46, -F + 0.04, -F + 0.05, { th: 0.004, nu: 18, nv: 1, bevel: 0 }), 0, 0, 0);
  });
  plate(fore, pal, k + ':ec', V(0, 0, -0.03), { id: 'elbowCap', region: 'arm', zone: 'forearm', order: 1 }, (b) => {
    b.add('armor2', patch(V(0, -0.02, 0), 0.05, 0.06, 0.048, 0.25, 2.1, Math.PI * 0.62, Math.PI * 1.38, { th: 0.009, nu: 8, nv: 6, sx: 1 }), 0, 0, 0);
  });
  // emitter vanes: hinged along their outer long edge, lying over the coil channel; they swing open
  // with the charge (HandPose.glow) and reveal the glowing coils
  const ry = -F * 0.45;
  for (const sx of [1, -1] as const) {
    const ha = sx * 0.45;
    const hp = V(Math.sin(ha) * fr(ha, ry), 0, Math.cos(ha) * fr(ha, ry));
    const hinge = new THREE.Group();
    hinge.position.copy(hp);
    hinge.userData.sx = sx;
    part(hinge, pal, `${k}:vane${sx}`, V(0, 0, 0), (b) => {
      const p0 = sx > 0 ? 0.015 : -0.45, p1 = sx > 0 ? 0.45 : -0.015;
      b.add('armor2', band((p, y) => fr(p, y) + 0.006, p0, p1, -F + 0.075, -0.1, { th: 0.007, nu: 5, nv: 7 }).translate(-hp.x, 0, -hp.z), 0, 0, 0);
      b.add('gold', band((p, y) => fr(p, y) + 0.0085, sx > 0 ? 0.02 : -0.06, sx > 0 ? 0.06 : -0.02, -F + 0.09, -0.12, { th: 0.003, nu: 1, nv: 7, bevel: 0 }).translate(-hp.x, 0, -hp.z), 0, 0, 0);
    });
    fore.add(hinge);
    vanes.push(hinge);
  }
  } // procedural arm exterior
  const vaneOpen = (k: number) => {
    const e = Math.min(1, Math.max(0, (k - 0.1) / 0.8));
    for (const v of vanes) v.rotation.y = (v.userData.sx as number) * 0.95 * e * e * (3 - 2 * e);
  };

  // ---- hand (wrist frame)
  const hr = makeBones(s);
  const hand = new THREE.SkinnedMesh(handGeometry(s, !!hyVanes), HAND_MATS.map((m) => pal.get(m)));
  hand.name = 'hand';
  hand.add(hr.root);
  hand.updateMatrixWorld(true);
  hand.bind(new THREE.Skeleton(hr.bones));
  // bind-pose bounds (the lazily computed skinned box can be stale: review framing / Box3.setFromObject)
  hand.geometry.computeBoundingBox();
  hand.boundingBox = hand.geometry.boundingBox!.clone().expandByScalar(0.04);
  hand.frustumCulled = false;
  hand.castShadow = false;
  hand.receiveShadow = true;
  g.add(hand);

  const muzzle = new THREE.Object3D();
  muzzle.name = 'palm';
  muzzle.position.set(0, -0.058, -0.03);
  g.add(muzzle);
  const palmGlow = new THREE.Mesh(sph(0.034, 12, 8), addMat(0xffe2a8, 0.85));
  palmGlow.name = 'palmGlow';
  palmGlow.position.copy(muzzle.position);
  palmGlow.visible = false;
  g.add(palmGlow);
  const tip = new THREE.Object3D();
  tip.name = 'tip';
  tip.position.set(0, -0.215, 0);
  g.add(tip);
  // energy blade: flat in the palm plane, along the joined fingers
  const blade = new THREE.Group();
  blade.name = 'blade';
  blade.position.set(-s * 0.004, -0.2, 0);
  const core = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.5, 0.008).translate(0, -0.25, 0), addMat(0xfff1d0, 0.95));
  const haze = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.56, 0.02).translate(0, -0.25, 0), addMat(0xffc870, 0.4));
  blade.add(core, haze);
  blade.visible = false;
  g.add(blade);

  // ---- finger pose controller
  const pose = newHandPose();
  const spreadK = [-s * 1.0, -s * 0.35, s * 0.4, s * 1.05];
  const T = THUMB(s);
  let stamp = 0;
  const ctl: HandCtl = {
    pose,
    apply() {
      stamp = performance.now();
      applyNow();
    },
  };
  /** Glows fade by themselves when nobody drives the hand any more (wreck). */
  const fade = () => {
    if ((pose.glow > 0 || pose.blade > 0) && performance.now() - stamp > 300) {
      pose.glow = Math.max(0, pose.glow - 0.1);
      pose.blade = Math.max(0, pose.blade - 0.1);
      applyNow();
    }
  };
  function applyNow() {
    {
      const p = pose;
      for (let i = 0; i < 4; i++) {
        const c = p.c[i];
        const [b1, b2, b3] = hr.f[i];
        b1.rotation.set(c * 1.2 - 0.05, 0, p.spread * spreadK[i] * (1 - 0.6 * c));
        b2.rotation.x = c * 1.45;
        b3.rotation.x = c * 1.05;
      }
      const th = p.thumb;
      hr.t[0].rotation.set(T.rot.x + th * 0.55, -s * th * 0.35, T.rot.z + s * th * 0.45);
      hr.t[1].rotation.x = 0.1 + th * 0.55;
      hr.t[2].rotation.x = 0.1 + th * 0.7;
      palmGlow.visible = p.glow > 0.02;
      if (palmGlow.visible) {
        palmGlow.scale.setScalar(0.5 + p.glow * 1.6);
        (palmGlow.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.7 * p.glow;
      }
      // forearm emitter vanes open with the charge
      vaneOpen(p.glow);
      blade.visible = p.blade > 0.02;
      if (blade.visible) blade.scale.set(0.6 + 0.4 * p.blade, p.blade, 1);
    }
  }
  applyNow();
  g.userData.sovHand = ctl;

  // ---- proxies: upper arm in the shoulder frame, forearm in the elbow frame (see header)
  let hidden = false;
  const sync = () => {
    const W = g.parent, E = W?.parent;
    if (!W || !E || W.name !== 'wrist' || E.name !== 'elbow') return;
    W.updateMatrix();
    E.updateMatrix();
    _m.multiplyMatrices(E.matrix, W.matrix).invert();
    upper.matrix.copy(_m);
    fore.matrix.copy(W.matrix).invert();
    upper.matrixWorldNeedsUpdate = true;
    fore.matrixWorldNeedsUpdate = true;
    if (!hidden && E.parent) {
      hidden = true;
      for (const c of E.parent.children) if (c !== E) c.visible = false; // the generic stump frame
    }
  };
  g.addEventListener('added', sync);
  const base = g.updateMatrixWorld.bind(g);
  g.updateMatrixWorld = (force?: boolean) => {
    sync();
    base(force);
  };

  return {
    object: g, muzzle, tip, glow: [pal.get('glow')],
    fx: { palm: muzzle, palmGlow, blade, hand },
    update() {
      sync();
      fade();
    },
  };
}
