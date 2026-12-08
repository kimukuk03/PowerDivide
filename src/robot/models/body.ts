import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../layout';
import type { RobotLook, TorsoKind } from '../contract';
import { Palette, V, bbox, box, cyl, cylX, cylZ, frameSeg, plate, prism, slab, sph, torus, type Bucket } from './bodyKit';
import { buildHead } from './heads';

/**
 * Torso + head models (body art; Phase 6.1 art pass).
 *
 * Contract:
 * - torso origin = waist (the rig's `spine` node); sockets (SOCKET_LAYOUT) are joint CENTRES:
 *   shoulders (±0.62, 0.74, 0), head/neck (0, 0.98, 0), core (0, 0.42, 0.30), back (0, 0.45, -0.30).
 *   Armour may extend beyond them; the bare frame must still visibly connect every socket.
 * - head origin = neck joint (placed by the rig at SOCKET_LAYOUT.head). Face +Z.
 * - coreMat: the chest core glow material (rig drives its colour from battery).
 * - manipulator: small maintenance arm folded on the back (A animates it while grafting). Root is
 *   positioned in torso space; joints rotate about X; tip = welding point.
 *
 * Phase 6.1 design: skinny skeleton vs bulky armour, and a different construction per tier.
 * - INNER FRAME (never tagged, always stays): vertebra spine, elliptic rib hoops + twin sternum bars,
 *   shoulder yoke with actuator housings at the arm sockets, neck column, core housing, waist bearing,
 *   back mount bracket, pistons. Lower = pipes, cables, junk battery; mid = gearbox waist, roll bar
 *   with work lights; upper = slim waist, tidy spine, glow strips.
 * - OUTER ARMOUR (tagArmor, one group per plate): collar (chestOuter), chest.L / chest.R (chest),
 *   back (back), shoulder.L / shoulder.R (shoulder), abdomen + skirt (pelvis).
 *   lower: scrap sheets bolted at odd angles over a crude block, half oil-drum pauldron vs stacked
 *          bent sheets, strapped gas bottle on the back, weld beads, rust (asymmetric).
 *   mid:   thick chamfered work-machine blocks, hazard stripes, grille, work lamps, power pack with
 *          radiator + exhaust stacks.
 *   upper: curved pectoral / dome shells (ellipsoids), segmented abdomen lames over a slim waist,
 *          graphite inlays, role-colour accents, eye-colour glow slits.
 */
export interface Manipulator {
  root: THREE.Object3D;
  joints: THREE.Object3D[];
  tip: THREE.Object3D;
}

export interface BodyModel {
  torso: THREE.Group;
  head: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  manipulator: Manipulator | null;
}

interface TorsoDims {
  /** Bare rib cage width. */
  cw: number;
  chestW: number;
  chestH: number;
  chestD: number;
  padW: number;
  padH: number;
  padD: number;
  padX: number;
  padY: number;
  /** Frame thickness multiplier. */
  k: number;
  skirt: boolean;
}

export const TORSO_DIMS: Record<TorsoKind, TorsoDims> = {
  light: { cw: 0.4, chestW: 0.86, chestH: 0.36, chestD: 0.52, padW: 0.38, padH: 0.22, padD: 0.5, padX: 0.74, padY: 0.95, k: 0.9, skirt: false },
  std: { cw: 0.46, chestW: 1.02, chestH: 0.42, chestD: 0.62, padW: 0.48, padH: 0.28, padD: 0.62, padX: 0.78, padY: 0.97, k: 1, skirt: true },
  heavy: { cw: 0.54, chestW: 1.24, chestH: 0.5, chestD: 0.76, padW: 0.62, padH: 0.36, padD: 0.8, padX: 0.88, padY: 1.0, k: 1.15, skirt: true },
};

/** Folded manipulator joint angles (rotation.x of joints[0..2]); A unfolds from these. */
export const MANIPULATOR_FOLDED = [Math.PI + 0.25, -3.69, 2.7] as const;
/** Manipulator segment lengths (joint i -> joint i+1 along local +Y; the last one ends at `tip`). */
export const MANIPULATOR_LEN = [0.26, 0.22, 0.12] as const;

type TK = 'l' | 'm' | 'u';

/** Tier-adjusted dims: mid is bulkier, upper keeps the base proportions. */
function dims(kind: TorsoKind, t: TK): TorsoDims {
  const D = { ...TORSO_DIMS[kind] };
  if (t === 'm') {
    D.chestW *= 1.06; D.chestD *= 1.05; D.padW *= 1.1; D.padH *= 1.08; D.padD *= 1.05; D.padX += 0.03;
  }
  return D;
}

