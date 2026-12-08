import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxDef, LevelDef, RectDef } from '../config/level';
import { buildProps } from './props';
import { buildRuntime } from './env/runtime';
import type { Terrain } from './terrain';
import { mesh, stdMat } from '../core/utils';
import { t } from '../i18n';

/**
 * Builds the static junkyard into `world` and registers its colliders with `terrain`.
 * Everything here is created fresh per run (the world group is disposed on restart),
 * so materials/geometries are not cached at module level.
 */
/**
 * Phase 7: per-run animated environment (conveyors, furnace glow, cranes...). `update` is called by
 * the game every rendered frame (dt = real frame time, also while paused); everything it moves is
 * visual only. Disposed with the world group.
 */
export interface LevelRuntime {
  update(dt: number, focus: THREE.Vector3): void;
  /**
   * Phase 9 (ending): false = the refinery's disassembly arms, collection belts and furnace feed stop
   * (lights change to the "open supply" state); true = normal running. Optional (env group implements).
   */
  setRefinery?(running: boolean): void;
}

export function buildLevel(world: THREE.Group, terrain: Terrain, L: LevelDef): LevelRuntime | null {
  const B = L.bounds;
  const W = B.maxX - B.minX, D = B.maxZ - B.minZ;
  const cx = (B.minX + B.maxX) / 2, cz = (B.minZ + B.maxZ) / 2;
  const rnd = mulberry(7);

  // ground
  const ground = mesh(new THREE.PlaneGeometry(W + 20, D + 20), stdMat(0x2a2926, { roughness: 0.95, metalness: 0.05 }), cx, 0, cz);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  world.add(ground);
  const gs = Math.ceil(Math.max(W, D) / 2) * 2;
  const grid = new THREE.GridHelper(gs, gs / 2, 0x3a3833, 0x33312d);
  grid.position.set(cx, 0.01, cz);
  world.add(grid);

  // zones: tinted floor patches with a painted label
  for (const z of L.zones) {
    if (!z.small) {
    const patch = mesh(new THREE.PlaneGeometry(z.w, z.d), stdMat(z.color, { roughness: 1, metalness: 0 }), z.x, 0.02, z.z);
    patch.rotation.x = -Math.PI / 2;
    patch.castShadow = false;
    world.add(patch);
    }
    world.add(makeFloorLabel(t(`zone.${z.id}`), z.x, z.z - z.d / 2 + (z.small ? 0.8 : 1.2), z.danger ? '#ff6a50' : z.small ? '#9fd8e8' : '#c9c2b0', z.small ? 0.6 : 1));
  }

  for (const r of L.roads) buildRoad(world, r);

  // perimeter walls
  const H = L.wallHeight;
  const addSolid = (x: number, z: number, w: number, d: number, h: number, color: number) => {
    const m = mesh(new THREE.BoxGeometry(w, h, d), stdMat(color, { roughness: 0.85 }), x, h / 2, z);
    // Phase 6.1: anything tall enough to hide a robot fades when it stands between camera and player
    if (h >= 1.5) m.userData.occluder = true;
    world.add(m);
    terrain.add({ x, z, w, d, h, kind: 'solid', color }, m);
  };
  if (L.regions?.length) {
    // Phase 7: the outer wall changes with the society behind it (rusty slum fence -> white sanctum)
    const style = (id: string) => WALL_STYLE[id] ?? { color: 0x3b3a38, h: H };
    const rs = L.regions;
    for (const r of rs) {
      const s = style(r.id), z0 = Math.max(B.minZ, r.rect.z - r.rect.d / 2), z1 = Math.min(B.maxZ, r.rect.z + r.rect.d / 2);
      addSolid(B.minX - 0.5, (z0 + z1) / 2, 1, z1 - z0, s.h, s.color);
      addSolid(B.maxX + 0.5, (z0 + z1) / 2, 1, z1 - z0, s.h, s.color);
    }
    const north = rs.reduce((a, r) => (r.rect.z < a.rect.z ? r : a)), south = rs.reduce((a, r) => (r.rect.z > a.rect.z ? r : a));
    addSolid(cx, B.minZ - 0.5, W + 2, 1, style(north.id).h, style(north.id).color);
    addSolid(cx, B.maxZ + 0.5, W + 2, 1, style(south.id).h, style(south.id).color);
  } else {
    addSolid(cx, B.minZ - 0.5, W + 2, 1, H, 0x3b3a38);
    addSolid(cx, B.maxZ + 0.5, W + 2, 1, H, 0x3b3a38);
    addSolid(B.minX - 0.5, cz, 1, D, H, 0x3b3a38);
    addSolid(B.maxX + 0.5, cz, 1, D, H, 0x3b3a38);
  }

  const junkColors = [0x6b5a45, 0x5a5f63, 0x74603c, 0x4d5850];
  const hazard = makeHazardTexture();
  let lowIndex = 0;
  L.obstacles.forEach((o, i) => {
    const kind = o.kind ?? 'solid';
    if (kind === 'gap') {
      const g = buildGap(o, hazard);
      world.add(g);
      terrain.add({ ...o, kind: 'gap', color: 0x050506 }, g);
    } else if (kind === 'debris') {
      const color = o.color ?? junkColors[i % junkColors.length];
      const g = buildDebrisHeap(o, color, rnd);
      world.add(g);
      terrain.add({ ...o, kind: 'debris', color }, g);
    } else if (kind === 'low') {
      const g = buildLowWall(o, lowIndex++ % 2 === 0 ? 'barrier' : 'pipe');
      world.add(g);
      terrain.add({ ...o, kind: 'low', color: 0x8a8780 }, g);
    } else if (isJunkStack(o)) {
      // Phase 6.1: free-standing junk cover reads as a stacked scrap pile, not a plain box
      const color = o.color ?? junkColors[i % junkColors.length];
      const g = buildJunkStack(o, color, rnd);
      g.userData.occluder = o.h >= 1.5;
      world.add(g);
      terrain.add({ ...o, kind: 'solid', color }, g);
    } else {
      addSolid(o.x, o.z, o.w, o.d, o.h, o.color ?? junkColors[i % junkColors.length]);
    }
  });

  for (const r of L.rough) {
    terrain.addRough({ minX: r.x - r.w / 2, maxX: r.x + r.w / 2, minZ: r.z - r.d / 2, maxZ: r.z + r.d / 2 });
  }
  buildRoughVisuals(world, L.rough, rnd);

  // hazard stripes (e.g. the danger arena gate of the test map)
  for (const dcl of L.decals ?? []) {
    const gate = mesh(new THREE.PlaneGeometry(dcl.w, dcl.d), hazardMat(hazard, dcl.w / dcl.d), dcl.x, 0.03, dcl.z, false);
    gate.rotation.x = -Math.PI / 2;
    world.add(gate);
  }

  // Phase 5: set dressing (pipes, tanks, factories...) - colliding props register terrain boxes
  const anims = L.props?.length ? buildProps(world, terrain, L.props) : [];

  // non-colliding small junk for texture (merged into one mesh), kept off roads and out of pits
  const junk = new Batch();
  const gaps = L.obstacles.filter((o) => o.kind === 'gap');
  for (let i = 0; i < (L.junkCount ?? 90); i++) {
    const x = B.minX + 2 + rnd() * (W - 4), z = B.minZ + 2 + rnd() * (D - 4);
    if (L.roads.some((road) => inRect(x, z, road, 0.5)) || gaps.some((g) => inRect(x, z, g, 0.5))) continue;
    // Phase 7: the upper city and the sanctum are kept spotless
    if (L.regions?.some((r) => CLEAN_REGIONS.has(r.id) && inRect(x, z, r.rect))) continue;
    const s = 0.15 + rnd() * 0.35;
    junk.box(s * 1.6, s * 0.4, s, x, s * 0.2, z, rnd() * Math.PI, 0x4a4640);
  }
  world.add(junk.build({ roughness: 0.9 }, false));
  // Phase 7: animated environment pieces (conveyor cargo, furnace glow, cranes, presses)
  return buildRuntime(world, anims);
}

