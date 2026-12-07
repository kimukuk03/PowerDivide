import type { ArmDrive, ArmPose } from '../contract';

/**
 * Arm pose solver (Agent A owns this file).
 * CONTRACT STUB (main agent): reproduces the Phase 1-5 single-joint arm (shoulder only).
 *
 * Turns the legacy drive angle (armAngle() / REST_ANGLE / GUARD_RAISED_ANGLE values, see rig.ts)
 * into a multi-joint pose. MUST be deterministic in (style, angle, side, limp) apart from small
 * idle sway via `time`, because weapons measure the muzzle by setting the aim pose and reading it.
 * Requirements: at the 'shoot'/'beam' aim angle (-PI/2) the muzzle must point straight forward
 * (+Z, horizontal) so the visual barrel matches the fired direction. Guard at GUARD_RAISED_ANGLE
 * holds the shield/plate across the front of the body.
 */
export function solveArmPose(d: ArmDrive, out: ArmPose): ArmPose {
  out.shoulderPitch = d.angle;
  out.shoulderYaw = 0;
  out.shoulderRoll = 0;
  out.elbow = 0;
  out.wrist = 0;
  out.wristTwist = 0;
  return out;
}
