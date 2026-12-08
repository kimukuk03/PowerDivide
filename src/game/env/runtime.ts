import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PropAnim } from './builder';

/**
 * Phase 7: animated environment pieces (visual only, cheap):
 *  - conveyor cargo: one InstancedMesh per cargo kind for the whole map (crates / robot remains /
 *    white armour plates), positions recomputed every frame (a few hundred matrices at most);
 *  - the sanctum furnace: pulsing additive mouth + floor glow, one shadowless point light whose
 *    intensity flickers (set to 0 when the player is far, so the light count never changes);
 *  - crane trolleys sliding along their girder, press rams slamming down.
 * Everything is added to the per-run world group and disposed with it.
 */
export interface EnvRuntime {
  update(dt: number, focus: THREE.Vector3): void;
}

const SPACING = { crate: 2.4, remains: 2.1, plate: 1.5 } as const;

export function buildRuntime(world: THREE.Group, anims: PropAnim[]): EnvRuntime | null {
  if (!anims.length) return null;
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = [];

  // ---------------------------------------------------------------- conveyor cargo
  const belts = anims.filter((a): a is Extract<PropAnim, { type: 'belt' }> => a.type === 'belt');
  for (const cargo of ['crate', 'remains', 'plate'] as const) {
    const list = belts.filter((b) => b.cargo === cargo);
    if (!list.length) continue;
    const slots: { belt: (typeof list)[number]; len: number; dx: number; dz: number; off: number; yaw: number }[] = [];
    for (const b of list) {
      const len = Math.hypot(b.bx - b.ax, b.bz - b.az);
      const n = Math.max(1, Math.floor(len / SPACING[cargo]));
      const dx = (b.bx - b.ax) / len, dz = (b.bz - b.az) / len;
      for (let i = 0; i < n; i++) slots.push({ belt: b, len, dx, dz, off: (i * len) / n, yaw: Math.atan2(-dz, dx) });
    }
    const im = new THREE.InstancedMesh(cargoGeometry(cargo), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.35 }), slots.length);
    im.frustumCulled = false; // instances span the whole map
    im.castShadow = false;
    im.receiveShadow = true;
    const col = new THREE.Color();
    const tints = cargo === 'crate' ? [0x6a5a3a, 0x5a6a5a, 0x7a4a30, 0x5a5f6a] : cargo === 'remains' ? [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x7a6a50, 0x5a3a30] : [0xffffff, 0xf0f2f6, 0xe6eaf0];
    slots.forEach((_, i) => im.setColorAt(i, col.setHex(tints[i % tints.length])));
    world.add(im);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    updaters.push((t) => {
      slots.forEach((sl, i) => {
        const u = (sl.off + t * sl.belt.speed) % sl.len;
        p.set(sl.belt.ax + sl.dx * u, sl.belt.y, sl.belt.az + sl.dz * u);
        q.setFromAxisAngle(up, sl.yaw + (i % 3) * 0.35);
        im.setMatrixAt(i, m.compose(p, q, s));
      });
      im.instanceMatrix.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- furnace
  for (const f of anims) {
    if (f.type !== 'furnace') continue;
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0xff7020, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(f.r * 0.85, f.h * 0.42), mouthMat);
    mouth.position.set(f.x, 1 + f.h * 0.22, f.mouthZ + 0.6);
    const floorMat = new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(f.r * 1.1, 40, 0, Math.PI), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.rotation.z = Math.PI; // half disc toward the mouth (+Z)
    floor.position.set(f.x, 0.06, f.mouthZ - 0.5);
    const light = new THREE.PointLight(0xff7a30, 0, 55, 1);
    light.position.set(f.x, 4, f.mouthZ + 4);
    world.add(mouth, floor, light);
    updaters.push((t, _dt, focus) => {
      const near = Math.hypot(focus.x - f.x, focus.z - f.z) < 75;
      const flick = 0.75 + 0.15 * Math.sin(t * 2.1) + 0.1 * Math.sin(t * 7.3 + 1.7);
      light.intensity = near ? 34 * flick : 0;
      mouthMat.opacity = 0.45 + 0.3 * flick;
      floorMat.opacity = 0.2 + 0.2 * flick;
    });
  }

  // ---------------------------------------------------------------- cranes / presses
  const yellow = new THREE.MeshStandardMaterial({ color: 0xd0a020, roughness: 0.6, metalness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.5, metalness: 0.6 });
  for (const c of anims) {
    if (c.type !== 'crane') continue;
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    g.rotation.y = c.rot;
    const trolley = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.8, 2.0), yellow);
    body.position.y = c.h + 0.75;
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.06, c.h * 0.45, 0.06), steel);
    cable.position.y = c.h - c.h * 0.225 + 0.3;
    const load = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 1.4), steel);
    load.position.y = c.h * 0.55 - 0.2;
    load.castShadow = true;
    trolley.add(body, cable, load);
    g.add(trolley);
    world.add(g);
    const phase = c.x * 0.13;
    updaters.push((t) => { trolley.position.x = Math.sin(t * 0.22 + phase) * c.span * 0.38; });
  }
  for (const pr of anims) {
    if (pr.type !== 'press') continue;
    const ram = new THREE.Mesh(new THREE.BoxGeometry(pr.w - 2, 1.2, 2.4), steel);
    ram.position.set(pr.x, pr.h - 0.6, pr.z);
    ram.rotation.y = pr.rot;
    ram.castShadow = true;
    world.add(ram);
    const phase = pr.z * 0.37;
    updaters.push((t) => {
      const k = ((t * 0.45 + phase) % 1 + 1) % 1; // 0..1 cycle: hold up, slam, rise
      const down = k < 0.6 ? 0 : k < 0.68 ? (k - 0.6) / 0.08 : 1 - (k - 0.68) / 0.32;
      ram.position.y = pr.h - 0.6 - down * (pr.h - 2.6);
    });
  }

  let t = 0;
  return {
    update(dt, focus) {
      t += Math.min(dt, 0.1);
      for (const u of updaters) u(t, dt, focus);
    },
  };
}

function cargoGeometry(kind: 'crate' | 'remains' | 'plate'): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c: number, rz = 0) => {
    g.rotateZ(rz);
    g.translate(x, y, z);
    const n = g.attributes.position.count, col = new THREE.Color(c), arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  if (kind === 'crate') {
    add(new THREE.BoxGeometry(0.75, 0.45, 0.75), 0, 0.23, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.77, 0.06, 0.77), 0, 0.32, 0, 0x8a8a8a);
  } else if (kind === 'remains') {
    // a dumped lower-class robot: torso, head, one limb (instance colour tints it)
    add(new THREE.BoxGeometry(0.7, 0.35, 0.5), 0, 0.18, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.32, 0.28, 0.3), 0.48, 0.16, 0.05, 0xc8c8c8);
    add(new THREE.BoxGeometry(0.6, 0.14, 0.14), -0.5, 0.08, 0.18, 0xb0b0b0, 0.2);
    add(new THREE.BoxGeometry(0.1, 0.06, 0.04), 0.6, 0.2, 0.05, 0x402010);
  } else {
    add(new THREE.BoxGeometry(0.95, 0.07, 0.62), 0, 0.05, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.97, 0.02, 0.05), 0, 0.09, 0.2, 0xd8b050);
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}
