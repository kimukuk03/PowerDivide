import * as THREE from 'three';
import type { ArmorZone, RobotLook } from '../robot/contract';
import { PLATE_DROPS, clearDebris, debrisCount, shapeTemplate, tickDebris, type PlateDrop, type PlateInfo } from '../robot/armorDamage';
import type { Game } from './game';

/**
 * Phase 6.2: armour plates lying in the world (real, salvageable — never removed on a timer).
 *
 * Lifecycle of one plate (single owner at any time, so nothing can be duplicated):
 *   on a robot (ArmorDamage) -> flying debris (ArmorDamage Debris) -> HERE on the ground
 *   -> [E] flight to the player (reserved, not in the grid) -> attached on the player (ArmorDamage)
 * A plate knocked off the player (or replaced) comes back here the same way.
 *
 * Performance: resting plates are static (matrixAutoUpdate off, no shadows, frustum culled), looked
 * up through a coarse spatial grid (no per-frame scan of every plate), and plates far from the
 * player are hidden (still here, still salvageable when you come back). Hard safety cap
 * MAX_PLATES: only beyond it is the plate farthest from the player removed.
 */
export interface GroundPlate {
  id: number;
  obj: THREE.Object3D;
  zone: ArmorZone;
  tagId: string;
  look: RobotLook | null;
  hp01: number;
  cell: string;
  pos: THREE.Vector3;
}

const CELL = 8;
const MAX_PLATES = 320;
/** Plates further than this from the player are hidden (not removed). */
const SHOW_DIST = 46;
const FLIGHT_TIME = 0.42;

/** Darker "battle-damaged" copy of a material (cached: one per source material). */
const scorched = new WeakMap<THREE.Material, THREE.Material>();
function scorch(m: THREE.Material): THREE.Material {
  let s = scorched.get(m);
  if (!s) {
    s = m.clone();
    const std = s as THREE.MeshStandardMaterial;
    if (std.color) std.color.multiplyScalar(0.62);
    if (std.roughness !== undefined) std.roughness = Math.min(1, std.roughness + 0.25);
    if (std.emissive) std.emissiveIntensity = (std.emissiveIntensity ?? 1) * 0.3;
    scorched.set(m, s);
  }
  return s;
}

interface Flight {
  plate: GroundPlate;
  info: PlateInfo;
  t: number;
  from: THREE.Vector3;
  to: () => THREE.Vector3;
  done: (info: PlateInfo) => void;
}

export class ArmorPickups {
  private grid = new Map<string, GroundPlate[]>();
  private all = new Set<GroundPlate>();
  private flights: Flight[] = [];
  private seq = 0;
  private marker: THREE.Mesh;
  private showT = 0;

  constructor(private game: Game) {
    PLATE_DROPS.sink = (d) => this.add(d);
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.46, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.marker.visible = false;
    this.marker.renderOrder = 3;
    game.scene.add(this.marker); // (the per-run world group is rebuilt on restart)
  }

  get count() { return this.all.size; }
  /** Debug / tests: every plate on the ground. */
  list(): GroundPlate[] { return [...this.all]; }

  private key(x: number, z: number) { return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; }

