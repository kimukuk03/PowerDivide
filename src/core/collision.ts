// Minimal XZ-plane collision: circles (robots) vs axis-aligned boxes (obstacles).
// A full physics engine (Rapier) is not needed for Phase 1.

export interface AABB {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  height: number;
}

export interface Vec2Like { x: number; z: number }

/** Pushes a circle out of every overlapping box. Returns true if any collision happened. */
export function resolveCircle(p: Vec2Like, r: number, boxes: readonly AABB[]): boolean {
  let hit = false;
  for (const b of boxes) {
    const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
    const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
    let dx = p.x - cx;
    let dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    hit = true;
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
      dx = dz = 0;
    }
  }
  return hit;
}

/** True if a point at height y is inside an obstacle. */
export function pointInBoxes(x: number, y: number, z: number, boxes: readonly AABB[]): boolean {
  for (const b of boxes) {
    if (y <= b.height && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return true;
  }
  return false;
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
