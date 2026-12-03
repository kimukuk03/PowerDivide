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
  name: string; x: number; z: number; w: number; d: number; color: number;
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
    { name: 'START', x: 0, z: 46, w: 14, d: 10, color: 0x2e3a2e },
    { name: 'PART DEPOT', x: -22, z: 45, w: 20, d: 14, color: 0x1f3448 },
    { name: 'SCRAP FIELD', x: 0, z: 20, w: 26, d: 18, color: 0x3a3226 },
    { name: 'SCRAP YARD', x: -38, z: 18, w: 30, d: 24, color: 0x36302a },
    { name: 'GAP CORRIDOR', x: -39.5, z: -12.5, w: 31, d: 15, color: 0x2a2c34 },
    { name: 'GUN NEST', x: 26, z: 6, w: 18, d: 20, color: 0x26383a },
    { name: 'ROAD', x: 46, z: 2, w: 10, d: 56, color: 0x1c1d20 },
    { name: 'COMBAT ZONE', x: 29, z: -38, w: 20, d: 24, color: 0x2c2a3a },
    { name: 'DANGER - HEAVY ARENA', x: 0, z: -41, w: 28, d: 28, color: 0x4a1f1f },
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
    // Scrap field: weak melee
    { type: 'scrapper', x: -6, z: 21 },
    { type: 'scrapper', x: 5, z: 20 },
    { type: 'scrapper', x: -1, z: 17 },
    { type: 'scrapper', x: 8, z: 28 },
    { type: 'scrapper', x: -11, z: 19 },
    // Scrap yard: light
    { type: 'scrapper', x: -43, z: 22 },
    { type: 'scrapper', x: -34, z: 15.5 },
    { type: 'scrapper', x: -28, z: 10 },
    { type: 'gunner', x: -52, z: 22 },
    // Gun nest
    { type: 'gunner', x: 23, z: 3 },
    { type: 'gunner', x: 30, z: 9 },
    { type: 'gunner', x: 26, z: 16 },
    { type: 'scrapper', x: 21, z: 7 },
    // Road: wheeled gunners
    { type: 'rover', x: 44, z: -14 },
    { type: 'rover', x: 48, z: 8 },
    { type: 'rover', x: 45, z: 24 },
    // Gap corridor: thruster hoppers
    { type: 'hopper', x: -36, z: -16 },
    { type: 'hopper', x: -20, z: -12 },
    // Central junk
    { type: 'scrapper', x: -6, z: -3 },
    { type: 'gunner', x: 6, z: -12 },
    // West junk
    { type: 'scrapper', x: -34, z: -34 },
    { type: 'gunner', x: -26, z: -40 },
    // Combat zone: mixed
    { type: 'scrapper', x: 23, z: -29.5 },
    { type: 'scrapper', x: 29, z: -36 },
    { type: 'gunner', x: 34.5, z: -47 },
    { type: 'gunner', x: 22, z: -38 },
    { type: 'hopper', x: 25.5, z: -47 },
    { type: 'hopper', x: 36, z: -44 },
    { type: 'rover', x: 36, z: -33 },
    // Danger arena: heavies
    { type: 'enforcer', x: 0, z: -43 },
    { type: 'juggernaut', x: 0, z: -33 },
    { type: 'lancer', x: -10, z: -48 },
    { type: 'lancer', x: 10, z: -48 },
  ] as { type: string; x: number; z: number }[],

  /** Parts lying on the ground at start: the PART DEPOT (3.5 m grid). */
  parts: [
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
