import { hybridArm } from '../hybrid';
import * as THREE from 'three';
import type { ArmFrameSpec, ArmJoints, Outfit, ToolCtx } from '../contract';
import { Palette, V, bbox, box, cyl, facet, facetX, frameSeg, fsph, livePiston, plate, sph, torus, type Bucket } from './bodyKit';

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
 *
 * Phase 7 art pass:
 * - lower / mid: a live hydraulic "bicep" piston on the front-inner side runs from the upper arm to
 *   the forearm across the elbow (bodyKit livePiston: telescopes as the elbow folds). The upper-arm
 *   armour is open on that side (outer shell + back plate), so the actuator stays visible.
 * - upper: smooth tapered shells, no exposed actuators (refined humanoid).
 * - outfit marks ride on the plates (vigilante armband, thug paint + spikes, laborer hi-vis band,
 *   citizen gold band, resident rag wrap): they travel with the arm when it is grafted elsewhere.
 */
export interface ArmFrame {
  object: THREE.Group;
  joints: ArmJoints;
  glow: THREE.MeshStandardMaterial[];
}

/**
 * Phase 8: bespoke arm frames by weapon model id (visual.model), registered by special-body modules
 * (models/boss/*.ts, e.g. the Purge Captain's hammer / gun arms). Same contract as buildArmFrame
 * (origin = shoulder, elbow at -upperLen, wrist at -foreLen, region 'arm' plates). Additive hook:
 * normal arms are untouched.
 */
export const ARM_FRAME_VARIANTS: Record<string, (spec: ArmFrameSpec, ctx: ToolCtx) => ArmFrame> = {};

