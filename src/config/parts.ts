// Part definitions. All part stats are data so balancing never touches game logic.
//
// Visual notes (for the future GLB swap):
// - Every arm model is built so that its origin is the shoulder joint and it extends along -Y.
// - `mountOffset` / `mountRotation` are applied on a dedicated "mount" node, separate from the
//   animated "pivot" node, so a Meshy GLB can be re-aligned here without touching animation code.
// - `glbUrl` is reserved for Phase 2+: when set, the loader will use it instead of the primitive model.

export type SlotId = 'armL' | 'armR' | 'extra';
export type SlotType = 'arm' | 'extra';
export type AttackStyle = 'jab' | 'slam' | 'shoot';
export type PartModelId = 'stub' | 'basic_arm' | 'hammer_arm' | 'gun_arm' | 'overclock_coil';

export interface WeaponStats {
  kind: 'melee' | 'ranged';
  style: AttackStyle;
  damage: number;
  /** Seconds between attacks (includes windup). */
  cooldown: number;
  /** Seconds from click to the hit / shot. */
  windup: number;
  /** Melee reach or projectile max distance (m). */
  range: number;
  /** Melee cone width in degrees (ignored for ranged). */
  arcDeg: number;
  /** Battery spent per attack. */
  energy: number;
  knockback: number;
  projectileSpeed?: number;
  /** Freeze-frame on melee hit, seconds. */
  hitstop?: number;
  /** Camera shake on hit. */
  shake?: number;
}

export interface PartDef {
  id: string;
  name: string;
  description: string;
  slotType: SlotType;
  /** Battery per second while equipped. */
  upkeep: number;
  /** Seconds to install (player can't move, this slot can't attack). */
  installTime: number;
  /** Seconds to remove (faster than install). */
  removeTime: number;
  /** Stub parts represent an empty socket; they are never dropped. */
  droppable: boolean;
  weapon?: WeaponStats;
  modifiers?: { damageMul?: number; rateMul?: number };
  visual: {
    model: PartModelId;
    color: number;
    accent: number;
    scale?: number;
    mountOffset?: [number, number, number];
    mountRotation?: [number, number, number];
    glbUrl?: string;
  };
}

export const PARTS: Record<string, PartDef> = {
  stub: {
    id: 'stub',
    name: 'Bare Socket',
    description: 'Empty arm socket. A feeble jab with exposed wiring.',
    slotType: 'arm',
    upkeep: 0,
    installTime: 0,
    removeTime: 0,
    droppable: false,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 4, cooldown: 0.55, windup: 0.06, range: 1.4, arcDeg: 70,
      energy: 0.15, knockback: 1,
    },
    visual: { model: 'stub', color: 0x55585e, accent: 0xffa040 },
  },
  basic_arm: {
    id: 'basic_arm',
    name: 'Scrap Arm',
    description: 'Fast, cheap punches. Low damage, very low power draw.',
    slotType: 'arm',
    upkeep: 0.08,
    installTime: 2.5,
    removeTime: 0.9,
    droppable: true,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 9, cooldown: 0.38, windup: 0.07, range: 1.9, arcDeg: 80,
      energy: 0.35, knockback: 2.5, hitstop: 0.02, shake: 0.05,
    },
    visual: { model: 'basic_arm', color: 0x8a8f96, accent: 0x5d6168 },
  },
  hammer_arm: {
    id: 'hammer_arm',
    name: 'Crusher Arm',
    description: 'Huge overhead slam. Wide arc, slow, power hungry - one-shots scrappers.',
    slotType: 'arm',
    upkeep: 0.45,
    installTime: 3.5,
    removeTime: 1.2,
    droppable: true,
    weapon: {
      kind: 'melee', style: 'slam',
      damage: 44, cooldown: 1.25, windup: 0.35, range: 3.1, arcDeg: 140,
      energy: 2.6, knockback: 7, hitstop: 0.07, shake: 0.35,
    },
    visual: { model: 'hammer_arm', color: 0x6b6f75, accent: 0xf2b630 },
  },
  gun_arm: {
    id: 'gun_arm',
    name: 'Rivet Gun Arm',
    description: 'Rapid ranged rivets. Every shot costs power.',
    slotType: 'arm',
    upkeep: 0.3,
    installTime: 3.0,
    removeTime: 1.0,
    droppable: true,
    weapon: {
      kind: 'ranged', style: 'shoot',
      damage: 11, cooldown: 0.24, windup: 0, range: 24, arcDeg: 0,
      energy: 0.8, knockback: 1.5, projectileSpeed: 38, shake: 0.03,
    },
    visual: { model: 'gun_arm', color: 0x4a5560, accent: 0x40d0ff },
  },
  overclock_coil: {
    id: 'overclock_coil',
    name: 'Overclock Coil',
    description: 'Back-mounted coil. +30% damage, +25% attack speed. Heavy upkeep.',
    slotType: 'extra',
    upkeep: 0.65,
    installTime: 2.5,
    removeTime: 0.8,
    droppable: true,
    modifiers: { damageMul: 1.3, rateMul: 1.25 },
    visual: { model: 'overclock_coil', color: 0x3a3d44, accent: 0xff7a1a },
  },
};

export const SLOT_LABEL: Record<SlotId, string> = {
  armL: 'Left Arm',
  armR: 'Right Arm',
  extra: 'Extra Slot',
};

export function slotsForType(t: SlotType): SlotId[] {
  return t === 'arm' ? ['armL', 'armR'] : ['extra'];
}
