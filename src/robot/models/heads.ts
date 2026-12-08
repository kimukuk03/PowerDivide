import * as THREE from 'three';
import type { HeadKind } from '../contract';
import { V, bbox, box, cyl, cylX, cylZ, facet, facetX, facetY, flat, frameSeg, fsph, hash, part, plate, prism, sph, torus, type Bucket, type Palette } from './bodyKit';

/**
 * Role heads (Agent B). Origin = neck joint (rig `head` node at SOCKET_LAYOUT.head), face +Z,
 * +X = robot's left. Split into:
 *   - bare sensor head (inner frame, always stays): neck + sensor block
 *   - EYES (Phase 9 contract): every head puts its eye / visor / lens meshes under ONE child Object3D
 *     named exactly 'eyes', positioned at the eyes' centre. The rig's rig.expr.smile squashes that node
 *     vertically (happy-eye squint in cutscenes, src/robot/rig.ts applyExpr). Eyes are inner frame
 *     (they stay when the helmet plates fall).
 *   - outer head armour (zone 'headOuter'): helmet / shell plates that fall at damage stage 3
 *
 * Readability at game size (~20 px head, seen from 52° above): role = TOP silhouette + colour.
 *   worker  : lower = friendly binocular sensor head (two D-shaped lenses in deep sockets under a
 *             sloped brow plate, geared ear actuators, bent antenna); 2nd salvage variant = welder
 *             goggles; mid = industrial hard hat + caged visor bar (laborer: ear defenders + head lamp);
 *             upper = smooth helmet, wraparound visor
 *   heavy   : small hood sunk in a big collar (per tier)
 *   raider  : low forward wedge, red slash visor, swept blades + saw ridge
 *   scavenger: small camera box, asymmetric lens cluster, roll cage hoops, side lamp
 *   warden  : upper soldier - faceted military dome with brim, narrow visor slit, cheek guards
 *   sentinel: egg shell on a turret ring with one long lens barrel
 *   lantern : cylinder cage + big lens + carry handle (scouts only)
 * Phase 7 social heads:
 *   hood    : slum resident - cloth hood, two mismatched round lenses (warm, curious) + respirator
 *   welder  : mechanic - welding shield flipped UP over the brow, two round goggle lenses
 *   brute   : thug - wide low skull sunk forward, heavy underbite jaw, angled red slit, spike crest
 *   crest   : upper-city citizen - tall smooth oval head, swept-back fan crest, thin glow line face
 * No V-fins, no two-eyes-and-mouth faces, no emblems / text.
 */

/**
 * Phase 7 proportions: heads were 1.3x (toy-like big heads). Now per tier: lower 1.1, mid 1.04
 * (heavier body, relatively smaller head), upper 0.98 (tall refined humanoid). The neck joint
 * (SOCKET_LAYOUT.head) does not move.
 */
export const HEAD_SCALE = 1.1;
const TIER_HEAD_SCALE = { l: 1.1, m: 1.04, u: 0.98 } as const;

type HeadFn = (head: THREE.Group, pal: Palette, key: string) => void;

const HEADS: Record<HeadKind, HeadFn> = { worker, raider, scavenger, warden, sentinel, lantern, heavy, hood, welder, brute, crest };

export function buildHead(kind: HeadKind, pal: Palette): THREE.Group {
  const outer = new THREE.Group();
  const g = new THREE.Group();
  g.scale.setScalar(TIER_HEAD_SCALE[pal.tk] ?? HEAD_SCALE);
  outer.add(g);
  (HEADS[kind] ?? worker)(g, pal, `head9:${kind}:${pal.tk}`);
  return outer;
}

const tag = (id: string, order = 0) => ({ id, region: 'head' as const, zone: 'headOuter' as const, order });

/** Neck column + rotary ring (frame). */
function neck(b: Bucket, r = 0.07, h = 0.12) {
  b.add('frame', cyl(r, r * 1.2, h, 10), 0, h / 2, 0);
  b.add('inner', torus(r * 1.25, 0.02, 5, 12), 0, h * 0.45, 0, Math.PI / 2, 0, 0, false);
}

/**
 * Phase 9 eye node: everything the recipe adds lives under one child named 'eyes' whose origin is the
 * eyes' centre `c` (recipe coordinates are head space, like plate()). One merged segment.
 */
function eyes(g: THREE.Group, pal: Palette, key: string, c: THREE.Vector3, recipe: (b: Bucket) => void) {
  const e = part(g, pal, key + ':eyes', c, recipe);
  e.name = 'eyes';
  return e;
}

/** Unit faceted dome (upper hemisphere), scale per use: helmets / hard hats. */
const fdome = (ws = 10, hs = 4) => flat(new THREE.SphereGeometry(1, ws, hs, 0, Math.PI * 2, 0, Math.PI / 2));

/** D-shaped lens facing +Z (round top, flat bottom): squashed by the smile it becomes a happy arc. */
function lensD(r: number, d: number, flat = 0.4) {
  const a = Math.asin(flat);
  const s = new THREE.Shape();
  s.absarc(0, 0, r, -a, Math.PI + a, false);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 10 });
  g.translate(0, r * flat * 0.3, -d / 2);
  return g;
}

