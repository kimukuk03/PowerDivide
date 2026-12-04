import * as THREE from 'three';
import type { PropDef } from '../config/level';
import { mesh, stdMat } from '../core/utils';
import type { Terrain } from './terrain';

/**
 * Phase 5 set dressing (pipes, tanks, pylons, factory walls, generators...). Visual only unless
 * `collide` is set, in which case a solid terrain box of w x d x h is registered at (x, z).
 * Owned by the campaign-map work; unknown kinds fall back to a plain box.
 */
export function buildProps(world: THREE.Group, terrain: Terrain, props: PropDef[]) {
  for (const p of props) {
    const w = p.w ?? 1, d = p.d ?? 1, h = p.h ?? 1;
    const m = mesh(new THREE.BoxGeometry(w, h, d), stdMat(p.color ?? 0x5a5f63, { roughness: 0.8 }), p.x, h / 2, p.z);
    m.rotation.y = p.rot ?? 0;
    world.add(m);
    if (p.collide) {
      const turned = Math.round((p.rot ?? 0) / (Math.PI / 2)) % 2 !== 0;
      terrain.add({ x: p.x, z: p.z, w: turned ? d : w, d: turned ? w : d, h, kind: 'solid', color: p.color }, m);
    }
  }
}
