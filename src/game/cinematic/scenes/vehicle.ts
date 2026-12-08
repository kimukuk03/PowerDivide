import * as THREE from 'three';

/**
 * Phase 9 opening: the upper city's collection vehicle (cinematic-only model). A clean white /
 * silver armoured hauler with a cold blue light strip, a gold band (upper-city livery), six wheels,
 * a caged flat bed for the bodies and a small loading crane. Faces +Z (yaw 0) like the robots.
 * Local bed cargo spots: `cargo(i)`. Visual only (no collider).
 */
export class CollectionTruck {
  readonly root = new THREE.Group();
  private wheels: THREE.Object3D[] = [];
  private beacon: THREE.MeshStandardMaterial;
  private strip: THREE.MeshStandardMaterial;
  readonly crane = new THREE.Group();
  readonly hook = new THREE.Group();
  private t = 0;

  constructor() {
    const white = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.35, metalness: 0.55 });
    const silver = new THREE.MeshStandardMaterial({ color: 0x9aa2ac, roughness: 0.3, metalness: 0.8 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24282e, roughness: 0.7, metalness: 0.5 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95, metalness: 0.05 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xc8a050, roughness: 0.4, metalness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0c1824, roughness: 0.1, metalness: 0.9, emissive: 0x0a2a44, emissiveIntensity: 0.6 });
    this.strip = new THREE.MeshStandardMaterial({ color: 0x101820, emissive: 0x60c8ff, emissiveIntensity: 2.2 });
    this.beacon = new THREE.MeshStandardMaterial({ color: 0x200800, emissive: 0xff5020, emissiveIntensity: 2 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.root) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    // chassis
    add(B(2.6, 0.5, 7.2), dark, 0, 0.85, 0);
    // cab (front = +Z): armoured, sloped visor
    add(B(2.7, 1.7, 2.0), white, 0, 1.95, 2.5);
    const visor = add(B(2.5, 0.6, 0.12), glass, 0, 2.35, 3.52);
    visor.rotation.x = -0.35;
    add(B(2.72, 0.14, 2.02), gold, 0, 1.35, 2.5);
    add(B(2.74, 0.1, 0.6), this.strip, 0, 2.6, 2.0);
    add(B(2.8, 0.35, 0.3), silver, 0, 1.0, 3.6); // bumper / ram
    for (const sx of [-1, 1]) add(B(0.3, 0.16, 0.06), this.strip, sx * 0.95, 1.35, 3.62); // headlights
    const bea = add(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 10), this.beacon, 0.8, 2.92, 2.2);
    bea.castShadow = false;
    // bed: floor, low armoured sides, cage bars, gold rail
    add(B(2.7, 0.18, 4.6), silver, 0, 1.2, -1.3);
    for (const sx of [-1, 1]) {
      add(B(0.12, 0.7, 4.6), white, sx * 1.3, 1.6, -1.3);
      for (let i = 0; i < 6; i++) add(B(0.07, 1.3, 0.07), silver, sx * 1.3, 2.6, -3.4 + i * 0.84);
      add(B(0.1, 0.1, 4.6), gold, sx * 1.3, 3.25, -1.3);
    }
    add(B(2.7, 0.7, 0.12), white, 0, 1.6, -3.6);
    for (let i = 0; i < 4; i++) add(B(0.07, 1.3, 0.07), silver, -0.9 + i * 0.6, 2.6, -3.6);
    add(B(2.7, 0.1, 0.1), gold, 0, 3.25, -3.6);
    // wheels (3 axles)
    for (const z of [2.4, -0.6, -2.6]) for (const sx of [-1, 1]) {
      const w = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.42, 14), tyre);
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      w.add(tire);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.44, 6), silver);
      hub.rotation.z = Math.PI / 2;
      w.add(hub);
      w.position.set(sx * 1.32, 0.55, z);
      this.root.add(w);
      this.wheels.push(w);
    }
    // loading crane on the cab's back: post + boom + cable + hook (the boom yaws / tilts)
    add(B(0.35, 1.0, 0.35), silver, -0.9, 3.3, 1.2);
    this.crane.position.set(-0.9, 3.8, 1.2);
    this.root.add(this.crane);
    const boom = add(B(0.22, 0.22, 3.4), white, 0, 0, -1.5, this.crane);
    boom.castShadow = true;
    add(B(0.24, 0.08, 3.4), gold, 0, 0.14, -1.5, this.crane);
    this.hook.position.set(0, 0, -3.1);
    this.crane.add(this.hook);
    add(new THREE.CylinderGeometry(0.025, 0.025, 1.2, 4), dark, 0, -0.6, 0, this.hook);
    add(B(0.3, 0.12, 0.3), silver, 0, -1.25, 0, this.hook);
  }

  /** Bed cargo spot i (0..2) in world space. */
  cargo(i: number, out: THREE.Vector3): THREE.Vector3 {
    out.set(i === 1 ? 0.5 : -0.4, 1.35, -0.4 - i * 1.3);
    this.root.updateMatrixWorld(true);
    return this.root.localToWorld(out);
  }

  /** Hook tip in world space. */
  hookTip(out: THREE.Vector3): THREE.Vector3 {
    this.hook.updateMatrixWorld(true);
    return this.hook.localToWorld(out.set(0, -1.3, 0));
  }

  /** Wheels roll by `dist` metres this frame; the beacon pulses. */
  update(dt: number, dist: number) {
    this.t += dt;
    for (const w of this.wheels) w.rotation.x += dist / 0.55;
    this.beacon.emissiveIntensity = 1 + 2 * Math.max(0, Math.sin(this.t * 7));
    this.strip.emissiveIntensity = 1.8 + 0.3 * Math.sin(this.t * 2);
  }
}
