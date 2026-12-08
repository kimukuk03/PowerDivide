import type * as THREE from 'three';
import type { Combatant, HitInfo } from '../combat';

/**
 * Phase 8 boss brain: replaces the generic NPC decision / combat logic of one Enemy (enemy.ts calls
 * it every simulated step and from takeDamage / die). It drives the robot ONLY through the Enemy's
 * boss host API (bossMove, turnToward, setFacing, bossEngage ...) and the rig (setArmAngle, clip,
 * telegraph), so locomotion, collisions, armour, wrecks and salvage stay the shared systems.
 */
export interface BossBrain {
  /** Ignores all damage (intro, cutscene-like starts). */
  readonly invulnerable: boolean;
  /** Its wreck keeps everything (final boss). */
  readonly sealedWreck?: boolean;
  /** Scripted position this step (intro): the Enemy skips locomotion / collisions; pos is the brain's. */
  readonly scripted?: boolean;
  /** Extra visual lift (m) of the body (balcony / hover). */
  readonly liftNow?: number;
  /** Height of the surface the boss stands on (balcony): raises the body, legs stay planted (not a hover). */
  readonly standLift?: number;
  update(dt: number): void;
  onHit(frame: number, amount: number, dir: THREE.Vector3, hit: HitInfo | undefined, source: Combatant | null): void;
  onDeath(): void;
  /** HUD: short state key for the boss bar (i18n boss.state.<key>), e.g. 'armored' / 'exposed' / 'berserk'. */
  stateKey(): string;
  /** HUD: the current dangerous move (i18n boss.move.<key>) or null. */
  dangerKey(): string | null;
  /** Remove telegraph meshes etc. */
  dispose(): void;
}
