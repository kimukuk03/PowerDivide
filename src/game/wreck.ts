import * as THREE from 'three';
import type { SlotId } from '../config/parts';
import { RobotRig } from '../robot/rig';
import type { Combatant } from './combat';
import type { Game } from './game';

/**
 * Phase 3: robot wrecks. A destroyed robot leaves its body on the map; its remaining battery,
 * scrap and the parts it actually wore can be salvaged by the player AND by NPCs.
 *
 * OWNERSHIP RULES (no duplication):
 * - Battery / scrap transfers are atomic: `takeBattery` / `takeScrap` subtract and return what
 *   was actually removed, so two salvagers can never both get the same unit.
 * - Parts: a salvager must `reservePart` first (one owner at a time) and `takePart` at the end of
 *   its install / detach. `releasePart` on cancel / death. `takePart` fails if someone else holds
 *   the reservation or the part is gone.
 * - A wreck never disappears while it still holds loot (see Wrecks cleanup policy).
 *
 * VISUALS: the wreck owns the dead robot's rig (collapsed pose, dark core). Removing a part
 * removes that part's model from the wreck; the empty frame always stays.
 */

export interface WreckPart {
  partId: string;
  /** false = destroyed in the fight: visible as scorched scrap but cannot be salvaged. */
  intact: boolean;
  reservedBy: Combatant | null;
}

export interface WreckInit {
  /** Rig of the dying robot. The wreck takes ownership (disposes it later). */
  rig: RobotRig;
  pos: THREE.Vector3;
  /** Enemy type id (for names) or 'player'. */
  typeId: string;
  bodyColor: number;
  scale: number;
  battery: number;
  scrap: number;
  parts: Partial<Record<SlotId, { partId: string; intact: boolean }>>;
  /** Direction (yaw) the body topples toward. */
  fallYaw?: number;
  /** Skip the collapse animation (pre-placed wrecks). */
  settled?: boolean;
}

let nextWreckId = 1;

export class Wreck {
  readonly id = nextWreckId++;
  readonly pos: THREE.Vector3;
  readonly typeId: string;
  readonly rig: RobotRig;
  readonly scale: number;
  battery: number;
  scrap: number;
  readonly parts: Partial<Record<SlotId, WreckPart>> = {};
  /** Game time (s) the wreck was created / last salvaged. */
  readonly bornAt: number;
  lastTouched: number;
  /** Seconds since death (drives the collapse animation). */
  age = 0;
  disposed = false;

  constructor(private game: Game, init: WreckInit) {
    this.rig = init.rig;
    this.pos = init.pos.clone().setY(0);
    this.typeId = init.typeId;
    this.scale = init.scale;
    this.battery = Math.max(0, init.battery);
    this.scrap = Math.max(0, Math.round(init.scrap));
    for (const [slot, p] of Object.entries(init.parts) as [SlotId, { partId: string; intact: boolean }][]) {
      if (p) this.parts[slot] = { partId: p.partId, intact: p.intact, reservedBy: null };
    }
    this.bornAt = game.stats.time;
    this.lastTouched = this.bornAt;
    if (this.rig.root.parent !== game.world) game.world.add(this.rig.root);
    this.rig.root.position.copy(this.pos);
  }

  /** Slots whose part is still on the wreck and salvageable. */
  intactSlots(): SlotId[] {
    return (Object.keys(this.parts) as SlotId[]).filter((s) => this.parts[s]?.intact);
  }

  /** True if anything can still be taken. */
  hasLoot(): boolean {
    return this.battery >= 0.5 || this.scrap > 0 || this.intactSlots().length > 0;
  }

  get empty() { return !this.hasLoot(); }

  /** Removes up to `max` battery. Returns the amount removed. */
  takeBattery(max: number): number {
    const n = Math.max(0, Math.min(this.battery, max));
    this.battery -= n;
    if (this.battery < 0.5) this.battery = 0;
    if (n > 0) this.touch();
    return n;
  }

  /** Removes up to `max` scrap (default all). Returns the amount removed. */
  takeScrap(max = Infinity): number {
    const n = Math.max(0, Math.min(this.scrap, Math.floor(max)));
    this.scrap -= n;
    if (n > 0) this.touch();
    return n;
  }

  isReserved(slot: SlotId) {
    return !!this.parts[slot]?.reservedBy;
  }

