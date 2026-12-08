import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tagArmor, tagFrame, type ArmorTag, type RobotLook } from '../contract';

/**
 * Phase 6 robot body kit (Agent B): per-robot palettes + merged, cached primitive geometry.
 *
 * Performance model (50+ robots on the campaign map):
 * - A "segment" (frame of one rigid node, or one detachable armour plate) is described by a recipe
 *   that adds primitives to a Bucket. All primitives of one material are merged into ONE mesh, so a
 *   plate is 1-3 draw calls. The merged geometry is cached by a deterministic key and shared by every
 *   robot that uses the same kind / tier / spec.
 * - Cached geometries get a no-op `dispose()`: rig.dispose / part swaps call disposeObject(), which
 *   then frees the per-robot MATERIALS (rig flashes emissive per robot) but keeps the shared
 *   geometry alive. No `userData.sharedResources` needed (that flag would also skip the materials).
 * - Materials are created per palette = per robot body / per arm part (never shared across robots,
 *   and never shared between an arm and the torso: the rig tints materials per slot for telegraphs).
 */

// ------------------------------------------------------------------ palette
export type MatKey =
  | 'armor' | 'armor2' | 'rust' | 'frame' | 'inner' | 'rod' | 'trim' | 'paint'
  | 'eye' | 'glow' | 'lamp';

const WHITE = new THREE.Color(0xffffff);
const CHAMPAGNE = new THREE.Color(0xeae4d2);
const RUST = new THREE.Color(0x8c5230);

/** Lazily created material set for ONE robot body or ONE arm part. */
export class Palette {
  readonly up: boolean;
  /** Phase 6.1: industrial tier (between salvaged lower and clean upper). */
  readonly mid: boolean;
  private mats = new Map<MatKey, THREE.MeshStandardMaterial>();
  constructor(readonly look: RobotLook) {
    this.up = look.tier === 'upper';
    this.mid = look.tier === 'mid';
  }

  get(k: MatKey): THREE.MeshStandardMaterial {
    let m = this.mats.get(k);
    if (!m) {
      m = this.make(k);
      this.mats.set(k, m);
    }
    return m;
  }

  /** Lighter secondary armour colour (top faces read on dark floors). */
  static armor2Color(look: RobotLook) {
    const c = new THREE.Color(look.bodyColor);
    return look.tier === 'upper' ? c.lerp(CHAMPAGNE, 0.34) : c.lerp(WHITE, 0.26);
  }

  /** Role paint; without one: heavy = hazard orange, upper = brass, lower = light armour tone. */
  static paintColor(look: RobotLook): THREE.ColorRepresentation {
    if (look.paint !== undefined) return look.paint;
    if (look.head === 'heavy') return 0xe08a1c;
    return look.tier === 'upper' ? 0xe0b050 : Palette.armor2Color(look).lerp(WHITE, 0.25);
  }

  private make(k: MatKey): THREE.MeshStandardMaterial {
    const { look, up } = this;
    const std = (color: THREE.ColorRepresentation, roughness: number, metalness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    // No env map in the game: keep metalness low or the faces turn black.
    switch (k) {
      case 'armor': return std(look.bodyColor, up ? 0.42 : 0.74, up ? 0.32 : 0.2);
      case 'armor2': return std(Palette.armor2Color(look), up ? 0.38 : 0.7, up ? 0.3 : 0.18);
      case 'rust': return up
        ? std(new THREE.Color(look.bodyColor).multiplyScalar(0.62), 0.45, 0.35)
        : std(new THREE.Color(look.bodyColor).lerp(RUST, 0.5), 0.92, 0.15);
      case 'frame': return std(up ? 0x6a717c : 0x6e6a63, 0.5, 0.45);
      case 'inner': return std(up ? 0x2c3038 : 0x302d2a, 0.65, 0.35);
      case 'rod': return std(0xd0d4d8, 0.28, 0.6);
      case 'trim': return up ? std(0xe0b050, 0.32, 0.5) : std(0xa2a4a6, 0.5, 0.45);
      case 'paint': return std(Palette.paintColor(look), up ? 0.36 : 0.75, 0.2);
      case 'eye': return std(0x151515, 0.4, 0.1, { emissive: look.eyeColor, emissiveIntensity: up ? 2.0 : 1.4 });
      case 'glow': return std(0x202020, 0.4, 0.1, { emissive: look.eyeColor, emissiveIntensity: up ? 1.1 : 0.5 });
      case 'lamp': return std(0x303030, 0.4, 0.1, { emissive: 0xfff0c0, emissiveIntensity: up ? 0.9 : 1.1 });
    }
  }
}

// ------------------------------------------------------------------ primitives (fresh geometry, mutated by the bucket)
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Chamfered box (45° bevel on every edge). */
export function bbox(w: number, h: number, d: number, r = 0.025) {
  const rr = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  return new RoundedBoxGeometry(w, h, d, 1, rr);
}
export const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const cylX = (r: number, w: number, seg = 12) => new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2);
export const cylZ = (r: number, d: number, seg = 12) => new THREE.CylinderGeometry(r, r, d, seg).rotateX(Math.PI / 2);
export const sph = (r: number, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
export const torus = (r: number, t: number, rs = 6, ts = 14, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);

/** Side profile [z, y] extruded `width` along X (centred). */
export function prism(profile: [number, number][], width: number, bevel = 0.01) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, width / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, width - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(width - 2 * b) / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** Front profile [x, y] extruded `depth` along Z (centred). */
export function slab(profile: [number, number][], depth: number, bevel = 0.01) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, depth / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(depth - 2 * b) / 2);
  return geo;
}

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ bucket (one segment)
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Collects primitives of one rigid segment, grouped by material (+ shadow flag). */
export class Bucket {
  readonly parts = new Map<string, THREE.BufferGeometry[]>();
  /** Segment origin: coordinates passed to add() are in the parent's space; geometry is stored relative to this. */
  constructor(readonly origin = new THREE.Vector3()) {}

