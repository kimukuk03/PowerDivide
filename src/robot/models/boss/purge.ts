import * as THREE from 'three';
import type { PartDef } from '../../../config/parts';
import type {
  ArmFrameSpec, ArmJoints, ArmPose, BackUpdate, BodyAnimator, BodyBuild, RigClip, RobotLook, ToolCtx, ToolModel, ToolUpdate,
} from '../../contract';
import type { RobotRig } from '../../rig';
import type { LegsAnim, LegsOut, PartModel } from '../../partModels';
import type { ToolSpec } from '../tools';
import type { LegsBuilder } from '../../legModels';
import { ARM_FRAME_VARIANTS, type ArmFrame } from '../armFrame';
import { Palette, V, bbox, box, cyl, cylX, cylZ, frameSeg, livePiston, part, plate, prism, slab, sph, torus, type Bucket } from '../bodyKit';
import { lathe, latheSector } from './sov_kit';

/**
 * Phase 8 mid boss "Purge Captain" (Agent A owns this file).
 *
 * Industrial-military purge commander: dark brown-grey steel with olive sub-plates, orange hazard
 * accents (look.paint) and an orange eye. Rig scale 2.0 (config/enemies.ts); everything here is in
 * normal rig units (1 = 1 m at scale 1). Final size ≈ 2.5 rig units tall (≈ 5 m on screen).
 *
 * Silhouette (not a scaled-up normal robot): very wide stepped pauldrons, a heavy helmeted head sunk
 * low between them inside a high gorget, twin exhaust stacks behind the shoulders, a short thick
 * waist on wide hydraulic legs, a telescoping two-faced sledge on the right and a drum-fed rotary
 * gun on the left, a shoulder turret over the left pauldron.
 *
 * Socket layout (spine space, origin = waist): see LAYOUT below; hipHeight 1.1.
 *
 * Armour = the normal tag system (contract tagArmor / config/damage.ts), three readable stages:
 *  1. intact: OUTER layer (zone shoulder / chestOuter / headOuter jaw) = pauldrons + lames, gorget,
 *     upper breastplates, over the INNER layer.
 *  2. outer layer gone (zone chest / back / pelvis plates + arm / leg plates remain): the upper chest
 *     machinery is exposed: reactor drum with glowing rings, glowing coolant lines to the shoulders,
 *     big shoulder lift pistons, actuator drums, cable bundles, neck pistons.
 *  3. bare frame (berserk): rib hoops, glowing reactor + core housing, back cooling-fin stacks,
 *     waist gearbox / slew bearing, exhaust stacks, all pistons. The inner frame is never tagged.
 *
 * Parts: purge_hammer (bespoke heavy arm frame + telescoping sledge; the haft extends by EXT on the
 * captain only, so a grafted hammer is big but usable), purge_gun (bespoke arm frame + rotary gun
 * that sleeves the forearm), back_purge (shoulder turret, autogun node contract), legs_purge (biped
 * gait adapted to the heavy legs, velocity divided by the rig scale so feet do not slide).
 *
 * Clips (contract.ts RigClip, animator below): slam, sweep, charge, fire, stagger, roar; idle =
 * heavy breathing with the hammer hanging. Gameplay owns the timing; poses are pure functions of
 * (name, phase, k, dir) plus a small time-based shake, so cutscenes can replay them.
 *
 * Performance: every rigid piece is one merged, cached bodyKit segment (one mesh per material);
 * materials per robot via Palette.
 */

const OLIVE = 0x4b5040;
const ORANGE = 0xff7a30;
/** Telescoping haft extension (rig units) while the hammer is on the captain. */
export const PURGE_HAMMER_EXT = 0.45;
const ZERO = new THREE.Vector3();

/** Socket layout of the purge body (spine space, origin = waist). */
export const PURGE_LAYOUT = {
  hipHeight: 1.1,
  head: [0, 0.94, 0.18],
  core: [0, 0.56, 0.44],
  armL: [0.98, 0.96, 0.02],
  armR: [-0.98, 0.96, 0.02],
  back: [0, 0.62, -0.42],
} as const;

const vec = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

/**
 * Phase 10A hybrid (Blender GLB) geometry hooks, filled by src/robot/hybrid/models/purge.ts (agent P).
 * Each filler builds ONLY the meshes / plates under the nodes this file created (same nodes, names,
 * plate ids, tool tips, live pistons, gait and animation) and returns true; false / unset = the
 * procedural Phase 9 geometry below (switch off, kit not loaded, spec not covered).
 */
export interface PurgeHybridGeo {
  arm?(g: THREE.Group, elbow: THREE.Group, spec: ArmFrameSpec, ctx: ToolCtx): boolean;
  /** Haft sleeve under the wrist group `g`, head under the telescoping `ext` group. */
  hammer?(g: THREE.Group, ext: THREE.Group, ctx: ToolCtx, pal: Palette): boolean;
  /** Receiver + gunShroud plate under `g`, barrels under the spinning `spinner`. */
  gun?(g: THREE.Group, spinner: THREE.Group, ctx: ToolCtx, pal: Palette): boolean;
  back?(g: THREE.Group, turret: THREE.Group, barrel: THREE.Group, ctx: ToolCtx, pal: Palette): boolean;
  legs?(look: RobotLook): PurgeLegGeo | null;
}
export interface PurgeLegGeo {
  pelvis(pelvis: THREE.Group): void;
  thigh(hip: THREE.Group, side: 1 | -1): void;
  shin(knee: THREE.Group, side: 1 | -1): void;
  foot(ankle: THREE.Group, side: 1 | -1): void;
}
export const PURGE_HYBRID: PurgeHybridGeo = {};
/** Phase 9: worn military marking paint (burnt orange faded toward the steel) instead of toy orange. */
const MIL_STEEL = new THREE.Color(0x4e4b42);
const milPaint = (c: THREE.ColorRepresentation) => new THREE.Color(c).lerp(MIL_STEEL, 0.8).getHex();
export const palOf = (look: RobotLook, part = OLIVE) => new Palette({ ...look, paint: milPaint(look.paint ?? ORANGE) }, { part, accent: milPaint(look.paint ?? ORANGE) });
export const toolPal = (ctx: ToolCtx) => new Palette({ ...ctx.look, paint: milPaint(ctx.look.paint ?? ORANGE) }, { part: ctx.def.visual.color, accent: milPaint(ctx.def.visual.accent ?? ORANGE) });

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

/** Annular sector [x, y] points (angles CCW from +X). */
function arcPts(rIn: number, rOut: number, a0: number, a1: number, n = 10): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * (i / n); pts.push([Math.cos(a) * rOut, Math.sin(a) * rOut]); }
  for (let i = n; i >= 0; i--) { const a = a0 + (a1 - a0) * (i / n); pts.push([Math.cos(a) * rIn, Math.sin(a) * rIn]); }
  return pts;
}
/** Thick curved wall in the top (XZ) plane (angle from +X toward +Z), extruded `h` along Y. */
const arcY = (rIn: number, rOut: number, a0: number, a1: number, h: number, n = 10) => slab(arcPts(rIn, rOut, a0, a1, n), h, 0.01).rotateX(Math.PI / 2);

/** Battle damage on a face: scorch (flat dark ellipsoid) + bullet holes. axis = face normal. */
function scorch(b: Bucket, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', r = 0.09) {
  const s = axis === 'x' ? [0.012, r, r * 1.3] : axis === 'y' ? [r * 1.3, 0.012, r] : [r * 1.3, r, 0.012];
  b.add('inner', sph(1, 8, 5), x, y, z, 0, 0, 0, false, s[0], s[1], s[2]);
}
function holes(b: Bucket, pts: [number, number, number][], axis: 'x' | 'z') {
  for (const [x, y, z] of pts) b.add('inner', axis === 'x' ? cylX(0.018, 0.02, 6) : cylZ(0.018, 0.02, 6), x, y, z, 0, 0, 0, false);
}

// ================================================================== BODY (torso + head)
export function BODY(look: RobotLook): BodyBuild {
  const pal = palOf(look);
  const t = pal.tk;
  const key = `purge:torso:${t}`;
  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  torso.userData.pdPurge = true;

  frameSeg(torso, pal, key + ':frame', torsoFrame);
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x301408, emissive: 0x40e0ff, emissiveIntensity: 1.2, roughness: 0.35, metalness: 0.1 });
  const core = new THREE.Mesh(cylZ(0.12, 0.06, 16), coreMat);
  core.position.set(PURGE_LAYOUT.core[0], PURGE_LAYOUT.core[1], PURGE_LAYOUT.core[2] - 0.03);
  core.userData.pdCore = true;
  torso.add(core);
  torsoArmor(torso, pal, key);
  buildRams(torso, pal, key);

  const head = new THREE.Group();
  const hg = new THREE.Group();
  hg.scale.setScalar(1.2);
  head.add(hg);
  buildPurgeHead(hg, pal, `purge:head:${t}`);

  return {
    torso, head, coreMat, manipulator: null,
    layout: {
      hipHeight: PURGE_LAYOUT.hipHeight,
      head: vec(PURGE_LAYOUT.head), core: vec(PURGE_LAYOUT.core), armL: vec(PURGE_LAYOUT.armL), armR: vec(PURGE_LAYOUT.armR), back: vec(PURGE_LAYOUT.back),
    },
    animator: ANIMATOR,
  };
}

// ------------------------------------------------------------------ live flank rams (Phase 9)
/** Ram ends (torso space) and travel: the chrome rods visibly extend in the slam wind-up. */
export const RAM_A = [0.62, 0.22, 0.16] as const, RAM_B = [0.84, 0.84, 0.16] as const;
export const RAM_TRAVEL = 0.11;
function buildRams(torso: THREE.Group, pal: Palette, key: string) {
  const g = new THREE.Group();
  g.name = 'purgeRams';
  torso.add(g);
  const len = Math.hypot(RAM_B[0] - RAM_A[0], RAM_B[1] - RAM_A[1]);
  for (const sx of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * RAM_A[0], RAM_A[1], RAM_A[2]);
    // local +Y along the ram
    pivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(sx * (RAM_B[0] - RAM_A[0]), RAM_B[1] - RAM_A[1], 0).normalize());
    g.add(pivot);
    part(pivot, pal, `${key}:ramS`, ZERO, (b) => {
      b.add('frame', cyl(0.072, 0.072, len * 0.6, 12), 0, len * 0.3, 0);
      b.add('trim', cyl(0.085, 0.085, 0.04, 12), 0, len * 0.6 - 0.02, 0);
      b.add('paint', cyl(0.074, 0.074, 0.03, 12), 0, len * 0.18, 0);
      b.add('rubber', cyl(0.04, 0.04, 0.12, 8), 0.07, len * 0.25, 0);
    });
    const rod = new THREE.Group();
    rod.name = 'ramRod';
    pivot.add(rod);
    part(rod, pal, `${key}:ramR`, ZERO, (b) => {
      b.add('rod', cyl(0.036, 0.036, len * 0.55, 10), 0, len * 0.6 + len * 0.15 - 0.02, 0);
      b.add('frame', cyl(0.06, 0.06, 0.06, 10), 0, len - 0.03, 0);
    });
    // rest: the rod is pulled back by the travel (shown full length only when the ram extends)
    rod.position.y = -RAM_TRAVEL;
  }
}

