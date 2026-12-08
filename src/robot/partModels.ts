import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import { DEFAULT_LOOK, type ArmJoints, type RigAction, type RobotLook, type ToolModel } from './contract';
import { buildArmFrame } from './models/armFrame';
import { TOOL_SPECS, buildBackTool, buildHeldTool } from './models/tools';
import { LEG_BUILDERS } from './legModels';
import { buildBackAttachment } from './models/backParts';
import { buildCoreModel } from './models/cores';
import { SPECIAL_BACK, SPECIAL_LEGS, SPECIAL_TOOL_SPECS } from './models/boss';

/**
 * Phase 6 part models = composition (main agent owns this file).
 *
 *  arm part   = B's arm frame (shoulder > upper arm > elbow > forearm > wrist, frame + armour)
 *               + C's tool on the wrist (fist / hammer / gun / cannon / laser / shield ...)
 *  held item  = C's held tool only (scrap plate), mounted at the hand by rig.setHeld
 *  back part  = Phase 6.1 back attachment (models/backParts.ts; legacy overclock coil = C's back tool)
 *  core       = Phase 6.1 power core (models/cores.ts), mounted at the chest core socket
 *  legs       = A's legs model (geometry + animation, armour tagged for B's damage system)
 *
 * Conventions (unchanged since Phase 1, see contract.ts): origin = attachment joint, arms hang
 * along -Y, forward +Z. `muzzle` = projectile spawn, `tip` = striking end.
 * GLB swap later: replace a frame / tool / legs builder, keep node names (elbow, wrist, muzzle, tip, fx.*).
 */
export interface PartModel {
  object: THREE.Group;
  muzzle?: THREE.Object3D;
  tip: THREE.Object3D;
  /** Emissive accent materials (glow parts). */
  glow: THREE.MeshStandardMaterial[];
  /** Legs only: height of the hip / upper-body attachment above the ground. */
  hipHeight?: number;
  /** Per-frame procedural animation (legs). Returns a vertical bob (m) or a LegsOut. */
  animate?: (a: LegsAnim) => number | LegsOut | void;
  /** Named effect nodes weapon behaviours may animate: laser `lens`, cannon `core`, shield `field` / `plate`. */
  fx?: Record<string, THREE.Object3D>;
  /** Phase 6: arm joints (arm parts only). */
  arm?: ArmJoints;
  /** Phase 6: the weapon tool on the wrist (arms) or the held / back tool itself. */
  tool?: ToolModel;
}

/** Animation inputs for legs/chassis models (filled by the rig every frame). */
export interface LegsAnim {
  dt: number;
  /** Horizontal speed (m/s). */
  speed: number;
  /** speed / chassis max speed, 0..1+ */
  speed01: number;
  /** Signed heading change rate (rad/s), useful for track/wheel differential effects. */
  turnRate: number;
  /** Height above ground while airborne (thruster boost), else 0. */
  airborne: number;
  /** True while the chassis special ability (dash/ram/boost/nitro) is active. */
  abilityActive: boolean;
  /** Phase 6: actual velocity in the legs' local frame (m/s): z = forward, x = robot's left. */
  localVel: { x: number; z: number };
  /** Phase 6: 0..1 generic crouch request (NPC salvage / dormant / legacy). */
  crouch: number;
  /** Phase 6: current interaction (salvage kneel, graft, repair ...). */
  action: RigAction;
  /** Phase 6: rig clock (s). */
  time: number;
}

/** Optional richer legs output: body bob plus chassis-driven upper-body tilt (radians). */
export interface LegsOut {
  bob: number;
  /** Forward pitch of the upper body (positive = lean forward). */
  pitch?: number;
  /** Roll of the upper body (positive = lean toward robot's left). */
  roll?: number;
}

/** Robot-side context for building a part. */
export interface BuildCtx {
  look: RobotLook;
  /** +1 left arm (armL), -1 right arm (armR); 1 for non-arm slots. */
  side: 1 | -1;
}

/** bodyColor kept for old call sites; prefer passing a BuildCtx. */
export function buildPartModel(def: PartDef, ctxOrColor?: BuildCtx | number): PartModel {
  const ctx: BuildCtx = typeof ctxOrColor === 'object'
    ? ctxOrColor
    : { look: { ...DEFAULT_LOOK, bodyColor: ctxOrColor ?? DEFAULT_LOOK.bodyColor }, side: 1 };
  let model: PartModel;
  if (def.slotType === 'legs') {
    model = (SPECIAL_LEGS[def.visual.model] ?? LEG_BUILDERS[def.visual.model] ?? LEG_BUILDERS.legs_biped)(def, ctx.look);
  } else if (def.held) {
    const tool = buildHeldTool({ def, side: ctx.side, look: ctx.look });
    model = { object: tool.object, tip: tool.tip, muzzle: tool.muzzle, glow: tool.glow, fx: tool.fx, tool };
  } else if (def.slotType === 'extra') {
    const sb = SPECIAL_BACK[def.visual.model];
    const tool = sb ? sb({ def, side: 1, look: ctx.look }) : buildBackAttachment({ def, side: 1, look: ctx.look }) ?? buildBackTool({ def, side: 1, look: ctx.look });
    model = { object: tool.object, tip: tool.tip, muzzle: tool.muzzle, glow: tool.glow, fx: tool.fx, tool };
  } else if (def.slotType === 'core') {
    const tool = buildCoreModel({ def, side: 1, look: ctx.look })!;
    model = { object: tool.object, tip: tool.tip, glow: tool.glow, fx: tool.fx, tool };
  } else {
    const spec = SPECIAL_TOOL_SPECS[def.visual.model] ?? TOOL_SPECS[def.visual.model] ?? TOOL_SPECS.basic_arm;
    const tctx = { def, side: ctx.side, look: ctx.look };
    const frame = buildArmFrame(spec.frame, tctx);
    const tool = spec.build(tctx);
    frame.joints.wrist.add(tool.object);
    model = {
      object: frame.object, arm: frame.joints, tool,
      tip: tool.tip, muzzle: tool.muzzle, glow: [...frame.glow, ...tool.glow], fx: tool.fx,
    };
  }
  const s = def.visual.scale ?? 1;
  if (s !== 1) model.object.scale.setScalar(s);
  return model;
}
