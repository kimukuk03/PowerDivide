import * as THREE from 'three';
import { clamp, damp, lerp } from '../../core/utils';
import type { Manipulator } from '../models/body';

/**
 * Back maintenance manipulator animation (Agent A). B builds it (root on the back, hinge joints
 * rotating about their local X, `tip` = welding point); this file only rotates:
 *  - root.rotation.y (yaw toward the work point, added to the folded rest yaw)
 *  - joints[i].rotation.x (planar CCD IK toward the target)
 * Folded rest values are captured once and blended back when idle, so nothing stays unfolded.
 */
export interface ManipState {
  ref: Manipulator | null;
  restX: number[];
  restYaw: number;
  solvedX: number[];
  solvedYaw: number;
  /** 0 = folded, 1 = fully following the IK. */
  w: number;
}

export const newManipState = (): ManipState => ({ ref: null, restX: [], restYaw: 0, solvedX: [], solvedYaw: 0, w: 0 });

const JOINT_LIMIT = 2.7;
const YAW_LIMIT = 1.7;
const ITER = 3;
const _inv = new THREE.Matrix4();
const _t = new THREE.Vector3();
const _g = new THREE.Vector3();
const _o = new THREE.Vector3();

function capture(m: Manipulator, s: ManipState) {
  s.ref = m;
  s.restX = m.joints.map((j) => j.rotation.x);
  s.restYaw = m.root.rotation.y;
  s.solvedX = s.restX.slice();
  s.solvedYaw = s.restYaw;
  s.w = 0;
}

/**
 * @param target world-space work point, or null to fold back
 * @param top any ancestor whose world matrix is current (the rig root) — matrices below it are
 *            refreshed locally as joints change.
 */
export function solveManipulator(m: Manipulator, s: ManipState, target: THREE.Vector3 | null, dt: number, top: THREE.Object3D) {
  if (s.ref !== m) capture(m, s);
  s.w = damp(s.w, target ? 1 : 0, target ? 5 : 7, dt);
  if (s.w < 0.001 && !target) return;
  const n = m.joints.length;

  if (target) {
    // start from last frame's solution (warm start), then a few CCD passes
    m.root.rotation.y = s.solvedYaw;
    for (let i = 0; i < n; i++) m.joints[i].rotation.x = s.solvedX[i];
    m.root.updateMatrixWorld(true);
    for (let it = 0; it < ITER; it++) {
      // root yaw: bring the tip's horizontal bearing onto the target's (in root-parent space)
      const parent = m.root.parent ?? top;
      _inv.copy(parent.matrixWorld).invert();
      m.tip.getWorldPosition(_t).applyMatrix4(_inv);
      _g.copy(target).applyMatrix4(_inv);
      _o.copy(m.root.position);
      const at = Math.atan2(_t.x - _o.x, _t.z - _o.z);
      const ag = Math.atan2(_g.x - _o.x, _g.z - _o.z);
      if (Math.hypot(_g.x - _o.x, _g.z - _o.z) > 0.05 && Math.hypot(_t.x - _o.x, _t.z - _o.z) > 0.05) {
        let d = ag - at;
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        m.root.rotation.y = clamp(m.root.rotation.y + d, s.restYaw - YAW_LIMIT, s.restYaw + YAW_LIMIT);
        m.root.updateMatrixWorld(true);
      }
      for (let i = n - 1; i >= 0; i--) {
        const j = m.joints[i];
        _inv.copy(j.matrixWorld).invert();
        m.tip.getWorldPosition(_t).applyMatrix4(_inv);
        _g.copy(target).applyMatrix4(_inv);
        // rotation about local X: angle in the YZ plane
        const at2 = Math.atan2(_t.z, _t.y);
        const ag2 = Math.atan2(_g.z, _g.y);
        let d = ag2 - at2;
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        j.rotation.x = clamp(j.rotation.x + d * 0.8, -JOINT_LIMIT, JOINT_LIMIT);
        j.updateMatrixWorld(true);
      }
    }
    s.solvedYaw = m.root.rotation.y;
    for (let i = 0; i < n; i++) s.solvedX[i] = m.joints[i].rotation.x;
  }
  // blend folded <-> solved
  const w = s.w * s.w * (3 - 2 * s.w);
  m.root.rotation.y = lerp(s.restYaw, s.solvedYaw, w);
  for (let i = 0; i < n; i++) m.joints[i].rotation.x = lerp(s.restX[i], s.solvedX[i], w);
  m.root.updateMatrixWorld(true);
}

/** Snap back to the folded rest pose (idle). */
export function resetManipulator(m: Manipulator, s: ManipState) {
  if (s.ref !== m) { capture(m, s); return; }
  if (s.w === 0) return;
  s.w = 0;
  m.root.rotation.y = s.restYaw;
  for (let i = 0; i < m.joints.length; i++) m.joints[i].rotation.x = s.restX[i];
  s.solvedYaw = s.restYaw;
  s.solvedX = s.restX.slice();
}
