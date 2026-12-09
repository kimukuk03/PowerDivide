import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropDef } from '../config/level';
import { mesh } from '../core/utils';
import type { Terrain } from './terrain';
import { PropBuilder, shade, type LocalBox, type Piece, type PropAnim, type PropBuildFn } from './env/builder';
import { SLUM_BUILDERS, SLUM_COLLIDERS } from './env/slumProps';
import { CITY_BUILDERS, CITY_COLLIDERS } from './env/cityProps';
import { SANCTUM_ANIMS, SANCTUM_BUILDERS, SANCTUM_COLLIDERS } from './env/sanctumProps';

/**
 * Phase 5 set dressing (factories, city blocks, pipes, tanks, pylons, generators, the final
 * console...). Visual only unless `collide` is set, in which case a solid terrain box of
 * w x d x h is registered at (x, z) (rotation snapped to 90 degree steps).
 *
 * Every prop is built from simple shapes with vertex colours and merged per 50 m chunk into two
 * meshes (lit + glowing), so a whole map costs a handful of draw calls. All geometry/materials are
 * created per run and disposed with the world group.
 *
 * Kinds (w = local X, d = local Z, h = height):
 *  factory / warehouse / block  big buildings (collide)       pipe     pipe run along local X on supports
 *  tank      cylinder tank (r = w/2)                           pylon    power pylon with glowing insulators
 *  crates    crate stack filling w x d                          conveyor low belt along local X
 *  generator glowing core cylinder (r = w/2)                   console  final control console (screen faces +Z)
 *  lamp      lamp post with glowing head                        banner   faction banner on a pole (color)
 *  gate      gate frame over an opening of width w             grating  broken walkway floor plates + rails
 *  statue    broken robot statue on a pedestal                  (unknown kinds: plain box)
 *  vista     upper-city propaganda screen (skyline + sanctum)   skyline  distant white towers + sanctum spire
 *
 * Phase 6.1: tall kinds (see OCCLUDER_KINDS) are built as their own group marked
 * `userData.occluder` so game/occlusion.ts can fade them when they hide the player.
 *
 * Phase 7: more kinds live in game/env/ (slumProps.ts: housing / market / purge traces / checkpoint,
 * cityProps.ts: industrial machines + upper-city architecture, sanctumProps.ts: the refining
 * sanctum). Some kinds collide only partly (COLLIDERS: columns, crane legs, balcony towers), and
 * some request an animation (conveyors / beltRemains / beltPlates cargo, furnace glow, crane
 * trolley, press ram) returned by buildProps and played by env/runtime.ts.
 * Phase 8: sanctum kinds may request several animated pieces (SANCTUM_ANIMS: hook rails, conduit
 * pulses, disassembly arms, core lifts, plate press rams).
 */