export function buildBody(look: RobotLook): BodyModel {
  const pal = new Palette(look);
  const t = pal.tk;
  const kind: TorsoKind = look.torso in TORSO_DIMS ? look.torso : 'std';
  const D = dims(kind, t);
  const key = `torso:${kind}:${t}`;

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;

  // ---------------------------------------------------------------- inner frame
  frameSeg(torso, pal, key + ':frame', (b) => torsoFrame(b, D, t));
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: t === 'u' ? 1.4 : 1, roughness: 0.35, metalness: 0.1 });
  const core = new THREE.Mesh(cylZ(t === 'u' ? 0.1 : 0.085, 0.07, 16), coreMat);
  core.position.copy(SOCKET_LAYOUT.core);
  core.userData.pdCore = true;
  torso.add(core);

  // ---------------------------------------------------------------- armour
  if (t === 'u') upperArmor(torso, pal, key, D, kind);
  else if (t === 'm') midArmor(torso, pal, key, D, kind);
  else lowerArmor(torso, pal, key, D, kind);

  // ---------------------------------------------------------------- head + manipulator
  const head = buildHead(look.head, pal);
  const manipulator = buildManipulator(torso, pal, D, t);

  return { torso, head, coreMat, manipulator };
}

// ------------------------------------------------------------------ shape helpers
/** Annular sector [x, y] points (angles in rad, CCW from +X). */
function arcPts(rIn: number, rOut: number, a0: number, a1: number, n = 8): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); pts.push([Math.cos(a) * rOut, Math.sin(a) * rOut]); }
  for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * (i / n); pts.push([Math.cos(a) * rIn, Math.sin(a) * rIn]); }
  return pts;
}
/** Thick curved shell in the front (XY) plane, extruded along Z (half drum, arch). */
const arcZ = (rIn: number, rOut: number, a0: number, a1: number, depth: number, n = 8) => slab(arcPts(rIn, rOut, a0, a1, n), depth, 0.008);
/** Thick curved shell in the top (XZ) plane (angle from +X toward +Z), extruded along Y. */
const arcY = (rIn: number, rOut: number, a0: number, a1: number, h: number, n = 8) => slab(arcPts(rIn, rOut, a0, a1, n), h, 0.008).rotateX(Math.PI / 2);
/** Unit sphere, scaled per use (ellipsoid shells). */
const ell = (ws = 14, hs = 9) => sph(1, ws, hs);

