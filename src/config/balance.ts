// Global tuning values. Every gameplay number that is not part- or enemy-specific lives here.

export const BALANCE = {
  battery: {
    max: 100,
    start: 65,
    /** Frame (torso/head/legs/core) upkeep per second, before any parts. */
    baseUpkeep: 0.4,
    /** Extra drain per second while walking. */
    moveDrain: 0.25,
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
    moveSpeed: 6.0,
    accel: 45,
    dashSpeed: 19,
    dashTime: 0.17,
    dashCooldown: 0.9,
    dashCost: 2.0,
    /** Invulnerability during the dash. */
    dashIFrames: 0.17,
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
  },
  /** Aim plane height (m) - mouse rays are intersected with this plane. */
  aimHeight: 1.3,
  /** Fixed simulation step. */
  fixedStep: 1 / 60,
};
