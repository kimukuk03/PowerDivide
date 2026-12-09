import * as THREE from 'three';

/**
 * Lightweight particle effects: sparks, metal debris, muzzle flashes, rings.
 * Geometries/materials are shared and never disposed per particle; particle count is capped.
 */
interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  bounce: boolean;
  baseScale: number;
  grow: number;
  init: THREE.Vector3;
  /**
   * Shared stepped-fade materials (opacity from..0 in FADE_STEPS steps): the particle swaps its
   * material by age, so fading never allocates a material per effect.
   */
  steps?: THREE.Material[];
  /** Smoke puff (counted against MAX_SMOKE). */
  smoke?: boolean;
  /** Horizontal drag for puffs (1/s, 0 = none). */
  drag?: number;
}

/** Look of a continuous beam (see Effects.beam). */
export interface BeamLook {
  /** Outer glow colour. */
  color: number;
  /** Inner core colour. */
  coreColor: number;
  /** Core radius (m). */
  width: number;
  /** Glow radius (m). */
  glowWidth: number;
  /** Glow opacity 0..1. */
  glowOpacity: number;
  /** Radius of the glowing blob at the impact end (0 = none). */
  tipSize: number;
}

interface Beam {
  group: THREE.Group;
  core: THREE.Mesh;
  glow: THREE.Mesh;
  tip: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  glowMat: THREE.MeshBasicMaterial;
  tipMat: THREE.MeshBasicMaterial;
  touched: boolean;
  idle: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpV3 = new THREE.Vector3();

const MAX_PARTICLES = 450;
/** Smoke puffs alive at once (subset of MAX_PARTICLES). */
const MAX_SMOKE = 90;
/** Fade steps for shared fading materials. */
const FADE_STEPS = 8;
/** Pooled particle meshes kept for reuse. */
const POOL_MAX = 500;

export class Effects {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private box = new THREE.BoxGeometry(1, 1, 1);
  private sphere = new THREE.SphereGeometry(1, 8, 6);
  private smoothSphere = new THREE.SphereGeometry(1, 20, 14);
  private ring = new THREE.RingGeometry(0.8, 1, 32);
  /** Thin ring whose OUTER radius is exactly 1 (scaled to the blast radius). */
  private thinRing = new THREE.RingGeometry(0.93, 1, 48);
  private beamCyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  private mats = new Map<string, THREE.Material>();
  private fades = new Map<string, THREE.Material[]>();
  private beams = new Map<object, Beam>();
  /** Reused particle meshes (geometry / material reassigned on take). */
  private pool: THREE.Mesh[] = [];
  private smokeCount = 0;

  constructor(scene: THREE.Scene) {
    this.group.userData.sharedResources = true;
    scene.add(this.group);
  }

