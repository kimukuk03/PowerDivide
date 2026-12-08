import * as THREE from 'three';
import type { ArmFrameSpec, ArmJoints, ToolCtx } from '../contract';
import { Palette, V, bbox, box, cyl, frameSeg, plate, sph, torus, type Bucket } from './bodyKit';

/**
 * Arm frame: shoulder joint > upper arm > elbow > forearm > wrist (Agent B owns this file).
 *
 * Contract:
 * - object origin = shoulder joint; arm hangs along -Y at zero angles, front +Z.
 * - joints.elbow at y = -upperLen (child of object), joints.wrist at y = -foreLen (child of elbow).
 * - Inner frame always stays; armour plates are tagged with tagArmor(region 'arm').
 *
 * Phase 6 design: the bare frame is a skinny strut + piston (≈0.12-0.15 m wide incl. hinge caps);
 * armour plates make the arm 0.28-0.37 m wide (≈50-60 % narrower bare). Upper-arm pieces are
 * children of the root, forearm pieces children of `elbow` (rigid; the elbow only rotates about X).
 *   zones: upperArm ('upperArm'), forearm + elbow cap ('forearm'). 'stump' = torn socket, no armour.
 * Materials are created per arm part (the rig tints them per slot for attack telegraphs).
 */
export interface ArmFrame {
  object: THREE.Group;
  joints: ArmJoints;
  glow: THREE.MeshStandardMaterial[];
}

