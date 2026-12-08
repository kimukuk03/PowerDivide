import * as THREE from 'three';
import { orientInSpace, type ArmFrameSpec, type ToolCtx, type ToolModel, type ToolUpdate } from '../contract';
import { stdMat } from '../../core/utils';
import { bbox, bolts, box, cyl, cylX, hose, m, piston, sph } from '../kit';

/**
 * Weapon tools mounted on the arm's wrist (Agent C owns this file).
 *
 * Phase 6 direction: industrial tools and conventional firearms. Lower tier = scrap fist, hydraulic
 * sledge, rivet gun, dented plate; industrial / upper = autocannon, riot shield; the Focus Laser is
 * the one rare high-tech emitter (pink). Accent colour (parts.ts `visual.accent`) is used as PAINT
 * (hazard stripes, tanks, bands) so every weapon stays readable at ~100 px robot height.
 *
 * Convention: tool origin = wrist joint; the tool extends along -Y (continuing the forearm), front +Z.
 * Required nodes: `tip` (strike point), `muzzle` (ranged), fx: laser `lens`, cannon `core`
 * (= the recoiling barrel), shield / plate `plate` (a node on the plate's OUTER face).
 * Reach from the SHOULDER at a straight arm (frame upperLen + foreLen + tool):
 *   fist tip -1.05, hammer head centre -1.05 (tip -1.25), rivet gun muzzle -1.50, cannon muzzle -1.28,
 *   laser muzzle -1.50.
 *
 * Recoil: tools read `u.sinceStrike`, and also their own kick clock set by `kickTool()` (weapon
 * behaviours / NPC fire call it), because not every caller passes sinceStrike to rig.setArmAngle.
 *
 * Shield / scrap plate: oriented in ROBOT space (orientInSpace with `u.upper`) inside an
 * updateMatrixWorld override, so the pose is right whatever the arm solver does with the wrist:
 * rest = vertical along the outer side of the forearm (face outward, tilted up to the camera),
 * raised = squarely in front of the torso facing +Z. The handle follows the hand on the plate's back.
 */