// ------------------------------------------------------------------ inner frame (always stays)
function torsoFrame(b: Bucket) {
  // waist slew bearing + gearbox
  b.add('frame', cyl(0.3, 0.34, 0.14, 16), 0, 0.07, 0);
  b.add('trim', torus(0.315, 0.025, 5, 18), 0, 0.145, 0, Math.PI / 2, 0, 0, false);
  b.add('frame', bbox(0.56, 0.18, 0.42, 0.04), 0, 0.24, -0.02);
  b.add('inner', cylX(0.1, 0.66, 12), 0, 0.22, -0.04);
  b.add('rod', cylX(0.05, 0.72, 8), 0, 0.22, -0.04);
  // spine column + vertebra discs
  b.add('frame', box(0.13, 0.8, 0.13), 0, 0.66, -0.18);
  for (let y = 0.34; y < 0.98; y += 0.08) b.add('inner', cyl(0.12, 0.12, 0.035, 10), 0, y, -0.18, 0, 0, 0, false);
  // rib hoops (open at the front, elliptic) + twin sternum bars
  [0.42, 0.52, 0.62, 0.72, 0.82].forEach((y, i) => {
    const r = 0.47 - 0.025 * Math.abs(i - 2);
    b.add('frame', torus(r, 0.026, 5, 18, Math.PI * 2 * 0.78), 0, y, -0.03, Math.PI / 2, 0, Math.PI / 2 + Math.PI * 0.22, true, 1, 0.32 / r, 1);
  });
  for (const sx of [1, -1]) b.add('frame', box(0.05, 0.46, 0.05), sx * 0.2, 0.62, 0.24);
  b.add('frame', bbox(0.98, 0.06, 0.64, 0.015), 0, 0.89, -0.03);
  b.add('frame', bbox(0.9, 0.06, 0.6, 0.015), 0, 0.36, -0.03);
  // shoulder yoke beam (shoulder to shoulder)
  b.add('frame', bbox(1.6, 0.15, 0.24, 0.03), 0, 0.97, -0.02);
  b.add('inner', box(1.5, 0.04, 0.26), 0, 0.92, -0.02, 0, 0, 0, false);
  // reactor drum inside the chest (glowing rings) + top cap
  b.add('part2', cyl(0.17, 0.17, 0.46, 14), 0, 0.62, 0.0);
  for (const y of [0.5, 0.6, 0.7]) b.add('energy', cyl(0.178, 0.178, 0.035, 14), 0, y, 0.0, 0, 0, 0, false);
  b.add('frame', cyl(0.21, 0.2, 0.06, 14), 0, 0.86, 0.0);
  // core housing (the core disc itself is the coreMat mesh) + radial heat sinks
  b.add('frame', bbox(0.34, 0.34, 0.18, 0.04), 0, 0.56, 0.31);
  b.add('trim', torus(0.15, 0.026, 6, 16), 0, 0.56, 0.41, 0, 0, 0, false);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.add('frame', box(0.03, 0.07, 0.07), Math.cos(a) * 0.205, 0.56 + Math.sin(a) * 0.205, 0.36, 0, 0, a + Math.PI / 2, false);
  }
  // Phase 9: the core sits deep in a thick armoured bezel behind three guard bars (only slits glow)
  b.add('frame', torus(0.2, 0.055, 8, 22), 0, 0.56, 0.5, 0, 0, 0, true, 1, 1, 1.6);
  b.add('trim', torus(0.215, 0.03, 6, 22), 0, 0.56, 0.585, 0, 0, 0, false);
  for (const dy of [-0.075, 0, 0.075]) b.add('frame', bbox(0.42, 0.032, 0.05, 0.008), 0, 0.56 + dy, 0.62);
  for (const sx of [1, -1]) b.add('frame', bbox(0.06, 0.4, 0.08, 0.01), sx * 0.21, 0.56, 0.61);
  for (const sx of [1, -1]) {
    // heavy shoulder rams (chrome rod, big barrel) from the waist block up to the yoke, outside the ribs
    b.add('trim', cylZ(0.065, 0.12, 12), sx * 0.62, 0.22, 0.16);
    b.add('trim', cylZ(0.065, 0.12, 12), sx * 0.84, 0.84, 0.16);
    // hydraulic lines along the rams
    b.hose('rubber', [V(sx * 0.58, 0.26, 0.24), V(sx * 0.7, 0.55, 0.26), V(sx * 0.8, 0.8, 0.24)], 0.018, 8);
  }
  // neck column + neck pistons
  b.add('frame', cyl(0.11, 0.14, 0.16, 10), 0, 0.82, 0.1);
  for (const sx of [1, -1]) b.piston(V(sx * 0.17, 0.86, -0.08), V(sx * 0.09, 0.97, 0.06), 0.026);
  // back mount bracket (back socket)
  b.add('frame', bbox(0.3, 0.32, 0.06, 0.012), 0, 0.62, -0.4);
  b.add('frame', box(0.1, 0.1, 0.2), 0, 0.62, -0.3);
  for (const sx of [1, -1]) {
    // yoke gusset + shoulder actuator drum + ring at the arm socket
    b.add('frame', box(0.07, 0.36, 0.2), sx * 0.5, 0.78, -0.02, 0, 0, -sx * 0.6);
    b.hinge(0.19, 0.26, sx * 0.76, 0.96, 0.02, 'frame', 'trim');
    b.add('inner', torus(0.2, 0.024, 5, 16), sx * 0.66, 0.96, 0.02, 0, Math.PI / 2, 0, false);
    // shoulder lift pistons (front / rear) + waist pistons
    b.piston(V(sx * 0.46, 0.5, 0.22), V(sx * 0.74, 0.86, 0.17), 0.05, 'trim');
    b.piston(V(sx * 0.42, 0.46, -0.27), V(sx * 0.72, 0.86, -0.15), 0.045, 'frame');
    b.piston(V(sx * 0.2, 0.16, 0.14), V(sx * 0.42, 0.42, 0.2), 0.045, 'frame');
    // cable bundles waist -> shoulder drum (outside the cage)
    b.hose('rubber', [V(sx * 0.24, 0.2, -0.16), V(sx * 0.56, 0.5, -0.24), V(sx * 0.7, 0.8, -0.12), V(sx * 0.78, 0.92, -0.04)], 0.036, 12);
    b.hose('inner', [V(sx * 0.18, 0.22, -0.2), V(sx * 0.5, 0.55, -0.3), V(sx * 0.66, 0.86, -0.2)], 0.026, 10);
    // glowing coolant lines: reactor top -> shoulder drums
    b.hose('glow', [V(sx * 0.1, 0.82, 0.12), V(sx * 0.3, 0.98, 0.18), V(sx * 0.6, 1.0, 0.14)], 0.022, 10);
    // cooling fin stacks on the back (under the back plates)
    for (let i = 0; i < 8; i++) b.add('frame', box(0.2, 0.02, 0.16), sx * 0.28, 0.38 + i * 0.065, -0.36, 0, 0, 0, false);
    for (const x of [0.17, 0.39]) b.add('trim', box(0.03, 0.52, 0.17), sx * x, 0.61, -0.36);
    // exhaust stacks rising behind the shoulders (silhouette)
    b.add('frame', cyl(0.07, 0.08, 0.6, 10), sx * 0.27, 1.1, -0.33, -0.12, 0, sx * 0.08);
    b.add('inner', cyl(0.085, 0.075, 0.06, 10), sx * 0.295, 1.4, -0.37, -0.12, 0, sx * 0.08);
    b.add('trim', cyl(0.085, 0.085, 0.03, 10), sx * 0.282, 1.22, -0.35, -0.12, 0, sx * 0.08, false);
  }
}

