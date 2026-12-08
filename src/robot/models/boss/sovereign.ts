import * as THREE from 'three';
import type { BodyBuild, RobotLook } from '../../contract';
import { buildBody } from '../body';
import { TOOL_SPECS, type ToolSpec } from '../tools';
import { LEG_BUILDERS, type LegsBuilder } from '../../legModels';

/**
 * Phase 8 final boss "Sovereign" (Agent B owns this file). PLACEHOLDER from the main agent.
 * Rig scale (config/enemies.ts sovereign.scale) = 1.35. Build in normal rig units.
 * Parts: sovereign_arm (both arms, palm emitters + fingers), legs_sovereign (biped kind, long legs).
 * fx.coat = the ceremonial coat on the body; rig.bodyState.coat 1 = worn, 0 = shed (hidden).
 * Clips: contract.ts RigClip (shed, turn, stance, palm, sweepBeam, volley, charge, strike, hover, stagger).
 */
export function BODY(look: RobotLook): BodyBuild {
  const b = buildBody({ ...look, body: undefined, head: 'crest', torso: 'light', tier: 'upper' });
  const coat = new THREE.Group();
  coat.name = 'coat';
  const cape = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.2, 0.05), new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.7 }));
  cape.position.set(0, 0.3, -0.32);
  coat.add(cape);
  b.torso.add(coat);
  return {
    ...b,
    fx: { coat },
    animator: { body(rig) { coat.visible = (rig.bodyState.coat ?? 1) > 0.5; } },
  };
}

export const TOOLS: Record<string, ToolSpec> = {
  sovereign_arm: TOOL_SPECS.laser_arm,
};

export const LEGS: Record<string, LegsBuilder> = {
  legs_sovereign: (def, look) => LEG_BUILDERS.legs_biped(def, look),
};

export function buildDroppedCoat(_look: RobotLook): THREE.Object3D {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 1.3), new THREE.MeshStandardMaterial({ color: 0xe8e4dc, roughness: 0.7 }));
  m.position.y = 0.03;
  const g = new THREE.Group();
  g.add(m);
  return g;
}
