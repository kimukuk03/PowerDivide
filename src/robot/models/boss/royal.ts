import type { BodyBuild, RobotLook } from '../../contract';
import { buildBody } from '../body';
import { TOOL_SPECS, type ToolSpec } from '../tools';

/**
 * Phase 8 royal guard (Agent B owns this file). PLACEHOLDER from the main agent.
 * Rig scale (config/enemies.ts royal_guard.scale) = 1.12. Normal socket layout expected (it wears
 * normal-socket parts; its own arm parts drop through the existing salvage).
 * Parts: guard_lance (charged beam emitter), guard_bolt (energy bolt caster), guard_aegis (energy shield).
 * Clips: contract.ts RigClip (lance, bolt, dash, stagger).
 */
export function BODY(look: RobotLook): BodyBuild {
  return buildBody({ ...look, body: undefined, head: 'sentinel', torso: 'light', tier: 'upper' });
}

export const TOOLS: Record<string, ToolSpec> = {
  guard_lance: TOOL_SPECS.laser_arm,
  guard_bolt: TOOL_SPECS.gun_arm,
  guard_aegis: TOOL_SPECS.shield_arm,
};
