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

export type SlotId = 'armL' | 'armR' | 'extra' | 'legs' | 'core';
export type SlotType = 'arm' | 'extra' | 'legs' | 'core';
export type AttackStyle = 'jab' | 'slam' | 'shoot' | 'beam' | 'guard';
/** Selects the behaviour module in src/game/weapons/. */
export type WeaponKind = 'melee' | 'projectile' | 'laser' | 'blaster' | 'shield';
export type LegsKind = 'biped' | 'tracked' | 'thruster' | 'wheeled';
/** Terrain collider categories (see core/collision.ts). */
export type TerrainKind = 'solid' | 'low' | 'debris' | 'gap';
/** Phase 6.1: back (extra slot) attachment behaviours (src/game/back/). Limited to these four. */
export type BackKind = 'autogun' | 'shieldArm' | 'maint' | 'harpoon';

export type PartModelId =
  | 'stub' | 'basic_arm' | 'hammer_arm' | 'gun_arm' | 'mg_arm' | 'laser_arm' | 'blaster_arm' | 'shield_arm'
  | 'overclock_coil' | 'scrap_plate'
  | 'back_autogun' | 'back_shield' | 'back_maint' | 'back_harpoon'
  | 'core_junk' | 'core_common' | 'core_industrial' | 'core_military' | 'core_warlord'
  | 'legs_biped' | 'legs_tracked' | 'legs_thruster' | 'legs_wheeled'
  // Phase 8 boss / royal guard parts (models: src/robot/models/boss/*)
  | 'purge_hammer' | 'purge_gun' | 'back_purge' | 'legs_purge'
  | 'sovereign_arm' | 'legs_sovereign'
  | 'guard_lance' | 'guard_bolt' | 'guard_aegis';

/**
 * Phase 6.1 heavy-weapon heat (per arm, per back gun). Each shot adds `perShot` (0..1 scale);
 * heat drops by `cool` per second (x core cooling) once `coolDelay` passed since the last shot.
 * At 1.0 the weapon overheats: it cannot fire for `lockout` seconds (then keeps cooling).
 */
export interface HeatSpec {
  perShot: number;
  cool: number;
  coolDelay: number;
  lockout: number;
}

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
  /**
   * Laser: damage multiplier ramps 1 -> maxMul over rampTime of continuous hits on one target.
   * Phase 8: `charge` = seconds the emitter gathers (glow, no beam) before the beam opens;
   * `burst` = extra one-off damage the opening pulse deals (rewards the charge).
   */
  laser?: { rampTime: number; maxMul: number; resetDelay: number; charge?: number; burst?: number };
  /** Blaster: explosion radius (m). Explosion damage = `damage`. */
  blast?: { radius: number };
  /** Shield: frontal arc, damage reduction (0..1) and movement multiplier while raised. */
  shield?: { arcDeg: number; reduction: number; moveMul: number };
  /** Phase 6.1: random spread (degrees, full cone) of projectile weapons. */
  spreadDeg?: number;
  /** Phase 6.1: heavy weapon heat (machine gun, autocannon). */
  heat?: HeatSpec;
  /** Phase 6.1: fraction (0..1) of each hit that ignores armour and goes straight to the frame (hammer). */
  pierce?: number;
  /** Phase 6.1: slam ground shockwave: robots within `radius` outside the direct cone take damage x `mul` (not hovering ones). */
  shock?: { radius: number; mul: number };
  /** Phase 6.1: melee step forward during the strike (m/s for ~0.18 s). Bipeds lunge further. */
  lunge?: number;
}

/**
 * Phase 6.1 OVERDRIVE (hold Shift): replaces the old per-chassis abilities (dash / ram / boost /
 * nitro). Global multipliers live in BALANCE.overdrive; each chassis adds its own flavour here.
 */
