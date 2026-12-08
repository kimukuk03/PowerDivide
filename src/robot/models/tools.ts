import * as THREE from 'three';
import { orientInSpace, type ArmFrameSpec, type ToolCtx, type ToolModel, type ToolUpdate } from '../contract';
import { Palette, V, bbox, box, cyl, cylX, cylZ, facet, facetX, part, sph, torus, type Bucket } from './bodyKit';

/**
 * Weapon tools mounted on the arm's wrist (Phase 6.1 art pass: merged, cached segments).
 *
 * Direction: industrial tools and conventional firearms. Lower tier = scrap fist, hydraulic sledge,
 * rivet gun, dented plate; industrial / upper = autocannon, machine gun, riot shield; the Focus Laser
 * is the one rare high-tech emitter (pink). Accent colour (parts.ts `visual.accent`) is used as PAINT
 * (bands, tanks, guards) so every weapon stays readable at ~100 px robot height. The robot's tier
 * (ctx.look = donor look) sets the finish: lower = grime / rust patches / missing teeth, mid = hazard
 * bands, upper = smooth silver body with graphite trim.
 *
 * Performance: every rigid piece is ONE segment (bodyKit part()): primitives merged per material,
 * geometry cached per (tool, tier, side) and shared across robots; materials per tool instance
 * (Palette with part = def.visual.color, accent = def.visual.accent). `heat` is per instance.
 *
 * Convention: tool origin = wrist joint; the tool extends along -Y (continuing the forearm), front +Z.
 * Required nodes: `tip` (strike point), `muzzle` (ranged), fx: laser `lens`, cannon `core`
 * (= the recoiling barrel), machine gun `barrel`, shield / plate `plate` (a node on the plate's OUTER face).
 * Reach from the SHOULDER at a straight arm (frame upperLen + foreLen + tool):
 *   fist tip -1.05, hammer head centre -1.05 (tip -1.25), rivet gun muzzle -1.50, cannon muzzle -1.28,
 *   laser muzzle -1.50, machine gun muzzle -1.72.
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

const ZERO = new THREE.Vector3();

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** Per-instance palette: part = weapon body colour, accent = weapon identity paint; tier from the look. */
function palFor(ctx: ToolCtx) {
  return new Palette(ctx.look, { part: ctx.def.visual.color, accent: ctx.def.visual.accent });
}

/** One rigid merged segment under `parent` (recipe coordinates in `parent` space). */
function seg(parent: THREE.Object3D, pal: Palette, key: string, recipe: (b: Bucket) => void, at = ZERO) {
  return part(parent, pal, key, at, recipe);
}

const keyOf = (name: string, pal: Palette, side: number) => `tool:${name}:${pal.tk}:${side}`;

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
function collar(b: Bucket, r = 0.1) {
  b.add('frame', cyl(r, r * 1.08, 0.06, 12), 0, -0.02, 0);
}

/** Tier mark on a tool face: lower = rust patch, mid = hazard band, upper = graphite trim line. */
function tierMark(b: Bucket, pal: Palette, w: number, x: number, y: number, z: number) {
  if (pal.tk === 'l') b.add('rust', box(w * 0.5, w * 0.4, 0.02), x, y, z, 0, 0, 0.3, false);
  else if (pal.tk === 'm') b.add('hazard', box(w, 0.05, 0.02), x, y, z, 0, 0, 0, false);
  else b.add('trim', box(w, 0.02, 0.02), x, y, z, 0, 0, 0, false);
}