export interface ToolSpec {
  frame: ArmFrameSpec;
  build(ctx: ToolCtx): ToolModel;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** Per-build material set (materials are per robot: the rig tints emissives per robot). */
interface Mats {
  up: boolean;
  body: THREE.MeshStandardMaterial;
  body2: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  inner: THREE.MeshStandardMaterial;
  rod: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  rust: THREE.MeshStandardMaterial;
}

function mats(ctx: ToolCtx): Mats {
  const up = ctx.look.tier === 'upper';
  const c = ctx.def.visual.color, a = ctx.def.visual.accent;
  return {
    up,
    body: stdMat(c, { roughness: up ? 0.42 : 0.78, metalness: up ? 0.55 : 0.45 }),
    body2: stdMat(new THREE.Color(c).multiplyScalar(0.72).getHex(), { roughness: up ? 0.45 : 0.8, metalness: 0.45 }),
    dark: stdMat(0x2c2d31, { roughness: 0.65, metalness: 0.55 }),
    inner: stdMat(0x18191c, { roughness: 0.8, metalness: 0.4 }),
    rod: stdMat(0xb8bcc0, { roughness: 0.28, metalness: 0.92 }),
    trim: up ? stdMat(0xd8aa48, { roughness: 0.35, metalness: 0.7 }) : stdMat(0x8c8e90, { roughness: 0.55, metalness: 0.7 }),
    paint: stdMat(a, { roughness: up ? 0.45 : 0.8, metalness: 0.25, emissive: a, emissiveIntensity: up ? 0.2 : 0.1 }),
    rubber: stdMat(0x2a2624, { roughness: 0.92, metalness: 0.05 }),
    rust: stdMat(0x6a3a1e, { roughness: 1, metalness: 0.1 }),
  };
}

// ------------------------------------------------------------------ recoil clock
/** Marks a tool as just fired (recoil / kick). Call with rig.model(slot). */
export function kickTool(model: { tool?: ToolModel } | null | undefined) {
  if (model?.tool) model.tool.object.userData.kickAt = performance.now();
}

function sinceKick(obj: THREE.Object3D, u: ToolUpdate) {
  const k = obj.userData.kickAt as number | undefined;
  const own = k === undefined ? 9 : (performance.now() - k) / 1000;
  return Math.min(own, u.sinceStrike);
}

/** 1 -> 0 recoil curve over `dur` seconds (fast snap back, eased). */
function recoil(since: number, dur: number) {
  if (since >= dur) return 0;
  const t = since / dur;
  return (1 - t) * (1 - t);
}

// ------------------------------------------------------------------ shared pieces
/** Wrist collar: short ring that hides the joint seam between frame and tool. */
function collar(g: THREE.Object3D, k: Mats, r = 0.1) {
  g.add(m(cyl(r, r * 1.08, 0.06, 12), k.dark, 0, -0.02, 0));
}

// ------------------------------------------------------------------ fist (basic_arm)
/** Scrap claw fist: chunky palm, knuckle guard in the accent rust paint, three hooked fingers. */
function fist(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  collar(g, k, 0.095);
  g.add(m(bbox(0.27, 0.17, 0.25, 0.03), k.body, 0, -0.12, 0));
  // knuckle guard plate across the front + bolts
  g.add(m(bbox(0.29, 0.08, 0.09, 0.015), k.paint, 0, -0.15, 0.12));
  bolts(g, [[-0.09, -0.15, 0.168], [0.09, -0.15, 0.168]], k.trim, 'z', 0.018);
  // hooked fingers (two segments, curled forward)
  for (let i = -1; i <= 1; i++) {
    g.add(m(bbox(0.07, 0.08, 0.08, 0.01), k.dark, i * 0.09, -0.235, 0.07, 0, 0, 0, false));
    g.add(m(bbox(0.065, 0.07, 0.075, 0.01), k.dark, i * 0.09, -0.285, 0.115, 0.6, 0, 0, false));
  }
  // thumb on the inner side
  g.add(m(bbox(0.07, 0.13, 0.08, 0.01), k.dark, -s * 0.16, -0.13, 0.09, 0, 0, -s * 0.35, false));
  // salvage details: tendon hose down the outer side, weld patch
  g.add(hose([V(s * 0.1, 0.16, -0.06), V(s * 0.135, 0.0, -0.08), V(s * 0.12, -0.1, -0.1)], 0.016, k.rubber, 8));
  if (!k.up) g.add(m(box(0.1, 0.08, 0.02), k.rust, s * 0.05, -0.1, -0.128, 0, 0, 0.3, false));
  else g.add(m(box(0.28, 0.02, 0.26), k.trim, 0, -0.04, 0, 0, 0, 0, false));
  const tip = node(g, 0, -0.19, 0.04);
  return { object: g, tip, glow: [k.paint] };
}

// ------------------------------------------------------------------ stub (bare socket)
/** Torn socket: ripped shell flaps, dangling wires, a flickering spark. */
function stubWires(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const wire = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 0.6, roughness: 0.6 });
  g.add(m(cyl(0.12, 0.1, 0.1, 9), k.dark, 0, -0.03, 0));
  // torn flaps
  g.add(m(box(0.1, 0.12, 0.03), k.body, 0.07, -0.1, 0.07, 0.4, 0.3, 0.3, false));
  g.add(m(box(0.09, 0.1, 0.03), k.body, -0.08, -0.09, -0.05, -0.5, 0.2, -0.4, false));
  g.add(hose([V(0.03, -0.05, 0.02), V(0.06, -0.16, 0.05), V(0.03, -0.25, 0.09)], 0.016, wire, 6));
  g.add(hose([V(-0.03, -0.05, -0.01), V(-0.07, -0.15, -0.03), V(-0.05, -0.22, 0.01)], 0.014, k.rubber, 6));
  g.add(hose([V(0.0, -0.05, 0.0), V(-0.01, -0.13, 0.04), V(0.02, -0.19, 0.0)], 0.01, k.rod, 6));
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd080 });
  const spark = m(sph(0.028, 6, 4), sparkMat, 0.03, -0.26, 0.09, 0, 0, 0, false);
  g.add(spark);
  const tip = node(g, 0, -0.2, 0);
  return {
    object: g, tip, glow: [wire],
    update() {
      // cheap flicker (no allocation)
      spark.visible = Math.random() < 0.35;
    },
  };
}

// ------------------------------------------------------------------ hammer (hammer_arm)
/**
 * Hydraulic sledge: square haft block, twin pistons from the forearm into the head, a wide
 * steel head with end caps and yellow hazard paint, toothed striking face (-Y).
 */
