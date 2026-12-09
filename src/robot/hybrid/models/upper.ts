import * as THREE from 'three';
import type { ArmFrameSpec, ArmJoints, BodyBuild, HeadKind, RobotLook, ToolCtx, TorsoKind } from '../../contract';
import type { ArmFrame } from '../../models/armFrame';
import type { LegGeoKit } from '../../models/boss/royal_legs';
import { registerHybrid } from '../index';
import { hasKit, instSeg } from '../glb';
import { Palette } from '../../models/bodyKit';
import { TORSO_DIMS, buildManipulator, buildOutfit, dims } from '../../models/body';
import { buildHead } from '../../models/heads';

/**
 * Phase 10A hybrid model 'upper' (upper-city guards / citizens; owner: agent U). Stage 1 = torso + head.
 *
 * Kit `upper_guard.glb` (blender/models/upper_guard.py):
 *  torso_light / torso_std / torso_heavy  (origin = waist, sockets = SOCKET_LAYOUT; one segment per kind:
 *                                          the shoulder sockets are fixed, so the widths are modelled,
 *                                          not scaled)
 *  head_sentinel / head_warden / head_heavy (origin = neck joint, face +Z, node 'eyes')
 * Plates keep the procedural upper ids / zones: collar (chestOuter), chest.L / chest.R, guard.L /
 * guard.R (chest; the core guards), back (back), shoulder.L / shoulder.R (shoulder), abdomen + skirt
 * (pelvis); heads: head.helmet + head.cheeks (warden), head.shell (sentinel), head.collar + head.hood
 * (heavy). The crest head (citizen) stays procedural (buildHead) on the hybrid torso.
 * The manipulator and the citizen outfit reuse the procedural builders (they hang on the frame).
 *
 * Stage 2 = limbs (arm(): upper-tier arm parts, donor look; legs(): upper-tier biped legs):
 *  armU_{n|h}_{L|R} + armF_{n|h}_{L|R} (+ faFull_{n|h}_{L|R} | faLight_{L|R}, ecap_{n|h}); pelvis,
 *  thigh_{L|R}, shin_{L|R}, foot_{L|R}. Same plate ids / zones / regions as the procedural limbs.
 *  Heavy arms (hammer / cannon) use the 'h' set; 'stump' arms stay procedural. Each segment is fitted
 *  to the part's bone length by fitLength() (cached stretched geometry). One material per plate /
 *  frame mesh (draw calls): about 52 meshes for a whole guard without its tools.
 */
const KIT = 'upper_guard';
/** GLB heads are modelled at natural size; a touch larger reads better from the 45 deg game camera. */
const HEAD_SCALE = 1.1;
const HEAD_SEG: Partial<Record<HeadKind, string>> = { sentinel: 'head_sentinel', warden: 'head_warden', heavy: 'head_heavy' };

function body(look: RobotLook): BodyBuild | null {
  if (!hasKit(KIT)) return null;
  const pal = new Palette(look);
  const kind: TorsoKind = look.torso in TORSO_DIMS ? look.torso : 'std';
  const D = dims(kind, 'u');

  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: 1.4, roughness: 0.35, metalness: 0.1 });
  // socket anchors (N_core / N_back / N_neck) are for checks only
  const tr = instSeg(torso, pal, KIT, 'torso_' + kind, { core: coreMat, skip: (n) => n.startsWith('N_') });
  if (!tr || !tr.count) return null;
  // the built-in core cell is the rig's core node (sparks / flicker anchor)
  torso.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name.startsWith('corecell')) o.userData.pdCore = true;
  });

  if (look.outfit) buildOutfit(torso, pal, `torso9:${kind}:u`, D, look.outfit);

  const seg = HEAD_SEG[look.head];
  let head: THREE.Group;
  if (seg) {
    head = new THREE.Group();
    const inner = new THREE.Group();
    inner.scale.setScalar(HEAD_SCALE);
    head.add(inner);
    const hr = instSeg(inner, pal, KIT, seg);
    if (!hr || !hr.count) head = buildHead(look.head, pal);
  } else head = buildHead(look.head, pal);

  const manipulator = buildManipulator(torso, pal, D, 'u');
  return { torso, head, coreMat, manipulator };
}

// ------------------------------------------------------------------ stage 2: limbs
/** Reference lengths the GLB limbs are modelled at (blender/models/upper_guard.py U0 / F0 / T0 / S0). */
const U0 = 0.46, F0 = 0.4, T0 = 0.4, S0 = 0.4;
/** Joint zones that stay rigid when a segment is fitted to another bone length (m from each joint). */
const FIX_TOP = 0.11, FIX_BOT = 0.1;

const STRETCHED = new Map<string, THREE.BufferGeometry>();
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _v = new THREE.Vector3(), _n = new THREE.Vector3();

/**
 * Fits the meshes under `root` (one instantiated segment, origin = upper joint, bone along -Y, modelled
 * L0 long) to the bone length L: vertices within FIX_TOP of the upper joint stay, vertices within
 * FIX_BOT of the lower joint move rigidly with it, the part between is stretched along the bone. The
 * joints (and the plates around them) keep their exact shape, so the elbow / wrist / knee line up at
 * any length. Geometry is cached per (source geometry, length) and shared by every robot.
 */
