import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import { mesh, stdMat } from '../core/utils';
import type { LegsAnim, PartModel } from './partModels';

/**
 * Leg / chassis models.
 * Convention: origin = ground centre under the robot, forward = +Z, robot's left = +X.
 * Each model reports `hipHeight` (where the upper body sits) and animates itself via `animate`.
 * `bodyColor` is the robot's frame colour so legs match the owner's paint.
 */
export type LegsBuilder = (def: PartDef, bodyColor: number) => PartModel;

function biped(_def: PartDef, bodyColor: number): PartModel {
  const g = new THREE.Group();
  const body = stdMat(bodyColor);
  const dark = stdMat(0x2a2c31);
  const h = 0.95;
  g.add(mesh(new THREE.BoxGeometry(0.62, 0.25, 0.38), dark, 0, h, 0));
  const legs: THREE.Group[] = [];
  for (const x of [0.2, -0.2]) {
    const leg = new THREE.Group();
    leg.position.set(x, h - 0.05, 0);
    leg.add(mesh(new THREE.BoxGeometry(0.22, 0.48, 0.26), body, 0, -0.24, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.17, 0.42, 0.2), dark, 0, -0.66, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.26, 0.1, 0.38), body, 0, -0.86, 0.05));
    g.add(leg);
    legs.push(leg);
  }
  let phase = 0;
  const tip = new THREE.Object3D();
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim) {
      phase += a.dt * (4 + 7 * a.speed01) * (a.speed01 > 0.05 ? 1 : 0);
      const swing = Math.sin(phase) * 0.65 * a.speed01;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      return Math.abs(Math.sin(phase)) * 0.06 * a.speed01; // body bob
    },
  };
}

/** Placeholder chassis used until the dedicated model exists (simple block on the ground). */
function placeholder(def: PartDef, bodyColor: number): PartModel {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.9, 0.7, 1.0), stdMat(def.visual.color || bodyColor), 0, 0.35, 0));
  g.add(mesh(new THREE.BoxGeometry(0.92, 0.1, 1.02), stdMat(def.visual.accent), 0, 0.6, 0));
  const tip = new THREE.Object3D();
  g.add(tip);
  return { object: g, tip, glow: [], hipHeight: 0.8 };
}

export const LEG_BUILDERS: Record<string, LegsBuilder> = {
  legs_biped: biped,
  legs_tracked: placeholder,
  legs_thruster: placeholder,
  legs_wheeled: placeholder,
};
