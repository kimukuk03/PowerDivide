import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { tagArmor, tagFrame, type ArmorTag, type ArmorZone, type BodyRegion } from '../contract';
import type { MatKey, Palette } from '../models/bodyKit';

/**
 * Phase 10A hybrid art pipeline: Blender-made GLB exteriors on the procedural Three.js skeleton
 * (main agent owns this file; the format is specified in MODEL_PIPELINE.md).
 *
 * Kits: every `src/assets/models/<kit>.glb` is registered automatically (Vite glob) and preloaded at
 * boot (preloadKits, before the Game is created). A kit contains SEGMENT nodes (top-level empties:
 * `torso`, `head`, `armU.L`, `foreR`, ...). instSeg() instantiates one segment under a rig node:
 *  - a child with the custom property `pd_tag` (glTF extras -> userData) becomes ONE detachable armour
 *    plate: a group at the node's origin (= its spin / weld pivot) tagged with
 *    { id: pd_tag, zone: pd_zone, region: pd_region, order: pd_order };
 *  - a child with `pd_node` is returned by name (joint / eyes / muzzle / fx anchors; kept as-is);
 *  - everything else is inner frame (tagFrame group).
 * Materials are matched BY NAME to palette keys (armor, armor2, frame, inner, rod, trim, paint, eye,
 * glow, lamp, rubber, rust, hazard, part, part2, accent, energy, gold, cloth, cloth2; `core` = the
 * body's core glow material). Each robot gets its OWN palette materials (Palette.getVC when the mesh
 * has baked vertex colours), so donor repaint / damage tint never leaks to another robot. Geometry is
 * shared by every instance (never disposed per robot).
 */

const URLS = import.meta.glob('../../assets/models/*.glb', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

export interface KitStats { file: string; bytes: number; nodes: number; meshes: number; tris: number; materials: number; loadMs: number }
interface Kit { scene: THREE.Object3D; segs: Map<string, THREE.Object3D>; stats: KitStats }

const KITS = new Map<string, Kit>();
const FAILED = new Set<string>();

const kitName = (path: string) => path.replace(/^.*\//, '').replace(/\.glb$/, '');

/** Names of every kit file shipped with the build. */
export const kitNames = () => Object.keys(URLS).map(kitName);

/** Loads every kit (idempotent). Failures are logged and leave the procedural fallback in place. */
export async function preloadKits(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(URLS).map(async ([path, url]) => {
    const name = kitName(path);
    if (KITS.has(name) || FAILED.has(name)) return;
    const t0 = performance.now();
    try {
      const res = await fetch(url);
      const buf = await res.arrayBuffer();
      const gltf = await loader.parseAsync(buf, '');
      const scene = gltf.scene;
      const segs = new Map<string, THREE.Object3D>();
      for (const c of scene.children) segs.set(c.name, c);
      let meshes = 0, tris = 0, nodes = 0;
      const mats = new Set<string>();
      scene.traverse((o) => {
        nodes++;
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        meshes++;
        const g = m.geometry;
        tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
        if (!g.attributes.uv) boxUV(g); // palette wear / hazard maps need UVs (kits may export none)
        g.computeBoundingSphere();
        g.computeBoundingBox();
        g.dispose = () => {}; // shared by every robot built from this kit
        mats.add((m.material as THREE.Material).name);
      });
      KITS.set(name, { scene, segs, stats: { file: name + '.glb', bytes: buf.byteLength, nodes, meshes, tris: Math.round(tris), materials: mats.size, loadMs: Math.round(performance.now() - t0) } });
    } catch (err) {
      FAILED.add(name);
      console.warn(`[hybrid] kit ${name} failed to load, procedural fallback`, err);
    }
  }));
}

/** Box-projected UVs in metres by the dominant vertex-normal axis (same density as bodyKit, 1.8 / m). */
function boxUV(g: THREE.BufferGeometry) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const ax = n ? Math.abs(n.getX(i)) : 0, ay = n ? Math.abs(n.getY(i)) : 1, az = n ? Math.abs(n.getZ(i)) : 0;
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * 1.8; uv[i * 2 + 1] = v * 1.8;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export const hasKit = (name: string) => KITS.has(name);
export const kitStats = (): KitStats[] => [...KITS.values()].map((k) => k.stats);
/** Segment names of a kit (debug / check-hybrid). */
export const kitSegNames = (kit: string) => [...(KITS.get(kit)?.segs.keys() ?? [])];
/** Raw segment node (read-only: positions of joints / sockets). */
export const kitSeg = (kit: string, seg: string) => KITS.get(kit)?.segs.get(seg) ?? null;

const MAT_KEYS = new Set<string>(['armor', 'armor2', 'rust', 'frame', 'inner', 'rod', 'trim', 'paint', 'eye', 'glow', 'lamp', 'rubber', 'hazard', 'part', 'part2', 'accent', 'energy', 'heat', 'cloth', 'cloth2', 'gold']);
const SMALL = new Set<string>(['eye', 'glow', 'lamp', 'paint', 'energy', 'hazard', 'rod', 'gold', 'core']);

export interface SegOpts {
  /** Material for `core` (the body core glow). Default: palette 'energy'. */
  core?: THREE.MeshStandardMaterial;
  /** Region for plates without pd_region (arms: 'arm'). */
  region?: BodyRegion | 'arm';
  /** Extra material overrides by name (e.g. a tool's heat material). */
  mats?: Record<string, THREE.Material>;
  /** Skip children whose name matches (variants inside one kit, e.g. side-specific pieces). */
  skip?: (name: string) => boolean;
}

export interface SegResult {
  /** Plates by tag id. */
  plates: Map<string, THREE.Group>;
  /** pd_node anchors by name. */
  nodes: Map<string, THREE.Object3D>;
  /** Number of children instantiated (0 = segment missing). */
  count: number;
}

/** Strip the Blender duplicate suffix (.001) from a material name. */
const matName = (n: string) => n.replace(/\.\d{3}$/, '');

function bindMaterials(root: THREE.Object3D, pal: Palette, opts: SegOpts) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = matName((m.material as THREE.Material).name || 'frame');
    const vc = !!m.geometry.attributes.color;
    let mat: THREE.Material;
    if (opts.mats?.[name]) mat = opts.mats[name];
    else if (name === 'core') mat = opts.core ?? (vc ? pal.getVC('energy') : pal.get('energy'));
    else {
      const k = (MAT_KEYS.has(name) ? name : 'frame') as MatKey;
      mat = vc ? pal.getVC(k) : pal.get(k);
      // contract with armorDamage.paintObj: repaint swaps the material by palette key
      m.userData.mk = k;
      if (vc) m.userData.vc = true;
    }
    m.material = mat;
    const small = SMALL.has(name);
    m.castShadow = !small;
    m.receiveShadow = !small;
  });
}

