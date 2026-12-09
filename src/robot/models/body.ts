import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../layout';
import type { Outfit, RobotLook, TorsoKind } from '../contract';
import { Palette, V, bbox, box, cyl, cylX, cylZ, facet, facetX, frameSeg, fsph, gearX, part, plate, prism, sph, torus, type Bucket, type MatKey } from './bodyKit';
import { buildHead } from './heads';
import { hybridBody } from '../hybrid';

/**
 * Torso + head models (body art; Phase 6.1 art pass, Phase 9 structural overhaul).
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
 * Phase 9 structure (all tiers): a V-shaped chest that tapers into a long segmented abdomen and a
 * narrow waist; the shoulder housings are geared joints carried by a clavicle yoke; working hydraulic
 * rams (clevis + pin + hose) between waist, cage and yoke; sharp faceted plates (bodyKit facet) in
 * place of rounded boxes / spheres.
 *
 * CORE PROTECTION (real armour, zone 'chest', ids guard.L / guard.R — salvage / damage / paint like
 * every other plate; no gameplay rule attached to the core):
 * - lower: the core sits in an open scrap cradle with bare energy conduits; guard.L is a crooked bent
 *   sheet tacked beside it, guard.R a small riveted patch + strap (incomplete, asymmetric). Both slots
 *   exist on every lower body, so the PLAYER (lower, starts nearly bare) fills them with salvaged chest
 *   plates (shape + donor colour kept) and gains real core cover. (The ids guard.L / guard.R sort
 *   first among the stage-3 plates in ArmorDamage.setCoverage, so a robot spawned with partial armour
 *   - the player starts at 15 % - has these slots EMPTY.)
 * - mid: an industrial protective frame (thick octagonal rim, mounting lugs, flanged power pipes) is
 *   part of the inner frame; guard.L / guard.R are heavy blast shutters with a slit between them, so
 *   the core light shows between the plates.
 * - upper: the housing is deep; guard.L / guard.R are thick two-layer plastron halves meeting at a
 *   narrow seam with a small protective window: only light leaking through the seam / window is seen.
 * Damage: stage 1 strips the collar (chestOuter) -> inner frame / pipes visible through the gaps;
 * stage 3 strips chest + core guards (one side first in real play) -> core + pipes exposed in the
 * housing; stage 4 -> bare skeleton with the core directly visible.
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

export interface TorsoDims {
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
  /** Phase 9: width / depth multipliers of the armour silhouette (std = 1). */
  w: number;
  d: number;
}

/** (Phase 9 follow-up: pad depths trimmed ~16 % so the side profile reads less boxy.) */
export const TORSO_DIMS: Record<TorsoKind, TorsoDims> = {
  light: { cw: 0.4, chestW: 0.86, chestH: 0.36, chestD: 0.52, padW: 0.38, padH: 0.22, padD: 0.42, padX: 0.74, padY: 0.95, k: 0.9, skirt: false, w: 0.9, d: 0.9 },
  std: { cw: 0.46, chestW: 1.02, chestH: 0.42, chestD: 0.62, padW: 0.48, padH: 0.28, padD: 0.52, padX: 0.78, padY: 0.97, k: 1, skirt: true, w: 1, d: 1 },
  heavy: { cw: 0.54, chestW: 1.24, chestH: 0.5, chestD: 0.76, padW: 0.62, padH: 0.36, padD: 0.67, padX: 0.88, padY: 1.0, k: 1.15, skirt: true, w: 1.16, d: 1.12 },
};

/** Folded manipulator joint angles (rotation.x of joints[0..2]); A unfolds from these. */
export const MANIPULATOR_FOLDED = [Math.PI + 0.25, -3.69, 2.7] as const;
/** Manipulator segment lengths (joint i -> joint i+1 along local +Y; the last one ends at `tip`). */
export const MANIPULATOR_LEN = [0.26, 0.22, 0.12] as const;

export type TK = 'l' | 'm' | 'u';

/** Tier-adjusted dims: mid is bulkier, upper keeps the base proportions. */
export function dims(kind: TorsoKind, t: TK): TorsoDims {
  const D = { ...TORSO_DIMS[kind] };
  if (t === 'm') {
    D.chestW *= 1.06; D.chestD *= 1.05; D.padW *= 1.1; D.padH *= 1.08; D.padD *= 1.05; D.padX += 0.03; D.w *= 1.06; D.d *= 1.05;
  }
  return D;
}

/** Core cavity depth (core part models sit recessed in the chest, see cores.ts). */
export const CORE_RECESS = 0.06;

export function buildBody(look: RobotLook): BodyModel {
  // Phase 10A: Blender GLB exterior when the representative model covers this look (else Phase 9)
  const hb = hybridBody(look);
  if (hb) return hb;
  return buildProceduralBody(look);
}

/** Phase 9 procedural torso + head (kept as the fallback / `?art=p9` look). */
export function buildProceduralBody(look: RobotLook): BodyModel {
  const pal = new Palette(look);
  const t = pal.tk;
  const kind: TorsoKind = look.torso in TORSO_DIMS ? look.torso : 'std';
  const D = dims(kind, t);
  const key = `torso9:${kind}:${t}`;

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;

  // ---------------------------------------------------------------- inner frame
  frameSeg(torso, pal, key + ':frame', (b) => torsoFrame(b, D, t));
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: t === 'u' ? 1.4 : 1, roughness: 0.35, metalness: 0.1 });
  // built-in core cell at the back of the cavity (a mounted core part sits in front of it)
  const core = new THREE.Mesh(cylZ(0.075, 0.05, 14), coreMat);
  core.position.copy(SOCKET_LAYOUT.core).add(V(0, 0, -CORE_RECESS - 0.02));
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
/** Thick curved shell in the front (XY) plane, extruded along Z (half drum, arch): faceted edges. */
const arcZ = (rIn: number, rOut: number, a0: number, a1: number, depth: number, n = 8) => facet(arcPts(rIn, rOut, a0, a1, n), depth, 0.01, { back: 0.01 });
/** Thick curved shell in the top (XZ) plane (angle from +X toward +Z), extruded along Y. */
const arcY = (rIn: number, rOut: number, a0: number, a1: number, h: number, n = 8) => facet(arcPts(rIn, rOut, a0, a1, n), h, 0.008, { back: 0.008 }).rotateX(Math.PI / 2);

