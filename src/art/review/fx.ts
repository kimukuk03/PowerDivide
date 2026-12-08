import * as THREE from 'three';
import type { RigFxSink } from '../../robot/contract';

/**
 * Phase 6.1 review page: a tiny world-effects sink so the preview shows what the game shows when
 * armour breaks / welds back / the frame sparks / overdrive arcs (the game wires rig.fx to its own
 * effects system; the review page had none, so plates just blinked in and out).
 * Particles only, no sound. Hard cap on live particles.
 */
interface P {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  age: number;
  kind: 'spark' | 'debris' | 'flash' | 'smoke';
  size: number;
}

const MAX = 500;
const GRAV = 9;

export class ReviewFx implements RigFxSink {
  readonly detail = 1;
  private list: P[] = [];
  private box = new THREE.BoxGeometry(1, 1, 1);
  private sphere = new THREE.SphereGeometry(1, 8, 6);
  private group = new THREE.Group();

  constructor(scene: THREE.Scene) {
    this.group.name = 'review-fx';
    scene.add(this.group);
  }

  private add(kind: P['kind'], pos: THREE.Vector3, color: number, size: number, life: number, vel: THREE.Vector3) {
    if (this.list.length >= MAX) this.kill(0);
    const glow = kind === 'spark' || kind === 'flash';
    const mat = glow
      ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending })
      : new THREE.MeshStandardMaterial({ color, roughness: kind === 'smoke' ? 1 : 0.6, transparent: kind === 'smoke', opacity: kind === 'smoke' ? 0.55 : 1, depthWrite: kind !== 'smoke' });
    const mesh = new THREE.Mesh(kind === 'smoke' || kind === 'flash' ? this.sphere : this.box, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(size);
    if (kind === 'spark') mesh.scale.set(size * 0.5, size * 0.5, size * 2.2);
    this.group.add(mesh);
    this.list.push({ mesh, vel, life, age: 0, kind, size });
  }

  private kill(i: number) {
    const p = this.list[i];
    p.mesh.removeFromParent();
    (p.mesh.material as THREE.Material).dispose();
    this.list.splice(i, 1);
  }

  sparks(pos: THREE.Vector3, count: number, color = 0xffd070, speed = 3) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random()));
      this.add('spark', pos, color, 0.035, 0.45 + Math.random() * 0.35, v);
    }
  }

  debris(pos: THREE.Vector3, count: number, color: number, speed = 3) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() + 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.4 + 0.6 * Math.random()));
      this.add('debris', pos, color, 0.06, 1.2, v);
    }
  }

  flash(pos: THREE.Vector3, color = 0xffffff, size = 0.4, life = 0.12) {
    this.add('flash', pos, color, size, Math.max(0.15, life), new THREE.Vector3());
  }

  smoke(pos: THREE.Vector3, count: number) {
    for (let i = 0; i < count; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.6 + Math.random() * 0.4, (Math.random() - 0.5) * 0.3);
      this.add('smoke', pos, 0x3a3a3a, 0.12, 2.2, v);
    }
  }

  sound() { /* the review page is silent */ }

  update(dt: number) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.kill(i);
        continue;
      }
      const k = p.age / p.life;
      const m = p.mesh;
      const mat = m.material as THREE.MeshBasicMaterial;
      if (p.kind === 'spark' || p.kind === 'debris') {
        p.vel.y -= GRAV * dt;
        m.position.addScaledVector(p.vel, dt);
        if (m.position.y < 0.02) { m.position.y = 0.02; p.vel.multiplyScalar(0.3); p.vel.y = Math.abs(p.vel.y); }
        if (p.kind === 'spark') {
          m.lookAt(m.position.x + p.vel.x, m.position.y + p.vel.y, m.position.z + p.vel.z);
          mat.opacity = 1 - k;
        }
      } else if (p.kind === 'smoke') {
        m.position.addScaledVector(p.vel, dt);
        m.scale.setScalar(p.size * (1 + 2.5 * k));
        mat.opacity = 0.55 * (1 - k);
      } else {
        m.scale.setScalar(p.size * (1 + k));
        mat.opacity = 1 - k;
      }
    }
  }

  clear() {
    while (this.list.length) this.kill(this.list.length - 1);
  }
}
