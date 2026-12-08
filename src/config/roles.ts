// Phase 7: social roles of NPCs (who fights whom, who runs, what they do all day). Data only; the
// behaviour lives in game/enemy.ts. Roles are set per spawn (config/level.ts EnemySpawnDef.role) or
// derived from the type / archetype (roleOf). The legacy Phase 3-6 ecosystem (territory, hunger
// predation, defection) only runs for roles with `ecosystem: true`.

import type { NpcActivity, NpcRole } from './level';

export interface RoleRules {
  /**
   * What happens when the player comes within the type's aggroRange:
   * never = nothing (attacks only after being attacked, if `whenHit` is fight),
   * warn = threatening pose + warning cue first, attacks if the player stays close,
   * attack = engages at once (guards / soldiers / legacy rivals).
   */
  playerOnSight: 'never' | 'warn' | 'attack';
  /** Hit by someone: fight back or run away (and hide). */
  whenHit: 'fight' | 'flee';
  /** Legacy ecosystem: territorial fights, hungry predation, defection. */
  ecosystem: boolean;
  /** Runs from nearby shooting / fights and cowers (non-combatants). */
  timid: boolean;
  /** Vigilante: attacks whoever hurts a protected robot of its faction nearby. */
  protects: boolean;
  /** Can be protected by vigilantes / counts as a non-combatant for predators' "fair game" checks. */
  civilian: boolean;
  /** Salvages wrecks for battery / scrap (and grafts parts if `graft`). */
  salvage: boolean;
  graft: boolean;
  /** Picks up loose armour plates from the ground for its own empty slots when safe. */
  plates: boolean;
  /** Idle activity when the spawn does not set one. */
  activity: NpcActivity;
  /** Idle stance while walking / standing around. */
  idleStance: 'neutral' | 'relaxed' | 'aggressive';
}

export const ROLES: Record<NpcRole, RoleRules> = {
  resident:  { playerOnSight: 'never',  whenHit: 'flee',  ecosystem: false, timid: true,  protects: false, civilian: true,  salvage: true,  graft: false, plates: true,  activity: 'wander', idleStance: 'relaxed' },
  mechanic:  { playerOnSight: 'never',  whenHit: 'flee',  ecosystem: false, timid: true,  protects: false, civilian: true,  salvage: true,  graft: true,  plates: true,  activity: 'work',   idleStance: 'relaxed' },
  thug:      { playerOnSight: 'warn',   whenHit: 'fight', ecosystem: true,  timid: false, protects: false, civilian: false, salvage: true,  graft: true,  plates: false, activity: 'wander', idleStance: 'aggressive' },
  raider:    { playerOnSight: 'attack', whenHit: 'fight', ecosystem: true,  timid: false, protects: false, civilian: false, salvage: true,  graft: true,  plates: true,  activity: 'wander', idleStance: 'neutral' },
  scavenger: { playerOnSight: 'never',  whenHit: 'flee',  ecosystem: false, timid: false, protects: false, civilian: false, salvage: true,  graft: true,  plates: true,  activity: 'wander', idleStance: 'neutral' },
  vigilante: { playerOnSight: 'never',  whenHit: 'fight', ecosystem: false, timid: false, protects: true,  civilian: false, salvage: true,  graft: false, plates: true,  activity: 'post',   idleStance: 'neutral' },
  laborer:   { playerOnSight: 'never',  whenHit: 'fight', ecosystem: false, timid: false, protects: false, civilian: true,  salvage: false, graft: false, plates: false, activity: 'work',   idleStance: 'neutral' },
  guard:     { playerOnSight: 'attack', whenHit: 'fight', ecosystem: false, timid: false, protects: false, civilian: false, salvage: true,  graft: false, plates: false, activity: 'post',   idleStance: 'neutral' },
  soldier:   { playerOnSight: 'attack', whenHit: 'fight', ecosystem: false, timid: false, protects: false, civilian: false, salvage: false, graft: false, plates: false, activity: 'post',   idleStance: 'neutral' },
  citizen:   { playerOnSight: 'never',  whenHit: 'flee',  ecosystem: false, timid: true,  protects: false, civilian: true,  salvage: false, graft: false, plates: false, activity: 'wander', idleStance: 'relaxed' },
  rival:     { playerOnSight: 'attack', whenHit: 'fight', ecosystem: true,  timid: false, protects: false, civilian: false, salvage: true,  graft: true,  plates: false, activity: 'wander', idleStance: 'neutral' },
};

/** Default role of a spawn without `role`. */
export function roleOf(type: string, archetype: string | undefined, faction: string | undefined): NpcRole {
  if (archetype === 'packHunter') return 'raider';
  if (archetype === 'scavenger') return 'scavenger';
  switch (type) {
    case 'resident': return 'resident';
    case 'mechanic': return 'mechanic';
    case 'thug': return 'thug';
    case 'vigilante': return 'vigilante';
    case 'laborer': return 'laborer';
    case 'citizen': return 'citizen';
  }
  if (faction === 'upGuard' || faction === 'plantGuard') return 'soldier';
  if (faction === 'indGuard') return 'guard';
  return 'rival';
}

/** Behaviour tuning (seconds / metres). */
export const SOCIAL = {
  /** Timid robots panic at combat / explosion / death noises closer than this, younger than noiseAge. */
  panicRadius: 14,
  noiseAge: 2.5,
  /** ... and when the player attacks (fires / swings) within this distance. */
  playerAttackRadius: 12,
  /** Run for this long, then cower in place for cowerTime. */
  fleeTime: 3.2,
  cowerTime: [4, 7] as [number, number],
  /** Running speed multiplier of panicking civilians. */
  fleeSpeedMul: 1,
  /** Warning before a thug attacks the player: threatening pose + red cue for warnTime s. */
  warnTime: 1.4,
  /** The warning is dropped if the player backs off beyond aggroRange + this. */
  warnCancelMargin: 4,
  /** After a cancelled warning, no new warning for this long. */
  warnCooldown: 4,
  /** Non-combatants that fought back forget the player after this long without a new hit (and > calmDist away). */
  calmTime: 8,
  calmDist: 6,
  /** Vigilantes answer hits on protected robots of their faction within this radius. */
  protectRadius: 20,
  /** Thug intimidation of residents (no damage: threat pose, the resident cowers). */
  intimidate: { radius: 12, approach: 1.9, time: 3.2, cooldown: [18, 35] as [number, number], chance: 0.5 },
  /** Ground armour salvage by NPCs (roles with `plates`). Searched on think ticks only. */
  plates: { radius: 12, cooldown: 7, channel: 1.3, reach: 1.4, travelTimeout: 12, maxPerLife: 12 },
  /** Idle activity timings. */
  activity: {
    walkSpeedMul: 0.4,
    carrySpeedMul: 0.33,
    /** Seconds at each end of a carry route (picking up / putting down). */
    carryPause: [2.2, 3.8] as [number, number],
    /** Patrol: pause at each waypoint. */
    patrolPause: [1, 2.5] as [number, number],
    /** Gather: hop to a new spot around `spot` after this long. */
    gatherHop: [5, 9] as [number, number],
    gatherRadius: 2.5,
    /** Weld sparks interval (s) and only within this distance of the player. */
    sparkEvery: 0.16,
    sparkDist: 28,
    /** Fall back to plain wander after an activity spell (s) with this chance, for variety. */
    spell: [25, 45] as [number, number],
    wanderBreakChance: 0.2,
  },
};