// ------------------------------------------------------------------ worker (player default / generic)
function worker(g: THREE.Group, pal: Palette, k: string) {
  if (pal.tk === 'u') return workerUpper(g, pal, k);
  if (pal.tk === 'm') return workerMid(g, pal, k);
  // lower: two salvage variants picked from the body colour (stable per robot type)
  if (hash(pal.look.bodyColor.toString(16)) % 2 === 1) return workerWelder(g, pal, k + ':w');
  return workerBinocular(g, pal, k);
}

/**
 * Lower variant A (player look): friendly binocular sensor head. Rounded-off block with two deep
 * lens sockets and big D lenses (warm, readable squint), sloped brow plate with a lamp, geared ear
 * actuators, bent whip antenna, jaw guard. Asymmetric salvage patches.
 */
function workerBinocular(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('frame', facet([[-0.15, 0.12], [0.15, 0.12], [0.16, 0.3], [0.12, 0.35], [-0.12, 0.35], [-0.16, 0.3]], 0.25, 0.03, { back: 0.02 }), 0, 0, 0.0);
    // twin lens sockets (deep tubes) under the brow
    for (const sx of [1, -1]) {
      b.add('inner', cylZ(0.068, 0.07, 12), sx * 0.075, 0.25, 0.13);
      b.add('trim', torus(0.068, 0.012, 4, 14), sx * 0.075, 0.25, 0.165, 0, 0, 0, false);
    }
    b.add('inner', box(0.05, 0.04, 0.03), 0, 0.25, 0.14, 0, 0, 0, false); // bridge
    b.gearJoint(0.05, 0.33, 0, 0.21, -0.02, 1, 'frame', 'trim'); // ear actuators
    b.hose('rubber', [V(0.1, 0.16, -0.1), V(0.15, 0.06, -0.13), V(0.1, -0.03, -0.1)], 0.016, 6);
  });
  eyes(g, pal, k, V(0, 0.25, 0.17), (b) => {
    for (const sx of [1, -1]) b.add('eye', lensD(0.05, 0.02), sx * 0.075, 0.25, 0.172);
  });
  // brow / cranium: sloped light roof + brow overhang + rear vent + lamp + antenna
  plate(g, pal, k + ':helm', V(0, 0.4, 0), tag('head.helm', 1), (b) => {
    b.add('armor2', facetX([[-0.22, 0.0], [0.2, 0.0], [0.24, 0.05], [0.1, 0.12], [-0.22, 0.12]], 0.4, 0.02), 0, 0.38, 0.0);
    b.add('armor', facetX([[-0.02, 0.0], [0.22, -0.02], [0.27, 0.03], [0.0, 0.05]], 0.42, 0.012), 0, 0.33, 0.0); // brow ledge
    b.add('frame', bbox(0.26, 0.12, 0.08, 0.02), 0, 0.32, -0.21);
    for (let i = 0; i < 3; i++) b.add('armor', box(0.2, 0.016, 0.02), 0, 0.29 + i * 0.035, -0.255, 0, 0, 0, false);
    b.add('frame', bbox(0.09, 0.06, 0.08, 0.012), -0.15, 0.46, 0.08);
    b.add('lamp', cylZ(0.026, 0.02, 8), -0.15, 0.46, 0.125, 0, 0, 0, false);
    b.add('frame', cyl(0.01, 0.014, 0.28, 4), 0.14, 0.6, -0.12, 0, 0, -0.18, false);
    b.add('rust', bbox(0.14, 0.02, 0.12, 0.006), 0.1, 0.47, 0.02, 0, 0.3, 0, false); // welded roof patch
  });
  // cheek plates + chin guard
  plate(g, pal, k + ':jaw', V(0, 0.16, 0.08), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor', facetX([[-0.12, 0.1], [0.12, 0.08], [0.16, 0.2], [-0.12, 0.3]], 0.05, 0.01), sx * 0.19, 0.0, 0.05, 0, sx * 0.15, 0);
    b.add('armor2', prism([[-0.04, 0], [0.1, 0], [0.15, 0.06], [-0.04, 0.09]], 0.22), 0, 0.06, 0.1);
  });
}

