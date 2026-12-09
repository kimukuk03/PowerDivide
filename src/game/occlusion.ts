import * as THREE from 'three';

/**
 * Phase 6.1: camera occlusion fade.
 *
 * Tall static structures standing between the quarter-view camera and the player (walls, junk
 * stacks, buildings, tanks, gate frames, overhead pipes) fade to a see-through opacity so the
 * player and the fight around them are never hidden.
 *
 * - Occluders are marked at build time with `obj.userData.occluder = true` (game/level.ts, game/props.ts).
 *   The constructor collects every marked object under `world` once and caches its world AABB
 *   (static geometry only).
 * - Test per render frame: the segment camera -> focus (and camera -> focus + 1.2 m up, so a tall
 *   robot's head counts too) against each AABB slightly expanded (PAD_X / PAD_Z). Only occluders
 *   within `RANGE` metres of the focus are tested (cheap: a few hundred slab tests at most).
 * - Fade: materials are cloned only while an object is fading (shared materials are never touched),
 *   the alpha is smoothed, and the original material is restored + the clone disposed once it is
 *   fully opaque again.
 *
 * Lifecycle (one instance per run, the world group is rebuilt per run):
 *   const occ = new Occlusion(world)            // after buildLevel(world, ...)
 *   occ.update(camera, player.pos, dt)          // every render frame, after the camera update
 *   occ.clear()                                 // on teardown, BEFORE disposeObject(world)
 */

/** Opacity of a fully faded occluder. */
const FADED = 0.28;
/** Fade speed (exponential, 1/s). */
const RATE = 10;
/**
 * AABB expansion (m): X covers the robot's body width; Z stays small so a wall the player hugs from
 * the south (i.e. a wall in FRONT of the player, north) never fades.
 */
const PAD_X = 0.7;
const PAD_Z = 0.3;
/** Only occluders whose centre is within this XZ distance of the focus are tested (m). */
const RANGE = 26;

interface FadeMat { base: THREE.Material; fade: THREE.Material }

interface Occluder {
  obj: THREE.Object3D;
  box: THREE.Box3;
  cx: number; cz: number; r: number;
  alpha: number;
  /** Meshes under obj with their original + faded material (filled while fading). */
  meshes: THREE.Mesh[];
  mats: FadeMat[][] | null;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _box = new THREE.Box3();

export class Occlusion {
  private list: Occluder[] = [];

  constructor(world: THREE.Object3D) {
    world.updateMatrixWorld(true);
    world.traverse((o) => {
      if (!o.userData.occluder) return;
      const box = new THREE.Box3().setFromObject(o);
      if (box.isEmpty()) return;
      const meshes: THREE.Mesh[] = [];
      o.traverse((c) => { if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh); });
      if (!meshes.length) return;
      const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
      const r = Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
      this.list.push({ obj: o, box, cx, cz, r, alpha: 1, meshes, mats: null });
    });
  }

  /** Number of registered occluders (tests / stats). */
  get count() { return this.list.length; }

  /** Number of occluders currently faded (tests / stats). */
  get fadedCount() { return this.list.reduce((n, o) => n + (o.mats ? 1 : 0), 0); }

  update(camera: THREE.Camera, focus: THREE.Vector3, dt: number) {
    const cam = camera.getWorldPosition(_a);
    const k = 1 - Math.exp(-RATE * dt);
    for (const o of this.list) {
      let target = 1;
      if (Math.abs(o.cx - focus.x) < RANGE + o.r && Math.abs(o.cz - focus.z) < RANGE + o.r) {
        _box.copy(o.box);
        _box.min.x -= PAD_X; _box.max.x += PAD_X; _box.min.z -= PAD_Z; _box.max.z += PAD_Z;
        if (segmentHits(cam, _b.set(focus.x, focus.y + 0.5, focus.z), _box)
          || segmentHits(cam, _b.set(focus.x, focus.y + 1.7, focus.z), _box)) target = FADED;
      }
      if (target === 1 && o.alpha >= 1) continue;
      o.alpha += (target - o.alpha) * k;
      if (target === 1 && o.alpha > 0.985) o.alpha = 1;
      this.apply(o);
    }
  }

  /** Restores every original material and disposes the fade clones. Call before disposing the world. */
  clear() {
    for (const o of this.list) { o.alpha = 1; this.apply(o); }
    this.list = [];
    for (const m of this.warm) (m.material as THREE.Material).dispose();
    this.warm = [];
  }

  private warm: THREE.Mesh[] = [];
  /**
   * Phase 10A perf: one fade clone per distinct occluder material on a proxy mesh (not in the scene), for the
   * run pre-warm (game/perf.ts). Fading switches to the transparent program variant; compiled here, the
   * first fade does not stall on the shader compiler. The clones live until clear(), so the programs stay.
   */
  warmProxies(): THREE.Object3D[] {
    const seen = new Set<THREE.Material>();
    for (const o of this.list) for (const m of o.meshes) {
      for (const base of Array.isArray(m.material) ? m.material : [m.material]) {
        if (seen.has(base)) continue;
        seen.add(base);
        const fade = base.clone();
        fade.transparent = true;
        fade.depthWrite = false;
        const proxy = new THREE.Mesh(m.geometry, fade);
        proxy.receiveShadow = m.receiveShadow;
        this.warm.push(proxy);
      }
    }
    return this.warm;
  }

  private apply(o: Occluder) {
    if (o.alpha >= 1) {
      if (!o.mats) return;
      o.meshes.forEach((m, i) => {
        const mats = o.mats![i];
        m.material = Array.isArray(m.material) ? mats.map((x) => x.base) : mats[0].base;
        for (const x of mats) x.fade.dispose();
      });
      o.mats = null;
      return;
    }
    if (!o.mats) {
      o.mats = o.meshes.map((m) => {
        const list = Array.isArray(m.material) ? m.material : [m.material];
        const mats = list.map((base) => {
          const fade = base.clone();
          fade.transparent = true;
          fade.depthWrite = false;
          return { base, fade };
        });
        m.material = Array.isArray(m.material) ? mats.map((x) => x.fade) : mats[0].fade;
        return mats;
      });
    }
    for (const mats of o.mats) for (const x of mats) x.fade.opacity = x.base.opacity * o.alpha;
  }
}

/** Segment a -> b against an AABB (slab test). */
function segmentHits(a: THREE.Vector3, b: THREE.Vector3, box: THREE.Box3): boolean {
  _dir.subVectors(b, a);
  let t0 = 0, t1 = 1;
  for (const ax of ['x', 'y', 'z'] as const) {
    const d = _dir[ax], o = a[ax];
    const lo = box.min[ax], hi = box.max[ax];
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return false;
      continue;
    }
    let ta = (lo - o) / d, tb = (hi - o) / d;
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}
