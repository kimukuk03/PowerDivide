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
  /** Own (cloned) transparent material whose opacity fades to 0; disposed with the particle. */
  fadeMat?: THREE.MeshBasicMaterial;
  fadeFrom?: number;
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
const tmpV = new THREE.Vector3();

const MAX_PARTICLES = 450;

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
  private beams = new Map<object, Beam>();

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

  private add(p: Omit<Particle, 'maxLife' | 'init'>) {
    if (this.particles.length >= MAX_PARTICLES) this.kill(this.particles.shift()!);
    p.mesh.userData.sharedResources = true;
    this.group.add(p.mesh);
    this.particles.push({ ...p, maxLife: p.life, init: p.mesh.scale.clone() });
  }

  /** Phase 5: a glowing mote flying from `from` to `to` in `life` seconds (battery absorb stream). */
  energyMote(from: THREE.Vector3, to: THREE.Vector3, color = 0x40e0ff, life = 0.35) {
    const m = new THREE.Mesh(this.sphere, this.mat(color, 'glow'));
    m.position.copy(from);
    m.position.x += (Math.random() - 0.5) * 0.3;
    m.position.z += (Math.random() - 0.5) * 0.3;
    m.scale.setScalar(0.07 + Math.random() * 0.05);
    const v = new THREE.Vector3().subVectors(to, m.position).multiplyScalar(1 / life);
    this.add({ mesh: m, vel: v, spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
  }

  sparks(pos: THREE.Vector3, count: number, color = 0xffd060, speed = 7) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.box, this.mat(color, 'basic'));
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
      const m = new THREE.Mesh(this.box, this.mat(color, 'std'));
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
    const m = new THREE.Mesh(this.sphere, this.mat(color, 'basic'));
    m.position.copy(pos);
    m.scale.setScalar(size);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: 1, grow: 0 });
  }

  /** Expanding flat ring on the ground (shockwave / absorb pulse). */
  ringPulse(pos: THREE.Vector3, color: number, radius: number, life = 0.35) {
    const m = new THREE.Mesh(this.ring, this.mat(color, 'ring'));
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.06, pos.z);
    m.scale.setScalar(radius * 0.3);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: radius * 0.3, grow: radius * 0.7 });
  }

  private kill(p: Particle) {
    this.group.remove(p.mesh);
    p.fadeMat?.dispose();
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
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(this.thinRing, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.07, pos.z);
    m.scale.setScalar(radius);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: radius, grow: 0, fadeMat: mat, fadeFrom: 0.9 });
  }

  /** Additive sphere that grows from r0 to r1 while fading out. */
  glowBurst(pos: THREE.Vector3, color: number, r0: number, r1: number, life = 0.2) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
    const m = new THREE.Mesh(this.smoothSphere, mat);
    m.position.copy(pos);
    m.scale.setScalar(r0);
    this.add({ mesh: m, vel: new THREE.Vector3(), spin: new THREE.Vector3(), life, gravity: 0, bounce: false, baseScale: r0, grow: r1 - r0, fadeMat: mat, fadeFrom: 0.8 });
  }

  /** Small additive glow that shrinks out (orb trails, lens glints). */
  glint(pos: THREE.Vector3, color: number, size: number, life = 0.15) {
    const m = new THREE.Mesh(this.sphere, this.mat(color, 'glow'));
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
      if (p.fadeMat) p.fadeMat.opacity = (p.fadeFrom ?? 1) * (1 - t);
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
      } else if (p.fadeMat) {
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

  clear() {
    for (const p of this.particles) this.kill(p);
    this.particles = [];
    for (const b of this.beams.values()) this.freeBeam(b);
    this.beams.clear();
  }
}
