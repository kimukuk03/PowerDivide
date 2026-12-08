import * as THREE from 'three';
import type { HeadKind } from '../contract';
import { V, bbox, box, cyl, cylZ, frameSeg, hash, plate, prism, sph, torus, type Bucket, type Palette } from './bodyKit';

/**
 * Role heads (Agent B). Origin = neck joint (rig `head` node at SOCKET_LAYOUT.head), face +Z,
 * +X = robot's left. Ported from the Phase 5 drafts (src/art/heads.ts) and split into:
 *   - bare sensor head (inner frame, always stays): neck + sensor block + eye (look.eyeColor)
 *   - outer head armour (zone 'headOuter'): helmet / shell plates that fall at damage stage 3
 *
 * Readability at game size (~20 px head, seen from 52° above): role = TOP silhouette + colour.
 *   worker  : wide flat light-grey slab roof with a centre stripe, yellow work lamp + whip antenna
 *   heavy   : small hood sunk in a big octagonal body-colour collar ringed with hazard chevrons
 *   raider  : low forward wedge, red slash, swept blades + saw ridge
 *   scavenger: small camera box, yellow paint band, roll cage hoops, side lamp
 *   warden  : round military dome with a brim and trim ridge (tidy, symmetric)
 *   sentinel: egg shell on a turret ring with one long lens barrel
 *   lantern : cylinder cage + big lens + carry handle (scouts only)
 * No V-fins, no two-eyes-and-mouth faces, no emblems / text.
 */

export const HEAD_SCALE = 1.3;

type HeadFn = (head: THREE.Group, pal: Palette, key: string) => void;

// Phase 7 stubs (art agent replaces hood / welder / brute / crest with real heads)
const HEADS: Record<HeadKind, HeadFn> = { worker, raider, scavenger, warden, sentinel, lantern, heavy, hood: worker, welder: lantern, brute: raider, crest: warden };

export function buildHead(kind: HeadKind, pal: Palette): THREE.Group {
  const outer = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(HEAD_SCALE);
  outer.add(g);
  (HEADS[kind] ?? worker)(g, pal, `head:${kind}:${pal.tk}`);
  return outer;
}

const tag = (id: string, order = 0) => ({ id, region: 'head' as const, zone: 'headOuter' as const, order });

/** Neck column + rotary ring (frame). */
function neck(b: Bucket, r = 0.07, h = 0.12) {
  b.add('frame', cyl(r, r * 1.2, h, 10), 0, h / 2, 0);
  b.add('inner', torus(r * 1.25, 0.02, 5, 12), 0, h * 0.45, 0, Math.PI / 2, 0, 0, false);
}

// ------------------------------------------------------------------ worker (player default / generic)
function worker(g: THREE.Group, pal: Palette, k: string) {
  if (pal.tk === 'u') return workerUpper(g, pal, k);
  if (pal.tk === 'm') return workerMid(g, pal, k);
  // lower: two salvage variants picked from the body colour (stable per robot type)
  if (hash(pal.look.bodyColor.toString(16)) % 2 === 1) return workerWelder(g, pal, k + ':w');
  return workerSlab(g, pal, k);
}

/** Lower variant B: welder-mask face with twin round goggles on a hinged visor, cable bundle. */
function workerWelder(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('frame', bbox(0.26, 0.22, 0.24, 0.03), 0, 0.23, 0);
    for (const sx of [1, -1]) {
      b.add('inner', cylZ(0.065, 0.08, 10), sx * 0.075, 0.25, 0.15);
      b.add('eye', cylZ(0.048, 0.02, 10), sx * 0.075, 0.25, 0.195, 0, 0, 0, false);
    }
    b.hinge(0.05, 0.34, 0, 0.3, -0.02, 'frame', 'inner');
    b.hose('rubber', [V(0.1, 0.18, -0.1), V(0.16, 0.06, -0.14), V(0.1, -0.04, -0.1)], 0.018, 6);
  });
  plate(g, pal, k + ':mask', V(0, 0.33, 0.05), tag('head.mask', 1), (b) => {
    b.add('armor', prism([[-0.2, -0.04], [0.2, -0.02], [0.24, 0.12], [-0.18, 0.2]], 0.42), 0, 0.3, 0, -0.1, 0, 0.05);
    b.add('armor2', bbox(0.36, 0.05, 0.36, 0.015), 0.02, 0.5, -0.04, 0, 0.1, 0.06);
    b.add('rust', box(0.14, 0.04, 0.02), -0.1, 0.42, 0.24, -0.3, 0, -0.2, false);
    b.bolts('trim', [[0.17, 0.4, 0.2], [-0.17, 0.38, 0.2]], 'z', 0.016);
  });
  plate(g, pal, k + ':jaw', V(0, 0.14, 0.1), tag('head.jaw', 0), (b) => {
    b.add('armor2', bbox(0.3, 0.09, 0.14, 0.015), 0, 0.13, 0.12, 0.15, 0, 0);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.2, 0.012, 0.02), 0, 0.11 + i * 0.022, 0.195, 0.15, 0, 0, false);
  });
}