function hammer(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  collar(g, k, 0.11);
  g.add(m(bbox(0.17, 0.12, 0.17, 0.02), k.dark, 0, -0.08, 0));
  // twin hydraulic rams from the forearm down into the head (front side)
  for (const sx of [1, -1]) g.add(piston(V(sx * 0.1, 0.24, 0.13), V(sx * 0.1, -0.09, 0.13), k.paint, k.rod, 0.035));
  // head (centre -0.25 from the wrist = -1.05 from the shoulder)
  const H = -0.26;
  g.add(m(bbox(0.74, 0.36, 0.44, 0.04), k.body, 0, H, 0));
  // hazard paint on both broad faces + top band
  for (const z of [0.225, -0.225]) g.add(m(bbox(0.5, 0.2, 0.02, 0.006), k.paint, 0, H + 0.02, z, 0, 0, 0, false));
  g.add(m(box(0.08, 0.2, 0.026), k.dark, -0.1, H + 0.02, 0.226, 0, 0, 0.5, false));
  g.add(m(box(0.08, 0.2, 0.026), k.dark, 0.1, H + 0.02, 0.226, 0, 0, 0.5, false));
  // heavy end caps
  for (const sx of [1, -1]) {
    g.add(m(cylX(0.2, 0.07, 12), k.dark, sx * 0.4, H, 0));
    g.add(m(cylX(0.11, 0.03, 10), k.trim, sx * 0.45, H, 0, 0, 0, 0, false));
  }
  // striking face + teeth
  g.add(m(bbox(0.66, 0.05, 0.4, 0.01), k.dark, 0, H - 0.2, 0));
  for (let i = -2; i <= 2; i++) {
    if (!k.up && i === 1) continue; // a missing tooth on salvage heads
    g.add(m(new THREE.ConeGeometry(0.06, 0.08, 4).rotateX(Math.PI), k.dark, i * 0.13, H - 0.255, 0, 0, 0, 0, false));
  }
  bolts(g, [[-0.3, H + 0.13, 0.225], [0.3, H + 0.13, 0.225], [-0.3, H - 0.12, 0.225], [0.3, H - 0.12, 0.225]], k.trim, 'z', 0.02);
  // hose from the forearm into the ram manifold (outer side)
  g.add(hose([V(s * 0.12, 0.22, -0.08), V(s * 0.2, 0.05, -0.1), V(s * 0.16, -0.08, -0.05)], 0.022, k.rubber, 8));
  if (!k.up) g.add(m(box(0.16, 0.12, 0.02), k.rust, -s * 0.22, H - 0.08, -0.226, 0, 0, 0.2, false));
  else g.add(m(box(0.76, 0.03, 0.46), k.trim, 0, H + 0.17, 0, 0, 0, 0, false));
  const tip = node(g, 0, H - 0.2, 0);
  return { object: g, tip, glow: [k.paint] };
}

// ------------------------------------------------------------------ rivet gun (gun_arm)
/**
 * Industrial rivet gun: boxy receiver, rivet feed strip on the outer side, pneumatic tank in the
 * accent paint, short vented barrel shroud, flat driver nose. Light barrel recoil.
 */
function rivetGun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  collar(g, k, 0.09);
  // receiver
  g.add(m(bbox(0.24, 0.34, 0.28, 0.03), k.body, 0, -0.2, 0));
  g.add(m(box(0.25, 0.05, 0.29), k.paint, 0, -0.08, 0, 0, 0, 0, false));
  g.add(m(box(0.14, 0.12, 0.02), k.inner, 0, -0.24, 0.142, 0, 0, 0, false));
  // rivet feed strip (outer side) with rivet heads
  g.add(m(bbox(0.09, 0.3, 0.2, 0.015), k.body2, s * 0.165, -0.2, 0));
  for (let i = 0; i < 4; i++) g.add(m(cylX(0.03, 0.05, 6), k.trim, s * 0.22, -0.09 - i * 0.075, 0.03, 0, 0, 0, false));
  // pneumatic tank under the receiver (behind) + air hose up the forearm
  g.add(m(cyl(0.055, 0.055, 0.3, 10), k.paint, 0, -0.22, -0.18));
  g.add(m(cyl(0.035, 0.035, 0.03, 8), k.trim, 0, -0.06, -0.18, 0, 0, 0, false));
  g.add(hose([V(0, -0.06, -0.18), V(0, 0.1, -0.16), V(-s * 0.06, 0.24, -0.1)], 0.018, k.rubber, 8));
  // vented barrel shroud
  g.add(m(bbox(0.17, 0.18, 0.17, 0.02), k.dark, 0, -0.46, 0));
  for (let i = 0; i < 3; i++) g.add(m(box(0.18, 0.02, 0.06), k.inner, 0, -0.41 - i * 0.05, 0.06, 0, 0, 0, false));
  // recoiling barrel + driver nose
  const barrel = new THREE.Group();
  barrel.add(m(cyl(0.045, 0.05, 0.16, 10), k.rod, 0, -0.6, 0));
  barrel.add(m(cyl(0.075, 0.075, 0.045, 10), k.dark, 0, -0.665, 0));
  barrel.add(m(new THREE.TorusGeometry(0.06, 0.016, 5, 10), k.paint, 0, -0.69, 0, Math.PI / 2, 0, 0, false));
  g.add(barrel);
  if (k.up) g.add(m(box(0.03, 0.26, 0.03), k.trim, 0, -0.2, 0.152, 0, 0, 0, false));
  const muzzle = node(g, 0, -0.68, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [k.paint],
    update(u) {
      barrel.position.y = 0.055 * recoil(sinceKick(g, u), 0.09);
    },
  };
}