// ------------------------------------------------------------------ armour (outer + inner layers)
function torsoArmor(torso: THREE.Group, pal: Palette, key: string) {
  const [, jy] = PURGE_LAYOUT.armL;
  for (const sx of [1, -1] as const) {
    const sfx = sx > 0 ? 'L' : 'R';
    const jx = sx * PURGE_LAYOUT.armL[0];
    // ---- OUTER: main pauldron: tilted dome shell over the shoulder, thick rim lip, raised ridge,
    // olive outer band (layered), commander fin (left), battle damage
    const DX = 0.08, RX = 0.46, RY = 0.36, RZ = 0.5, TL = -sx * 0.2;
    const top = V(jx + sx * (DX + RY * Math.sin(0.2)), jy + 0.12 + RY * Math.cos(0.2), 0.02);
    const out = V(jx + sx * (DX + RX * Math.cos(0.2)), jy + 0.12 - RX * Math.sin(0.2), 0.02);
    plate(torso, pal, `${key}:pauldron:${sfx}`, V(jx + sx * 0.1, jy + 0.3, 0), { id: `shoulder.${sfx}`, region: 'torso', zone: 'shoulder', order: 1 }, (b) => {
      b.add('armor', new THREE.SphereGeometry(1, 22, 9, Math.PI / 10, Math.PI * 2, 0, Math.PI * 0.56), jx + sx * DX, jy + 0.12, 0.02, 0, 0, TL, true, RX, RY, RZ);
      // Phase 9: stepped overlapping lames on the dome (front / back) + thick rolled rim
      for (const [k, ph] of [[1.05, 0.14], [1.1, 0.3]] as const) {
        b.add(k > 1.07 ? 'armor2' : 'armor', new THREE.SphereGeometry(1, 20, 3, Math.PI / 10, Math.PI * 2, Math.PI * ph, Math.PI * 0.1), jx + sx * DX, jy + 0.12 - (k - 1) * 0.6, 0.02, 0, 0, TL, true, RX * k, RY * k, RZ * k);
      }
      b.add('frame', torus(1, 0.035, 6, 26), jx + sx * DX, jy + 0.1, 0.02, Math.PI / 2, 0, TL, true, RX * 1.04, RZ * 1.04, 1);
      b.add('part', cyl(1, 1, 0.1, 10), jx + sx * DX, jy + 0.05, 0.02, 0, 0, TL, true, RX * 1.03, 1, RZ * 1.03);
      b.add('inner', cyl(1, 1, 0.02, 14), jx + sx * DX, jy + 0.0, 0.02, 0, 0, TL, false, RX * 0.9, 1, RZ * 0.9); // dark underside
      b.add('armor2', bbox(0.18, 0.1, RZ * 1.7, 0.03), top.x, top.y - 0.01, 0.02, 0, 0, TL);
      b.add('paint', box(0.1, 0.02, RZ * 1.5), top.x + sx * 0.01, top.y + 0.045, 0.02, 0, 0, TL, false);
      for (let i = 0; i < 4; i++) b.add('inner', box(0.11, 0.024, 0.045), top.x + sx * 0.01, top.y + 0.047, -0.3 + i * 0.2, 0, 0.6, TL, false);
      b.add('part', bbox(0.1, 0.24, RZ * 1.66, 0.03), out.x - sx * 0.01, out.y - 0.08, 0.02, 0, 0, sx * 0.32);
      b.add('paint', box(0.105, 0.04, RZ * 1.6), out.x - sx * 0.0, out.y - 0.17, 0.02, 0, 0, sx * 0.32, false);
      b.bolts('trim', [[out.x - sx * 0.04, out.y + 0.01, 0.3], [out.x - sx * 0.04, out.y + 0.01, -0.26], [top.x - sx * 0.2, top.y - 0.04, 0.34], [top.x - sx * 0.2, top.y - 0.04, -0.3]], 'y', 0.026);
      // battle damage: dented patch on the dome, scorch, bullet holes in the band
      b.add('rust', sph(1, 10, 6), jx + sx * (DX + 0.28), jy + 0.36, 0.22, 0.4, 0, TL - sx * 0.6, true, 0.13, 0.03, 0.11);
      scorch(b, top.x - sx * 0.12, top.y - 0.03, -0.22, 'y', 0.11);
      holes(b, [[out.x + sx * 0.04, out.y - 0.06, 0.2], [out.x + sx * 0.04, out.y - 0.12, 0.3], [out.x + sx * 0.035, out.y - 0.03, -0.3]], 'x');
      if (sx < 0) {
        b.add('armor2', bbox(0.2, 0.03, 0.24, 0.006), top.x - sx * 0.12, top.y - 0.05, 0.26, 0.15, 0, TL - sx * 0.35);
        b.bolts('trim', [[top.x - sx * 0.04, top.y - 0.02, 0.17], [top.x - sx * 0.2, top.y - 0.08, 0.17], [top.x - sx * 0.04, top.y - 0.04, 0.35], [top.x - sx * 0.2, top.y - 0.1, 0.35]], 'y', 0.016);
      } else {
        // commander rank fin on the left pauldron
        b.add('part', prism([[-0.24, 0], [0.2, 0], [0.1, 0.13], [-0.18, 0.18]], 0.05, 0.01), top.x, top.y + 0.02, 0.0, 0, 0, TL);
        b.add('paint', box(0.055, 0.025, 0.32), top.x - sx * 0.035, top.y + 0.17, -0.03, 0, 0, TL, false);
      }
    });
    // ---- OUTER: hanging lames down the outside of the upper arm (step out under the band)
    plate(torso, pal, `${key}:lame:${sfx}`, V(out.x, jy - 0.42, 0), { id: `shoulderLame.${sfx}`, region: 'torso', zone: 'shoulder', order: 0 }, (b) => {
      b.add('armor2', bbox(0.07, 0.24, 0.8, 0.02), out.x - sx * 0.02, jy - 0.3, 0.02, 0, 0, sx * 0.16);
      b.add('armor', bbox(0.07, 0.22, 0.72, 0.02), out.x + sx * 0.01, jy - 0.49, 0.02, 0, 0, sx * 0.22);
      b.add('paint', box(0.075, 0.045, 0.74), out.x + sx * 0.035, jy - 0.575, 0.02, 0, 0, sx * 0.22, false);
      for (const z of [-0.3, 0.32]) b.add('frame', box(0.035, 0.42, 0.05), out.x - sx * 0.035, jy - 0.34, z, 0, 0, sx * 0.19);
      b.bolts('trim', [[out.x + sx * 0.02, jy - 0.3, 0.3], [out.x + sx * 0.02, jy - 0.3, -0.28], [out.x + sx * 0.055, jy - 0.49, 0.28], [out.x + sx * 0.055, jy - 0.49, -0.26]], 'x', 0.018);
      if (sx > 0) b.add('rust', bbox(0.02, 0.12, 0.2, 0.005), out.x + sx * 0.05, jy - 0.47, 0.1, 0, 0, sx * 0.22);
    });
    // ---- OUTER: upper breastplate (sloped thick slab), layered top strip, lower olive band
    plate(torso, pal, `${key}:chestOuter:${sfx}`, V(sx * 0.38, 0.84, 0.3), { id: `chestOuter.${sfx}`, region: 'torso', zone: 'chestOuter', order: 0 }, (b) => {
      b.add('armor', prism([[-0.22, 0.62], [0.47, 0.62], [0.55, 0.74], [0.51, 0.92], [0.31, 1.05], [-0.22, 1.05]], 0.48, 0.03), sx * 0.38, 0, 0);
      b.add('armor2', bbox(0.5, 0.06, 0.44, 0.02), sx * 0.38, 1.06, 0.06, -0.2, 0, 0);
      b.add('part', bbox(0.5, 0.09, 0.07, 0.015), sx * 0.38, 0.66, 0.52);
      b.add('armor', bbox(0.08, 0.36, 0.5, 0.02), sx * 0.63, 0.84, 0.12, 0, 0, sx * 0.08); // flank edge
      if (sx < 0) {
        // orange chevrons on the hammer side
        for (let i = 0; i < 3; i++) b.add('paint', box(0.06, 0.26, 0.02), sx * (0.22 + i * 0.12), 0.82, 0.54, -0.18, 0, sx * 0.55, false);
        holes(b, [[sx * 0.5, 0.9, 0.52], [sx * 0.43, 0.76, 0.55]], 'z');
      } else {
        // riveted repair patch + weld bead
        b.add('armor2', bbox(0.24, 0.18, 0.03, 0.006), sx * 0.34, 0.8, 0.55, -0.12, 0.05, 0.08);
        b.bolts('trim', [[sx * 0.24, 0.87, 0.565], [sx * 0.44, 0.88, 0.56], [sx * 0.24, 0.72, 0.58], [sx * 0.44, 0.73, 0.575]], 'z', 0.016);
        b.add('trim', box(0.012, 0.2, 0.012), sx * 0.2, 0.8, 0.56, -0.12, 0, 0, false);
        scorch(b, sx * 0.5, 0.96, 0.44, 'z', 0.08);
      }
      b.add('rust', bbox(0.16, 0.06, 0.03, 0.008), sx * 0.3, 0.98, 0.42, -0.9, 0, sx * 0.2); // dent
    });
    // ---- INNER: lower chest block (vents), core grille bars, flank plate
    plate(torso, pal, `${key}:chest:${sfx}`, V(sx * 0.38, 0.48, 0.28), { id: `chest.${sfx}`, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      b.add('part', bbox(0.42, 0.32, 0.32, 0.04), sx * 0.39, 0.47, 0.29);
      for (let i = 0; i < 4; i++) b.add('inner', box(0.28, 0.024, 0.02), sx * 0.4, 0.39 + i * 0.055, 0.455, 0, 0, 0, false);
      b.add('trim', box(0.035, 0.36, 0.04), sx * 0.17, 0.52, 0.45);
      b.add('trim', box(0.035, 0.3, 0.04), sx * 0.11, 0.56, 0.47, 0, 0, sx * 0.1);
      b.add('armor', bbox(0.08, 0.4, 0.5, 0.02), sx * 0.56, 0.5, -0.06, 0, 0, sx * 0.05);
      b.add('paint', box(0.085, 0.05, 0.5), sx * 0.565, 0.33, -0.06, 0, 0, sx * 0.05, false);
      b.bolts('trim', [[sx * 0.25, 0.6, 0.45], [sx * 0.55, 0.6, 0.45], [sx * 0.25, 0.34, 0.45], [sx * 0.55, 0.34, 0.45]], 'z', 0.018);
      if (sx > 0) scorch(b, sx * 0.44, 0.5, 0.455, 'z', 0.07);
    });
    // ---- INNER: back plate halves over the cooling fins (vents, bolts, stripe)
    plate(torso, pal, `${key}:back:${sfx}`, V(sx * 0.29, 0.62, -0.46), { id: `back.${sfx}`, region: 'back', zone: 'back', order: sx > 0 ? 0 : 1 }, (b) => {
      b.add('armor', bbox(0.3, 0.62, 0.1, 0.03), sx * 0.29, 0.62, -0.46, 0, 0, sx * 0.03);
      for (let i = 0; i < 5; i++) b.add('inner', box(0.2, 0.022, 0.02), sx * 0.29, 0.44 + i * 0.07, -0.515, 0, 0, 0, false);
      b.add('paint', box(0.31, 0.05, 0.02), sx * 0.29, 0.89, -0.515, 0, 0, sx * 0.03, false);
      b.bolts('trim', [[sx * 0.18, 0.9, -0.52], [sx * 0.4, 0.9, -0.52], [sx * 0.18, 0.34, -0.52], [sx * 0.4, 0.34, -0.52]], 'z', 0.017);
      if (sx < 0) b.add('rust', bbox(0.12, 0.14, 0.02, 0.005), sx * 0.34, 0.5, -0.52, 0, 0, 0.3);
    });
  }
  // ---- OUTER: high gorget behind / beside the sunk head (open at the front: the eye stays visible)
  plate(torso, pal, key + ':gorget', V(0, 1.06, -0.12), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    const A = Math.PI / 2, cz = 0.12;
    b.add('armor', arcY(0.42, 0.51, A + 1.7, A + Math.PI * 2 - 1.7, 0.42), 0, 1.08, cz);
    for (const [a0, a1] of [[A + 0.95, A + 1.75], [A + Math.PI * 2 - 1.75, A + Math.PI * 2 - 0.95]]) b.add('armor2', arcY(0.42, 0.5, a0, a1, 0.24), 0, 0.98, cz);
    b.add('paint', arcY(0.505, 0.52, A + 1.75, A + Math.PI * 2 - 1.75, 0.05, 8), 0, 1.24, cz);
    b.add('trim', arcY(0.43, 0.5, A + 1.7, A + Math.PI * 2 - 1.7, 0.025, 8), 0, 1.3, cz);
    b.bolts('trim', [[0.3, 1.2, -0.3], [-0.3, 1.2, -0.3], [0, 1.2, -0.41]], 'z', 0.02);
    scorch(b, -0.16, 1.12, -0.38, 'z', 0.08);
  });
  // ---- INNER: segmented abdomen lames over the waist gearbox
  plate(torso, pal, key + ':abdomen', V(0, 0.24, 0.12), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    for (let i = 0; i < 3; i++) {
      b.add(i === 1 ? 'armor2' : 'armor', bbox(0.7 - i * 0.07, 0.1, 0.18, 0.025), 0, 0.33 - i * 0.095, 0.2 - i * 0.012, 0.1, 0, 0);
    }
    b.add('paint', box(0.12, 0.26, 0.02), 0, 0.24, 0.295, 0.1, 0, 0, false);
    for (const sx of [1, -1]) b.add('rust', bbox(0.12, 0.26, 0.36, 0.02), sx * 0.36, 0.25, 0.0, 0, 0, sx * 0.12);
  });
}

// ------------------------------------------------------------------ head (origin = neck joint, face +Z)
function buildPurgeHead(g: THREE.Group, pal: Palette, k: string) {
  frameSeg(g, pal, k + ':frame', (b) => {
    b.add('frame', cyl(0.1, 0.13, 0.12, 10), 0, 0.06, 0);
    b.add('inner', torus(0.13, 0.022, 5, 12), 0, 0.06, 0, Math.PI / 2, 0, 0, false);
    b.add('frame', bbox(0.36, 0.22, 0.32, 0.04), 0, 0.2, 0.0);
    b.add('inner', bbox(0.32, 0.09, 0.08, 0.015), 0, 0.2, 0.15);
    b.add('eye', box(0.28, 0.034, 0.02), 0, 0.2, 0.192, 0, 0, 0, false);    // visor slit
    b.add('frame', cylZ(0.065, 0.06, 12), 0.07, 0.2, 0.19);                 // main lens ring
    b.add('eye', cylZ(0.048, 0.02, 12), 0.07, 0.2, 0.222, 0, 0, 0, false);
    b.hinge(0.05, 0.42, 0, 0.18, -0.06, 'frame', 'trim');
    b.add('frame', cyl(0.012, 0.012, 0.24, 4), -0.13, 0.38, -0.12, -0.3, 0, 0, false); // antenna
  });
  // helmet: low heavy dome with a thick brow over the visor, cheek guards, orange crest stripe
  plate(g, pal, k + ':helmet', V(0, 0.32, -0.02), { id: 'head.helmet', region: 'head', zone: 'headOuter', order: 1 }, (b) => {
    // Phase 9: rounded military helmet shell with a flared rolled brim and a deep neck guard
    b.add('armor', lathe([[0.29, 0.21], [0.3, 0.235], [0.285, 0.27], [0.27, 0.33], [0.235, 0.39], [0.17, 0.44], [0.09, 0.468], [0.001, 0.475]], 24, 1.05), 0, 0, -0.03);
    b.add('frame', torus(0.29, 0.016, 6, 28), 0, 0.225, -0.03, Math.PI / 2, 0, 0, true, 1, 1.05, 1);
    b.add('armor2', latheSector([[0.3, 0.1], [0.305, 0.16], [0.3, 0.23]], Math.PI * 0.62, Math.PI * 0.76, 14, 1.05), 0, 0, -0.03);
    // brow visor over the eye slit + centre ridge
    b.add('armor2', prism([[-0.02, 0], [0.09, 0.0], [0.11, 0.05], [-0.02, 0.07]], 0.5, 0.015), 0, 0.235, 0.2);
    b.add('armor2', bbox(0.05, 0.05, 0.5, 0.015), 0, 0.455, -0.03, 0.08, 0, 0);
    for (const sx of [1, -1]) {
      b.add('armor', bbox(0.08, 0.24, 0.36, 0.02), sx * 0.24, 0.22, -0.04, 0, 0, sx * 0.08);
      for (let i = 0; i < 3; i++) b.add('inner', box(0.012, 0.025, 0.24), sx * 0.285, 0.17 + i * 0.045, -0.04, 0, 0, sx * 0.08, false);
    }
    b.add('paint', box(0.06, 0.016, 0.42), 0, 0.483, -0.04, 0.08, 0, 0, false);
    b.add('rust', bbox(0.12, 0.03, 0.1, 0.01), 0.15, 0.4, 0.1, 0.5, 0.3, 0.5); // dent
    scorch(b, -0.14, 0.4, -0.12, 'y', 0.07);
  });
  // jaw / respirator guard below the visor
  plate(g, pal, k + ':jaw', V(0, 0.1, 0.14), { id: 'head.jaw', region: 'head', zone: 'headOuter', order: 0 }, (b) => {
    // Phase 9: faceted respirator mask instead of a box: two angled cheek plates meeting at a
    // forward ridge, a chin guard, twin filter canisters and a grille between them
    for (const sx of [1, -1]) {
      b.add('armor2', bbox(0.17, 0.15, 0.03, 0.008), sx * 0.085, 0.1, 0.235, -0.12, sx * 0.42, 0);
      b.add('frame', cylZ(0.035, 0.07, 10), sx * 0.115, 0.06, 0.25, 0.35, sx * 0.5, 0);
      b.add('inner', cylZ(0.026, 0.02, 10), sx * 0.13, 0.05, 0.285, 0.35, sx * 0.5, 0, false);
    }
    b.add('armor', bbox(0.05, 0.16, 0.05, 0.012), 0, 0.1, 0.275, -0.12, Math.PI / 4, 0);
    b.add('armor', prism([[-0.02, 0.0], [0.1, 0.0], [0.13, 0.05], [-0.02, 0.06]], 0.22, 0.01), 0, 0.0, 0.14);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.07, 0.01, 0.012), 0, 0.03 + i * 0.022, 0.29, -0.3, 0, 0, false);
  });
}

