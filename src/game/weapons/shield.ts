import * as THREE from 'three';
import { GUARD_RAISED_ANGLE, REST_ANGLE } from '../../robot/rig';
import { angleDiff, easeOut, yawOf } from '../../core/utils';
import type { Game } from '../game';
import { effectiveWeapon, type ArmRuntime, type ArmSlot, type HeldItems, type Loadout, type WeaponBehavior, type WeaponCtx, type WeaponOwner } from './types';

/** Seconds for a full raise / lower. */
const RAISE_TIME = 0.12;
/** Never block 100%, whatever the config says. */
const MAX_REDUCTION = 0.95;
const SLOTS: ArmSlot[] = ['armL', 'armR'];
const _pl = new THREE.Vector3();

/**
 * Bulwark Shield: hold its arm's button to raise a frontal shield.
 * arm.active = raised (button held); arm.state.raise = 0..1 visual raise progress.
 */
export const shield: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    const { arm, w, dt } = ctx;
    const wasActive = arm.active;
    arm.active = ctx.trigger;
    if (arm.active) {
      ctx.owner.spend((w.energyPerSec ?? 0) * dt);
      if (!wasActive) ctx.game.audio.play('shieldUp', 0.08);
    }
    let raise = (arm.state.raise as number | undefined) ?? 0;
    raise = THREE.MathUtils.clamp(raise + (arm.active ? 1 : -1) * dt / RAISE_TIME, 0, 1);
    arm.state.raise = raise;
    return THREE.MathUtils.lerp(REST_ANGLE.guard, GUARD_RAISED_ANGLE, easeOut(raise));
  },
  stop(ctx) {
    ctx.arm.active = false;
    ctx.arm.state.raise = 0;
  },
};

/**
 * Called by Player.takeDamage BEFORE damage is applied.
 * @param hitDir direction the hit travels (attacker -> player), horizontal unit vector
 * @returns the damage that gets through (plays block feedback here if reduced)
 * Rules: only raised shields count; only an attacker inside the frontal arc (centred on
 * owner.aimYaw) is blocked; multiple shields do NOT stack (best single reduction, < 100%).
 */
export function applyShield(game: Game, owner: WeaponOwner, loadout: Loadout, arms: Record<ArmSlot, ArmRuntime>, hitDir: THREE.Vector3, amount: number, held?: HeldItems | null): number {
  if (amount <= 0) return amount;
  const hx = hitDir.x, hz = hitDir.z;
  if (hx * hx + hz * hz < 1e-8) return amount; // no direction (e.g. blast centred on us)
  const attackerYaw = yawOf(-hx, -hz);
  let best = 0;
  let bestSlot: ArmSlot | null = null;
  for (const slot of SLOTS) {
    if (!arms[slot].active) continue;
    const w = effectiveWeapon(loadout, slot, held);
    if (w.kind !== 'shield' || !w.shield) continue;
    const half = THREE.MathUtils.degToRad(w.shield.arcDeg) / 2;
    // Phase 8: the arc is centred where the plate really is (a left-arm shield covers the left-front)
    let centre = owner.aimYaw;
    const pl = owner.rig.heldModel(slot)?.fx?.plate ?? owner.rig.model(slot)?.fx?.plate;
    if (pl) {
      pl.getWorldPosition(_pl);
      const px = _pl.x - owner.pos.x, pz = _pl.z - owner.pos.z;
      if (px * px + pz * pz > 0.09) centre = owner.aimYaw + angleDiff(owner.aimYaw, yawOf(px, pz)) * 0.5;
    }
    if (Math.abs(angleDiff(centre, attackerYaw)) > half) continue;
    const red = THREE.MathUtils.clamp(w.shield.reduction, 0, MAX_REDUCTION);
    if (red > best) { best = red; bestSlot = slot; }
  }
  if (!bestSlot || best <= 0) return amount;

  // --- block feedback at the plate, facing the attacker ---
  const p = new THREE.Vector3();
  const plate = owner.rig.heldModel(bestSlot)?.fx?.plate ?? owner.rig.model(bestSlot)?.fx?.plate;
  if (plate) plate.getWorldPosition(p);
  else p.set(owner.pos.x + Math.sin(owner.aimYaw) * 0.8, 1.5, owner.pos.z + Math.cos(owner.aimYaw) * 0.8);
  // nudge toward the attacker so sparks appear on the outer face
  p.x -= hx * 0.15;
  p.z -= hz * 0.15;
  const big = amount >= 15;
  // Phase 6: conventional armour plate -> hot metal sparks, a white flash and a few chips
  game.effects.sparks(p, big ? 16 : 9, 0xffc860, big ? 8 : 6);
  game.effects.sparks(p, 4, 0xffffff, 5);
  game.effects.flash(p, 0xfff0d0, big ? 0.5 : 0.32, 0.06);
  game.effects.fragments(p, big ? 3 : 1, 0x6a6660, 5);
  game.audio.play('block', 0.05, big ? 1.2 : 0.9, big ? 0.85 : 1);
  game.camera.addShake(big ? 0.06 : 0.03);
  return amount * (1 - best);
}

/** Movement multiplier from raised shields (min of raised shields' moveMul, 1 if none). */
export function shieldMoveMul(loadout: Loadout, arms: Record<ArmSlot, ArmRuntime>, held?: HeldItems | null): number {
  let mul = 1;
  for (const slot of SLOTS) {
    if (!arms[slot].active) continue;
    const w = effectiveWeapon(loadout, slot, held);
    if (w.kind === 'shield' && w.shield) mul = Math.min(mul, w.shield.moveMul);
  }
  return mul;
}