export function buildProps(world: THREE.Group, terrain: Terrain, props: PropDef[]): PropAnim[] {
  // Phase 6.1: one lit + one glow material shared by every prop mesh of the run (the occlusion
  // fade clones a material only while that prop is faded, see game/occlusion.ts).
  const litMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.3 });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const chunks = new Map<number, { lit: Piece[]; glow: Piece[] }>();
  const anims: PropAnim[] = [];
  for (const p of props) {
    // Phase 6.1: tall props that can hide the player from the 45 deg camera get their own meshes
    // (group marked as an occluder) instead of the merged chunk.
    const own = isOccluder(p);
    let ch: { lit: Piece[]; glow: Piece[] } | undefined;
    if (own) ch = { lit: [], glow: [] };
    else {
      const key = Math.floor(p.z / 50);
      ch = chunks.get(key);
      if (!ch) { ch = { lit: [], glow: [] }; chunks.set(key, ch); }
    }
    const b = new PropBuilder(p, ch.lit, ch.glow);
    (BUILDERS[p.kind] ?? buildBox)(b, p);
    if (own) {
      const g = new THREE.Group();
      g.userData.occluder = true;
      addMeshes(g, ch, litMat, glowMat);
      world.add(g);
    }
    const anim = animOf(p);
    if (anim) anims.push(anim);
    const more = SANCTUM_ANIMS[p.kind];
    if (more) anims.push(...more(p));
    if (!p.collide) continue;
    const custom = COLLIDERS[p.kind];
    if (custom) {
      // Phase 7: kinds that only block part of their footprint (columns, crane legs, balcony towers)
      const rot = Math.round((p.rot ?? 0) / (Math.PI / 2)) * (Math.PI / 2);
      const c = Math.round(Math.cos(rot)), s = Math.round(Math.sin(rot));
      for (const lb of custom(p)) {
        // local -> world (yaw about Y: x' = x cos + z sin, z' = -x sin + z cos)
        const x = p.x + lb.x * c + lb.z * s, z = p.z - lb.x * s + lb.z * c;
        const turned = s !== 0;
        terrain.add({ x, z, w: turned ? lb.d : lb.w, d: turned ? lb.w : lb.d, h: Math.max(lb.h, 1.5), kind: 'solid', color: p.color ?? 0x5a5f63 }, null);
      }
      continue;
    }
    const w = p.w ?? 1, d = p.d ?? 1, h = p.h ?? 1;
    const turned = Math.abs(Math.round((p.rot ?? 0) / (Math.PI / 2))) % 2 === 1;
    const round = ROUND_KINDS.has(p.kind);
    const fw = round ? w : turned ? d : w;
    const fd = round ? w : turned ? w : d;
    terrain.add({ x: p.x, z: p.z, w: fw, d: fd, h: Math.max(h, 1.5), kind: 'solid', color: p.color ?? 0x5a5f63 }, null);
  }
  for (const ch of chunks.values()) addMeshes(world, ch, litMat, glowMat);
  return anims;
}

/** Kinds whose footprint is a circle of diameter w (collider w x w). */
const ROUND_KINDS = new Set(['tank', 'generator', 'smelter', 'fountain', 'coreRig', 'charger']);

/** Prop kinds tall enough to hide a robot from the quarter-view camera (faded by game/occlusion.ts). */
const OCCLUDER_KINDS = new Set(['scrapMountain', 
  'factory', 'warehouse', 'block', 'tank', 'crates', 'generator', 'statue', 'gate', 'vista',
  // Phase 7
  'shacks', 'walkway', 'stall', 'machineArm', 'watchtower', 'truck', 'press', 'crane', 'smelter',
  'colonnade', 'terrace', 'monument', 'tower', 'arch', 'pillar', 'naveWall', 'balcony', 'furnace',
  'disassembly', 'coreRig', 'crucible', 'cutter',
  // Phase 8
  'screenWall', 'sanctumGate', 'checkGate', 'watchPlatform', 'hookRail', 'platePress',
  // Phase 10A (environment art; 'outskirts' / 'industry' / 'cityscape' stand beyond the map wall and
  // stay in the merged chunks)
  'tenements', 'workshop', 'partsStore', 'purgeRuin', 'millHall', 'milGate', 'pipeBridge',
]);

function isOccluder(p: PropDef) {
  if (OCCLUDER_KINDS.has(p.kind)) return true;
  // overhead pipe runs along walls (>= 2.5 m up)
  return p.kind === 'pipe' && (p.h ?? 2.2) >= 2.5;
}

/** Phase 7: animated pieces requested by a prop (world coordinates), built by env/runtime.ts. */
function animOf(p: PropDef): PropAnim | null {
  const rot = p.rot ?? 0, c = Math.cos(rot), s = Math.sin(rot);
  const along = (u: number) => ({ x: p.x + u * c, z: p.z - u * s });
  switch (p.kind) {
    case 'conveyor': case 'beltRemains': case 'beltPlates': {
      const len = p.w ?? 8, a = along(-len / 2 + 0.4), b = along(len / 2 - 0.4);
      const cargo = p.kind === 'beltRemains' ? 'remains' : p.kind === 'beltPlates' ? 'plate' : 'crate';
      return { type: 'belt', ax: a.x, az: a.z, bx: b.x, bz: b.z, y: (p.h ?? 0.9) + 0.06, cargo, speed: cargo === 'crate' ? 1.1 : 0.8 };
    }
    case 'furnace': return { type: 'furnace', x: p.x, z: p.z, r: (p.w ?? 15) / 2, h: p.h ?? 14, mouthZ: p.z + (p.w ?? 15) / 2 * c };
    case 'crane': return { type: 'crane', x: p.x, z: p.z, rot, span: p.w ?? 24, h: p.h ?? 8 };
    case 'press': return { type: 'press', x: p.x, z: p.z, rot, h: p.h ?? 7, w: p.w ?? 5 };
    default: return null;
  }
}

