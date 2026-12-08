import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BeltCargo, PropAnim } from './builder';

/**
 * Phase 7: animated environment pieces (visual only, cheap):
 *  - conveyor cargo: one InstancedMesh per cargo kind for the whole map (crates / robot remains /
 *    white armour plates), positions recomputed every frame (a few hundred matrices at most);
 *  - the sanctum furnace: pulsing additive mouth + floor glow, one shadowless point light whose
 *    intensity flickers (set to 0 when the player is far, so the light count never changes);
 *  - crane trolleys sliding along their girder, press rams slamming down.
 * Phase 8: more cargo kinds (glowing cores lifted out of the remains, energy pulses racing along
 * conduits, carcasses hanging from hook rails; one InstancedMesh per kind), belts may climb (by),
 * and disassembly arms that swing down onto the belt and cut with a spark flash.
 * Everything is added to the per-run world group and disposed with it.
 */
export interface EnvRuntime {
  update(dt: number, focus: THREE.Vector3): void;
  /** Phase 9: see LevelRuntime.setRefinery. */
  setRefinery?(running: boolean): void;
}

const SPACING: Record<BeltCargo, number> = { crate: 2.4, remains: 2.1, plate: 1.5, core: 1.6, pulse: 3.2, carcass: 2.6 };
const GLOWING: ReadonlySet<BeltCargo> = new Set(['core', 'pulse']);
const TINTS: Record<BeltCargo, number[]> = {
  crate: [0x6a5a3a, 0x5a6a5a, 0x7a4a30, 0x5a5f6a],
  remains: [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x7a6a50, 0x5a3a30],
  plate: [0xffffff, 0xf0f2f6, 0xe6eaf0],
  core: [0x60e8ff, 0xffd070, 0x80f0ff],
  pulse: [0x40d8ff, 0x9af0ff],
  carcass: [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x7a6a50],
};