type P2 = [number, number];
const centre = (pts: P2[]): P2 => {
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; }
  return [cx / pts.length, cy / pts.length];
};
/** Mirror a profile drawn for the robot's LEFT side (+X) to side sx. */
const mx = (pts: P2[], sx: number): P2[] => pts.map(([x, y]) => [x * sx, y]);
/** Scale a profile in x (width class). */
const sw = (pts: P2[], w: number): P2[] => pts.map(([x, y]) => [x * w, y]);

/**
 * Faceted plate from an ABSOLUTE front profile [x, y] (torso space): re-centred so rx / ry / rz pivot
 * on the plate's own centre. Front face at z + depth / 2.
 */
function fplate(b: Bucket, mk: MatKey, pts: P2[], depth: number, z: number, bevel = 0.02, rx = 0, ry = 0, rz = 0, bulge = 0, back = 0) {
  const [cx, cy] = centre(pts);
  b.add(mk, facet(pts.map(([x, y]) => [x - cx, y - cy] as P2), depth, bevel, { bulge, back }), cx, cy, z, rx, ry, rz);
}
/** Faceted side plate from an ABSOLUTE side profile [z, y] at x (width along X). */
function fside(b: Bucket, mk: MatKey, pts: P2[], width: number, x: number, bevel = 0.012, rx = 0, ry = 0, rz = 0) {
  const [cz, cy] = centre(pts);
  b.add(mk, facetX(pts.map(([z, y]) => [z - cz, y - cy] as P2), width, bevel), x, cy, cz, rx, ry, rz);
}

// ------------------------------------------------------------------ frame
/**
 * Inner frame (never tagged): vertebra column, V-tapered rib hoops, sternum keel, clavicle yoke with
 * geared shoulder housings, neck column, core cradle (per tier), waist joint (per tier), back bracket,
 * hydraulic rams. Lower = pipes / cables / bare energy conduits, mid = industrial core frame + flanged
 * power pipes + gearbox waist + roll bar, upper = slim spine, deep core housing, glow strips.
 */