/** Phase 7: campaign perimeter wall per region (colour / height). */
const WALL_STYLE: Record<string, { color: number; h: number }> = {
  c_junk: { color: 0x4a4038, h: 3.5 },
  c_ind: { color: 0x4a4d50, h: 4 },
  c_upper: { color: 0xc4c9d0, h: 4.5 },
  c_plant: { color: 0xe2e5ea, h: 6 },
};

const CLEAN_REGIONS = new Set(['c_upper', 'c_plant']);

// ---------------------------------------------------------------- road

function buildRoad(world: THREE.Group, r: RectDef) {
  const asphalt = mesh(new THREE.PlaneGeometry(r.w, r.d), stdMat(0x232427, { roughness: 0.92, metalness: 0.02 }), r.x, 0.025, r.z, false);
  asphalt.rotation.x = -Math.PI / 2;
  asphalt.receiveShadow = true;
  world.add(asphalt);

  // lane markings: solid white edges, dashed yellow centre, distance ticks every 10 m
  const lines = new Batch();
  const y = 0.032;
  const minZ = r.z - r.d / 2, maxZ = r.z + r.d / 2;
  for (const sx of [-1, 1]) lines.plane(0.18, r.d - 0.6, r.x + sx * (r.w / 2 - 0.45), y, r.z, 0, 0xd8d8d0);
  for (let z = minZ + 1.5; z + 2.5 < maxZ; z += 5) lines.plane(0.16, 2.5, r.x, y, z + 1.25, 0, 0xe0b030);
  for (let z = maxZ - 2, k = 0; z > minZ + 1; z -= 10, k++) {
    // start line at the south end, then short ticks on both edges
    if (k === 0) lines.plane(r.w - 1, 0.35, r.x, y, z, 0, 0xe8e8e0);
    else for (const sx of [-1, 1]) lines.plane(1.0, 0.2, r.x + sx * (r.w / 2 - 1.0), y, z, 0, 0xd8d8d0);
  }
  world.add(lines.build({ roughness: 0.8, metalness: 0 }, false, true));
}