export function buildRuntime(world: THREE.Group, anims: PropAnim[]): EnvRuntime | null {
  if (!anims.length) return null;
  const updaters: ((t: number, dt: number, focus: THREE.Vector3) => void)[] = [];

  // ---------------------------------------------------------------- conveyor cargo
  const belts = anims.filter((a): a is Extract<PropAnim, { type: 'belt' }> => a.type === 'belt');
  for (const cargo of Object.keys(SPACING) as BeltCargo[]) {
    const list = belts.filter((b) => b.cargo === cargo);
    if (!list.length) continue;
    const slots: { belt: (typeof list)[number]; len: number; dx: number; dy: number; dz: number; off: number; yaw: number }[] = [];
    for (const b of list) {
      const dyAll = (b.by ?? b.y) - b.y;
      const len = Math.max(0.01, Math.hypot(b.bx - b.ax, dyAll, b.bz - b.az));
      const n = Math.max(1, Math.floor(len / SPACING[cargo]));
      const dx = (b.bx - b.ax) / len, dy = dyAll / len, dz = (b.bz - b.az) / len;
      for (let i = 0; i < n; i++) slots.push({ belt: b, len, dx, dy, dz, off: (i * len) / n, yaw: Math.atan2(-dz, dx) });
    }
    const mat = GLOWING.has(cargo)
      ? new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
      : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.35 });
    const im = new THREE.InstancedMesh(cargoGeometry(cargo), mat, slots.length);
    im.frustumCulled = false; // instances span the whole map
    im.castShadow = false;
    im.receiveShadow = !GLOWING.has(cargo);
    const col = new THREE.Color();
    const tints = TINTS[cargo];
    slots.forEach((_, i) => im.setColorAt(i, col.setHex(tints[i % tints.length])));
    world.add(im);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    const swing = cargo === 'carcass';
    updaters.push((t) => {
      slots.forEach((sl, i) => {
        const u = (sl.off + t * sl.belt.speed) % sl.len;
        p.set(sl.belt.ax + sl.dx * u, sl.belt.y + sl.dy * u, sl.belt.az + sl.dz * u);
        q.setFromAxisAngle(up, sl.yaw + (swing ? Math.sin(t * 1.3 + i) * 0.25 : (i % 3) * 0.35));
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

  // ---------------------------------------------------------------- Phase 8: disassembly arms
  const arms = anims.filter((a): a is Extract<PropAnim, { type: 'arm' }> => a.type === 'arm');
  if (arms.length) {
    const white = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.45, metalness: 0.5 });
    const spark = new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false });
    const armGeo = new THREE.BoxGeometry(1, 0.28, 0.28);
    const clawGeo = new THREE.BoxGeometry(0.22, 0.6, 0.4);
    const sparkGeo = new THREE.OctahedronGeometry(0.22, 0);
    for (const a of arms) {
      const pivot = new THREE.Group();
      pivot.position.set(a.x, a.y, a.z);
      pivot.rotation.order = 'YXZ';
      pivot.rotation.y = a.yaw;
      const arm = new THREE.Mesh(armGeo, white);
      arm.scale.x = a.len;
      arm.position.x = a.len / 2;
      const claw = new THREE.Mesh(clawGeo, white);
      claw.position.set(a.len, -0.3, 0);
      const sp = new THREE.Mesh(sparkGeo, spark);
      sp.position.set(a.len, -0.7, 0);
      pivot.add(arm, claw, sp);
      world.add(pivot);
      updaters.push((t) => {
        const k = ((t * 0.35 + a.phase) % 1 + 1) % 1; // reach down, cut, lift, swing back
        const down = k < 0.25 ? k / 0.25 : k < 0.6 ? 1 : k < 0.8 ? 1 - (k - 0.6) / 0.2 : 0;
        pivot.rotation.z = -0.15 - down * 0.55;
        pivot.rotation.y = a.yaw + Math.sin(t * 0.35 * Math.PI * 2 + a.phase * 6) * 0.08;
        const cutting = k > 0.28 && k < 0.6;
        sp.visible = cutting && Math.sin(t * 40 + a.phase * 9) > -0.3;
        sp.scale.setScalar(0.6 + Math.abs(Math.sin(t * 23 + a.phase)) * 0.8);
      });
    }
  }

  let t = 0;
  return {
    update(dt, focus) {
      t += Math.min(dt, 0.1);
      for (const u of updaters) u(t, dt, focus);
    },
  };
}

function cargoGeometry(kind: BeltCargo): THREE.BufferGeometry {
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
  } else if (kind === 'plate') {
    add(new THREE.BoxGeometry(0.95, 0.07, 0.62), 0, 0.05, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.97, 0.02, 0.05), 0, 0.09, 0.2, 0xd8b050);
  } else if (kind === 'core') {
    // a recovered power core: bright cell in a cage (instance colour = cyan / gold)
    add(new THREE.OctahedronGeometry(0.28, 0), 0, 0.3, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.12, 0.62, 0.12), 0, 0.3, 0, 0xd0d0d0);
  } else if (kind === 'pulse') {
    add(new THREE.BoxGeometry(0.9, 0.1, 0.16), 0, 0.02, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.4, 0.14, 0.22), 0.2, 0.02, 0, 0xffffff);
  } else {
    // carcass hanging from the hook rail (origin = rail height): hook, chain, torso, head, a limb
    add(new THREE.BoxGeometry(0.06, 0.5, 0.06), 0, -0.25, 0, 0x2a2a2a);
    add(new THREE.BoxGeometry(0.7, 0.85, 0.48), 0, -0.95, 0, 0xffffff);
    add(new THREE.BoxGeometry(0.42, 0.38, 0.4), 0, -0.36, 0.04, 0xc8c8c8);
    add(new THREE.BoxGeometry(0.2, 0.8, 0.2), 0.45, -1.4, 0, 0xb0b0b0, 0.25);
    add(new THREE.BoxGeometry(0.3, 0.6, 0.24), -0.15, -1.65, 0, 0xa0a0a0);
  }
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}