function torsoFrame(b: Bucket, D: TorsoDims, t: TK) {
  const { cw, k, w } = D;
  const L = SOCKET_LAYOUT;
  const tr: MatKey = t === 'u' ? 'trim' : 'rod';
  const C = L.core;
  // ---- waist joint (low, narrow: the torso reads long)
  if (t === 'u') {
    b.add('frame', cyl(0.085 * k, 0.11 * k, 0.14, 12), 0, 0.07, 0);
    b.add('trim', torus(0.1 * k, 0.014, 4, 16), 0, 0.14, 0, Math.PI / 2, 0, 0, false);
    for (let i = 0; i < 3; i++) b.add('inner', cyl(0.07 * k, 0.075 * k, 0.04, 10), 0, 0.19 + i * 0.06, -0.02, 0, 0, 0, false);
  } else if (t === 'm') {
    // gearbox: housing + drive gear + output shaft
    b.add('frame', bbox(0.32 * k, 0.15, 0.26 * k, 0.02), 0, 0.075, 0);
    b.add('trim', gearX(0.1 * k, 0.04, 12), 0.17 * k, 0.09, 0, 0, 0, 0, false);
    b.add('rod', cylX(0.035, 0.42 * k, 8), 0, 0.09, 0, 0, 0, 0, false);
    b.add('inner', cyl(0.09 * k, 0.1 * k, 0.12, 8), 0, 0.2, -0.02);
  } else {
    // exposed universal joint: ring bearing + cross + gear ring
    b.add('frame', cyl(0.13 * k, 0.15 * k, 0.12, 9), 0, 0.06, 0);
    b.add('trim', gearX(0.12 * k, 0.03, 10), 0, 0.15, 0, 0, Math.PI / 2, Math.PI / 2, false);
    b.add('inner', cyl(0.08 * k, 0.09 * k, 0.14, 7), 0, 0.22, -0.02);
  }
  // ---- spine: column + vertebra discs
  b.add('frame', box(0.06 * k, 0.78, 0.06 * k), 0, 0.5, -0.11);
  for (let y = 0.2; y < 0.9; y += 0.07) b.add(t === 'u' ? 'frame' : 'inner', cyl(0.062 * k, 0.062 * k, 0.03, 8), 0, y, -0.11, 0, 0, 0, false);
  // ---- V-tapered rib hoops (narrow at the bottom), open at the front
  const ribs = D.k > 1 ? [0.5, 0.58, 0.66, 0.74, 0.82] : [0.52, 0.61, 0.7, 0.79];
  ribs.forEach((y, i) => {
    const f = i / (ribs.length - 1);
    const r = (cw / 2) * (0.72 + 0.32 * f);
    b.add('frame', torus(r, 0.016 * k, 4, 14, Math.PI * 2 * 0.78), 0, y, -0.03, Math.PI / 2, 0, 2.3, true, 1, 1, 0.17 / r);
  });
  // sternum keel: twin bars from the core cradle up to the collar
  for (const sx of [1, -1]) b.rod('frame', V(sx * 0.07, C.y + 0.1, 0.17), V(sx * 0.05, 0.88, 0.12), 0.018 * k, 5);
  // cage top / bottom frames (faceted)
  fplate(b, 'frame', sw([[-0.26, 0.84], [0.26, 0.84], [0.22, 0.89], [-0.22, 0.89]], w), 0.26, -0.03, 0.01);
  fplate(b, 'frame', sw([[-0.17, 0.47], [0.17, 0.47], [0.14, 0.51], [-0.14, 0.51]], w), 0.22, -0.03, 0.01);
  // ---- clavicle yoke (neck base -> shoulder housings, rising slightly) + geared shoulder housings
  for (const s of [L.armL, L.armR]) {
    const sx = Math.sign(s.x);
    b.rod('frame', V(sx * 0.08, 0.86, -0.03), V(sx * 0.44, s.y + 0.04, -0.02), 0.032 * k, 6);
    fplate(b, 'frame', mx([[0.1, 0.83], [0.42, s.y - 0.01], [0.44, s.y + 0.07], [0.12, 0.9]], sx), 0.06 * k, -0.03, 0.01);
    b.gearJoint(0.082 * k, 0.12, sx * 0.5, s.y, 0, sx > 0 ? 1 : -1, 'frame', tr);
    b.rod('frame', V(sx * cw * 0.36, 0.5, 0), V(sx * 0.44, s.y - 0.03, 0), 0.02 * k, 6);
  }
  // ---- neck column + ring
  b.add('frame', cyl(0.055 * k, 0.075 * k, 0.2, 8), 0, L.head.y - 0.06, 0);
  b.add('inner', torus(0.085 * k, 0.018, 4, 12), 0, 0.9, 0, Math.PI / 2, 0, 0, false);
  if (t !== 'u') for (const sx of [1, -1]) b.piston(V(sx * 0.12, 0.84, -0.06), V(sx * 0.06, 0.97, -0.03), 0.016);
  // ---- back mount bracket (back socket) + connector to the spine
  b.add('frame', bbox(0.22, 0.22, 0.05, 0.01), L.back.x, L.back.y, -0.27);
  b.add('frame', box(0.06, 0.06, 0.14), L.back.x, L.back.y, -0.18);
  // ---- hydraulic rams: waist -> cage flanks (all tiers keep the waist working)
  for (const sx of [1, -1]) b.ram(V(sx * 0.11, 0.1, 0.05), V(sx * (cw * 0.33), 0.5, 0.08), 0.026 * k, t === 'm' ? 'trim' : 'frame', t === 'u' ? null : 'rubber');
  // shoulder lift rams (lower / mid): cage flank -> yoke above the arm socket
  if (t !== 'u') for (const sx of [1, -1]) b.ram(V(sx * (cw * 0.38), 0.52, 0.1), V(sx * 0.45, 0.84, 0.07), 0.024 * k, t === 'm' ? 'trim' : 'frame', null);
  if (D.k > 1) for (const sx of [1, -1]) b.piston(V(sx * cw / 2, 0.55, -0.12), V(sx * 0.5, 0.72, -0.1), 0.03);

  // ---- core cradle + tier detail
  const cz = C.z - CORE_RECESS;
  if (t === 'u') {
    // deep housing (cup) + thin collar ring + glow strips; spine cover strip
    b.add('inner', cyl(0.17, 0.15, 0.12, 12), C.x, C.y, cz - 0.12, Math.PI / 2, 0, 0); // housing back
    b.add('trim', torus(0.16, 0.014, 4, 16), C.x, C.y, cz + 0.04, 0, 0, 0, false);
    for (const sx of [1, -1]) {
      b.add('glow', box(0.018, 0.22, 0.02), sx * (cw / 2 + 0.01), 0.66, 0.05, 0, 0, 0, false);
      b.rod('trim', V(sx * 0.15, C.y, cz), V(sx * cw * 0.4, C.y + 0.18, 0.02), 0.022, 6); // housing mounts
    }
    b.add('glow', box(0.02, 0.5, 0.02), 0, 0.55, -0.145, 0, 0, 0, false);
  } else if (t === 'm') {
    // industrial protective frame: thick octagonal rim, four bolted mounting lugs, flanged power pipes
    b.add('trim', torus(0.165, 0.035, 4, 8), C.x, C.y, cz + 0.03, 0, 0, Math.PI / 8);
    b.add('inner', cyl(0.16, 0.16, 0.1, 8), C.x, C.y, cz - 0.1, Math.PI / 2, Math.PI / 8, 0);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      b.add('frame', bbox(0.07, 0.07, 0.09, 0.012), C.x + Math.cos(a) * 0.2, C.y + Math.sin(a) * 0.2, cz + 0.0, 0, 0, a);
      b.bolts('rod', [[C.x + Math.cos(a) * 0.2, C.y + Math.sin(a) * 0.2, cz + 0.05]], 'z', 0.014);
    }
    for (const sx of [1, -1]) {
      b.conduit('frame', [V(sx * 0.17, C.y - 0.04, cz), V(sx * 0.26, C.y - 0.02, 0.1), V(sx * cw * 0.42, C.y + 0.16, 0.0), V(sx * 0.44, 0.7, -0.02)], 0.028, 'trim', 3);
      b.conduit('rubber', [V(sx * 0.1, C.y - 0.15, cz - 0.02), V(sx * 0.12, 0.22, 0.06), V(sx * 0.08, 0.12, 0.02)], 0.02, 'trim', 1, 8);
    }
    // roll bar over the shoulders with two work lamps, hydraulic lines
    b.hose('frame', [V(-0.3, 0.5, -0.17), V(-0.34, 0.95, -0.2), V(-0.18, 1.08, -0.2), V(0.18, 1.08, -0.2), V(0.34, 0.95, -0.2), V(0.3, 0.5, -0.17)], 0.028, 16);
    for (const sx of [1, -1]) {
      b.add('frame', bbox(0.09, 0.07, 0.08, 0.012), sx * 0.24, 1.07, -0.15);
      b.add('lamp', cylZ(0.028, 0.02, 8), sx * 0.24, 1.07, -0.105, 0, 0, 0, false);
    }
  } else {
    // open scrap cradle: clamp ring + strap struts to the cage, bare energy conduits + loose cables
    b.add('frame', torus(0.13, 0.02, 4, 10), C.x, C.y, cz + 0.02, 0, 0, 0.2);
    for (const a of [0.5, 2.4, 4.3]) b.rod('frame', V(C.x + Math.cos(a) * 0.13, C.y + Math.sin(a) * 0.13, cz + 0.02), V(Math.cos(a) * cw * 0.36, C.y + Math.sin(a) * 0.2 + 0.08, 0.02), 0.014, 4);
    b.hose('glow', [V(0.05, C.y + 0.1, cz), V(0.12, C.y + 0.24, 0.08), V(0.3, 0.7, 0.02), V(0.44, 0.76, 0.0)], 0.011, 10);
    b.hose('glow', [V(-0.06, C.y - 0.1, cz), V(-0.1, 0.24, 0.05), V(-0.04, 0.12, -0.04)], 0.01, 8);
    b.hose('rubber', [V(0.1, 0.22, -0.12), V(cw / 2 + 0.06, 0.5, -0.04), V(0.42, 0.76, 0.06)], 0.02);
    b.hose('rubber', [V(-0.09, C.y + 0.02, cz), V(-0.2, C.y + 0.1, 0.15), V(-cw / 2 - 0.02, 0.66, 0.1)], 0.017);
    b.hose('inner', [V(0.04, 0.86, -0.12), V(0.18, 0.7, -0.2), V(0.12, 0.3, -0.16)], 0.014);
    b.add('rust', bbox(0.14, 0.18, 0.1, 0.01), -0.12, 0.62, -0.17, 0, 0.2, 0.1);
    b.rod('trim', V(-cw / 2, 0.47, 0.1), V(0.06, 0.84, 0.12), 0.015, 5);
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
    b.add('paint', box(0.07, H * 1.05, 0.02), sx * half * 0.5, y0 + H * 0.5, zf + 0.025, 0, 0, sx * 0.55, false);
    for (let i = 0; i < 3; i++) b.add('rod', new THREE.ConeGeometry(0.022, 0.07, 5), sx * (0.1 + i * half * 0.3), y0 + H - 0.02, zf - 0.02, 0.9, 0, 0, false);
  } else if (o === 'vigilante' && sx > 0) {
    b.add('paint', box(0.06, H * 0.95, 0.02), sx * half * 0.42, y0 + H * 0.5, zf + 0.025, 0, 0, 0, false);
  } else if (o === 'laborer') {
    b.add('paint', box(half * 0.9, 0.07, 0.02), sx * half * 0.5, y0 + H * 0.35, zf + 0.03, 0, 0, 0, false);
    b.add('rod', box(half * 0.9, 0.022, 0.024), sx * half * 0.5, y0 + H * 0.35, zf + 0.035, 0, 0, 0, false);
  } else if (o === 'citizen') {
    b.add('gold', box(0.02, H * 0.8, 0.02), sx * (half - 0.08), y0 + H * 0.5, zf - 0.02, 0, 0, 0, false);
  } else if (o === 'resident' && sx < 0) {
    b.add('cloth', bbox(half * 0.55, H * 0.5, 0.02, 0.006), sx * half * 0.45, y0 + H * 0.45, zf + 0.03, 0.05, 0, 0.12);
    b.add('rubber', box(half * 0.75, 0.025, 0.03), sx * half * 0.45, y0 + H * 0.62, zf + 0.04, 0, 0, 0.12, false);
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

/** Chest silhouette (robot's left half, std width): V-taper from the shoulder line to the sternum. */
const PEC: P2[] = [[0.06, 0.6], [0.06, 0.9], [0.3, 0.935], [0.43, 0.87], [0.46, 0.73], [0.36, 0.59], [0.2, 0.555]];
/** Pectoral plate centre z (front surface ≈ z + depth / 2). */
const PEC_Z = (D: TorsoDims) => 0.25 * D.d;

// ------------------------------------------------------------------ LOWER: layered scrap sheets over an exposed frame
function lowerArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.5, y1 = 0.92, ym = (y0 + y1) / 2;
  const zf = PEC_Z(D) + 0.05;
  const ps = padK(D);
  const ok = key + outfitKey(o);
  const W = D.w;
  const C = SOCKET_LAYOUT.core;

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.03, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    // bent gorget sheets around the neck + pipe ring, bolted to the yoke
    fside(b, 'armor2', [[-0.17, 0], [0.13, 0], [0.18, 0.06], [-0.17, 0.09]].map(([z, y]) => [z - 0.02, y + y1 - 0.02] as P2), 0.44 * W, 0.02, 0.012, 0, 0.05, 0.04);
    b.add('trim', torus(0.16, 0.03, 5, 12), 0, y1 + 0.07, -0.01, Math.PI / 2, 0, 0);
    fplate(b, 'armor', [[-0.2, y1 - 0.06], [0.16, y1 - 0.08], [0.2, y1 + 0.02], [-0.14, y1 + 0.04]], 0.04, zf - 0.04, 0.012, -0.5, 0, -0.05);
    b.bolts('trim', [[-0.26, y1 + 0.07, 0.08], [0.28, y1 + 0.07, 0.06], [0.26, y1 + 0.07, -0.16]], 'y', 0.017);
    if (o === 'thug') for (const sx of [1, -1]) b.add('rod', new THREE.ConeGeometry(0.025, 0.1, 5), sx * 0.2, y1 + 0.1, -0.06, -0.3, 0, -sx * 0.4, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * 0.26 * W, 0.75, zf), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      if (sx > 0) {
        // two overlapping bent sheets (a big pec sheet + a skewed lower sheet) with a weld seam
        fplate(b, 'armor', mx(sw(PEC, W), sx), 0.05, zf - 0.02, 0.018, -0.1, -sx * 0.12, 0, 0.02);
        fplate(b, 'armor2', mx(sw([[0.12, 0.56], [0.4, 0.62], [0.42, 0.72], [0.16, 0.7]], W), sx), 0.03, zf + 0.03, 0.01, 0.12, -sx * 0.18, sx * 0.06);
        b.add('trim', box(0.28 * W, 0.014, 0.016), sx * 0.27 * W, 0.705, zf + 0.05, 0.12, -sx * 0.18, sx * 0.06, false); // weld bead
        b.bolts('trim', [[sx * 0.1, 0.88, zf + 0.02], [sx * 0.4 * W, 0.84, zf - 0.02], [sx * 0.3 * W, 0.6, zf + 0.04]]);
      } else {
        // curved fender shell wrapped round the outer front corner + a riveted patch
        b.add('rust', arcY(0.36 * W, 0.4 * W, 0.2, 1.35, 0.34, 7), sx * 0.06, ym + 0.04, -0.08, 0, Math.PI, 0);
        fplate(b, 'armor', mx(sw([[0.06, 0.66], [0.06, 0.9], [0.26, 0.93], [0.3, 0.7]], W), sx), 0.04, zf - 0.01, 0.015, -0.08, -sx * 0.1, 0);
        fplate(b, 'armor2', mx([[0.1, 0.72], [0.24, 0.7], [0.25, 0.84], [0.12, 0.85]], sx), 0.025, zf + 0.03, 0.008, -0.1, 0.2, 0.14);
        b.bolts('trim', [[sx * 0.12, 0.83, zf + 0.04], [sx * 0.22, 0.74, zf + 0.04]]);
      }
      // side rib plate: open frame visible between it and the breastplate
      fside(b, sx > 0 ? 'armor2' : 'armor', [[-0.18, 0.56], [0.12, 0.58], [0.16, 0.86], [-0.16, 0.88]], 0.05, sx * (half - 0.02) * 0.92, 0.01, 0, 0, sx * 0.08);
      chestMarks(b, o, sx, half * 0.8, y0 + 0.05, H * 0.9, zf + 0.02);
    });
  }

  // ---- core guards: improvised scrap tacked BESIDE the exposed core (incomplete, asymmetric)
  const czf = C.z + 0.06;
  plate(torso, pal, ok + ':guard.L', V(0.13, C.y, czf), { id: 'guard.L', region: 'torso', zone: 'chest', order: 1 }, (b) => {
    // crooked bent sheet with a notch: the core still shows through the gap next to it
    fplate(b, 'rust', [[0.03, 0.49], [0.07, 0.58], [0.23, 0.57], [0.25, 0.36], [0.18, 0.27], [0.1, 0.29], [0.115, 0.43]], 0.022, czf, 0.006, 0.05, -0.3, 0.06);
    fplate(b, 'rust', [[0.2, 0.3], [0.26, 0.33], [0.26, 0.52], [0.21, 0.55]], 0.02, czf - 0.04, 0.005, 0, -0.9, 0); // folded edge
    for (const [x, y] of [[0.08, 0.56], [0.22, 0.54], [0.2, 0.3]] as P2[]) b.add('rust', sph(0.016, 5, 4), x, y, czf + 0.02, 0, 0, 0, false); // tack welds (one material: 1 draw call)
  });
  plate(torso, pal, ok + ':guard.R', V(-0.13, C.y + 0.04, czf), { id: 'guard.R', region: 'torso', zone: 'chest', order: 2 }, (b) => {
    // small riveted patch high on the right + a bent strap bar running down past the core
    fplate(b, 'armor', [[-0.05, 0.47], [-0.06, 0.58], [-0.21, 0.57], [-0.2, 0.45]], 0.022, czf, 0.006, -0.1, 0.25, -0.08);
    b.rod('armor', V(-0.1, 0.55, czf + 0.01), V(-0.17, 0.27, czf - 0.02), 0.012, 4);
    b.bolts('armor', [[-0.08, 0.55, czf + 0.02], [-0.18, 0.55, czf + 0.02], [-0.18, 0.48, czf + 0.02], [-0.17, 0.28, czf]], 'z', 0.013);
  });

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    fplate(b, 'armor', sw([[-0.3, 0.52], [0.3, 0.52], [0.38, 0.8], [0.3, 0.93], [-0.3, 0.93], [-0.38, 0.8]], W), 0.09, zb + 0.07, 0.02, 0, 0, 0.03, 0, 0.02);
    fplate(b, 'armor2', [[-0.34, 0.62], [-0.06, 0.6], [-0.04, 0.84], [-0.3, 0.86]], 0.04, zb + 0.0, 0.01, 0.05, Math.PI, -0.08);
    // strapped gas bottle, vents, exhaust pipe
    b.add('rust', cyl(0.08, 0.08, H * 0.95, 9), half * 0.45, ym, zb - 0.05);
    b.add('rust', sph(0.08, 9, 5), half * 0.45, ym + H * 0.47, zb - 0.05, 0, 0, 0, true, 1, 0.6, 1);
    for (const dy of [-0.1, 0.1]) b.add('trim', box(0.19, 0.022, 0.19), half * 0.45, ym + dy, zb - 0.04, 0, 0, 0, false);
    b.hose('trim', [V(-half * 0.3, ym - 0.12, zb - 0.0), V(-half * 0.44, ym + 0.12, zb - 0.08), V(-half * 0.42, y1 + 0.18, zb - 0.06)], 0.03, 8);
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
        b.add('rust', arcZ(r - 0.03, r, a0, a1, d, 9), cx, cy, 0);
        for (const z of [-d * 0.38, d * 0.38]) b.add('trim', arcZ(r, r + 0.018, a0, a1, 0.03, 9), cx, cy, z);
        const [c0, c1] = shArc(sx, 1.15, 0.45);
        b.add('armor', arcZ(r * 0.92 - 0.025, r * 0.92, c0, c1, d * 0.86, 5), cx + sx * 0.04, cy - 0.11, 0);
        b.add('trim', bbox(0.12, 0.05, 0.16, 0.01), j.x - sx * 0.12, j.y + r * 0.7, 0);
        top = V(cx, cy + r, 0);
      } else {
        // stacked bent sheets cascading down the outside like lames, each a bit askew (faceted)
        const LM: [number, number, number, number][] = [[0.0, 0.2, 0.22, 1.0], [0.12, 0.09, 0.7, 0.88], [0.19, -0.05, 1.1, 0.74]];
        LM.forEach(([dx, dy, rz, s], i) => b.add(i === 1 ? 'armor2' : 'armor',
          facet([[-0.18 * ps * s, -0.022], [0.18 * ps * s, -0.022], [0.15 * ps * s, 0.022], [-0.15 * ps * s, 0.022]], d * s, 0.01, { back: 0.01 }),
          j.x + sx * dx * ps, j.y + dy * ps, (i - 1) * 0.02, 0.04 * (i - 1), 0.05 * i, -sx * rz));
        b.bolts('trim', [[j.x + sx * 0.02, j.y + 0.235 * ps, 0.12], [j.x - sx * 0.06, j.y + 0.22 * ps, -0.14]], 'y', 0.018);
        top = V(j.x, j.y + 0.23 * ps, 0);
      }
      if (kind === 'heavy') b.add('armor2', bbox(0.3 * ps, 0.05, d * 0.8, 0.012), j.x + sx * 0.24 * ps, j.y - 0.14 * ps, 0, 0, 0, -sx * 1.35);
      padMarks(b, o, sx, top, d);
    });
  }

  // segmented scrap lames down the long abdomen (waist rams stay visible at the sides)
  plate(torso, pal, ok + ':abdomen', V(0, 0.28, 0.06), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    fplate(b, 'armor2', sw([[-0.15, 0.3], [0.17, 0.29], [0.15, 0.37], [-0.13, 0.38]], W), 0.05, 0.2 * D.d, 0.012, -0.08, 0.05, 0);
    fplate(b, 'armor', sw([[-0.14, 0.2], [0.14, 0.21], [0.12, 0.28], [-0.12, 0.28]], W), 0.05, 0.19 * D.d, 0.012, -0.12, -0.04, 0.03);
    fplate(b, 'armor2', [[-0.11, 0.12], [0.1, 0.12], [0.08, 0.18], [-0.09, 0.19]], 0.04, 0.17 * D.d, 0.01, -0.15, 0, -0.04);
    b.add('rust', bbox(0.06, 0.2, 0.24, 0.01), -0.17 * W, 0.28, 0.0, 0, 0, -0.1);
    b.bolts('trim', [[0.14, 0.34, 0.22 * D.d], [-0.12, 0.24, 0.21 * D.d]], 'z', 0.014);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.04, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      fplate(b, 'armor', [[0.0, -0.06], [0.2, -0.05], [0.21, 0.13], [0.01, 0.14]], 0.035, D.chestD * 0.36, 0.01, -0.25, 0.1, 0.06);
      fplate(b, 'rust', [[-0.03, -0.02], [-0.21, -0.03], [-0.2, 0.13], [-0.02, 0.14]], 0.035, D.chestD * 0.35, 0.01, -0.2, -0.15, -0.1);
      for (const sx of [1, -1]) b.rod('trim', V(sx * 0.11, 0.16, D.chestD * 0.37), V(sx * 0.11, 0.22, D.chestD * 0.33), 0.008, 4);
    });
  }
}

