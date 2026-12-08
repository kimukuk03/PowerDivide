// Test map layout: an expanded junkyard. Coordinates are metres on the XZ plane.
// Screen "up" is world -Z (north). The player starts in the south.
//
// Rough layout (x right, z down = south):
//
//   z -55 +--------------------+----------------------+------------------+----------+
//         | west junk (north)  |  DANGER - HEAVY      |  COMBAT ZONE     |  (open)  |
//   z -20 +--------------------+  arena (walled)      |  (walled maze)   |          |
//         | GAP CORRIDOR       +----gate z=-27--------+------------------+  ROAD    |
//   z  -5 +--------------------+  central junk        |                  |  x 41-51 |
//         | SCRAP YARD         |  SCRAP FIELD         |  GUN NEST        |  z-26..30|
//   z  30 +--------------------+----------------------+------------------+          |
//         | PART DEPOT         |  START               |                             |
//   z  55 +--------------------+----------------------+-----------------------------+
//        x -55               x -14                  x 17                         x 55

import type { TerrainKind } from './parts';

export interface BoxDef {
  x: number; z: number; w: number; d: number; h: number;
  color?: number;
  /** solid (default) | low | debris | gap — see core/collision.ts */
  kind?: TerrainKind;
  /** debris only */
  hp?: number;
}

export interface RectDef { x: number; z: number; w: number; d: number }

export interface ZoneDef {
  /** i18n key suffix: label text = t(`zone.${id}`). */
  id: string; x: number; z: number; w: number; d: number; color: number;
  danger?: boolean;
  /** Small sub-area label only (no floor tint). */
  small?: boolean;
}

/**
 * Phase 7: social role of an NPC (config/roles.ts holds the relations / behaviour tuning).
 *  resident   slum civilian majority: never starts fights, flees / hides from combat
 *  mechanic   slum worker: works at a spot (cut / weld / carry), salvages ground plates for itself
 *  thug       gangs in the danger alleys: threatens weak robots, warns then attacks the player
 *  raider     opportunist (packHunter / scavenger archetypes): preys on weakened robots, loots fights
 *  scavenger  avoids fights, picks over wrecks (archetype 'scavenger')
 *  vigilante  protects residents: attacks thugs / raiders that hurt them; never the player unless attacked
 *  laborer    industrial worker: non-combat, defends itself only
 *  guard      facility / checkpoint guard: attacks intruders (the player) in its post area
 *  soldier    upper-city military / purge squad: hostile to lower robots (the player)
 *  citizen    upper-city civilian: non-combat
 *  rival      legacy Phase 3-6 behaviour (territorial, hostile to the player and other factions)
 */
export type NpcRole = 'resident' | 'mechanic' | 'thug' | 'raider' | 'scavenger' | 'vigilante' | 'laborer' | 'guard' | 'soldier' | 'citizen' | 'rival';

/**
 * Phase 7: what a non-combat NPC does while nothing threatens it (needs `spot` or `route` where noted).
 *  wander   around home              gather  picks through scrap around `spot` (work stance)
 *  work     works at `spot` (bench)  weld    welds at `spot` (sparks)
 *  carry    carries a load along `route` (2+ points, back and forth)
 *  chat     stands at `spot` facing `spot.yaw` (put 2-3 chatters around one point facing each other)
 *  fitPlate holds a plate to its body at `spot`  patrol walks `route` in a loop   post  stands guard at `spot`
 */
export type NpcActivity = 'wander' | 'gather' | 'work' | 'weld' | 'carry' | 'chat' | 'fitPlate' | 'patrol' | 'post';

