// Enemy definitions. Enemies wear real parts from PARTS, and drop exactly what they wear,
// so the player can read the loot from the silhouette.

import type { SlotId } from './parts';

export interface EnemyAttack {
  kind: 'melee' | 'ranged' | 'laser' | 'blaster';
  /** Which arm performs (and animates) the attack. */
  slot: 'armL' | 'armR';
  damage: number;
  range: number;
  arcDeg: number;
  windup: number;
  cooldown: number;
  knockback?: number;
  projectileSpeed?: number;
  burst?: number;
  burstInterval?: number;
  /** Melee: forward lunge speed (m/s) during the strike, so stepping back isn't a free dodge. */
  lunge?: number;
  /** Laser: beam duration (s); `damage` is damage per second. */
  beamDuration?: number;
  /** Blaster: explosion radius (m). */
  blastRadius?: number;
}

export interface EnemyDef {
  id: string;
  name: string;
  hp: number;
  radius: number;
  scale: number;
  speed: number;
  aggroRange: number;
  /** Ranged enemies try to stay inside this band. */
  preferredRange?: [number, number];
  /** Phase 6.1: 0..1 fraction of the target's motion it leads its shots by (0 / absent = aims at the body). */
  leadAim?: number;
  /** Enemy gives up and returns home past this distance from its spawn. */
  leashRadius?: number;
  /** Shield-bearing enemies take reduced damage from the front (except while attacking). */
  guard?: { arcDeg: number; reduction: number };
  bodyColor: number;
  eyeColor: number;
  parts: Partial<Record<SlotId, string>>;
  /** Hand-tuned attacks, used while the ORIGINAL part is still in that arm (grafted parts: config/npc.ts). */
  attacks: EnemyAttack[];
  /**
   * Phase 3 NPC battery: capacity and the random starting fraction range. A wreck keeps the
   * remaining battery x BALANCE.wreck.batteryRecovery (0.5), so ~avg start x max x 0.5 ~= drops.battery.
   */
  battery: { max: number; start: [number, number] };
  /** Never flees (heavies). */
  fearless?: boolean;
  /**
   * Phase 8 (royal guard): fast side-step repositioning while holding range. `speed` = impulse (m/s),
   * `cooldown` s between dashes; more likely right after being hit.
   */
  dash?: { speed: number; cooldown: number };
  /** Phase 8: body height (m) for hit tests / labels when it differs from 2.3 x scale (bosses). */
  height?: number;
  drops: {
    /** Reference only (Phase 1/2 drop value). Wrecks now hold the NPC's real remaining battery. */
    battery: number;
    steel: number;
    parts: { slot: SlotId; chance: number }[];
  };
}