// ------------------------------------------------------------------ fist (basic_arm)
/** Scrap claw fist: chunky palm, knuckle guard in the accent paint, three hooked fingers, thumb. */
function fist(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const up = pal.tk === 'u';
  seg(g, pal, keyOf('fist', pal, s), (b) => {
    // Phase 7: smaller, more mechanical hand (was a toy-like 0.27 m block): palm, knuckle bar,
    // three two-segment fingers on pins, opposed thumb, tendon hose
    collar(b, 0.085);
    // Phase 9: faceted palm tapering toward the knuckles (no round blob), chamfered knuckle guard,
    // three tapered two-segment fingers on pin joints, opposed thumb on a pivot
    const palm: [number, number][] = up
      ? [[-0.09, -0.04], [0.09, -0.04], [0.11, -0.1], [0.095, -0.18], [-0.095, -0.18], [-0.11, -0.1]]
      : [[-0.095, -0.04], [0.095, -0.04], [0.11, -0.09], [0.105, -0.18], [-0.105, -0.18], [-0.11, -0.09]];
    b.add('part', facet(palm, up ? 0.15 : 0.18, up ? 0.025 : 0.02, { bulge: up ? 0.025 : 0.012 }), 0, 0, 0);
    b.add('accent', facet([[-0.115, -0.115], [0.115, -0.115], [0.105, -0.17], [-0.105, -0.17]], 0.07, 0.012), 0, 0, 0.09);
    b.bolts('trim', [[-0.07, -0.14, 0.128], [0.07, -0.14, 0.128]], 'z', 0.015);
    for (let i = -1; i <= 1; i++) {
      b.add('frame', facetX([[-0.035, 0], [0.035, 0], [0.028, -0.07], [-0.028, -0.07]], 0.05, 0.008), i * 0.07, -0.18, 0.06);
      b.add('frame', facetX([[-0.028, 0], [0.028, 0], [0.012, -0.065], [-0.018, -0.06]], 0.044, 0.006), i * 0.07, -0.245, 0.075, 0.6, 0, 0);
      b.add('rod', cylX(0.015, 0.06, 6), i * 0.07, -0.248, 0.07);
    }
    b.add('frame', facetX([[-0.035, 0.05], [0.035, 0.05], [0.026, -0.06], [-0.022, -0.06]], 0.05, 0.008), -s * 0.13, -0.12, 0.08, 0, 0, -s * 0.35);
    b.add('rod', cylZ(0.02, 0.05, 6), -s * 0.115, -0.08, 0.08);
    b.hose('rubber', [V(s * 0.08, 0.14, -0.05), V(s * 0.11, 0.0, -0.07), V(s * 0.1, -0.09, -0.08)], 0.014, 8);
    tierMark(b, pal, 0.16, s * 0.03, -0.09, -0.105);
  });
  const tip = node(g, 0, -0.19, 0.04);
  return { object: g, tip, glow: [pal.get('accent')] };
}

// ------------------------------------------------------------------ stub (bare socket)
/** Torn socket: ripped shell flaps, dangling wires, a flickering spark. */
function stubWires(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  seg(g, pal, keyOf('stub', pal, 1), (b) => {
    b.add('frame', cyl(0.12, 0.1, 0.1, 9), 0, -0.03, 0);
    b.add('part', box(0.1, 0.12, 0.03), 0.07, -0.1, 0.07, 0.4, 0.3, 0.3);
    b.add('part', box(0.09, 0.1, 0.03), -0.08, -0.09, -0.05, -0.5, 0.2, -0.4);
    b.hose('energy', [V(0.03, -0.05, 0.02), V(0.06, -0.16, 0.05), V(0.03, -0.25, 0.09)], 0.016, 6);
    b.hose('rubber', [V(-0.03, -0.05, -0.01), V(-0.07, -0.15, -0.03), V(-0.05, -0.22, 0.01)], 0.014, 6);
    b.hose('rod', [V(0.0, -0.05, 0.0), V(-0.01, -0.13, 0.04), V(0.02, -0.19, 0.0)], 0.01, 6);
  });
  const spark = new THREE.Mesh(sph(0.028, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffd080 }));
  spark.position.set(0.03, -0.26, 0.09);
  g.add(spark);
  const tip = node(g, 0, -0.2, 0);
  return {
    object: g, tip, glow: [pal.get('energy')],
    update() {
      spark.visible = Math.random() < 0.35;
    },
  };
}

