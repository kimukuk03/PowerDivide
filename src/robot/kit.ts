import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Art pre-production kit: tier palettes + tiny primitive helpers.
 * Phase 6: shared by game robot models (robot/models, legModels) and the Phase 5 review drafts.
 */

export type Tier = 'lower' | 'upper';

/** Material set for one tier. Same modules, different paint / metal / glow. */
export interface Palette {
  tier: Tier;
  /** Main armour plate. Lower tier: colour picked per module (mismatched salvage). */
  armor(mod: string): THREE.MeshStandardMaterial;
  /** Secondary plate colour. */
  armor2(mod: string): THREE.MeshStandardMaterial;
  /** Joints / frame / inner mechanics. */
  joint(): THREE.MeshStandardMaterial;
  /** Edge trim (upper: brass; lower: bare steel). */
  trim(): THREE.MeshStandardMaterial;
  /** Rust patches / tape (lower) or dark inlay (upper). */
  patch(): THREE.MeshStandardMaterial;
  /** Emissive accent in a weapon / core colour, scaled by tier glow strength. */
  glow(color: number, mul?: number): THREE.MeshStandardMaterial;
  /** Unlit additive halo (only meaningful on upper tier; lower returns a faint one). */
  halo(color: number, opacity?: number): THREE.MeshBasicMaterial;
  /** Polished piston rod / exposed machined metal. */
  rod(): THREE.MeshStandardMaterial;
  /** Role paint (raider red, scavenger yellow, ...): weathered on lower tier, clean on upper. */
  paint(color: number): THREE.MeshStandardMaterial;
  /** Dark recessed panel / inner mechanics behind armour. */
  inner(): THREE.MeshStandardMaterial;
  /** Core / eye colour. */
  core: number;
  glowStrength: number;
}

// Lower tier: weathered salvage colours. Each module hashes into this pool -> mismatched parts.
const LOWER_POOL = [0x8a5f3e, 0x6c6a4c, 0x5b6670, 0x7a4a3a, 0x8f8045, 0x646058];
const LOWER_POOL2 = [0x4c4a44, 0x5a5048, 0x485058, 0x54483c];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

export function makePalette(tier: Tier): Palette {
  if (tier === 'lower') {
    return {
      tier,
      armor: (mod) => new THREE.MeshStandardMaterial({ color: LOWER_POOL[hash(mod) % LOWER_POOL.length], roughness: 0.88, metalness: 0.3 }),
      armor2: (mod) => new THREE.MeshStandardMaterial({ color: LOWER_POOL2[hash(mod + '#') % LOWER_POOL2.length], roughness: 0.9, metalness: 0.35 }),
      joint: () => new THREE.MeshStandardMaterial({ color: 0x2e2b28, roughness: 0.8, metalness: 0.5 }),
      trim: () => new THREE.MeshStandardMaterial({ color: 0x8c8e90, roughness: 0.6, metalness: 0.7 }),
      patch: () => new THREE.MeshStandardMaterial({ color: 0x6a3a1e, roughness: 1, metalness: 0.1 }),
      glow: (color, mul = 1) => new THREE.MeshStandardMaterial({ color: 0x202020, emissive: color, emissiveIntensity: 0.4 * mul, roughness: 0.6, metalness: 0.2 }),
      halo: (color, opacity = 0.12) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
      rod: () => new THREE.MeshStandardMaterial({ color: 0xa8aaa8, roughness: 0.45, metalness: 0.85 }),
      paint: (color) => new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), roughness: 0.9, metalness: 0.25 }),
      inner: () => new THREE.MeshStandardMaterial({ color: 0x1e1c1a, roughness: 0.85, metalness: 0.4 }),
      core: 0x3aa8c0,
      glowStrength: 0.4,
    };
  }
  return {
    tier,
    armor: () => new THREE.MeshStandardMaterial({ color: 0x4a5262, roughness: 0.36, metalness: 0.5 }),
    armor2: () => new THREE.MeshStandardMaterial({ color: 0xd6cfbb, roughness: 0.38, metalness: 0.35 }),
    joint: () => new THREE.MeshStandardMaterial({ color: 0x24272d, roughness: 0.45, metalness: 0.5 }),
    trim: () => new THREE.MeshStandardMaterial({ color: 0xe2b24a, roughness: 0.3, metalness: 0.6 }),
    patch: () => new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.4, metalness: 0.6 }),
    glow: (color, mul = 1) => new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 2.2 * mul, roughness: 0.3, metalness: 0.1 }),
    halo: (color, opacity = 0.45) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }),
    rod: () => new THREE.MeshStandardMaterial({ color: 0xd8dce0, roughness: 0.2, metalness: 0.95 }),
    paint: (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.45 }),
    inner: () => new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.5, metalness: 0.6 }),
    core: 0x5ff4ff,
    glowStrength: 2.2,
  };
}

/** Swatches for the notes panel. */
export const PALETTE_SWATCHES: Record<Tier, { color: number; label: string }[]> = {
  lower: [
    { color: 0x8a5f3e, label: '녹슨 주황' }, { color: 0x6c6a4c, label: '바랜 올리브' }, { color: 0x5b6670, label: '회청' },
    { color: 0x7a4a3a, label: '프라이머 적갈' }, { color: 0x8f8045, label: '더러운 황색' }, { color: 0x2e2b28, label: '관절 흑갈' },
    { color: 0x3aa8c0, label: '약한 코어광' },
  ],
  upper: [
    { color: 0x4a5262, label: '청흑연 장갑' }, { color: 0xd6cfbb, label: '샴페인 실버' }, { color: 0xe2b24a, label: '황동 트림' },
    { color: 0x24272d, label: '관절 흑색' }, { color: 0x5ff4ff, label: '강한 코어광' },
  ],
};

