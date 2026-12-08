import * as THREE from 'three';
import type { RobotLook } from '../../contract';
import { V, cylX, frameSeg, plate, sph, torus } from '../bodyKit';
import { SpecialPalette, lathe } from './sov_kit';
import { band, gaussK, patch, tab } from './sov_shell';
import { ROYAL_MATS } from './royal';

/**
 * Phase 9 (Group B) royal guard leg MESH variant. legModels.ts biped() keeps the gait / IK / stats
 * and only asks this kit for the geometry under its animated nodes when look.body === 'royal'
 * (no new part / config). Same armour tag ids and zones as the normal biped legs
 * (pelvis.F / pelvis.B, thighX / thighX.F, kneeX, shinX / shinX.F, footX), so damage, plate drops
 * and salvage behave identically.
 *
 * Look: long, slender court legs. Pearl panel shells with seams (dark frame shows through), graphite
 * knee mechanism with twin discs, sculpted greaves, narrow pointed sabatons, fine glow lines, a
 * restrained gold line at the knee and the fauld hem.
 */
export interface LegGeoKit {
  pelvis(pelvis: THREE.Group): void;
  thigh(hip: THREE.Group, side: 1 | -1, T: number): void;
  shin(knee: THREE.Group, side: 1 | -1, S: number): void;
  foot(ankle: THREE.Group, side: 1 | -1, ankleH: number): void;
}

type LTag = { id: string; region: 'legs' | 'legL' | 'legR'; zone: 'pelvis' | 'thigh' | 'shin' | 'foot'; order?: number };
const lt = (id: string, region: LTag['region'], zone: LTag['zone'], order = 0): LTag => ({ id, region, zone, order });