export interface LegsOverdrive {
  /** Top speed x (on top of BALANCE.overdrive.speedMul is NOT applied: this is the chassis value). */
  speedMul: number;
  /** Acceleration x. */
  accelMul: number;
  /** Turn rate x. */
  turnMul: number;
  /** Melee attack rate x (biped joints drive faster); ranged use BALANCE.overdrive.attackRateMul. */
  meleeRateMul?: number;
  /** Tracked: contact shove force / damage x. */
  pushMul?: number;
  /** Thruster: extra terrain kinds passable while overdriven (gaps), extra hover lift (m). */
  passes?: TerrainKind[];
  hoverLift?: number;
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
  /** Phase 6.1: knockback received x this (wheels skid, tracks barely move). */
  knockbackMul: number;
  /** Phase 6.1: robot mass (kg-ish units, see BALANCE.mass) carried without penalty. */
  loadRef: number;
  /** Phase 6.1: accel / top speed loss per 100 % of mass over loadRef (0 = ignores weight). */
  loadSens: number;
  /** Phase 6.1: tracked contact shove (light robots in front are pushed aside and take damage). */
  push?: { damage: number; force: number; cooldown: number };
  overdrive: LegsOverdrive;
}

/** Phase 6.1: power core (slot 'core'). Battery capacity is THE stat; cooling = overdrive / weapon heat dissipation. */
export interface CoreStats {
  /** 0 junk .. 4 mid-boss. */
  tier: number;
  /** Battery max (player). */
  capacity: number;
  /** Overdrive core-heat dissipation & weapon cooling multiplier (1 = common core). */
  cooling: number;
}

