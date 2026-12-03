import * as THREE from 'three';

/**
 * Art pre-production kit: tier palettes + tiny primitive helpers.
 * Drafts only (review page). Nothing here is used by the game.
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
