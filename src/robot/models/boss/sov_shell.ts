import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Phase 9 (Group B) thick parametric armour panels for the sovereign / royal guard.
 *
 * shell(f, nu, nv, th): a closed solid panel from a parametric surface p = f(u, v) (u, v in 0..1):
 * outer face, inner face offset by `th` along -normal, and the four edge walls. Real thickness gives
 * readable panel edges and seams (the dark inner frame shows through the gaps between panels), which
 * a single-sided lathe cannot. Normal = dP/du x dP/dv (winding agrees with it, so any orientation
 * renders correctly; it only decides on which side the thickness grows).
 *
 * Helpers build the common surfaces: lathe bands with a radius function r(phi, y) (phi 0 = +Z front,
 * +PI/2 = +X = robot's left, curved top / bottom edges allowed) and ellipsoid patches (pauldron lames,
 * helmet shells). All coordinates are absolute (Bucket.add at 0).
 */
export type SurfFn = (u: number, v: number, out: THREE.Vector3) => void;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

function grid(pos: number[], idx: number[], P: THREE.Vector3[][], flip: boolean) {
  const nu = P.length - 1, nv = P[0].length - 1;
  const base = pos.length / 3;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pos.push(P[i][j].x, P[i][j].y, P[i][j].z);
  const id = (i: number, j: number) => base + i * (nv + 1) + j;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const a = id(i, j), b = id(i + 1, j), c = id(i, j + 1), d = id(i + 1, j + 1);
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
}

function geo(pos: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Edge wall between two point rows (outer o, inner q); `out` = direction the wall should face. */
function wall(o: THREE.Vector3[], q: THREE.Vector3[], out: THREE.Vector3) {
  const pos: number[] = [], idx: number[] = [];
  const n = o.length;
  for (let i = 0; i < n; i++) pos.push(o[i].x, o[i].y, o[i].z, q[i].x, q[i].y, q[i].z);
  // decide the winding from the first non-degenerate quad
  let flip = false;
  for (let i = 0; i < n - 1; i++) {
    _a.subVectors(o[i + 1], o[i]);
    _b.subVectors(q[i], o[i]);
    _c.crossVectors(_a, _b);
    if (_c.lengthSq() > 1e-14) { flip = _c.dot(out) < 0; break; }
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2, b = i * 2 + 2, c = i * 2 + 1, d = i * 2 + 3;
    if (flip) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  return geo(pos, idx);
}

/**
 * Closed thick panel. `th` > 0 grows inward (against the dP/du x dP/dv normal). `bevel` rounds the
 * outer face toward the edges (0..1 of th) so the edges catch light like machined plates.
 */
export function shell(f: SurfFn, nu: number, nv: number, th: number, bevel = 0.35): THREE.BufferGeometry {
  const P: THREE.Vector3[][] = [], Q: THREE.Vector3[][] = [];
  const e = 1e-3;
  const pu = new THREE.Vector3(), mu = new THREE.Vector3(), pv = new THREE.Vector3(), mv = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= nu; i++) {
    P.push([]); Q.push([]);
    const u = i / nu;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      const p = new THREE.Vector3();
      f(u, v, p);
      f(Math.min(1, u + e), v, pu); f(Math.max(0, u - e), v, mu);
      f(u, Math.min(1, v + e), pv); f(u, Math.max(0, v - e), mv);
      n.crossVectors(pu.sub(mu), pv.sub(mv));
      if (n.lengthSq() < 1e-16) n.set(0, 0, 1);
      n.normalize();
      // bevel: pull the outer surface in near the edges
      const edge = Math.min(i, nu - i, j, nv - j);
      const bv = edge === 0 ? bevel : edge === 1 ? bevel * 0.25 : 0;
      const outer = p.clone().addScaledVector(n, -th * bv);
      P[i].push(outer);
      Q[i].push(p.clone().addScaledVector(n, -th));
    }
  }
  const pos: number[] = [], idx: number[] = [];
  grid(pos, idx, P, false);
  const outerG = geo(pos, idx);
  const pos2: number[] = [], idx2: number[] = [];
  grid(pos2, idx2, Q, true);
  const innerG = geo(pos2, idx2);
  const walls: THREE.BufferGeometry[] = [];
  const col = (A: THREE.Vector3[][], i: number) => A[i];
  const row = (A: THREE.Vector3[][], j: number) => A.map((c) => c[j]);
  // outward directions of the edges: away from the panel centre
  const mid = P[nu >> 1][nv >> 1];
  const outDir = (pts: THREE.Vector3[]) => {
    _d.set(0, 0, 0);
    for (const p of pts) _d.add(p);
    return _d.multiplyScalar(1 / pts.length).sub(mid).clone();
  };
  for (const [o, q] of [[col(P, 0), col(Q, 0)], [col(P, nu), col(Q, nu)], [row(P, 0), row(Q, 0)], [row(P, nv), row(Q, nv)]] as const) {
    walls.push(wall(o, q, outDir(o)));
  }
  const all = [outerG, innerG, ...walls].map((g) => g.toNonIndexed());
  const merged = mergeGeometries(all, false)!;
  for (const g of all) g.dispose();
  outerG.dispose(); innerG.dispose(); for (const w of walls) w.dispose();
  return merged;
}

