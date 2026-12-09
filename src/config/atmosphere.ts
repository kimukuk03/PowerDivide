import type * as THREE from 'three';
import type { LevelDef } from './level';

/**
 * Phase 7: region atmosphere presets (sky / fog / light colours). Data only, so the future ending
 * (same slum, warm clear sky) can reuse it as another preset. Owned by the map / environment work.
 * Readability rule: enemies, bullets and armour plates must stay readable in every preset
 * (no heavy darkness, no blur). skyColor = what shows at the screen edges / beyond the fog;
 * fogNear / fogFar are camera distances (the 45 deg camera sits ~19 m from the player, so near
 * stays >= ~30 m and the fight around the player is never fogged).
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
  /**
   * Region 1 slum: dark overcast, low saturation, light dust haze, brown-grey rust, uneven light.
   * Phase 8 readability pass: more sky / ground bounce and camera-side fill so robot silhouettes,
   * dropped plates, tracers and red telegraphs read; still overcast and dusty (not daylight).
   */
  slum: {
    skyColor: 0x3e3934, fogColor: 0x544b40, fogNear: 34, fogFar: 92,
    hemiSkyColor: 0xd2ccbe, hemiGroundColor: 0x6a5a46, hemiIntensity: 2.1,
    sunColor: 0xeee2cc, sunIntensity: 2.15,
    fillColor: 0xbcbebc, fillIntensity: 1.3,
  },
  /** Region 2 industrial: a bit brighter, orange industrial light, the haze starts to clear. */
  industrial: {
    skyColor: 0x3a3029, fogColor: 0x4e3e30, fogNear: 33, fogFar: 85,
    hemiSkyColor: 0xd8c8b0, hemiGroundColor: 0x5a4430, hemiIntensity: 1.55,
    sunColor: 0xffd8ac, sunIntensity: 2.15,
    fillColor: 0xffb878, fillIntensity: 0.9,
  },
  /**
   * Region 3 upper city: clear blue sky, bright natural light, white / silver, cold and luxurious.
   * Phase 10A: clearer (deeper blue sky, the haze pushed out so the towers beyond the wall read,
   * slightly stronger sun + cooler ground bounce for crisper white architecture).
   */
  upper: {
    skyColor: 0x6eaee8, fogColor: 0xb2d2ee, fogNear: 50, fogFar: 150,
    hemiSkyColor: 0xdceaff, hemiGroundColor: 0x6c7684, hemiIntensity: 1.3,
    sunColor: 0xf6f9ff, sunIntensity: 2.4,
    fillColor: 0xc4d8f4, fillIntensity: 0.75,
  },
  /** Region 4 sanctum: pure white space, cold white light, warm furnace light; solemn but uneasy. */
  sanctum: {
    skyColor: 0xe4e8ee, fogColor: 0xd8dde4, fogNear: 38, fogFar: 105,
    hemiSkyColor: 0xeef2ff, hemiGroundColor: 0x8a7464, hemiIntensity: 1.2,
    sunColor: 0xe8f0ff, sunIntensity: 1.65,
    fillColor: 0xffc898, fillIntensity: 0.5,
  },
  /**
   * Phase 9 opening cutscene (first person in the slum, before the purge): the same slum, a touch
   * dimmer and flatter (heavy overcast, low grey sun), haze closer. Cutscene only: the camera is at
   * eye level there, so the fog starts nearer than the gameplay rule (robots in frame stay < 20 m).
   */
  opening: {
    skyColor: 0x3a3631, fogColor: 0x4c453c, fogNear: 22, fogFar: 78,
    hemiSkyColor: 0xc4c0b4, hemiGroundColor: 0x5e5040, hemiIntensity: 1.85,
    sunColor: 0xd8d2c4, sunIntensity: 1.55,
    fillColor: 0xb0b2b0, fillIntensity: 1.15,
  },
  /**
   * Phase 9 ending: the same slum under a clear blue sky and warm low sunlight. Warm and natural
   * (golden sun, warm ground bounce, the haze gone: fog far out and sky-blue), unlike the upper
   * city's cold, white artificial brightness and the opening's grey overcast.
   */
  ending: {
    skyColor: 0x8ec2ee, fogColor: 0xc4d8ea, fogNear: 60, fogFar: 170,
    hemiSkyColor: 0xfff0d6, hemiGroundColor: 0x8a6a44, hemiIntensity: 2.15,
    sunColor: 0xffd9a0, sunIntensity: 3.1,
    fillColor: 0xffcf9a, fillIntensity: 1.05,
  },
};

/** Campaign region id -> preset (unknown regions / the test map use `default`). */
export const REGION_ATMOSPHERE: Record<string, string> = {
  c_junk: 'slum',
  c_ind: 'industrial',
  c_upper: 'upper',
  c_plant: 'sanctum',
};

/** Half-width of the blend band across a region border (m): the mood changes over ~2x this. */
export const ATMOSPHERE_BLEND = 12;

const KEYS = Object.keys(ATMOSPHERE.default) as (keyof AtmospherePreset)[];
const _w: number[] = [];

/**
 * Writes the preset for `focus` into `out`: every region contributes by how deep the focus is inside
 * it (a smooth ramp of +-ATMOSPHERE_BLEND around its border), so crossing a gate blends the two moods.
 * Colours blend per channel (sRGB), numbers linearly. The test map (no regions) gets `default`.
 */
export function atmosphereFor(level: LevelDef | null, focus: THREE.Vector3, out: AtmospherePreset): AtmospherePreset {
  const rs = level?.regions;
  if (!rs?.length) return Object.assign(out, ATMOSPHERE.default);
  let sum = 0;
  rs.forEach((r, i) => {
    // signed depth inside the rect (positive inside), smallest over both axes
    const dx = r.rect.w / 2 - Math.abs(focus.x - r.rect.x), dz = r.rect.d / 2 - Math.abs(focus.z - r.rect.z);
    const depth = dx > 0 ? dz : Math.min(dx, dz); // regions span the map width: inside it only z matters
    const t = Math.min(1, Math.max(0, 0.5 + depth / (2 * ATMOSPHERE_BLEND)));
    _w[i] = t * t * (3 - 2 * t);
    sum += _w[i];
  });
  if (sum <= 1e-6) return Object.assign(out, ATMOSPHERE.default);
  for (const k of KEYS) {
    if (k.endsWith('Color')) {
      let r = 0, g = 0, b = 0;
      rs.forEach((reg, i) => {
        if (!_w[i]) return;
        const c = (ATMOSPHERE[REGION_ATMOSPHERE[reg.id] ?? 'default'] ?? ATMOSPHERE.default)[k];
        const w = _w[i] / sum;
        r += ((c >> 16) & 255) * w; g += ((c >> 8) & 255) * w; b += (c & 255) * w;
      });
      out[k] = (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
    } else {
      let v = 0;
      rs.forEach((reg, i) => {
        if (!_w[i]) return;
        v += (ATMOSPHERE[REGION_ATMOSPHERE[reg.id] ?? 'default'] ?? ATMOSPHERE.default)[k] * (_w[i] / sum);
      });
      out[k] = v;
    }
  }
  return out;
}
