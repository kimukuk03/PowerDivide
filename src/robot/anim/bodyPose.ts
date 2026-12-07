import * as THREE from 'three';
import { PARTS, type LegsKind, type SlotId } from '../../config/parts';
import { angleDiff, clamp, damp, lerp } from '../../core/utils';
import { guardRaise, newArmPose, type ArmPose } from '../contract';
import { REST_ANGLE, GUARD_RAISED_ANGLE, type RobotRig } from '../rig';
import { restPose } from './armPose';
import { solveManipulator, resetManipulator, type ManipState, newManipState } from './manipulator';

/**
 * Whole-body pose (Agent A owns this file).
 *
 * applyBodyPose runs every rig.update AFTER the legs model animated and BEFORE armour/emissives.
 * It sets: rig.spine (lean / twist / roll), rig.head (look), the maintenance manipulator joints,
 * the graft preview (rig.graft.holder transform; old part via rig.sockets[slot].mount visible /
 * position), and — only for the arm being grafted / grabbing — that arm's pivot and joints.
 * It never touches gameplay state. Everything is recomputed from targets every frame (damped), so
 * no pose can stay stuck after an action ends.
 *
 * Layers (all in the upper / aim frame):
 *  - locomotion: lean with speed + acceleration, sideways roll, chassis pitch / roll from the legs
 *  - arms: torso twist following big swings (hammer twists toward the striking arm, coils away
 *    while winding up; jab small twist), recoil nudge for heavy guns, shield shoulder forward
 *  - head: counters the torso twist and leads the aim a little
 *  - idle: breathing
 *  - interaction (rig.action): salvage / graft / grab / detach / repair / dormant poses
 * Ranged arms are counter-rotated against the spine lean / twist so barrels keep pointing along aim.
 */
export interface BodyPoseInput {
  dt: number;
  aimYaw: number;
  speed: number;
  speed01: number;
  airborne: number;
  ability: boolean;
}

type ArmSlot = 'armL' | 'armR';
const ARM_SLOTS: ArmSlot[] = ['armL', 'armR'];

/** Tunables (radians / metres). */
export const BODY_POSE = {
  leanPerSpeed: 0.022,
  leanPerAccel: 0.008,
  leanMax: 0.26,
  rollPerSpeed: 0.014,
  rollPerAccel: 0.006,
  rollMax: 0.12,
  twistMax: 0.5,
  hammerTwist: 0.34,
  jabTwist: 0.16,
  breath: 0.012,
  headLead: 0.7,
};

interface BodyState {
  vx: number; vz: number; ax: number; az: number;
  lean: number; roll: number; twist: number; armPitch: number; armLift: number;
  aPitch: number; aTwist: number; aLift: number; aRoll: number; aHeadPitch: number; aHeadYaw: number;
  headYaw: number; headPitch: number;
  /** Arm whose pivot we overrode last frame (restored when the override ends). */
  overridden: ArmSlot | null;
  manip: ManipState;
  weldT: number;
  soundT: number;
}

const states = new WeakMap<RobotRig, BodyState>();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _pose: ArmPose = newArmPose();

function stateOf(rig: RobotRig): BodyState {
  let s = states.get(rig);
  if (!s) {
    s = {
      vx: 0, vz: 0, ax: 0, az: 0, lean: 0, roll: 0, twist: 0, armPitch: 0, armLift: 0,
      aPitch: 0, aTwist: 0, aLift: 0, aRoll: 0, aHeadPitch: 0, aHeadYaw: 0, headYaw: 0, headPitch: 0,
      overridden: null, manip: newManipState(), weldT: 0, soundT: 0,
    };
    rig.spine.rotation.order = 'YXZ';
    states.set(rig, s);
  }
  return s;
}

const smooth01 = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function sideOf(slot: SlotId | undefined): 1 | -1 {
  return slot === 'armR' ? -1 : 1;
}

