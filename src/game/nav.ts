import * as THREE from 'three';
import type { Terrain, TerrainBox } from './terrain';

/**
 * Phase 5: lightweight grid navigation for NPCs (not a general navmesh).
 *
 * - 1 m cells over the level bounds; terrain boxes are rasterised with a clearance margin.
 * - Two grids by chassis: 'walk' (biped / wheeled / thruster: blocked by walls, low walls, scrap
 *   heaps and gaps) and 'track' (tracked: rolls over low walls & scrap, blocked by walls & gaps).
 * - Rebuilt lazily when the terrain changes (a scrap heap broke).
 * - A* with an 8-neighbourhood, a node budget, and string-pulling (line-of-sight smoothing).
 * - Callers only ask for a path when the straight line is blocked, and at most a few paths are
 *   computed per simulation step (budget), so it never runs every frame for every NPC.
 */
export type NavKind = 'walk' | 'track';

const CELL = 1;
const CLEARANCE = 0.6;
const MAX_NODES = 4000;
/** Paths per fixed step across all NPCs. */
const STEP_BUDGET = 3;

export class Nav {
  private minX: number;
  private minZ: number;
  readonly cols: number;
  readonly rows: number;
  private grids: Partial<Record<NavKind, Uint8Array>> = {};
  private builtFor = -1;
  private budget = STEP_BUDGET;
  // A* scratch
  private g: Float32Array;
  private f: Float32Array;
  private parent: Int32Array;
  private stamp: Uint32Array;
  private closed: Uint32Array;
  private gen = 1;
  /** Stats for tests: paths computed. */
  pathsComputed = 0;