// ================================================================== arm frame (hammer + gun arms)
/**
 * Bespoke heavy arm (registered as an armFrame.ts variant for purge_hammer / purge_gun): big shoulder
 * ball, square strut, exposed elbow drum with a live bicep piston + outer damper, layered plates
 * (upperArm + band, forearm gauntlet + elbow cap). Same node contract as the normal arm frame.
 */
function purgeArm(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame {
  const pal = palOf(ctx.look);
  const t = pal.tk;
  const s = ctx.side;
  const U = spec.upperLen, F = spec.foreLen;
  const key = `purgeArm:${t}:${s}:${U.toFixed(3)}:${F.toFixed(3)}:${spec.forearm}`;
  const g = new THREE.Group();
  const elbow = new THREE.Group();
  elbow.name = 'elbow';
  elbow.position.y = -U;
  g.add(elbow);
  const wrist = new THREE.Group();
  wrist.name = 'wrist';
  wrist.position.y = -F;
  elbow.add(wrist);
  const joints: ArmJoints = { elbow, wrist, upperLen: U, foreLen: F };
  const hy = PURGE_HYBRID.arm?.(g, elbow, spec, ctx) ?? false;

  if (!hy) frameSeg(g, pal, key + ':upper', (b) => {
    b.add('frame', sph(0.2, 14, 10), 0, 0, 0);
    b.add('trim', torus(0.19, 0.03, 6, 16), 0, 0, 0, 0, Math.PI / 2, 0, false);
    b.add('inner', torus(0.14, 0.024, 5, 14), 0, -0.09, 0, Math.PI / 2, 0, 0, false);
    b.add('frame', box(0.12, U - 0.14, 0.12), 0, -U / 2 + 0.01, 0);
    for (const sx of [1, -1]) b.add('frame', box(0.04, 0.2, 0.17), sx * 0.12, -U + 0.05, 0);
    b.add('frame', bbox(0.08, 0.07, 0.09, 0.012), 0, -0.13, 0.1);                   // piston lug
    b.piston(V(s * 0.1, -0.1, -0.1), V(s * 0.1, -U + 0.1, -0.11), 0.034, 'frame');   // outer-rear damper
    b.hose('rubber', [V(-s * 0.08, -0.04, -0.08), V(-s * 0.12, -U * 0.5, -0.1), V(-s * 0.08, -U + 0.04, -0.06)], 0.024, 8);
  });
  if (!hy) frameSeg(elbow, pal, key + ':fore', (b) => {
    b.hinge(0.11, 0.22, 0, 0, 0, 'frame', 'rod');
    b.add('inner', torus(0.105, 0.02, 5, 14), 0, 0, 0, 0, Math.PI / 2, 0, false);
    for (const sx of [1, -1]) b.add('frame', box(0.05, F - 0.08, 0.08), sx * 0.075, -F / 2, 0);
    b.add('inner', box(0.12, 0.06, 0.08), 0, -F * 0.5, 0);
    b.add('frame', cyl(0.12, 0.11, 0.06, 12), 0, -F + 0.03, 0);
    b.add('frame', bbox(0.07, 0.07, 0.08, 0.012), 0, -0.15, 0.1);                   // piston lug
  });
  // live bicep actuator across the elbow (telescopes as the forearm folds)
  const len = (U + 0.04) / 2 + 0.04;
  livePiston(g, pal, `purgeArm:${t}`, V(0, -0.13, 0.13), elbow, V(0, -0.15, 0.13), 0.045, len, len, 'trim');
  if (hy) return { object: g, joints, glow: [] };

  const aw = 0.42;
  plate(g, pal, key + ':ua', V(s * 0.04, -U * 0.45, 0), { id: 'upperArm', region: 'arm', zone: 'upperArm', order: 0 }, (b) => {
    const yc = -U * 0.46, h = U * 0.66;
    b.add('armor', bbox(aw * 0.5, h, aw * 0.98, 0.04), s * aw * 0.25, yc, 0);                  // outer slab
    b.add('armor2', bbox(aw * 0.9, h * 0.86, 0.07, 0.02), 0, yc - 0.01, -aw * 0.45);          // rear slab
    b.add('part', bbox(0.05, h * 0.7, aw * 0.8, 0.012), s * (aw * 0.5 + 0.02), yc, 0);         // olive outer layer
    b.add('paint', box(0.055, 0.05, aw * 0.82), s * (aw * 0.5 + 0.03), yc - h * 0.32, 0, 0, 0, 0, false);
    b.bolts('trim', [[s * (aw * 0.5 + 0.05), yc + h * 0.3, aw * 0.3], [s * (aw * 0.5 + 0.05), yc + h * 0.3, -aw * 0.3]], 'x', 0.02);
    holes(b, [[s * (aw * 0.5 + 0.045), yc - h * 0.05, 0.08], [s * (aw * 0.5 + 0.045), yc + h * 0.1, -0.06]], 'x');
  });
  plate(g, pal, key + ':band', V(0, -0.12, 0), { id: 'upperArmBand', region: 'arm', zone: 'upperArm', order: 1 }, (b) => {
    b.add('armor2', cyl(aw * 0.56, aw * 0.5, 0.12, 10), 0, -0.13, 0, 0, Math.PI / 10, 0);
    b.add('trim', cyl(aw * 0.57, aw * 0.57, 0.025, 10), 0, -0.08, 0, 0, Math.PI / 10, 0, false);
  });
  if (spec.forearm === 'full' || spec.forearm === 'light') {
    const fw = 0.44, fh = F * 0.8, yc = -F * 0.52;
    plate(elbow, pal, key + ':fa', V(0, yc, 0), { id: 'forearm', region: 'arm', zone: 'forearm', order: 0 }, (b) => {
      b.add('armor', cyl(fw * 0.48, fw * 0.58, fh, 8), 0, yc, 0.01, 0, Math.PI / 8, 0);           // flared gauntlet
      b.add('part', bbox(0.06, fh * 0.9, fw * 0.9, 0.015), s * (fw * 0.55 + 0.02), yc, 0.01);    // outer olive plate
      for (let i = 0; i < 3; i++) b.add('frame', box(0.07, 0.025, fw * 0.8), s * (fw * 0.6 + 0.02), yc + fh * (0.28 - i * 0.22), 0.01, 0, 0, 0, false); // ribs
      b.add('paint', cyl(fw * 0.59, fw * 0.6, 0.06, 8), 0, yc - fh * 0.38, 0.01, 0, Math.PI / 8, 0, false);
      b.add('rust', bbox(0.12, 0.1, 0.03, 0.006), -s * 0.06, yc + fh * 0.1, fw * 0.55, 0, 0, 0.3);
    });
  }
  plate(elbow, pal, key + ':ec', V(0, 0, -0.14), { id: 'elbowCap', region: 'arm', zone: 'forearm', order: 1 }, (b) => {
    b.add('armor2', bbox(0.26, 0.24, 0.1, 0.03), 0, 0, -0.16);
    b.add('frame', new THREE.ConeGeometry(0.06, 0.12, 6).rotateX(-Math.PI / 2), 0, 0, -0.26);  // blunt ram stud
    b.add('paint', box(0.265, 0.04, 0.02), 0, 0.08, -0.21, 0, 0, 0, false);
  });
  return { object: g, joints, glow: [] };
}

ARM_FRAME_VARIANTS.purge_hammer = purgeArm;
ARM_FRAME_VARIANTS.purge_gun = purgeArm;

// ================================================================== tools
const _kick = (obj: THREE.Object3D, u: ToolUpdate) => {
  const k = obj.userData.kickAt as number | undefined;
  return Math.min(k === undefined ? 9 : (performance.now() - k) / 1000, u.sinceStrike);
};
const recoilCurve = (since: number, dur: number) => (since >= dur ? 0 : (1 - since / dur) ** 2);

/** Head centre of the sledge in `ext` space (haft retracted). */
export const HAMMER_HEAD_Y = -0.75;

/**
 * Purge sledge (wrist tool). Haft sleeve + telescoping chrome inner haft (fx.ext moves along -Y by
 * PURGE_HAMMER_EXT while it is on the captain), giant two-faced head: faces along ±Z (the -Z face
 * leads in a downward slam), impact studs, orange bands, glowing vent slits. tip = -Z face centre.
 * Reach from the shoulder (retracted, on a normal robot): wrist -0.94, head centre -1.69.
 */
function purgeHammer(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = toolPal(ctx);
  const s = ctx.side;
  const k = `purge:hammer:${pal.tk}:${s}`;
  const ext = new THREE.Group();
  ext.name = 'haftExt';
  const HC = HAMMER_HEAD_Y;
  const HS = 1.22; // Phase 9: bigger, more imposing head
  const tip = node(ext, 0, HC, -0.47 * HS);
  tip.name = 'tip';
  const hy = PURGE_HYBRID.hammer?.(g, ext, ctx, pal) ?? false;
  if (!hy) part(g, pal, k, ZERO, (b) => {
    b.add('frame', cyl(0.14, 0.15, 0.07, 12), 0, -0.02, 0);
    b.add('part', bbox(0.28, 0.2, 0.28, 0.03), 0, -0.14, 0);
    b.add('accent', box(0.29, 0.045, 0.29), 0, -0.08, 0);
    b.add('frame', cyl(0.08, 0.085, 0.3, 10), 0, -0.36, 0);
    for (const y of [-0.27, -0.33, -0.39]) b.add('rubber', cyl(0.09, 0.09, 0.035, 10), 0, y, 0);
    b.add('trim', cyl(0.105, 0.105, 0.05, 10), 0, -0.51, 0);
    b.hose('rubber', [V(s * 0.13, 0.2, -0.1), V(s * 0.18, -0.05, -0.12), V(s * 0.1, -0.3, -0.08)], 0.026, 8);
    b.piston(V(-s * 0.13, -0.16, 0.09), V(-s * 0.1, -0.47, 0.07), 0.032, 'frame');
  });
  g.add(ext);
  if (!hy) part(ext, pal, k + ':head', ZERO, (b) => {
    b.add('rod', cyl(0.062, 0.062, 0.6, 12), 0, HC + 0.2 * HS + 0.3, 0);                 // telescoping inner haft
    for (const y of [0.1, 0.16, 0.22]) b.add('rubber', cyl(0.07, 0.07, 0.04, 10), 0, HC + 0.2 * HS + y, 0);
    b.add('frame', cyl(0.14, 0.18, 0.12, 12), 0, HC + 0.24 * HS, 0);                    // head socket
    for (const sx of [1, -1]) b.piston(V(sx * 0.1, HC + 0.24 * HS + 0.05, 0), V(sx * 0.2, HC + 0.12, 0.0), 0.026, 'frame'); // socket struts
    b.add('part', bbox(0.44 * HS, 0.42 * HS, 0.62 * HS, 0.06), 0, HC, 0);                // head block
    b.add('part2', bbox(0.46 * HS, 0.18, 0.5 * HS, 0.02), 0, HC, 0);                      // reinforcing belt
    for (const z of [1, -1]) {
      b.add('frame', cylZ(0.28 * HS, 0.12 * HS, 8), 0, HC, z * 0.36 * HS, 0, 0, Math.PI / 8); // octagonal face drums
      b.add('trim', cylZ(0.24 * HS, 0.03, 8), 0, HC, z * 0.435 * HS, 0, 0, Math.PI / 8);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) b.add('frame', box(0.1, 0.1, 0.05), i * 0.145, HC + j * 0.145, z * 0.465 * HS, 0, 0, 0, false);
      b.add('accent', cylZ(0.29 * HS, 0.045, 8), 0, HC, z * 0.28 * HS, 0, 0, Math.PI / 8);   // marking ring behind the face
    }
    for (const sx of [1, -1]) {
      b.add('part2', bbox(0.05, 0.32 * HS, 0.46 * HS, 0.012), sx * 0.225 * HS, HC, 0);
      b.add('energy', box(0.02, 0.05, 0.3 * HS), sx * (0.225 * HS + 0.028), HC, 0, 0, 0, 0, false);
      b.bolts('trim', [[sx * (0.225 * HS + 0.03), HC + 0.13, 0.2], [sx * (0.225 * HS + 0.03), HC - 0.13, 0.2], [sx * (0.225 * HS + 0.03), HC + 0.13, -0.2], [sx * (0.225 * HS + 0.03), HC - 0.13, -0.2]], 'x', 0.026);
    }
    b.add('hazard', box(0.445 * HS + 0.005, 0.05, 0.2), 0, HC + 0.16 * HS, 0, 0, 0, 0, false);
    scorch(b, 0.12, HC + 0.212 * HS + 0.01, 0.16, 'y', 0.1);
    b.add('rust', bbox(0.03, 0.16, 0.22, 0.006), -0.23 * HS, HC - 0.06, -0.14, 0, 0.1, 0);  // dent
    b.add('rust', bbox(0.2, 0.03, 0.12, 0.006), 0.05, HC - 0.21 * HS, 0.2, 0, 0.3, 0);      // chipped underside
  });
  return { object: g, tip, glow: [pal.get('accent'), pal.get('energy')], fx: { ext, head: ext } };
}