export function applyBodyPose(rig: RobotRig, i: BodyPoseInput): { lift: number } {
  const st = stateOf(rig);
  const dt = Math.max(i.dt, 0);
  const a = rig.action;
  const kind = a.kind;
  const biped = rig.legsKind === 'biped';
  const p = clamp(a.progress, 0, 1);

  // ---------------------------------------------------------------- locomotion lean
  // legs-local velocity -> upper (aim) frame
  const dYaw = rig.legs.rotation.y - rig.upper.rotation.y;
  const c = Math.cos(dYaw), s = Math.sin(dYaw);
  const lx = rig.localVel.x, lz = rig.localVel.z;
  const ux = lx * c + lz * s, uz = -lx * s + lz * c;
  if (dt > 0) {
    const nvx = damp(st.vx, ux, 10, dt), nvz = damp(st.vz, uz, 10, dt);
    st.ax = damp(st.ax, (nvx - st.vx) / dt, 6, dt);
    st.az = damp(st.az, (nvz - st.vz) / dt, 6, dt);
    st.vx = nvx; st.vz = nvz;
  }
  const B = BODY_POSE;
  const leanT = clamp(st.vz * B.leanPerSpeed + st.az * B.leanPerAccel, -B.leanMax * 0.6, B.leanMax);
  const rollT = clamp(st.vx * B.rollPerSpeed + st.ax * B.rollPerAccel, -B.rollMax, B.rollMax);
  st.lean = damp(st.lean, leanT, 8, dt);
  st.roll = damp(st.roll, rollT, 8, dt);

  // chassis tilt (legs frame) -> upper frame
  const lp = rig.legsOut.pitch ?? 0, lr = rig.legsOut.roll ?? 0;
  const chPitch = lp * c - lr * s;
  const chRoll = lp * s + lr * c;

  // ---------------------------------------------------------------- arms -> torso
  const overrideSlot: ArmSlot | null =
    (kind === 'graftArm' || kind === 'grab') && (a.slot === 'armL' || a.slot === 'armR') ? a.slot : null;
  let twistT = 0, pitchT = 0, liftT = 0;
  for (const slot of ARM_SLOTS) {
    if (slot === overrideSlot || rig.limp) continue;
    const d = rig.drives[slot];
    const side = d.side;
    const ang = d.angle;
    switch (d.style) {
      case 'jab': {
        const w = clamp((ang - REST_ANGLE.jab) / 0.85, 0, 1);
        const k = clamp((REST_ANGLE.jab - ang) / 1.25, 0, 1);
        twistT += -side * B.jabTwist * k + side * 0.08 * w;
        pitchT += 0.05 * k;
        break;
      }
      case 'slam': {
        let f: number;
        if (ang >= -0.6) f = clamp((REST_ANGLE.slam - ang) / 0.25, 0, 1);
        else f = Math.max(-1, 1 - (-0.6 - ang) / 0.9);
        twistT += -side * B.hammerTwist * f;
        pitchT += f > 0 ? 0.3 * f : 0.1 * f;
        liftT -= 0.07 * Math.max(0, f);
        break;
      }
      case 'shoot':
      case 'beam': {
        const k = clamp((ang - REST_ANGLE.shoot) / 0.3, 0, 1);
        const id = rig.sockets[slot].partId;
        const heavy = id && PARTS[id]?.weapon?.kind === 'blaster' ? 3 : 1;
        pitchT -= 0.025 * k * heavy;
        twistT += side * 0.02 * k * heavy;
        break;
      }
      case 'guard': {
        const r = guardRaise(ang, REST_ANGLE.guard, GUARD_RAISED_ANGLE);
        twistT += -side * 0.08 * r;
        pitchT += 0.04 * r;
        break;
      }
    }
  }
  st.twist = damp(st.twist, clamp(twistT, -B.twistMax, B.twistMax), 16, dt);
  st.armPitch = damp(st.armPitch, pitchT, 16, dt);
  st.armLift = damp(st.armLift, liftT, 14, dt);

  // ---------------------------------------------------------------- interaction targets
  let tPitch = 0, tTwist = 0, tLift = 0, tRoll = 0, tHeadPitch = 0, tHeadYaw = 0;
  const lookTwist = a.lookYaw != null ? clamp(angleDiff(rig.upper.rotation.y, a.lookYaw), -0.7, 0.7) : 0;
  const aSide = sideOf(a.slot);
  switch (kind) {
    case 'salvage':
      tPitch = biped ? 0.38 : 0.55; tTwist = lookTwist; tHeadPitch = 0.4; tLift = biped ? 0 : -0.15;
      break;
    case 'graftArm':
      tPitch = 0.08; tTwist = aSide * 0.12; tHeadYaw = aSide * 0.75; tHeadPitch = 0.3; tLift = biped ? 0 : -0.06;
      break;
    case 'graftLegs':
      tPitch = 0.2; tHeadPitch = 0.55; tLift = biped ? 0 : -0.1;
      break;
    case 'graftExtra':
      tPitch = 0.22; tHeadPitch = 0.15; tLift = biped ? 0 : -0.06;
      break;
    case 'grab': {
      const reach = Math.sin(Math.PI * smooth01(0, 0.9, p));
      tPitch = 0.5 * reach; tTwist = aSide * 0.15 * reach; tHeadPitch = 0.35 * reach; tLift = biped ? 0 : -0.12 * reach;
      break;
    }
    case 'detach':
      tPitch = 0.38; tTwist = lookTwist; tHeadPitch = 0.4; tLift = biped ? 0 : -0.1;
      break;
    case 'repair':
      tPitch = 0.12; tHeadPitch = 0.55; tHeadYaw = 0.2;
      break;
    case 'dormant':
      tPitch = 0.45; tHeadPitch = 0.55; tRoll = 0.08; tLift = biped ? 0 : -0.08;
      break;
    default:
      break;
  }
  // generic crouch request (NPC salvage / graft / dormant without an action)
  const cr = kind === 'none' ? rig.crouch : 0;
  tPitch += cr * 0.32; tHeadPitch += cr * 0.3; if (!biped) tLift -= cr * 0.15;

  const ar = kind === 'none' ? 6 : 9;
  st.aPitch = damp(st.aPitch, tPitch, ar, dt);
  st.aTwist = damp(st.aTwist, tTwist, ar, dt);
  st.aLift = damp(st.aLift, tLift, ar, dt);
  st.aRoll = damp(st.aRoll, tRoll, ar, dt);
  st.aHeadPitch = damp(st.aHeadPitch, tHeadPitch, ar, dt);
  st.aHeadYaw = damp(st.aHeadYaw, tHeadYaw, ar, dt);

  // ---------------------------------------------------------------- compose spine
  const moving = Math.min(1, Math.hypot(st.vx, st.vz) / 2);
  const breath = Math.sin(rig.time * 1.9) * B.breath * (1 - 0.7 * moving) * (rig.limp ? 0 : 1);
  const spineX = st.lean + st.armPitch + st.aPitch + chPitch + breath;
  const spineY = st.twist + st.aTwist;
  const spineZ = -(st.roll + chRoll + st.aRoll);
  rig.spine.rotation.set(spineX, spineY, spineZ);
  rig.spine.position.y = breath * 0.6;

  // head: keep looking along the aim (counter the twist), lead quick aim turns
  const aimLead = clamp(angleDiff(rig.upper.rotation.y, i.aimYaw) * B.headLead, -0.5, 0.5);
  const hyT = -spineY * 0.75 + aimLead + st.aHeadYaw;
  const hpT = -spineX * 0.45 + st.aHeadPitch + (rig.limp ? 0.4 : 0);
  st.headYaw = damp(st.headYaw, hyT, 12, dt);
  st.headPitch = damp(st.headPitch, hpT, 10, dt);
  rig.head.rotation.set(st.headPitch, st.headYaw, 0);

  // ranged arms keep their barrels along the aim despite the torso pose
  for (const slot of ARM_SLOTS) {
    if (slot === overrideSlot || rig.limp) continue;
    const d = rig.drives[slot];
    if (d.style !== 'shoot' && d.style !== 'beam') continue;
    const pv = rig.sockets[slot].pivot;
    pv.rotation.x = rig.poses[slot].shoulderPitch - spineX;
    pv.rotation.y = rig.poses[slot].shoulderYaw - spineY;
  }

  // ---------------------------------------------------------------- arm overrides
  if (st.overridden && st.overridden !== overrideSlot) {
    const slot = st.overridden;
    st.overridden = null;
    rig.setArmAngle(slot, rig.drives[slot].angle); // back to the gameplay pose
  }
  if (overrideSlot) {
    st.overridden = overrideSlot;
    if (kind === 'graftArm') poseGraftArm(rig, overrideSlot, p);
    else poseGrab(rig, overrideSlot, p);
  }

  // ---------------------------------------------------------------- graft preview
  if (rig.graft) animateGraft(rig, p);

  // ---------------------------------------------------------------- manipulator + weld fx
  const man = rig.manipulator;
  if (man) {
    let want = 0;
    switch (kind) {
      case 'graftArm': {
        const sk = rig.sockets[aSide > 0 ? 'armL' : 'armR'].socket.position;
        const slide = p < 0.3 ? smooth01(0.05, 0.3, p) * 0.5 : 0;
        if (p < 0.3) _v.set(sk.x + aSide * 0.05, sk.y - 0.2 - slide, 0.12);
        else _v.set(sk.x - aSide * 0.02, sk.y + 0.05, 0.16);
        want = 1;
        break;
      }
      case 'graftLegs':
        _v.set(Math.sin(rig.time * 1.3) > 0 ? 0.3 : -0.3, -0.18, 0.12);
        want = 1;
        break;
      case 'graftExtra':
        _v.set(0, 0.5, -0.5);
        want = 1;
        break;
      case 'repair':
        _v.set(0.22, 0.6, 0.42);
        want = 1;
        break;
      case 'detach':
        _v.set(0.1, -0.25, 1.05);
        want = 1;
        break;
      default:
        break;
    }
    if (want) {
      rig.root.updateMatrixWorld(true);
      rig.spine.localToWorld(_v); // spine-local target -> world
    }
    solveManipulator(man, st.manip, want ? _v : null, dt, rig.root);
    if (!want && st.manip.w <= 0.001) resetManipulator(man, st.manip);

    // weld sparks at the manipulator tip while it works
    const welding =
      (kind === 'graftArm' && p > 0.45) || (kind === 'graftLegs' && p > 0.35) || (kind === 'graftExtra' && p > 0.4) ||
      kind === 'repair' || (kind === 'detach' && p > 0.2);
    // weld at the tool tip when it reaches the work point, else at the work point itself
    if (want) {
      man.tip.getWorldPosition(_w);
      if (_w.distanceTo(_v) > 0.25) _w.copy(_v);
    }
    weld(rig, st, _w, welding && want === 1 && st.manip.w > 0.6, dt);
  } else if (rig.graft) {
    // no manipulator: weld at the socket itself
    const welding = (kind === 'graftArm' && p > 0.45) || (kind === 'graftLegs' && p > 0.35) || (kind === 'graftExtra' && p > 0.4);
    rig.graft.holder.parent?.getWorldPosition(_w);
    weld(rig, st, _w, welding, dt);
  }

  return { lift: st.aLift + st.armLift };
}

