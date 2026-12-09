import * as THREE from 'three';
import { DAMAGE } from '../config/damage';
import { armorTagOf, lookKey, type ArmorTag, type ArmorZone, type PlateCarry, type RigFxSink, type RobotLook } from './contract';

/**
 * Phase 7: armour MODULES = the gameplay unit of salvage. The visual plates stay separate objects
 * (each still breaks off on its own); a module groups the plates of one body part:
 * head / chest / back / pelvis, and per side shoulder / arm / leg / chassis.
 */
const ZONE_GROUP: Record<ArmorZone, string> = {
  head: 'head', headOuter: 'head', chest: 'chest', chestOuter: 'chest', back: 'back', pelvis: 'pelvis',
  shoulder: 'shoulder', upperArm: 'arm', forearm: 'arm', thigh: 'leg', shin: 'leg', foot: 'leg', chassis: 'chassis', chassisOuter: 'chassis',
};
const SIDED_GROUPS = new Set(['shoulder', 'arm', 'leg', 'chassis']);
const MODULE_ORDER = ['head', 'chest', 'back', 'shoulder', 'arm', 'pelvis', 'leg', 'chassis'];

export function moduleKey(zone: ArmorZone, side: 'L' | 'R' | null): string {
  const g = ZONE_GROUP[zone] ?? zone;
  return SIDED_GROUPS.has(g) && side ? `${g}.${side}` : g;
}

/** Side of a module key ('leg.L' -> 'L'). */
export function moduleSide(module: string | null | undefined): 'L' | 'R' | null {
  return module?.endsWith('.L') ? 'L' : module?.endsWith('.R') ? 'R' : null;
}
import { Palette, type MatKey } from './models/bodyKit';

/** Phase 6.1: palette keys that carry a plate's paint (recoloured with the donor's look). */
const PAINT_KEYS = new Set<string>(['armor', 'armor2', 'rust', 'paint', 'trim']);
const tierOf = (l: RobotLook | null | undefined) => l?.tier ?? 'lower';

/**
 * Visual armour loss / restore for one robot (Agent B owns this file).
 *
 * API used by rig.ts (keep the signatures):
 *   new ArmorDamage(root)            root = rig.root
 *   rescan()                         after any part swap / held item change: re-collect tagged plates,
 *                                    apply the CURRENT stage instantly (no debris, no sound)
 *   setHealth(hp01, hitDirLocal?)    every step; cheap when hp does not change.
 *                                    hitDirLocal = hit direction in `upper` space (attacker -> robot) or null
 *   forceStage(stage | null)         debug / review override (null = follow health)
 *   update(dt, fx, world)            per frame: plate loss / weld-back, flying debris, sparks, smoke;
 *                                    world = scene parent for debris (rig.root.parent)
 *   stage                            current stage 0..4
 *   coreFlicker                      0..1 multiplier for the core emissive (unstable at stage 3-4)
 *   dispose()                        removes this robot's debris
 *
 * Behaviour:
 * - Each zone (config/damage.ts zoneStage) is fully gone at its stage. With real hp the zone's plates
 *   fall one by one over the last `zoneLead` of the hp interval before that stage. Which plate goes
 *   first: the plate on the side the last hit came from (hitDir), else the lowest tag `order`.
 * - A falling plate is cloned into `world` (keeps its world transform), flies with gravity and spin,
 *   bounces once, rests, then shrinks away. The original stays hidden under the rig (so wrecks /
 *   repairs reuse it). Global cap DAMAGE.maxDebris across ALL robots (oldest removed first).
 *   Debris is purely cosmetic (no pickups -> no scrap duplication).
 * - fx null / fx.detail < DAMAGE.minDetail / no world: plates are just hidden / shown.
 * - Repair (hp up / lower forced stage): the most recently lost plates come back with a short weld
 *   flash + sparks and a quick scale-in.
 * - Stage 3+: irregular sparks at exposed spots; stage 4: core flicker + small smoke puffs.
 */
export function stageFor(hp01: number): number {
  let s = 0;
  for (const t of DAMAGE.stageAt) if (hp01 <= t) s++;
  return s;
}

interface Plate {
  obj: THREE.Object3D;
  tag: ArmorTag;
  base: THREE.Vector3;
  baseRot: THREE.Euler;
  /** Persistent state (survives rescans / model rebuilds of the same slot). */
  st: PlateState;
  /** Visually hidden right now (legacy stage mode / forced stage / gone). */
  gone: boolean;
  /** Loss sequence number (restore = last lost first). */
  seq: number;
  /** Weld-back timer (s), -1 = idle. */
  weld: number;
}

/** Phase 6.1: real armour state of one plate slot. Key = `<owner>:<tag.id>` (owner = body / armL / legs ...). */
interface PlateState {
  key: string;
  owner: string;
  present: boolean;
  hp: number;
  hpMax: number;
  /** Donor look the plate was welded from (null = own / part's own colours). */
  donor: RobotLook | null;
  /** Look of the plate's own colours (body: robot look, parts: the part's skin look). */
  look: RobotLook | null;
  /** Phase 6.2: transplanted plate shape (template, fitted into this slot) — salvaged from another robot. */
  shape: THREE.Object3D | null;
  /** Which donor paint is applied to the current object ('' = none). */
  painted: string;
  loose: boolean;
}

/**
 * Phase 6.2: a plate that came off a robot and now lies in the world as a salvageable object.
 * `obj` is a world-space clone (shares the robot's cached geometry / materials). The receiver
 * (game/armorPickups.ts) owns it from now on. Nothing else ever removes it on a timer.
 */
export interface PlateDrop {
  obj: THREE.Object3D;
  zone: ArmorZone;
  tagId: string;
  /** Look the plate shows (donor / own colours + tier). */
  look: RobotLook | null;
  /** HP fraction it has when attached to a robot (broken off: DAMAGE.salvageHp01, intact: its real fraction). */
  hp01: number;
  /** Phase 7: armour module (body-part group) it belongs to, e.g. 'leg.L' (see moduleKey). */
  module: string;
  /** Phase 7: id of the robot (ArmorDamage) it came from: plates of one module of one robot are salvaged together. */
  src: number;
}
/** Plate data without the scene object (salvage from a wreck, attach). */
export type PlateInfo = Omit<PlateDrop, 'obj'> & { shape: THREE.Object3D | null };
/** Where plates go when they come to rest (set by the game; null = legacy cosmetic debris that shrinks away). */
export const PLATE_DROPS: { sink: ((d: PlateDrop) => void) | null } = { sink: null };

/** Result of one armour hit (ArmorDamage.absorb). */
export interface ArmorHit {
  /** Damage that reaches the frame (pierce + overflow when no plates are left). */
  toFrame: number;
  /** Damage soaked by plates. */
  absorbed: number;
  /** Plates broken off by this hit. */
  broke: number;
  /** Phase 6.2: the hit landed on an empty plate slot (bare frame there). */
  exposed?: boolean;
}

/** Result of one weld step (ArmorDamage.weld). */
export type WeldResult = { kind: 'plate' | 'topup'; zone: ArmorZone; at: THREE.Vector3 } | null;