// ------------------------------------------------------------------ hammer (hammer_arm)
/**
 * Hydraulic sledge: square haft block, twin pistons from the forearm into the head, a wide
 * steel head with end caps and accent paint, toothed striking face (-Y).
 */
function hammer(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const H = -0.26;
  seg(g, pal, keyOf('hammer', pal, s), (b) => {
    collar(b, 0.11);
    b.add('frame', bbox(0.17, 0.12, 0.17, 0.02), 0, -0.08, 0);
    for (const sx of [1, -1]) b.piston(V(sx * 0.1, 0.24, 0.13), V(sx * 0.1, -0.09, 0.13), 0.035, 'frame');
    b.add('part', bbox(0.74, 0.36, 0.44, pal.tk === 'u' ? 0.07 : 0.04), 0, H, 0);
    for (const z of [0.225, -0.225]) b.add('accent', bbox(0.5, 0.2, 0.02, 0.006), 0, H + 0.02, z);
    for (const x of [-0.1, 0.1]) b.add('inner', box(0.08, 0.2, 0.026), x, H + 0.02, 0.226, 0, 0, 0.5, false);
    for (const sx of [1, -1]) {
      b.add('frame', cylX(0.2, 0.07, 12), sx * 0.4, H, 0);
      b.add('trim', cylX(0.11, 0.03, 10), sx * 0.45, H, 0);
    }
    b.add('frame', bbox(0.66, 0.05, 0.4, 0.01), 0, H - 0.2, 0);
    for (let i = -2; i <= 2; i++) {
      if (pal.tk === 'l' && i === 1) continue; // a missing tooth on salvage heads
      b.add('frame', new THREE.ConeGeometry(0.06, 0.08, 4).rotateX(Math.PI), i * 0.13, H - 0.255, 0);
    }
    b.bolts('trim', [[-0.3, H + 0.13, 0.225], [0.3, H + 0.13, 0.225], [-0.3, H - 0.12, 0.225], [0.3, H - 0.12, 0.225]], 'z', 0.02);
    b.hose('rubber', [V(s * 0.12, 0.22, -0.08), V(s * 0.2, 0.05, -0.1), V(s * 0.16, -0.08, -0.05)], 0.022, 8);
    tierMark(b, pal, 0.3, -s * 0.2, H - 0.08, -0.236);
  });
  const tip = node(g, 0, H - 0.2, 0);
  return { object: g, tip, glow: [pal.get('accent')] };
}

// ------------------------------------------------------------------ rivet gun (gun_arm)
/**
 * Industrial rivet gun: boxy receiver, rivet feed strip on the outer side, pneumatic tank in the
 * accent paint, short vented barrel shroud, flat driver nose. Light barrel recoil.
 */
function rivetGun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const k = keyOf('rivet', pal, s);
  seg(g, pal, k, (b) => {
    collar(b, 0.09);
    b.add('part', bbox(0.24, 0.34, 0.28, pal.tk === 'u' ? 0.05 : 0.03), 0, -0.2, 0);
    b.add('accent', box(0.25, 0.05, 0.29), 0, -0.08, 0);
    b.add('inner', box(0.14, 0.12, 0.02), 0, -0.24, 0.142, 0, 0, 0, false);
    b.add('part2', bbox(0.09, 0.3, 0.2, 0.015), s * 0.165, -0.2, 0);
    for (let i = 0; i < 4; i++) b.add('trim', cylX(0.03, 0.05, 6), s * 0.22, -0.09 - i * 0.075, 0.03);
    b.add('accent', cyl(0.055, 0.055, 0.3, 10), 0, -0.22, -0.18);
    b.add('trim', cyl(0.035, 0.035, 0.03, 8), 0, -0.06, -0.18);
    b.hose('rubber', [V(0, -0.06, -0.18), V(0, 0.1, -0.16), V(-s * 0.06, 0.24, -0.1)], 0.018, 8);
    b.add('frame', bbox(0.17, 0.18, 0.17, 0.02), 0, -0.46, 0);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.18, 0.02, 0.06), 0, -0.41 - i * 0.05, 0.06, 0, 0, 0, false);
    tierMark(b, pal, 0.2, 0, -0.3, 0.145);
  });
  const barrel = seg(g, pal, k + ':barrel', (b) => {
    b.add('rod', cyl(0.045, 0.05, 0.16, 10), 0, -0.6, 0);
    b.add('frame', cyl(0.075, 0.075, 0.045, 10), 0, -0.665, 0);
    b.add('accent', torus(0.06, 0.016, 5, 10), 0, -0.69, 0, Math.PI / 2, 0, 0, false);
  });
  const muzzle = node(g, 0, -0.68, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')],
    update(u) {
      barrel.position.y = 0.055 * recoil(sinceKick(g, u), 0.09);
    },
  };
}

