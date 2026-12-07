import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../layout';
import type { RobotLook, TorsoKind } from '../contract';
import { Palette, V, bbox, box, cyl, cylZ, frameSeg, plate, prism, sph, torus, type Bucket } from './bodyKit';
import { buildHead } from './heads';

/**
 * Torso + head models (Agent B owns this file).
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
 * Phase 6 design (bodybuilder vs skinny frame):
 * - INNER FRAME (never tagged, always stays): narrow chest cage (0.42-0.56 m wide), spine column,
 *   waist rotary joint, shoulder yoke + actuators at the arm sockets, neck column, core housing,
 *   back mount bracket, pistons, hoses / cables, sensor LED. Everything is physically connected.
 * - OUTER ARMOUR (tagArmor): collar (chestOuter), chest.L / chest.R incl. side slabs (chest),
 *   back (back), shoulder.L / shoulder.R pauldrons (shoulder), abdomen + skirt (pelvis).
 *   Fully armoured chest 0.80 / 0.98 / 1.16 m wide (light / std / heavy) vs bare cage -> ~50 % narrower.
 * - Tier: lower = salvaged (one rust-coloured mismatched pauldron, patches, exposed hoses, bent
 *   antenna); upper = clean military (symmetric, brass trim, eye-colour glow strips, bigger core).
 *   look.bodyColor stays the dominant armour colour; armour2 (lighter) is used on TOP faces.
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
  /** Bare chest cage width. */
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
  /** Front plate yaw (light = sharper, swept). */
  frontYaw: number;
}

export const TORSO_DIMS: Record<TorsoKind, TorsoDims> = {
  light: { cw: 0.42, chestW: 0.8, chestH: 0.34, chestD: 0.5, padW: 0.36, padH: 0.2, padD: 0.52, padX: 0.72, padY: 0.93, k: 0.9, skirt: false, frontYaw: 0.26 },
  std: { cw: 0.48, chestW: 0.98, chestH: 0.42, chestD: 0.6, padW: 0.48, padH: 0.28, padD: 0.62, padX: 0.76, padY: 0.96, k: 1, skirt: true, frontYaw: 0.12 },
  heavy: { cw: 0.56, chestW: 1.16, chestH: 0.5, chestD: 0.72, padW: 0.64, padH: 0.38, padD: 0.8, padX: 0.86, padY: 1.0, k: 1.15, skirt: true, frontYaw: 0.08 },
};

/** Folded manipulator joint angles (rotation.x of joints[0..2]); A unfolds from these. */
export const MANIPULATOR_FOLDED = [Math.PI + 0.25, -3.69, 2.7] as const;
/** Manipulator segment lengths (joint i -> joint i+1 along local +Y; the last one ends at `tip`). */
export const MANIPULATOR_LEN = [0.26, 0.22, 0.12] as const;