// ------------------------------------------------------------------ autocannon (blaster_arm)
/**
 * Scrap autocannon: big breech block that sleeves over the bare forearm, ammo drum on the outer
 * side with a feed chute, red band paint, heavy barrel with jacket, recoil buffers and a muzzle
 * brake. fx.core = the recoiling barrel assembly (heavy kick).
 */
function autocannon(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  // breech block (extends up over the bare forearm frame)
  g.add(m(bbox(0.32, 0.46, 0.36, 0.04), k.body, 0, -0.05, 0));
  g.add(m(box(0.33, 0.07, 0.37), k.paint, 0, 0.1, 0, 0, 0, 0, false));
  g.add(m(bbox(0.22, 0.12, 0.05, 0.01), k.body2, 0, -0.02, 0.19, 0, 0, 0, false));
  bolts(g, [[-0.12, -0.22, 0.182], [0.12, -0.22, 0.182], [-0.12, 0.05, 0.182], [0.12, 0.05, 0.182]], k.trim, 'z', 0.02);
  // ammo drum + feed chute (outer side)
  g.add(m(cylX(0.15, 0.13, 14), k.body2, s * 0.25, 0.0, -0.04));
  g.add(m(cylX(0.08, 0.135, 10), k.dark, s * 0.25, 0.0, -0.04, 0, 0, 0, false));
  g.add(m(box(0.03, 0.2, 0.08), k.paint, s * 0.322, 0.0, -0.04, 0, 0, 0, false));
  g.add(m(bbox(0.1, 0.16, 0.1, 0.01), k.dark, s * 0.18, -0.15, -0.04));
  // barrel mount ring
  g.add(m(cyl(0.12, 0.13, 0.06, 12), k.dark, 0, -0.3, 0));
  // recoiling barrel assembly
  const barrel = new THREE.Group();
  const heatMat = heatMaterial();
  barrel.add(m(cyl(0.085, 0.085, 0.16, 12), k.body2, 0, -0.38, 0));        // jacket
  barrel.add(m(cyl(0.055, 0.055, 0.14, 10), heatMat, 0, -0.52, 0));         // bare barrel (heats up)
  barrel.add(m(bbox(0.2, 0.08, 0.13, 0.012), k.dark, 0, -0.6, 0));          // muzzle brake
  barrel.add(m(box(0.21, 0.03, 0.05), k.inner, 0, -0.6, 0, 0, 0, 0, false)); // brake ports
  barrel.add(m(box(0.1, 0.03, 0.135), k.paint, 0, -0.43, 0, 0, 0, 0, false));
  g.add(barrel);
  // recoil buffers either side of the barrel (stay with the breech)
  for (const sx of [1, -1]) g.add(m(cyl(0.032, 0.032, 0.22, 8), k.rod, sx * 0.12, -0.38, 0.03, 0, 0, 0, false));
  g.add(hose([V(-s * 0.12, 0.12, -0.19), V(-s * 0.16, -0.05, -0.2), V(-s * 0.06, -0.26, -0.12)], 0.02, k.rubber, 8));
  if (!k.up) g.add(m(box(0.12, 0.1, 0.02), k.rust, -s * 0.08, -0.15, -0.182, 0, 0, 0.3, false));
  else g.add(m(box(0.34, 0.025, 0.38), k.trim, 0, -0.27, 0, 0, 0, 0, false));
  const muzzle = node(g, 0, -0.64, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [k.paint], fx: { core: barrel }, heatMats: [heatMat],
    update(u) {
      barrel.position.y = 0.13 * recoil(sinceKick(g, u), 0.22);
    },
  };
}

