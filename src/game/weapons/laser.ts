import * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import { raycastBoxes } from '../../core/collision';
import { clamp } from '../../core/utils';
import type { Enemy } from '../enemy';
import type { TerrainBox } from '../terrain';
import { muzzleAndDir } from './projectile';
import type { ArmRuntime, WeaponBehavior, WeaponCtx } from './types';

/**
 * Focus Laser: hold to fire a continuous beam from the muzzle toward the aim point.
 * DPS = w.damage * mul. `mul` ramps 1 -> laser.maxMul over laser.rampTime of continuous hits on
 * the SAME enemy; it resets to 1 when the target changes or nothing was hit for > resetDelay.
 *
 * arm.state (read by the HUD): `mul` (number, current multiplier).
 * Internal: `target` (Enemy | null), `onTarget` (s of continuous hits), `sinceHit` (s), `tick`.
 */
interface LaserState {
  mul: number;
  target: Enemy | null;
  onTarget: number;
  sinceHit: number;
  tick: number;
  /** Phase 8 charge-up (laser.charge): seconds held; the beam starts at `charge`. */
  chg: number;
}

const C_LOW = new THREE.Color(0xff2a5a);   // pink-red at x1
const C_HIGH = new THREE.Color(0xffb040);  // white-hot orange at max
const CORE_LOW = new THREE.Color(0xffa0c0);
const CORE_HIGH = new THREE.Color(0xffffff);
const BEAM_HIT = { kind: 'beam' as const, pierce: 0.1 };
const tmpC = new THREE.Color();
const tmpC2 = new THREE.Color();

function st(arm: ArmRuntime): LaserState {
  const s = arm.state as Partial<LaserState>;
  if (s.mul === undefined) Object.assign(s, { mul: 1, target: null, onTarget: 0, sinceHit: 99, tick: 0, chg: 0 });
  return s as LaserState;
}

export const laser: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    const s = st(arm);
    const L = w.laser ?? { rampTime: 2, maxMul: 3, resetDelay: 0.35 };
    arm.sinceStrike += dt;
    const wasFiring = arm.active;
    arm.active = ctx.trigger;
    s.tick++;

    let hitEnemy: Enemy | null = null;
    const chargeT = L.charge ?? 0;
    if (ctx.trigger && s.chg < chargeT) {
      // Phase 8: charge-up -- no beam yet, the lens swells and hums (what you see is what will hit)
      s.chg += dt;
      ctx.owner.spend((w.energyPerSec ?? 0) * dt * 0.5);
      ctx.game.effects.hideBeam(arm);
      const lens = ctx.owner.rig.model(ctx.slot)?.fx?.lens;
      const k = Math.min(1, s.chg / chargeT);
      if (lens) lens.scale.setScalar(1 + k * 1.6 + Math.random() * 0.1);
      if (s.tick % 4 === 0) {
        const { from } = muzzleAndDir(ctx);
        ctx.game.effects.glint(from, 0xffb0d0, 0.1 + 0.25 * k, 0.07);
      }
      if (s.tick % 10 === 0) ctx.game.audio.play('beamCharge', 0.12, 0.5 + 0.5 * k, 0.7 + 0.9 * k); // Phase 10A
      if (s.chg >= chargeT) {
        hitEnemy = fire(ctx, s, L, L.burst ?? 0); // opening pulse
      }
      return armAngle(w.style, null, arm.sinceStrike);
    }
    if (ctx.trigger) {
      // Phase 10A: an instant beam (no charge) still gets its energy-release crack on the first step
      if (!wasFiring && chargeT <= 0) ctx.game.audio.play('beamRelease', 0.15, 0.55);
      ctx.owner.spend((w.energyPerSec ?? 0) * dt);
      hitEnemy = fire(ctx, s, L);
    } else {
      s.chg = 0;
      ctx.game.effects.hideBeam(arm);
    }

    // --- ramp bookkeeping (capped, resets on target change / idle) ---
    if (hitEnemy) {
      if (hitEnemy !== s.target || s.sinceHit > L.resetDelay) {
        s.target = hitEnemy;
        s.onTarget = 0;
      } else {
        s.onTarget = Math.min(L.rampTime, s.onTarget + dt);
      }
      s.sinceHit = 0;
    } else {
      s.sinceHit += dt;
      if (s.sinceHit > L.resetDelay) {
        s.target = null;
        s.onTarget = 0;
      }
    }
    s.mul = 1 + (L.maxMul - 1) * clamp(L.rampTime > 0 ? s.onTarget / L.rampTime : 1, 0, 1);

    // lens glows harder as the ramp builds
    const lens = ctx.owner.rig.model(ctx.slot)?.fx?.lens;
    if (lens) {
      const m01 = L.maxMul > 1 ? (s.mul - 1) / (L.maxMul - 1) : 0;
      lens.scale.setScalar(ctx.trigger ? 1.2 + m01 * 0.7 + Math.random() * 0.15 : 1);
    }

    const angle = armAngle(w.style, null, arm.sinceStrike);
    return ctx.trigger ? angle + (Math.random() - 0.5) * 0.015 : angle;
  },
  stop(ctx) {
    ctx.game.effects.hideBeam(ctx.arm);
    (ctx.arm.state as Partial<LaserState>).chg = 0;
    ctx.arm.active = false;
    const lens = ctx.owner.rig.model(ctx.slot)?.fx?.lens;
    if (lens) lens.scale.setScalar(1);
  },
};

