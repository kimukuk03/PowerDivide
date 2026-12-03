import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { clamp, damp } from './utils';

/**
 * Fixed-direction quarter-view camera. It never rotates around the player; it only follows,
 * leans slightly toward the aim point and zooms within limits.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private target = new THREE.Vector3();
  private distance = BALANCE.camera.distance;
  private targetDistance = BALANCE.camera.distance;
  private shake = 0;
  private readonly pitch = THREE.MathUtils.degToRad(BALANCE.camera.pitchDeg);

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(BALANCE.camera.fov, aspect, 0.5, 200);
  }

  snapTo(p: THREE.Vector3) {
    this.target.copy(p);
    this.distance = this.targetDistance = BALANCE.camera.distance;
    this.shake = 0;
    this.apply(0);
  }

  zoom(steps: number) {
    const c = BALANCE.camera;
    this.targetDistance = clamp(this.targetDistance + steps * c.zoomStep, c.minDistance, c.maxDistance);
  }

  addShake(amount: number) {
    this.shake = Math.min(1, this.shake + amount);
  }

  update(dt: number, focus: THREE.Vector3, aim: THREE.Vector3) {
    const c = BALANCE.camera;
    const look = new THREE.Vector3(aim.x - focus.x, 0, aim.z - focus.z);
    const len = look.length();
    if (len > 0) look.multiplyScalar(Math.min(len, 8) / 8 * c.aimLookAhead / len);
    const desired = new THREE.Vector3(focus.x + look.x, 0, focus.z + look.z);
    this.target.x = damp(this.target.x, desired.x, c.followLerp, dt);
    this.target.z = damp(this.target.z, desired.z, c.followLerp, dt);
    this.target.y = 1;
    this.distance = damp(this.distance, this.targetDistance, 10, dt);
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.apply(dt);
  }

  private apply(_dt: number) {
    const d = this.distance;
    this.camera.position.set(
      this.target.x,
      this.target.y + Math.sin(this.pitch) * d,
      this.target.z + Math.cos(this.pitch) * d,
    );
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.6;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.camera.lookAt(this.target.x, this.target.y, this.target.z);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
