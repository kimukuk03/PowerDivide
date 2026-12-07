import * as THREE from 'three';

/**
 * Socket layout in `upper` / `spine` space (origin = waist). Joint CENTRES, unchanged since Phase 1
 * so GLB parts and gameplay reach stay valid. Re-exported by rig.ts.
 */
export const SOCKET_LAYOUT = {
  hipHeight: 0.95,
  head: new THREE.Vector3(0, 0.98, 0),
  core: new THREE.Vector3(0, 0.42, 0.3),
  armL: new THREE.Vector3(0.62, 0.74, 0),
  armR: new THREE.Vector3(-0.62, 0.74, 0),
  back: new THREE.Vector3(0, 0.45, -0.3),
};