// ------------------------------------------------------------------ frame
function torsoFrame(b: Bucket, D: TorsoDims, t: TK) {
  const { cw, k } = D;
  const L = SOCKET_LAYOUT;
  const tr = t === 'u' ? 'trim' : 'rod';
  const rx = cw / 2, rz = 0.15;
  // waist bearing
  if (t === 'u') {
    b.add('frame', cyl(0.1 * k, 0.13 * k, 0.16, 14), 0, 0.08, 0);
    b.add('trim', torus(0.12 * k, 0.016, 5, 16), 0, 0.15, 0, Math.PI / 2, 0, 0, false);
  } else if (t === 'm') {
    b.add('frame', bbox(0.36 * k, 0.16, 0.28 * k, 0.03), 0, 0.08, 0);
    b.add('inner', cylX(0.07, 0.42 * k, 10), 0, 0.08, -0.02);
    b.add('rod', cylX(0.04, 0.46 * k, 8), 0, 0.08, -0.02);
  } else {
    b.add('frame', cyl(0.15 * k, 0.17 * k, 0.14, 9), 0, 0.07, 0);
    b.add('inner', torus(0.165 * k, 0.022, 5, 12), 0, 0.14, 0, Math.PI / 2, 0, 0, false);
  }
  // spine: core rod + vertebra discs
  b.add('frame', box(0.06 * k, 0.76, 0.06 * k), 0, 0.5, -0.1);
  for (let y = 0.18; y < 0.88; y += 0.075) b.add(t === 'u' ? 'frame' : 'inner', cyl(0.07 * k, 0.07 * k, 0.03, 8), 0, y, -0.1, 0, 0, 0, false);
  // rib hoops (open at the front) + twin sternum bars
  const ribs = D.k > 1 ? [0.52, 0.6, 0.68, 0.76] : [0.54, 0.63, 0.72];
  ribs.forEach((y, i) => {
    const r = rx * (1 - 0.06 * Math.abs(i - (ribs.length - 1) / 2));
    b.add('frame', torus(r, 0.018 * k, 5, 16, Math.PI * 2 * 0.8), 0, y, -0.02, Math.PI / 2, 0, 2.2, true, 1, 1, rz / r);
  });
  for (const sx of [1, -1]) b.add('frame', box(0.035 * k, 0.36, 0.035 * k), sx * 0.1, 0.66, 0.12);
  // rib cage top / bottom frames
  b.add('frame', bbox(cw + 0.04, 0.05, 0.26, 0.012), 0, 0.85, -0.02);
  b.add('frame', bbox(cw, 0.05, 0.24, 0.012), 0, 0.46, -0.02);
  // core housing (the core disc itself is a separate mesh with coreMat)
  b.add('frame', bbox(0.24, 0.24, 0.16, 0.03), L.core.x, L.core.y, 0.2);
  b.add(tr, torus(t === 'u' ? 0.115 : 0.1, 0.02, 5, 16), L.core.x, L.core.y, 0.285, 0, 0, 0, false);
  // shoulder yoke + actuators at the arm sockets + braces from the cage
  b.add('frame', box(1.0, 0.06, 0.09 * k), 0, 0.79, -0.02);
  for (const s of [L.armL, L.armR]) {
    const sx = Math.sign(s.x);
    b.hinge(0.085 * k, 0.14, sx * 0.5, s.y, 0, 'frame', tr);
    b.rod('frame', V(sx * cw / 2, 0.5, 0), V(sx * 0.44, s.y - 0.02, 0), 0.022 * k, 6);
  }
  // neck column + ring + neck pistons
  b.add('frame', cyl(0.055 * k, 0.075 * k, 0.2, 8), 0, L.head.y - 0.06, 0);
  b.add('inner', torus(0.085 * k, 0.018, 5, 12), 0, 0.9, 0, Math.PI / 2, 0, 0, false);
  if (t !== 'u') for (const sx of [1, -1]) b.piston(V(sx * 0.12, 0.84, -0.06), V(sx * 0.06, 0.97, -0.03), 0.018);
  // back mount bracket (back socket) + connector to the spine
  b.add('frame', bbox(0.22, 0.22, 0.05, 0.01), L.back.x, L.back.y, -0.27);
  b.add('frame', box(0.06, 0.06, 0.14), L.back.x, L.back.y, -0.18);
  // waist -> cage pistons
  for (const sx of [1, -1]) b.piston(V(sx * 0.1, 0.12, 0.05), V(sx * (cw / 2 - 0.02), 0.5, 0.06), 0.03 * k);
  if (D.k > 1) for (const sx of [1, -1]) b.piston(V(sx * cw / 2, 0.55, -0.12), V(sx * 0.5, 0.72, -0.1), 0.03);

  if (t === 'u') {
    // tidy: glow strips on the cage sides, sensor LED, spine cover strip
    for (const sx of [1, -1]) b.add('glow', box(0.02, 0.24, 0.02), sx * (rx + 0.02), 0.64, 0.06, 0, 0, 0, false);
    b.add('trim', box(cw + 0.06, 0.02, 0.28), 0, 0.875, -0.02, 0, 0, 0, false);
    b.add('glow', box(0.02, 0.5, 0.02), 0, 0.55, -0.135, 0, 0, 0, false);
    b.add('glow', sph(0.022, 6, 4), 0.14, 0.8, 0.05, 0, 0, 0, false);
  } else if (t === 'm') {
    // roll bar over the shoulders with two work lamps, hydraulic lines
    b.hose('frame', [V(-0.3, 0.5, -0.17), V(-0.34, 0.95, -0.2), V(-0.18, 1.08, -0.2), V(0.18, 1.08, -0.2), V(0.34, 0.95, -0.2), V(0.3, 0.5, -0.17)], 0.028, 16);
    for (const sx of [1, -1]) {
      b.add('frame', bbox(0.09, 0.07, 0.08, 0.012), sx * 0.24, 1.07, -0.15);
      b.add('lamp', cylZ(0.028, 0.02, 8), sx * 0.24, 1.07, -0.105, 0, 0, 0, false);
    }
    b.hose('rubber', [V(0.12, 0.16, -0.12), V(cw / 2 + 0.05, 0.45, -0.06), V(0.44, 0.74, 0.04)], 0.02);
    b.hose('rubber', [V(-0.12, 0.16, -0.12), V(-cw / 2 - 0.05, 0.45, -0.06), V(-0.44, 0.74, 0.04)], 0.02);
  } else {
    // salvage: cables, a strapped junk battery, a mismatched brace pipe
    b.hose('rubber', [V(0.1, 0.22, -0.12), V(cw / 2 + 0.06, 0.5, -0.04), V(0.42, 0.76, 0.06)], 0.022);
    b.hose('rubber', [V(-0.05, 0.3, 0.12), V(-0.2, 0.4, 0.18), V(-cw / 2 - 0.02, 0.62, 0.13)], 0.018);
    b.hose('inner', [V(0.04, 0.86, -0.12), V(0.18, 0.7, -0.2), V(0.12, 0.3, -0.16)], 0.014);
    b.add('rust', bbox(0.14, 0.18, 0.1, 0.01), -0.12, 0.62, -0.17, 0, 0.2, 0.1);
    b.add('rod', box(0.16, 0.015, 0.11), -0.12, 0.66, -0.17, 0, 0.2, 0.1, false);
    b.rod('trim', V(-cw / 2, 0.47, 0.1), V(0.06, 0.84, 0.12), 0.016, 5);
  }
}

