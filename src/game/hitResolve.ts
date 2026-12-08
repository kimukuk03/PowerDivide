import * as THREE from 'three';
import type { RobotRig } from '../robot/rig';
import type { Game } from './game';
import type { HitInfo } from './combat';

const _p = new THREE.Vector3();

/**
 * Phase 6.1 shared damage path (player + NPCs): armour plates soak the hit first (pierce skips
 * them), the rest reaches the frame. Plays distinct feedback: armour = bright metal sparks + clank,
 * frame = blue electric crackle. Returns the damage the frame takes.
 *
 * @param dir attacker -> victim (world, flat)
 */
export function resolveArmorHit(
  g: Game, rig: RobotRig, pos: THREE.Vector3, height: number, radius: number,
  amount: number, dir: THREE.Vector3, hit: HitInfo | undefined, detail: number,
): number {
  if (amount <= 0) return 0;
  const res = rig.absorbHit(amount, dir, hit?.pierce ?? 0);
  if (detail <= 0) return res.toFrame;
  if (hit?.point) _p.copy(hit.point);
  else _p.copy(pos).addScaledVector(dir, -radius * 0.85).setY(height * 0.55 + rig.root.position.y - pos.y);
  const big = amount >= 12;
  if (res.absorbed > 0) {
    g.effects.sparks(_p, big ? 10 : 4, 0xfff0b0, big ? 7 : 5);
    if (res.broke > 0) g.effects.flash(_p, 0xfff0c0, 0.45, 0.06);
    g.audio.play('armorHit', 0.05, Math.min(1, 0.4 + amount * 0.04) * detail);
  }
  if (res.toFrame > 0.3) {
    g.effects.sparks(_p, big ? 12 : 6, 0x80c8ff, big ? 8 : 6);
    g.effects.flash(_p, 0x9fd8ff, big ? 0.6 : 0.35, 0.05);
    g.audio.play('frameHit', 0.05, Math.min(1, 0.4 + res.toFrame * 0.05) * detail);
  }
  return res.toFrame;
}
