// Part definitions. All part stats are data so balancing never touches game logic.
//
// Visual notes (for the future GLB swap):
// - Arm models: origin = shoulder joint, extending along -Y. Legs models: origin = ground centre,
//   forward +Z, and they report their own hip height.
// - `mountOffset` / `mountRotation` are applied on a dedicated "mount" node, separate from the
//   animated "pivot" node, so a Meshy GLB can be re-aligned here without touching animation code.
// - `glbUrl` is reserved: when set, a loader can use it instead of the primitive model.
//
// Adding a new part = add an entry here + (if it has a new look) a model builder.
// Adding a new weapon *behaviour* = add a WeaponKind + a file in src/game/weapons/.

export type SlotId = 'armL' | 'armR' | 'extra' | 'legs';
export type SlotType = 'arm' | 'extra' | 'legs';
export type AttackStyle = 'jab' | 'slam' | 'shoot' | 'beam' | 'guard';
/** Selects the behaviour module in src/game/weapons/. */
export type WeaponKind = 'melee' | 'projectile' | 'laser' | 'blaster' | 'shield';
export type LegsKind = 'biped' | 'tracked' | 'thruster' | 'wheeled';
/** Terrain collider categories (see core/collision.ts). */
export type TerrainKind = 'solid' | 'low' | 'debris' | 'gap';

export type PartModelId =
  | 'stub' | 'basic_arm' | 'hammer_arm' | 'gun_arm' | 'laser_arm' | 'blaster_arm' | 'shield_arm'
  | 'overclock_coil' | 'scrap_plate'
  | 'legs_biped' | 'legs_tracked' | 'legs_thruster' | 'legs_wheeled';

export interface WeaponStats {
  kind: WeaponKind;
  style: AttackStyle;
  /** Per hit (melee/projectile/blaster). For laser: base damage per second. */
  damage: number;
  /** Seconds between attacks (includes windup). Laser/shield: ignored (continuous). */
  cooldown: number;
  /** Seconds from click to the hit / shot. */
  windup: number;
  /** Melee reach, projectile / beam max distance (m). */
  range: number;
  /** Melee cone width in degrees. */
  arcDeg: number;
  /** Battery per attack. For continuous weapons (laser, shield) use `energyPerSec`. */
  energy: number;
  /** Battery per second while a continuous weapon is active. */
  energyPerSec?: number;
  knockback: number;
  projectileSpeed?: number;
  /** Freeze-frame on melee hit, seconds. */
  hitstop?: number;
  /** Camera shake on hit. */
  shake?: number;
  /** Laser: damage multiplier ramps 1 -> maxMul over rampTime of continuous hits on one target. */
  laser?: { rampTime: number; maxMul: number; resetDelay: number };
  /** Blaster: explosion radius (m). Explosion damage = `damage`. */
  blast?: { radius: number };
  /** Shield: frontal arc, damage reduction (0..1) and movement multiplier while raised. */
  shield?: { arcDeg: number; reduction: number; moveMul: number };
}

export interface LegsAbility {
  /** dash: short burst + i-frames. ram: tracked charge that crushes debris & shoves robots.
   *  boost: thruster hop over low walls / debris / gaps. nitro: wheeled top-speed burst. */
  kind: 'dash' | 'ram' | 'boost' | 'nitro';
  cooldown: number;
  energy: number;
  /** Ability duration (s). */
  duration: number;
  /** Speed during the ability (m/s), or speed multiplier for nitro. */
  speed: number;
}

export interface LegsStats {
  kind: LegsKind;
  maxSpeed: number;
  /** m/s^2 */
  accel: number;
  /** m/s^2 when no input. */
  decel: number;
  /** Fraction of speed lost per radian of heading change (0 = none). */
  turnPenalty: number;
  /** Max heading change rate in rad/s (Infinity-like large value = instant). */
  turnRate: number;
  /** Extra battery per second while moving at full speed. */
  moveDrain: number;
  /** Speed multiplier on rough ground (1 = no penalty). */
  roughMul: number;
  /** Terrain kinds this chassis can drive over on the ground. */
  passes: TerrainKind[];
  /** Breaks debris colliders by driving into them. */
  crushes: boolean;
  ability: LegsAbility;
}

