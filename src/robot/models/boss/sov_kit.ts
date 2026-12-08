import * as THREE from 'three';
import type { ArmPose, RobotLook } from '../../contract';
import { Palette, type MatKey } from '../bodyKit';

/**
 * Phase 8 shared kit for the sovereign / royal-guard models (Agent B).
 *
 * - SpecialPalette: a bodyKit Palette whose materials can be overridden per MatKey (ceramic shells,
 *   polished silver joints, warm glow). Everything else (segment cache, plate(), frameSeg(), armour
 *   tags, donor repaint by `userData.mk`) works unchanged.
 * - Geometry helpers: lathe sectors (sculpted shells), ribbons (sculpted fins / hair / trims), a
 *   displaced sphere for sculpted surfaces.
 * - Arm IK: hand target (spine space) -> ArmPose (pivot YXZ + elbow), used to author clip key poses.
 */

// ------------------------------------------------------------------ palette
export type MatFactory = (look: RobotLook) => THREE.MeshStandardMaterial;

export class SpecialPalette extends Palette {
  private own = new Map<MatKey, THREE.MeshStandardMaterial>();
  constructor(look: RobotLook, private spec: Partial<Record<MatKey, MatFactory>>, opts = {}) {
    super(look, opts);
  }

  override get(k: MatKey): THREE.MeshStandardMaterial {
    const f = this.spec[k];
    if (!f) return super.get(k);
    let m = this.own.get(k);
    if (!m) {
      m = f(this.look);
      this.own.set(k, m);
    }
    return m;
  }
}

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);

/**
 * Sovereign finish: glazed white ceramic shells (low metalness, low roughness), pearl secondary
 * shells, polished silver joints / inner frame, graphite gaps, limited gold, warm glow.
 * No env map in the game: metalness stays moderate so silver does not go black.
 */
export const SOV_MATS: Partial<Record<MatKey, MatFactory>> = {
  armor: (l) => std({ color: new THREE.Color(0xf7f5f1).lerp(new THREE.Color(l.bodyColor), 0.12), roughness: 0.24, metalness: 0.04, side: THREE.DoubleSide }),
  armor2: () => std({ color: 0xe2e5ea, roughness: 0.28, metalness: 0.2, side: THREE.DoubleSide }),
  frame: () => std({ color: 0xc4c9d0, roughness: 0.27, metalness: 0.6 }),
  trim: () => std({ color: 0xe4e8ec, roughness: 0.2, metalness: 0.72 }),
  inner: () => std({ color: 0x25272d, roughness: 0.45, metalness: 0.45 }),
  rod: () => std({ color: 0xeef1f4, roughness: 0.16, metalness: 0.85 }),
  gold: () => std({ color: 0xe6c274, roughness: 0.24, metalness: 0.78, emissive: 0x4a3410, emissiveIntensity: 0.5 }),
  eye: (l) => std({ color: 0x2a2218, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 2.6 }),
  glow: (l) => std({ color: 0x2a2218, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 1.5 }),
  energy: (l) => std({ color: 0x2a2218, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 2.2 }),
};

/** Additive glow material (not collected by the rig's emissive driver: free to animate). */
export function addMat(color: number, opacity = 0.8) {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
}

// ------------------------------------------------------------------ geometry helpers
/**
 * Lathe shell from a radius profile [r, y] (bottom -> top), sector [phi0, phi0 + len] where phi = 0 is
 * +Z (front) and phi = PI/2 is +X (robot's left). `zs` squashes depth (elliptic cross-section).
 */
export function latheSector(profile: [number, number][], phi0: number, len: number, seg = 16, zs = 1) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
  const g = new THREE.LatheGeometry(pts, seg, phi0, len);
  if (zs !== 1) g.scale(1, 1, zs);
  return g;
}

/** Full lathe (closed ring) with an elliptic cross-section. */
export const lathe = (profile: [number, number][], seg = 16, zs = 1) => latheSector(profile, 0, Math.PI * 2, seg, zs);

/**
 * Ribbon / blade along a curve: width w(t) along `side` (perpendicular to the curve and to `up`),
 * thickness `th`. Closed box cross-section, tapering by w(t). Coordinates absolute (Bucket.add at 0).
 */
