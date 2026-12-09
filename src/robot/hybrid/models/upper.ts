import * as THREE from 'three';
import type { BodyBuild, HeadKind, RobotLook, TorsoKind } from '../../contract';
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

registerHybrid('upper', { body });
