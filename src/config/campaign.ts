// Phase 5: the real game map (campaign). Four connected regions, south -> north:
//   1 Junkyard (start) -> 2 Industrial zone -> 3 Upper district -> 4 Central power plant (goal).
// Coordinates in metres, world -Z = screen up (north). Map: x -50..50, z -165..165 (~330 m).
//
//   z -165 +-------------------------------------------------+
//          |  4 POWER PLANT   generators, boss arena, console |  charge 6/s, guardian + escorts
//   z  -85 +--------------------[ gate x=0 ]------------------+  (plant wall, guard post south of it)
//          |  3 UPPER DISTRICT  row-2 blocks / gate post      |
//          |                    plaza (statue, enforcer squad)|
//          |                    row-1 blocks, street barriers |
//   z    5 +--------------------[ gate x=0 ]------------------+  (concrete wall, industrial guard post)
//          |  2 INDUSTRIAL  W: detour | broken walkway(gaps)  |
//          |                C: scrap-heap field (tracks)      |
//          |                E: straight road (wheels)         |
//   z   85 +--------------------[ gate x=0 ]------------------+  (rusty fence)
//          |  1 JUNKYARD   graveyard W | scrappers C | nest E |
//          |               raider packs near the north fence  |
//   z  165 +----------------- start (0, 156) -----------------+
//
// Every route can be walked by a biped; wheels / tracks / thrusters only make some routes faster.

import type { BoxDef, EnemySpawnDef, LevelDef, PropDef, WreckSpawnDef } from './level';

const MIN_X = -50, MAX_X = 50;

const FENCE = 0x5a4a3a;     // junkyard fence
const CONCRETE = 0x5a5f66;  // industrial / upper wall
const PLANT = 0x3a4650;     // power plant wall
const COVER = 0x4b5258;     // tall bullet-blocking cover
const CLEAN = 0x7a828c;     // upper district cover
const UPPER = 0xc6ccd4;     // Phase 6.1: white / silver upper-city blocks (matches the vista screens)
const UPPER2 = 0xa8b0ba;

/** A wall across the whole map at `z` with one opening of `gw` metres centred on `gx`. */
function divider(z: number, gx: number, gw: number, h: number, color: number): BoxDef[] {
  const l0 = MIN_X, l1 = gx - gw / 2, r0 = gx + gw / 2, r1 = MAX_X;
  return [
    { x: (l0 + l1) / 2, z, w: l1 - l0, d: 1.2, h, color },
    { x: (r0 + r1) / 2, z, w: r1 - r0, d: 1.2, h, color },
  ];
}

/** A row of destructible scrap heaps from x0 to x1 (tracks crush through, others go around). */
function debrisRow(z: number, x0: number, x1: number, hp = 30): BoxDef[] {
  const out: BoxDef[] = [];
  const n = Math.max(1, Math.round((x1 - x0) / 2.5));
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) out.push({ x: x0 + w * (i + 0.5), z: z + (i % 2 ? 0.3 : -0.3), w, d: 1.8, h: 1.0 + (i % 3) * 0.2, kind: 'debris', hp });
  return out;
}

/** Gate dressing: frame, two lamps and hazard stripes on both sides of the opening. */
function gateProps(x: number, z: number, w: number): PropDef[] {
  return [
    { kind: 'gate', x, z, w, h: 4.5 },
    { kind: 'lamp', x: x - w / 2 - 2, z: z + 2.5, rot: 0 },
    { kind: 'lamp', x: x + w / 2 + 2, z: z + 2.5, rot: Math.PI },
    { kind: 'lamp', x: x - w / 2 - 2, z: z - 2.5, rot: 0 },
    { kind: 'lamp', x: x + w / 2 + 2, z: z - 2.5, rot: Math.PI },
  ];
}
const gateDecals = (x: number, z: number, w: number) => [
  { kind: 'hazard' as const, x, z: z + 1.4, w, d: 1.2 },
  { kind: 'hazard' as const, x, z: z - 1.4, w, d: 1.2 },
];

// ====================================================================== region 1: JUNKYARD
// Energy-poor: NPCs start at 30-50 % battery, wrecks hold little, raids & competition are common.
// The weak start robot learns by fighting scrappers (basic melee) and the gunner nest (gun arm).

// Phase 6.1 layout (south -> north):
//   start pocket (z 140-165): no hostile within 25 m except the tutorial scrapper ~10 m north.
//   ramp (z 128-142): one armoured lone scrapper (west), one lone gunner (east), before the packs.
//   centre flat (x -2..24, z 104-127): wide open yard for wheels / circle-strafing.
//   west junk alleys (x -27..-9, z 108-128): tight 2.5-3.5 m lanes between tall scrap stacks (bipeds).
//   graveyard (west, rough + low walls + heaps), gunner nest (east), raider packs by the north fence.
const JUNK = 0x5a4a38;      // tall scrap stacks (alleys)