// ------------------------------------------------------------------ autocannon (blaster_arm)
/**
 * Scrap autocannon: big breech block that sleeves over the bare forearm, ammo drum on the outer
 * side with a feed chute, accent band paint, heavy barrel with jacket, recoil buffers and a muzzle
 * brake. fx.core = the recoiling barrel assembly (heavy kick). The bare barrel heats up (heatMats).
 */
function autocannon(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const k = keyOf('cannon', pal, s);
  seg(g, pal, k, (b) => {
    b.add('part', bbox(0.32, 0.46, 0.36, pal.tk === 'u' ? 0.07 : 0.04), 0, -0.05, 0);
    b.add('accent', box(0.33, 0.07, 0.37), 0, 0.1, 0);
    b.add('part2', bbox(0.22, 0.12, 0.05, 0.01), 0, -0.02, 0.19);
    b.bolts('trim', [[-0.12, -0.22, 0.182], [0.12, -0.22, 0.182], [-0.12, 0.05, 0.182], [0.12, 0.05, 0.182]], 'z', 0.02);
    b.add('part2', cylX(0.15, 0.13, 14), s * 0.25, 0.0, -0.04);
    b.add('frame', cylX(0.08, 0.135, 10), s * 0.25, 0.0, -0.04);
    b.add('accent', box(0.03, 0.2, 0.08), s * 0.322, 0.0, -0.04);
    b.add('frame', bbox(0.1, 0.16, 0.1, 0.01), s * 0.18, -0.15, -0.04);
    b.add('frame', cyl(0.12, 0.13, 0.06, 12), 0, -0.3, 0);
    for (const sx of [1, -1]) b.add('rod', cyl(0.032, 0.032, 0.22, 8), sx * 0.12, -0.38, 0.03);
    b.hose('rubber', [V(-s * 0.12, 0.12, -0.19), V(-s * 0.16, -0.05, -0.2), V(-s * 0.06, -0.26, -0.12)], 0.02, 8);
    tierMark(b, pal, 0.24, -s * 0.06, -0.15, -0.185);
  });
  const barrel = seg(g, pal, k + ':barrel', (b) => {
    b.add('part2', cyl(0.085, 0.085, 0.16, 12), 0, -0.38, 0);
    b.add('heat', cyl(0.055, 0.055, 0.14, 10), 0, -0.52, 0);
    b.add('frame', bbox(0.2, 0.08, 0.13, 0.012), 0, -0.6, 0);
    b.add('inner', box(0.21, 0.03, 0.05), 0, -0.6, 0, 0, 0, 0, false);
    b.add('accent', box(0.1, 0.03, 0.135), 0, -0.43, 0);
  });
  const muzzle = node(g, 0, -0.64, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], fx: { core: barrel }, heatMats: [pal.get('heat')],
    update(u) {
      barrel.position.y = 0.13 * recoil(sinceKick(g, u), 0.22);
    },
  };
}

