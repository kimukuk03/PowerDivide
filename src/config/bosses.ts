// Phase 8: boss encounters (main agent). All boss timing / damage / phase numbers live here so the
// fights can be tuned without touching the boss brains (src/game/boss/*).

/** Where each boss encounter happens in the campaign (world metres). */
export const ENCOUNTERS = {
  /** Mid boss: Purge Captain in the industrial mid-gate arena (z 7..27). */
  purge: {
    spawn: { x: 0, z: 15, yaw: 0 },
    /** Player inside this rect = the fight is on (checkpoint taken at first entry). */
    arena: { x: 0, z: 17, w: 60, d: 22 },
    /** Checkpoint respawn spot (arena south entry). */
    checkpoint: { x: 0, z: 33 },
    /** Gate to the upper city, closed until the boss dies (the z = 5 divider opening). */
    gate: { x: 0, z: 5, w: 10, d: 1.2, h: 4.6 },
    escorts: [
      { type: 'gunner', x: -12, z: 10, yaw: 0.2 },
      { type: 'sentinel', x: 12, z: 10, yaw: -0.2, loadout: { armR: 'gun_arm' } },
    ],
  },
  /** Final boss: Sovereign on the furnace balcony, fight in the furnace hall. */
  sovereign: {
    /** Balcony spot (she stands on the deck, back to the arena). */
    spawn: { x: 0, z: -150, yaw: Math.PI, lift: 5.5 },
    /** Where she lands after the shed / turn. */
    landing: { x: 0, z: -141 },
    arena: { x: 0, z: -133, w: 80, d: 30 },
    checkpoint: { x: 0, z: -112 },
    /** Sanctum gate between the royal-guard hall and the furnace hall: opens when the royal guards are down. */
    gate: { x: 0, z: -117, w: 10, d: 1.2, h: 6 },
  },
};

/** Purge Captain moves (seconds unless noted). */
export const PURGE = {
  /**
   * Armour phases by the remaining armour fraction (real plates): > exposed = phase 1 (armoured),
   * > berserk = phase 2 (plates gone, internals exposed), else phase 3 (bare frame, berserk).
   */
  phaseArmor: { exposed: 0.55, berserk: 0.15 },
  /** Berserk (bare frame): speed / attack rate multipliers. */
  berserk: { speedMul: 1.25, rateMul: 1.3 },
  slam: { wind: 0.95, hold: 0.15, strike: 0.22, recover: 1.0, damage: 42, knockback: 14, shockRadius: 6.5, shockMul: 0.45, pierce: 0.4, reach: 3.9 },
  sweep: { wind: 0.8, hold: 0.1, strike: 0.38, recover: 0.8, damage: 30, knockback: 20, arcDeg: 200, reach: 5.6, pierce: 0.25 },
  charge: { wind: 0.9, run: 1.3, speed: 11, recover: 1.1, damage: 26, knockback: 16, hitRadius: 1.6, turnRate: 0.6 },
  gun: { wind: 0.55, burst: 18, interval: 0.09, damage: 5, speed: 34, spreadDeg: 5, heatPerShot: 0.05, cool: 0.35, lockout: 3.2, range: 24 },
  /** Distances that pick hammer vs gun. */
  meleeRange: 6.5,
  /** Rest between moves. */
  gap: [0.5, 1.1] as [number, number],
  /** Hits a frame-only (stage-3) heavy staggers on. */
  stagger: { threshold: 60, window: 2.5, time: 0.9, cooldown: 7 },
  walkSpeedMul: 0.8,
};

/** Sovereign moves. */
export const SOVEREIGN = {
  intro: { shed: 1.6, turn: 1.1, stance: 0.8, descend: 1.4 },
  palm: { wind: 0.65, strike: 0.5, recover: 0.5, dps: 42, range: 22, width: 0.5 },
  sweepBeam: { wind: 1.0, strike: 1.2, recover: 0.7, dps: 30, range: 18, arcDeg: 120, width: 0.6 },
  volley: { wind: 0.5, count: 6, interval: 0.14, damage: 7, speed: 24, lead: 0.4, spreadDeg: 14, recover: 0.6 },
  charge: { wind: 2.2, strike: 0.9, recover: 2.2, dps: 95, range: 30, width: 1.1 },
  strike: { wind: 0.45, strike: 0.18, recover: 0.6, damage: 24, knockback: 12, reach: 3.0, arcDeg: 130 },
  hover: { time: 0.7, speed: 12, cooldown: 4 },
  /** Below this hp fraction she adds the sweeping beam and shortens rests. */
  phase2Hp: 0.6,
  gap: [0.6, 1.2] as [number, number],
  stagger: { threshold: 70, window: 2.5, time: 0.8, cooldown: 8 },
  /** Seconds after her death before the campaign clear overlay. */
  clearDelay: 3,
};