// ------------------------------------------------------------------ focus laser (laser_arm)
/** The rare high-tech emitter: finned housing, three hot coil rings, prism lens with a halo (pink). */
function laser(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  const a = ctx.def.visual.accent;
  const coil = stdMat(0x301018, { emissive: a, emissiveIntensity: 1.1, roughness: 0.4 });
  collar(g, k, 0.09);
  g.add(m(cyl(0.12, 0.1, 0.36, 12), k.body, 0, -0.2, 0));
  // capacitor on the outer side
  g.add(m(cyl(0.045, 0.045, 0.3, 8), coil, s * 0.14, -0.16, -0.04));
  // cooling fins ("+" from above)
  g.add(m(bbox(0.42, 0.26, 0.025, 0.006), k.dark, 0, -0.16, 0));
  g.add(m(bbox(0.025, 0.26, 0.42, 0.006), k.dark, 0, -0.16, 0));
  for (let i = 0; i < 3; i++) g.add(m(new THREE.TorusGeometry(0.125 - i * 0.01, 0.026, 6, 14), coil, 0, -0.33 - i * 0.055, 0, Math.PI / 2, 0, 0, false));
  g.add(m(cyl(0.055, 0.09, 0.12, 10), k.dark, 0, -0.5, 0));
  const lens = new THREE.Group();
  lens.position.set(0, -0.58, 0);
  const prism = m(new THREE.OctahedronGeometry(0.08), new THREE.MeshBasicMaterial({ color: 0xffa0c0 }), 0, 0, 0, 0, 0, 0, false);
  prism.scale.set(1, 1.5, 1);
  const halo = m(sph(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, 0, 0, 0, false);
  halo.name = 'halo';
  lens.add(prism, halo);
  g.add(lens);
  if (k.up) g.add(m(box(0.25, 0.02, 0.25), k.trim, 0, -0.05, 0, 0, 0, 0, false));
  const muzzle = node(g, 0, -0.64, 0);
  return { object: g, muzzle, tip: muzzle, glow: [coil], fx: { lens } };
}

// ------------------------------------------------------------------ robot-space plate driver
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _e = new THREE.Euler();
const _hand = new THREE.Vector3();
const _pr = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _v = new THREE.Vector3();
const IDENTITY = new THREE.Quaternion();

interface PlateCfg {
  /** Hand point in the driven object's PARENT local space. */
  anchor: THREE.Vector3;
  /** Rest: plate centre = hand + this (upper space, x mirrored by side). */
  restOff: THREE.Vector3;
  /** Rest tilt: face turned up toward the camera (rad). */
  tilt: number;
  /** Raised: plate centre = hand + this (upper space, x mirrored by side). */
  raisedOff: THREE.Vector3;
  /** Raised: if set, plate centre x is pulled toward side * raisedX (centred on the torso) by `centre`. */
  raisedX: number;
  centre: number;
  /** Plate half extents for clamping the handle (local x, y) and the handle's z. */
  hw: number;
  hh: number;
}

/**
 * Drives `drv` (child of the wrist / held holder) in ROBOT space every matrix update.
 * `handle` (child of drv) is slid to the hand's projection onto the plate's back.
 */
function plateDriver(drv: THREE.Object3D, handle: THREE.Object3D, cfg: PlateCfg) {
  const st = { upper: null as THREE.Object3D | null, raise: 0, side: 1 as 1 | -1 };
  const qRest = new THREE.Quaternion();
  const q = new THREE.Quaternion();
  const base = drv.updateMatrixWorld.bind(drv);
  drv.updateMatrixWorld = (force?: boolean) => {
    const parent = drv.parent;
    const upper = st.upper;
    if (upper && parent) {
      const k = THREE.MathUtils.clamp(st.raise, 0, 1);
      const sm = k * k * (3 - 2 * k);
      const side = st.side;
      // rest (upper space): normal -> outward (side * X), face tilted up; width along robot Z
      qRest.setFromEuler(_e.set(0, 0, side * cfg.tilt)).multiply(_qa.setFromEuler(_e.set(0, side * Math.PI / 2, 0)));
      q.slerpQuaternions(qRest, IDENTITY, sm);
      orientInSpace(drv, upper, q);
      // hand in upper space
      _hand.copy(cfg.anchor);
      parent.localToWorld(_hand);
      upper.worldToLocal(_hand);
      _pr.set(cfg.restOff.x * side, cfg.restOff.y, cfg.restOff.z).add(_hand);
      _pa.set(cfg.raisedOff.x * side, cfg.raisedOff.y, cfg.raisedOff.z).add(_hand);
      _pa.x = THREE.MathUtils.lerp(_pa.x, side * cfg.raisedX, cfg.centre);
      _pr.lerp(_pa, sm);
      upper.localToWorld(_pr);
      parent.worldToLocal(_pr);
      drv.position.copy(_pr);
      // handle: the hand projected onto the plate's back (clamped inside the plate)
      _v.copy(cfg.anchor).sub(drv.position).applyQuaternion(_qb.copy(drv.quaternion).invert());
      handle.position.x = THREE.MathUtils.clamp(_v.x, -cfg.hw, cfg.hw);
      handle.position.y = THREE.MathUtils.clamp(_v.y, -cfg.hh, cfg.hh);
    }
    base(force);
  };
  return (u: ToolUpdate) => {
    st.upper = u.upper;
    st.raise = u.raise;
    st.side = u.side;
  };
}

// ------------------------------------------------------------------ riot shield (shield_arm)
/**
 * Heavy military / riot shield: tall chamfered slab with a vision slit, reinforcement ribs, rim,
 * bolts and a mint accent band; a real grip bar with standoffs on the back follows the hand.
 */
function shield(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  collar(g, k, 0.1);
  g.add(m(bbox(0.18, 0.1, 0.18, 0.02), k.dark, 0, -0.07, 0));
  const W = 1.04, H = 1.18;
  const drv = new THREE.Group();
  drv.position.set(0, -0.2, 0.2);
  // plate frame: normal +Z, width X, height Y
  drv.add(m(bbox(W, H, 0.07, 0.03), k.body, 0, 0, 0));
  drv.add(m(bbox(W * 0.82, H * 0.62, 0.04, 0.015), k.body2, 0, -0.08, 0.045));
  // vision slit near the top
  drv.add(m(box(W * 0.44, 0.05, 0.02), k.inner, 0, H * 0.36, 0.045, 0, 0, 0, false));
  // horizontal ribs + accent band
  for (const y of [-0.42, 0.2]) drv.add(m(bbox(W * 0.9, 0.06, 0.05, 0.012), k.dark, 0, y, 0.06, 0, 0, 0, false));
  drv.add(m(box(W * 0.92, 0.09, 0.02), k.paint, 0, H * 0.25, 0.048, 0, 0, 0, false));
  // rim
  drv.add(m(box(W + 0.04, 0.05, 0.09), k.trim, 0, H / 2, 0, 0, 0, 0, false));
  drv.add(m(box(W + 0.04, 0.05, 0.09), k.dark, 0, -H / 2, 0, 0, 0, 0, false));
  bolts(drv, [[-0.44, 0.5, 0.045], [0.44, 0.5, 0.045], [-0.44, -0.5, 0.045], [0.44, -0.5, 0.045], [0, -0.5, 0.045]], k.trim, 'z', 0.024);
  if (!k.up) drv.add(m(box(0.22, 0.16, 0.02), k.rust, 0.25, -0.3, 0.066, 0, 0, 0.25, false));
  // grip bar on the back (moves with the hand)
  const handle = new THREE.Group();
  handle.position.z = -0.1;
  handle.add(m(cyl(0.03, 0.03, 0.26, 8), k.dark, 0, 0, 0));
  for (const y of [0.13, -0.13]) handle.add(m(box(0.06, 0.04, 0.1), k.dark, 0, y, 0.04, 0, 0, 0, false));
  drv.add(handle);
  const face = node(drv, 0, 0, 0.08);
  g.add(drv);
  const drive = plateDriver(drv, handle, {
    anchor: V(0, -0.08, 0),
    restOff: V(0.17, 0.26, 0.04), tilt: 0.35,
    raisedOff: V(0, 0.02, 0.15), raisedX: 0.1, centre: 0.85,
    hw: W / 2 - 0.08, hh: H / 2 - 0.15,
  });
  const tip = node(g, 0, -0.3, 0.2);
  return { object: g, tip, glow: [k.paint], fx: { plate: face }, update: drive };
}

// ------------------------------------------------------------------ registry
// ------------------------------------------------------------------ machine gun (mg_arm, Phase 6.1)
/** Dark gunmetal barrel material the rig heats (emissive) - one per tool instance. */
function heatMaterial() {
  return stdMat(0x34363a, { roughness: 0.5, metalness: 0.7, emissive: 0x000000 });
}

/**
 * Belt-fed machine gun: compact receiver on the wrist, ammo box on the outer side with a hanging
 * belt, perforated cooling jacket around a long barrel (heats up red), conical flash hider.
 * fx.barrel = vibrating barrel group (rapid recoil), heatMats = barrel + jacket holes.
 */
function machineGun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const s = ctx.side;
  const heat = heatMaterial();
  collar(g, k, 0.09);
  g.add(m(bbox(0.22, 0.3, 0.26, 0.025), k.body, 0, -0.18, 0));               // receiver
  g.add(m(box(0.23, 0.04, 0.27), k.paint, 0, -0.06, 0, 0, 0, 0, false));
  g.add(m(bbox(0.16, 0.16, 0.2, 0.015), k.body2, s * 0.2, -0.16, -0.02));      // ammo box
  g.add(m(box(0.03, 0.12, 0.16), k.paint, s * 0.285, -0.16, -0.02, 0, 0, 0, false));
  for (let i = 0; i < 5; i++) g.add(m(box(0.03, 0.04, 0.025), k.trim, s * (0.12 - i * 0.02), -0.255 - i * 0.012, 0.11 - i * 0.004, 0.3, 0, 0, false)); // belt links
  g.add(m(box(0.05, 0.1, 0.06), k.dark, 0, -0.18, -0.16));                    // rear grip / buffer
  const barrel = new THREE.Group();
  barrel.add(m(cyl(0.07, 0.07, 0.34, 12), k.dark, 0, -0.5, 0));                // jacket
  for (let i = 0; i < 4; i++) barrel.add(m(cyl(0.072, 0.072, 0.025, 12), heat, 0, -0.38 - i * 0.075, 0, 0, 0, 0, false)); // hot vent rings
  barrel.add(m(cyl(0.032, 0.032, 0.16, 8), heat, 0, -0.74, 0));               // bare barrel tip
  barrel.add(m(cyl(0.05, 0.034, 0.08, 8), k.inner, 0, -0.84, 0));             // flash hider
  g.add(barrel);
  if (k.up) g.add(m(box(0.03, 0.22, 0.03), k.trim, 0, -0.18, 0.135, 0, 0, 0, false));
  const muzzle = node(g, 0, -0.88, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [k.paint], fx: { barrel }, heatMats: [heat],
    update(u) {
      const r = recoil(sinceKick(g, u), 0.06);
      barrel.position.y = 0.03 * r;
      barrel.position.x = (Math.random() - 0.5) * 0.012 * r;
    },
  };
}

