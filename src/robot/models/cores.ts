import * as THREE from 'three';
import type { ToolCtx, ToolModel } from '../contract';
import { Palette, V, bbox, box, cyl, cylZ, gear, part, sph, torus, type Bucket } from './bodyKit';

/**
 * Phase 6.1 power cores (slot 'core'). Origin = core socket (SOCKET_LAYOUT.core, chest front),
 * the cell faces +Z. `glow[0]` is the core light: the rig drives its emissive from the battery level
 * (replaces the body's built-in core glow while a core part is mounted).
 *
 * Phase 9: the core sits RECESSED in the chest cavity (geometry shifted back by RECESS, radius kept
 * within ~0.16 m) so the torso's core-guard armour plates (zone 'chest', core.L / core.R) close in
 * front of it; light reads through the gaps / seams / window. Tiers differ by inner structure and a
 * secondary glow ring in the robot's eye colour ('glow') on the higher tiers:
 *  0 junk       crooked cell, tape bands, cracked cover, loose wire          (small dim lens)
 *  1 common     round cell, clamp ring with four latches                       (round lens)
 *  2 industrial hex housing, short cooling fins, bolts, hazard band, gear ring (bigger lens)
 *  3 military   vertical capsule lens in a silver frame + side glow rails      (tall lens + rails)
 *  4 warlord    octagonal reactor collar, spikes, concentric glow rings         (biggest glow)
 * One merged, cached segment per core tier + robot tier; the glow material is the palette 'energy'.
 */
const RECESS = 0.06;

function core(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const def = ctx.def;
  const tier = def.core?.tier ?? 0;
  const pal = new Palette(ctx.look, { part: def.visual.color, accent: def.visual.accent });
  const Z = -RECESS;
  part(g, pal, `core9:${tier}:${pal.tk}`, new THREE.Vector3(), (b: Bucket) => {
    switch (tier) {
      case 0: {
        b.add('frame', cylZ(0.11, 0.07, 9), 0, 0, Z - 0.01, 0, 0, 0.2);
        b.add('energy', sph(1, 10, 8), 0.01, 0.01, Z + 0.03, 0, 0, 0, false, 0.07, 0.07, 0.045);
        b.add('rubber', box(0.24, 0.035, 0.085), 0, 0.03, Z + 0.02, 0, 0, 0.35);           // tape
        b.add('rubber', box(0.035, 0.2, 0.08), 0.06, 0, Z + 0.02, 0, 0, -0.2);
        b.add('part', box(0.09, 0.05, 0.025), -0.06, -0.065, Z + 0.05, 0, 0, -0.4);       // cracked cover piece
        b.hose('energy', [V(0.09, -0.05, Z + 0.02), V(0.13, -0.11, Z + 0.04), V(0.1, -0.16, Z + 0.05)], 0.007, 6);
        break;
      }
      case 1: {
        b.add('frame', cylZ(0.13, 0.07, 16), 0, 0, Z - 0.01);
        b.add('energy', sph(1, 14, 10), 0, 0, Z + 0.03, 0, 0, 0, false, 0.09, 0.09, 0.055);
        b.add('part', torus(0.11, 0.016, 6, 18), 0, 0, Z + 0.04);
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i / 4) * Math.PI * 2;
          b.add('trim', box(0.035, 0.028, 0.05), Math.cos(a) * 0.13, Math.sin(a) * 0.13, Z + 0.02, 0, 0, a);
        }
        break;
      }
      case 2: {
        b.add('part', cylZ(0.15, 0.08, 6), 0, 0, Z - 0.01, 0, 0, Math.PI / 6);
        b.add('energy', sph(1, 14, 10), 0, 0, Z + 0.035, 0, 0, 0, false, 0.11, 0.11, 0.06);
        b.add('trim', gear(0.135, 0.02, 14, 0.105), 0, 0, Z + 0.04, 0, 0, 0, false);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          b.add('frame', box(0.018, 0.05, 0.06), Math.cos(a) * 0.165, Math.sin(a) * 0.165, Z - 0.01, 0, 0, a + Math.PI / 2);
        }
        b.bolts('trim', [[0.1, 0.07, Z + 0.035], [-0.1, 0.07, Z + 0.035], [0.1, -0.07, Z + 0.035], [-0.1, -0.07, Z + 0.035]], 'z', 0.012);
        b.add('hazard', box(0.16, 0.025, 0.02), 0, -0.115, Z + 0.035, 0, 0, 0, false);
        break;
      }
      case 3: {
        b.add('part', bbox(0.18, 0.27, 0.07, 0.025), 0, 0, Z - 0.005);
        b.add('energy', sph(1, 14, 10), 0, 0, Z + 0.035, 0, 0, 0, false, 0.06, 0.12, 0.045);
        for (const sx of [1, -1]) {
          b.add('trim', bbox(0.028, 0.3, 0.05, 0.008), sx * 0.1, 0, Z + 0.02);
          b.add('glow', box(0.01, 0.16, 0.01), sx * 0.122, 0, Z + 0.045, 0, 0, 0, false);
        }
        b.add('frame', torus(0.08, 0.011, 6, 18), 0, 0, Z + 0.04, 0, 0, 0, false, 0.85, 1.55, 1);
        break;
      }
      default: {
        b.add('part', cylZ(0.17, 0.09, 8), 0, 0, Z - 0.02, 0, 0, Math.PI / 8);
        b.add('frame', cylZ(0.13, 0.05, 16), 0, 0, Z + 0.02);
        b.add('energy', torus(0.11, 0.016, 6, 22), 0, 0, Z + 0.05, 0, 0, 0, false);
        b.add('glow', torus(0.145, 0.008, 4, 22), 0, 0, Z + 0.045, 0, 0, 0, false);
        b.add('energy', sph(1, 16, 10), 0, 0, Z + 0.045, 0, 0, 0, false, 0.085, 0.085, 0.06);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          b.add('frame', new THREE.ConeGeometry(0.022, 0.06, 5), Math.cos(a) * 0.185, Math.sin(a) * 0.185, Z - 0.01, 0, 0, a - Math.PI / 2);
        }
        b.add('accent', cyl(0.025, 0.025, 0.04, 8), 0, 0.15, Z + 0.04, Math.PI / 2, 0, 0);
      }
    }
  });
  const tip = new THREE.Object3D();
  tip.position.z = 0.1 + Z;
  g.add(tip);
  return { object: g, tip, glow: [pal.get('energy')] };
}

/** Core model for a core part (null for non-core parts). */
export function buildCoreModel(ctx: ToolCtx): ToolModel | null {
  return ctx.def.slotType === 'core' ? core(ctx) : null;
}

/** Ground pickup / thumbnail scale of a core (it is small on the chest). */
export const CORE_PICKUP_SCALE = 2.2;
