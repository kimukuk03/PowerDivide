// Global tuning values. Every gameplay number that is not part- or enemy-specific lives here.

export const BALANCE = {
  /**
   * Phase 8 generic stagger (normal NPCs): heavy hits build poise damage (frame dmg + 30 % of the hit,
   * x kind multiplier); past `threshold` x max(1, mass / refMass) the robot loses its windup and stands
   * for `time` s; `cooldown` prevents stun-locks. Bullets barely count.
   */
  stagger: { threshold: 22, refMass: 30, time: 0.4, cooldown: 1.8, slamMul: 1.7, blastMul: 0.8, otherMul: 0.2, comboMul: 1.3 },
  battery: {
    /** Legacy fallback max; Phase 6.1: the player's max = their core's capacity (config/parts.ts cores). */
    max: 100,
    /** Phase 6.1 start: low power in a junk core (40). */
    start: 30,
    /** Frame (torso/head/core) upkeep per second, before any parts (legs have their own upkeep). */
    baseUpkeep: 0.3,
    /** Below this fraction the HUD shows a low-power warning. */
    lowWarning: 0.25,
    /**
     * Phase 5 (user request: battery should be felt but not rush the player). PLAYER ONLY - NPCs
     * keep their own multipliers in config/npc.ts. Strong parts still cost proportionally more.
     * Upkeep (frame + every worn / held part) x this. Phase 4 value = 1.
     */
    playerUpkeepMul: 0.25,
    /** Chassis movement drain x this (special abilities - dash / ram / boost / nitro - keep full cost). */
    playerMoveMul: 0.4,
    /** Per-attack / per-second weapon energy x this (lasers & shields included). */
    playerAttackMul: 0.35,
  },
  durability: {
    max: 100,
    start: 100,
  },
  /**
   * Phase 6.1 wreck repair (replaces the R-key steel repair). Hold [E] next to a wreck: every
   * `interval` s one unit of the wreck's scrap is welded on - a missing armour plate in the donor's
   * colours, a damaged plate topped up, or `framePerScrap` frame. The frame comes first while it is
   * below `frameFirstBelow`. Finite: an empty wreck repairs nothing.
   */
  repair: {
    holdTime: 0.3,
    interval: 0.34,
    framePerScrap: 7,
    frameFirstBelow: 0.5,
    /**
     * Phase 6.2: extra frame scrap every wreck carries (its broken skeleton). Plates it still wears
     * are NOT scrap any more: they are real plates to salvage (wreck panel). Repair = frame HP and
     * HP of plates already attached; it never creates a plate.
     */
    wreckFrameScrap: 2,
  },
  /**
   * Phase 6.1 OVERDRIVE (hold Shift, player + NPCs). Drain = flat + upkeep x upkeepMul per second
   * (~3-4x normal use). Core heat builds over `maxTime` x core cooling seconds; at full heat (or low
   * battery) overdrive stops and must cool to `restartBelow` first. No invulnerability.
   */
  overdrive: {
    drainFlat: 2.2,
    upkeepMul: 3.5,
    attackRateMul: 1.25,
    heatMul: 1.5,
    workMul: 1.3,
    maxTime: 4.5,
    coolRate: 0.22,
    restartBelow: 0.2,
    /** Stops below this battery fraction. */
    minBattery01: 0.12,
  },
  /** Phase 6.1 mass (part weights + armour plates + frame x scale^3). */
  mass: {
    frame: 14,
    /**
     * Phase 6.2: weight never cripples movement. over = max(0, mass/loadRef - 1) x legs.loadSens;
     * top speed loss = min(maxSpeedLoss, over x speedLossPerOver); accel = max(minAccel, 1/(1+over)).
     * (Phase 6.1 bug: the raw mass was used as the ratio -> ~70-85 % slower for everyone.)
     */
    maxSpeedLoss: 0.18,
    speedLossPerOver: 0.35,
    minAccel: 0.55,
  },
  player: {
    radius: 0.55,
    // Movement / dash stats now live on the legs parts (config/parts.ts).
    /** Short invulnerability after taking a hit (prevents multi-hit stacking). */
    hurtIFrames: 0.2,
    interactRadius: 2.2,
    /** Phase 6.2: reach for armour plates on the ground (shorter than wrecks, so a wreck stays easy to target). */
    plateRadius: 1.6,
    /** Phase 7: [E] hold on a plate = chain salvage: one plate every `every` s from within `radius` m (empty slots only). */
    plateChain: { every: 0.22, radius: 4 },
    /** Phase 6.1 start: fraction of armour plates the player starts with (mostly bare frame). */
    startArmor: 0.15,
  },
  pickups: {
    magnetRadius: 3.2,
    absorbRadius: 0.9,
    magnetSpeed: 12,
  },
  camera: {
    fov: 40,
    /** Downward angle in degrees (45-55 recommended). */
    pitchDeg: 45,
    distance: 19,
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
    /** Phase 5: the player automatically absorbs a wreck's battery within this radius (m, from the wreck's feet or core). */
    absorbRadius: 2.6,
    /** Phase 5: absorb speed (battery / s) - fast but visible. */
    absorbRate: 45,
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
  /** Phase 5: campaign region activation (NPCs elsewhere are frozen, keeping their state). */
  regions: {
    /** NPCs closer than this to the player always simulate (m). */
    activeRadius: 60,
    /** Regions within this index distance of the player's region simulate too. */
    neighbourRange: 0,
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