// ------------------------------------------------------------------ primitives
export function m(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
  const o = new THREE.Mesh(geo, mat);
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  o.castShadow = shadow;
  o.receiveShadow = shadow;
  return o;
}
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
/** Cylinder with its axis along X. */
export const cylX = (r: number, w: number, seg = 14) => new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2);
/** Cylinder with its axis along Z. */
export const cylZ = (r: number, d: number, seg = 14) => new THREE.CylinderGeometry(r, r, d, seg).rotateX(Math.PI / 2);
export const sph = (r: number, ws = 12, hs = 8) => new THREE.SphereGeometry(r, ws, hs);

/** Thin cable between two points (exposed wiring for lower tier). */
export function cable(a: THREE.Vector3, b: THREE.Vector3, mat: THREE.Material, r = 0.018) {
  const d = new THREE.Vector3().subVectors(b, a);
  const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 5), mat);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  o.castShadow = true;
  return o;
}

// ------------------------------------------------------------------ Phase 5 "mecha" primitives
// Still primitives, but they read as machined parts at game scale: chamfered plates, joint
// cylinders with caps, hydraulic pistons, hoses, bolts, vents and panel insets.

/** Chamfered box (RoundedBox with 1 segment = a 45° bevel on every edge). */
export function bbox(w: number, h: number, d: number, r = 0.025) {
  const rr = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  return new RoundedBoxGeometry(w, h, d, 1, rr);
}

/**
 * Angular armour piece from a side profile: `profile` = [z, y] points (forward +Z, up +Y),
 * extruded `width` along X, centred on X. Small chamfer so edges catch the light.
 */
export function prism(profile: [number, number][], width: number, bevel = 0.012) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, width / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, width - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(width - 2 * b) / 2);
  geo.rotateY(-Math.PI / 2); // shape x -> +Z, extrusion -> X
  geo.computeVertexNormals();
  return geo;
}

/** Same as prism but the profile is a front view: [x, y] points, extruded `depth` along Z. */
export function slab(profile: [number, number][], depth: number, bevel = 0.012) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, depth / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(depth - 2 * b) / 2);
  return geo;
}

/** Joint actuator: a cylinder along X with slightly larger end caps (reads as a hinge). */
export function jointX(g: THREE.Object3D, r: number, w: number, body: THREE.Material, cap: THREE.Material, x = 0, y = 0, z = 0) {
  g.add(m(cylX(r, w, 14), body, x, y, z));
  for (const s of [1, -1]) g.add(m(cylX(r * 0.72, 0.03, 12), cap, x + s * (w / 2 + 0.012), y, z));
}

/** Hydraulic piston from a to b: fat sleeve on the a half, chrome rod on the b half, end eyes. */
export function piston(a: THREE.Vector3, b: THREE.Vector3, sleeve: THREE.Material, rod: THREE.Material, r = 0.04) {
  const g = new THREE.Group();
  const mid = new THREE.Vector3().lerpVectors(a, b, 0.55);
  const seg = (p: THREE.Vector3, q: THREE.Vector3, rad: number, mat: THREE.Material) => {
    const d = new THREE.Vector3().subVectors(q, p);
    const o = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, d.length(), 8), mat);
    o.position.copy(p).addScaledVector(d, 0.5);
    o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    o.castShadow = true;
    g.add(o);
  };
  seg(a, mid, r, sleeve);
  seg(new THREE.Vector3().lerpVectors(a, b, 0.5), b, r * 0.5, rod);
  for (const p of [a, b]) g.add(m(sph(r * 0.9, 8, 6), sleeve, p.x, p.y, p.z));
  return g;
}

/** Curved hose / cable bundle through points (TubeGeometry). */
export function hose(points: THREE.Vector3[], r: number, mat: THREE.Material, seg = 16) {
  const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, 6), mat);
  o.castShadow = true;
  return o;
}

/** Row of bolt heads on a face. axis = face normal. */
export function bolts(g: THREE.Object3D, pts: [number, number, number][], mat: THREE.Material, axis: 'x' | 'y' | 'z' = 'z', r = 0.022) {
  for (const [x, y, z] of pts) {
    const geo = new THREE.CylinderGeometry(r, r, 0.025, 6);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    else if (axis === 'x') geo.rotateZ(Math.PI / 2);
    g.add(m(geo, mat, x, y, z, 0, 0, 0, false));
  }
}

/** Vent slats on a face pointing +Z (centre x,y,z). */
export function vents(g: THREE.Object3D, w: number, h: number, n: number, mat: THREE.Material, x: number, y: number, z: number) {
  for (let i = 0; i < n; i++) g.add(m(box(w, h / (n * 2), 0.02), mat, x, y - h / 2 + (i + 0.5) * (h / n), z, -0.4, 0, 0, false));
}

export function node(x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  return o;
}

export function disposeTree(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.geometry) mm.geometry.dispose();
    const mat = mm.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) mat.dispose();
  });
}