/** Phase 6.1: back attachment numbers (one sub-block per kind). */
export interface BackStats {
  kind: BackKind;
  autogun?: {
    damage: number; interval: number; range: number; speed: number; spreadDeg: number;
    /** Turret yaw speed (rad/s). */
    turnRate: number;
    energy: number; heat: HeatSpec;
  };
  shieldArm?: {
    arcDeg: number; reduction: number;
    /** Shield swing speed (rad/s) toward the threat side. */
    turnRate: number;
    /** Seconds to unfold. */
    deployTime: number;
    energyPerSec: number;
  };
  maint?: {
    /** Wreck repair speed x. */
    repairMul: number;
    /** Install / grab time x (< 1 = faster). */
    installMul: number;
  };
  harpoon?: {
    range: number; speed: number; cooldown: number; energy: number; damage: number;
    /** Reel speed (m/s) for a target of equal mass. */
    pullSpeed: number;
    /** Max reel time (s): bosses can never be dragged far. */
    maxPull: number;
    /** Stops pulling at this distance (m, centre to centre). */
    stopDist: number;
    /** Light targets lose their attack windup for this long (s). */
    stun: number;
  };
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
  /** Phase 6.1: mass (see BALANCE.mass). Heavier robots accelerate worse on some chassis. */
  weight?: number;
  /** Phase 6.1: retired part kept for old saves / review pages; never spawned or offered by the debug panel. */
  legacy?: boolean;
  weapon?: WeaponStats;
  legs?: LegsStats;
  core?: CoreStats;
  back?: BackStats;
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
  // Phase 6.1 pacing: lower single-hit damage, higher rates, armour soaks most hits (see BALANCE.armor).
  stub: arm({
    id: 'stub',
    name: 'Bare Socket',
    description: 'Empty arm socket. A feeble jab with exposed wiring.',
    upkeep: 0, installTime: 0, removeTime: 0, droppable: false, weight: 0,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 3, cooldown: 0.5, windup: 0.06, range: 1.4, arcDeg: 70,
      energy: 0.03, knockback: 1,
    },
    visual: { model: 'stub', color: 0x55585e, accent: 0xffa040 },
  }),
  basic_arm: arm({
    id: 'basic_arm',
    name: 'Scrap Arm',
    description: 'Scrap claw fist. Fast, cheap punches. Low damage, very low power draw.',
    upkeep: 0.1, installTime: 2.5, removeTime: 0.9, weight: 1.5,
    weapon: {
      kind: 'melee', style: 'jab',
      damage: 7, cooldown: 0.32, windup: 0.07, range: 1.9, arcDeg: 80,
      energy: 0.08, knockback: 2.5, hitstop: 0.02, shake: 0.04, lunge: 3,
    },
    visual: { model: 'basic_arm', color: 0x8a8f96, accent: 0xa65a2e },
  }),
  hammer_arm: arm({
    id: 'hammer_arm',
    name: 'Hydraulic Crusher Arm',
    description: 'Hydraulic sledge. Huge overhead slam: part of every hit crushes through armour, the ground shock hits everything around. High upkeep.',
    upkeep: 0.6, installTime: 3.5, removeTime: 1.2, weight: 4,
    weapon: {
      kind: 'melee', style: 'slam',
      damage: 34, cooldown: 1.15, windup: 0.35, range: 3.1, arcDeg: 140,
      energy: 0.6, knockback: 9, hitstop: 0.08, shake: 0.28,
      pierce: 0.35, shock: { radius: 3.6, mul: 0.35 }, lunge: 5,
    },
    visual: { model: 'hammer_arm', color: 0x6b6f75, accent: 0xf2b630 },
  }),
  gun_arm: arm({
    id: 'gun_arm',
    name: 'Rivet Gun Arm',
    description: 'Industrial pneumatic rivet gun. Accurate, steady ranged fire that never overheats.',
    upkeep: 0.45, installTime: 3.0, removeTime: 1.0, weight: 2.5,
    weapon: {
      kind: 'projectile', style: 'shoot',
      damage: 8, cooldown: 0.22, windup: 0, range: 24, arcDeg: 0,
      energy: 0.08, knockback: 1.5, projectileSpeed: 38, shake: 0.02, spreadDeg: 0.6,
    },
    visual: { model: 'gun_arm', color: 0x4a5560, accent: 0x40d0ff },
  }),
  // Phase 6.1: real machine gun. Very fast, light rounds, wide-ish spread, overheats in ~2.5 s of fire.
  mg_arm: arm({
    id: 'mg_arm',
    name: 'Belt-fed Machine Gun Arm',
    description: 'Rotary-feed machine gun. Very high fire rate, light rounds, some spread. Overheats under sustained fire.',
    upkeep: 0.5, installTime: 3.0, removeTime: 1.0, weight: 3.5,
    weapon: {
      kind: 'projectile', style: 'shoot',
      damage: 3.2, cooldown: 0.075, windup: 0, range: 18, arcDeg: 0,
      energy: 0.022, knockback: 0.5, projectileSpeed: 46, shake: 0.012, spreadDeg: 5,
      heat: { perShot: 0.03, cool: 0.55, coolDelay: 0.25, lockout: 1.8 },
    },
    visual: { model: 'mg_arm', color: 0x3e4247, accent: 0xffb040 },
  }),
  laser_arm: arm({
    id: 'laser_arm',
    name: 'Focus Laser Arm',
    description: 'Rare high-tech emitter. Hold to fire a continuous beam; damage ramps up the longer it stays on one target.',
    upkeep: 0.55, installTime: 3.0, removeTime: 1.0, weight: 2.5,
    weapon: {
      kind: 'laser', style: 'beam',
      damage: 10, cooldown: 0, windup: 0, range: 15, arcDeg: 0,
      energy: 0, energyPerSec: 0.5, knockback: 0,
      laser: { rampTime: 2.0, maxMul: 3.0, resetDelay: 0.35 },
    },
    visual: { model: 'laser_arm', color: 0x3c4450, accent: 0xff3a6a },
  }),
  blaster_arm: arm({
    id: 'blaster_arm',
    name: 'Scrap Autocannon Arm',
    description: 'Heavy autocannon. Explosive shells that burst on impact. Splash damage for crowds; overheats after a few shells.',
    upkeep: 0.55, installTime: 3.0, removeTime: 1.0, weight: 4.5,
    weapon: {
      kind: 'blaster', style: 'shoot',
      damage: 18, cooldown: 0.7, windup: 0.05, range: 20, arcDeg: 0,
      energy: 0.35, knockback: 4, projectileSpeed: 17, shake: 0.12,
      blast: { radius: 2.6 },
      heat: { perShot: 0.17, cool: 0.4, coolDelay: 0.5, lockout: 2.0 },
    },
    visual: { model: 'blaster_arm', color: 0x4e5642, accent: 0xe0502a },
  }),
  // ---- Phase 8: boss weapons (resized for a normal frame when grafted) and royal-guard emitters
  purge_hammer: arm({
    id: 'purge_hammer',
    name: 'Purge Hammer',
    description: 'The Purge Captain\'s giant hammer, cut down to fit a normal shoulder. Slow, crushing slam with a wide ground shock. Very heavy.',
    upkeep: 0.8, installTime: 4.0, removeTime: 1.4, weight: 6.5,
    weapon: {
      kind: 'melee', style: 'slam',
      damage: 46, cooldown: 1.45, windup: 0.45, range: 3.6, arcDeg: 150,
      energy: 0.9, knockback: 14, hitstop: 0.1, shake: 0.32,
      pierce: 0.45, shock: { radius: 4.6, mul: 0.4 }, lunge: 4,
    },
    visual: { model: 'purge_hammer', color: 0x5a4a3e, accent: 0xff7a30 },
  }),
  purge_gun: arm({
    id: 'purge_gun',
    name: 'Purge Heavy Gun',
    description: 'The Purge Captain\'s heavy suppression gun. Fast heavy rounds that steadily strip armour, strong recoil; overheats under long bursts.',
    upkeep: 0.6, installTime: 3.5, removeTime: 1.2, weight: 5,
    weapon: {
      kind: 'projectile', style: 'shoot',
      damage: 5.5, cooldown: 0.1, windup: 0, range: 22, arcDeg: 0,
      energy: 0.035, knockback: 1.2, projectileSpeed: 44, shake: 0.02, spreadDeg: 3.5,
      heat: { perShot: 0.034, cool: 0.5, coolDelay: 0.3, lockout: 2.2 },
    },
    visual: { model: 'purge_gun', color: 0x4a4038, accent: 0xff7a30 },
  }),
  sovereign_arm: arm({
    id: 'sovereign_arm',
    name: 'Sovereign Arm',
    description: 'A refined emitter arm of the sanctum\'s sovereign. Not a part anyone can wear.',
    upkeep: 0, installTime: 0, removeTime: 0, droppable: false, weight: 2,
    weapon: {
      kind: 'laser', style: 'beam',
      damage: 14, cooldown: 0, windup: 0, range: 18, arcDeg: 0,
      energy: 0, energyPerSec: 0, knockback: 0,
      laser: { rampTime: 1, maxMul: 1, resetDelay: 0.3 },
    },
    visual: { model: 'sovereign_arm', color: 0xeef0f4, accent: 0xffe0a0 },
  }),
  guard_lance: arm({
    id: 'guard_lance',
    name: 'Court Lance Emitter',
    description: 'Royal-guard beam emitter. Hold: a short charge, then a hard opening pulse and a focused beam.',
    upkeep: 0.6, installTime: 3.0, removeTime: 1.0, weight: 2.5,
    weapon: {
      kind: 'laser', style: 'beam',
      damage: 14, cooldown: 0, windup: 0, range: 17, arcDeg: 0,
      energy: 0, energyPerSec: 0.6, knockback: 0,
      laser: { rampTime: 1.4, maxMul: 2.4, resetDelay: 0.35, charge: 0.35, burst: 14 },
    },
    visual: { model: 'guard_lance', color: 0xe6e9ee, accent: 0x7ad8ff },
  }),
  guard_bolt: arm({
    id: 'guard_bolt',
    name: 'Court Bolt Caster',
    description: 'Royal-guard energy caster. Precise, fast energy bolts; steady and cool-running.',
    upkeep: 0.45, installTime: 3.0, removeTime: 1.0, weight: 2,
    weapon: {
      kind: 'projectile', style: 'shoot',
      damage: 11, cooldown: 0.42, windup: 0, range: 22, arcDeg: 0,
      energy: 0.12, knockback: 2, projectileSpeed: 30, shake: 0.03, spreadDeg: 0.4,
    },
    visual: { model: 'guard_bolt', color: 0xe6e9ee, accent: 0x9ac8ff },
  }),
  guard_aegis: arm({
    id: 'guard_aegis',
    name: 'Court Aegis',
    description: 'Royal-guard energy shield. Light and wide; blocks hits from where the field actually is.',
    upkeep: 0.3, installTime: 2.5, removeTime: 0.9, weight: 2.5,
    weapon: {
      kind: 'shield', style: 'guard',
      damage: 0, cooldown: 0, windup: 0, range: 0, arcDeg: 0,
      energy: 0, energyPerSec: 0.4, knockback: 0,
      shield: { arcDeg: 120, reduction: 0.72, moveMul: 0.9 },
    },
    visual: { model: 'guard_aegis', color: 0xe6e9ee, accent: 0x80f0ff },
  }),
  shield_arm: arm({
    id: 'shield_arm',
    name: 'Bulwark Riot Shield Arm',
    description: 'Heavy riot shield. Hold its button to raise it. Blocks most frontal damage, not sides or back.',
    upkeep: 0.2, installTime: 2.5, removeTime: 0.9, weight: 4,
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
    droppable: true, removable: true, weight: 1.5,
    weapon: {
      kind: 'shield', style: 'guard',
      damage: 0, cooldown: 0, windup: 0, range: 0, arcDeg: 0,
      energy: 0, energyPerSec: 0.05, knockback: 0,
      shield: { arcDeg: 75, reduction: 0.45, moveMul: 0.85 },
    },
    visual: { model: 'scrap_plate', color: 0x6e665a, accent: 0x8a5a30 },
  },

  // ------------------------------------------------------------------ extra (back attachments, Phase 6.1: exactly four kinds)
  /** Retired in Phase 6.1 (back attachments limited to four kinds; OVERDRIVE replaces it). Not spawned. */
  overclock_coil: {
    id: 'overclock_coil',
    name: 'Overclock Coil',
    description: 'Retired back coil. +30% damage, +25% attack speed. Heavy upkeep.',
    slotType: 'extra', legacy: true,
    upkeep: 0.8, installTime: 2.5, removeTime: 0.8,
    droppable: true, removable: true, weight: 2,
    modifiers: { damageMul: 1.3, rateMul: 1.25 },
    visual: { model: 'overclock_coil', color: 0x3a3d44, accent: 0xff7a1a },
  },
  back_autogun: {
    id: 'back_autogun',
    name: 'Shoulder Autogun',
    description: 'Shoulder-mounted turret. Swivels to hostile robots in range and adds light supporting fire. Overheats; never shoots neutral robots.',
    slotType: 'extra', upkeep: 0.35, installTime: 3.0, removeTime: 0.8,
    droppable: true, removable: true, weight: 3,
    back: {
      kind: 'autogun',
      autogun: {
        damage: 2.4, interval: 0.15, range: 13, speed: 40, spreadDeg: 6, turnRate: 5.5, energy: 0.02,
        heat: { perShot: 0.04, cool: 0.45, coolDelay: 0.35, lockout: 2.4 },
      },
    },
    visual: { model: 'back_autogun', color: 0x464a4f, accent: 0xffa030 },
  },
  back_shield: {
    id: 'back_shield',
    name: 'Back Shield Arm',
    description: 'Folding arm that swings a shield to cover your sides and back. Blocks hits from where the shield actually is; arms stay free.',
    slotType: 'extra', upkeep: 0.25, installTime: 3.0, removeTime: 0.8,
    droppable: true, removable: true, weight: 3.5,
    back: {
      kind: 'shieldArm',
      shieldArm: { arcDeg: 80, reduction: 0.75, turnRate: 4.5, deployTime: 0.35, energyPerSec: 0.05 },
    },
    visual: { model: 'back_shield', color: 0x5a6068, accent: 0x50ffd0 },
  },
  back_maint: {
    id: 'back_maint',
    name: 'Maintenance Arm Rig',
    description: 'Twin heavy service arms. Faster wreck repairs and grafts. Still needs wreck scrap: no free healing.',
    slotType: 'extra', upkeep: 0.15, installTime: 2.5, removeTime: 0.8,
    droppable: true, removable: true, weight: 2,
    back: { kind: 'maint', maint: { repairMul: 1.9, installMul: 0.6 } },
    visual: { model: 'back_maint', color: 0x6a6450, accent: 0xffd040 },
  },
  back_harpoon: {
    id: 'back_harpoon',
    name: 'Tow Harpoon',
    description: 'Fires a cabled harpoon at the aim point [Q]. Light robots are reeled in; heavy ones drag you to them.',
    slotType: 'extra', upkeep: 0.15, installTime: 2.5, removeTime: 0.8,
    droppable: true, removable: true, weight: 2.5,
    back: {
      kind: 'harpoon',
      harpoon: { range: 14, speed: 38, cooldown: 4.5, energy: 1.2, damage: 4, pullSpeed: 13, maxPull: 1.1, stopDist: 1.8, stun: 0.7 },
    },
    visual: { model: 'back_harpoon', color: 0x4a4e52, accent: 0xff5a30 },
  },

  back_purge: {
    id: 'back_purge',
    name: 'Purge Shoulder Gun',
    description: 'The Purge Captain\'s shoulder auto-weapon. Heavier turret rounds than a common autogun; slower to swivel, overheats.',
    slotType: 'extra', upkeep: 0.45, installTime: 3.5, removeTime: 1.0,
    droppable: true, removable: true, weight: 4,
    back: {
      kind: 'autogun',
      autogun: {
        damage: 4, interval: 0.16, range: 16, speed: 42, spreadDeg: 4, turnRate: 4.5, energy: 0.03,
        heat: { perShot: 0.045, cool: 0.4, coolDelay: 0.4, lockout: 2.6 },
      },
    },
    visual: { model: 'back_purge', color: 0x4a4038, accent: 0xff7a30 },
  },

  // ------------------------------------------------------------------ cores (Phase 6.1)
  // Battery capacity is the headline stat. The mid-boss core is effectively the final core.
  core_junk: core('core_junk', 'Scrapyard Core', 'Patched-up scrapyard core. Tiny capacity: overdrive only in short bursts.', 0, 40, 0.8, 0x6a5a48, 0x3aa8c0),
  core_common: core('core_common', 'Standard Core', 'Ordinary robot power core.', 1, 70, 1.0, 0x5c6066, 0x40d0e0),
  core_industrial: core('core_industrial', 'Industrial Core', 'Heavy-duty industrial cell with big cooling fins.', 2, 110, 1.2, 0x8a7a40, 0x60e0ff),
  core_military: core('core_military', 'Military Core', 'Upper-district military core. Large capacity, strong cooling.', 3, 160, 1.5, 0xc8ccd2, 0x5ff4ff),
  core_warlord: core('core_warlord', 'Warlord Core', 'Purge commander core (mid-boss). Practically the final core.', 4, 240, 2.0, 0x6a5040, 0xff7a30),
  /** Phase 8: the sovereign's core (stays in her wreck; never removable). */
  core_sovereign: { ...core('core_sovereign', 'Sovereign Core', 'The sanctum sovereign\'s heart. Not a part anyone can wear.', 5, 300, 2.5, 0xeef0f4, 0xffe8b0), droppable: false, visual: { model: 'core_military', color: 0xeef0f4, accent: 0xffe8b0 } },

  // ------------------------------------------------------------------ legs
  // Phase 6.1: Shift = OVERDRIVE for every chassis (old dash / ram / boost / nitro removed).
  legs_biped: {
    id: 'legs_biped',
    name: 'Biped Legs',
    description: 'Nimble all-rounder. Turns instantly, lunges into melee strikes. Overdrive: faster joints and melee.',
    slotType: 'legs', upkeep: 0.1, installTime: 3.0, removeTime: 0,
    droppable: true, removable: false, weight: 3,
    legs: {
      kind: 'biped', maxSpeed: 6.8, accel: 50, decel: 45, turnPenalty: 0, turnRate: 100,
      moveDrain: 0.15, roughMul: 0.85, passes: [], crushes: false,
      knockbackMul: 1, loadRef: 24, loadSens: 0.35,
      overdrive: { speedMul: 1.28, accelMul: 1.3, turnMul: 1, meleeRateMul: 1.45 },
    },
    visual: { model: 'legs_biped', color: 0x000000, accent: 0x2a2c31 },
  },
  // Phase 8 boss legs: biped kind, never dropped (no new chassis for the player).
  legs_purge: {
    id: 'legs_purge',
    name: 'Purge Captain Legs',
    description: 'Hydraulic heavy legs of the Purge Captain.',
    slotType: 'legs', upkeep: 0, installTime: 0, removeTime: 0,
    droppable: false, removable: false, weight: 10,
    legs: {
      kind: 'biped', maxSpeed: 5.4, accel: 20, decel: 30, turnPenalty: 0, turnRate: 100,
      moveDrain: 0, roughMul: 1, passes: [], crushes: true,
      knockbackMul: 0.12, loadRef: 200, loadSens: 0,
      overdrive: { speedMul: 1.6, accelMul: 2, turnMul: 1 },
    },
    visual: { model: 'legs_purge', color: 0x4a4038, accent: 0xff7a30 },
  },
  legs_sovereign: {
    id: 'legs_sovereign',
    name: 'Sovereign Legs',
    description: 'Long, precise legs with hover emitters.',
    slotType: 'legs', upkeep: 0, installTime: 0, removeTime: 0,
    droppable: false, removable: false, weight: 4,
    legs: {
      kind: 'biped', maxSpeed: 7, accel: 40, decel: 40, turnPenalty: 0, turnRate: 100,
      moveDrain: 0, roughMul: 1, passes: ['low', 'debris'], crushes: false,
      knockbackMul: 0.25, loadRef: 200, loadSens: 0,
      overdrive: { speedMul: 1.5, accelMul: 1.5, turnMul: 1 },
    },
    visual: { model: 'legs_sovereign', color: 0xeef0f4, accent: 0xffe0a0 },
  },
  legs_tracked: {
    id: 'legs_tracked',
    name: 'Tracked Chassis',
    description: 'Moving fortress. Shoves light robots aside, rolls over low walls, crushes scrap, barely flinches. Overdrive: breakthrough.',
    slotType: 'legs', upkeep: 0.4, installTime: 4.0, removeTime: 0,
    droppable: true, removable: false, weight: 7,
    legs: {
      kind: 'tracked', maxSpeed: 5.6, accel: 10, decel: 14, turnPenalty: 0.05, turnRate: 5,
      moveDrain: 0.15, roughMul: 1.0, passes: ['low', 'debris'], crushes: true,
      knockbackMul: 0.3, loadRef: 60, loadSens: 0.08,
      push: { damage: 5, force: 7, cooldown: 0.6 },
      overdrive: { speedMul: 1.22, accelMul: 1.6, turnMul: 1.2, pushMul: 2.2 },
    },
    visual: { model: 'legs_tracked', color: 0x3a3c40, accent: 0xd0a020 },
  },
  legs_thruster: {
    id: 'legs_thruster',
    name: 'Thruster Chassis',
    description: 'Hover frame. Glides over low walls and scrap piles, dodges ground shockwaves. Overdrive: higher hover that crosses gaps. Power hungry.',
    slotType: 'legs', upkeep: 0.45, installTime: 3.5, removeTime: 0,
    droppable: true, removable: false, weight: 3.5,
    legs: {
      kind: 'thruster', maxSpeed: 6.8, accel: 17, decel: 8, turnPenalty: 0, turnRate: 14,
      moveDrain: 0.35, roughMul: 1.0, passes: ['low', 'debris'], crushes: false,
      knockbackMul: 1.15, loadRef: 22, loadSens: 0.45,
      overdrive: { speedMul: 1.3, accelMul: 1.5, turnMul: 1.2, passes: ['gap'], hoverLift: 0.9 },
    },
    visual: { model: 'legs_thruster', color: 0x404650, accent: 0x40c0ff },
  },
  legs_wheeled: {
    id: 'legs_wheeled',
    name: 'Wheeled Chassis',
    description: 'Fast acceleration and top speed for circling fights. Hard reversals, scrap and heavy loads slow it; big hits knock it around.',
    slotType: 'legs', upkeep: 0.25, installTime: 3.5, removeTime: 0,
    droppable: true, removable: false, weight: 4,
    legs: {
      kind: 'wheeled', maxSpeed: 10.5, accel: 18, decel: 10, turnPenalty: 0.6, turnRate: 6,
      moveDrain: 0.25, roughMul: 0.5, passes: [], crushes: false,
      knockbackMul: 1.5, loadRef: 22, loadSens: 0.6,
      overdrive: { speedMul: 1.3, accelMul: 1.6, turnMul: 1.1 },
    },
    visual: { model: 'legs_wheeled', color: 0x303236, accent: 0xe04040 },
  },
};

function core(id: string, name: string, description: string, tier: number, capacity: number, cooling: number, color: number, accent: number): PartDef {
  return {
    id, name, description, slotType: 'core',
    upkeep: 0, installTime: 2.2 + tier * 0.3, removeTime: 0,
    // a core can only be swapped (the robot would shut down without one)
    droppable: true, removable: false, weight: 1 + tier * 0.4,
    core: { tier, capacity, cooling },
    visual: { model: id as PartModelId, color, accent },
  };
}

export const SLOT_LABEL: Record<SlotId, string> = {
  armL: 'Left Arm',
  armR: 'Right Arm',
  extra: 'Back',
  legs: 'Legs',
  core: 'Core',
};

export function slotsForType(t: SlotType): SlotId[] {
  return t === 'arm' ? ['armL', 'armR'] : t === 'extra' ? ['extra'] : t === 'core' ? ['core'] : ['legs'];
}

/** The part used when a slot is empty (null). */
export function defaultPartFor(slot: SlotId): string | null {
  return slot === 'legs' ? 'legs_biped' : slot === 'extra' ? null : slot === 'core' ? 'core_junk' : 'stub';
}
