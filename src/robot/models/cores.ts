import * as THREE from 'three';
import type { ToolCtx, ToolModel } from '../contract';
import { stdMat } from '../../core/utils';
import { bbox, bolts, box, cylZ, m, sph } from '../kit';

/**
 * Phase 6.1 power cores (slot 'core'). Origin = core socket (SOCKET_LAYOUT.core, chest front),
 * the cell faces +Z. `glow[0]` is the core light: the rig drives its emissive from the battery level
 * (replaces the body's built-in core glow while a core part is mounted).
 * Tier reads from silhouette + glow colour: junk (taped, cracked) -> common -> industrial (fins) ->
 * military (clean capsule) -> warlord (heavy reactor with spikes).
 */

function core(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const def = ctx.def;
  const tier = def.core?.tier ?? 0;
  const body = stdMat(def.visual.color, { roughness: tier >= 3 ? 0.38 : 0.75, metalness: 0.5 });
  const dark = stdMat(0x24252a, { roughness: 0.6, metalness: 0.5 });
  const glow = stdMat(0x101418, { roughness: 0.3, metalness: 0.1, emissive: def.visual.accent, emissiveIntensity: 1.2 + tier * 0.25 });
  const r = 0.1 + tier * 0.018;
  g.add(m(cylZ(r + 0.03, 0.06, 14), dark, 0, 0, 0.01));             // seat ring
  const lens = m(sph(r, 14, 10), glow, 0, 0, 0.04);
  lens.scale.z = 0.6;
  g.add(lens);
  switch (tier) {
    case 0: {
      // taped scrap cell: tape bands, a cracked cover plate
      g.add(m(box(0.26, 0.04, 0.1), stdMat(0x8a7a50, { roughness: 1 }), 0, 0.04, 0.05, 0, 0, 0.35, false));
      g.add(m(box(0.1, 0.06, 0.03), body, -0.07, -0.07, 0.09, 0, 0, -0.4, false));
      break;
    }
    case 1: {
      g.add(m(new THREE.TorusGeometry(r + 0.02, 0.018, 6, 16), body, 0, 0, 0.06, 0, 0, 0, false));
      break;
    }
    case 2: {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.add(m(box(0.03, 0.08, 0.05), body, Math.cos(a) * (r + 0.05), Math.sin(a) * (r + 0.05), 0.02, 0, 0, a, false));
      }
      bolts(g, [[0.12, 0.12, 0.04], [-0.12, 0.12, 0.04], [0.12, -0.12, 0.04], [-0.12, -0.12, 0.04]], dark, 'z', 0.016);
      break;
    }
    case 3: {
      g.add(m(new THREE.TorusGeometry(r + 0.025, 0.014, 6, 24), stdMat(0xe0c070, { roughness: 0.3, metalness: 0.7 }), 0, 0, 0.07, 0, 0, 0, false));
      g.add(m(bbox(0.05, 0.3, 0.04, 0.01), body, 0, 0, 0.02, 0, 0, Math.PI / 2, false));
      break;
    }
    default: {
      // warlord reactor: heavy collar with spikes
      g.add(m(cylZ(r + 0.07, 0.08, 8), body, 0, 0, 0));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.add(m(new THREE.ConeGeometry(0.025, 0.09, 5), dark, Math.cos(a) * (r + 0.1), Math.sin(a) * (r + 0.1), 0.02, 0, 0, a - Math.PI / 2, false));
      }
    }
  }
  const tip = new THREE.Object3D();
  tip.position.z = 0.1;
  g.add(tip);
  return { object: g, tip, glow: [glow] };
}

/** Core model for a core part (null for non-core parts). */
export function buildCoreModel(ctx: ToolCtx): ToolModel | null {
  return ctx.def.slotType === 'core' ? core(ctx) : null;
}

/** Ground pickup / thumbnail scale of a core (it is small on the chest). */
export const CORE_PICKUP_SCALE = 2.2;

