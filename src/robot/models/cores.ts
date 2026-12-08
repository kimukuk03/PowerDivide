import * as THREE from 'three';
import type { ToolCtx, ToolModel } from '../contract';
import { Palette, V, bbox, box, cyl, cylZ, part, sph, torus, type Bucket } from './bodyKit';

/**
 * Phase 6.1 power cores (slot 'core'). Origin = core socket (SOCKET_LAYOUT.core, chest front),
 * the cell faces +Z, everything stays within ~0.3 m. `glow[0]` is the core light: the rig drives its
 * emissive from the battery level (replaces the body's built-in core glow while a core part is mounted).
 *
 * Tier reads from silhouette + glow area (art pass):
 *  0 junk       small crooked cell, tape bands, cracked cover, loose wire        (tiny dim lens)
 *  1 common     round cell, clamp ring with four latches                          (round lens)
 *  2 industrial hex housing, radiating cooling fins, bolts, hazard band           (bigger lens)
 *  3 military   vertical capsule lens in a silver frame with side rails           (tall lens + slit)
 *  4 warlord    heavy octagonal reactor collar, spikes, two concentric glow rings  (biggest glow)
 * One merged, cached segment per core tier + robot tier; the glow material is the palette 'energy'.
 */

function core(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const def = ctx.def;
  const tier = def.core?.tier ?? 0;
  const pal = new Palette(ctx.look, { part: def.visual.color, accent: def.visual.accent });
  part(g, pal, `core:${tier}:${pal.tk}`, new THREE.Vector3(), (b: Bucket) => {
    switch (tier) {
      case 0: {
        b.add('frame', cylZ(0.12, 0.06, 9), 0, 0, 0.01, 0, 0, 0.2);
        b.add('energy', sph(1, 10, 8), 0.01, 0.01, 0.04, 0, 0, 0, false, 0.075, 0.075, 0.045);
        b.add('rubber', box(0.26, 0.04, 0.09), 0, 0.03, 0.05, 0, 0, 0.35);           // tape
        b.add('rubber', box(0.04, 0.22, 0.08), 0.06, 0, 0.05, 0, 0, -0.2);
        b.add('part', box(0.1, 0.06, 0.03), -0.07, -0.07, 0.08, 0, 0, -0.4);       // cracked cover piece
        b.hose('energy', [V(0.1, -0.05, 0.04), V(0.15, -0.12, 0.06), V(0.11, -0.18, 0.08)], 0.008, 6);
        break;
      }
      case 1: {
        b.add('frame', cylZ(0.14, 0.06, 16), 0, 0, 0.01);
        b.add('energy', sph(1, 14, 10), 0, 0, 0.04, 0, 0, 0, false, 0.1, 0.1, 0.06);
        b.add('part', torus(0.12, 0.018, 6, 18), 0, 0, 0.06);
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
          b.add('trim', box(0.04, 0.03, 0.05), Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0.04, 0, 0, a);
        }
        break;
      }
      case 2: {
        b.add('part', cylZ(0.16, 0.08, 6), 0, 0, 0.0, 0, 0, Math.PI / 6);
        b.add('energy', sph(1, 14, 10), 0, 0, 0.045, 0, 0, 0, false, 0.12, 0.12, 0.07);
        b.add('frame', torus(0.13, 0.016, 6, 6), 0, 0, 0.05, 0, 0, Math.PI / 6);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          b.add('frame', box(0.022, 0.09, 0.07), Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0.0, 0, 0, a + Math.PI / 2);
        }
        b.bolts('trim', [[0.12, 0.07, 0.045], [-0.12, 0.07, 0.045], [0.12, -0.07, 0.045], [-0.12, -0.07, 0.045]], 'z', 0.014);
        b.add('hazard', box(0.2, 0.03, 0.02), 0, -0.13, 0.045, 0, 0, 0, false);
        break;
      }
      case 3: {
        b.add('part', bbox(0.2, 0.3, 0.07, 0.03), 0, 0, 0.0);
        b.add('energy', sph(1, 14, 10), 0, 0, 0.045, 0, 0, 0, false, 0.07, 0.13, 0.05);
        for (const sx of [1, -1]) {
          b.add('trim', bbox(0.03, 0.34, 0.05, 0.01), sx * 0.11, 0, 0.03);
          b.add('energy', box(0.012, 0.18, 0.01), sx * 0.135, 0, 0.055, 0, 0, 0, false);
        }
        b.add('frame', torus(0.09, 0.012, 6, 20), 0, 0, 0.05, 0, 0, 0, false, 0.85, 1.55, 1);
        break;
      }
      default: {
        b.add('part', cylZ(0.23, 0.1, 8), 0, 0, -0.01, 0, 0, Math.PI / 8);
        b.add('frame', cylZ(0.17, 0.06, 16), 0, 0, 0.04);
        b.add('energy', torus(0.15, 0.02, 6, 24), 0, 0, 0.07, 0, 0, 0, false);
        b.add('energy', sph(1, 16, 10), 0, 0, 0.06, 0, 0, 0, false, 0.11, 0.11, 0.07);
        b.add('trim', torus(0.2, 0.014, 6, 8), 0, 0, 0.045, 0, 0, Math.PI / 8, false);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          b.add('frame', new THREE.ConeGeometry(0.028, 0.08, 5), Math.cos(a) * 0.26, Math.sin(a) * 0.26, 0.0, 0, 0, a - Math.PI / 2);
        }
        b.add('accent', cyl(0.03, 0.03, 0.05, 8), 0, 0.2, 0.05, Math.PI / 2, 0, 0);
      }
    }
  });
  const tip = new THREE.Object3D();
  tip.position.z = 0.1;
  g.add(tip);
  return { object: g, tip, glow: [pal.get('energy')] };
}

/** Core model for a core part (null for non-core parts). */
export function buildCoreModel(ctx: ToolCtx): ToolModel | null {
  return ctx.def.slotType === 'core' ? core(ctx) : null;
}

/** Ground pickup / thumbnail scale of a core (it is small on the chest). */
export const CORE_PICKUP_SCALE = 2.2;