export function ribbon(pts: THREE.Vector3[], w: (t: number) => number, th: number, up = new THREE.Vector3(0, 1, 0), n = 12) {
  const curve = new THREE.CatmullRomCurve3(pts);
  const pos: number[] = [];
  const idx: number[] = [];
  const tan = new THREE.Vector3(), sd = new THREE.Vector3(), nr = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tan);
    sd.crossVectors(tan, up);
    if (sd.lengthSq() < 1e-8) sd.set(1, 0, 0);
    sd.normalize();
    nr.crossVectors(sd, tan).normalize();
    const hw = w(t) / 2, ht = th / 2 * Math.min(1, w(t) / Math.max(1e-4, w(0)) + 0.35);
    // 4 corners
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + sd.x * hw * a + nr.x * ht * b, p.y + sd.y * hw * a + nr.y * ht * b, p.z + sd.z * hw * a + nr.z * ht * b);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k, b = i * 4 + ((k + 1) % 4), c = (i + 1) * 4 + k, d = (i + 1) * 4 + ((k + 1) % 4);
      idx.push(a, c, b, b, c, d);
    }
  }
  // end caps
  idx.push(0, 1, 2, 0, 2, 3);
  const e = n * 4;
  idx.push(e, e + 2, e + 1, e, e + 3, e + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Unit sphere displaced by f(dir) -> new position (in place), then scaled. Used for sculpted face /
 * head / bust surfaces. Sphere params as THREE.SphereGeometry.
 */
export function sculpt(f: (v: THREE.Vector3) => void, ws = 24, hs = 18, phi0 = 0, phiLen = Math.PI * 2, th0 = 0, thLen = Math.PI) {
  const g = new THREE.SphereGeometry(1, ws, hs, phi0, phiLen, th0, thLen);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    f(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export const gauss = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
export const smooth01 = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const ease = (t: number) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
export const easeOutC = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
export const easeInC = (t: number) => Math.pow(Math.min(1, Math.max(0, t)), 3);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ------------------------------------------------------------------ arm IK (clip authoring)
const _m0 = new THREE.Matrix4();
const _m1 = new THREE.Matrix4();
const _e = new THREE.Euler();
const _a0 = new THREE.Vector3(), _p0 = new THREE.Vector3(), _c0 = new THREE.Vector3();
const _t = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Vector3();

/**
 * 2-bone arm IK in spine space. `shoulder` = socket position, `target` = wrist position, `pole` =
 * direction the elbow should point to (spine space). Writes pivot pitch / yaw / roll (roll relative to
 * the socket's built-in side * 0.1 splay) and the elbow bend. Wrist angles are left to the caller.
 */
export function armIK(side: 1 | -1, shoulder: THREE.Vector3, U: number, F: number, target: THREE.Vector3, pole: THREE.Vector3, out: ArmPose) {
  _t.subVectors(target, shoulder);
  let d = _t.length();
  d = Math.min(U + F - 0.004, Math.max(Math.abs(U - F) + 0.03, d));
  const cosI = (U * U + F * F - d * d) / (2 * U * F);
  const bend = Math.PI - Math.acos(Math.min(1, Math.max(-1, cosI)));
  // local (unrotated pivot) wrist / elbow
  _a0.set(0, -U - F * Math.cos(bend), F * Math.sin(bend)).normalize();
  _p0.set(0, -U, 0);
  _p0.addScaledVector(_a0, -_p0.dot(_a0));
  if (_p0.lengthSq() < 1e-8) _p0.set(0, 0, -1);
  _p0.normalize();
  _c0.crossVectors(_a0, _p0);
  // desired
  _t.normalize();
  _p.copy(pole).addScaledVector(_t, -pole.dot(_t));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0).addScaledVector(_t, _t.y);
  _p.normalize();
  _c.crossVectors(_t, _p);
  _m0.makeBasis(_t, _p, _c);
  _m1.makeBasis(_a0, _p0, _c0).transpose();
  _m0.multiply(_m1);
  _e.setFromRotationMatrix(_m0, 'YXZ');
  out.shoulderPitch = _e.x;
  out.shoulderYaw = _e.y;
  out.shoulderRoll = _e.z - side * 0.1;
  out.elbow = -bend;
  return out;
}

/** Point on a lathe surface (profile [r, y] sorted by y), angle phi (0 = +Z), depth squash zs. */
export function latheAt(profile: [number, number][], phi: number, y: number, zs = 1, dr = 0) {
  let r = y <= profile[0][1] ? profile[0][0] : profile[profile.length - 1][0];
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i], [r1, y1] = profile[i + 1];
    if (y >= y0 && y <= y1) { r = r0 + (r1 - r0) * ((y - y0) / (y1 - y0 || 1)); break; }
  }
  r += dr;
  return new THREE.Vector3(Math.sin(phi) * r, y, Math.cos(phi) * r * zs);
}

export function copyPose(a: ArmPose, out: ArmPose) {
  out.shoulderPitch = a.shoulderPitch; out.shoulderYaw = a.shoulderYaw; out.shoulderRoll = a.shoulderRoll;
  out.elbow = a.elbow; out.wrist = a.wrist; out.wristTwist = a.wristTwist;
  return out;
}

export function lerpPose(a: ArmPose, b: ArmPose, t: number, out: ArmPose) {
  out.shoulderPitch = lerp(a.shoulderPitch, b.shoulderPitch, t);
  out.shoulderYaw = lerp(a.shoulderYaw, b.shoulderYaw, t);
  out.shoulderRoll = lerp(a.shoulderRoll, b.shoulderRoll, t);
  out.elbow = lerp(a.elbow, b.elbow, t);
  out.wrist = lerp(a.wrist, b.wrist, t);
  out.wristTwist = lerp(a.wristTwist, b.wristTwist, t);
  return out;
}