  add(mat: MatKey, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.set(x - this.origin.x, y - this.origin.y, z - this.origin.z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    geo.applyMatrix4(_m);
    // One mesh per material per segment (draw calls matter more than tiny shadow casters).
    void shadow;
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(geo);
    return this;
  }

  /** Cylinder from a to b (absolute coords). */
  rod(mat: MatKey, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6, shadow = true) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const geo = new THREE.CylinderGeometry(r, r, len, seg);
    _q.setFromUnitVectors(UP, d.normalize());
    _m.makeRotationFromQuaternion(_q);
    geo.applyMatrix4(_m);
    const c = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    return this.add(mat, geo, c.x, c.y, c.z, 0, 0, 0, shadow);
  }

  /** Hydraulic piston a -> b: sleeve half + chrome rod half + end eyes. */
  piston(a: THREE.Vector3, b: THREE.Vector3, r = 0.035, sleeve: MatKey = 'frame') {
    const mid = new THREE.Vector3().lerpVectors(a, b, 0.55);
    this.rod(sleeve, a, mid, r, 8);
    this.rod('rod', new THREE.Vector3().lerpVectors(a, b, 0.48), b, r * 0.5, 6, false);
    for (const p of [a, b]) this.add(sleeve, sph(r * 0.95, 6, 4), p.x, p.y, p.z, 0, 0, 0, false);
    return this;
  }

  /** Curved hose through absolute points. */
  hose(mat: MatKey, pts: THREE.Vector3[], r: number, seg = 10) {
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 5);
    return this.add(mat, geo, 0, 0, 0, 0, 0, 0, false);
  }

  /** Bolt heads; axis = face normal. */
  bolts(mat: MatKey, pts: [number, number, number][], axis: 'x' | 'y' | 'z' = 'z', r = 0.02) {
    for (const [x, y, z] of pts) {
      const geo = new THREE.CylinderGeometry(r, r, 0.022, 6);
      if (axis === 'z') geo.rotateX(Math.PI / 2);
      else if (axis === 'x') geo.rotateZ(Math.PI / 2);
      this.add(mat, geo, x, y, z, 0, 0, 0, false);
    }
    return this;
  }

  /** Hinge actuator along X: body cylinder + end caps. */
  hinge(r: number, w: number, x: number, y: number, z: number, body: MatKey = 'frame', cap: MatKey = 'trim') {
    this.add(body, cylX(r, w, 12), x, y, z);
    for (const s of [1, -1]) this.add(cap, cylX(r * 0.7, 0.025, 10), x + s * (w / 2 + 0.01), y, z, 0, 0, 0, false);
    return this;
  }
}

// ------------------------------------------------------------------ cache + instantiation
type GeoSet = [string, THREE.BufferGeometry][];
const CACHE = new Map<string, GeoSet>();
const noop = () => {};

function normalise(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
  if (!n.attributes.normal) n.computeVertexNormals();
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
  if (n !== g) g.dispose();
  n.clearGroups();
  return n;
}

/** Builds (or fetches) the merged geometry set of one segment. */
export function segmentGeo(key: string, origin: THREE.Vector3, recipe: (b: Bucket) => void): GeoSet {
  let set = CACHE.get(key);
  if (set) return set;
  const b = new Bucket(origin.clone());
  recipe(b);
  set = [];
  for (const [mk, list] of b.parts) {
    const merged = mergeGeometries(list.map(normalise), false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    merged.dispose = noop; // shared across robots: never freed by disposeObject
    set.push([mk, merged]);
  }
  CACHE.set(key, set);
  return set;
}

/** Number of cached segment geometries (debug). */
export const geoCacheSize = () => CACHE.size;

function instantiate(set: GeoSet, pal: Palette, parent: THREE.Object3D) {
  for (const [mk, geo] of set) {
    const mesh = new THREE.Mesh(geo, pal.get(mk as MatKey));
    // Phase 6.1 contract: armour recolouring (donor paint) swaps materials by this key.
    mesh.userData.mk = mk;
    // emissive accents / tiny trims do not need to cast shadows
    const small = mk === 'eye' || mk === 'glow' || mk === 'lamp' || mk === 'paint';
    mesh.castShadow = !small;
    mesh.receiveShadow = !small;
    parent.add(mesh);
  }
}

/** Inner-frame segment: meshes added directly to `parent` (origin = parent origin). */
export function frameSeg(parent: THREE.Object3D, pal: Palette, key: string, recipe: (b: Bucket) => void) {
  const g = new THREE.Group();
  tagFrame(g);
  instantiate(segmentGeo(key, new THREE.Vector3(), recipe), pal, g);
  parent.add(g);
  return g;
}

/**
 * One detachable armour plate: a group positioned at `at` (its pivot = spin centre when it flies off,
 * scale centre when it is welded back). Recipe coordinates are in the PARENT's space.
 */
export function plate(parent: THREE.Object3D, pal: Palette, key: string, at: THREE.Vector3, tag: ArmorTag, recipe: (b: Bucket) => void) {
  const g = new THREE.Group();
  g.position.copy(at);
  instantiate(segmentGeo(key, at, recipe), pal, g);
  tagArmor(g, tag);
  parent.add(g);
  return g;
}

/** Deterministic hash (lower-tier variation must be stable for the geometry cache). */
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