function addMeshes(parent: THREE.Object3D, ch: { lit: Piece[]; glow: Piece[] }, litMat: THREE.Material, glowMat: THREE.Material) {
  if (ch.lit.length) parent.add(mesh(merge(ch.lit), litMat, 0, 0, 0, true));
  if (ch.glow.length) parent.add(mesh(merge(ch.glow), glowMat, 0, 0, 0, false));
}

function merge(pieces: Piece[]) {
  const g = mergeGeometries(pieces, false) ?? new THREE.BufferGeometry();
  for (const p of pieces) p.dispose();
  return g;
}

const COLLIDERS: Record<string, (p: PropDef) => LocalBox[]> = { ...SLUM_COLLIDERS, ...CITY_COLLIDERS, ...SANCTUM_COLLIDERS };
const BUILDERS: Record<string, PropBuildFn> = {
  ...SLUM_BUILDERS,
  ...CITY_BUILDERS,
  ...SANCTUM_BUILDERS,
  factory: (b, p) => building(b, p, 'factory'),
  warehouse: (b, p) => building(b, p, 'warehouse'),
  block: (b, p) => building(b, p, 'block'),

  pipe(b, p) {
    const len = p.w ?? 10, r = (p.d ?? 0.8) / 2, y = p.h ?? 2.2;
    const col = p.color ?? 0x3a6a7a;
    b.hcyl(r, len, 0, y, 0, col);
    const n = Math.max(2, Math.round(len / 6) + 1);
    for (let i = 0; i < n; i++) {
      const x = -len / 2 + 0.4 + ((len - 0.8) * i) / (n - 1);
      b.box(0.25, y, 0.25, x, y / 2, -r * 0.7, 0x4a4d52);
      b.box(0.25, y, 0.25, x, y / 2, r * 0.7, 0x4a4d52);
      b.box(0.3, 0.2, r * 2 + 0.4, x, y - r - 0.1, 0, 0x4a4d52);
      b.hcyl(r * 1.12, 0.18, x, y, 0, shade(col, 0.7));
    }
    // a glowing flow band: energy transport line
    if (p.color === undefined) b.box(len * 0.98, 0.06, 0.08, 0, y + r * 0.98, 0, 0x30d0ff, 0, true);
  },

  tank(b, p) {
    const r = (p.w ?? 4) / 2, h = p.h ?? 5, col = p.color ?? 0x8a8f94;
    b.cyl(r, h, 0, h / 2, 0, col, false, 20);
    b.cyl(r, r * 0.4, 0, h + r * 0.2, 0, shade(col, 0.85), false, 20, r * 0.55);
    for (const y of [0.25, h * 0.5, h - 0.3]) b.cyl(r * 1.03, 0.18, 0, y, 0, shade(col, 0.6), false, 20);
    b.box(0.5, h, 0.12, 0, h / 2, r + 0.08, 0x3a3c40); // ladder
    b.box(r * 0.9, 0.35, 0.05, 0, h * 0.65, r * 0.99, 0xd0a020); // hazard plate
  },

  pylon(b, p) {
    const h = p.h ?? 9, s = (p.w ?? 1.6) / 2, col = p.color ?? 0x55595e;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      b.box(0.2, h, 0.2, sx * s * 0.6, h / 2, sz * s * 0.6, col);
    }
    for (let y = 1.5; y < h; y += 2) {
      b.box(s * 1.3, 0.12, 0.12, 0, y, -s * 0.6, col);
      b.box(s * 1.3, 0.12, 0.12, 0, y, s * 0.6, col);
      b.box(0.12, 0.12, s * 1.3, -s * 0.6, y, 0, col);
      b.box(0.12, 0.12, s * 1.3, s * 0.6, y, 0, col);
    }
    for (const y of [h - 0.4, h - 2.2]) {
      const arm = y > h - 1 ? 3.2 : 2.4;
      b.box(arm * 2, 0.25, 0.3, 0, y, 0, col);
      for (const sx of [-1, 1]) {
        b.box(0.22, 0.6, 0.22, sx * arm * 0.9, y - 0.4, 0, 0x2a2c30);
        b.glowBox(0.3, 0.3, 0.3, sx * arm * 0.9, y - 0.8, 0, 0x40d8ff);
      }
    }
    b.glowBox(0.35, 0.35, 0.35, 0, h + 0.25, 0, 0xff4030);
  },

  crates(b, p) {
    const w = p.w ?? 3, d = p.d ?? 2, h = p.h ?? 2.4;
    const cs = 1.2;
    const nx = Math.max(1, Math.floor(w / cs)), nz = Math.max(1, Math.floor(d / cs));
    const cols = [0x6a5a3a, 0x4d6a5a, 0x5a5f6a, 0x7a4a30];
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const layers = Math.max(1, Math.round((h / cs) * (0.5 + b.rnd() * 0.5)));
      for (let l = 0; l < layers; l++) {
        const s = cs * (0.92 - b.rnd() * 0.06);
        const x = -w / 2 + cs * (i + 0.5) + (b.rnd() - 0.5) * 0.1, z = -d / 2 + cs * (k + 0.5) + (b.rnd() - 0.5) * 0.1;
        const col = p.color ?? cols[Math.floor(b.rnd() * cols.length)];
        b.box(s, s, s, x, s / 2 + l * cs * 0.95, z, col, (b.rnd() - 0.5) * 0.2);
        b.box(s * 1.01, 0.08, s * 1.01, x, s * 0.75 + l * cs * 0.95, z, shade(col, 0.6));
      }
    }
  },

  // Phase 7: the cargo moves (env/runtime.ts animates it along local +X); the belt itself is static.
  conveyor: (b, p) => belt(b, p, 0xc89a20, 0x4a4d52, 0x1c1d20),
  beltRemains: (b, p) => belt(b, p, 0xc8a040, 0xb8c0ca, 0x2a2c30),
  beltPlates: (b, p) => belt(b, p, 0xb8c0ca, 0xe6eaef, 0x3a3e44),

  generator(b, p) {
    const r = (p.w ?? 6) / 2, h = p.h ?? 7, col = p.color ?? 0x4a5058;
    b.cyl(r * 1.1, 0.8, 0, 0.4, 0, shade(col, 0.8), false, 24);
    b.cyl(r * 0.55, h, 0, h / 2, 0, 0x40e0ff, true, 18);
    const bars = 10;
    for (let i = 0; i < bars; i++) {
      const a = (i / bars) * Math.PI * 2;
      b.box(0.3, h, 0.3, Math.cos(a) * r * 0.85, h / 2, Math.sin(a) * r * 0.85, col, -a);
    }
    for (const y of [h * 0.33, h * 0.66]) b.cyl(r * 0.9, 0.25, 0, y, 0, col, false, 24);
    b.cyl(r, 1.0, 0, h + 0.5, 0, shade(col, 0.9), false, 24);
    b.cyl(r * 0.6, 0.5, 0, h + 1.2, 0, 0x2a2c30, false, 18);
  },

  console(b, p) {
    const w = p.w ?? 4, d = p.d ?? 1.6, h = p.h ?? 1.1;
    b.box(w, h, d, 0, h / 2, 0, 0x30353c);
    b.box(w * 0.94, 0.08, d * 0.7, 0, h + 0.05, 0.05, 0x1a1c20);
    // glowing desk panel + tall screen wall behind (the player approaches from +Z)
    b.glowBox(w * 0.78, 0.06, d * 0.5, 0, h + 0.1, 0.05, 0x40e0ff);
    b.box(w * 1.1, 3.2, 0.4, 0, 1.6, -d / 2 - 0.3, 0x3a4048);
    b.glowBox(w * 0.85, 1.4, 0.05, 0, 2.2, -d / 2 - 0.07, 0x30b8e8);
    for (let i = 0; i < 4; i++) b.glowBox(w * 0.7, 0.06, 0.06, 0, 1.7 + i * 0.3, -d / 2 - 0.03, 0xe0ffff);
    for (const sx of [-1, 1]) b.glowBox(0.15, 3.2, 0.15, sx * w * 0.55, 1.6, -d / 2 - 0.1, 0xffb020);
  },

  lamp(b, p) {
    const h = p.h ?? 4.5, col = p.color ?? 0xffd080;
    b.box(0.6, 0.3, 0.6, 0, 0.15, 0, 0x3a3c40);
    b.box(0.18, h, 0.18, 0, h / 2, 0, 0x4a4d52);
    b.box(1.2, 0.15, 0.2, 0.5, h, 0, 0x4a4d52);
    b.box(0.6, 0.15, 0.4, 1.0, h - 0.12, 0, 0x2a2c30);
    b.glowBox(0.5, 0.08, 0.32, 1.0, h - 0.22, 0, col);
  },

  banner(b, p) {
    const h = p.h ?? 5, w = p.w ?? 1.4, col = p.color ?? 0xc8d0dc;
    b.box(0.15, h, 0.15, 0, h / 2, 0, 0x4a4d52);
    b.box(w + 0.2, 0.1, 0.1, w / 2, h - 0.1, 0, 0x4a4d52);
    b.box(w, h * 0.55, 0.05, w / 2, h - 0.15 - h * 0.275, 0, col);
    b.glowBox(w * 0.4, w * 0.4, 0.06, w / 2, h - 0.15 - h * 0.25, 0, 0x40c0ff);
    b.box(w, 0.12, 0.07, w / 2, h - 0.2 - h * 0.5, 0, 0xd0a020);
  },

  gate(b, p) {
    const w = p.w ?? 8, h = p.h ?? 4.5, col = p.color ?? 0x4a4f55;
    for (const sx of [-1, 1]) {
      b.box(1.2, h, 1.4, sx * (w / 2 + 0.6), h / 2, 0, col);
      for (let y = 0.5; y < h - 0.5; y += 1) b.box(1.25, 0.35, 1.45, sx * (w / 2 + 0.6), y, 0, y % 2 < 1 ? 0xd0a020 : 0x1c1c1c);
      b.glowBox(0.4, 0.4, 0.4, sx * (w / 2 + 0.6), h + 0.25, 0, 0xffa030);
    }
    b.box(w + 2.4, 0.6, 0.8, 0, h + 0.1, 0, shade(col, 0.8));
    for (let i = 0; i < 5; i++) b.glowBox(0.3, 0.2, 0.84, -w / 2 + (w * (i + 0.5)) / 5, h - 0.25, 0, 0xffa030);
  },

  grating(b, p) {
    const w = p.w ?? 4, d = p.d ?? 8;
    b.box(w, 0.06, d, 0, 0.03, 0, 0x4a4d52);
    for (let z = -d / 2 + 0.5; z < d / 2; z += 1) b.box(w, 0.08, 0.06, 0, 0.06, z, 0x2a2c30);
    for (const sx of [-1, 1]) {
      b.box(0.08, 0.08, d, sx * (w / 2 - 0.05), 1.0, 0, 0xd0a020);
      for (let z = -d / 2 + 0.2; z <= d / 2; z += 2) b.box(0.08, 1.0, 0.08, sx * (w / 2 - 0.05), 0.5, z, 0x5a5f63);
    }
  },

  // Phase 6.1 (12.2 visual goal): a ruined upper-city propaganda screen. Shows the far-off white
  // skyline and the "refinery sanctum" spire the player is heading for (the 45 deg camera can never
  // see the real far north, so the goal is shown on these screens at region borders). Faces +Z.
  vista(b, p) {
    const w = p.w ?? 7, sh = p.h ?? 3, y0 = 0.7, tilt = 0.42;
    const c = Math.cos(tilt), s = Math.sin(tilt);
    // point on the tilted screen: u across, v up the screen from its bottom edge
    const at = (v: number) => ({ y: y0 + v * c, z: -v * s });
    for (const sx of [-1, 1]) {
      b.box(0.3, y0 + sh * c + 0.2, 0.3, sx * (w / 2 + 0.1), (y0 + sh * c + 0.2) / 2, -sh * s * 0.5, 0x3a3c40);
      b.box(0.8, 0.25, 0.8, sx * (w / 2 + 0.1), 0.12, -sh * s * 0.5, 0x2a2c30);
    }
    const mid = at(sh / 2);
    b.tiltBox(w + 0.3, sh + 0.3, 0.18, 0, mid.y, mid.z - 0.06, 0x2e3238, tilt);
    b.tiltBox(w, sh, 0.05, 0, mid.y, mid.z + 0.04, 0x101418, tilt, true);
    // sky gradient bands + horizon
    for (const [v, col] of [[0.55, 0x1a2a3a], [0.75, 0x22384c], [0.9, 0x2c4660]] as [number, number][]) {
      const q = at(sh * v);
      b.tiltBox(w * 0.96, sh * 0.14, 0.02, 0, q.y, q.z + 0.07, col, tilt, true);
    }
    const hz = at(sh * 0.22);
    b.tiltBox(w * 0.96, 0.05, 0.02, 0, hz.y, hz.z + 0.08, 0x40c0ff, tilt, true);
    // skyline: white / silver towers rising from the horizon (heights = fraction of the screen)
    const towers = [-0.42, -0.34, -0.27, -0.18, 0.17, 0.25, 0.33, 0.41];
    towers.forEach((u, i) => {
      const th = sh * (0.22 + ((i * 37) % 11) / 30);
      const q = at(sh * 0.22 + th / 2);
      b.tiltBox(w * 0.06, th, 0.02, u * w, q.y, q.z + 0.09, i % 2 ? 0xe8eef6 : 0xbfc8d4, tilt, true);
    });
    // the sanctum: nave, two bell towers, tall tapering spire with a warm core light
    const nave = at(sh * 0.22 + sh * 0.12);
    b.tiltBox(w * 0.2, sh * 0.24, 0.02, 0, nave.y, nave.z + 0.1, 0xf4f6fa, tilt, true);
    for (const sx of [-1, 1]) {
      const bt = at(sh * 0.22 + sh * 0.2);
      b.tiltBox(w * 0.035, sh * 0.4, 0.02, sx * w * 0.08, bt.y, bt.z + 0.11, 0xffffff, tilt, true);
    }
    for (let k = 0; k < 6; k++) {
      const v = sh * (0.46 + k * 0.075);
      const q = at(v);
      b.tiltBox(w * (0.06 - k * 0.009), sh * 0.08, 0.02, 0, q.y, q.z + 0.11, 0xffffff, tilt, true);
    }
    const tip = at(sh * 0.93);
    b.tiltBox(w * 0.03, w * 0.03, 0.03, 0, tip.y, tip.z + 0.12, 0xffd890, tilt, true);
    const rose = at(sh * 0.32);
    b.tiltBox(w * 0.04, w * 0.04, 0.03, 0, rose.y, rose.z + 0.12, 0xffc870, tilt, true);
    // broken corner: dead pixels
    const dead = at(sh * 0.12);
    b.tiltBox(w * 0.22, sh * 0.2, 0.03, w * 0.36, dead.y, dead.z + 0.12, 0x0a0c0e, tilt, true);
  },

  // Phase 6.1: distant upper-city skyline with the white refinery sanctum (no collision). Placed
  // beyond the north map edge for a future intro / ending camera shot: the 45 deg gameplay camera
  // sees at most ~17-25 m north of the player, so it never shows up in normal play.
  skyline(b, p) {
    const w = p.w ?? 90;
    const n = 14;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / n + (b.rnd() - 0.5) * 3;
      if (Math.abs(x) < 9) continue; // the sanctum stands in the middle
      const tw = 4 + b.rnd() * 4, th = 18 + b.rnd() * 26, z = (b.rnd() - 0.5) * 16;
      const col = b.rnd() < 0.5 ? 0xe4e8ee : 0xc2c8d0;
      b.box(tw, th, tw, x, th / 2, z, col);
      b.box(tw * 0.6, th * 0.15, tw * 0.6, x, th + th * 0.075, z, shade(col, 0.92));
      for (let y = 4; y < th - 2; y += 4) b.glowBox(tw * 0.8, 0.4, 0.05, x, y, z + tw / 2 + 0.03, 0xbfe8ff);
      b.glowBox(0.5, 0.5, 0.5, x, th * 1.16 + 0.3, z, 0xff3040);
    }
    // sanctum: nave, flying buttresses, twin towers, central spire
    const white = 0xf2f4f8;
    b.box(14, 16, 24, 0, 8, 0, white);
    b.box(10, 4, 22, 0, 18, 0, shade(white, 0.95)); // roof ridge
    for (const sx of [-1, 1]) {
      for (let k = -1; k <= 1; k++) b.box(2, 12, 2, sx * 9, 6, k * 8, shade(white, 0.9));
      b.box(4.5, 34, 4.5, sx * 5, 17, 12, white);
      b.cyl(2.4, 8, sx * 5, 38, 12, shade(white, 0.95), false, 4, 0.2);
    }
    b.cyl(4.5, 30, 0, 31, 0, white, false, 6, 3.2);
    b.cyl(3.2, 26, 0, 59, 0, white, false, 6, 0.3);
    b.glowBox(5, 5, 0.3, 0, 22, 12.1, 0xffd890); // rose window
    for (let y = 6; y < 15; y += 3) b.glowBox(1.2, 2, 0.2, 0, y, 12.1, 0xfff0c8);
    b.glowBox(1.2, 1.2, 1.2, 0, 73, 0, 0xfff4d0);
  },

  statue(b, p) {
    const s = (p.h ?? 6) / 6, col = p.color ?? 0x8a8a80;
    b.box(4 * s, 1.2 * s, 4 * s, 0, 0.6 * s, 0, 0x5a5a55);
    b.box(1.0 * s, 1.8 * s, 1.2 * s, -0.8 * s, 2.1 * s, 0, col); // legs
    b.box(1.0 * s, 1.0 * s, 1.2 * s, 0.8 * s, 1.7 * s, 0.1 * s, col, 0.2); // broken leg
    b.box(2.6 * s, 1.8 * s, 1.6 * s, 0, 3.9 * s, 0, col);
    b.box(1.2 * s, 0.9 * s, 1.1 * s, 0, 5.25 * s, 0, col);
    b.glowBox(0.8 * s, 0.15 * s, 0.05, 0, 5.3 * s, 0.57 * s, 0xff6030);
    b.box(0.7 * s, 2.2 * s, 0.7 * s, -1.75 * s, 3.8 * s, 0, col, 0.3);
    b.box(0.7 * s, 1.2 * s, 0.7 * s, 2.6 * s, 0.35 * s + 1.2 * s, 1.2 * s, shade(col, 0.8), 1.1); // fallen arm
  },
};