  /** Claims a part for an install / detach. Returns false if missing, destroyed or already claimed. */
  reservePart(slot: SlotId, by: Combatant): boolean {
    const p = this.parts[slot];
    if (!p || !p.intact) return false;
    if (p.reservedBy && p.reservedBy !== by && p.reservedBy.alive) return false;
    p.reservedBy = by;
    return true;
  }

  releasePart(slot: SlotId, by: Combatant) {
    const p = this.parts[slot];
    if (p && p.reservedBy === by) p.reservedBy = null;
  }

  /** Releases every reservation held by `by` (on its death). */
  releaseAll(by: Combatant) {
    for (const p of Object.values(this.parts)) if (p && p.reservedBy === by) p.reservedBy = null;
  }

  /**
   * Removes the part from the wreck and returns its id (null if gone, destroyed or reserved by
   * someone else). Updates the wreck visual.
   */
  takePart(slot: SlotId, by: Combatant): string | null {
    const p = this.parts[slot];
    if (!p || !p.intact) return null;
    if (p.reservedBy && p.reservedBy !== by && p.reservedBy.alive) return null;
    delete this.parts[slot];
    this.onPartRemoved(slot);
    this.touch();
    return p.partId;
  }

  /**
   * Puts a part into an EMPTY slot of the wreck (e.g. the arm an NPC swapped out).
   * Returns false if the slot is occupied (caller then drops it on the ground).
   */
  storePart(slot: SlotId, partId: string): boolean {
    if (this.parts[slot]) return false;
    this.parts[slot] = { partId, intact: true, reservedBy: null };
    this.onPartStored(slot, partId);
    this.touch();
    return true;
  }

  private touch() {
    this.lastTouched = this.game.stats.time;
  }

  // ------------------------------------------------------------------ visuals (Agent A)
  protected onPartRemoved(slot: SlotId) {
    this.rig.setPart(slot, null);
  }

  protected onPartStored(slot: SlotId, partId: string) {
    this.rig.setPart(slot, partId);
  }

  update(dt: number) {
    this.age += dt;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.rig.dispose();
  }
}

/** All wrecks of the current run. */
export class Wrecks {
  list: Wreck[] = [];

  constructor(private game: Game) {}

  /** Turns a dying robot's rig into a wreck. The rig must not be disposed by the robot. */
  fromRobot(init: WreckInit): Wreck {
    const w = new Wreck(this.game, init);
    this.list.push(w);
    return w;
  }

  /**
   * Pre-placed wreck for test scenes: builds its own rig wearing `loadout` and starts collapsed.
   * Every listed part is intact.
   */
  spawnPrefab(opts: {
    pos: THREE.Vector3; typeId: string; bodyColor: number; eyeColor: number; scale?: number;
    loadout: Partial<Record<SlotId, string>>; battery: number; scrap: number; fallYaw?: number;
  }): Wreck {
    const rig = new RobotRig({ bodyColor: opts.bodyColor, eyeColor: opts.eyeColor, scale: opts.scale ?? 1 });
    const parts: WreckInit['parts'] = {};
    for (const [slot, id] of Object.entries(opts.loadout) as [SlotId, string][]) {
      if (!id) continue;
      rig.setPart(slot, id);
      parts[slot] = { partId: id, intact: true };
    }
    return this.fromRobot({
      rig, pos: opts.pos, typeId: opts.typeId, bodyColor: opts.bodyColor, scale: opts.scale ?? 1,
      battery: opts.battery, scrap: opts.scrap, parts, fallYaw: opts.fallYaw ?? Math.random() * Math.PI * 2, settled: true,
    });
  }

  /** Nearest wreck within `radius` that passes `filter`. */
  nearest(pos: THREE.Vector3, radius: number, filter?: (w: Wreck) => boolean): Wreck | null {
    let best: Wreck | null = null;
    let bestD = radius * radius;
    for (const w of this.list) {
      const dx = w.pos.x - pos.x, dz = w.pos.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD && (!filter || filter(w))) { bestD = d; best = w; }
    }
    return best;
  }

  inRadius(pos: THREE.Vector3, radius: number): Wreck[] {
    const r2 = radius * radius;
    return this.list.filter((w) => {
      const dx = w.pos.x - pos.x, dz = w.pos.z - pos.z;
      return dx * dx + dz * dz <= r2;
    });
  }

  update(dt: number) {
    for (const w of this.list) w.update(dt);
  }

  clear() {
    for (const w of this.list) w.dispose();
    this.list = [];
  }
}
