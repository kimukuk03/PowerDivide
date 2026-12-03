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
  /** Phase 3: robot wrecks. */
  wreck: {
    /** Fraction of a dead NPC's remaining battery that stays salvageable in its wreck. */
    batteryRecovery: 0.5,
    /** Player interaction radius for wrecks (m). */
    interactRadius: 2.4,
    /**
     * Phase 4: 1 = every part a robot actually wore survives in its wreck (user request: hunting a
     * robot for its visible parts is core). < 1 = Phase 3 behaviour (per-enemy drop chances).
     * Real part-destruction (break a specific limb in combat) is a future design.
     */
    originalPartSurvival: 1,
    /** Scrap added to a wreck for each part destroyed in the fight. */
    destroyedPartScrap: 2,
    /** Soft cap: above this, old EMPTY off-screen wrecks are cleaned up. Wrecks with loot stay. */
    softCap: 30,
    /** Empty wrecks younger than this (s) are never cleaned up. */
    minCleanupAge: 60,
  },
  /**
   * Phase 4: noises NPCs can hear (packs / scavengers react). Hearing is distance-limited: a kill is
   * NOT broadcast map-wide. Each fight hit / death / explosion emits one (merged) noise.
   */
  noise: {
    radius: { combat: 22, death: 30, explosion: 28 },
    /** Noises are remembered this long (s). */
    memory: 12,
    /** Same-kind noises closer than this (m) within mergeTime (s) are merged into one. */
    mergeDist: 6,
    mergeTime: 1.5,
  },
  /** Phase 3: limited test-map ecosystem upkeep (not the final respawn design). */
  ecosystem: {
    /** Spawn a reinforcement when live NPCs < this fraction of the initial count. */
    reinforceBelow: 0.7,
    reinforceInterval: 45,
    /** Hard cap on reinforcements per run (no infinite respawn). */
    maxReinforcements: 10,
    /** Battery supply drop every N seconds at a random supply point, max `supplyMaxActive` lying around. */
    supplyInterval: 70,
    supplyMaxActive: 3,
    supplyAmount: 25,
  },
  /** Aim plane height (m) - mouse rays are intersected with this plane. */
  aimHeight: 1.3,
  /** Fixed simulation step. */
  fixedStep: 1 / 60,
};
