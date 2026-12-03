// Test map layout: a small junkyard. Coordinates are metres on the XZ plane.
// Screen "up" is world -Z (north). The player starts in the south.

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

export const LEVEL = {
  halfSize: 40,
  wallHeight: 3,
  playerStart: { x: 0, z: 32 },

  zones: [
    { name: 'START', x: 0, z: 32, w: 14, d: 10, color: 0x2e3a2e },
    { name: 'WORKBENCH', x: -25, z: 28, w: 14, d: 12, color: 0x1f3448 },
    { name: 'SCRAP FIELD', x: 0, z: 9, w: 26, d: 18, color: 0x3a3226 },
    { name: 'GUN NEST', x: 25, z: -2, w: 18, d: 20, color: 0x26383a },
    { name: 'DANGER - ENFORCER', x: 0, z: -28, w: 27, d: 19, color: 0x4a1f1f },
  ] as ZoneDef[],

  obstacles: [
    // Start / workbench
    { x: -6, z: 26, w: 2, d: 2, h: 1.4 },
    { x: 7, z: 28, w: 3, d: 1.5, h: 1.2 },
    { x: -18, z: 22, w: 1, d: 6, h: 1.6, color: 0x3c4a5a },
    { x: -32, z: 22, w: 6, d: 1, h: 1.6, color: 0x3c4a5a },
    // Scrap field cover
    { x: -9, z: 14, w: 2.5, d: 2.5, h: 1.8 },
    { x: 4, z: 15, w: 2, d: 2, h: 1.3 },
    { x: 10, z: 6, w: 3, d: 2, h: 2.0 },
    { x: -4, z: 3, w: 4, d: 1.2, h: 1.5 },
    { x: -14, z: 4, w: 2, d: 3, h: 2.2 },
    // Gun nest: tall cover walls (block bullets)
    { x: 17, z: 2, w: 1.2, d: 5, h: 2.6, color: 0x4b5258 },
    { x: 22, z: -9, w: 5, d: 1.2, h: 2.6, color: 0x4b5258 },
    { x: 30, z: 6, w: 4, d: 1.2, h: 2.6, color: 0x4b5258 },
    { x: 26, z: -2, w: 2, d: 2, h: 1.5 },
    { x: 33, z: -12, w: 2, d: 4, h: 2.2 },
    // West junk
    { x: -26, z: -4, w: 3, d: 3, h: 2.4 },
    { x: -30, z: 8, w: 2, d: 5, h: 1.6 },
    { x: -20, z: -14, w: 4, d: 1.5, h: 1.8 },
    // Danger arena walls (8 m gate in the south wall)
    { x: -9.5, z: -18.5, w: 9, d: 1, h: 3, color: 0x6a2a2a },
    { x: 9.5, z: -18.5, w: 9, d: 1, h: 3, color: 0x6a2a2a },
    { x: -14.5, z: -28.5, w: 1, d: 21, h: 3, color: 0x6a2a2a },
    { x: 14.5, z: -28.5, w: 1, d: 21, h: 3, color: 0x6a2a2a },
    // Arena cover pillars
    { x: -7, z: -27, w: 1.6, d: 1.6, h: 2.8 },
    { x: 7, z: -27, w: 1.6, d: 1.6, h: 2.8 },
  ] as BoxDef[],

  /** Rough ground (cluttered scrap): wheels slow down a lot, tracks don't care. */
  rough: [] as RectDef[],

  enemies: [
    // Scrap field: weak melee
    { type: 'scrapper', x: -6, z: 10 },
    { type: 'scrapper', x: 5, z: 9 },
    { type: 'scrapper', x: -1, z: 6 },
    { type: 'scrapper', x: 8, z: 16 },
    { type: 'scrapper', x: -11, z: 8 },
    // Gun nest
    { type: 'gunner', x: 22, z: -5 },
    { type: 'gunner', x: 29, z: 1 },
    { type: 'gunner', x: 25, z: 8 },
    { type: 'scrapper', x: 20, z: -1 },
    // West junk
    { type: 'scrapper', x: -24, z: 2 },
    { type: 'scrapper', x: -28, z: -10 },
    { type: 'gunner', x: -22, z: -18 },
    // Danger arena
    { type: 'enforcer', x: 0, z: -30 },
  ] as { type: string; x: number; z: number }[],

  /** Parts lying on the ground at start (workbench: install/remove practice). */
  parts: [
    { id: 'basic_arm', x: -26, z: 27 },
  ] as { id: string; x: number; z: number }[],

  /** Spare battery packs so one mistake isn't an unrecoverable state. */
  batteries: [
    { x: -22, z: 31, amount: 25 },
    { x: 13, z: 24, amount: 20 },
    { x: 34, z: 16, amount: 20 },
    { x: -33, z: -2, amount: 20 },
    { x: 9, z: -14, amount: 25 },
  ],

  scrap: [
    { x: -14, z: 19, amount: 4 },
    { x: 15, z: 18, amount: 4 },
    { x: 30, z: -14, amount: 5 },
    { x: -26, z: -20, amount: 5 },
    { x: -5, z: -14, amount: 5 },
  ],
};
