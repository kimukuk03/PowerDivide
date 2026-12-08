import * as THREE from 'three';
import type { RobotLook } from '../../contract';
import { ease, gauss } from './sov_kit';

/**
 * Sovereign ceremonial coat (Agent B): a long sleeveless mantle-coat with a standing collar, worn
 * over the shoulders, open at the front, falling to the calves, gold-edged, fastened at the
 * collarbone by a gold clasp and chain.
 *
 * One deformable grid (≈ 33 x 19 vertices) shared by two meshes: ivory outer (FrontSide) and a
 * champagne lining (BackSide); gold bands are vertex colours. 3 draw calls incl. the clasp.
 * The grid is re-shaped every frame while visible (cheap): idle sway / walking lag / turn flare,
 * and the shed: `release` (mantle lifts off the shoulders, front opens) and `fall` (the coat slides
 * back off her and collapses onto the floor behind her).
 * Space: torso space (origin = waist, +Z forward). `floorY` = floor height in that space.
 */
export interface CoatDrive {
  /** Lag offsets (m at the hem) from the body's velocity / acceleration, torso space. */
  lagX: number;
  lagZ: number;
  /** Turn flare 0..1 (hem swings out). */
  flare: number;
  /** 0..1 the mantle lifts off the shoulders (shed strike start). */
  release: number;
  /** 0..1 slides back and collapses to the floor. */
  fall: number;
  floorY: number;
  time: number;
  /** Clasp still closed. */
  clasp: boolean;
}

export const newCoatDrive = (): CoatDrive => ({ lagX: 0, lagZ: 0, flare: 0, release: 0, fall: 0, floorY: -1.38, time: 0, clasp: true });

// rows: [y, rx, rz, halfOpen (rad from the back), fold amplitude]
type Row = [number, number, number, number, number];
const PI = Math.PI;
const TOP_Y = 1.02, HEM_Y = -1.0;
const IVORY = new THREE.Color(1, 1, 1);
const GOLD = new THREE.Color(0xe2bc6a).multiplyScalar(1.15);

/**
 * One cloth layer: a grid of rows x columns (u in [-1, 1], ±1 = front edges). Slits are column
 * pairs whose quads are skipped below `slitFrom` (row index), so the tails part into panels that
 * spread and sway on their own. Gold = vertex colour (edge columns, gold rows, slit edges).
 */
interface Layer {
  rows: Row[];
  cols: number[];
  goldRows: Set<number>;
  /** Slit centres (u) and the first row index where they open. */
  slits: number[];
  slitFrom: number;
  /** Extra shaping per vertex (scallops, cutaway): returns dy. */
  dy?: (u: number, j: number, lowC: number) => number;
  /** Cutaway front: how much the half-open angle shrinks toward the hem (fraction of PI). */
  cut?: number;
}

const SLIT_W = 0.016;
function makeCols(n: number, slits: number[]): number[] {
  const c: number[] = [-1, -0.975, -0.955, 0.955, 0.975, 1];
  for (let i = 1; i < n; i++) c.push(-0.955 + (1.91 * i) / n);
  for (const s of slits) c.push(s - SLIT_W, s + SLIT_W, s - SLIT_W - 0.022, s + SLIT_W + 0.022);
  const out = [...new Set(c.map((x) => Math.round(x * 1e4) / 1e4))].sort((x, y) => x - y);
  // drop columns that fall inside a slit gap
  return out.filter((x) => !slits.some((s) => Math.abs(x - s) < SLIT_W - 1e-4));
}

