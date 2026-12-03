// Enemy definitions. Enemies wear real parts from PARTS, and drop exactly what they wear,
// so the player can read the loot from the silhouette.

import type { SlotId } from './parts';

export interface EnemyAttack {
  kind: 'melee' | 'ranged';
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
  /** Enemy gives up and returns home past this distance from its spawn. */
  leashRadius?: number;
  bodyColor: number;
  eyeColor: number;
  parts: Partial<Record<SlotId, string>>;
  attacks: EnemyAttack[];
  drops: {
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
    parts: { armL: 'basic_arm', armR: 'basic_arm' },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 6, range: 1.7, arcDeg: 90, windup: 0.55, cooldown: 1.3, knockback: 3 },
    ],
    drops: { battery: 14, steel: 2, parts: [{ slot: 'armL', chance: 0.25 }, { slot: 'armR', chance: 0.25 }] },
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
    parts: { armL: 'basic_arm', armR: 'gun_arm' },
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
    parts: { armL: 'gun_arm', armR: 'hammer_arm', extra: 'overclock_coil' },
    attacks: [
      { kind: 'melee', slot: 'armR', damage: 24, range: 3.3, arcDeg: 150, windup: 0.9, cooldown: 2.0, knockback: 9 },
      { kind: 'ranged', slot: 'armL', damage: 6, range: 16, arcDeg: 0, windup: 0.6, cooldown: 3.0, projectileSpeed: 18, burst: 3, burstInterval: 0.15 },
    ],
    drops: {
      battery: 60, steel: 12,
      parts: [{ slot: 'armR', chance: 1.0 }, { slot: 'extra', chance: 1.0 }, { slot: 'armL', chance: 0.5 }],
    },
  },
};