export function buildArmFrame(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame {
  const variant = ARM_FRAME_VARIANTS[ctx.def.visual.model];
  if (variant) return variant(spec, ctx);
  // Phase 10A: hybrid (GLB) arm exterior for the part's donor tier, else the Phase 9 frame
  const hy = hybridArm(spec, ctx);
  if (hy) return hy;
  const pal = new Palette(ctx.look);
  const t = pal.tk;
  const s = ctx.side;
  const o = ctx.look.outfit;
  const U = spec.upperLen, F = spec.foreLen;
  const hv = !!spec.heavy;
  const k = hv ? 1.25 : 1;
  const key = `arm:${t}:${s}:${U.toFixed(3)}:${F.toFixed(3)}:${spec.forearm}:${hv ? 'h' : 'n'}`;
  const okey = key + (o ? ':' + o : '');

  const g = new THREE.Group();
  const elbow = new THREE.Group();
  elbow.name = 'elbow';
  elbow.position.y = -U;
  g.add(elbow);
  const wrist = new THREE.Group();
  wrist.name = 'wrist';
  wrist.position.y = -F;
  elbow.add(wrist);
  const joints: ArmJoints = { elbow, wrist, upperLen: U, foreLen: F };

  if (spec.forearm === 'stump') {
    frameSeg(g, pal, key + ':upper', (b) => stumpFrame(b, U, s));
    return { object: g, joints, glow: [] };
  }

  // ---------------------------------------------------------------- inner frame
  const live = t !== 'u';
  frameSeg(g, pal, key + ':upper', (b) => {
    // Phase 9: faceted shoulder ball + bearing ring, tapered I-beam humerus, chamfered elbow fork cheeks
    b.add('frame', fsph(10, 6), 0, 0, 0, 0, 0, 0, true, 0.095 * k, 0.095 * k, 0.095 * k);
    b.add('inner', torus(0.085 * k, 0.018, 5, 12), 0, -0.07, 0, Math.PI / 2, 0, 0, false);
    b.add('frame', facet([[-0.05 * k, 0], [0.05 * k, 0], [0.03 * k, -(U - 0.1)], [-0.03 * k, -(U - 0.1)]], 0.05 * k, 0.008), 0, -0.04, 0);
    b.add('inner', box(0.02 * k, U - 0.2, 0.07 * k), 0, -U / 2 + 0.02, 0, 0, 0, 0, false); // web
    for (const sx of [1, -1]) b.add('frame', facetX([[-0.045 * k, 0.07], [0.045 * k, 0.07], [0.055 * k, -0.02], [0.0, -0.075], [-0.055 * k, -0.02]], 0.022, 0.006), sx * 0.07 * k, -U + 0.04, 0);
    if (live) {
      b.add('frame', bbox(0.05, 0.05, 0.07, 0.01), -s * 0.035, -0.1, 0.045 * k); // piston lug
      b.piston(V(0, -0.08, -0.07 * k), V(0, -U + 0.08, -0.06 * k), 0.022 * k); // small rear damper
    } else {
      // upper: tidy synthetic-muscle bundle + glow line
      b.add('inner', cyl(0.045 * k, 0.035 * k, U * 0.6, 8), 0, -U * 0.45, -0.035 * k, 0, 0, 0, true, 1, 1, 0.8);
      b.add('glow', box(0.016, U * 0.5, 0.016), 0, -U / 2, 0.055 * k, 0, 0, 0, false);
    }
    if (t !== 'u') b.hose(t === 'm' ? 'rubber' : 'inner', [V(s * 0.06, -0.04, -0.03), V(s * 0.1, -U * 0.5, -0.06), V(s * 0.06, -U + 0.05, -0.03)], 0.016, 8);
  });
  frameSeg(elbow, pal, key + ':fore', (b) => {
    // Phase 9: geared elbow, twin tapered radius / ulna beams, faceted wrist ring + two wrist actuators
    b.gearJoint(0.055 * k, 0.12 * k, 0, 0, 0, s, 'frame', 'rod');
    for (const sx of [1, -1]) b.add('frame', facetX([[-0.028 * k, -0.02], [0.028 * k, -0.02], [0.018 * k, -(F - 0.04)], [-0.018 * k, -(F - 0.04)]], 0.026 * k, 0.006), sx * 0.034 * k, 0, 0);
    b.add('inner', box(0.09 * k, 0.05, 0.05 * k), 0, -F * 0.5, 0);
    b.add('frame', cyl(0.056 * k, 0.05 * k, 0.05, 8), 0, -F + 0.025, 0, 0, Math.PI / 8, 0);
    for (const sx of [1, -1]) b.piston(V(sx * 0.052 * k, -F * 0.4, 0.03 * k), V(sx * 0.045 * k, -F + 0.045, 0.035 * k), 0.011 * k, 'frame');
    if (live) b.add('frame', bbox(0.045, 0.05, 0.06, 0.01), -s * 0.035, -0.13, 0.05 * k); // piston lug
    b.rod('rod', V(0, -0.04, -0.05 * k), V(0, -F + 0.06, -0.04 * k), 0.012, 5, false);
  });
  if (live) {
    // bicep actuator across the elbow: telescopes as the forearm folds (0.25 .. U + 0.03 m)
    const len = (U + 0.08) / 2 + 0.025;
    livePiston(g, pal, `arm:${t}:${k}`, V(-s * 0.035, -0.1, 0.075 * k), elbow, V(-s * 0.035, -0.13, 0.075 * k), 0.026 * k, len, len, t === 'm' ? 'trim' : 'frame');
  }

  // ---------------------------------------------------------------- armour (per tier)
  const aw = hv ? 0.36 : 0.28;
  plate(g, pal, okey + ':ua', V(0, -U * 0.42, 0), { id: 'upperArm', region: 'arm', zone: 'upperArm', order: 0 }, (b) => {
    const yc = -U * 0.42, h = U * 0.64;
    if (t === 'u') {
      // tapered bicep shell + outer lame + graphite inlay
      b.add('armor', cyl(aw * 0.5, aw * 0.4, h, 14), 0, yc, 0.0, 0, 0, 0, true, 1, 1, 0.95);
      b.add('armor2', facetX([[-aw * 0.5, 0], [aw * 0.5, 0], [aw * 0.42, h * 0.2], [-aw * 0.42, h * 0.24]], aw * 0.5, 0.012, 0.02), s * aw * 0.2, yc + h * 0.32, 0, 0, 0, s * 0.2); // layered shoulder lame
      b.add('rust', box(0.02, h * 0.6, 0.05), s * aw * 0.5, yc - 0.02, 0, 0, 0, 0, false);
      if (hv) b.add('armor', sph(1, 12, 8), s * 0.02, yc + h * 0.5, 0, 0, 0, 0, true, aw * 0.5, 0.06, aw * 0.5);
    } else if (t === 'm') {
      // heavy outer slab + rear slab + top cap (front-inner open for the actuator)
      // tapered faceted outer slab (wide at the shoulder) + rear plate
      b.add('armor', facetX([[-aw * 0.51, h / 2], [aw * 0.51, h / 2], [aw * 0.44, -h * 0.4], [aw * 0.3, -h / 2], [-aw * 0.46, -h / 2]], aw * 0.6, 0.03, 0.02), s * aw * 0.22, yc, 0.0);
      b.add('armor2', facet([[-aw * 0.45, h * 0.43], [aw * 0.45, h * 0.43], [aw * 0.36, -h * 0.43], [-aw * 0.36, -h * 0.43]], 0.06, 0.012), 0, yc - 0.01, -aw * 0.45);
      b.add('armor', bbox(aw * 0.95, 0.06, aw * 0.95, 0.02), 0, yc + h / 2 + 0.01, 0);
      b.add('hazard', box(0.02, h * 0.3, aw * 0.9), s * (aw * 0.52 + 0.005), yc + h * 0.22, 0, 0, 0, 0, false);
      b.bolts('trim', [[s * (aw * 0.52 + 0.012), yc - h * 0.3, aw * 0.3], [s * (aw * 0.52 + 0.012), yc - h * 0.3, -aw * 0.3]], 'x', 0.018);
      if (hv) b.add('armor', bbox(aw * 0.9, 0.09, aw * 0.95, 0.025), s * 0.02, yc + h / 2 + 0.06, 0);
    } else {
      // scrap: bent outer sheet + rear sheet held by clamp bands (front-inner open)
      // bent scrap sheet (irregular, tapered) + rear sheet
      b.add('armor', facetX([[-aw * 0.44, h / 2], [aw * 0.4, h * 0.46], [aw * 0.46, -h * 0.2], [aw * 0.3, -h / 2], [-aw * 0.4, -h * 0.44]], aw * 0.5, 0.012), s * aw * 0.26, yc, 0.0, 0, 0, s * 0.05);
      b.add('armor2', facet([[-aw * 0.39, h * 0.4], [aw * 0.36, h * 0.42], [aw * 0.3, -h * 0.4], [-aw * 0.34, -h * 0.36]], 0.035, 0.008), s * 0.02, yc + 0.02, -aw * 0.42, 0.06, 0, -s * 0.06);
      for (const dy of [h * 0.3, -h * 0.28]) b.add('trim', box(aw * 0.62, 0.022, aw * 0.94), s * aw * 0.2, yc + dy, -0.01, 0, 0, s * 0.05, false);
      b.add('rust', bbox(aw * 0.3, h * 0.36, 0.022, 0.006), s * aw * 0.3, yc - h * 0.12, aw * 0.45, 0, 0, 0.25, false);
      if (hv) b.add('rust', bbox(aw * 0.84, 0.08, aw * 0.9, 0.015), s * 0.02, yc + h / 2 + 0.03, 0, 0, 0, s * 0.1);
    }
    upperArmMarks(b, o, s, aw, yc, h);
  });

  if (spec.forearm === 'full' || spec.forearm === 'light') {
    const full = spec.forearm === 'full';
    const fw = full ? (hv ? 0.36 : 0.28) : 0.2;
    const fh = F * (full ? 0.74 : 0.58);
    const yc = -F * 0.5;
    plate(elbow, pal, okey + ':fa', V(0, yc, 0), { id: 'forearm', region: 'arm', zone: 'forearm', order: 0 }, (b) => {
      if (t === 'u') {
        // tapered gauntlet shell (slim at the wrist)
        b.add('armor', cyl(fw * 0.52, fw * 0.38, fh, 14), 0, yc, 0.01, 0, 0, 0, true, 1, 1, 1.05);
        b.add('armor2', cyl(fw * 0.56, fw * 0.5, 0.06, 8), 0, yc + fh * 0.44, 0.01, 0, Math.PI / 8, 0); // faceted cuff ring
        if (full) {
          b.add('rust', bbox(0.035, fh * 0.8, fw * 0.55, 0.01), s * fw * 0.47, yc, 0.01);
          b.add('glow', box(0.016, fh * 0.55, 0.02), s * (fw * 0.47 + 0.022), yc, 0.01, 0, 0, 0, false);
        }
      } else if (t === 'm') {
        // heavy work gauntlet: block flaring toward the wrist
        // faceted work gauntlet flaring toward the wrist (chamfered octagon section)
        b.add('armor', facet([[-fw * 0.4, fh / 2], [fw * 0.4, fh / 2], [fw * 0.54, -fh * 0.25], [fw * 0.5, -fh / 2], [-fw * 0.5, -fh / 2], [-fw * 0.54, -fh * 0.25]], fw * 1.0, 0.035, { bulge: 0.025 }), 0, yc, 0.01);
        if (full) {
          b.add('armor2', bbox(0.05, fh * 0.86, fw * 0.92, 0.012), s * (fw * 0.55 + 0.02), yc + 0.01, 0.01);
          b.add('hazard', box(fw * 1.05, 0.045, fw * 1.1), 0, yc - fh * 0.38, 0.01, 0, 0, 0, false);
        } else b.add('trim', box(fw + 0.02, 0.03, fw * 1.08), 0, yc + fh * 0.3, 0.01, 0, 0, 0, false);
      } else {
        // pipe-section sleeve (7-sided) + bolted sheet, rust patch
        b.add('armor', cyl(fw * 0.52, fw * 0.46, fh, 7), 0, yc, 0.01, 0, 0.3, 0);
        if (full) {
          b.add('armor2', facetX([[-fw * 0.42, fh * 0.45], [fw * 0.38, fh * 0.42], [fw * 0.3, -fh * 0.45], [-fw * 0.4, -fh * 0.4]], 0.035, 0.008), s * (fw * 0.52 + 0.01), yc + 0.01, 0.01, 0, 0, s * 0.05);
          b.bolts('trim', [[s * (fw * 0.52 + 0.03), yc + fh * 0.35, 0.01], [s * (fw * 0.52 + 0.03), yc - fh * 0.35, 0.01]], 'x', 0.016);
          b.add('rust', box(fw * 0.45, 0.06, 0.02), s * 0.02, yc - fh * 0.25, fw * 0.48, 0, 0, 0.35, false);
        } else b.add('trim', box(fw + 0.04, 0.03, fw * 1.1), 0, yc + fh * 0.3, 0.01, 0, 0, 0, false);
      }
      forearmMarks(b, o, s, fw, yc, fh);
    });
    // elbow cap behind the hinge (rotates with the forearm)
    plate(elbow, pal, okey + ':ec', V(0, 0, -0.08), { id: 'elbowCap', region: 'arm', zone: 'forearm', order: 1 }, (b) => {
      if (t === 'u') b.add('armor2', sph(1, 12, 8), 0, 0, -0.075 * k, 0, 0, 0, true, 0.085 * k, 0.075 * k, 0.055);
      else b.add(t === 'm' ? 'armor2' : 'rust', facet([[-0.075 * k, 0.05 * k], [0, 0.075 * k], [0.075 * k, 0.05 * k], [0.065 * k, -0.065 * k], [-0.065 * k, -0.065 * k]], 0.07, t === 'm' ? 0.02 : 0.008, { bulge: 0.02 }), 0, 0, -0.075 * k, 0, Math.PI, t === 'l' ? 0.15 : 0);
      if (o === 'thug') for (const dx of [-0.04, 0.04]) b.add('rod', new THREE.ConeGeometry(0.02, 0.08, 5), dx * k, 0, -0.14 * k, -Math.PI / 2, 0, 0, false);
    });
  }

  return { object: g, joints, glow: [] };
}

/** Phase 7 outfit marks on the upper-arm plate. */
function upperArmMarks(b: Bucket, o: Outfit | undefined, s: number, aw: number, yc: number, h: number) {
  const band = (mat: 'paint' | 'gold' | 'cloth', w: number) => b.add(mat, cyl(aw * 0.56, aw * 0.56, w, 10), s * 0.03, yc - h * 0.18, 0, 0, 0, 0, false, 1, 1, 1.02);
  if (o === 'vigilante') band('paint', 0.07);
  else if (o === 'laborer') { band('paint', 0.06); b.add('rod', cyl(aw * 0.57, aw * 0.57, 0.018, 10), s * 0.03, yc - h * 0.18, 0, 0, 0, 0, false); }
  else if (o === 'thug') b.add('paint', box(0.03, h * 0.9, 0.05), s * aw * 0.53, yc, 0.02, 0, 0, 0, false);
  else if (o === 'citizen') b.add('gold', torus(aw * 0.46, 0.012, 4, 14), 0, yc + h * 0.4, 0, Math.PI / 2, 0, 0, false);
}

/** Phase 7 outfit marks on the forearm plate. */
function forearmMarks(b: Bucket, o: Outfit | undefined, s: number, fw: number, yc: number, fh: number) {
  if (o === 'resident') {
    // rag wrap: two cloth bands + a loose tail
    for (const dy of [fh * 0.25, -fh * 0.1]) b.add('cloth', cyl(fw * 0.57, fw * 0.55, 0.06, 9), 0, yc + dy, 0.01, 0.12, 0, 0.08);
    b.add('cloth', box(0.04, 0.12, 0.01), s * fw * 0.5, yc + fh * 0.12, fw * 0.3, 0.3, 0, s * 0.3, false);
  } else if (o === 'thug') b.add('paint', box(fw * 0.4, 0.05, 0.02), s * 0.02, yc + fh * 0.2, fw * 0.52, 0, 0, -s * 0.5, false);
  else if (o === 'citizen') b.add('gold', cyl(fw * 0.47, fw * 0.47, 0.025, 12), 0, yc - fh * 0.42, 0.01, 0, 0, 0, false);
  else if (o === 'mechanic') b.add('cloth', cyl(fw * 0.56, fw * 0.54, 0.09, 9), 0, yc + fh * 0.34, 0.01); // rolled leather cuff
  else if (o === 'laborer') b.add('rod', cyl(fw * 0.56, fw * 0.56, 0.02, 9), 0, yc - fh * 0.2, 0.01, 0, 0, 0, false);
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