// main coat: standing collar, squared mantle, long body with a cutaway front and slit tails
const MAIN: Layer = (() => {
  const rows: Row[] = [
    [1.04, 0.176, 0.155, 0.7 * PI, 0],      // flared collar top edge (gold)
    [1.02, 0.17, 0.15, 0.7 * PI, 0],        // collar gold band
    [0.875, 0.128, 0.118, 0.75 * PI, 0],    // collar base
    [0.858, 0.24, 0.17, 0.8 * PI, 0],       // mantle
    [0.82, 0.335, 0.208, 0.79 * PI, 0.003],
    [0.75, 0.415, 0.248, 0.74 * PI, 0.008],  // squared over the shoulder edge
    [0.6, 0.428, 0.262, 0.68 * PI, 0.016],
    [0.4, 0.43, 0.274, 0.65 * PI, 0.024],
    [0.2, 0.425, 0.29, 0.64 * PI, 0.03],
    [-0.02, 0.445, 0.314, 0.63 * PI, 0.038],
    [-0.26, 0.475, 0.347, 0.62 * PI, 0.046],
    [-0.5, 0.51, 0.387, 0.61 * PI, 0.052],
    [-0.72, 0.545, 0.422, 0.605 * PI, 0.058],
    [-0.82, 0.556, 0.434, 0.603 * PI, 0.06], // fine gold line
    [-0.835, 0.558, 0.436, 0.603 * PI, 0.06],
    [-0.85, 0.56, 0.438, 0.603 * PI, 0.06],
    [-0.95, 0.572, 0.45, 0.6 * PI, 0.062],
    [-0.985, 0.577, 0.455, 0.6 * PI, 0.063], // hem gold band
    [-1.0, 0.579, 0.457, 0.6 * PI, 0.063],
  ];
  const slits = [0, -0.5, 0.5];
  return {
    rows, cols: makeCols(26, slits), goldRows: new Set([0, 1, 14, 17, 18]), slits, slitFrom: 9, cut: 0.13,
    // longer at the back, front corners curve up into the cutaway
    dy: (u, _j, lowC) => (0.2 * Math.abs(u) ** 4 - 0.07 * (1 - Math.abs(u)) ** 2) * lowC * lowC,
  };
})();

// capelet: a short layered mantle over the shoulders with a scalloped, gold-edged hem
const CAPE: Layer = (() => {
  const rows: Row[] = [
    [0.872, 0.248, 0.18, 0.77 * PI, 0],
    [0.832, 0.348, 0.222, 0.76 * PI, 0.002],
    [0.762, 0.434, 0.264, 0.72 * PI, 0.005],
    [0.68, 0.448, 0.28, 0.69 * PI, 0.008],
    [0.6, 0.452, 0.287, 0.67 * PI, 0.01],
    [0.585, 0.453, 0.288, 0.67 * PI, 0.01],  // gold hem
    [0.57, 0.454, 0.289, 0.67 * PI, 0.01],
  ];
  return {
    rows, cols: makeCols(30, []), goldRows: new Set([5, 6]), slits: [], slitFrom: 99,
    // scalloped hem: three lobes per side, deepest at the back
    dy: (u, j) => (j >= 4 ? -(0.045 + 0.025 * (1 - Math.abs(u))) * Math.abs(Math.sin(u * PI * 3)) * ((j - 3) / 3) : 0),
  };
})();

