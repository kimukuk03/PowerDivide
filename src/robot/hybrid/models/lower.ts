import * as THREE from 'three';
import { armorTagOf, tagArmor, type ArmFrameSpec, type ArmJoints, type BodyBuild, type HeadKind, type RobotLook, type ToolCtx, type TorsoKind } from '../../contract';
import { registerHybrid } from '../index';
import { hasKit, instSeg, type SegOpts, type SegResult } from '../glb';
import { Palette, V, hash, livePiston } from '../../models/bodyKit';
import { TORSO_DIMS, buildManipulator, buildOutfit, dims } from '../../models/body';
import { buildHead } from '../../models/heads';
import type { ArmFrame } from '../../models/armFrame';
import type { LegGeoKit } from '../../models/boss/royal_legs';

/**
 * Phase 10A hybrid model 'lower' (slum scrap robots INCLUDING the player; owner: agent L).
 *
 * Kit `lower_scrap.glb` (blender/models/lower_scrap.py):
 *  torso_light / torso_std / torso_heavy   origin = waist, sockets = SOCKET_LAYOUT (modelled per kind)
 *  head_worker / head_raider / head_scavenger / head_brute / head_welder / head_hood
 *                                          origin = neck joint, face +Z, node 'eyes' (rig.expr smile)
 *  armU / armF / armS                      LEFT arm frames at U0 / F0; stretched + mirrored here
 *  pelvis / thigh / shin / foot            LEFT biped leg; mirrored here for the right leg
 * Plate ids / zones = the procedural lower ones (body.ts lowerArmor, armFrame.ts, legModels.ts), so
 * damage stages, plate drops, salvage, donor colour and setCoverage (the player's EMPTY core-guard
 * slots guard.L / guard.R at 15 %) behave exactly as in Phase 9.
 *
 * Arms: one GLB arm serves every arm part: the shaft between the rigid joint ends (shoulder ball /
 * elbow fork, elbow gear / wrist ring) is stretched to the part's upperLen / foreLen, heavy arms are
 * widened (x / z * 1.25) and the right arm is mirrored, all baked into cached geometry copies (shared by
 * every robot, never disposed; no negative scales). The live bicep actuator across the elbow and the
 * knee actuator are the procedural livePiston (Phase 7 behaviour unchanged).
 * Manipulator + outfits reuse the procedural builders; uncovered heads (sentinel on lower gunners /
 * vigilantes, the worker's welder-goggle salvage variant) fall back to buildHead on the hybrid torso.
 */
const KIT = 'lower_scrap';
/** Same pre-scale as the procedural lower heads (heads.ts TIER_HEAD_SCALE.l). */
const HEAD_SCALE = 1.1;
const HEAD_SEG: Partial<Record<HeadKind, string>> = {
  worker: 'head_worker', raider: 'head_raider', scavenger: 'head_scavenger', brute: 'head_brute', welder: 'head_welder', hood: 'head_hood',
};
/** Reference lengths the GLB arm / leg are modelled at. */
const U0 = 0.46, F0 = 0.4, T0 = 0.4, S0 = 0.4;

// ------------------------------------------------------------------ cached geometry transforms
interface Xf {
  /** Cache key. */
  key: string;
  mirror: boolean;
  /** Width factor (x / z). */
  k: number;
  /** Segment-space y remap + its derivative. */
  y: (y: number) => number;
  dy: (y: number) => number;
}

const ID_XF: Xf = { key: 'id', mirror: false, k: 1, y: (y) => y, dy: () => 1 };

/**
 * Stretch between rigid ends: y >= top keeps, y <= bot0 shifts by (len - len0), linear in between.
 * (Segments hang along -Y from the joint at the origin.)
 */
function stretchXf(len0: number, len: number, top: number, botOff: number, mirror: boolean, k: number): Xf {
  const b0 = -len0 + botOff, b1 = -len + botOff;
  const s = (b1 - top) / (b0 - top);
  const same = Math.abs(len - len0) < 1e-4;
  return {
    key: `${len.toFixed(3)}:${mirror ? 'm' : 'n'}:${k}`,
    mirror, k,
    y: same ? (y) => y : (y) => (y >= top ? y : y <= b0 ? y - len0 + len : top + (y - top) * s),
    dy: same ? () => 1 : (y) => (y >= top || y <= b0 ? 1 : s),
  };
}

const XF_CACHE = new WeakMap<THREE.BufferGeometry, Map<string, THREE.BufferGeometry>>();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _nm = new THREE.Matrix3();

function mapPoint(p: THREE.Vector3, xf: Xf) {
  p.set((xf.mirror ? -p.x : p.x) * xf.k, xf.y(p.y), p.z * xf.k);
  return p;
}

