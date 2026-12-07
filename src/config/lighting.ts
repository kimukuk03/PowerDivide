/**
 * Phase 6: scene lighting presets. The game uses `phase6`; the art review page can compare it with
 * `legacy` (Phase 1-5). Robot readability at quarter-view scale was the Work review complaint:
 * joints and armour detail were lost in the dark.
 */
export interface LightingPreset {
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  sunColor: number;
  sunIntensity: number;
  /** Camera-side fill (no shadows): lights the faces the quarter-view camera sees. 0 = off. */
  fillColor: number;
  fillIntensity: number;
  /** Fill direction (from the target toward the light), roughly the camera side. */
  fillDir: [number, number, number];
}

export const LIGHTING: Record<'legacy' | 'phase6', LightingPreset> = {
  legacy: {
    hemiSky: 0xb8c4d0, hemiGround: 0x3a3020, hemiIntensity: 1.1,
    sunColor: 0xfff0d8, sunIntensity: 2.0,
    fillColor: 0xffffff, fillIntensity: 0, fillDir: [0, 1, 1],
  },
  phase6: {
    hemiSky: 0xc4d0dc, hemiGround: 0x4a4030, hemiIntensity: 1.35,
    sunColor: 0xfff0d8, sunIntensity: 2.2,
    fillColor: 0xa8bcd8, fillIntensity: 0.85, fillDir: [-0.35, 0.8, 1],
  },
};