function fitLength(root: THREE.Object3D, L0: number, L: number) {
  if (Math.abs(L - L0) < 1e-4) return;
  root.updateMatrixWorld(true);
  _mi.copy(root.matrixWorld).invert();
  const top = -FIX_TOP, bot = -L0 + FIX_BOT, d = L - L0; // d = how much further down the lower joint sits
  const k = Math.max(0.05, (bot - d - top) / (bot - top)); // stretch factor of the middle zone
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const src = mesh.geometry;
    const key = `${src.uuid}|${L.toFixed(3)}|${L0}`;
    let geo = STRETCHED.get(key);
    if (!geo) {
      geo = src.clone();
      _m.multiplyMatrices(_mi, mesh.matrixWorld); // mesh -> segment space
      const inv = _m.clone().invert();
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const nor = geo.attributes.normal as THREE.BufferAttribute | undefined;
      for (let i = 0; i < pos.count; i++) {
        _v.fromBufferAttribute(pos, i).applyMatrix4(_m);
        const y = _v.y;
        let mid = false;
        if (y <= bot) _v.y = y - d;
        else if (y < top) { _v.y = top + (y - top) * k; mid = true; }
        _v.applyMatrix4(inv);
        pos.setXYZ(i, _v.x, _v.y, _v.z);
        if (mid && nor) {
          // normals of the stretched zone (the segment space has no rotation in these kits)
          _n.fromBufferAttribute(nor, i);
          _n.y /= k;
          _n.normalize();
          nor.setXYZ(i, _n.x, _n.y, _n.z);
        }
      }
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      geo.dispose = () => {}; // shared cache
      STRETCHED.set(key, geo);
    }
    mesh.geometry = geo;
  });
}

/** One segment of the kit under a fresh group at `parent`'s origin (so it can be fitted on its own). */
function seg(parent: THREE.Object3D, pal: Palette, name: string, region?: 'arm'): THREE.Group | null {
  const g = new THREE.Group();
  g.name = 'hy:' + name;
  const r = instSeg(g, pal, KIT, name, region ? { region } : {});
  if (!r || !r.count) return null;
  parent.add(g);
  return g;
}

/** Phase 7 citizen marks (gold bands), carried by the plates (they travel with a grafted arm). */
function goldBand(plate: THREE.Object3D | undefined, pal: Palette, r: number, y: number) {
  if (!plate) return;
  const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 4, 16), pal.get('gold'));
  m.rotation.x = Math.PI / 2;
  // plate group sits at its pivot: convert the segment-space height
  m.position.set(0, y - plate.position.y, -plate.position.z);
  plate.add(m);
}

function findPlate(root: THREE.Object3D, id: string): THREE.Object3D | undefined {
  let out: THREE.Object3D | undefined;
  root.traverse((o) => { if (!out && o.name === 'plate:' + id) out = o; });
  return out;
}

/**
 * Upper-tier arm frame (normal arm parts; stumps and boss variants stay procedural). Same contract as
 * buildArmFrame: origin = shoulder, joints.elbow at -upperLen, joints.wrist at -foreLen, plates
 * upperArm / forearm / elbowCap (region 'arm', zones upperArm / forearm), tools mount on the wrist.
 */
function arm(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame | null {
  if (!hasKit(KIT) || spec.forearm === 'stump') return null;
  const pal = new Palette(ctx.look);
  const sfx = ctx.side > 0 ? 'L' : 'R';
  const w = spec.heavy ? 'h' : 'n';
  const U = spec.upperLen, F = spec.foreLen;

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

  const up = seg(g, pal, `armU_${w}_${sfx}`, 'arm');
  const fore = new THREE.Group();
  elbow.add(fore);
  const fr = seg(fore, pal, `armF_${w}_${sfx}`, 'arm');
  if (!up || !fr) return null;
  if (spec.forearm === 'full') seg(fore, pal, `faFull_${w}_${sfx}`, 'arm');
  else if (spec.forearm === 'light') seg(fore, pal, `faLight_${sfx}`, 'arm');
  if (spec.forearm !== 'none') seg(fore, pal, `ecap_${w}`, 'arm');
  fitLength(up, U0, U);
  fitLength(fore, F0, F);

  if (ctx.look.outfit === 'citizen') {
    const k = spec.heavy ? 1.22 : 1;
    goldBand(findPlate(up, 'upperArm'), pal, 0.15 * k, -0.115);
    goldBand(findPlate(fore, 'forearm'), pal, 0.112 * k, -F + 0.07);
  }
  return { object: g, joints, glow: [] };
}

/**
 * Upper-tier biped legs (LegGeoKit; legModels.ts biped() keeps the gait / IK). Plates keep the
 * procedural ids: pelvis.F / pelvis.B, thighX / thighX.F, kneeX, shinX / shinX.F, footX.
 */
function legs(look: RobotLook): LegGeoKit | null {
  if (!hasKit(KIT)) return null;
  const pal = new Palette(look);
  const sfx = (s: number) => (s > 0 ? 'L' : 'R');
  return {
    pelvis(pelvis) { seg(pelvis, pal, 'pelvis'); },
    thigh(hip, side, T) { const s = seg(hip, pal, `thigh_${sfx(side)}`); if (s) fitLength(s, T0, T); },
    shin(knee, side, S) { const s = seg(knee, pal, `shin_${sfx(side)}`); if (s) fitLength(s, S0, S); },
    foot(ankle, side) { seg(ankle, pal, `foot_${sfx(side)}`); },
  };
}

registerHybrid('upper', { body, arm, legs });
