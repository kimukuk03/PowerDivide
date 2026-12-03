// Global tuning values. Every gameplay number that is not part- or enemy-specific lives here.

export const BALANCE = {
  battery: {
    max: 100,
    start: 65,
    /** Frame (torso/head/core) upkeep per second, before any parts (legs have their own upkeep). */
    baseUpkeep: 0.3,
    /** Below this fraction the HUD shows a low-power warning. */
    lowWarning: 0.25,
  },
  durability: {
    max: 100,
    start: 100,
  },
  steel: {
    start: 0,
    repairCost: 5,
    repairAmount: 20,
    repairCooldown: 0.6,
  },
  player: {
    radius: 0.55,
    // Movement / dash stats now live on the legs parts (config/parts.ts).
    /** Short invulnerability after taking a hit (prevents multi-hit stacking). */
    hurtIFrames: 0.2,
    interactRadius: 2.2,
  },
  pickups: {
    magnetRadius: 3.2,
    absorbRadius: 0.9,
    magnetSpeed: 12,
  },
  camera: {
    fov: 40,
    /** Downward angle in degrees (45-55 recommended). */
    pitchDeg: 52,
    distance: 20,
    minDistance: 13,
    maxDistance: 28,
    zoomStep: 1.6,
    followLerp: 7,
    /** How far (m) the camera leans toward the mouse aim point. */
    aimLookAhead: 2.5,
    /** Multiplier on every camera shake request (Phase 2: calmer camera). */
    shakeScale: 0.6,
    /** Shake intensity cap (0..1). */
    maxShake: 0.5,
  },
  /** Aim plane height (m) - mouse rays are intersected with this plane. */
  aimHeight: 1.3,
  /** Fixed simulation step. */
  fixedStep: 1 / 60,
};
