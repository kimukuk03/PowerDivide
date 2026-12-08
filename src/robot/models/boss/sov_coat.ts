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
const PI = Math.PI;
const ROWS: [number, number, number, number, number][] = [
  [1.02, 0.172, 0.152, 0.7 * PI, 0],      // flared collar top edge (gold)
  [1.0, 0.166, 0.147, 0.7 * PI, 0],       // collar gold band
  [0.875, 0.128, 0.118, 0.75 * PI, 0],    // collar base
  [0.858, 0.24, 0.17, 0.8 * PI, 0],       // mantle
  [0.82, 0.34, 0.21, 0.79 * PI, 0.004],
  [0.748, 0.425, 0.25, 0.74 * PI, 0.01],  // over the shoulder edge
  [0.6, 0.435, 0.262, 0.68 * PI, 0.018],
  [0.4, 0.425, 0.272, 0.65 * PI, 0.026],
  [0.2, 0.425, 0.288, 0.64 * PI, 0.032],
  [-0.02, 0.445, 0.312, 0.63 * PI, 0.04],
  [-0.26, 0.475, 0.345, 0.62 * PI, 0.048],
  [-0.5, 0.51, 0.385, 0.61 * PI, 0.055],
  [-0.72, 0.545, 0.42, 0.605 * PI, 0.06],
  [-0.82, 0.556, 0.432, 0.603 * PI, 0.062], // fine gold line
  [-0.835, 0.558, 0.434, 0.603 * PI, 0.062],
  [-0.85, 0.56, 0.436, 0.603 * PI, 0.062],
  [-0.95, 0.572, 0.448, 0.6 * PI, 0.064],
  [-0.985, 0.577, 0.453, 0.6 * PI, 0.065], // hem gold band
  [-1.0, 0.579, 0.455, 0.6 * PI, 0.065],
];
const GOLD_ROWS = new Set([0, 1, 14, 17, 18]);
const NJ = ROWS.length;
/** Column parameters u in [-1, 1] (edge bands near ±1). */
const COLS: number[] = (() => {
  const c: number[] = [-1, -0.975, -0.955];
  const n = 26;
  for (let i = 1; i < n; i++) c.push(-0.955 + (1.91 * i) / n);
  c.push(0.955, 0.975, 1);
  return c;
})();
const NI = COLS.length;
const GOLD_COL = (i: number) => i <= 1 || i >= NI - 2;
const TOP_Y = 1.02, HEM_Y = -1.0;

const IVORY = new THREE.Color(1, 1, 1);
const GOLD = new THREE.Color(0xe2bc6a).multiplyScalar(1.15);

function coatGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(NI * NJ * 3);
  const col = new Float32Array(NI * NJ * 3);
  const idx: number[] = [];
  for (let j = 0; j < NJ; j++) {
    for (let i = 0; i < NI; i++) {
      const c = GOLD_ROWS.has(j) || (j >= 3 && GOLD_COL(i)) || (j < 3 && GOLD_COL(i)) ? GOLD : IVORY;
      col.set([c.r, c.g, c.b], (j * NI + i) * 3);
    }
  }
  for (let j = 0; j < NJ - 1; j++) {
    for (let i = 0; i < NI - 1; i++) {
      const a = j * NI + i, b = a + 1, c = a + NI, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** Standing coat shape (torso space) with the drive applied, into `pos`. */
function shapeCoat(pos: Float32Array, d: CoatDrive) {
  const t = d.time;
  const r = d.release, fall = ease(d.fall);
  for (let j = 0; j < NJ; j++) {
    const [y0, rx0, rz0, half0, fa] = ROWS[j];
    const low = (TOP_Y - 0.15 - y0) / (TOP_Y - 0.15 - HEM_Y); // 0 at the mantle .. 1 at the hem
    const lowC = Math.max(0, low);
    const top = j <= 5 ? 1 - j / 6 : 0;
    // release: mantle lifts and widens, front opens
    const rx = rx0 + r * (0.1 * (1 - lowC) + 0.04);
    const rz = rz0 + r * (0.06 * (1 - lowC) + 0.03) + 0.05 * d.flare * lowC;
    const half = half0 * (1 - 0.06 * r);
    let y = y0 + r * 0.04 * (1 - lowC);
    for (let i = 0; i < NI; i++) {
      const u = COLS[i];
      const th = u * half;
      // folds grow toward the hem; a slow wave keeps the cloth alive
      const fold = fa * (Math.sin(5 * th + 0.6 + 0.4 * y0) * 0.6 + Math.sin(9.5 * th + 1.7) * 0.3 + Math.sin(17 * th + 0.3) * 0.1) * (1 + 0.6 * d.flare);
      const wave = 0.006 * lowC * Math.sin(t * 1.3 + th * 3 + y0 * 2);
      const rr = 1 + d.flare * 0.22 * lowC * lowC;
      let x = (rx * rr + fold + wave) * Math.sin(th);
      let z = -0.02 - (rz * rr + fold + wave) * Math.cos(th);
      // lag (velocity / acceleration): the lower cloth trails behind
      const lag = lowC * lowC;
      x += d.lagX * lag;
      z += d.lagZ * lag;
      let yy = y + Math.abs(d.lagZ) * 0.2 * lag * lag;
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
  const geo = coatGeometry();
  const m = coatMats();
  const outer = new THREE.Mesh(geo, m.outer);
  const lining = new THREE.Mesh(geo, m.lining);
  for (const o of [outer, lining]) { o.frustumCulled = false; o.receiveShadow = true; }
  outer.castShadow = true;
  group.add(outer, lining);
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
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const update = () => {
    shapeCoat(pos.array as Float32Array, drive);
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    clasp.visible = drive.clasp && drive.fall <= 0.01;
  };
  update();
  geo.computeBoundingSphere();
  return { group, drive, update, clasp };
}

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * The shed coat lying on the floor (world prop). Origin = the coat's centre on the floor, collar end
 * toward +Z (place it behind her with her yaw: it then points back at her). ~1.3 m x 1.2 m.
 */
export function buildFloorCoat(_look: RobotLook): THREE.Object3D {
  const geo = coatGeometry();
  const pos = geo.attributes.position.array as Float32Array;
  const d = newCoatDrive();
  shapeCoat(pos, d);
  // lay it down: body height -> length on the floor, opened out, folds as small ridges
  let zMin = Infinity, zMax = -Infinity;
  for (let j = 0; j < NJ; j++) {
    const y0 = ROWS[j][0];
    for (let i = 0; i < NI; i++) {
      const k = (j * NI + i) * 3;
      const th = COLS[i] * ROWS[j][3];
      const x = pos[k], z = pos[k + 2];
      const along = (y0 - TOP_Y) * 0.6 + z * 0.28;
      const ruff = 0.018 + 0.035 * Math.max(0, Math.sin(6 * th + 2.5 * y0)) + 0.06 * gauss(y0 - 0.8, 0.12) + 0.025 * gauss(Math.abs(COLS[i]) - 0.9, 0.12);
      // front panels flop partly over
      const flop = Math.abs(COLS[i]) > 0.7 ? 0.82 : 1;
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