  /** A plate came to rest somewhere (from any robot, the player included). */
  add(d: PlateDrop): GroundPlate {
    const obj = d.obj;
    if (obj.parent !== this.game.world) this.game.world.attach(obj);
    obj.position.y = Math.max(obj.position.y, 0.02);
    // broken-off plates look battle-scarred; intact ones (replaced / salvaged) keep their finish
    const damaged = d.hp01 < 0.99;
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = false;
      m.receiveShadow = true;
      if (damaged && m.material && !Array.isArray(m.material)) {
        CLEAN.set(m, m.material);
        m.material = scorch(m.material);
      }
    });
    obj.updateMatrixWorld(true);
    obj.traverse((o) => { o.matrixAutoUpdate = false; });
    const pos = obj.position.clone();
    const g: GroundPlate = { id: ++this.seq, obj, zone: d.zone, tagId: d.tagId, look: d.look, hp01: d.hp01, cell: this.key(pos.x, pos.z), pos };
    this.insert(g);
    if (this.all.size > MAX_PLATES) this.evictFarthest();
    return g;
  }

  private insert(g: GroundPlate) {
    g.cell = this.key(g.pos.x, g.pos.z);
    let l = this.grid.get(g.cell);
    if (!l) this.grid.set(g.cell, (l = []));
    l.push(g);
    this.all.add(g);
  }

  private unlink(g: GroundPlate) {
    const l = this.grid.get(g.cell);
    if (l) {
      const i = l.indexOf(g);
      if (i >= 0) l.splice(i, 1);
      if (!l.length) this.grid.delete(g.cell);
    }
    this.all.delete(g);
  }

  private evictFarthest() {
    const p = this.game.player.pos;
    let far: GroundPlate | null = null, fd = -1;
    for (const g of this.all) {
      const d = (g.pos.x - p.x) ** 2 + (g.pos.z - p.z) ** 2;
      if (d > fd) { fd = d; far = g; }
    }
    if (far) { this.unlink(far); far.obj.removeFromParent(); }
  }

  /** Nearest plate within r (only the 3x3 cells around pos are searched). */
  nearest(pos: THREE.Vector3, r: number, filter?: (g: GroundPlate) => boolean): GroundPlate | null {
    const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL);
    const span = Math.ceil(r / CELL);
    let best: GroundPlate | null = null, bd = r * r;
    for (let x = cx - span; x <= cx + span; x++) for (let z = cz - span; z <= cz + span; z++) {
      const l = this.grid.get(`${x},${z}`);
      if (!l) continue;
      for (const g of l) {
        const d = (g.pos.x - pos.x) ** 2 + (g.pos.z - pos.z) ** 2;
        if (d <= bd && (!filter || filter(g))) { bd = d; best = g; }
      }
    }
    return best;
  }

  /** Plates within r (tests / review). */
  within(pos: THREE.Vector3, r: number): GroundPlate[] {
    const out: GroundPlate[] = [];
    for (const g of this.all) if ((g.pos.x - pos.x) ** 2 + (g.pos.z - pos.z) ** 2 <= r * r) out.push(g);
    return out;
  }

  /** Highlights the plate [E] would take (null = none). */
  highlight(g: GroundPlate | null) {
    this.marker.visible = !!g;
    if (g) this.marker.position.set(g.pos.x, 0.04, g.pos.z);
  }

  /**
   * Takes a plate off the ground (it is no longer in the world list: nobody else can take it) and
   * flies it to `to()`; `done(info)` runs on arrival (attach). Returns the plate info.
   */
  pickUp(g: GroundPlate, to: () => THREE.Vector3, done: (info: PlateInfo) => void): PlateInfo {
    this.unlink(g);
    g.obj.traverse((o) => {
      const m = o as THREE.Mesh;
      o.matrixAutoUpdate = true;
      if (m.isMesh && CLEAN.has(m)) { m.material = CLEAN.get(m)!; CLEAN.delete(m); }
    });
    g.obj.visible = true;
    const info: PlateInfo = { zone: g.zone, tagId: g.tagId, look: g.look, hp01: g.hp01, shape: shapeTemplate(g.obj) };
    this.flights.push({ plate: g, info, t: 0, from: g.obj.position.clone(), to, done });
    return info;
  }

  /** A plate salvaged straight from a wreck flies from `from` to the taker (no ground stop). */
  fly(info: PlateInfo, from: THREE.Vector3, to: () => THREE.Vector3, done: (info: PlateInfo) => void) {
    if (!info.shape) return done(info);
    const obj = info.shape.clone(true);
    obj.position.copy(from);
    this.game.world.add(obj);
    const plate: GroundPlate = { id: ++this.seq, obj, zone: info.zone, tagId: info.tagId, look: info.look, hp01: info.hp01, cell: '', pos: from.clone() };
    this.flights.push({ plate, info, t: 0, from: from.clone(), to, done });
  }

  /** Puts a salvaged plate down on the ground as a normal pickup (taker had no free slot for it). */
  drop(info: PlateInfo, at: THREE.Vector3) {
    if (!info.shape) return;
    const obj = info.shape.clone(true);
    obj.position.set(at.x, 0.06, at.z);
    obj.rotation.set(Math.random() * 0.3, Math.random() * Math.PI * 2, Math.random() * 0.3);
    this.game.world.add(obj);
    this.add({ obj, zone: info.zone, tagId: info.tagId, look: info.look, hp01: info.hp01 });
  }

  /** Plates in the air right now (knocked off and not landed + flying to a taker). */
  inFlight() { return debrisCount() + this.flights.length; }

  update(dt: number) {
    tickDebris(dt);
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      f.t += dt / FLIGHT_TIME;
      const to = f.to();
      const k = Math.min(1, f.t);
      const e = k * k * (3 - 2 * k);
      const o = f.plate.obj;
      o.position.lerpVectors(f.from, to, e);
      o.position.y += Math.sin(Math.PI * k) * 0.9;
      o.rotation.y += dt * 9;
      o.scale.setScalar(1 - 0.35 * k);
      if (f.t >= 1) {
        this.flights.splice(i, 1);
        o.removeFromParent(); // shared geometry / materials: nothing to free
        f.done(f.info);
      }
    }
    // hide far plates (cheap: a few times a second)
    this.showT -= dt;
    if (this.showT <= 0) {
      this.showT = 0.3;
      const p = this.game.player.pos;
      const r2 = SHOW_DIST * SHOW_DIST;
      for (const g of this.all) g.obj.visible = (g.pos.x - p.x) ** 2 + (g.pos.z - p.z) ** 2 < r2;
    }
  }

  /** Run restart / dispose. */
  clear() {
    for (const g of this.all) g.obj.removeFromParent();
    for (const f of this.flights) f.plate.obj.removeFromParent();
    this.all.clear();
    this.grid.clear();
    this.flights.length = 0;
    this.marker.visible = false;
    clearDebris();
  }

  dispose() {
    this.clear();
    if (PLATE_DROPS.sink) PLATE_DROPS.sink = null;
    this.marker.removeFromParent();
    this.marker.geometry.dispose();
    (this.marker.material as THREE.Material).dispose();
  }
}

/** Original material of a scorched ground plate mesh (restored when picked up). */
const CLEAN = new WeakMap<THREE.Object3D, THREE.Material>();
