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
}

const MAX_PARTICLES = 450;

export class Effects {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private box = new THREE.BoxGeometry(1, 1, 1);
  private sphere = new THREE.SphereGeometry(1, 8, 6);
  private ring = new THREE.RingGeometry(0.8, 1, 32);
  private mats = new Map<string, THREE.Material>();

  constructor(scene: THREE.Scene) {
    this.group.userData.sharedResources = true;
    scene.add(this.group);
  }

  private mat(color: number, kind: 'basic' | 'std' | 'ring'): THREE.Material {
    const key = `${kind}:${color}`;
    let m = this.mats.get(key);
    if (!m) {
      if (kind === 'std') m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.5 });
      else if (kind === 'ring') m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
      else m = new THREE.MeshBasicMaterial({ color });
      this.mats.set(key, m);
    }
    return m;
  }

  private add(p: Omit<Particle, 'maxLife' | 'init'>) {
    if (this.particles.length >= MAX_PARTICLES) {
      const old = this.particles.shift()!;
      this.group.remove(old.mesh);
    }
    p.mesh.userData.sharedResources = true;
    this.group.add(p.mesh);
    this.particles.push({ ...p, maxLife: p.life, init: p.mesh.scale.clone() });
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

  update(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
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
    for (const p of this.particles) this.group.remove(p.mesh);
    this.particles = [];
  }
}
