import type { LegsKind } from '../../config/parts';
import type { RobotRig } from '../rig';

/**
 * Whole-body pose (Agent A owns this file).
 * CONTRACT STUB (main agent): Phase 1-5 behaviour (crouch tilt only).
 *
 * applyBodyPose runs every rig.update AFTER the legs model animated and BEFORE armour/emissives.
 * It may set: rig.spine (lean / twist / crouch), rig.head (look), rig.manipulator joints,
 * the graft preview (rig.graft.holder transform; old part via rig.sockets[slot].mount visible /
 * position), and for the arm being grafted it may override rig.sockets[slot].pivot rotation.
 * It must NOT touch gameplay state. Inputs available on the rig: action, crouch, legsOut, localVel,
 * turnRate, drives / poses (arm swing -> torso twist), legsKind, time, limp.
 * Returns an extra vertical offset for `upper` (m, e.g. crouch / kneel lowering).
 */
export interface BodyPoseInput {
  dt: number;
  aimYaw: number;
  speed: number;
  speed01: number;
  airborne: number;
  ability: boolean;
}

export function applyBodyPose(rig: RobotRig, i: BodyPoseInput): { lift: number } {
  const busy = rig.action.kind !== 'none' && rig.action.kind !== 'salvage' ? 1 : rig.crouch;
  rig.spine.rotation.x = busy * 0.18 + (rig.legsOut.pitch ?? 0);
  rig.spine.rotation.z = rig.legsOut.roll ?? 0;
  rig.head.rotation.x = busy * 0.35;
  void i;
  return { lift: -busy * 0.18 };
}

/**
 * Legs heading policy. Bipeds keep the waist twist within a limit (backpedal / crab-walk instead of
 * a 180° twist); vehicles always face their movement heading.
 * @param prev current legs yaw (for hysteresis)
 */
export function resolveLegsYaw(_kind: LegsKind, moveYaw: number, _aimYaw: number, _speed: number, _prev: number): number {
  return moveYaw;
}