/** Lower variant B: welder-mask face with twin round goggles on a hinged visor, cable bundle. */
function workerWelder(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('frame', bbox(0.26, 0.22, 0.24, 0.03), 0, 0.23, 0);
    for (const sx of [1, -1]) b.add('inner', cylZ(0.065, 0.08, 10), sx * 0.075, 0.25, 0.15);
    b.hinge(0.05, 0.34, 0, 0.3, -0.02, 'frame', 'inner');
    b.hose('rubber', [V(0.1, 0.18, -0.1), V(0.16, 0.06, -0.14), V(0.1, -0.04, -0.1)], 0.018, 6);
  });
  eyes(g, pal, k, V(0, 0.25, 0.195), (b) => {
    for (const sx of [1, -1]) b.add('eye', lensD(0.046, 0.02, 0.3), sx * 0.075, 0.25, 0.196);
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

/** Mid: industrial hard-hat helmet, caged visor bar, respirator; laborer adds ear defenders + head lamp. */
function workerMid(g: THREE.Group, pal: Palette, k: string) {
  const lab = pal.look.outfit === 'laborer';
  const kk = k + (lab ? ':lab' : '');
  frameSeg(g, pal, kk + ':frame', (b) => {
    neck(b, 0.08, 0.12);
    b.add('frame', facet([[-0.16, 0.12], [0.16, 0.12], [0.17, 0.32], [-0.17, 0.32]], 0.26, 0.025, { back: 0.02 }), 0, 0, 0);
    b.add('inner', bbox(0.32, 0.08, 0.08, 0.015), 0, 0.26, 0.13);
    // respirator block under the visor (filter canisters left / right)
    b.add('frame', bbox(0.16, 0.07, 0.07, 0.015), 0, 0.15, 0.13);
    for (const sx of [1, -1]) b.add('trim', cylZ(0.03, 0.05, 8), sx * 0.1, 0.15, 0.14, 0, sx * 0.4, 0);
    b.hinge(0.055, 0.36, 0, 0.21, -0.02, 'frame', 'inner');
    if (lab) for (const sx of [1, -1]) {
      b.add('accent', cylX(0.07, 0.06, 12), sx * 0.2, 0.24, 0.0); // ear defenders
      b.add('rubber', cylX(0.05, 0.07, 10), sx * 0.2, 0.24, 0.0, 0, 0, 0, false);
    }
  });
  eyes(g, pal, kk, V(0, 0.262, 0.175), (b) => {
    b.add('eye', box(0.28, 0.038, 0.02), 0, 0.262, 0.175);
  });
  plate(g, pal, kk + ':helm', V(0, 0.42, 0), tag('head.helm', 1), (b) => {
    b.add('armor2', fdome(10, 4), 0, 0.37, -0.02, 0, 0, 0, true, 0.26, 0.17, 0.28);
    b.add('hazard', cyl(0.29, 0.3, 0.04, 12), 0, 0.37, 0, 0, 0, 0, false);
    b.add('armor', facetX([[-0.28, 0], [0.3, 0], [0.3, 0.025], [-0.28, 0.06]], 0.07, 0.012), 0, 0.5, -0.02); // ridge
    b.add('armor2', facetX([[0.18, -0.01], [0.36, -0.04], [0.36, 0.0], [0.18, 0.03]], 0.5, 0.01), 0, 0.37, 0.0); // brim
    // visor cage bars
    for (const x of [-0.08, 0, 0.08]) b.add('trim', box(0.014, 0.12, 0.014), x, 0.27, 0.215, 0, 0, 0, false);
    b.add('trim', box(0.3, 0.014, 0.014), 0, 0.33, 0.21, 0, 0, 0, false);
    if (lab) {
      b.add('frame', bbox(0.1, 0.07, 0.09, 0.015), 0, 0.47, 0.18);
      b.add('lamp', cylZ(0.034, 0.02, 10), 0, 0.47, 0.23, 0, 0, 0, false);
    } else for (const sx of [1, -1]) {
      b.add('frame', bbox(0.09, 0.07, 0.09, 0.015), sx * 0.17, 0.44, 0.2);
      b.add('lamp', cylZ(0.03, 0.02, 10), sx * 0.17, 0.44, 0.25, 0, 0, 0, false);
    }
  });
  plate(g, pal, kk + ':jaw', V(0, 0.17, 0.08), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor', facetX([[-0.14, 0.08], [0.14, 0.1], [0.14, 0.3], [-0.14, 0.32]], 0.07, 0.015), sx * 0.22, 0.0, 0.04);
  });
}

/** Upper: smooth helmet, wraparound visor, swept cheek fins (no face). */
function workerUpper(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.07, 0.12);
    b.add('frame', sph(1, 12, 8), 0, 0.24, 0, 0, 0, 0, true, 0.15, 0.12, 0.15);
    b.add('inner', cyl(0.17, 0.17, 0.07, 16), 0, 0.26, 0.02);
  });
  eyes(g, pal, k, V(0, 0.265, 0.02), (b) => {
    b.add('eye', cyl(0.172, 0.172, 0.03, 16), 0, 0.265, 0.02);
  });
  plate(g, pal, k + ':helm', V(0, 0.38, -0.02), tag('head.helm', 1), (b) => {
    b.add('armor', sph(1, 16, 10), 0, 0.33, -0.03, 0, 0, 0, true, 0.23, 0.2, 0.27);
    b.add('rust', box(0.05, 0.03, 0.4), 0, 0.52, -0.05, 0, 0, 0, false);
    b.add('paint', box(0.02, 0.012, 0.3), 0.08, 0.5, -0.04, 0, 0, -0.3, false);
  });
  plate(g, pal, k + ':jaw', V(0, 0.18, 0.06), tag('head.jaw', 0), (b) => {
    for (const sx of [1, -1]) b.add('armor2', prism([[-0.12, 0], [0.14, 0.04], [0.1, 0.12], [-0.12, 0.16]], 0.05), sx * 0.2, 0.12, 0.02, 0, sx * 0.2, 0);
    b.add('armor', sph(1, 12, 6), 0, 0.14, 0.12, 0, 0, 0, true, 0.12, 0.06, 0.1);
  });
}