// ---------------------------------------------------------------- gaps

/** Dark pit with a shaded inner rim and hazard stripes on the edges you walk up to. */
function buildGap(o: BoxDef, hazard: THREE.Texture) {
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  const pitTex = makePitTexture();
  const pitMat = new THREE.MeshBasicMaterial({ map: pitTex });
  pitMat.addEventListener('dispose', () => pitTex.dispose());
  const pit = mesh(new THREE.PlaneGeometry(o.w, o.d), pitMat, 0, 0.035, 0, false);
  pit.rotation.x = -Math.PI / 2;
  g.add(pit);
  // hazard bands just outside the two long edges (along the shorter dimension's sides)
  const alongZ = o.d >= o.w; // pit runs along Z -> edges at ±x
  const len = alongZ ? o.d : o.w;
  const off = (alongZ ? o.w : o.d) / 2 + 0.25;
  for (const s of [-1, 1]) {
    const band = mesh(new THREE.PlaneGeometry(0.5, len), hazardMat(hazard, len / 0.5, true), alongZ ? s * off : 0, 0.036, alongZ ? 0 : s * off, false);
    band.rotation.x = -Math.PI / 2;
    if (!alongZ) band.rotation.z = Math.PI / 2;
    g.add(band);
  }
  return g;
}

function makePitTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#020203';
  ctx.fillRect(0, 0, 64, 64);
  // lighter rim fading in: reads as the pit's inner walls
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    const gr = ctx.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, 'rgba(70,62,52,0.9)');
    gr.addColorStop(0.2, 'rgba(30,27,24,0.6)');
    gr.addColorStop(0.45, 'rgba(2,2,3,0)');
    return gr;
  };
  ctx.fillStyle = edge(0, 0, 32, 0); ctx.fillRect(0, 0, 32, 64);
  ctx.fillStyle = edge(64, 0, 32, 0); ctx.fillRect(32, 0, 32, 64);
  ctx.fillStyle = edge(0, 0, 0, 32); ctx.fillRect(0, 0, 64, 32);
  ctx.fillStyle = edge(0, 64, 0, 32); ctx.fillRect(0, 32, 64, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHazardTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1c1c1c';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#d6a420';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(16, 0); ctx.lineTo(32, 16); ctx.lineTo(32, 32); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 16); ctx.lineTo(16, 32); ctx.lineTo(0, 32); ctx.closePath(); ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** A material using a clone of the stripe texture (repeat differs per use). Texture is freed with the material. */