const junkObstacles: BoxDef[] = [
  ...divider(85, 0, 10, 3, FENCE),
  // start pocket (tall junk stacks, block bullets)
  { x: -10, z: 159, w: 4, d: 3, h: 2.4 },
  { x: 13, z: 160, w: 5, d: 3, h: 2.4 },
  { x: -16, z: 146, w: 3, d: 4, h: 2.6 },
  { x: 15, z: 140, w: 3, d: 3, h: 2.2 },
  { x: -6, z: 138, w: 4, d: 1.5, h: 2.2 },          // was a 1.6 m stub
  { x: 7, z: 128, w: 2.5, d: 2.5, h: 2.2 },
  // north yard / fence approach
  { x: -3, z: 104, w: 3, d: 3, h: 2.4 },
  { x: 17, z: 98, w: 2.5, d: 4, h: 2.2 },
  { x: -14, z: 95, w: 4, d: 2, h: 2.2 },
  { x: 9, z: 94, w: 2, d: 2, h: 2.4 },
  { x: -7.5, z: 91, w: 3, d: 1.2, h: 2.2 },
  { x: 42, z: 100, w: 8, d: 1, h: 2.6, color: FENCE },
  { x: -42, z: 96, w: 1, d: 8, h: 2.6, color: FENCE },
  // west junk alleys: tall scrap stacks with narrow lanes (+ one heap and a low pipe inside)
  { x: -22, z: 125, w: 5, d: 2.5, h: 2.6, color: JUNK },
  { x: -13.5, z: 125, w: 5, d: 2.5, h: 2.6, color: JUNK },
  { x: -18, z: 119, w: 6, d: 2, h: 2.8, color: JUNK },
  { x: -25, z: 115, w: 3, d: 5, h: 2.6, color: JUNK },
  { x: -11, z: 114, w: 3, d: 5, h: 2.6, color: JUNK },
  { x: -17, z: 111, w: 5, d: 2, h: 2.6, color: JUNK },
  { x: -22, z: 110, w: 3, d: 3, h: 2.4 },
  { x: -18, z: 115, w: 2, d: 1.8, h: 1.1, kind: 'debris', hp: 30 },
  { x: -20.5, z: 122, w: 0.7, d: 3, h: 0.7, kind: 'low' },
  // gunner nest (east): tall cover with a low-wall front
  { x: 31, z: 133, w: 4, d: 1.2, h: 2.6, color: COVER },
  { x: 39, z: 120, w: 1.2, d: 5, h: 2.6, color: COVER },
  { x: 28, z: 112, w: 4, d: 1.2, h: 2.4, color: COVER },
  { x: 25, z: 128, w: 7, d: 0.7, h: 0.8, kind: 'low' },
  { x: 33, z: 113, w: 0.7, d: 6, h: 0.7, kind: 'low' },
  // graveyard (west): low walls
  { x: -29, z: 131, w: 0.7, d: 8, h: 0.7, kind: 'low' },
  { x: -41, z: 122, w: 8, d: 0.7, h: 0.7, kind: 'low' },
  { x: -21, z: 100, w: 6, d: 0.7, h: 0.6, kind: 'low' },
  // scrap heaps (destructible; tracks crush, thrusters glide over). None inside the centre flat.
  { x: -7, z: 146, w: 2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: -6, z: 131, w: 2.2, d: 2, h: 1.3, kind: 'debris', hp: 35 },
  { x: -13, z: 129, w: 2, d: 1.8, h: 1.0, kind: 'debris', hp: 25 },
  { x: -31, z: 141, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: -38, z: 132, w: 2.2, d: 1.8, h: 1.3, kind: 'debris', hp: 35 },
  { x: -27, z: 120, w: 2, d: 2, h: 1.1, kind: 'debris', hp: 25 },
  { x: -45, z: 111, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: -34, z: 104, w: 2, d: 2, h: 1.0, kind: 'debris', hp: 25 },
  { x: 30, z: 155, w: 2, d: 2, h: 1.1, kind: 'debris', hp: 25 },
  { x: 43, z: 131, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: 24, z: 106, w: 2, d: 2, h: 1.1, kind: 'debris', hp: 25 },
  { x: -41, z: 151, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: 20, z: 92, w: 2.2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
];

const junkEnemies: EnemySpawnDef[] = [
  // Phase 6.1 tutorial: one isolated, wounded, bare scrapper ~10 m north of the start. A one-armed
  // player can beat it; its wreck holds two scrap arms (the first graft). Own faction: no friends.
  { type: 'scrapper', x: 1, z: 146, faction: 'tutorial', hp01: 0.5, armor: 0, battery01: 0.8, loadout: { armL: 'basic_arm', armR: 'basic_arm' } },
  // gentle ramp: two lone robots, each a bit stronger, before the gangs and packs
  { type: 'scrapper', x: -15, z: 133, faction: 'junkLone', battery01: 0.5, hp01: 0.8, armor: 0.35 },
  { type: 'gunner', x: 17, z: 136.5, faction: 'junkLone2', battery01: 0.45, armor: 0.2 },
  // scrapper gang at the edge of the centre flat (basic melee arms)
  { type: 'scrapper', x: -3, z: 122, faction: 'junkA', battery01: 0.4 },
  { type: 'scrapper', x: 4, z: 124, faction: 'junkA', battery01: 0.45 },
  { type: 'scrapper', x: 0, z: 114, faction: 'junkA', battery01: 0.35 },
  // gunner nest (east): the first gun arm
  { type: 'gunner', x: 32, z: 127, faction: 'junkB', battery01: 0.45 },
  { type: 'gunner', x: 36, z: 117, faction: 'junkB', battery01: 0.4, armor: 0.5 },
  { type: 'scrapper', x: 27, z: 122, faction: 'junkB', battery01: 0.4 },
  // scavengers picking over the graveyard / east wrecks (wheels)
  { type: 'scavenger', x: -36, z: 136, faction: 'scavJ1', archetype: 'scavenger', battery01: 0.35 },
  { type: 'scavenger', x: -43, z: 116, faction: 'scavJ2', archetype: 'scavenger', battery01: 0.4 },
  { type: 'scavenger', x: 30, z: 150, faction: 'scavJ3', archetype: 'scavenger', battery01: 0.35 },
  // raider pack A roams the north-west, near the fence gate
  { type: 'raider', x: -20, z: 97, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.45 },
  { type: 'raider', x: -16, z: 98, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.45 },
  { type: 'raider', x: -23, z: 102, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.4 },
  { type: 'raider', x: -25, z: 97, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.4 },
  // raider pack B (3) in the north-east
  { type: 'raider', x: 28, z: 93, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.5 },
  { type: 'raider', x: 31, z: 95, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.45 },
  { type: 'raider', x: 26, z: 96, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.45 },
];

const junkWrecks: WreckSpawnDef[] = [
  // powered-down robots next to the start: no energy left (scarcity)
  { type: 'scrapper', x: -5, z: 150, loadout: {}, battery: 0, scrap: 1 },
  { type: 'gunner', x: 9, z: 151, loadout: {}, battery: 1, scrap: 1 }, // Phase 6.1: no free arm (the tutorial fight gives it)
  // graveyard: stripped wrecks with a little left in them
  { type: 'gunner', x: -34, z: 128, loadout: { armL: 'basic_arm' }, battery: 6, scrap: 2 },
  { type: 'rover', x: -40, z: 142, loadout: { legs: 'legs_wheeled' }, battery: 4, scrap: 2 },
  { type: 'scrapper', x: -28, z: 113, loadout: { armR: 'basic_arm' }, battery: 8, scrap: 2 },
  { type: 'scrapper', x: 23, z: 144, loadout: {}, battery: 3, scrap: 1 },
  { type: 'scrapper', x: 6, z: 100, loadout: {}, battery: 0, scrap: 1 },
];

const junkProps: PropDef[] = [
  ...gateProps(0, 85, 10),
  { kind: 'crates', x: -30, z: 160, w: 4, d: 2.4, h: 2.4, collide: true, color: 0x5a4a38 },
  { kind: 'tank', x: 40, z: 158, w: 4, h: 3.5, collide: true, color: 0x6a5a48 },
  { kind: 'tank', x: 45, z: 145, w: 3, h: 3, collide: true, color: 0x5a4a38 },
  { kind: 'pylon', x: -46, z: 92, w: 1.6, h: 8, collide: true },
  { kind: 'pylon', x: 46, z: 92, w: 1.6, h: 8, collide: true },
  { kind: 'lamp', x: 30, z: 137, rot: Math.PI },
  { kind: 'pipe', x: -38, z: 104, w: 10, d: 0.9, h: 0.5, color: 0x7a5a3a },
  // Phase 6.1 (12.2): upper-city screens showing the white skyline + sanctum the player heads for
  { kind: 'vista', x: 8, z: 140, w: 7, d: 1.4, h: 3, collide: true },
  { kind: 'vista', x: -15, z: 88, w: 7, d: 1.4, h: 3, collide: true },
];

// ====================================================================== region 2: INDUSTRIAL
// Three lanes between the entry yard (z 66-84) and the guard post yard (z 6-24):
//   west  (x -50..-24): S-shaped walkable detour  |  broken walkway with 3 chasms (thruster shortcut)
//   centre(x -12..14) : scrap-heap field, rough ground + debris rows with staggered openings (tracks)
//   east  (x  24..50) : straight road (wheels), watched by rovers.
// Buildings between the lanes: west factory x -24..-12, east warehouse x 14..24 (z 24..66).

const indObstacles: BoxDef[] = [
  ...divider(5, 0, 10, 3.2, CONCRETE),
  // west lane split: pipe-rack wall between detour (west) and the broken walkway (east)
  { x: -37, z: 45, w: 1, d: 38, h: 2.6, color: CONCRETE },
  // broken walkway: chasms across the whole walkway (thruster only)
  { x: -30.25, z: 56, w: 12.5, d: 4, h: 0, kind: 'gap' },
  { x: -30.25, z: 45, w: 12.5, d: 4, h: 0, kind: 'gap' },
  { x: -30.25, z: 34, w: 12.5, d: 4, h: 0, kind: 'gap' },
  // west detour: zigzag walls (S-curve)
  { x: -46, z: 56, w: 8, d: 1, h: 2.6, color: CONCRETE },
  { x: -41.5, z: 46, w: 8, d: 1, h: 2.6, color: CONCRETE },
  { x: -46, z: 36, w: 8, d: 1, h: 2.6, color: CONCRETE },
  { x: -44, z: 29, w: 3, d: 0.7, h: 0.8, kind: 'low' },
  // centre: scrap-heap field (openings alternate west / east)
  ...debrisRow(58, -8.5, 14),
  ...debrisRow(49, -12, 10.5),
  ...debrisRow(40, -8.5, 14),
  ...debrisRow(31, -12, 10.5),
  // east lane: side cover off the road
  { x: 28, z: 47, w: 2, d: 3, h: 2.2, color: COVER },
  { x: 46, z: 40, w: 2, d: 2, h: 2.0, color: COVER },
  // entry yard cover
  { x: -6, z: 74, w: 3, d: 1.2, h: 2.2 },
  // Phase 6.1: container chicane in the west entry yard (tight lanes next to the conveyor)
  { x: -20, z: 74, w: 6, d: 1.5, h: 2.6, color: COVER },
  { x: -14, z: 69.5, w: 1.5, d: 3, h: 2.6, color: COVER },
  { x: 20, z: 76, w: 2, d: 2, h: 2.0 },
  // guard post before the upper district wall
  { x: -6, z: 15, w: 5, d: 0.7, h: 0.8, kind: 'low' },
  { x: 6, z: 15, w: 5, d: 0.7, h: 0.8, kind: 'low' },
  { x: -13, z: 11, w: 2, d: 2, h: 2.2, color: COVER },
  { x: 13, z: 11, w: 2, d: 2, h: 2.2, color: COVER },
  { x: 0, z: 20, w: 3, d: 1.2, h: 2.2, color: COVER },
  { x: -9, z: 23, w: 2, d: 1.8, h: 1.1, kind: 'debris', hp: 30 },
  { x: 9, z: 23, w: 2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: -24, z: 16, w: 2.5, d: 2.5, h: 2.2 },
];

const indEnemies: EnemySpawnDef[] = [
  // workers (tracked crushers) in the entry yard and the heap field: resource fights with scavengers
  { type: 'worker', x: -26, z: 72, faction: 'indWork', battery01: 0.55 },
  { type: 'worker', x: -12, z: 79, faction: 'indWork', battery01: 0.5 },
  { type: 'worker', x: 0, z: 53, faction: 'indWork', battery01: 0.55 },
  { type: 'worker', x: 5, z: 36, faction: 'indWork', battery01: 0.5 },
  { type: 'worker', x: -6, z: 44, faction: 'indWork', battery01: 0.6 },
  { type: 'scavenger', x: 9, z: 73, faction: 'scavI', archetype: 'scavenger', battery01: 0.45 },
  // west scrap gang in the detour (thruster + autocannon, rivet-gun scout). Phase 6: no lasers below the upper district
  { type: 'gunner', x: -44, z: 51, faction: 'indWest', battery01: 0.6 },
  { type: 'hopper', x: -42, z: 41, faction: 'indWest', battery01: 0.6 },
  { type: 'sentinel', x: -46, z: 31, faction: 'indWest', battery01: 0.6, loadout: { armR: 'gun_arm' } },
  // facility guards: road patrol (wheels) and the guard post at the upper district gate
  { type: 'rover', x: 37, z: 58, faction: 'indGuard', battery01: 0.65 },
  { type: 'rover', x: 38, z: 32, faction: 'indGuard', battery01: 0.65 },
  { type: 'gunner', x: 28, z: 43, faction: 'indGuard', battery01: 0.65 },
  { type: 'gunner', x: -4, z: 12, faction: 'indGuard', battery01: 0.7 },
  { type: 'gunner', x: 5, z: 11, faction: 'indGuard', battery01: 0.7 },
  { type: 'gunner', x: 0, z: 9, faction: 'indGuard', battery01: 0.7, loadout: { armR: 'blaster_arm' } }, // Phase 6: autocannon post (was a laser lancer)
  { type: 'juggernaut', x: -18, z: 13, faction: 'indGuard', battery01: 0.7 },
];

const indWrecks: WreckSpawnDef[] = [
  { type: 'worker', x: 11, z: 69, loadout: { armL: 'basic_arm' }, battery: 10, scrap: 4 },
  { type: 'worker', x: 8, z: 44, loadout: { legs: 'legs_tracked' }, battery: 6, scrap: 3 },
  { type: 'rover', x: 44, z: 50, loadout: { armR: 'gun_arm', legs: 'legs_wheeled' }, battery: 12, scrap: 3 },
  { type: 'hopper', x: -48, z: 62, loadout: { legs: 'legs_thruster' }, battery: 8, scrap: 2 },
];

const indProps: PropDef[] = [
  ...gateProps(0, 5, 10),
  { kind: 'factory', x: -18, z: 45, w: 12, d: 42, h: 7, collide: true },
  { kind: 'warehouse', x: 19, z: 45, w: 10, d: 42, h: 6, collide: true },
  // energy pipes: on the walkway wall and along the upper district wall
  { kind: 'pipe', x: -37, z: 45, w: 38, d: 0.8, h: 3.1, rot: Math.PI / 2 },
  { kind: 'pipe', x: -27.5, z: 5, w: 44, d: 0.9, h: 3.7 },
  { kind: 'pipe', x: 27.5, z: 5, w: 44, d: 0.9, h: 3.7 },
  // broken walkway floor plates between the chasms
  { kind: 'grating', x: -30.25, z: 61, w: 12, d: 6 },
  { kind: 'grating', x: -30.25, z: 50.5, w: 12, d: 7 },
  { kind: 'grating', x: -30.25, z: 39.5, w: 12, d: 7 },
  { kind: 'grating', x: -30.25, z: 29, w: 12, d: 6 },
  // entry yard
  { kind: 'conveyor', x: -32, z: 78, w: 14, d: 1.4, collide: true },
  { kind: 'crates', x: -44, z: 80, w: 4, d: 3, h: 2.4, collide: true },
  { kind: 'crates', x: 12, z: 80, w: 3.6, d: 2.4, h: 2.4, collide: true },
  { kind: 'tank', x: 46, z: 79, w: 4, h: 5, collide: true },
  { kind: 'tank', x: 46, z: 71, w: 3.5, h: 4, collide: true },
  { kind: 'pylon', x: -47, z: 68, w: 1.6, h: 9, collide: true },
  // road side
  { kind: 'tank', x: 27, z: 60, w: 4, h: 5, collide: true },
  { kind: 'tank', x: 27, z: 33, w: 4, h: 5, collide: true },
  { kind: 'crates', x: 47, z: 55, w: 2.4, d: 4, h: 2.4, collide: true },
  { kind: 'crates', x: 47, z: 27, w: 2.4, d: 3.6, h: 2.4, collide: true },
  { kind: 'pylon', x: 47, z: 64, w: 1.6, h: 9, collide: true },
  { kind: 'lamp', x: 30.5, z: 72, rot: 0 },
  { kind: 'lamp', x: 30.5, z: 20, rot: 0 },
  // guard post yard
  { kind: 'tank', x: -42, z: 13, w: 5, h: 6, collide: true },
  { kind: 'tank', x: 46, z: 12, w: 4, h: 5, collide: true },
  { kind: 'banner', x: -9, z: 8, w: 1.2, h: 4.5, color: 0x8a9aaa },
  { kind: 'banner', x: 9, z: 8, w: 1.2, h: 4.5, color: 0x8a9aaa },
  { kind: 'vista', x: 24, z: 9, w: 7, d: 1.4, h: 3, collide: true },
];

// ====================================================================== region 3: UPPER DISTRICT
// Orderly blocks of the energy-monopoly class. One disciplined guard faction (upGuard) with
// shields, lasers, blasters; plenty of (finite) batteries. Street barriers are chokepoints with
// cover; the plaza is open ground for fights against many.

const upObstacles: BoxDef[] = [
  ...divider(-85, 0, 10, 4, PLANT),
  // street barriers south of row 1 (openings in the middle of each street)
  { x: -23, z: -9, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: -10, z: -9, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 10, z: -9, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 23, z: -9, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: -46, z: -9, w: 8, d: 0.7, h: 0.8, kind: 'low' },
  { x: 46, z: -9, w: 8, d: 0.7, h: 0.8, kind: 'low' },
  { x: -16.5, z: -4, w: 2, d: 1.2, h: 1.8, color: CLEAN },
  { x: 16.5, z: -4, w: 2, d: 1.2, h: 1.8, color: CLEAN },
  // Phase 6.1: street cover between the row-1 blocks (the plaza stays wide open for wheels)
  { x: -12, z: -24, w: 1.2, d: 3, h: 2.2, color: CLEAN },
  { x: 12, z: -24, w: 1.2, d: 3, h: 2.2, color: CLEAN },
  { x: -21, z: -17, w: 2, d: 2, h: 2.2, color: CLEAN },
  { x: 21, z: -17, w: 2, d: 2, h: 2.2, color: CLEAN },
  // plaza cover
  { x: -14, z: -36, w: 3, d: 1.2, h: 2.0, color: CLEAN },
  { x: 14, z: -36, w: 3, d: 1.2, h: 2.0, color: CLEAN },
  { x: -10, z: -51, w: 1.2, d: 3, h: 2.0, color: CLEAN },
  { x: 10, z: -51, w: 1.2, d: 3, h: 2.0, color: CLEAN },
  { x: -27, z: -44, w: 2, d: 2, h: 2.0, color: CLEAN },
  { x: 27, z: -44, w: 2, d: 2, h: 2.0, color: CLEAN },
  { x: -38, z: -36, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 38, z: -52, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  // north gate post (in front of the power plant wall)
  { x: -8, z: -77, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 8, z: -77, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: -15, z: -80, w: 2, d: 2, h: 2.4, color: CLEAN },
  { x: 15, z: -80, w: 2, d: 2, h: 2.4, color: CLEAN },
];

const upEnemies: EnemySpawnDef[] = [
  // west street squad
  { type: 'warden', x: -16, z: -16, faction: 'upGuard', battery01: 0.85 },
  { type: 'warden', x: -18, z: -23, faction: 'upGuard', battery01: 0.85 },
  { type: 'sentinel', x: -15, z: -30, faction: 'upGuard', battery01: 0.9 },
  // east street squad
  { type: 'warden', x: 16, z: -16, faction: 'upGuard', battery01: 0.85 },
  { type: 'warden', x: 18, z: -23, faction: 'upGuard', battery01: 0.85 },
  { type: 'lancer', x: 15, z: -30, faction: 'upGuard', battery01: 0.9 },
  // plaza: enforcer-led squad
  { type: 'enforcer', x: 0, z: -51, faction: 'upGuard', battery01: 0.9 },
  { type: 'warden', x: -6, z: -48, faction: 'upGuard', battery01: 0.85 },
  { type: 'warden', x: 6, z: -48, faction: 'upGuard', battery01: 0.85 },
  { type: 'sentinel', x: 0, z: -56, faction: 'upGuard', battery01: 0.9 },
  // power plant gate post
  { type: 'warden', x: -5, z: -80, faction: 'upGuard', battery01: 0.9 },
  { type: 'warden', x: 5, z: -80, faction: 'upGuard', battery01: 0.9 },
  { type: 'hopper', x: -11, z: -75, faction: 'upGuard', battery01: 0.9 },
  { type: 'sentinel', x: 11, z: -75, faction: 'upGuard', battery01: 0.9 },
  // a lone scavenger living off the guards' leftovers
  { type: 'scavenger', x: -46, z: -42, faction: 'scavU', archetype: 'scavenger', battery01: 0.6 },
];

const upWrecks: WreckSpawnDef[] = [
  { type: 'warden', x: -31, z: -41, loadout: { armL: 'shield_arm' }, battery: 25, scrap: 4 },
  { type: 'sentinel', x: 45, z: -47, loadout: { armR: 'laser_arm', legs: 'legs_thruster' }, battery: 20, scrap: 3 },
  { type: 'warden', x: -46, z: -62, loadout: { armR: 'blaster_arm' }, battery: 18, scrap: 3 }, // Phase 6: was a 2nd laser wreck
];

const upProps: PropDef[] = [
  ...gateProps(0, -85, 10),
  // row 1 blocks
  { kind: 'block', x: -34, z: -20, w: 16, d: 16, h: 9, collide: true, color: UPPER },
  { kind: 'block', x: 0, z: -20, w: 14, d: 16, h: 11, collide: true, color: UPPER },
  { kind: 'block', x: 34, z: -20, w: 16, d: 16, h: 9, collide: true, color: UPPER },
  // row 2 blocks
  { kind: 'block', x: -30, z: -66, w: 22, d: 14, h: 10, collide: true, color: UPPER2 },
  { kind: 'block', x: 30, z: -66, w: 22, d: 14, h: 10, collide: true, color: UPPER2 },
  // plaza statue (the old founder robot)
  { kind: 'statue', x: 0, z: -42, w: 4, d: 4, h: 6, collide: true },
  // checkpoint booths & banners of the monopoly guard
  { kind: 'block', x: -16.5, z: 1, w: 3, d: 3, h: 3, collide: true, color: UPPER },
  { kind: 'block', x: 16.5, z: 1, w: 3, d: 3, h: 3, collide: true, color: UPPER },
  { kind: 'banner', x: -7.5, z: -12, w: 1.4, h: 6, color: 0xd0d6e0 },
  { kind: 'banner', x: 7.5, z: -12, w: 1.4, h: 6, color: 0xd0d6e0 },
  { kind: 'banner', x: -19, z: -58, w: 1.4, h: 6, color: 0xd0d6e0 },
  { kind: 'banner', x: 19, z: -58, w: 1.4, h: 6, color: 0xd0d6e0 },
  { kind: 'lamp', x: -21, z: -30, rot: 0 },
  { kind: 'lamp', x: 21, z: -30, rot: Math.PI },
  { kind: 'lamp', x: -21, z: -56, rot: 0 },
  { kind: 'lamp', x: 21, z: -56, rot: Math.PI },
  { kind: 'lamp', x: -42, z: -45, rot: 0 },
  { kind: 'lamp', x: 42, z: -45, rot: Math.PI },
  { kind: 'pipe', x: -27.5, z: -85, w: 44, d: 1.0, h: 4.5 },
  { kind: 'pipe', x: 27.5, z: -85, w: 44, d: 1.0, h: 4.5 },
  { kind: 'pylon', x: -47, z: -78, w: 1.6, h: 10, collide: true },
  { kind: 'pylon', x: 47, z: -78, w: 1.6, h: 10, collide: true },
];

// ====================================================================== region 4: POWER PLANT
// Generator hall with a recharge field (6/s: use every weapon freely), a pillar ring around the
// boss arena, the temporary guardian with two escorts, and the central console (goal) at the back.

const plantObstacles: BoxDef[] = [
  { x: -9, z: -95, w: 2, d: 2, h: 2.4, color: PLANT },
  { x: 9, z: -95, w: 2, d: 2, h: 2.4, color: PLANT },
  // arena pillar ring around (0, -128)
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    return { x: Math.round(Math.cos(a) * 14 * 10) / 10, z: Math.round((-128 + Math.sin(a) * 14) * 10) / 10, w: 1.8, d: 1.8, h: 3.2, color: PLANT };
  }),
  // console dais rails
  { x: -6, z: -151, w: 4, d: 0.7, h: 0.8, kind: 'low' },
  { x: 6, z: -151, w: 4, d: 0.7, h: 0.8, kind: 'low' },
];

