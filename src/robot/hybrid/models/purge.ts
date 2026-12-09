import * as THREE from 'three';
import type { ArmFrameSpec, BodyBuild, RobotLook, ToolCtx } from '../../contract';
import { ART } from '../../../config/art';
import { registerHybrid } from '../index';
import { hasKit, instSeg, kitSeg, type SegOpts } from '../glb';
import type { Palette } from '../../models/bodyKit';
import {
  ANIMATOR, PURGE_HYBRID, PURGE_LAYOUT, RAM_A, RAM_B, RAM_TRAVEL, palOf, type PurgeLegGeo,
} from '../../models/boss/purge';

/**
 * Phase 10A hybrid mid boss "Purge Captain" (agent P): Blender-made exterior (blender/models/purge.py ->
 * src/assets/models/purge.glb) on the unchanged Phase 9 captain wiring (models/boss/purge.ts).
 *
 * Body (registerHybrid 'purge'): torso + head + live flank rams from the kit; PURGE_LAYOUT sockets,
 * ANIMATOR (clips slam / sweep / charge / fire / stagger / roar), 'purgeRams' / 'ramRod' nodes and the
 * core node are the procedural ones. Parts (hammer / gun arms, sledge, rotary gun, shoulder turret,
 * legs_purge) keep their procedural builders (nodes, tips, muzzles, live pistons, gait, update logic);
 * the PURGE_HYBRID hooks only swap the meshes / plates under those nodes. Plate ids / zones = Phase 9:
 *  torso  shoulder.L/R + shoulderLame.L/R (shoulder), chestOuter.L/R + collar (chestOuter), chest.L/R (chest),
 *         back.L/R (back), abdomen (pelvis);  head  head.helmet / head.jaw (headOuter)
 *  arms   upperArm / upperArmBand (upperArm), forearm (hammer only) / elbowCap (forearm), gunShroud (forearm)
 *  legs   pelvis.F / pelvis.B / tasset.L/R (pelvis), thighX / thighX.F, kneeX / shinX, footX
 * The hammer tip (-Z face centre, z -0.573 in the telescoping ext group) and the gun muzzle are the
 * procedural nodes, so gameplay hit paths / telegraphs are unchanged.
 * Every hook returns false when ART.hybrid.purge is off or the kit is not loaded (procedural fallback).
 */
const KIT = 'purge';
const on = () => ART.hybrid.purge && hasKit(KIT);
const sd = (s: number) => (s > 0 ? 'L' : 'R');
const vec = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);

function seg(parent: THREE.Object3D, pal: Palette, name: string, opts: SegOpts = {}): boolean {
  const r = instSeg(parent, pal, KIT, name, opts);
  return !!r && r.count > 0;
}

// ------------------------------------------------------------------ body
function body(look: RobotLook): BodyBuild | null {
  if (!on()) return null;
  const pal = palOf(look);
  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  torso.userData.pdPurge = true;
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x301408, emissive: 0x40e0ff, emissiveIntensity: 1.2, roughness: 0.35, metalness: 0.1 });
  if (!seg(torso, pal, 'torso', { core: coreMat, skip: (n) => n.startsWith('N_') })) return null;
  torso.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.name.startsWith('corecell')) o.userData.pdCore = true;
  });

  // live flank rams: same node structure as the procedural buildRams (the animator drives 'ramRod')
  const rams = new THREE.Group();
  rams.name = 'purgeRams';
  torso.add(rams);
  const up = new THREE.Vector3(0, 1, 0);
  for (const sx of [1, -1]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * RAM_A[0], RAM_A[1], RAM_A[2]);
    pivot.quaternion.setFromUnitVectors(up, new THREE.Vector3(sx * (RAM_B[0] - RAM_A[0]), RAM_B[1] - RAM_A[1], 0).normalize());
    rams.add(pivot);
    seg(pivot, pal, 'ramS');
    const rod = new THREE.Group();
    rod.name = 'ramRod';
    pivot.add(rod);
    seg(rod, pal, 'ramR');
    rod.position.y = -RAM_TRAVEL;
  }

  // head: modelled at the procedural head's unscaled size, x1.2 like the Phase 9 head
  const head = new THREE.Group();
  const hg = new THREE.Group();
  hg.scale.setScalar(1.2);
  head.add(hg);
  if (!seg(hg, pal, 'head')) return null;

  return {
    torso, head, coreMat, manipulator: null,
    layout: {
      hipHeight: PURGE_LAYOUT.hipHeight,
      head: vec(PURGE_LAYOUT.head), core: vec(PURGE_LAYOUT.core), armL: vec(PURGE_LAYOUT.armL), armR: vec(PURGE_LAYOUT.armR), back: vec(PURGE_LAYOUT.back),
    },
    animator: ANIMATOR,
  };
}