// ------------------------------------------------------------------ focus laser (laser_arm)
/** The rare high-tech emitter: finned housing, three hot coil rings, prism lens with a halo (pink). */
function laser(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const a = ctx.def.visual.accent;
  seg(g, pal, keyOf('laser', pal, s), (b) => {
    collar(b, 0.09);
    b.add('part', cyl(0.12, 0.1, 0.36, 12), 0, -0.2, 0);
    b.add('energy', cyl(0.045, 0.045, 0.3, 8), s * 0.14, -0.16, -0.04);
    b.add('frame', bbox(0.42, 0.26, 0.025, 0.006), 0, -0.16, 0);
    b.add('frame', bbox(0.025, 0.26, 0.42, 0.006), 0, -0.16, 0);
    for (let i = 0; i < 3; i++) b.add('energy', torus(0.125 - i * 0.01, 0.026, 6, 14), 0, -0.33 - i * 0.055, 0, Math.PI / 2, 0, 0, false);
    b.add('frame', cyl(0.055, 0.09, 0.12, 10), 0, -0.5, 0);
    if (pal.tk !== 'l') b.add('trim', box(0.25, 0.02, 0.25), 0, -0.05, 0, 0, 0, 0, false);
  });
  const lens = new THREE.Group();
  lens.position.set(0, -0.58, 0);
  const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.08), new THREE.MeshBasicMaterial({ color: 0xffa0c0 }));
  prism.scale.set(1, 1.5, 1);
  const halo = new THREE.Mesh(sph(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.name = 'halo';
  lens.add(prism, halo);
  g.add(lens);
  const muzzle = node(g, 0, -0.64, 0);
  return { object: g, muzzle, tip: muzzle, glow: [pal.get('energy')], fx: { lens } };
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
  const pal = palFor(ctx);
  const k = keyOf('shield', pal, 1);
  seg(g, pal, k, (b) => {
    collar(b, 0.1);
    b.add('frame', bbox(0.18, 0.1, 0.18, 0.02), 0, -0.07, 0);
  });
  const W = 1.04, H = 1.18;
  const drv = new THREE.Group();
  drv.position.set(0, -0.2, 0.2);
  seg(drv, pal, k + ':plate', (b) => {
    b.add('part', bbox(W, H, 0.07, pal.tk === 'u' ? 0.05 : 0.03), 0, 0, 0);
    b.add('part2', bbox(W * 0.82, H * 0.62, 0.04, 0.015), 0, -0.08, 0.045);
    b.add('inner', box(W * 0.44, 0.05, 0.02), 0, H * 0.36, 0.045, 0, 0, 0, false);
    for (const y of [-0.42, 0.2]) b.add('frame', bbox(W * 0.9, 0.06, 0.05, 0.012), 0, y, 0.06);
    b.add('accent', box(W * 0.92, 0.09, 0.02), 0, H * 0.25, 0.048, 0, 0, 0, false);
    b.add('trim', box(W + 0.04, 0.05, 0.09), 0, H / 2, 0);
    b.add('frame', box(W + 0.04, 0.05, 0.09), 0, -H / 2, 0);
    b.bolts('trim', [[-0.44, 0.5, 0.045], [0.44, 0.5, 0.045], [-0.44, -0.5, 0.045], [0.44, -0.5, 0.045], [0, -0.5, 0.045]], 'z', 0.024);
    if (pal.tk === 'l') b.add('rust', box(0.22, 0.16, 0.02), 0.25, -0.3, 0.066, 0, 0, 0.25, false);
    else if (pal.tk === 'm') b.add('hazard', box(W * 0.8, 0.07, 0.02), 0, -H * 0.36, 0.05, 0, 0, 0, false);
  });
  const handle = new THREE.Group();
  handle.position.z = -0.1;
  seg(handle, pal, k + ':grip', (b) => {
    b.add('frame', cyl(0.03, 0.03, 0.26, 8), 0, 0, 0);
    for (const y of [0.13, -0.13]) b.add('frame', box(0.06, 0.04, 0.1), 0, y, 0.04);
  });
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
  return { object: g, tip, glow: [pal.get('accent')], fx: { plate: face }, update: drive };
}

// ------------------------------------------------------------------ machine gun (mg_arm, Phase 6.1)
/**
 * Belt-fed machine gun: receiver on the wrist with a carry handle and top cover, ammo box on the
 * outer side with a curved belt feeding the receiver, perforated cooling jacket (vent slots glow
 * with heat) around a long barrel, bipod lugs, conical flash hider.
 * fx.barrel = vibrating barrel group (rapid recoil), heatMats = jacket vent rings + bare barrel.
 */
function machineGun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const s = ctx.side;
  const k = keyOf('mg', pal, s);
  seg(g, pal, k, (b) => {
    collar(b, 0.09);
    b.add('part', bbox(0.22, 0.32, 0.26, pal.tk === 'u' ? 0.045 : 0.025), 0, -0.18, 0);     // receiver
    b.add('part2', bbox(0.18, 0.2, 0.05, 0.012), 0, -0.2, 0.15);                              // top cover (front face)
    b.add('accent', box(0.23, 0.04, 0.27), 0, -0.06, 0);
    b.rod('frame', V(-0.05, -0.08, 0.17), V(-0.05, -0.3, 0.17), 0.014, 5);                   // carry handle
    b.add('frame', box(0.12, 0.022, 0.04), -0.05, -0.19, 0.2);
    b.add('part2', bbox(0.16, 0.18, 0.2, 0.015), s * 0.2, -0.16, -0.02);                      // ammo box
    b.add('accent', box(0.03, 0.12, 0.16), s * 0.285, -0.16, -0.02, 0, 0, 0, false);
    for (let i = 0; i < 6; i++) {                                                             // belt links (curved feed)
      const a = (i / 5) * 1.2;
      b.add('trim', box(0.03, 0.04, 0.026), s * (0.13 - Math.sin(a) * 0.05), -0.25 - Math.sin(a) * 0.05, 0.1 - (1 - Math.cos(a)) * 0.05, 0.3 + a, 0, 0, false);
    }
    b.add('frame', box(0.05, 0.1, 0.06), 0, -0.18, -0.16);                                    // buffer
    b.add('frame', cyl(0.085, 0.08, 0.05, 12), 0, -0.35, 0);                                  // barrel trunnion
    tierMark(b, pal, 0.2, 0, -0.29, -0.135);
  });
  const barrel = seg(g, pal, k + ':barrel', (b) => {
    b.add('frame', cyl(0.07, 0.07, 0.34, 12), 0, -0.5, 0);                                    // jacket
    for (let i = 0; i < 4; i++) b.add('heat', cyl(0.073, 0.073, 0.025, 12), 0, -0.38 - i * 0.075, 0);
    b.add('heat', cyl(0.032, 0.032, 0.16, 8), 0, -0.74, 0);                                   // bare barrel tip
    b.add('frame', box(0.16, 0.03, 0.03), 0, -0.62, 0.0);                                     // bipod lugs
    b.add('inner', cyl(0.05, 0.034, 0.08, 8), 0, -0.84, 0);                                   // flash hider
  });
  const muzzle = node(g, 0, -0.88, 0);
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], fx: { barrel }, heatMats: [pal.get('heat')],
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
 * Not driven (ground pickup): lies flat (face up). Always scrap: built with a lower-tier palette.
 */
