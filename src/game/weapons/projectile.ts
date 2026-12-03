import * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import type { WeaponBehavior, WeaponCtx } from './types';

/** Fires a fast bullet from the muzzle toward the aim point (Rivet Gun Arm). */
export const projectile: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    if (ctx.trigger && arm.cooldown <= 0) {
      arm.cooldown = w.cooldown;
      ctx.owner.spend(w.energy);
      fire(ctx);
    }
    return armAngle(w.style, null, arm.sinceStrike);
  },
};

/** Muzzle position + flat direction toward the aim point (falls back to aim yaw when very close). */
export function muzzleAndDir(ctx: WeaponCtx): { from: THREE.Vector3; dir: THREE.Vector3 } {
  const { game: g, owner, slot, w } = ctx;
  const from = new THREE.Vector3();
  owner.rig.setArmAngle(slot, armAngle(w.style, null, 1)); // measure at the aim pose
  owner.rig.muzzleWorld(slot, from);
  const dir = new THREE.Vector3(Math.sin(owner.aimYaw), 0, Math.cos(owner.aimYaw));
  const to = new THREE.Vector3(g.aimPoint.x - from.x, 0, g.aimPoint.z - from.z);
  if (to.lengthSq() > 1.5 * 1.5) dir.copy(to.normalize());
  return { from, dir };
}

function fire(ctx: WeaponCtx) {
  const { game: g, w, arm } = ctx;
  arm.sinceStrike = 0;
  const { from, dir } = muzzleAndDir(ctx);
  g.projectiles.spawn('player', from, dir, w.projectileSpeed ?? 30, w.damage, w.range, w.knockback);
  g.effects.flash(from, 0xa0f0ff, 0.3, 0.05);
  g.effects.sparks(from, 3, 0xa0f0ff, 3);
  g.audio.play('shot');
  if (w.shake) g.camera.addShake(w.shake);
}