// ------------------------------------------------------------------ raider (pack hunter)
function raider(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.06, 0.08);
    b.add('frame', facet([[-0.1, 0.07], [0.1, 0.07], [0.11, 0.17], [-0.11, 0.19]], 0.26, 0.02), 0, 0, 0.03);
    b.add('inner', bbox(0.16, 0.06, 0.1, 0.015), 0, 0.14, 0.18);
    b.hinge(0.04, 0.26, 0, 0.12, -0.05, 'frame', 'inner');
  });
  // aggressive slash visor (angled, narrow); the skull plate carries a second red slash above
  eyes(g, pal, k, V(0, 0.145, 0.235), (b) => {
    for (const sx of [1, -1]) b.add('eye', box(0.075, 0.022, 0.02), sx * 0.045, 0.145, 0.235, 0, 0, sx * 0.22);
  });
  plate(g, pal, k + ':skull', V(0, 0.2, 0), tag('head.skull', 1), (b) => {
    b.add('armor', facetX([[-0.26, 0], [0.3, 0], [0.36, 0.05], [0.04, 0.22], [-0.26, 0.24]], 0.44, 0.02), 0, 0.08, 0);
    b.add('inner', box(0.34, 0.035, 0.03), 0, 0.235, 0.19, 0.53, 0, 0, false);
    b.add('eye', box(0.3, 0.018, 0.02), 0, 0.242, 0.2, 0.53, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor2', prism([[-0.36, 0], [0.12, 0], [-0.36, 0.07]], 0.03, 0.005), sx * 0.235, 0.16, -0.04, 0, 0, -sx * 0.25);
    b.add('frame', box(0.03, 0.04, 0.3), 0, 0.33, -0.1);
    for (let i = 0; i < 4; i++) b.add('frame', new THREE.ConeGeometry(0.035, 0.1, 4), 0, 0.38, -0.22 + i * 0.08, -0.5, 0, 0, false);
    b.add('paint', box(0.09, 0.014, 0.38), 0.06, 0.315, -0.05, 0, 0.5, 0, false);
    if (!up) b.add('rust', box(0.13, 0.02, 0.15), -0.12, 0.29, -0.08, 0.05, 0.3, 0, false);
    else b.add('trim', box(0.45, 0.012, 0.02), 0, 0.17, 0.33, 0, 0, 0, false);
    // Phase 9 hunter silhouette: long ram prow ahead of the visor, two swept tail fins (top view: arrowhead)
    b.add('armor2', facetX([[0.28, 0.0], [0.5, 0.04], [0.48, 0.07], [0.28, 0.1]], 0.1, 0.01), 0, 0.0, 0); // (below the visor line)
    for (const sx of [1, -1]) b.add('armor', facetX([[-0.2, 0], [-0.46, 0.1], [-0.5, 0.16], [-0.24, 0.1]], 0.025, 0.005), sx * 0.12, 0.28, 0, 0, sx * 0.3, sx * 0.2);
    b.add('frame', cylZ(0.03, 0.2, 8), -0.2, 0.2, 0.18);
    b.add('eye', cylZ(0.022, 0.02, 8), -0.2, 0.2, 0.285, 0, 0, 0, false); // range-finder tube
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
    // asymmetric sensor cluster housings: big lens, small lens, IR dot (a tool, not a face)
    b.add('frame', cylZ(0.1, 0.1, 14), 0.06, 0.24, 0.15);
    b.add('frame', cylZ(0.045, 0.08, 10), -0.11, 0.29, 0.14);
  });
  eyes(g, pal, k, V(0, 0.24, 0.2), (b) => {
    b.add('eye', cylZ(0.075, 0.03, 14), 0.06, 0.24, 0.205);
    b.add('eye', cylZ(0.032, 0.02, 10), -0.11, 0.29, 0.185);
    b.add('eye', cylZ(0.022, 0.03, 8), -0.11, 0.18, 0.15);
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
    // Phase 9 salvager silhouette: tilted scavenged dish on a mast (top view: a big disc) + periscope
    b.add('rod', cyl(0.014, 0.014, 0.2, 5), 0.1, 0.62, -0.16, 0, 0, 0.15, false);
    b.add('armor2', new THREE.SphereGeometry(0.17, 10, 3, 0, Math.PI * 2, 0, Math.PI * 0.32), 0.12, 0.74, -0.16, -0.7, 0, 0.3, true, 1, 1, 1);
    b.add('frame', cyl(0.012, 0.012, 0.14, 4), 0.14, 0.8, -0.12, -0.7, 0, 0.3, false);
  });
  plate(g, pal, k + ':probe', V(-0.16, 0.47, -0.05), tag('head.probe', 0), (b) => {
    b.add('rod', cyl(0.012, 0.012, 0.22, 4), -0.16, 0.45, -0.12, 0.6, 0, 0, false);
    b.add('rod', cyl(0.012, 0.012, 0.16, 4), -0.16, 0.5, 0.0, -0.9, 0, 0, false);
    b.add('frame', box(0.05, 0.03, 0.03), -0.16, 0.45, 0.07);
  });
}

