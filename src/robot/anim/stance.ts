import type { RobotRig } from '../rig';
import type { ArmPose, Stance } from '../contract';

/**
 * Phase 7: idle body language (contract.ts `Stance`). Owned by the art / animation work.
 *
 * Called by the rig every frame AFTER the normal pose was solved:
 *  - applyStanceBody(rig, dt): adds spine / head offsets (after applyBodyPose) and updates the blend
 *  - applyStanceArm(rig, slot, pose): bends the solved arm pose toward the stance pose (in place)
 * The stance fades out (weight -> 0) while the rig runs an action (graft / salvage...), while the arm
 * is attacking (drive changed less than 0.5 s ago) and for dead / limp rigs; it never touches
 * gameplay values (aim, hitboxes, movement).
 */
interface StanceState { cur: Stance; w: number; t: number }
const STATE = new WeakMap<RobotRig, StanceState>();

function stateOf(rig: RobotRig): StanceState {
  let s = STATE.get(rig);
  if (!s) STATE.set(rig, (s = { cur: 'neutral', w: 0, t: Math.random() * 10 }));
  return s;
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));

/** Blend weight of the current stance (0..1). */
export function stanceWeight(rig: RobotRig): number {
  return STATE.get(rig)?.w ?? 0;
}

export function applyStanceBody(rig: RobotRig, dt: number) {
  const s = stateOf(rig);
  s.t += dt;
  const want = rig.limp || rig.action.kind !== 'none' ? 'neutral' : rig.stance;
  if (want !== s.cur) {
    // fade the old stance out before the new one fades in
    s.w = damp(s.w, 0, 8, dt);
    if (s.w < 0.05) s.cur = want;
  } else s.w = damp(s.w, want === 'neutral' ? 0 : 1, 4, dt);
  if (s.w < 0.002 || s.cur === 'neutral') return;
  const w = s.w, t = s.t;
  let pitch = 0, roll = 0, yaw = 0, head = 0, headYaw = 0;
  switch (s.cur) {
    case 'relaxed': pitch = 0.04; head = 0.05; headYaw = Math.sin(t * 0.4) * 0.5; break;
    case 'aggressive': pitch = 0.16; head = -0.12; roll = Math.sin(t * 1.3) * 0.04; break;
    case 'threaten': pitch = 0.2; head = -0.16; yaw = -0.15; break;
    case 'cower': pitch = 0.42; head = 0.4; roll = Math.sin(t * 9) * 0.02; break;
    case 'work': pitch = 0.5 + Math.sin(t * 1.6) * 0.05; head = 0.35; break;
    case 'weld': pitch = 0.28; head = 0.3 + Math.sin(t * 23) * 0.01; break;
    case 'carry': pitch = -0.05; head = 0.1; break;
    case 'fitPlate': pitch = 0.18; head = 0.45; yaw = 0.25; break;
    case 'chat': pitch = 0.02; head = -0.04 + Math.sin(t * 2.1) * 0.05; headYaw = Math.sin(t * 0.7) * 0.15; break;
  }
  rig.spine.rotation.x += pitch * w;
  rig.spine.rotation.y += yaw * w;
  rig.spine.rotation.z += roll * w;
  rig.head.rotation.x += head * w;
  rig.head.rotation.y += headYaw * w;
}

export function applyStanceArm(rig: RobotRig, slot: 'armL' | 'armR', pose: ArmPose) {
  const s = STATE.get(rig);
  if (!s || s.w < 0.002 || s.cur === 'neutral' || s.cur === 'relaxed') return;
  const d = rig.drives[slot];
  // attacking arm (drive moved recently) keeps its combat pose
  const w = s.w * Math.min(1, Math.max(0, (d.time - 0.4) * 2));
  if (w <= 0) return;
  const side = d.side, t = s.t + (side > 0 ? 0 : 1.7);
  const lead = side > 0; // left arm leads one-handed stances
  let sp = pose.shoulderPitch, el = pose.elbow, sr = pose.shoulderRoll, wr = pose.wrist;
  switch (s.cur) {
    case 'aggressive': sp = -0.9; el = -1.6; sr = side * 0.25; break;
    case 'threaten': if (lead) { sp = -1.6; el = -0.4; } else { sp = -0.9; el = -1.6; } break;
    case 'cower': sp = -2.1; el = -2.2; sr = side * 0.35; break;
    case 'work': sp = -0.8 + Math.sin(t * 3.2) * 0.25; el = -0.6 + Math.sin(t * 3.2 + 1) * 0.3; break;
    case 'weld': if (lead) { sp = -1.0 + Math.sin(t * 31) * 0.01; el = -0.5; wr = -0.3; } else { sp = -0.5; el = -1.0; } break;
    case 'carry': sp = -0.9; el = -1.1; sr = -side * 0.15; break;
    case 'fitPlate': if (lead) { sp = -1.2; el = -1.9; sr = -side * 0.35; } else { sp = -1.0 + Math.sin(t * 7) * 0.12; el = -1.7; sr = -side * 0.2; } break;
    case 'chat': sp = -0.35 + Math.max(0, Math.sin(t * 1.9)) * 0.5; el = -0.9; break;
  }
  pose.shoulderPitch += (sp - pose.shoulderPitch) * w;
  pose.elbow += (el - pose.elbow) * w;
  pose.shoulderRoll += (sr - pose.shoulderRoll) * w;
  pose.wrist += (wr - pose.wrist) * w;
}
