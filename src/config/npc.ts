// Phase 3 NPC survival AI tuning. Every number the NPC brain uses lives here (data-driven).
// Distances in metres, times in seconds, fractions 0..1.

import type { EnemyAttack } from './enemies';
import type { LegsKind } from './parts';

/** Attack profile for a weapon part an NPC wears that is NOT its original part (slot added at runtime). */
export type NpcAttackProfile = Omit<EnemyAttack, 'slot'>;

export const NPC = {
  /** Decision ("think") tick interval by distance to the player. Movement/attacks still run every step. */
  think: { nearDist: 25, farDist: 50, near: 0.3, mid: 0.8, far: 1.5 },

  // ------------------------------------------------------------------ battery
  /**
   * Upkeep = (BALANCE.battery.baseUpkeep + sum of worn parts' upkeep) x this multiplier by activity.
   * dormant: standing still saving power; idle: wander / search / salvage / return; active: hunt / fight / flee / graft.
   */
  upkeepMul: { dormant: 0.015, idle: 0.08, active: 0.35 },
  /** Multiplier on the chassis' own movement + ability energy (legs.moveDrain x speed01, boosts). */
  locoDrainMul: 0.3,
  /** Multiplier on the weapon part's energy per attack (laser: energyPerSec x beam duration). */
  attackEnergyMul: 1,
  /** Shield energyPerSec x this while guarding in a fight. */
  guardEnergyMul: 0.5,

  // ------------------------------------------------------------------ idle life
  wander: { radius: 4, speedMul: 0.35, pauseMin: 1.5, pauseMax: 4, timeMin: 8, timeMax: 15 },
  /** Dormant spells between wander spells (longer while hungry with no food around). */
  dormant: { timeMin: 35, timeMax: 60, hungryTimeMin: 50, hungryTimeMax: 80 },
  /** Hungry with no food in range: search the territory for this long, then go dormant. */
  search: { time: 10, speedMul: 0.6 },
  /** NPC-vs-NPC hunting and salvage stay within this distance of home (leashRadius still applies vs player). */
  territoryRadius: 20,
  /**
   * Robots whose homes are this close are neighbours and ignore the territorial rule between them
   * (spawn groups coexist until hunger or a hit starts a fight).
   */
  neighbourHomeDist: 14,
  /** Seconds after a hit during which the NPC counts as "recently hurt". */
  hurtMemory: 4,

  // ------------------------------------------------------------------ hunger / targets
  hunger: { hungry01: 0.4, starving01: 0.12 },
  /**
   * (b) hungry predation: prey must be weaker (myPower / its power >= minPowerRatio) and worth it:
   * its wreck battery (its battery x BALANCE.wreck.batteryRecovery) >= minMeal.
   */
  prey: { radius: 20, minPowerRatio: 1.2, minMeal: 6, huntTimeout: 20, giveUpCooldown: 25 },
  /** (a) retaliation memory; attacker with power >= fleeRatio x mine => flee instead (unless fearless). */
  retaliate: { memory: 6, fleeRatio: 2.0 },
  /** (c) territorial: hostile non-neighbour NPC within radius and not much stronger (its/mine < maxRatio). */
  territorial: { radius: 4.5, maxRatio: 1.5 },
  /** Starving NPC with no food may defect (faction rogue-<uid>) and prey on a weaker same-faction robot. */
  defect: { enabled: true },
  /** Score bonus that keeps the current target (anti-flicker). */
  targetStickiness: 2,

  // ------------------------------------------------------------------ flee
  flee: {
    hp01: 0.25,
    /** Battery critical also triggers flee. */
    battery01: 0.08,
    /** Flee only if the threat is not weaker: threatPower / myPower >= this. */
    notWeakerRatio: 0.8,
    threatRadius: 10,
    duration: 3.5,
    /** No new flee for this long after one ends (prevents flicker). */
    cooldown: 10,
    /** Low-hp NPCs also run from the player (power ratio is not used vs the player). */
    fromPlayer: true,
  },

  // ------------------------------------------------------------------ salvage
  salvage: {
    radius: 14,
    hungryRadius: 22,
    /** Take wreck battery only below this battery fraction. */
    battery01Below: 0.85,
    /** Ground battery packs (the player's supply) only when quite hungry and the pack isn't wasted. */
    packBattery01Below: 0.35,
    packMinRoomFrac: 0.6,
    /** Take wreck scrap to repair below this hp fraction. */
    repairHp01Below: 0.7,
    /** Scrap per repair step and hp (fraction of max) per step. */
    scrapPerRepair: 5,
    repairPerStep01: 0.2,
    /** Channel times. */
    channel: 1.2,
    packChannel: 0.6,
    /** Arrival distance (+ own radius). */
    reach: 1.6,
    /** Give up walking to a target after this long, and ignore that wreck for blacklistTime. */
    travelTimeout: 15,
    blacklistTime: 30,
    /** After a kill, the killer prefers that wreck for this long (relaxed need thresholds). */
    postKillTime: 20,
    postKillBattery01Below: 0.98,
    postKillRepairHp01Below: 0.95,
  },

  // ------------------------------------------------------------------ graft
  graft: {
    /** New part score must be >= old x minGain. */
    minGain: 1.25,
    /** Graft time = part installTime x timeMul. */
    timeMul: 1.2,
    cooldown: 45,
    /** Graft cooldown at spawn. */
    startCooldown: 20,
    maxPerLife: 3,
    /** Battery must cover the new loadout's idle drain for this long. */
    sustainSeconds: 180,
    minHp01: 0.4,
  },
  /** Weapon score = generic sustained DPS x (1 + min(range, rangeRef) / rangeRef x rangeBonus). */
  weaponScore: { rangeRef: 15, rangeBonus: 0.5, splashMul: 1.0, shieldKeepScore: 5 },
  legsScore: { biped: 1, thruster: 1.3, wheeled: 1.4, tracked: 1.5 } as Record<LegsKind, number>,
  /** Guard given by a grafted shield arm. */
  shieldGuard: { arcDeg: 110, reduction: 0.6 },
  /** Overclock coil on generic profiles. */
  overclock: { damageMul: 1.3, rateMul: 1.25 },

  // ------------------------------------------------------------------ feedback
  /** Camera shake from NPC events: full within fullDist of the player, none beyond noneDist. */
  shake: { fullDist: 8, noneDist: 18 },
  /** Sound volume falloff from the player. */
  audio: { fullDist: 14, noneDist: 40 },
  /** Ranged preferred band for non-original weapon sets: [minFrac, maxFrac] x longest range. */
  preferredBand: [0.55, 0.8] as [number, number],
};

