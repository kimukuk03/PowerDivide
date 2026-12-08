import * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import { kickTool } from '../../robot/models/tools';
import { heatLocked, heatShot, type WeaponBehavior, type WeaponCtx } from './types';

/** Fires a fast bullet from the muzzle toward the aim point (Rivet Gun Arm). */
export const projectile: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    if (ctx.trigger && arm.cooldown <= 0 && !heatLocked(arm)) {
      arm.cooldown = w.cooldown;
      ctx.owner.spend(w.energy);
      fire(ctx);
      if (heatShot(arm, w, ctx.owner.heatMul ?? 1)) ctx.owner.onOverheat?.(ctx.slot);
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

/** Rotates a flat direction by a random angle within the full cone `deg`. */
export function spread(dir: THREE.Vector3, deg: number | undefined) {
  if (!deg) return dir;
  const a = THREE.MathUtils.degToRad(deg) * (Math.random() - 0.5);
  const c = Math.cos(a), s = Math.sin(a);
  return dir.set(dir.x * c + dir.z * s, 0, -dir.x * s + dir.z * c);
}

function fire(ctx: WeaponCtx) {
  const { game: g, w, arm } = ctx;
  arm.sinceStrike = 0;
  const { from, dir } = muzzleAndDir(ctx);
  // heat makes rapid fire less accurate (machine gun bloom)
  spread(dir, (w.spreadDeg ?? 0) * (1 + arm.heat * 0.8));
  const mg = w.cooldown < 0.12;
  g.projectiles.spawn('player', from, dir, w.projectileSpeed ?? 30, w.damage, w.range, w.knockback, { look: 'rivet', pierce: w.pierce, tracer: mg });
  g.effects.muzzleFlash(from, dir, mg ? 0.75 : 1);
  if (!mg || Math.random() < 0.4) g.effects.sparks(from, 2, 0xffd890, 3);
  if (!mg || Math.random() < 0.3) g.effects.smoke(from, 1, 0.1, 0x77716a, 0.6, 0.35);
  if (!mg || Math.random() < 0.5) g.effects.casing(from.clone().addScaledVector(dir, -0.35), dir, ctx.slot === 'armL' ? 1 : -1);
  kickTool(ctx.owner.rig.model(ctx.slot));
  g.audio.play(mg ? 'mgShot' : 'rivetShot', mg ? 0.02 : 0.03);
  // Phase 8: rapid fire never shakes the camera per shot (readability); single heavy shots still do
  if (w.shake && !mg) g.camera.addShake(w.shake);
}
