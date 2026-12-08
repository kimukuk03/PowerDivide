import * as THREE from 'three';

/**
 * Phase 8 boss ground telegraphs: one reusable set of flat meshes per boss (sector / ring / lane),
 * drawn on the ground in danger red (or a custom colour) and faded in by the windup progress.
 * Shapes are unit-sized and scaled, so nothing is rebuilt per attack.
 */
export class Telegraphs {
  private group = new THREE.Group();
  private sectors = new Map<number, THREE.Mesh>();
  private ring: THREE.Mesh;
  private disc: THREE.Mesh;
  private lane: THREE.Mesh;
  private mats: THREE.MeshBasicMaterial[] = [];

  constructor(world: THREE.Object3D) {
    world.add(this.group);
    const mk = (geo: THREE.BufferGeometry) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0xff2a10, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3 });
      this.mats.push(mat);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
      return m;
    };
    this.ring = mk(new THREE.RingGeometry(0.9, 1, 48));
    this.disc = mk(new THREE.CircleGeometry(1, 40));
    // lane: unit length along local +Y from the origin (after the -90 deg X tilt: along -Z), width 1
    const lg = new THREE.PlaneGeometry(1, 1);
    lg.translate(0, 0.5, 0);
    this.lane = mk(lg);
    this.mk = mk;
  }
  private mk: (geo: THREE.BufferGeometry) => THREE.Mesh;

  /** Hide everything (call at the start of each step, then show what is active). */
  clear() {
    for (const c of this.group.children) c.visible = false;
  }

  private paint(m: THREE.Mesh, color: number, opacity: number) {
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.color.setHex(color);
    mat.opacity = opacity;
    m.visible = true;
  }

  /** Cone sector centred on `yaw` (forward = +Z at yaw 0). */
  sector(x: number, z: number, yaw: number, radius: number, arcDeg: number, frac: number, color = 0xff2a10) {
    const key = Math.round(arcDeg);
    let m = this.sectors.get(key);
    if (!m) {
      const arc = THREE.MathUtils.degToRad(key);
      m = this.mk(new THREE.CircleGeometry(1, 32, Math.PI / 2 - arc / 2, arc));
      this.sectors.set(key, m);
    }
    m.position.set(x, 0.06, z);
    m.rotation.set(-Math.PI / 2, 0, yaw + Math.PI);
    m.scale.setScalar(radius * (0.35 + 0.65 * frac));
    this.paint(m, color, 0.16 + 0.34 * frac);
  }

  /** Filled disc that grows to `radius` (impact point). */
  circle(x: number, z: number, radius: number, frac: number, color = 0xff2a10) {
    this.disc.position.set(x, 0.065, z);
    this.disc.scale.setScalar(radius * Math.max(0.15, frac));
    this.paint(this.disc, color, 0.12 + 0.3 * frac);
    this.ring.position.set(x, 0.07, z);
    this.ring.scale.setScalar(radius);
    this.paint(this.ring, color, 0.35 + 0.4 * frac);
  }

  /** Straight lane from (x, z) along `yaw` (charge / beam path). */
  path(x: number, z: number, yaw: number, length: number, width: number, frac: number, color = 0xff2a10) {
    this.lane.position.set(x, 0.06, z);
    this.lane.rotation.set(-Math.PI / 2, 0, yaw + Math.PI);
    this.lane.scale.set(width, length, 1);
    this.paint(this.lane, color, 0.14 + 0.36 * frac);
  }

  private disposed = false;
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    for (const m of this.mats) m.dispose();
  }
}