function hazardMat(base: THREE.Texture, repeats: number, vertical = false) {
  const tex = base.clone();
  tex.needsUpdate = true;
  if (vertical) tex.repeat.set(1, repeats); else tex.repeat.set(repeats, 1);
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
  m.addEventListener('dispose', () => tex.dispose());
  return m;
}

// ---------------------------------------------------------------- debris & low walls

/** A scrap pile: random boxes/cylinders inside the AABB, merged into one mesh, wrapped in a Group. */
function buildDebrisHeap(o: BoxDef, color: number, rnd: () => number) {
  const b = new Batch();
  const tint = new THREE.Color(color);
  const shade = (k: number) => '#' + tint.clone().multiplyScalar(k).getHexString();
  const pieces = 5 + Math.floor(rnd() * 4);
  for (let i = 0; i < pieces; i++) {
    const big = i < 2; // first pieces form the core of the heap and reach full height
    const h = big ? o.h * (0.75 + rnd() * 0.25) : o.h * (0.25 + rnd() * 0.45);
    const sw = (big ? 0.5 : 0.25) + rnd() * 0.35;
    const w = o.w * sw, d = o.d * ((big ? 0.5 : 0.25) + rnd() * 0.35);
    const x = (rnd() - 0.5) * (o.w - w) * 0.9, z = (rnd() - 0.5) * (o.d - d) * 0.9;
    const col = rnd() < 0.3 ? 0x3a3c40 : new THREE.Color(shade(0.7 + rnd() * 0.5)).getHex();
    if (!big && rnd() < 0.4) {
      // drum / pipe stub lying or standing
      const r = Math.min(w, d) * 0.5;
      if (rnd() < 0.5) b.cyl(r, Math.min(h, o.h * 0.8), x, Math.min(h, o.h * 0.8) / 2, z, 0, 0, col);
      else b.cyl(Math.min(r, h / 2), Math.max(w, d) * 0.9, x, Math.min(r, h / 2), z, rnd() * Math.PI, Math.PI / 2, col);
    } else {
      b.box(w, h, d, x, h / 2, z, (rnd() - 0.5) * 0.5, col, (rnd() - 0.5) * 0.25);
    }
  }
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  g.add(b.build({ roughness: 0.85, metalness: 0.3 }, true));
  return g;
}

