// Phase 5 / Phase 7: the real game map (campaign). Four connected regions, south -> north:
//   1 Slum (start) -> 2 Industrial zone -> 3 Upper city -> 4 Central refining sanctum (goal).
// Coordinates in metres, world -Z = screen up (north). Map: x -50..50, z -170..250 (100 x 420 m).
//
//   z -170 +--------------------------------------------------+
//          |  4 SANCTUM  furnace (0,-161) / balcony (final boss) |  charge 6/s
//          |    W: hook rail, disassembly, core lift  E: plate   |  final arena z -117..-148 (pillar ring)
//          |       + conduits, remains belts    presses + line   |  screen wall + gate z -117
//          |                                                    |  royal-guard hall z -106..-117
//          |               approach colonnade z -86..-106       |
//   z  -85 +---------------[ arch gate x=0 ]-------------------+
//          |  3 UPPER CITY  towers / gate post (z -64..-84)     |
//          |   plaza: monument, fountains, colonnades (z -36..-60)
//          |   terraces + colonnaded boulevard (z -10..-32)     |
//   z    5 +---------------[ gate x=0 ]-------------------------+
//          |  2 INDUSTRIAL  mid-boss checkpoint arena (z 5..27, Purge Captain) |
//          |   W: detour | broken walkway  C: heap field + crane  |
//          |   E: transport road + crane, smelter, presses, belts |
//   z   85 +---------------[ gate x=0 ]-------------------------+
//          |  1 SLUM  checkpoint (z 86..106, towers, guards, truck)|
//          |   W: danger alleys (thug gangs)  E: open yard (raiders)| z 108..146
//          |   W: living quarter + commons    E: scrap market      | z 150..200 | truck lane x 40-50
//          |   SW: outer junkyard  C: START (0,241)  SE: purge site | z 205..250
//   z  250 +--------------------------------------------------+
//
// Every route can be walked by a biped; wheels / tracks / thrusters only make some routes faster.
// Phase 7: the slum is a lived-in city, not an arena: most robots there are residents / mechanics
// who never start a fight; thugs (danger alleys), raiders (outer yards) and guards (checkpoint) are
// the hostile ones. No respawns.

import type { BoxDef, EnemySpawnDef, LevelDef, PropDef, WreckSpawnDef } from './level';

const MIN_X = -50, MAX_X = 50;
const MIN_Z = -170, MAX_Z = 250;
const PI = Math.PI;

const CONCRETE = 0x5a5f66;  // industrial wall
const CHECK = 0x6e7276;     // checkpoint concrete (tidier than the slum)
const COVER = 0x4b5258;     // tall bullet-blocking cover
const CLEAN = 0xc4cad2;     // upper city cover
const UPPER = 0xc6ccd4;     // white / silver upper-city blocks
const SANCT = 0xe2e5ea;     // sanctum white
const JUNK = 0x5a4a38;      // tall scrap stacks

/** A wall across the whole map at `z` with one opening of `gw` metres centred on `gx`. */
function divider(z: number, gx: number, gw: number, h: number, color: number): BoxDef[] {
  const l0 = MIN_X, l1 = gx - gw / 2, r0 = gx + gw / 2, r1 = MAX_X;
  return [
    { x: (l0 + l1) / 2, z, w: l1 - l0, d: 1.2, h, color },
    { x: (r0 + r1) / 2, z, w: r1 - r0, d: 1.2, h, color },
  ];
}

/** A wall across the map at `z` with several openings [x0, x1]. */
function wallWithGaps(z: number, gaps: [number, number][], h: number, color: number): BoxDef[] {
  const out: BoxDef[] = [];
  let x = MIN_X;
  for (const [g0, g1] of [...gaps, [MAX_X, MAX_X] as [number, number]]) {
    if (g0 > x) out.push({ x: (x + g0) / 2, z, w: g0 - x, d: 1.2, h, color });
    x = g1;
  }
  return out;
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
    { kind: 'lamp', x: x + w / 2 + 2, z: z + 2.5, rot: PI },
    { kind: 'lamp', x: x - w / 2 - 2, z: z - 2.5, rot: 0 },
    { kind: 'lamp', x: x + w / 2 + 2, z: z - 2.5, rot: PI },
  ];
}
const gateDecals = (x: number, z: number, w: number) => [
  { kind: 'hazard' as const, x, z: z + 1.4, w, d: 1.2 },
  { kind: 'hazard' as const, x, z: z - 1.4, w, d: 1.2 },
];

/** A block of scrap huts filling the rect x0..x1 / z0..z1 (collides as one block). */
function huts(x0: number, x1: number, z0: number, z1: number, h: number, color?: number): PropDef {
  return { kind: 'shacks', x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h, collide: true, color };
}

/**
 * Phase 8: pale edge highlights on plain solid cover boxes (readability in the dark regions). Junk
 * stacks (no colour / JUNK: built as scrap piles by game/level.ts) keep their own silhouette.
 */
function caps(list: BoxDef[]): PropDef[] {
  return list.filter((o) => !o.kind && o.color !== undefined && o.color !== JUNK && o.w <= 8 && o.d <= 8)
    .map((o) => ({ kind: 'coverCap', x: o.x, z: o.z, w: o.w, d: o.d, h: o.h }));
}

/** Chat circle: robots standing around (x, z) facing its centre. */
function chatAround(x: number, z: number, r: number, n: number, a0 = 0): { x: number; z: number; yaw: number }[] {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * PI * 2;
    const px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
    out.push({ x: px, z: pz, yaw: Math.atan2(x - px, z - pz) });
  }
  return out;
}

/** Residents / mechanics / vigilantes of the slum share one faction (they help each other). */
const SLUM = 'slum';
const at = (s: { x: number; z: number; yaw?: number }) => ({ x: s.x, z: s.z, spot: s });

// ====================================================================== region 1: SLUM
// Energy-poor and crowded. South -> north:
//   z 205-250  start pocket (centre) | outer junkyard, heap field + open flat (SW) | purge site (SE)
//   z 150-200  living quarter + commons (W)  | scrap market & workshops (E) | truck lane x 40-50
//   z 108-146  danger alleys (W, thug gangs) | open collection yard (E, raider pack)
//   z  86-106  checkpoint (tidy concrete, towers, guards, parked collection truck)

// ---------------------------------------------------------------- start pocket + outer junkyard
const startObstacles: BoxDef[] = [
  { x: -10, z: 244, w: 4, d: 3, h: 2.4 },
  { x: 13, z: 245, w: 5, d: 3, h: 2.4 },
  { x: -16, z: 231, w: 3, d: 4, h: 2.6 },
  { x: -6, z: 223, w: 4, d: 1.5, h: 2.2 },
  { x: -7, z: 231.5, w: 2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: 6, z: 214, w: 2.5, d: 2.5, h: 2.2 },
];

const outerObstacles: BoxDef[] = [
  // heap field (x -33..-15): destructible heaps (tracks crush, thrusters glide), graveyard low walls
  { x: -18, z: 240, w: 2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: -27, z: 245, w: 2.2, d: 2, h: 1.3, kind: 'debris', hp: 35 },
  { x: -22, z: 233, w: 2, d: 1.8, h: 1.0, kind: 'debris', hp: 25 },
  { x: -30, z: 221, w: 2.2, d: 1.8, h: 1.3, kind: 'debris', hp: 35 },
  { x: -17, z: 222, w: 2, d: 2, h: 1.1, kind: 'debris', hp: 25 },
  { x: -26, z: 213, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: -31, z: 236, w: 2, d: 2, h: 1.0, kind: 'debris', hp: 25 },
  { x: -21, z: 249, w: 2, d: 1.6, h: 1.0, kind: 'debris', hp: 25 },
  { x: -24, z: 208, w: 2.2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: -33, z: 240, w: 0.7, d: 8, h: 0.7, kind: 'low' },
  { x: -41, z: 222, w: 8, d: 0.7, h: 0.7, kind: 'low' },
  { x: -20, z: 216, w: 4, d: 3, h: 2.6, color: JUNK },
  // open flat (x -50..-34): only tall junk mountains along the outer wall
  { x: -47, z: 246, w: 4, d: 4, h: 3.0, color: JUNK },
  { x: -47.5, z: 208, w: 3, d: 5, h: 2.8, color: JUNK },
  { x: -46, z: 228, w: 3, d: 3, h: 2.4 },
];