/** NPC spawn. `faction` defaults to the type id; same faction = allies. */
export interface EnemySpawnDef {
  /** Phase 7: social role (default: derived from type / archetype, see config/roles.ts roleOf). */
  role?: NpcRole;
  /** Phase 7: idle activity (default by role). */
  activity?: NpcActivity;
  /** Phase 7: activity anchor (bench, scrap pile, chat circle, guard post). yaw = facing (rad, 0 = +Z). */
  spot?: { x: number; z: number; yaw?: number };
  /** Phase 7: carry / patrol path (metres). */
  route?: { x: number; z: number }[];
  type: string; x: number; z: number;
  faction?: string;
  /** Start battery fraction (default: type's random range). */
  battery01?: number;
  /** Phase 4: behaviour archetype (default 'standard'). */
  archetype?: 'standard' | 'packHunter' | 'scavenger';
  /** Phase 4: same key = same pack. */
  pack?: string;
  /** Phase 4: start hp fraction (pre-wounded test robots). */
  hp01?: number;
  loadout?: Partial<Record<'armL' | 'armR' | 'extra' | 'legs' | 'core', string | null>>;
  /**
   * Phase 6.1: fraction (0..1) of armour plates the robot starts with. Default: random by its tier
   * (slums: 40 % bare frame / 50 % partial / 10 % full, see BALANCE.armor.coverage).
   */
  armor?: number;
}

/** Phase 5: a progression region of the campaign map (ordered: index 0 = first region). */
export interface RegionDef {
  /** i18n ids: zone.<id> (name), objective.<id> (objective text while inside). */
  id: string;
  rect: RectDef;
  /** Where the objective marker points while the player is in this region (usually its exit). */
  exit: { x: number; z: number };
  /** Battery recharged per second while the player stands inside (power plant). */
  charge?: number;
}

/**
 * Phase 5: visual set dressing (pipes, tanks, pylons, factory walls...). Built by game/props.ts.
 * `collide: true` also registers a solid AABB of w x d x h at (x, z) (rot snapped to 90 deg steps).
 */
export interface PropDef {
  kind: string;
  x: number; z: number;
  /** Yaw in radians. */
  rot?: number;
  w?: number; d?: number; h?: number;
  color?: number;
  collide?: boolean;
}

/** Pre-placed wreck for the ecosystem test area. */
export interface WreckSpawnDef {
  type: string; x: number; z: number;
  loadout: Partial<Record<'armL' | 'armR' | 'extra' | 'legs' | 'core', string>>;
  battery: number; scrap: number;
  /** Phase 6.1: fraction of armour plates still on the wreck (default random 0.2-0.5). */
  armor?: number;
}

const WALL = 0x4b5258;      // tall bullet-blocking cover
const ARENA = 0x6a2a2a;     // danger arena walls
const MAZE = 0x3e4a52;      // combat zone walls
const CORRIDOR = 0x50565c;  // gap corridor walls