// ------------------------------------------------------------------ MID: heavy industrial work machine
function midArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.5, y1 = 0.92, ym = (y0 + y1) / 2;
  const zf = PEC_Z(D) + 0.06;
  const ok = key + outfitKey(o);
  const W = D.w;
  const C = SOCKET_LAYOUT.core;

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.05, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    // sloped engine-hood collar (top facets catch the light from the 45° camera)
    fside(b, 'armor', [[-0.24, y1 - 0.02], [0.26, y1 - 0.02], [0.17, y1 + 0.08], [-0.2, y1 + 0.11]], 0.62 * W, 0, 0.025);
    b.add('hazard', box(0.5 * W, 0.04, 0.02), 0, y1 + 0.03, 0.25, -0.75, 0, 0, false);
    b.add('inner', cyl(0.13, 0.15, 0.05, 12), 0, y1 + 0.12, -0.03);
    for (const sx of [1, -1]) {
      b.add('armor', bbox(0.1, 0.08, 0.08, 0.015), sx * 0.3 * W, y1 + 0.08, 0.16);
      b.add('lamp', cylZ(0.032, 0.02, 10), sx * 0.3 * W, y1 + 0.08, 0.205, 0, 0, 0, false);
    }
    if (o === 'thug') for (const sx of [1, -1]) b.add('inner', new THREE.ConeGeometry(0.03, 0.12, 5), sx * 0.24, y1 + 0.14, -0.08, -0.3, 0, -sx * 0.4, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * 0.27 * W, 0.76, zf), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // partial chest armour: thick chamfered pec block (the core frame below stays open)
      fplate(b, 'armor', mx(sw([[0.07, 0.62], [0.07, 0.91], [0.32, 0.94], [0.47, 0.86], [0.49, 0.7], [0.38, 0.6]], W), sx), 0.11, zf - 0.03, 0.035, -0.06, 0, 0, 0.015);
      if (sx > 0) {
        // intake grille: louvres across the block
        for (let i = 0; i < 4; i++) b.add('trim', box(0.24 * W, 0.022, 0.035), sx * 0.26 * W, 0.66 + i * 0.055, zf + 0.04, -0.4, 0, 0, false);
      } else {
        fplate(b, 'armor2', mx(sw([[0.14, 0.66], [0.38, 0.66], [0.38, 0.84], [0.14, 0.84]], W), sx), 0.03, zf + 0.04, 0.01);
        b.bolts('trim', [[sx * 0.17 * W, 0.82, zf + 0.06], [sx * 0.35 * W, 0.82, zf + 0.06], [sx * 0.17 * W, 0.68, zf + 0.06], [sx * 0.35 * W, 0.68, zf + 0.06]]);
      }
      b.add('hazard', box(0.3 * W, 0.04, 0.02), sx * 0.26 * W, 0.625, zf + 0.025, 0, 0, sx * 0.05, false);
      fside(b, 'armor', [[-0.22, 0.58], [0.14, 0.6], [0.16, 0.88], [-0.2, 0.9]], 0.07, sx * (half + 0.01), 0.015, 0, 0, sx * 0.06);
      chestMarks(b, o, sx, half * 0.8, y0 + 0.08, H * 0.85, zf + 0.03);
    });
  }

  // ---- core guards: heavy blast shutters; the slit between them shows the core light
  const czf = C.z + 0.07;
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'guard.L' : 'guard.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * 0.14, C.y, czf), { id, region: 'torso', zone: 'chest', order: sx > 0 ? 1 : 2 }, (b) => {
      fplate(b, 'armor2', mx([[0.036, 0.27], [0.036, 0.58], [0.19, 0.61], [0.25, 0.53], [0.25, 0.32], [0.19, 0.25]], sx), 0.09, czf, 0.025, 0, 0, 0, 0, 0.01);
      for (let i = 0; i < 3; i++) b.add('trim', box(0.16, 0.018, 0.02), sx * 0.15, 0.33 + i * 0.1, czf + 0.046, 0, 0, 0, false); // armour ribs
      b.bolts('trim', [[sx * 0.065, 0.29, czf + 0.046], [sx * 0.065, 0.56, czf + 0.046], [sx * 0.22, 0.34, czf + 0.046], [sx * 0.22, 0.51, czf + 0.046]], 'z', 0.014);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    fplate(b, 'armor', sw([[-0.38, 0.5], [0.38, 0.5], [0.44, 0.84], [0.36, 0.97], [-0.36, 0.97], [-0.44, 0.84]], W), 0.2, zb + 0.06, 0.04, 0, Math.PI, 0);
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
      const P = (x: number, y: number): P2 => [j.x + sx * x * ps, j.y + y * ps];
      b.add('armor', facet([P(-0.08, 0.17), P(0.08, 0.24), P(0.22, 0.2), P(0.27, 0.08), P(0.26, -0.1), P(0.1, -0.05), P(-0.06, 0.06)], d, 0.045, { back: 0.03, bulge: 0.05 }), 0, 0, 0);
      b.add('armor2', facet([P(0.12, -0.07), P(0.28, -0.12), P(0.27, -0.27), P(0.15, -0.25)], d * 0.84, 0.02, { back: 0.02 }), 0, 0, 0);
      b.add('hazard', box(0.03, 0.1 * ps, d * 0.82), j.x + sx * 0.27 * ps, j.y + 0.12 * ps, 0, 0, 0, -sx * 0.3, false);
      b.bolts('trim', [[j.x + sx * 0.04 * ps, j.y + 0.225 * ps, d * 0.3], [j.x + sx * 0.04 * ps, j.y + 0.225 * ps, -d * 0.3], [j.x + sx * 0.16 * ps, j.y + 0.235 * ps, d * 0.3], [j.x + sx * 0.16 * ps, j.y + 0.235 * ps, -d * 0.3]], 'y', 0.02);
      if (sx > 0 && o !== 'vigilante') {
        b.add('trim', bbox(0.12, 0.09, 0.1, 0.015), j.x + sx * 0.1 * ps, j.y + 0.29 * ps, d * 0.25);
        b.add('lamp', cylZ(0.035, 0.02, 10), j.x + sx * 0.1 * ps, j.y + 0.29 * ps, d * 0.25 + 0.055, 0, 0, 0, false);
      }
      if (kind === 'heavy') b.add('armor2', bbox(0.26 * ps, 0.06, d * 0.8, 0.02), j.x + sx * 0.26 * ps, j.y - 0.32 * ps, 0, 0, 0, -sx * 1.4);
      padMarks(b, o, sx, V(j.x + sx * 0.1 * ps, j.y + 0.24 * ps, 0), d);
    });
  }

  plate(torso, pal, ok + ':abdomen', V(0, 0.26, 0.04), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    // stacked work-machine lames over the long abdomen + side guards
    fplate(b, 'armor', sw([[-0.2, 0.25], [0.2, 0.25], [0.18, 0.33], [-0.18, 0.33]], W), 0.36 * D.d, 0.0, 0.03, 0, 0, 0, 0, 0.02);
    fplate(b, 'armor2', sw([[-0.17, 0.15], [0.17, 0.15], [0.16, 0.23], [-0.16, 0.23]], W), 0.32 * D.d, 0.0, 0.025, 0, 0, 0, 0, 0.02);
    for (const sx of [1, -1]) b.add('armor2', bbox(0.06, 0.2, 0.26 * D.d, 0.015), sx * 0.24 * W, 0.26, -0.02);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.04, 0.14), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      fplate(b, 'armor', [[-0.2, -0.06], [0.2, -0.06], [0.22, 0.14], [-0.22, 0.14]], 0.07, D.chestD * 0.4, 0.025, -0.18, 0, 0);
      b.add('hazard', box(0.36, 0.045, 0.02), 0, 0.09, D.chestD * 0.4 + 0.045, -0.18, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor', bbox(0.07, 0.22, 0.34, 0.02), sx * (D.chestW * 0.3), 0.04, 0, 0, 0, sx * 0.16);
    });
  }
}