  private mat(color: number, kind: 'basic' | 'std' | 'ring' | 'glow'): THREE.Material {
    const key = `${kind}:${color}`;
    let m = this.mats.get(key);
    if (!m) {
      if (kind === 'std') m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.5 });
      else if (kind === 'ring') m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
      else if (kind === 'glow') m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      else m = new THREE.MeshBasicMaterial({ color });
      this.mats.set(key, m);
    }
    return m;
  }

  /** Shared fading materials for a colour: opacity `from` .. ~0 in FADE_STEPS steps. */
  private fade(color: number, from: number, additive: boolean, doubleSide = false): THREE.Material[] {
    const key = `${color}:${from}:${additive ? 1 : 0}:${doubleSide ? 1 : 0}`;
    let arr = this.fades.get(key);
    if (!arr) {
      arr = [];
      for (let i = 0; i < FADE_STEPS; i++) {
        arr.push(new THREE.MeshBasicMaterial({
          color, transparent: true, opacity: from * (1 - i / FADE_STEPS), depthWrite: false,
          blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
          side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
        }));
      }
      this.fades.set(key, arr);
    }
    return arr;
  }

  /** A particle mesh from the pool (transform reset, no shadows). */
  private take(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const m = this.pool.pop() ?? new THREE.Mesh();
    m.geometry = geo;
    m.material = mat;
    m.position.set(0, 0, 0);
    m.rotation.set(0, 0, 0);
    m.scale.set(1, 1, 1);
    m.castShadow = false;
    m.visible = true;
    return m;
  }

  private add(p: Omit<Particle, 'maxLife' | 'init'>) {
    if (this.particles.length >= MAX_PARTICLES) this.kill(this.particles.shift()!);
    p.mesh.userData.sharedResources = true;
    this.group.add(p.mesh);
    if (p.smoke) this.smokeCount++;
    this.particles.push({ ...p, maxLife: p.life, init: p.mesh.scale.clone() });
  }

  /** Phase 5: a glowing mote flying from `from` to `to` in `life` seconds (battery absorb stream). */
  energyMote(from: THREE.Vector3, to: THREE.Vector3, color = 0x40e0ff, life = 0.35) {
    const m = this.take(this.sphere, this.mat(color, 'glow'));
    m.position.copy(from);
    m.position.x += (Math.random() - 0.5) * 0.3;
    m.position.z += (Math.random() - 0.5) * 0.3;
    m.scale.setScalar(0.07 + Math.random() * 0.05);
    const v = new THREE.Vector3().subVectors(to, m.position).multiplyScalar(1 / life);
    this.add({ mesh: m, vel: v, spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
  }

  sparks(pos: THREE.Vector3, count: number, color = 0xffd060, speed = 7) {
    for (let i = 0; i < count; i++) {
      const m = this.take(this.box, this.mat(color, 'basic'));
      m.position.copy(pos);
      const s = 0.05 + Math.random() * 0.05;
      m.scale.set(s, s, s * 3);
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize()
        .multiplyScalar(speed * (0.4 + Math.random() * 0.8));
      this.add({ mesh: m, vel: v, spin: new THREE.Vector3(9, 9, 0), life: 0.25 + Math.random() * 0.25, gravity: 18, bounce: false, baseScale: 1, grow: 0 });
    }
  }

  debris(pos: THREE.Vector3, count: number, color: number, speed = 6) {
    for (let i = 0; i < count; i++) {
      const m = this.take(this.box, this.mat(color, 'std'));
      m.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, Math.random() * 0.6, (Math.random() - 0.5) * 0.6));
      const s = 0.1 + Math.random() * 0.22;
      m.scale.set(s, s * (0.5 + Math.random()), s);
      m.castShadow = true;
      const v = new THREE.Vector3(Math.random() - 0.5, 0.6 + Math.random(), Math.random() - 0.5).normalize()
        .multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      const spin = new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10);
      this.add({ mesh: m, vel: v, spin, life: 1.4 + Math.random() * 0.8, gravity: 20, bounce: true, baseScale: 1, grow: 0 });
    }
  }

  flash(pos: THREE.Vector3, color = 0xfff0a0, size = 0.35, life = 0.06) {
    const m = this.take(this.sphere, this.mat(color, 'basic'));
    m.position.copy(pos);
    m.scale.setScalar(size);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
  }

  /** Expanding flat ring on the ground (shockwave / absorb pulse). */
  ringPulse(pos: THREE.Vector3, color: number, radius: number, life = 0.35) {
    const m = this.take(this.ring, this.mat(color, 'ring'));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.06, pos.z);
    m.scale.setScalar(radius * 0.3);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: radius * 0.3, grow: radius * 0.7 });
  }

  private kill(p: Particle) {
    this.group.remove(p.mesh);
    if (p.smoke) this.smokeCount--;
    if (this.pool.length < POOL_MAX) this.pool.push(p.mesh);
  }

  /**
   * Blaster-style explosion. The thin boundary ring and the shockwave both end at EXACTLY
   * `radius`, so what the player sees is the damage area.
   */
  explosion(pos: THREE.Vector3, radius: number, color = 0xb060ff) {
    const c = pos.clone();
    // bright core + coloured dome
    this.flash(c, 0xffffff, radius * 0.28, 0.08);
    this.glowBurst(c, color, radius * 0.25, radius * 0.75, 0.22);
    // exact damage boundary (fixed size, fades) + expanding shockwave
    this.blastRing(c, color, radius, 0.4);
    this.ringPulse(c, 0xe0b0ff, radius, 0.28);
    this.sparks(c, 18, color, 9);
    this.sparks(c, 8, 0xffffff, 6);
  }

  /** Fading ground ring at a fixed radius (outer edge = radius exactly). */
  blastRing(pos: THREE.Vector3, color: number, radius: number, life = 0.4) {
    const steps = this.fade(color, 0.9, true, true);
    const m = this.take(this.thinRing, steps[0]);
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.07, pos.z);
    m.scale.setScalar(radius);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: radius, grow: 0, steps });
  }

  /** Additive sphere that grows from r0 to r1 while fading out. */
  glowBurst(pos: THREE.Vector3, color: number, r0: number, r1: number, life = 0.2) {
    const steps = this.fade(color, 0.8, true);
    const m = this.take(this.smoothSphere, steps[0]);
    m.position.copy(pos);
    m.scale.setScalar(r0);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: r0, grow: r1 - r0, steps });
  }

  // ---------------------------------------------------------------- Phase 6 conventional weapons
  /**
   * Gun muzzle flash: white core + a short additive streak along `dir` + two small side petals.
   * `size` 1 = rivet gun, ~1.7 = autocannon.
   */
  muzzleFlash(pos: THREE.Vector3, dir: THREE.Vector3, size = 1, color = 0xffc860) {
    this.flash(pos, 0xfff4d0, 0.12 * size, 0.045);
    const d = tmpV.set(dir.x, 0, dir.z);
    if (d.lengthSq() < 1e-6) d.set(0, 0, 1);
    d.normalize();
    const streak = this.take(this.sphere, this.mat(color, 'glow'));
    streak.quaternion.setFromUnitVectors(FWD, d);
    streak.position.copy(pos).addScaledVector(d, 0.16 * size);
    streak.scale.set(0.09 * size, 0.09 * size, 0.3 * size);
    this.add({ mesh: streak, vel: d.clone().multiplyScalar(2), spin: new THREE.Vector3(), life: 0.055, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
    for (const sgn of [1, -1]) {
      const petal = this.take(this.sphere, this.mat(color, 'glow'));
      tmpV2.set(d.z * sgn, 0, -d.x * sgn).addScaledVector(d, 0.8).normalize();
      petal.quaternion.setFromUnitVectors(FWD, tmpV2);
      petal.position.copy(pos).addScaledVector(tmpV2, 0.08 * size);
      petal.scale.set(0.05 * size, 0.05 * size, 0.14 * size);
      this.add({ mesh: petal, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0.045, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
    }
  }

  /** Grey smoke puffs that rise, grow and fade (capped at MAX_SMOKE alive). Also the RigFxSink smoke. */
  smoke(pos: THREE.Vector3, count: number, size = 0.22, color = 0x5c5854, rise = 0.9, opacity = 0.5) {
    const steps = this.fade(color, opacity, false);
    for (let i = 0; i < count; i++) {
      if (this.smokeCount >= MAX_SMOKE) return;
      const m = this.take(this.smoothSphere, steps[0]);
      m.position.copy(pos);
      m.position.x += (Math.random() - 0.5) * size;
      m.position.z += (Math.random() - 0.5) * size;
      const s = size * (0.7 + Math.random() * 0.5);
      m.scale.setScalar(s);
      const v = new THREE.Vector3((Math.random() - 0.5) * 0.8, rise * (0.6 + Math.random() * 0.6), (Math.random() - 0.5) * 0.8);
      this.add({ mesh: m, vel: v, spin: new THREE.Vector3(), life: 0.55 + Math.random() * 0.45, gravity: 0, bounce: false, baseScale: s, grow: s * 1.6, steps, smoke: true, drag: 1.5 });
    }
  }

  /** Small dark metal fragments (no shadows): shell bits, plate chips. */
  fragments(pos: THREE.Vector3, count: number, color = 0x3a3836, speed = 6) {
    for (let i = 0; i < count; i++) {
      const m = this.take(this.box, this.mat(color, 'std'));
      m.position.copy(pos);
      const s = 0.04 + Math.random() * 0.08;
      m.scale.set(s, s * (0.3 + Math.random() * 0.5), s * (0.8 + Math.random()));
      const v = new THREE.Vector3(Math.random() - 0.5, 0.3 + Math.random() * 0.9, Math.random() - 0.5).normalize()
        .multiplyScalar(speed * (0.5 + Math.random() * 0.7));
      const spin = new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14);
      this.add({ mesh: m, vel: v, spin, life: 0.7 + Math.random() * 0.5, gravity: 20, bounce: true, baseScale: 1, grow: 0 });
    }
  }

  /** Ejected rivet / shell casing: a small brass piece kicked out sideways (side +1 = left of `dir`). */
  casing(pos: THREE.Vector3, dir: THREE.Vector3, side: number, big = false) {
    const m = this.take(this.box, this.mat(big ? 0xa08040 : 0xc0a050, 'std'));
    m.position.copy(pos);
    const s = big ? 0.07 : 0.04;
    m.scale.set(s, s, s * 2.4);
    const v = new THREE.Vector3(dir.z * side, 0, -dir.x * side).multiplyScalar(2 + Math.random() * 1.5)
      .addScaledVector(dir, -0.8);
    v.y = 2.5 + Math.random() * 1.5;
    this.add({ mesh: m, vel: v, spin: new THREE.Vector3(12, 4, 8), life: 0.9, gravity: 20, bounce: true, baseScale: 1, grow: 0 });
  }

  /** Melee impact: dust puffs + chips. heavy = hammer / ground slam. */
  impactDust(pos: THREE.Vector3, heavy = false, chipColor = 0x4a4540) {
    this.smoke(pos, heavy ? 6 : 2, heavy ? 0.35 : 0.16, 0x7d7262, heavy ? 1.2 : 0.7, heavy ? 0.55 : 0.4);
    this.fragments(pos, heavy ? 6 : 2, chipColor, heavy ? 6 : 4);
  }

  /**
   * Autocannon shell detonation: fireball, smoke, metal fragments. The fading ground ring and the
   * dust shockwave both end at EXACTLY `radius` (= the real damage radius).
   */
  shellBlast(pos: THREE.Vector3, radius: number) {
    const c = tmpV3.copy(pos);
    this.flash(c, 0xfff0c0, radius * 0.22, 0.07);
    this.glowBurst(c, 0xff7a20, radius * 0.18, radius * 0.55, 0.24);
    this.glowBurst(c, 0xffd060, radius * 0.1, radius * 0.3, 0.12);
    this.blastRing(c, 0xff9a40, radius, 0.45);
    this.ringPulse(c, 0xb8a888, radius, 0.3);
    this.sparks(c, 12, 0xffc060, 9);
    this.fragments(c, 6, 0x34312e, 8);
    const y = c.y;
    c.y = Math.max(0.3, y);
    this.smoke(c, 5, radius * 0.22, 0x4a4642, 1.4, 0.6);
    c.y = y;
  }

  /** Small additive glow that shrinks out (orb trails, lens glints). */
  glint(pos: THREE.Vector3, color: number, size: number, life = 0.15) {
    const m = this.take(this.sphere, this.mat(color, 'glow'));
    m.position.copy(pos);
    m.scale.setScalar(size);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
  }

  /**
   * Draws (or moves) the persistent beam owned by `owner` from `from` to `to`.
   * Call it EVERY fixed step while the beam is on: a beam that wasn't refreshed during a step is
   * hidden automatically at the end of that step, and freed after a short idle period, so a
   * beam can never stay visible after its weapon stops updating. One beam per owner object.
   */
  beam(owner: object, from: THREE.Vector3, to: THREE.Vector3, look: BeamLook) {
    let b = this.beams.get(owner);
    if (!b) {
      const coreMat = new THREE.MeshBasicMaterial({ color: look.coreColor, depthWrite: false });
      const glowMat = new THREE.MeshBasicMaterial({ color: look.color, transparent: true, opacity: look.glowOpacity, blending: THREE.AdditiveBlending, depthWrite: false });
      const tipMat = new THREE.MeshBasicMaterial({ color: look.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      const core = new THREE.Mesh(this.beamCyl, coreMat);
      const glow = new THREE.Mesh(this.beamCyl, glowMat);
      const tip = new THREE.Mesh(this.smoothSphere, tipMat);
      const group = new THREE.Group();
      group.add(core, glow, tip);
      group.traverse((o) => { o.userData.sharedResources = true; });
      this.group.add(group);
      b = { group, core, glow, tip, coreMat, glowMat, tipMat, touched: false, idle: 0 };
      this.beams.set(owner, b);
    }
    const len = Math.max(0.01, from.distanceTo(to));
    tmpV.subVectors(to, from).normalize();
    for (const m of [b.core, b.glow]) {
      m.position.copy(from).add(to).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(UP, tmpV);
    }
    b.core.scale.set(look.width, len, look.width);
    b.glow.scale.set(look.glowWidth, len, look.glowWidth);
    b.tip.position.copy(to);
    b.tip.scale.setScalar(look.tipSize);
    b.tip.visible = look.tipSize > 0;
    b.coreMat.color.setHex(look.coreColor);
    b.glowMat.color.setHex(look.color);
    b.glowMat.opacity = look.glowOpacity;
    b.tipMat.color.setHex(look.color);
    b.group.visible = true;
    b.touched = true;
  }

  /** Hides and frees the beam owned by `owner` immediately (weapon stopped / swapped). */
  hideBeam(owner: object) {
    const b = this.beams.get(owner);
    if (!b) return;
    this.freeBeam(b);
    this.beams.delete(owner);
  }

  /** Number of live beam objects (debug / leak checks). */
  get beamCount() { return this.beams.size; }

  private freeBeam(b: Beam) {
    this.group.remove(b.group);
    b.coreMat.dispose();
    b.glowMat.dispose();
    b.tipMat.dispose();
  }

  update(dt: number) {
    for (const [owner, b] of this.beams) {
      if (!b.touched) {
        b.group.visible = false;
        b.idle += dt;
        if (b.idle > 1) { this.freeBeam(b); this.beams.delete(owner); }
      } else b.idle = 0;
      b.touched = false;
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.kill(p);
        this.particles.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      if (p.steps) {
        const mat = p.steps[Math.min(FADE_STEPS - 1, Math.floor(t * FADE_STEPS))];
        if (p.mesh.material !== mat) p.mesh.material = mat;
      }
      if (p.drag) {
        const k = Math.exp(-p.drag * dt);
        p.vel.x *= k;
        p.vel.z *= k;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spin.x * dt;
      p.mesh.rotation.y += p.spin.y * dt;
      p.mesh.rotation.z += p.spin.z * dt;
      if (p.mesh.position.y < 0.05 && p.vel.y < 0) {
        if (p.bounce) {
          p.mesh.position.y = 0.05;
          p.vel.y *= -0.35;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
          p.spin.multiplyScalar(0.6);
        } else {
          p.life = 0;
        }
      }
      if (p.grow > 0) {
        p.mesh.scale.setScalar(p.baseScale + p.grow * t);
      } else if (p.steps) {

        // fading particles keep their size (e.g. exact blast-radius rings)
      } else if (!p.bounce && t > 0.5) {
        // sparks / flashes shrink out
        const k = Math.max(0.01, 1 - (t - 0.5) * 2);
        p.mesh.scale.copy(p.init).multiplyScalar(k);
      } else if (p.bounce && p.life < 0.3) {
        p.mesh.scale.multiplyScalar(0.9);
      }
    }
  }

  /**
   * Phase 10A perf: spawns one of every effect kind at `at` (out of sight) so its shared materials, fade
   * steps and geometries exist when the game pre-compiles the scene (game.ts prewarm). Call clear()
   * right after: the meshes go back to the pool (pool warm-up), the cached materials stay.
   */
  warmUp(at: THREE.Vector3) {
    const d = new THREE.Vector3(0, 0, 1), owner = {};
    this.energyMote(at, at); this.sparks(at, 1); this.debris(at, 1, 0x808080); this.flash(at); this.ringPulse(at, 0xffffff, 1);
    this.explosion(at, 1); this.blastRing(at, 0xffffff, 1); this.glowBurst(at, 0xffffff, 0.2, 1); this.muzzleFlash(at, d);
    this.smoke(at, 1); this.fragments(at, 1); this.casing(at, d, 1); this.casing(at, d, 1, true); this.impactDust(at, true);
    this.shellBlast(at, 1); this.glint(at, 0xffffff, 0.2);
    this.beam(owner, at, at.clone().add(d), { color: 0xffffff, coreColor: 0xffffff, width: 0.05, glowWidth: 0.2, glowOpacity: 0.5, tipSize: 0.2 });
  }

  clear() {
    for (const p of this.particles) this.kill(p);
    this.particles = [];
    for (const b of this.beams.values()) this.freeBeam(b);
    this.beams.clear();
  }
}
