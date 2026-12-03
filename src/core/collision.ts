// Minimal XZ-plane collision: circles (robots) vs axis-aligned boxes (terrain).
// A full physics engine (Rapier) is still not needed.
//
// Terrain kinds:
//   solid  - walls, buildings, map border. Blocks everyone and every projectile below its height.
//   low    - low barrier (< ~1 m). Blocks walkers/wheels; tracked climbs over; thruster hops over.
//   debris - destructible scrap pile. Like `low`, but tracked crushes it and damage can break it.
//   gap    - chasm (height 0). Blocks all ground movement; only an airborne thruster crosses it.
//            Projectiles fly over it.

import type { TerrainKind } from '../config/parts';

export interface AABB {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  height: number;
  /** Defaults to 'solid'. */
  kind?: TerrainKind;
}

export type BoxFilter = (b: AABB) => boolean;

export interface Vec2Like { x: number; z: number }

export const blocksAll: BoxFilter = () => true;

/** Pushes a circle out of every overlapping box that `blocks` accepts. Returns the boxes hit. */
export function resolveCircle(p: Vec2Like, r: number, boxes: readonly AABB[], blocks: BoxFilter = blocksAll): AABB[] | null {
  let hits: AABB[] | null = null;
  for (const b of boxes) {
    if (!blocks(b)) continue;
    const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
    const dx = p.x - cx;
    const dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    (hits ??= []).push(b);
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      const push = r - d;
      p.x += (dx / d) * push;
      p.z += (dz / d) * push;
    } else {
      // Center is inside the box: exit along the axis of least penetration.
      const left = p.x - b.minX, right = b.maxX - p.x;
      const top = p.z - b.minZ, bottom = b.maxZ - p.z;
      const m = Math.min(left, right, top, bottom);
      if (m === left) p.x = b.minX - r;
      else if (m === right) p.x = b.maxX + r;
      else if (m === top) p.z = b.minZ - r;
      else p.z = b.maxZ + r;
    }
  }
  return hits;
}

/** True if a circle overlaps any box accepted by `blocks` (no push). */
export function circleOverlaps(p: Vec2Like, r: number, boxes: readonly AABB[], blocks: BoxFilter = blocksAll): boolean {
  for (const b of boxes) {
    if (!blocks(b)) continue;
    const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
    const dx = p.x - cx, dz = p.z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

/** The first box containing a point at height y (gaps never contain points). */
export function boxAtPoint(x: number, y: number, z: number, boxes: readonly AABB[]): AABB | null {
  for (const b of boxes) {
    if (b.kind === 'gap') continue;
    if (y <= b.height && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return b;
  }
  return null;
}

/** True if a point at height y is inside an obstacle. */
export function pointInBoxes(x: number, y: number, z: number, boxes: readonly AABB[]): boolean {
  return boxAtPoint(x, y, z, boxes) !== null;
}

/**
 * Distance along a horizontal ray (from x,z toward dir) to the first box taller than y, or maxDist.
 * Used by beams / line of sight.
 */
export function raycastBoxes(x: number, y: number, z: number, dx: number, dz: number, maxDist: number, boxes: readonly AABB[]): { dist: number; box: AABB | null } {
  let best = maxDist;
  let hit: AABB | null = null;
  for (const b of boxes) {
    if (b.kind === 'gap' || b.height < y) continue;
    // slab test in XZ
    let tmin = 0, tmax = best;
    if (Math.abs(dx) < 1e-9) { if (x < b.minX || x > b.maxX) continue; }
    else {
      let t1 = (b.minX - x) / dx, t2 = (b.maxX - x) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-9) { if (z < b.minZ || z > b.maxZ) continue; }
    else {
      let t1 = (b.minZ - z) / dz, t2 = (b.maxZ - z) / dz;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (tmin < best) { best = tmin; hit = b; }
  }
  return { dist: best, box: hit };
}

/** Pushes two circles apart (mass-weighted). */
export function separateCircles(a: Vec2Like, ra: number, wa: number, b: Vec2Like, rb: number, wb: number) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const min = ra + rb;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return;
  const d = Math.sqrt(d2) || 0.0001;
  const overlap = min - d;
  const nx = d2 > 1e-8 ? dx / d : 1;
  const nz = d2 > 1e-8 ? dz / d : 0;
  const total = wa + wb;
  a.x -= nx * overlap * (wa / total);
  a.z -= nz * overlap * (wa / total);
  b.x += nx * overlap * (wb / total);
  b.z += nz * overlap * (wb / total);
}
