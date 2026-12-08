import type * as THREE from 'three';
import type { Loadout } from './weapons/types';

/**
 * Phase 3 shared combat contract. Every robot that can fight (the player and every NPC)
 * implements this, so weapons, projectiles and AI can target "any robot", not just the player.
 */
export interface Combatant {
  /** Unique per robot for the whole session (never reused). */
  readonly uid: number;
  readonly isPlayer: boolean;
  readonly pos: THREE.Vector3;
  readonly radius: number;
  /** Body height (m) for hit tests and overhead labels. */
  readonly height: number;
  readonly alive: boolean;
  /** Lift above ground (thruster hop). */
  readonly airborne: number;
  /**
   * Robots of the same faction don't hurt each other (no friendly fire) and don't pick each
   * other as targets. The player is faction 'player' and is hostile to everyone. A starving NPC
   * may defect (faction becomes `rogue-<uid>`) to prey on its own group.
   */
  faction: string;
  readonly loadout: Loadout;
  hitTest(p: THREE.Vector3, r: number): boolean;
  /**
   * @param dir direction the hit travels (attacker -> victim), horizontal.
   * @param source who dealt it (null/undefined = environment or unknown).
   */
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, source?: Combatant | null, hit?: HitInfo): void;
  /** Phase 6.1: current velocity (predictive aim). */
  readonly vel: THREE.Vector3;
  /** Phase 6.1: mass (BALANCE.mass units) - harpoon pulls, tracked shoves, knockback. */
  mass(): number;
  /** Phase 6.1: armour points left / max of attached plates. */
  armor01(): number;
  /** Durability / hp fraction 0..1. */
  hp01(): number;
  /** Battery fraction 0..1. */
  battery01(): number;
  /** Rough fighting strength (current hp x sustained DPS) for AI comparisons only. */
  combatPower(): number;
}

/**
 * Phase 6.1: extra information about a hit (all optional).
 * - pierce: fraction that skips armour and hits the frame (hammer).
 * - shock: ground shockwave (hovering robots are not hit).
 * - kind: impact flavour for effects.
 */
export interface HitInfo {
  pierce?: number;
  shock?: boolean;
  kind?: 'melee' | 'slam' | 'bullet' | 'blast' | 'beam' | 'ram';
  /** World point of impact (effects), default = victim's chest facing the attacker. */
  point?: THREE.Vector3;
}

let nextUid = 1;
export const newUid = () => nextUid++;

/** True if `a` may damage / target `b`. */
export function isHostile(a: Combatant | null | undefined, b: Combatant): boolean {
  if (!a) return true;
  if (a === b || !b.alive) return false;
  if (a.isPlayer || b.isPlayer) return true;
  return a.faction !== b.faction;
}

/** NPC behaviour states (shown on the NPC status labels). */
export type NpcStateKey =
  | 'wander'    // 배회
  | 'search'    // 탐색 (looking for battery / wrecks / prey)
  | 'hunt'      // 사냥 (moving toward a chosen robot)
  | 'fight'     // 전투
  | 'flee'      // 도주
  | 'salvage'   // 잔해 회수 (battery / scrap)
  | 'graft'     // 파츠 이식
  | 'dormant'   // 절전 (no food around: barely drains, wakes on threats)
  | 'return'    // 귀환 (leash)
  | 'stalk'     // 관찰 (Phase 4: pack/scavenger waiting near a fight or a guarded wreck)
  | 'regroup'   // 집결 (Phase 4: pack member catching up with its pack)
  | 'routine'   // 일상 (Phase 7: idle activity — work / weld / carry / chat / gather / patrol / post)
  | 'warn'      // 경고 (Phase 7: thug threatening the player before attacking)
  | 'cower';    // 숨음 (Phase 7: civilian crouching after running from a fight)

/**
 * Phase 4 behaviour archetypes (long-term list in GAME_DESIGN.md; only these are implemented):
 * - standard:   Phase 3 survivor (default)
 * - packHunter: hyena-like; lives in a pack of 3-4, shares targets, flanks, loots fights
 * - scavenger:  avoids fights, picks over abandoned wrecks, flees when attacked
 */
export type NpcArchetype = 'standard' | 'packHunter' | 'scavenger';
export type PackRole = 'leader' | 'striker' | 'flanker';

/** A heard event (Phase 4). NPCs within `radius` of `pos` may react (packs, scavengers). */
export interface NoiseEvent {
  pos: THREE.Vector3;
  /** Hearing radius (m). */
  radius: number;
  kind: 'combat' | 'death' | 'explosion';
  /** Game time (s) it happened. */
  time: number;
  source: Combatant | null;
}

/** Snapshot an NPC exposes for the HUD's overhead labels (read-only, rebuilt per frame). */
export interface NpcStatus {
  uid: number;
  typeId: string;
  faction: string;
  state: NpcStateKey;
  /** World position above the head where the label is anchored. */
  anchor: THREE.Vector3;
  hp01: number;
  battery01: number;
  /** Current target is the player. */
  targetIsPlayer: boolean;
  /** Took damage in the last few seconds. */
  recentlyHurt: boolean;
  /** 0..1 while grafting, else null. */
  graft01: number | null;
  /** Phase 4 */
  archetype: NpcArchetype;
  /** Pack id (shared by its members) or null. */
  packId: number | null;
  packRole: PackRole | null;
  /**
   * True while it is heading toward the player or toward loot / a fight within ~20 m of the player
   * (HUD shows an approach warning / edge indicator for these).
   */
  approaching: boolean;
}