function layerGeometry(L: Layer): THREE.BufferGeometry {
  const NI = L.cols.length, NJ = L.rows.length;
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(NI * NJ * 3);
  const col = new Float32Array(NI * NJ * 3);
  const idx: number[] = [];
  const nearSlit = (u: number) => L.slits.some((s) => Math.abs(Math.abs(u - s) - SLIT_W) < 1e-3);
  for (let j = 0; j < NJ; j++) {
    for (let i = 0; i < NI; i++) {
      const u = L.cols[i];
      const edge = i <= 1 || i >= NI - 2;
      const c = L.goldRows.has(j) || edge || (j >= L.slitFrom && nearSlit(u)) ? GOLD : IVORY;
      col.set([c.r, c.g, c.b], (j * NI + i) * 3);
    }
  }
  for (let j = 0; j < NJ - 1; j++) {
    for (let i = 0; i < NI - 1; i++) {
      // skip the quads spanning a slit (below the slit start)
      if (j >= L.slitFrom && L.slits.some((s) => L.cols[i] < s && L.cols[i + 1] > s)) continue;
      const a = j * NI + i, b = a + 1, c = a + NI, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Standing layer shape (torso space) with the drive applied, into `pos`. */
function shapeLayer(L: Layer, pos: Float32Array, d: CoatDrive) {
  const t = d.time;
  const r = d.release, fall = ease(d.fall);
  const NI = L.cols.length;
  const slitRowY = L.slitFrom < L.rows.length ? L.rows[L.slitFrom][0] : -9;
  for (let j = 0; j < L.rows.length; j++) {
    const [y0, rx0, rz0, half0, fa] = L.rows[j];
    const low = (TOP_Y - 0.15 - y0) / (TOP_Y - 0.15 - HEM_Y); // 0 at the mantle .. 1 at the hem
    const lowC = Math.max(0, low);
    const top = y0 > 0.74 ? Math.min(1, (y0 - 0.74) / 0.13) : 0;
    // release: mantle lifts and widens, front opens
    const rx = rx0 + r * (0.1 * (1 - lowC) + 0.04);
    const rz = rz0 + r * (0.06 * (1 - lowC) + 0.03) + 0.05 * d.flare * lowC;
    const cutK = L.cut ? L.cut * PI * Math.max(0, Math.min(1, (lowC - 0.45) / 0.55)) ** 1.5 : 0;
    const half = (half0 - cutK) * (1 - 0.06 * r);
    const y = y0 + r * 0.04 * (1 - lowC);
    // squared shoulders (structured mantle)
    const sq = Math.exp(-((y0 - 0.77) ** 2) / (0.07 * 0.07));
    // slit tails: how far below the slit start (0..1)
    const tail = y0 < slitRowY ? Math.min(1, (slitRowY - y0) / (slitRowY - HEM_Y)) : 0;
    for (let i = 0; i < NI; i++) {
      const u = L.cols[i];
      let th = u * half;
      // panels part a little at the slits (more when the coat flares)
      let panel = 0;
      for (const s of L.slits) {
        const du = u - s;
        th += Math.sign(du) * (0.03 + 0.05 * d.flare) * tail * Math.exp(-(du * du) / 0.09);
        if (u > s) panel++;
      }
      // folds grow toward the hem; a slow wave keeps the cloth alive (each tail panel on its own phase)
      const fold = fa * (Math.sin(5 * th + 0.6 + 0.4 * y0) * 0.6 + Math.sin(9.5 * th + 1.7) * 0.3 + Math.sin(17 * th + 0.3) * 0.1) * (1 + 0.6 * d.flare);
      const wave = 0.006 * lowC * Math.sin(t * 1.3 + th * 3 + y0 * 2) + 0.008 * tail * Math.sin(t * 1.7 + panel * 1.9 + y0 * 1.5);
      const rr = 1 + d.flare * (0.22 + 0.06 * Math.sin(panel * 2.3)) * lowC * lowC;
      const sn = Math.sin(th), cs = Math.cos(th);
      const sqx = sq > 0.01 ? Math.sign(sn) * Math.abs(sn) ** (1 - 0.18 * sq) : sn;
      let x = (rx * rr + fold + wave) * sqx;
      let z = -0.02 - (rz * rr + fold + wave) * cs;
      // lag (velocity / acceleration): the lower cloth trails behind
      const lag = lowC * lowC;
      x += d.lagX * lag;
      z += d.lagZ * lag;
      let yy = y + Math.abs(d.lagZ) * 0.2 * lag * lag + (L.dy ? L.dy(u, j, lowC) : 0) * (1 - 0.5 * r);
      if (fall > 0) {
        // slides back off the shoulders, collapses onto the floor behind her
        const h = yy - d.floorY;
        const fk = Math.min(1, fall * (1.25 - 0.35 * lowC));
        const fe = fk * fk * (3 - 2 * fk);
        z -= fe * (0.38 + 0.42 * (1 - lowC) + 0.18 * top);
        yy = d.floorY + h * (1 - fe) * (1 - 0.15 * fe);
        x *= 1 + 0.18 * fe * (1 - lowC);
        // crumple
        const cr = fe * (0.05 + 0.05 * (1 - lowC));
        x += cr * Math.sin(11 * th + 4 * y0);
        z += cr * Math.cos(9 * th + 5 * y0);
        yy = Math.max(d.floorY + 0.012 + 0.04 * fe * Math.max(0, Math.sin(6 * th + 3 * y0)), yy);
      }
      const k = (j * NI + i) * 3;
      pos[k] = x; pos[k + 1] = yy; pos[k + 2] = z;
    }
  }
}

export interface Coat {
  group: THREE.Group;
  drive: CoatDrive;
  /** Re-shapes the cloth from `drive` (call while visible). */
  update(): void;
  /** Clasp (gold) node. */
  clasp: THREE.Object3D;
}

function coatMats() {
  const outer = new THREE.MeshStandardMaterial({ color: 0xf3f0ea, roughness: 0.58, metalness: 0.02, vertexColors: true, side: THREE.FrontSide });
  const lining = new THREE.MeshStandardMaterial({ color: 0xd9cbad, roughness: 0.42, metalness: 0.12, vertexColors: true, side: THREE.BackSide });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe6c274, roughness: 0.24, metalness: 0.78, emissive: 0x4a3410, emissiveIntensity: 0.5 });
  return { outer, lining, gold };
}

/** Builds the worn coat (fx.coat). */
export function buildCoat(_look: RobotLook): Coat {
  const group = new THREE.Group();
  group.name = 'coat';
  const m = coatMats();
  const layers = [MAIN, CAPE].map((L) => {
    const geo = layerGeometry(L);
    const outer = new THREE.Mesh(geo, m.outer);
    const lining = new THREE.Mesh(geo, m.lining);
    for (const o of [outer, lining]) { o.frustumCulled = false; o.receiveShadow = true; }
    outer.castShadow = true;
    group.add(outer, lining);
    return { L, geo };
  });
  // clasp: two rosettes on the front edges + a sagging chain
  const clasp = new THREE.Group();
  clasp.name = 'clasp';
  const ros = new THREE.SphereGeometry(1, 12, 8);
  const ra = new THREE.Mesh(ros, m.gold), rb = new THREE.Mesh(ros, m.gold);
  for (const [o, sx] of [[ra, 1], [rb, -1]] as const) {
    o.scale.set(0.028, 0.028, 0.012);
    o.position.set(sx * 0.14, 0.845, 0.135);
    o.rotation.y = sx * 0.5;
  }
  const chain = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(0.14, 0.842, 0.14), V3(0.07, 0.8, 0.165), V3(0, 0.788, 0.172), V3(-0.07, 0.8, 0.165), V3(-0.14, 0.842, 0.14)]), 12, 0.0055, 5), m.gold);
  clasp.add(ra, rb, chain);
  group.add(clasp);
  const drive = newCoatDrive();
  const update = () => {
    for (const { L, geo } of layers) {
      const pos = geo.attributes.position as THREE.BufferAttribute;
      shapeLayer(L, pos.array as Float32Array, drive);
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
    clasp.visible = drive.clasp && drive.fall <= 0.01;
  };
  update();
  for (const { geo } of layers) geo.computeBoundingSphere();
  return { group, drive, update, clasp };
}

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * The shed coat lying on the floor (world prop). Origin = the coat's centre on the floor, collar end
 * toward +Z (place it behind her with her yaw: it then points back at her). ~1.3 m x 1.2 m.
 */