/**
 * Instantiates segment `seg` of kit `kit` under `parent` (segment space = parent space). Returns
 * null when the kit is not loaded (caller falls back to the procedural model).
 */
export function instSeg(parent: THREE.Object3D, pal: Palette, kit: string, seg: string, opts: SegOpts = {}): SegResult | null {
  const K = KITS.get(kit);
  if (!K) return null;
  const src = K.segs.get(seg);
  const res: SegResult = { plates: new Map(), nodes: new Map(), count: 0 };
  if (!src) return res;
  let frame: THREE.Group | null = null;
  for (const c of src.children) {
    if (opts.skip?.(c.name)) continue;
    const ud = c.userData as Record<string, unknown>;
    const obj = c.clone(true);
    bindMaterials(obj, pal, opts);
    res.count++;
    if (typeof ud.pd_tag === 'string') {
      // plate: wrap so the tag sits on a group at the node origin (pivot), like bodyKit.plate()
      const g = new THREE.Group();
      g.name = 'plate:' + ud.pd_tag;
      g.position.copy(obj.position);
      g.quaternion.copy(obj.quaternion);
      obj.position.set(0, 0, 0);
      obj.quaternion.identity();
      obj.userData = {};
      g.add(obj);
      const tag: ArmorTag = {
        id: ud.pd_tag,
        zone: (ud.pd_zone as ArmorZone) ?? 'chest',
        region: (ud.pd_region as BodyRegion | 'arm') ?? opts.region ?? 'torso',
        order: typeof ud.pd_order === 'number' ? ud.pd_order : 0,
      };
      tagArmor(g, tag);
      parent.add(g);
      res.plates.set(tag.id, g);
    } else if (typeof ud.pd_node === 'string') {
      obj.name = ud.pd_node;
      parent.add(obj);
      res.nodes.set(ud.pd_node, obj);
    } else {
      if (!frame) {
        frame = new THREE.Group();
        frame.name = 'hybridFrame';
        tagFrame(frame);
        parent.add(frame);
      }
      frame.add(obj);
    }
  }
  // named anchors nested inside plates / frame (e.g. 'eyes' inside the face plate)
  for (const top of [...res.plates.values(), ...(frame ? [frame] : [])]) {
    top.traverse((o) => {
      const n = (o.userData as Record<string, unknown>).pd_node;
      if (typeof n === 'string' && o !== top) { o.name = n; res.nodes.set(n, o); }
    });
  }
  return res;
}

/** Local position of a pd_node anchor inside a segment (joint centres, sockets); null if absent. */
export function segAnchor(kit: string, seg: string, node: string): THREE.Vector3 | null {
  const s = kitSeg(kit, seg);
  if (!s) return null;
  let found: THREE.Object3D | null = null;
  s.traverse((o) => { if (!found && (o.userData as Record<string, unknown>).pd_node === node) found = o; });
  if (!found) return null;
  const p = new THREE.Vector3();
  (found as THREE.Object3D).updateWorldMatrix(true, false);
  s.updateWorldMatrix(true, false);
  (found as THREE.Object3D).getWorldPosition(p);
  return s.worldToLocal(p);
}
