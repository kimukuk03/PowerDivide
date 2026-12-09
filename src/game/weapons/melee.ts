import * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import { angleDiff, yawOf } from '../../core/utils';
import type { WeaponBehavior, WeaponCtx } from './types';

/**
 * Phase 8: seconds from the start of the swing (end of the windup) until the tool really reaches
 * the target (rig armAngle: jab extends in 0.06 s, slam comes down in 0.08 s). Damage lands at that
 * moment, not when the swing starts and never after the tool has passed.
 */
export const CONTACT: Record<string, number> = { jab: 0.045, slam: 0.07 };

/** Windup -> swing -> cone hit at contact in the aim direction. Shared by every melee arm. */
export const melee: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    arm.cooldown -= dt;
    arm.sinceStrike += dt;
    const pending = arm.state.contact as number | undefined;
    if (pending !== undefined && arm.sinceStrike >= pending) {
      delete arm.state.contact;
      strike(ctx);
    }
    if (arm.windup >= 0) {
      arm.windup -= dt;
      if (arm.windup < 0) swing(ctx);
    } else if (ctx.trigger && arm.cooldown <= 0) {
      arm.cooldown = w.cooldown;
      arm.windupTotal = w.windup;
      ctx.owner.spend(w.energy);
      if (w.windup > 0) arm.windup = w.windup;
      else swing(ctx);
    }
    const frac = arm.windup >= 0 && arm.windupTotal > 0 ? 1 - arm.windup / arm.windupTotal : null;
    return armAngle(w.style, frac, arm.sinceStrike);
  },
  stop(ctx) {
    ctx.arm.windup = -1;
    delete ctx.arm.state.contact;
  },
};

/** The swing starts (arm comes through); the hit itself waits for contact. */
function swing(ctx: WeaponCtx) {
  const { owner, w, arm } = ctx;
  arm.windup = -1;
  arm.sinceStrike = 0;
  if (w.lunge) owner.lunge?.(w.lunge);
  arm.state.contact = CONTACT[w.style] ?? 0.04;
  if (w.style === 'slam') ctx.game.audio.play('hammerSwing', 0.1); // Phase 10A
}

function strike(ctx: WeaponCtx) {
  const { game: g, owner, w } = ctx;
  const dir = new THREE.Vector3(Math.sin(owner.aimYaw), 0, Math.cos(owner.aimYaw));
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
  // Phase 10A: hammer = massive metal impact (or a ground thud when it hits nothing)
  if (w.style === 'slam') g.audio.play(hits ? 'hammerHit' : 'slamGround', 0.05);
  else if (hits) g.audio.play('hit');
  if (hits && w.hitstop) g.hitstop(w.hitstop);
}