export function buildBody(look: RobotLook): BodyModel {
  const pal = new Palette(look);
  const up = pal.up;
  const kind: TorsoKind = look.torso in TORSO_DIMS ? look.torso : 'std';
  const D = TORSO_DIMS[kind];
  const key = `torso:${kind}:${up ? 'u' : 'l'}`;

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;

  // ---------------------------------------------------------------- inner frame
  frameSeg(torso, pal, key + ':frame', (b) => torsoFrame(b, D, up));
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: up ? 1.4 : 1, roughness: 0.35, metalness: 0.1 });
  const core = new THREE.Mesh(coreGeo(up), coreMat);
  core.position.copy(SOCKET_LAYOUT.core);
  core.userData.pdCore = true;
  torso.add(core);

  // ---------------------------------------------------------------- armour
  const half = D.chestW / 2;
  const y0 = 0.5, y1 = 0.5 + D.chestH, ym = (y0 + y1) / 2;
  const zf = D.chestD / 2 - 0.06;

  // collar / upper chest (light top face, role stripe)
  plate(torso, pal, key + ':collar', V(0, y1 + 0.04, 0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    b.add('armor', bbox(D.chestW + 0.04, 0.12, D.chestD + 0.02, 0.03), 0, y1 + 0.04, -0.02);
    b.add('armor2', prism([[0, 0], [0.08, 0.02], [0.08, 0.1], [0, 0.12]], D.chestW * 0.7), 0, y1 - 0.04, D.chestD / 2 - 0.02);
    b.add('armor2', box(D.chestW + 0.06, 0.02, 0.04), 0, y1 + 0.1, D.chestD / 2 - 0.02, 0, 0, 0, false);
    b.add('paint', box(0.1, 0.014, D.chestD * 0.7), 0, y1 + 0.105, -0.04, 0, 0, 0, false);
  });

  // chest halves: front plate + side slab (+ tier details)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${key}:${id}`, V(sx * half * 0.55, ym, zf * 0.6), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      b.add('armor', bbox(half - 0.02, D.chestH, 0.13, 0.03), sx * (half / 2 + 0.01), ym, zf, 0.04, -sx * D.frontYaw, 0);
      b.add('armor', bbox(0.11, D.chestH + 0.04, D.chestD - 0.12, 0.025), sx * (half - 0.055), ym - 0.02, -0.02);
      b.add('armor2', bbox(half - 0.07, 0.06, 0.05, 0.012), sx * (half / 2 + 0.02), y1 - 0.06, zf + 0.07, 0.04, -sx * D.frontYaw, 0, false);
      if (up) {
        b.add('glow', box(0.025, D.chestH * 0.6, 0.02), sx * (half - 0.11), ym, zf + 0.06, 0, -sx * D.frontYaw, 0, false);
      } else if (sx < 0) {
        // salvaged patch plate bolted over the right chest
        b.add('rust', bbox(0.26, 0.2, 0.04, 0.008), sx * half * 0.5, ym - 0.04, zf + 0.08, 0.05, 0.1, 0.12);
        b.bolts('rust', [[sx * half * 0.3, ym - 0.12, zf + 0.1], [sx * half * 0.72, ym - 0.1, zf + 0.1], [sx * half * 0.32, ym + 0.05, zf + 0.1]]);
      } else {
        b.add('rust', box(0.16, 0.05, 0.02), sx * half * 0.4, ym - 0.1, zf + 0.075, 0, 0, -0.3, false);
      }
      if (kind === 'light') b.add('armor2', prism([[0, 0], [0.1, 0.05], [0.1, D.chestH - 0.1], [0, D.chestH]], 0.06), sx * 0.04, y0, zf + 0.02);
    });
  }

  // back plate (vents + tier detail)
  const zb = -D.chestD / 2 + 0.04;
  plate(torso, pal, key + ':back', V(0, ym + 0.02, zb), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', bbox(D.chestW - 0.08, D.chestH + 0.12, 0.13, 0.03), 0, ym + 0.02, zb);
    b.add('armor', bbox(D.chestW - 0.14, 0.06, 0.1, 0.015), 0, y1 + 0.06, zb - 0.02);
    for (const sx of [1, -1]) for (let i = 0; i < 3; i++) b.add('inner', box(0.18, 0.02, 0.02), sx * half * 0.5, ym + 0.12 - i * 0.06, zb - 0.07, 0, 0, 0, false);
    if (up) {
      for (const sx of [1, -1]) b.add('trim', cyl(0.05, 0.06, 0.2, 8), sx * half * 0.55, y1 + 0.08, zb - 0.02);
    } else {
      b.add('rust', cyl(0.07, 0.07, D.chestH * 0.8, 8), -half * 0.55, ym, zb - 0.1);
      b.add('rust', bbox(0.2, 0.14, 0.03, 0.008), half * 0.4, ym - 0.12, zb - 0.075, 0, 0, 0.2, false);
    }
  });

  // pauldrons (the bodybuilder shoulders)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const at = V(sx * D.padX, D.padY, 0);
    const pad = plate(torso, pal, `${key}:${id}`, at, { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => pauldron(b, D, at, sx, up, kind));
    pad.rotation.z = -sx * (kind === 'light' ? 0.2 : 0.12);
  }

  // abdomen band + skirt (pelvis zone)
  plate(torso, pal, key + ':abdomen', V(0, 0.3, 0.02), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    b.add('armor', bbox(D.chestW * 0.62, 0.13, D.chestD * 0.78, 0.025), 0, 0.33, 0.01);
    b.add('armor2', bbox(D.chestW * 0.56, 0.1, D.chestD * 0.72, 0.025), 0, 0.22, 0.01);
  });
  if (D.skirt) {
    plate(torso, pal, key + ':skirt', V(0, 0.06, 0.12), { id: 'skirt', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
      b.add('armor', bbox(0.42, 0.24, 0.06, 0.015), 0, 0.04, D.chestD * 0.42, -0.2, 0, 0);
      b.add(up ? 'paint' : 'rust', box(0.3, 0.03, 0.02), 0, 0.1, D.chestD * 0.42 + 0.045, -0.2, 0, 0, false);
      for (const sx of [1, -1]) b.add('armor', bbox(0.06, 0.24, 0.36, 0.015), sx * (D.chestW * 0.33), 0.06, 0, 0, 0, sx * 0.2);
    });
  }

  // ---------------------------------------------------------------- head + manipulator
  const head = buildHead(look.head, pal);
  const manipulator = buildManipulator(torso, pal, D, up);

  return { torso, head, coreMat, manipulator };
}