// ------------------------------------------------------------------ warden (upper soldier)
/** Faceted military helmet: dome + brim + narrow visor slit, symmetric cheek guards, nape plate. */
function warden(g: THREE.Group, pal: Palette, k: string) {
  const up = pal.up;
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.08, 0.1);
    b.add('frame', facet([[-0.15, 0.12], [0.15, 0.12], [0.15, 0.32], [-0.15, 0.32]], 0.28, 0.025, { back: 0.02 }), 0, 0, 0);
    b.add('inner', box(0.34, 0.07, 0.06), 0, 0.245, 0.15);
    b.hinge(0.05, 0.36, 0, 0.2, -0.02, 'frame', 'inner');
  });
  eyes(g, pal, k, V(0, 0.247, 0.185), (b) => {
    b.add('eye', box(0.3, 0.022, 0.02), 0, 0.247, 0.185);
    b.add('eye', box(0.022, 0.05, 0.02), 0, 0.225, 0.185); // T-stem sensor
  });
  plate(g, pal, k + ':helmet', V(0, 0.38, 0), tag('head.helmet', 1), (b) => {
    b.add('armor', fdome(12, 4), 0, 0.31, -0.01, 0, 0, 0, true, 0.27, 0.22, 0.29);
    b.add('armor2', facetY([[-0.29, -0.3], [0.29, -0.3], [0.31, 0.2], [0.22, 0.34], [-0.22, 0.34], [-0.31, 0.2]], 0.05, 0.015), 0, 0.32, 0); // brim
    b.add(up ? 'trim' : 'frame', facetX([[-0.24, -0.025], [0.22, -0.025], [0.18, 0.03], [-0.2, 0.03]], 0.06, 0.012), 0, 0.53, -0.02); // crest ridge
    b.add('armor', facetX([[0, 0], [-0.12, -0.14], [-0.08, -0.16], [0.04, -0.02]], 0.44, 0.012), 0, 0.31, -0.25); // nape
    if (!up) b.add('rust', box(0.14, 0.05, 0.02), -0.1, 0.41, 0.26, -0.3, 0, 0.2, false);
    else for (const sx of [1, -1]) b.add('glow', box(0.16, 0.014, 0.02), sx * 0.15, 0.345, 0.32, 0, 0, 0, false);
  });
  plate(g, pal, k + ':cheeks', V(0, 0.17, 0.08), tag('head.cheeks', 0), (b) => {
    for (const sx of [1, -1]) {
      b.add('armor', facetX([[-0.16, 0.08], [0.16, 0.1], [0.12, 0.3], [-0.16, 0.3]], 0.07, 0.015), sx * 0.24, 0.0, 0.03, 0, sx * 0.12, 0);
      b.add('glow', box(0.02, 0.12, 0.02), sx * 0.28, 0.19, 0.12, 0, 0, 0, false);
    }
    b.add('armor2', facet([[-0.09, 0.07], [0.09, 0.07], [0.06, 0.17], [-0.06, 0.17]], 0.1, 0.02), 0, 0.0, 0.18);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.1, 0.012, 0.02), 0, 0.09 + i * 0.025, 0.235, 0, 0, 0, false);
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
  });
  eyes(g, pal, k, V(0, 0.24, 0.325), (b) => {
    b.add('eye', cylZ(0.07, 0.03, 14), 0, 0.24, 0.325);
  });
  plate(g, pal, k + ':shell', V(0, 0.32, -0.02), tag('head.shell', 1), (b) => {
    b.add('armor2', new THREE.SphereGeometry(0.245, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.25, -0.02, 0, 0, 0, true, 1, 0.9, 1.08);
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
    b.add(up ? 'trim' : 'frame', torus(0.145, 0.028, 6, 16), 0, 0.27, 0.27);
  });
  eyes(g, pal, k, V(0, 0.27, 0.24), (b) => {
    b.add('eye', cylZ(0.13, 0.06, 16), 0, 0.27, 0.24);
  });
  plate(g, pal, k + ':cage', V(0, 0.3, 0), tag('head.cage', 1), (b) => {
    b.add('armor', new THREE.CylinderGeometry(0.27, 0.29, 0.34, 14, 1, false, Math.PI * 0.3, Math.PI * 1.4), 0, 0.25, 0);
    b.add(up ? 'trim' : 'frame', torus(0.285, 0.033, 5, 18), 0, 0.09, 0, Math.PI / 2);
    b.add('armor2', new THREE.SphereGeometry(0.27, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), up ? 0 : 0.02, 0.42, 0, 0, 0, up ? 0 : 0.08, true, 1, up ? 1 : 0.8, 1);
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
  });
  eyes(g, pal, k, V(0, 0.25, 0.14), (b) => {
    b.add('eye', box(0.22, 0.03, 0.02), 0, 0.27, 0.14);
    b.add('eye', box(0.03, 0.1, 0.02), 0, 0.22, 0.14);
  });
  plate(g, pal, k + ':collar', V(0, 0.1, 0), tag('head.collar', 0), (b) => {
    b.add('armor2', cyl(0.3, 0.34, 0.2, 12), 0, 0.08, 0);
    b.add('rust', torus(0.3, 0.018, 4, 16), 0, 0.185, 0, Math.PI / 2, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor', fsph(8, 5), sx * 0.16, 0.18, 0.22, 0, sx * 0.4, 0, true, 0.12, 0.1, 0.05);
  });
  plate(g, pal, k + ':hood', V(0, 0.34, -0.02), tag('head.hood', 1), (b) => {
    b.add('armor', fsph(12, 7), 0, 0.33, -0.04, 0, 0, 0, true, 0.21, 0.15, 0.22);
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
  });
  eyes(g, pal, k, V(0, 0.262, 0.205), (b) => {
    b.add('eye', box(0.22, 0.03, 0.02), 0, 0.262, 0.205);
  });
  plate(g, pal, k + ':collar', V(0, 0.1, 0), tag('head.collar', 0), (b) => {
    b.add('armor', facet([[-0.33, -0.1], [0.33, -0.1], [0.33, 0.06], [0.26, 0.1], [-0.26, 0.1], [-0.33, 0.06]], 0.6, 0.04, { back: 0.03 }), 0, 0.08, -0.02);
    b.add('hazard', box(0.62, 0.05, 0.02), 0, 0.12, 0.28, 0, 0, 0, false);
    b.add('inner', bbox(0.42, 0.03, 0.38, 0.01), 0, 0.185, -0.02, 0, 0, 0, false);
  });
  plate(g, pal, k + ':hood', V(0, 0.34, -0.02), tag('head.hood', 1), (b) => {
    b.add('armor2', facet([[-0.19, -0.08], [0.19, -0.08], [0.19, 0.04], [0.13, 0.08], [-0.13, 0.08], [-0.19, 0.04]], 0.36, 0.03, { back: 0.02 }), 0, 0.37, -0.03);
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
  });
  eyes(g, pal, k, V(0, 0.262, 0.205), (b) => {
    b.add('eye', box(0.2, 0.03, 0.02), 0, 0.262, 0.205);
  });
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

// ================================================================== Phase 7 social heads
/** Open-front shell (sphere minus a front wedge of half-angle `open` rad), radius 1: scale per use. */
const openShell = (open: number, theta = Math.PI * 0.62, ws = 14, hs = 8) =>
  new THREE.SphereGeometry(1, ws, hs, Math.PI / 2 + open, Math.PI * 2 - open * 2, 0, theta);

// ------------------------------------------------------------------ hood (slum resident)
/** Soft cloth hood over a small sensor face: two mismatched round lenses (warm, curious) + respirator. */
function hood(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.06, 0.1);
    b.add('frame', bbox(0.22, 0.2, 0.22, 0.05), 0, 0.22, 0);
    b.add('inner', cylZ(0.06, 0.06, 12), 0.05, 0.255, 0.1);
    b.add('inner', cylZ(0.045, 0.06, 12), -0.055, 0.25, 0.1);
    // respirator filter + intake ribs (a tool, not a mouth)
    b.add('frame', cylZ(0.045, 0.07, 10), -0.02, 0.14, 0.12, 0.25, 0, 0);
    b.add('inner', cylZ(0.035, 0.02, 10), -0.02, 0.13, 0.16, 0.25, 0, 0, false);
    b.hinge(0.035, 0.27, 0, 0.2, -0.02, 'frame', 'inner');
    b.hose('rubber', [V(0.05, 0.12, 0.12), V(0.12, 0.06, 0.05), V(0.1, 0.0, -0.06)], 0.014, 6);
  });
  eyes(g, pal, k, V(0, 0.255, 0.135), (b) => {
    b.add('eye', lensD(0.042, 0.02, 0.35), 0.05, 0.255, 0.136);
    b.add('eye', lensD(0.031, 0.02, 0.35), -0.055, 0.25, 0.136);
  });
  // cloth hood (Phase 8): closed rounded crown with a soft brim over the lenses, open sides falling to
  // a wrapped scarf
  plate(g, pal, k + ':hood', V(0, 0.3, -0.04), tag('head.hood', 1), (b) => {
    const crown = (r: number) => new THREE.SphereGeometry(r, 14, 5, 0, Math.PI * 2, 0, Math.PI * 0.36);
    const side = (open: number) => new THREE.SphereGeometry(1, 14, 4, Math.PI / 2 + open, Math.PI * 2 - open * 2, Math.PI * 0.34, Math.PI * 0.3);
    b.add('cloth', crown(1), 0, 0.23, -0.03, 0.22, 0, 0, true, 0.215, 0.26, 0.24);
    b.add('inner', crown(1), 0, 0.23, -0.03, 0.22, 0, 0, false, -0.2, 0.245, 0.225); // lining (mirrored = inward)
    b.add('cloth', side(0.75), 0, 0.23, -0.03, 0.12, 0, 0, true, 0.215, 0.27, 0.24);
    b.add('inner', side(0.78), 0, 0.23, -0.03, 0.12, 0, 0, false, -0.2, 0.255, 0.225);
    b.add('cloth2', torus(0.17, 0.026, 5, 12, Math.PI * 0.9), 0, 0.33, 0.1, 0.55, 0, Math.PI * 0.05, false, 1.1, 0.55, 1); // rolled brim
    b.add('cloth', sph(1, 8, 5), 0, 0.3, -0.24, 0.5, 0, 0, true, 0.13, 0.11, 0.06);
    b.add('cloth2', torus(0.15, 0.045, 6, 14), 0, 0.07, 0.0, Math.PI / 2, 0, 0, false, 1.05, 1, 1);
    b.add('cloth2', torus(0.14, 0.035, 6, 14), 0, 0.11, 0.01, Math.PI / 2 + 0.15, 0, 0, false, 1, 1, 1);
    b.add('cloth2', prism([[0.0, 0.02], [0.05, 0.0], [0.07, -0.22], [0.02, -0.24]], 0.08, 0.006), 0.09, 0.04, 0.11, 0, 0, 0.18);
    b.add('cloth', prism([[0.06, 0.02], [-0.22, 0.06], [-0.3, -0.16], [0.02, -0.12]], 0.46, 0.008), 0, 0.12, -0.04);
    b.add('cloth2', box(0.1, 0.09, 0.012), 0.15, 0.33, 0.04, 0, 0.9, 0.2, false); // stitched patch
  });
  // scrap half-mask under the lenses (metal)
  plate(g, pal, k + ':mask', V(0, 0.13, 0.1), tag('head.mask', 0), (b) => {
    b.add('armor', prism([[-0.04, 0], [0.1, 0.01], [0.12, 0.08], [-0.04, 0.1]], 0.26, 0.008), 0, 0.08, 0.06);
    b.bolts('trim', [[0.1, 0.14, 0.17], [-0.1, 0.13, 0.17]], 'z', 0.013);
  });
}