// ------------------------------------------------------------------ LOWER: scrap sheets over a crude block
function lowerArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind) {
  const half = D.chestW / 2;
  const y0 = 0.48, y1 = y0 + D.chestH, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;

  plate(torso, pal, key + ':collar', V(0, y1 + 0.03, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor2', bbox(D.chestW * 0.78, 0.05, D.chestD * 0.82, 0.012), 0.02, y1 + 0.02, -0.03, 0, 0.05, 0.04);
    b.add('trim', torus(0.17, 0.035, 6, 14), 0, y1 + 0.06, 0, Math.PI / 2, 0, 0); // pipe ring around the neck
    b.add('armor', prism([[0, 0], [0.1, -0.02], [0.12, 0.06], [0, 0.09]], D.chestW * 0.5), -0.06, y1 - 0.06, zf - 0.02, 0, 0, -0.05);
    b.bolts('trim', [[-0.3, y1 + 0.05, 0.12], [0.32, y1 + 0.06, 0.1], [0.3, y1 + 0.06, -0.2]], 'y', 0.018);
    b.add('paint', box(0.09, 0.012, D.chestD * 0.6), -0.18, y1 + 0.05, -0.04, 0, 0.08, 0.04, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${key}:${id}`, V(sx * half * 0.55, ym, zf * 0.5), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // crude bulk block (fills cage -> armour line) + side slab
      b.add('armor', bbox(half - 0.06, D.chestH - 0.04, D.chestD * 0.78, 0.02), sx * (half / 2 + 0.02), ym, -0.02);
      if (sx > 0) {
        // left: two overlapping scrap sheets bolted at odd angles + weld bead
        b.add('armor', bbox(half - 0.02, D.chestH * 0.9, 0.05, 0.008), sx * (half / 2 + 0.02), ym + 0.02, zf + 0.0, 0.08, -sx * 0.16, sx * 0.04);
        b.add('armor2', bbox(half * 0.62, D.chestH * 0.5, 0.04, 0.006), sx * (half * 0.62), ym - 0.08, zf + 0.04, 0.05, -sx * 0.1, -sx * 0.12);
        b.add('trim', box(half * 0.6, 0.014, 0.016), sx * (half * 0.6), ym + 0.03, zf + 0.06, 0, -sx * 0.1, -sx * 0.12, false);
        b.bolts('trim', [[sx * 0.12, y1 - 0.06, zf + 0.04], [sx * (half - 0.06), y1 - 0.08, zf - 0.02], [sx * 0.14, y0 + 0.06, zf + 0.05], [sx * (half - 0.08), y0 + 0.1, zf + 0.02]]);
      } else {
        // right: a curved fender-like shell wrapped around the outer front corner, rusty patch
        b.add('rust', arcY(half * 0.55, half * 0.55 + 0.05, 0.05, 1.45, D.chestH * 0.95), sx * 0.12, ym, -0.06, 0, Math.PI, 0);
        b.add('armor2', bbox(0.2, 0.16, 0.035, 0.006), sx * half * 0.35, ym + 0.08, zf + 0.0, 0.04, 0.2, 0.14);
        b.bolts('trim', [[sx * half * 0.3, ym + 0.14, zf + 0.03], [sx * half * 0.45, ym + 0.03, zf + 0.03]]);
      }
      b.add(sx > 0 ? 'armor2' : 'armor', bbox(0.1, D.chestH + 0.02, D.chestD - 0.16, 0.015), sx * (half - 0.05), ym - 0.03, -0.04, 0, 0, sx * 0.05);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, key + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', bbox(D.chestW - 0.18, D.chestH + 0.06, 0.16, 0.02), 0, ym + 0.02, zb + 0.06, 0, 0, 0.03);
    // strapped gas bottle + straps, vent holes, exhaust pipe
    b.add('rust', cyl(0.085, 0.085, D.chestH * 0.95, 9), half * 0.45, ym, zb - 0.07);
    b.add('rust', sph(0.085, 9, 5), half * 0.45, ym + D.chestH * 0.47, zb - 0.07, 0, 0, 0, true, 1, 0.6, 1);
    for (const dy of [-0.1, 0.1]) b.add('trim', box(0.2, 0.025, 0.2), half * 0.45, ym + dy, zb - 0.06, 0, 0, 0, false);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.16, 0.025, 0.02), -half * 0.4, ym + 0.1 - i * 0.06, zb - 0.025, 0, 0, 0, false);
    b.hose('trim', [V(-half * 0.3, ym - 0.1, zb - 0.03), V(-half * 0.42, ym + 0.12, zb - 0.1), V(-half * 0.4, y1 + 0.16, zb - 0.08)], 0.035, 8);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const at = V(sx * D.padX, D.padY, 0);
    const pad = plate(torso, pal, `${key}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const { padW: w, padH: h, padD: d } = D;
      const x = at.x, y = at.y;
      if (sx > 0) {
        // half oil drum over the shoulder (rust) with two rolled bands
        const r = w * 0.55;
        b.add('rust', arcZ(r - 0.035, r, 0, Math.PI, d), x, y - h * 0.35, 0);
        for (const z of [-d * 0.32, d * 0.32]) b.add('trim', arcZ(r, r + 0.02, 0, Math.PI, 0.035), x, y - h * 0.35, z);
        b.add('armor', bbox(w * 0.7, 0.05, d * 0.7, 0.01), x - 0.02, y - h * 0.35 + 0.02, 0); // inner mount sheet
        b.add('paint', box(0.08, 0.012, d * 0.5), x + 0.06, y - h * 0.35 + r + 0.005, 0, 0, 0, -0.35, false);
      } else {
        // stacked bent sheets, each a bit askew
        b.add('armor', bbox(w, h * 0.55, d, 0.02), x, y - h * 0.1, 0, 0.03, 0, -sx * 0.06);
        b.add('armor2', bbox(w * 0.86, 0.06, d * 0.9, 0.01), x + sx * 0.03, y + h * 0.22, -0.02, -0.06, 0.08, -sx * 0.14);
        b.add('armor', bbox(w * 0.6, 0.05, d * 0.66, 0.01), x - sx * 0.04, y + h * 0.33, 0.03, 0.05, -0.1, sx * 0.06);
        b.bolts('trim', [[x - sx * 0.1, y + h * 0.37, 0.12], [x + sx * 0.08, y + h * 0.3, -0.16]], 'y', 0.02);
        b.add('rust', box(w * 0.4, 0.06, 0.02), x, y - h * 0.15, d / 2 + 0.01, 0, 0, 0.3, false);
      }
      if (kind === 'heavy') b.add('armor2', bbox(w * 0.8, h * 0.45, d * 0.85, 0.02), x + sx * 0.06, y - h * 0.75, 0, 0, 0, sx * 0.14);
    });
    pad.rotation.z = -sx * (kind === 'light' ? 0.2 : 0.1);
  }

  plate(torso, pal, key + ':abdomen', V(0, 0.32, 0.02), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor2', bbox(D.chestW * 0.5, 0.15, D.chestD * 0.62, 0.02), 0.02, 0.33, -0.02, 0, 0.06, 0);
    b.add('rust', bbox(0.1, 0.17, D.chestD * 0.55, 0.01), -D.chestW * 0.27, 0.3, -0.02, 0, 0, -0.12);
    b.add('trim', box(D.chestW * 0.4, 0.014, 0.016), 0.02, 0.4, D.chestD * 0.31 - 0.03, 0, 0.06, 0, false);
  });
  if (D.skirt) {
    plate(torso, pal, key + ':skirt', V(0, 0.08, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', bbox(0.24, 0.24, 0.045, 0.008), 0.11, 0.06, D.chestD * 0.4, -0.25, 0.1, 0.06);
      b.add('rust', bbox(0.2, 0.2, 0.045, 0.008), -0.13, 0.08, D.chestD * 0.38, -0.2, -0.15, -0.1);
      for (const sx of [1, -1]) b.rod('rod', V(sx * 0.12, 0.2, D.chestD * 0.4), V(sx * 0.12, 0.3, D.chestD * 0.35), 0.008, 4);
      b.add('armor2', bbox(0.05, 0.22, 0.3, 0.01), D.chestW * 0.3, 0.07, 0, 0, 0, 0.2);
    });
  }
}