/** Mid: industrial hard-hat helmet with twin work lamps, hazard brim band, wide visor slit. */
function workerMid(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.08, 0.12);
    b.add('frame', bbox(0.3, 0.22, 0.26, 0.03), 0, 0.23, 0);
    b.add('inner', bbox(0.34, 0.09, 0.1, 0.02), 0, 0.26, 0.14);
    b.add('eye', box(0.3, 0.04, 0.02), 0, 0.262, 0.195, 0, 0, 0, false);
    b.hinge(0.055, 0.36, 0, 0.21, -0.02, 'frame', 'inner');
  });
  plate(g, pal, k + ':helm', V(0, 0.42, 0), tag('head.helm', 1), (b) => {
    b.add('armor2', sph(1, 14, 8), 0, 0.37, -0.02, 0, 0, 0, true, 0.27, 0.17, 0.29);
    b.add('hazard', cyl(0.3, 0.31, 0.04, 16), 0, 0.37, 0, 0, 0, 0, false);
    b.add('armor', box(0.06, 0.06, 0.5), 0, 0.51, -0.02);
    for (const sx of [1, -1]) {
      b.add('frame', bbox(0.1, 0.08, 0.1, 0.015), sx * 0.17, 0.44, 0.2);
      b.add('lamp', cylZ(0.032, 0.02, 10), sx * 0.17, 0.44, 0.255, 0, 0, 0, false);
    }
  });
  plate(g, pal, k + ':jaw', V(0, 0.17, 0.08), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor', bbox(0.07, 0.22, 0.28, 0.025), sx * 0.24, 0.2, 0.04);
    b.add('armor2', bbox(0.32, 0.08, 0.12, 0.02), 0, 0.1, 0.13);
  });
}

/** Upper: smooth helmet, wraparound visor, swept cheek fins (no face). */
function workerUpper(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.07, 0.12);
    b.add('frame', sph(1, 12, 8), 0, 0.24, 0, 0, 0, 0, true, 0.15, 0.12, 0.15);
    b.add('inner', cyl(0.17, 0.17, 0.07, 16, ), 0, 0.26, 0.02);
    b.add('eye', cyl(0.172, 0.172, 0.03, 16), 0, 0.265, 0.02, 0, 0, 0, false, 1, 1, 1);
  });
  plate(g, pal, k + ':helm', V(0, 0.38, -0.02), tag('head.helm', 1), (b) => {
    b.add('armor', sph(1, 16, 10, ), 0, 0.33, -0.03, 0, 0, 0, true, 0.23, 0.2, 0.27);
    b.add('rust', box(0.05, 0.03, 0.4), 0, 0.52, -0.05, 0, 0, 0, false);
    b.add('paint', box(0.02, 0.012, 0.3), 0.08, 0.5, -0.04, 0, 0, -0.3, false);
  });
  plate(g, pal, k + ':jaw', V(0, 0.18, 0.06), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor2', prism([[-0.12, 0], [0.14, 0.04], [0.1, 0.12], [-0.12, 0.16]], 0.05), sx * 0.2, 0.12, 0.02, 0, sx * 0.2, 0);
    b.add('armor', sph(1, 12, 6), 0, 0.14, 0.12, 0, 0, 0, true, 0.12, 0.06, 0.1);
  });
}