/** Geometry of `src` (mesh-local, placed by `m` in segment space) remapped by xf, expressed relative to `pivot`. */
function xfGeo(src: THREE.BufferGeometry, m: THREE.Matrix4, xf: Xf, pivot: THREE.Vector3, tag: string): THREE.BufferGeometry {
  let per = XF_CACHE.get(src);
  if (!per) XF_CACHE.set(src, (per = new Map()));
  const key = xf.key + '|' + tag;
  const hit = per.get(key);
  if (hit) return hit;
  const g = src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute | undefined;
  _nm.getNormalMatrix(m);
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).applyMatrix4(m);
    const y0 = _v.y;
    mapPoint(_v, xf).sub(pivot);
    pos.setXYZ(i, _v.x, _v.y, _v.z);
    if (nor) {
      _n.fromBufferAttribute(nor, i).applyMatrix3(_nm);
      // inverse-transpose of the (diagonal) Jacobian
      _n.set((xf.mirror ? -_n.x : _n.x) / xf.k, _n.y / Math.max(1e-3, xf.dy(y0)), _n.z / xf.k).normalize();
      nor.setXYZ(i, _n.x, _n.y, _n.z);
    }
  }
  if (xf.mirror) {
    // reflection: keep the triangles front-facing
    if (g.index) {
      const ix = g.index;
      for (let i = 0; i < ix.count; i += 3) { const b = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, b); }
    } else {
      for (const name of Object.keys(g.attributes)) {
        const a = g.attributes[name] as THREE.BufferAttribute;
        for (let i = 0; i < a.count; i += 3) {
          for (let c = 0; c < a.itemSize; c++) {
            const t = a.getComponent(i + 1, c);
            a.setComponent(i + 1, c, a.getComponent(i + 2, c));
            a.setComponent(i + 2, c, t);
          }
        }
      }
    }
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  g.dispose = () => {}; // shared by every robot built with this transform
  per.set(key, g);
  return g;
}

/**
 * instSeg + bake a stretch / widen / mirror transform into (cached) geometry. Every descendant ends with
 * an identity transform; plates keep a group at their (remapped) pivot, so drops / welds / shape
 * templates behave like any other plate.
 */
function instXf(parent: THREE.Object3D, pal: Palette, seg: string, xf: Xf, opts: SegOpts = {}): SegResult | null {
  if (xf === ID_XF) return instSeg(parent, pal, KIT, seg, opts);
  const tmp = new THREE.Group();
  const r = instSeg(tmp, pal, KIT, seg, opts);
  if (!r || !r.count) return r;
  tmp.updateMatrixWorld(true);
  for (const top of [...tmp.children]) {
    const pivot = new THREE.Vector3();
    if (armorTagOf(top)) mapPoint(pivot.copy(top.position), xf);
    const meshes: THREE.Mesh[] = [];
    top.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    for (const m of meshes) m.geometry = xfGeo(m.geometry, m.matrixWorld, xf, pivot, `${top.name}:${pivot.x.toFixed(4)},${pivot.y.toFixed(4)},${pivot.z.toFixed(4)}`);
    top.traverse((o) => {
      if (o === top) return;
      o.position.set(0, 0, 0);
      o.quaternion.identity();
      o.scale.set(1, 1, 1);
    });
    top.position.copy(pivot);
    top.quaternion.identity();
    top.scale.set(1, 1, 1);
    parent.add(top);
  }
  return r;
}

// ------------------------------------------------------------------ body
function body(look: RobotLook): BodyBuild | null {
  if (!hasKit(KIT)) return null;
  const pal = new Palette(look);
  const kind: TorsoKind = look.torso in TORSO_DIMS ? look.torso : 'std';
  const D = dims(kind, 'l');

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  // same core glow as the procedural lower body (the rig drives its colour from the battery)
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: 1, roughness: 0.35, metalness: 0.1 });
  const tr = instSeg(torso, pal, KIT, 'torso_' + kind, { core: coreMat, skip: (n) => n.startsWith('N_') });
  if (!tr || !tr.count) return null;
  // the built-in core cell (+ its bare conduits) is the rig's core node (sparks / flicker anchor)
  torso.traverse((o) => {
    if (o.name.startsWith('corecell')) o.userData.pdCore = true;
  });

  if (look.outfit) buildOutfit(torso, pal, `torso9:${kind}:l`, D, look.outfit);

  // lower worker: the welder-goggle salvage variant (heads.ts workerWelder) stays procedural
  const variantB = look.head === 'worker' && hash(look.bodyColor.toString(16)) % 2 === 1;
  const seg = variantB ? undefined : HEAD_SEG[look.head];
  let head: THREE.Group;
  if (seg) {
    head = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(HEAD_SCALE);
    head.add(inner);
    const hr = instSeg(inner, pal, KIT, seg);
    if (!hr || !hr.count) head = buildHead(look.head, pal);
  } else head = buildHead(look.head, pal);

  const manipulator = buildManipulator(torso, pal, D, 'l');
  return { torso, head, coreMat, manipulator };
}