// ------------------------------------------------------------------ welder (mechanic)
/** Welding shield flipped up over the brow, round goggle lenses, leather back flap, hinge knobs. */
function welder(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b);
    b.add('frame', bbox(0.26, 0.21, 0.24, 0.04), 0, 0.22, 0);
    for (const sx of [1, -1]) b.add('frame', cylZ(0.062, 0.07, 12), sx * 0.07, 0.25, 0.12);
    b.add('rubber', torus(0.135, 0.016, 4, 14), 0, 0.25, 0.0, Math.PI / 2, 0, 0, false, 1, 1.05, 1); // goggle strap
    b.add('inner', bbox(0.14, 0.06, 0.05, 0.01), 0, 0.15, 0.12);
    b.gearJoint(0.042, 0.36, 0, 0.3, -0.01, -1, 'frame', 'trim');
  });
  eyes(g, pal, k, V(0, 0.25, 0.158), (b) => {
    for (const sx of [1, -1]) b.add('eye', lensD(0.046, 0.02, 0.3), sx * 0.07, 0.25, 0.159);
  });
  // the shield: flat slab raised on two side arms, dark glass window facing the sky (top-view identity)
  plate(g, pal, k + ':shield', V(0, 0.42, 0.08), tag('head.shield', 1), (b) => {
    b.add('armor', facet([[-0.19, -0.17], [0.19, -0.17], [0.2, 0.13], [0.14, 0.17], [-0.14, 0.17], [-0.2, 0.13]], 0.045, 0.012, { back: 0.008 }), 0, 0.45, 0.08, -Math.PI / 2 - 0.38, 0, 0);
    b.add('armor2', bbox(0.3, 0.03, 0.1, 0.008), 0, 0.5, 0.0, -0.38, 0, 0);
    b.add('inner', box(0.22, 0.012, 0.09), 0, 0.483, 0.13, -0.38, 0, 0, false);
    b.add('glow', box(0.18, 0.012, 0.05), 0, 0.486, 0.13, -0.38, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor2', box(0.025, 0.16, 0.05), sx * 0.2, 0.37, 0.05, -0.55, 0, 0);
    b.add('paint', box(0.39, 0.012, 0.04), 0, 0.42, 0.24, -0.38, 0, 0, false);
  });
  plate(g, pal, k + ':flap', V(0, 0.2, -0.13), tag('head.flap', 0), (b) => {
    b.add('cloth', bbox(0.32, 0.24, 0.03, 0.01), 0, 0.2, -0.14, 0.15, 0, 0);
    for (const sx of [1, -1]) b.add('cloth', bbox(0.03, 0.2, 0.18, 0.008), sx * 0.16, 0.2, -0.06);
  });
}