/**
 * Purge rotary gun (forearm 'none': the receiver sleeves the bare forearm). Ammo drum on the outer
 * side, armoured top shroud (a detachable forearm plate), six heated barrels that spin while firing
 * or while the captain spins up (userData.pdSpin), recoil kick + jitter. fx.barrel = recoil group.
 * Muzzle from the shoulder (normal robot): wrist -0.82, muzzle -1.82.
 */
function purgeGun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = toolPal(ctx);
  const s = ctx.side;
  const k = `purge:gun:${pal.tk}:${s}`;
  const rec = new THREE.Group();
  rec.name = 'barrelRecoil';
  rec.position.y = -0.3;
  const spinner = new THREE.Group();
  spinner.name = 'barrelSpin';
  rec.add(spinner);
  const hy = PURGE_HYBRID.gun?.(g, spinner, ctx, pal) ?? false;
  if (!hy) part(g, pal, k, ZERO, (b) => {
    b.add('part', bbox(0.34, 0.56, 0.38, 0.04), 0, 0.06, 0);
    b.add('frame', bbox(0.3, 0.1, 0.34, 0.02), 0, -0.26, 0);
    b.add('accent', box(0.35, 0.05, 0.39), 0, 0.29, 0);
    b.add('inner', box(0.22, 0.28, 0.02), 0, 0.04, 0.19);
    for (let i = 0; i < 4; i++) b.add('trim', box(0.24, 0.02, 0.03), 0, -0.05 + i * 0.07, 0.2, 0, 0, 0, false);
    b.add('part2', cylX(0.22, 0.2, 16), s * 0.3, 0.06, -0.06);
    b.add('frame', cylX(0.12, 0.215, 12), s * 0.3, 0.06, -0.06);
    b.add('accent', cylX(0.225, 0.04, 16), s * 0.3, 0.06, -0.06);
    b.add('frame', bbox(0.12, 0.16, 0.12, 0.015), s * 0.2, -0.1, -0.02);
    b.rod('frame', V(-s * 0.1, 0.24, 0.22), V(-s * 0.1, -0.14, 0.22), 0.02, 6);
    b.add('frame', cyl(0.07, 0.07, 0.16, 10), 0, 0.18, -0.24);
    b.hose('rubber', [V(0, 0.26, -0.24), V(-s * 0.1, 0.34, -0.16), V(-s * 0.08, 0.4, -0.04)], 0.022, 8);
    scorch(b, s * 0.41, 0.1, -0.06, 'x', 0.08);
  });
  if (!hy) plate(g, pal, k + ':shroud', V(0, 0.05, 0.08), { id: 'gunShroud', region: 'arm', zone: 'forearm', order: 0 }, (b) => {
    b.add('armor', bbox(0.42, 0.5, 0.08, 0.02), 0, 0.06, 0.23);
    b.add('armor2', bbox(0.08, 0.46, 0.34, 0.015), -s * 0.21, 0.06, 0.06);
    b.add('paint', box(0.43, 0.05, 0.085), 0, -0.14, 0.23, 0, 0, 0, false);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.03, 0.06, 0.09), -0.12 + i * 0.12, -0.14, 0.232, 0, 0, 0.6, false);
    b.bolts('trim', [[-0.16, 0.27, 0.275], [0.16, 0.27, 0.275], [-0.16, -0.08, 0.275], [0.16, -0.08, 0.275]], 'z', 0.017);
    holes(b, [[0.08, 0.15, 0.272], [-0.05, 0.0, 0.272]], 'z');
  });
  g.add(rec);
  if (!hy) part(spinner, pal, k + ':barrels', ZERO, (b) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add('heat', cyl(0.034, 0.034, 0.64, 8), Math.cos(a) * 0.088, -0.34, Math.sin(a) * 0.088);
    }
    b.add('inner', cyl(0.045, 0.045, 0.66, 8), 0, -0.34, 0);
    b.add('frame', cyl(0.145, 0.145, 0.06, 12), 0, -0.03, 0);
    b.add('frame', cyl(0.135, 0.135, 0.04, 12), 0, -0.36, 0);
    b.add('frame', cyl(0.14, 0.125, 0.07, 12), 0, -0.64, 0);
  });
  const muzzle = node(rec, 0, -0.7, 0);
  let spinV = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], fx: { barrel: rec, spin: spinner }, heatMats: [pal.get('heat')],
    update(u: ToolUpdate) {
      const since = _kick(g, u);
      const want = Math.max(since < 0.35 ? 1 : 0, (g.userData.pdSpin as number | undefined) ?? 0);
      spinV += (want * 30 - spinV) * (1 - Math.exp(-(want > spinV / 30 ? 6 : 1.5) * u.dt));
      spinner.rotation.y += spinV * u.dt;
      const r = recoilCurve(since, 0.08);
      rec.position.y = -0.3 + 0.07 * r;
      rec.position.x = (Math.random() - 0.5) * 0.02 * r;
    },
  };
}

export const TOOLS: Record<string, ToolSpec> = {
  // wrist -0.94, head centre -1.69 (retracted) / -2.14 (extended on the captain)
  purge_hammer: { frame: { upperLen: 0.52, foreLen: 0.42, forearm: 'full', heavy: true }, build: purgeHammer },
  // wrist -0.82 (receiver sleeves the bare forearm), muzzle -1.82
  purge_gun: { frame: { upperLen: 0.5, foreLen: 0.32, forearm: 'none', heavy: true }, build: purgeGun },
};

// ================================================================== back: shoulder turret
/**
 * Purge shoulder turret (autogun node contract: fx.turret yaws, fx.barrel recoils / kicks, muzzle,
 * heatMats). Origin = back socket; a diagonal box pylon carries the turret over the LEFT shoulder
 * (clear of the hammer swing), ammo box on the back with a feed belt hose.
 */
function purgeBack(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = toolPal(ctx);
  const k = `purge:back:${pal.tk}`;
  const turret = new THREE.Group();
  turret.position.set(0.46, 0.95, -0.02);
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.11, 0.22);
  turret.add(barrel);
  const hy = PURGE_HYBRID.back?.(g, turret, barrel, ctx, pal) ?? false;
  if (!hy) part(g, pal, k, ZERO, (b) => {
    b.add('frame', bbox(0.5, 0.5, 0.08, 0.015), 0, 0.02, -0.04);
    b.bolts('trim', [[-0.2, 0.2, -0.085], [0.2, 0.2, -0.085], [-0.2, -0.16, -0.085], [0.2, -0.16, -0.085]], 'z', 0.02);
    b.rod('part2', V(0.06, 0.08, -0.12), V(0.46, 0.86, -0.04), 0.085, 4);
    b.add('part', bbox(0.24, 0.12, 0.26, 0.02), 0.46, 0.86, -0.02);
    b.piston(V(0.2, -0.08, -0.14), V(0.44, 0.76, -0.1), 0.042, 'frame');
    b.add('part2', bbox(0.32, 0.36, 0.22, 0.02), -0.14, -0.04, -0.2);
    b.add('accent', box(0.33, 0.05, 0.23), -0.14, 0.1, -0.2);
    b.add('hazard', box(0.3, 0.05, 0.02), -0.14, -0.16, -0.315, 0, 0, 0, false);
    b.hose('rubber', [V(-0.14, 0.14, -0.18), V(-0.02, 0.55, -0.26), V(0.3, 0.9, -0.16), V(0.44, 0.96, -0.06)], 0.036, 12);
  });
  g.add(turret);
  if (!hy) part(turret, pal, k + ':turret', ZERO, (b) => {
    b.add('frame', cyl(0.16, 0.18, 0.08, 12), 0, -0.02, 0);
    b.add('part', bbox(0.36, 0.24, 0.42, 0.04), 0, 0.12, 0.02);
    b.add('accent', box(0.37, 0.04, 0.43), 0, 0.2, 0.02);
    for (const sx of [1, -1]) b.add('part2', bbox(0.05, 0.2, 0.36, 0.012), sx * 0.2, 0.11, 0.02, 0, 0, sx * 0.1);
    b.add('frame', bbox(0.06, 0.1, 0.12, 0.012), -0.12, 0.27, 0.06);
    b.add('glow', box(0.012, 0.03, 0.02), -0.12, 0.28, 0.125, 0, 0, 0, false);
    scorch(b, 0.08, 0.245, -0.08, 'y', 0.07);
  });
  if (!hy) part(barrel, pal, k + ':barrel', ZERO, (b) => {
    b.add('frame', bbox(0.26, 0.14, 0.12, 0.02), 0, 0, 0.04);
    for (const sx of [1, -1]) {
      b.add('heat', cylZ(0.042, 0.46, 10), sx * 0.065, 0, 0.3);
      b.add('frame', cylZ(0.055, 0.05, 10), sx * 0.065, 0, 0.16);
      b.add('frame', bbox(0.08, 0.08, 0.09, 0.01), sx * 0.065, 0, 0.53);
      b.add('inner', box(0.085, 0.02, 0.06), sx * 0.065, 0, 0.53, 0, 0, 0, false);
    }
  });
  const muzzle = node(barrel, 0, 0, 0.58);
  let yaw = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], heatMats: [pal.get('heat')], fx: { turret, barrel },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      const target = d.yaw ?? 0;
      const diff = Math.atan2(Math.sin(target - yaw), Math.cos(target - yaw));
      yaw += diff * (1 - Math.exp(-7 * u.dt));
      turret.rotation.y = yaw;
      const r = recoilCurve(d.since, 0.09);
      barrel.position.z = 0.22 - 0.07 * r;
      barrel.rotation.x = -0.06 * r;
    },
  };
}

export const BACK: Record<string, (ctx: ToolCtx) => ToolModel> = {
  back_purge: purgeBack,
};

// ================================================================== legs (biped kind)
/** Heavy leg tunables (rig units / s / rad). */
export const PURGE_LEGS = {
  hip: PURGE_LAYOUT.hipHeight,
  hipY: -0.13,
  hipX: 0.3,
  thigh: 0.5,
  shin: 0.48,
  ankleH: 0.13,
  strideBase: 0.6,
  stridePerSpeed: 0.3,
  strideMax: 1.6,
  sweepMax: 0.85,
  dutyWalk: 0.62,
  dutyRun: 0.42,
  liftBase: 0.12,
  liftPerSpeed: 0.03,
  minCadence: 1.0,
};