export function buildHeldTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = new Palette({ ...ctx.look, tier: 'lower' }, { part: ctx.def.visual.color, accent: ctx.def.visual.accent });
  const W = 0.9, H = 0.82;
  const drv = new THREE.Group();
  drv.rotation.x = -Math.PI / 2; // flat on the ground until a rig drives it
  seg(drv, pal, 'tool:scrapPlate', (b) => {
    b.add('part', bbox(W, H, 0.05, 0.015), 0, 0, 0, 0.04, -0.05, 0.03);
    b.add('part', box(0.3, 0.26, 0.05), W / 2 - 0.12, H / 2 - 0.1, 0.05, -0.45, 0.2, 0.3);
    b.add('part', box(0.22, 0.2, 0.05), -W / 2 + 0.02, -H / 2 + 0.14, 0.02, 0.1, 0.4, 0.1);
    b.add('accent', box(0.32, 0.22, 0.02), -0.18, 0.16, 0.03);
    b.add('accent', box(0.2, 0.3, 0.02), 0.2, -0.2, 0.03);
    b.add('frame', box(0.4, 0.04, 0.02), -0.05, -0.02, 0.032, 0, 0, 0.08);
    b.bolts('frame', [[-0.36, 0.32, 0.03], [0.36, -0.32, 0.03], [-0.36, -0.3, 0.03], [0.05, 0.34, 0.03]], 'z', 0.03);
  });
  const handle = new THREE.Group();
  handle.position.z = -0.07;
  seg(handle, pal, 'tool:scrapPlate:grip', (b) => {
    b.add('frame', box(0.06, 0.28, 0.04), 0, 0, 0);
    for (const y of [0.13, -0.13]) b.add('frame', box(0.06, 0.04, 0.07), 0, y, 0.035);
  });
  drv.add(handle);
  const face = node(drv, 0, 0, 0.06);
  g.add(drv);
  const drive = plateDriver(drv, handle, {
    anchor: V(0, 0, 0),
    restOff: V(0.1, 0.05, 0.28), tilt: 0.35,
    raisedOff: V(-0.3, 0.02, 0.1), raisedX: 0.12, centre: 0.4,
    hw: W / 2 - 0.08, hh: H / 2 - 0.15,
  });
  return { object: g, tip: node(g), glow: [], fx: { plate: face }, update: drive };
}