const ARM: ArmFrameSpec = { upperLen: 0.46, foreLen: 0.44, forearm: 'full' };

export const TOOL_SPECS: Record<string, ToolSpec> = {
  stub: { frame: { upperLen: 0.2, foreLen: 0.05, forearm: 'stump' }, build: stubWires },
  // wrist -0.86, tip -0.19 -> -1.05
  basic_arm: { frame: { upperLen: 0.46, foreLen: 0.4, forearm: 'full' }, build: fist },
  // wrist -0.80, head centre -0.26 -> -1.06, tip -0.46 -> -1.26
  hammer_arm: { frame: { upperLen: 0.44, foreLen: 0.36, forearm: 'full', heavy: true }, build: hammer },
  // wrist -0.84, muzzle -0.68 -> -1.52
  gun_arm: { frame: { upperLen: 0.46, foreLen: 0.38, forearm: 'light' }, build: rivetGun },
  // wrist -0.86, muzzle -0.64 -> -1.50
  laser_arm: { frame: { upperLen: 0.46, foreLen: 0.4, forearm: 'light' }, build: laser },
  // wrist -0.64 (breech sleeves the bare forearm), muzzle -0.64 -> -1.28
  blaster_arm: { frame: { upperLen: 0.4, foreLen: 0.24, forearm: 'none', heavy: true }, build: autocannon },
  shield_arm: { frame: ARM, build: shield },
  // wrist -0.84, muzzle -0.88 -> -1.72
  mg_arm: { frame: { upperLen: 0.46, foreLen: 0.38, forearm: 'light' }, build: machineGun },
};