interface Debris {
  obj: THREE.Object3D;
  owner: ArmorDamage;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  /** Seconds resting on the ground, -1 = still flying. */
  rest: number;
  bounced: boolean;
  ground: number;
  lift: number;
  s0: THREE.Vector3;
  /** Phase 6.2: becomes a salvageable plate when it comes to rest (PLATE_DROPS.sink). */
  drop: Omit<PlateDrop, 'obj'> | null;
}

const _v = new THREE.Vector3();
const _c = new THREE.Vector3();
const _hd = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** Max plates that spawn real debris in one reconcile (a huge hit strips many zones at once). */
const MAX_DEBRIS_PER_BURST = 8;

/** Global flying-plate pool shared by every robot (hard cap, ticked once per frame). */
const Debris = {
  list: [] as Debris[],
  last: -1,
  /** Phase 6.2: the game ticks debris with its fixed simulation step (tickDebris); else wall clock (review page). */
  driven: false,

  tickRealtime() {
    const now = performance.now() / 1000;
    const dt = Debris.last < 0 ? 0 : Math.min(0.05, now - Debris.last);
    if (Debris.last >= 0 && dt < 0.0005) return;
    Debris.last = now;
    Debris.tick(dt);
  },

  tick(dt: number) {
    if (dt <= 0 || Debris.list.length === 0) return;
    const g = DAMAGE.gravity;
    for (let i = Debris.list.length - 1; i >= 0; i--) {
      const d = Debris.list[i];
      d.age += dt;
      const o = d.obj;
      if (d.rest < 0) {
        d.vel.y -= g * dt;
        o.position.addScaledVector(d.vel, dt);
        o.rotation.x += d.spin.x * dt;
        o.rotation.y += d.spin.y * dt;
        o.rotation.z += d.spin.z * dt;
        const floor = d.ground + d.lift;
        if (o.position.y <= floor && d.vel.y < 0) {
          o.position.y = floor;
          if (!d.bounced && d.vel.y < -1.2) {
            d.bounced = true;
            d.vel.y = -d.vel.y * DAMAGE.bounce;
            d.vel.x *= 0.5;
            d.vel.z *= 0.5;
            d.spin.multiplyScalar(0.45);
          } else {
            d.rest = 0;
            // settle flat-ish: kill most of the tilt so it lies on the ground
            o.rotation.x *= 0.3;
            o.rotation.z *= 0.3;
          }
        }
        if (d.age > 4) d.rest = Math.max(d.rest, 0);
      } else {
        if (d.drop && PLATE_DROPS.sink) { Debris.handOff(i); continue; }
        d.rest += dt;
        const k = (d.rest - DAMAGE.debrisLife) / DAMAGE.shrinkTime;
        if (k >= 1) {
          Debris.remove(i);
          continue;
        }
        if (k > 0) o.scale.copy(d.s0).multiplyScalar(1 - k);
      }
    }
  },

  add(d: Debris) {
    Debris.list.push(d);
    // over the flying cap: salvageable plates land at once (never deleted), cosmetic ones go
    while (Debris.list.length > DAMAGE.maxDebris) Debris.settle(0);
  },

  /** Puts a flying plate straight on the ground and hands it off (or removes cosmetic debris). */
  settle(i: number) {
    const d = Debris.list[i];
    if (!d.drop || !PLATE_DROPS.sink) { Debris.remove(i); return; }
    d.obj.position.y = d.ground + d.lift;
    d.obj.rotation.x *= 0.3;
    d.obj.rotation.z *= 0.3;
    Debris.handOff(i);
  },

  handOff(i: number) {
    const d = Debris.list[i];
    Debris.list.splice(i, 1);
    d.obj.scale.copy(d.s0);
    PLATE_DROPS.sink!({ obj: d.obj, ...d.drop! });
  },

  remove(i: number) {
    const d = Debris.list[i];
    d.obj.removeFromParent(); // geometry is cached / materials belong to the robot: nothing to free
    Debris.list.splice(i, 1);
  },

  removeOwner(owner: ArmorDamage) {
    for (let i = Debris.list.length - 1; i >= 0; i--) if (Debris.list[i].owner === owner) Debris.settle(i);
  },

  /** Run restart: drop everything (the pickup manager clears its own list). */
  clear() {
    for (let i = Debris.list.length - 1; i >= 0; i--) Debris.remove(i);
  },
};

/** Live debris count across all robots (debug / tests). */
export const debrisCount = () => Debris.list.length;
/** Phase 6.2: ticks flying plates with the game's simulation step (frame-rate independent, test-steppable). */
export const tickDebris = (dt: number) => { Debris.driven = true; Debris.tick(dt); };
/** Phase 6.2: removes all flying debris (run restart). */
export const clearDebris = () => Debris.clear();

export class ArmorDamage {
  private static ids = 0;
  /** Phase 7: robot id stamped on its dropped plates (module grouping). */
  readonly id = ++ArmorDamage.ids;
  private plates = new Map<THREE.Object3D, Plate>();
  private hp = 1;
  private forced: number | null = null;
  private dirty = false;
  private updated = false;
  private seq = 0;
  private hitDir = new THREE.Vector3();
  private hitAge = 99;
  private upperNode: THREE.Object3D | null = null;
  private coreNode: THREE.Object3D | null = null;
  private welding = 0;
  private sparkT = 0.5;
  private smokeT = 0.5;
  private soundT = 0;
  private flickT = 0;
  private flickTarget = 1;
  private flicker = 1;

  /** Phase 6.1: called after plate materials were swapped (the rig re-collects its emissives). */
  onMaterials: (() => void) | null = null;
  /** Phase 6.1: owner key of a plate object (rig: 'body' / slot id). */
  keyOf: ((o: THREE.Object3D) => string) | null = null;
  /** Phase 6.1: the robot's own look (plate HP tier of its own plates). */
  ownLook: RobotLook | null = null;
  /**
   * Phase 6.1: total armour points of a FULL set of the robot's own plates (set before
   * enablePlates). Plate HP = zone weight share of this budget (x donor tier / own tier).
   * null = raw DAMAGE.plateHp numbers.
   */
  armorBudget: number | null = null;
  private hpScale = 1;
  private palettes = new Map<string, Palette>();
  private coverage: number | null = null;
  /** Phase 6.1: true = plates have real HP (absorb / weld); false = legacy hp01 -> stage look (review, prefab wrecks). */
  private plateMode = false;
  private states = new Map<string, PlateState>();
  private pending = new Map<string, { gone: Set<string>; look: RobotLook | null; plates: Record<string, PlateCarry> | null }>();

  constructor(private root: THREE.Object3D) {}

  get stage(): number {
    if (this.forced !== null) return this.forced;
    if (!this.plateMode) return stageFor(this.hp);
    const [s3, s4] = DAMAGE.frameStage;
    if (this.hp <= s4) return 4;
    if (this.hp <= s3) return 3;
    const c = this.coverage01();
    return c < 0.15 ? 2 : c < 0.6 ? 1 : 0;
  }

  /** 0..1 multiplier for the core emissive: 1 = steady; flickers at stage 3 and badly at stage 4. */
  get coreFlicker(): number {
    return this.flicker;
  }

