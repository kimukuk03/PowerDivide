import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BeltCargo, PropAnim } from './builder';

/**
 * Phase 7: animated environment pieces (visual only, cheap):
 *  - conveyor cargo: batched for the whole map, positions recomputed every
 *    frame (a few hundred matrices at most);
 *  - the sanctum furnace: pulsing additive mouth + floor glow, one shadowless point light whose
 *    intensity flickers (set to 0 when the player is far, so the light count never changes);
 *  - crane trolleys sliding along their girder, press rams slamming down.
 * Phase 8: more cargo kinds (glowing cores lifted out of the remains, energy pulses racing along
 * conduits, carcasses hanging from hook rails), belts may climb (by), and disassembly arms that swing
 * down onto the belt and cut with a spark flash.
 * Phase 9: the refining chain reads without text (whole bodies -> opened frames with a glowing core
 * -> empty hulls into the furnace -> white plates + premium parts out), all cargo is drawn by two
 * BatchedMeshes culled per object (2 draw calls for the whole map), indicator beacons, dormant supply
 * lines, and `setRefinery(running)`: the sanctum machinery eases to a halt, the furnace calms, the
 * beacons switch to the "open supply" colour and the supply lines light up toward the lower city.
 * Everything is added to the per-run world group and disposed with it.
 */
export interface EnvRuntime {
  update(dt: number, focus: THREE.Vector3): void;
  /** Phase 9: see LevelRuntime.setRefinery. */
  setRefinery?(running: boolean): void;
}

/** Everything north of this (world z) belongs to the refining sanctum and obeys setRefinery. */
const REFINERY_Z = -84;
/** Ease rates (1/s): machinery spin-down / spin-up, supply line light-up. */
const HALT_RATE = 0.45;
const OPEN_RATE = 0.4;
/** Default "open supply" colour of beacons and supply lines. */
const OPEN_COLOR = 0x6cf6ff;

type Look = BeltCargo | 'premium';
const SPACING: Record<BeltCargo, number> = { crate: 2.4, remains: 2.2, plate: 1.5, core: 1.6, pulse: 3.2, carcass: 2.6, frame: 2.2, hull: 2.0, limbs: 1.3 };
const GLOWING: ReadonlySet<Look> = new Set(['core', 'pulse']);
const TINTS: Record<Look, number[]> = {
  crate: [0x6a5a3a, 0x5a6a5a, 0x7a4a30, 0x5a5f6a],
  remains: [0x7a5a44, 0x62645e, 0x4e625c, 0x84725a, 0x6a4434],
  plate: [0xffffff, 0xf0f2f6, 0xe6eaf0],
  premium: [0xffffff, 0xf4f6fa],
  core: [0x60e8ff, 0xffd070, 0x80f0ff],
  pulse: [0x40d8ff, 0x9af0ff],
  carcass: [0x7a5a44, 0x62645e, 0x4e625c, 0x84725a],
  frame: [0x7a5a44, 0x62645e, 0x4e625c, 0x84725a],
  hull: [0x5a4a40, 0x4c4e4c, 0x5e5448],
  limbs: [0x7a5a44, 0x62645e, 0x84725a],
};

interface Slot { belt: Extract<PropAnim, { type: 'belt' }>; len: number; dx: number; dy: number; dz: number; off: number; yaw: number; i: number; refinery: boolean }

const smooth = (k: number) => k * k * (3 - 2 * k);
const inSanctum = (z: number) => z < REFINERY_Z;