// ------------------------------------------------------------------ parts (PURGE_HYBRID geometry hooks)
/** Arm variants modelled in the kit: weapon model -> [segment key, upperLen, foreLen, forearm]. */
const ARMS: Record<string, [string, number, number, ArmFrameSpec['forearm']]> = {
  purge_hammer: ['ham', 0.52, 0.42, 'full'],
  purge_gun: ['gun', 0.5, 0.32, 'none'],
};

PURGE_HYBRID.arm = (g: THREE.Group, elbow: THREE.Group, spec: ArmFrameSpec, ctx: ToolCtx) => {
  const a = ARMS[ctx.def.visual.model];
  if (!on() || !a) return false;
  // only the modelled frame (the specs are fixed per weapon; anything else stays procedural)
  if (Math.abs(spec.upperLen - a[1]) > 1e-3 || Math.abs(spec.foreLen - a[2]) > 1e-3 || spec.forearm !== a[3]) return false;
  const pal = palOf(ctx.look);
  const s = sd(ctx.side);
  if (!seg(g, pal, `armU_${a[0]}_${s}`, { region: 'arm' })) return false;
  seg(elbow, pal, `armF_${a[0]}_${s}`, { region: 'arm' });
  return true;
};

PURGE_HYBRID.hammer = (g, ext, ctx, pal) => {
  if (!on()) return false;
  // glow list materials (accent / energy) are the palette's own instances
  const mats = { accent: pal.get('accent'), energy: pal.get('energy') };
  if (!seg(g, pal, 'hammer', { mats })) return false;
  // the kit's 'tip' anchor duplicates the procedural tip node: skip it
  seg(ext, pal, 'hammerHead', { mats, skip: (n) => n.startsWith('N_') });
  void ctx;
  return true;
};

PURGE_HYBRID.gun = (g, spinner, ctx, pal) => {
  if (!on()) return false;
  if (!seg(g, pal, 'gun_' + sd(ctx.side), { region: 'arm' })) return false;
  // heat material = the one returned in heatMats (rig heats it)
  seg(spinner, pal, 'gunBarrels', { mats: { heat: pal.get('heat') } });
  return true;
};

PURGE_HYBRID.back = (g, turret, barrel, ctx, pal) => {
  if (!on()) return false;
  void ctx;
  if (!seg(g, pal, 'back')) return false;
  seg(turret, pal, 'turret');
  seg(barrel, pal, 'turretBarrel', { mats: { heat: pal.get('heat') } });
  return true;
};

const LEG_SEGS = ['pelvis', 'thigh_L', 'thigh_R', 'shin_L', 'shin_R', 'foot_L', 'foot_R'];

PURGE_HYBRID.legs = (look: RobotLook): PurgeLegGeo | null => {
  // all-or-nothing: a partial kit must never leave a leg without geometry
  if (!on() || LEG_SEGS.some((n) => !kitSeg(KIT, n))) return null;
  const pal = palOf(look);
  return {
    pelvis: (p) => { seg(p, pal, 'pelvis'); },
    thigh: (hip, side) => { seg(hip, pal, 'thigh_' + sd(side)); },
    shin: (knee, side) => { seg(knee, pal, 'shin_' + sd(side)); },
    foot: (ankle, side) => { seg(ankle, pal, 'foot_' + sd(side)); },
  };
};

registerHybrid('purge', { body });