  // ================================================================ Phase 6.1 real armour
  /** Switch this robot to real plate HP (player / NPCs). Plates keep their states from now on. */
  enablePlates() {
    if (this.plateMode) return;
    if (this.armorBudget !== null) {
      this.hpScale = 1;
      let raw = 0;
      for (const p of this.plates.values()) raw += this.plateMax(p.tag, null);
      this.hpScale = raw > 0 ? this.armorBudget / raw : 1;
      for (const st of this.states.values()) {
        const p = [...this.plates.values()].find((x) => x.st === st);
        if (p) st.hp = st.hpMax = this.plateMax(p.tag, st.donor);
      }
    }
    this.plateMode = true;
    this.rescan();
  }

  get usesPlates() { return this.plateMode; }

  private plateMax(tag: ArmorTag, donor: RobotLook | null): number {
    if (this.armorBudget !== null) {
      // budget mode: own plates share the budget; a donor plate scales by tier relative to own tier
      const rel = (DAMAGE.tierHpMul[tierOf(donor ?? this.ownLook)] ?? 1) / (DAMAGE.tierHpMul[tierOf(this.ownLook)] ?? 1);
      return DAMAGE.plateHp[tag.zone] * this.hpScale * rel;
    }
    const s = this.root.scale.x;
    return DAMAGE.plateHp[tag.zone] * (DAMAGE.tierHpMul[tierOf(donor ?? this.ownLook)] ?? 1) * s * s;
  }

  /** Current armour points (sum of present plates' HP). */
  armor(): number {
    let a = 0;
    for (const p of this.plates.values()) if (p.st.present) a += p.st.hp;
    return a;
  }

  /** Max armour points of the plates currently attached. */
  armorMax(): number {
    let a = 0;
    for (const p of this.plates.values()) if (p.st.present) a += p.st.hpMax;
    return a;
  }

  /** Armour points with every plate slot filled with own-tier plates (HUD scale). */
  fullArmor(): number {
    let a = 0;
    for (const p of this.plates.values()) a += this.plateMax(p.tag, null);
    return a;
  }

  /** Plates currently visible on the model (wreck salvage stock in legacy look mode too). */
  visiblePlates(): number {
    let n = 0;
    for (const p of this.plates.values()) if (p.st.present && isShown(p.obj, this.root)) n++;
    return n;
  }

  /** Fraction of plate SLOTS that hold a plate (bulk / coverage). */
  coverage01(): number {
    if (this.covCache >= 0) return this.covCache;
    let n = 0, k = 0;
    for (const p of this.plates.values()) { n++; if (p.st.present) k++; }
    return (this.covCache = n ? k / n : 0);
  }

  /** Cached coverage01 (the stage getter runs every frame per robot); reset on any plate change. */
  private covCache = -1;

  plateCount(): { present: number; total: number } {
    let n = 0, k = 0;
    for (const p of this.plates.values()) { n++; if (p.st.present) k++; }
    return { present: k, total: n };
  }

  /** Armour mass (BALANCE.mass units). */
  weight(): number {
    return this.armorMax() * DAMAGE.weightPerHp;
  }

  /** Ids of missing plates of one owner (part skins carry them when a part changes hands). */
  goneIds(owner: string): string[] {
    const out: string[] = [];
    for (const p of this.plates.values()) if (p.st.owner === owner && !p.st.present) out.push(p.tag.id);
    return out;
  }

  /** A part in `owner` is about to be replaced: forget its plate states; new plates follow `skin` (Phase 7: incl. carried plates). */
  resetOwner(owner: string, gone: string[] | null | undefined, look: RobotLook | null, plates: Record<string, PlateCarry> | null = null) {
    for (const [k, st] of this.states) if (st.owner === owner) this.states.delete(k);
    this.pending.set(owner, { gone: new Set(gone ?? []), look, plates });
  }

  /**
   * Phase 7: the plates a part (`owner` = slot) really carries right now, for handing the part over:
   * real HP fraction, donor look and transplanted shape of every present plate.
   */
  ownerPlates(owner: string): Record<string, PlateCarry> {
    const out: Record<string, PlateCarry> = {};
    for (const p of this.plates.values()) {
      if (p.st.owner !== owner || !p.st.present) continue;
      out[p.tag.id] = { hp01: p.st.hpMax > 0 ? clamp01(p.st.hp / p.st.hpMax) : 1, donor: p.st.donor, shape: p.st.shape };
    }
    return out;
  }

  // ---------------------------------------------------------------- Phase 7: armour modules
  private sideOfPlate(p: Plate): 'L' | 'R' | null {
    return sideOf(p.tag.id) ?? (p.st.owner === 'armL' ? 'L' : p.st.owner === 'armR' ? 'R' : null);
  }

  /** Module (body-part group) of a plate slot. */
  private moduleOf(p: Plate): string {
    return moduleKey(p.tag.zone, this.sideOfPlate(p));
  }

  /** Present / total plates per module on the shown parts (wreck panel, HUD). */
  moduleSummary(): { key: string; present: number; total: number; hp01: number }[] {
    const m = new Map<string, { key: string; present: number; total: number; hp: number; hpMax: number }>();
    for (const p of this.plates.values()) {
      if (!isShownParent(p.obj, this.root)) continue;
      const k = this.moduleOf(p);
      let e = m.get(k);
      if (!e) m.set(k, (e = { key: k, present: 0, total: 0, hp: 0, hpMax: 0 }));
      e.total++;
      if (p.st.present && !p.gone) { e.present++; e.hp += p.st.hp; e.hpMax += p.st.hpMax; }
    }
    return [...m.values()].sort((a, b) => MODULE_ORDER.indexOf(a.key.split('.')[0]) - MODULE_ORDER.indexOf(b.key.split('.')[0]) || a.key.localeCompare(b.key))
      .map((e) => ({ key: e.key, present: e.present, total: e.total, hp01: e.hpMax > 0 ? e.hp / e.hpMax : 0 }));
  }

  /** Empty plate slots of `zone` on shown parts (optionally only one side). */
  emptySlots(zone: ArmorZone, side: 'L' | 'R' | null = null): number {
    let n = 0;
    for (const p of this.plates.values()) {
      if (p.tag.zone !== zone || p.st.present || !isShownParent(p.obj, this.root)) continue;
      if (side && this.sideOfPlate(p) && this.sideOfPlate(p) !== side) continue;
      n++;
    }
    return n;
  }

