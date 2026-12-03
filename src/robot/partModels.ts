import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import { mesh, stdMat } from '../core/utils';
import { LEG_BUILDERS } from './legModels';

/**
 * Primitive placeholder models for parts.
 * Convention: origin = attachment joint. Arms extend along -Y (pivot rotation animates them).
 * `muzzle` marks where projectiles spawn; `tip` marks the striking end (for spark placement).
 * When Meshy GLBs arrive, replace the builder for a model id while keeping the same convention.
 */
export interface PartModel {
  object: THREE.Group;
  muzzle?: THREE.Object3D;
  tip: THREE.Object3D;
  /** Emissive accent materials (glow parts). */
  glow: THREE.MeshStandardMaterial[];
  /** Legs only: height of the hip / upper-body attachment above the ground. */
  hipHeight?: number;
  /** Per-frame procedural animation. Legs return an optional vertical body bob (m). */
  animate?: (a: LegsAnim) => number | void;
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
}

type Builder = (def: PartDef) => PartModel;

const BUILDERS: Record<string, Builder> = {
  stub(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color);
    const wire = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.6 });
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.28, 10), metal, 0, -0.14, 0));
    for (let i = 0; i < 3; i++) {
      const w = mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), wire, (i - 1) * 0.06, -0.36, (i % 2) * 0.05);
      w.rotation.z = (i - 1) * 0.4;
      g.add(w);
    }
    const tip = new THREE.Object3D();
    tip.position.set(0, -0.4, 0);
    g.add(tip);
    return { object: g, tip, glow: [wire] };
  },

  basic_arm(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color);
    const dark = stdMat(def.visual.accent);
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.45, 10), metal, 0, -0.25, 0));
    g.add(mesh(new THREE.SphereGeometry(0.12, 10, 8), dark, 0, -0.5, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.42, 0.2), metal, 0, -0.72, 0));
    g.add(mesh(new THREE.BoxGeometry(0.27, 0.22, 0.27), dark, 0, -1.0, 0));
    const tip = new THREE.Object3D();
    tip.position.set(0, -1.05, 0);
    g.add(tip);
    return { object: g, tip, glow: [] };
  },

  hammer_arm(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color, { metalness: 0.5 });
    const hazard = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.15 });
    const dark = stdMat(0x2c2e33);
    g.add(mesh(new THREE.SphereGeometry(0.24, 12, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), metal, 0, -0.3, 0));
    // twin pistons
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), hazard, 0.13, -0.75, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), hazard, -0.13, -0.75, 0));
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.5, 0.26), dark, 0, -0.75, 0));
    // huge hammer head across the arm
    g.add(mesh(new THREE.BoxGeometry(0.9, 0.48, 0.52), metal, 0, -1.2, 0));
    g.add(mesh(new THREE.BoxGeometry(0.92, 0.12, 0.54), hazard, 0, -1.08, 0));
    g.add(mesh(new THREE.BoxGeometry(0.92, 0.12, 0.54), hazard, 0, -1.32, 0));
    const tip = new THREE.Object3D();
    tip.position.set(0, -1.4, 0);
    g.add(tip);
    return { object: g, tip, glow: [hazard] };
  },

  gun_arm(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.6, roughness: 0.4 });
    const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.8 });
    const dark = stdMat(0x23262b);
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.35, 10), body, 0, -0.2, 0));
    // receiver + drum magazine
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.4, 0.3), body, 0, -0.55, 0));
    const drum = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12), dark, 0.2, -0.55, 0);
    drum.rotation.z = Math.PI / 2;
    g.add(drum);
    // long barrel
    g.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.75, 10), dark, 0, -1.1, 0));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12), glow, 0, -0.95, 0).rotateX(Math.PI / 2));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12), glow, 0, -1.25, 0).rotateX(Math.PI / 2));
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -1.5, 0);
    g.add(muzzle);
    return { object: g, muzzle, tip: muzzle, glow: [glow] };
  },

  overclock_coil(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.6 });
    const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 1.2 });
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.7, 0.2), body, 0, 0, -0.05));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 12), body, 0, 0.25, -0.25));
    for (let i = 0; i < 3; i++) {
      const ring = mesh(new THREE.TorusGeometry(0.22, 0.045, 8, 16), glow, 0, -0.05 + i * 0.28, -0.25);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
    // vents
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 8), body, 0.3, 0.45, -0.1));
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 8), body, -0.3, 0.45, -0.1));
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.8, -0.25);
    g.add(tip);
    return { object: g, tip, glow: [glow] };
  },
};

/** Generic placeholder for arm parts whose model hasn't been built yet. */
function placeholderArm(def: PartDef): PartModel {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.25, 1.1, 0.25), stdMat(def.visual.color), 0, -0.55, 0));
  const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 1 });
  g.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), glow, 0, -1.1, 0));
  const tip = new THREE.Object3D();
  tip.position.set(0, -1.2, 0);
  g.add(tip);
  return { object: g, muzzle: tip, tip, glow: [glow] };
}

/** bodyColor: the owning robot's frame colour (used by legs so they match the torso). */
export function buildPartModel(def: PartDef, bodyColor = 0x888888): PartModel {
  const model = def.slotType === 'legs'
    ? (LEG_BUILDERS[def.visual.model] ?? LEG_BUILDERS.legs_biped)(def, bodyColor)
    : (BUILDERS[def.visual.model] ?? placeholderArm)(def);
  const s = def.visual.scale ?? 1;
  model.object.scale.setScalar(s);
  return model;
}
