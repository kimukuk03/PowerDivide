import * as THREE from 'three';
import type { BodyAnimator, BodyBuild, RobotLook, ToolCtx, ToolModel } from '../../contract';
import { buildBody } from '../body';
import { TOOL_SPECS, type ToolSpec } from '../tools';
import { buildBackAttachment } from '../backParts';
import { LEG_BUILDERS, type LegsBuilder } from '../../legModels';

/**
 * Phase 8 mid boss "Purge Captain" (Agent A owns this file). PLACEHOLDER from the main agent:
 * reuses the normal heavy body so gameplay can be wired before the real model lands.
 * Rig scale (config/enemies.ts purge_captain.scale) = 2.0. Build in normal rig units.
 * Parts: purge_hammer (armR, giant hammer), purge_gun (armL, heavy gun), back_purge (shoulder
 * auto-weapon), legs_purge (biped kind). Clips: contract.ts RigClip (slam, sweep, charge, fire, stagger, roar).
 */
export function BODY(look: RobotLook): BodyBuild {
  const b = buildBody({ ...look, body: undefined, head: 'heavy', torso: 'heavy', tier: 'mid' });
  return {
    ...b,
    layout: { armL: new THREE.Vector3(0.74, 0.8, 0), armR: new THREE.Vector3(-0.74, 0.8, 0) },
    animator: ANIMATOR,
  };
}

const ANIMATOR: BodyAnimator = {
  arm(rig, slot, pose) {
    const c = rig.clip;
    if (!c || slot !== 'armR') return;
    if (c.name === 'slam') {
      const up = c.phase === 'wind' ? c.k : c.phase === 'hold' ? 1 : c.phase === 'strike' ? 1 - c.k : 0;
      pose.shoulderPitch = -0.3 - 2.6 * up; pose.elbow = -0.4 * up;
    } else if (c.name === 'sweep') {
      const d = c.dir ?? 1;
      const a = c.phase === 'wind' ? -c.k : c.phase === 'hold' ? -1 : c.phase === 'strike' ? -1 + 2 * c.k : 1 - c.k;
      pose.shoulderPitch = -1.45; pose.shoulderYaw = 1.2 * a * d; pose.elbow = -0.2;
    }
  },
};

export const TOOLS: Record<string, ToolSpec> = {
  purge_hammer: TOOL_SPECS.hammer_arm,
  purge_gun: TOOL_SPECS.mg_arm,
};

export const BACK: Record<string, (ctx: ToolCtx) => ToolModel> = {
  back_purge: (ctx) => buildBackAttachment({ ...ctx, def: { ...ctx.def, visual: { ...ctx.def.visual, model: 'back_autogun' } } })!,
};

export const LEGS: Record<string, LegsBuilder> = {
  legs_purge: (def, look) => LEG_BUILDERS.legs_biped(def, look),
};
