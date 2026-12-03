import type * as THREE from 'three';
import { armAngle } from '../../robot/rig';
import type { Game } from '../game';
import type { ArmRuntime, ArmSlot, Loadout, WeaponBehavior, WeaponCtx, WeaponOwner } from './types';

/** TODO(Agent B): implement. Stub keeps the arm idle. */
export const shield: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    ctx.arm.active = false;
    return armAngle(ctx.w.style, null, 9);
  },
};

/**
 * Called by Player.takeDamage BEFORE damage is applied.
 * @param hitDir direction the hit travels (attacker -> player), horizontal unit vector
 * @returns the damage that gets through (play block feedback here if reduced)
 * Rules: only raised shields count; only the attacker in the frontal arc is blocked;
 * multiple shields do NOT stack (use the best single reduction).
 */
export function applyShield(_game: Game, _owner: WeaponOwner, _loadout: Loadout, _arms: Record<ArmSlot, ArmRuntime>, _hitDir: THREE.Vector3, amount: number): number {
  return amount;
}

/** Movement multiplier from raised shields (min of raised shields' moveMul, 1 if none). */
export function shieldMoveMul(loadout: Loadout, arms: Record<ArmSlot, ArmRuntime>): number {
  void loadout; void arms;
  return 1;
}
