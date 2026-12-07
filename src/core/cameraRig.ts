import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { clamp, damp } from './utils';
import { t } from '../i18n';

/**
 * Fixed-direction quarter-view camera. It never rotates around the player; it only follows,
 * leans slightly toward the aim point and zooms within limits.
 *
 * Phase 2: several framing presets can be compared in play (dev hotkey V). These angles are
 * comparison candidates, not values taken from any reference game. The default stays the
 * Phase 1 framing until the developer picks one.
 */
export interface CameraPreset {
  /** Stable id (saved setting). */
  readonly key: string;
  /** Translated display name. */
  readonly name: string;
  type: 'persp' | 'ortho';
  /** Downward angle in degrees. */
  pitchDeg: number;
  /** Perspective only. */
  fov: number;
  /** Default distance (m). Ortho uses it to size the view (visible height ≈ distance * orthoScale). */
  distance: number;
}

/** Display names come from the i18n table (`camera.<key>`), resolved when read. */
const preset = (key: string, p: Omit<CameraPreset, 'name' | 'key'>): CameraPreset => ({
  ...p,
  key,
  get name() { return t(`camera.${key}`); },
});

/**
 * Phase 6: lower / closer candidates (35°, 45°) added for judging joints and armour damage in play.
 * The default stays 52° until the developer compares them (not decided by the agent).
 */
export const CAMERA_PRESETS: CameraPreset[] = [
  preset('persp35', { type: 'persp', pitchDeg: 35, fov: 40, distance: 15 }),
  preset('persp45', { type: 'persp', pitchDeg: 45, fov: 40, distance: 17 }),
  preset('persp52', { type: 'persp', pitchDeg: 52, fov: 40, distance: 20 }),
  preset('persp60', { type: 'persp', pitchDeg: 60, fov: 36, distance: 22 }),
  preset('persp65', { type: 'persp', pitchDeg: 65, fov: 34, distance: 23 }),
  preset('persp70', { type: 'persp', pitchDeg: 70, fov: 32, distance: 24 }),
  preset('ortho60', { type: 'ortho', pitchDeg: 60, fov: 0, distance: 22 }),
];

const ORTHO_SCALE = 0.72;
const PRESET_KEY = 'powerdivide.cameraPreset';
/** Phase 6: saved by preset key. Phase 2-5 saved a numeric index into this older order. */
const PRESET_KEY_V2 = 'powerdivide.cameraPresetKey';
const LEGACY_ORDER = ['persp52', 'persp60', 'persp65', 'persp70', 'ortho60'];
const DEFAULT_PRESET = 'persp52';

export class CameraRig {
  private persp: THREE.PerspectiveCamera;
  private ortho: THREE.OrthographicCamera;
  private target = new THREE.Vector3();
  private distance = BALANCE.camera.distance;
  private targetDistance = BALANCE.camera.distance;
  private shake = 0;
  private pitch = 0;
  private aspect: number;
  presetIndex = CAMERA_PRESETS.findIndex((p) => p.key === DEFAULT_PRESET);

  constructor(aspect: number) {
    this.aspect = aspect;
    this.persp = new THREE.PerspectiveCamera(BALANCE.camera.fov, aspect, 0.5, 250);
    this.ortho = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.5, 250);
    let key = DEFAULT_PRESET;
    try {
      const v2 = localStorage.getItem(PRESET_KEY_V2);
      const old = localStorage.getItem(PRESET_KEY);
      if (v2) key = v2;
      else if (old !== null) key = LEGACY_ORDER[Number(old) || 0] ?? DEFAULT_PRESET;
    } catch { /* storage unavailable */ }
    const i = CAMERA_PRESETS.findIndex((p) => p.key === key);
    this.setPreset(i >= 0 ? i : this.presetIndex);
  }

  /** The active camera (perspective or orthographic). */
  get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.preset.type === 'ortho' ? this.ortho : this.persp;
  }

  get preset() { return CAMERA_PRESETS[this.presetIndex]; }

  setPreset(i: number) {
    this.presetIndex = ((i % CAMERA_PRESETS.length) + CAMERA_PRESETS.length) % CAMERA_PRESETS.length;
    const p = this.preset;
    this.pitch = THREE.MathUtils.degToRad(p.pitchDeg);
    this.persp.fov = p.fov || BALANCE.camera.fov;
    this.persp.updateProjectionMatrix();
    this.distance = this.targetDistance = p.distance;
    try { localStorage.setItem(PRESET_KEY_V2, p.key); } catch { /* ignore */ }
    this.updateOrthoFrustum();
    this.apply();
  }

  cyclePreset() {
    this.setPreset(this.presetIndex + 1);
    return this.preset.name;
  }

  snapTo(p: THREE.Vector3) {
    this.target.set(p.x, 1, p.z);
    this.distance = this.targetDistance = this.preset.distance;
    this.shake = 0;
    this.apply();
  }

  zoom(steps: number) {
    const c = BALANCE.camera;
    const base = this.preset.distance;
    // zoom range is relative to the preset's default distance
    this.targetDistance = clamp(this.targetDistance + steps * c.zoomStep, base + c.minDistance - c.distance, base + c.maxDistance - c.distance);
  }

  addShake(amount: number) {
    // Phase 2: shakes are scaled down and capped to keep combat readable.
    this.shake = Math.min(BALANCE.camera.maxShake, this.shake + amount * BALANCE.camera.shakeScale);
  }

  update(dt: number, focus: THREE.Vector3, aim: THREE.Vector3) {
    const c = BALANCE.camera;
    const look = new THREE.Vector3(aim.x - focus.x, 0, aim.z - focus.z);
    const len = look.length();
    if (len > 0) look.multiplyScalar(Math.min(len, 8) / 8 * c.aimLookAhead / len);
    this.target.x = damp(this.target.x, focus.x + look.x, c.followLerp, dt);
    this.target.z = damp(this.target.z, focus.z + look.z, c.followLerp, dt);
    this.target.y = 1;
    this.distance = damp(this.distance, this.targetDistance, 10, dt);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.updateOrthoFrustum();
    this.apply();
  }

  private updateOrthoFrustum() {
    const h = this.distance * ORTHO_SCALE;
    this.ortho.top = h / 2;
    this.ortho.bottom = -h / 2;
    this.ortho.left = (-h / 2) * this.aspect;
    this.ortho.right = (h / 2) * this.aspect;
    this.ortho.updateProjectionMatrix();
  }

  private apply() {
    const d = this.distance;
    const cam = this.camera;
    cam.position.set(this.target.x, this.target.y + Math.sin(this.pitch) * d, this.target.z + Math.cos(this.pitch) * d);
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.6;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this.target.x, this.target.y, this.target.z);
    cam.updateMatrixWorld();
  }

  resize(aspect: number) {
    this.aspect = aspect;
    this.persp.aspect = aspect;
    this.persp.updateProjectionMatrix();
    this.updateOrthoFrustum();
  }
}