  /**
   * Phase 7 wreck salvage by MODULE: removes every plate of the best module (score = sum of
   * `prefer(zone, tagId)` over its present plates) that is really still on this body, and returns
   * them with their world positions. Empty = nothing left.
   */
  salvageModule(prefer: (zone: ArmorZone, tagId: string) => number, outAt: THREE.Vector3[]): PlateInfo[] {
    const groups = new Map<string, { plates: Plate[]; score: number }>();
    for (const p of this.plates.values()) {
      if (!p.st.present || p.gone || !isShown(p.obj, this.root)) continue;
      const k = this.moduleOf(p);
      let gr = groups.get(k);
      if (!gr) groups.set(k, (gr = { plates: [], score: 0 }));
      gr.plates.push(p);
      gr.score += prefer(p.tag.zone, p.tag.id) * 10 + p.st.hp / Math.max(1e-6, p.st.hpMax);
    }
    let best: { plates: Plate[]; score: number } | null = null;
    for (const gr of groups.values()) if (!best || gr.score > best.score) best = gr;
    if (!best) return [];
    this.covCache = -1;
    const out: PlateInfo[] = [];
    for (const p of best.plates) {
      const at = new THREE.Vector3();
      p.obj.getWorldPosition(at);
      outAt.push(at);
      out.push({ zone: p.tag.zone, tagId: p.tag.id, look: this.lookOf(p), hp01: p.st.hp / Math.max(1e-6, p.st.hpMax), shape: shapeTemplate(p.obj), module: this.moduleOf(p), src: this.id });
      p.st.present = false;
      p.st.hp = 0;
      p.gone = true;
      p.obj.visible = false;
    }
    return out;
  }

  /**
   * One hit. Soaks `amount x (1 - pierce)` in the plate(s) facing the hit (breaking them at 0 HP,
   * up to DAMAGE.maxBreakPerHit), the rest goes to the frame. No plates -> everything to the frame.
   * @param hitDirLocal attacker -> robot, in `upper` space (null = no direction)
   */
  absorb(amount: number, hitDirLocal: THREE.Vector3 | null, pierce: number, fx: RigFxSink | null, world: THREE.Object3D | null): ArmorHit {
    const res: ArmorHit = { toFrame: 0, absorbed: 0, broke: 0 };
    this.covCache = -1;
    if (!this.plateMode || amount <= 0) { res.toFrame = amount; return res; }
    if (hitDirLocal && hitDirLocal.lengthSq() > 1e-6) {
      this.hitDir.copy(hitDirLocal).setY(0);
      if (this.hitDir.lengthSq() > 1e-6) { this.hitDir.normalize(); this.hitAge = 0; }
    }
    const pr = clamp01(pierce);
    let left = amount * (1 - pr);
    res.toFrame = amount * pr;
    // Phase 6.2 hit location: the hit lands on one plate SLOT (present or not) on the side it came
    // from (+ spread). An empty slot = bare frame there: the hit goes straight to the frame. A plate
    // soaks it; if it breaks, the rest carries into the next plate along the same line, but stops at
    // the first hole (frame). So a robot can be killed through a hole while other plates stay on.
    const slots: Plate[] = [];
    for (const p of this.plates.values()) if (isShownParent(p.obj, this.root)) slots.push(p);
    if (!slots.some((p) => p.st.present)) { res.toFrame += left; res.exposed = true; return res; }
    const useHit = this.hitAge < 0.05;
    const score = new Map(slots.map((p) => [p, (useHit ? this.hitScore(p) * DAMAGE.hitFocus : 0) - DAMAGE.zoneStage[p.tag.zone] * 0.12 + Math.random() * DAMAGE.hitSpread]));
    slots.sort((a, b) => score.get(b)! - score.get(a)!);
    const effects = !!fx && !!world && fx.detail >= DAMAGE.minDetail;
    for (const p of slots) {
      if (left <= 0) break;
      if (!p.st.present) { res.exposed = res.broke === 0; break; } // a hole: the rest hits the frame
      const d = Math.min(left, p.st.hp);
      p.st.hp -= d;
      left -= d;
      res.absorbed += d;
      if (p.st.hp <= 0.01) {
        p.st.hp = 0;
        p.st.present = false;
        p.st.loose = false;
        res.broke++;
        this.detach(p, effects && res.broke <= MAX_DEBRIS_PER_BURST ? fx : null, world, DAMAGE.salvageHp01);
        if (res.broke >= DAMAGE.maxBreakPerHit) break;
      } else {
        this.updateLoose(p);
        break; // the plate held: the rest of the hit is spent
      }
    }
    res.toFrame += Math.max(0, left);
    return res;
  }

  /**
   * Phase 6.2: one repair step = tops up the most damaged ATTACHED plate. Scrap never creates a
   * plate (a lost plate must be salvaged for real: armorPickups / wreck salvage). null = nothing to do.
   */
  weld(_donor: RobotLook | null, fx: RigFxSink | null): WeldResult {
    if (!this.plateMode) return null;
    this.covCache = -1;
    const at = new THREE.Vector3();
    let worst: Plate | null = null;
    for (const p of this.plates.values()) {
      if (!p.st.present || p.st.hp >= p.st.hpMax - 0.01) continue;
      if (!worst || p.st.hp / p.st.hpMax < worst.st.hp / worst.st.hpMax) worst = p;
    }
    if (!worst) return null;
    worst.st.hp = Math.min(worst.st.hpMax, worst.st.hp + worst.st.hpMax * DAMAGE.repairPerScrap01);
    this.updateLoose(worst);
    worst.obj.getWorldPosition(at);
    if (fx) fx.sparks(at, 3, 0xffe0a0, 2);
    return { kind: 'topup', zone: worst.tag.zone, at };
  }

  /** True if a repair step would do something (an attached plate below full HP). */
  canWeld(): boolean {
    for (const p of this.plates.values()) if (p.st.present && p.st.hp < p.st.hpMax - 0.01) return true;
    return false;
  }

  // ================================================================ Phase 6.2 plate salvage / attach
  /** Look a plate shows right now. */
  private lookOf(p: Plate): RobotLook | null {
    return p.st.donor ?? p.st.look ?? this.ownLook;
  }

  /**
   * Where a plate of `zone` would go on this robot: an empty slot on a shown part first, else (if
   * allowed) the weakest attached plate of that zone (replace). null = this body has no such slot.
   */
  private slotFor(zone: ArmorZone, tagId: string | null, allowReplace: boolean, sideHint: 'L' | 'R' | null = null): { p: Plate; replace: boolean } | null {
    let empty: Plate | null = null, weak: Plate | null = null;
    const side = sideOf(tagId) ?? sideHint;
    for (const p of this.plates.values()) {
      if (p.tag.zone !== zone || !isShownParent(p.obj, this.root)) continue;
      if (!p.st.present) {
        // prefer the same side / id (a left shoulder plate onto the left shoulder)
        if (!empty || (p.tag.id === tagId) || (side && this.sideOfPlate(p) === side && this.sideOfPlate(empty) !== side)) empty = p;
      } else if (!weak || p.st.hp < weak.st.hp) weak = p;
    }
    if (empty) return { p: empty, replace: false };
    if (allowReplace && weak) return { p: weak, replace: true };
    return null;
  }

  /** What attaching a plate of `zone` would do: 'empty' slot, 'replace' (with the replaced plate's HP), or null (no slot). */
  attachPlan(zone: ArmorZone, tagId: string | null, module: string | null = null): { mode: 'empty' | 'replace'; hp: number; hpMax: number; look: RobotLook | null } | null {
    if (!this.plateMode) return null;
    const s = this.slotFor(zone, tagId, true, moduleSide(module));
    if (!s) return null;
    return { mode: s.replace ? 'replace' : 'empty', hp: s.p.st.hp, hpMax: s.p.st.hpMax, look: s.replace ? this.lookOf(s.p) : null };
  }