// ------------------------------------------------------------------ frame
function torsoFrame(b: Bucket, D: TorsoDims, up: boolean) {
  const { cw, k } = D;
  const L = SOCKET_LAYOUT;
  const tr = up ? 'trim' : 'rod';
  // waist rotary joint + spine column with vertebra discs
  b.add('frame', cyl(0.15 * k, 0.17 * k, 0.14, 12), 0, 0.07, 0);
  b.add('inner', torus(0.165 * k, 0.022, 5, 14), 0, 0.14, 0, Math.PI / 2, 0, 0, false);
  b.add('frame', box(0.1 * k, 0.66, 0.1 * k), 0, 0.44, -0.08);
  for (const y of [0.2, 0.3]) b.add('inner', cyl(0.085 * k, 0.085 * k, 0.035, 8), 0, y, -0.08, 0, 0, 0, false);
  // narrow chest cage: rear panel, 4 corner bars, top / bottom frames, front ribs
  b.add('inner', box(cw - 0.04, 0.4, 0.05), 0, 0.64, -0.11);
  for (const sx of [1, -1]) for (const sz of [1, -1]) b.add('frame', box(0.045 * k, 0.46, 0.045 * k), sx * cw / 2, 0.64, sz * 0.11);
  b.add('frame', box(cw + 0.04, 0.06, 0.28), 0, 0.86, 0);
  b.add('frame', box(cw, 0.05, 0.26), 0, 0.42, -0.01);
  for (const y of [0.6, 0.68, 0.76]) b.add('frame', box(cw, 0.03, 0.035), 0, y, 0.115, 0, 0, 0, false);
  // core housing (the core disc itself is a separate mesh with coreMat)
  b.add('frame', bbox(0.24, 0.24, 0.16, 0.03), L.core.x, L.core.y, 0.2);
  b.add(tr, torus(up ? 0.115 : 0.1, 0.02, 5, 16), L.core.x, L.core.y, 0.285, 0, 0, 0, false);
  // shoulder yoke + actuators at the arm sockets + braces from the cage
  b.add('frame', box(1.0, 0.06, 0.1 * k), 0, 0.79, -0.02);
  for (const s of [L.armL, L.armR]) {
    const sx = Math.sign(s.x);
    b.hinge(0.085 * k, 0.14, sx * 0.5, s.y, 0, 'frame', tr);
    b.rod('frame', V(sx * cw / 2, 0.5, 0), V(sx * 0.44, s.y - 0.02, 0), 0.025 * k, 6);
  }
  // neck column + ring
  b.add('frame', cyl(0.06 * k, 0.075 * k, 0.2, 8), 0, L.head.y - 0.06, 0);
  b.add('inner', torus(0.085 * k, 0.018, 5, 12), 0, 0.9, 0, Math.PI / 2, 0, 0, false);
  // back mount bracket (back socket) + connector to the spine
  b.add('frame', box(0.22, 0.22, 0.05), L.back.x, L.back.y, -0.27);
  b.add('frame', box(0.06, 0.06, 0.14), L.back.x, L.back.y, -0.18);
  // waist -> cage pistons
  for (const sx of [1, -1]) b.piston(V(sx * 0.1, 0.1, 0.05), V(sx * (cw / 2 - 0.02), 0.5, 0.06), 0.032 * k);
  if (D.k > 1) for (const sx of [1, -1]) b.piston(V(sx * cw / 2, 0.55, -0.12), V(sx * 0.5, 0.72, -0.1), 0.03);
  if (up) {
    for (const sx of [1, -1]) b.add('glow', box(0.02, 0.26, 0.02), sx * (cw / 2 + 0.03), 0.64, 0.11, 0, 0, 0, false);
    b.add('trim', box(cw + 0.06, 0.02, 0.3), 0, 0.895, 0, 0, 0, 0, false);
    b.add('glow', sph(0.025, 6, 4), 0.14, 0.8, 0.04, 0, 0, 0, false); // sensor LED
  } else {
    b.hose('inner', [V(0.1, 0.22, -0.12), V(cw / 2 + 0.06, 0.5, -0.04), V(0.42, 0.76, 0.06)], 0.022);
    b.hose('inner', [V(-0.05, 0.3, 0.12), V(-0.2, 0.4, 0.18), V(-cw / 2 - 0.02, 0.62, 0.13)], 0.018);
    b.add('inner', box(0.12, 0.1, 0.02), -0.1, 0.7, -0.14, 0, 0, 0.2, false);
  }
}

