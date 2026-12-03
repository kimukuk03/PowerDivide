import { NPC } from '../../config/npc';
import { PARTS } from '../../config/parts';
import type { Game } from '../game';
import type { PartPickup } from '../pickups';

/**
 * Phase 4: which ground parts an NPC may pick up. PartPickup has no timestamp, so the first time a
 * pickup is seen (scanned about once a second by Packs.update) is remembered here. Parts lying on
 * the map at run start (the part depot etc.) are never foraged.
 */
const placed = new WeakSet<PartPickup>();
const firstSeen = new WeakMap<PartPickup, number>();

/** Run start: everything lying around belongs to the map. */
export function markPlacedParts(game: Game) {
  for (const p of game.pickups.parts) placed.add(p);
}

/** Remembers when new ground parts appeared (game clock). */
export function noteGroundParts(game: Game) {
  const now = game.stats.time;
  for (const p of game.pickups.parts) if (!firstSeen.has(p)) firstSeen.set(p, now);
}

/** True if an NPC may take this ground part now. */
export function forageable(p: PartPickup, now: number): boolean {
  if (!NPC.groundParts.enabled || placed.has(p) || p.flying || p.reserved) return false;
  const def = PARTS[p.partId];
  if (!def || def.held || !def.droppable) return false;
  const t = firstSeen.get(p);
  return t !== undefined && now - t >= NPC.groundParts.playerDropGrace;
}