// ------------------------------------------------------------------ UPPER: refined humanoid layered shells
function upperArmor(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, kind: TorsoKind, o: Outfit | undefined) {
  const half = D.chestW / 2;
  const H = D.chestH;
  const y0 = 0.5, y1 = 0.92, ym = (y0 + y1) / 2;
  const zf = PEC_Z(D) + 0.05;
  const ps = padK(D);
  const ok = key + outfitKey(o);
  const W = D.w;
  const C = SOCKET_LAYOUT.core;

  plate(torso, pal, ok + ':collar', V(0, y1 + 0.03, -0.02), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor2', cyl(0.17, 0.24, 0.08, 12), 0, y1 + 0.01, -0.02);
    b.add('armor', arcY(0.15, 0.21, Math.PI * 1.1, Math.PI * 1.9, 0.15, 8), 0, y1 + 0.08, -0.02); // high rear collar
    b.add(o === 'citizen' ? 'gold' : 'rust', torus(0.18, 0.013, 4, 16), 0, y1 + 0.05, -0.02, Math.PI / 2, 0, 0, false);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * 0.26 * W, 0.76, zf), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      // layered pectoral: silver under-layer edge + white faceted top shell with a keel bulge, graphite
      // inlay along the lower edge, flank shell flowing back under the arm
      fplate(b, 'armor2', mx(sw(PEC, W), sx), 0.05, zf - 0.035, 0.012);
      fplate(b, 'armor', mx(sw([[0.075, 0.62], [0.075, 0.9], [0.29, 0.925], [0.41, 0.86], [0.43, 0.74], [0.34, 0.61], [0.2, 0.585]], W), sx), 0.07, zf + 0.01, 0.035, -0.05, -sx * 0.06, 0, 0.04);
      b.add('rust', box(0.24 * W, 0.016, 0.03), sx * 0.27 * W, 0.6, zf + 0.04, 0.1, -sx * 0.35, sx * 0.28, false);
      b.add('glow', box(0.16 * W, 0.012, 0.02), sx * 0.27 * W, 0.625, zf + 0.05, 0.1, -sx * 0.35, sx * 0.28, false);
      fside(b, 'armor2', [[-0.2, 0.56], [0.14, 0.6], [0.16, 0.86], [-0.18, 0.9]], 0.06, sx * (half - 0.03) * 0.95, 0.02, 0, 0, sx * 0.1);
      chestMarks(b, o, sx, half * 0.8, y0 + 0.08, H * 0.8, zf + 0.03);
    });
  }

  // ---- core guards: thick two-layer plastron halves; narrow seam + protective window (light leaks)
  const czf = C.z + 0.07;
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'guard.L' : 'guard.R';
    plate(torso, pal, `${ok}:${id}`, V(sx * 0.13, C.y, czf), { id, region: 'torso', zone: 'chest', order: sx > 0 ? 1 : 2 }, (b) => {
      // under-layer (silver) and the outer white shell with a narrow window notch at the core
      fplate(b, 'armor2', mx([[0.02, 0.26], [0.02, 0.6], [0.2, 0.63], [0.28, 0.52], [0.26, 0.33], [0.14, 0.23]], sx), 0.06, czf - 0.03, 0.012);
      fplate(b, 'armor', mx([[0.013, 0.27], [0.013, 0.38], [0.034, 0.395], [0.034, 0.465], [0.013, 0.48], [0.013, 0.59], [0.18, 0.615], [0.255, 0.51], [0.24, 0.34], [0.13, 0.25]], sx),
        0.08, czf + 0.02, 0.03, 0, 0, 0, 0.025);
      b.add('rust', box(0.012, 0.3, 0.025), sx * 0.025, 0.43, czf + 0.05, 0, 0, 0, false); // graphite seam edge
      b.add('rust', box(0.17, 0.012, 0.025), sx * 0.14, 0.27, czf + 0.05, 0, 0, sx * 0.55, false);
    });
  }

  const zb = -D.chestD / 2;
  plate(torso, pal, ok + ':back', V(0, ym, zb + 0.1), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', fsph(10, 7), 0, ym + 0.04, zb + 0.14, 0, 0, 0, true, D.chestW * 0.4, H * 0.62, 0.19);
    for (const sx of [1, -1]) {
      fplate(b, 'rust', mx([[0.1, 0.56], [0.22, 0.6], [0.24, 0.86], [0.12, 0.9]], sx), 0.09, zb - 0.0, 0.025);
      b.add('glow', box(0.04, H * 0.46, 0.02), sx * 0.17, ym + 0.03, zb - 0.05, 0, 0, 0, false);
    }
    b.add('armor2', bbox(0.09, H * 0.78, 0.05, 0.02), 0, ym + 0.03, zb - 0.02);
  });

  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const j = J(sx);
    const at = V(j.x + sx * 0.06, j.y + 0.1, 0);
    plate(torso, pal, `${ok}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      const d = D.padD;
      // layered faceted pauldron: broad white cap with a silver flange and crest, two lames below
      const cx = j.x + sx * 0.06 * ps, cy = j.y + 0.1 * ps;
      b.add('armor', fsph(10, 6), cx, cy, 0, 0, 0, -sx * 0.3, true, 0.27 * ps, 0.16 * ps, d * 0.56);
      b.add('armor2', torus(1, 0.022, 4, 12), cx, cy - 0.01 * ps, 0, Math.PI / 2, -sx * 0.3, 0, false, 0.272 * ps, d * 0.565, 1);
      b.add('armor2', facetX([[-d * 0.46, -0.025], [d * 0.46, -0.025], [d * 0.4, 0.03], [-d * 0.4, 0.03]], 0.06 * ps, 0.012), cx - sx * 0.045 * ps, cy + 0.15 * ps, 0, 0, 0, -sx * 0.3); // crest
      b.add('rust', box(0.025, 0.02, d * 0.96), cx - sx * 0.045 * ps, cy + 0.18 * ps, 0, 0, 0, -sx * 0.3, false);
      b.add('armor2', fsph(10, 5), j.x + sx * 0.23 * ps, j.y - 0.04 * ps, 0, 0, 0, -sx * 0.85, true, 0.2 * ps, 0.06 * ps, d * 0.52);
      b.add('armor', fsph(10, 5), j.x + sx * 0.29 * ps, j.y - 0.17 * ps, 0, 0, 0, -sx * 1.15, true, 0.15 * ps, 0.05 * ps, d * 0.47);
      if (kind === 'heavy') b.add('armor2', fsph(10, 5), j.x + sx * 0.33 * ps, j.y - 0.29 * ps, 0, 0, 0, -sx * 1.35, true, 0.13 * ps, 0.045 * ps, d * 0.43);
      b.add('paint', box(0.05, 0.012, d * 0.7), cx + sx * 0.07 * ps, cy + 0.13 * ps, 0, 0, 0, -sx * 0.3, false);
      padMarks(b, o, sx, V(cx - sx * 0.04 * ps, cy + 0.17 * ps, 0), d);
    });
  }

  // segmented abdomen lames tapering into the slim waist (long, layered)
  plate(torso, pal, ok + ':abdomen', V(0, 0.24, 0), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    const s = W;
    ([[0.3, 0.17, 'armor'], [0.23, 0.15, 'armor2'], [0.16, 0.13, 'armor']] as [number, number, 'armor' | 'armor2'][]).forEach(([y, r, mk]) => {
      b.add(mk, cyl(r * s, r * s * 0.88, 0.07, 10), 0, y, 0.0, -0.06, 0, 0, true, 1, 1, 0.78);
    });
    b.add('rust', box(0.05, 0.22, 0.03), 0, 0.23, 0.14 * s, -0.08, 0, 0, false);
  });
  if (D.skirt) {
    plate(torso, pal, ok + ':skirt', V(0, 0.04, 0.12), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      fside(b, 'armor', ([[0, 0.16], [0.05, 0.14], [0.07, -0.1], [0, -0.12]] as P2[]).map(([z, y]) => [z + D.chestD * 0.34, y + 0.06] as P2), 0.26, 0, 0.012);
      b.add('paint', box(0.04, 0.18, 0.02), 0, 0.04, D.chestD * 0.3 + 0.07, -0.12, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor2', fsph(8, 5), sx * (D.chestW * 0.27), 0.04, 0.02, 0, 0, sx * 0.25, true, 0.045, 0.15, 0.19);
    });
  }
}

// ------------------------------------------------------------------ Phase 7 outfits (decoration, never tagged)
/**
 * Social role costume (contract.ts Outfit) on the torso: one merged segment (shared geometry, few
 * draw calls), attached to the inner frame (neck, waist, yoke) so it never floats when plates fall.
 * Plate-borne marks (spikes, war paint, stripes, lamp, gold edges) live in the plate recipes above.
 */
export function buildOutfit(torso: THREE.Group, pal: Palette, key: string, D: TorsoDims, o: Outfit) {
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
export function buildManipulator(torso: THREE.Group, pal: Palette, D: TorsoDims, t: TK): Manipulator {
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