export function buildRuntime(world: THREE.Group, anims: PropAnim[]): EnvRuntime | null {
  if (!anims.length) return null;
  /** Updaters get (t = free-running time, tr = refinery machine time, run = 0..1 eased running, open = 0..1 supply). */
  const updaters: ((t: number, tr: number, run: number, open: number, focus: THREE.Vector3, changed: boolean) => void)[] = [];

  // ---------------------------------------------------------------- conveyor cargo
  const belts = anims.filter((a): a is Extract<PropAnim, { type: 'belt' }> => a.type === 'belt');
  const byLook = new Map<Look, Slot[]>();
  for (const b of belts) {
    const dyAll = (b.by ?? b.y) - b.y;
    const len = Math.max(0.01, Math.hypot(b.bx - b.ax, dyAll, b.bz - b.az));
    const n = Math.max(1, Math.floor(len / SPACING[b.cargo]));
    const dx = (b.bx - b.ax) / len, dy = dyAll / len, dz = (b.bz - b.az) / len;
    const refinery = inSanctum(b.az) && inSanctum(b.bz);
    for (let i = 0; i < n; i++) {
      // white plate lines also carry premium parts (every third slot)
      const look: Look = b.cargo === 'plate' && refinery && i % 3 === 2 ? 'premium' : b.cargo;
      let list = byLook.get(look);
      if (!list) byLook.set(look, (list = []));
      list.push({ belt: b, len, dx, dy, dz, off: (i * len) / n, yaw: Math.atan2(-dz, dx), i, refinery });
    }
  }
  // Every look goes into two BatchedMeshes for the whole map (lit bodies / glowing cores + pulses):
  // 2 draw calls in total, culled per object (nothing is drawn for belts off screen).
  const looks = [...byLook.keys()].map((look) => ({ look, slots: byLook.get(look)!, geo: cargoGeometry(look) }));
  const count = (k: 'lit' | 'glow') => looks.reduce((n, l) => n + (l.geo[k] ? l.slots.length : 0), 0);
  const verts = (k: 'lit' | 'glow') => looks.reduce((n, l) => n + (l.geo[k]?.attributes.position.count ?? 0), 0);
  const batch = (k: 'lit' | 'glow') => {
    if (!count(k)) return null;
    const mat = k === 'lit'
      ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.35 })
      : new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    const bm = new THREE.BatchedMesh(count(k), verts(k), 0, mat);
    bm.frustumCulled = false; // instances move: per-object culling instead
    bm.sortObjects = false;
    bm.castShadow = false;
    bm.receiveShadow = k === 'lit';
    world.add(bm);
    return bm;
  };
  const lit = batch('lit'), glow = batch('glow');
  const white = new THREE.Color(0xffffff), col = new THREE.Color();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  const moving: { sl: Slot; ids: [THREE.BatchedMesh, number][]; spin: number; swing: boolean }[] = [];
  for (const { look, slots, geo } of looks) {
    const gl = geo.lit && lit ? lit.addGeometry(geo.lit) : -1, gg = geo.glow && glow ? glow.addGeometry(geo.glow) : -1;
    geo.lit?.dispose(); geo.glow?.dispose();
    const tints = TINTS[look], glowing = GLOWING.has(look);
    const bodyLook = look === 'remains' || look === 'frame' || look === 'hull';
    slots.forEach((sl, i) => {
      const ids: [THREE.BatchedMesh, number][] = [];
      col.setHex(tints[i % tints.length]);
      if (gl >= 0) { const id = lit!.addInstance(gl); lit!.setColorAt(id, col); ids.push([lit!, id]); }
      // glowing parts: tinted for cores / pulses, plain for overlays (the core inside a frame)
      if (gg >= 0) { const id = glow!.addInstance(gg); glow!.setColorAt(id, glowing ? col : white); ids.push([glow!, id]); }
      moving.push({ sl, ids, spin: bodyLook ? (i % 3 - 1) * 0.12 : (i % 3) * 0.35, swing: look === 'carcass' });
    });
  }
  updaters.push((t, tr) => {
    for (const mv of moving) {
      const sl = mv.sl;
      const tt = sl.refinery && sl.belt.cargo !== 'pulse' ? tr : t;
      const u = (sl.off + tt * sl.belt.speed) % sl.len;
      p.set(sl.belt.ax + sl.dx * u, sl.belt.y + sl.dy * u, sl.belt.az + sl.dz * u);
      q.setFromAxisAngle(up, sl.yaw + (mv.swing ? Math.sin(tt * 1.3 + sl.i) * 0.25 : mv.spin));
      m.compose(p, q, s);
      for (const [bm, id] of mv.ids) bm.setMatrixAt(id, m);
    }
  });

  // ---------------------------------------------------------------- furnace
  for (const f of anims) {
    if (f.type !== 'furnace') continue;
    const mouthMat = new THREE.MeshBasicMaterial({ color: 0xff7020, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(f.r * 0.85, f.h * 0.42), mouthMat);
    mouth.position.set(f.x, 1 + f.h * 0.22, f.mouthZ + 0.6);
    const floorMat = new THREE.MeshBasicMaterial({ color: 0xff5a10, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(f.r * 1.6, 40, 0, Math.PI), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.rotation.z = Math.PI; // half disc toward the mouth (+Z)
    floor.position.set(f.x, 0.06, f.mouthZ - 0.5);
    const light = new THREE.PointLight(0xff7a30, 0, 55, 1);
    light.position.set(f.x, 4, f.mouthZ + 4);
    world.add(mouth, floor, light);
    const hot = new THREE.Color(0xff7a30), calm = new THREE.Color(0xffc890), mouthHot = new THREE.Color(0xff7020), mouthCalm = new THREE.Color(0xffa860);
    updaters.push((t, _tr, run, _open, focus) => {
      const near = Math.hypot(focus.x - f.x, focus.z - f.z) < 75;
      const flick = 0.75 + (0.15 * Math.sin(t * 2.1) + 0.1 * Math.sin(t * 7.3 + 1.7)) * (0.25 + 0.75 * run);
      const k = 0.5 + 0.5 * run; // stopped: a calm, lower glow
      light.intensity = near ? 20 * flick * k : 0; // (Phase 9 main: 34 washed the white stone pink in close shots)
      light.color.copy(calm).lerp(hot, run);
      mouthMat.color.copy(mouthCalm).lerp(mouthHot, run);
      mouthMat.opacity = (0.45 + 0.3 * flick) * (0.55 + 0.45 * run);
      floorMat.opacity = (0.2 + 0.2 * flick) * k;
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
    const phase = pr.z * 0.37, refinery = inSanctum(pr.z);
    updaters.push((t, tr, run) => {
      const k = ((((refinery ? tr : t) * 0.45 + phase) % 1) + 1) % 1; // 0..1 cycle: hold up, slam, rise
      const down = (k < 0.6 ? 0 : k < 0.68 ? (k - 0.6) / 0.08 : 1 - (k - 0.68) / 0.32) * (refinery ? run : 1);
      ram.position.y = pr.h - 0.6 - down * (pr.h - 2.6);
    });
  }

  // ---------------------------------------------------------------- Phase 8: disassembly arms
  const arms = anims.filter((a): a is Extract<PropAnim, { type: 'arm' }> => a.type === 'arm');
  if (arms.length) {
    const white = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.45, metalness: 0.5 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x3a3e44, roughness: 0.5, metalness: 0.6 });
    const spark = new THREE.MeshBasicMaterial({ color: 0xfff0b0, toneMapped: false });
    const armGeo = new THREE.BoxGeometry(1, 0.28, 0.28);
    const clawGeo = new THREE.BoxGeometry(0.22, 0.6, 0.4);
    const sawGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.05, 14);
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
      const saw = new THREE.Mesh(sawGeo, dark); // cutting disc at the claw
      saw.rotation.x = Math.PI / 2;
      saw.position.set(a.len + 0.05, -0.55, 0.24);
      const sp = new THREE.Mesh(sparkGeo, spark);
      sp.position.set(a.len, -0.7, 0);
      pivot.add(arm, claw, saw, sp);
      world.add(pivot);
      updaters.push((_t, tr, run) => {
        const k = ((tr * 0.35 + a.phase) % 1 + 1) % 1; // reach down, cut, lift, swing back
        const down = (k < 0.25 ? k / 0.25 : k < 0.6 ? 1 : k < 0.8 ? 1 - (k - 0.6) / 0.2 : 0) * run;
        // stopped: parked, lifted clear of the belt
        pivot.rotation.z = -0.15 - down * 0.55 + (1 - run) * 0.35;
        pivot.rotation.y = a.yaw + Math.sin(tr * 0.35 * Math.PI * 2 + a.phase * 6) * 0.08 * run;
        saw.rotation.y = tr * 18;
        const cutting = run > 0.6 && k > 0.28 && k < 0.6;
        sp.visible = cutting && Math.sin(tr * 40 + a.phase * 9) > -0.3;
        sp.scale.setScalar(0.6 + Math.abs(Math.sin(tr * 23 + a.phase)) * 0.8);
      });
    }
  }

  // ---------------------------------------------------------------- Phase 9: beacons (indicators / screens)
  const beacons = anims.filter((a): a is Extract<PropAnim, { type: 'beacon' }> => a.type === 'beacon');
  if (beacons.length) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ toneMapped: false }), beacons.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    beacons.forEach((bc, i) => {
      q.setFromEuler(e.set(0, bc.yaw ?? 0, 0));
      im.setMatrixAt(i, m.compose(new THREE.Vector3(bc.x, bc.y, bc.z), q, new THREE.Vector3(bc.w ?? 0.3, bc.h ?? 0.3, bc.d ?? 0.3)));
    });
    im.computeBoundingSphere();
    im.castShadow = im.receiveShadow = false;
    world.add(im);
    const run = beacons.map((bc) => new THREE.Color(bc.color)), opn = beacons.map((bc) => new THREE.Color(bc.open ?? OPEN_COLOR));
    const c = new THREE.Color();
    const anyBlink = beacons.some((bc) => bc.blink);
    let first = true;
    updaters.push((t, _tr, _run, open, _f, changed) => {
      if (!first && !changed && !(anyBlink && open < 1)) return;
      first = false;
      beacons.forEach((bc, i) => {
        const blink = bc.blink ? 0.55 + 0.45 * Math.max(0, Math.sin(t * 5 + i * 1.7)) : 1;
        c.copy(run[i]).multiplyScalar(blink).lerp(opn[i], open);
        im.setColorAt(i, c);
      });
      im.instanceColor!.needsUpdate = true;
    });
    // light pools on the ground under beacons that have one (e.g. the dead slum lamps): only drawn
    // once the supply opens
    const pooled = beacons.filter((bc) => bc.pool);
    if (pooled.length) {
      const poolMat = new THREE.MeshBasicMaterial({ color: 0xffd890, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const poolGeo = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
      // radial fade: bright centre (vertex 0), black rim (additive -> no hard edge)
      const pc = new Float32Array(poolGeo.attributes.position.count * 3);
      pc[0] = pc[1] = pc[2] = 1;
      poolGeo.setAttribute('color', new THREE.BufferAttribute(pc, 3));
      const pools = new THREE.InstancedMesh(poolGeo, poolMat, pooled.length);
      pooled.forEach((bc, i) => pools.setMatrixAt(i, m.compose(new THREE.Vector3(bc.x, 0.07, bc.z), q.identity(), new THREE.Vector3(bc.pool!, 1, bc.pool!))));
      pools.computeBoundingSphere();
      pools.visible = false;
      world.add(pools);
      updaters.push((t, _tr, _run, open) => {
        pools.visible = open > 0.01;
        poolMat.opacity = open * (0.55 + 0.05 * Math.sin(t * 3.1));
      });
    }
  }

  // ---------------------------------------------------------------- Phase 9: supply lines (dormant until open)
  const lines = anims.filter((a): a is Extract<PropAnim, { type: 'supply' }> => a.type === 'supply');
  if (lines.length) {
    const strips: THREE.BufferGeometry[] = [];
    const slots: { l: (typeof lines)[number]; len: number; off: number }[] = [];
    for (const l of lines) {
      const len = Math.hypot(l.bx - l.ax, l.bz - l.az);
      const g = new THREE.PlaneGeometry(len, 0.46);
      g.rotateX(-Math.PI / 2);
      g.rotateY(Math.atan2(-(l.bz - l.az), l.bx - l.ax));
      g.translate((l.ax + l.bx) / 2, (l.y ?? 0.06), (l.az + l.bz) / 2);
      strips.push(g);
      const n = Math.max(1, Math.floor(len / 4));
      for (let i = 0; i < n; i++) slots.push({ l, len, off: (i * len) / n });
    }
    const stripGeo = mergeGeometries(strips, false)!;
    for (const g of strips) g.dispose();
    const stripMat = new THREE.MeshBasicMaterial({ color: OPEN_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.visible = false;
    world.add(strip);
    const pulseGeo = new THREE.BoxGeometry(2.2, 0.08, 0.56);
    const pulseMat = new THREE.MeshBasicMaterial({ color: 0xd8ffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const pulses = new THREE.InstancedMesh(pulseGeo, pulseMat, slots.length);
    pulses.visible = false;
    stripGeo.computeBoundingSphere();
    pulses.boundingSphere = stripGeo.boundingSphere!.clone();
    world.add(pulses);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    updaters.push((t, _tr, _run, open) => {
      strip.visible = pulses.visible = open > 0.01;
      if (!strip.visible) return;
      stripMat.opacity = open * (0.85 + 0.15 * Math.sin(t * 2));
      pulseMat.opacity = open;
      slots.forEach((sl, i) => {
        const u = (sl.off + t * 9) % sl.len, l = sl.l;
        const k = u / sl.len;
        p.set(l.ax + (l.bx - l.ax) * k, (l.y ?? 0.06) + 0.03, l.az + (l.bz - l.az) * k);
        q.setFromAxisAngle(up, Math.atan2(-(l.bz - l.az), l.bx - l.ax));
        pulses.setMatrixAt(i, m.compose(p, q, s));
      });
      pulses.instanceMatrix.needsUpdate = true;
    });
  }

  // ---------------------------------------------------------------- loop + refinery state
  let t = 0, tr = 0, run = 1, target = 1, open = 0, lastRun = -1, lastOpen = -1;
  return {
    update(dt, focus) {
      const d = Math.min(dt, 0.1);
      t += d;
      run += Math.sign(target - run) * Math.min(Math.abs(target - run), HALT_RATE * d);
      // the supply opens once the machinery is mostly stopped (and closes at once when it restarts)
      const openTarget = target === 0 && run < 0.35 ? 1 : 0;
      open += Math.sign(openTarget - open) * Math.min(Math.abs(openTarget - open), (openTarget ? OPEN_RATE : 2) * d);
      const r = smooth(run), o = smooth(open);
      tr += d * r;
      const changed = r !== lastRun || o !== lastOpen;
      lastRun = r; lastOpen = o;
      for (const u of updaters) u(t, tr, r, o, focus, changed);
    },
    setRefinery(running) {
      target = running ? 1 : 0;
    },
  };
}

/**
 * Cargo looks. `lit` = vertex-coloured body (instance colour tints it), `glow` = unlit glowing part
 * (cores, eyes) drawn as a second instanced mesh with the same matrices. Local frame: +X = travel.
 */
function cargoGeometry(kind: Look): { lit?: THREE.BufferGeometry; glow?: THREE.BufferGeometry } {
  const lit: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c: number, rz = 0, ry = 0, list = lit) => {
    g.rotateZ(rz);
    g.rotateY(ry);
    g.translate(x, y, z);
    const n = g.attributes.position.count, col = new THREE.Color(c), arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.deleteAttribute('uv');
    list.push(g.index ? g.toNonIndexed() : g);
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r: number, h: number, seg = 8) => new THREE.CylinderGeometry(r, r, h, seg);
  const HALF = Math.PI / 2;
  /** A lower-class robot lying on its back, head toward +X (torso, head, two arms, two legs). */
  const body = (limbs: boolean, chest: 'closed' | 'open' | 'empty') => {
    // torso + pelvis
    add(box(0.62, 0.26, 0.5), 0.05, 0.16, 0, 0xffffff);
    add(box(0.26, 0.2, 0.38), -0.38, 0.13, 0, 0xd0d0d0);
    if (chest === 'closed') add(box(0.4, 0.05, 0.36), 0.08, 0.31, 0, 0xc0c0c0);
    else {
      // opened chest: rib bars over a dark cavity (the core sits in it until the lift takes it)
      add(box(0.44, 0.02, 0.34), 0.08, 0.3, 0, 0x1a1412);
      for (const x of [-0.08, 0.08, 0.24]) add(box(0.05, 0.05, 0.42), x, 0.31, 0, 0xb8b8b8);
    }
    // head with a visor slit (the dead eye of a body that still has its core reads faintly red)
    add(box(0.3, 0.24, 0.28), 0.52, 0.14, 0, 0xc8c8c8);
    add(box(0.04, 0.05, 0.2), 0.68, 0.17, 0, 0x2a0a06);
    // neck + shoulder / hip sockets (always there: stumps after the cut)
    add(cyl(0.06, 0.14), 0.33, 0.14, 0, 0x404040, HALF);
    for (const s of [-1, 1]) {
      add(cyl(0.08, 0.12), 0.22, 0.15, s * 0.3, 0x707070, 0, 0, lit);
      add(cyl(0.07, 0.1), -0.48, 0.12, s * 0.13, 0x707070);
    }
    if (limbs) {
      for (const s of [-1, 1]) {
        // arms flung out: upper arm + forearm + claw
        add(box(0.42, 0.11, 0.11), 0.2, 0.1, s * 0.5, 0xb0b0b0, 0, s * 0.9);
        add(box(0.38, 0.09, 0.09), 0.36, 0.08, s * 0.8, 0xa0a0a0, 0, s * 0.3);
        add(box(0.12, 0.08, 0.16), 0.56, 0.08, s * 0.88, 0x707070);
        // legs: thigh + shin + foot
        add(box(0.46, 0.13, 0.13), -0.72, 0.1, s * 0.18, 0xb0b0b0, 0, s * 0.18);
        add(box(0.42, 0.11, 0.11), -1.1, 0.08, s * 0.28, 0xa0a0a0, 0, s * 0.1);
        add(box(0.1, 0.16, 0.2), -1.32, 0.12, s * 0.3, 0x606060);
      }
    } else {
      // cut marks: bright metal at the sockets
      for (const s of [-1, 1]) {
        add(box(0.1, 0.1, 0.04), 0.22, 0.15, s * 0.37, 0xe8e0d0);
        add(box(0.08, 0.08, 0.04), -0.48, 0.12, s * 0.2, 0xe8e0d0);
      }
    }
    if (chest === 'open') add(new THREE.OctahedronGeometry(0.13, 0), 0.08, 0.32, 0, 0x80f0ff, 0, 0, glow);
  };
  if (kind === 'crate') {
    add(box(0.75, 0.45, 0.75), 0, 0.23, 0, 0xffffff);
    add(box(0.77, 0.06, 0.77), 0, 0.32, 0, 0x8a8a8a);
  } else if (kind === 'remains') {
    body(true, 'closed');
  } else if (kind === 'frame') {
    body(false, 'open');
  } else if (kind === 'hull') {
    // the empty metal body on its way to the furnace: no limbs, no core, a bent plate on top
    body(false, 'empty');
    add(box(0.5, 0.04, 0.4), -0.05, 0.36, 0.05, 0x8a8a8a, 0.25);
  } else if (kind === 'limbs') {
    // cut-off arm + leg crossed on the side belt
    add(box(0.5, 0.12, 0.12), 0, 0.08, 0.1, 0xb0b0b0, 0, 0.5);
    add(box(0.4, 0.1, 0.1), 0.38, 0.07, -0.08, 0xa0a0a0, 0, 0.2);
    add(box(0.12, 0.08, 0.18), 0.6, 0.07, -0.12, 0x707070);
    add(box(0.55, 0.14, 0.14), -0.05, 0.2, -0.1, 0xc0c0c0, 0, -0.6);
    add(box(0.1, 0.18, 0.2), -0.32, 0.2, 0.12, 0x606060);
  } else if (kind === 'plate') {
    add(box(0.95, 0.07, 0.62), 0, 0.05, 0, 0xffffff);
    add(box(0.8, 0.05, 0.5), 0, 0.11, 0, 0xf4f6fa, 0.08);
    add(box(0.97, 0.02, 0.05), 0, 0.13, 0.2, 0xd8b050);
  } else if (kind === 'premium') {
    // a finished upper-class part: white forearm shell with gold bands and a pale lens
    add(cyl(0.2, 0.8, 10), 0, 0.22, 0, 0xffffff, HALF);
    add(cyl(0.22, 0.06, 10), -0.25, 0.22, 0, 0xd8b050, HALF);
    add(cyl(0.22, 0.06, 10), 0.25, 0.22, 0, 0xd8b050, HALF);
    add(box(0.3, 0.16, 0.3), 0.48, 0.2, 0, 0xe8ecf2);
    add(box(0.06, 0.08, 0.14), 0.64, 0.22, 0, 0xbfe8ff);
    add(box(0.7, 0.04, 0.5), 0, 0.02, 0, 0xc0c4ca);
  } else if (kind === 'core') {
    // a recovered power core: bright cell in a cage (instance colour = cyan / gold)
    add(new THREE.OctahedronGeometry(0.28, 0), 0, 0.3, 0, 0xffffff, 0, 0, glow);
    add(box(0.12, 0.62, 0.12), 0, 0.3, 0, 0xd0d0d0, 0, 0, glow);
  } else if (kind === 'pulse') {
    add(box(0.9, 0.1, 0.16), 0, 0.02, 0, 0xffffff, 0, 0, glow);
    add(box(0.4, 0.14, 0.22), 0.2, 0.02, 0, 0xffffff, 0, 0, glow);
  } else {
    // carcass hanging from the hook rail by the neck (origin = rail height): a whole robot frame,
    // head bowed, arms and legs dangling
    add(box(0.06, 0.4, 0.06), 0, -0.2, 0, 0x2a2a2a);
    add(box(0.18, 0.06, 0.18), 0, -0.4, 0, 0x3a3a3a);
    add(box(0.36, 0.34, 0.36), 0, -0.62, 0.05, 0xc8c8c8, 0.15);           // head (bowed)
    add(box(0.26, 0.05, 0.04), 0, -0.62, 0.24, 0x2a0a06);                  // dead visor
    add(box(0.62, 0.7, 0.42), 0, -1.18, 0, 0xffffff);                       // torso
    for (const y of [-1.0, -1.18, -1.36]) add(box(0.66, 0.06, 0.46), 0, y, 0, 0x9a9a9a);  // rib bands
    add(box(0.4, 0.24, 0.34), 0, -1.66, 0, 0xd0d0d0);                       // pelvis
    for (const s of [-1, 1]) {
      add(box(0.14, 0.55, 0.14), s * 0.42, -1.2, 0, 0xb0b0b0, s * -0.12);   // upper arm
      add(box(0.12, 0.5, 0.12), s * 0.48, -1.7, 0.06, 0xa0a0a0, s * -0.05); // forearm
      add(box(0.14, 0.16, 0.18), s * 0.5, -2.02, 0.08, 0x707070);           // claw
      add(box(0.16, 0.6, 0.16), s * 0.14, -2.1, 0, 0xb0b0b0);               // thigh
      add(box(0.14, 0.55, 0.14), s * 0.15, -2.66, 0.04, 0xa0a0a0);          // shin
      add(box(0.18, 0.1, 0.28), s * 0.15, -2.98, 0.08, 0x606060);           // foot
    }
  }
  const out: { lit?: THREE.BufferGeometry; glow?: THREE.BufferGeometry } = {};
  if (lit.length) out.lit = mergeGeometries(lit, false)!;
  if (glow.length) out.glow = mergeGeometries(glow, false)!;
  for (const p of [...lit, ...glow]) p.dispose();
  return out;
}