  /** HP a plate would have on THIS robot (attach preview). */
  plateHpFor(zone: ArmorZone, look: RobotLook | null, hp01: number): number {
    const tag: ArmorTag = { id: '', region: 'torso', zone };
    return salvagedHp(this.plateMax(tag, look), hp01);
  }

  /**
   * Attaches a salvaged plate: fills an empty slot of its zone (or replaces the weakest one when
   * `allowReplace`; the replaced plate is knocked off as a new world pickup with its real HP).
   * The plate keeps its look (colours / tier) and its shape (fitted into the slot); HP = hpMax x hp01.
   */
  attach(info: PlateInfo, fx: RigFxSink | null, world: THREE.Object3D | null, allowReplace: boolean): { at: THREE.Vector3; replaced: boolean } | null {
    if (!this.plateMode) return null;
    const s = this.slotFor(info.zone, info.tagId, allowReplace, moduleSide(info.module));
    if (!s) return null;
    this.covCache = -1;
    const p = s.p;
    if (s.replace) {
      const hp01 = p.st.hpMax > 0 ? p.st.hp / p.st.hpMax : 0;
      p.st.present = false;
      this.detach(p, fx && world ? fx : null, world, hp01, true);
    }
    const st = p.st;
    st.present = true;
    st.donor = info.look;
    st.shape = info.shape;
    st.hpMax = this.plateMax(p.tag, info.look);
    st.hp = salvagedHp(st.hpMax, info.hp01);
    st.loose = false;
    this.applyShape(p);
    this.applyPaint(p);
    this.updateLoose(p);
    this.applyLoose(p);
    this.restore(p, fx);
    this.onMaterials?.();
    const at = new THREE.Vector3();
    p.obj.getWorldPosition(at);
    return { at, replaced: s.replace };
  }

  /** Tests / debug: every plate slot's state. */
  debugPlates(): { key: string; zone: ArmorZone; present: boolean; hp: number; hpMax: number; tier: string; donor: boolean; shape: boolean; visible: boolean }[] {
    return [...this.plates.values()].map((p) => ({
      key: p.st.key, zone: p.tag.zone, present: p.st.present, hp: +p.st.hp.toFixed(2), hpMax: +p.st.hpMax.toFixed(2),
      tier: tierOf(this.lookOf(p)), donor: !!p.st.donor, shape: !!p.st.shape, visible: isShown(p.obj, this.root),
    }));
  }

  /** Present plates (a wreck's salvage stock). */
  presentPlates(): number {
    let n = 0;
    for (const p of this.plates.values()) if (p.st.present && !p.gone && isShown(p.obj, this.root)) n++;
    return n;
  }

  /**
   * Phase 6.2 wreck salvage: removes one plate that is really still on this body and returns it
   * (look, real HP fraction, shape template). `prefer` scores zones (higher first, e.g. zones the
   * taker has an empty slot for). null = no plate left.
   */
  salvagePlate(prefer: (zone: ArmorZone, tagId: string) => number, out: THREE.Vector3): PlateInfo | null {
    let pick: Plate | null = null, best = -Infinity;
    for (const p of this.plates.values()) {
      if (!p.st.present || p.gone || !isShown(p.obj, this.root)) continue;
      const sc = prefer(p.tag.zone, p.tag.id) * 10 + p.st.hp / Math.max(1e-6, p.st.hpMax);
      if (sc > best) { best = sc; pick = p; }
    }
    if (!pick) return null;
    this.covCache = -1;
    pick.obj.getWorldPosition(out);
    const info: PlateInfo = { zone: pick.tag.zone, tagId: pick.tag.id, look: this.lookOf(pick), hp01: pick.st.hp / Math.max(1e-6, pick.st.hpMax), shape: shapeTemplate(pick.obj), module: this.moduleOf(pick), src: this.id };
    pick.st.present = false;
    pick.st.hp = 0;
    pick.gone = true;
    pick.obj.visible = false;
    return info;
  }

  /** Fits a transplanted shape into the slot (own meshes hidden) or restores the slot's own look. */
  private applyShape(p: Plate) {
    const o = p.obj;
    const old = o.children.find((c) => c.userData.pdShape);
    if (old && SHAPE_SRC.get(old) === p.st.shape) return;
    if (old) o.remove(old);
    const own = o.children.filter((c) => !c.userData.pdShape);
    const shape = p.st.shape;
    if (!shape || (o as THREE.Mesh).isMesh || own.length === 0) { for (const c of own) c.visible = true; return; }
    let tgt = OWN_BOX.get(o);
    if (!tgt) OWN_BOX.set(o, (tgt = localBox(o, own)));
    const src = SHAPE_BOX.get(shape);
    if (!src || tgt.isEmpty() || src.isEmpty()) { for (const c of own) c.visible = true; return; }
    const ts = tgt.getSize(new THREE.Vector3()), ss = src.getSize(new THREE.Vector3());
    const k = [ts.x / Math.max(1e-3, ss.x), ts.y / Math.max(1e-3, ss.y), ts.z / Math.max(1e-3, ss.z)];
    const g = Math.cbrt(k[0] * k[1] * k[2]);
    // soften anisotropy so the donor's form survives (half way between uniform and full fit)
    const sc = k.map((v) => Math.min(3, Math.max(0.3, g * Math.sqrt(v / g))));
    const fit = shape.clone(true);
    fit.userData = { pdShape: true };
    SHAPE_SRC.set(fit, shape);
    fit.scale.set(sc[0], sc[1], sc[2]);
    const mirror = sideOf(shape.userData.pdTagId) && sideOf(p.tag.id) && sideOf(shape.userData.pdTagId) !== sideOf(p.tag.id);
    if (mirror) fit.scale.x *= -1;
    const sc0 = src.getCenter(new THREE.Vector3()), tc = tgt.getCenter(new THREE.Vector3());
    fit.position.set(tc.x - sc0.x * fit.scale.x, tc.y - sc0.y * sc[1], tc.z - sc0.z * sc[2]);
    for (const c of own) c.visible = false;
    o.add(fit);
  }

  /** Wreck salvage: hides one present plate (outer first, no debris). Returns its world position or null. */
  takePlate(out: THREE.Vector3): boolean {
    this.covCache = -1;
    let pick: Plate | null = null;
    for (const p of this.plates.values()) {
      if (!p.st.present || !isShown(p.obj, this.root)) continue;
      if (!pick || DAMAGE.zoneStage[p.tag.zone] < DAMAGE.zoneStage[pick.tag.zone]) pick = p;
    }
    if (!pick) return false;
    pick.obj.getWorldPosition(out);
    pick.st.present = false;
    pick.gone = true;
    pick.obj.visible = false;
    return true;
  }

  private updateLoose(p: Plate) {
    const loose = p.st.present && p.st.hp < p.st.hpMax * DAMAGE.looseAt;
    if (loose === p.st.loose) return;
    p.st.loose = loose;
    this.applyLoose(p);
  }

