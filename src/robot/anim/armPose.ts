import type { AttackStyle } from '../../config/parts';
import type { ArmDrive, ArmPose } from '../contract';

/**
 * Arm pose solver (Agent A owns this file).
 *
 * Turns the legacy drive angle (armAngle() / REST_ANGLE / GUARD_RAISED_ANGLE values, see rig.ts)
 * into a jointed pose: shoulder (pitch / yaw / roll on the pivot, order YXZ), elbow hinge, wrist
 * hinge + twist. Rigid segments only: nothing stretches, every joint is a hinge.
 *
 * Deterministic in (style, angle, side, limp). Only melee / guard rests add a small idle sway via
 * `time` (ranged aim poses never sway: weapons measure the muzzle right after setting the aim pose).
 *
 * Key poses are data (KEYS below) written for the LEFT arm in "canonical" terms and mirrored for the
 * right arm:
 *   pitch  -> pivot.rotation.x (negative = forward / up)
 *   yawIn  -> pivot.rotation.y = -side * yawIn   (positive = swing toward the body centre)
 *   rollOut-> pivot.rotation.z += side * rollOut (positive = splay outward; the socket already adds 0.1)
 *   elbow  -> elbow.rotation.x (negative = fold forward)
 *   wrist  -> wrist.rotation.x
 *   twistOut -> wrist.rotation.y = side * twistOut (positive = tool front turns outward)
 * Between keys the joints are interpolated linearly in the drive angle, so the existing armAngle()
 * timing curves (windup / strike / recover) play the motion.
 */

/** [driveAngle, pitch, yawIn, rollOut, elbow, wrist, twistOut] */
type Key = readonly [number, number, number, number, number, number, number];

const PI = Math.PI;
const HALF = PI / 2;

/** Ranged aim: upper arm angled down-forward, elbow bent so the forearm (barrel) is level (+Z). */
const AIM_PITCH = -1.1;
const AIM_ELBOW = -HALF - AIM_PITCH; // pitch + elbow = -PI/2 -> forearm horizontal forward
/** Cancels the socket's 0.1 outward splay so the barrel points straight along +Z. */
const AIM_ROLL = -0.1;

const KEYS: Record<AttackStyle, Key[]> = {
  // Jab: chamber (fist pulled back by the shoulder) -> relaxed guard -> straight punch.
  jab: [
    [-1.55, -1.5, 0.14, -0.04, -0.08, 0.0, 0],
    [-0.9, -0.95, 0.12, -0.02, -0.55, -0.05, 0],
    [-0.3, -0.18, 0.06, 0.0, -0.6, -0.12, 0],
    [0.55, 0.38, 0.16, 0.04, -2.05, -0.3, 0],
  ],
  // Hammer: impact / hold = heavy straight arm down-forward; rest = elbow bent so the head hangs
  // IN FRONT of the legs; windup = raised overhead with the forearm cocked back.
  slam: [
    [-2.9, -2.7, 0.0, 0.12, -1.4, -0.5, 0],
    [-1.7, -1.95, 0.04, 0.1, -0.75, -0.25, 0],
    [-0.6, -0.7, 0.1, 0.0, -0.12, -0.4, 0],
    [-0.35, -0.3, 0.06, 0.06, -0.85, 0.5, 0],
  ],
  // Ranged (gun / cannon): offsets from -PI/2. Above rest = recoil (forearm kicks up and back).
  shoot: [
    [-HALF - 0.08, AIM_PITCH - 0.04, 0, AIM_ROLL, AIM_ELBOW, -0.04, 0],
    [-HALF, AIM_PITCH, 0, AIM_ROLL, AIM_ELBOW, 0, 0],
    [-HALF + 0.3, AIM_PITCH + 0.16, 0, AIM_ROLL, AIM_ELBOW - 0.34, -0.12, 0],
  ],
  beam: [
    [-HALF - 0.08, AIM_PITCH - 0.04, 0, AIM_ROLL, AIM_ELBOW, -0.04, 0],
    [-HALF, AIM_PITCH, 0, AIM_ROLL, AIM_ELBOW, 0, 0],
    [-HALF + 0.3, AIM_PITCH + 0.16, 0, AIM_ROLL, AIM_ELBOW - 0.34, -0.12, 0],
  ],
  // Guard: raised (-1.35) = upper arm out to the side and forward, elbow hinge turned vertical,
  // forearm across the front of the chest (shield covers the body front);
  // rest (-0.55) = forearm slightly forward, plate turned to hang along the OUTER forearm.
  guard: [
    [-1.35, 0.2, 1.5, 1.3, -1.5, 0.0, PI],
    [-0.95, 0.05, 0.75, 0.65, -1.2, -0.05, 2.4],
    [-0.55, -0.12, 0.0, 0.06, -0.85, -0.1, HALF],
  ],
};

const SWAY: Record<AttackStyle, number> = { jab: 1, slam: 0.6, guard: 0.7, shoot: 0, beam: 0 };

function sample(keys: Key[], angle: number, out: ArmPose, side: number) {
  let a = keys[0], b = keys[keys.length - 1], t = 0;
  if (angle <= a[0]) { b = a; }
  else if (angle >= b[0]) { a = b; }
  else {
    for (let i = 0; i < keys.length - 1; i++) {
      if (angle <= keys[i + 1][0]) { a = keys[i]; b = keys[i + 1]; break; }
    }
    t = (angle - a[0]) / (b[0] - a[0]);
  }
  const L = (j: number) => a[j] + (b[j] - a[j]) * t;
  out.shoulderPitch = L(1);
  out.shoulderYaw = -side * L(2);
  out.shoulderRoll = side * L(3);
  out.elbow = L(4);
  out.wrist = L(5);
  out.wristTwist = side * L(6);
}

export function solveArmPose(d: ArmDrive, out: ArmPose): ArmPose {
  const side = d.side;
  if (d.limp) {
    // hanging, slightly bent, splayed a little outward so the arm never sinks into the torso
    out.shoulderPitch = d.angle;
    out.shoulderYaw = 0;
    out.shoulderRoll = side * 0.06;
    out.elbow = -0.35;
    out.wrist = -0.15;
    out.wristTwist = 0;
    return out;
  }
  const keys = KEYS[d.style] ?? KEYS.jab;
  sample(keys, d.angle, out, side);
  // idle sway (melee / guard rest only), fades in after the drive settled
  const sw = SWAY[d.style] ?? 0;
  if (sw > 0 && d.time > 0.3) {
    const k = sw * Math.min(1, (d.time - 0.3) * 1.5);
    const ph = d.time * 1.6 + (side > 0 ? 0 : 1.9);
    out.shoulderPitch += Math.sin(ph) * 0.03 * k;
    out.elbow += Math.sin(ph + 0.8) * 0.04 * k;
    out.shoulderRoll += side * Math.sin(ph * 0.7) * 0.012 * k;
  }
  return out;
}

/** Rest pose of a style (graft preview lock pose, clips). */
export function restPose(style: AttackStyle, side: 1 | -1, restAngle: number, out: ArmPose): ArmPose {
  sample(KEYS[style] ?? KEYS.jab, restAngle, out, side);
  return out;
}