/** Concrete jersey barrier or a lying pipe run: clearly lower than solid walls. */
function buildLowWall(o: BoxDef, style: 'barrier' | 'pipe') {
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  const alongX = o.w >= o.d;
  const len = alongX ? o.w : o.d;
  const thick = alongX ? o.d : o.w;
  const yaw = alongX ? 0 : Math.PI / 2;
  const b = new Batch();
  if (style === 'barrier') {
    // segmented barrier blocks (wide base, narrow top) with a yellow top stripe
    const segs = Math.max(1, Math.round(len / 2));
    const sl = len / segs;
    for (let i = 0; i < segs; i++) {
      const c = -len / 2 + sl * (i + 0.5);
      const [x, z] = alongX ? [c, 0] : [0, c];
      const baseH = o.h * 0.45;
      b.box(alongX ? sl - 0.06 : thick, baseH, alongX ? thick : sl - 0.06, x, baseH / 2, z, 0, 0x8a8780);
      b.box(alongX ? sl - 0.06 : thick * 0.55, o.h - baseH, alongX ? thick * 0.55 : sl - 0.06, x, baseH + (o.h - baseH) / 2, z, 0, 0x9a978e);
      b.box(alongX ? sl - 0.1 : thick * 0.57, 0.06, alongX ? thick * 0.57 : sl - 0.1, x, o.h * 0.8, z, 0, 0xc89a20);
    }
  } else {
    // a big rusty pipe on low saddles
    const r = Math.min(thick, o.h) / 2;
    b.cyl(r * 0.95, len, 0, r, 0, yaw, Math.PI / 2, 0x7a5a3a);
    for (const s of [-0.4, 0, 0.4]) {
      const c = s * len;
      const [x, z] = alongX ? [c, 0] : [0, c];
      b.box(alongX ? 0.25 : thick, r * 0.9, alongX ? thick : 0.25, x, r * 0.45, z, 0, 0x4d4a45);
    }
    // flange rings
    for (const s of [-0.5, 0.5]) {
      const c = s * len * 0.98;
      const [x, z] = alongX ? [c, 0] : [0, c];
      b.cyl(r * 1.05, 0.12, x, r, z, yaw, Math.PI / 2, 0x5a4530);
    }
  }
  g.add(b.build({ roughness: 0.9, metalness: 0.15 }, true));
  return g;
}

/** Uncoloured (junk-palette) or scrap-brown solid cover blocks up to 8 m: drawn as scrap stacks. */
const JUNK_STACK_COLOR = 0x5a4a38;
function isJunkStack(o: BoxDef) {
  return (o.color === undefined || o.color === JUNK_STACK_COLOR) && Math.max(o.w, o.d) <= 8 && o.h >= 1.2;
}

/**
 * Tall scrap stack filling the collider (so bullets stop where it looks solid): a core block at
 * full height, slabs / plates / drums leaning on the sides and clutter on top. One merged mesh.
 */
function buildJunkStack(o: BoxDef, color: number, rnd: () => number) {
  const b = new Batch();
  const tint = new THREE.Color(color);
  const shade = (k: number) => tint.clone().multiplyScalar(k).getHex();
  b.box(o.w * 0.9, o.h, o.d * 0.9, 0, o.h / 2, 0, 0, shade(0.85));
  // horizontal layers: compressed scrap bales with slightly different footprints
  const layers = Math.max(2, Math.round(o.h / 0.8));
  for (let l = 0; l < layers; l++) {
    const lh = o.h / layers;
    const y = lh * (l + 0.5);
    const k = 0.75 + rnd() * 0.45;
    b.box(o.w * (0.92 + rnd() * 0.08), lh * 0.92, o.d * (0.92 + rnd() * 0.08), (rnd() - 0.5) * 0.08, y, (rnd() - 0.5) * 0.08, (rnd() - 0.5) * 0.06, rnd() < 0.2 ? 0x3a3c40 : shade(k));
  }
  // plates and drums leaning against the faces (inside the collider footprint)
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const side = Math.floor(rnd() * 4);
    const alongX = side < 2;
    const u = (rnd() - 0.5) * (alongX ? o.w : o.d) * 0.7;
    const off = (alongX ? o.d : o.w) / 2 - 0.08;
    const x = alongX ? u : (side === 2 ? -off : off);
    const z = alongX ? (side === 0 ? -off : off) : u;
    const ph = o.h * (0.35 + rnd() * 0.45);
    if (rnd() < 0.35) b.cyl(0.32, ph * 0.8, x * 0.92, ph * 0.4, z * 0.92, 0, 0, rnd() < 0.5 ? 0x6a5030 : 0x4d5850);
    else b.box(alongX ? 0.6 + rnd() * 0.8 : 0.1, ph, alongX ? 0.1 : 0.6 + rnd() * 0.8, x, ph / 2, z, 0, shade(0.6 + rnd() * 0.6), (rnd() - 0.5) * 0.3);
  }
  // top clutter (a little above the collider is fine: it is a pile)
  for (let i = 0; i < 3; i++) {
    const s = 0.3 + rnd() * 0.4;
    b.box(s * 1.5, s * 0.5, s, (rnd() - 0.5) * o.w * 0.6, o.h + s * 0.2, (rnd() - 0.5) * o.d * 0.6, rnd() * Math.PI, shade(0.7 + rnd() * 0.5));
  }
  const g = new THREE.Group();
  g.position.set(o.x, 0, o.z);
  g.add(b.build({ roughness: 0.85, metalness: 0.3 }, true));
  return g;
}