/** Lower variant A: the Phase 6 slab-roof sensor head (salvage). */
function workerSlab(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('frame', bbox(0.26, 0.2, 0.24, 0.03), 0, 0.22, 0);
    b.add('inner', bbox(0.32, 0.1, 0.12, 0.02), 0, 0.27, 0.15); // sensor snout
    b.add('eye', box(0.3, 0.05, 0.02), 0, 0.275, 0.215, 0, 0, 0, false);
    b.hinge(0.055, 0.34, 0, 0.21, -0.02, 'frame', 'inner'); // ear actuators
  });
  // cranium: wide flat light roof + brow overhang + rear vent + lamp + antenna
  plate(g, pal, k + ':helm', V(0, 0.4, 0), tag('head.helm', 1), (b) => {
    b.add('armor2', bbox(0.5, 0.13, 0.48, 0.035), 0, 0.43, -0.02);
    b.add('armor', prism([[-0.24, 0], [0.26, 0], [0.31, 0.03], [-0.24, 0.08]], 0.5), 0, 0.33, 0);
    b.add('frame', bbox(0.3, 0.14, 0.08, 0.02), 0, 0.33, -0.24);
    for (let i = 0; i < 3; i++) b.add('armor', box(0.24, 0.018, 0.02), 0, 0.29 + i * 0.04, -0.285, 0, 0, 0, false);
    b.add('frame', bbox(0.11, 0.07, 0.1, 0.015), -0.19, 0.53, 0.1);
    b.add('lamp', cylZ(0.032, 0.02, 8), -0.19, 0.53, 0.155, 0, 0, 0, false);
    b.add('frame', cyl(0.03, 0.035, 0.05, 6), 0.17, 0.52, -0.15, 0, 0, 0, false);
    b.add('frame', cyl(0.01, 0.014, 0.3, 4), 0.17, 0.68, -0.15, 0, 0, up ? 0 : -0.12, false);
    if (up) {
      b.add('lamp', box(0.52, 0.015, 0.02), 0, 0.405, 0.27, 0, 0, 0, false);
    } else {
      b.add('rust', box(0.18, 0.045, 0.02), 0.12, 0.38, 0.27, -0.4, 0, 0.15, false); // taped brow
      b.add('rust', bbox(0.16, 0.02, 0.14, 0.006), 0.13, 0.5, 0.1, 0, 0.3, 0, false); // welded roof patch
    }
  });
  // cheek plates + chin guard
  plate(g, pal, k + ':jaw', V(0, 0.18, 0.08), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor', bbox(0.07, 0.22, 0.3, 0.02), sx * 0.24, 0.22, 0.05, 0, sx * 0.3, 0);
    b.add('armor2', prism([[-0.06, 0], [0.12, 0], [0.17, 0.08], [-0.06, 0.11]], 0.3), 0, 0.08, 0.12);
  });
}

// ------------------------------------------------------------------ raider (pack hunter)
function raider(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.06, 0.08);
    b.add('frame', bbox(0.2, 0.12, 0.26, 0.02), 0, 0.13, 0.03);
    b.add('inner', bbox(0.16, 0.06, 0.1, 0.015), 0, 0.14, 0.18);
    b.add('eye', box(0.17, 0.025, 0.02), 0, 0.145, 0.235, 0, 0, 0, false);
    b.hinge(0.04, 0.26, 0, 0.12, -0.05, 'frame', 'inner');
  });
  plate(g, pal, k + ':skull', V(0, 0.2, 0), tag('head.skull', 1), (b) => {
    b.add('armor', prism([[-0.26, 0], [0.3, 0], [0.36, 0.05], [0.04, 0.22], [-0.26, 0.24]], 0.44), 0, 0.08, 0);
    b.add('inner', box(0.34, 0.035, 0.03), 0, 0.235, 0.19, 0.53, 0, 0, false);
    b.add('eye', box(0.3, 0.018, 0.02), 0, 0.242, 0.2, 0.53, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor2', prism([[-0.36, 0], [0.12, 0], [-0.36, 0.07]], 0.03, 0.005), sx * 0.235, 0.16, -0.04, 0, 0, -sx * 0.25);
    b.add('frame', box(0.03, 0.04, 0.3), 0, 0.33, -0.1);
    for (let i = 0; i < 4; i++) b.add('frame', new THREE.ConeGeometry(0.035, 0.1, 4), 0, 0.38, -0.22 + i * 0.08, -0.5, 0, 0, false);
    b.add('paint', box(0.09, 0.014, 0.38), 0.06, 0.315, -0.05, 0, 0.5, 0, false);
    if (!up) b.add('rust', box(0.13, 0.02, 0.15), -0.12, 0.29, -0.08, 0.05, 0.3, 0, false);
    else b.add('trim', box(0.45, 0.012, 0.02), 0, 0.17, 0.33, 0, 0, 0, false);
  });
  plate(g, pal, k + ':jaw', V(0, 0.06, 0.1), tag('head.mandible', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor2', prism([[-0.12, 0], [0.3, 0.02], [0.3, 0.06], [-0.12, 0.1]], 0.07), sx * 0.15, 0.02, 0.02, 0, -sx * 0.12, 0);
  });
}