export const LEVEL = {
  halfSize: 55,
  wallHeight: 3,
  playerStart: { x: 0, z: 47 },

  zones: [
    { id: 'start', x: 0, z: 46, w: 14, d: 10, color: 0x2e3a2e },
    { id: 'depot', x: -22, z: 45, w: 20, d: 14, color: 0x1f3448 },
    { id: 'field', x: 0, z: 20, w: 26, d: 18, color: 0x3a3226 },
    { id: 'yard', x: -38, z: 18, w: 30, d: 24, color: 0x36302a },
    { id: 'gap', x: -39.5, z: -12.5, w: 31, d: 15, color: 0x2a2c34 },
    { id: 'nest', x: 26, z: 6, w: 18, d: 20, color: 0x26383a },
    { id: 'road', x: 46, z: 2, w: 10, d: 56, color: 0x1c1d20 },
    { id: 'combat', x: 29, z: -38, w: 20, d: 24, color: 0x2c2a3a },
    { id: 'arena', x: 0, z: -41, w: 28, d: 28, color: 0x4a1f1f, danger: true },
    // Phase 3 ecosystem test area (south-east, next to the start) + sub-area labels
    { id: 'eco', x: 28.5, z: 42.5, w: 23, d: 25, color: 0x23332f },
    { id: 'ecoBrawl', x: 22, z: 33.5, w: 8, d: 4, color: 0, small: true },
    { id: 'ecoHunt', x: 34, z: 33.5, w: 8, d: 4, color: 0, small: true },
    { id: 'ecoStarve', x: 22, z: 41, w: 8, d: 4, color: 0, small: true },
    { id: 'ecoGraft', x: 35, z: 41, w: 8, d: 4, color: 0, small: true },
    { id: 'ecoGrave', x: 28, z: 48.5, w: 8, d: 4, color: 0, small: true },
    // Phase 4: scrap plate next to the start, pack-raid test area in the north-west (old west junk)
    { id: 'startPlate', x: 4.5, z: 41.2, w: 8, d: 2, color: 0, small: true },
    { id: 'pack', x: -34.5, z: -37.5, w: 41, d: 35, color: 0x2f2a22 },
    { id: 'packHome', x: -46, z: -22.5, w: 8, d: 4, color: 0, small: true },
    { id: 'packHeavy', x: -22, z: -24.5, w: 8, d: 4, color: 0, small: true },
    { id: 'packScav', x: -48, z: -45, w: 8, d: 4, color: 0, small: true },
    { id: 'packPrey', x: -30, z: -40, w: 8, d: 4, color: 0, small: true },
  ] as ZoneDef[],

  /** Straight asphalt strip (drawn with lane markings). Keep it free of obstacles. */
  road: { x: 46, z: 2, w: 10, d: 56 } as RectDef,

  obstacles: [
    // ---- Start
    { x: -6, z: 42, w: 2, d: 2, h: 1.4 },
    { x: 7, z: 44, w: 3, d: 1.5, h: 1.2 },
    // ---- Part depot: parts rack along the north edge
    { x: -22, z: 38.3, w: 10, d: 0.8, h: 1.1, color: 0x3c4a5a },

    // ---- Scrap field cover
    { x: -9, z: 25, w: 2.5, d: 2.5, h: 1.8 },
    { x: 4, z: 26, w: 2, d: 2, h: 1.3 },
    { x: 10, z: 17, w: 3, d: 2, h: 2.0 },
    { x: -4, z: 14, w: 4, d: 1.2, h: 1.5 },
    { x: -14, z: 15, w: 2, d: 3, h: 2.2 },

    // ---- Scrap yard: low walls (not bullet cover) + destructible scrap heaps
    { x: -44, z: 25, w: 8, d: 0.7, h: 0.7, kind: 'low' },
    { x: -31, z: 12, w: 0.7, d: 7, h: 0.7, kind: 'low' },
    { x: -49, z: 11, w: 6, d: 0.7, h: 0.6, kind: 'low' },
    { x: -27, z: 24, w: 0.7, d: 5, h: 0.8, kind: 'low' },
    { x: -38, z: 13, w: 5, d: 0.7, h: 0.6, kind: 'low' },
    // a debris "wall": tracked crushes straight through, others walk around
    { x: -41, z: 18, w: 2, d: 1.8, h: 1.2, kind: 'debris', hp: 35 },
    { x: -39, z: 18, w: 2, d: 1.8, h: 1.3, kind: 'debris', hp: 35 },
    { x: -37, z: 18, w: 2, d: 1.8, h: 1.1, kind: 'debris', hp: 35 },
    { x: -47, z: 20, w: 2.2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
    { x: -50, z: 16, w: 1.8, d: 1.8, h: 0.9, kind: 'debris', hp: 25 },
    { x: -45, z: 9, w: 2, d: 1.6, h: 1.0, kind: 'debris', hp: 25 },
    { x: -35, z: 8, w: 1.8, d: 2, h: 1.1, kind: 'debris', hp: 30 },
    { x: -30, z: 20, w: 2, d: 2, h: 1.4, kind: 'debris', hp: 40 },
    { x: -26, z: 15, w: 1.6, d: 2.2, h: 1.0, kind: 'debris', hp: 25 },
    { x: -34, z: 27, w: 2.4, d: 1.8, h: 1.3, kind: 'debris', hp: 35 },
    { x: -41, z: 28.5, w: 2, d: 1.6, h: 0.9, kind: 'debris', hp: 25 },
    { x: -25, z: 8, w: 1.8, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
    { x: -33, z: 22, w: 1.6, d: 1.6, h: 0.8, kind: 'debris', hp: 25 },
    { x: -50, z: 27, w: 2, d: 2, h: 1.3, kind: 'debris', hp: 35 },
    { x: -46, z: 14, w: 1.6, d: 1.6, h: 0.9, kind: 'debris', hp: 25 },

    // ---- Gap corridor: two 6 m lanes. South lane = shortcut over two 3.5 m chasms,
    //      north lane = detour that joins the south lane at the far west end.
    { x: -39.5, z: -5.5, w: 31, d: 1, h: 2.6, color: CORRIDOR },   // south wall
    { x: -37, z: -12.5, w: 26, d: 1, h: 2.6, color: CORRIDOR },    // middle wall (open at x -55..-50)
    { x: -39.5, z: -19.5, w: 31, d: 1, h: 2.6, color: CORRIDOR },  // north wall
    { x: -31, z: -9, w: 3.5, d: 6, h: 0, kind: 'gap' },
    { x: -40, z: -9, w: 3.5, d: 6, h: 0, kind: 'gap' },

    // ---- Gun nest: tall cover walls (block bullets)
    { x: 18, z: 10, w: 1.2, d: 5, h: 2.6, color: WALL },
    { x: 23, z: -1, w: 5, d: 1.2, h: 2.6, color: WALL },
    { x: 31, z: 14, w: 4, d: 1.2, h: 2.6, color: WALL },
    { x: 27, z: 6, w: 2, d: 2, h: 1.5 },
    { x: 34, z: -4, w: 2, d: 4, h: 2.2 },

    // ---- Central junk (between scrap field and the arena gate)
    { x: -8, z: -8, w: 3, d: 3, h: 2.4 },
    { x: 8, z: -2, w: 2, d: 5, h: 1.6 },
    { x: -4, z: -16, w: 4, d: 1.5, h: 1.8 },
    { x: -20, z: 2, w: 3, d: 3, h: 2.4 },

    // ---- West junk (north-west, behind the gap corridor)
    { x: -30, z: -30, w: 3, d: 3, h: 2.4 },
    { x: -42, z: -36, w: 2, d: 5, h: 1.6 },
    { x: -24, z: -44, w: 4, d: 1.5, h: 1.8 },
    { x: -48, z: -48, w: 3, d: 3, h: 2.2 },

    // ---- Combat zone: walled block with narrow corridors (gates S, W, E)
    { x: 23, z: -26.5, w: 8, d: 1, h: 2.8, color: MAZE },
    { x: 35, z: -26.5, w: 8, d: 1, h: 2.8, color: MAZE },
    { x: 29, z: -50.5, w: 20, d: 1, h: 2.8, color: MAZE },
    { x: 19.5, z: -46, w: 1, d: 8, h: 2.8, color: MAZE },
    { x: 19.5, z: -32.5, w: 1, d: 11, h: 2.8, color: MAZE },
    { x: 39.5, z: -48, w: 1, d: 4, h: 2.8, color: MAZE },
    { x: 39.5, z: -34, w: 1, d: 16, h: 2.8, color: MAZE },
    { x: 25, z: -33, w: 10, d: 1, h: 2.8, color: MAZE },
    { x: 33, z: -38, w: 1, d: 14, h: 2.8, color: MAZE },
    { x: 26.5, z: -42, w: 7, d: 1, h: 2.8, color: MAZE },
    { x: 25, z: -37.5, w: 1.6, d: 1.6, h: 1.8 },
    { x: 36.5, z: -37, w: 1.5, d: 2.5, h: 1.8 },
    { x: 29, z: -45.5, w: 2.4, d: 1.2, h: 1.6 },
    { x: 36, z: -30, w: 1.4, d: 1.4, h: 1.6 },
    { x: 22.5, z: -45.5, w: 1.2, d: 1.2, h: 1.8 },

    // ---- Danger arena (10 m gate in the south wall)
    { x: -9.5, z: -27.5, w: 9, d: 1, h: 3, color: ARENA },
    { x: 9.5, z: -27.5, w: 9, d: 1, h: 3, color: ARENA },
    { x: -14.5, z: -41, w: 1, d: 28, h: 3, color: ARENA },
    { x: 14.5, z: -41, w: 1, d: 28, h: 3, color: ARENA },
    // arena cover pillars
    { x: -7, z: -40, w: 1.6, d: 1.6, h: 2.8 },
    { x: 7, z: -40, w: 1.6, d: 1.6, h: 2.8 },
    { x: 0, z: -49, w: 3, d: 1, h: 2.8 },
    { x: -10, z: -33, w: 1.4, d: 1.4, h: 2.4 },
    { x: 10, z: -33, w: 1.4, d: 1.4, h: 2.4 },
  ] as BoxDef[],

  /** Rough ground (cluttered scrap): wheels slow down a lot, tracks don't care. */
  rough: [
    { x: -45, z: 17, w: 10, d: 8 },
    { x: -29, z: 22, w: 8, d: 8 },
    { x: -38, z: 8, w: 8, d: 4 },
  ] as RectDef[],

  enemies: [
    // Phase 3: each group is a faction (allies inside, rivals to every other group).
    // Scrap field: weak melee
    { type: 'scrapper', x: -6, z: 21, faction: 'field' },
    { type: 'scrapper', x: 5, z: 20, faction: 'field' },
    { type: 'scrapper', x: -1, z: 17, faction: 'field' },
    { type: 'scrapper', x: 8, z: 28, faction: 'field' },
    { type: 'scrapper', x: -11, z: 19, faction: 'field' },
    // Scrap yard: light
    { type: 'scrapper', x: -43, z: 22, faction: 'yard' },
    { type: 'scrapper', x: -34, z: 15.5, faction: 'yard' },
    { type: 'scrapper', x: -28, z: 10, faction: 'yard' },
    { type: 'gunner', x: -52, z: 22, faction: 'yard' },
    // Gun nest
    { type: 'gunner', x: 23, z: 3, faction: 'nest' },
    { type: 'gunner', x: 30, z: 9, faction: 'nest' },
    { type: 'gunner', x: 26, z: 16, faction: 'nest' },
    { type: 'scrapper', x: 21, z: 7, faction: 'nest' },
    // Road: wheeled gunners
    { type: 'rover', x: 44, z: -14, faction: 'road' },
    { type: 'rover', x: 48, z: 8, faction: 'road' },
    { type: 'rover', x: 45, z: 24, faction: 'road' },
    // Gap corridor: thruster hoppers
    { type: 'hopper', x: -36, z: -16, faction: 'gap' },
    { type: 'hopper', x: -20, z: -12, faction: 'gap' },
    // Central junk
    { type: 'scrapper', x: -6, z: -3, faction: 'central' },
    { type: 'gunner', x: 6, z: -12, faction: 'central' },
    // West junk = Phase 4 pack-raid test area (these two are the pack's natural prey)
    { type: 'scrapper', x: -34, z: -34, faction: 'west' },
    { type: 'gunner', x: -27, z: -42, faction: 'west' },
    // Phase 4 ① raider pack A (hyena-like pack hunters)
    { type: 'raider', x: -46, z: -26, faction: 'packA', archetype: 'packHunter', pack: 'A' },
    { type: 'raider', x: -44, z: -27.5, faction: 'packA', archetype: 'packHunter', pack: 'A' },
    { type: 'raider', x: -47.5, z: -28, faction: 'packA', archetype: 'packHunter', pack: 'A' },
    { type: 'raider', x: -45, z: -29.5, faction: 'packA', archetype: 'packHunter', pack: 'A' },
    // ② a wounded heavy: kill it and watch who comes for the wreck
    { type: 'enforcer', x: -21, z: -29, faction: 'loner', hp01: 0.3, battery01: 0.8 },
    // ③ scavengers picking over old wrecks
    { type: 'scavenger', x: -51, z: -43, faction: 'scavW', archetype: 'scavenger' },
    { type: 'scavenger', x: -46, z: -52, faction: 'scavW2', archetype: 'scavenger' },
    // ④ a strong robot the pack should not charge blindly
    { type: 'juggernaut', x: -21, z: -50, faction: 'loner2', battery01: 0.8 },
    // Phase 4: raider pack B roams between the scrap yard and the central junk (natural encounters)
    { type: 'raider', x: -19, z: 6, faction: 'packB', archetype: 'packHunter', pack: 'B' },
    { type: 'raider', x: -17, z: 8.5, faction: 'packB', archetype: 'packHunter', pack: 'B' },
    { type: 'raider', x: -21, z: 9, faction: 'packB', archetype: 'packHunter', pack: 'B' },
    // Phase 4: a lone scavenger near the start, waiting for the player's first fights
    { type: 'scavenger', x: -12, z: 36, faction: 'scavS', archetype: 'scavenger' },
    // Combat zone: two rival gangs share the maze
    { type: 'scrapper', x: 23, z: -29.5, faction: 'czA' },
    { type: 'scrapper', x: 29, z: -36, faction: 'czA' },
    { type: 'gunner', x: 34.5, z: -47, faction: 'czA' },
    { type: 'gunner', x: 22, z: -38, faction: 'czA' },
    { type: 'hopper', x: 25.5, z: -47, faction: 'czB' },
    { type: 'hopper', x: 36, z: -44, faction: 'czB' },
    { type: 'rover', x: 36, z: -33, faction: 'czB' },
    // Danger arena: heavies
    { type: 'enforcer', x: 0, z: -43, faction: 'arena' },
    { type: 'juggernaut', x: 0, z: -33, faction: 'arena' },
    { type: 'lancer', x: -10, z: -48, faction: 'arena' },
    { type: 'lancer', x: 10, z: -48, faction: 'arena' },

    // ---- ECO TEST (south-east of the start). Situations set up to happen within ~1 min.
    // 1) weak vs weak: two hungry scrapper pairs of rival factions, inside territorial range
    { type: 'scrapper', x: 19.5, z: 36, faction: 'ecoRed', battery01: 0.3 },
    { type: 'scrapper', x: 20, z: 38.5, faction: 'ecoRed', battery01: 0.3 },
    { type: 'scrapper', x: 23.5, z: 36, faction: 'ecoBlue', battery01: 0.3 },
    { type: 'scrapper', x: 24, z: 38.5, faction: 'ecoBlue', battery01: 0.3 },
    // 2) strong vs weak: a hungry laser lancer next to two scrappers
    { type: 'lancer', x: 37.5, z: 35, faction: 'ecoHunter', battery01: 0.3 },
    { type: 'scrapper', x: 31, z: 37, faction: 'ecoPrey', battery01: 0.7 },
    { type: 'scrapper', x: 32, z: 35, faction: 'ecoPrey', battery01: 0.7 },
    // 3) starving gunner: battery almost empty, a wreck and a battery pack nearby
    { type: 'gunner', x: 19, z: 44, faction: 'ecoStarve', battery01: 0.08 },
    // 4) grafting: a scrapper next to a wreck carrying better parts
    { type: 'scrapper', x: 33, z: 45, faction: 'ecoGraft', battery01: 0.75 },
    // 5) graveyard scavengers: compete with the player for the wrecks
    { type: 'scrapper', x: 37, z: 51, faction: 'ecoScav', battery01: 0.35 },
    { type: 'gunner', x: 19, z: 52, faction: 'ecoScav', battery01: 0.35 },
  ] as EnemySpawnDef[],

  /** Phase 3 test wrecks (ECO TEST). All parts intact. */
  wrecks: [
    // starving gunner's food
    { type: 'gunner', x: 23.5, z: 44.5, loadout: { armL: 'basic_arm', armR: 'gun_arm' }, battery: 30, scrap: 3 },
    // graft bait: laser arm + tracked chassis + coil
    { type: 'lancer', x: 36.5, z: 44, loadout: { armL: 'basic_arm', armR: 'laser_arm', extra: 'overclock_coil', legs: 'legs_tracked' }, battery: 8, scrap: 4 },
    // graveyard (many wrecks in one place)
    { type: 'scrapper', x: 25, z: 50, loadout: { armL: 'basic_arm', armR: 'basic_arm' }, battery: 12, scrap: 2 },
    { type: 'rover', x: 28, z: 52.5, loadout: { armL: 'basic_arm', armR: 'gun_arm', legs: 'legs_wheeled' }, battery: 16, scrap: 3 },
    { type: 'hopper', x: 31, z: 50, loadout: { armR: 'blaster_arm', legs: 'legs_thruster' }, battery: 10, scrap: 3 },
    { type: 'juggernaut', x: 27.5, z: 47, loadout: { armL: 'shield_arm', armR: 'hammer_arm', legs: 'legs_tracked' }, battery: 20, scrap: 8 },
    { type: 'scrapper', x: 23, z: 53, loadout: { armL: 'basic_arm' }, battery: 0, scrap: 2 },
    // Phase 4 pack-raid area: old wrecks for the scavengers
    { type: 'gunner', x: -40, z: -47, loadout: { armL: 'basic_arm', armR: 'gun_arm' }, battery: 14, scrap: 3 },
    { type: 'scrapper', x: -33, z: -51, loadout: { armR: 'basic_arm' }, battery: 9, scrap: 2 },
  ] as WreckSpawnDef[],

  /** Ecosystem supply drops land at one of these (limited, see BALANCE.ecosystem). */
  supplyPoints: [
    { x: 14, z: 24 }, { x: -24, z: 30 }, { x: 30, z: 22 }, { x: 52, z: -2 }, { x: 29, z: -20 },
    { x: -45, z: -2 }, { x: -38, z: -40 }, { x: 18, z: -14 }, { x: 28, z: 40 },
  ],

  /** Reinforcements enter here (far from the player when chosen). */
  reinforcements: {
    points: [
      { x: -50, z: 32 }, { x: 52, z: -24 }, { x: -50, z: -50 }, { x: 50, z: 33 }, { x: -20, z: -52 }, { x: 52, z: 16 },
    ],
    types: ['scrapper', 'scrapper', 'gunner', 'rover', 'hopper', 'scrapper', 'lancer'],
  },

  /** Parts lying on the ground at start: the PART DEPOT (3.5 m grid). */
  parts: [
    // Phase 4: the scrap plate lying next to the start (grab it with E)
    { id: 'scrap_plate', x: 4.5, z: 43 },
    { id: 'scrap_plate', x: -18.5, z: 45 },
    { id: 'basic_arm', x: -29, z: 41.5 },
    { id: 'hammer_arm', x: -25.5, z: 41.5 },
    { id: 'gun_arm', x: -22, z: 41.5 },
    { id: 'laser_arm', x: -18.5, z: 41.5 },
    { id: 'blaster_arm', x: -15, z: 41.5 },
    { id: 'shield_arm', x: -29, z: 45 },
    { id: 'overclock_coil', x: -25.5, z: 45 },
    { id: 'legs_biped', x: -29, z: 48.5 },
    { id: 'legs_tracked', x: -25.5, z: 48.5 },
    { id: 'legs_thruster', x: -22, z: 48.5 },
    { id: 'legs_wheeled', x: -18.5, z: 48.5 },
  ] as { id: string; x: number; z: number }[],

  /** Spare battery packs so one mistake isn't an unrecoverable state. */
  batteries: [
    { x: -22, z: 45, amount: 25 },     // depot
    { x: -15, z: 48.5, amount: 25 },   // depot
    { x: -24, z: 33, amount: 20 },     // scrap yard edge
    { x: 14, z: 30, amount: 20 },      // scrap field
    { x: 34, z: 16, amount: 20 },      // gun nest
    { x: 53, z: -20, amount: 20 },     // road shoulder
    { x: 29, z: -22, amount: 20 },     // outside combat zone
    { x: 9, z: -22, amount: 25 },      // arena gate
    { x: -46, z: -9, amount: 30 },     // gap corridor reward (far side of the chasms)
    { x: -40, z: -28, amount: 20 },    // west junk
    { x: 18, z: 48.5, amount: 15 },    // ECO TEST: starving gunner vs player race
  ],

  scrap: [
    { x: -31, z: 51.5, amount: 5 },    // depot
    { x: -15, z: 45, amount: 5 },      // depot
    { x: 15, z: 22, amount: 4 },
    { x: -35.5, z: -9, amount: 4 },    // gap corridor island (thruster only)
    { x: 37.5, z: -49, amount: 5 },    // combat zone
    { x: -5, z: -22, amount: 5 },      // arena gate
    { x: -28, z: -48, amount: 5 },     // west junk
    { x: 30, z: -2, amount: 4 },       // gun nest
  ],
};

/** Phase 5: one playable map (the dev test map or the campaign). */
export interface LevelDef {
  id: 'test' | 'campaign';
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  wallHeight: number;
  playerStart: { x: number; z: number };
  zones: ZoneDef[];
  roads: RectDef[];
  obstacles: BoxDef[];
  rough: RectDef[];
  enemies: EnemySpawnDef[];
  wrecks: WreckSpawnDef[];
  parts: { id: string; x: number; z: number }[];
  batteries: { x: number; z: number; amount: number }[];
  scrap: { x: number; z: number; amount: number }[];
  supplyPoints: { x: number; z: number }[];
  reinforcements: { points: { x: number; z: number }[]; types: string[] };
  /** Ground hazard stripes (decoration). */
  decals?: { kind: 'hazard'; x: number; z: number; w: number; d: number }[];
  /** Small non-colliding junk scattered for texture. */
  junkCount?: number;
  props?: PropDef[];
  /** Campaign only: ordered progression regions. */
  regions?: RegionDef[];
  /** Campaign only: the central control console. Reaching it (E) = prototype clear. */
  goal?: { x: number; z: number; radius: number };
  /** Campaign: the limited reinforcement / supply upkeep of the test map is off by default. */
  ecosystemUpkeep?: boolean;
}

/** The Phase 1-4 development test map (part depot, ECO TEST, pack-raid area). */
export const TEST_LEVEL: LevelDef = {
  id: 'test',
  bounds: { minX: -LEVEL.halfSize, maxX: LEVEL.halfSize, minZ: -LEVEL.halfSize, maxZ: LEVEL.halfSize },
  wallHeight: LEVEL.wallHeight,
  playerStart: LEVEL.playerStart,
  zones: LEVEL.zones,
  roads: [LEVEL.road],
  obstacles: LEVEL.obstacles,
  rough: LEVEL.rough,
  enemies: LEVEL.enemies,
  wrecks: LEVEL.wrecks,
  parts: LEVEL.parts,
  batteries: LEVEL.batteries,
  scrap: LEVEL.scrap,
  supplyPoints: LEVEL.supplyPoints,
  reinforcements: LEVEL.reinforcements,
  decals: [{ kind: 'hazard', x: 0, z: -26.3, w: 10, d: 1.2 }],
  junkCount: 90,
  ecosystemUpkeep: true,
};