// ---------------------------------------------------------------- living quarter (x -50..11, z 150..200)
// columns A -49.5..-41.5 | a1 | B -38..-30 | L1 main lane -30..-26 | C -26..-17 | a2 | D -13..-5 | a3 | E -1.5..7
// rows r1 189.5..198 | alley | r2 177.5..186 | street s2 173.5..177.5 | r3 165..173.5 | alley | r4 152.5..161.5
// commons square = L1 + C + a2 over r2..r3 (x -30..-13, z 165..186)
const livingProps: PropDef[] = [
  // Phase 10A: the NW block is a stacked tenement against the outer wall (same footprint)
  { kind: 'tenements', x: -45.5, z: 193.75, w: 8, d: 8.5, h: 8.5, collide: true }, huts(-49.5, -41.5, 177.5, 186, 3.3), huts(-49, -41.5, 165, 173.5, 3.8),
  huts(-38, -30, 190, 198, 3.4), huts(-38, -30.5, 177.5, 186, 4.0), huts(-37.5, -30, 165, 173.5, 3.2), huts(-38, -30, 152.5, 161.5, 3.6),
  { kind: 'tenements', x: -21.5, z: 193.5, w: 9, d: 8, h: 7.5, collide: true }, huts(-26, -17.5, 152.5, 161, 3.4),
  // Phase 10A: the shared repair workshop opens onto the commons (front -X; same footprint as the old huts)
  huts(-13, -5, 189.5, 198, 3.3), { kind: 'workshop', x: -9.25, z: 181.75, w: 8.5, d: 7.5, h: 4.2, rot: -PI / 2, collide: true }, huts(-12.5, -5, 165, 173.5, 3.5), huts(-13, -5, 152.5, 161.5, 3.2),
  huts(-1.5, 7, 177.5, 185.5, 3.4), huts(-1, 7, 165.5, 173.5, 3.7), huts(-1.5, 6.5, 152.5, 161.5, 3.3),
  // connected roofs: overhead walkways across the alleys (no collision, fade when they hide you)
  { kind: 'walkway', x: -39.75, z: 181.5, w: 5.5, h: 3.4 },
  { kind: 'walkway', x: -28, z: 193.5, w: 6, h: 3.5 },
  { kind: 'walkway', x: -15, z: 194, w: 6, h: 3.4 },
  { kind: 'walkway', x: -9, z: 175.5, w: 6, h: 3.4, rot: PI / 2 },
  { kind: 'walkway', x: -3.25, z: 169, w: 5, h: 3.5 },
  { kind: 'walkway', x: -34, z: 163.25, w: 5.5, h: 3.3, rot: PI / 2 },
  // wires and string lights over the lanes
  { kind: 'cables', x: -40, z: 175.5, w: 18, h: 4.4 },
  { kind: 'cables', x: -3, z: 175.5, w: 18, h: 4.5, color: 0xffd890 },
  { kind: 'cables', x: -21.5, z: 175.5, w: 18, h: 4.8, rot: 0.6, color: 0xffb860 },
  { kind: 'cables', x: -39.75, z: 165, w: 12, h: 4.2, rot: PI / 2 },
  { kind: 'cables', x: -3.25, z: 187, w: 12, h: 4.3, rot: PI / 2, color: 0xa0f0c0 },
  { kind: 'cables', x: -28, z: 160, w: 12, h: 4.4, rot: PI / 2 },
  // commons: battery sharing post, shared repair workshop, parts pile, fire barrels
  { kind: 'floor', x: -21.5, z: 175.5, w: 17, d: 21, color: 0x524a3e },
  { kind: 'charger', x: -21.5, z: 171, w: 1.6, d: 1.6, h: 2.8, collide: true },
  { kind: 'bench', x: -14.4, z: 181, w: 2.4, d: 1.1, rot: -PI / 2, collide: true },
  { kind: 'machineArm', x: -15, z: 185, w: 2, d: 2, h: 3.8, collide: true, color: 0x8a7a40 },
  { kind: 'partsPile', x: -27.6, z: 183.5, w: 2.4, d: 2, h: 1.1, collide: true },
  { kind: 'fireBarrel', x: -25, z: 178.5, w: 0.8, d: 0.8, h: 1, collide: true },
  { kind: 'barrels', x: -28.5, z: 167, w: 1.6, d: 1.4, collide: true },
  // scrap yard in the north-west corner (residents pick through it)
  { kind: 'partsPile', x: -46, z: 157, w: 3.2, d: 2.6, h: 1.3, collide: true },
  { kind: 'partsPile', x: -43, z: 153.5, w: 2, d: 1.6, h: 0.9 },
  { kind: 'barrels', x: -48.5, z: 160.5, w: 1.6, d: 1.6, collide: true },
  // south-east entrance yard (E1)
  { kind: 'barrels', x: 5.5, z: 191, w: 2, d: 1.6, collide: true },
  { kind: 'fireBarrel', x: 1, z: 193, w: 0.8, d: 0.8, h: 1, collide: true },
  { kind: 'lamp', x: 9, z: 196, rot: PI, color: 0xffc070 },
  { kind: 'lamp', x: -31, z: 199, rot: 0, color: 0xffc070 },
  // Phase 8: washing lines, more linked roofs and wires, a parts-sorting corner by the scrap yard
  { kind: 'laundry', x: -45.5, z: 187.75, w: 8, h: 3.3 },
  { kind: 'laundry', x: -21.5, z: 187.8, w: 8, h: 3.5 },
  { kind: 'laundry', x: 1.5, z: 187.6, w: 8, h: 3.2 },
  { kind: 'laundry', x: -39.75, z: 194, w: 3.6, h: 3.2, rot: PI / 2 },
  { kind: 'laundry', x: -3.25, z: 157, w: 3.6, h: 3.3, rot: PI / 2 },
  { kind: 'laundry', x: -45, z: 163.3, w: 7, h: 3.4 },
  { kind: 'laundry', x: -9, z: 163.3, w: 7, h: 3.2 },
  { kind: 'laundry', x: -15, z: 157, w: 3.6, h: 3.1, rot: PI / 2 },
  { kind: 'walkway', x: -34, z: 187.75, w: 5, h: 3.6, rot: PI / 2 },
  { kind: 'walkway', x: -9, z: 163.25, w: 5, h: 3.4, rot: PI / 2 },
  { kind: 'walkway', x: -39.75, z: 169, w: 5.5, h: 3.4 },
  { kind: 'cables', x: -45, z: 187.75, w: 9, h: 4.4, color: 0xffc070 },
  { kind: 'cables', x: -21.5, z: 163.3, w: 26, h: 4.6, color: 0xffd890 },
  { kind: 'cables', x: -15, z: 192, w: 12, h: 4.5, rot: PI / 2 },
  { kind: 'sortBench', x: -41.5, z: 152.2, w: 4, d: 1.2, collide: true },
  { kind: 'fireBarrel', x: -38.4, z: 151.2, w: 0.8, d: 0.8, h: 1, collide: true },
  // Phase 10A: salvaged pipe runs between the roofs, over the alleys (no collision)
  { kind: 'slumPipes', x: -39.75, z: 196.5, w: 5.5, h: 4.4 },
  { kind: 'slumPipes', x: -3.25, z: 181, w: 5, h: 4.3, color: 0x5a6a72 },
  { kind: 'slumPipes', x: -15, z: 165.5, w: 6, h: 4.5, rot: PI / 2 },
];

// ---------------------------------------------------------------- scrap market & workshops (x 12..39, z 150..200)
const marketProps: PropDef[] = [
  { kind: 'floor', x: 25.5, z: 175, w: 27, d: 50, color: 0x544c42 },
  // stalls along the market lane (x 23.5..28.5), fronts facing the lane
  { kind: 'stall', x: 21.6, z: 195, w: 3.2, d: 2.2, rot: PI / 2, collide: true },
  { kind: 'stall', x: 21.6, z: 190, w: 3.2, d: 2.2, rot: PI / 2, collide: true },
  { kind: 'stall', x: 21.6, z: 184.5, w: 3.4, d: 2.2, rot: PI / 2, collide: true },
  { kind: 'stall', x: 30.4, z: 194, w: 3.2, d: 2.2, rot: -PI / 2, collide: true },
  { kind: 'stall', x: 30.4, z: 188.5, w: 3.4, d: 2.2, rot: -PI / 2, collide: true },
  { kind: 'stall', x: 30.4, z: 183, w: 3.2, d: 2.2, rot: -PI / 2, collide: true },
  // stock behind the stalls: piles of different parts, sheds
  { kind: 'partsPile', x: 16, z: 194, w: 3, d: 2.4, h: 1.2, collide: true },
  { kind: 'partsPile', x: 16.5, z: 186.5, w: 2.4, d: 2.2, h: 1.0, collide: true },
  // Phase 10A: parts stores (open sheds with sorted salvage racks) instead of two plain hut blocks
  { kind: 'partsStore', x: 15.5, z: 179.5, w: 5, d: 6, h: 3.8, rot: PI / 2, collide: true },
  { kind: 'partsPile', x: 35, z: 196, w: 2.6, d: 2, h: 1.1, collide: true },
  { kind: 'partsStore', x: 36, z: 187, w: 8, d: 6, h: 4.2, rot: -PI / 2, collide: true },
  // workshops (north part): metal cutter, welding benches, an old machine arm, sorting piles
  { kind: 'cutter', x: 17, z: 166, w: 3, d: 1.6, h: 3.3, collide: true },
  { kind: 'partsPile', x: 20, z: 172, w: 2.4, d: 2, h: 1.0, collide: true },
  { kind: 'bench', x: 32, z: 168, w: 2.4, d: 1.1, rot: -PI / 2, collide: true },
  { kind: 'bench', x: 32, z: 162, w: 2.4, d: 1.1, rot: -PI / 2, collide: true },
  { kind: 'machineArm', x: 17, z: 157.5, w: 2.4, d: 2.4, h: 5.5, collide: true },
  { kind: 'partsPile', x: 35.5, z: 155.5, w: 3, d: 2.4, h: 1.2, collide: true },
  // Phase 10A: a repair garage next to the welding bay, open toward the market lane (front -X)
  { kind: 'workshop', x: 36, z: 174.25, w: 7.5, d: 6, h: 4.4, rot: -PI / 2, collide: true },
  huts(12.5, 17, 150.5, 154.5, 3.0),
  { kind: 'barrels', x: 21, z: 152, w: 2, d: 1.4, collide: true },
  { kind: 'cables', x: 26, z: 188, w: 22, h: 4.4, rot: PI / 2, color: 0xffd080 },
  { kind: 'cables', x: 26, z: 164, w: 20, h: 4.6, rot: PI / 2, color: 0xffe0a0 },
  { kind: 'lamp', x: 19.2, z: 176, rot: 0, color: 0xffc070 },
  { kind: 'lamp', x: 28.4, z: 158, rot: PI, color: 0xffc070 },
  // Phase 8: the welding bay over the two benches (canopy, screens, hoist) and a parts-sorting bench
  { kind: 'weldBay', x: 33.2, z: 165, w: 4.4, d: 10, h: 3.4, rot: PI },
  { kind: 'sortBench', x: 23, z: 158.5, w: 4, d: 1.2, collide: true },
  { kind: 'laundry', x: 36, z: 180.5, w: 5.5, h: 3.4 },
  { kind: 'laundry', x: 15, z: 184.5, w: 4.5, h: 3.2 },
];

