import * as THREE from 'three';
import { PARTS } from '../../config/parts';
import { easeOut, lerp, yawOf } from '../../core/utils';
import { NO_ACTION, type RigAction } from '../contract';
import { GUARD_RAISED_ANGLE, REST_ANGLE, armAngle, type RigMotion, type RobotRig } from '../rig';

/**
 * Review / debug animation clips (Agent A owns this file; Agent D's debug panel and the art
 * review page list and play them). A clip drives a rig ONLY through its public API
 * (setPart / setHeld / setArmAngle / action / setDamage / armor.forceStage / update), exactly like
 * gameplay does, so what the review page shows is what the game shows.
 *
 * step() is called every frame with the clip time t (s, wraps when loop) and must call
 * rig.update(dt, ...) itself. Locomotion clips move root.position around the position the rig had
 * at setup (small circles, so the robot stays in frame and the gait sees real velocity);
 * reset() puts it back. setup() installs the parts the clip needs; reset() clears action /
 * forced stage / held plate / damage.
 */
export interface AnimClip {
  id: string;
  /** Korean label for buttons. */
  label: string;
  duration: number;
  loop: boolean;
  setup?(rig: RobotRig): void;
  step(rig: RobotRig, t: number, dt: number): void;
  reset?(rig: RobotRig): void;
}

type ArmSlot = 'armL' | 'armR';
const HIT_DIR = new THREE.Vector3();

interface ClipState {
  base: THREE.Vector3;
  lastT: number;
  heldSet: boolean;
  aux: number;
}
const states = new WeakMap<RobotRig, ClipState>();
function cs(rig: RobotRig): ClipState {
  let s = states.get(rig);
  if (!s) {
    s = { base: rig.root.position.clone(), lastT: -1, heldSet: false, aux: 0 };
    states.set(rig, s);
  }
  return s;
}
/** True once per loop restart (t wrapped or first frame). */
function wrapped(rig: RobotRig, t: number): boolean {
  const s = cs(rig);
  const w = t < s.lastT || s.lastT < 0;
  s.lastT = t;
  return w;
}

const act = (kind: RigAction['kind'], progress: number, extra: Partial<RigAction> = {}): RigAction => ({ kind, progress, ...extra });

function restArm(rig: RobotRig, slot: ArmSlot) {
  rig.setArmAngle(slot, REST_ANGLE[rig.drives[slot].style]);
}
function restArms(rig: RobotRig, except?: ArmSlot) {
  if (except !== 'armL') restArm(rig, 'armL');
  if (except !== 'armR') restArm(rig, 'armR');
}

function maxSpeedOf(rig: RobotRig): number {
  const id = rig.sockets.legs.partId ?? 'legs_biped';
  return PARTS[id]?.legs?.maxSpeed ?? 6;
}

const STILL: RigMotion = { speed: 0, speed01: 0, moveYaw: 0, aimYaw: 0 };
function still(rig: RobotRig, dt: number, aimYaw = 0) {
  const s = cs(rig);
  rig.root.position.copy(s.base);
  STILL.aimYaw = aimYaw;
  STILL.moveYaw = aimYaw;
  rig.update(dt, STILL);
}

const MOVE: RigMotion = { speed: 0, speed01: 0, moveYaw: 0, aimYaw: 0, ability: false };
/**
 * Moves the root along a circle (radius r, speed v) starting at the base position.
 * @param aim 'path' = aim along the movement, number = fixed world aim yaw
 */
function circle(rig: RobotRig, t: number, dt: number, r: number, v: number, aim: 'path' | number, ability = false) {
  const s = cs(rig);
  const th = (t * v) / r;
  rig.root.position.set(s.base.x + r * Math.sin(th), s.base.y, s.base.z - r * (1 - Math.cos(th)));
  const moveYaw = yawOf(Math.cos(th), -Math.sin(th));
  MOVE.speed = v;
  MOVE.speed01 = v / maxSpeedOf(rig);
  MOVE.moveYaw = moveYaw;
  MOVE.aimYaw = aim === 'path' ? moveYaw : aim;
  MOVE.ability = ability;
  rig.update(dt, MOVE);
}

/** Melee loop: windup then strike, using the weapon's real windup time. */
function meleeAngle(partId: string, t: number) {
  const w = PARTS[partId].weapon!;
  const wind = Math.max(0.01, w.windup);
  return t < wind ? armAngle(w.style, t / wind, 9) : armAngle(w.style, null, t - wind);
}