export const ENEMIES: Record<string, EnemyDef> = {
  scrapper: {
    id: 'scrapper',
    name: 'Scrapper',
    hp: 36,
    radius: 0.55,
    scale: 1.0,
    speed: 3.3,
    aggroRange: 8,
    bodyColor: 0x8a5a3a,
    eyeColor: 0xff5030,
    parts: { armL: 'basic_arm', armR: 'basic_arm', core: 'core_common' },
    battery: { max: 40, start: [0.65, 0.85] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 6, range: 1.7, arcDeg: 90, windup: 0.55, cooldown: 1.3, knockback: 3, lunge: 4 },
    ],
    drops: { battery: 15, steel: 2, parts: [{ slot: 'armL', chance: 0.25 }, { slot: 'armR', chance: 0.25 }] },
  },
  // Phase 4: pack hunter (hyena-like). Weak alone, lives in packs of 3-4 (archetype 'packHunter').
  raider: {
    id: 'raider',
    name: 'Raider',
    hp: 40,
    radius: 0.5,
    scale: 0.92,
    speed: 3.8,
    aggroRange: 7,
    bodyColor: 0x9a7a3a,
    eyeColor: 0xffc020,
    parts: { armL: 'basic_arm', armR: 'basic_arm', core: 'core_common' },
    battery: { max: 48, start: [0.65, 0.85] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 6, range: 1.7, arcDeg: 90, windup: 0.5, cooldown: 1.25, knockback: 2.5, lunge: 4.5 },
    ],
    drops: { battery: 14, steel: 2, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
  // Phase 4: scavenger. Avoids fights, picks over abandoned wrecks, flees on wheels (archetype 'scavenger').
  scavenger: {
    id: 'scavenger',
    name: 'Scavenger',
    hp: 28,
    radius: 0.55,
    scale: 0.95,
    speed: 5.0,
    aggroRange: 4,
    bodyColor: 0x56664c,
    eyeColor: 0x80ff60,
    parts: { armR: 'basic_arm', legs: 'legs_wheeled', extra: 'back_maint', core: 'core_common' },
    battery: { max: 44, start: [0.4, 0.6] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 4, range: 1.6, arcDeg: 80, windup: 0.5, cooldown: 1.4, knockback: 2, lunge: 3 },
    ],
    drops: { battery: 12, steel: 3, parts: [{ slot: 'armR', chance: 1 }, { slot: 'legs', chance: 1 }] },
  },
  gunner: {
    id: 'gunner',
    name: 'Gunner',
    hp: 30,
    radius: 0.55,
    scale: 1.0,
    speed: 3.0,
    aggroRange: 15,
    preferredRange: [8, 12],
    bodyColor: 0x4f6b5a,
    eyeColor: 0x40d0ff,
    parts: { armL: 'basic_arm', armR: 'gun_arm', core: 'core_common' },
    battery: { max: 48, start: [0.65, 0.85] },
    attacks: [
      { kind: 'ranged', slot: 'armR', damage: 6, range: 15, arcDeg: 0, windup: 0.75, cooldown: 1.8, projectileSpeed: 16 },
    ],
    drops: { battery: 18, steel: 3, parts: [{ slot: 'armR', chance: 1.0 }] },
  },
  enforcer: {
    id: 'enforcer',
    name: 'Enforcer',
    hp: 240,
    radius: 0.85,
    scale: 1.45,
    speed: 2.5,
    aggroRange: 13,
    leashRadius: 17,
    bodyColor: 0x5b5f8a,
    eyeColor: 0xff2040,
    parts: { armL: 'gun_arm', armR: 'hammer_arm', extra: 'back_autogun', core: 'core_military' },
    leadAim: 0.5,
    battery: { max: 150, start: [0.7, 0.9] },
    fearless: true,
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 24, range: 3.3, arcDeg: 150, windup: 0.9, cooldown: 2.0, knockback: 9, lunge: 3 },
      { kind: 'ranged', slot: 'armL', damage: 6, range: 16, arcDeg: 0, windup: 0.6, cooldown: 3.0, projectileSpeed: 18, burst: 3, burstInterval: 0.15 },
    ],
    drops: {
      battery: 60, steel: 12,
      parts: [{ slot: 'armR', chance: 1.0 }, { slot: 'extra', chance: 1.0 }, { slot: 'armL', chance: 0.5 }],
    },
  },
  rover: {
    id: 'rover',
    name: 'Rover',
    hp: 34,
    radius: 0.6,
    scale: 1.0,
    speed: 6.5,
    aggroRange: 16,
    preferredRange: [6, 11],
    bodyColor: 0x7a6a30,
    eyeColor: 0xffd040,
    parts: { armL: 'basic_arm', armR: 'mg_arm', legs: 'legs_wheeled', core: 'core_common' },
    battery: { max: 54, start: [0.65, 0.85] },
    attacks: [
      // Phase 6.1: machine-gun bursts (many light rounds)
      { kind: 'ranged', slot: 'armR', damage: 2.2, range: 13, arcDeg: 0, windup: 0.5, cooldown: 2.0, projectileSpeed: 34, burst: 8, burstInterval: 0.08 },
    ],
    drops: { battery: 20, steel: 3, parts: [{ slot: 'legs', chance: 0.7 }, { slot: 'armR', chance: 0.3 }] },
  },
  lancer: {
    id: 'lancer',
    name: 'Lancer',
    hp: 50,
    radius: 0.55,
    scale: 1.0,
    speed: 2.8,
    aggroRange: 15,
    preferredRange: [7, 11],
    bodyColor: 0x6a3048,
    eyeColor: 0xff3a6a,
    parts: { armL: 'basic_arm', armR: 'laser_arm', core: 'core_military' },
    battery: { max: 64, start: [0.65, 0.85] },
    attacks: [
      { kind: 'laser', slot: 'armR', damage: 9, range: 13, arcDeg: 0, windup: 0.9, cooldown: 3.2, beamDuration: 1.4 },
    ],
    drops: { battery: 24, steel: 3, parts: [{ slot: 'armR', chance: 1.0 }] },
  },
  hopper: {
    id: 'hopper',
    name: 'Hopper',
    hp: 40,
    radius: 0.6,
    scale: 1.0,
    speed: 3.6,
    aggroRange: 15,
    preferredRange: [8, 12],
    bodyColor: 0x384a6a,
    eyeColor: 0xb060ff,
    parts: { armL: 'basic_arm', armR: 'blaster_arm', legs: 'legs_thruster', core: 'core_industrial' },
    battery: { max: 64, start: [0.65, 0.85] },
    attacks: [
      { kind: 'blaster', slot: 'armR', damage: 14, range: 15, arcDeg: 0, windup: 0.7, cooldown: 2.4, projectileSpeed: 11, blastRadius: 2.2 },
    ],
    drops: { battery: 24, steel: 3, parts: [{ slot: 'armR', chance: 1.0 }, { slot: 'legs', chance: 0.7 }] },
  },
  juggernaut: {
    id: 'juggernaut',
    name: 'Juggernaut',
    hp: 170,
    radius: 0.8,
    scale: 1.25,
    speed: 2.4,
    aggroRange: 11,
    leashRadius: 18,
    bodyColor: 0x5a4a2a,
    eyeColor: 0xff8020,
    parts: { armL: 'shield_arm', armR: 'hammer_arm', legs: 'legs_tracked', extra: 'back_harpoon', core: 'core_industrial' },
    guard: { arcDeg: 120, reduction: 0.6 },
    battery: { max: 115, start: [0.7, 0.9] },
    fearless: true,
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 20, range: 3.0, arcDeg: 140, windup: 0.85, cooldown: 2.2, knockback: 8, lunge: 5 },
    ],
    drops: { battery: 45, steel: 10, parts: [{ slot: 'legs', chance: 1.0 }, { slot: 'armL', chance: 1.0 }, { slot: 'armR', chance: 0.4 }] },
  },

  // ------------------------------------------------------------------ Phase 5 campaign roles
  // Existing parts only; roles differ by loadout, behaviour numbers and colour (not just more hp).

  /** Industrial worker: tracked hauler with a crusher. Slow, hits hard up close, drops good parts. */
  worker: {
    id: 'worker',
    name: 'Worker',
    hp: 70,
    radius: 0.72,
    scale: 1.15,
    speed: 2.6,
    aggroRange: 7,
    leashRadius: 16,
    bodyColor: 0x8a7a40,
    eyeColor: 0xffb020,
    parts: { armL: 'basic_arm', armR: 'hammer_arm', legs: 'legs_tracked', core: 'core_industrial' },
    battery: { max: 70, start: [0.5, 0.7] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 15, range: 2.8, arcDeg: 130, windup: 0.9, cooldown: 2.3, knockback: 6, lunge: 3 },
    ],
    drops: { battery: 30, steel: 6, parts: [{ slot: 'armR', chance: 1 }, { slot: 'legs', chance: 1 }, { slot: 'armL', chance: 1 }] },
  },
  /** Surveillance / scout: lens-eyed laser hoverer that keeps its distance. */
  sentinel: {
    id: 'sentinel',
    name: 'Sentinel',
    hp: 48,
    // Phase 9: upper soldiers are a size class above the lower city (was 1.0 / 0.6)
    radius: 0.75,
    scale: 1.3,
    speed: 3.6,
    aggroRange: 17,
    preferredRange: [9, 13],
    leadAim: 0.55,
    bodyColor: 0x3a4a5a,
    eyeColor: 0x60e0ff,
    parts: { armL: 'basic_arm', armR: 'laser_arm', legs: 'legs_thruster', core: 'core_military' },
    battery: { max: 80, start: [0.75, 0.9] },
    attacks: [
      { kind: 'laser', slot: 'armR', damage: 9, range: 14, arcDeg: 0, windup: 0.9, cooldown: 3.0, beamDuration: 1.3 },
    ],
    drops: { battery: 32, steel: 4, parts: [{ slot: 'armR', chance: 1 }, { slot: 'legs', chance: 1 }, { slot: 'armL', chance: 1 }] },
  },
  /** Upper-district guard: tidy shield + rivet gun, holds a line in formation with its squad. */
  warden: {
    id: 'warden',
    name: 'Warden',
    hp: 85,
    radius: 0.85,
    scale: 1.4,
    speed: 3.0,
    aggroRange: 15,
    leashRadius: 20,
    preferredRange: [7, 11],
    guard: { arcDeg: 110, reduction: 0.6 },
    bodyColor: 0xb4bcc6,
    eyeColor: 0x40c0ff,
    parts: { armL: 'shield_arm', armR: 'gun_arm', extra: 'back_shield', core: 'core_military' },
    leadAim: 0.6,
    battery: { max: 100, start: [0.8, 0.95] },
    attacks: [
      { kind: 'ranged', slot: 'armR', damage: 7, range: 15, arcDeg: 0, windup: 0.7, cooldown: 2.2, projectileSpeed: 20, burst: 2, burstInterval: 0.18 },
    ],
    drops: { battery: 45, steel: 6, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
  /** Temporary guardian of the central console (stand-in until the real final boss). */
  guardian: {
    id: 'guardian',
    name: 'Guardian',
    hp: 380,
    radius: 0.95,
    scale: 1.6,
    speed: 2.3,
    aggroRange: 16,
    leashRadius: 20,
    fearless: true,
    bodyColor: 0xd8c690,
    eyeColor: 0x40e0ff,
    parts: { armL: 'blaster_arm', armR: 'hammer_arm', extra: 'back_autogun', legs: 'legs_tracked', core: 'core_military' },
    leadAim: 0.4,
    battery: { max: 200, start: [0.9, 1.0] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 26, range: 3.4, arcDeg: 150, windup: 0.95, cooldown: 2.2, knockback: 10, lunge: 3 },
      { kind: 'blaster', slot: 'armL', damage: 16, range: 15, arcDeg: 0, windup: 0.8, cooldown: 2.8, projectileSpeed: 12, blastRadius: 2.6 },
    ],
    drops: { battery: 80, steel: 20, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }, { slot: 'extra', chance: 1 }, { slot: 'legs', chance: 1 }] },
  },
  // ====================================================================== Phase 8: bosses + royal guard
  // Boss combat is driven by a boss brain (src/game/boss/*, numbers in config/bosses.ts); `attacks`
  // here are only the fallback for the generic NPC code and the debug panel.
  /** Mid boss: the Purge Captain (industrial -> upper-city gate). Its real parts are the reward. */
  purge_captain: {
    id: 'purge_captain',
    name: 'Purge Captain',
    hp: 900,
    radius: 1.5,
    scale: 2.0,
    height: 6.0,
    speed: 3.6,
    aggroRange: 28,
    fearless: true,
    bodyColor: 0x6a5a4a,
    eyeColor: 0xff6a20,
    parts: { armL: 'purge_gun', armR: 'purge_hammer', extra: 'back_purge', legs: 'legs_purge', core: 'core_warlord' },
    leadAim: 0.35,
    battery: { max: 400, start: [1, 1] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 30, range: 4.2, arcDeg: 150, windup: 1.0, cooldown: 2.4, knockback: 12, lunge: 3 },
      { kind: 'ranged', slot: 'armL', damage: 5, range: 20, arcDeg: 0, windup: 0.6, cooldown: 2.5, projectileSpeed: 34, burst: 8, burstInterval: 0.1 },
    ],
    drops: { battery: 150, steel: 30, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }, { slot: 'extra', chance: 1 }, { slot: 'core', chance: 1 }] },
  },
  /** Royal guard: the sanctum's court guard. Short-charge lance beams, precise bolts, fast side steps. */
  royal_guard: {
    id: 'royal_guard',
    name: 'Royal Guard',
    hp: 120,
    radius: 0.75,
    scale: 1.35,
    speed: 4.4,
    aggroRange: 20,
    leashRadius: 24,
    preferredRange: [7, 12],
    fearless: true,
    dash: { speed: 11, cooldown: 2.6 },
    bodyColor: 0xe8ebf0,
    eyeColor: 0x80d8ff,
    parts: { armL: 'guard_bolt', armR: 'guard_lance', core: 'core_military' },
    leadAim: 0.45,
    battery: { max: 160, start: [0.95, 1] },
    attacks: [
      { kind: 'laser', slot: 'armR', damage: 13, range: 15, arcDeg: 0, windup: 0.85, cooldown: 3.4, beamDuration: 0.7 },
      { kind: 'ranged', slot: 'armL', damage: 9, range: 18, arcDeg: 0, windup: 0.45, cooldown: 1.7, projectileSpeed: 30, burst: 2, burstInterval: 0.16 },
    ],
    drops: { battery: 50, steel: 8, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }, { slot: 'core', chance: 1 }] },
  },
  /** Final boss: the sanctum's sovereign. Her body and parts stay as a wreck (never wearable). */
  sovereign: {
    id: 'sovereign',
    name: 'Sovereign',
    hp: 1300,
    radius: 0.85,
    scale: 1.42,
    height: 3.8,
    speed: 4.6,
    aggroRange: 40,
    fearless: true,
    bodyColor: 0xeef0f4,
    eyeColor: 0xffe0a0,
    parts: { armL: 'sovereign_arm', armR: 'sovereign_arm', legs: 'legs_sovereign', core: 'core_sovereign' },
    battery: { max: 500, start: [1, 1] },
    attacks: [
      { kind: 'laser', slot: 'armR', damage: 16, range: 18, arcDeg: 0, windup: 0.9, cooldown: 3, beamDuration: 0.8 },
    ],
    drops: { battery: 0, steel: 0, parts: [] },
  },
  // ====================================================================== Phase 7: social roles
  /** Slum resident: non-combatant majority. Scrap fists only for self-defence; runs / hides when shooting starts. */
  resident: {
    id: 'resident',
    name: 'Resident',
    hp: 28,
    radius: 0.5,
    scale: 0.95,
    speed: 3.0,
    aggroRange: 0,
    bodyColor: 0x7a6a58,
    eyeColor: 0xffd080,
    parts: { armL: 'basic_arm', armR: 'basic_arm', core: 'core_common' },
    battery: { max: 36, start: [0.35, 0.6] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 4, range: 1.6, arcDeg: 80, windup: 0.6, cooldown: 1.5, knockback: 2, lunge: 3 },
    ],
    drops: { battery: 10, steel: 2, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
  /** Slum mechanic: cuts, carries and welds plates at the workshops; patches its own body (salvages ground plates). */
  mechanic: {
    id: 'mechanic',
    name: 'Mechanic',
    hp: 34,
    radius: 0.55,
    scale: 1.0,
    speed: 2.9,
    aggroRange: 0,
    bodyColor: 0x6a6450,
    eyeColor: 0xffa040,
    parts: { armL: 'basic_arm', armR: 'basic_arm', extra: 'back_maint', core: 'core_common' },
    battery: { max: 44, start: [0.45, 0.7] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 5, range: 1.7, arcDeg: 80, windup: 0.6, cooldown: 1.5, knockback: 2.5, lunge: 3 },
    ],
    drops: { battery: 12, steel: 4, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }, { slot: 'extra', chance: 1 }] },
  },
  /** Slum thug: gangs in the danger alleys. Threatens, then attacks the player who comes close. */
  thug: {
    id: 'thug',
    name: 'Thug',
    hp: 40,
    radius: 0.56,
    scale: 1.02,
    speed: 3.4,
    aggroRange: 9,
    leashRadius: 22,
    bodyColor: 0x5a3a34,
    eyeColor: 0xff3020,
    parts: { armL: 'basic_arm', armR: 'basic_arm', core: 'core_common' },
    battery: { max: 44, start: [0.55, 0.8] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 7, range: 1.7, arcDeg: 90, windup: 0.5, cooldown: 1.2, knockback: 3, lunge: 4.5 },
    ],
    drops: { battery: 15, steel: 2, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
  /** Slum vigilante: guards the living quarter entrances; protects residents from thugs / raiders. */
  vigilante: {
    id: 'vigilante',
    name: 'Vigilante',
    hp: 46,
    radius: 0.56,
    scale: 1.02,
    speed: 3.1,
    aggroRange: 0,
    preferredRange: [6, 10],
    bodyColor: 0x4c5a62,
    eyeColor: 0x9ff0ff,
    parts: { armL: 'basic_arm', armR: 'gun_arm', core: 'core_common' },
    battery: { max: 50, start: [0.6, 0.8] },
    attacks: [
      { kind: 'ranged', slot: 'armR', damage: 6, range: 14, arcDeg: 0, windup: 0.75, cooldown: 1.8, projectileSpeed: 16 },
    ],
    drops: { battery: 16, steel: 3, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
  /** Industrial laborer: hauls cargo, works the machines; not a fighter (defends itself when hit). */
  laborer: {
    id: 'laborer',
    name: 'Laborer',
    hp: 60,
    radius: 0.7,
    scale: 1.12,
    speed: 2.6,
    aggroRange: 0,
    bodyColor: 0x8a7a40,
    eyeColor: 0xffb020,
    parts: { armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_tracked', core: 'core_industrial' },
    battery: { max: 70, start: [0.55, 0.75] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 8, range: 1.9, arcDeg: 90, windup: 0.7, cooldown: 1.6, knockback: 4, lunge: 2 },
    ],
    drops: { battery: 26, steel: 5, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }, { slot: 'legs', chance: 1 }] },
  },
  /** Upper-city citizen: tall, clean, decorated civilian (non-combat). */
  citizen: {
    id: 'citizen',
    name: 'Citizen',
    hp: 50,
    radius: 0.58,
    scale: 1.12,
    speed: 3.0,
    aggroRange: 0,
    bodyColor: 0xd8dde4,
    eyeColor: 0x9fd8ff,
    parts: { armL: 'basic_arm', armR: 'basic_arm', core: 'core_military' },
    battery: { max: 90, start: [0.85, 1] },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 4, range: 1.7, arcDeg: 80, windup: 0.6, cooldown: 1.6, knockback: 2, lunge: 2 },
    ],
    drops: { battery: 40, steel: 4, parts: [{ slot: 'armL', chance: 1 }, { slot: 'armR', chance: 1 }] },
  },
};