  /** Damaged plates hang crooked (deterministic tilt per plate id). */
  private applyLoose(p: Plate) {
    p.obj.rotation.copy(p.baseRot);
    if (p.st.loose && p.st.present) {
      const h = hashStr(p.st.key);
      p.obj.rotation.x += ((h % 7) / 7 - 0.5) * 0.35;
      p.obj.rotation.z += (((h >> 3) % 5) / 5 - 0.5) * 0.35 + 0.08;
    }
  }

  private applyPaint(p: Plate) {
    const look = p.st.donor;
    const key = look ? lookKey(look) : '';
    if (p.st.painted === key) return;
    p.st.painted = key;
    p.obj.userData.paintKey = key;
    this.paintObj(p.obj, look);
  }

  private paintObj(obj: THREE.Object3D, look: RobotLook | null) {
    let pal: Palette | null = null;
    if (look) {
      const k = lookKey(look);
      pal = this.palettes.get(k) ?? null;
      if (!pal) this.palettes.set(k, (pal = new Palette(look)));
    }
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const mk = mesh.userData?.mk as string | undefined;
      if (!mesh.isMesh || !mk || !PAINT_KEYS.has(mk)) return;
      // (kept in a WeakMap: Object3D.clone JSON-copies userData, which would mangle a material)
      if (!ORIG_MAT.has(mesh)) ORIG_MAT.set(mesh, mesh.material);
      mesh.material = pal ? (mesh.userData.vc ? pal.getVC(mk as MatKey) : pal.get(mk as MatKey)) : ORIG_MAT.get(mesh)!;
    });
  }

  /**
   * Phase 6.1 colour inheritance: repaints plates with a donor robot's look (null = own colours).
   * `which` = 'all', a zone list, or a predicate on the plate tag. (Review / debug helper; welding
   * from a wreck paints automatically.)
   */
  paint(which: 'all' | ArmorZone[] | ((tag: ArmorTag) => boolean), look: RobotLook | null) {
    const match = (tag: ArmorTag) => which === 'all' ? true : Array.isArray(which) ? which.includes(tag.zone) : which(tag);
    for (const p of this.plates.values()) {
      if (!match(p.tag)) continue;
      p.st.donor = look;
      if (this.plateMode && p.st.present) {
        p.st.hpMax = this.plateMax(p.tag, look);
        p.st.hp = Math.min(p.st.hp, p.st.hpMax);
      }
      this.applyPaint(p);
    }
    this.onMaterials?.();
  }

  /**
   * Keep only `frac` (0..1) of the plates (order: outer zones go first), the rest are removed
   * without debris. Plate mode: real state (NPC spawn coverage, debug). Legacy: review look. null = all.
   */
  setCoverage(frac: number | null) {
    this.covCache = -1;
    this.coverage = frac === null ? null : clamp01(frac);
    const list = [...this.plates.values()].sort((a, b) => DAMAGE.zoneStage[a.tag.zone] - DAMAGE.zoneStage[b.tag.zone]
      || hashStr(a.st.key) % 97 - hashStr(b.st.key) % 97);
    const drop = this.coverage === null ? 0 : Math.round(list.length * (1 - this.coverage));
    list.forEach((p, i) => {
      const off = i < drop;
      if (this.plateMode) {
        p.st.present = !off;
        p.st.hp = off ? 0 : p.st.hpMax;
        p.st.loose = false;
        this.applyLoose(p);
      }
      p.gone = off;
      p.obj.visible = !off && this.forcedShows(p);
      p.obj.scale.copy(p.base);
    });
  }

  /** In plate mode a forced debug stage additionally hides zones (visual only). */
  private forcedShows(p: Plate): boolean {
    return this.forced === null || this.forced < DAMAGE.zoneStage[p.tag.zone];
  }

  // ================================================================ scan / legacy stage look
  rescan() {
    this.covCache = -1;
    const old = this.plates;
    this.plates = new Map();
    this.upperNode = null;
    this.coreNode = null;
    this.welding = 0;
    this.root.traverse((o) => {
      if (o.userData.pdTorso && o.parent?.parent) this.upperNode = o.parent.parent;
      if (o.userData.pdCore) this.coreNode = o;
      const tag = armorTagOf(o);
      if (!tag) return;
      let p = old.get(o);
      if (!p) {
        const owner = this.keyOf?.(o) ?? 'body';
        if (!owner) return; // graft preview etc.: not part of the armour
        const key = `${owner}:${tag.id}`;
        let st = this.states.get(key);
        if (!st) {
          const pend = this.pending.get(owner);
          // Phase 7: a part handed over keeps the plates it really carried (HP, donor look, shape)
          const carry = pend?.plates?.[tag.id] ?? null;
          const donor = carry?.donor ?? null;
          const hpMax = this.plateMax(tag, donor ?? pend?.look ?? null);
          st = { key, owner, present: !pend?.gone.has(tag.id), hp: hpMax, hpMax, donor, look: owner === 'body' ? this.ownLook : (pend?.look ?? this.ownLook), shape: carry?.shape ?? null, painted: '', loose: false };
          if (carry) st.hp = Math.max(0.01, hpMax * carry.hp01);
          if (!st.present) st.hp = 0;
          this.states.set(key, st);
        }
        p = { obj: o, tag, base: o.scale.clone(), baseRot: o.rotation.clone(), st, gone: false, seq: 0, weld: -1 };
      }
      if (p.weld >= 0) {
        p.weld = -1;
        o.scale.copy(p.base);
      }
      this.plates.set(o, p);
    });
    this.pending.clear();
    // drop states of plates that no longer exist (part removed)
    const live = new Set([...this.plates.values()].map((p) => p.st.key));
    for (const k of this.states.keys()) if (!live.has(k)) this.states.delete(k);
    if (this.plateMode) {
      for (const p of this.plates.values()) {
        p.st.painted = p.obj.userData.paintKey ?? '';
        this.applyPaint(p);
        p.obj.userData.paintKey = p.st.painted;
        p.gone = !p.st.present;
        p.obj.visible = p.st.present && this.forcedShows(p);
        if (p.st.shape) this.applyShape(p);
        this.applyLoose(p);
      }
    } else this.reconcile(null, null, true);
  }

  setHealth(hp01: number, hitDirLocal?: THREE.Vector3 | null) {
    if (hitDirLocal && hitDirLocal.lengthSq() > 1e-6) {
      this.hitDir.copy(hitDirLocal).setY(0);
      if (this.hitDir.lengthSq() > 1e-6) {
        this.hitDir.normalize();
        this.hitAge = 0;
      }
    }
    if (Math.abs(hp01 - this.hp) < 1e-4) return;
    this.hp = hp01;
    if (!this.plateMode) this.markDirty();
  }

  forceStage(stage: number | null) {
    this.forced = stage === null ? null : Math.max(0, Math.min(4, Math.round(stage)));
    if (this.plateMode) {
      for (const p of this.plates.values()) p.obj.visible = p.st.present && this.forcedShows(p);
      return;
    }
    this.markDirty();
  }

  private markDirty() {
    this.dirty = true;
    // A rig that is never updated (e.g. a static wreck) still gets the right look.
    if (!this.updated) this.reconcile(null, null, true);
  }

  update(dt: number, fx: RigFxSink | null, world: THREE.Object3D | null) {
    this.updated = true;
    if (!Debris.driven) Debris.tickRealtime();
    this.hitAge += dt;
    this.soundT -= dt;
    if (this.dirty && !this.plateMode) this.reconcile(fx, world, false);
    if (this.welding > 0) this.updateWelds(dt);
    this.updateFlicker(dt);
    if (fx && fx.detail >= DAMAGE.minDetail) this.stageEffects(dt, fx);
  }

  dispose() {
    Debris.removeOwner(this);
    this.plates.clear();
    this.states.clear();
    this.upperNode = this.coreNode = null;
  }

  // ---------------------------------------------------------------- legacy plate state (hp01 -> stage)
  /** How many plates of a zone (n plates) should be gone right now. */
  private targetGone(zone: ArmorZone, n: number): number {
    const zs = DAMAGE.zoneStage[zone];
    if (this.forced !== null) return this.forced >= zs ? n : 0;
    if (this.coverage !== null) return -1;
    const hp = this.hp;
    const lo = DAMAGE.stageAt[zs - 1];
    if (lo === undefined) return 0;
    const hi = zs >= 2 ? DAMAGE.stageAt[zs - 2] : 1;
    if (hp <= lo) return n;
    const start = lo + (hi - lo) * DAMAGE.zoneLead;
    if (hp > start) return 0;
    return Math.min(n, Math.ceil((n * (start - hp)) / Math.max(1e-6, start - lo)));
  }

  private reconcile(fx: RigFxSink | null, world: THREE.Object3D | null, instant: boolean) {
    this.dirty = false;
    const effects = !instant && !!fx && !!world && fx.detail >= DAMAGE.minDetail;
    const zones = new Map<ArmorZone, Plate[]>();
    for (const p of this.plates.values()) {
      let l = zones.get(p.tag.zone);
      if (!l) zones.set(p.tag.zone, (l = []));
      l.push(p);
    }
    let burst = 0;
    const useHit = this.hitAge < 1.0;
    for (const [zone, list] of zones) {
      const want = this.targetGone(zone, list.length);
      if (want < 0) continue; // coverage override decides
      let gone = 0;
      for (const p of list) if (p.gone) gone++;
      if (gone < want) {
        const cand = list.filter((p) => !p.gone);
        if (useHit) {
          const score = new Map(cand.map((p) => [p, this.hitScore(p)]));
          cand.sort((a, b) => score.get(b)! - score.get(a)! || (a.tag.order ?? 0) - (b.tag.order ?? 0));
        } else cand.sort((a, b) => (a.tag.order ?? 0) - (b.tag.order ?? 0) || (a.tag.id < b.tag.id ? -1 : 1));
        for (let i = 0; i < want - gone && i < cand.length; i++) {
          this.detach(cand[i], effects && burst < MAX_DEBRIS_PER_BURST ? fx : null, world);
          burst++;
        }
      } else if (gone > want) {
        const lost = list.filter((p) => p.gone).sort((a, b) => b.seq - a.seq);
        for (let i = 0; i < gone - want; i++) this.restore(lost[i], effects ? fx : null);
      }
    }
  }

  /** Higher = closer to the side the last hit came from. */
  private hitScore(p: Plate): number {
    const up = this.upperNode;
    if (!up) return 0;
    p.obj.getWorldPosition(_v);
    up.worldToLocal(_v);
    const len = Math.hypot(_v.x, _v.z);
    if (len < 0.05) return 0;
    return -(_v.x * this.hitDir.x + _v.z * this.hitDir.z) / len;
  }

  /**
   * A plate comes off. Plate mode + a drop sink: it ALWAYS becomes a world pickup (flying with
   * effects when `fx`, else laid straight on the ground) carrying its look / shape / hp01.
   */
  private detach(p: Plate, fx: RigFxSink | null, world: THREE.Object3D | null, hp01 = DAMAGE.salvageHp01, force = false) {
    p.gone = true;
    p.seq = ++this.seq;
    if (p.weld >= 0) {
      p.weld = -1;
      this.welding--;
    }
    p.obj.scale.copy(p.base);
    const salvage = this.plateMode && !!PLATE_DROPS.sink && !!world;
    if (world && (force || isShown(p.obj, this.root)) && (fx || salvage)) {
      this.spawnDebris(p, fx, world, salvage ? { zone: p.tag.zone, tagId: p.tag.id, look: this.lookOf(p), hp01, module: this.moduleOf(p), src: this.id } : null);
    }
    p.obj.visible = false;
    p.st.shape = null;
    this.applyShape(p);
  }

  private restore(p: Plate, fx: RigFxSink | null) {
    p.gone = false;
    p.obj.visible = true;
    if (fx && isShown(p.obj, this.root)) {
      if (p.weld < 0) this.welding++;
      p.weld = 0;
      p.obj.scale.copy(p.base).multiplyScalar(0.55);
      p.obj.getWorldPosition(_v);
      fx.flash(_v, 0xffd890, 0.28, 0.1);
      fx.sparks(_v, Math.round(2 + 3 * fx.detail), 0xffe0a0, 2);
      if (this.soundT <= 0) {
        fx.sound('weld', 0.35);
        this.soundT = 0.12;
      }
    } else {
      if (p.weld >= 0) this.welding--;
      p.weld = -1;
      p.obj.scale.copy(p.base);
    }
  }

  private updateWelds(dt: number) {
    for (const p of this.plates.values()) {
      if (p.weld < 0) continue;
      p.weld += dt;
      const t = Math.min(1, p.weld / DAMAGE.weldTime);
      // ease-out with a small overshoot (snaps into place)
      const e = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
      p.obj.scale.copy(p.base).multiplyScalar(0.55 + 0.45 * e);
      if (t >= 1) {
        p.weld = -1;
        p.obj.scale.copy(p.base);
        this.welding--;
      }
    }
    if (this.welding < 0) this.welding = 0;
  }

  private spawnDebris(p: Plate, fx: RigFxSink | null, world: THREE.Object3D, drop: Omit<PlateDrop, 'obj'> | null) {
    const src = p.obj;
    const wasVisible = src.visible;
    src.visible = true;
    src.updateWorldMatrix(true, false);
    world.updateWorldMatrix(true, false);
    const clone = src.clone(true);
    clone.traverse((o) => {
      delete o.userData.armor;
      delete o.userData.paintKey;
      o.matrixAutoUpdate = true;
    });
    clone.visible = true;
    src.visible = wasVisible;
    clone.userData.pdTagId = p.tag.id;
    _m.copy(world.matrixWorld).invert().multiply(src.matrixWorld);
    _m.decompose(clone.position, clone.quaternion, clone.scale);
    clone.rotation.setFromQuaternion(clone.quaternion);
    world.add(clone);

    // launch: outward from the robot, pushed along the hit direction
    src.getWorldPosition(_v);
    this.root.getWorldPosition(_c);
    const dir = new THREE.Vector3(_v.x - _c.x, 0, _v.z - _c.z);
    if (dir.lengthSq() < 1e-4) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();
    if (this.hitAge < 1 && this.upperNode) {
      this.upperNode.getWorldQuaternion(_q);
      _hd.copy(this.hitDir).applyQuaternion(_q).setY(0);
      dir.addScaledVector(_hd, 0.8);
      if (dir.lengthSq() > 1e-4) dir.normalize();
    }
    const vel = dir.multiplyScalar(rand(DAMAGE.launchSide[0], DAMAGE.launchSide[1]));
    vel.y = rand(DAMAGE.launchUp[0], DAMAGE.launchUp[1]);
    const spin = new THREE.Vector3(rand(-7, 7), rand(-5, 5), rand(-7, 7));

    _box.setFromObject(clone);
    _box.getSize(_size);
    const lift = Math.max(0.02, Math.min(_size.x, _size.y, _size.z) * 0.5);
    const ground = world.worldToLocal(_c.clone()).y;
    const deb: Debris = { obj: clone, owner: this, vel, spin, age: 0, rest: -1, bounced: false, ground, lift, s0: clone.scale.clone(), drop };
    Debris.add(deb);
    if (!fx) {
      // no effects (far away / low detail): it lands next to the robot at once
      clone.position.x += vel.x * 0.25;
      clone.position.z += vel.z * 0.25;
      const i = Debris.list.indexOf(deb);
      if (i >= 0) Debris.settle(i);
      return;
    }

    const d = fx.detail;
    fx.sparks(_v, Math.round(4 + 6 * d), 0xffd070, 4);
    fx.debris(_v, Math.round(1 + 3 * d), colourOf(src), 3);
    if (this.soundT <= 0) {
      fx.sound('armorBreak', 0.35 + 0.35 * d);
      this.soundT = 0.1;
    }
  }

  // ---------------------------------------------------------------- exposed-frame effects
  private updateFlicker(dt: number) {
    const st = this.stage;
    if (st >= 3) {
      this.flickT -= dt;
      if (this.flickT <= 0) {
        if (st >= 4) {
          this.flickT = rand(0.04, 0.16);
          this.flickTarget = Math.random() < 0.25 ? rand(0.08, 0.3) : rand(0.55, 1);
        } else {
          this.flickT = rand(0.1, 0.4);
          this.flickTarget = Math.random() < 0.12 ? rand(0.5, 0.7) : rand(0.85, 1);
        }
      }
    } else this.flickTarget = 1;
    this.flicker += (this.flickTarget - this.flicker) * Math.min(1, dt * 30);
  }

  private stageEffects(dt: number, fx: RigFxSink) {
    const st = this.stage;
    if (st < 3) return;
    const d = fx.detail;
    this.sparkT -= dt;
    if (this.sparkT <= 0) {
      const [a, b] = DAMAGE.sparkInterval[Math.min(4, st)] ?? [1, 2];
      this.sparkT = rand(a, b) * (1.4 - 0.4 * d);
      if (this.sparkPoint(_v)) {
        fx.sparks(_v, Math.round(2 + 4 * d), 0xffc050, 3);
        if (d > 0.6 && Math.random() < 0.5 && this.soundT <= 0) {
          fx.sound('spark', 0.22 * d);
          this.soundT = 0.2;
        }
      }
    }
    if (st >= 4 && fx.smoke) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = rand(DAMAGE.smokeInterval[0], DAMAGE.smokeInterval[1]);
        if (this.coreNode) {
          this.coreNode.getWorldPosition(_c);
          fx.smoke(_c, 1);
        }
      }
    }
  }

  /** A random exposed spot: where a lost plate was (joints / frame behind it), else the core. */
  private sparkPoint(out: THREE.Vector3): boolean {
    const lost: Plate[] = [];
    for (const p of this.plates.values()) if (p.gone && isShownParent(p.obj, this.root)) lost.push(p);
    if (lost.length) {
      lost[Math.floor(Math.random() * lost.length)].obj.getWorldPosition(out);
      return true;
    }
    if (this.coreNode) {
      this.coreNode.getWorldPosition(out);
      return true;
    }
    return false;
  }
}