/** Linear interpolation table lookup: tab = [[x, y], ...] sorted by x. */
export function tab(t: [number, number][], x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 0; i < t.length - 1; i++) {
    const [x0, y0] = t[i], [x1, y1] = t[i + 1];
    if (x <= x1) {
      const k = (x - x0) / (x1 - x0 || 1);
      const s = k * k * (3 - 2 * k); // smooth between keys
      return y0 + (y1 - y0) * (0.35 * k + 0.65 * s);
    }
  }
  return t[t.length - 1][1];
}

type Num = number | ((phi: number) => number);
const val = (n: Num, phi: number) => (typeof n === 'number' ? n : n(phi));

/**
 * Lathe band: phi in [phi0, phi1] (0 = +Z, +PI/2 = +X), y between y0(phi) and y1(phi) (curved
 * edges), radius r(phi, y), depth squash zs, extra forward offset dz(phi, y).
 */
export function band(r: (phi: number, y: number) => number, phi0: number, phi1: number, y0: Num, y1: Num, opts: {
  zs?: number; th?: number; nu?: number; nv?: number; dz?: (phi: number, y: number) => number; bevel?: number;
} = {}) {
  const zs = opts.zs ?? 1, th = opts.th ?? 0.012;
  const nu = opts.nu ?? Math.max(3, Math.round(Math.abs(phi1 - phi0) * 9));
  const nv = opts.nv ?? 6;
  return shell((u, v, out) => {
    const phi = phi0 + (phi1 - phi0) * u;
    const y = val(y0, phi) + (val(y1, phi) - val(y0, phi)) * v;
    const R = r(phi, y);
    out.set(Math.sin(phi) * R, y, Math.cos(phi) * R * zs + (opts.dz ? opts.dz(phi, y) : 0));
  }, nu, nv, th, opts.bevel);
}

/**
 * Ellipsoid patch: centre c, radii (rx, ry, rz), polar angle th in [t0, t1] (0 = +Y top), azimuth
 * az in [a0, a1] (0 = +X side, + toward +Z front). Mirror with sx = -1 (azimuth 0 = -X).
 */
export function patch(c: THREE.Vector3, rx: number, ry: number, rz: number, t0: number, t1: number, a0: number, a1: number, opts: {
  sx?: number; th?: number; nu?: number; nv?: number; bevel?: number; shape?: (t: number, a: number) => number;
} = {}) {
  const sx = opts.sx ?? 1;
  return shell((u, v, out) => {
    const a = a0 + (a1 - a0) * u, t = t0 + (t1 - t0) * v;
    const k = opts.shape ? opts.shape(t, a) : 1;
    out.set(c.x + sx * Math.sin(t) * Math.cos(a) * rx * k, c.y + Math.cos(t) * ry * k, c.z + Math.sin(t) * Math.sin(a) * rz * k);
  }, opts.nu ?? 12, opts.nv ?? 6, opts.th ?? 0.01, opts.bevel);
}

/** Splits [a, b] into n ranges separated by `gap`. */
export function splits(a: number, b: number, n: number, gap: number): [number, number][] {
  const w = (b - a - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => [a + i * (w + gap), a + i * (w + gap) + w] as [number, number]);
}

export const gaussK = (x: number, s: number) => Math.exp(-(x * x) / (s * s));