// ------------------------------------------------------------------ scavenger
function scavenger(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.05, 0.07, 0.15, 8), 0, 0.075, 0);
    b.hose('inner', [V(0.06, 0.0, -0.05), V(0.1, 0.08, -0.08), V(0.07, 0.16, -0.1)], 0.015);
    b.add('frame', bbox(0.24, 0.18, 0.24, 0.025), 0, 0.24, 0);
    // asymmetric sensor cluster: big lens, small lens, IR dot (a tool, not a face)
    b.add('frame', cylZ(0.1, 0.1, 14), 0.06, 0.24, 0.15);
    b.add('eye', cylZ(0.075, 0.03, 14), 0.06, 0.24, 0.205, 0, 0, 0, false);
    b.add('frame', cylZ(0.045, 0.08, 10), -0.11, 0.29, 0.14);
    b.add('eye', cylZ(0.032, 0.02, 10), -0.11, 0.29, 0.185, 0, 0, 0, false);
    b.add('eye', cylZ(0.022, 0.03, 8), -0.11, 0.18, 0.15, 0, 0, 0, false);
  });
  plate(g, pal, k + ':housing', V(0, 0.28, -0.04), tag('head.housing', 1), (b) => {
    b.add('armor', bbox(0.38, 0.24, 0.28, 0.03), 0, 0.26, -0.05);
    b.add('paint', box(0.39, 0.07, 0.22), 0, 0.35, -0.06);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.05, 0.072, 0.22), -0.12 + i * 0.12, 0.351, -0.06, 0, 0, 0.5, false);
    for (const z of [0.05, -0.14]) b.add('rod', torus(0.2, 0.016, 4, 10, Math.PI), 0, 0.34, z, 0, 0, 0, false);
    b.add('rod', box(0.02, 0.02, 0.21), 0, 0.54, -0.045, 0, 0, 0, false);
    b.add('frame', box(0.12, 0.03, 0.03), 0.22, 0.26, 0.0);
    b.add('frame', cylZ(0.05, 0.1, 10), 0.3, 0.26, 0.04);
    b.add('lamp', cylZ(0.04, 0.02, 10), 0.3, 0.26, 0.095, 0, 0, 0, false);
    if (!up) b.add('rust', box(0.12, 0.08, 0.02), -0.1, 0.2, 0.095, 0, 0, -0.3, false);
  });
  plate(g, pal, k + ':probe', V(-0.16, 0.47, -0.05), tag('head.probe', 0), (b) => {
    b.add('rod', cyl(0.012, 0.012, 0.22, 4), -0.16, 0.45, -0.12, 0.6, 0, 0, false);
    b.add('rod', cyl(0.012, 0.012, 0.16, 4), -0.16, 0.5, 0.0, -0.9, 0, 0, false);
    b.add('frame', box(0.05, 0.03, 0.03), -0.16, 0.45, 0.07);
  });
}