// ------------------------------------------------------------------ held scrap plate
/**
 * Held item (scrap plate): origin = grip (rig mounts it at the hand). A dented, rusty plate with a
 * bent corner, gripped by a welded strap handle; the hand holds it near the plate's outer edge.
 * Not driven (ground pickup): lies flat (face up).
 */
export function buildHeldTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const metal = stdMat(ctx.def.visual.color, { metalness: 0.55, roughness: 0.82 });
  const rust = stdMat(ctx.def.visual.accent, { metalness: 0.2, roughness: 0.95 });
  const W = 0.9, H = 0.82;
  const drv = new THREE.Group();
  drv.rotation.x = -Math.PI / 2; // flat on the ground until a rig drives it
  // plate: normal +Z
  const main = m(bbox(W, H, 0.05, 0.015), metal, 0, 0, 0);
  main.rotation.set(0.04, -0.05, 0.03);
  drv.add(main);
  drv.add(m(box(0.3, 0.26, 0.05), metal, W / 2 - 0.12, H / 2 - 0.1, 0.05, -0.45, 0.2, 0.3)); // bent corner
  drv.add(m(box(0.22, 0.2, 0.05), metal, -W / 2 + 0.02, -H / 2 + 0.14, 0.02, 0.1, 0.4, 0.1));  // torn flap
  drv.add(m(box(0.32, 0.22, 0.02), rust, -0.18, 0.16, 0.03, 0, 0, 0, false));
  drv.add(m(box(0.2, 0.3, 0.02), rust, 0.2, -0.2, 0.03, 0, 0, 0, false));
  drv.add(m(box(0.4, 0.04, 0.02), k.dark, -0.05, -0.02, 0.032, 0, 0, 0.08, false)); // dent crease
  bolts(drv, [[-0.36, 0.32, 0.03], [0.36, -0.32, 0.03], [-0.36, -0.3, 0.03], [0.05, 0.34, 0.03]], k.dark, 'z', 0.03);
  // welded strap handle on the back
  const handle = new THREE.Group();
  handle.position.z = -0.07;
  handle.add(m(box(0.06, 0.28, 0.04), k.dark, 0, 0, 0));
  for (const y of [0.13, -0.13]) handle.add(m(box(0.06, 0.04, 0.07), k.dark, 0, y, 0.035, 0, 0, 0, false));
  drv.add(handle);
  const face = node(drv, 0, 0, 0.06);
  g.add(drv);
  const drive = plateDriver(drv, handle, {
    anchor: V(0, 0, 0),
    // rest: along the outer side, the hand near the plate's rear edge
    restOff: V(0.1, 0.05, 0.28), tilt: 0.35,
    // raised: in front, the hand near the plate's outer edge (plate extends toward the centre)
    raisedOff: V(-0.3, 0.02, 0.1), raisedX: 0.12, centre: 0.4,
    hw: W / 2 - 0.08, hh: H / 2 - 0.15,
  });
  return { object: g, tip: node(g), glow: [], fx: { plate: face }, update: drive };
}

