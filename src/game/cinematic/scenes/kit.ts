import * as THREE from 'three';
import { angleDiff, disposeObject } from '../../../core/utils';
import type { RobotRig } from '../../../robot/rig';
import type { Game } from '../../game';
import type { CineHost } from '../types';

/**
 * Phase 9 cutscene helpers (cinematic group): timing curves, camera poses / blends, first-person
 * head camera, set dressing (sky dome, scrap heaps) that lives only while a scene runs, and hiding
 * the gameplay world's robots / wrecks / loose parts around a set (restored by `restore()`).
 */

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0..1 progress of `t` through [a, b]. */
export const seg = (t: number, a: number, b: number) => clamp01((t - a) / Math.max(1e-6, b - a));
export const smooth = (k: number) => { k = clamp01(k); return k * k * (3 - 2 * k); };
export const easeOut = (k: number) => { k = clamp01(k); return 1 - (1 - k) * (1 - k); };
export const easeIn = (k: number) => { k = clamp01(k); return k * k; };
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** Angle lerp along the short way round. */
export const lerpA = (a: number, b: number, k: number) => a + angleDiff(a, b) * k;
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const yawTo = (fx: number, fz: number, tx: number, tz: number) => Math.atan2(tx - fx, tz - fz);
/** True once when `t` crosses `at` this frame (dt = frame step). */
export const crossed = (t: number, dt: number, at: number) => t >= at && t - dt < at;

/** A camera pose (world): position, look-at point, vertical fov (deg), roll (rad). */
export interface Shot { pos: THREE.Vector3; look: THREE.Vector3; fov: number; roll: number }
export const shot = (pos: THREE.Vector3, look: THREE.Vector3, fov = 50, roll = 0): Shot => ({ pos, look, fov, roll });

const _bp = new THREE.Vector3(), _bl = new THREE.Vector3();
/** Sends the blend a -> b at k (0..1, already eased) to the host camera. */
export function camBlend(host: CineHost, a: Shot, b: Shot, k: number) {
  _bp.copy(a.pos).lerp(b.pos, k);
  _bl.copy(a.look).lerp(b.look, k);
  host.camera(_bp, _bl, lerp(a.fov, b.fov, k), lerp(a.roll, b.roll, k));
}
export function camShot(host: CineHost, s: Shot) { host.camera(s.pos, s.look, s.fov, s.roll); }

/**
 * The gameplay camera's pose for the player at `at` (the quarter view the game will snap to when the
 * scene ends), so a scene can blend into it without a cut.
 */
export function quarterShot(g: Game, at: THREE.Vector3): Shot {
  g.camera.snapTo(at);
  const cam = g.camera.camera as THREE.PerspectiveCamera;
  return shot(cam.position.clone(), V(at.x, 1, at.z), cam.isPerspectiveCamera ? cam.fov : 40, 0);
}

/** Eye point of a rig (head node + a little forward / up), world. */
export function eyeOf(rig: RobotRig, out: THREE.Vector3, fwd = 0.16, up = 0.08): THREE.Vector3 {
  rig.root.updateMatrixWorld(true);
  rig.head.getWorldPosition(out);
  _f.set(0, 0, 1).applyQuaternion(rig.head.getWorldQuaternion(_q));
  out.addScaledVector(_f, fwd);
  out.y += up;
  return out;
}
const _q = new THREE.Quaternion(), _f = new THREE.Vector3();

/** Weld sparks + an occasional blue-white glint at `p` (call every frame while welding). */
export function weldFx(g: Game, p: THREE.Vector3, rate = 1) {
  if (Math.random() < 0.45 * rate) g.effects.sparks(p, 2, Math.random() < 0.3 ? 0xffffff : 0xffd070, 2.8);
  if (Math.random() < 0.12 * rate) g.effects.glint(p, 0xbfe8ff, 0.22, 0.07);
}

/** A fast glowing round flying from -> to (bullet / bolt), visual only. */
export function tracer(g: Game, from: THREE.Vector3, to: THREE.Vector3, color = 0xffd080, life = 0.09) {
  g.effects.energyMote(from, to, color, life);
}

/** Hand point of an arm (wrist), world; falls back to the arm's muzzle / socket. */
export function handOf(rig: RobotRig, slot: 'armL' | 'armR', out: THREE.Vector3): THREE.Vector3 {
  const w = rig.model(slot)?.arm?.wrist;
  if (w) { rig.root.updateMatrixWorld(true); return w.localToWorld(out.set(0, -0.13, 0)); }
  return rig.muzzleWorld(slot, out);
}

// ------------------------------------------------------------------ set dressing

/**
 * Everything a scene adds to the world (sky dome, props, vehicles): one group, removed and disposed
 * by `dispose()`. The host does not know about it, so every scene disposes its Set.
 */
export class SetDressing {
  readonly root = new THREE.Group();
  private sky: THREE.Mesh | null = null;
  constructor(g: Game) {
    this.root.name = 'cine-set';
    g.world.add(this.root);
  }

  add<T extends THREE.Object3D>(o: T): T { this.root.add(o); return o; }

  /** Gradient sky dome (horizon -> zenith) that follows the camera; fog-free. */
  skyDome(horizon: number, zenith: number, ground = horizon): THREE.Mesh {
    if (this.sky) { this.sky.removeFromParent(); disposeObject(this.sky); }
    const geo = new THREE.SphereGeometry(300, 24, 12);
    const col: number[] = [];
    const h = new THREE.Color(horizon), z = new THREE.Color(zenith), gr = new THREE.Color(ground), c = new THREE.Color();
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 300;
      if (y >= 0) c.copy(h).lerp(z, Math.pow(y, 0.6)); else c.copy(h).lerp(gr, Math.min(1, -y * 4));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -10;
    m.frustumCulled = false;
    this.sky = m;
    this.root.add(m);
    return m;
  }