/** obj and all its ancestors up to root are visible. */
function isShown(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  // (the root's own visibility is not part of the model: Phase 7 hides whole robots outside the view)
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    if (o === root) return true;
    if (!o.visible) return false;
  }
  return true;
}

/** Ancestors (excluding obj itself, which is hidden when lost) are visible. */
function isShownParent(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  return obj.parent ? isShown(obj.parent, root) : false;
}

function colourOf(obj: THREE.Object3D): number {
  let c = 0x808080;
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (c === 0x808080 && m && (m as THREE.MeshStandardMaterial).color) c = m.color.getHex();
  });
  return c;
}

/** HP of a salvaged plate: its fraction of max, but never below DAMAGE.salvageMinHp (capped at max). */
function salvagedHp(hpMax: number, hp01: number): number {
  return Math.min(hpMax, Math.max(hpMax * clamp01(hp01), DAMAGE.salvageMinHp));
}

function clamp01(x: number) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Small deterministic string hash (plate tilt / ordering). */
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}

/** 'L' / 'R' from a plate id like 'chest.L' (null = centre / unknown). */
function sideOf(id: string | null | undefined): 'L' | 'R' | null {
  const m = id ? /[._-](L|R)$/i.exec(id) : null;
  return m ? (m[1].toUpperCase() as 'L' | 'R') : null;
}