// ------------------------------------------------------------------ MID: industrial work machine
function midArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind) {
  const half = D.chestW / 2;
  const y0 = 0.48, y1 = y0 + D.chestH, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;

  plate(torso, pal, key + ':collar', V(0, y1 + 0.05, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor', bbox(D.chestW + 0.02, 0.12, D.chestD + 0.02, 0.04), 0, y1 + 0.04, -0.02);
    b.add('hazard', box(D.chestW * 0.86, 0.05, 0.02), 0, y1 + 0.03, zf + 0.0, 0, 0, 0, false);
    b.add('armor2', bbox(D.chestW * 0.62, 0.03, D.chestD * 0.5, 0.01), 0, y1 + 0.11, -0.04);
    for (const sx of [1, -1]) {
      b.add('trim', bbox(0.1, 0.08, 0.08, 0.015), sx * half * 0.66, y1 + 0.13, zf - 0.08);
      b.add('lamp', cylZ(0.032, 0.02, 10), sx * half * 0.66, y1 + 0.13, zf - 0.035, 0, 0, 0, false);
    }
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${key}:${id}`, V(sx * half * 0.55, ym, zf * 0.5), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      b.add('armor', bbox(half - 0.01, D.chestH, D.chestD - 0.04, 0.06), sx * (half / 2 + 0.01), ym - 0.01, -0.02);
      if (sx > 0) {
        // intake grille
        b.add('inner', box(half * 0.6, D.chestH * 0.55, 0.02), sx * half * 0.52, ym, zf - 0.02, 0, 0, 0, false);
        for (let i = 0; i < 4; i++) b.add('trim', box(half * 0.64, 0.022, 0.04), sx * half * 0.52, ym - D.chestH * 0.22 + i * D.chestH * 0.145, zf, -0.4, 0, 0, false);
      } else {
        // bolted access panel + a hydraulic cover
        b.add('armor2', bbox(half * 0.62, D.chestH * 0.6, 0.04, 0.01), sx * half * 0.52, ym + 0.01, zf - 0.01);
        b.bolts('trim', [[sx * half * 0.26, ym + 0.12, zf + 0.012], [sx * half * 0.78, ym + 0.12, zf + 0.012], [sx * half * 0.26, ym - 0.1, zf + 0.012], [sx * half * 0.78, ym - 0.1, zf + 0.012]]);
      }
      b.add('hazard', box(half - 0.06, 0.05, 0.02), sx * (half / 2 + 0.01), y0 + 0.04, zf - 0.02, 0, 0, 0, false);
      b.add('armor2', bbox(0.06, D.chestH * 0.8, D.chestD * 0.6, 0.012), sx * (half + 0.015), ym, -0.03);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, key + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    // power pack: housing, radiator fins, twin exhaust stacks
    b.add('armor', bbox(D.chestW - 0.14, D.chestH + 0.14, 0.22, 0.04), 0, ym + 0.02, zb + 0.06);
    for (let i = 0; i < 6; i++) b.add('trim', box(0.022, D.chestH * 0.7, 0.07), -half * 0.5 + i * half * 0.2, ym, zb - 0.07, 0, 0, 0, false);
    for (const sx of [1, -1]) {
      b.add('trim', cyl(0.045, 0.055, D.chestH + 0.28, 8), sx * half * 0.68, ym + 0.14, zb - 0.02);
      b.add('inner', cyl(0.055, 0.045, 0.05, 8), sx * half * 0.68, ym + 0.14 + (D.chestH + 0.28) / 2, zb - 0.02);
    }
    b.add('hazard', box(D.chestW - 0.2, 0.05, 0.02), 0, y1 + 0.06, zb - 0.05, 0, 0, 0, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const at = V(sx * D.padX, D.padY, 0);
    const pad = plate(torso, pal, `${key}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const { padW: w, padH: h, padD: d } = D;
      const x = at.x, y = at.y;
      b.add('armor', bbox(w, h, d, 0.07), x, y, 0);
      b.add('armor2', bbox(w * 0.8, 0.05, d * 0.8, 0.02), x, y + h / 2 + 0.01, 0);
      b.add('hazard', box(0.03, h * 0.5, d * 0.86), x + sx * (w / 2 + 0.005), y - 0.02, 0, 0, 0, 0, false);
      b.bolts('trim', [[x - w * 0.3, y + h / 2 + 0.035, d * 0.3], [x + w * 0.3, y + h / 2 + 0.035, d * 0.3], [x - w * 0.3, y + h / 2 + 0.035, -d * 0.3], [x + w * 0.3, y + h / 2 + 0.035, -d * 0.3]], 'y', 0.02);
      if (sx > 0) {
        b.add('trim', bbox(0.12, 0.09, 0.1, 0.015), x + sx * 0.04, y + h / 2 + 0.07, d * 0.25);
        b.add('lamp', cylZ(0.035, 0.02, 10), x + sx * 0.04, y + h / 2 + 0.07, d * 0.25 + 0.055, 0, 0, 0, false);
      } else {
        b.add('paint', box(0.09, 0.012, d * 0.7), x - sx * w * 0.15, y + h / 2 + 0.04, 0, 0, 0, 0, false);
      }
      if (kind === 'heavy') b.add('armor2', bbox(w * 0.86, h * 0.45, d * 0.9, 0.035), x + sx * 0.06, y - h * 0.68, 0, 0, 0, sx * 0.12);
    });
    pad.rotation.z = -sx * (kind === 'light' ? 0.16 : 0.08);
  }

  plate(torso, pal, key + ':abdomen', V(0, 0.3, 0.02), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor', bbox(D.chestW * 0.66, 0.13, D.chestD * 0.66, 0.03), 0, 0.38, -0.02);
    b.add('armor2', bbox(D.chestW * 0.58, 0.11, D.chestD * 0.6, 0.03), 0, 0.25, -0.02);
    for (const sx of [1, -1]) b.add('rust', bbox(0.08, 0.22, D.chestD * 0.4, 0.015), sx * D.chestW * 0.34, 0.31, -0.02);
  });
  if (D.skirt) {
    plate(torso, pal, key + ':skirt', V(0, 0.06, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', bbox(0.46, 0.24, 0.07, 0.02), 0, 0.05, D.chestD * 0.4, -0.18, 0, 0);
      b.add('hazard', box(0.4, 0.06, 0.02), 0, 0.1, D.chestD * 0.4 + 0.04, -0.18, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor2', bbox(0.07, 0.24, 0.36, 0.02), sx * (D.chestW * 0.34), 0.06, 0, 0, 0, sx * 0.16);
    });
  }
}