  constructor(private terrain: Terrain, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / CELL);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / CELL);
    const n = this.cols * this.rows;
    this.g = new Float32Array(n);
    this.f = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.closed = new Uint32Array(n);
  }

  /** Call once per fixed step (resets the per-step path budget). */
  beginStep() {
    this.budget = STEP_BUDGET;
  }

  get canPlan() { return this.budget > 0; }

  private grid(kind: NavKind): Uint8Array {
    const rev = this.terrain.boxes.length;
    if (rev !== this.builtFor) {
      this.grids = {};
      this.builtFor = rev;
    }
    let gr = this.grids[kind];
    if (!gr) {
      gr = new Uint8Array(this.cols * this.rows);
      for (const b of this.terrain.boxes as TerrainBox[]) {
        if (kind === 'track' && (b.kind === 'low' || b.kind === 'debris')) continue;
        const pad = b.kind === 'gap' ? 0.2 : CLEARANCE;
        const c0 = Math.max(0, Math.floor((b.minX - pad - this.minX) / CELL));
        const c1 = Math.min(this.cols - 1, Math.floor((b.maxX + pad - this.minX) / CELL));
        const r0 = Math.max(0, Math.floor((b.minZ - pad - this.minZ) / CELL));
        const r1 = Math.min(this.rows - 1, Math.floor((b.maxZ + pad - this.minZ) / CELL));
        for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) gr[r * this.cols + c] = 1;
      }
      this.grids[kind] = gr;
    }
    return gr;
  }

  private cellOf(x: number, z: number): number {
    const c = Math.floor((x - this.minX) / CELL), r = Math.floor((z - this.minZ) / CELL);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return -1;
    return r * this.cols + c;
  }

  blocked(kind: NavKind, x: number, z: number): boolean {
    const i = this.cellOf(x, z);
    return i < 0 || this.grid(kind)[i] === 1;
  }

  /** True if the straight segment is free of blocking cells (sampled every half cell). */
  clearLine(kind: NavKind, ax: number, az: number, bx: number, bz: number): boolean {
    const gr = this.grid(kind);
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(len / (CELL * 0.5)));
    for (let k = 1; k <= n; k++) {
      const i = this.cellOf(ax + (dx * k) / n, az + (dz * k) / n);
      if (i < 0 || gr[i] === 1) return false;
    }
    return true;
  }

  /** Nearest free cell index around (x, z) within `rad` cells, or -1. */
  private nearestFree(gr: Uint8Array, x: number, z: number, rad: number): number {
    const c0 = Math.floor((x - this.minX) / CELL), r0 = Math.floor((z - this.minZ) / CELL);
    for (let d = 0; d <= rad; d++) {
      for (let r = r0 - d; r <= r0 + d; r++) for (let c = c0 - d; c <= c0 + d; c++) {
        if (Math.max(Math.abs(r - r0), Math.abs(c - c0)) !== d) continue;
        if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) continue;
        const i = r * this.cols + c;
        if (gr[i] === 0) return i;
      }
    }
    return -1;
  }

  private centre(i: number, out: THREE.Vector3) {
    return out.set(this.minX + ((i % this.cols) + 0.5) * CELL, 0, this.minZ + (Math.floor(i / this.cols) + 0.5) * CELL);
  }

  /**
   * A* from `from` to `to`. Returns smoothed waypoints (excluding the start), or null when there
   * is no path within the node budget or the per-step budget is used up.
   */
  findPath(kind: NavKind, from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] | null {
    if (this.budget <= 0) return null;
    this.budget--;
    this.pathsComputed++;
    const gr = this.grid(kind);
    const s = this.nearestFree(gr, from.x, from.z, 2);
    const t = this.nearestFree(gr, to.x, to.z, 4);
    if (s < 0 || t < 0) return null;
    const gen = ++this.gen;
    const cols = this.cols;
    const tc = t % cols, tr = Math.floor(t / cols);
    const h = (i: number) => {
      const dx = Math.abs((i % cols) - tc), dz = Math.abs(Math.floor(i / cols) - tr);
      return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };
    // binary heap of indices ordered by f
    const heap: number[] = [s];
    this.stamp[s] = gen; this.g[s] = 0; this.f[s] = h(s); this.parent[s] = -1;
    const f = this.f;
    const push = (i: number) => {
      heap.push(i);
      let k = heap.length - 1;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (f[heap[p]] <= f[heap[k]]) break;
        [heap[p], heap[k]] = [heap[k], heap[p]];
        k = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let k = 0;
        for (;;) {
          const l = 2 * k + 1, r = l + 1;
          let m = k;
          if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
          if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
          if (m === k) break;
          [heap[m], heap[k]] = [heap[k], heap[m]];
          k = m;
        }
      }
      return top;
    };
    let expanded = 0;
    let found = false;
    while (heap.length) {
      const cur = pop();
      if (this.closed[cur] === gen) continue;
      this.closed[cur] = gen;
      if (cur === t) { found = true; break; }
      if (++expanded > MAX_NODES) break;
      const cc = cur % cols, cr = Math.floor(cur / cols);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nc = cc + dx, nr = cr + dz;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= this.rows) continue;
        const ni = nr * cols + nc;
        if (gr[ni] === 1 || this.closed[ni] === gen) continue;
        // no corner cutting
        if (dx && dz && (gr[cr * cols + nc] === 1 || gr[nr * cols + cc] === 1)) continue;
        const ng = this.g[cur] + (dx && dz ? Math.SQRT2 : 1);
        if (this.stamp[ni] !== gen || ng < this.g[ni]) {
          this.stamp[ni] = gen;
          this.g[ni] = ng;
          this.f[ni] = ng + h(ni);
          this.parent[ni] = cur;
          push(ni);
        }
      }
    }
    if (!found) return null;
    // walk back, then string-pull
    const cells: number[] = [];
    for (let i = t; i !== -1; i = this.parent[i]) cells.push(i);
    cells.reverse();
    const pts = cells.map((i) => this.centre(i, new THREE.Vector3()));
    pts[pts.length - 1].set(to.x, 0, to.z);
    const out: THREE.Vector3[] = [];
    let anchor = new THREE.Vector3(from.x, 0, from.z);
    let k = 0;
    while (k < pts.length - 1) {
      let j = pts.length - 1;
      while (j > k + 1 && !this.clearLine(kind, anchor.x, anchor.z, pts[j].x, pts[j].z)) j--;
      out.push(pts[j]);
      anchor = pts[j];
      k = j;
    }
    if (!out.length) out.push(pts[pts.length - 1]);
    return out;
  }
}