/** Buildings: body, roof slab, trim, doors and window strips. Doors on the local +Z face. */
function building(b: PropBuilder, p: PropDef, style: 'factory' | 'warehouse' | 'block') {
  const w = p.w ?? 10, d = p.d ?? 8, h = p.h ?? 6;
  const base = p.color ?? (style === 'block' ? 0x6c7480 : style === 'warehouse' ? 0x5a5448 : 0x4e5358);
  b.box(w, h, d, 0, h / 2, 0, base);
  b.box(w + 0.4, 0.4, d + 0.4, 0, h + 0.2, 0, shade(base, 0.65));
  if (style === 'block') {
    // clean city block: glowing window bands on every side, parapet lights
    const win = 0x9ad8ff;
    for (let y = 1.6; y < h - 0.6; y += 2.2) {
      b.glowBox(w * 0.86, 0.35, 0.05, 0, y, d / 2 + 0.03, win);
      b.glowBox(w * 0.86, 0.35, 0.05, 0, y, -d / 2 - 0.03, win);
      b.glowBox(0.05, 0.35, d * 0.86, w / 2 + 0.03, y, 0, win);
      b.glowBox(0.05, 0.35, d * 0.86, -w / 2 - 0.03, y, 0, win);
    }
    b.box(w * 0.4, h * 0.25, d * 0.4, 0, h + 0.4 + h * 0.125, 0, shade(base, 0.85));
    b.glowBox(0.3, 0.3, 0.3, 0, h + 0.5 + h * 0.25, 0, 0xff3040);
    b.box(2.2, 2.6, 0.1, 0, 1.3, d / 2 + 0.05, 0x2a3038);
    b.glowBox(2.4, 0.1, 0.12, 0, 2.7, d / 2 + 0.06, 0x40c0ff);
    return;
  }
  // industrial: vertical ribs, roller doors with hazard frame, dim window strip, roof vents
  const rib = shade(base, 0.8);
  for (let x = -w / 2 + 1; x < w / 2; x += 2.5) {
    b.box(0.2, h, 0.15, x, h / 2, d / 2 + 0.07, rib);
    b.box(0.2, h, 0.15, x, h / 2, -d / 2 - 0.07, rib);
  }
  for (let z = -d / 2 + 1; z < d / 2; z += 2.5) {
    b.box(0.15, h, 0.2, w / 2 + 0.07, h / 2, z, rib);
    b.box(0.15, h, 0.2, -w / 2 - 0.07, h / 2, z, rib);
  }
  const doors = Math.max(1, Math.floor(w / 12));
  for (let i = 0; i < doors; i++) {
    const x = -w / 2 + (w * (i + 0.5)) / doors;
    b.box(3.4, 3.4, 0.2, x, 1.7, d / 2 + 0.12, 0x2e3034);
    b.box(3.8, 0.25, 0.25, x, 3.5, d / 2 + 0.14, 0xd0a020);
    b.glowBox(0.3, 0.2, 0.2, x + 2.1, 3.3, d / 2 + 0.2, 0xffa030);
  }
  const strip = style === 'factory' ? 0xd8b060 : 0x8aa0a8;
  b.glowBox(w * 0.8, 0.25, 0.05, 0, h - 1.0, -d / 2 - 0.18, shade(strip, 0.6));
  b.glowBox(0.05, 0.25, d * 0.8, w / 2 + 0.18, h - 1.0, 0, shade(strip, 0.6));
  b.glowBox(0.05, 0.25, d * 0.8, -w / 2 - 0.18, h - 1.0, 0, shade(strip, 0.6));
  const vents = Math.max(1, Math.floor((w * d) / 60));
  for (let i = 0; i < vents; i++) {
    const x = (b.rnd() - 0.5) * (w - 2), z = (b.rnd() - 0.5) * (d - 2);
    if (style === 'factory' && i === 0) {
      b.cyl(0.6, 4, x, h + 2, z, 0x5a4a3a); // chimney
      b.cyl(0.7, 0.3, x, h + 3.9, z, 0x3a3030);
    } else b.box(1.4, 0.8, 1.4, x, h + 0.8, z, 0x5a5f63);
  }
}

function belt(b: PropBuilder, p: PropDef, rail: number, leg: number, top: number) {
  const len = p.w ?? 8, wd = p.d ?? 1.4, h = p.h ?? 0.9;
  b.box(len, 0.12, wd, 0, h, 0, top);
  for (let x = -len / 2 + 0.25; x < len / 2; x += 0.5) b.box(0.05, 0.02, wd * 0.96, x, h + 0.07, 0, shade(top, 1.6));
  for (const sz of [-1, 1]) b.box(len, 0.3, 0.12, 0, h - 0.05, sz * (wd / 2 + 0.03), rail);
  for (let x = -len / 2 + 0.6; x < len / 2; x += 2) b.box(0.15, h - 0.1, wd * 0.9, x, (h - 0.1) / 2, 0, leg);
  for (const sx of [-1, 1]) b.hcyl(0.18, wd, sx * (len / 2 - 0.1), h - 0.05, 0, shade(leg, 0.8), Math.PI / 2);
}

function buildBox(b: PropBuilder, p: PropDef) {
  const w = p.w ?? 1, d = p.d ?? 1, h = p.h ?? 1;
  b.box(w, h, d, 0, h / 2, 0, p.color ?? 0x5a5f63);
}