// ------------------------------------------------------------------ back coil (overclock_coil)
/**
 * Back (extra) part: origin = back socket, extends along -Z. Industrial overclock generator:
 * mounting plate, horizontal motor drum with cooling fins, two hot coil rings (accent orange),
 * an exhaust stack and power cables into the back.
 */
export function buildBackTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const hot = stdMat(0x2a1408, { emissive: ctx.def.visual.accent, emissiveIntensity: 1.1, roughness: 0.5 });
  g.add(m(bbox(0.56, 0.6, 0.08, 0.015), k.dark, 0, 0.05, -0.04));
  // motor drum (axis X) with fins
  g.add(m(cylX(0.2, 0.5, 16), k.body, 0, 0.1, -0.26));
  for (let i = -2; i <= 2; i++) g.add(m(cylX(0.235, 0.025, 14), k.dark, i * 0.09, 0.1, -0.26, 0, 0, 0, false));
  for (const sx of [1, -1]) g.add(m(cylX(0.15, 0.05, 14), k.trim, sx * 0.27, 0.1, -0.26));
  // coil rings around a vertical capacitor
  g.add(m(cyl(0.09, 0.09, 0.5, 12), k.body2, 0, 0.42, -0.24));
  for (let i = 0; i < 2; i++) g.add(m(new THREE.TorusGeometry(0.15, 0.04, 8, 16), hot, 0, 0.36 + i * 0.16, -0.24, Math.PI / 2, 0, 0, false));
  // exhaust stack + hazard paint
  g.add(m(cyl(0.05, 0.065, 0.36, 8), k.dark, 0.2, 0.42, -0.12));
  g.add(m(box(0.5, 0.05, 0.02), k.paint, 0, -0.18, -0.09, 0, 0, 0, false));
  g.add(hose([V(-0.2, -0.1, -0.05), V(-0.28, -0.05, -0.2), V(-0.2, 0.05, -0.32)], 0.022, k.rubber, 8));
  bolts(g, [[-0.22, 0.28, -0.002], [0.22, 0.28, -0.002], [-0.22, -0.18, -0.002], [0.22, -0.18, -0.002]], k.trim, 'z', 0.02);
  const tip = node(g, 0, 0.7, -0.24);
  return { object: g, tip, glow: [hot] };
}