export function royalLegGeo(look: RobotLook): LegGeoKit {
  const pal = new SpecialPalette(look, ROYAL_MATS);
  const k = 'royal9:legs';
  return {
    pelvis(pelvis) {
      // pelvis space: origin = waist joint (hip joints at y -0.1)
      const HIP: [number, number][] = [[-0.22, 0.16], [-0.15, 0.19], [-0.08, 0.2], [-0.01, 0.18], [0.05, 0.15]];
      const hr = (_p: number, y: number, dr = 0) => tab(HIP, y) + dr;
      const HZ = 0.72;
      frameSeg(pelvis, pal, k + ':pelvisF', (b) => {
        b.add('inner', band((p, y) => hr(p, y, -0.018), -Math.PI, Math.PI, -0.2, 0.05, { zs: HZ, th: 0.008, nu: 22, nv: 6, bevel: 0 }), 0, 0, 0);
        b.add('frame', cylX(0.04, 0.34, 12), 0, -0.1, 0);
        for (const sx of [1, -1]) {
          b.add('trim', cylX(0.055, 0.02, 20), sx * 0.185, -0.1, 0);
          b.add('glow', torus(0.042, 0.004, 4, 18), sx * 0.196, -0.1, 0, 0, Math.PI / 2, 0, false);
        }
      });
      plate(pelvis, pal, k + ':pF', V(0, -0.08, 0.13), lt('pelvis.F', 'legs', 'pelvis'), (b) => {
        // front: narrow V tasset over the hip line, gold hem
        const low = (p: number) => -0.17 + 0.07 * Math.abs(Math.sin(p)) / 0.9 - 0.03 * gaussK(p, 0.3);
        b.add('armor', band((p, y) => hr(p, y, 0.004), -1.1, 1.1, low, 0.04, { zs: HZ, th: 0.013, nu: 16, nv: 6 }), 0, 0, 0);
        b.add('gold', band((p, y) => hr(p, y, 0.0075), -1.08, 1.08, (p) => low(p) + 0.01, (p) => low(p) + 0.016, { zs: HZ, th: 0.004, nu: 16, nv: 1, bevel: 0 }), 0, 0, 0);
        // graphite side lames over the hip joints
        for (const sx of [1, -1]) b.add('armor2', band((p, y) => hr(p, y, 0.012), sx > 0 ? 1.05 : -2.1, sx > 0 ? 2.1 : -1.05, -0.2, -0.02, { zs: HZ, th: 0.011, nu: 8, nv: 5 }), 0, 0, 0);
      });
      plate(pelvis, pal, k + ':pB', V(0, -0.06, -0.13), lt('pelvis.B', 'legs', 'pelvis', 1), (b) => {
        b.add('armor', band((p, y) => hr(p, y, 0.004), 2.2, Math.PI * 2 - 2.2, -0.19, 0.04, { zs: HZ, th: 0.012, nu: 12, nv: 6 }), 0, 0, 0);
      });
    },

    thigh(hip, side, T) {
      const sfx = side > 0 ? 'L' : 'R';
      const region = side > 0 ? 'legL' : 'legR';
      const TH: [number, number][] = [[-T + 0.05, 0.056], [-T * 0.8, 0.064], [-T * 0.5, 0.078], [-T * 0.25, 0.088], [-0.05, 0.085]];
      const thr = (_p: number, y: number, dr = 0) => tab(TH, y) + dr;
      frameSeg(hip, pal, `${k}:thighF${sfx}`, (b) => {
        b.add('frame', sph(0.058, 12, 8), 0, 0, 0);
        b.add('inner', band((p, y) => thr(p, y, -0.016), -Math.PI, Math.PI, -T + 0.04, -0.03, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
        b.add('frame', lathe([[0.026, -T + 0.03], [0.028, -T * 0.5], [0.034, -0.06]], 10), 0, 0, 0);
        for (const sx of [1, -1]) b.add('glow', new THREE.BoxGeometry(0.005, T * 0.55, 0.005), sx * 0.08, -T * 0.5, 0, 0, 0, sx * 0.03, false);
        // knee mechanism: hub + twin side discs + linkage rod
        b.add('frame', sph(0.045, 12, 8), 0, -T, 0);
        for (const sx of [1, -1]) {
          b.add('armor2', cylX(0.046, 0.014, 18), sx * 0.048, -T, 0);
          b.add('glow', torus(0.033, 0.003, 4, 18), sx * 0.056, -T, 0, 0, Math.PI / 2, 0, false);
        }
        b.rod('rod', V(0, -T + 0.15, -0.055), V(0, -T + 0.02, -0.05), 0.007, 6);
      });
      plate(hip, pal, `${k}:thigh${sfx}`, V(0, -T * 0.47, 0.01), lt('thigh' + sfx, region, 'thigh'), (b) => {
        // back + outer panel (seams show the graphite frame)
        b.add('armor', band(thr, Math.PI * 0.35, Math.PI * 1.65, -T + 0.08, -0.06, { th: 0.012, nu: 14, nv: 8 }), 0, 0, 0);
      });
      plate(hip, pal, `${k}:thighF2${sfx}`, V(0, -T * 0.45, 0.08), lt('thigh' + sfx + '.F', region, 'thigh', 1), (b) => {
        // front panel with a sculpted ridge, top edge rising on the outside
        b.add('armor', band((p, y) => thr(p, y, 0.003) + 0.006 * gaussK(p, 0.35), -1.0, 1.0, -T + 0.065, (p) => -0.05 + 0.02 * side * Math.sin(p), { th: 0.013, nu: 12, nv: 9 }), 0, 0, 0);
      });
    },

    shin(knee, side, S) {
      const sfx = side > 0 ? 'L' : 'R';
      const region = side > 0 ? 'legL' : 'legR';
      const SH: [number, number][] = [[-S + 0.05, 0.038], [-S * 0.78, 0.042], [-S * 0.5, 0.058], [-S * 0.28, 0.066], [-0.08, 0.058]];
      const shr = (_p: number, y: number, dr = 0) => tab(SH, y) + dr;
      frameSeg(knee, pal, `${k}:shinF${sfx}`, (b) => {
        b.add('inner', band((p, y) => shr(p, y, -0.014), -Math.PI, Math.PI, -S + 0.04, -0.05, { th: 0.008, nu: 14, nv: 6, bevel: 0 }), 0, 0, 0);
        b.add('frame', lathe([[0.021, -S + 0.03], [0.023, -S * 0.5], [0.028, -0.05]], 10), 0, 0, 0);
        b.add('glow', new THREE.BoxGeometry(0.005, S * 0.5, 0.005), 0, -S * 0.5, -shr(0, -S * 0.5) + 0.003, 0, 0, 0, false);
        b.add('frame', sph(0.034, 10, 8), 0, -S, 0);
        b.add('trim', torus(0.036, 0.006, 5, 16), 0, -S + 0.035, 0, Math.PI / 2, 0, 0, false);
      });
      plate(knee, pal, `${k}:knee${sfx}`, V(0, 0.01, 0.055), lt('knee' + sfx, region, 'shin', 1), (b) => {
        const ks = (t: number) => 1 + 0.12 * Math.max(0, t - 1.4);
        b.add('armor', patch(V(0, -0.005, 0.01), 0.055, 0.075, 0.055, 0.3, 2.3, Math.PI * 0.12, Math.PI * 0.88, { th: 0.012, nu: 10, nv: 8, shape: ks }), 0, 0, 0);
        b.add('gold', patch(V(0, -0.005, 0.01), 0.0565, 0.077, 0.0565, 2.2, 2.27, Math.PI * 0.15, Math.PI * 0.85, { th: 0.003, nu: 10, nv: 1, bevel: 0, shape: ks }), 0, 0, 0);
      });
      plate(knee, pal, `${k}:shin${sfx}`, V(0, -S * 0.52, -0.03), lt('shin' + sfx, region, 'shin'), (b) => {
        // calf shell
        b.add('armor', band((p, y) => shr(p, y, -0.001), Math.PI * 0.5, Math.PI * 1.5, -S + 0.1, -0.09, { th: 0.011, nu: 12, nv: 8 }), 0, 0, 0);
      });
      plate(knee, pal, `${k}:shinF2${sfx}`, V(0, -S * 0.45, 0.05), lt('shin' + sfx + '.F', region, 'shin', 2), (b) => {
        // greave with a central ridge
        b.add('armor', band((p, y) => shr(p, y) + 0.008 * gaussK(p, 0.25), -1.45, 1.45, -S + 0.06, -0.08, { th: 0.012, nu: 12, nv: 9 }), 0, 0, 0);
      });
    },

    foot(ankle, side, aH) {
      const sfx = side > 0 ? 'L' : 'R';
      const region = side > 0 ? 'legL' : 'legR';
      frameSeg(ankle, pal, `${k}:footF${sfx}`, (b) => {
        b.add('frame', sph(0.032, 10, 8), 0, 0, 0);
        b.add('inner', sph(1, 12, 6), 0, -aH + 0.012, 0.05, 0, 0, 0, true, 0.05, 0.012, 0.13);
        b.add('armor2', sph(1, 12, 6), 0, -aH + 0.022, -0.06, 0, 0, 0, true, 0.042, 0.022, 0.045);
      });
      plate(ankle, pal, `${k}:foot${sfx}`, V(0, -0.04, 0.05), lt('foot' + sfx, region, 'foot'), (b) => {
        // narrow pointed sabaton: instep shell + toe cap + ankle cuff
        b.add('armor', sph(1, 18, 10), 0, -0.045, 0.045, 0.45, 0, 0, true, 0.045, 0.04, 0.11);
        b.add('armor', sph(1, 14, 8), 0, -aH + 0.025, 0.14, 0.08, 0, 0, true, 0.04, 0.022, 0.08);
        b.add('armor2', patch(V(0, 0.0, -0.002), 0.048, 0.05, 0.052, 1.0, 2.2, -Math.PI, Math.PI, { th: 0.008, nu: 16, nv: 4 }), 0, 0, 0);
        b.add('glow', new THREE.BoxGeometry(0.006, 0.004, 0.08), 0, -0.01, 0.11, 0.45, 0, 0, false);
      });
    },
  };
}
