import * as THREE from 'three';
import { ENEMIES, type EnemyAttack, type EnemyDef } from '../config/enemies';
import { PARTS, type SlotId } from '../config/parts';
import { NPC } from '../config/npc';
import { BALANCE } from '../config/balance';
import { DAMAGE } from '../config/damage';
import { RobotRig, armAngle, REST_ANGLE, GUARD_RAISED_ANGLE } from '../robot/rig';
import { NO_ACTION, type RigAction } from '../robot/contract';
import { lookFor } from '../config/looks';
import { GameRigFx, detailByDistance } from './rigFx';
import { raycastBoxes, resolveCircle } from '../core/collision';
import { angleDiff, clamp, damp, dampAngle, yawOf } from '../core/utils';
import type { SfxName } from '../core/audio';
import { createLocoState, groundBlocks, stepLocomotion, terrainRideHeight, type LocoEnv, type LocoInput, type LocoState } from './locomotion';
import type { Game } from './game';
import { isHostile, newUid, type Combatant, type HitInfo, type NpcStateKey, type NpcStatus } from './combat';
import { BackSystem, type BackOwner } from './back';
import { resolveArmorHit } from './hitResolve';
import type { Loadout } from './weapons/types';
import type { Wreck } from './wreck';
import type { PartPickup, Resource } from './pickups';
import type { NpcArchetype } from './combat';
import type { NpcActivity, NpcRole } from '../config/level';
import { ROLES, SOCIAL, roleOf, type RoleRules } from '../config/roles';
import type { GroundPlate } from './armorPickups';
import type { Stance } from '../robot/contract';
import { deriveCombat, legsScore, npcUpkeep, weaponScore, type NpcCombat } from './npc/loadout';
import type { Pack } from './npc/pack';
import { forageable } from './npc/forage';
import { t } from '../i18n';
import type { BossBrain } from './boss/types';

/** Spawn options (Phase 3). */
export interface EnemySpawnOpts {
  /** Faction id; same-faction robots don't fight each other. Default: the enemy type id. */
  faction?: string;
  /** Starting battery fraction 0..1 (default: random within the type's range). */
  battery01?: number;
  /** Override worn parts (slot -> part id, null = empty) for test scenes. */
  loadout?: Partial<Loadout>;
  /** Phase 4 behaviour archetype (default 'standard'). */
  archetype?: NpcArchetype;
  /** Phase 4: robots spawned with the same pack key form one pack (see game/npc/pack.ts). */
  pack?: string;
  /** Starting hp fraction (test scenes: a pre-wounded heavy). */
  hp01?: number;
  /** Phase 6.1: starting armour plate coverage 0..1 (default: random by tier). */
  armor?: number;
  /** Phase 7: social role / idle activity (config/level.ts NpcRole, NpcActivity). */
  role?: NpcRole;
  activity?: NpcActivity;
  spot?: { x: number; z: number; yaw?: number };
  route?: { x: number; z: number }[];
}

/** Attack execution sub-state (runs inside fight / hunt, and with the free arm while grafting). */
type Act = 'none' | 'windup' | 'beam' | 'recover';

/** A salvage / graft errand. */
interface Job {
  /** 'ground': graft a part lying on the ground (scavengers, Phase 4). 'plate': Phase 7 ground armour plate. */
  kind: 'wreck' | 'pack' | 'graft' | 'ground' | 'plate';
  plate?: GroundPlate | null;
  wreck: Wreck | null;
  res: Resource | null;
  pickup: PartPickup | null;
  /** Graft: slot on the wreck and the slot on this robot it goes into. */
  wreckSlot: SlotId | null;
  mySlot: SlotId | null;
  partId: string | null;
  takeBattery: boolean;
  takeScrap: boolean;
  /** Scavengers pocket scrap even at full hp (it ends up in their wreck). */
  pocketScrap: boolean;
  /** Pack looter: ignores other NPCs' soft claims (contest). */
  contest: boolean;
  channel: number;
  t: number;
  travelT: number;
  arrived: boolean;
  reserved: boolean;
}

const ARM_SLOTS = ['armL', 'armR'] as const;
/** The object a job claims (wreck / resource / part pickup / ground plate). */
const jobKey = (j: Job): object => (j.wreck ?? j.res ?? j.pickup ?? j.plate)!;
const ALL_SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs', 'core'];
/** Phase 6.1: starting armour coverage odds by tier: [bare frame, partial, full]. */
const COVERAGE_ODDS: Record<string, [number, number, number]> = {
  lower: [0.4, 0.5, 0.1], mid: [0.1, 0.5, 0.4], upper: [0, 0.2, 0.8],
};
function rollCoverage(tier: string): number {
  const o = COVERAGE_ODDS[tier] ?? COVERAGE_ODDS.lower;
  const r = Math.random();
  if (r < o[0]) return rand(0, 0.12);
  if (r < o[0] + o[1]) return rand(0.3, 0.7);
  return rand(0.88, 1);
}
const UP = new THREE.Vector3(0, 1, 0);
/** Phase 8: locomotion result of a scripted (placed) boss step. */
const SCRIPTED_LOCO = { speed: 0, speed01: 0, heading: 0, instantHeading: true };
// Scratch vectors. `_dmg` is only used inside takeDamage (it can run in the middle of another
// robot's attack code, which uses the others).
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _dmg = new THREE.Vector3();
/** Phase 7: last time (game s) a thug-warning toast was shown (one hint now and then, not per thug). */
let lastWarnToast = -99;
/** Phase 7: knee bend per stance (0..1, rig.crouch). */
const STANCE_CROUCH: Partial<Record<Stance, number>> = { cower: 0.7, work: 0.35, weld: 0.3, fitPlate: 0.25 };

/**
 * Soft claims: a wreck / battery pack an NPC is already walking to is skipped by the others
 * (no swarming on one wreck). The hard no-duplication guarantee is still the Wreck API.
 */
const claims = new Map<object, Enemy>();

const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** 1 within `full`, 0 beyond `none`, linear in between. */
const falloff = (d: number, full: number, none: number) => (d <= full ? 1 : d >= none ? 0 : 1 - (d - full) / (none - full));
const dist2d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

function coneGeometry(arcDeg: number) {
  const arc = THREE.MathUtils.degToRad(arcDeg);
  return new THREE.CircleGeometry(1, 24, Math.PI / 2 - arc / 2, arc);
}

/**
 * NPC robot (Phase 3: battery-powered survivor). Wears real parts and moves with the same chassis
 * code as the player. It lives on its battery: wanders / sleeps (dormant) to save power, hunts
 * weaker robots of other factions when hungry, retaliates, flees when beaten, salvages wrecks for
 * battery / scrap and grafts better parts from them. All tuning: config/npc.ts.
 */
export class Enemy implements Combatant, BackOwner {
  readonly uid = newUid();
  readonly isPlayer = false;
  faction: string;
  loadout: Loadout;
  battery: number;
  batteryMax: number;
  readonly def: EnemyDef;
  readonly rig: RobotRig;
  readonly pos: THREE.Vector3;
  readonly home: THREE.Vector3;
  hp: number;
  alive = true;
  /** Seconds of immunity to repeated tracked-ram hits. */
  ramImmune = 0;
  readonly back: BackSystem;
  private stunT = 0;
  private odT = 0;
  private odCd = 0;
  private harpoonT = 2;

  private combat: NpcCombat;
  private loco: LocoState;
  private locoIn: LocoInput;
  private locoEnv: LocoEnv;
  private knock = new THREE.Vector3();
  private facing = Math.random() * Math.PI * 2;
  private cooldowns: number[];

  // ---- brain
  private mode: NpcStateKey = 'wander';
  private modeT = 0;
  private idleT: number;
  private thinkT: number;
  /** Own clock (s); game.stats.time pauses when the player is dead. */
  private clock = 0;
  private pdist = 0;
  private target: Combatant | null = null;
  private aggroPlayer = false;
  private leashReturn = false;
  private lastAttacker: Combatant | null = null;
  private lastHitT = -999;
  private hurtT = 0;
  private lastEngageT = -999;
  private huntT = 0;
  private giveUp = new Map<number, number>();
  private fleeFrom: Combatant | null = null;
  private fleeDir = new THREE.Vector3(1, 0, 0);
  private fleeT = 0;
  private fleeCd = 0;
  private wanderGoal = new THREE.Vector3();
  private wanderPause = 0;
  private goalT = 0;
  private job: Job | null = null;
  /** Phase 6: direction of the last damaging hit (visual armour strips from that side first). */
  private lastHitDir = new THREE.Vector3();
  private readonly rigAction: RigAction = { kind: 'none', progress: 0, lookYaw: null, newPartId: null };
  private blacklist = new Map<object, number>();
  private favorWreck: Wreck | null = null;
  private favorUntil = -1;
  private graftCd: number = NPC.graft.startCooldown;
  private graftCount = 0;
  private discarded = new Set<string>();
  /** Slots whose part was acquired by grafting (always intact in the wreck). */
  private grafted = new Set<SlotId>();
  private defected = false;
  private los = true;
  private losT = 0;
  private losTarget: Combatant | null = null;
  private fxT = 0;

  // ---- attack execution
  private act: Act = 'none';
  private actT = 0;
  private current: EnemyAttack | null = null;
  private burstLeft = 0;
  private burstT = 0;
  private beamTick = 0;
  private sinceStrike: Record<'armL' | 'armR', number> = { armL: 9, armR: 9 };
  private strafeDir = Math.random() < 0.5 ? 1 : -1;
  /** Phase 8: side-step dash cooldown (defs with `dash`). */
  private dashCd = 1 + Math.random() * 2;
  private strafeT = 0;
  private stuckT = 0;
  // ---- Phase 5 navigation (game/nav.ts): detour around walls when the straight line is blocked
  /** Where the current movement intent is heading (set by movement code this step). */
  private navHint = new THREE.Vector3();
  private navHintSet = false;
  private navPath: THREE.Vector3[] | null = null;
  private navIdx = 0;
  private navGoal = new THREE.Vector3(1e9, 0, 1e9);
  private navAge = 0;
  private navCd = 0;
  private navStuck = 0;
  private lastPos = new THREE.Vector3();
  private ride = 0;
  private wantMove = new THREE.Vector3();
  private speedMul = 1;
  private useAbility = false;

  // ---- telegraph visuals
  private teleCone: THREE.Mesh;
  private teleLine: THREE.Mesh;
  private beam: THREE.Mesh;
  private status: NpcStatus;
  /** Phase 4 behaviour archetype. */
  readonly archetype: NpcArchetype;
  /** Pack key from the spawn (Packs.register groups by it). */
  readonly packKey: string | null;
  /** Phase 4: the pack this robot belongs to (set by Packs.register). */
  packRef: Pack | null = null;
  /** Phase 4 steering for pack / scavenger moves: walk to a pack slot or to `steerPoint`. */
  private steer: 'none' | 'pack' | 'point' = 'none';
  private steerPoint = new THREE.Vector3();
  private steerLook: THREE.Vector3 | null = null;
  private steerSpeed = 0.5;
  private approachFlag = false;
  /** Near the player: this wander spell is a wider patrol loop. */
  private patrol = false;
  /** Scavenger: scrap pocketed from wrecks (dropped into its own wreck). */
  private carriedScrap = 0;
  /** Scavenger: hits taken while running (cornered => fights back). */
  private runHits = 0;
  private runHitsT = -99;
  private cornerUntil = -1;

  // ---- Phase 7: social role (config/roles.ts)
  readonly role: NpcRole;
  readonly rules: RoleRules;
  private activity: NpcActivity;
  private spot: { x: number; z: number; yaw?: number } | null;
  private route: { x: number; z: number }[] | null;
  private routeIdx = 0;
  /** Routine sub-state: walking to the activity point, or doing it there. */
  private routineAt = false;
  private routinePause = 0;
  private routineGoal = new THREE.Vector3();
  private routineSpellT = 0;
  private routineStance: Stance = 'relaxed';
  private warnT = 0;
  private warnCd = 0;
  private lastPlayerHitT = -99;
  private panicT = 0;
  private panicFrom = new THREE.Vector3();
  private intimCd = rand(8, 20);
  private intimVictim: Enemy | null = null;
  private intimT = 0;
  private plateCd = rand(3, 8);
  private platesTaken = 0;
  private sparkT = 0;
  /** Phase 8: boss brain (game/boss/*); null = normal NPC behaviour. */
  brain: BossBrain | null = null;
  /** Phase 8: short stagger (generic heavy-hit reaction, interrupts a windup). */
  private staggerT = 0;
  private staggerCd = 0;
  /** Phase 8: frame damage taken recently (stagger build-up). */
  private poise = 0;

