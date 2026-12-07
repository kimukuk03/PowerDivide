import * as THREE from 'three';
import type { ArmFrameSpec, ToolCtx, ToolModel } from '../contract';
import { mesh, stdMat } from '../../core/utils';

/**
 * Weapon tools mounted on the arm's wrist (Agent C owns this file).
 * CONTRACT STUB (main agent): simple placeholders with the right nodes so the game runs.
 *
 * Convention: tool origin = wrist joint; the tool extends along -Y (continuing the forearm), front +Z.
 * Required nodes: `tip` (strike point), `muzzle` (ranged), fx: laser `lens`, cannon `core`, shield `plate` (+ `field`).
 * Approximate reach from the SHOULDER at a straight arm (keep gameplay readable):
 *   fist tip ≈ -1.05, hammer head centre ≈ -1.05 (tip -1.25), rivet gun muzzle ≈ -1.5, cannon muzzle ≈ -1.25,
 *   laser muzzle ≈ -1.5. With frame upperLen + foreLen ≈ 0.9 the tool adds the rest.
 */
export interface ToolSpec {
  frame: ArmFrameSpec;
  build(ctx: ToolCtx): ToolModel;
}

const ARM: ArmFrameSpec = { upperLen: 0.46, foreLen: 0.44, forearm: 'full' };

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

function fist(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.24, 0.2, 0.24), stdMat(ctx.def.visual.accent), 0, -0.1, 0));
  return { object: g, tip: node(g, 0, -0.2, 0), glow: [] };
}

function stubWires(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const wire = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 0.6 });
  for (let i = 0; i < 3; i++) {
    const w = mesh(new THREE.BoxGeometry(0.03, 0.2, 0.03), wire, (i - 1) * 0.05, -0.1, 0);
    w.rotation.z = (i - 1) * 0.4;
    g.add(w);
  }
  return { object: g, tip: node(g, 0, -0.2, 0), glow: [wire] };
}

function hammer(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const metal = stdMat(ctx.def.visual.color, { metalness: 0.5 });
  const hazard = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 0.15 });
  g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 8), metal, 0, -0.08, 0));
  g.add(mesh(new THREE.BoxGeometry(0.8, 0.42, 0.46), metal, 0, -0.33, 0));
  g.add(mesh(new THREE.BoxGeometry(0.82, 0.1, 0.48), hazard, 0, -0.18, 0));
  return { object: g, tip: node(g, 0, -0.5, 0), glow: [hazard] };
}

function barrel(ctx: ToolCtx, len: number, r: number): ToolModel {
  const g = new THREE.Group();
  const body = stdMat(ctx.def.visual.color, { metalness: 0.6, roughness: 0.4 });
  const glow = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 0.8 });
  g.add(mesh(new THREE.BoxGeometry(0.24, 0.24, 0.26), body, 0, -0.1, 0));
  g.add(mesh(new THREE.CylinderGeometry(r * 0.8, r, len, 10), body, 0, -0.2 - len / 2, 0));
  g.add(mesh(new THREE.TorusGeometry(r + 0.01, 0.02, 6, 12), glow, 0, -0.25, 0).rotateX(Math.PI / 2));
  const muzzle = node(g, 0, -0.2 - len, 0);
  return { object: g, muzzle, tip: muzzle, glow: [glow] };
}

function laser(ctx: ToolCtx): ToolModel {
  const t = barrel(ctx, 0.4, 0.09);
  const lens = new THREE.Group();
  lens.position.copy(t.muzzle!.position);
  const halo = mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: ctx.def.visual.accent, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), 0, 0, 0, false);
  halo.name = 'halo';
  lens.add(halo);
  t.object.add(lens);
  t.fx = { lens };
  return t;
}

function cannon(ctx: ToolCtx): ToolModel {
  const t = barrel(ctx, 0.26, 0.16);
  const core = new THREE.Group();
  core.position.set(0, -0.12, 0);
  t.object.add(core);
  t.fx = { core };
  return t;
}

function shield(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const body = stdMat(ctx.def.visual.color, { metalness: 0.6, roughness: 0.45 });
  const edge = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 0.7 });
  const plate = new THREE.Group();
  plate.position.set(0, -0.15, 0.15);
  plate.add(mesh(new THREE.BoxGeometry(1.0, 1.1, 0.08), body, 0, 0, 0));
  plate.add(mesh(new THREE.BoxGeometry(1.04, 0.06, 0.1), edge, 0, 0.55, 0));
  const field = new THREE.Object3D();
  field.visible = false;
  plate.add(field);
  g.add(plate);
  return { object: g, tip: node(g, 0, -0.3, 0.2), glow: [edge], fx: { plate, field } };
}

export const TOOL_SPECS: Record<string, ToolSpec> = {
  stub: { frame: { upperLen: 0.2, foreLen: 0.05, forearm: 'stump' }, build: stubWires },
  basic_arm: { frame: ARM, build: fist },
  hammer_arm: { frame: { ...ARM, heavy: true }, build: hammer },
  gun_arm: { frame: { ...ARM, forearm: 'light' }, build: (c) => barrel(c, 0.4, 0.08) },
  laser_arm: { frame: { ...ARM, forearm: 'light' }, build: laser },
  blaster_arm: { frame: { ...ARM, heavy: true, forearm: 'none' }, build: cannon },
  shield_arm: { frame: ARM, build: shield },
};

/** Held item (scrap plate): origin = grip, mounted at the hand. */
export function buildHeldTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const metal = stdMat(ctx.def.visual.color, { metalness: 0.55, roughness: 0.8 });
  g.add(mesh(new THREE.BoxGeometry(0.95, 0.06, 0.85), metal, 0, 0, 0));
  const plate = node(g, 0, -0.1, 0);
  return { object: g, tip: node(g), glow: [], fx: { plate } };
}

/** Back (extra) part: origin = back socket, extends along -Z. */
export function buildBackTool(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const body = stdMat(ctx.def.visual.color, { metalness: 0.6 });
  const glow = stdMat(ctx.def.visual.accent, { emissive: ctx.def.visual.accent, emissiveIntensity: 1.2 });
  g.add(mesh(new THREE.BoxGeometry(0.6, 0.7, 0.2), body, 0, 0, -0.05));
  g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 12), body, 0, 0.25, -0.25));
  for (let i = 0; i < 3; i++) g.add(mesh(new THREE.TorusGeometry(0.22, 0.045, 8, 16), glow, 0, -0.05 + i * 0.28, -0.25).rotateX(Math.PI / 2));
  return { object: g, tip: node(g, 0, 0.8, -0.25), glow: [glow] };
}