type LTag = { id: string; region: 'legs' | 'legL' | 'legR'; zone: 'pelvis' | 'thigh' | 'shin' | 'foot'; order?: number };
const lt = (id: string, region: LTag['region'], zone: LTag['zone'], order = 0): LTag => ({ id, region, zone, order });
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));

interface LegRig {
  side: 1 | -1; hip: THREE.Group; knee: THREE.Group; ankle: THREE.Group;
  px: number; pz: number; stance: boolean; sx0: number; sz0: number;
}

function purgeLegs(def: PartDef, look: RobotLook): PartModel {
  void def;
  const B = PURGE_LEGS;
  const pal = palOf(look);
  const t = pal.tk;
  const k = `purge:legs:${t}`;
  const g = new THREE.Group();
  g.userData.pdPurgeLegs = true;
  const h = B.hip, T = B.thigh, S = B.shin;

  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.y = h;
  g.add(pelvis);
  const hyGeo = PURGE_HYBRID.legs?.(look) ?? null;
  if (hyGeo) hyGeo.pelvis(pelvis);
  else frameSeg(pelvis, pal, k + ':pelvis', (b) => {
    b.add('frame', bbox(0.66, 0.22, 0.42, 0.04), 0, -0.07, 0);
    b.add('frame', cylX(0.09, 0.84, 12), 0, B.hipY, 0);
    b.add('trim', cyl(0.3, 0.3, 0.04, 16), 0, 0.03, 0);
    for (const sx of [1, -1]) b.piston(V(sx * 0.16, 0.02, -0.16), V(sx * 0.32, -0.14, -0.1), 0.03, 'trim');
  });
  if (!hyGeo) plate(pelvis, pal, k + ':pF', V(0, -0.1, 0.24), lt('pelvis.F', 'legs', 'pelvis'), (b) => {
    b.add('armor2', bbox(0.5, 0.26, 0.1, 0.03), 0, -0.1, 0.24, -0.1, 0, 0);
    b.add('paint', box(0.44, 0.05, 0.02), 0, -0.18, 0.3, -0.1, 0, 0, false);
    for (let i = 0; i < 3; i++) b.add('inner', box(0.04, 0.06, 0.02), -0.14 + i * 0.14, -0.18, 0.305, 0, 0, 0.6, false);
    b.bolts('trim', [[-0.2, -0.0, 0.29], [0.2, -0.0, 0.29]], 'z', 0.018);
  });
  if (!hyGeo) plate(pelvis, pal, k + ':pB', V(0, -0.06, -0.24), lt('pelvis.B', 'legs', 'pelvis', 1), (b) => {
    b.add('armor', bbox(0.6, 0.22, 0.1, 0.03), 0, -0.06, -0.25);
  });
  if (!hyGeo) for (const sx of [1, -1] as const) {
    const sfx = sx > 0 ? 'L' : 'R';
    plate(pelvis, pal, `${k}:tasset:${sfx}`, V(sx * 0.42, -0.14, 0), lt(`tasset.${sfx}`, sx > 0 ? 'legL' : 'legR', 'pelvis', 2), (b) => {
      b.add('armor', bbox(0.07, 0.3, 0.42, 0.02), sx * 0.44, -0.16, 0.0, 0, 0, sx * 0.22);
      b.add('part', bbox(0.05, 0.12, 0.38, 0.012), sx * 0.49, -0.3, 0.0, 0, 0, sx * 0.3);
      b.bolts('trim', [[sx * 0.47, -0.06, 0.14], [sx * 0.47, -0.06, -0.14]], 'x', 0.016);
    });
  }

  const legs: LegRig[] = [];
  for (const side of [1, -1] as const) {
    const sfx = side > 0 ? 'L' : 'R';
    const region = side > 0 ? 'legL' : 'legR';
    const hip = new THREE.Group();
    hip.name = 'hip' + sfx;
    hip.rotation.order = 'ZXY';
    hip.position.set(side * B.hipX, B.hipY, 0);
    pelvis.add(hip);
    if (hyGeo) hyGeo.thigh(hip, side);
    if (!hyGeo) frameSeg(hip, pal, `${k}:thighF:${sfx}`, (b) => {
      b.add('frame', cylX(0.13, 0.22, 14), 0, 0, 0);
      b.add('trim', cylX(0.09, 0.25, 12), 0, 0, 0);
      b.add('frame', box(0.12, T - 0.1, 0.12), 0, -T / 2, 0);
      b.piston(V(0, -0.08, -0.1), V(0, -T + 0.08, -0.1), 0.034, 'frame');
      b.add('frame', bbox(0.07, 0.08, 0.08, 0.012), 0, -0.1, 0.12);
      b.hose('rubber', [V(side * 0.08, -0.02, -0.06), V(side * 0.12, -T * 0.5, -0.08), V(side * 0.08, -T + 0.04, -0.05)], 0.022, 8);
    });
    if (!hyGeo) plate(hip, pal, `${k}:thigh:${sfx}`, V(side * 0.04, -T * 0.48, 0), lt('thigh' + sfx, region, 'thigh'), (b) => {
      const yc = -T * 0.48;
      b.add('armor', bbox(0.2, T * 0.8, 0.4, 0.045), side * 0.13, yc, 0.0);
      b.add('part', bbox(0.34, T * 0.72, 0.08, 0.02), side * 0.03, yc, -0.2);
      b.add('armor', bbox(0.36, 0.09, 0.4, 0.025), side * 0.03, yc + T * 0.39, 0.0);
      b.add('paint', box(0.205, 0.05, 0.405), side * 0.13, yc - T * 0.24, 0.0, 0, 0, 0, false);
      b.bolts('trim', [[side * 0.235, yc + 0.1, 0.12], [side * 0.235, yc + 0.1, -0.12]], 'x', 0.017);
      holes(b, [[side * 0.233, yc - 0.03, 0.04]], 'x');
    });
    if (!hyGeo) plate(hip, pal, `${k}:thighF2:${sfx}`, V(-side * 0.02, -T * 0.45, 0.2), lt('thigh' + sfx + '.F', region, 'thigh', 1), (b) => {
      const yc = -T * 0.45;
      b.add('part', bbox(0.24, T * 0.62, 0.07, 0.015), -side * 0.02, yc, 0.22);
      b.bolts('trim', [[-side * 0.1, yc + 0.11, 0.235], [side * 0.02, yc + 0.11, 0.235], [-side * 0.1, yc - 0.11, 0.235], [side * 0.02, yc - 0.11, 0.235]], 'z', 0.015);
    });

    const knee = new THREE.Group();
    knee.name = 'knee' + sfx;
    knee.position.y = -T;
    hip.add(knee);
    if (hyGeo) hyGeo.shin(knee, side);
    if (!hyGeo) frameSeg(knee, pal, `${k}:shinF:${sfx}`, (b) => {
      b.hinge(0.12, 0.24, 0, 0, 0, 'frame', 'rod');
      b.add('frame', box(0.11, S - 0.06, 0.11), 0, -S / 2, 0);
      b.add('frame', bbox(0.07, 0.07, 0.08, 0.012), 0, -0.08, 0.12);
      b.add('frame', bbox(0.07, 0.07, 0.08, 0.012), 0, -0.1, -0.12);
    });
    if (!hyGeo) plate(knee, pal, `${k}:kneecap:${sfx}`, V(0, 0, 0.14), lt('knee' + sfx, region, 'shin', 1), (b) => {
      b.add('armor2', bbox(0.26, 0.22, 0.1, 0.035), 0, 0.0, 0.16, 0.25, 0, 0);
      b.add('paint', box(0.265, 0.04, 0.02), 0, 0.05, 0.215, 0.25, 0, 0, false);
    });
    if (!hyGeo) plate(knee, pal, `${k}:shin:${sfx}`, V(0, -S * 0.5, 0.06), lt('shin' + sfx, region, 'shin'), (b) => {
      const yc = -S * 0.52;
      b.add('armor', prism([[-0.08, 0.22], [0.19, 0.22], [0.25, -0.05], [0.18, -0.22], [-0.08, -0.22]], 0.36, 0.025), 0, yc, 0);
      b.add('part', bbox(0.08, S * 0.62, 0.32, 0.02), side * 0.19, yc, 0.0, 0, 0, side * 0.06);
      for (let i = 0; i < 3; i++) b.add('inner', box(0.2, 0.02, 0.02), 0, yc + 0.1 - i * 0.06, 0.21, 0, 0, 0, false);
      b.add('rust', bbox(0.1, 0.08, 0.02, 0.006), side * 0.06, yc - 0.12, 0.2, 0, 0, 0.4);
    });
    // live knee actuator (thigh front -> shin front)
    livePiston(hip, pal, `purgeKnee:${t}`, V(0, -0.1, 0.13), knee, V(0, -0.1, 0.13), 0.045, 0.28, 0.28, 'trim');

    const ankle = new THREE.Group();
    ankle.name = 'ankle' + sfx;
    ankle.rotation.order = 'XZY';
    ankle.position.y = -S;
    knee.add(ankle);
    if (hyGeo) hyGeo.foot(ankle, side);
    if (!hyGeo) frameSeg(ankle, pal, `${k}:footF:${sfx}`, (b) => {
      b.add('frame', cylX(0.08, 0.2, 10), 0, 0, 0);
      b.add('frame', box(0.34, 0.05, 0.6), 0, -B.ankleH + 0.025, 0.08);
      for (const x of [-0.1, 0, 0.1]) b.add('inner', box(0.06, 0.05, 0.16), x, -B.ankleH + 0.025, 0.42);   // toe struts
      b.add('frame', box(0.12, 0.05, 0.16), 0, -B.ankleH + 0.025, -0.24);                                // heel spur
    });
    // live calf damper (knee rear -> ankle)
    livePiston(knee, pal, `purgeCalf:${t}`, V(0, -0.1, -0.13), ankle, V(0, 0.06, -0.14), 0.04, 0.24, 0.24, 'frame');
    if (!hyGeo) plate(ankle, pal, `${k}:foot:${sfx}`, V(0, -0.05, 0.1), lt('foot' + sfx, region, 'foot'), (b) => {
      b.add('armor', bbox(0.42, 0.14, 0.38, 0.035), 0, -0.05, 0.16);
      b.add('accent', bbox(0.43, 0.07, 0.09, 0.015), 0, -0.08, 0.36);
      b.add('part', bbox(0.34, 0.11, 0.16, 0.025), 0, -0.05, -0.17);
      b.add('paint', box(0.3, 0.02, 0.2), 0, 0.02, 0.16, 0, 0, 0, false);
    });
    legs.push({ side, hip, knee, ankle, px: side * (B.hipX + 0.06), pz: 0.02, stance: true, sx0: 0, sz0: 0 });
  }

  // ---- gait (adapted from legModels biped: same stance / swing logic, heavy dims, rig-scale aware)
  let phase = 0, gw = 0, crouchS = 0, stepS = 0, idleT = Math.random() * 10;
  let svx = 0, svz = 0, sw = 0;
  const out: LegsOut = { bob: 0, pitch: 0, roll: 0 };
  const _s = new THREE.Vector3();

  const solveLeg = (leg: LegRig, tx: number, ty: number, tz: number, fp: number) => {
    const hp = leg.hip.position;
    const dx = tx - hp.x, dy = ty - hp.y, dz = tz - hp.z;
    const roll = Math.atan2(dx, -dy);
    const down = Math.sqrt(dx * dx + dy * dy);
    const dist = clamp(Math.sqrt(down * down + dz * dz), 0.15, (T + S) * 0.999);
    const cosK = clamp((T * T + S * S - dist * dist) / (2 * T * S), -1, 1);
    const kneeA = Math.PI - Math.acos(cosK);
    const cosA = clamp((T * T + dist * dist - S * S) / (2 * T * dist), -1, 1);
    const phi = Math.atan2(dz, down);
    const hipP = -phi - Math.acos(cosA);
    leg.hip.rotation.set(hipP, 0, roll);
    leg.knee.rotation.x = kneeA;
    leg.ankle.rotation.set(-(hipP + kneeA) + fp, 0, -roll);
  };

  return {
    object: g, tip: pelvis, glow: [], hipHeight: h,
    animate(a: LegsAnim): LegsOut {
      const dt = a.dt;
      idleT += dt;
      // world velocities -> rig units (the boss rig is scaled; feet must not slide)
      g.getWorldScale(_s);
      const sc = _s.x > 1e-3 ? _s.x : 1;
      let vx = a.localVel.x / sc, vz = a.localVel.z / sc;
      const spd = a.speed / sc;
      if (spd > 0.3 && Math.hypot(vx, vz) < spd * 0.25) { vx = 0; vz = spd; }
      svx = damp(svx, vx, 10, dt);
      svz = damp(svz, vz, 10, dt);
      const vm = Math.hypot(svx, svz);
      const w = clamp(a.turnRate, -4, 4);
      // clip crouch / brace from the body animator (userData written by ANIMATOR.body)
      const ud = g.userData;
      crouchS = damp(crouchS, Math.max(clamp((ud.pdCrouch as number) ?? 0, 0, 1), a.crouch * 0.6), 14, dt);
      stepS = damp(stepS, clamp((ud.pdStep as number) ?? 0, -1, 1), 10, dt);

      const se = Math.max(vm, Math.abs(w) * 0.4);
      gw = damp(gw, se > 0.2 ? 1 : 0, se > 0.2 ? 7 : 4, dt);
      const lat = vm > 0.05 ? Math.abs(svx) / vm * (vm / Math.max(se, 1e-3)) : 0;
      const run = clamp((vm - 1.6) / 2.6, 0, 1);
      const duty = lerp(B.dutyWalk, B.dutyRun, run);
      const L = Math.min(B.strideBase + B.stridePerSpeed * se, B.strideMax) * (1 - 0.45 * lat);
      const uMax = vm + Math.abs(w) * 0.5;
      const f = Math.max(se / L, uMax * duty / B.sweepMax, gw > 0.02 ? B.minCadence : 0);
      phase = (phase + f * dt) % 1;
      const liftH = (B.liftBase + B.liftPerSpeed * Math.min(vm, 5)) * gw;

      // heavy pelvis: deep bob, strong sideways weight shift, slow idle sway
      const bobA = (0.035 + 0.03 * Math.min(vm / 3, 1)) * gw;
      const swayA = 0.05 * gw * (1 - run * 0.6);
      const idleShift = Math.sin(idleT * 0.6) * 0.02 * (1 - gw);
      const swayX = swayA * Math.cos(2 * Math.PI * (phase - duty / 2)) + idleShift;
      sw = swayX;
      const drop = 0.08 * run * gw + crouchS * 0.3;
      const pelvisY = h - bobA * Math.cos(4 * Math.PI * phase) - drop + Math.sin(idleT * 1.4) * 0.008 * (1 - gw);
      const twist = -0.1 * gw * Math.cos(2 * Math.PI * phase) * Math.min(vm / 2, 1) * (svz >= 0 ? 1 : -1);
      pelvis.position.set(swayX, pelvisY, 0);
      pelvis.rotation.set(0, twist, 0);
      const cT = Math.cos(-twist), sT = Math.sin(-twist);

      for (const leg of legs) {
        const sx = leg.side;
        const lp = (phase + (sx > 0 ? 0 : 0.5)) % 1;
        // neutral stance: wide; brace widens it; step puts the LEFT foot forward / right back
        const nx = sx * (B.hipX + 0.06 + crouchS * 0.08 + Math.abs(stepS) * 0.04);
        const nz = 0.02 + stepS * (sx > 0 ? 0.3 : -0.22) * (1 - gw);
        let lift = 0, fp = 0;
        if (lp < duty) {
          leg.stance = true;
          const ox = leg.px, oz = leg.pz;
          leg.px += (-svx - w * oz) * dt;
          leg.pz += (-svz + w * ox) * dt;
          const s = lp / duty;
          fp = (s > 0.75 ? (s - 0.75) * 1.2 : 0) * gw * (svz >= -0.1 ? 1 : -1);
        } else {
          if (leg.stance) { leg.stance = false; leg.sx0 = leg.px; leg.sz0 = leg.pz; }
          const s = (lp - duty) / (1 - duty);
          const e = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, s * 1.08));
          const Tc = 1 / Math.max(f, 1e-3);
          const ux = svx + w * nz, uz = svz - w * nx;
          let lx = ux * duty * Tc * 0.5, lz = uz * duty * Tc * 0.5;
          const ll = Math.hypot(lx, lz), lim = B.sweepMax * 0.5;
          if (ll > lim) { lx *= lim / ll; lz *= lim / ll; }
          leg.px = lerp(leg.sx0, nx + lx * gw, e);
          leg.pz = lerp(leg.sz0, nz + lz * gw, e);
          lift = liftH * Math.sin(Math.PI * s);
          fp = -0.3 * Math.sin(Math.PI * s * 0.8 + 0.6) * gw * Math.min(vm / 2, 1);
        }
        const settle = 1 - Math.exp(-(1 - gw) * 10 * dt);
        leg.px = lerp(leg.px, nx, settle);
        leg.pz = lerp(leg.pz, nz, settle);
        const ex = leg.px - nx, ez = leg.pz - nz, el = Math.hypot(ex, ez);
        if (el > B.sweepMax * 0.55) { leg.px = nx + ex * B.sweepMax * 0.55 / el; leg.pz = nz + ez * B.sweepMax * 0.55 / el; }
        const fx = leg.px + (lp >= duty ? sx * 0.06 * Math.sin(Math.PI * (lp - duty) / (1 - duty)) * lat : 0);
        const px = fx - swayX, py = B.ankleH + lift - pelvisY, pz = leg.pz;
        solveLeg(leg, px * cT + pz * sT, py, -px * sT + pz * cT, fp);
      }

      out.bob = pelvisY - h;
      out.pitch = 0;
      out.roll = sw * 0.7;
      return out;
    },
  };
}