// ------------------------------------------------------------------ brute (thug)
/** Wide low skull sunk forward, heavy underbite jaw with teeth, angled red slit, spike crest. */
function brute(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.08, 0.08);
    b.add('frame', facet([[-0.16, 0.08], [0.16, 0.08], [0.17, 0.2], [-0.17, 0.22]], 0.26, 0.025), 0, 0, 0.04);
    b.add('inner', box(0.27, 0.06, 0.05), 0, 0.17, 0.16);
    b.hinge(0.045, 0.38, 0, 0.11, -0.02, 'frame', 'inner');
  });
  // a frowning V of two slits under the brow bar
  eyes(g, pal, k, V(0, 0.172, 0.19), (b) => {
    for (const sx of [1, -1]) b.add('eye', box(0.1, 0.024, 0.02), sx * 0.058, 0.172, 0.19, 0, 0, -sx * 0.2);
  });
  plate(g, pal, k + ':skull', V(0, 0.24, 0), tag('head.skull', 1), (b) => {
    b.add('armor', facetX([[-0.2, 0], [0.16, 0], [0.24, 0.04], [0.2, 0.1], [0.02, 0.16], [-0.2, 0.13]], 0.44, 0.02), 0, 0.2, 0);
    b.add('armor2', facetX([[0, 0], [0.07, 0.01], [0.07, 0.04], [0, 0.06]], 0.46, 0.01), 0, 0.2, 0.18); // brow bar
    for (let i = 0; i < 5; i++) b.add('trim', new THREE.ConeGeometry(0.03 + i * 0.006, 0.1 + i * 0.025, 5), 0, 0.37 + i * 0.008, 0.12 - i * 0.075, -0.45, 0, 0);
    b.add('paint', box(0.06, 0.014, 0.34), 0.08, 0.355, -0.02, 0.1, 0.45, 0, false);
    b.add('paint', box(0.06, 0.014, 0.3), -0.1, 0.345, -0.04, 0.1, 0.45, 0, false);
    b.bolts('trim', [[0.21, 0.26, 0.05], [-0.21, 0.26, 0.05]], 'x', 0.016);
    // Phase 9 brawler silhouette: two bent exhaust "horns" sweeping up and out of the skull sides
    for (const sx of [1, -1]) b.hose('frame', [V(sx * 0.2, 0.26, -0.02), V(sx * 0.32, 0.32, -0.04), V(sx * 0.36, 0.46, -0.02), V(sx * 0.32, 0.56, 0.04)], 0.032, 8);
  });
  plate(g, pal, k + ':jaw', V(0, 0.07, 0.12), tag('head.jaw', 0), (b) => {
    b.add('armor2', facet([[-0.21, -0.05], [0.21, -0.05], [0.19, 0.05], [-0.19, 0.05]], 0.22, 0.02, { back: 0.01 }), 0, 0.06, 0.12, -0.08, 0, 0);
    for (let i = 0; i < 4; i++) b.add('rod', new THREE.ConeGeometry(0.018, 0.05, 4), -0.09 + i * 0.06, 0.13, 0.21, 0, 0, 0, false);
    for (const sx of [1, -1]) b.add('armor', bbox(0.06, 0.12, 0.2, 0.012), sx * 0.22, 0.1, 0.06);
    // welded bar cage over the face (fighter's guard)
    for (const x of [-0.1, 0, 0.1]) b.add('rod', box(0.016, 0.16, 0.016), x, 0.17, 0.25, -0.15, 0, 0, false);
    b.add('rod', box(0.34, 0.016, 0.016), 0, 0.24, 0.245, 0, 0, 0, false);
  });
}

