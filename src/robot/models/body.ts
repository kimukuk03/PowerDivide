import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../layout';
import { tagArmor, type RobotLook } from '../contract';
import { mesh, stdMat } from '../../core/utils';

/**
 * Torso + head models (Agent B owns this file).
 * CONTRACT STUB (main agent): the Phase 1 primitive torso/head split into frame + armour.
 *
 * Contract:
 * - torso origin = waist (the rig's `spine` node); sockets (SOCKET_LAYOUT) are joint CENTRES:
 *   shoulders (±0.62, 0.74, 0), head/neck (0, 0.98, 0), core (0, 0.42, 0.30), back (0, 0.45, -0.30).
 *   Armour may extend beyond them; the bare frame must still visibly connect every socket.
 * - head origin = neck joint (placed by the rig at SOCKET_LAYOUT.head). Face +Z.
 * - coreMat: the chest core glow material (rig drives its colour from battery).
 * - manipulator: small maintenance arm folded on the back (A animates it while grafting). Root is
 *   positioned in torso space; joints rotate about X; tip = welding point.
 */
export interface Manipulator {
  root: THREE.Object3D;
  joints: THREE.Object3D[];
  tip: THREE.Object3D;
}

export interface BodyModel {
  torso: THREE.Group;
  head: THREE.Group;
  coreMat: THREE.MeshStandardMaterial;
  manipulator: Manipulator | null;
}

export function buildBody(look: RobotLook): BodyModel {
  const L = SOCKET_LAYOUT;
  const body = stdMat(look.bodyColor);
  const dark = stdMat(0x2a2c31);
  const eye = stdMat(look.eyeColor, { emissive: look.eyeColor, emissiveIntensity: 1 });
  const coreMat = stdMat(0x103040, { emissive: 0x40e0ff, emissiveIntensity: 1 });

  const torso = new THREE.Group();
  // inner frame: spine + thin chest frame
  torso.add(mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), dark, 0, 0.45, 0));
  torso.add(mesh(new THREE.BoxGeometry(1.1, 0.12, 0.16), dark, 0, L.armL.y, 0));
  const core = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 14), coreMat, 0, 0, 0);
  core.rotation.x = Math.PI / 2;
  core.position.copy(L.core);
  torso.add(core);
  // armour
  const chest = new THREE.Group();
  chest.add(mesh(new THREE.BoxGeometry(0.95, 0.82, 0.2), body, 0, 0.45, 0.2));
  torso.add(tagArmor(chest, { id: 'chest', region: 'torso', zone: 'chest' }));
  const back = new THREE.Group();
  back.add(mesh(new THREE.BoxGeometry(0.95, 0.82, 0.18), body, 0, 0.45, -0.2));
  torso.add(tagArmor(back, { id: 'back', region: 'back', zone: 'back' }));
  for (const s of [L.armL, L.armR]) {
    const pad = new THREE.Group();
    pad.add(mesh(new THREE.BoxGeometry(0.3, 0.16, 0.42), dark, s.x * 0.92, s.y + 0.2, 0));
    torso.add(tagArmor(pad, { id: s.x > 0 ? 'shoulder.L' : 'shoulder.R', region: 'torso', zone: 'shoulder' }));
  }

  const head = new THREE.Group();
  head.add(mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), dark, 0, 0.15, 0));
  head.add(mesh(new THREE.BoxGeometry(0.36, 0.08, 0.05), eye, 0, 0.2, 0.2));
  const helmet = new THREE.Group();
  helmet.add(mesh(new THREE.BoxGeometry(0.46, 0.2, 0.42), body, 0, 0.28, 0));
  head.add(tagArmor(helmet, { id: 'helmet', region: 'head', zone: 'headOuter' }));

  return { torso, head, coreMat, manipulator: null };
}