/** Rate-limited weld sparks + occasional sound at `at` (world position). */
function weld(rig: RobotRig, st: BodyState, at: THREE.Vector3, on: boolean, dt: number) {
  st.weldT -= dt;
  st.soundT -= dt;
  const fx = rig.fx;
  if (!on || !fx || fx.detail <= 0.05) return;
  if (st.weldT <= 0) {
    st.weldT = 0.06 / Math.max(0.2, fx.detail) * (0.7 + Math.random() * 0.6);
    fx.sparks(at.clone(), fx.detail > 0.5 ? 3 : 1, Math.random() < 0.3 ? 0xffffff : 0xffc860, 2.5);
    if (fx.detail > 0.6 && Math.random() < 0.15) fx.flash(at.clone(), 0xfff0c0, 0.25, 0.05);
  }
  if (st.soundT <= 0 && fx.detail > 0.3) {
    st.soundT = 0.45 + Math.random() * 0.35;
    fx.sound('weld', 0.35 * fx.detail);
  }
}

/** The arm being grafted: socket opens up (service pose); the old part slides off and hides by 30 %. */
function poseGraftArm(rig: RobotRig, slot: ArmSlot, p: number) {
  const side = slot === 'armL' ? 1 : -1;
  const sk = rig.sockets[slot];
  const open = smooth01(0, 0.12, p);
  sk.pivot.rotation.set(lerp(0, -0.35, open), 0, side * (0.1 + 0.4 * open));
  const arm = sk.model?.arm;
  if (arm) {
    arm.elbow.rotation.x = -0.15;
    arm.wrist.rotation.set(0, 0, 0);
  }
  if (rig.graft) {
    // old part: slides down / outward off the joint, then disappears (the rig restores it on graft end)
    const e = smooth01(0.04, 0.3, p);
    const o = sk.partId ? PARTS[sk.partId]?.visual.mountOffset : undefined;
    sk.mount.position.set((o?.[0] ?? 0) + side * 0.08 * e, (o?.[1] ?? 0) - 0.75 * e, (o?.[2] ?? 0) + 0.12 * e);
    sk.mount.visible = p < 0.3;
  }
}