// ---------------------------------------------------------------- purge site (x 14..50, z 205..250)
// Upper-class troops raided this corner: collapsed huts, abandoned benches, destroyed robots, shards
// and the collection truck's tracks. A few survivors are already picking through it.
const purgeProps: PropDef[] = [
  { kind: 'collapsed', x: 22, z: 221, w: 5, d: 4, h: 1.6, collide: true },
  // Phase 10A: two burnt-out two-storey shells (same footprints as the collapsed huts they replace)
  { kind: 'purgeRuin', x: 34, z: 232, w: 6, d: 4.5, h: 4.5, collide: true },
  { kind: 'purgeRuin', x: 37, z: 214, w: 5, d: 5, h: 3.8, rot: PI / 2, collide: true },
  { kind: 'collapsed', x: 28, z: 245, w: 4, d: 4, h: 1.5, collide: true },
  { kind: 'collapsed', x: 20, z: 209, w: 4.5, d: 3.5, h: 1.6, collide: true },
  { kind: 'shards', x: 29, z: 225, w: 16, d: 16 },
  { kind: 'shards', x: 37, z: 241, w: 10, d: 10 },
  { kind: 'shards', x: 26, z: 210, w: 10, d: 6 },
  { kind: 'bench', x: 26, z: 230, w: 2.4, d: 1.1, rot: 0.3, collide: true },
  { kind: 'bench', x: 31, z: 218, w: 2.2, d: 1.1, rot: -2.6, collide: true },
  { kind: 'partsPile', x: 39.5, z: 225, w: 2, d: 1.6, h: 0.9, collide: true },
  // the collection truck that hauled the bodies away, and its tracks
  { kind: 'truck', x: 45, z: 236, w: 8, d: 2.8, h: 3.4, rot: PI / 2, collide: true },
  { kind: 'tracks', x: 34, z: 229, w: 20, d: 2.4, rot: 0.55 },
  { kind: 'tracks', x: 45, z: 216, w: 22, d: 2.4, rot: PI / 2 },
  // upper-city propaganda screen: the white skyline + the sanctum the player heads for
  { kind: 'vista', x: 12, z: 226, w: 7, d: 1.4, h: 3, collide: true },
];

// ---------------------------------------------------------------- Phase 9 cutscene stage (start pocket)
// Opening / ending happen around the start. VANTAGE_PILE: a high scrap pile against the south fence
// right behind the (13,245) junk stack (they read as one stepped heap); a flung robot lands on its flat
// top slab (y = h) and looks down on the start yard. COLLECTION_LANE: the collection vehicle's path
// from the start yard north (x 0) then east (z 203.5) to the truck lane (x 45) - kept clear of
// colliders, marked with tyre tracks. Dead street lamps (supplyLamp) light up when the supply opens.
export const VANTAGE_PILE = { x: 13, z: 248.25, w: 8, d: 3.5, h: 5 };
export const COLLECTION_LANE = [{ x: 0, z: 247 }, { x: 0, z: 203.5 }, { x: 45, z: 203.5 }, { x: 45, z: 110 }];
const stageProps: PropDef[] = [
  { kind: 'scrapMountain', ...VANTAGE_PILE, collide: true },
  { kind: 'tracks', x: 0, z: 225, w: 42, d: 2.4, rot: PI / 2 },
  { kind: 'tracks', x: 22.5, z: 203.5, w: 45, d: 2.4 },
  { kind: 'supplyLamp', x: -4, z: 243.5, rot: 0 },
  { kind: 'supplyLamp', x: 4, z: 229, rot: PI },
  { kind: 'supplyLamp', x: -4, z: 216, rot: 0 },
  { kind: 'supplyLamp', x: 4.2, z: 207, rot: PI },
  { kind: 'supplyLamp', x: 16, z: 200.8, rot: PI / 2 },
  { kind: 'supplyLamp', x: 30, z: 206.2, rot: -PI / 2 },
  { kind: 'supplyLamp', x: 10.4, z: 244.8, h: 4.6, rot: PI },
];

// ---------------------------------------------------------------- danger alleys (x -50..-4, z 108..146)
// Taller, darker blocks with 4 m lanes (x -44 / -31 / -18.5 / -6, z 139 / 127 / 115), two gang yards.
// (4 m: narrow for the camera, but wide enough for the NPC nav grid's 0.6 m clearance.)
const ALLEY = 0x4a4038;
const alleyProps: PropDef[] = [
  huts(-50, -46, 141, 146, 5.2, ALLEY), huts(-50, -46, 129, 137, 5.8), huts(-50, -46, 117, 125, 5.4, ALLEY), huts(-50, -46, 108.5, 113, 5.0),
  huts(-42, -33, 141, 146, 5.6), { kind: 'tenements', x: -37.5, z: 133, w: 9, d: 8, h: 10, collide: true, color: ALLEY }, huts(-42, -33, 117, 125, 5.8), huts(-42, -33, 108.5, 113, 5.2, ALLEY),
  huts(-29, -20.5, 141, 146, 5.4), { kind: 'tenements', x: -24.75, z: 121, w: 8.5, d: 8, h: 9, collide: true, color: ALLEY },
  huts(-16.5, -8, 141, 146, 5.2, ALLEY), huts(-16.5, -8, 129, 137, 5.6), huts(-16.5, -8, 108.5, 113, 5.0),
  // overhead walkway + wires: the alleys feel closed in
  { kind: 'walkway', x: -31, z: 133, w: 5, h: 4.6, color: 0x4a4440 },
  { kind: 'walkway', x: -44, z: 121, w: 5, h: 4.4, color: 0x4a4440 },
  { kind: 'cables', x: -18, z: 133, w: 16, h: 5.2, rot: PI / 2 },
  { kind: 'cables', x: -31, z: 115, w: 12, h: 5.0, color: 0xff6040 },
  // gang yard A (x -29.5..-19.75, z 129..137.5): fire barrel, junk seats
  { kind: 'fireBarrel', x: -24.6, z: 133.2, w: 0.8, d: 0.8, h: 1, collide: true },
  { kind: 'barrels', x: -28, z: 136, w: 2, d: 1.4, collide: true },
  { kind: 'partsPile', x: -21.5, z: 130.5, w: 2, d: 1.6, h: 0.8, collide: true },
  // gang yard B (x -16.25..-7, z 116.5..125): discarded machines
  { kind: 'machineArm', x: -9.5, z: 122.5, w: 2.4, d: 2.4, h: 4.4, collide: true, color: 0x6a5a38 },
  { kind: 'tank', x: -14, z: 118.5, w: 2.6, h: 2.6, collide: true, color: 0x5a4a38 },
  { kind: 'cutter', x: -11.5, z: 118.3, w: 2.6, d: 1.4, h: 3, collide: true },
  { kind: 'fireBarrel', x: -12.5, z: 121.8, w: 0.8, d: 0.8, h: 1, collide: true },
  { kind: 'lamp', x: -5, z: 140, rot: PI, color: 0xff7040 },
  // Phase 8: laundry and a dim string light over the lanes
  { kind: 'laundry', x: -44, z: 139, w: 3.6, h: 3.6, rot: PI / 2 },
  { kind: 'laundry', x: -37.5, z: 127, w: 8, h: 3.8 },
  { kind: 'cables', x: -31, z: 139, w: 14, h: 5.0, color: 0xff9050 },
  { kind: 'slumPipes', x: -31, z: 121, w: 6, h: 5.4 },
  { kind: 'slumPipes', x: -18.5, z: 143.5, w: 6, h: 5.2, color: 0x6a5a48 },
];

// Phase 10A: the slum keeps going beyond the outer walls (stacked tenements packed against the fence,
// no collision, outside the play area: they only fill the screen edges)
const slumOutskirts: PropDef[] = [98, 122, 146, 170, 194, 218, 242].flatMap((z, i) => [
  { kind: 'outskirts', x: -55.5, z, w: 24, d: 8, h: 9 + (i % 3) * 2, rot: PI / 2 },
  { kind: 'outskirts', x: 55.5, z: z + 6, w: 24, d: 8, h: 8 + ((i + 1) % 3) * 2.5, rot: -PI / 2 },
]);
const alleyObstacles: BoxDef[] = [
  // the 3 m lanes stay clear (robots must pass); discarded junk sits in the gang yards
  { x: -6, z: 131, w: 0.7, d: 4, h: 0.8, kind: 'low' },
];

// ---------------------------------------------------------------- open collection yard (x -4..40, z 108..146)
const yardObstacles: BoxDef[] = [
  { x: -1, z: 133, w: 3, d: 4, h: 2.6 },
  { x: 37, z: 128, w: 3, d: 5, h: 2.4 },
  { x: 22, z: 110, w: 5, d: 2, h: 2.2 },
  { x: 8, z: 144, w: 4, d: 2, h: 2.4, color: JUNK },
  { x: 1, z: 141, w: 2, d: 2, h: 1.1, kind: 'debris', hp: 25 },
  { x: 35, z: 112, w: 2.2, d: 1.8, h: 1.2, kind: 'debris', hp: 30 },
  { x: 3, z: 111, w: 2, d: 2, h: 1.0, kind: 'debris', hp: 25 },
  { x: 33, z: 143, w: 2, d: 2, h: 1.2, kind: 'debris', hp: 30 },
  { x: 14, z: 140, w: 6, d: 0.7, h: 0.7, kind: 'low' },
  { x: 27, z: 120, w: 0.7, d: 6, h: 0.8, kind: 'low' },
];

// ---------------------------------------------------------------- checkpoint (z 86..106)
const checkObstacles: BoxDef[] = [
  ...divider(85, 0, 10, 3.4, CHECK),
  ...wallWithGaps(106, [[-29, -23], [4, 12], [40.5, 49.5]], 3.2, CHECK),
  // barriers: chicanes in front of the openings, guards behind them
  { x: -26, z: 101, w: 5, d: 0.7, h: 0.8, kind: 'low' },
  { x: 8, z: 101.5, w: 5, d: 0.7, h: 0.8, kind: 'low' },
  { x: -10, z: 101.5, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 17, z: 101, w: 5, d: 0.7, h: 0.8, kind: 'low' },
  { x: -40, z: 96, w: 2, d: 2, h: 2.2, color: CHECK },
  { x: 32, z: 100, w: 2, d: 2, h: 2.2, color: CHECK },
];
const checkProps: PropDef[] = [
  // Phase 10A: the slum -> industry gate is a military checkpoint gate (lamps from gateProps kept)
  ...gateProps(0, 85, 10).filter((p) => p.kind !== 'gate'),
  { kind: 'milGate', x: 0, z: 85, w: 10, h: 6 },
  { kind: 'watchtower', x: -31.6, z: 103.6, w: 2.6, h: 6.5, collide: true },
  { kind: 'watchtower', x: 14.4, z: 103.6, w: 2.6, h: 6.5, collide: true },
  { kind: 'watchtower', x: 38.2, z: 103.6, w: 2.6, h: 6.5, collide: true },
  { kind: 'watchtower', x: -9, z: 88, w: 2.6, h: 7, collide: true },
  { kind: 'watchtower', x: 9, z: 88, w: 2.6, h: 7, collide: true },
  // the collection truck waiting for the gate (upper-class tech: white shell, cyan lights)
  { kind: 'truck', x: 24, z: 91.5, w: 8, d: 2.8, h: 3.4, rot: PI, collide: true },
  { kind: 'crates', x: -44, z: 90, w: 4.8, d: 2.4, h: 2.4, collide: true, color: 0x5a5f6a },
  { kind: 'crates', x: 36, z: 89, w: 3.6, d: 2.4, h: 2.4, collide: true, color: 0x5a5f6a },
  { kind: 'lamp', x: -21, z: 104, rot: PI, color: 0xe8f4ff },
  { kind: 'lamp', x: 2, z: 104, rot: 0, color: 0xe8f4ff },
  { kind: 'banner', x: -15, z: 89, w: 1.2, h: 4.5, color: 0x8a9aaa },
  { kind: 'banner', x: 15, z: 89, w: 1.2, h: 4.5, color: 0x8a9aaa },
  { kind: 'vista', x: -20, z: 92, w: 7, d: 1.4, h: 3, collide: true },
  { kind: 'pylon', x: -47, z: 100, w: 1.6, h: 8, collide: true },
  // truck lane tracks (dirt) south of the asphalt
  { kind: 'tracks', x: 45, z: 171, w: 66, d: 2.4, rot: PI / 2 },
];