// ------------------------------------------------------------------ back coil (overclock_coil)
/**
 * Legacy back (extra) part: origin = back socket, extends along -Z. Industrial overclock generator:
 * mounting plate, horizontal motor drum with cooling fins, two hot coil rings (accent orange),
 * an exhaust stack and power cables into the back.
 */
export function buildBackTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  seg(g, pal, `tool:coil:${pal.tk}`, (b) => {
    b.add('frame', bbox(0.56, 0.6, 0.08, 0.015), 0, 0.05, -0.04);
    b.add('part', cylX(0.2, 0.5, 16), 0, 0.1, -0.26);
    for (let i = -2; i <= 2; i++) b.add('frame', cylX(0.235, 0.025, 14), i * 0.09, 0.1, -0.26);
    for (const sx of [1, -1]) b.add('trim', cylX(0.15, 0.05, 14), sx * 0.27, 0.1, -0.26);
    b.add('part2', cyl(0.09, 0.09, 0.5, 12), 0, 0.42, -0.24);
    for (let i = 0; i < 2; i++) b.add('energy', torus(0.15, 0.04, 8, 16), 0, 0.36 + i * 0.16, -0.24, Math.PI / 2, 0, 0, false);
    b.add('frame', cyl(0.05, 0.065, 0.36, 8), 0.2, 0.42, -0.12);
    b.add(pal.tk === 'm' ? 'hazard' : 'accent', box(0.5, 0.05, 0.02), 0, -0.18, -0.09, 0, 0, 0, false);
    b.hose('rubber', [V(-0.2, -0.1, -0.05), V(-0.28, -0.05, -0.2), V(-0.2, 0.05, -0.32)], 0.022, 8);
    b.bolts('trim', [[-0.22, 0.28, -0.002], [0.22, 0.28, -0.002], [-0.22, -0.18, -0.002], [0.22, -0.18, -0.002]], 'z', 0.02);
  });
  const tip = node(g, 0, 0.7, -0.24);
  return { object: g, tip, glow: [pal.get('energy')] };
}
