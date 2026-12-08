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
 * at setup (small circles, so the gait sees real velocity; the review page cancels the offset so
 * the robot walks in place); reset() puts it back. reset() clears action / forced stage / held
 * plate / damage.
 *
 * Phase 6.1 (review fixes): clips keep the CURRENT loadout wherever they can. Locomotion clips keep
 * the chassis; attack clips use whatever is on the arm (or, when a clip is about one specific weapon,
 * the arm that already carries it, installing it on one arm only if neither has it); graft / eject
 * clips start from the current part. Armour clips clear any forced stage (they drive real hp) and
 * do not loop, so the end state (stripped / restored) stays on screen.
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
  /** Arm that holds the clip's plate (cleared on reset). */
  heldSlot: ArmSlot | null;
  aux: number;
  /** Arm the clip animates (weapon clips) / grafts / ejects. */
  slot: ArmSlot;
  /** Part that was in the slot when the clip started (graft / eject restart from it). */
  from: string | null;
  /** Part being installed (graft clips). */
  to: string;
}
const states = new WeakMap<RobotRig, ClipState>();
function cs(rig: RobotRig): ClipState {
  let s = states.get(rig);
  if (!s) {
    s = { base: rig.root.position.clone(), lastT: -1, heldSlot: null, aux: 0, slot: 'armR', from: null, to: '' };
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
const other = (slot: ArmSlot): ArmSlot => (slot === 'armL' ? 'armR' : 'armL');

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
  const w = PARTS[partId]?.weapon ?? PARTS.basic_arm.weapon!;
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

/** Length of the generic attack loop (every style period divides it). */
const ATTACK_LOOP = 2.4;

/**
 * Animates whatever the arm carries with its real attack style and timings (held plate -> guard).
 * jab: 3 strikes per loop, slam: one big swing, shoot: a burst at the weapon's fire rate,
 * beam: aim and fire, guard: raise / hold / lower.
 */
function attackArm(rig: RobotRig, slot: ArmSlot, t: number) {
  const style = rig.drives[slot].style;
  const id = rig.sockets[slot].partId ?? 'stub';
  const w = PARTS[id]?.weapon;
  const wind = Math.max(0, w?.windup ?? 0.07);
  switch (style) {
    case 'jab': {
      const tt = t % 0.8;
      rig.setArmAngle(slot, meleeAngle(w?.style === 'jab' ? id : 'basic_arm', tt), Math.max(0, tt - wind));
      break;
    }
    case 'slam': {
      const tt = t % ATTACK_LOOP;
      const u = Math.max(0, tt - 0.25);
      rig.setArmAngle(slot, tt < 0.25 ? REST_ANGLE.slam : meleeAngle(id, u), Math.max(0, u - wind));
      break;
    }
    case 'shoot': {
      const tt = t % ATTACK_LOOP;
      const period = Math.max(0.075, w?.cooldown ?? 0.3);
      if (tt < 0.4 || tt > 2.0) {
        rig.setArmAngle(slot, REST_ANGLE.shoot, 9);
        break;
      }
      const ph = (tt - 0.4) % period;
      if (wind > 0.01 && ph < wind) rig.setArmAngle(slot, armAngle('shoot', ph / wind, 9), 9);
      else rig.setArmAngle(slot, armAngle('shoot', null, ph - wind), ph - wind);
      break;
    }
    case 'beam': {
      const tt = t % ATTACK_LOOP;
      rig.setArmAngle(slot, REST_ANGLE.beam, tt > 0.3 && tt < 2.0 ? 0 : 9);
      break;
    }
    case 'guard':
      rig.setArmAngle(slot, guardAngle(t % ATTACK_LOOP, 0.4, 1.8));
      break;
  }
}

/** Arm that already carries `partId`; otherwise installs it on `prefer` (the other arm is untouched). */
function armWith(rig: RobotRig, partId: string, prefer: ArmSlot): ArmSlot {
  if (rig.sockets[prefer].partId === partId) return prefer;
  if (rig.sockets[other(prefer)].partId === partId) return other(prefer);
  rig.setPart(prefer, partId);
  return prefer;
}

function baseReset(rig: RobotRig) {
  const s = cs(rig);
  rig.action = NO_ACTION;
  rig.armor.forceStage(null);
  rig.setDamage(1);
  if (s.heldSlot) {
    rig.setHeld(s.heldSlot, null);
    s.heldSlot = null;
  }
  rig.root.position.copy(s.base);
  s.lastT = -1;
}

/** Fresh clip state; the loadout is kept as it is. */
function setup(rig: RobotRig) {
  states.delete(rig);
  cs(rig);
}

/** Setup for a clip about one specific weapon: use the arm that has it, else install it on `prefer`. */
function weaponSetup(partId: string, prefer: ArmSlot) {
  return (rig: RobotRig) => {
    setup(rig);
    cs(rig).slot = armWith(rig, partId, prefer);
  };
}

/** One-weapon clip step: the weapon arm attacks, the other arm rests. */
function weaponStep(rig: RobotRig, t: number, dt: number) {
  const slot = cs(rig).slot;
  attackArm(rig, slot, t);
  restArm(rig, other(slot));
  still(rig, dt);
}

/** Attack clip with the arm's CURRENT weapon (whatever the loadout has). */
function armAttackClip(id: string, label: string, slot: ArmSlot): AnimClip {
  return {
    id, label, duration: ATTACK_LOOP, loop: true,
    setup(rig) {
      setup(rig);
      cs(rig).slot = slot;
    },
    step: weaponStep,
    reset: baseReset,
  };
}

/** Armour clips drive real hp: a forced stage (review page / debug panel) would hide the result. */
function damageSetup(hp: number) {
  return (rig: RobotRig) => {
    setup(rig);
    rig.armor.forceStage(null);
    rig.setDamage(hp);
  };
}

export const ANIM_CLIPS: AnimClip[] = [
  {
    id: 'idle', label: '대기', duration: 4, loop: true,
    setup,
    step(rig, _t, dt) {
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'walk', label: '보행', duration: (2 * Math.PI * 2.2) / 2.4, loop: true,
    setup,
    step(rig, t, dt) {
      restArms(rig);
      circle(rig, t, dt, 2.2, 2.4, 'path');
    },
    reset: baseReset,
  },
  {
    id: 'run', label: '고속 이동(달리기)', duration: (2 * Math.PI * 3.2) / 5.6, loop: true,
    setup,
    step(rig, t, dt) {
      restArms(rig);
      circle(rig, t, dt, 3.2, 5.6, 'path', t > 1.2 && t < 1.5);
    },
    reset: baseReset,
  },
  {
    id: 'turn', label: '방향 전환', duration: (2 * Math.PI * 1.8) / 2.6, loop: true,
    setup,
    step(rig, t, dt) {
      // aim fixed forward while walking a circle: forward -> strafe -> backpedal -> strafe
      restArms(rig);
      circle(rig, t, dt, 1.8, 2.6, 0);
    },
    reset: baseReset,
  },
  armAttackClip('punchL', '좌팔 공격(장착 무기)', 'armL'),
  armAttackClip('punchR', '우팔 공격(장착 무기)', 'armR'),
  { id: 'hammer', label: '해머 공격', duration: ATTACK_LOOP, loop: true, setup: weaponSetup('hammer_arm', 'armR'), step: weaponStep, reset: baseReset },
  { id: 'gun', label: '총기 조준·반동(연사)', duration: ATTACK_LOOP, loop: true, setup: weaponSetup('gun_arm', 'armL'), step: weaponStep, reset: baseReset },
  { id: 'cannon', label: '기관포 발사', duration: ATTACK_LOOP, loop: true, setup: weaponSetup('blaster_arm', 'armR'), step: weaponStep, reset: baseReset },
  { id: 'shield', label: '방패 방어', duration: ATTACK_LOOP, loop: true, setup: weaponSetup('shield_arm', 'armL'), step: weaponStep, reset: baseReset },
  {
    id: 'plate', label: '철판 방어', duration: 2.2, loop: true,
    setup(rig) {
      setup(rig);
      // a plain arm grips the plate: keep a weapon arm if the other one is free (basic / stub)
      const free = (s: ArmSlot) => { const id = rig.sockets[s].partId; return !id || id === 'stub' || id === 'basic_arm'; };
      const slot: ArmSlot = free('armL') || !free('armR') ? 'armL' : 'armR';
      if (rig.sockets[slot].partId !== 'basic_arm') rig.setPart(slot, 'basic_arm');
      rig.setHeld(slot, 'scrap_plate');
      cs(rig).heldSlot = slot;
      cs(rig).slot = slot;
    },
    step(rig, t, dt) {
      const slot = cs(rig).slot;
      rig.setArmAngle(slot, guardAngle(t));
      restArm(rig, other(slot));
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'salvage', label: '잔해 조사(무릎 꿇기)', duration: 3.2, loop: true,
    setup,
    step(rig, t, dt) {
      rig.action = t < 2.2 ? act('salvage', Math.min(1, t / 2), { lookYaw: 0.4 }) : NO_ACTION;
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'graftArm', label: '팔 파츠 이식', duration: 4.6, loop: true,
    setup(rig) {
      setup(rig);
      const s = cs(rig);
      s.slot = 'armR';
      s.from = rig.sockets.armR.partId;
      s.to = s.from === 'hammer_arm' ? 'gun_arm' : 'hammer_arm';
    },
    step(rig, t, dt) {
      const s = cs(rig);
      const T = Math.min(PARTS[s.to].installTime || 3, 3.6);
      if (wrapped(rig, t) && rig.sockets.armR.partId !== s.from) rig.setPart('armR', s.from);
      if (t < T) {
        rig.action = act('graftArm', t / T, { slot: 'armR', newPartId: s.to });
        rig.setArmAngle('armR', -0.1); // the busy arm (gameplay twitch value; the pose overrides it)
      } else {
        rig.action = NO_ACTION;
        if (rig.sockets.armR.partId !== s.to) rig.setPart('armR', s.to);
        restArm(rig, 'armR');
      }
      // the other arm stays free: keeps attacking with its own weapon during the install
      attackArm(rig, 'armL', t);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'graftLegs', label: '하체 이식', duration: 5.2, loop: true,
    setup(rig) {
      setup(rig);
      const s = cs(rig);
      s.from = rig.sockets.legs.partId;
      s.to = (s.from ?? 'legs_biped') === 'legs_tracked' ? 'legs_biped' : 'legs_tracked';
    },
    step(rig, t, dt) {
      const s = cs(rig);
      const T = Math.min(PARTS[s.to].installTime || 4, 4.4);
      if (wrapped(rig, t) && rig.sockets.legs.partId !== s.from) rig.setPart('legs', s.from);
      if (t < T) rig.action = act('graftLegs', t / T, { slot: 'legs', newPartId: s.to });
      else {
        rig.action = NO_ACTION;
        if (rig.sockets.legs.partId !== s.to) rig.setPart('legs', s.to);
      }
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    id: 'eject', label: '파츠 이젝션', duration: 2.6, loop: true,
    setup(rig) {
      setup(rig);
      const s = cs(rig);
      // eject the right arm's part; a bare arm gets a hammer first so there is something to eject
      s.slot = 'armR';
      const cur = rig.sockets.armR.partId;
      s.from = cur && cur !== 'stub' ? cur : 'hammer_arm';
    },
    step(rig, t, dt) {
      const s = cs(rig);
      if (wrapped(rig, t) && rig.sockets.armR.partId !== s.from) rig.setPart('armR', s.from);
      if (t < 0.8) rig.action = act('detach', t / 0.8, { slot: 'armR', lookYaw: 0 });
      else {
        rig.action = NO_ACTION;
        if (rig.sockets.armR.partId === s.from) rig.setPart('armR', null);
      }
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
  {
    // no loop: the stripped end state stays (a loop restart would snap every plate back on)
    id: 'armorLoss', label: '장갑 탈락(내구도 100%→5%)', duration: 4.5, loop: false,
    setup: damageSetup(1),
    step(rig, t, dt) {
      if (wrapped(rig, t)) rig.setDamage(1);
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
    // no loop: the restored end state stays (a loop restart would strip the robot again)
    id: 'repair', label: '수리(장갑 복원)', duration: 4.2, loop: false,
    setup: damageSetup(0.05),
    step(rig, t, dt) {
      if (wrapped(rig, t)) rig.setDamage(0.05);
      const T = 3.4;
      if (t < T) {
        rig.action = act('repair', t / T);
        rig.setDamage(lerp(0.05, 1, Math.min(1, t / T)));
      } else {
        rig.action = NO_ACTION;
        rig.setDamage(1);
      }
      restArms(rig);
      still(rig, dt);
    },
    reset: baseReset,
  },
];
