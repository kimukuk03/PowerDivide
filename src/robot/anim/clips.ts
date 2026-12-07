import { REST_ANGLE, armAngle, type RobotRig } from '../rig';

/**
 * Review / debug animation clips (Agent A owns this file; Agent D's debug panel and the art
 * review page list and play them). A clip drives a rig ONLY through its public API
 * (setPart / setHeld / setArmAngle / action / setDamage / armor.forceStage / update), exactly like
 * gameplay does, so what the review page shows is what the game shows.
 *
 * step() is called every frame with the clip time t (s, wraps when loop) and must call
 * rig.update(dt, ...) itself (it may keep root.position fixed: walking plays "on a treadmill").
 * setup() may install the parts the clip needs (e.g. a hammer for the hammer swing). reset() is
 * called when another clip starts (clear action / forced stage).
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

const idleMotion = (aimYaw = 0) => ({ speed: 0, speed01: 0, moveYaw: aimYaw, aimYaw });

export const ANIM_CLIPS: AnimClip[] = [
  {
    id: 'idle', label: '대기', duration: 2, loop: true,
    step(rig, _t, dt) {
      rig.setArmAngle('armL', REST_ANGLE.jab);
      rig.setArmAngle('armR', REST_ANGLE.jab);
      rig.update(dt, idleMotion());
    },
  },
  {
    id: 'walk', label: '보행', duration: 2, loop: true,
    step(rig, _t, dt) {
      rig.update(dt, { speed: 4, speed01: 0.66, moveYaw: 0, aimYaw: 0 });
    },
  },
  {
    id: 'punchR', label: '우팔 공격', duration: 0.8, loop: true,
    step(rig, t, dt) {
      const wind = 0.07;
      rig.setArmAngle('armR', t < wind ? armAngle('jab', t / wind, 9) : armAngle('jab', null, t - wind), t < wind ? 9 : t - wind);
      rig.update(dt, idleMotion());
    },
  },
];