// ------------------------------------------------------------------ UPPER: curved military shells
function upperArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind) {
  const half = D.chestW / 2;
  const y0 = 0.48, y1 = y0 + D.chestH, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;

  plate(torso, pal, key + ':collar', V(0, y1 + 0.03, -0.02), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor2', cyl(0.2, 0.27, 0.09, 16), 0, y1 + 0.01, -0.02);
    b.add('armor', arcY(0.17, 0.24, Math.PI * 1.1, Math.PI * 1.9, 0.16, 10), 0, y1 + 0.08, -0.02); // high rear collar
    b.add('rust', torus(0.205, 0.014, 5, 18), 0, y1 + 0.055, -0.02, Math.PI / 2, 0, 0, false);
    b.add('paint', box(0.05, 0.012, D.chestD * 0.55), 0, y1 + 0.06, -0.28, 0, 0, 0, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${key}:${id}`, V(sx * half * 0.5, ym, zf * 0.3), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // pectoral shell + flank shell + keel half
      b.add('armor', ell(), sx * half * 0.46, ym + 0.03, 0.02, 0.15, 0, -sx * 0.1, true, half * 0.58, D.chestH * 0.6, zf * 0.92);
      b.add('armor2', ell(12, 8), sx * (half - 0.12), ym - 0.04, -0.05, 0, 0, sx * 0.12, true, 0.15, D.chestH * 0.55, zf * 0.8);
      b.add('rust', prism([[-0.02, 0], [0.06, 0.02], [0.06, D.chestH * 0.7], [-0.02, D.chestH * 0.8]], 0.05), sx * 0.03, y0 + 0.02, zf * 0.62);
      b.add('glow', box(half * 0.42, 0.018, 0.02), sx * half * 0.5, ym - D.chestH * 0.2, zf * 0.9, 0.3, -sx * 0.35, 0, false);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, key + ':back', V(0, ym, zb + 0.1), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', ell(16, 10), 0, ym + 0.02, zb + 0.14, 0, 0, 0, true, D.chestW * 0.44, D.chestH * 0.62, 0.2);
    for (const sx of [1, -1]) {
      b.add('rust', bbox(0.14, D.chestH * 0.7, 0.1, 0.03), sx * half * 0.42, ym + 0.02, zb - 0.02);
      b.add('glow', box(0.06, D.chestH * 0.5, 0.02), sx * half * 0.42, ym + 0.02, zb - 0.075, 0, 0, 0, false);
    }
    b.add('armor2', bbox(0.1, D.chestH * 0.8, 0.06, 0.02), 0, ym + 0.02, zb - 0.03);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const at = V(sx * D.padX, D.padY, 0);
    const pad = plate(torso, pal, `${key}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const { padW: w, padH: h, padD: d } = D;
      const x = at.x, y = at.y;
      b.add('armor', ell(16, 10), x, y - h * 0.05, 0, 0, 0, sx * 0.08, true, w * 0.6, h * 0.62, d * 0.6);
      b.add('rust', box(0.035, h * 0.3, d * 0.9), x + sx * w * 0.02, y + h * 0.46, 0, 0, 0, sx * 0.08, false); // dorsal ridge
      b.add('armor2', ell(16, 8), x + sx * 0.03, y - h * 0.48, 0, 0, 0, sx * 0.1, true, w * 0.6, h * 0.42, d * 0.54);
      if (kind === 'heavy') b.add('armor', ell(14, 8), x + sx * 0.07, y - h * 0.95, 0, 0, 0, sx * 0.16, true, w * 0.52, h * 0.34, d * 0.48);
      b.add('rust', torus(1, 0.03, 5, 20), x + sx * 0.03, y - h * 0.48, 0, Math.PI / 2, 0, 0, false, w * 0.6, d * 0.54, 1);
      b.add('paint', box(0.06, 0.012, d * 0.72), x + sx * w * 0.1, y + h * 0.84, 0, 0, 0, sx * 0.1, false);
    });
    pad.rotation.z = -sx * (kind === 'light' ? 0.2 : 0.1);
  }

  // segmented abdomen lames tapering into the slim waist
  plate(torso, pal, key + ':abdomen', V(0, 0.3, 0), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    const s = D.chestW / 1.02;
    [[0.42, 0.25, 'armor'], [0.33, 0.215, 'armor2'], [0.24, 0.185, 'armor']].forEach(([y, r, mk]) => {
      b.add(mk as 'armor', cyl(r as number * s, (r as number) * s * 0.92, 0.085, 14), 0, y as number, -0.01, 0, 0, 0, true, 1, 1, 0.74);
    });
    b.add('rust', box(0.06, 0.24, 0.03), 0, 0.33, 0.17 * s, -0.08, 0, 0, false);
  });
  if (D.skirt) {
    plate(torso, pal, key + ':skirt', V(0, 0.06, 0.12), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', prism([[0, 0.14], [0.05, 0.12], [0.07, -0.12], [0, -0.14]], 0.3), 0, 0.06, D.chestD * 0.34, -0.12, 0, 0);
      b.add('paint', box(0.04, 0.2, 0.02), 0, 0.06, D.chestD * 0.34 + 0.07, -0.12, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor2', ell(10, 6), sx * (D.chestW * 0.3), 0.06, 0.02, 0, 0, sx * 0.25, true, 0.05, 0.16, 0.2);
    });
  }
}