// ------------------------------------------------------------------ warden (upper guard)
function warden(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.08, 0.1);
    b.add('frame', bbox(0.3, 0.22, 0.28, 0.03), 0, 0.23, 0);
    b.add('inner', box(0.34, 0.07, 0.06), 0, 0.245, 0.15);
    b.add('eye', box(0.3, 0.024, 0.02), 0, 0.247, 0.185, 0, 0, 0, false);
    b.hinge(0.05, 0.36, 0, 0.2, -0.02, 'frame', 'inner');
  });
  plate(g, pal, k + ':helmet', V(0, 0.38, 0), tag('head.helmet', 1), (b) => {
    b.add('armor', new THREE.SphereGeometry(0.27, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.31, -0.01, 0, 0, 0, true, 1, 0.8, 1.08);
    b.add('armor2', bbox(0.58, 0.055, 0.62, 0.02), 0, 0.32, 0);
    b.add('armor2', prism([[0, 0], [0.1, -0.02], [0.1, 0.02], [0, 0.05]], 0.5), 0, 0.31, 0.28);
    b.add(up ? 'trim' : 'frame', bbox(0.06, 0.05, 0.44, 0.015), 0, 0.52, -0.02);
    b.add('armor', prism([[0, 0], [-0.12, -0.14], [-0.08, -0.16], [0.04, -0.02]], 0.44), 0, 0.31, -0.25);
    if (!up) b.add('rust', box(0.14, 0.05, 0.02), -0.1, 0.41, 0.26, -0.3, 0, 0.2, false);
    else for (const sx of [1, -1]) b.add('glow', box(0.16, 0.014, 0.02), sx * 0.15, 0.345, 0.31, 0, 0, 0, false);
  });
  plate(g, pal, k + ':cheeks', V(0, 0.17, 0.08), tag('head.cheeks', 0), (b) => {
    for (const sx of [1, -1]) {
      b.add('armor', bbox(0.07, 0.22, 0.32, 0.015), sx * 0.24, 0.19, 0.03, 0, sx * 0.12, 0);
      b.add('glow', box(0.02, 0.12, 0.02), sx * 0.28, 0.19, 0.12, 0, 0, 0, false);
    }
    b.add('armor2', bbox(0.18, 0.1, 0.1, 0.02), 0, 0.12, 0.18);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.12, 0.012, 0.02), 0, 0.1 + i * 0.025, 0.235, 0, 0, 0, false);
  });
}

// ------------------------------------------------------------------ sentinel (surveillance / scout)
function sentinel(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.15, 0.17, 0.08, 14), 0, 0.04, 0);
    b.add(up ? 'trim' : 'inner', torus(0.16, 0.02, 5, 16), 0, 0.085, 0, Math.PI / 2, 0, 0, false);
    b.add('inner', sph(0.2, 12, 8), 0, 0.24, -0.02, 0, 0, 0, true, 1, 0.8, 1.05);
    b.add('frame', cylZ(0.11, 0.22, 14), 0, 0.24, 0.2);
    b.add('inner', cylZ(0.09, 0.03, 14), 0, 0.24, 0.315, 0, 0, 0, false);
    b.add('eye', cylZ(0.07, 0.03, 14), 0, 0.24, 0.325, 0, 0, 0, false);
  });
  plate(g, pal, k + ':shell', V(0, 0.32, -0.02), tag('head.shell', 1), (b) => {
    b.add('armor2', new THREE.SphereGeometry(0.245, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.25, -0.02, 0, 0, 0, true, 1, 0.9, 1.08);
    for (const z of [0.16, 0.27]) b.add(up ? 'trim' : 'frame', torus(0.118, 0.018, 5, 16), 0, 0.24, z, 0, 0, 0, false);
    b.add('armor', bbox(0.09, 0.1, 0.2, 0.015), 0.25, 0.24, 0.02);
    b.add('eye', cylZ(0.025, 0.02, 8), 0.25, 0.24, 0.125, 0, 0, 0, false);
    b.add('frame', cyl(0.015, 0.02, 0.2, 5), -0.08, 0.52, -0.1, 0, 0, 0, false);
    b.add('frame', box(0.14, 0.02, 0.02), -0.08, 0.6, -0.1, 0, 0, 0, false);
    b.add('eye', sph(0.022, 6, 4), -0.15, 0.6, -0.1, 0, 0, 0, false);
    if (!up) b.add('rust', box(0.12, 0.06, 0.02), -0.12, 0.36, 0.15, -0.4, 0, -0.3, false);
  });
}