// ------------------------------------------------------------------ arms
function arm(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame | null {
  if (!hasKit(KIT)) return null;
  const pal = new Palette(ctx.look);
  const s = ctx.side;
  const U = spec.upperLen, F = spec.foreLen;
  const hv = !!spec.heavy;
  const k = hv ? 1.25 : 1;
  const mirror = s < 0;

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
    const r = instXf(g, pal, 'armS', { ...ID_XF, key: `stump:${mirror ? 'm' : 'n'}`, mirror }, { region: 'arm' });
    if (!r || !r.count) return null;
    return { object: g, joints, glow: [] };
  }

  // rigid ends: shoulder ball / bearing (y > -0.15), fork cheeks (y < -U0 + 0.12); elbow gear (y > -0.1),
  // wrist ring + actuator ends (y < -F0 + 0.07)
  const ru = instXf(g, pal, 'armU', stretchXf(U0, U, -0.15, 0.12, mirror, k), { region: 'arm' });
  if (!ru || !ru.count) return null;
  const keepFore = spec.forearm === 'full' ? 'forearm_full' : spec.forearm === 'light' ? 'forearm_light' : null;
  instXf(elbow, pal, 'armF', stretchXf(F0, F, -0.1, 0.07, mirror, k), {
    region: 'arm',
    skip: (n) => (n.startsWith('forearm_') && n !== keepFore) || (!keepFore && n.startsWith('elbowCap')),
  });
  // live bicep actuator across the elbow (telescopes as the forearm folds), as the procedural lower arm
  const len = (U + 0.08) / 2 + 0.025;
  livePiston(g, pal, `arm:l:${k}`, V(-s * 0.035, -0.1, 0.075 * k), elbow, V(-s * 0.035, -0.13, 0.075 * k), 0.026 * k, len, len, 'frame');
  return { object: g, joints, glow: [] };
}

// ------------------------------------------------------------------ legs
const LEG_R = (id: string) => id.replace(/L(\.F)?$/, 'R$1');

/** Right-side copy of the left leg's plate tags (thighL -> thighR, legL -> legR). */
function retagRight(r: SegResult | null) {
  if (!r) return;
  for (const g of r.plates.values()) {
    const t = armorTagOf(g);
    if (t) tagArmor(g, { ...t, id: LEG_R(t.id), region: t.region === 'legL' ? 'legR' : t.region });
  }
}

function legs(look: RobotLook): LegGeoKit | null {
  if (!hasKit(KIT)) return null;
  const pal = new Palette(look);
  const xf = (side: 1 | -1, len0: number, len: number, top: number, bot: number) =>
    (side > 0 && Math.abs(len - len0) < 1e-4 ? ID_XF : stretchXf(len0, len, top, bot, side < 0, 1));
  return {
    pelvis(pelvis) {
      instSeg(pelvis, pal, KIT, 'pelvis', { region: 'legs' });
    },
    thigh(hip, side, T) {
      // the front sheet is a mismatched rust sheet on the left, a salvaged armour2 sheet on the right
      const r = instXf(hip, pal, 'thigh', xf(side, T0, T, -0.12, 0.09), { skip: (n) => n.startsWith('thighL') && n.includes(side > 0 ? 'armor2' : 'rust') });
      if (side < 0) retagRight(r);
    },
    shin(knee, side, S) {
      const r = instXf(knee, pal, 'shin', xf(side, S0, S, -0.1, 0.07), {});
      if (side < 0) retagRight(r);
      // live knee actuator (thigh -> shin), as the procedural lower biped
      if (knee.parent) livePiston(knee.parent, pal, 'knee:l', V(side * 0.075, -0.07, 0.1), knee, V(side * 0.075, -0.06, 0.115), 0.028, 0.25, 0.25, 'frame');
    },
    foot(ankle, side) {
      const r = instXf(ankle, pal, 'foot', side > 0 ? ID_XF : { ...ID_XF, key: 'foot:m', mirror: true }, {});
      if (side < 0) retagRight(r);
    },
  };
}

registerHybrid('lower', { body, arm, legs });
