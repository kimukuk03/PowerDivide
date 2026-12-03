import { armAngle } from '../../robot/rig';
import { muzzleAndDir } from './projectile';
import type { WeaponBehavior, WeaponCtx } from './types';

const ORB_COLOR = 0xb060ff;

/**
 * Plasma Blaster: short charge, then a slow energy orb that explodes on contact with an enemy,
 * terrain, or at max range. Explosion = w.damage to every enemy within blast.radius
 * (see Projectiles.spawn opts / Projectiles.explode).
 */
export const blaster: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    if (arm.windup >= 0) {
      arm.windup -= dt;
      if (arm.windup < 0) fire(ctx);
    } else if (ctx.trigger && arm.cooldown <= 0) {
      arm.cooldown = w.cooldown;
      arm.windupTotal = w.windup;
      ctx.owner.spend(w.energy);
      if (w.windup > 0) arm.windup = w.windup;
      else fire(ctx);
    }
    // core swells as the next shot becomes ready, flares while charging
    const core = ctx.owner.rig.model(ctx.slot)?.fx?.core;
    if (core) {
      const ready = w.cooldown > 0 ? 1 - Math.max(0, arm.cooldown) / w.cooldown : 1;
      const charging = arm.windup >= 0 ? 1.25 : 1;
      core.scale.setScalar((0.55 + 0.45 * ready) * charging * (1 + Math.sin(arm.sinceStrike * 9) * 0.04));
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
  const { from, dir } = muzzleAndDir(ctx);
  g.projectiles.spawn('player', from, dir, w.projectileSpeed ?? 16, w.damage, w.range, w.knockback, {
    blastRadius: w.blast?.radius ?? 2.5,
    color: ORB_COLOR,
    size: 0.24,
    shake: w.shake ?? 0.12,
  });
  g.effects.glowBurst(from, ORB_COLOR, 0.2, 0.6, 0.12);
  g.effects.flash(from, 0xf0d8ff, 0.25, 0.05);
  g.effects.sparks(from, 6, ORB_COLOR, 4);
  g.audio.play('plasmaShot');
  g.camera.addShake(0.04);
}