/** Object refs kept outside userData (Object3D.clone JSON-copies userData). */
const ORIG_MAT = new WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>();
const SHAPE_SRC = new WeakMap<THREE.Object3D, THREE.Object3D>();
const SHAPE_BOX = new WeakMap<THREE.Object3D, THREE.Box3>();
const OWN_BOX = new WeakMap<THREE.Object3D, THREE.Box3>();
const _bb = new THREE.Box3();
const _inv = new THREE.Matrix4();
/** Bounding box of `parts` (children of root) in root's local space. */
function localBox(root: THREE.Object3D, parts: THREE.Object3D[]): THREE.Box3 {
  const box = new THREE.Box3();
  root.updateWorldMatrix(true, true);
  _inv.copy(root.matrixWorld).invert();
  for (const c of parts) c.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    _bb.copy(m.geometry.boundingBox!).applyMatrix4(_m.copy(_inv).multiply(m.matrixWorld));
    box.union(_bb);
  });
  return box;
}

/** A plate's shape as a reusable template (identity root transform, shared geometry / materials). */
export function shapeTemplate(obj: THREE.Object3D): THREE.Object3D {
  const t = obj.clone(true);
  // keep only what is actually shown (a transplanted plate: its fitted shape, not the hidden own meshes)
  const hidden: THREE.Object3D[] = [];
  t.traverse((o) => { if (o !== t && !o.visible) hidden.push(o); });
  for (const o of hidden) o.removeFromParent();
  t.traverse((o) => { delete o.userData.armor; delete o.userData.pdShape; delete o.userData.paintKey; });
  t.visible = true;
  t.position.set(0, 0, 0);
  t.rotation.set(0, 0, 0);
  t.scale.set(1, 1, 1);
  t.userData = { pdTagId: obj.userData.pdTagId ?? armorTagOf(obj)?.id ?? null };
  SHAPE_BOX.set(t, localBox(t, t.children.length ? t.children : [t]));
  return t;
}