export function buildFloorCoat(_look: RobotLook): THREE.Object3D {
  const L = MAIN;
  const NI = L.cols.length, NJ = L.rows.length;
  const geo = layerGeometry(L);
  const pos = geo.attributes.position.array as Float32Array;
  const d = newCoatDrive();
  shapeLayer(L, pos, d);
  // lay it down: body height -> length on the floor, opened out, folds as small ridges
  let zMin = Infinity, zMax = -Infinity;
  for (let j = 0; j < NJ; j++) {
    const y0 = L.rows[j][0];
    for (let i = 0; i < NI; i++) {
      const k = (j * NI + i) * 3;
      const th = L.cols[i] * L.rows[j][3];
      const x = pos[k], z = pos[k + 2];
      const along = (y0 - TOP_Y) * 0.6 + z * 0.28;
      const ruff = 0.018 + 0.035 * Math.max(0, Math.sin(6 * th + 2.5 * y0)) + 0.06 * gauss(y0 - 0.8, 0.12) + 0.025 * gauss(Math.abs(L.cols[i]) - 0.9, 0.12);
      // front panels flop partly over
      const flop = Math.abs(L.cols[i]) > 0.7 ? 0.82 : 1;
      pos[k] = x * 1.12 * flop + 0.04 * Math.sin(3 * y0 + th);
      pos[k + 1] = ruff;
      pos[k + 2] = along;
      zMin = Math.min(zMin, along); zMax = Math.max(zMax, along);
    }
  }
  const zc = (zMin + zMax) / 2;
  for (let k = 0; k < pos.length; k += 3) pos[k + 2] -= zc;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  const m = coatMats();
  // lying flat: show both sides (the lining shows where the front panels flop over)
  m.outer.side = THREE.DoubleSide;
  const g = new THREE.Group();
  g.name = 'droppedCoat';
  const mesh = new THREE.Mesh(geo, m.outer);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  g.add(mesh); // collar end = max z (+Z)
  m.lining.dispose();
  // the clasp lies open next to the collar
  const ros = new THREE.SphereGeometry(1, 10, 6);
  for (const sx of [1, -1]) {
    const o = new THREE.Mesh(ros, m.gold);
    o.scale.set(0.028, 0.012, 0.028);
    o.position.set(sx * 0.2, 0.03, zMax - zc - 0.04);
    g.add(o);
  }
  return g;
}