// ------------------------------------------------------------------ crest (upper-city citizen)
/** Tall smooth oval head, open-faced shell with gold rim, swept-back fan crest, thin glow line. */
function crest(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    neck(b, 0.055, 0.15);
    b.add('frame', sph(1, 14, 10), 0, 0.28, 0.01, 0, 0, 0, true, 0.13, 0.17, 0.15);
    b.add('inner', sph(1, 14, 8), 0, 0.28, 0.05, 0, 0, 0, false, 0.115, 0.13, 0.12);
    b.add('glow', box(0.012, 0.08, 0.012), 0, 0.2, 0.15, 0.3, 0, 0, false);
    b.add('gold', torus(0.075, 0.012, 4, 14), 0, 0.12, 0, Math.PI / 2, 0, 0, false);
  });
  eyes(g, pal, k, V(0, 0.29, 0.165), (b) => {
    b.add('eye', box(0.17, 0.012, 0.02), 0, 0.29, 0.165);
  });
  plate(g, pal, k + ':shell', V(0, 0.33, -0.03), tag('head.shell', 1), (b) => {
    b.add('armor', openShell(0.75, Math.PI * 0.7, 16, 10), 0, 0.27, -0.01, 0, 0, 0, true, 0.16, 0.21, 0.19);
    b.add('gold', torus(1, 0.012, 4, 20), 0, 0.27, -0.01, Math.PI / 2, 0, 0, false, 0.162, 0.192, 1);
    for (const sx of [1, -1]) b.add('armor2', sph(1, 10, 8), sx * 0.15, 0.25, 0.0, 0, 0, 0, true, 0.04, 0.09, 0.08); // ear discs
  });
  plate(g, pal, k + ':crest', V(0, 0.48, -0.12), tag('head.crest', 0), (b) => {
    b.add('armor2', prism([[0.06, 0], [-0.24, 0.2], [-0.38, 0.2], [-0.12, -0.02]], 0.03, 0.006), 0, 0.42, 0.02);
    b.add('gold', prism([[0.06, 0.005], [-0.24, 0.205], [-0.3, 0.205], [-0.02, 0.0]], 0.036, 0.004), 0, 0.425, 0.02);
    for (const sx of [1, -1]) b.add('armor', prism([[0.04, 0], [-0.2, 0.13], [-0.3, 0.12], [-0.1, -0.02]], 0.022, 0.005), sx * 0.06, 0.4, -0.01, 0, 0, -sx * 0.3);
    b.add('paint', box(0.02, 0.012, 0.16), 0, 0.5, 0.07, -0.5, 0, 0, false);
    // Phase 9 upper-city status ring: a thin gold halo standing behind the head on a stalk
    b.add('gold', torus(0.2, 0.014, 4, 24), 0, 0.42, -0.2, 0.35, 0, 0, false);
    b.add('gold', box(0.016, 0.16, 0.016), 0, 0.3, -0.17, 0.35, 0, 0, false);
  });
}

