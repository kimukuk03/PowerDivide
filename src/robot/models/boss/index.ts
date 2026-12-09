import { hybridBody } from '../../hybrid';
import type * as THREE from 'three';
import type { BodyBuild, RobotLook, ToolCtx, ToolModel } from '../../contract';
import type { ToolSpec } from '../tools';
import type { LegsBuilder } from '../../legModels';
import * as purge from './purge';
import * as sovereign from './sovereign';
import * as royal from './royal';

/**
 * Phase 8 special bodies and their parts (main agent owns this wiring file).
 * Each module exports fixed names; art agents only edit their own module:
 *   purge.ts      Agent A  (mid boss "Purge Captain")
 *   sovereign.ts  Agent B  (final boss)
 *   royal.ts      Agent B  (royal guard)
 * Module exports (keep the names and signatures):
 *   BODY: (look) => BodyBuild
 *   TOOLS: Record<visual.model, ToolSpec>          arm weapons (frame spec + wrist tool)
 *   BACK?: Record<visual.model, (ctx) => ToolModel> back attachments
 *   LEGS?: Record<visual.model, LegsBuilder>        legs models
 */
export function buildSpecialBody(look: RobotLook): BodyBuild | null {
  // Phase 10A: hybrid (GLB) boss exterior first, Phase 9 procedural boss as the fallback
  const hb = hybridBody(look);
  if (hb) return hb;
  switch (look.body) {
    case 'purge': return purge.BODY(look);
    case 'sovereign': return sovereign.BODY(look);
    case 'royal': return royal.BODY(look);
    default: return null;
  }
}

export const SPECIAL_TOOL_SPECS: Record<string, ToolSpec> = { ...purge.TOOLS, ...sovereign.TOOLS, ...royal.TOOLS };
export const SPECIAL_BACK: Record<string, (ctx: ToolCtx) => ToolModel> = { ...purge.BACK };
export const SPECIAL_LEGS: Record<string, LegsBuilder> = { ...purge.LEGS, ...sovereign.LEGS };

/** Sovereign: the shed ceremonial coat lying on the floor (world prop spawned by gameplay after the shed clip). */
export function buildDroppedCoat(look: RobotLook): THREE.Object3D {
  return sovereign.buildDroppedCoat(look);
}
