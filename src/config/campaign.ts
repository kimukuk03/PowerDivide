// Phase 5: the real game map (campaign). Four connected regions, south -> north:
//   Junkyard (start) -> Industrial zone -> Upper district -> Central power plant (goal).
// Coordinates in metres, world -Z = screen up (north). PLACEHOLDER layout - the campaign-map work
// replaces this file's contents (keep the export name and the LevelDef shape).

import type { LevelDef } from './level';

export const CAMPAIGN_LEVEL: LevelDef = {
  id: 'campaign',
  bounds: { minX: -45, maxX: 45, minZ: -150, maxZ: 150 },
  wallHeight: 3,
  playerStart: { x: 0, z: 140 },
  zones: [
    { id: 'c_junk', x: 0, z: 110, w: 90, d: 80, color: 0x3a3226 },
    { id: 'c_ind', x: 0, z: 30, w: 90, d: 80, color: 0x2a3034 },
    { id: 'c_upper', x: 0, z: -50, w: 90, d: 80, color: 0x2c2f3a },
    { id: 'c_plant', x: 0, z: -120, w: 90, d: 60, color: 0x1e2a30 },
  ],
  roads: [],
  obstacles: [
    // region dividers with a gate in the middle
    { x: -26, z: 70, w: 38, d: 1, h: 3 }, { x: 26, z: 70, w: 38, d: 1, h: 3 },
    { x: -26, z: -10, w: 38, d: 1, h: 3 }, { x: 26, z: -10, w: 38, d: 1, h: 3 },
    { x: -26, z: -90, w: 38, d: 1, h: 3 }, { x: 26, z: -90, w: 38, d: 1, h: 3 },
  ],
  rough: [],
  enemies: [
    { type: 'scrapper', x: 5, z: 115, faction: 'junkA', battery01: 0.4 },
    { type: 'gunner', x: -10, z: 30, faction: 'indGuard' },
    { type: 'warden', x: 5, z: -50, faction: 'upperGuard' },
    { type: 'guardian', x: 0, z: -120, faction: 'plantGuard' },
  ],
  wrecks: [],
  parts: [{ id: 'scrap_plate', x: 4, z: 136 }],
  batteries: [],
  scrap: [],
  supplyPoints: [],
  reinforcements: { points: [], types: [] },
  junkCount: 120,
  regions: [
    { id: 'c_junk', rect: { x: 0, z: 110, w: 90, d: 80 }, exit: { x: 0, z: 70 } },
    { id: 'c_ind', rect: { x: 0, z: 30, w: 90, d: 80 }, exit: { x: 0, z: -10 } },
    { id: 'c_upper', rect: { x: 0, z: -50, w: 90, d: 80 }, exit: { x: 0, z: -90 } },
    { id: 'c_plant', rect: { x: 0, z: -120, w: 90, d: 60 }, exit: { x: 0, z: -138 }, charge: 6 },
  ],
  goal: { x: 0, z: -138, radius: 2.5 },
  ecosystemUpkeep: false,
};