// ------------------------------------------------------------------ lantern (scouts only)
function lantern(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('inner', cyl(0.18, 0.2, 0.3, 12), 0, 0.26, 0);
    b.add('eye', cylZ(0.13, 0.06, 16), 0, 0.27, 0.24, 0, 0, 0, false);
    b.add(up ? 'trim' : 'frame', torus(0.145, 0.028, 6, 16), 0, 0.27, 0.27);
  });
  plate(g, pal, k + ':cage', V(0, 0.3, 0), tag('head.cage', 1), (b) => {
    // open-front cylinder shell (back 3/4) + ring + cap + handle + front bars
    b.add('armor', new THREE.CylinderGeometry(0.27, 0.29, 0.34, 16, 1, false, Math.PI * 0.3, Math.PI * 1.4), 0, 0.25, 0);
    b.add(up ? 'trim' : 'frame', torus(0.285, 0.033, 5, 18), 0, 0.09, 0, Math.PI / 2);
    b.add('armor2', new THREE.SphereGeometry(0.27, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), up ? 0 : 0.02, 0.42, 0, 0, 0, up ? 0 : 0.08, true, 1, up ? 1 : 0.8, 1);
    for (let i = -2; i <= 2; i++) {
      if (!up && i === 1) continue;
      const a = i * 0.5;
      b.add(up ? 'trim' : 'frame', box(0.03, 0.42, 0.03), Math.sin(a) * 0.32, 0.27, Math.cos(a) * 0.32, 0, 0, !up && i === -1 ? 0.25 : 0);
    }
    b.add(up ? 'trim' : 'frame', torus(0.15, 0.028, 5, 12, Math.PI), 0, 0.6, 0, 0, 0, up ? 0 : 0.35);
  });
}

// ------------------------------------------------------------------ heavy (enforcer / juggernaut / guardian)
function heavy(g: THREE.Group, pal: Palette, k: string) {
  if (pal.tk === 'u') return heavyUpper(g, pal, k);
  if (pal.tk === 'm') return heavyMid(g, pal, k);
  return heavyLower(g, pal, k);
}

/** Upper heavy: sunk armoured dome with a central crest and a T-shaped glow visor in a round gorget. */
function heavyUpper(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.11, 0.13, 0.14, 10), 0, 0.07, 0);
    b.add('frame', sph(1, 12, 8), 0, 0.25, 0, 0, 0, 0, true, 0.14, 0.11, 0.13);
    b.add('eye', box(0.22, 0.03, 0.02), 0, 0.27, 0.14, 0, 0, 0, false);
    b.add('eye', box(0.03, 0.1, 0.02), 0, 0.22, 0.14, 0, 0, 0, false);
  });
  plate(g, pal, k + ':collar', V(0, 0.1, 0), tag('head.collar', 0), (b) => {
    b.add('armor2', cyl(0.3, 0.34, 0.2, 16), 0, 0.08, 0);
    b.add('rust', torus(0.3, 0.018, 5, 20), 0, 0.185, 0, Math.PI / 2, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor', sph(1, 10, 6), sx * 0.16, 0.18, 0.22, 0, sx * 0.4, 0, true, 0.12, 0.1, 0.05);
  });
  plate(g, pal, k + ':hood', V(0, 0.34, -0.02), tag('head.hood', 1), (b) => {
    b.add('armor', sph(1, 16, 10), 0, 0.33, -0.04, 0, 0, 0, true, 0.21, 0.15, 0.22);
    b.add('rust', box(0.06, 0.05, 0.38), 0, 0.46, -0.05);
    b.add('paint', box(0.025, 0.012, 0.3), 0, 0.49, -0.05, 0, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor2', bbox(0.06, 0.14, 0.26, 0.02), sx * 0.2, 0.28, -0.04);
  });
}

/** Mid heavy: boxy welding-hood with a slot, hazard collar, roof lamp. */
function heavyMid(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.11, 0.13, 0.14, 10), 0, 0.07, 0);
    b.add('frame', bbox(0.28, 0.18, 0.24, 0.025), 0, 0.25, 0);
    b.add('inner', bbox(0.24, 0.07, 0.1, 0.015), 0, 0.26, 0.15);
    b.add('eye', box(0.22, 0.03, 0.02), 0, 0.262, 0.205, 0, 0, 0, false);
  });
  plate(g, pal, k + ':collar', V(0, 0.1, 0), tag('head.collar', 0), (b) => {
    b.add('armor', bbox(0.66, 0.2, 0.6, 0.05), 0, 0.08, -0.02);
    b.add('hazard', box(0.62, 0.05, 0.02), 0, 0.12, 0.28, 0, 0, 0, false);
    b.add('inner', bbox(0.42, 0.03, 0.38, 0.01), 0, 0.185, -0.02, 0, 0, 0, false);
  });
  plate(g, pal, k + ':hood', V(0, 0.34, -0.02), tag('head.hood', 1), (b) => {
    b.add('armor2', bbox(0.38, 0.16, 0.36, 0.04), 0, 0.37, -0.03);
    b.add('armor', prism([[-0.2, 0], [0.24, 0], [0.26, 0.04], [-0.2, 0.08]], 0.4), 0, 0.29, 0);
    b.add('frame', bbox(0.12, 0.08, 0.1, 0.015), 0, 0.49, 0.06);
    b.add('lamp', cylZ(0.032, 0.02, 10), 0, 0.49, 0.115, 0, 0, 0, false);
  });
}