const plantEnemies: EnemySpawnDef[] = [
  { type: 'sentinel', x: -14, z: -98, faction: 'plantGuard', battery01: 1 },
  { type: 'sentinel', x: 14, z: -98, faction: 'plantGuard', battery01: 1 },
  { type: 'guardian', x: 0, z: -131, faction: 'plantGuard', battery01: 1 },
  { type: 'warden', x: -7, z: -136, faction: 'plantGuard', battery01: 1 },
  { type: 'lancer', x: 7, z: -136, faction: 'plantGuard', battery01: 1 },
];

const plantProps: PropDef[] = [
  { kind: 'generator', x: -32, z: -106, w: 8, h: 9, collide: true },
  { kind: 'generator', x: 32, z: -106, w: 8, h: 9, collide: true },
  { kind: 'generator', x: -32, z: -146, w: 8, h: 9, collide: true },
  { kind: 'generator', x: 32, z: -146, w: 8, h: 9, collide: true },
  // overhead feed lines to the centre
  { kind: 'pipe', x: -21, z: -106, w: 14, d: 1.0, h: 6 },
  { kind: 'pipe', x: 21, z: -106, w: 14, d: 1.0, h: 6 },
  { kind: 'pipe', x: -21, z: -146, w: 14, d: 1.0, h: 6 },
  { kind: 'pipe', x: 21, z: -146, w: 14, d: 1.0, h: 6 },
  { kind: 'console', x: 0, z: -157, w: 5, d: 1.6, h: 1.1, collide: true },
  { kind: 'pylon', x: -46, z: -126, w: 1.6, h: 11, collide: true },
  { kind: 'pylon', x: 46, z: -126, w: 1.6, h: 11, collide: true },
  { kind: 'pylon', x: -46, z: -160, w: 1.6, h: 11, collide: true },
  { kind: 'pylon', x: 46, z: -160, w: 1.6, h: 11, collide: true },
  { kind: 'lamp', x: -8, z: -150, rot: 0 },
  { kind: 'lamp', x: 8, z: -150, rot: Math.PI },
  { kind: 'lamp', x: -20, z: -92, rot: 0 },
  { kind: 'lamp', x: 20, z: -92, rot: Math.PI },
  // Phase 6.1 (12.2): the upper city + refinery sanctum beyond the north edge (no collision). Not
  // visible from the 45 deg gameplay camera; kept for an intro / ending shot.
  { kind: 'skyline', x: 0, z: -205, w: 110 },
];

