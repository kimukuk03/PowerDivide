import { armAngle } from '../../robot/rig';
import { kickTool } from '../../robot/models/tools';
import { muzzleAndDir } from './projectile';
import { heatLocked, heatShot, type WeaponBehavior, type WeaponCtx } from './types';

/**
 * Scrap Autocannon (part id 'blaster_arm', kind 'blaster'): short breech delay, then a heavy shell
 * that detonates on contact with an enemy, terrain, or at max range. Explosion = w.damage to
 * every enemy within blast.radius (see Projectiles.spawn opts / Projectiles.explode); the drawn
 * blast ring is exactly that radius. Phase 6: conventional look (shell + tracer, muzzle flash,
 * smoke, ejected casing, heavy barrel recoil) instead of the plasma orb.
 */
export const blaster: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    if (arm.windup >= 0) {
      arm.windup -= dt;
      if (arm.windup < 0) fire(ctx);
    } else if (ctx.trigger && arm.cooldown <= 0 && !heatLocked(arm)) {
      arm.cooldown = w.cooldown;
      arm.windupTotal = w.windup;
      ctx.owner.spend(w.energy);
      if (w.windup > 0) arm.windup = w.windup;
      else fire(ctx);
    }
    const frac = arm.windup >= 0 && arm.windupTotal > 0 ? 1 - arm.windup / arm.windupTotal : null;
    return armAngle(w.style, frac, arm.sinceStrike);
  },
  stop(ctx) {
    ctx.arm.windup = -1;
  },
};

function fire(ctx: WeaponCtx) {
  const { game: g, w, arm } = ctx;
  arm.windup = -1;
  arm.sinceStrike = 0;
  if (heatShot(arm, w, ctx.owner.heatMul ?? 1)) ctx.owner.onOverheat?.(ctx.slot);
  const { from, dir } = muzzleAndDir(ctx);
  g.projectiles.spawn('player', from, dir, w.projectileSpeed ?? 16, w.damage, w.range, w.knockback, {
    blastRadius: w.blast?.radius ?? 2.5,
    look: 'shell',
    size: 0.24,
    shake: w.shake ?? 0.12,
  });
  g.effects.muzzleFlash(from, dir, 1.7);
  g.effects.smoke(from, 3, 0.18, 0x6a6560, 0.8, 0.4);
  g.effects.casing(from.clone().addScaledVector(dir, -0.5), dir, ctx.slot === 'armL' ? 1 : -1, true);
  kickTool(ctx.owner.rig.model(ctx.slot));
  g.audio.play('cannonShot');
  g.camera.addShake(0.05);
  // Phase 8: the heavy shell kicks the shooter back a step
  ctx.owner.recoil?.(dir, 3.2);
}