// ---------------------------------------------------------------- slum NPCs
const junkEnemies: EnemySpawnDef[] = [
  // Phase 6.1 tutorial: one isolated, wounded, bare scrapper ~10 m north of the start. A one-armed
  // player can beat it; its wreck holds two scrap arms (the first graft). Own faction: no friends.
  { type: 'scrapper', x: 1, z: 231, faction: 'tutorial', hp01: 0.5, armor: 0, battery01: 0.8, loadout: { armL: 'basic_arm', armR: 'basic_arm' } },

  // ---- living quarter: residents (wander / gather / chat), a mechanic at the shared workshop
  ...chatAround(-21.5, 171, 1.9, 3, PI / 2).map((s) => ({ type: 'resident', role: 'resident' as const, activity: 'chat' as const, faction: SLUM, ...at(s) })),
  { type: 'mechanic', role: 'mechanic', activity: 'work', faction: SLUM, ...at({ x: -15.9, z: 181, yaw: PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'fitPlate', faction: SLUM, ...at({ x: -18, z: 183.2, yaw: PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'gather', faction: SLUM, ...at({ x: -43.5, z: 158.5 }) },
  { type: 'resident', role: 'resident', activity: 'gather', faction: SLUM, ...at({ x: -46, z: 154.5 }) },
  { type: 'resident', role: 'resident', activity: 'wander', faction: SLUM, x: -28, z: 196 },
  { type: 'resident', role: 'resident', activity: 'wander', faction: SLUM, x: -3.25, z: 166 },
  { type: 'resident', role: 'resident', activity: 'wander', faction: SLUM, x: -40, z: 175.5 },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: -16, z: 175.5, yaw: PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: -14.2, z: 175.5, yaw: -PI / 2 }) },
  // vigilantes at the entrances (guard the residents against thugs / raiders)
  { type: 'vigilante', role: 'vigilante', activity: 'post', faction: SLUM, ...at({ x: 4, z: 199.5, yaw: 0 }) },
  { type: 'vigilante', role: 'vigilante', activity: 'post', faction: SLUM, ...at({ x: -28, z: 200, yaw: 0 }) },
  { type: 'vigilante', role: 'vigilante', activity: 'post', faction: SLUM, ...at({ x: -28, z: 149.5, yaw: PI }) },
  { type: 'vigilante', role: 'vigilante', activity: 'post', faction: SLUM, ...at({ x: 9.5, z: 175.5, yaw: PI / 2 }) },

  // ---- scrap market: mechanics cut / weld / carry / fit plates, residents look at parts
  { type: 'mechanic', role: 'mechanic', activity: 'work', faction: SLUM, ...at({ x: 17, z: 167.6, yaw: PI }) },
  { type: 'mechanic', role: 'mechanic', activity: 'weld', faction: SLUM, ...at({ x: 30.5, z: 168, yaw: PI / 2 }) },
  { type: 'mechanic', role: 'mechanic', activity: 'weld', faction: SLUM, ...at({ x: 30.5, z: 162, yaw: PI / 2 }) },
  { type: 'mechanic', role: 'mechanic', activity: 'carry', faction: SLUM, x: 22, z: 174, route: [{ x: 22, z: 174 }, { x: 26, z: 170 }, { x: 29.5, z: 165 }] },
  { type: 'mechanic', role: 'mechanic', activity: 'carry', faction: SLUM, x: 38.5, z: 198, route: [{ x: 38.5, z: 198 }, { x: 27.6, z: 198 }, { x: 27.6, z: 180 }, { x: 23.5, z: 176 }] },
  // a mechanic showing parts in front of its stall, customers looking at the counters
  { type: 'mechanic', role: 'mechanic', activity: 'chat', faction: SLUM, ...at({ x: 23.8, z: 184.5, yaw: PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: 25.4, z: 184.5, yaw: -PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: 23.7, z: 190, yaw: -PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: 23.7, z: 195, yaw: -PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'wander', faction: SLUM, x: 26, z: 178 },

  // ---- purge site: survivors picking through the ruins, one mechanic salvaging at an old bench
  { type: 'resident', role: 'resident', activity: 'gather', faction: SLUM, ...at({ x: 29, z: 224 }) },
  { type: 'resident', role: 'resident', activity: 'gather', faction: SLUM, ...at({ x: 31, z: 226.5 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: 36, z: 240, yaw: PI / 2 }) },
  { type: 'resident', role: 'resident', activity: 'chat', faction: SLUM, ...at({ x: 37.8, z: 240, yaw: -PI / 2 }) },
  { type: 'mechanic', role: 'mechanic', activity: 'work', faction: SLUM, ...at({ x: 26.4, z: 231.4, yaw: PI + 0.3 }) },

  // ---- danger alleys: two thug gangs (each its own faction)
  ...chatAround(-24.6, 133.2, 2.0, 3, 0.4).map((s) => ({ type: 'thug', role: 'thug' as const, activity: 'chat' as const, faction: 'gangRust', battery01: 0.6, ...at(s) })),
  { type: 'thug', role: 'thug', activity: 'post', faction: 'gangRed', battery01: 0.65, armor: 0.4, loadout: { armR: 'gun_arm' }, ...at({ x: -12, z: 124, yaw: PI / 2 }) },
  { type: 'thug', role: 'thug', activity: 'patrol', faction: 'gangRed', battery01: 0.6, x: -18, z: 127, route: [{ x: -18, z: 127 }, { x: -18, z: 115 }, { x: -5.5, z: 115 }, { x: -5.5, z: 127 }] },
  { type: 'thug', role: 'thug', activity: 'patrol', faction: 'gangRed', battery01: 0.6, x: -5.5, z: 115, route: [{ x: -5.5, z: 115 }, { x: -5.5, z: 127 }, { x: -18, z: 127 }, { x: -18, z: 115 }] },

  // ---- outer junkyard (SW) + open collection yard (NE): raider packs and scavengers
  { type: 'raider', role: 'raider', x: -41, z: 212, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.45 },
  { type: 'raider', role: 'raider', x: -43, z: 214.5, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.45 },
  { type: 'raider', role: 'raider', x: -39, z: 215, faction: 'packJA', archetype: 'packHunter', pack: 'JA', battery01: 0.4 },
  { type: 'raider', role: 'raider', x: 18, z: 126, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.5 },
  { type: 'raider', role: 'raider', x: 21, z: 128, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.45 },
  { type: 'raider', role: 'raider', x: 16, z: 129, faction: 'packJB', archetype: 'packHunter', pack: 'JB', battery01: 0.45 },
  { type: 'scavenger', role: 'scavenger', x: -26, z: 228, faction: 'scavJ1', archetype: 'scavenger', battery01: 0.35 },
  { type: 'scavenger', role: 'scavenger', x: 30, z: 139, faction: 'scavJ2', archetype: 'scavenger', battery01: 0.4 },

  // ---- checkpoint guards: the regime's first line (stronger than anything south of it)
  { type: 'warden', role: 'guard', activity: 'post', faction: 'indGuard', battery01: 0.7, armor: 0.6, ...at({ x: 0, z: 91, yaw: 0 }) },
  { type: 'gunner', role: 'guard', activity: 'post', faction: 'indGuard', battery01: 0.7, armor: 0.6, ...at({ x: -10, z: 98, yaw: 0.2 }) },
  { type: 'gunner', role: 'guard', activity: 'post', faction: 'indGuard', battery01: 0.7, armor: 0.6, ...at({ x: 12, z: 99, yaw: -0.2 }) },
  { type: 'rover', role: 'guard', activity: 'patrol', faction: 'indGuard', battery01: 0.7, x: 45, z: 96, route: [{ x: 45, z: 96 }, { x: 45, z: 140 }] },
];

const junkWrecks: WreckSpawnDef[] = [
  // powered-down robots next to the start: no energy left (scarcity)
  { type: 'scrapper', x: -5, z: 235, loadout: {}, battery: 0, scrap: 1 },
  { type: 'gunner', x: 9, z: 236, loadout: {}, battery: 1, scrap: 1 }, // Phase 6.1: no free arm (the tutorial fight gives it)
  // purge site: residents the troops destroyed (one vigilante still holds its rivet gun)
  { type: 'resident', x: 24, z: 225, loadout: { armL: 'basic_arm' }, battery: 3, scrap: 2 },
  { type: 'mechanic', x: 32.5, z: 228, loadout: { extra: 'back_maint' }, battery: 2, scrap: 2 },
  { type: 'resident', x: 39, z: 246, loadout: {}, battery: 0, scrap: 1 },
  { type: 'vigilante', x: 27, z: 214, loadout: { armR: 'gun_arm' }, battery: 4, scrap: 2 },
  // outer junkyard graveyard: stripped wrecks with a little left in them
  { type: 'gunner', x: -30, z: 228, loadout: { armL: 'basic_arm' }, battery: 6, scrap: 2 },
  { type: 'rover', x: -42, z: 240, loadout: { legs: 'legs_wheeled' }, battery: 4, scrap: 2 },
  { type: 'scrapper', x: -22, z: 212, loadout: { armR: 'basic_arm' }, battery: 8, scrap: 2 },
  // danger alley dead end, open yard
  { type: 'scrapper', x: -44, z: 137, loadout: { armR: 'basic_arm' }, battery: 5, scrap: 2 },
  { type: 'scrapper', x: 6, z: 118, loadout: { armL: 'basic_arm' }, battery: 3, scrap: 1 },
];

// ====================================================================== region 2: INDUSTRIAL
// Three lanes between the entry yard (z 66-84) and the mid-gate arena (z 7-27):
//   west  (x -50..-24): S-shaped walkable detour  |  broken walkway with 3 chasms (thruster shortcut)
//   centre(x -12..14) : scrap-heap field under a gantry crane, rough ground + debris rows (tracks)
//   east  (x  24..50) : transport road (wheels) with a crane, a belt line and the guards' patrol.
// Buildings between the lanes: west factory x -24..-12, east warehouse x 14..24 (z 24..66).
// The arena in front of the upper-city gate stays clear (future mid-boss), cover only at its rim.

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
  { x: 46, z: 40, w: 2, d: 2, h: 2.0, color: COVER },
  // entry yard cover + container chicane in the west entry yard (tight lanes next to the conveyor)
  { x: -6, z: 74, w: 3, d: 1.2, h: 2.2 },
  { x: -20, z: 74, w: 6, d: 1.5, h: 2.6, color: COVER },
  { x: -14, z: 69.5, w: 1.5, d: 3, h: 2.6, color: COVER },
  { x: 20, z: 76, w: 2, d: 2, h: 2.0 },
  // Phase 8 mid-boss checkpoint arena (z 5..27): the centre (radius ~10.5 around (0,16)) stays clear
  // for hammer swings and circle-strafing; solid blast walls (props) at the rim; low jersey barriers
  { x: -21.5, z: 17, w: 0.8, d: 3.6, h: 0.85, kind: 'low' },
  { x: 21.5, z: 17, w: 0.8, d: 3.6, h: 0.85, kind: 'low' },
  { x: -6.5, z: 26.6, w: 3.6, d: 0.8, h: 0.85, kind: 'low' },
  { x: 6.5, z: 26.6, w: 3.6, d: 0.8, h: 0.85, kind: 'low' },
];

const indEnemies: EnemySpawnDef[] = [
  // laborers: non-combat, work the presses and haul cargo (defend themselves only)
  { type: 'laborer', role: 'laborer', activity: 'work', faction: 'indGuard', battery01: 0.6, ...at({ x: -44, z: 75.4, yaw: PI }) },
  { type: 'laborer', role: 'laborer', activity: 'work', faction: 'indGuard', battery01: 0.6, ...at({ x: 9, z: 81.8, yaw: PI }) },
  { type: 'laborer', role: 'laborer', activity: 'carry', faction: 'indGuard', battery01: 0.6, x: 34, z: 72, route: [{ x: 34, z: 72 }, { x: 34, z: 22 }] },
  { type: 'laborer', role: 'laborer', activity: 'carry', faction: 'indGuard', battery01: 0.6, x: -27, z: 68, route: [{ x: -27, z: 68 }, { x: -16, z: 66 }, { x: -8, z: 71 }] },
  // facility guards: road patrol (wheels), post by the crane, detour patrol (thrusters), arena + gate
  { type: 'rover', role: 'guard', activity: 'patrol', faction: 'indGuard', battery01: 0.65, x: 38, z: 76, route: [{ x: 38, z: 76 }, { x: 38, z: 12 }] },
  { type: 'rover', role: 'guard', activity: 'post', faction: 'indGuard', battery01: 0.65, ...at({ x: 40, z: 50, yaw: 0 }) },
  { type: 'hopper', role: 'guard', activity: 'patrol', faction: 'indGuard', battery01: 0.6, x: -39.5, z: 62, route: [{ x: -39.5, z: 62 }, { x: -39.5, z: 51 }, { x: -47.5, z: 51 }, { x: -47.5, z: 41 }, { x: -39.5, z: 41 }, { x: -39.5, z: 31 }] },
  // Phase 8: the mid-gate arena belongs to the Purge Captain and its two escorts, spawned by the
  // boss director (game/boss/director.ts, config/bosses.ts) so a boss checkpoint can reset them.
  // raiders who sneak into the dangerous heap field
  { type: 'raider', role: 'raider', x: -2, z: 52.5, faction: 'packIR', archetype: 'packHunter', pack: 'IR', battery01: 0.5 },
  { type: 'raider', role: 'raider', x: 3, z: 53.5, faction: 'packIR', archetype: 'packHunter', pack: 'IR', battery01: 0.5 },
];

const indWrecks: WreckSpawnDef[] = [
  { type: 'worker', x: 12, z: 70, loadout: { armL: 'basic_arm' }, battery: 10, scrap: 4 },
  { type: 'worker', x: 8, z: 44, loadout: { legs: 'legs_tracked' }, battery: 6, scrap: 3 },
  { type: 'rover', x: 46, z: 50, loadout: { armR: 'gun_arm', legs: 'legs_wheeled' }, battery: 12, scrap: 3 },
  { type: 'hopper', x: -48, z: 62, loadout: { legs: 'legs_thruster' }, battery: 8, scrap: 2 },
];

/** Phase 8: blast-wall cover at the mid-boss arena rim (solid, 2.6 m: blocks gunfire). */
const MID_COVER: PropDef[] = [
  { kind: 'blastWall', x: -16, z: 20.5, w: 4.5, d: 1.2, h: 2.6, collide: true },
  { kind: 'blastWall', x: 16, z: 20.5, w: 4.5, d: 1.2, h: 2.6, collide: true },
  { kind: 'blastWall', x: -20.5, z: 10, w: 1.2, d: 3.6, h: 2.6, collide: true },
  { kind: 'blastWall', x: 20.5, z: 10, w: 1.2, d: 3.6, h: 2.6, collide: true },
];

const indProps: PropDef[] = [
  // Phase 8: the upper-city gate is a shut military checkpoint (shutter = main agent's terrain box)
  { kind: 'checkGate', x: 0, z: 5, w: 10, h: 5.5, collide: true },
  // Phase 10A: working production halls (portal frames, sawtooth roofs, stacks; same footprints)
  { kind: 'millHall', x: -18, z: 45, w: 12, d: 42, h: 7, collide: true },
  { kind: 'millHall', x: 19, z: 45, w: 10, d: 42, h: 6, collide: true, color: 0x5a5448 },
  { kind: 'pipeBridge', x: 1, z: 33, w: 26, h: 8.3 },
  // robot welding stations over the entry-yard belt and the road belt (posts on the far side only)
  { kind: 'weldGantry', x: -32, z: 78, w: 12, h: 4.2, collide: true },
  { kind: 'weldGantry', x: 29.5, z: 40, w: 10, h: 4.2, rot: PI / 2, collide: true },
  // energy pipes: on the walkway wall and along the upper district wall
  { kind: 'pipe', x: -37, z: 45, w: 38, d: 0.8, h: 3.1, rot: PI / 2 },
  { kind: 'pipe', x: -27.5, z: 5, w: 44, d: 0.9, h: 3.7 },
  { kind: 'pipe', x: 27.5, z: 5, w: 44, d: 0.9, h: 3.7 },
  // broken walkway floor plates between the chasms
  { kind: 'grating', x: -30.25, z: 61, w: 12, d: 6 },
  { kind: 'grating', x: -30.25, z: 50.5, w: 12, d: 7 },
  { kind: 'grating', x: -30.25, z: 39.5, w: 12, d: 7 },
  { kind: 'grating', x: -30.25, z: 29, w: 12, d: 6 },
  // entry yard: stamping presses, belt line, smelter
  { kind: 'press', x: -44, z: 72, w: 5, d: 4, h: 7, collide: true },
  { kind: 'press', x: 9, z: 79, w: 5, d: 4, h: 7, collide: true, color: 0x5a5a48 },
  { kind: 'conveyor', x: -32, z: 78, w: 14, d: 1.4, collide: true },
  { kind: 'crates', x: -44, z: 80.5, w: 4, d: 3, h: 2.4, collide: true },
  { kind: 'crates', x: 16, z: 80, w: 3.6, d: 2.4, h: 2.4, collide: true },
  { kind: 'smelter', x: 46, z: 79, w: 5, h: 7, collide: true },
  { kind: 'tank', x: 46, z: 70, w: 3.5, h: 4, collide: true },
  { kind: 'pylon', x: -47, z: 67, w: 1.6, h: 9, collide: true },
  // overhead belt carrying cargo from the field to the entry yard (robots walk under it)
  { kind: 'conveyor', x: 1, z: 64, w: 24, d: 1.2, h: 3.2, rot: PI },
  // heap field: gantry crane over the scrap
  { kind: 'crane', x: 1, z: 45, w: 26, h: 8.5, collide: true },
  // transport road: crane over the road, belt line on its west shoulder, tanks, crates
  { kind: 'crane', x: 37, z: 60, w: 14, h: 8, collide: true, color: 0xc08a20 },
  { kind: 'conveyor', x: 29.5, z: 45, w: 26, d: 1.2, rot: -PI / 2, collide: true },
  { kind: 'tank', x: 27, z: 62, w: 3.6, h: 5, collide: true },
  { kind: 'tank', x: 27, z: 28, w: 3.6, h: 5, collide: true },
  { kind: 'crates', x: 47, z: 55, w: 2.4, d: 4, h: 2.4, collide: true },
  { kind: 'crates', x: 47, z: 27, w: 2.4, d: 3.6, h: 2.4, collide: true },
  { kind: 'pylon', x: 47, z: 64, w: 1.6, h: 9, collide: true },
  { kind: 'lamp', x: 30.5, z: 72, rot: 0 },
  { kind: 'lamp', x: 30.5, z: 20, rot: 0 },
  { kind: 'barrels', x: 25, z: 70, w: 1.8, d: 1.6, collide: true },
  { kind: 'partsPile', x: 12, z: 74.5, w: 2.4, d: 2, h: 1.1, collide: true },
  // Phase 8 mid-boss arena: steel deck + hazard ring, blast walls, watch platform, floodlights,
  // purge banners, scorch marks; two tight spots (platform / west blast wall, crates / east blast wall)
  { kind: 'arenaFloor', x: 0, z: 16, w: 22 },
  ...MID_COVER,
  { kind: 'watchPlatform', x: -25, z: 8.2, w: 3, d: 3, h: 3.2, collide: true },
  { kind: 'crates', x: 24.5, z: 8.2, w: 2.4, d: 2.4, h: 2.4, collide: true, color: 0x5a5f6a },
  { kind: 'floodlight', x: -9.5, z: 6.4, d: 9, h: 7, collide: true },
  { kind: 'floodlight', x: 9.5, z: 6.4, d: 9, h: 7, collide: true },
  { kind: 'floodlight', x: -28.5, z: 24, d: 10, h: 7.5, rot: 1.845, collide: true },
  { kind: 'floodlight', x: 28.5, z: 24, d: 10, h: 7.5, rot: -1.845, collide: true },
  { kind: 'purgeBanner', x: -13.5, z: 23.4, w: 1.6, h: 6 },
  { kind: 'purgeBanner', x: 15.5, z: 23.4, w: 1.6, h: 6 },
  { kind: 'purgeBanner', x: -7.6, z: 7.2, w: 1.3, h: 5 },
  { kind: 'purgeBanner', x: 7.6, z: 7.2, w: 1.3, h: 5 },
  { kind: 'scorch', x: -8, z: 12, w: 6, d: 5 },
  { kind: 'scorch', x: 9, z: 20, w: 5, d: 4 },
  { kind: 'scorch', x: -22, z: 23, w: 5, d: 4 },
  { kind: 'scorch', x: 22, z: 6.8, w: 4, d: 2.4 },
  { kind: 'tank', x: -42, z: 13, w: 5, h: 6, collide: true },
  { kind: 'tank', x: 44, z: 12, w: 4, h: 5, collide: true },
  { kind: 'vista', x: 30, z: 12, w: 7, d: 1.4, h: 3, collide: true },
  // Phase 10A: heavy industry beyond the outer walls (cooling towers, stacks, blast furnace, gas holders)
  { kind: 'industry', x: -57, z: 25, w: 38, d: 12, rot: PI / 2 },
  { kind: 'industry', x: -57, z: 63, w: 38, d: 12, rot: PI / 2 },
  { kind: 'industry', x: 57, z: 22, w: 38, d: 12, rot: -PI / 2 },
  { kind: 'industry', x: 57, z: 62, w: 38, d: 12, rot: -PI / 2 },
];

// ====================================================================== region 3: UPPER CITY
// A different society: white / silver architecture at a different scale. A wide paved boulevard
// (x -7..7) lined with colonnades, stepped terraces, a plaza with a monument and fountains, slender
// towers before the sanctum gate. Organised soldier patrols (upGuard) + non-combat citizens.

const upObstacles: BoxDef[] = [
  ...divider(-85, 0, 10, 6, SANCT),
  // entry checkpoint barriers (openings in the middle of each street)
  { x: -23, z: -3, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 23, z: -3, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: -46, z: -9, w: 8, d: 0.7, h: 0.8, kind: 'low' },
  { x: 46, z: -9, w: 8, d: 0.7, h: 0.8, kind: 'low' },
  // plaza planters (low cover) and clean cover blocks along the side streets
  { x: -5, z: -40.5, w: 4, d: 0.7, h: 0.8, kind: 'low' },
  { x: 4, z: -56.5, w: 4, d: 0.7, h: 0.8, kind: 'low' },
  { x: -24, z: -54, w: 0.7, d: 5, h: 0.8, kind: 'low' },
  { x: 24, z: -42, w: 0.7, d: 5, h: 0.8, kind: 'low' },
  { x: -46, z: -40, w: 2, d: 2, h: 2.0, color: CLEAN },
  { x: 46, z: -50, w: 2, d: 2, h: 2.0, color: CLEAN },
  { x: -40, z: -58, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 40, z: -36, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  // sanctum gate post
  { x: -9, z: -78, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: 9, z: -78, w: 6, d: 0.7, h: 0.8, kind: 'low' },
  { x: -15, z: -81, w: 2, d: 2, h: 2.4, color: CLEAN },
  { x: 15, z: -81, w: 2, d: 2, h: 2.4, color: CLEAN },
];

/** Plaza patrol loop (clear of the monument, fountains and planters). */
const PLAZA_LOOP = [{ x: -9, z: -37 }, { x: 9, z: -37 }, { x: 9, z: -59 }, { x: -9, z: -59 }];

const upEnemies: EnemySpawnDef[] = [
  // patrol A: enforcer-led squad circling the plaza
  { type: 'enforcer', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.9, x: -9, z: -37, route: PLAZA_LOOP },
  { type: 'warden', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.85, x: -9, z: -40, route: PLAZA_LOOP },
  { type: 'warden', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.85, x: -6, z: -37, route: PLAZA_LOOP },
  // patrol B: boulevard between the colonnades
  { type: 'warden', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.85, x: -4, z: -10, route: [{ x: -4, z: -10 }, { x: -4, z: -32 }, { x: 4, z: -32 }, { x: 4, z: -10 }] },
  { type: 'lancer', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.9, x: -4, z: -13, route: [{ x: -4, z: -13 }, { x: -4, z: -32 }, { x: 4, z: -32 }, { x: 4, z: -13 }] },
  { type: 'sentinel', role: 'soldier', activity: 'patrol', faction: 'upGuard', battery01: 0.9, x: 4, z: -30, route: [{ x: 4, z: -30 }, { x: 4, z: -10 }, { x: -4, z: -10 }, { x: -4, z: -30 }] },
  // sanctum gate post
  { type: 'warden', role: 'soldier', activity: 'post', faction: 'upGuard', battery01: 0.9, ...at({ x: -5, z: -80, yaw: 0 }) },
  { type: 'warden', role: 'soldier', activity: 'post', faction: 'upGuard', battery01: 0.9, ...at({ x: 5, z: -80, yaw: 0 }) },
  { type: 'sentinel', role: 'soldier', activity: 'post', faction: 'upGuard', battery01: 0.9, ...at({ x: 0, z: -75, yaw: 0 }) },
  // citizens: tall, clean civilians chatting by the monument / strolling on the terraces
  ...chatAround(5.5, -41.5, 1.3, 3, 0.3).map((s) => ({ type: 'citizen', role: 'citizen' as const, activity: 'chat' as const, faction: 'upGuard', ...at(s) })),
  { type: 'citizen', role: 'citizen', activity: 'wander', faction: 'upGuard', x: -30, z: -9 },
];

const upWrecks: WreckSpawnDef[] = [
  { type: 'warden', x: -33, z: -41, loadout: { armL: 'shield_arm' }, battery: 25, scrap: 4 },
  { type: 'sentinel', x: 45, z: -45, loadout: { armR: 'laser_arm', legs: 'legs_thruster' }, battery: 20, scrap: 3 },
  { type: 'warden', x: -46, z: -62, loadout: { armR: 'blaster_arm' }, battery: 18, scrap: 3 },
];

const upProps: PropDef[] = [
  // the boulevard: light stone paving, white lamps, colonnades
  { kind: 'paving', x: 0, z: -40, w: 14, d: 88, color: 0xaab0b8 },
  { kind: 'paving', x: 0, z: -48, w: 44, d: 24, color: 0xb6bcc4 },
  { kind: 'floorMark', x: 0, z: -48, w: 30, color: 0xdfe3e8 },
  { kind: 'arch', x: 0, z: -6, w: 14, h: 9, collide: true },
  { kind: 'colonnade', x: -9.5, z: -21, w: 22, h: 8, rot: PI / 2, collide: true },
  { kind: 'colonnade', x: 9.5, z: -21, w: 22, h: 8, rot: PI / 2, collide: true },
  ...[-14, -26, -66, -74].flatMap((z) => [
    { kind: 'lampW', x: -7.6, z, collide: true }, { kind: 'lampW', x: 7.6, z, collide: true },
  ]),
  // terraces either side of the boulevard
  { kind: 'terrace', x: -30, z: -21, w: 26, d: 16, h: 12, collide: true },
  { kind: 'terrace', x: 30, z: -21, w: 26, d: 16, h: 12, collide: true, color: 0xdde2e8 },
  // plaza: monument (founder of the monopoly), fountains, colonnades on its north side
  { kind: 'monument', x: 0, z: -48, w: 5, d: 5, h: 13, collide: true },
  { kind: 'fountain', x: -14, z: -48, w: 6, h: 1, collide: true },
  { kind: 'fountain', x: 14, z: -48, w: 6, h: 1, collide: true },
  { kind: 'colonnade', x: -16, z: -61.5, w: 16, h: 8, collide: true },
  { kind: 'colonnade', x: 16, z: -61.5, w: 16, h: 8, collide: true },
  { kind: 'banner', x: -21, z: -34, w: 1.4, h: 6, color: 0xe6eaef },
  { kind: 'banner', x: 21, z: -34, w: 1.4, h: 6, color: 0xe6eaef },
  // slender towers before the sanctum gate
  { kind: 'tower', x: -31, z: -73, w: 14, d: 14, h: 24, collide: true },
  { kind: 'tower', x: 31, z: -73, w: 14, d: 14, h: 26, collide: true, color: 0xdde2e8 },
  // entry checkpoint booths
  { kind: 'block', x: -16.5, z: 1, w: 3, d: 3, h: 3, collide: true, color: UPPER },
  { kind: 'block', x: 16.5, z: 1, w: 3, d: 3, h: 3, collide: true, color: UPPER },
  { kind: 'pipe', x: -27.5, z: -85, w: 44, d: 1.0, h: 6.6, color: 0xc8ccd2 },
  { kind: 'pipe', x: 27.5, z: -85, w: 44, d: 1.0, h: 6.6, color: 0xc8ccd2 },
  // the sanctum gate: a white arch instead of the industrial frame
  { kind: 'arch', x: 0, z: -85, w: 10, h: 10, collide: true },
  // Phase 10A: energy masts at the plaza corners and the entry arch, glowing guide lines on the clean
  // boulevard, planters (geometric trees) over the low plaza walls, refined towers beyond the walls
  ...[[-19.5, -39.5], [19.5, -39.5], [-19.5, -57], [19.5, -57], [-12.5, -6], [12.5, -6]].map(([x, z], i) => ({ kind: 'spire', x, z, h: i < 4 ? 14 : 11, collide: true })),
  { kind: 'guideLines', x: 0, z: -16, w: 12, d: 36 },
  { kind: 'guideLines', x: 0, z: -73, w: 12, d: 22 },
  { kind: 'planter', x: -5, z: -40.5, w: 4, d: 0.7 },
  { kind: 'planter', x: 4, z: -56.5, w: 4, d: 0.7 },
  { kind: 'planter', x: -24, z: -54, w: 0.7, d: 5 },
  { kind: 'planter', x: 24, z: -42, w: 0.7, d: 5 },
  { kind: 'planter', x: -40, z: -58, w: 6, d: 0.7 },
  { kind: 'planter', x: 40, z: -36, w: 6, d: 0.7 },
  { kind: 'cityscape', x: -57, z: -22, w: 40, d: 10, rot: PI / 2 },
  { kind: 'cityscape', x: -57, z: -63, w: 40, d: 10, rot: PI / 2 },
  { kind: 'cityscape', x: 57, z: -24, w: 40, d: 10, rot: -PI / 2 },
  { kind: 'cityscape', x: 57, z: -64, w: 40, d: 10, rot: -PI / 2 },
];

// ====================================================================== region 4: REFINING SANCTUM
// The final destination. Pure white, precise silver machinery, a little gold. South -> north:
//   approach colonnade (z -86..-106) with the processing halls on both sides:
//     west: hook rail -> remains belt -> disassembly rigs (animated arms) -> core lift rig ->
//           energy conduits to the balcony; remains belt into the furnace
//     east: white plates leave the furnace -> plate presses -> stacks; crucibles (refining)
//   royal-guard hall (z -106..-117): arch, pedestals, two pillars framing the gate
//   Phase 8 partition z -117: ceremonial screen walls (solid, x -50..-5 / 5..50) + sanctum gate
//     (opening x -5..5 = the main agent's shutter); belts cross through hatches
//   furnace hall / final arena (z -117..-148): pillar ring, slag troughs, altar rails, gold inlay
//   balcony (z -148..-152, deck 5.5 m) overlooking the arena (final boss), the giant furnace behind it;
//   the old console is a control desk by the furnace (-22,-154.5).

const plantObstacles: BoxDef[] = [
  // Phase 8 final arena: glowing slag troughs (low: wheels / walkers go around, tracks / thrusters
  // cross) and two low altar rails in front of the sanctum gate (the x -5..5 entry stays open)
  { x: -11, z: -133, w: 1, d: 6, h: 0.8, kind: 'low' },
  { x: 11, z: -133, w: 1, d: 6, h: 0.8, kind: 'low' },
  { x: -7.5, z: -124.5, w: 3.5, d: 0.8, h: 0.8, kind: 'low' },
  { x: 7.5, z: -124.5, w: 3.5, d: 0.8, h: 0.8, kind: 'low' },
];

const plantEnemies: EnemySpawnDef[] = [
  { type: 'sentinel', role: 'guard', activity: 'post', faction: 'plantGuard', battery01: 1, ...at({ x: -5, z: -100, yaw: 0 }) },
  { type: 'sentinel', role: 'guard', activity: 'post', faction: 'plantGuard', battery01: 1, ...at({ x: 5, z: -100, yaw: 0 }) },
  // Phase 8: royal guards on the hall pedestals; the sanctum gate (z -117) opens when all of them are
  // down. The final boss is spawned by the boss director (config/bosses.ts).
  { type: 'royal_guard', role: 'soldier', activity: 'post', faction: 'plantGuard', battery01: 1, ...at({ x: -7, z: -109.5, yaw: 0 }) },
  { type: 'royal_guard', role: 'soldier', activity: 'post', faction: 'plantGuard', battery01: 1, loadout: { armL: 'guard_aegis' }, ...at({ x: 7, z: -109.5, yaw: 0 }) },
  { type: 'royal_guard', role: 'soldier', activity: 'post', faction: 'plantGuard', battery01: 1, ...at({ x: 0, z: -113, yaw: 0 }) },
];

const PILLAR_RING = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
  const a = ((i + 0.5) / 8) * PI * 2;
  const p = { x: Math.round(Math.cos(a) * 17 * 10) / 10, z: Math.round((-133 + Math.sin(a) * 15) * 10) / 10 };
  // Phase 8: the two pillars by the balcony step aside (the boss lands at (0,-141); x -6..6 stays clear)
  if (p.z < -140) { p.x = Math.sign(p.x) * 9.5; p.z = -146; }
  return p;
});

const plantProps: PropDef[] = [
  // floors: pale stone, gold inlays, a white runner up the approach
  { kind: 'paving', x: 0, z: -96, w: 16, d: 20, color: 0x9c958c },
  { kind: 'inlay', x: 0, z: -97, w: 20, d: 5, rot: PI / 2 },
  { kind: 'paving', x: 0, z: -133, w: 46, d: 32, color: 0x625a52 },
  { kind: 'inlay', x: 0, z: -133, w: 30 },
  // outer nave walls (tall, white, pilasters + slit windows)
  { kind: 'naveWall', x: -48.6, z: -127.5, w: 84, h: 11, d: 1.4, rot: PI / 2, collide: true },
  { kind: 'naveWall', x: 48.6, z: -127.5, w: 84, h: 11, d: 1.4, rot: PI / 2, collide: true },
  // approach colonnades
  { kind: 'colonnade', x: -9, z: -96, w: 18, h: 10, rot: PI / 2, collide: true, color: 0xf0f2f6 },
  { kind: 'colonnade', x: 9, z: -96, w: 18, h: 10, rot: PI / 2, collide: true, color: 0xf0f2f6 },
  ...[-90, -102].flatMap((z) => [{ kind: 'lampW', x: -6.5, z, h: 6, collide: true }, { kind: 'lampW', x: 6.5, z, h: 6, collide: true }]),
  // ---- the refining chain (Phase 8), west hall south -> north -> furnace -> east hall north -> south:
  // (1) collected bodies arrive hanging from a hook rail through the south wall, dropped on the belt
  { kind: 'hatch', x: -40, z: -85, w: 2.6, d: 1.2, h: 5.2 },
  { kind: 'hookRail', x: -40, z: -91, w: 10, h: 5.2, rot: PI / 2 },
  // Phase 10A: the intake bin heaped with collected lower-city bodies waiting for the hooks
  { kind: 'bodyHeap', x: -45.5, z: -90, w: 3.6, d: 5, h: 1.2, collide: true },
  // Phase 9: the main belt (z -92..-156) is split by stage: whole bodies -> opened frames (core still
  // inside) after the disassembly rigs -> empty hulls after the core lift (same footprint as before)
  { kind: 'beltRemains', x: -40, z: -102, w: 20, d: 1.4, rot: PI / 2, collide: true },
  { kind: 'beltFrames', x: -40, z: -124.5, w: 25, d: 1.4, rot: PI / 2, collide: true },
  { kind: 'beltHulls', x: -40, z: -146.5, w: 19, d: 1.4, rot: PI / 2, collide: true },
  // (2) disassembly rigs straddle the belt: cutting arms split the bodies, limbs leave on a side belt
  { kind: 'disassembly', x: -40, z: -99, w: 8, d: 4, h: 6.5, rot: PI / 2, collide: true },
  { kind: 'disassembly', x: -40, z: -109, w: 8, d: 4, h: 6.5, rot: PI / 2, collide: true },
  { kind: 'beltLimbs', x: -34, z: -104, w: 8, d: 1.2, collide: true },
  { kind: 'partsPile', x: -28.4, z: -104, w: 2.4, d: 2, h: 1.1, collide: true },
  // (3) core recovery: glowing cores are lifted out into the rig; energy pulses run to the balcony
  { kind: 'coreRig', x: -34, z: -137, w: 5, d: 6, h: 5.5, rot: PI, collide: true },
  { kind: 'conduit', x: -31, z: -144.5, w: 11, rot: PI / 2 },
  { kind: 'conduit', x: -23.25, z: -150, w: 15.5, h: 5.6 },
  // (4) armour and frames go into the furnace
  { kind: 'beltHulls', x: -24.25, z: -158.75, w: 31.5, d: 1.4, collide: true },
  // (5) clean white armour plates leave the furnace, are stamped and stacked
  { kind: 'beltPlates', x: 24.25, z: -158.75, w: 31.5, d: 1.4, collide: true },
  { kind: 'beltPlates', x: 40, z: -124, w: 64, d: 1.4, rot: -PI / 2, collide: true },
  { kind: 'platePress', x: 40, z: -132, w: 4.4, d: 3, h: 5, collide: true },
  { kind: 'platePress', x: 40, z: -108, w: 4.4, d: 3, h: 5, collide: true },
  { kind: 'crucible', x: 31, z: -128, w: 3.6, h: 3.4, collide: true },
  { kind: 'crucible', x: 31, z: -140, w: 3.6, h: 3.4, collide: true },
  { kind: 'conduit', x: 31, z: -145.75, w: 8.5, rot: PI / 2 },
  { kind: 'conduit', x: 23.25, z: -150, w: 15.5, h: 5.6, rot: PI },
  { kind: 'plateStack', x: 28, z: -98, w: 2.6, d: 1.2, collide: true },
  { kind: 'plateStack', x: 28, z: -102, w: 2.6, d: 1.2, collide: true },
  { kind: 'plateStack', x: 36.5, z: -89.5, w: 2.6, d: 1.2, rot: PI / 2, collide: true },
  // Phase 10A: metal recovery made visible: molten metal cast into plates right after the furnace,
  // recovered billets by the crucibles and plate stacks, finished white armour sets on display
  { kind: 'castingRig', x: 13, z: -158.75, w: 7, h: 6, collide: true },
  { kind: 'ingotStack', x: 31, z: -133, w: 2.2, d: 1.4, h: 1.1, collide: true },
  { kind: 'ingotStack', x: 24, z: -100, w: 2, d: 1.4, h: 0.9, collide: true },
  { kind: 'armorRack', x: 22, z: -96, w: 9.6, d: 1.2, rot: -PI / 2, collide: true },
  // ---- royal-guard hall: arch, pedestals (clear of the guard spots), pillars framing the gate
  { kind: 'arch', x: 0, z: -106, w: 12, h: 11, collide: true },
  ...[-14, -7, 7, 14].map((x) => ({ kind: 'pedestal', x, z: -113, w: 2.2, h: 1.3, collide: true })),
  { kind: 'pillar', x: -10, z: -114, w: 1.8, h: 13, collide: true },
  { kind: 'pillar', x: 10, z: -114, w: 1.8, h: 13, collide: true },
  { kind: 'inlay', x: 0, z: -111.5, w: 10, d: 3.2, rot: PI / 2 },
  // ---- Phase 8 partition at z -117: ceremonial screen walls + the sanctum gate (opening x -5..5 is
  // left empty for the main agent's shutter; belts pass through hatches)
  // (two segments per side: the occlusion fade only tests occluders whose centre is within 26 m)
  { kind: 'screenWall', x: -38.75, z: -117, w: 22.5, d: 1.6, h: 8, collide: true },
  { kind: 'screenWall', x: -16.25, z: -117, w: 22.5, d: 1.6, h: 8, collide: true },
  { kind: 'screenWall', x: 16.25, z: -117, w: 22.5, d: 1.6, h: 8, collide: true },
  { kind: 'screenWall', x: 38.75, z: -117, w: 22.5, d: 1.6, h: 8, collide: true },
  { kind: 'sanctumGate', x: 0, z: -117, w: 10, h: 6, collide: true },
  { kind: 'hatch', x: -40, z: -117, w: 2.6, d: 1.6, h: 2.0 },
  { kind: 'hatch', x: 40, z: -117, w: 2.6, d: 1.6, h: 2.0 },
  // ---- furnace hall / final arena: pillar ring (cover), slag troughs, the balcony, the furnace
  ...PILLAR_RING.map((p) => ({ kind: 'pillar', x: p.x, z: p.z, w: 1.8, h: 13, collide: true })),
  { kind: 'slagTrough', x: -11, z: -133, w: 1, d: 6, h: 0.8 },
  { kind: 'slagTrough', x: 11, z: -133, w: 1, d: 6, h: 0.8 },
  { kind: 'balcony', x: 0, z: -150, w: 22, d: 4, h: 5.5, collide: true },
  { kind: 'furnace', x: 0, z: -161, w: 15, h: 15, collide: true },
  // Phase 9: high rib arches between the ring pillars (above the gameplay camera: cutscenes / wide
  // shots), the shrine wall + spires behind the furnace, dormant supply lines from the furnace to the
  // sanctum exit (they light up when the refinery stops)
  ...PILLAR_RING.map((p, i) => {
    const q = PILLAR_RING[(i + 1) % PILLAR_RING.length], dx = q.x - p.x, dz = q.z - p.z;
    return { kind: 'archSpan', x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, w: Math.hypot(dx, dz), h: 21.6, rot: Math.atan2(-dz, dx) };
  }),
  { kind: 'apse', x: 0, z: -169.3, w: 36, h: 26, d: 1.2, collide: true },
  { kind: 'supplyLine', x: 0, z: -119.5, w: 67, rot: -PI / 2 },
  { kind: 'supplyLine', x: -11, z: -153, w: 22 },
  { kind: 'supplyLine', x: 11, z: -153, w: 22, rot: PI },
  // the old control console (no longer the goal): the furnace control station (Phase 9 ending console;
  // the operator stands south of the desk at about (-22, -152.4) facing north)
  { kind: 'controlStation', x: -22, z: -154.5, w: 5, d: 1.6, h: 1.1, collide: true },
  // Phase 6.1 (12.2): the white skyline beyond the north edge (intro / ending camera only)
  { kind: 'skyline', x: 0, z: -215, w: 110 },
];

// ====================================================================== the level

export const CAMPAIGN_LEVEL: LevelDef = {
  id: 'campaign',
  bounds: { minX: MIN_X, maxX: MAX_X, minZ: MIN_Z, maxZ: MAX_Z },
  wallHeight: 3.5,
  playerStart: { x: 0, z: 241 },
  zones: [
    // region floors (label sits at the north edge, i.e. next to the exit gate)
    { id: 'c_junk', x: 0, z: 167.5, w: 100, d: 165, color: 0x4e4436 },
    { id: 'c_ind', x: 0, z: 45, w: 100, d: 80, color: 0x3a3c3c },
    { id: 'c_upper', x: 0, z: -40, w: 100, d: 90, color: 0x7a8088 },
    { id: 'c_plant', x: 0, z: -127.5, w: 100, d: 85, color: 0x7e7870 },
    // landmark labels
    { id: 'c_startPlate', x: 3.5, z: 237.5, w: 8, d: 2, color: 0, small: true },
    { id: 'c_purge', x: 30, z: 206, w: 8, d: 4, color: 0, small: true },
    { id: 'c_outer', x: -36, z: 205, w: 8, d: 4, color: 0, small: true },
    { id: 'c_living', x: -21.5, z: 168, w: 8, d: 4, color: 0, small: true },
    { id: 'c_market', x: 26, z: 200, w: 8, d: 4, color: 0, small: true },
    { id: 'c_alley', x: -24.6, z: 129.5, w: 8, d: 4, color: 0, small: true },
    { id: 'c_yardOpen', x: 16, z: 112, w: 8, d: 4, color: 0, small: true },
    { id: 'c_check', x: -12, z: 103, w: 8, d: 4, color: 0, small: true },
    { id: 'c_yard', x: -20, z: 82, w: 8, d: 4, color: 0, small: true },
    { id: 'c_detour', x: -43.5, z: 66, w: 8, d: 4, color: 0, small: true },
    { id: 'c_walk', x: -30.5, z: 66, w: 8, d: 4, color: 0, small: true },
    { id: 'c_heap', x: 1, z: 69, w: 8, d: 4, color: 0, small: true },
    { id: 'c_road', x: 37, z: 84, w: 8, d: 4, color: 0, small: true },
    { id: 'c_post', x: 0, z: 30, w: 8, d: 4, color: 0, small: true },
    { id: 'c_street', x: 0, z: 2, w: 8, d: 4, color: 0, small: true },
    { id: 'c_plaza', x: 0, z: -32, w: 8, d: 4, color: 0, small: true },
    { id: 'c_plantGate', x: 0, z: -70, w: 8, d: 4, color: 0, small: true },
    { id: 'c_royal', x: 0, z: -108, w: 8, d: 4, color: 0, small: true },
    { id: 'c_arena', x: 0, z: -118, w: 8, d: 4, color: 0, small: true },
    { id: 'c_console', x: 0, z: -140, w: 8, d: 4, color: 0, small: true },
  ],
  roads: [
    { x: 37, z: 45, w: 12, d: 76 },          // industrial transport road
    { x: 45, z: 113, w: 9, d: 50 },          // slum truck lane: asphalt from the checkpoint south
  ],
  obstacles: [
    ...startObstacles, ...outerObstacles, ...alleyObstacles, ...yardObstacles, ...checkObstacles,
    ...indObstacles, ...upObstacles, ...plantObstacles,
  ],
  rough: [
    { x: -24, z: 229, w: 18, d: 40 },   // outer junkyard heap field
    { x: 1, z: 44.5, w: 26, d: 37 },    // industrial scrap-heap field
    { x: -45, z: 46, w: 9, d: 18 },     // scrap-strewn west detour
    { x: -36, z: 71, w: 10, d: 6 },     // entry yard spill by the conveyor
  ],
  enemies: [...junkEnemies, ...indEnemies, ...upEnemies, ...plantEnemies],
  wrecks: [...junkWrecks, ...indWrecks, ...upWrecks],
  parts: [
    { id: 'scrap_plate', x: 3.5, z: 238.5 },
    { id: 'basic_arm', x: -36, z: 231 },   // rusty spare in the graveyard
  ],
  batteries: [
    // slum: sparse
    { x: -21.5, z: 173.2, amount: 12 },  // the commons' sharing post
    { x: -44, z: 232, amount: 10 },
    { x: 16, z: 134, amount: 15 },
    { x: -44, z: 127, amount: 15 },      // danger alley
    { x: 41, z: 228, amount: 10 },       // purge site
    { x: 36, z: 161, amount: 10 },       // market workshop
    { x: -47.5, z: 94, amount: 12 },     // checkpoint corner
    // industrial
    { x: -48, z: 76, amount: 15 },
    { x: 30, z: 70, amount: 20 },
    { x: -30, z: 50.5, amount: 30 },   // walkway island (thruster reward)
    { x: 46, z: 22, amount: 20 },
    { x: -22, z: 20, amount: 20 },
    { x: -46, z: 41, amount: 15 },
    // upper city: rich, but finite
    { x: -46, z: -14, amount: 25 },
    { x: 46, z: -30, amount: 25 },
    { x: -22, z: -45, amount: 20 },
    { x: 22, z: -40, amount: 20 },
    { x: -44, z: -80, amount: 25 },
    { x: 44, z: -80, amount: 25 },
  ],
  scrap: [
    { x: -30, z: 216, amount: 3 },
    { x: 25, z: 238, amount: 3 },
    { x: -37.5, z: 127, amount: 3 },
    { x: -30, z: 39.5, amount: 5 },    // walkway island
    { x: 8, z: 27.5, amount: 4 },
    { x: -46, z: 27, amount: 4 },
    { x: 46, z: -14, amount: 5 },
    { x: -16, z: -56, amount: 5 },
    { x: 20, z: -82, amount: 5 },
    { x: -16, z: -100, amount: 6 },
    { x: 16, z: -100, amount: 6 },
  ],
  supplyPoints: [],
  reinforcements: { points: [], types: [] },
  decals: [...gateDecals(0, 85, 10), ...gateDecals(0, 5, 10), { kind: 'hazard', x: 45, z: 106, w: 9, d: 1.2 }, { kind: 'hazard', x: 8, z: 106, w: 8, d: 1.2 }],
  junkCount: 300,
  props: [
    ...livingProps, ...marketProps, ...purgeProps, ...stageProps, ...alleyProps, ...checkProps, ...slumOutskirts,
    ...indProps, ...upProps, ...plantProps,
    ...caps([...startObstacles, ...outerObstacles, ...yardObstacles, ...checkObstacles, ...indObstacles]),
  ],
  regions: [
    { id: 'c_junk', rect: { x: 0, z: 167.5, w: 100, d: 165 }, exit: { x: 0, z: 85 } },
    { id: 'c_ind', rect: { x: 0, z: 45, w: 100, d: 80 }, exit: { x: 0, z: 5 } },
    { id: 'c_upper', rect: { x: 0, z: -40, w: 100, d: 90 }, exit: { x: 0, z: -85 } },
    { id: 'c_plant', rect: { x: 0, z: -127.5, w: 100, d: 85 }, exit: { x: 0, z: -143 }, charge: 6 },
  ],
  goal: { x: 0, z: -142.5, radius: 2.5 },
  ecosystemUpkeep: false,
};