// ====================================================================== the level

export const CAMPAIGN_LEVEL: LevelDef = {
  id: 'campaign',
  bounds: { minX: MIN_X, maxX: MAX_X, minZ: -165, maxZ: 165 },
  wallHeight: 3.5,
  playerStart: { x: 0, z: 156 },
  zones: [
    // region floors (label sits at the north edge, i.e. next to the exit gate)
    { id: 'c_junk', x: 0, z: 125, w: 100, d: 80, color: 0x3a3226 },
    { id: 'c_ind', x: 0, z: 45, w: 100, d: 80, color: 0x2a3034 },
    { id: 'c_upper', x: 0, z: -40, w: 100, d: 90, color: 0x30343c },
    { id: 'c_plant', x: 0, z: -125, w: 100, d: 80, color: 0x1c2a30 },
    // landmark labels
    { id: 'c_startPlate', x: 3.5, z: 152, w: 8, d: 2, color: 0, small: true },
    { id: 'c_grave', x: -36, z: 146, w: 8, d: 4, color: 0, small: true },
    { id: 'c_nest', x: 32, z: 136, w: 8, d: 4, color: 0, small: true },
    { id: 'c_pack', x: -21, z: 104, w: 8, d: 4, color: 0, small: true },
    { id: 'c_alley', x: -18, z: 130, w: 8, d: 4, color: 0, small: true },
    { id: 'c_yard', x: -4, z: 82, w: 8, d: 4, color: 0, small: true },
    { id: 'c_detour', x: -43.5, z: 66, w: 8, d: 4, color: 0, small: true },
    { id: 'c_walk', x: -30.5, z: 66, w: 8, d: 4, color: 0, small: true },
    { id: 'c_heap', x: 1, z: 66, w: 8, d: 4, color: 0, small: true },
    { id: 'c_road', x: 37, z: 84, w: 8, d: 4, color: 0, small: true },
    { id: 'c_post', x: 0, z: 26, w: 8, d: 4, color: 0, small: true },
    { id: 'c_street', x: 0, z: 2, w: 8, d: 4, color: 0, small: true },
    { id: 'c_plaza', x: 0, z: -32, w: 8, d: 4, color: 0, small: true },
    { id: 'c_plantGate', x: 0, z: -70, w: 8, d: 4, color: 0, small: true },
    { id: 'c_arena', x: 0, z: -110, w: 8, d: 4, color: 0, small: true },
    { id: 'c_console', x: 0, z: -147, w: 8, d: 4, color: 0, small: true },
  ],
  roads: [{ x: 37, z: 45, w: 12, d: 76 }],
  obstacles: [...junkObstacles, ...indObstacles, ...upObstacles, ...plantObstacles],
  rough: [
    { x: -34, z: 128, w: 14, d: 22 },   // junkyard graveyard
    { x: 1, z: 44.5, w: 26, d: 37 },    // industrial scrap-heap field
    { x: -45, z: 46, w: 9, d: 18 },     // Phase 6.1: scrap-strewn west detour
    { x: -36, z: 71, w: 10, d: 6 },     // Phase 6.1: entry yard spill by the conveyor
  ],
  enemies: [...junkEnemies, ...indEnemies, ...upEnemies, ...plantEnemies],
  wrecks: [...junkWrecks, ...indWrecks, ...upWrecks],
  parts: [
    { id: 'scrap_plate', x: 3.5, z: 153.5 },
    { id: 'basic_arm', x: -37, z: 125 },   // rusty spare in the graveyard
  ],
  batteries: [
    // junkyard: sparse
    { x: 0, z: 123, amount: 15 },
    { x: -42, z: 138, amount: 10 },
    { x: 37, z: 125, amount: 15 },
    { x: 8, z: 93, amount: 12 },
    // industrial
    { x: -44, z: 74, amount: 15 },
    { x: 30, z: 70, amount: 20 },
    { x: -30, z: 50.5, amount: 30 },   // walkway island (thruster reward)
    { x: 46, z: 22, amount: 20 },
    { x: -20, z: 20, amount: 20 },
    { x: -46, z: 41, amount: 15 },
    // upper district: rich, but finite
    { x: -46, z: -14, amount: 25 },
    { x: 46, z: -30, amount: 25 },
    { x: -22, z: -45, amount: 20 },
    { x: 22, z: -40, amount: 20 },
    { x: -30, z: -78, amount: 25 },
    { x: 30, z: -78, amount: 25 },
  ],
  scrap: [
    { x: -30, z: 116, amount: 3 },
    { x: 25, z: 152, amount: 3 },
    { x: -30, z: 39.5, amount: 5 },    // walkway island
    { x: 8, z: 27, amount: 4 },
    { x: -46, z: 27, amount: 4 },
    { x: 46, z: -14, amount: 5 },
    { x: -16, z: -56, amount: 5 },
    { x: 20, z: -82, amount: 5 },
    { x: -16, z: -100, amount: 6 },
    { x: 16, z: -100, amount: 6 },
  ],
  supplyPoints: [],
  reinforcements: { points: [], types: [] },
  decals: [...gateDecals(0, 85, 10), ...gateDecals(0, 5, 10), ...gateDecals(0, -85, 10), { kind: 'hazard', x: 0, z: -152.5, w: 8, d: 1 }],
  junkCount: 260,
  props: [...junkProps, ...indProps, ...upProps, ...plantProps],
  regions: [
    { id: 'c_junk', rect: { x: 0, z: 125, w: 100, d: 80 }, exit: { x: 0, z: 85 } },
    { id: 'c_ind', rect: { x: 0, z: 45, w: 100, d: 80 }, exit: { x: 0, z: 5 } },
    { id: 'c_upper', rect: { x: 0, z: -40, w: 100, d: 90 }, exit: { x: 0, z: -85 } },
    { id: 'c_plant', rect: { x: 0, z: -125, w: 100, d: 80 }, exit: { x: 0, z: -155 }, charge: 6 },
  ],
  goal: { x: 0, z: -155, radius: 2.5 },
  ecosystemUpkeep: false,
};