/** Guard raise curve: up quickly, hold, lower (RAISE_TIME 0.12 like shield.ts). */
function guardAngle(t: number, hold0 = 0.4, hold1 = 1.6) {
  let raise = 0;
  if (t >= hold0 && t < hold1) raise = Math.min(1, (t - hold0) / 0.12);
  else if (t >= hold1) raise = Math.max(0, 1 - (t - hold1) / 0.12);
  return lerp(REST_ANGLE.guard, GUARD_RAISED_ANGLE, easeOut(raise));
}

function baseReset(rig: RobotRig) {
  const s = cs(rig);
  rig.action = NO_ACTION;
  rig.armor.forceStage(null);
  rig.setDamage(1);
  if (s.heldSet) {
    rig.setHeld('armL', null);
    s.heldSet = false;
  }
  rig.root.position.copy(s.base);
  s.lastT = -1;
}

function setup(parts: Partial<Record<'armL' | 'armR' | 'legs', string | null>>) {
  return (rig: RobotRig) => {
    states.delete(rig);
    cs(rig);
    for (const k of Object.keys(parts) as ('armL' | 'armR' | 'legs')[]) {
      const id = parts[k];
      if (id !== undefined && rig.sockets[k].partId !== id) rig.setPart(k, id);
    }
  };
}