/** Traces, applies damage for this step, draws the beam. Returns the enemy hit (if any). */
function fire(ctx: WeaponCtx, s: LaserState, L: { rampTime: number; maxMul: number; resetDelay: number }, pulse = 0): Enemy | null {
  const { game: g, owner, w, dt, arm } = ctx;
  const { from, dir } = muzzleAndDir(ctx);

  // 1) terrain blocks the beam at muzzle height
  const ray = raycastBoxes(from.x, from.y, from.z, dir.x, dir.z, w.range, g.obstacles);
  let dist = ray.dist;
  let box = ray.box as TerrainBox | null;

  // 2) segment vs circle against enemies; enemies between the body and the muzzle count too
  const back = Math.max(0, (from.x - owner.pos.x) * dir.x + (from.z - owner.pos.z) * dir.z);
  let enemy: Enemy | null = null;
  for (const e of g.enemies) {
    if (!e.alive) continue;
    const cx = e.pos.x - from.x, cz = e.pos.z - from.z;
    const t = cx * dir.x + cz * dir.z;
    const d2 = cx * cx + cz * cz - t * t;
    const r = e.radius;
    if (d2 > r * r) continue;
    const half = Math.sqrt(r * r - d2);
    if (t + half < -back) continue; // fully behind the wielder
    const entry = Math.max(0, t - half);
    if (entry < dist) { dist = entry; enemy = e; box = null; }
  }

  // ramp value used for THIS step's damage (target change resets immediately)
  const sameTarget = enemy !== null && enemy === s.target && s.sinceHit <= L.resetDelay;
  const onTarget = sameTarget ? Math.min(L.rampTime, s.onTarget + dt) : 0;
  const mul = 1 + (L.maxMul - 1) * clamp(L.rampTime > 0 ? onTarget / L.rampTime : 1, 0, 1);
  const m01 = L.maxMul > 1 ? (mul - 1) / (L.maxMul - 1) : 0;

  const end = from.clone().addScaledVector(dir, dist);
  const dps = w.damage * mul;
  if (pulse > 0) {
    // Phase 8 opening pulse after the charge: one hard hit + a thick flash along the real beam line
    if (enemy) enemy.takeDamage(pulse, dir, w.knockback * 0.3, g.player, { kind: 'beam', pierce: 0.3 });
    g.effects.flash(end, 0xffd0e0, 0.7, 0.08);
    g.effects.sparks(end, 14, 0xffa0c0, 8);
    g.audio.play('heavyHit', 0.05, 0.8, 1.4);
    g.audio.play('beamRelease', 0.05); // Phase 10A
    g.camera.addShake(0.05);
  }
  if (enemy) {
    enemy.takeDamage(dps * dt, dir, w.knockback * dt, g.player, BEAM_HIT);
  } else if (box && box.kind === 'debris') {
    g.terrain.damage(box, dps * dt);
  }

  // --- visuals: colour / thickness / glow follow the multiplier ---
  const flick = 0.85 + Math.random() * 0.3;
  tmpC.copy(C_LOW).lerp(C_HIGH, m01);
  tmpC2.copy(CORE_LOW).lerp(CORE_HIGH, m01);
  g.effects.beam(arm, from, end, {
    color: tmpC.getHex(),
    coreColor: tmpC2.getHex(),
    width: (0.035 + 0.06 * m01) * flick,
    glowWidth: (0.11 + 0.22 * m01) * flick,
    glowOpacity: 0.35 + 0.4 * m01,
    tipSize: dist < w.range - 0.01 ? (0.18 + 0.25 * m01) * flick : 0.08,
  });

  const hitSomething = enemy !== null || box !== null;
  if (hitSomething && s.tick % 2 === 0) {
    const back1 = end.clone().addScaledVector(dir, -0.08);
    g.effects.sparks(back1, enemy ? 2 + Math.round(m01 * 3) : 1, enemy ? tmpC.getHex() : 0xffc080, 4 + m01 * 4);
    if (enemy && s.tick % 6 === 0) g.effects.debris(back1, 1, enemy.def.bodyColor, 3);
  }
  if (s.tick % 3 === 0) g.effects.glint(from, tmpC.getHex(), 0.12 + 0.12 * m01, 0.08);

  g.audio.play('laser', 0.08, 0.8 + 0.6 * m01, 1 + 0.6 * m01);
  if (enemy) {
    g.audio.play('sizzle', 0.11, 0.7 + 0.6 * m01, 1 + 0.4 * m01);
    if (m01 >= 1 && s.tick % 12 === 0) g.camera.addShake(0.03);
  }
  return enemy;
}