/** Grabbing a held item: the arm reaches down to the ground, then lifts it up. */
function poseGrab(rig: RobotRig, slot: ArmSlot, p: number) {
  const side = slot === 'armL' ? 1 : -1;
  const down = smooth01(0, 0.45, p) * (1 - smooth01(0.6, 1, p));
  const sk = rig.sockets[slot];
  sk.pivot.rotation.set(lerp(-0.2, -0.55, down), -side * 0.1 * down, side * (0.1 + 0.12 * down));
  const arm = sk.model?.arm;
  if (arm) {
    arm.elbow.rotation.x = lerp(-0.7, -0.15, down);
    arm.wrist.rotation.set(lerp(-0.1, -0.5, down), 0, 0);
  }
}

/** The new part assembling: rises from below-front, seats into the socket by ~90 %, locks at 100 %. */
function animateGraft(rig: RobotRig, p: number) {
  const g = rig.graft!;
  const h = g.holder;
  const k = smooth01(0.25, 0.9, p);
  const settle = p > 0.9 ? Math.sin((p - 0.9) * 60) * 0.012 * (1 - smooth01(0.9, 1, p)) : 0;
  if (g.slot === 'legs') {
    h.position.set(0, lerp(-0.85, 0, k) + settle, lerp(0.15, 0, k));
    h.rotation.set(lerp(0.12, 0, k), 0, 0);
    h.visible = p > 0.18;
    // old legs sink a little and vanish while the new ones come up
    const sk = rig.sockets.legs;
    const e = smooth01(0.1, 0.45, p);
    const o = sk.partId ? PARTS[sk.partId]?.visual.mountOffset : undefined;
    sk.mount.position.set(o?.[0] ?? 0, (o?.[1] ?? 0) - 0.3 * e, o?.[2] ?? 0);
    sk.mount.visible = p < 0.45;
    return;
  }
  if (g.slot === 'extra') {
    h.position.set(0, lerp(0.15, 0, k) + settle, lerp(-0.8, 0, k));
    h.rotation.set(lerp(-0.5, 0, k), 0, 0);
    h.visible = p > 0.15;
    const sk = rig.sockets.extra;
    const e = smooth01(0.04, 0.3, p);
    const o = sk.partId ? PARTS[sk.partId]?.visual.mountOffset : undefined;
    sk.mount.position.set(o?.[0] ?? 0, (o?.[1] ?? 0) - 0.2 * e, (o?.[2] ?? 0) - 0.5 * e);
    sk.mount.visible = p < 0.3;
    return;
  }
  // arm
  const side = g.slot === 'armR' ? -1 : 1;
  const style = PARTS[g.partId]?.weapon?.style ?? 'jab';
  restPose(style, side, REST_ANGLE[style], _pose);
  h.rotation.order = 'YXZ';
  h.position.set(lerp(side * 0.3, 0, k), lerp(-1.05, 0, k) + settle, lerp(0.65, 0, k));
  h.rotation.set(
    lerp(-1.1, _pose.shoulderPitch, k),
    lerp(0, _pose.shoulderYaw, k),
    lerp(side * 0.5, side * 0.1 + _pose.shoulderRoll, k),
  );
  h.visible = p > 0.2;
  const arm = g.model.arm;
  if (arm) {
    arm.elbow.rotation.x = lerp(-1.6, _pose.elbow, smooth01(0.55, 0.95, p));
    arm.wrist.rotation.set(lerp(-0.6, _pose.wrist, smooth01(0.55, 0.95, p)), lerp(0, _pose.wristTwist, smooth01(0.6, 1, p)), 0);
  }
}