export const ANIM_CLIPS: AnimClip[] = [
  {
    id: 'idle', label: '대기', duration: 4, loop: true,
    setup: setup({}),
    step(rig, _t, dt) {
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'walk', label: '보행', duration: (2 * Math.PI * 2.2) / 2.4, loop: true,
    setup: setup({ legs: 'legs_biped' }),
    step(rig, t, dt) {
      restArms(rig);
      circle(rig, t, dt, 2.2, 2.4, 'path');
    },
    reset: baseReset,
  },
  {
    id: 'run', label: '고속 이동(달리기)', duration: (2 * Math.PI * 3.2) / 5.6, loop: true,
    setup: setup({}),
    step(rig, t, dt) {
      restArms(rig);
      circle(rig, t, dt, 3.2, 5.6, 'path', t > 1.2 && t < 1.5);
    },
    reset: baseReset,
  },
  {
    id: 'turn', label: '방향 전환', duration: (2 * Math.PI * 1.8) / 2.6, loop: true,
    setup: setup({ legs: 'legs_biped' }),
    step(rig, t, dt) {
      // aim fixed forward while walking a circle: forward -> strafe -> backpedal -> strafe
      restArms(rig);
      circle(rig, t, dt, 1.8, 2.6, 0);
    },
    reset: baseReset,
  },
  {
    id: 'punchL', label: '좌팔 공격', duration: 0.8, loop: true,
    setup: setup({ armL: 'basic_arm' }),
    step(rig, t, dt) {
      rig.setArmAngle('armL', meleeAngle('basic_arm', t), Math.max(0, t - 0.07));
      restArm(rig, 'armR');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'punchR', label: '우팔 공격', duration: 0.8, loop: true,
    setup: setup({ armR: 'basic_arm' }),
    step(rig, t, dt) {
      rig.setArmAngle('armR', meleeAngle('basic_arm', t), Math.max(0, t - 0.07));
      restArm(rig, 'armL');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'hammer', label: '해머 공격', duration: 1.9, loop: true,
    setup: setup({ armR: 'hammer_arm' }),
    step(rig, t, dt) {
      const tt = Math.max(0, t - 0.25);
      rig.setArmAngle('armR', t < 0.25 ? REST_ANGLE.slam : meleeAngle('hammer_arm', tt), Math.max(0, tt - 0.35));
      restArm(rig, 'armL');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'gun', label: '총기 조준·반동(연사)', duration: 2.4, loop: true,
    setup: setup({ armL: 'gun_arm' }),
    step(rig, t, dt) {
      const cd = PARTS.gun_arm.weapon!.cooldown;
      const firing = t > 0.4 && t < 2.0;
      const since = firing ? (t - 0.4) % cd : 9;
      rig.setArmAngle('armL', armAngle('shoot', null, since), since);
      restArm(rig, 'armR');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'cannon', label: '기관포 발사', duration: 2.6, loop: true,
    setup: setup({ armR: 'blaster_arm' }),
    step(rig, t, dt) {
      const w = PARTS.blaster_arm.weapon!;
      const period = w.cooldown;
      const tt = t % period;
      const wind = Math.max(0.01, w.windup);
      const ang = tt < wind ? armAngle('shoot', tt / wind, 9) : armAngle('shoot', null, tt - wind);
      rig.setArmAngle('armR', ang, tt < wind ? 9 : tt - wind);
      restArm(rig, 'armL');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'shield', label: '방패 방어', duration: 2.2, loop: true,
    setup: setup({ armL: 'shield_arm' }),
    step(rig, t, dt) {
      rig.setArmAngle('armL', guardAngle(t));
      restArm(rig, 'armR');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'plate', label: '철판 방어', duration: 2.2, loop: true,
    setup(rig) {
      setup({ armL: 'basic_arm' })(rig);
      rig.setHeld('armL', 'scrap_plate');
      cs(rig).heldSet = true;
    },
    step(rig, t, dt) {
      rig.setArmAngle('armL', guardAngle(t));
      restArm(rig, 'armR');
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'salvage', label: '잔해 조사(무릎 꿇기)', duration: 3.2, loop: true,
    setup: setup({ legs: 'legs_biped' }),
    step(rig, t, dt) {
      rig.action = t < 2.2 ? act('salvage', Math.min(1, t / 2), { lookYaw: 0.4 }) : NO_ACTION;
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'graftArm', label: '팔 파츠 이식', duration: 4.6, loop: true,
    setup: setup({ armL: 'basic_arm', armR: 'basic_arm' }),
    step(rig, t, dt) {
      const T = PARTS.hammer_arm.installTime || 3;
      if (wrapped(rig, t)) rig.setPart('armR', 'basic_arm');
      if (t < T) {
        rig.action = act('graftArm', t / T, { slot: 'armR', newPartId: 'hammer_arm' });
        rig.setArmAngle('armR', -0.1); // the busy arm (gameplay twitch value; the pose overrides it)
      } else {
        if (rig.sockets.armR.partId !== 'hammer_arm') { rig.action = NO_ACTION; rig.setPart('armR', 'hammer_arm'); }
        rig.action = NO_ACTION;
        restArm(rig, 'armR');
      }
      // the other arm stays free: keeps jabbing during the install
      rig.setArmAngle('armL', meleeAngle('basic_arm', t % 0.9), Math.max(0, (t % 0.9) - 0.07));
      still(rig, dt);
    },
    reset(rig) {
      baseReset(rig);
    },
  },
  {
    id: 'graftLegs', label: '하체 이식', duration: 5.2, loop: true,
    setup: setup({ legs: 'legs_biped' }),
    step(rig, t, dt) {
      const T = PARTS.legs_tracked.installTime || 4;
      if (wrapped(rig, t)) rig.setPart('legs', 'legs_biped');
      if (t < T) rig.action = act('graftLegs', t / T, { slot: 'legs', newPartId: 'legs_tracked' });
      else {
        rig.action = NO_ACTION;
        if (rig.sockets.legs.partId !== 'legs_tracked') rig.setPart('legs', 'legs_tracked');
      }
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'eject', label: '파츠 이젝션', duration: 2.6, loop: true,
    setup: setup({ armR: 'hammer_arm' }),
    step(rig, t, dt) {
      if (wrapped(rig, t)) rig.setPart('armR', 'hammer_arm');
      if (t < 0.8) rig.action = act('detach', t / 0.8, { slot: 'armR', lookYaw: 0 });
      else {
        rig.action = NO_ACTION;
        if (rig.sockets.armR.partId === 'hammer_arm') rig.setPart('armR', null);
      }
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'armorLoss', label: '장갑 탈락(내구도 100%→5%)', duration: 4.5, loop: true,
    setup: setup({}),
    step(rig, t, dt) {
      const hp = lerp(1, 0.05, Math.min(1, t / 3.6));
      const s = cs(rig);
      s.aux += dt;
      rig.setDamage(hp, HIT_DIR.set(Math.sin(s.aux * 2.3), 0, -1).normalize());
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'repair', label: '수리(장갑 복원)', duration: 4.2, loop: true,
    setup(rig) {
      setup({})(rig);
      rig.setDamage(0.05);
    },
    step(rig, t, dt) {
      if (wrapped(rig, t)) rig.setDamage(0.05);
      const T = 3.4;
      if (t < T) {
        rig.action = act('repair', t / T);
        rig.setDamage(lerp(0.05, 1, Math.min(1, t / T)));
      } else rig.action = NO_ACTION;
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
];