// ------------------------------------------------------------------ manipulator
function buildManipulator(torso: THREE.Group, pal: Palette, D: TorsoDims, t: TK): Manipulator {
  const root = new THREE.Group();
  root.name = 'manipulator';
  root.position.set(-0.3, 0.84, -(D.chestD / 2 + 0.05));
  root.userData.folded = [...MANIPULATOR_FOLDED];
  torso.add(root);
  // base turret (bolted to the back frame through a short arm)
  frameSeg(root, pal, `manip:${t}:base`, (b) => {
    b.add('frame', cyl(0.06, 0.07, 0.06, 8), 0, -0.04, 0);
    b.add('frame', box(0.05, 0.05, 0.12), 0, -0.04, 0.07);
    b.hinge(0.04, 0.1, 0, 0, 0, 'frame', 'frame');
  });
  const joints: THREE.Object3D[] = [];
  let parent: THREE.Object3D = root;
  for (let i = 0; i < 3; i++) {
    const j = new THREE.Group();
    j.name = `manipJoint${i}`;
    if (i > 0) j.position.y = MANIPULATOR_LEN[i - 1];
    j.rotation.x = MANIPULATOR_FOLDED[i];
    parent.add(j);
    const len = MANIPULATOR_LEN[i];
    frameSeg(j, pal, `manip:${t}:seg${i}`, (b) => {
      if (i < 2) {
        b.add('frame', box(0.045, len - 0.04, 0.035), 0, len / 2, 0);
        b.add('rod', box(0.02, len - 0.06, 0.02), 0, len / 2, -0.03, 0, 0, 0, false);
        b.hinge(0.03, 0.07, 0, len, 0, 'frame', 'frame');
      } else {
        // welding head: nozzle + tiny glow (tip)
        b.add('frame', bbox(0.06, 0.06, 0.06, 0.012), 0, 0.03, 0);
        b.add('frame', cyl(0.012, 0.02, len - 0.04, 6), 0, 0.03 + len / 2, 0, 0, 0, 0, false);
        b.add('lamp', sph(0.016, 6, 4), 0, len, 0, 0, 0, 0, false);
      }
    });
    joints.push(j);
    parent = j;
  }
  const tip = new THREE.Object3D();
  tip.name = 'manipTip';
  tip.position.y = MANIPULATOR_LEN[2];
  parent.add(tip);
  return { root, joints, tip };
}