  constructor(private game: Game, type: string, x: number, z: number, opts: EnemySpawnOpts = {}) {
    this.def = ENEMIES[type];
    if (!this.def) throw new Error(`Unknown enemy type: ${type}`);
    const def = this.def;
    this.faction = opts.faction ?? type;
    this.loadout = {
      armL: def.parts.armL ?? null, armR: def.parts.armR ?? null,
      extra: def.parts.extra ?? null, legs: def.parts.legs ?? null, core: def.parts.core ?? 'core_common', ...opts.loadout,
    };
    this.batteryMax = def.battery.max;
    this.battery = this.batteryMax * clamp(opts.battery01 ?? rand(def.battery.start[0], def.battery.start[1]), 0, 1);
    this.hp = def.hp * clamp(opts.hp01 ?? 1, 0.05, 1);
    this.archetype = opts.archetype ?? 'standard';
    this.packKey = opts.pack ?? null;
    this.role = opts.role ?? roleOf(type, opts.archetype, opts.faction);
    this.rules = ROLES[this.role];
    this.activity = opts.activity ?? this.rules.activity;
    this.spot = opts.spot ? { ...opts.spot } : null;
    this.route = opts.route?.length ? opts.route.map((p) => ({ ...p })) : null;
    this.pos = new THREE.Vector3(x, 0, z);
    this.home = this.pos.clone();
    this.combat = deriveCombat(def, this.loadout);
    this.cooldowns = this.combat.attacks.map(() => 0.5 + Math.random());
    this.loco = createLocoState(this.pos, this.facing);
    this.locoIn = { move: this.wantMove, overdrive: false, locked: false, speedMul: 1, aimYaw: 0 };
    this.locoEnv = {
      terrain: game.terrain, radius: def.radius, effects: game.effects,
      spend: (n) => { this.battery -= n * NPC.locoDrainMul; },
    };
    this.rig = new RobotRig({ bodyColor: def.bodyColor, eyeColor: def.eyeColor, scale: def.scale, look: lookFor(def.id, def.bodyColor, def.eyeColor) });
    // Phase 6: armour debris / sparks only near the player (far NPC fights stay cheap)
    this.rig.fx = new GameRigFx(game, () => detailByDistance(this.pdist));
    for (const slot of ALL_SLOTS) this.rig.setPart(slot, this.loadout[slot]);
    // Phase 6.1: real armour plates, coverage by tier (spawn can pin it with opts.armor)
    this.rig.armor.armorBudget = this.def.hp * (DAMAGE.armorToFrame[this.rig.look.tier] ?? 1);
    this.rig.armor.enablePlates();
    this.rig.armor.setCoverage(opts.armor ?? rollCoverage(this.rig.look.tier));
    this.back = new BackSystem(game, this);
    this.back.setPart(this.loadout.extra && PARTS[this.loadout.extra]?.back ? this.loadout.extra : null);
    this.rig.root.position.copy(this.pos);
    game.world.add(this.rig.root);

    // Telegraph: red cone on the ground for melee, aim line for ranged, beam for lasers.
    this.teleCone = new THREE.Mesh(coneGeometry(this.combat.meleeArcDeg),
      new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    this.teleCone.rotation.x = -Math.PI / 2;
    this.teleCone.visible = false;
    game.world.add(this.teleCone);
    this.teleLine = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.8 }));
    this.teleLine.visible = false;
    game.world.add(this.teleLine);
    this.beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1), new THREE.MeshBasicMaterial({ color: 0xff3a6a, transparent: true, opacity: 0.9 }));
    this.beam.visible = false;
    game.world.add(this.beam);

    this.status = {
      uid: this.uid, typeId: def.id, faction: this.faction, state: this.mode, anchor: new THREE.Vector3(),
      hp01: 1, battery01: this.battery01(), targetIsPlayer: false, recentlyHurt: false, graft01: null,
      archetype: this.archetype, packId: null, packRole: null, approaching: false,
    };
    // stagger decision ticks by uid
    this.thinkT = ((this.uid * 0.618034) % 1) * NPC.think.near;
    this.idleT = rand(NPC.wander.timeMin, NPC.wander.timeMax);
    this.pickWanderGoal(NPC.wander.radius);
  }

  get radius() { return this.def.radius; }
  get height() { return this.def.height ?? 2.3 * this.def.scale; }
  get airborne() { return this.loco.airborne; }
  hp01() { return clamp(this.hp / this.def.hp, 0, 1); }
  // ---- Phase 6.1 Combatant / BackOwner
  get vel() { return this.loco.vel; }
  get bodyYaw() { return this.facing; }
  mass() {
    let m = BALANCE.mass.frame * this.def.scale ** 3 + this.rig.armor.weight();
    for (const id of Object.values(this.loadout)) if (id) m += PARTS[id]?.weight ?? 0;
    return m;
  }
  armor01() { const f = this.rig.armor.fullArmor(); return f > 0 ? this.rig.armor.armor() / f : 0; }
  coolMul() { return PARTS[this.loadout.core ?? 'core_common']?.core?.cooling ?? 1; }
  spendBack(n: number) { this.battery -= n * NPC.locoDrainMul; }
  /** Its turret / back shield cover its current fight target only. */
  backTarget(range: number): Combatant | null {
    const t = this.target;
    if (!t || !t.alive || !this.engaged()) return null;
    return Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z) <= range ? t : null;
  }
  /** Is this robot fighting `c` right now (or was it just hit by `c`)? Turret targeting. */
  threatTo(c: Combatant): boolean {
    if (!this.alive) return false;
    if (this.target === c && this.engaged()) return true;
    return this.lastAttacker === c && this.clock - this.lastHitT < 6;
  }
  displace(dx: number, dz: number) {
    this.pos.x += dx;
    this.pos.z += dz;
    resolveCircle(this.pos, this.radius, this.game.obstacles, groundBlocks(this.combat.legs));
  }
  // ---------------------------------------------------------------- Phase 8 boss host API (game/boss/* only)
  /** Current body facing (yaw). */
  get facingYaw() { return this.facing; }
  setFacing(yaw: number) { this.facing = yaw; }
  /** Turn toward `yaw` at most `rate` rad/s. */
  turnToward(yaw: number, rate: number, dt: number) {
    const m = rate * dt;
    this.facing += clamp(angleDiff(this.facing, yaw), -m, m);
  }
  /** Move this step along (x, z) at `speedMul` x chassis speed; `goal` = path around walls toward it. */
  bossMove(x: number, z: number, speedMul: number, goal?: { x: number; z: number }) {
    this.wantMove.set(x, 0, z);
    this.speedMul = speedMul;
    if (goal) this.navTo(goal.x, goal.z);
  }
  /** Overdrive the legs this step (boss charges). */
  bossRush() { this.useAbility = true; }
  /** Engage `c` (fight mode: turrets / back shield work against it). */
  bossEngage(c: Combatant | null) {
    this.target = c;
    this.setMode(c ? 'fight' : 'wander');
  }
  /** Distance-scaled camera shake / sound from this robot. */
  bossShake(a: number) { this.shake(a); }
  bossSfx(name: SfxName, gap: number, vol: number) { this.sfx(name, gap, vol); }
  /** Impulse (m/s) pushed into the knockback channel (dash / recoil). */
  bossImpulse(x: number, z: number) { this.knock.x += x; this.knock.z += z; }
  /** Real velocity this step. */
  get bossSpeed() { return Math.hypot(this.loco.vel.x, this.loco.vel.z); }
  /** Line of sight to a robot (cached 0.15 s). */
  bossSees(c: Combatant) { return this.hasLineOfSight(c); }
  /** Clamp the hp (debug / checkpoint). */
  setHp01(f: number) { this.hp = this.def.hp * clamp(f, 0, 1); }

  /**
   * Phase 8: generic stagger for normal NPCs: heavy hits build up "poise damage"; past a threshold
   * (scaled up by the robot's mass, so heavies resist more) the robot loses its windup and stands for
   * a short moment. A cooldown prevents stun-locks.
   */
  private noteStagger(frame: number, amount: number, hit?: HitInfo) {
    const S = BALANCE.stagger;
    const kind = hit?.kind;
    const k = kind === 'slam' ? S.slamMul : kind === 'melee' || kind === 'ram' ? 1 : kind === 'blast' ? S.blastMul : S.otherMul;
    this.poise += (frame + amount * 0.3) * k;
    const thr = S.threshold * Math.max(1, this.mass() / S.refMass);
    if (this.poise < thr || this.staggerCd > 0) return;
    this.poise = 0;
    this.staggerT = S.time;
    this.staggerCd = S.cooldown;
    if (this.act === 'windup') this.cancelAct();
    this.rig.flash = 1;
    if (this.pdist < 30) {
      _dmg.copy(this.pos).setY(this.height * 0.6);
      this.game.effects.sparks(_dmg, 8, 0xa0d8ff, 5);
    }
  }

  stun(t: number) {
    if (this.brain) return; // Phase 8: bosses decide their own staggers
    this.stunT = Math.max(this.stunT, t);
    if (this.act === 'windup') this.cancelAct();
  }
  battery01() { return clamp(this.battery / this.batteryMax, 0, 1); }
  /** Current hp x sustained DPS of the attacks its actual parts give it. */
  combatPower() { return Math.max(1, this.hp) * this.combat.dps; }
  /** Current behaviour state. */
  get state(): NpcStateKey { return this.mode; }
  /** Chassis speed (m/s) of its current legs. */
  get moveSpeed() { return this.combat.speed; }
  /** Distance to the player (updated every step). */
  get playerDist() { return this.pdist; }
  /** Bolted down installing a part (packs treat it as an easy mark). */
  get isGrafting() { return this.mode === 'graft'; }
  /** Re-think on the next step (the pack changed its goal). */
  pokeThink() { this.thinkT = Math.min(this.thinkT, 0); }
  /** Phase 4: the pack commits to a raid / hunt near the player. */
  alertSfx() { this.sfx('alert', 1.5, 0.8); }

  /** Cached object, updated in place (do not keep references across frames expecting old values). */
  statusInfo(): NpcStatus {
    const s = this.status;
    s.faction = this.faction;
    s.state = this.mode;
    s.anchor.set(this.pos.x, this.height + 0.6 + this.loco.airborne, this.pos.z);
    s.hp01 = this.hp01();
    s.battery01 = this.battery01();
    s.targetIsPlayer = !!this.target?.isPlayer && this.engaged();
    s.recentlyHurt = this.hurtT > 0;
    s.graft01 = this.mode === 'graft' && this.job?.arrived ? clamp(this.job.t / this.job.channel, 0, 1) : null;
    s.packId = this.packRef?.id ?? null;
    s.packRole = this.packRef?.roleOf(this) ?? null;
    s.approaching = this.approachFlag && this.mode !== 'dormant' && this.mode !== 'flee';
    return s;
  }

  hitTest(p: THREE.Vector3, r: number) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const rr = this.radius + r;
    const lift = this.loco.airborne;
    return dx * dx + dz * dz < rr * rr && p.y >= lift && p.y <= this.height + lift;
  }

  /** True while a shield-bearing NPC is guarding (not mid-attack, shield arm not being grafted). */
  private get guarding() {
    const c = this.combat;
    if (!c.guard || this.act !== 'none') return false;
    return !(this.mode === 'graft' && this.job?.mySlot === c.guardSlot);
  }

  private engaged() {
    return this.target !== null && (this.mode === 'fight' || this.mode === 'hunt' || this.mode === 'graft');
  }

  /** @param dir direction the hit travels (attacker -> this enemy). */
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, source: Combatant | null = this.game.player, hit?: HitInfo) {
    if (!this.alive) return;
    if (this.brain?.invulnerable) return;
    // Phase 6.1: hovering robots float over ground shockwaves
    if (hit?.shock && this.loco.airborne >= 0.25) return;
    this.back.noteHit(dir);
    const bf = this.back.blockFactor(dir);
    if (bf < 1) {
      amount *= bf;
      _dmg.copy(this.pos).addScaledVector(dir, -this.radius).setY(1.3 * this.def.scale);
      if (this.pdist < 30) this.game.effects.sparks(_dmg, 6, 0x80ffe0, 5);
      this.sfx('block', 0.06, 0.7);
    }
    const guard = this.combat.guard;
    if (guard && this.guarding && dir.lengthSq() > 0) {
      // attacker is at -dir; blocked if inside the frontal arc
      const attackerYaw = yawOf(-dir.x, -dir.z);
      if (Math.abs(angleDiff(this.facing, attackerYaw)) <= THREE.MathUtils.degToRad(guard.arcDeg) / 2) {
        amount *= 1 - guard.reduction;
        knockback *= 0.3;
        _dmg.copy(this.pos).addScaledVector(dir, -this.radius).setY(1.3 * this.def.scale);
        this.game.effects.sparks(_dmg, 6, 0x80ffe0, 5);
        this.sfx('block', 0.06, 0.7);
      }
    }
    // Phase 8: stray NPC crossfire barely scratches bystanders (resource fights stay between fighters)
    if (this.rules.civilian && source instanceof Enemy && source.target !== this) amount *= 0.3;
    // Phase 8 harpoon combo: a melee hit on a robot still reeling from the harpoon lands harder
    if (this.stunT > 0 && (hit?.kind === 'melee' || hit?.kind === 'slam') && source?.isPlayer) amount *= BALANCE.stagger.comboMul;
    // Phase 6.1: armour plates soak the hit first
    const frame = resolveArmorHit(this.game, this.rig, this.pos, this.height, this.radius, amount, dir, hit, detailByDistance(this.pdist));
    this.hp -= frame;
    if (amount > 0) this.lastHitDir.copy(dir);
    if (this.brain) this.brain.onHit(frame, amount, dir, hit, source);
    else this.noteStagger(frame, amount, hit);
    this.rig.flash = frame > 0.3 ? 1 : Math.max(this.rig.flash, 0.35);
    this.hurtT = NPC.hurtMemory;
    if (source && source !== this) {
      this.lastAttacker = source;
      this.lastHitT = this.clock;
      if (source.isPlayer) {
        this.lastPlayerHitT = this.clock;
        // Phase 7: non-combatants run instead of picking a fight with the player
        if (this.rules.whenHit === 'fight') this.aggroPlayer = true;
      }
      if (this.rules.civilian) this.callProtectors(source);
      // fights are audible to nearby NPCs (packs / scavengers), including the player's hits
      this.game.emitNoise(this.pos, 'combat', source);
      this.packRef?.onMemberHit(this, source);
      if (this.archetype === 'scavenger') {
        if (this.clock - this.runHitsT > NPC.scavenger.cornerWindow) this.runHits = 0;
        this.runHits++;
        this.runHitsT = this.clock;
      }
    }
    this.thinkT = Math.min(this.thinkT, 0); // react on the next step
    // heavier robots get pushed less; wheels skid, tracks barely move
    // Phase 8: the real weight (parts + plates) decides how far it flies; bosses only rock
    const wMul = clamp(Math.sqrt(BALANCE.stagger.refMass / Math.max(1, this.mass())), 0.35, 1.3);
    this.knock.addScaledVector(dir, (knockback / this.def.scale) * this.combat.legs.knockbackMul * wMul * (this.brain ? 0.15 : 1));
    if (this.hp <= 0) this.die(source ?? null, false);
  }

  private die(killer: Combatant | null, powerLoss: boolean) {
    if (!this.alive) return;
    this.alive = false;
    this.brain?.onDeath();
    this.rig.root.visible = true; // (Phase 7 render culling may have hidden it; the wreck takes this rig)
    const g = this.game;
    this.abortJob();
    for (const w of g.wrecks.list) w.releaseAll(this);
    const center = this.pos.clone().setY(1.2 * this.def.scale);
    if (powerLoss) {
      // shuts down: no explosion, just a fizzle
      g.effects.sparks(center, 10, 0x60c0ff, 4);
      g.effects.ringPulse(this.pos, 0x40a0ff, 1.5 * this.def.scale, 0.6);
      this.sfx('sizzle', 0.05, 0.6);
    } else {
      g.effects.debris(center, Math.round(10 * this.def.scale), this.def.bodyColor, 7);
      g.effects.debris(center, 5, 0x3a3c40, 6);
      g.effects.sparks(center, 24, 0xffd060, 10);
      g.effects.flash(center, 0xffe0a0, 1.0 * this.def.scale, 0.12);
      g.effects.ringPulse(this.pos, 0xffa040, 3 * this.def.scale, 0.5);
      this.shake(0.25 * this.def.scale);
      this.sfx('explosion', 0.05, 0.6);
    }
    // Leave a wreck holding the remaining battery, scrap and the parts it wore. Phase 4: original
    // parts survive with BALANCE.wreck.originalPartSurvival (1 = always); grafted parts always.
    const parts: Partial<Record<SlotId, { partId: string; intact: boolean; skin?: import('../robot/contract').PartSkin }>> = {};
    for (const slot of ALL_SLOTS) {
      const id = this.loadout[slot];
      if (!id || !PARTS[id]?.droppable) continue;
      const rule = this.def.drops.parts.find((d) => d.slot === slot);
      const original = this.def.parts[slot] === id && !this.grafted.has(slot);
      const survive = BALANCE.wreck.originalPartSurvival < 1 ? (rule?.chance ?? 0) : 1;
      parts[slot] = { partId: id, intact: !original || slot === 'core' || Math.random() <= survive, skin: this.rig.partSkin(slot) };
    }
    // Phase 6: the wreck keeps its armour stage; drop interaction poses, arms go limp
    this.rig.clearAction();
    this.rig.limp = true;
    this.rig.overdrive = 0;
    this.back.setPart(null);
    g.wrecks.fromRobot({
      rig: this.rig, pos: this.pos, typeId: this.def.id, bodyColor: this.def.bodyColor, scale: this.def.scale,
      battery: Math.max(0, this.battery) * BALANCE.wreck.batteryRecovery, scrap: this.def.drops.steel + this.carriedScrap, parts,
      fallYaw: this.facing + Math.PI, sealed: this.brain?.sealedWreck,
    });
    this.disposeExtras();
    g.onRobotDeath(this, killer);
  }

  // ====================================================================== per-step update
  update(dt: number) {
    if (!this.alive) return;
    const g = this.game;
    const player = g.player;
    // Phase 6 debug: AI frozen (no decisions, no drain); the rig keeps animating in place.
    if (g.debug.aiPaused) {
      this.wantMove.set(0, 0, 0);
      this.rig.root.position.copy(this.pos);
      this.rig.update(dt, { speed: 0, speed01: 0, moveYaw: this.facing, aimYaw: this.facing });
      return;
    }
    this.clock += dt;
    this.modeT += dt;
    this.actT += dt;
    this.ramImmune -= dt;
    this.stunT -= dt;
    this.odT -= dt;
    this.odCd -= dt;
    this.harpoonT -= dt;
    this.hurtT -= dt;
    this.fleeCd -= dt;
    this.graftCd -= dt;
    this.losT -= dt;
    this.fxT -= dt;
    if (this.mode === 'wander' || this.mode === 'search' || this.mode === 'dormant') this.idleT -= dt;
    for (let i = 0; i < this.cooldowns.length; i++) this.cooldowns[i] -= dt;
    this.sinceStrike.armL += dt;
    this.sinceStrike.armR += dt;

    this.pdist = dist2d(player.pos, this.pos);
    const fromHome = dist2d(this.pos, this.home);
    this.staggerT -= dt;
    this.staggerCd -= dt;
    this.poise = Math.max(0, this.poise - dt * 12);

    // ---- Phase 8: a boss brain drives everything (no social / battery / job logic)
    if (this.brain) {
      this.navHintSet = false;
      this.wantMove.set(0, 0, 0);
      this.speedMul = 1;
      this.useAbility = false;
      this.brain.update(dt);
      this.move(dt);
      this.rig.stance = 'neutral';
      this.rig.crouch = 0;
      return;
    }
    // Phase 8: a staggered robot loses its windup and stands for a moment
    if (this.staggerT > 0) {
      this.wantMove.set(0, 0, 0);
      this.move(dt);
      this.updateVisuals(dt);
      return;
    }

    // ---- player aggro / leash (Phase 1/2 rules, unchanged)
    const leash = this.def.leashRadius;
    if (leash && fromHome > leash && this.act !== 'windup' && this.act !== 'beam' && this.mode !== 'flee' && !this.leashReturn) {
      this.aggroPlayer = false;
      this.target = null;
      this.leashReturn = true;
      this.setMode('return');
    }
    this.warnCd -= dt;
    this.panicT -= dt;
    this.intimCd -= dt;
    if (!player.alive) this.aggroPlayer = false;
    else if (this.pdist < this.def.aggroRange && this.mode !== 'flee' && this.rules.playerOnSight !== 'never' && !this.aggroPlayer) {
      const ok = !this.leashReturn || (this.pdist < this.def.aggroRange * 0.6 && fromHome < (leash ?? 1e9) * 0.8);
      // Phase 7: thugs warn first (threat pose + red cue); guards / soldiers / rivals engage at once
      if (ok && (this.rules.playerOnSight === 'attack' || this.clock - this.lastPlayerHitT < 3)) {
        this.aggroPlayer = true;
        this.leashReturn = false;
      } else if (ok && this.mode !== 'warn' && !this.engaged() && this.mode !== 'graft') this.beginWarn();
    }
    if (this.mode === 'warn') {
      this.warnT -= dt;
      if (!player.alive || this.pdist > this.def.aggroRange + SOCIAL.warnCancelMargin) {
        this.warnCd = SOCIAL.warnCooldown;
        this.setMode('wander');
        this.thinkT = 0;
      } else if (this.warnT <= 0) {
        this.aggroPlayer = true;
        this.leashReturn = false;
      }
    }
    // Phase 7: robots that only defended themselves calm down when the player leaves them alone
    if (this.aggroPlayer && this.rules.playerOnSight === 'never' && this.clock - this.lastPlayerHitT > SOCIAL.calmTime && this.pdist > SOCIAL.calmDist) {
      this.aggroPlayer = false;
      if (this.target === player) { this.target = null; if (this.mode === 'fight' || this.mode === 'hunt') this.setMode('wander'); }
    }
    if (this.aggroPlayer && player.alive && this.target !== player && this.mode !== 'flee' && !this.leashReturn) {
      // pack hunters let the pack decide (it may hunt the player, ignore it or withdraw);
      // scavengers never pick fights (they run, see scavThink)
      if (this.packRef) this.packRef.notice(player);
      else if (this.archetype !== 'scavenger') this.engage(player);
    }

    // ---- decisions (staggered, distance-based rate)
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      const T = NPC.think;
      this.thinkT = this.pdist < T.nearDist ? T.near : this.pdist < T.farDist ? T.mid : T.far;
      this.think(fromHome);
    }

    // ---- behaviour of the current mode
    this.navHintSet = false;
    this.wantMove.set(0, 0, 0);
    this.speedMul = 1;
    this.useAbility = false;
    // Phase 6.1 NPC overdrive: fleeing, or closing in on a distant target with melee arms
    if (this.mode === 'flee') this.tryOverdrive(dt * 1.5);
    else if (this.mode === 'fight' && this.target) {
      const td = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
      if (td > 6 && this.combat.attacks.some((a) => a.kind === 'melee')) this.tryOverdrive(dt * 0.35);
    }
    switch (this.mode) {
      case 'dormant':
        break;
      case 'wander':
        if (this.steer !== 'none') this.stepSteer(dt);
        else this.stepWander(dt, this.patrol ? NPC.activity.patrolSpeedMul : NPC.wander.speedMul, this.patrol ? Math.max(NPC.activity.patrolRadius, this.archetype === 'scavenger' ? NPC.scavenger.wanderRadius : 0) : NPC.wander.radius);
        break;
      case 'search':
        if (this.steer !== 'none') this.stepSteer(dt);
        else this.stepWander(dt, NPC.search.speedMul, this.archetype === 'scavenger' ? NPC.scavenger.wanderRadius * 1.5 : NPC.territoryRadius);
        break;
      case 'stalk':
      case 'regroup':
        this.stepSteer(dt);
        break;
      case 'routine':
        this.stepRoutine(dt);
        break;
      case 'warn':
        if (this.act === 'none') this.facing = dampAngle(this.facing, yawOf(player.pos.x - this.pos.x, player.pos.z - this.pos.z), 8, dt);
        break;
      case 'cower':
        if (this.modeT > 0.2 && this.act === 'none') this.facing = dampAngle(this.facing, yawOf(this.pos.x - this.panicFrom.x, this.pos.z - this.panicFrom.z), 3, dt);
        break;
      case 'return':
        this.wantMove.set(this.home.x - this.pos.x, 0, this.home.z - this.pos.z);
        this.navTo(this.home.x, this.home.z);
        this.faceMove(dt);
        // leashed heavies regenerate slowly while walking home (Phase 1 rule)
        if (this.leashReturn) this.hp = Math.min(this.def.hp, this.hp + this.def.hp * 0.1 * dt);
        if (fromHome < 2) {
          this.leashReturn = false;
          this.setMode('wander');
          this.thinkT = 0;
        }
        break;
      case 'flee':
        if (this.steer !== 'none') this.stepSteer(dt);
        else this.stepFlee(dt);
        break;
      case 'hunt':
      case 'fight':
        this.stepCombat(dt, true, null);
        break;
      case 'salvage':
      case 'graft':
        this.stepJob(dt);
        break;
    }

    // ---- battery: upkeep x activity + guard; movement / attacks spend separately
    const M = NPC.upkeepMul;
    const mul = this.mode === 'dormant' ? M.dormant
      : (this.mode === 'fight' || this.mode === 'hunt' || this.mode === 'flee' || this.mode === 'graft' || this.act !== 'none') ? M.active : M.idle;
    this.battery -= this.combat.upkeep * mul * dt;
    if (this.combat.guardSlot && this.guarding && this.engaged()) {
      const eps = PARTS[this.loadout[this.combat.guardSlot] ?? 'stub']?.weapon?.energyPerSec ?? 0;
      this.battery -= eps * NPC.guardEnergyMul * dt;
    }

    this.move(dt);
    this.updateVisuals(dt);
    this.rig.stance = this.currentStance();
    // Phase 7: real knee bend for low stances (the legs' existing crouch input; standing still only)
    const sc = STANCE_CROUCH[this.rig.stance] ?? 0;
    this.rig.crouch = sc > 0 && this.wantMove.lengthSq() < 0.01 ? sc : 0;

    if (this.battery <= 0) {
      this.battery = 0;
      this.die(null, true);
    }
  }

  // ====================================================================== decisions
  private think(fromHome: number) {
    const g = this.game;
    this.rig.setCoreLevel(this.battery01());
    if (this.blacklist.size > 12) for (const [k, until] of this.blacklist) if (until < this.clock) this.blacklist.delete(k);

    // target bookkeeping (after a kill the killer tends to salvage that wreck)
    const t = this.target;
    if (t && (!t.alive || !isHostile(this, t))) {
      if (!t.alive && !t.isPlayer && this.clock - this.lastEngageT < 5) {
        this.favorWreck = g.wrecks.nearest(t.pos, 3);
        this.favorUntil = this.clock + NPC.salvage.postKillTime;
      }
      this.target = null;
      if (this.mode === 'fight' || this.mode === 'hunt') this.setMode('wander');
    }
    if ((this.mode === 'flee' && this.steer === 'none') || this.leashReturn) return;
    if (this.mode === 'warn') return;
    // Phase 7: non-combatants run from fights / shooting and hide
    if (this.rules.timid && !this.aggroPlayer && this.mode !== 'graft') {
      const danger = this.socialDanger();
      if (danger) {
        this.panic(danger);
        return;
      }
      if (this.panicT > 0 && this.mode !== 'flee') {
        if (this.mode !== 'cower') this.setMode('cower');
        return;
      }
      if (this.mode === 'cower') this.setMode('wander');
    }
    if (this.archetype === 'scavenger') {
      this.scavThink(fromHome);
      return;
    }

    const myPower = this.combatPower();
    const la = this.recentAttacker();

    // ---- flee: badly hurt / out of power vs a not-weaker threat, or hit by a much stronger robot
    if (!this.def.fearless && this.fleeCd <= 0) {
      const threat = la ?? this.nearestThreat();
      if (threat && dist2d(threat.pos, this.pos) < NPC.flee.threatRadius * 1.5) {
        const low = this.hp01() < NPC.flee.hp01 || this.battery01() < NPC.flee.battery01;
        const notWeaker = threat.isPlayer ? NPC.flee.fromPlayer : threat.combatPower() >= myPower * NPC.flee.notWeakerRatio;
        // pack members leave "outmatched" to the pack (it retreats as a group); badly hurt ones still run
        const overwhelmed = !this.packRef && !threat.isPlayer && threat === la && threat.combatPower() >= myPower * NPC.retaliate.fleeRatio;
        if ((low && notWeaker) || overwhelmed) {
          this.startFlee(threat);
          return;
        }
      }
    }

    // a pack in retreat pulls its grafting members off the wreck
    if (this.mode === 'graft' && this.packRef?.goal.kind === 'retreat') this.setMode('wander');
    // grafting robots stay bolted down; the free arm answers whoever hits them
    if (this.mode === 'graft') {
      if (this.aggroPlayer && g.player.alive) this.target = g.player;
      else if (!this.target && la) this.target = la;
      return;
    }
    if (this.packRef) {
      this.packThink(this.packRef);
      return;
    }

    if (this.aggroPlayer && g.player.alive) {
      this.engage(g.player);
      return;
    }
    // retaliation / territory first; then food; hunting for food only when there's nothing to eat
    // (Phase 7: only ecosystem roles hunt / hold territory; the others just answer whoever hits them)
    const R = this.rules;
    const foe = R.ecosystem ? this.chooseTarget(myPower, la, false) : (la && R.whenHit === 'fight' ? la : null);
    if (foe) {
      this.engage(foe);
      return;
    }
    if (this.mode === 'salvage' && this.job) return;
    if (!la) {
      // not in danger (nobody alive has hit me recently)
      const job = R.salvage ? this.planJob() : null;
      if (job) {
        this.target = null;
        this.startJob(job);
        return;
      }
      if (R.plates && this.tryPlateJob()) return;
    }
    const prey = R.ecosystem ? this.chooseTarget(myPower, la, true) : null;
    if (prey) {
      this.engage(prey);
      return;
    }
    if (this.target) this.target = null;
    if (this.mode === 'fight' || this.mode === 'hunt') this.setMode('wander');
    if (R.ecosystem && this.tryDefect(myPower)) return;
    if (this.routineThink(fromHome)) return;
    this.idleThink(fromHome);
  }

  private recentAttacker(): Combatant | null {
    const la = this.lastAttacker;
    if (!la || !la.alive || this.clock - this.lastHitT > NPC.retaliate.memory || !isHostile(this, la)) return null;
    return la;
  }

  /** Who we'd run from when beaten: the robot we're fighting (a recent attacker is checked first). */
  private nearestThreat(): Combatant | null {
    const p = this.game.player;
    const t = this.target ?? (this.aggroPlayer && p.alive ? p : null);
    if (!t || !t.alive || dist2d(t.pos, this.pos) > NPC.flee.threatRadius) return null;
    return t;
  }

  private inTerritory(p: { x: number; z: number }) {
    return dist2d(p, this.home) <= NPC.territoryRadius;
  }

  /** NPC-vs-NPC target choice: retaliation, hungry predation, territory. The player is handled by aggro. */
  private chooseTarget(myPower: number, la: Combatant | null, allowPrey: boolean): Combatant | null {
    const hungry = allowPrey && this.battery01() < NPC.hunger.hungry01;
    let best: Combatant | null = null;
    let bestScore = -Infinity;
    for (const r of this.game.robots()) {
      if (r === this || r.isPlayer || !isHostile(this, r)) continue;
      // Phase 7: non-combatants are not fair game (raiders only go for badly hurt ones), unless they hit me
      if (r !== la && r instanceof Enemy && r.rules.civilian && !(this.role === 'raider' && r.hp01() < 0.5)) continue;
      const d = dist2d(r.pos, this.pos);
      if (d > NPC.prey.radius + 6) continue;
      if ((this.giveUp.get(r.uid) ?? -1) > this.clock) continue;
      const theirPower = Math.max(1, r.combatPower());
      let score = -Infinity;
      // (a) it hit me recently -> retaliate (much stronger attackers were handled by flee)
      if (r === la) score = 10;
      // (b) hungry and it is clearly weaker -> prey (stays within territory)
      if (hungry && d <= NPC.prey.radius && myPower / theirPower >= NPC.prey.minPowerRatio && this.inTerritory(r.pos)) {
        const meal = r instanceof Enemy ? r.battery * BALANCE.wreck.batteryRecovery : 0;
        if (meal >= NPC.prey.minMeal) score = Math.max(score, 6 + (1 - this.battery01()) * 4 + (meal / this.batteryMax) * 4);
      }
      // (c) territorial: a non-neighbour hostile walks right up to me and isn't much stronger
      if (d <= NPC.territorial.radius && theirPower / myPower < NPC.territorial.maxRatio && !this.isNeighbour(r)) {
        score = Math.max(score, 8);
      }
      if (score === -Infinity) continue;
      score -= d * 0.15;
      if (r === this.target) score += NPC.targetStickiness;
      if (score > bestScore) { bestScore = score; best = r; }
    }
    return best;
  }

  private isNeighbour(r: Combatant) {
    return r instanceof Enemy && dist2d(r.home, this.home) <= NPC.neighbourHomeDist;
  }

  /** A starving robot with no food defects and preys on a weaker robot of its own faction. */
  private tryDefect(myPower: number): boolean {
    if (!NPC.defect.enabled || this.defected || this.battery01() >= NPC.hunger.starving01) return false;
    let best: Combatant | null = null;
    let bestD = NPC.prey.radius;
    for (const r of this.game.robots()) {
      if (r === this || r.isPlayer || r.faction !== this.faction) continue;
      // Phase 8: starving fighters turn on fighters, never on the non-combatants (unexplained resident deaths)
      if (r instanceof Enemy && r.rules.civilian) continue;
      const d = dist2d(r.pos, this.pos);
      if (d > bestD || myPower / Math.max(1, r.combatPower()) < NPC.prey.minPowerRatio) continue;
      if (!(r instanceof Enemy) || r.battery * BALANCE.wreck.batteryRecovery < NPC.prey.minMeal) continue;
      bestD = d;
      best = r;
    }
    if (!best) return false;
    this.faction = `rogue-${this.uid}`;
    this.defected = true;
    this.engage(best);
    return true;
  }

  private engage(t: Combatant) {
    if (this.target !== t) {
      this.target = t;
      this.huntT = 0;
    }
    this.lastEngageT = this.clock;
    if (this.mode === 'graft') return; // keep grafting; the free arm can still fight
    const d = dist2d(t.pos, this.pos);
    this.setMode(t.isPlayer || d <= this.engageDist() ? 'fight' : 'hunt');
  }

  private engageDist() {
    let r = 0;
    for (const a of this.combat.attacks) r = Math.max(r, a.kind === 'melee' ? this.meleeReachWorld(a) : a.range);
    return r + 4;
  }

  private startFlee(threat: Combatant) {
    this.target = null;
    this.fleeFrom = threat;
    this.fleeT = NPC.flee.duration;
    this.fleeDir.set(this.pos.x - threat.pos.x, 0, this.pos.z - threat.pos.z);
    if (this.fleeDir.lengthSq() < 1e-4) this.fleeDir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    this.fleeDir.normalize();
    this.setMode('flee');
  }

  // ====================================================================== Phase 7: social roles
  /** Thug: threatening pose + red cue; attacks if the player is still close when it ends. */
  private beginWarn() {
    if (this.warnCd > 0) return;
    this.setMode('warn');
    this.warnT = SOCIAL.warnTime;
    this.target = null;
    const g = this.game;
    _a.set(this.pos.x, 0.05, this.pos.z);
    g.effects.ringPulse(_a, 0xff3020, 1.8 * this.def.scale, 0.5);
    _a.set(this.pos.x, this.height + 0.35, this.pos.z);
    g.effects.glowBurst(_a, 0xff3020, 0.15, 0.55, 0.35);
    this.rig.flash = Math.max(this.rig.flash, 0.6);
    this.sfx('alert', 0.5, 0.7);
    if (g.stats.time - lastWarnToast > 25) {
      lastWarnToast = g.stats.time;
      g.hud.toast(t('toast.thugWarn'), 'warn');
    }
  }

  /** A protected robot (civilian) of this faction was hit: nearby vigilantes go for the attacker. */
  private callProtectors(attacker: Combatant) {
    if (attacker === this || !attacker.alive) return;
    const r2 = SOCIAL.protectRadius * SOCIAL.protectRadius;
    for (const e of this.game.enemies) {
      // (any civilian, whatever its faction label: the slum's vigilantes look after the residents)
      if (!e.alive || e === this || !e.rules.protects || e === attacker) continue;
      if ((e.pos.x - this.pos.x) ** 2 + (e.pos.z - this.pos.z) ** 2 > r2) continue;
      e.defend(attacker);
    }
  }

  /** Vigilante: answer an attack on someone it protects. */
  defend(attacker: Combatant) {
    if (!this.alive || !isHostile(this, attacker)) return;
    if (attacker.isPlayer) { this.aggroPlayer = true; this.lastPlayerHitT = this.clock; }
    else { this.lastAttacker = attacker; this.lastHitT = this.clock; }
    if (this.mode !== 'graft') this.engage(attacker);
    this.thinkT = Math.min(this.thinkT, 0);
  }

  /** Thug intimidation: the resident cowers away from the thug for a while. */
  scare(by: Combatant) {
    if (!this.alive || !this.rules.timid || this.engaged()) return;
    this.panicFrom.set(by.pos.x, 0, by.pos.z);
    this.panicT = rand(2.5, 4);
    this.setMode('cower');
  }

  /** Something frightening near a timid robot (recent hit, fight / explosion / death noise, player attacking). */
  private socialDanger(): THREE.Vector3 | null {
    const g = this.game;
    const la = this.lastAttacker;
    if (la && la.alive && this.clock - this.lastHitT < 3) return _b.copy(la.pos);
    const p = g.player;
    if (p.alive && this.pdist < SOCIAL.playerAttackRadius && p.sinceAttack() < 0.8) return _b.copy(p.pos);
    const now = g.stats.time;
    const r2 = SOCIAL.panicRadius * SOCIAL.panicRadius;
    for (let i = g.noises.length - 1; i >= 0; i--) {
      const n = g.noises[i];
      if (now - n.time > SOCIAL.noiseAge) break;
      if (n.source === this) continue;
      if ((n.pos.x - this.pos.x) ** 2 + (n.pos.z - this.pos.z) ** 2 < r2) return _b.copy(n.pos);
    }
    return null;
  }

  /** Run away from `from`, then cower (crouched, arms over the head) until things calm down. */
  private panic(from: THREE.Vector3) {
    this.panicFrom.set(from.x, 0, from.z);
    if (this.mode === 'cower' && this.panicT > 0) { this.panicT = Math.max(this.panicT, rand(SOCIAL.cowerTime[0], SOCIAL.cowerTime[1]) * 0.6); return; }
    if (this.mode === 'flee') return;
    this.abortJob();
    this.intimVictim = null;
    this.target = null;
    this.fleeFrom = null;
    this.fleeT = SOCIAL.fleeTime;
    this.fleeDir.set(this.pos.x - from.x, 0, this.pos.z - from.z);
    if (this.fleeDir.lengthSq() < 1e-4) this.fleeDir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    this.fleeDir.normalize();
    this.setMode('flee');
    this.panicT = SOCIAL.fleeTime + rand(SOCIAL.cowerTime[0], SOCIAL.cowerTime[1]);
  }

  /** Idle body language for the rig (visual only). */
  private currentStance(): Stance {
    switch (this.mode) {
      case 'warn': return 'threaten';
      case 'cower': return 'cower';
      case 'routine': return this.routineStance;
      case 'salvage': return this.job?.kind === 'plate' && this.job.arrived ? 'fitPlate' : 'neutral';
      case 'fight': case 'hunt': return this.role === 'thug' ? 'aggressive' : 'neutral';
      case 'wander': case 'search': case 'stalk': return this.rules.idleStance;
      default: return 'neutral';
    }
  }

  // ---- routine (idle activity)
  /** Starts / keeps the role's idle activity. false = plain wander / dormant rules apply. */
  private routineThink(fromHome: number): boolean {
    if (this.packRef || this.archetype === 'scavenger') return false;
    const b01 = this.battery01();
    if (b01 < NPC.hunger.starving01) return false;
    if (this.mode === 'routine') return true;
    if (this.mode !== 'wander' && this.mode !== 'dormant' && this.mode !== 'search' && this.mode !== 'return') return false;
    if (this.mode === 'return' && fromHome > 3) return false;
    const act = this.activity;
    if (act === 'wander') {
      // thugs: sometimes go and push a resident around (no damage)
      if (this.role === 'thug' && this.intimCd <= 0) return this.tryIntimidate();
      return false;
    }
    // variety: an occasional plain wander spell between activity spells
    if (this.mode === 'wander' && this.idleT > 0 && act !== 'post' && act !== 'patrol') return false;
    if (Math.random() < SOCIAL.activity.wanderBreakChance && this.mode !== 'wander' && act !== 'post' && act !== 'patrol') {
      this.enterIdle('wander');
      return true;
    }
    this.setMode('routine');
    this.routineAt = false;
    this.routinePause = 0;
    this.routineSpellT = rand(SOCIAL.activity.spell[0], SOCIAL.activity.spell[1]);
    this.pickRoutineGoal();
    return true;
  }

  private tryIntimidate(): boolean {
    const I = SOCIAL.intimidate;
    this.intimCd = rand(I.cooldown[0], I.cooldown[1]);
    if (Math.random() > I.chance) return false;
    let best: Enemy | null = null, bd = I.radius;
    for (const e of this.game.enemies) {
      if (!e.alive || !e.rules.timid || e.role === 'thug' || e.engaged()) continue;
      const d = dist2d(e.pos, this.home);
      if (d < bd) { bd = d; best = e; }
    }
    if (!best) return false;
    this.intimVictim = best;
    this.intimT = 0;
    this.setMode('routine');
    this.routineAt = false;
    this.routineSpellT = 12;
    return true;
  }

  private pickRoutineGoal() {
    const A = SOCIAL.activity;
    const s = this.spot ?? { x: this.home.x, z: this.home.z };
    if ((this.activity === 'carry' || this.activity === 'patrol') && this.route && this.route.length) {
      const p = this.route[this.routeIdx % this.route.length];
      this.routineGoal.set(p.x, 0, p.z);
    } else if (this.activity === 'gather') {
      const a = Math.random() * Math.PI * 2, r = A.gatherRadius * Math.sqrt(Math.random());
      this.routineGoal.set(s.x + Math.cos(a) * r, 0, s.z + Math.sin(a) * r);
    } else this.routineGoal.set(s.x, 0, s.z);
    this.goalT = 0;
  }

  private stepRoutine(dt: number) {
    const A = SOCIAL.activity;
    this.routineSpellT -= dt;
    // thug intimidation run
    const v = this.intimVictim;
    if (v) {
      if (!v.alive || this.routineSpellT <= 0) { this.endIntimidation(); return; }
      const dx = v.pos.x - this.pos.x, dz = v.pos.z - this.pos.z, d = Math.hypot(dx, dz);
      if (!this.routineAt && d > SOCIAL.intimidate.approach) {
        this.wantMove.set(dx, 0, dz);
        this.navTo(v.pos.x, v.pos.z);
        this.speedMul = 0.55;
        this.faceMove(dt);
        this.routineStance = 'aggressive';
        return;
      }
      if (!this.routineAt) { this.routineAt = true; v.scare(this); this.sfx('alert', 1, 0.35); }
      this.intimT += dt;
      this.routineStance = 'threaten';
      if (this.act === 'none') this.facing = dampAngle(this.facing, yawOf(dx, dz), 6, dt);
      if (this.intimT > SOCIAL.intimidate.time) this.endIntimidation();
      return;
    }
    if (this.routineSpellT <= 0 && this.activity !== 'post' && this.activity !== 'patrol') {
      this.enterIdle('wander');
      return;
    }
    const goal = this.routineGoal;
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, d = Math.hypot(dx, dz);
    if (!this.routineAt) {
      this.goalT += dt;
      if (d > 0.6 && this.goalT < 20) {
        this.wantMove.set(dx, 0, dz);
        this.navTo(goal.x, goal.z);
        this.speedMul = this.activity === 'carry' && this.routeIdx % 2 === 1 ? A.carrySpeedMul : this.activity === 'patrol' ? 0.45 : A.walkSpeedMul;
        this.faceMove(dt);
        this.routineStance = this.activity === 'carry' && this.routeIdx % 2 === 1 ? 'carry' : this.rules.idleStance;
        return;
      }
      this.routineAt = true;
      this.routinePause = this.activity === 'carry' ? rand(A.carryPause[0], A.carryPause[1])
        : this.activity === 'patrol' ? rand(A.patrolPause[0], A.patrolPause[1])
        : this.activity === 'gather' ? rand(A.gatherHop[0], A.gatherHop[1]) : 1e9;
    }
    // at the activity point
    const s = this.spot;
    let faceYaw: number | null = s?.yaw ?? null;
    if (faceYaw === null && s && (this.activity === 'work' || this.activity === 'weld' || this.activity === 'gather')) {
      const fx = s.x - this.pos.x, fz = s.z - this.pos.z;
      if (fx * fx + fz * fz > 0.04) faceYaw = yawOf(fx, fz);
    }
    if (faceYaw !== null && this.act === 'none') this.facing = dampAngle(this.facing, faceYaw, 4, dt);
    switch (this.activity) {
      case 'gather': case 'work': this.routineStance = 'work'; break;
      case 'weld': this.routineStance = 'weld'; this.weldSparks(dt); break;
      case 'fitPlate': this.routineStance = 'fitPlate'; this.weldSparks(dt * 0.4); break;
      case 'chat': this.routineStance = 'chat'; break;
      case 'carry': this.routineStance = 'work'; break;
      case 'post': this.routineStance = 'neutral'; break;
      default: this.routineStance = this.rules.idleStance;
    }
    this.routinePause -= dt;
    if (this.routinePause <= 0) {
      this.routeIdx++;
      this.routineAt = false;
      this.pickRoutineGoal();
    }
  }

  private endIntimidation() {
    this.intimVictim = null;
    this.intimT = 0;
    this.routineAt = false;
    this.setMode('return');
  }

  /** Small welding sparks at the working hand (near the player only). */
  private weldSparks(dt: number) {
    this.sparkT -= dt;
    if (this.sparkT > 0 || this.pdist > SOCIAL.activity.sparkDist) return;
    this.sparkT = SOCIAL.activity.sparkEvery * (0.6 + Math.random() * 0.8);
    const f = this.facing, r = 0.75 * this.def.scale;
    _a.set(this.pos.x + Math.sin(f) * r, 0.9 * this.def.scale + Math.random() * 0.2, this.pos.z + Math.cos(f) * r);
    this.game.effects.sparks(_a, 3, 0xffe070, 3.5);
    if (Math.random() < 0.3) this.game.effects.glint(_a, 0xbfe8ff, 0.25, 0.08);
  }

  // ---- Phase 7: NPCs salvage loose armour plates for their own empty slots
  private tryPlateJob(): boolean {
    const P = SOCIAL.plates;
    if (this.plateCd > this.clock || this.platesTaken >= P.maxPerLife || this.battery01() < NPC.hunger.starving01) return false;
    this.plateCd = this.clock + P.cooldown;
    const armor = this.rig.armor;
    if (!armor.usesPlates) return false;
    const gp = this.game.plates.nearest(this.pos, P.radius, (g) => {
      if (this.isBlacklisted(g) || !this.inTerritory(g.pos) || this.pathNearPlayer(g.pos)) return false;
      return armor.attachPlan(g.zone, g.tagId, g.module)?.mode === 'empty';
    });
    if (!gp) return false;
    const job = this.newJob('plate', null, null);
    job.plate = gp;
    job.channel = P.channel;
    this.target = null;
    this.startJob(job);
    return true;
  }

  private completePlate(j: Job) {
    const g = this.game;
    const gp = j.plate!;
    if (!g.plates.has(gp)) return;
    const armor = this.rig.armor;
    const chest = () => _c.set(this.pos.x, 1.2 * this.def.scale, this.pos.z);
    g.plates.pickUp(gp, chest, (info) => {
      if (!this.alive || !armor.attach(info, this.rig.fx, g.world, false)) {
        g.plates.drop(info, this.alive ? this.pos : gp.pos);
        return;
      }
      if (this.pdist < 30) { chest(); g.effects.sparks(_c, 8, 0xffe070, 4); this.sfx('weld', 0.2, 0.4); }
    });
    this.platesTaken++;
  }

  // ====================================================================== Phase 4: pack hunter
  /** Follow the pack's order (pack.ts decides goals; this robot executes them). */
  private packThink(pack: Pack) {
    const o = pack.orderFor(this);
    this.approachFlag = o.approaching;
    if (o.kind === 'rest') {
      this.target = null;
      this.setMode('dormant');
      return;
    }
    if (o.kind === 'attack') {
      const t = o.target;
      if (t && t.alive && isHostile(this, t)) {
        this.engage(t);
        return;
      }
    } else if (o.kind === 'loot') {
      const w = o.wreck!;
      if (this.job && this.job.wreck === w && (this.mode === 'salvage' || this.mode === 'graft')) return;
      this.target = null;
      const job = this.planWreckJob(w, 'pack');
      if (job) {
        this.startJob(job);
        return;
      }
      pack.markLootDone(this);
      this.packMove('stalk', 0.5);
      return;
    }
    // retreating but something not much stronger is right on top of me: fight it off
    if (o.state === 'flee') {
      const la = this.recentAttacker();
      if (la && dist2d(la.pos, this.pos) < 2.5 && la.combatPower() < this.combatPower() * 1.5) {
        this.engage(la);
        return;
      }
    }
    this.target = null;
    this.packMove(o.state, o.speedMul);
  }

  private packMove(state: NpcStateKey, speedMul: number) {
    this.setMode(state);
    this.steer = 'pack';
    this.steerSpeed = speedMul;
  }

  /** Walk to the steering point (pack slot / scavenger watch point); face what we watch on arrival. */
  private stepSteer(dt: number) {
    let p: THREE.Vector3 | null = null;
    if (this.steer === 'pack' && this.packRef) p = this.packRef.movePoint(this, _a);
    else if (this.steer === 'point') p = _a.copy(this.steerPoint);
    if (!p) return;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.7) {
      this.wantMove.set(dx, 0, dz);
      this.navTo(p.x, p.z);
      this.speedMul = this.steerSpeed * (d < 2 ? 0.6 : 1);
      this.faceMove(dt);
      return;
    }
    const look = this.steer === 'pack' ? this.packRef?.lookPoint() ?? null : this.steerLook;
    if (look && this.act === 'none') this.facing = dampAngle(this.facing, yawOf(look.x - this.pos.x, look.z - this.pos.z), 4, dt);
  }

  // ====================================================================== Phase 4: scavenger
  /** Avoids fights and strong robots, picks over abandoned wrecks, runs when hit (fights only if cornered). */
  private scavThink(fromHome: number) {
    const C = NPC.scavenger;
    const la = this.recentAttacker();
    this.approachFlag = false;
    // cornered: fight back for a while
    if (la && this.clock < this.cornerUntil) {
      this.engage(la);
      return;
    }
    if (la && dist2d(la.pos, this.pos) < 15) {
      if (this.runHits >= C.cornerHits && dist2d(la.pos, this.pos) < 3.5) {
        this.cornerUntil = this.clock + C.cornerFightTime;
        this.runHits = 0;
        this.engage(la);
        return;
      }
      this.startFlee(la);
      this.fleeT = C.flee.duration;
      return;
    }
    const danger = this.scavDanger();
    if (danger) {
      this.startFlee(danger);
      this.fleeT = C.flee.duration;
      return;
    }
    if (this.mode === 'fight' || this.mode === 'hunt') {
      this.target = null;
      this.setMode('wander');
    }
    if (this.mode === 'graft') return;
    if (this.mode === 'salvage' && this.job) {
      const w = this.job.wreck;
      if (w && !this.wreckSafe(w)) {
        this.abortJob();
        this.scavStalk(w.pos);
        return;
      }
      this.approachFlag = this.nearPlayer(w ? w.pos : this.job.pickup ? this.job.pickup.group.position : this.pos);
      return;
    }
    // a fight right next to me: back off and watch from a distance
    const noise = this.recentFightNear(this.pos, C.noiseRadius + 2);
    if (noise) {
      this.scavStalk(noise);
      return;
    }
    const plan = this.planScavJob();
    if (plan.job) {
      this.target = null;
      this.startJob(plan.job);
      const tp = plan.job.wreck ? plan.job.wreck.pos : plan.job.pickup!.group.position;
      this.approachFlag = this.nearPlayer(tp);
      return;
    }
    if (plan.unsafe) {
      this.scavStalk(plan.unsafe.pos);
      return;
    }
    if (this.mode === 'stalk') this.enterIdle('wander', true);
    this.idleThink(fromHome);
  }

  private nearPlayer(p: { x: number; z: number }) {
    const pl = this.game.player;
    return pl.alive && dist2d(p, pl.pos) <= NPC.pack.approachWarnDist;
  }

  /** Wait at stalkDist from `p` (on my side), watching it. */
  private scavStalk(p: THREE.Vector3) {
    const C = NPC.scavenger;
    _b.set(this.pos.x - p.x, 0, this.pos.z - p.z);
    if (_b.lengthSq() < 1e-4) _b.set(this.home.x - p.x, 0, this.home.z - p.z);
    if (_b.lengthSq() < 1e-4) _b.set(1, 0, 0);
    _b.normalize();
    this.steerPoint.set(p.x + _b.x * C.stalkDist, 0, p.z + _b.z * C.stalkDist);
    this.steerLookV.copy(p);
    this.setMode('stalk');
    this.steer = 'point';
    this.steerLook = this.steerLookV;
    this.steerSpeed = 0.7;
    this.approachFlag = this.nearPlayer(p);
  }
  private steerLookV = new THREE.Vector3();

  /** The player close by, or an active / stronger hostile robot within dangerRadius. */
  private scavDanger(): Combatant | null {
    const C = NPC.scavenger;
    const my = this.combatPower();
    for (const r of this.game.robots()) {
      if (r === this || !isHostile(this, r)) continue;
      const d = dist2d(r.pos, this.pos);
      if (r.isPlayer) {
        if (d < C.playerDist) return r;
        continue;
      }
      if (d >= C.dangerRadius) continue;
      const e = r as Enemy;
      const active = e.mode === 'fight' || e.mode === 'hunt' || !!e.packRef;
      if (active || r.combatPower() >= my * C.idleDangerRatio) return r;
      // an awake robot about to enter its territorial range: keep away
      if (e.mode !== 'dormant' && e.archetype !== 'scavenger' && d < NPC.territorial.radius + 1.5) return r;
    }
    return null;
  }

  /** Position of a recent (quietTime) combat / explosion noise within `r` of `p`, or null. */
  private recentFightNear(p: THREE.Vector3, r: number): THREE.Vector3 | null {
    const now = this.game.stats.time;
    const q = NPC.scavenger.quietTime;
    for (const n of this.game.noises) {
      if (n.kind === 'death' || now - n.time > q) continue;
      if (n.source === this) continue;
      if (dist2d(n.pos, p) <= r) return n.pos;
    }
    return null;
  }

  /** Nobody dangerous at the wreck and no fighting there for a few seconds. */
  private wreckSafe(w: Wreck): boolean {
    const C = NPC.scavenger;
    if (this.recentFightNear(w.pos, C.noiseRadius)) return false;
    const my = this.combatPower();
    for (const r of this.game.robots()) {
      if (r === this || !isHostile(this, r)) continue;
      const d = dist2d(r.pos, w.pos);
      if (d > C.safeRadius) continue;
      if (r.isPlayer) return false;
      const e = r as Enemy;
      if (e.mode === 'fight' || e.mode === 'hunt' || e.packRef || r.combatPower() >= my * C.idleDangerRatio) return false;
      // other idle robots only matter right at the wreck (territorial range); other scavengers don't
      if (e.archetype !== 'scavenger' && d < NPC.territorial.radius + 2 && r.combatPower() >= my * C.dangerRatio) return false;
    }
    return true;
  }

  private planScavJob(): { job: Job | null; unsafe: Wreck | null } {
    const C = NPC.scavenger;
    let best: Job | null = null;
    let bestScore = 0;
    let unsafe: Wreck | null = null;
    let unsafeScore = 0;
    for (const w of this.game.wrecks.list) {
      if (w.disposed || this.isBlacklisted(w)) continue;
      const d = dist2d(w.pos, this.pos);
      if (d > C.searchRadius || dist2d(w.pos, this.home) > C.territoryRadius) continue;
      if (this.pathNearPlayer(w.pos)) continue;
      const job = this.planWreckJob(w, 'scav');
      if (!job) continue;
      const score = this.jobScore - d * 0.15;
      if (!this.wreckSafe(w)) {
        if (score > unsafeScore) { unsafeScore = score; unsafe = w; }
        continue;
      }
      if (score > bestScore) { bestScore = score; best = job; }
    }
    // ground parts (never held items / flying / map-placed / freshly dropped ones)
    if (this.canGraftNow()) {
      const now = this.game.stats.time;
      for (const p of this.game.pickups.partsNear(this.pos, NPC.groundParts.radius)) {
        if (!forageable(p, now) || this.isBlacklisted(p) || dist2d(p.group.position, this.home) > C.territoryRadius || this.pathNearPlayer(p.group.position)) continue;
        const ev = this.evaluateGraft(p.partId, C.graftMinGain);
        if (!ev) continue;
        const score = 4 + ev.gain * 2 - dist2d(p.group.position, this.pos) * 0.15;
        if (score <= bestScore) continue;
        bestScore = score;
        best = this.newJob('ground', null, null);
        best.pickup = p;
        best.mySlot = ev.mySlot;
        best.partId = p.partId;
        best.channel = PARTS[p.partId].installTime * NPC.graft.timeMul;
      }
    }
    return { job: best, unsafe: best ? null : unsafe };
  }

  /** Straight path from here to `p` passes close to the player (scavengers keep clear). */
  private pathNearPlayer(p: { x: number; z: number }) {
    const pl = this.game.player;
    if (!pl.alive) return false;
    const ax = this.pos.x, az = this.pos.z;
    const dx = p.x - ax, dz = p.z - az;
    const L2 = dx * dx + dz * dz;
    const t = L2 > 1e-6 ? clamp(((pl.pos.x - ax) * dx + (pl.pos.z - az) * dz) / L2, 0, 1) : 0;
    return Math.hypot(ax + dx * t - pl.pos.x, az + dz * t - pl.pos.z) < NPC.scavenger.playerPathClearance;
  }

  private canGraftNow() {
    return this.graftCd <= 0 && this.graftCount < NPC.graft.maxPerLife && this.hp01() >= NPC.graft.minHp01 && this.battery01() >= NPC.hunger.hungry01;
  }

  /** Score of the last planWreckJob result. */
  private jobScore = 0;

  /**
   * Best errand at one specific wreck (pack looters: relaxed needs, ignore soft claims; scavengers:
   * also pocket scrap). Part reservations are always respected.
   */
  private planWreckJob(w: Wreck, who: 'pack' | 'scav'): Job | null {
    if (w.disposed || (this.blacklist.get(w) ?? -1) > this.clock) return null;
    const S = NPC.salvage;
    const C = NPC.scavenger;
    const b01 = this.battery01();
    const hp01 = this.hp01();
    const room = this.batteryMax - this.battery;
    const takeB = w.battery >= 1 && b01 < (who === 'pack' ? S.postKillBattery01Below : C.battery01Below);
    const repair = w.scrap > 0 && hp01 < (who === 'pack' ? S.postKillRepairHp01Below : C.repairHp01Below);
    const pocket = who === 'scav' && w.scrap > 0 && this.carriedScrap < C.scrapCarryMax;
    let best: Job | null = null;
    let bestScore = 0;
    if (takeB || repair || pocket) {
      bestScore = (takeB ? (Math.min(w.battery, room) / this.batteryMax) * 10 + 1 : 0) + (repair ? 3 : 0) + (pocket ? 1 : 0);
      best = this.newJob('wreck', w, null);
      best.takeBattery = takeB;
      best.takeScrap = repair;
      best.pocketScrap = pocket;
      best.contest = who === 'pack';
      best.channel = S.channel;
    }
    if (this.canGraftNow()) {
      for (const slot of w.intactSlots()) {
        if (w.isReserved(slot)) continue;
        const partId = w.parts[slot]!.partId;
        const ev = this.evaluateGraft(partId, who === 'scav' ? C.graftMinGain : NPC.graft.minGain);
        if (!ev) continue;
        const score = 4 + ev.gain * 2;
        if (score > bestScore) {
          bestScore = score;
          best = this.newJob('graft', w, null);
          best.wreckSlot = slot;
          best.mySlot = ev.mySlot;
          best.partId = partId;
          best.contest = who === 'pack';
          best.channel = PARTS[partId].installTime * NPC.graft.timeMul;
        }
      }
    }
    this.jobScore = bestScore;
    return best;
  }

  private idleThink(fromHome: number) {
    if (this.mode === 'return') return;
    if (fromHome > (this.archetype === 'scavenger' ? NPC.scavenger.territoryRadius : NPC.territoryRadius)) {
      this.setMode('return');
      return;
    }
    const b01 = this.battery01();
    const hungry = b01 < NPC.hunger.hungry01;
    const starving = b01 < NPC.hunger.starving01;
    if (this.mode !== 'wander' && this.mode !== 'search' && this.mode !== 'dormant') {
      this.enterIdle(starving ? 'dormant' : hungry ? 'search' : 'wander');
      return;
    }
    // Phase 4: near the player robots stay visibly busy (short, rare rests; wander / patrol spells)
    const A = NPC.activity;
    const near = this.pdist < A.nearDist;
    if (near && this.mode === 'dormant' && this.idleT > A.nearDormant[1]) this.idleT = rand(A.nearDormant[0], A.nearDormant[1]);
    if (this.idleT > 0) return;
    const scav = this.archetype === 'scavenger';
    if (this.mode === 'dormant') this.enterIdle(starving ? 'dormant' : hungry ? 'search' : 'wander', scav || (near && Math.random() < A.patrolChance));
    else if (!near || starving || Math.random() < A.nearDormantChance) this.enterIdle('dormant');
    else this.enterIdle(hungry ? 'search' : 'wander', scav || Math.random() < A.patrolChance);
  }

  private enterIdle(m: 'wander' | 'search' | 'dormant', patrol = false) {
    const hungry = this.battery01() < NPC.hunger.hungry01;
    const D = NPC.dormant;
    const A = NPC.activity;
    const near = this.pdist < A.nearDist;
    this.idleT = m === 'wander' ? rand(NPC.wander.timeMin, NPC.wander.timeMax)
      : m === 'search' ? NPC.search.time
      : near ? rand(A.nearDormant[0], A.nearDormant[1])
      : hungry ? rand(D.hungryTimeMin, D.hungryTimeMax) : rand(D.timeMin, D.timeMax);
    this.setMode(m);
    this.modeT = 0;
    this.wanderPause = 0;
    this.patrol = m === 'wander' && patrol;
    const scavR = this.archetype === 'scavenger' ? NPC.scavenger.wanderRadius : 0;
    this.pickWanderGoal(m === 'search' ? Math.max(scavR, NPC.territoryRadius) : this.patrol ? Math.max(scavR, A.patrolRadius) : NPC.wander.radius);
  }

  private setMode(m: NpcStateKey) {
    if (this.mode === m) return;
    if (m !== 'fight' && m !== 'hunt' && m !== 'graft' && this.act !== 'none') this.cancelAct();
    if (m !== 'salvage' && m !== 'graft' && this.job) this.abortJob();
    this.mode = m;
    this.modeT = 0;
    this.steer = 'none';
    this.steerLook = null;
    this.patrol = false;
  }

  // ====================================================================== salvage / graft planning
  private isBlacklisted(o: object) {
    if ((this.blacklist.get(o) ?? -1) > this.clock) return true;
    const c = claims.get(o);
    return !!c && c !== this && c.alive && !!c.job && (c.job.wreck === o || c.job.res === o || c.job.pickup === o || c.job.plate === o);
  }

  private startJob(job: Job) {
    this.job = job;
    claims.set(jobKey(job), this);
    this.setMode('salvage');
  }

  private planJob(): Job | null {
    const g = this.game;
    const S = NPC.salvage;
    const b01 = this.battery01();
    const hp01 = this.hp01();
    const hungry = b01 < NPC.hunger.hungry01;
    const radius = hungry ? S.hungryRadius : S.radius;
    const room = this.batteryMax - this.battery;
    // no upgrades while hungry (more upkeep), hurt, on cooldown or out of grafts
    const canGraft = this.rules.graft && this.graftCd <= 0 && this.graftCount < NPC.graft.maxPerLife && hp01 >= NPC.graft.minHp01 && !hungry;
    let best: Job | null = null;
    let bestScore = 0;
    for (const w of g.wrecks.list) {
      if (w.disposed || this.isBlacklisted(w)) continue;
      const d = dist2d(w.pos, this.pos);
      if (d > radius || !this.inTerritory(w.pos)) continue;
      const fav = w === this.favorWreck && this.clock < this.favorUntil;
      const takeB = b01 < (fav ? S.postKillBattery01Below : S.battery01Below) && w.battery >= 1;
      const takeS = hp01 < (fav ? S.postKillRepairHp01Below : S.repairHp01Below) && w.scrap > 0;
      if (takeB || takeS) {
        const score = (takeB ? (Math.min(w.battery, room) / this.batteryMax) * 10 : 0) + (takeS ? 3 : 0) - d * 0.2 + (fav ? 5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = this.newJob('wreck', w, null);
          best.takeBattery = takeB;
          best.takeScrap = takeS;
          best.channel = S.channel;
        }
      }
      if (!canGraft) continue;
      for (const slot of w.intactSlots()) {
        if (w.isReserved(slot)) continue;
        const partId = w.parts[slot]!.partId;
        const ev = this.evaluateGraft(partId, NPC.graft.minGain);
        if (!ev) continue;
        const score = 4 + ev.gain * 2 - d * 0.2 + (fav ? 5 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = this.newJob('graft', w, null);
          best.wreckSlot = slot;
          best.mySlot = ev.mySlot;
          best.partId = partId;
          best.channel = PARTS[partId].installTime * NPC.graft.timeMul;
        }
      }
    }
    // ground battery packs (the player's supply): only when quite hungry and nothing is wasted
    if (b01 < S.packBattery01Below) {
      const res = g.pickups.nearestResource(this.pos, radius, 'battery');
      if (res && !this.isBlacklisted(res) && room >= res.amount * S.packMinRoomFrac && this.inTerritory(res.group.position)) {
        const score = 6 - dist2d(res.group.position, this.pos) * 0.2;
        if (score > bestScore) {
          best = this.newJob('pack', null, res);
          best.channel = S.packChannel;
        }
      }
    }
    return best;
  }

  private newJob(kind: Job['kind'], wreck: Wreck | null, res: Resource | null): Job {
    return {
      kind, wreck, res, pickup: null, wreckSlot: null, mySlot: null, partId: null, takeBattery: false, takeScrap: false,
      pocketScrap: false, contest: false, channel: 1, t: 0, travelT: 0, arrived: false, reserved: false,
    };
  }

  /** Is `partId` a worthwhile, sustainable upgrade? Returns the slot it would replace. */
  private evaluateGraft(partId: string, minGain: number): { mySlot: SlotId; gain: number } | null {
    const def = PARTS[partId];
    if (!def || this.discarded.has(partId)) return null;
    let mySlot: SlotId | null = null;
    let gain = 0;
    if (def.slotType === 'arm') {
      if (def.weapon?.kind === 'shield') {
        // a shield only replaces a bare socket, and never makes a second shield
        for (const s of ARM_SLOTS) {
          const other = s === 'armL' ? 'armR' : 'armL';
          if ((this.loadout[s] ?? 'stub') === 'stub' && PARTS[this.loadout[other] ?? 'stub']?.weapon?.kind !== 'shield') {
            mySlot = s;
            gain = 1.3;
            break;
          }
        }
      } else {
        // replace the weakest arm
        let worst = Infinity;
        for (const s of ARM_SLOTS) {
          const sc = weaponScore(this.loadout[s]);
          if (sc < worst) { worst = sc; mySlot = s; }
        }
        if (mySlot && this.loadout[mySlot] === partId) return null;
        gain = weaponScore(partId) / Math.max(0.01, worst);
      }
    } else if (def.slotType === 'core' || def.legacy) {
      // NPCs never swap cores (limitation: their battery max is the type's, the core is salvage only)
      return null;
    } else if (def.slotType === 'extra') {
      if (this.loadout.extra) return null;
      mySlot = 'extra';
      gain = 1.3;
    } else {
      if ((this.loadout.legs ?? 'legs_biped') === partId) return null;
      mySlot = 'legs';
      gain = legsScore(partId) / legsScore(this.loadout.legs);
    }
    if (!mySlot || gain < minGain) return null;
    // sustainability: battery must cover the new loadout's idle drain for a while
    const next: Loadout = { ...this.loadout, [mySlot]: partId };
    if (this.battery < npcUpkeep(next) * NPC.upkeepMul.idle * NPC.graft.sustainSeconds) return null;
    return { mySlot, gain };
  }

  private abortJob() {
    const j = this.job;
    if (!j) return;
    if (j.reserved && j.wreck && j.wreckSlot) j.wreck.releasePart(j.wreckSlot, this);
    if (j.reserved && j.pickup) this.game.pickups.releasePart(j.pickup, this);
    j.reserved = false;
    this.endJob(j);
  }

  private endJob(j: Job) {
    const key = jobKey(j);
    if (claims.get(key) === this) claims.delete(key);
    if (this.job === j) this.job = null;
  }

  private jobValid(j: Job): boolean {
    if (j.kind === 'pack') return !!j.res && this.game.pickups.hasResource(j.res);
    if (j.kind === 'plate') return !!j.plate && this.game.plates.has(j.plate) && !!this.rig.armor.attachPlan(j.plate.zone, j.plate.tagId, j.plate.module);
    if (j.kind === 'ground') {
      const p = j.pickup!;
      if (!this.game.pickups.parts.includes(p) || p.flying) return false;
      return !p.reserved || p.reservedBy === this;
    }
    const w = j.wreck;
    if (!w || w.disposed) return false;
    if (j.kind === 'wreck') return (j.takeBattery && w.battery >= 0.5) || ((j.takeScrap || j.pocketScrap) && w.scrap > 0);
    const p = w.parts[j.wreckSlot!];
    if (!p || !p.intact || p.partId !== j.partId) return false;
    if (p.reservedBy && p.reservedBy !== this && p.reservedBy.alive) return false;
    if (j.reserved && p.reservedBy !== this) return false;
    return true;
  }

  private stepJob(dt: number) {
    const j = this.job;
    if (!j || !this.jobValid(j)) {
      this.abortJob();
      this.setMode('wander');
      this.thinkT = Math.min(this.thinkT, 0.1);
      return;
    }
    const tp = j.wreck ? j.wreck.pos : j.res ? j.res.group.position : j.plate ? j.plate.pos : j.pickup!.group.position;
    const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (!j.arrived) {
      if (d > NPC.salvage.reach + this.radius) {
        this.wantMove.set(dx, 0, dz);
        this.navTo(tp.x, tp.z);
        this.speedMul = 0.85;
        this.faceMove(dt);
        j.travelT += dt;
        if (j.travelT > NPC.salvage.travelTimeout) {
          this.blacklist.set(jobKey(j), this.clock + NPC.salvage.blacklistTime);
          this.abortJob();
          this.setMode('wander');
        }
        return;
      }
      j.arrived = true;
      j.t = 0;
      if (j.kind === 'graft') {
        if (!j.wreck!.reservePart(j.wreckSlot!, this)) {
          this.blacklist.set(j.wreck!, this.clock + 5);
          this.abortJob();
          this.setMode('wander');
          return;
        }
        j.reserved = true;
        this.setMode('graft');
      } else if (j.kind === 'ground') {
        if (!this.game.pickups.reservePart(j.pickup!, this)) {
          this.blacklist.set(j.pickup!, this.clock + 10);
          this.abortJob();
          this.setMode('wander');
          return;
        }
        j.reserved = true;
        this.setMode('graft');
      }
    }
    // channel (no movement). While grafting, the free arm(s) can still fight a target in reach.
    j.t += dt;
    if (this.mode === 'graft' && this.target) {
      const blocked = j.mySlot === 'armL' || j.mySlot === 'armR' ? j.mySlot : null;
      this.stepCombat(dt, false, blocked);
    } else if (this.act === 'none') {
      this.facing = dampAngle(this.facing, yawOf(dx, dz), 6, dt);
    }
    if (this.fxT <= 0 && this.pdist < 30) {
      this.fxT = 0.3;
      _a.set(tp.x, 0.6, tp.z);
      this.game.effects.sparks(_a, 2, j.kind === 'graft' ? 0xffd060 : 0x40e0ff, 2.5);
    }
    if (j.t >= j.channel) this.completeJob(j);
  }

  private completeJob(j: Job) {
    const g = this.game;
    const S = NPC.salvage;
    if (j.kind === 'pack') {
      const n = g.pickups.claimResource(j.res!);
      this.battery = Math.min(this.batteryMax, this.battery + n);
    } else if (j.kind === 'wreck') {
      const w = j.wreck!;
      if (j.takeBattery) this.battery = Math.min(this.batteryMax, this.battery + w.takeBattery(this.batteryMax - this.battery));
      if (j.takeScrap && this.hp < this.def.hp) {
        const perStep = this.def.hp * S.repairPerStep01;
        const steps = Math.ceil((this.def.hp - this.hp) / perStep);
        const got = w.takeScrap(steps * S.scrapPerRepair);
        this.hp = Math.min(this.def.hp, this.hp + (got / S.scrapPerRepair) * perStep);
      }
      if (j.pocketScrap) this.carriedScrap += w.takeScrap(NPC.scavenger.scrapCarryMax - this.carriedScrap);
      g.effects.ringPulse(w.pos, 0x40e0ff, 1.5);
      this.sfx('pickup', 0.08, 0.6);
    } else if (j.kind === 'plate') {
      this.completePlate(j);
    } else {
      this.completeGraft(j);
    }
    if (j.wreck && j.wreck === this.favorWreck && j.wreck.empty) this.favorWreck = null;
    this.endJob(j);
    this.setMode('wander');
    this.thinkT = Math.min(this.thinkT, 0.2);
  }

  private completeGraft(j: Job) {
    const g = this.game;
    const w = j.wreck;
    const wslot = j.wreckSlot;
    const slot = j.mySlot!;
    let id: string | null = null;
    const skin = j.kind === 'ground' ? j.pickup!.skin : (w!.skinOf(wslot!) ?? { look: w!.donorLook });
    if (j.kind === 'ground') id = g.pickups.takePart(j.pickup!, this) ? j.pickup!.partId : null;
    else id = w!.takePart(wslot!, this);
    j.reserved = false;
    if (!id) return;
    const old = this.loadout[slot];
    const oldSkin = old ? this.rig.partSkin(slot) : null;
    this.cancelAct();
    this.loadout[slot] = id;
    this.rig.setPart(slot, id, skin);
    if (slot === 'extra') this.back.setPart(PARTS[id]?.back ? id : null);
    this.rig.telegraph[slot] = 0;
    this.grafted.add(slot);
    if (old) this.discarded.add(old);
    this.graftCount++;
    this.graftCd = NPC.graft.cooldown;
    this.recomputeCombat();
    // the swapped-out part goes back into the wreck's now-empty slot (never duplicated)
    // (ground graft: the old part is laid where the new one was)
    if (old && PARTS[old]?.droppable && (!w || !w.storePart(wslot!, old, oldSkin ?? undefined))) {
      const at = w ? w.pos : this.pos;
      g.pickups.addPart(old, new THREE.Vector3(at.x + 0.8, 0, at.z + 0.8), true, undefined, 1.2, oldSkin);
    }
    g.effects.ringPulse(this.pos, PARTS[id].visual.accent, 2.2, 0.5);
    _a.copy(this.pos).setY(1.4 * this.def.scale);
    g.effects.sparks(_a, 14, PARTS[id].visual.accent, 6);
    this.sfx('install', 0.1, 0.8);
  }

  private recomputeCombat() {
    const legsBefore = this.combat.legs;
    this.combat = deriveCombat(this.def, this.loadout);
    this.cooldowns = this.combat.attacks.map(() => 0.8);
    this.teleCone.geometry.dispose();
    this.teleCone.geometry = coneGeometry(this.combat.meleeArcDeg);
    if (this.combat.legs !== legsBefore) {
      this.loco.data = {};
      this.loco.airborne = 0;
    }
  }

  // ====================================================================== movement modes
  private pickWanderGoal(radius: number) {
    const a = Math.random() * Math.PI * 2;
    const r = radius * Math.sqrt(Math.random());
    this.wanderGoal.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
    this.goalT = 0;
  }

  private stepWander(dt: number, speedMul: number, radius: number) {
    if (this.wanderPause > 0) {
      this.wanderPause -= dt;
      return;
    }
    this.goalT += dt;
    const dx = this.wanderGoal.x - this.pos.x, dz = this.wanderGoal.z - this.pos.z;
    if (dx * dx + dz * dz < 0.64 || this.goalT > 10) {
      this.wanderPause = rand(NPC.wander.pauseMin, NPC.wander.pauseMax);
      this.pickWanderGoal(radius);
      return;
    }
    this.wantMove.set(dx, 0, dz);
    this.navTo(this.wanderGoal.x, this.wanderGoal.z);
    this.speedMul = speedMul;
    this.faceMove(dt);
  }

  private faceMove(dt: number) {
    if (this.wantMove.lengthSq() > 1e-6) this.facing = dampAngle(this.facing, yawOf(this.wantMove.x, this.wantMove.z), 5, dt);
  }

  private stepFlee(dt: number) {
    this.fleeT -= dt;
    const th = this.fleeFrom;
    if (th && th.alive) {
      _a.set(this.pos.x - th.pos.x, 0, this.pos.z - th.pos.z);
      if (_a.lengthSq() > 1e-4) this.fleeDir.copy(_a.normalize());
    }
    this.wantMove.copy(this.fleeDir);
    // don't run into the map edge (cornered robots slide along it toward open ground)
    const B = this.game.level.bounds;
    if (this.pos.x > B.maxX - 8) this.wantMove.x -= 1.5;
    if (this.pos.x < B.minX + 8) this.wantMove.x += 1.5;
    if (this.pos.z > B.maxZ - 8) this.wantMove.z -= 1.5;
    if (this.pos.z < B.minZ + 8) this.wantMove.z += 1.5;
    this.faceMove(dt);
    if (this.fleeT <= 0) {
      this.fleeCd = this.archetype === 'scavenger' ? NPC.scavenger.flee.cooldown : NPC.flee.cooldown;
      this.fleeFrom = null;
      this.setMode('wander');
      this.thinkT = 0;
    }
  }

  // ====================================================================== combat
  /**
   * Chase / position / attack the current target (Phase 1 chase logic aimed at any robot).
   * @param allowMove false while grafting (bolted down).
   * @param blocked arm that can't attack (being grafted).
   */
  private stepCombat(dt: number, allowMove: boolean, blocked: 'armL' | 'armR' | null) {
    const t = this.target;
    if (!t || !t.alive || !isHostile(this, t)) {
      this.cancelAct();
      this.target = null;
      if (this.mode === 'fight' || this.mode === 'hunt') {
        this.setMode('wander');
        this.thinkT = 0;
      }
      return;
    }
    const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const yawTo = yawOf(dx, dz);
    if (this.mode === 'fight') this.lastEngageT = this.clock;
    if (this.mode === 'hunt') {
      this.huntT += dt;
      if (dist <= this.engageDist()) this.setMode('fight');
      else if (!this.packRef && this.huntT > NPC.prey.huntTimeout) {
        this.giveUp.set(t.uid, this.clock + NPC.prey.giveUpCooldown);
        this.target = null;
        this.setMode('wander');
        return;
      }
    }
    switch (this.act) {
      case 'none': {
        this.facing = yawTo;
        const atks = this.combat.attacks;
        // pack: melee swings are staggered via strike slots; members without one wait on their flank
        const pack = this.packRef && this.packRef.coordinates(t) ? this.packRef : null;
        const mayMelee = !pack || pack.holdsStrike(this);
        for (let i = 0; i < atks.length; i++) {
          const a = atks[i];
          if (this.cooldowns[i] > 0 || a.slot === blocked) continue;
          if (a.kind === 'melee' && !mayMelee) continue;
          const reach = a.kind === 'melee' ? a.range * this.def.scale * 0.5 + t.radius + this.radius * 0.5 : a.range;
          if (dist <= reach && (a.kind === 'melee' || this.hasLineOfSight(t))) {
            this.startAttack(i);
            break;
          }
        }
        if (this.act !== 'none' || !allowMove) break;
        const pr = this.combat.preferredRange;
        if (pack && !mayMelee && !pr) {
          this.stepFlank(pack, t, dist);
          break;
        }
        const toward = _a.set(dx, 0, dz).multiplyScalar(1 / Math.max(dist, 1e-4));
        if (pr) {
          if (dist > pr[1] || !this.hasLineOfSight(t)) { this.wantMove.copy(toward); this.navTo(t.pos.x, t.pos.z); }
          else if (dist < pr[0]) this.wantMove.copy(toward).negate();
          else {
            this.strafeT -= dt;
            if (this.strafeT <= 0) { this.strafeDir *= -1; this.strafeT = 1.5 + Math.random() * 1.5; }
            this.wantMove.set(-toward.z * this.strafeDir, 0, toward.x * this.strafeDir);
            this.speedMul = this.combat.legs.kind === 'wheeled' ? 0.8 : 0.5;
            // Phase 8: royal guards reposition with a quick side-step (more often right after a hit)
            const D = this.def.dash;
            if (D) {
              this.dashCd -= dt;
              if (this.dashCd <= 0 && (this.hurtT > NPC.hurtMemory - 0.6 || Math.random() < dt * 0.5)) {
                this.dashCd = D.cooldown * (0.8 + Math.random() * 0.4);
                if (Math.random() < 0.5) this.strafeDir *= -1;
                this.bossImpulse(-toward.z * this.strafeDir * D.speed, toward.x * this.strafeDir * D.speed);
                if (this.pdist < 30) {
                  _dmg.copy(this.pos).setY(0.4);
                  this.game.effects.smoke(_dmg, 3, 0.15, 0xd8e0ea, 0.5, 0.3);
                  this.game.effects.glint(_dmg.setY(1.2 * this.def.scale), 0x80d8ff, 0.25, 0.1);
                }
                this.sfx('boost', 0.1, 0.5);
              }
            }
          }
        } else {
          const stop = this.meleeRange() * 0.6 + t.radius;
          if (dist > stop) { this.wantMove.copy(toward); this.navTo(t.pos.x, t.pos.z); }
        }
        break;
      }
      case 'windup': {
        const a = this.current!;
        const frac = clamp(this.actT / a.windup, 0, 1);
        // Melee locks its direction at 60% of the windup so the victim can dodge sideways.
        if (a.kind !== 'melee' || frac < 0.6) this.facing = yawTo;
        // Lunge: short forward step at the end of the windup (stepping straight back is no free dodge).
        if (allowMove && a.kind === 'melee' && a.lunge && frac > 0.6 && dist > this.radius + t.radius + 0.3) {
          this.wantMove.set(Math.sin(this.facing), 0, Math.cos(this.facing));
          this.speedMul = a.lunge / this.combat.speed;
        }
        this.rig.telegraph[a.slot] = frac;
        this.updateTelegraph(a, frac, t);
        if (this.actT >= a.windup) this.execute(a);
        break;
      }
      case 'beam':
        this.updateBeam(dt, t);
        break;
      case 'recover': {
        const a = this.current;
        if (a && this.burstLeft > 0) {
          this.burstT -= dt;
          if (this.burstT <= 0) this.fire(a, t);
        }
        if (this.actT > 0.45 && this.burstLeft <= 0) {
          this.act = 'none';
          this.current = null;
        }
        break;
      }
    }
  }

  /** Pack member without a strike slot: circle to its flank point on the ring, then ask for a slot. */
  private stepFlank(pack: Pack, t: Combatant, dist: number) {
    const cur = yawOf(this.pos.x - t.pos.x, this.pos.z - t.pos.z);
    const want = pack.attackYaw(this);
    const off = angleDiff(cur, want);
    const yaw = cur + clamp(off, -0.9, 0.9);
    const r = NPC.pack.attack.standoff + t.radius;
    const px = t.pos.x + Math.sin(yaw) * r, pz = t.pos.z + Math.cos(yaw) * r;
    const mx = px - this.pos.x, mz = pz - this.pos.z;
    if (mx * mx + mz * mz > 0.25) {
      this.wantMove.set(mx, 0, mz);
      this.speedMul = 0.95;
    }
    if (Math.abs(off) < 0.6 && Math.abs(dist - r) < 1.8) {
      for (let i = 0; i < this.combat.attacks.length; i++) {
        if (this.combat.attacks[i].kind === 'melee' && this.cooldowns[i] <= 0) {
          pack.requestStrike(this);
          break;
        }
      }
    }
  }

  private cancelAct() {
    if (this.current) this.rig.telegraph[this.current.slot] = 0;
    this.act = 'none';
    this.current = null;
    this.burstLeft = 0;
    this.teleCone.visible = false;
    this.teleLine.visible = false;
    this.beam.visible = false;
  }

  private meleeRange() {
    const m = this.combat.attacks.find((a) => a.kind === 'melee');
    return (m?.range ?? 1.5) * this.def.scale * 0.5 + this.radius;
  }

  private hasLineOfSight(t: Combatant) {
    if (t !== this.losTarget || this.losT <= 0) {
      this.losTarget = t;
      this.losT = 0.15;
      const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      this.los = d < 0.01 || raycastBoxes(this.pos.x, 1.6, this.pos.z, dx / d, dz / d, d, this.game.obstacles).box === null;
    }
    return this.los;
  }

  private startAttack(i: number) {
    const a = this.combat.attacks[i];
    this.current = a;
    this.cooldowns[i] = a.cooldown;
    this.act = 'windup';
    this.actT = 0;
    this.loco.vel.multiplyScalar(0.2);
  }

  /** Battery for one attack, from the weapon part actually in that arm. */
  private spendAttack(a: EnemyAttack) {
    const w = PARTS[this.loadout[a.slot] ?? 'stub']?.weapon;
    if (!w) return;
    const e = w.kind === 'laser' ? (w.energyPerSec ?? 0) * (a.beamDuration ?? 1.2) : w.energy * (a.burst ?? 1);
    this.battery -= e * NPC.attackEnergyMul;
  }

  private updateTelegraph(a: EnemyAttack, frac: number, t: Combatant) {
    if (a.kind === 'melee') {
      const r = this.meleeReachWorld(a);
      this.teleCone.visible = true;
      this.teleCone.position.set(this.pos.x, 0.05, this.pos.z);
      // The sector is centred on local +Y, which maps to -Z after the -90deg X tilt;
      // rotating by facing + PI points it along this.facing (forward = +Z at facing 0).
      this.teleCone.rotation.set(-Math.PI / 2, 0, this.facing + Math.PI);
      this.teleCone.scale.setScalar(r * (0.3 + 0.7 * frac));
      (this.teleCone.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.35 * frac;
    } else {
      const from = this.rig.muzzleWorld(a.slot, _b);
      const to = _d.set(t.pos.x, from.y, t.pos.z);
      const full = from.distanceTo(to);
      const len = Math.min(full, a.range);
      this.teleLine.visible = true;
      this.teleLine.position.copy(from).lerp(to, len / 2 / Math.max(0.01, full));
      this.teleLine.lookAt(to);
      const thick = a.kind === 'laser' ? 2 : 1;
      this.teleLine.scale.set(thick + frac * 1.5, thick + frac * 1.5, Math.max(0.01, len));
      const mat = this.teleLine.material as THREE.MeshBasicMaterial;
      mat.color.setHex(a.kind === 'laser' ? 0xff3a6a : a.kind === 'blaster' ? 0xff6a30 : 0xff3020);
      mat.opacity = 0.25 + 0.6 * frac;
    }
  }

  private meleeReachWorld(a: EnemyAttack) {
    return a.range * this.def.scale * 0.5 + this.radius + 0.4;
  }

  private execute(a: EnemyAttack) {
    const g = this.game;
    this.act = 'recover';
    this.actT = 0;
    this.sinceStrike[a.slot] = 0;
    this.rig.telegraph[a.slot] = 0;
    this.spendAttack(a);
    if (a.kind === 'melee') {
      this.packRef?.releaseStrike(this);
      const reach = this.meleeReachWorld(a);
      if (this.def.scale > 1.2) {
        const tip = this.rig.muzzleWorld(a.slot, _b);
        tip.y = Math.max(0.2, tip.y);
        g.effects.ringPulse(tip, 0xffa040, reach, 0.3);
        tip.y = 0.2;
        g.effects.debris(tip, 6, 0x55504a, 5);
        this.shake(0.2);
        // Phase 10A: a hammer lands as a massive metal impact
        this.sfx(PARTS[this.loadout[a.slot] ?? 'stub']?.weapon?.style === 'slam' ? 'hammerHit' : 'heavyHit', 0.05, 0.7);
      }
      // Phase 6 (Agent C): hammer slams kick up dust + chips where the head lands
      if (this.pdist < 30 && PARTS[this.loadout[a.slot] ?? 'stub']?.weapon?.style === 'slam') {
        const hit = this.rig.muzzleWorld(a.slot, _b);
        hit.y = 0.25;
        g.effects.impactDust(hit, true);
      }
      // hits every hostile robot inside the arc (Phase 6.1: hammers crush through armour too)
      const wpn = PARTS[this.loadout[a.slot] ?? 'stub']?.weapon;
      const slamW = wpn?.style === 'slam';
      const halfArc = THREE.MathUtils.degToRad(a.arcDeg) / 2;
      for (const r of g.robots()) {
        if (r === this || !isHostile(this, r) || r.airborne >= 2) continue;
        const dx = r.pos.x - this.pos.x, dz = r.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > reach + r.radius) continue;
        const ang = Math.abs(angleDiff(this.facing, yawOf(dx, dz)));
        if (ang > halfArc && d >= this.radius + r.radius + 0.2) continue;
        if (d > 1e-4) _c.set(dx / d, 0, dz / d);
        else _c.set(Math.sin(this.facing), 0, Math.cos(this.facing));
        r.takeDamage(a.damage, _c, a.knockback ?? 3, this, { kind: slamW ? 'slam' : 'melee', pierce: wpn?.pierce });
      }
    } else if (a.kind === 'laser') {
      this.act = 'beam';
      this.beamTick = 0;
    } else {
      this.burstLeft = a.burst ?? 1;
      this.fire(a, this.target);
    }
  }

  /** Sustained laser: slowly tracks the target (sidestep to escape), hits the first hostile in 0.2 s ticks. */
  private updateBeam(dt: number, t: Combatant) {
    const a = this.current!;
    const g = this.game;
    const yawTo = yawOf(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    const maxTurn = 1.1 * dt;
    this.facing += clamp(angleDiff(this.facing, yawTo), -maxTurn, maxTurn);
    this.rig.telegraph[a.slot] = 1;

    this.rig.setArmAngle(a.slot, REST_ANGLE.beam);
    const from = this.rig.muzzleWorld(a.slot, _b);
    const dir = _c.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    let len = raycastBoxes(from.x, from.y, from.z, dir.x, dir.z, a.range, g.obstacles).dist;
    let hit: Combatant | null = null;
    for (const r of g.robots()) {
      if (r === this || !isHostile(this, r) || r.airborne >= 2) continue;
      const rx = r.pos.x - from.x, rz = r.pos.z - from.z;
      const along = rx * dir.x + rz * dir.z;
      if (along <= 0 || along >= len) continue;
      if (Math.abs(rx * dir.z - rz * dir.x) < r.radius + 0.1) { hit = r; len = along; }
    }
    this.beamTick -= dt;
    if (hit && this.beamTick <= 0) {
      this.beamTick = 0.2;
      hit.takeDamage(a.damage * 0.2, dir, 0.5, this);
      _d.copy(from).addScaledVector(dir, len);
      g.effects.sparks(_d, 4, 0xff6090, 4);
    }
    this.beam.visible = true;
    this.beam.position.copy(from).addScaledVector(dir, len / 2);
    this.beam.lookAt(_d.copy(from).addScaledVector(dir, len));
    const w = 0.8 + Math.sin(this.actT * 40) * 0.2;
    this.beam.scale.set(w, w, Math.max(0.01, len));
    this.sfx('laser', 0.07, 0.6);

    if (this.actT >= (a.beamDuration ?? 1.2)) {
      this.act = 'recover';
      this.actT = 0;
      this.sinceStrike[a.slot] = 0;
      this.beam.visible = false;
    }
  }

  private fire(a: EnemyAttack, t: Combatant | null) {
    const g = this.game;
    this.burstLeft--;
    this.burstT = a.burstInterval ?? 0.15;
    this.sinceStrike[a.slot] = 0;
    const from = this.rig.muzzleWorld(a.slot, _b);
    const dir = _c;
    if (t) {
      // Phase 6.1: some industrial / upper shooters lead moving targets (partial, never perfect)
      const lead = this.def.leadAim ?? 0;
      let tx = t.pos.x, tz = t.pos.z;
      if (lead > 0) {
        const dd = Math.hypot(tx - from.x, tz - from.z);
        const tt = dd / (a.projectileSpeed ?? 16);
        tx += t.vel.x * tt * lead;
        tz += t.vel.z * tt * lead;
      }
      dir.set(tx - from.x, 0, tz - from.z);
    }
    if (!t || dir.lengthSq() < 1e-6) dir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    dir.normalize();
    // slight spread on bursts
    if ((a.burst ?? 1) > 1) dir.applyAxisAngle(UP, (Math.random() - 0.5) * 0.12);
    from.y = Math.min(from.y, 1.6);
    // Phase 6 (Agent C): conventional autocannon shell / rivet, same look as the player's weapons
    const cannon = a.kind === 'blaster';
    if (cannon) {
      g.projectiles.spawn('enemy', from, dir, a.projectileSpeed ?? 11, a.damage, a.range * 1.3, 4,
        { blastRadius: a.blastRadius ?? 2.2, look: 'shell', size: 0.22, source: this });
    } else {
      g.projectiles.spawn('enemy', from, dir, a.projectileSpeed ?? 16, a.damage, a.range * 1.4, 2, { look: 'rivet', source: this });
    }
    g.effects.muzzleFlash(from, dir, cannon ? 1.5 : 0.9, 0xffa850);
    g.effects.smoke(from, cannon ? 2 : 1, cannon ? 0.18 : 0.1, 0x6a6560, 0.7, 0.45);
    // barrel recoil (same clock as tools.ts kickTool; inlined to keep this hunk import-free)
    const tool = this.rig.model(a.slot)?.tool;
    if (tool) tool.object.userData.kickAt = performance.now();
    this.sfx(cannon ? 'cannonShot' : 'rivetShot', 0.05, cannon ? 0.6 : 0.5);
  }

  // ====================================================================== movement + visuals
  private move(dt: number) {
    const g = this.game;
    const legs = this.combat.legs;
    if (this.wantMove.lengthSq() > 0) {
      this.wantMove.normalize();
      this.applyNav(dt);
    }
    this.lastPos.copy(this.pos);
    if (this.stunT > 0) this.wantMove.set(0, 0, 0);
    // Phase 6.1 NPC overdrive: short bursts while fighting / fleeing (same drain rules as the player)
    const OD = BALANCE.overdrive;
    if (this.useAbility || this.odT > 0) {
      if (this.battery01() > OD.minBattery01) {
        this.locoIn.overdrive = true;
        this.battery -= (OD.drainFlat * 0.5 + this.combat.upkeep * OD.upkeepMul) * dt * NPC.locoDrainMul;
      } else { this.locoIn.overdrive = false; this.odT = 0; }
    } else this.locoIn.overdrive = false;
    this.locoIn.mass = this.mass();
    this.locoIn.speedMul = (this.combat.speed / legs.maxSpeed) * this.speedMul;
    this.locoIn.aimYaw = this.facing;
    // Phase 8: a scripted boss step (intro) places itself: no locomotion, no collisions
    const scripted = !!this.brain?.scripted;
    if (scripted) { this.knock.set(0, 0, 0); this.loco.vel.set(0, 0, 0); this.wantMove.set(0, 0, 0); }
    const loco = scripted ? SCRIPTED_LOCO : stepLocomotion(legs, this.loco, this.pos, this.locoIn, this.locoEnv, dt);
    if (this.knock.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.exp(-8 * dt));
      resolveCircle(this.pos, this.radius, g.obstacles, groundBlocks(legs));
    }
    // simple unstick: if pushing into a wall, slide sideways for a moment
    const expected = this.combat.speed * this.speedMul * dt;
    if (this.wantMove.lengthSq() > 0 && this.pos.distanceTo(this.lastPos) < expected * 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 0.4) {
        this.knock.set(-this.wantMove.z * this.strafeDir, 0, this.wantMove.x * this.strafeDir).multiplyScalar(3);
        this.stuckT = 0;
        this.strafeDir *= -1;
      }
    } else this.stuckT = 0;

    this.rig.root.position.copy(this.pos);
    // Phase 8: a boss standing on a raised surface (balcony) is lifted as a whole, legs planted
    if (this.brain?.standLift) this.rig.root.position.y += this.brain.standLift;
    const moveYaw = scripted || (loco.speed < 0.3 && !loco.instantHeading) ? this.facing : loco.heading;
    const bossLift = this.brain?.liftNow ?? 0;
    // (scripted bosses never ride obstacles: the brain owns the height)
    this.ride = scripted ? 0 : damp(this.ride, terrainRideHeight(legs, this.pos, this.radius, g.obstacles), 12, dt);
    this.rig.action = this.updateRigAction();
    this.rig.setDamage(Math.max(0, this.hp) / this.def.hp, this.lastHitDir);
    this.rig.overdrive = damp(this.rig.overdrive, this.locoIn.overdrive ? 1 : 0, 10, dt);
    this.back.working = this.mode === 'graft' && !!this.job?.arrived;
    this.back.update(dt, this.locoIn.overdrive);
    this.npcHarpoon();
    this.rig.update(dt, {
      speed: loco.speed, speed01: clamp(loco.speed01, 0, 1.5), moveYaw, aimYaw: this.facing,
      airborne: (legs.kind === 'thruster' ? this.loco.airborne + this.ride : Math.max(this.loco.airborne, this.ride)) + bossLift, ability: this.locoIn.overdrive, instantLegs: loco.instantHeading || scripted,
    });
  }

  /** Phase 6: interaction pose for the rig (graft progress, salvage kneel, dormant slump). */
  private updateRigAction(): RigAction {
    const a = this.rigAction;
    const j = this.job;
    a.newPartId = null;
    a.slot = undefined;
    a.lookYaw = null;
    if ((this.mode === 'graft' || this.mode === 'salvage') && j?.arrived && j.kind !== 'plate') {
      const tp = j.wreck ? j.wreck.pos : j.pickup ? j.pickup.group.position : null;
      if (tp) a.lookYaw = yawOf(tp.x - this.pos.x, tp.z - this.pos.z);
      a.progress = clamp(j.t / Math.max(0.01, j.channel), 0, 1);
      if (this.mode === 'graft' && j.mySlot && j.partId) {
        a.kind = j.mySlot === 'legs' ? 'graftLegs' : j.mySlot === 'extra' ? 'graftExtra' : 'graftArm';
        a.slot = j.mySlot;
        a.newPartId = j.partId;
        a.newPartLook = j.pickup ? j.pickup.skin?.look ?? null : j.wreck && j.wreckSlot ? j.wreck.skinOf(j.wreckSlot)?.look ?? j.wreck.donorLook : null;
      } else a.kind = 'salvage';
      return a;
    }
    if (this.mode === 'dormant') {
      a.kind = 'dormant';
      a.progress = 1;
      return a;
    }
    return NO_ACTION;
  }

  /** Movement code: the current intent heads to (x, z). */
  private navTo(x: number, z: number) {
    this.navHint.set(x, 0, z);
    this.navHintSet = true;
  }

  /**
   * Phase 5: if the straight line to the movement goal is blocked by terrain this chassis can't
   * cross, follow a grid path around it (game/nav.ts). Paths are reused until the goal moves,
   * they get old, or the robot gets stuck; planning is rate-limited per NPC and per step.
   */
  private applyNav(dt: number) {
    const nav = this.game.nav;
    this.navAge += dt;
    this.navCd -= dt;
    if (this.loco.airborne > 0) return;
    const legs = this.combat.legs;
    const kind = legs.passes.includes('low') ? 'track' : 'walk';
    const goal = this.navHintSet ? this.navHint : _b.set(this.pos.x + this.wantMove.x * 6, 0, this.pos.z + this.wantMove.z * 6);
    const d = Math.hypot(goal.x - this.pos.x, goal.z - this.pos.z);
    if (d < 2.5 || nav.clearLine(kind, this.pos.x, this.pos.z, goal.x, goal.z)) {
      this.navPath = null;
      return;
    }
    const moved = Math.hypot(goal.x - this.navGoal.x, goal.z - this.navGoal.z) > 2.5;
    const needPlan = !this.navPath || moved || this.navAge > 4 || this.navStuck > 1;
    if (needPlan && this.navCd <= 0 && nav.canPlan) {
      this.navPath = nav.findPath(kind, this.pos, goal);
      this.navIdx = 0;
      this.navGoal.copy(goal);
      this.navAge = 0;
      this.navStuck = 0;
      this.navCd = this.navPath ? 0.6 : 1.5;
    }
    const path = this.navPath;
    if (!path) return;
    while (this.navIdx < path.length - 1 && Math.hypot(path[this.navIdx].x - this.pos.x, path[this.navIdx].z - this.pos.z) < 0.9) this.navIdx++;
    const wp = path[this.navIdx];
    const wx = wp.x - this.pos.x, wz = wp.z - this.pos.z;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-3) this.wantMove.set(wx / wl, 0, wz / wl);
    // stuck while following -> replan soon
    if (this.pos.distanceTo(this.lastPos) < this.combat.speed * this.speedMul * dt * 0.25) this.navStuck += dt;
    else this.navStuck = Math.max(0, this.navStuck - dt);
  }

  private updateVisuals(dt: number) {
    const engaged = this.engaged();
    for (const slot of ARM_SLOTS) {
      const style = PARTS[this.loadout[slot] ?? 'stub']?.weapon?.style ?? 'jab';
      const winding = (this.act === 'windup' || this.act === 'beam') && this.current?.slot === slot;
      if (!winding) this.rig.telegraph[slot] = Math.max(0, this.rig.telegraph[slot] - dt * 5);
      let angle: number;
      if (style === 'guard') angle = this.guarding && engaged && this.combat.guardSlot === slot ? GUARD_RAISED_ANGLE : REST_ANGLE.guard;
      else if (style === 'beam') angle = REST_ANGLE.beam;
      else {
        const frac = winding && this.act === 'windup' ? clamp(this.actT / this.current!.windup, 0, 1) : null;
        angle = frac !== null || this.sinceStrike[slot] < 2 ? armAngle(style, frac, this.sinceStrike[slot]) : REST_ANGLE[style];
      }
      this.rig.setArmAngle(slot, angle, this.sinceStrike[slot]);
    }
    if (this.act !== 'windup') { this.teleCone.visible = false; this.teleLine.visible = false; }
    if (this.act !== 'beam') this.beam.visible = false;
  }

  /** Camera shake scaled by distance to the player (far NPC fights don't shake the camera). */
  private shake(amount: number) {
    const k = falloff(this.pdist, NPC.shake.fullDist, NPC.shake.noneDist);
    if (k > 0) this.game.camera.addShake(amount * k);
  }

  private sfx(name: SfxName, minGap: number, volume: number) {
    // Phase 10A: positional (falloff from the listener + pan; own repeat throttle, voice-limited)
    this.game.audio.playAt(name, this.pos, minGap, volume, 1, NPC.audio.fullDist, NPC.audio.noneDist);
  }

  dispose() {
    this.abortJob();
    this.brain?.dispose();
    this.rig.dispose();
    this.disposeExtras();
  }

  /** Phase 6.1: harpoon-carrying NPCs reel in their fight target now and then. */
  private npcHarpoon() {
    if (this.back.kind !== 'harpoon' || this.harpoonT > 0 || this.stunT > 0) return;
    const t = this.target;
    if (!t || !t.alive || !this.engaged() || this.act !== 'none') return;
    const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
    const h = this.back.stats!.harpoon!;
    if (d < 5 || d > h.range * 0.9 || !this.los) return;
    this.harpoonT = h.cooldown + rand(1, 4);
    if (this.back.fireHarpoon(t.pos)) this.sfx('harpoon', 0.1, 0.8);
  }

  /** Phase 6.1: starts a short NPC overdrive burst (fight / flight). */
  private tryOverdrive(chance: number) {
    if (this.odCd > 0 || this.battery01() < 0.45) return;
    if (Math.random() > chance) return;
    this.odT = 1.6 + Math.random();
    this.odCd = 7 + Math.random() * 5;
  }

  private disposeExtras() {
    this.back.dispose();
    for (const o of [this.teleCone, this.teleLine, this.beam]) {
      o.removeFromParent();
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    }
  }
}