/** Lower heavy: the Phase 6 octagonal collar + hood (salvage). */
function heavyLower(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.11, 0.13, 0.14, 10), 0, 0.07, 0);
    b.add('frame', bbox(0.26, 0.17, 0.24, 0.025), 0, 0.25, 0);
    b.add('inner', bbox(0.22, 0.07, 0.1, 0.015), 0, 0.26, 0.15);
    b.add('eye', box(0.2, 0.03, 0.02), 0, 0.262, 0.205, 0, 0, 0, false);
  });
  // big octagonal collar: the top-view identity (body colour ring + hazard chevrons)
  plate(g, pal, k + ':collar', V(0, 0.1, 0), tag('head.collar', 0), (b) => {
    b.add('armor', cyl(0.32, 0.35, 0.2, 8), 0, 0.08, 0, 0, Math.PI / 8, 0);
    b.add('inner', cyl(0.22, 0.22, 0.03, 8), 0, 0.18, 0, 0, Math.PI / 8, 0, false);
    for (let i = 0; i < 8; i++) {
      if (i === 0) continue; // front stays clear (chin plates)
      const a = (i / 8) * Math.PI * 2;
      b.add('paint', box(0.1, 0.014, 0.06), Math.sin(a) * 0.275, 0.185, Math.cos(a) * 0.275, 0, a + 0.5, 0, false);
    }
    for (const sx of [1, -1]) b.add('armor2', bbox(0.2, 0.2, 0.06, 0.015), sx * 0.11, 0.2, 0.27, -0.2, sx * 0.35, 0);
    if (!up) b.add('rust', box(0.16, 0.03, 0.12), -0.22, 0.185, -0.18, 0, 0.6, 0, false);
  });
  // low hood over the sensor block
  plate(g, pal, k + ':hood', V(0, 0.34, -0.02), tag('head.hood', 1), (b) => {
    b.add('armor', bbox(0.34, 0.12, 0.34, 0.03), 0, 0.37, -0.03);
    b.add('armor2', prism([[-0.2, 0], [0.24, 0], [0.26, 0.04], [-0.2, 0.08]], 0.38), 0, 0.31, 0);
    for (const sx of [1, -1]) {
      b.add('armor', bbox(0.08, 0.17, 0.28, 0.02), sx * 0.19, 0.3, -0.03);
      for (let i = 0; i < 3; i++) b.add('inner', box(0.012, 0.025, 0.2), sx * 0.234, 0.25 + i * 0.045, -0.03, 0, 0, 0, false);
    }
    if (up) b.add('trim', box(0.4, 0.015, 0.02), 0, 0.34, 0.25, 0, 0, 0, false);
    else b.add('rust', box(0.12, 0.02, 0.12), 0.07, 0.435, 0.0, 0, 0.3, 0, false);
  });
}

