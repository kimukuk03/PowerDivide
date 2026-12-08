import type * as THREE from 'three';
import type { LevelDef } from './level';

/**
 * Phase 7: region atmosphere presets (sky / fog / light colours). Data only, so the future ending
 * (same slum, warm clear sky) can reuse it as another preset. Owned by the map / environment work.
 * Readability rule: enemies, bullets and armour plates must stay readable in every preset
 * (no heavy darkness, no blur).
 */
export interface AtmospherePreset {
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  fillColor: number;
  fillIntensity: number;
}

export const ATMOSPHERE: Record<string, AtmospherePreset> = {
  /** Phase 6 look (test map, title). */
  default: {
    skyColor: 0x15171a, fogColor: 0x15171a, fogNear: 35, fogFar: 70,
    hemiSkyColor: 0xc4d0dc, hemiGroundColor: 0x4a4030, hemiIntensity: 1.35,
    sunColor: 0xfff0d8, sunIntensity: 2.2,
    fillColor: 0xa8bcd8, fillIntensity: 0.85,
  },
};

/** Writes the preset for `focus` into `out` (stub: default everywhere; the map work blends regions). */
export function atmosphereFor(_level: LevelDef | null, _focus: THREE.Vector3, out: AtmospherePreset): AtmospherePreset {
  return Object.assign(out, ATMOSPHERE.default);
}
