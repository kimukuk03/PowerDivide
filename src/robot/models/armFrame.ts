import * as THREE from 'three';
import { tagArmor, type ArmFrameSpec, type ArmJoints, type ToolCtx } from '../contract';
import { mesh, stdMat } from '../../core/utils';

/**
 * Arm frame: shoulder joint > upper arm > elbow > forearm > wrist (Agent B owns this file).
 * CONTRACT STUB (main agent): minimal frame + two armour plates so the pipeline works.
 *
 * Contract:
 * - object origin = shoulder joint; arm hangs along -Y at zero angles, front +Z.
 * - joints.elbow at y = -upperLen (child of object), joints.wrist at y = -foreLen (child of elbow).
 * - Inner frame always stays; armour plates are tagged with tagArmor(region 'arm').
 * - Armoured arm should be ~35-50 % wider than the bare frame (see contract.ts / Phase 6 brief).
 */
export interface ArmFrame {
  object: THREE.Group;
  joints: ArmJoints;
  glow: THREE.MeshStandardMaterial[];
}

export function buildArmFrame(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame {
  const g = new THREE.Group();
  const frame = stdMat(0x3a3c40, { metalness: 0.6 });
  const armor = stdMat(ctx.look.bodyColor);
  g.add(mesh(new THREE.SphereGeometry(0.13, 10, 8), frame, 0, 0, 0));
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, spec.upperLen, 8), frame, 0, -spec.upperLen / 2, 0));
  if (spec.forearm !== 'stump') {
    const ua = new THREE.Group();
    ua.add(mesh(new THREE.BoxGeometry(0.22, spec.upperLen * 0.8, 0.22), armor, 0, -spec.upperLen / 2, 0));
    g.add(tagArmor(ua, { id: 'upperArm', region: 'arm', zone: 'upperArm' }));
  }
  const elbow = new THREE.Group();
  elbow.position.y = -spec.upperLen;
  g.add(elbow);
  elbow.add(mesh(new THREE.SphereGeometry(0.09, 8, 6), frame, 0, 0, 0));
  elbow.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, spec.foreLen, 8), frame, 0, -spec.foreLen / 2, 0));
  if (spec.forearm === 'full' || spec.forearm === 'light') {
    const fa = new THREE.Group();
    const w = spec.forearm === 'full' ? 0.22 : 0.16;
    fa.add(mesh(new THREE.BoxGeometry(w, spec.foreLen * 0.8, w), armor, 0, -spec.foreLen / 2, 0));
    elbow.add(tagArmor(fa, { id: 'forearm', region: 'arm', zone: 'forearm' }));
  }
  const wrist = new THREE.Group();
  wrist.position.y = -spec.foreLen;
  elbow.add(wrist);
  return { object: g, joints: { elbow, wrist, upperLen: spec.upperLen, foreLen: spec.foreLen }, glow: [] };
}