  /** Keep the sky centred on the camera (call after host.camera). */
  follow(cam: THREE.Camera) { if (this.sky) this.sky.position.copy(cam.position); }

  /**
   * A heap of scrap: stacked, tilted boxes / slabs / pipes in rusty tones, roughly a cone of radius r
   * and height h at (x, z). Deterministic per seed. Visual only (no collider).
   */
  scrapHeap(x: number, z: number, r: number, h: number, seed = 1): THREE.Group {
    const grp = new THREE.Group();
    let s = seed * 9301 + 49297;
    const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const tones = [0x4a3e32, 0x5a4a38, 0x3e3832, 0x6a5440, 0x4c4640, 0x584c3c, 0x7a5a3a];
    const mats = tones.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0.35 }));
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
    const n = Math.round(14 + r * h * 4);
    for (let i = 0; i < n; i++) {
      const lvl = rnd();
      const y = lvl * h * 0.92;
      const rr = (1 - lvl) * r * Math.sqrt(rnd());
      const a = rnd() * Math.PI * 2;
      const isPipe = rnd() < 0.25;
      const m = new THREE.Mesh(isPipe ? cyl : box, mats[Math.floor(rnd() * mats.length)]);
      const sz = 0.35 + rnd() * (1 - lvl * 0.6) * 1.1;
      if (isPipe) m.scale.set(0.18 + rnd() * 0.2, sz * 2.2, 0.18 + rnd() * 0.2);
      else m.scale.set(sz * (0.6 + rnd()), sz * (0.25 + rnd() * 0.5), sz * (0.6 + rnd()));
      m.position.set(Math.cos(a) * rr, y + m.scale.y * 0.3, Math.sin(a) * rr);
      m.rotation.set((rnd() - 0.5) * 1.2, rnd() * 6.28, (rnd() - 0.5) * 1.2);
      m.castShadow = true;
      m.receiveShadow = true;
      grp.add(m);
    }
    grp.position.set(x, 0, z);
    this.root.add(grp);
    return grp;
  }

  /** Simple workbench with a few plates / tools on it. */
  bench(x: number, z: number, yaw: number): THREE.Group {
    const grp = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a4a3a, roughness: 0.9, metalness: 0.2 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x7a7468, roughness: 0.6, metalness: 0.6 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.9), wood);
    top.position.y = 0.92;
    grp.add(top);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), steel);
      leg.position.set(sx * 1.0, 0.45, sz * 0.38);
      grp.add(leg);
    }
    for (let i = 0; i < 3; i++) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.4), steel);
      p.position.set(-0.6 + i * 0.55, 1.0 + i * 0.01, (i % 2) * 0.1);
      p.rotation.y = i * 0.4;
      grp.add(p);
    }
    grp.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    grp.position.set(x, 0, z);
    grp.rotation.y = yaw;
    this.root.add(grp);
    return grp;
  }

  /** A warm hanging work lamp (bulb + point light). */
  lamp(x: number, y: number, z: number, color = 0xffc070, intensity = 6, dist = 9): THREE.PointLight {
    const l = new THREE.PointLight(color, intensity, dist, 1.6);
    l.position.set(x, y, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshBasicMaterial({ color }));
    l.add(bulb);
    this.root.add(l);
    return l;
  }

  dispose() {
    this.root.removeFromParent();
    disposeObject(this.root);
    this.sky = null;
  }
}

// ------------------------------------------------------------------ hiding the gameplay world around a set

/**
 * Hides real NPC bodies, wrecks and loose part pickups within r of (x, z) for the scene. NPCs are
 * hidden through `rig.body` (the game's render culling rewrites `rig.root.visible` every frame).
 * `restore()` shows everything again (idempotent).
 */
export class Hider {
  private items: THREE.Object3D[] = [];
  constructor(private g: Game) {}

  around(x: number, z: number, r: number, what: { npcs?: boolean; wrecks?: boolean; parts?: boolean; except?: THREE.Object3D[] } = {}) {
    const g = this.g, near = (p: THREE.Vector3) => Math.hypot(p.x - x, p.z - z) < r;
    const hide = (o: THREE.Object3D) => { if (o.visible && !what.except?.includes(o)) { o.visible = false; this.items.push(o); } };
    if (what.npcs !== false) for (const e of g.enemies) if (e.alive && near(e.pos)) hide(e.rig.body);
    if (what.wrecks !== false) for (const w of g.wrecks.list) if (near(w.pos)) hide(w.rig.root);
    if (what.parts !== false) for (const p of g.pickups.parts) if (near(p.pos)) hide(p.group);
    // painted floor labels / loot rings are gameplay UI in the world: not part of the story
    for (const p of g.pickups.parts) if (near(p.pos)) p.group.traverse((o) => { if ((o as THREE.Mesh).geometry instanceof THREE.RingGeometry) hide(o); });
    for (const o of g.world.children) {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !near(m.position)) continue;
      const mat = m.material as THREE.MeshBasicMaterial;
      if (m.geometry instanceof THREE.RingGeometry || (mat?.map instanceof THREE.CanvasTexture && m.position.y < 0.1)) hide(m);
    }
  }

  restore() {
    for (const o of this.items) o.visible = true;
    this.items = [];
  }
}
