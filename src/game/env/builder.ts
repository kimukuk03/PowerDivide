import * as THREE from 'three';
import type { PropDef } from '../../config/level';

/**
 * Phase 5/7: shape collector used by the prop builders (game/props.ts + game/env/*Props.ts).
 * Every shape gets vertex colours and is baked into the prop's frame (origin at ground level,
 * yaw = p.rot), so a whole 50 m chunk (or one tall occluder prop) merges into one lit + one glow mesh.
 */
export type Piece = THREE.BufferGeometry;

export class PropBuilder {
  private frame = new THREE.Matrix4();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);
  readonly rnd: () => number;

  constructor(p: PropDef, private lit: Piece[], private glowList: Piece[]) {
    this.frame.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.rot ?? 0, 0)), this.one);
    let seed = (Math.round(p.x * 13) * 73856093) ^ (Math.round(p.z * 7) * 19349663);
    this.rnd = () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Any geometry placed at (x, y, z) with Euler (rx, ry, rz) in 'YXZ' order (local prop frame). */
  shape(geo: THREE.BufferGeometry, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, glow = false) {
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.m.compose(this.v.set(x, y, z), this.q, this.one).premultiply(this.frame);
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(this.m);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv');
    (glow ? this.glowList : this.lit).push(g);
  }

  /** Box centred at (x, y, z). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, yaw = 0, glow = false) {
    this.shape(new THREE.BoxGeometry(w, h, d), x, y, z, 0, yaw, 0, color, glow);
  }

  /** Box with full rotation (pitch rx around local X, yaw ry, roll rz). */
  rbox(w: number, h: number, d: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, glow = false) {
    this.shape(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz, color, glow);
  }

  /** Vertical cylinder centred at (x, y, z). */
  cyl(r: number, h: number, x: number, y: number, z: number, color: number, glow = false, seg = 14, rTop = r) {
    this.shape(new THREE.CylinderGeometry(rTop, r, h, seg), x, y, z, 0, 0, 0, color, glow);
  }

  /** Horizontal cylinder along local X (after yaw). */
  hcyl(r: number, len: number, x: number, y: number, z: number, color: number, yaw = 0, glow = false, seg = 12) {
    this.shape(new THREE.CylinderGeometry(r, r, len, seg), x, y, z, 0, yaw, Math.PI / 2, color, glow);
  }

  /** Flat ring lying on the XZ plane (torus) centred at (x, y, z). */
  ring(r: number, tube: number, x: number, y: number, z: number, color: number, glow = false, seg = 32) {
    this.shape(new THREE.TorusGeometry(r, tube, 6, seg), x, y, z, Math.PI / 2, 0, 0, color, glow);
  }

  /** Flat quad on the ground (y = lift), yaw around Y. */
  flat(w: number, d: number, x: number, z: number, color: number, yaw = 0, lift = 0.045, glow = false) {
    this.shape(new THREE.PlaneGeometry(w, d), x, lift, z, -Math.PI / 2, yaw, 0, color, glow);
  }

  /** Flat disc on the ground. */
  disc(r: number, x: number, z: number, color: number, lift = 0.045, seg = 32, glow = false) {
    this.shape(new THREE.CircleGeometry(r, seg), x, lift, z, -Math.PI / 2, 0, 0, color, glow);
  }

  glowBox(w: number, h: number, d: number, x: number, y: number, z: number, color: number) {
    this.box(w, h, d, x, y, z, color, 0, true);
  }

  /** Box pitched back by `tilt` radians around local X (top leans toward -Z). */
  tiltBox(w: number, h: number, d: number, x: number, y: number, z: number, color: number, tilt: number, glow = false) {
    this.shape(new THREE.BoxGeometry(w, h, d), x, y, z, -tilt, 0, 0, color, glow);
  }

  /** Phase 10A: square beam (t x t) from local point a to b (struts, stair stringers, buttresses, rails). */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, color: number, glow = false) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    this.shape(new THREE.BoxGeometry(len, t, t), (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, 0, Math.atan2(-dz, dx), Math.asin(dy / len), color, glow);
  }
}

export const shade = (c: number, k: number) => new THREE.Color(c).multiplyScalar(k).getHex();

/** A prop builder: adds shapes for `p` to `b`. */
export type PropBuildFn = (b: PropBuilder, p: PropDef) => void;

/** Solid box in the prop's local frame (x, z = centre offset; w along local X, d along local Z). */
export interface LocalBox { x: number; z: number; w: number; d: number; h: number }

/**
 * Animated environment pieces requested by props (built once per run by game/env/runtime.ts).
 * World coordinates; visual only.
 */
export type PropAnim =
  /**
   * Cargo moving from a to b (y -> by when given: lifts / chutes). Phase 8 cargo kinds: 'core' (glowing
   * energy core), 'pulse' (energy blob racing along a conduit), 'carcass' (robot body hanging from
   * an overhead hook rail: y = rail height). Phase 9 refining stages: 'remains' (whole lower-city
   * body lying on the belt) -> 'frame' (limbs cut off, chest opened, the core still glowing inside)
   * -> 'hull' (core gone, only the metal body: furnace feed); 'limbs' (cut-off arms / legs on the
   * side belt); 'plate' belts also carry premium white parts (every third slot).
   */
  | { type: 'belt'; ax: number; az: number; bx: number; bz: number; y: number; by?: number; cargo: BeltCargo; speed: number }
  /** Phase 8: disassembly arm pivoting at (x, y, z), reaching `len` toward local +X after yaw; cuts with sparks. */
  | { type: 'arm'; x: number; y: number; z: number; yaw: number; len: number; phase: number }
  | { type: 'furnace'; x: number; z: number; r: number; h: number; mouthZ: number }
  | { type: 'crane'; x: number; z: number; rot: number; span: number; h: number }
  | { type: 'press'; x: number; z: number; rot: number; h: number; w: number }
  /**
   * Phase 9: indicator light / screen (a glowing box w x h x d, yawed). `color` while the refinery
   * runs (`blink` = flashing), `open` once it is stopped and the supply is open; `pool` = radius of a
   * warm light pool on the ground that appears with the open state.
   */
  | { type: 'beacon'; x: number; y: number; z: number; color: number; open?: number; blink?: boolean; w?: number; h?: number; d?: number; yaw?: number; pool?: number }
  /** Phase 9: dormant energy supply line on the floor from a to b; lights up (pulses a -> b) when the supply opens. */
  | { type: 'supply'; ax: number; az: number; bx: number; bz: number; y?: number };

export type BeltCargo = 'crate' | 'remains' | 'plate' | 'core' | 'pulse' | 'carcass' | 'frame' | 'hull' | 'limbs';
