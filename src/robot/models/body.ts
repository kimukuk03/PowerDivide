import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../layout';
import type { Outfit, RobotLook, TorsoKind } from '../contract';
import { Palette, V, bbox, box, cyl, cylX, cylZ, frameSeg, part, plate, prism, slab, sph, torus, type Bucket } from './bodyKit';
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
  const o = look.outfit;
  if (t === 'u') upperArmor(torso, pal, key, D, kind, o);
  else if (t === 'm') midArmor(torso, pal, key, D, kind, o);
  else lowerArmor(torso, pal, key, D, kind, o);
  if (o) buildOutfit(torso, pal, key, D, o);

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
  // Phase 7: exposed shoulder lift actuators (lower / mid): cage flank -> yoke above the arm socket
  if (t !== 'u') for (const sx of [1, -1]) b.piston(V(sx * (cw / 2 + 0.01), 0.5, 0.09), V(sx * 0.47, 0.83, 0.07), 0.026 * k, t === 'm' ? 'trim' : 'frame');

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

// ------------------------------------------------------------------ Phase 7 shared armour helpers
/** Shoulder joint centre (= arm socket) of side sx in torso space. */
const J = (sx: number) => V(sx * SOCKET_LAYOUT.armL.x, SOCKET_LAYOUT.armL.y, 0);
/**
 * Angle range [a0, a1] (rad, CCW from +X in the front plane) of a shell riding over the shoulder of
 * side sx: from `out` rad below the outer horizon, over the top, to `inn` rad (measured from outward).
 */
const shArc = (sx: number, out: number, inn: number): [number, number] => (sx > 0 ? [-out, inn] : [Math.PI - inn, Math.PI + out]);
/** Pauldron size factor (std = 1). */
const padK = (D: TorsoDims) => D.padW / 0.48;
const outfitKey = (o: Outfit | undefined) => (o ? ':' + o : '');

/** Outfit marks painted / bolted onto a chest plate (part of the plate: they leave with it). */
function chestMarks(b: Bucket, o: Outfit | undefined, sx: number, half: number, y0: number, H: number, zf: number) {
  if (o === 'thug') {
    // red war-paint slash across the breastplate + a row of rivet spikes along the top edge
    b.add('paint', box(0.07, H * 1.05, 0.02), sx * half * 0.5, y0 + H * 0.5, zf + 0.025, 0, 0, sx * 0.55, false);
    for (let i = 0; i < 3; i++) b.add('rod', new THREE.ConeGeometry(0.022, 0.07, 5), sx * (0.1 + i * half * 0.3), y0 + H - 0.02, zf - 0.02, 0.9, 0, 0, false);
  } else if (o === 'vigilante' && sx > 0) {
    b.add('paint', box(0.06, H * 0.95, 0.02), sx * half * 0.42, y0 + H * 0.5, zf + 0.025, 0, 0, 0, false); // white vertical stripe
  } else if (o === 'laborer') {
    b.add('paint', box(half * 0.9, 0.07, 0.02), sx * half * 0.5, y0 + H * 0.35, zf + 0.03, 0, 0, 0, false);
    b.add('rod', box(half * 0.9, 0.022, 0.024), sx * half * 0.5, y0 + H * 0.35, zf + 0.035, 0, 0, 0, false); // reflective band
  } else if (o === 'citizen') {
    b.add('gold', box(0.02, H * 0.8, 0.02), sx * (half - 0.08), y0 + H * 0.5, zf - 0.02, 0, 0, 0, false);
  } else if (o === 'resident' && sx < 0) {
    b.add('cloth', bbox(half * 0.55, H * 0.5, 0.02, 0.006), sx * half * 0.45, y0 + H * 0.45, zf + 0.03, 0.05, 0, 0.12); // patched rag
    b.add('rubber', box(half * 0.75, 0.025, 0.03), sx * half * 0.45, y0 + H * 0.62, zf + 0.04, 0, 0, 0.12, false); // strap
  }
}

/** Outfit marks on a pauldron (spikes, lamp, gold edge). `top` = top point of the pauldron. */
function padMarks(b: Bucket, o: Outfit | undefined, sx: number, top: THREE.Vector3, d: number) {
  if (o === 'thug') {
    for (let i = 0; i < 3; i++) b.add('rod', new THREE.ConeGeometry(0.03, 0.16 - i * 0.02, 5), top.x + sx * i * 0.07, top.y + 0.06 - i * 0.035, (i - 1) * d * 0.25, 0, 0, -sx * (0.35 + i * 0.3), false);
  } else if (o === 'vigilante' && sx > 0) {
    b.add('frame', bbox(0.1, 0.08, 0.1, 0.015), top.x, top.y + 0.05, d * 0.2);
    b.add('lamp', cylZ(0.035, 0.02, 10), top.x, top.y + 0.05, d * 0.2 + 0.055, 0, 0, 0, false);
  } else if (o === 'citizen') {
    b.add('gold', box(0.025, 0.02, d * 0.9), top.x, top.y + 0.012, 0, 0, 0, 0, false);
  } else if (o === 'laborer') {
    b.add('rod', box(0.03, 0.02, d * 0.8), top.x, top.y + 0.012, 0, 0, 0, 0, false);
  }
}

