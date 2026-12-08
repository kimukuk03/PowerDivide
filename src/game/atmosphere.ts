import * as THREE from 'three';
import type { LevelDef } from '../config/level';
import { ATMOSPHERE, atmosphereFor, type AtmospherePreset } from '../config/atmosphere';

/**
 * Phase 7: region lighting / sky / fog (data: config/atmosphere.ts). The game owns the lights and
 * calls `update` every rendered frame with the camera focus; this blends the presets of the regions
 * around the focus so walking through a gate changes the mood smoothly (no pops).
 * Owned by the map / environment work. Contract (main): constructor, reset(level), update(dt, focus),
 * `preset` (current blended values, read-only for tests / review).
 */
export class Atmosphere {
  readonly preset: AtmospherePreset = { ...ATMOSPHERE.default };
  private target: AtmospherePreset = { ...ATMOSPHERE.default };
  private level: LevelDef | null = null;
  private bg = new THREE.Color();
  private snap = true;

  constructor(
    private scene: THREE.Scene,
    private hemi: THREE.HemisphereLight,
    private sun: THREE.DirectionalLight,
    private fill: THREE.DirectionalLight,
  ) {}

  /** New run / level: next update snaps instead of blending. */
  reset(level: LevelDef) {
    this.level = level;
    this.snap = true;
  }

  /**
   * Phase 7: force one preset (e.g. 'ending' for the future ending scene, or a review shot) instead of
   * the region blend; null = blend by position. Changes blend smoothly like walking through a gate.
   */
  override: string | null = null;

  update(dt: number, focus: THREE.Vector3) {
    const forced = this.override ? ATMOSPHERE[this.override] : null;
    if (forced) Object.assign(this.target, forced);
    else atmosphereFor(this.level, focus, this.target);
    const k = this.snap ? 1 : 1 - Math.exp(-2.5 * Math.max(0, dt));
    this.snap = false;
    const p = this.preset as unknown as Record<string, number>, t = this.target as unknown as Record<string, number>;
    for (const key of Object.keys(t)) {
      if (key.endsWith('Color')) p[key] = lerpHex(p[key], t[key], k);
      else p[key] = p[key] + (t[key] - p[key]) * k;
    }
    const P = this.preset;
    this.bg.setHex(P.skyColor);
    if (this.scene.background instanceof THREE.Color) this.scene.background.copy(this.bg);
    else this.scene.background = this.bg.clone();
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) { fog.color.setHex(P.fogColor); fog.near = P.fogNear; fog.far = P.fogFar; }
    this.hemi.color.setHex(P.hemiSkyColor);
    this.hemi.groundColor.setHex(P.hemiGroundColor);
    this.hemi.intensity = P.hemiIntensity;
    this.sun.color.setHex(P.sunColor);
    this.sun.intensity = P.sunIntensity;
    this.fill.color.setHex(P.fillColor);
    this.fill.intensity = P.fillIntensity;
  }
}

const _a = new THREE.Color(), _b = new THREE.Color();
function lerpHex(a: number, b: number, k: number): number {
  if (a === b) return a;
  return _a.setHex(a).lerp(_b.setHex(b), k).getHex();
}