export const LEGS: Record<string, LegsBuilder> = {
  legs_purge: purgeLegs,
};

// ================================================================== animator (named clips)
/** Canonical arm key: [pitch, yawIn, rollOut, elbow, wrist, twistOut] (armPose.ts convention, mirrored by side). */
type Key = readonly [number, number, number, number, number, number];

/** Hammer arm keys. */
export const PURGE_HAMMER_KEYS = {
  rest: [-0.2, 0.06, 0.1, -0.55, -0.2, 0],
  up: [-2.85, 0.2, 0.06, -1.1, -0.75, 0],
  impact: [-0.95, 0.3, -0.04, -0.05, -0.85, 0],
  charge: [-0.72, 0.2, 0.05, -0.4, -0.55, 0],
  brace: [-0.28, -0.12, 0.34, -0.12, 0.2, 0],
  stagger: [0.3, -0.05, 0.45, -0.75, -0.2, 0],
  hunch: [-0.45, 0.35, 0.0, -1.25, -0.3, 0],
  roar: [-1.35, -0.25, 1.0, -0.85, -0.35, 0],
} as const satisfies Record<string, Key>;
/** Gun arm keys (non-aim poses). */
export const PURGE_GUN_KEYS = {
  balance: [-0.95, -0.15, 0.4, -0.55, 0, 0],
  tuck: [-0.35, 0.38, 0.05, -1.35, 0, 0],
  stagger: [0.25, -0.1, 0.55, -0.6, 0, 0],
  hunch: [-0.45, 0.35, 0.0, -1.25, 0, 0],
  roar: [-1.35, -0.25, 1.0, -0.85, 0, 0],
} as const satisfies Record<string, Key>;
const H = PURGE_HAMMER_KEYS, G = PURGE_GUN_KEYS;

interface ClipPose {
  /** spine rotation target (x lean forward, y twist toward +X, z roll) */
  sx: number; sy: number; sz: number;
  /** legs: knee crouch 0..1, foot step / brace -1..1 */
  crouch: number; step: number;
  /** head pitch (+ = down) / yaw, relative to a level gaze */
  hp: number; hy: number;
  /** hammer arm: canonical key (+ optional actual yaw / twist overrides for the sweep) */
  ham: number[];
  hamYaw: number | null;
  hamTwist: number | null;
  /** gun arm canonical key and how much of it replaces the aim pose (0 = keep the solver aim) */
  gun: number[];
  gunW: number;
  /** barrel spin-up 0..1 */
  spin: number;
  /** Phase 9: flank ram extension 0..1 */
  ram: number;
}