// ------------------------------------------------------------------ LOWER: layered scrap sheets over an exposed frame
function lowerArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.48, y1 = y0 + H, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;
  const ps = padK(D);
  const ok = key + outfitKey(o);

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.03, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    // bent gorget sheets around the neck + pipe ring, bolted to the yoke
    b.add('armor2', prism([[-0.17, 0], [0.13, 0], [0.18, 0.06], [-0.17, 0.09]], D.chestW * 0.44, 0.01), 0.02, y1 - 0.02, -0.02, 0, 0.05, 0.04);
    b.add('trim', torus(0.16, 0.032, 6, 14), 0, y1 + 0.07, -0.01, Math.PI / 2, 0, 0);
    b.add('armor', prism([[0, 0], [0.1, -0.02], [0.12, 0.06], [0, 0.09]], D.chestW * 0.46), -0.06, y1 - 0.07, zf - 0.04, 0, 0, -0.05);
    b.bolts('trim', [[-0.26, y1 + 0.07, 0.08], [0.28, y1 + 0.07, 0.06], [0.26, y1 + 0.07, -0.16]], 'y', 0.017);
    if (o === 'thug') for (const sx of [1, -1]) b.add('rod', new THREE.ConeGeometry(0.025, 0.1, 5), sx * 0.2, y1 + 0.1, -0.06, -0.3, 0, -sx * 0.4, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * half * 0.55, ym, zf * 0.5), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      const x = sx * (half / 2 + 0.03), w = half - 0.07;
      // pec plate (upper half, leans forward, angled a little outward) over a recessed rib plate;
      // the dark gap between them shows the rib cage behind
      b.add('armor', prism([[-0.12, H * 0.46], [zf - 0.04, H * 0.42], [zf, H * 0.72], [zf - 0.07, H - 0.01], [-0.02, H + 0.03], [-0.12, H - 0.03]], w, 0.012), x, y0, 0, 0, -sx * 0.1, sx * 0.03);
      b.add('armor2', bbox(w * 0.84, H * 0.32, zf * 1.1, 0.012), x - sx * 0.02, y0 + H * 0.2, zf * 0.38, 0.08, 0, 0);
      b.add('inner', box(w * 0.9, 0.05, 0.03), x, y0 + H * 0.4, zf - 0.08, 0, 0, 0, false);
      for (let i = 0; i < 3; i++) b.add('frame', box(0.018, H * 0.28, 0.02), x + sx * (i - 1) * w * 0.28, y0 + H * 0.2, zf * 0.93 + 0.012, 0.08, 0, 0, false); // rib ridges
      if (sx > 0) {
        // two overlapping scrap sheets bolted at odd angles + weld bead
        b.add('armor2', bbox(w * 0.95, H * 0.62, 0.035, 0.006), sx * (half * 0.52), y0 + H * 0.6, zf + 0.0, -0.12, -sx * 0.14, sx * 0.05);
        b.add('rust', bbox(w * 0.6, H * 0.34, 0.03, 0.005), sx * (half * 0.66), y0 + H * 0.22, zf - 0.04, 0.12, -sx * 0.1, -sx * 0.12);
        b.add('trim', box(w * 0.9, 0.012, 0.014), sx * (half * 0.52), y0 + H * 0.31, zf + 0.012, -0.12, -sx * 0.14, sx * 0.05, false);
        b.bolts('trim', [[sx * 0.12, y1 - 0.06, zf + 0.0], [sx * (half - 0.08), y1 - 0.1, zf - 0.04], [sx * 0.14, y0 + H * 0.36, zf + 0.02]]);
      } else {
        // curved fender shell wrapped around the outer front corner + a riveted patch
        b.add('rust', arcY(half * 0.62, half * 0.62 + 0.04, 0.15, 1.4, H * 0.85), sx * 0.1, ym + 0.02, -0.06, 0, Math.PI, 0);
        b.add('armor2', bbox(0.2, 0.15, 0.03, 0.006), sx * half * 0.36, ym + 0.1, zf + 0.0, -0.1, 0.2, 0.14);
        b.bolts('trim', [[sx * half * 0.3, ym + 0.16, zf + 0.02], [sx * half * 0.45, ym + 0.05, zf + 0.02]]);
      }
      // side rib plate: open frame visible between it and the breastplate
      b.add(sx > 0 ? 'armor2' : 'armor', bbox(0.05, H * 0.8, D.chestD * 0.55, 0.01), sx * (half + 0.0), ym - 0.02, -0.06, 0, 0, sx * 0.08);
      chestMarks(b, o, sx, half, y0, H, zf);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', bbox(D.chestW - 0.24, H + 0.04, 0.1, 0.015), 0, ym + 0.02, zb + 0.07, 0, 0, 0.03);
    b.add('armor2', bbox(D.chestW * 0.4, H * 0.55, 0.04, 0.008), -half * 0.3, ym + 0.08, zb + 0.0, 0.05, 0, -0.08);
    // strapped gas bottle, vents, exhaust pipe
    b.add('rust', cyl(0.08, 0.08, H * 0.95, 9), half * 0.45, ym, zb - 0.05);
    b.add('rust', sph(0.08, 9, 5), half * 0.45, ym + H * 0.47, zb - 0.05, 0, 0, 0, true, 1, 0.6, 1);
    for (const dy of [-0.1, 0.1]) b.add('trim', box(0.19, 0.022, 0.19), half * 0.45, ym + dy, zb - 0.04, 0, 0, 0, false);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.15, 0.022, 0.02), -half * 0.32, ym - 0.04 - i * 0.05, zb + 0.015, 0, 0, 0, false);
    b.hose('trim', [V(-half * 0.3, ym - 0.12, zb - 0.0), V(-half * 0.44, ym + 0.12, zb - 0.08), V(-half * 0.42, y1 + 0.18, zb - 0.06)], 0.032, 8);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const j = J(sx);
    const at = V(j.x + sx * 0.06, j.y + 0.12, 0);
    plate(torso, pal, `${ok}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const d = D.padD;
      let top: THREE.Vector3;
      if (sx > 0) {
        // half oil drum riding over the shoulder joint, rolled bands, a lower lame, yoke bracket
        const r = 0.23 * ps, cx = j.x + sx * 0.05, cy = j.y + 0.03;
        const [a0, a1] = shArc(sx, 0.55, 2.45);
        b.add('rust', arcZ(r - 0.03, r, a0, a1, d, 10), cx, cy, 0);
        for (const z of [-d * 0.38, d * 0.38]) b.add('trim', arcZ(r, r + 0.018, a0, a1, 0.03, 10), cx, cy, z);
        const [c0, c1] = shArc(sx, 1.15, 0.45);
        b.add('armor', arcZ(r * 0.92 - 0.025, r * 0.92, c0, c1, d * 0.86, 6), cx + sx * 0.04, cy - 0.11, 0);
        b.add('frame', bbox(0.12, 0.05, 0.16, 0.01), j.x - sx * 0.12, j.y + r * 0.7, 0);
        b.add('paint', box(0.07, 0.012, d * 0.5), cx + sx * r * 0.42, cy + r * 0.92, 0, 0, 0, -sx * 0.42, false);
        top = V(cx, cy + r, 0);
      } else {
        // stacked bent sheets cascading down the outside like lames, each a bit askew
        const L: [number, number, number, number][] = [[0.0, 0.2, 0.22, 1.0], [0.12, 0.09, 0.7, 0.88], [0.19, -0.05, 1.1, 0.74]];
        L.forEach(([dx, dy, rz, s], i) => b.add(i === 1 ? 'armor2' : 'armor', bbox(0.36 * ps * s, 0.045, d * s, 0.012), j.x + sx * dx * ps, j.y + dy * ps, (i - 1) * 0.02, 0.04 * (i - 1), 0.05 * i, -sx * rz));
        b.bolts('trim', [[j.x + sx * 0.02, j.y + 0.235 * ps, 0.12], [j.x - sx * 0.06, j.y + 0.22 * ps, -0.14]], 'y', 0.018);
        b.add('rust', box(0.16 * ps, 0.05, 0.02), j.x + sx * 0.12 * ps, j.y + 0.08 * ps, d * 0.45, 0, 0, -sx * 0.7, false);
        top = V(j.x, j.y + 0.23 * ps, 0);
      }
      if (kind === 'heavy') b.add('armor2', bbox(0.3 * ps, 0.05, d * 0.8, 0.012), j.x + sx * 0.24 * ps, j.y - 0.14 * ps, 0, 0, 0, -sx * 1.35);
      padMarks(b, o, sx, top, d);
    });
  }

  // segmented scrap lames over the waist (waist pistons stay visible at the sides)
  plate(torso, pal, ok + ':abdomen', V(0, 0.33, 0.02), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor2', bbox(D.chestW * 0.42, 0.1, D.chestD * 0.56, 0.015), 0.02, 0.41, -0.02, -0.06, 0.05, 0);
    b.add('armor', bbox(D.chestW * 0.36, 0.09, D.chestD * 0.5, 0.015), -0.01, 0.31, 0.0, -0.1, -0.04, 0.03);
    b.add('rust', bbox(0.08, 0.15, D.chestD * 0.45, 0.01), -D.chestW * 0.22, 0.34, -0.02, 0, 0, -0.12);
    b.bolts('trim', [[0.14, 0.42, D.chestD * 0.28], [-0.12, 0.32, D.chestD * 0.25]], 'z', 0.014);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.08, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', bbox(0.22, 0.24, 0.04, 0.008), 0.1, 0.07, D.chestD * 0.38, -0.25, 0.1, 0.06);
      b.add('rust', bbox(0.18, 0.2, 0.04, 0.008), -0.12, 0.09, D.chestD * 0.36, -0.2, -0.15, -0.1);
      for (const sx of [1, -1]) b.rod('rod', V(sx * 0.11, 0.2, D.chestD * 0.38), V(sx * 0.11, 0.3, D.chestD * 0.33), 0.008, 4);
      b.add('armor2', bbox(0.045, 0.22, 0.28, 0.01), D.chestW * 0.28, 0.08, 0, 0, 0, 0.22);
    });
  }
}

// ------------------------------------------------------------------ MID: heavy industrial work machine
function midArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.48, y1 = y0 + H, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;
  const ok = key + outfitKey(o);

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.05, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    // sloped engine-hood collar (top face catches the light from the 45° camera)
    b.add('armor', prism([[-zf * 0.7, 0], [zf - 0.04, 0], [zf * 0.5, 0.1], [-zf * 0.55, 0.13]], D.chestW * 0.56, 0.02), 0, y1 - 0.02, -0.02);
    b.add('armor2', bbox(D.chestW * 0.78, 0.05, D.chestD * 0.7, 0.015), 0, y1 - 0.02, -0.04);
    b.add('hazard', box(D.chestW * 0.5, 0.045, 0.02), 0, y1 + 0.02, zf - 0.03, 0, 0, 0, false);
    b.add('inner', cyl(0.13, 0.15, 0.05, 12), 0, y1 + 0.12, -0.03);
    for (const sx of [1, -1]) {
      b.add('trim', bbox(0.1, 0.08, 0.08, 0.015), sx * half * 0.6, y1 + 0.1, zf - 0.12);
      b.add('lamp', cylZ(0.032, 0.02, 10), sx * half * 0.6, y1 + 0.1, zf - 0.075, 0, 0, 0, false);
    }
    if (o === 'thug') for (const sx of [1, -1]) b.add('rod', new THREE.ConeGeometry(0.03, 0.12, 5), sx * 0.24, y1 + 0.14, -0.08, -0.3, 0, -sx * 0.4, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * half * 0.55, ym, zf * 0.5), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // V-tapered block (front profile: wide at the shoulders, narrower at the waist)
      b.add('armor', slab([[sx * 0.02, 0], [sx * (half - 0.1), 0], [sx * half, H * 0.55], [sx * (half - 0.02), H], [sx * 0.02, H]], D.chestD - 0.06, 0.03), 0, y0, -0.02);
      // sloped upper chest plate
      b.add('armor2', bbox(half - 0.06, 0.05, D.chestD * 0.5, 0.015), sx * (half / 2 + 0.02), y1 - 0.02, zf * 0.45, -0.45, 0, 0);
      if (sx > 0) {
        b.add('inner', box(half * 0.6, H * 0.45, 0.02), sx * half * 0.52, y0 + H * 0.45, zf - 0.02, 0, 0, 0, false);
        for (let i = 0; i < 4; i++) b.add('trim', box(half * 0.64, 0.022, 0.04), sx * half * 0.52, y0 + H * 0.27 + i * H * 0.12, zf, -0.4, 0, 0, false);
      } else {
        b.add('armor2', bbox(half * 0.62, H * 0.5, 0.04, 0.01), sx * half * 0.52, y0 + H * 0.45, zf - 0.01);
        b.bolts('trim', [[sx * half * 0.26, y0 + H * 0.66, zf + 0.012], [sx * half * 0.78, y0 + H * 0.66, zf + 0.012], [sx * half * 0.26, y0 + H * 0.24, zf + 0.012], [sx * half * 0.78, y0 + H * 0.24, zf + 0.012]]);
      }
      b.add('hazard', box(half - 0.12, 0.045, 0.02), sx * (half / 2 - 0.02), y0 + 0.05, zf - 0.02, 0, 0, 0, false);
      b.add('armor2', bbox(0.07, H * 0.75, D.chestD * 0.62, 0.015), sx * (half + 0.02), ym + 0.02, -0.03, 0, 0, sx * 0.06);
      chestMarks(b, o, sx, half, y0, H, zf);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', bbox(D.chestW - 0.14, H + 0.14, 0.2, 0.04), 0, ym + 0.02, zb + 0.06);
    for (let i = 0; i < 6; i++) b.add('trim', box(0.022, H * 0.7, 0.07), -half * 0.5 + i * half * 0.2, ym, zb - 0.06, 0, 0, 0, false);
    for (const sx of [1, -1]) {
      b.add('trim', cyl(0.045, 0.055, H + 0.34, 8), sx * half * 0.7, ym + 0.17, zb - 0.02);
      b.add('inner', cyl(0.055, 0.045, 0.05, 8), sx * half * 0.7, ym + 0.17 + (H + 0.34) / 2, zb - 0.02);
    }
    b.add('hazard', box(D.chestW - 0.2, 0.05, 0.02), 0, y1 + 0.06, zb - 0.05, 0, 0, 0, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const j = J(sx);
    const at = V(j.x + sx * 0.08, j.y + 0.1, 0);
    plate(torso, pal, `${ok}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const d = D.padD;
      // heavy block pauldron seated on the joint: sloped top (front profile), deep outer face, lower lame
      const ps = Math.min(padK(D), 1.12);
      const P = (x: number, y: number): [number, number] => [j.x + sx * x * ps, j.y + y * ps];
      b.add('armor', slab([P(-0.08, 0.17), P(0.08, 0.24), P(0.22, 0.2), P(0.27, 0.08), P(0.26, -0.1), P(0.1, -0.05), P(-0.06, 0.06)], d, 0.04), 0, 0, 0);
      b.add('armor2', slab([P(0.12, -0.07), P(0.28, -0.12), P(0.27, -0.27), P(0.15, -0.25)], d * 0.84, 0.02), 0, 0, 0);
      b.add('inner', box(0.02, 0.1 * ps, d * 0.7), j.x + sx * 0.272 * ps, j.y - 0.01 * ps, 0, 0, 0, 0, false); // seam
      b.add('hazard', box(0.03, 0.1 * ps, d * 0.82), j.x + sx * 0.27 * ps, j.y + 0.12 * ps, 0, 0, 0, -sx * 0.3, false);
      b.bolts('trim', [[j.x + sx * 0.04 * ps, j.y + 0.225 * ps, d * 0.3], [j.x + sx * 0.04 * ps, j.y + 0.225 * ps, -d * 0.3], [j.x + sx * 0.16 * ps, j.y + 0.235 * ps, d * 0.3], [j.x + sx * 0.16 * ps, j.y + 0.235 * ps, -d * 0.3]], 'y', 0.02);
      if (sx > 0 && o !== 'vigilante') {
        b.add('trim', bbox(0.12, 0.09, 0.1, 0.015), j.x + sx * 0.1 * ps, j.y + 0.29 * ps, d * 0.25);
        b.add('lamp', cylZ(0.035, 0.02, 10), j.x + sx * 0.1 * ps, j.y + 0.29 * ps, d * 0.25 + 0.055, 0, 0, 0, false);
      } else if (sx < 0) b.add('paint', box(0.09, 0.012, d * 0.7), j.x + sx * 0.1 * ps, j.y + 0.235 * ps, 0, 0, 0, sx * 0.25, false);
      if (kind === 'heavy') b.add('armor2', bbox(0.26 * ps, 0.06, d * 0.8, 0.02), j.x + sx * 0.26 * ps, j.y - 0.32 * ps, 0, 0, 0, -sx * 1.4);
      padMarks(b, o, sx, V(j.x + sx * 0.1 * ps, j.y + 0.24 * ps, 0), d);
    });
  }

  plate(torso, pal, ok + ':abdomen', V(0, 0.3, 0.02), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor', bbox(D.chestW * 0.6, 0.12, D.chestD * 0.62, 0.03), 0, 0.39, -0.02);
    b.add('armor2', bbox(D.chestW * 0.5, 0.1, D.chestD * 0.56, 0.03), 0, 0.27, -0.02);
    for (const sx of [1, -1]) b.add('rust', bbox(0.07, 0.2, D.chestD * 0.36, 0.015), sx * D.chestW * 0.31, 0.32, -0.02);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.06, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', bbox(0.42, 0.22, 0.07, 0.02), 0, 0.05, D.chestD * 0.4, -0.18, 0, 0);
      b.add('hazard', box(0.36, 0.05, 0.02), 0, 0.1, D.chestD * 0.4 + 0.04, -0.18, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor2', bbox(0.07, 0.22, 0.34, 0.02), sx * (D.chestW * 0.33), 0.06, 0, 0, 0, sx * 0.16);
    });
  }
}

