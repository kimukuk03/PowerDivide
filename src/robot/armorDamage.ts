import * as THREE from 'three';
import { DAMAGE } from '../config/damage';
import { armorTagOf, lookKey, type ArmorTag, type ArmorZone, type RigFxSink, type RobotLook } from './contract';
import { Palette, type MatKey } from './models/bodyKit';

/** Phase 6.1: palette keys that carry a plate's paint (recoloured with the donor's look). */
const PAINT_KEYS = new Set<string>(['armor', 'armor2', 'rust', 'paint', 'trim']);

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
  gone: boolean;
  /** Loss sequence number (restore = last lost first). */
  seq: number;
  /** Weld-back timer (s), -1 = idle. */
  weld: number;
}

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

  tick() {
    const now = performance.now() / 1000;
    const dt = Debris.last < 0 ? 0 : Math.min(0.05, now - Debris.last);
    if (Debris.last >= 0 && dt < 0.0005) return;
    Debris.last = now;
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
    while (Debris.list.length > DAMAGE.maxDebris) Debris.remove(0);
  },

  remove(i: number) {
    const d = Debris.list[i];
    d.obj.removeFromParent(); // geometry is cached / materials belong to the robot: nothing to free
    Debris.list.splice(i, 1);
  },

  removeOwner(owner: ArmorDamage) {
    for (let i = Debris.list.length - 1; i >= 0; i--) if (Debris.list[i].owner === owner) Debris.remove(i);
  },
};

/** Live debris count across all robots (debug / tests). */
export const debrisCount = () => Debris.list.length;

export class ArmorDamage {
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
  private palettes = new Map<string, Palette>();
  private coverage: number | null = null;

  constructor(private root: THREE.Object3D) {}

  /**
   * Phase 6.1 colour inheritance: repaints plates with a donor robot's look (null = own colours).
   * `which` = 'all', a zone list, or a predicate on the plate tag.
   */
  paint(which: 'all' | ArmorZone[] | ((tag: ArmorTag) => boolean), look: RobotLook | null) {
    const match = (tag: ArmorTag) => which === 'all' ? true : Array.isArray(which) ? which.includes(tag.zone) : which(tag);
    let pal: Palette | null = null;
    if (look) {
      const k = lookKey(look);
      pal = this.palettes.get(k) ?? null;
      if (!pal) this.palettes.set(k, (pal = new Palette(look)));
    }
    for (const p of this.plates.values()) {
      if (!match(p.tag)) continue;
      p.obj.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const mk = mesh.userData?.mk as string | undefined;
        if (!mesh.isMesh || !mk || !PAINT_KEYS.has(mk)) return;
        if (!mesh.userData.origMat) mesh.userData.origMat = mesh.material;
        mesh.material = pal ? pal.get(mk as MatKey) : mesh.userData.origMat;
      });
    }
    this.onMaterials?.();
  }

  /**
   * Phase 6.1 (review / debug / NPC spawn look): keep only `frac` (0..1) of the plates, the rest are
   * hidden without debris (order: inner zones last). null = back to normal.
   */
  setCoverage(frac: number | null) {
    this.coverage = frac === null ? null : Math.max(0, Math.min(1, frac));
    const list = [...this.plates.values()].sort((a, b) => DAMAGE.zoneStage[a.tag.zone] - DAMAGE.zoneStage[b.tag.zone] || (a.tag.order ?? 0) - (b.tag.order ?? 0) || (a.tag.id < b.tag.id ? -1 : 1));
    const drop = this.coverage === null ? 0 : Math.round(list.length * (1 - this.coverage));
    list.forEach((p, i) => {
      const off = i < drop;
      p.gone = off;
      p.obj.visible = !off;
      p.obj.scale.copy(p.base);
    });
  }

  get stage(): number {
    return this.forced ?? stageFor(this.hp);
  }

  /** 0..1 multiplier for the core emissive: 1 = steady; flickers at stage 3 and badly at stage 4. */
  get coreFlicker(): number {
    return this.flicker;
  }

  rescan() {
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
      const p = old.get(o) ?? { obj: o, tag, base: o.scale.clone(), gone: false, seq: 0, weld: -1 };
      if (p.weld >= 0) {
        p.weld = -1;
        o.scale.copy(p.base);
      }
      this.plates.set(o, p);
    });
    this.reconcile(null, null, true);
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
    this.markDirty();
  }

  forceStage(stage: number | null) {
    this.forced = stage === null ? null : Math.max(0, Math.min(4, Math.round(stage)));
    this.markDirty();
  }

  private markDirty() {
    this.dirty = true;
    // A rig that is never updated (e.g. a static wreck) still gets the right look.
    if (!this.updated) this.reconcile(null, null, true);
  }

  update(dt: number, fx: RigFxSink | null, world: THREE.Object3D | null) {
    this.updated = true;
    Debris.tick();
    this.hitAge += dt;
    this.soundT -= dt;
    if (this.dirty) this.reconcile(fx, world, false);
    if (this.welding > 0) this.updateWelds(dt);
    this.updateFlicker(dt);
    if (fx && fx.detail >= DAMAGE.minDetail) this.stageEffects(dt, fx);
  }

  dispose() {
    Debris.removeOwner(this);
    this.plates.clear();
    this.upperNode = this.coreNode = null;
  }

  // ---------------------------------------------------------------- plate state
  /** How many plates of a zone (n plates) should be gone right now. */
  private targetGone(zone: ArmorZone, n: number): number {
    const zs = DAMAGE.zoneStage[zone];
    if (this.forced !== null) return this.forced >= zs ? n : 0;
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

  private detach(p: Plate, fx: RigFxSink | null, world: THREE.Object3D | null) {
    p.gone = true;
    p.seq = ++this.seq;
    if (p.weld >= 0) {
      p.weld = -1;
      this.welding--;
    }
    p.obj.scale.copy(p.base);
    if (fx && world && isShown(p.obj, this.root)) this.spawnDebris(p, fx, world);
    p.obj.visible = false;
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

  private spawnDebris(p: Plate, fx: RigFxSink, world: THREE.Object3D) {
    const src = p.obj;
    src.updateWorldMatrix(true, false);
    world.updateWorldMatrix(true, false);
    const clone = src.clone(true);
    clone.traverse((o) => {
      delete o.userData.armor;
      o.matrixAutoUpdate = true;
    });
    clone.visible = true;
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
    Debris.add({ obj: clone, owner: this, vel, spin, age: 0, rest: -1, bounced: false, ground, lift, s0: clone.scale.clone() });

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
  for (let o: THREE.Object3D | null = obj; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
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