// ---------------------------------------------------------------- rough ground

function buildRoughVisuals(world: THREE.Group, rects: RectDef[], rnd: () => number) {
  const bits = new Batch();
  for (const r of rects) {
    // darker oily patch
    bits.plane(r.w, r.d, r.x, 0.028, r.z, 0, 0x1e1c19);
    // scattered small scrap
    const n = Math.round(r.w * r.d * 0.35);
    for (let i = 0; i < n; i++) {
      const x = r.x + (rnd() - 0.5) * (r.w - 0.4), z = r.z + (rnd() - 0.5) * (r.d - 0.4);
      const s = 0.08 + rnd() * 0.18;
      const col = [0x4a4640, 0x5a4a38, 0x3a3c40, 0x6b5a45][Math.floor(rnd() * 4)];
      bits.box(s * (1 + rnd()), s * 0.5, s, x, s * 0.25, z, rnd() * Math.PI, col);
    }
  }
  world.add(bits.build({ roughness: 0.95, metalness: 0.1 }, false));
}

// ---------------------------------------------------------------- helpers

/** Collects simple shapes with vertex colours and merges them into one mesh. */
class Batch {
  private geos: THREE.BufferGeometry[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  private push(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number) {
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1));
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(this.m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv');
    this.geos.push(g);
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, color: number, roll = 0) {
    this.push(new THREE.BoxGeometry(w, h, d), x, y, z, 0, yaw, roll, color);
  }

  /** Cylinder; `tilt` = PI/2 lays it on its side (axis along local X after yaw). */
  cyl(r: number, len: number, x: number, y: number, z: number, yaw: number, tilt: number, color: number) {
    this.push(new THREE.CylinderGeometry(r, r, len, 10), x, y, z, 0, yaw, tilt, color);
  }

  /** Flat horizontal quad. */
  plane(w: number, d: number, x: number, y: number, z: number, yaw: number, color: number) {
    this.push(new THREE.PlaneGeometry(w, d), x, y, z, -Math.PI / 2, yaw, 0, color);
  }

  build(mat: Partial<THREE.MeshStandardMaterialParameters>, shadows: boolean, receiveOnly = false) {
    const geo = this.geos.length ? mergeGeometries(this.geos, false) : new THREE.BufferGeometry();
    for (const g of this.geos) g.dispose();
    this.geos = [];
    const m = mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.2, ...mat }), 0, 0, 0, shadows);
    if (receiveOnly) { m.castShadow = false; m.receiveShadow = true; }
    if (!shadows) m.receiveShadow = true;
    return m;
  }
}

function inRect(x: number, z: number, r: { x: number; z: number; w: number; d: number }, pad = 0) {
  return Math.abs(x - r.x) <= r.w / 2 + pad && Math.abs(z - r.z) <= r.d / 2 + pad;
}

function makeFloorLabel(text: string, x: number, z: number, color: string, size = 1) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const ctx = c.getContext('2d')!;
  let px = 40;
  const fontOf = (n: number) => `bold ${n}px 'Malgun Gothic', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif`;
  ctx.font = fontOf(px);
  while (px > 18 && ctx.measureText(text).width > 500) ctx.font = fontOf(--px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.7;
  ctx.fillText(text, 256, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
  mat.addEventListener('dispose', () => tex.dispose());
  const m = new THREE.Mesh(new THREE.PlaneGeometry(8 * size, size), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.04, z);
  return m;
}

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