/**
 * Generic attack per weapon part id, used when an arm holds a part that is not the def's original
 * one. Derived from the hand-tuned enemy defs (scrapper / juggernaut / gunner / lancer / hopper).
 * null = no attack (shield: guard instead).
 */
export const NPC_ATTACK_PROFILES: Record<string, NpcAttackProfile | null> = {
  stub: { kind: 'melee', damage: 3, range: 1.4, arcDeg: 70, windup: 0.4, cooldown: 1.1, knockback: 1.5, lunge: 3 },
  basic_arm: { kind: 'melee', damage: 6, range: 1.7, arcDeg: 90, windup: 0.55, cooldown: 1.3, knockback: 3, lunge: 4 },
  hammer_arm: { kind: 'melee', damage: 20, range: 3.0, arcDeg: 140, windup: 0.85, cooldown: 2.2, knockback: 8, lunge: 5 },
  gun_arm: { kind: 'ranged', damage: 6, range: 15, arcDeg: 0, windup: 0.75, cooldown: 1.8, projectileSpeed: 16 },
  laser_arm: { kind: 'laser', damage: 9, range: 13, arcDeg: 0, windup: 0.9, cooldown: 3.2, beamDuration: 1.4 },
  blaster_arm: { kind: 'blaster', damage: 14, range: 15, arcDeg: 0, windup: 0.7, cooldown: 2.4, projectileSpeed: 11, blastRadius: 2.2 },
  shield_arm: null,
};
