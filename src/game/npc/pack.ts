import * as THREE from 'three';
import type { Combatant, PackRole } from '../combat';
import type { Enemy } from '../enemy';
import type { Game } from '../game';
import type { Wreck } from '../wreck';

/**
 * Phase 4 contract: NPC packs (hyena-like pack hunters).
 *
 * A pack is a small group (3-4) of `packHunter` NPCs that share ONE goal. Members still run their
 * own movement / attacks / battery in enemy.ts; the pack only decides WHERE the group goes and
 * WHO it fights, and gives each member a role + approach offset so they don't stack in a line.
 *
 * Owned by the NPC-behaviour work (Agent A). The main agent only relies on:
 *   new Packs(game), register(enemy, key), packOf(enemy), update(dt), clear(), list.
 */

/** What the whole pack is doing right now. */
export type PackGoal =
  | { kind: 'roam'; point: THREE.Vector3 }
  /** Investigating a heard fight / death: approach and watch from a safe distance first. */
  | { kind: 'investigate'; point: THREE.Vector3; since: number }
  /** Shared target: members attack it from different directions. */
  | { kind: 'hunt'; target: Combatant; since: number }
  /** Going for a wreck's battery / scrap / parts (may have to scare off whoever is at it). */
  | { kind: 'loot'; wreck: Wreck; since: number }
  /** Pack broke: run away from `from`, then regroup. */
  | { kind: 'retreat'; from: THREE.Vector3; until: number };

export class Pack {
  readonly id: number;
  members: Enemy[] = [];
  goal: PackGoal;
  /** Home point / territory centre of the pack. */
  readonly home: THREE.Vector3;
  /** Members at creation (to judge losses). */
  initialSize = 0;

  constructor(id: number, home: THREE.Vector3) {
    this.id = id;
    this.home = home.clone();
    this.goal = { kind: 'roam', point: home.clone() };
  }

  get alive() { return this.members.some((m) => m.alive); }

  roleOf(_e: Enemy): PackRole | null {
    return null;
  }
}

export class Packs {
  list: Pack[] = [];
  private byKey = new Map<string, Pack>();
  private nextId = 1;

  constructor(private game: Game) {}

  /** Called once per spawned NPC that has a pack key (same key = same pack). */
  register(e: Enemy, key: string) {
    let p = this.byKey.get(key);
    if (!p) {
      p = new Pack(this.nextId++, e.pos);
      this.byKey.set(key, p);
      this.list.push(p);
    }
    p.members.push(e);
    p.initialSize = p.members.length;
  }

  packOf(e: Enemy): Pack | null {
    for (const p of this.list) if (p.members.includes(e)) return p;
    return null;
  }

  update(_dt: number) {
    void this.game;
    for (const p of this.list) p.members = p.members.filter((m) => m.alive);
  }

  clear() {
    this.list = [];
    this.byKey.clear();
  }
}