export function buildArmFrame(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame {
  const pal = new Palette(ctx.look);
  const t = pal.tk;
  const s = ctx.side;
  const U = spec.upperLen, F = spec.foreLen;
  const hv = !!spec.heavy;
  const k = hv ? 1.25 : 1;
  const key = `arm:${t}:${s}:${U.toFixed(3)}:${F.toFixed(3)}:${spec.forearm}:${hv ? 'h' : 'n'}`;

  const g = new THREE.Group();
  const elbow = new THREE.Group();
  elbow.position.y = -U;
  g.add(elbow);
  const wrist = new THREE.Group();
  wrist.position.y = -F;
  elbow.add(wrist);
  const joints: ArmJoints = { elbow, wrist, upperLen: U, foreLen: F };

  if (spec.forearm === 'stump') {
    frameSeg(g, pal, key + ':upper', (b) => stumpFrame(b, U, s));
    return { object: g, joints, glow: [] };
  }

  // ---------------------------------------------------------------- inner frame
  frameSeg(g, pal, key + ':upper', (b) => {
    b.add('frame', sph(0.1 * k, 10, 8), 0, 0, 0);
    b.add('inner', torus(0.085 * k, 0.018, 5, 12), 0, -0.07, 0, Math.PI / 2, 0, 0, false);
    b.add('frame', box(0.075 * k, U - 0.14, 0.075 * k), 0, -U / 2, 0.015);
    // elbow fork
    for (const sx of [1, -1]) b.add('frame', box(0.022, 0.13, 0.09 * k), sx * 0.07 * k, -U + 0.04, 0);
    b.piston(V(0, -0.08, -0.07 * k), V(0, -U + 0.07, -0.06 * k), 0.03 * k);
    if (t === 'u') b.add('glow', box(0.018, U * 0.5, 0.018), 0, -U / 2, 0.06 * k, 0, 0, 0, false);
    else b.hose(t === 'm' ? 'rubber' : 'inner', [V(s * 0.06, -0.04, -0.03), V(s * 0.1, -U * 0.5, -0.05), V(s * 0.06, -U + 0.05, -0.03)], 0.016, 8);
  });
  frameSeg(elbow, pal, key + ':fore', (b) => {
    b.hinge(0.058 * k, 0.12 * k, 0, 0, 0, 'frame', 'rod');
    for (const sx of [1, -1]) b.add('frame', box(0.032 * k, F - 0.06, 0.05 * k), sx * 0.035 * k, -F / 2, 0);
    b.add('inner', box(0.1 * k, 0.05, 0.06 * k), 0, -F * 0.5, 0);
    b.add('frame', cyl(0.06 * k, 0.06 * k, 0.05, 10), 0, -F + 0.025, 0);
    b.rod('rod', V(0, -0.04, -0.05 * k), V(0, -F + 0.06, -0.04 * k), 0.012, 5, false);
  });

  // ---------------------------------------------------------------- armour (per tier)
  const aw = hv ? 0.38 : 0.3;
  plate(g, pal, key + ':ua', V(0, -U * 0.42, 0), { id: 'upperArm', region: 'arm', zone: 'upperArm', order: 0 }, (b) => {
    const yc = -U * 0.42, h = U * 0.64;
    if (t === 'u') {
      // bicep shell + outer lame + graphite inlay
      b.add('armor', sph(1, 14, 9), 0, yc, 0.01, 0, 0, 0, true, aw * 0.56, h * 0.58, aw * 0.56);
      b.add('armor2', sph(1, 12, 8), s * aw * 0.22, yc + h * 0.18, 0, 0, 0, s * 0.2, true, aw * 0.4, h * 0.32, aw * 0.5);
      b.add('rust', box(0.02, h * 0.6, 0.05), s * aw * 0.55, yc - 0.02, 0, 0, 0, 0, false);
      if (hv) b.add('armor', sph(1, 12, 8), s * 0.02, yc + h * 0.48, 0, 0, 0, 0, true, aw * 0.5, 0.06, aw * 0.5);
    } else if (t === 'm') {
      b.add('armor', bbox(aw, h, aw * 1.02, 0.05), 0, yc, 0.005);
      b.add('hazard', box(aw + 0.01, 0.05, aw * 1.03), 0, yc + h * 0.32, 0.005, 0, 0, 0, false);
      b.add('armor2', bbox(0.05, h * 0.8, aw * 0.8, 0.012), s * (aw / 2 + 0.02), yc - 0.02, 0.005);
      b.bolts('trim', [[s * (aw / 2 + 0.046), yc + h * 0.25, aw * 0.25], [s * (aw / 2 + 0.046), yc - h * 0.3, aw * 0.25], [s * (aw / 2 + 0.046), yc + h * 0.25, -aw * 0.25], [s * (aw / 2 + 0.046), yc - h * 0.3, -aw * 0.25]], 'x', 0.018);
      if (hv) b.add('armor', bbox(aw * 0.9, 0.09, aw * 0.95, 0.025), s * 0.02, yc + h / 2 + 0.03, 0);
    } else {
      // scrap sleeve: crude block, a strapped sheet at an angle, clamp bands
      b.add('armor', bbox(aw * 0.92, h, aw * 0.9, 0.02), 0, yc, 0.0, 0, 0, s * 0.04);
      b.add('armor2', bbox(0.04, h * 0.86, aw * 0.84, 0.008), s * (aw / 2 + 0.01), yc + 0.02, 0.02, 0.06, 0, -s * 0.08);
      for (const dy of [h * 0.3, -h * 0.28]) b.add('trim', box(aw + 0.05, 0.022, aw * 0.94), 0, yc + dy, 0, 0, 0, s * 0.04, false);
      b.add('rust', bbox(aw * 0.5, h * 0.36, 0.025, 0.006), -s * aw * 0.12, yc - h * 0.12, aw * 0.46, 0, 0, 0.25, false);
      if (hv) b.add('rust', bbox(aw * 0.84, 0.08, aw * 0.9, 0.015), s * 0.02, yc + h / 2 + 0.03, 0, 0, 0, s * 0.1);
    }
  });

  if (spec.forearm === 'full' || spec.forearm === 'light') {
    const full = spec.forearm === 'full';
    const fw = full ? (hv ? 0.38 : 0.31) : 0.21;
    const fh = F * (full ? 0.76 : 0.6);
    const yc = -F * 0.48;
    plate(elbow, pal, key + ':fa', V(0, yc, 0), { id: 'forearm', region: 'arm', zone: 'forearm', order: 0 }, (b) => {
      if (t === 'u') {
        // tapered gauntlet shell (wider at the elbow)
        b.add('armor', cyl(fw * 0.55, fw * 0.42, fh, 14), 0, yc, 0.01, 0, 0, 0, true, 1, 1, 1.05);
        b.add('armor2', sph(1, 12, 8), 0, yc + fh * 0.42, 0.01, 0, 0, 0, true, fw * 0.58, 0.05, fw * 0.6);
        if (full) {
          b.add('rust', bbox(0.04, fh * 0.8, fw * 0.6, 0.01), s * fw * 0.52, yc, 0.01);
          b.add('glow', box(0.018, fh * 0.55, 0.02), s * (fw * 0.52 + 0.025), yc, 0.01, 0, 0, 0, false);
        }
      } else if (t === 'm') {
        b.add('armor', bbox(fw, fh, fw * 1.05, full ? 0.05 : 0.03), 0, yc, 0.01);
        if (full) {
          b.add('armor2', bbox(0.05, fh * 0.86, fw * 0.92, 0.012), s * (fw / 2 + 0.02), yc + 0.01, 0.01);
          b.add('hazard', box(fw + 0.01, 0.045, fw * 1.06), 0, yc - fh * 0.38, 0.01, 0, 0, 0, false);
        } else b.add('trim', box(fw + 0.02, 0.03, fw * 1.08), 0, yc + fh * 0.3, 0.01, 0, 0, 0, false);
      } else {
        // pipe-section sleeve (7-sided) + bolted sheet, rust patch
        b.add('armor', cyl(fw * 0.56, fw * 0.5, fh, 7), 0, yc, 0.01, 0, 0.3, 0);
        if (full) {
          b.add('armor2', bbox(0.04, fh * 0.9, fw * 0.8, 0.008), s * (fw * 0.55 + 0.01), yc + 0.01, 0.01, 0, 0, s * 0.05);
          b.bolts('trim', [[s * (fw * 0.55 + 0.035), yc + fh * 0.35, 0.01], [s * (fw * 0.55 + 0.035), yc - fh * 0.35, 0.01]], 'x', 0.016);
          b.add('rust', box(fw * 0.45, 0.06, 0.02), s * 0.02, yc - fh * 0.25, fw * 0.5, 0, 0, 0.35, false);
        } else b.add('trim', box(fw + 0.04, 0.03, fw * 1.1), 0, yc + fh * 0.3, 0.01, 0, 0, 0, false);
      }
    });
    // elbow cap behind the hinge (rotates with the forearm)
    plate(elbow, pal, key + ':ec', V(0, 0, -0.08), { id: 'elbowCap', region: 'arm', zone: 'forearm', order: 1 }, (b) => {
      if (t === 'u') b.add('armor2', sph(1, 12, 8), 0, 0, -0.08 * k, 0, 0, 0, true, 0.09 * k, 0.08 * k, 0.06);
      else b.add(t === 'm' ? 'armor2' : 'rust', bbox(0.16 * k, 0.14 * k, 0.08, t === 'm' ? 0.025 : 0.01), 0, 0, -0.08 * k, 0, 0, t === 'l' ? 0.15 : 0);
    });
  }

  return { object: g, joints, glow: [] };
}

/** Torn socket: shoulder ball + broken strut + jagged shell rim + dangling hoses (no armour). */
function stumpFrame(b: Bucket, U: number, s: number) {
  b.add('frame', sph(0.1, 10, 8), 0, 0, 0);
  b.add('frame', box(0.075, U * 0.8, 0.075), 0, -U * 0.4, 0.01);
  b.add('inner', cyl(0.11, 0.13, 0.06, 7, ), 0, -0.1, 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add('rust', box(0.05, 0.08 + (i % 2) * 0.05, 0.02), Math.sin(a) * 0.12, -0.14, Math.cos(a) * 0.12, 0.3 * Math.cos(a), a, 0.3 * Math.sin(a), false);
  }
  b.hose('inner', [V(s * 0.03, -0.1, 0.03), V(s * 0.06, -U * 0.8, 0.07), V(s * 0.02, -U - 0.04, 0.1)], 0.018, 8);
  b.hose('inner', [V(-s * 0.04, -0.1, -0.02), V(-s * 0.08, -U * 0.7, -0.04), V(-s * 0.06, -U, 0.0)], 0.016, 8);
}