// ------------------------------------------------------------------ UPPER: refined humanoid shells
function upperArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.48, y1 = y0 + H, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2;
  const ps = padK(D);
  const ok = key + outfitKey(o);

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.03, -0.02), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor2', cyl(0.17, 0.24, 0.08, 16), 0, y1 + 0.01, -0.02);
    b.add('armor', arcY(0.15, 0.21, Math.PI * 1.1, Math.PI * 1.9, 0.15, 10), 0, y1 + 0.08, -0.02); // high rear collar
    b.add(o === 'citizen' ? 'gold' : 'rust', torus(0.18, 0.013, 5, 18), 0, y1 + 0.05, -0.02, Math.PI / 2, 0, 0, false);
    b.add('paint', box(0.045, 0.012, D.chestD * 0.5), 0, y1 + 0.05, -0.26, 0, 0, 0, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * half * 0.5, ym, zf * 0.3), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // sculpted pectoral shell (higher, narrower at the bottom) + flank shell + keel half + glow line
      b.add('armor', ell(), sx * half * 0.46, ym + 0.07, 0.0, 0.28, -sx * 0.15, -sx * 0.18, true, half * 0.55, H * 0.52, zf * 0.88);
      // silver collar-bone ridge along the top edge of the pectoral (bold read from the game camera)
      b.add('armor2', bbox(half * 0.7, 0.045, 0.07, 0.015), sx * half * 0.46, y1 - 0.04, zf * 0.55, 0.35, 0, -sx * 0.12);
      b.add('armor2', ell(12, 8), sx * (half - 0.1), ym - 0.06, -0.06, 0, 0, sx * 0.16, true, 0.11, H * 0.46, zf * 0.7);
      b.add('rust', box(half * 0.6, 0.014, 0.03), sx * half * 0.44, ym - H * 0.06, zf * 0.72, 0.28, -sx * 0.3, -sx * 0.1, false); // pec edge inlay
      b.add('rust', prism([[-0.02, 0], [0.06, 0.02], [0.06, H * 0.72], [-0.02, H * 0.82]], 0.045), sx * 0.03, y0 + 0.0, zf * 0.62);
      b.add('glow', box(half * 0.4, 0.016, 0.02), sx * half * 0.5, ym - H * 0.16, zf * 0.92, 0.3, -sx * 0.35, 0, false);
      chestMarks(b, o, sx, half * 0.9, y0 + 0.04, H * 0.85, zf * 0.86);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb + 0.1), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', ell(16, 10), 0, ym + 0.04, zb + 0.14, 0, 0, 0, true, D.chestW * 0.42, H * 0.6, 0.19);
    for (const sx of [1, -1]) {
      b.add('rust', bbox(0.13, H * 0.66, 0.09, 0.03), sx * half * 0.4, ym + 0.03, zb - 0.0);
      b.add('glow', box(0.05, H * 0.46, 0.02), sx * half * 0.4, ym + 0.03, zb - 0.05, 0, 0, 0, false);
    }
    b.add('armor2', bbox(0.09, H * 0.78, 0.05, 0.02), 0, ym + 0.03, zb - 0.02);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const j = J(sx);
    const at = V(j.x + sx * 0.06, j.y + 0.1, 0);
    plate(torso, pal, `${ok}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const d = D.padD;
      // bold layered pauldron (Phase 8): broad white dome over the joint with a silver flange rim and
      // raised crest, two silver / white lames cascading down the outside
      const cx = j.x + sx * 0.06 * ps, cy = j.y + 0.1 * ps;
      b.add('armor', ell(16, 10), cx, cy, 0, 0, 0, -sx * 0.3, true, 0.27 * ps, 0.16 * ps, d * 0.56);
      b.add('armor2', torus(1, 0.022, 4, 22), cx, cy - 0.01 * ps, 0, Math.PI / 2, -sx * 0.3, 0, false, 0.272 * ps, d * 0.565, 1);
      b.add('armor2', bbox(0.06 * ps, 0.05 * ps, d * 0.92, 0.015), cx - sx * 0.045 * ps, cy + 0.15 * ps, 0, 0, 0, -sx * 0.3); // crest
      b.add('rust', box(0.025, 0.02, d * 0.96), cx - sx * 0.045 * ps, cy + 0.18 * ps, 0, 0, 0, -sx * 0.3, false); // graphite ridge line
      b.add('armor2', ell(14, 8), j.x + sx * 0.23 * ps, j.y - 0.04 * ps, 0, 0, 0, -sx * 0.85, true, 0.2 * ps, 0.06 * ps, d * 0.52);
      b.add('armor', ell(14, 8), j.x + sx * 0.29 * ps, j.y - 0.17 * ps, 0, 0, 0, -sx * 1.15, true, 0.15 * ps, 0.05 * ps, d * 0.47);
      b.add('rust', torus(1, 0.014, 4, 20), j.x + sx * 0.23 * ps, j.y - 0.04 * ps, 0, Math.PI / 2, -sx * 0.85, 0, false, 0.2 * ps, d * 0.52, 1);
      if (kind === 'heavy') b.add('armor2', ell(14, 8), j.x + sx * 0.33 * ps, j.y - 0.29 * ps, 0, 0, 0, -sx * 1.35, true, 0.13 * ps, 0.045 * ps, d * 0.43);
      b.add('paint', box(0.05, 0.012, d * 0.7), cx + sx * 0.07 * ps, cy + 0.13 * ps, 0, 0, 0, -sx * 0.3, false);
      padMarks(b, o, sx, V(cx - sx * 0.04 * ps, cy + 0.17 * ps, 0), d);
    });
  }

  // segmented abdomen lames tapering into the slim waist
  plate(torso, pal, ok + ':abdomen', V(0, 0.3, 0), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    const s = D.chestW / 1.02;
    ([[0.42, 0.23, 'armor'], [0.33, 0.195, 'armor2'], [0.24, 0.165, 'armor']] as [number, number, 'armor' | 'armor2'][]).forEach(([y, r, mk]) => {
      b.add(mk, cyl(r * s, r * s * 0.9, 0.08, 14), 0, y, -0.01, 0, 0, 0, true, 1, 1, 0.72);
    });
    b.add('rust', box(0.05, 0.24, 0.03), 0, 0.33, 0.16 * s, -0.08, 0, 0, false);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.06, 0.12), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', prism([[0, 0.14], [0.05, 0.12], [0.07, -0.12], [0, -0.14]], 0.28), 0, 0.06, D.chestD * 0.34, -0.12, 0, 0);
      b.add('paint', box(0.04, 0.2, 0.02), 0, 0.06, D.chestD * 0.34 + 0.07, -0.12, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor2', ell(10, 6), sx * (D.chestW * 0.29), 0.06, 0.02, 0, 0, sx * 0.25, true, 0.045, 0.15, 0.19);
    });
  }
}

// ------------------------------------------------------------------ Phase 7 outfits (decoration, never tagged)
/**
 * Social role costume (contract.ts Outfit) on the torso: one merged segment (shared geometry, few
 * draw calls), attached to the inner frame (neck, waist, yoke) so it never floats when plates fall.
 * Plate-borne marks (spikes, war paint, stripes, lamp, gold edges) live in the plate recipes above.
 */
function buildOutfit(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, o: Outfit) {
  const zf = D.chestD / 2;
  const wr = 0.19 * D.k; // waist radius (belt)
  part(torso, pal, `${key}:outfit:${o}`, V(0, 0, 0), (b) => {
    switch (o) {
      case 'resident': {
        // rag scarf wound round the neck column with a hanging tail, cloth satchel on the left hip
        b.add('cloth', torus(0.12, 0.045, 6, 12), 0, 0.92, 0.0, Math.PI / 2 - 0.15, 0, 0, true, 1, 1.2, 1);
        b.add('cloth2', bbox(0.1, 0.32, 0.025, 0.008), -0.1, 0.78, 0.13, 0.2, 0, 0.18);
        b.add('cloth', bbox(0.2, 0.2, 0.11, 0.03), wr + 0.1, 0.06, 0.02, 0, 0, 0.08);
        b.add('cloth2', bbox(0.21, 0.07, 0.115, 0.02), wr + 0.1, 0.14, 0.02, 0, 0, 0.08);
        b.hose('rubber', [V(wr + 0.06, 0.15, 0.04), V(0.06, 0.5, 0.2), V(-0.16, 0.88, 0.08)], 0.013, 8); // strap
        break;
      }
      case 'mechanic': {
        // tool belt with pouches + wrench, short leather apron hanging from the belt
        b.add('cloth', torus(wr, 0.03, 4, 16), 0, 0.16, 0, Math.PI / 2, 0, 0, true, 1.08, 0.82, 1);
        b.add('trim', box(0.07, 0.06, 0.02), 0, 0.16, wr * 0.82 + 0.02, 0, 0, 0, false);
        for (const [x, z] of [[wr * 0.9, 0.05], [-wr * 0.85, 0.08], [wr * 0.5, -wr * 0.6]] as [number, number][]) b.add('cloth2', bbox(0.09, 0.11, 0.07, 0.015), x, 0.1, z);
        b.add('rod', box(0.03, 0.2, 0.015), -wr - 0.03, 0.06, 0.02, 0, 0, 0.12, false); // wrench handle
        b.add('rod', torus(0.035, 0.012, 4, 8), -wr - 0.04, -0.05, 0.02, 0, Math.PI / 2, 0, false);
        b.add('cloth', prism([[0, 0.02], [0.02, 0], [0.05, -0.34], [0.02, -0.34]], 0.36, 0.006), 0, 0.14, zf * 0.55);
        break;
      }
      case 'thug': {
        // heavy chain slung from the right shoulder yoke across to the left hip + studded belt
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 11; i++) {
          const t = i / 11;
          pts.push(V(-0.42 + 0.68 * t, 0.84 - 0.66 * t - Math.sin(t * Math.PI) * 0.06, zf * 0.92 + 0.04 + Math.sin(t * Math.PI) * 0.06));
        }
        pts.forEach((p, i) => b.add('rod', torus(0.035, 0.011, 4, 8), p.x, p.y, p.z, 0, i % 2 ? Math.PI / 2 : 0, -0.85, false));
        b.add('rubber', torus(wr, 0.032, 4, 16), 0, 0.15, 0, Math.PI / 2, 0, 0, true, 1.1, 0.85, 1);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          b.add('rod', new THREE.ConeGeometry(0.018, 0.05, 4), Math.cos(a) * wr * 1.12, 0.15, Math.sin(a) * wr * 0.88, 0, -a, -Math.PI / 2, false);
        }
        break;
      }
      case 'vigilante': {
        // white sash over the left shoulder + bandolier pouches
        b.hose('paint', [V(0.3, 0.86, zf * 0.7), V(0.1, 0.6, zf * 0.98 + 0.03), V(-0.18, 0.3, zf * 0.8), V(-0.22, 0.16, 0.1)], 0.03, 10);
        b.add('cloth', torus(wr, 0.03, 4, 16), 0, 0.16, 0, Math.PI / 2, 0, 0, true, 1.08, 0.82, 1);
        for (const x of [-0.08, 0.06]) b.add('cloth', bbox(0.08, 0.09, 0.06, 0.012), x, 0.16, wr * 0.82 + 0.03);
        break;
      }
      case 'laborer': {
        // hi-vis harness straps over the shoulders + reflective belt
        for (const sx of [1, -1]) {
          b.hose('cloth', [V(sx * 0.2, 0.2, zf * 0.7), V(sx * 0.24, 0.6, zf * 1.0 + 0.03), V(sx * 0.2, 0.98, 0.02), V(sx * 0.22, 0.6, -zf - 0.03), V(sx * 0.2, 0.2, -zf * 0.7)], 0.026, 14);
        }
        b.add('cloth', torus(wr, 0.034, 4, 16), 0, 0.16, 0, Math.PI / 2, 0, 0, true, 1.12, 0.86, 1);
        b.add('rod', torus(wr + 0.012, 0.012, 3, 16), 0, 0.16, 0, Math.PI / 2, 0, 0, false, 1.12, 0.86, 1);
        break;
      }
      case 'citizen': {
        // long cloak from the shoulders down the back (lined), gold clasp chain, front tabard with gold hem
        const geoCloak = (r0: number, r1: number) => new THREE.CylinderGeometry(r0, r1, 1.5, 14, 1, true, Math.PI * 0.62, Math.PI * 0.76);
        b.add('cloth', geoCloak(0.44, 0.6), 0, 0.24, -0.06, 0.06, 0, 0, true, 1.12, 1, 0.82);
        b.add('cloth2', geoCloak(0.43, 0.59), 0, 0.24, -0.06, 0.06, 0, 0, false, -1.1, 1, 0.8); // lining (mirrored = inward)
        b.add('gold', torus(1, 0.014, 4, 18, Math.PI * 0.76), 0, -0.5, -0.1, Math.PI / 2, 0, Math.PI * 0.12 + Math.PI, false, 0.6 * 1.12, 0.6 * 0.82, 1);
        b.hose('gold', [V(-0.3, 0.97, 0.02), V(0, 0.9, 0.16), V(0.3, 0.97, 0.02)], 0.012, 8);
        for (const sx of [1, -1]) b.add('gold', cylZ(0.04, 0.025, 10), sx * 0.3, 0.97, 0.03, 0, 0, 0, false);
        b.add('cloth', prism([[0, 0.02], [0.03, 0], [0.06, -0.58], [0.03, -0.58]], 0.26, 0.006), 0, 0.22, zf * 0.5);
        b.add('gold', box(0.27, 0.03, 0.02), 0, -0.34, zf * 0.5 + 0.07, 0, 0, 0, false);
        break;
      }
    }
  });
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