const ease = (k: number) => k * k * (3 - 2 * k);
const easeO = (k: number) => 1 - (1 - k) * (1 - k);
const mix = (a: readonly number[], b: readonly number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const neutral = (): ClipPose => ({ sx: 0, sy: 0, sz: 0, crouch: 0, step: 0, hp: 0, hy: 0, ham: [...H.rest], hamYaw: null, hamTwist: null, gun: [...G.balance], gunW: 0, spin: 0, ram: 0 });

/**
 * Pose of a clip at (phase, k). `hs` = side of the hammer arm (-1 right), `t` = clock for shakes.
 * Slam impact: the -Z hammer face lands ≈ 2 rig units in front of the root (≈ 4 m at scale 2).
 */
export function purgeClipPose(c: RigClip, hs: number, t: number): ClipPose {
  const p = neutral();
  const k = clamp(c.k, 0, 1);
  const ph = c.phase;
  switch (c.name) {
    case 'slam': {
      const up = (): void => { p.ham = [...H.up]; p.sx = -0.22; p.sy = hs * 0.4; p.crouch = 0.16; p.hp = -0.14; p.gun = [...G.balance]; p.gunW = 1; p.step = 0.75; p.ram = 1; };
      const hit = (): void => { p.ham = [...H.impact]; p.sx = 0.55; p.sy = -hs * 0.22; p.crouch = 0.7; p.hp = 0.35; p.gun = [...G.balance]; p.gunW = 1; p.step = 1; };
      if (ph === 'wind') {
        const u = ease(k);
        up();
        p.ham = mix(H.rest, H.up, u); p.sx *= u; p.sy *= u; p.crouch = 0.16 * u; p.hp *= u; p.gunW = u; p.step = 0.75 * u; p.ram = u;
      } else if (ph === 'hold') {
        up();
        p.ham[0] += 0.03 * Math.sin(t * 40); p.sx -= 0.02 * k;
      } else if (ph === 'strike') {
        // accelerate through the arc (k^1.7): the head really travels overhead -> front -> ground
        const u = Math.pow(k, 1.7);
        hit();
        const a = { sx: -0.22, sy: hs * 0.4, crouch: 0.16, hp: -0.14, step: 0.75 };
        p.ram = 1 - easeO(k);
        p.ham = mix(H.up, H.impact, u); p.sx = lerp(a.sx, p.sx, u); p.sy = lerp(a.sy, p.sy, u);
        p.crouch = lerp(a.crouch, p.crouch, u); p.hp = lerp(a.hp, p.hp, u); p.step = lerp(a.step, 1, u);
      } else {
        hit();
        // stuck in the ground for a beat (shudder), then heave the hammer back up
        if (k < 0.3) { const s = (1 - k / 0.3) * 0.025; p.sx += s * Math.sin(t * 45); p.ham[0] += s * Math.sin(t * 52); }
        else {
          const u = ease((k - 0.3) / 0.7);
          p.ham = mix(H.impact, H.rest, u); p.sx = lerp(0.55, 0, u); p.sy = lerp(-hs * 0.22, 0, u); p.crouch = lerp(0.7, 0, u);
          p.hp = lerp(0.35, 0, u); p.gunW = 1 - u; p.step = 1 - u;
        }
      }
      break;
    }
    case 'sweep': {
      const d = (c.dir ?? 1) >= 0 ? 1 : -1;
      // world-ish horizontal hammer angle phi (0 = forward, + = robot's left) and the spine twist
      const phi0 = -d * 1.55, phi1 = d * 1.3, tw0 = -d * 0.78, tw1 = d * 0.6; // Phase 9: deeper wind-up twist
      const swing: Key = [-0.95, 0, 0.05, -0.12, -0.3, 0];
      const set = (phi: number, tw: number, armU: number, lean: number, crouch: number) => {
        p.ham = mix(H.rest, swing, armU);
        p.sy = tw; p.sx = lean; p.crouch = crouch;
        p.hamYaw = lerp(-hs * H.rest[1], phi - tw, armU);
        p.hamTwist = -d * (Math.PI / 2) * armU;
        p.hy = -tw * 0.6; p.hp = 0.1 * armU;
        p.gun = [...G.balance]; p.gunW = armU; p.step = 0.6 * armU;
      };
      if (ph === 'wind') { const u = ease(k); set(phi0 * u, tw0 * u, u, 0.08 * u, 0.3 * u); p.ram = 0.5 * u; p.sz = d * 0.06 * u; }
      else if (ph === 'hold') { set(phi0, tw0, 1, 0.08, 0.3); p.ram = 0.5; p.sz = d * 0.06; }
      else if (ph === 'strike') { const u = ease(k); set(lerp(phi0, phi1, u), lerp(tw0, tw1, u), 1, 0.08 + 0.12 * Math.sin(Math.PI * k), 0.3 + 0.1 * Math.sin(Math.PI * k)); }
      else { const u = ease(k); set(phi1 * (1 - u), tw1 * (1 - u), 1 - u, 0.08 * (1 - u), 0.3 * (1 - u)); }
      break;
    }
    case 'charge': {
      const base = (u: number) => {
        p.ham = mix(H.rest, H.charge, u); p.gun = [...G.tuck]; p.gunW = u;
        p.sx = 0.38 * u; p.sy = hs * 0.45 * u; p.crouch = 0.35 * u; p.hp = 0.28 * u; p.hy = -hs * 0.3 * u;
      };
      if (ph === 'wind') base(ease(k));
      else if (ph === 'hold') { base(1); p.sx += 0.02 * Math.sin(t * 30); }
      else if (ph === 'strike') {
        base(1);
        const s = Math.sin(t * 9);
        p.sx = 0.5; p.sz = 0.06 * s; p.crouch = 0.3 + 0.06 * Math.abs(s);
        p.ham[0] += 0.12 * s; p.gun[0] -= 0.14 * s; p.ham[3] -= 0.08 * Math.abs(s);
      } else base(1 - ease(k));
      break;
    }
    case 'fire': {
      const base = (u: number) => {
        p.ham = mix(H.rest, H.brace, u); p.gunW = 0;
        p.sx = -0.05 * u; p.sy = hs * 0.2 * u; p.crouch = 0.32 * u; p.step = 0.55 * u; p.hp = 0.08 * u; p.hy = -hs * 0.15 * u;
      };
      if (ph === 'wind') { base(ease(k)); p.spin = k; }
      else if (ph === 'hold') { base(1); p.spin = 1; }
      else if (ph === 'strike') {
        base(1); p.spin = 1;
        p.sx += 0.018 * Math.sin(t * 61) - 0.02; p.sz = 0.012 * Math.sin(t * 47);
        p.gun = [0, 0, 0, 0, 0, 0]; p.gunW = -1; // flag: aim + recoil jitter (applied in arm())
      } else { base(1 - ease(k)); p.spin = 1 - k; }
      break;
    }
    case 'stagger': {
      const e = ph === 'wind' ? easeO(k) : ph === 'recover' ? 1 - ease(k) : 1;
      const sd = (c.dir ?? 1) >= 0 ? 1 : -1;
      const sh = 0.03 * Math.sin(t * 30) * e;
      p.ham = mix(H.rest, H.stagger, e); p.gun = [...G.stagger]; p.gunW = e;
      p.sx = -0.34 * e + sh; p.sy = sd * 0.18 * e; p.sz = sd * 0.1 * e; p.crouch = 0.45 * e; p.hp = -0.32 * e; p.step = -0.4 * e;
      break;
    }
    case 'roar': {
      const hunch = (u: number) => {
        p.ham = mix(H.rest, H.hunch, u); p.gun = mix(G.balance, G.hunch, 1); p.gunW = u;
        p.sx = 0.38 * u; p.crouch = 0.38 * u; p.hp = 0.38 * u;
      };
      const open = (u: number, shake: number) => {
        p.ham = mix(H.hunch, H.roar, u); p.gun = mix(G.hunch, G.roar, u); p.gunW = 1;
        p.sx = lerp(0.38, -0.3, u) + shake * Math.sin(t * 38); p.sz = shake * 0.6 * Math.sin(t * 29);
        p.crouch = lerp(0.38, 0.18, u); p.hp = lerp(0.38, -0.55, u); p.step = 0.5 * u;
        p.ham[0] += shake * 1.5 * Math.sin(t * 33); p.gun[0] += shake * 1.5 * Math.sin(t * 35 + 1);
      };
      if (ph === 'wind') hunch(ease(k));
      else if (ph === 'hold') { hunch(1); p.sx += 0.015 * Math.sin(t * 25); }
      else if (ph === 'strike') { open(easeO(Math.min(1, k * 4)), 0.035); p.ram = 0.6 + 0.25 * Math.sin(t * 14); }
      else {
        const u = ease(k);
        open(1, 0.035 * (1 - u));
        p.ham = mix(p.ham, H.rest, u); p.gun = mix(p.gun, G.balance, u); p.gunW = 1 - u;
        p.sx *= 1 - u; p.sz *= 1 - u; p.crouch *= 1 - u; p.hp *= 1 - u; p.step *= 1 - u;
      }
      break;
    }
    default:
      return p;
  }
  return p;
}

/** Per-rig animator state. */
interface PurgeState {
  /** clip blend weight 0..1 */
  w: number;
  /** idle hammer pose weight (hammer drive at rest) */
  idleW: number;
  t: number;
  last: RigClip | null;
  pose: ClipPose;
  hamSlot: 'armL' | 'armR' | null;
  gunSlot: 'armL' | 'armR' | null;
  rams: THREE.Object3D[] | null;
  ram: number;
}
const STATES = new WeakMap<RobotRig, PurgeState>();
const SLAM_REST = -0.35;

function setKey(out: ArmPose, key: readonly number[], side: number) {
  out.shoulderPitch = key[0];
  out.shoulderYaw = -side * key[1];
  out.shoulderRoll = side * key[2];
  out.elbow = key[3];
  out.wrist = key[4];
  out.wristTwist = side * key[5];
}
function blendPose(out: ArmPose, tgt: ArmPose, w: number) {
  if (w <= 0) return;
  out.shoulderPitch += (tgt.shoulderPitch - out.shoulderPitch) * w;
  out.shoulderYaw += (tgt.shoulderYaw - out.shoulderYaw) * w;
  out.shoulderRoll += (tgt.shoulderRoll - out.shoulderRoll) * w;
  out.elbow += (tgt.elbow - out.elbow) * w;
  out.wrist += (tgt.wrist - out.wrist) * w;
  out.wristTwist += (tgt.wristTwist - out.wristTwist) * w;
}
const _tgt: ArmPose = { shoulderPitch: 0, shoulderYaw: 0, shoulderRoll: 0, elbow: 0, wrist: 0, wristTwist: 0 };

export const ANIMATOR: BodyAnimator = {
  body(rig, dt) {
    let st = STATES.get(rig);
    if (!st) {
      st = { w: 0, idleW: 1, t: Math.random() * 10, last: null, pose: neutral(), hamSlot: null, gunSlot: null, rams: null, ram: 0 };
      STATES.set(rig, st);
    }
    st.t += dt;
    st.hamSlot = rig.sockets.armR.partId === 'purge_hammer' ? 'armR' : rig.sockets.armL.partId === 'purge_hammer' ? 'armL' : null;
    st.gunSlot = rig.sockets.armL.partId === 'purge_gun' ? 'armL' : rig.sockets.armR.partId === 'purge_gun' ? 'armR' : null;
    const hs = st.hamSlot === 'armL' ? 1 : -1;

    const c = rig.clip;
    if (c) st.last = { ...c };
    st.w = damp(st.w, c ? 1 : 0, c ? 16 : 5, dt);
    if (!c && st.w < 0.002) { st.w = 0; st.last = null; }
    const cp = st.last ? purgeClipPose(st.last, hs, st.t) : neutral();
    st.pose = cp;
    const w = st.w;

    // hammer at its gameplay rest -> heavy idle hang
    const hd = st.hamSlot ? rig.drives[st.hamSlot] : null;
    const restness = hd && hd.style === 'slam' ? clamp(1 - Math.abs(hd.angle - SLAM_REST) / 0.15, 0, 1) : 0;
    st.idleW = damp(st.idleW, restness, 10, dt);

    // spine / head (on top of applyBodyPose), heavy breathing in idle
    const br = Math.sin(st.t * 1.45);
    const idle = 1 - w;
    const sp = rig.spine.rotation;
    sp.x = lerp(sp.x, cp.sx, w) + 0.032 * br * idle;
    sp.y = lerp(sp.y, cp.sy, w);
    sp.z = lerp(sp.z, cp.sz, w) + 0.012 * Math.sin(st.t * 0.7) * idle;
    rig.spine.position.y += 0.014 * Math.sin(st.t * 1.45 + 0.5) * idle;
    const hr = rig.head.rotation;
    hr.x = lerp(hr.x, cp.hp - cp.sx * 0.6, w) - 0.025 * br * idle;
    hr.y = lerp(hr.y, cp.hy, w);

    // Phase 9: flank rams extend with the wind-ups (slam / sweep / roar)
    if (!st.rams) {
      const g = rig.spine.getObjectByName('purgeRams');
      st.rams = g ? (() => { const out: THREE.Object3D[] = []; g.traverse((o) => { if (o.name === 'ramRod') out.push(o); }); return out; })() : [];
    }
    st.ram = damp(st.ram, cp.ram * w, 9, dt);
    for (const r of st.rams) r.position.y = -RAM_TRAVEL * (1 - st.ram);

    // legs crouch / brace (legs_purge reads these), hammer haft extension, gun spin-up
    const legs = rig.sockets.legs.model?.object;
    if (legs?.userData.pdPurgeLegs) {
      legs.userData.pdCrouch = cp.crouch * w;
      legs.userData.pdStep = cp.step * w;
    }
    for (const slot of ['armL', 'armR'] as const) {
      const tool = rig.sockets[slot].model?.tool;
      if (!tool) continue;
      if (rig.sockets[slot].partId === 'purge_hammer' && tool.fx?.ext) tool.fx.ext.position.y = -PURGE_HAMMER_EXT;
      if (rig.sockets[slot].partId === 'purge_gun') tool.object.userData.pdSpin = cp.spin * w;
    }
  },

  arm(rig, slot, pose) {
    const st = STATES.get(rig);
    if (!st) return;
    const side = slot === 'armL' ? 1 : -1;
    const cp = st.pose;
    const w = st.w;
    const t = st.t;
    if (slot === st.hamSlot) {
      // target = clip pose blended over the idle hang; applied with max(clip, idle-at-rest) weight
      setKey(_tgt, H.rest, side);
      _tgt.shoulderPitch += 0.025 * Math.sin(t * 1.45 + 0.3);
      if (w > 0) {
        const cTgt: ArmPose = { ..._tgt };
        setKey(cTgt, cp.ham, side);
        if (cp.hamYaw !== null) cTgt.shoulderYaw = cp.hamYaw;
        if (cp.hamTwist !== null) cTgt.wristTwist = cp.hamTwist;
        blendPose(_tgt, cTgt, w);
      }
      blendPose(pose, _tgt, Math.max(w, st.idleW));
      return;
    }
    if (slot === st.gunSlot) {
      const sp = rig.spine.rotation;
      if (cp.gunW < 0 && w > 0) {
        // firing: keep the aim, recoil kick + jitter
        pose.shoulderPitch -= w * (0.05 * Math.abs(Math.sin(t * 31)) + 0.01 * Math.sin(t * 57));
        pose.elbow -= w * 0.03 * Math.abs(Math.sin(t * 31 + 0.5));
      }
      const gw = Math.max(0, cp.gunW) * w;
      if (gw > 0) {
        setKey(_tgt, cp.gun, side);
        blendPose(pose, _tgt, gw);
      }
      // aim share: counter the spine so the barrel stays on the aim (like applyBodyPose does)
      const aimW = 1 - gw;
      if (rig.drives[slot].style === 'shoot' || rig.drives[slot].style === 'beam') {
        pose.shoulderPitch -= sp.x * aimW;
        pose.shoulderYaw -= sp.y * aimW;
      }
    }
  },
};