// ------------------------------------------------------------------ legs heading policy
/** Max waist twist (rad) a biped tolerates between legs and aim (~66°). */
export const MAX_WAIST_TWIST = 1.15;
/** Hysteresis (rad) before switching between forward walking and backpedalling. */
const MODE_MARGIN = 0.35;
/** Idle: legs only re-align once the twist exceeds this (rad). */
const IDLE_TWIST = 0.55;

/**
 * Legs heading policy. Bipeds keep the waist twist within MAX_WAIST_TWIST: forward walk when
 * moving roughly toward the aim, backpedal when moving roughly away from it (with hysteresis),
 * crab / strafe in between (legs clamp toward the aim, the gait reads the sideways velocity).
 * Standing still, the legs only turn once the twist exceeds IDLE_TWIST (step-turn).
 * Vehicles always face their movement heading.
 * @param prev current legs yaw (for hysteresis)
 */
export function resolveLegsYaw(kind: LegsKind, moveYaw: number, aimYaw: number, speed: number, prev: number): number {
  if (kind !== 'biped') return moveYaw;
  if (speed < 0.35) {
    const d = angleDiff(aimYaw, prev);
    return d > IDLE_TWIST ? aimYaw + IDLE_TWIST : d < -IDLE_TWIST ? aimYaw - IDLE_TWIST : prev;
  }
  const back = moveYaw + Math.PI;
  const twF = Math.abs(angleDiff(aimYaw, moveYaw));
  const twB = Math.PI - twF;
  const wasBack = Math.abs(angleDiff(prev, back)) < Math.abs(angleDiff(prev, moveYaw));
  const useBack = wasBack ? twB < twF + MODE_MARGIN : twB + MODE_MARGIN < twF;
  const tw = angleDiff(aimYaw, useBack ? back : moveYaw);
  return aimYaw + clamp(tw, -MAX_WAIST_TWIST, MAX_WAIST_TWIST);
}