export interface PartDef {
  id: string;
  name: string;
  description: string;
  slotType: SlotType;
  /** Battery per second while equipped. */
  upkeep: number;
  /** Seconds to install (player can't move, this slot can't be used). */
  installTime: number;
  /** Seconds to remove (faster than install). */
  removeTime: number;
  /** Stub parts represent an empty socket; they are never dropped. */
  droppable: boolean;
  /** Legs cannot be removed on their own in Phase 2, only swapped. */
  removable: boolean;
  /**
   * Phase 4: a HELD item (scrap plate), not a limb. An arm grabs it (the arm part stays installed
   * underneath); while held, that arm uses this part's `weapon` instead of its own. Grabbing is
   * quick (installTime), dropping is instant. Held items never go into slots or wrecks.
   */
  held?: boolean;
  weapon?: WeaponStats;
  legs?: LegsStats;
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

const arm = (p: Omit<PartDef, 'slotType' | 'droppable' | 'removable'> & { droppable?: boolean }): PartDef =>
  ({ slotType: 'arm', droppable: true, removable: true, ...p });

export const PARTS: Record<string, PartDef> = {
  // ------------------------------------------------------------------ arms
  stub: arm({
    id: 'stub',
    name: 'Bare Socket',
    description: 'Empty arm socket. A feeble jab with exposed wiring.',
    upkeep: 0, installTime: 0, removeTime: 0, droppable: false,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 4, cooldown: 0.55, windup: 0.06, range: 1.4, arcDeg: 70,
      energy: 0.03, knockback: 1,
    },
    visual: { model: 'stub', color: 0x55585e, accent: 0xffa040 },
  }),
  basic_arm: arm({
    id: 'basic_arm',
    name: 'Scrap Arm',
    description: 'Scrap claw fist. Fast, cheap punches. Low damage, very low power draw.',
    upkeep: 0.1, installTime: 2.5, removeTime: 0.9,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 9, cooldown: 0.38, windup: 0.07, range: 1.9, arcDeg: 80,
      energy: 0.08, knockback: 2.5, hitstop: 0.02, shake: 0.04,
    },
    visual: { model: 'basic_arm', color: 0x8a8f96, accent: 0xa65a2e },
  }),
  hammer_arm: arm({
    id: 'hammer_arm',
    name: 'Hydraulic Crusher Arm',
    description: 'Hydraulic sledge. Huge overhead slam, wide arc, heavy knockback, smashes scrap. High upkeep.',
    upkeep: 0.6, installTime: 3.5, removeTime: 1.2,
    weapon: {
      kind: 'melee', style: 'slam',
      damage: 44, cooldown: 1.25, windup: 0.35, range: 3.1, arcDeg: 140,
      energy: 0.6, knockback: 7, hitstop: 0.07, shake: 0.25,
    },
    visual: { model: 'hammer_arm', color: 0x6b6f75, accent: 0xf2b630 },
  }),
  gun_arm: arm({
    id: 'gun_arm',
    name: 'Rivet Gun Arm',
    description: 'Industrial pneumatic rivet gun. Steady ranged fire. Reliable all-rounder.',
    upkeep: 0.45, installTime: 3.0, removeTime: 1.0,
    weapon: {
      kind: 'projectile', style: 'shoot',
      damage: 11, cooldown: 0.24, windup: 0, range: 24, arcDeg: 0,
      energy: 0.1, knockback: 1.5, projectileSpeed: 38, shake: 0.02,
    },
    visual: { model: 'gun_arm', color: 0x4a5560, accent: 0x40d0ff },
  }),
  laser_arm: arm({
    id: 'laser_arm',
    name: 'Focus Laser Arm',
    description: 'Rare high-tech emitter. Hold to fire a continuous beam; damage ramps up the longer it stays on one target.',
    upkeep: 0.55, installTime: 3.0, removeTime: 1.0,
    weapon: {
      kind: 'laser', style: 'beam',
      damage: 12, cooldown: 0, windup: 0, range: 15, arcDeg: 0,
      energy: 0, energyPerSec: 0.5, knockback: 0,
      laser: { rampTime: 2.0, maxMul: 3.0, resetDelay: 0.35 },
    },
    visual: { model: 'laser_arm', color: 0x3c4450, accent: 0xff3a6a },
  }),
  blaster_arm: arm({
    id: 'blaster_arm',
    name: 'Scrap Autocannon Arm',
    description: 'Heavy autocannon. Slow explosive shells that burst on impact. Splash damage for crowds.',
    upkeep: 0.55, installTime: 3.0, removeTime: 1.0,
    weapon: {
      kind: 'blaster', style: 'shoot',
      damage: 22, cooldown: 0.85, windup: 0.05, range: 20, arcDeg: 0,
      energy: 0.4, knockback: 4, projectileSpeed: 16, shake: 0.12,
      blast: { radius: 2.6 },
    },
    visual: { model: 'blaster_arm', color: 0x4e5642, accent: 0xe0502a },
  }),
  shield_arm: arm({
    id: 'shield_arm',
    name: 'Bulwark Riot Shield Arm',
    description: 'Heavy riot shield. Hold its button to raise it. Blocks most frontal damage, not sides or back.',
    upkeep: 0.2, installTime: 2.5, removeTime: 0.9,
    weapon: {
      kind: 'shield', style: 'guard',
      damage: 0, cooldown: 0, windup: 0, range: 0, arcDeg: 0,
      energy: 0, energyPerSec: 0.35, knockback: 0,
      shield: { arcDeg: 110, reduction: 0.7, moveMul: 0.8 },
    },
    visual: { model: 'shield_arm', color: 0x5a6470, accent: 0x50ffd0 },
  }),

  // Phase 4: start-area scrap plate. Held in an arm's hand (not a limb), weaker & narrower than the
  // Bulwark Shield, almost free to run.
  scrap_plate: {
    id: 'scrap_plate',
    name: 'Scrap Plate',
    description: 'A dented armour plate. Grab it with one arm and hold the button to block frontal hits. Weaker and narrower than a real shield.',
    slotType: 'arm', held: true,
    upkeep: 0.02, installTime: 0.5, removeTime: 0,
    droppable: true, removable: true,
    weapon: {
      kind: 'shield', style: 'guard',
      damage: 0, cooldown: 0, windup: 0, range: 0, arcDeg: 0,
      energy: 0, energyPerSec: 0.05, knockback: 0,
      shield: { arcDeg: 75, reduction: 0.45, moveMul: 0.85 },
    },
    visual: { model: 'scrap_plate', color: 0x6e665a, accent: 0x8a5a30 },
  },

  // ------------------------------------------------------------------ extra
  overclock_coil: {
    id: 'overclock_coil',
    name: 'Overclock Coil',
    description: 'Back-mounted coil. +30% damage, +25% attack speed. Heavy upkeep.',
    slotType: 'extra',
    upkeep: 0.8, installTime: 2.5, removeTime: 0.8,
    droppable: true, removable: true,
    modifiers: { damageMul: 1.3, rateMul: 1.25 },
    visual: { model: 'overclock_coil', color: 0x3a3d44, accent: 0xff7a1a },
  },

  // ------------------------------------------------------------------ legs
  legs_biped: {
    id: 'legs_biped',
    name: 'Biped Legs',
    description: 'Nimble all-rounder. Turns instantly, dashes, cheap to run.',
    slotType: 'legs', upkeep: 0.1, installTime: 3.0, removeTime: 0,
    droppable: true, removable: false,
    legs: {
      kind: 'biped', maxSpeed: 6.0, accel: 45, decel: 45, turnPenalty: 0, turnRate: 100,
      moveDrain: 0.15, roughMul: 0.85, passes: [], crushes: false,
      ability: { kind: 'dash', cooldown: 0.9, energy: 0.6, duration: 0.17, speed: 19 },
    },
    visual: { model: 'legs_biped', color: 0x000000, accent: 0x2a2c31 },
  },
  legs_tracked: {
    id: 'legs_tracked',
    name: 'Tracked Chassis',
    description: 'Steady speed, ignores rough ground, rolls over low walls and crushes scrap. Ram charge.',
    slotType: 'legs', upkeep: 0.4, installTime: 4.0, removeTime: 0,
    droppable: true, removable: false,
    legs: {
      kind: 'tracked', maxSpeed: 5.0, accel: 9, decel: 14, turnPenalty: 0.05, turnRate: 5,
      moveDrain: 0.15, roughMul: 1.0, passes: ['low', 'debris'], crushes: true,
      ability: { kind: 'ram', cooldown: 3.0, energy: 1.5, duration: 0.6, speed: 9 },
    },
    visual: { model: 'legs_tracked', color: 0x3a3c40, accent: 0xd0a020 },
  },
  legs_thruster: {
    id: 'legs_thruster',
    name: 'Thruster Chassis',
    description: 'Hovering frame. Boost-hops over low walls, scrap and gaps. Boost costs extra power.',
    slotType: 'legs', upkeep: 0.3, installTime: 3.5, removeTime: 0,
    droppable: true, removable: false,
    legs: {
      kind: 'thruster', maxSpeed: 5.5, accel: 14, decel: 8, turnPenalty: 0, turnRate: 14,
      moveDrain: 0.15, roughMul: 1.0, passes: [], crushes: false,
      ability: { kind: 'boost', cooldown: 2.2, energy: 2.5, duration: 0.55, speed: 14 },
    },
    visual: { model: 'legs_thruster', color: 0x404650, accent: 0x40c0ff },
  },
  legs_wheeled: {
    id: 'legs_wheeled',
    name: 'Wheeled Chassis',
    description: 'Fast acceleration and top speed on open ground. Sharp turns bleed speed; clutter slows it.',
    slotType: 'legs', upkeep: 0.25, installTime: 3.5, removeTime: 0,
    droppable: true, removable: false,
    legs: {
      kind: 'wheeled', maxSpeed: 10.0, accel: 18, decel: 10, turnPenalty: 0.6, turnRate: 6,
      moveDrain: 0.25, roughMul: 0.5, passes: [], crushes: false,
      ability: { kind: 'nitro', cooldown: 4.0, energy: 1.5, duration: 1.2, speed: 1.5 },
    },
    visual: { model: 'legs_wheeled', color: 0x303236, accent: 0xe04040 },
  },
};

export const SLOT_LABEL: Record<SlotId, string> = {
  armL: 'Left Arm',
  armR: 'Right Arm',
  extra: 'Extra Slot',
  legs: 'Legs',
};

export function slotsForType(t: SlotType): SlotId[] {
  return t === 'arm' ? ['armL', 'armR'] : t === 'extra' ? ['extra'] : ['legs'];
}

/** The part used when a slot is empty (null). */
export function defaultPartFor(slot: SlotId): string | null {
  return slot === 'legs' ? 'legs_biped' : slot === 'extra' ? null : 'stub';
}