function coreGeo(up: boolean) {
  const g = cylZ(up ? 0.1 : 0.085, 0.07, 16);
  return g;
}

function pauldron(b: Bucket, D: TorsoDims, at: THREE.Vector3, sx: 1 | -1, up: boolean, kind: TorsoKind) {
  const { padW: w, padH: h, padD: d } = D;
  const x = at.x, y = at.y;
  // body colour stays dominant on top; lower tier: mismatched salvaged (rust-tone) left pauldron
  const base = !up && sx > 0 ? 'rust' : 'armor';
  const rim = up ? 'trim' : 'armor2';
  if (kind === 'light') {
    // swept, angular shell (raider / scavenger / sentinel)
    b.add(base, prism([[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2 - 0.06, h / 2], [-d / 2 - 0.06, h / 2 - 0.04]], w), x, y, 0);
    b.add(base, prism([[-d / 2 + 0.02, 0], [d / 2 - 0.08, 0], [d / 2 - 0.1, 0.05], [-d / 2, 0.04]], w + 0.04), x + sx * 0.01, y + h / 2 - 0.02, 0);
    b.add('armor2', prism([[0, 0], [0.06, -0.05], [0.06, 0.04], [0, 0.07]], w * 0.8), x, y - 0.02, d / 2 - 0.06);
  } else {
    b.add(base, bbox(w, h, d, 0.045), x, y, 0);
    b.add(base, bbox(w + 0.05, 0.07, d + 0.05, 0.025), x + sx * 0.02, y + h / 2 + 0.02, 0);
    b.add('armor2', prism([[0, 0], [0.08, -0.08], [0.08, 0.06], [0, 0.1]], w * 0.86), x, y - 0.02, d / 2);
    if (kind === 'heavy') {
      // second layered plate hanging below: the massive shoulder line
      b.add(base, bbox(w * 0.86, h * 0.5, d * 0.9, 0.035), x + sx * 0.06, y - h * 0.6, 0, 0, 0, sx * 0.12);
      b.add('armor2', bbox(w * 0.88, 0.04, d * 0.92, 0.012), x + sx * 0.06, y - h * 0.35, 0, 0, 0, sx * 0.12, false);
    }
  }
  // outer rim (brass on upper tier) + role stripe on the top face
  b.add(rim, box(0.04, h * 0.7, d * 0.84), x + sx * (w / 2 + 0.01), y - 0.02, 0, 0, 0, 0, false);
  b.add('paint', box(0.09, 0.014, d * 0.78), x + sx * w * 0.2, y + h / 2 + 0.06, 0, 0, 0, 0, false);
  if (!up) b.add('armor2', bbox(w * 0.4, 0.02, d * 0.3, 0.006), x - sx * w * 0.12, y + h / 2 + 0.06, -d * 0.18, 0, 0.3, 0, false); // welded patch
}

// ------------------------------------------------------------------ manipulator
function buildManipulator(torso: THREE.Group, pal: Palette, D: TorsoDims, up: boolean): Manipulator {
  const t = up ? 'u' : 'l';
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
        b.add('frame', box(0.02, len - 0.06, 0.02), 0, len / 2, -0.03, 0, 0, 0, false);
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
