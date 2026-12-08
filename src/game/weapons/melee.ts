import * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import { angleDiff, yawOf } from '../../core/utils';
import type { WeaponBehavior, WeaponCtx } from './types';

/** Windup -> cone hit in the aim direction. Shared by Scrap Arm, Crusher Arm, Bare Socket. */
export const melee: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    if (arm.windup >= 0) {
      arm.windup -= dt;
      if (arm.windup < 0) strike(ctx);
    } else if (ctx.trigger && arm.cooldown <= 0) {
      arm.cooldown = w.cooldown;
      arm.windupTotal = w.windup;
      ctx.owner.spend(w.energy);
      if (w.windup > 0) arm.windup = w.windup;
      else strike(ctx);
    }
    const frac = arm.windup >= 0 && arm.windupTotal > 0 ? 1 - arm.windup / arm.windupTotal : null;
    return armAngle(w.style, frac, arm.sinceStrike);
  },
  stop(ctx) {
    ctx.arm.windup = -1;
  },
};

function strike(ctx: WeaponCtx) {
  const { game: g, owner, w, arm } = ctx;
  arm.windup = -1;
  arm.sinceStrike = 0;
  const dir = new THREE.Vector3(Math.sin(owner.aimYaw), 0, Math.cos(owner.aimYaw));
  if (w.lunge) owner.lunge?.(w.lunge);
  let hits = 0;
  const arc = THREE.MathUtils.degToRad(w.arcDeg) / 2;
  const slam = w.style === 'slam';
  const reachPt = owner.pos.clone().addScaledVector(dir, Math.min(w.range * 0.6, 2));
  for (const e of g.enemies) {
    if (!e.alive) continue;
    const dx = e.pos.x - owner.pos.x, dz = e.pos.z - owner.pos.z;
    const d = Math.hypot(dx, dz);
    const ang = Math.abs(angleDiff(owner.aimYaw, yawOf(dx, dz)));
    const direct = d <= w.range + e.radius && !(ang > arc && d > e.radius + owner.radius + 0.15);
    if (!direct) {
      // Phase 6.1 ground shockwave: weaker hit around the impact point; hovering robots are spared
      const sh = w.shock;
      if (!sh || e.airborne >= 0.25 || Math.hypot(e.pos.x - reachPt.x, e.pos.z - reachPt.z) > sh.radius + e.radius) continue;
      const sdir = new THREE.Vector3(e.pos.x - reachPt.x, 0, e.pos.z - reachPt.z);
      if (sdir.lengthSq() < 1e-4) sdir.copy(dir);
      e.takeDamage(w.damage * sh.mul, sdir.normalize(), w.knockback * 0.5, g.player, { kind: 'slam', shock: true, pierce: w.pierce });
      continue;
    }
    const kdir = new THREE.Vector3(dx, 0, dz).normalize();
    e.takeDamage(w.damage, kdir, w.knockback, g.player, { kind: slam ? 'slam' : 'melee', pierce: w.pierce });
    const hp = e.pos.clone().addScaledVector(kdir, -e.radius * 0.8).setY(1.3 * e.def.scale);
    g.effects.sparks(hp, w.style === 'slam' ? 22 : 10, 0xffd060, w.style === 'slam' ? 10 : 7);
    g.effects.debris(hp, w.style === 'slam' ? 4 : 1, e.def.bodyColor, 4);
    g.effects.flash(hp, 0xffffff, w.style === 'slam' ? 0.6 : 0.3);
    // Phase 6: dust + metal chips knocked off the target
    if (w.style !== 'slam') g.effects.impactDust(hp, false, e.def.bodyColor);
    else g.effects.fragments(hp, 3, e.def.bodyColor, 6);
    hits++;
  }
  // melee also smashes scrap piles in reach
  g.terrain.damageRadius(reachPt.x, reachPt.z, w.style === 'slam' ? w.range * 0.6 : 0.8, w.damage);
  if (w.style === 'slam') {
    g.effects.ringPulse(reachPt, 0xf2b630, w.shock?.radius ?? w.range * 0.9, 0.3);
    g.effects.debris(reachPt.clone().setY(0.2), 4, 0x4a4540, 4);
    g.effects.impactDust(reachPt.clone().setY(0.25), true);
    g.camera.addShake(hits ? (w.shake ?? 0.2) : 0.1);
  } else if (hits && w.shake) g.camera.addShake(w.shake);
  if (hits) g.audio.play(w.style === 'slam' ? 'heavyHit' : 'hit');
  if (hits && w.hitstop) g.hitstop(w.hitstop);
}
