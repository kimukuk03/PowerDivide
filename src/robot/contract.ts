import * as THREE from 'three';
import type { AttackStyle, PartDef, SlotId } from '../config/parts';
import type { RobotRig } from './rig';

/**
 * Phase 6 robot contract (main agent). Shared types between the rig (main), animation (Agent A),
 * body / armour / damage (Agent B), weapon tools (Agent C) and debug / review (Agent D).
 * Changing anything here = report to the main agent first.
 *
 * ── Coordinates ──────────────────────────────────────────────────────────────────────────────
 * 1 unit = 1 m, +Y up, +Z robot forward, +X = robot's LEFT. glTF compatible.
 *
 * ── Hierarchy (rig.ts) ───────────────────────────────────────────────────────────────────────
 * root (world position, never rotated; uniform role scale)
 *  └ body (lift while airborne / wreck fall)
 *     ├ legs (yaw = legs heading)  > mount > LEGS MODEL (legModels.ts; biped exposes hip/knee/ankle)
 *     └ upper (yaw = aim, y = hipHeight + bob)                 origin = waist
 *        └ spine (lean / twist / crouch, animated by A)
 *           ├ BODY MODEL torso (B)  : inner frame + armour plates
 *           ├ neck (y = SOCKET_LAYOUT.head) > head (yaw/pitch by A) > BODY MODEL head (B)
 *           ├ socket armL/armR/back : socket(position) > pivot(SHOULDER, animated) > mount(alignment) > ARM PART
 *           └ manipulator (B builds, A animates; folded on the back, unfolds while grafting)
 *
 * ARM PART (partModels.ts composes frame + tool):
 *   model root (= shoulder joint) > upper arm frame/armour ... > elbow (rot.x bends) > forearm ...
 *     > wrist (rot.x pitch, rot.y twist) > TOOL (C): fist / hammer / gun / cannon / laser / shield ...
 *   At zero joint angles the whole arm hangs straight down (-Y), front = +Z (unchanged from Phase 1).
 *   Pivot rotation.x = shoulder pitch (negative = arm swings FORWARD/UP), rotation.z = outward splay.
 *   elbow.rotation.x NEGATIVE = forearm folds forward (natural bend). wrist.rotation.x likewise.
 *
 * ── Body regions (future part destruction) ───────────────────────────────────────────────────
 * head / torso / armL / armR / legs (legL / legR for bipeds) are separate subtrees that can be
 * detached later as world objects. Armour plate ids are separate from region ids.
 */

// ------------------------------------------------------------------ look (B builds, data in config/looks.ts)
export type HeadKind = 'worker' | 'raider' | 'scavenger' | 'warden' | 'sentinel' | 'lantern' | 'heavy'
  // Phase 7 (art agent builds; config/looks.ts assigns): slum resident hood, mechanic welding mask,
  // thug / gang brute, upper-city citizen ornate crest
  | 'hood' | 'welder' | 'brute' | 'crest';

/**
 * Phase 7: social role costume on top of the tier look (accessories only: no stats, no armour tags,
 * no collision). Built by the body model (art agent).
 *  resident  slum civilian: scrap scarf / patched cloth, small scrap backpack
 *  mechanic  tool belt, welding goggles / mask, apron plate
 *  thug      spikes, red war paint, chain
 *  vigilante armband, shoulder lamp, painted white stripe
 *  laborer   industrial hi-vis stripes, hard-hat ridge
 *  citizen   upper-city civilian: decorative cloak / robe, gold trim (non-combat)
 */
export type Outfit = 'resident' | 'mechanic' | 'thug' | 'vigilante' | 'laborer' | 'citizen';

/**
 * Phase 7: idle body language (set by NPC logic on RobotRig.stance; animated by anim/stance.ts,
 * blended out while the robot attacks / grafts). Never changes gameplay or hitboxes.
 *  neutral   no override         relaxed   loose shoulders, slow look-around
 *  aggressive forward lean, fists up (thugs before / between fights)
 *  threaten  aggressive + arm raised at someone (warning before an attack)
 *  cower     crouched, arms over the head (civilians during a fight)
 *  work      bent over the ground / a bench, hands moving (gathering, sorting parts)
 *  weld      one arm forward holding still with small jitters (welding sparks come from the NPC logic)
 *  carry     both arms forward holding a load in front of the chest
 *  fitPlate  one arm holds a plate against the own chest / shoulder, other arm taps it (fitting armour)
 *  chat      facing someone, alternating small arm gestures
 */
export type Stance = 'neutral' | 'relaxed' | 'aggressive' | 'threaten' | 'cower' | 'work' | 'weld' | 'carry' | 'fitPlate' | 'chat';
export type TorsoKind = 'light' | 'std' | 'heavy';
/** Phase 6.1: lower = slum scrap, mid = industrial (work machines), upper = clean military / elite. */
export type Tier = 'lower' | 'mid' | 'upper';

/** Visual identity of a robot (no stats). */
export interface RobotLook {
  head: HeadKind;
  torso: TorsoKind;
  tier: Tier;
  bodyColor: number;
  eyeColor: number;
  /** Role paint stripe (raider red, scavenger yellow, ...). */
  paint?: number;
  /** Phase 7: social role costume (accessories). */
  outfit?: Outfit;
  /** Phase 8: special body build (boss / royal guard). Absent = the normal modular body. */
  body?: BodyKind;
}

/**
 * Phase 6.1 colour inheritance: a part instance remembers who it came from. The rig builds an arm /
 * legs / back / core part with `skin.look` (the donor's colours and tier), and armour plates welded
 * on from a wreck are repainted with the wreck's look. The player's own frame keeps its colour.
 * `gone` = armour plate ids (tag.id) missing on that part instance (e.g. stripped in the donor's last fight).
 */
export interface PartSkin {
  look: RobotLook;
  gone?: string[];
  /**
   * Phase 7: plates the part instance really carries, by tag id: real HP fraction, the donor look of a
   * plate that was welded on from another robot and its transplanted shape. A part handed to another
   * robot keeps exactly these plates (no reset, no duplication). Missing id = the part's own plate at
   * full HP (or listed in `gone`).
   */
  plates?: Record<string, PlateCarry>;
}

/** Phase 7: one plate carried over with a part (see PartSkin.plates). */
export interface PlateCarry {
  hp01: number;
  donor: RobotLook | null;
  shape: THREE.Object3D | null;
}

/** Stable key of a look (material / thumbnail caches). */
export function lookKey(l: RobotLook): string {
  return `${l.tier}:${l.head}:${l.torso}:${l.bodyColor.toString(16)}:${l.eyeColor.toString(16)}:${(l.paint ?? -1).toString(16)}:${l.outfit ?? ''}:${l.body ?? ''}`;
}

export const DEFAULT_LOOK: RobotLook = { head: 'worker', torso: 'std', tier: 'lower', bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 };

// ------------------------------------------------------------------ armour tagging (B owns the damage system)
export type BodyRegion = 'head' | 'torso' | 'back' | 'armL' | 'armR' | 'legs' | 'legL' | 'legR';

/**
 * Armour zones. The damage system strips zones by stage (config/damage.ts):
 * stage 1 shoulder / chestOuter, stage 2 upperArm / forearm / thigh / shin / chassisOuter,
 * stage 3 chest / back / pelvis / headOuter / chassis, stage 4 the rest (only the frame remains).
 */
export type ArmorZone =
  | 'shoulder' | 'chestOuter' | 'chest' | 'back' | 'pelvis' | 'headOuter' | 'head'
  | 'upperArm' | 'forearm' | 'thigh' | 'shin' | 'foot' | 'chassisOuter' | 'chassis';

export interface ArmorTag {
  /** Unique within its part model, e.g. 'chest.L', 'forearm.outer'. */
  id: string;
  /** Region it belongs to (for future part destruction). Arms use 'arm' and are resolved to armL/armR by the rig. */
  region: BodyRegion | 'arm';
  zone: ArmorZone;
  /** Within a zone, lower order falls first (0 default). */
  order?: number;
}

/**
 * Marks an object as one detachable armour plate. Everything under it detaches as one piece.
 * The inner frame must NOT be tagged (it always stays). Do not nest armour tags.
 */
export function tagArmor<T extends THREE.Object3D>(obj: T, tag: ArmorTag): T {
  obj.userData.armor = tag;
  return obj;
}

export function armorTagOf(obj: THREE.Object3D): ArmorTag | undefined {
  return obj.userData.armor as ArmorTag | undefined;
}

/** Optional: marks inner-frame meshes (debug "frame only" views); purely informational. */
export function tagFrame<T extends THREE.Object3D>(obj: T): T {
  obj.userData.frame = true;
  return obj;
}

// ------------------------------------------------------------------ arms
/** Joint nodes every arm part model exposes (built by B's arm frame). */
export interface ArmJoints {
  elbow: THREE.Object3D;
  wrist: THREE.Object3D;
  /** Shoulder -> elbow (m, along -Y). */
  upperLen: number;
  /** Elbow -> wrist (m, along -Y). */
  foreLen: number;
}

/** Full arm pose (radians). Produced by A's solver from the weapon drive angle. */
export interface ArmPose {
  /** pivot.rotation.x (negative = forward / up). */
  shoulderPitch: number;
  /** pivot.rotation.y (positive = swing toward robot's left). */
  shoulderYaw: number;
  /** Added to the socket's outward splay on pivot.rotation.z (positive = toward robot's left). */
  shoulderRoll: number;
  /** elbow.rotation.x (negative = fold forward). */
  elbow: number;
  /** wrist.rotation.x */
  wrist: number;
  /** wrist.rotation.y */
  wristTwist: number;
}

export const newArmPose = (): ArmPose => ({ shoulderPitch: 0, shoulderYaw: 0, shoulderRoll: 0, elbow: 0, wrist: 0, wristTwist: 0 });

/**
 * What drives an arm this frame. `angle` is the legacy single swing angle the weapon behaviours /
 * NPC code already produce (armAngle(), REST_ANGLE, GUARD_RAISED_ANGLE). The solver turns it into a
 * multi-joint pose, so all gameplay code keeps working unchanged.
 */
export interface ArmDrive {
  style: AttackStyle;
  angle: number;
  /** -1 = robot's right arm, +1 = left arm. */
  side: 1 | -1;
  /** Dead / limp (wrecks): ignore style, hang loosely. */
  limp: boolean;
  /** Seconds since this drive last changed noticeably (A may use it for idle sway). */
  time: number;
}

// ------------------------------------------------------------------ interaction state (main sets, A animates)
export type RigActionKind =
  | 'none'
  /** Looking at / taking scrap from a wreck (short). */
  | 'salvage'
  /** Installing an arm part into `slot` (armL/armR). The other arm stays free for combat. */
  | 'graftArm'
  /** Installing legs. Both arms stay free. */
  | 'graftLegs'
  /** Installing the back (extra) part. */
  | 'graftExtra'
  /** Pulling a part off a wreck to the ground. */
  | 'detach'
  /** Grabbing a held item (scrap plate) with `slot`. */
  | 'grab'
  /** Steel repair (short weld). */
  | 'repair'
  /** NPC power-save slump. */
  | 'dormant';

export interface RigAction {
  kind: RigActionKind;
  slot?: SlotId;
  /** 0..1 progress (install progress matches the real install timer). */
  progress: number;
  /** World yaw to look at (wreck / pickup), or null. */
  lookYaw?: number | null;
  /** graftArm / graftLegs / graftExtra: the part being installed (rig shows it assembling). */
  newPartId?: string | null;
  /** Phase 6.1: donor look of the part being grafted (graft preview colours). */
  newPartLook?: RobotLook | null;
}

export const NO_ACTION: RigAction = { kind: 'none', progress: 0 };

// ------------------------------------------------------------------ effects sink (main wires it to game.effects/audio)
export type RigSfx = 'armorBreak' | 'weld' | 'spark';

/** World-space effect requests from the rig (armour loss, sparks, welding). */
export interface RigFxSink {
  /** 0 = far / off-screen (skip most effects), 1 = near the player (full effects). */
  readonly detail: number;
  sparks(pos: THREE.Vector3, count: number, color?: number, speed?: number): void;
  debris(pos: THREE.Vector3, count: number, color: number, speed?: number): void;
  flash(pos: THREE.Vector3, color?: number, size?: number, life?: number): void;
  smoke?(pos: THREE.Vector3, count: number): void;
  sound(name: RigSfx, volume?: number): void;
}

// ------------------------------------------------------------------ weapon tools (C)
export interface ToolCtx {
  def: PartDef;
  side: 1 | -1;
  look: RobotLook;
}

/** Per-frame tool update (shield plate orientation, held plate, spinning barrels ...). */
export interface ToolUpdate {
  dt: number;
  /** Guard raise 0..1 derived from the drive angle (REST_ANGLE.guard -> GUARD_RAISED_ANGLE). */
  raise: number;
  /** Robot's `upper` node: orient things in robot space with orientInSpace(). */
  upper: THREE.Object3D;
  side: 1 | -1;
  /** Seconds since the weapon last fired / struck (recoil, smoke). */
  sinceStrike: number;
}

/** A weapon head mounted on an arm's wrist (or a held item mounted at the hand). */
export interface ToolModel {
  object: THREE.Group;
  muzzle?: THREE.Object3D;
  tip: THREE.Object3D;
  glow: THREE.MeshStandardMaterial[];
  fx?: Record<string, THREE.Object3D>;
  update?(u: ToolUpdate): void;
  /**
   * Phase 6.1: barrel materials the rig heats up (emissive dull red -> orange-white with heat).
   * Heavy weapons (machine gun, autocannon) and the shoulder autogun provide them.
   */
  heatMats?: THREE.MeshStandardMaterial[];
}

/** How a weapon wants its arm frame built (C decides per weapon, B's frame builder obeys). */
export interface ArmFrameSpec {
  upperLen: number;
  foreLen: number;
  /** full = armoured forearm, light = slim armour, none = bare frame (the tool covers it), stump = bare socket. */
  forearm: 'full' | 'light' | 'none' | 'stump';
  /** Bulkier upper arm (hammer, cannon). */
  heavy?: boolean;
}

// ------------------------------------------------------------------ Phase 6.1 back attachments / overdrive / heat
/**
 * What gameplay tells a back attachment model each frame (rig.backDrive, written by player / NPC code).
 * Model fx node names (backParts.ts, keep them for a GLB swap):
 *  - autogun: fx.turret (yaws about Y), fx.barrel (pitch/recoil), muzzle
 *  - shieldArm: fx.swing (yaws about Y around the back socket), fx.boom (unfolds about X), fx.plate (blocking face)
 *  - maint: fx.armL / fx.armR (service arm roots, rotate about X / Y), fx.tipL / fx.tipR (weld points)
 *  - harpoon: fx.launcher (yaws about Y), muzzle (cable origin), fx.spear (hidden while the harpoon is out)
 */
export interface BackDrive {
  /** Desired yaw in ROBOT (upper) space, 0 = forward; null = stow / rest pose. */
  yaw: number | null;
  /** 0 folded .. 1 deployed (shield / maint arms). */
  deploy: number;
  /** Seconds since the last shot / hit taken (recoil / flinch). */
  since: number;
  /** 0..1 work cycle (maint arms welding, harpoon reeling). */
  work: number;
  /** Harpoon out (spear hidden on the launcher). */
  out: boolean;
}

export const newBackDrive = (): BackDrive => ({ yaw: null, deploy: 0, since: 9, work: 0, out: false });

/** Back model per-frame update input (tool.update receives ToolUpdate; back models read `drive`). */
export interface BackUpdate extends ToolUpdate {
  drive: BackDrive;
}

/** Heat state per weapon for the rig's barrel glow (0..1, overheated = locked out). */
export interface HeatState {
  heat: number;
  overheated: boolean;
}

// ------------------------------------------------------------------ helpers
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/**
 * Sets `obj`'s local quaternion so that its world orientation equals `space`'s world orientation
 * times `q` (i.e. `q` is expressed in `space`'s frame). Call after the parent's world matrix is
 * current (e.g. inside an updateMatrixWorld override, or after rig.pose()).
 */
export function orientInSpace(obj: THREE.Object3D, space: THREE.Object3D, q: THREE.Quaternion) {
  const parent = obj.parent;
  if (!parent) { obj.quaternion.copy(q); return; }
  space.getWorldQuaternion(_qa);
  parent.getWorldQuaternion(_qb);
  obj.quaternion.copy(_qb.invert().multiply(_qa).multiply(q));
}

/** Guard raise 0..1 from a drive angle (REST -0.55 -> RAISED -1.35). */
export function guardRaise(angle: number, rest = -0.55, raised = -1.35): number {
  return THREE.MathUtils.clamp((rest - angle) / (rest - raised), 0, 1);
}

// ------------------------------------------------------------------ Phase 8: special bodies + named clips
/**
 * Phase 8 special body builds (main agent owns this block; art agents implement the builders in
 * src/robot/models/boss/*.ts, wired by models/boss/index.ts).
 *  purge      mid boss "Purge Captain": huge shoulders, layered armour, hydraulics (Agent A)
 *  sovereign  final boss: feminine high-end android, ceremonial coat that comes off (Agent B)
 *  royal      royal guard: white / silver curved court armour (Agent B)
 * A special body still uses the normal rig tree (socket > pivot > mount > part model, contract
 * above), the normal arm solver and the normal armour tags / damage system. It may move the
 * sockets (layout) and add a per-frame animator for named clips.
 */
export type BodyKind = 'purge' | 'sovereign' | 'royal';

/** Socket layout in spine space (origin = waist), see layout.ts for the default values. */
export interface SocketLayout {
  hipHeight: number;
  head: THREE.Vector3;
  core: THREE.Vector3;
  armL: THREE.Vector3;
  armR: THREE.Vector3;
  back: THREE.Vector3;
}

/**
 * What a body builder returns (normal bodies: models/body.ts buildBody; special: models/boss/*).
 * torso goes under rig.spine, head under rig.head (neck at layout.head).
 */
export interface BodyBuild {
  torso: THREE.Group;
  head: THREE.Group;
  /** Chest core glow (battery level colour). */
  coreMat: THREE.MeshStandardMaterial;
  /** Phase 6 graft manipulator (null = none; bosses never graft). */
  manipulator: import('./models/body').Manipulator | null;
  /** Phase 8: socket positions that differ from SOCKET_LAYOUT (missing keys = default). */
  layout?: Partial<SocketLayout>;
  /** Phase 8: per-frame clip / idle animation of the special body. */
  animator?: BodyAnimator;
  /** Phase 8: named extra nodes (e.g. sovereign `coat`), kept for a GLB swap. */
  fx?: Record<string, THREE.Object3D>;
}

/**
 * Phase 8 named animation clip, set by gameplay (boss brains) on RobotRig.clip and read by the body
 * animator. Gameplay owns the timing (all durations are data in config/bosses.ts); the animator only
 * turns (name, phase, k) into a pose, so the SAME clips can be replayed by a future cutscene.
 *
 * phase: wind = anticipation / telegraph (k 0..1 over the windup), hold = held at the top,
 *        strike = the fast active part (k 0..1; damage is resolved by gameplay along the real tool
 *        path, so the tool must really travel through its arc during strike), recover = back to idle.
 * dir:   optional signed direction (sweep: +1 = from the robot's right to its left, -1 = reverse).
 *
 * Clip names (keep them, a cutscene will use the same ones):
 *  purge:     slam (vertical hammer: raise overhead -> smash to the ground in front)
 *             sweep (horizontal hammer: wind back to one side -> wide flat swing across the front)
 *             charge (hammer lowered forward, shoulder-first run; strike = running)
 *             fire (brace the heavy gun arm: wind = raise / spin-up, strike = firing with recoil)
 *             stagger (hit reaction, knocked back a step)  roar (berserk: frame-only rage pose)
 *  sovereign: shed (ceremonial coat comes off: wind = hands to the collar, strike = coat swept off,
 *             recover = settle)  turn (turn around elegantly, body yaw is gameplay's)  stance
 *             (raise into the combat stance)  palm (palm beam: wind = hand opens / fingers spread,
 *             strike = beam out)  sweepBeam (beam swept across: wind = arm drawn to the side,
 *             strike = rotation, dir)  volley (bolt volley: precise finger flicks)  charge (charged
 *             beam: long two-hand gather, strike = release)  strike (close energy melee: blade-hand
 *             slash)  hover (short hover / reposition glide)  stagger
 *  royal:     lance (beam charge + shot)  bolt (energy bolt flick)  dash (fast side step)  stagger
 */
export type ClipPhase = 'wind' | 'hold' | 'strike' | 'recover';
export interface RigClip {
  name: string;
  phase: ClipPhase;
  /** 0..1 progress in the phase. */
  k: number;
  dir?: number;
}

/**
 * Phase 8 body animator: called by the rig every update. `arm` runs right after the arm solver /
 * stance for each arm (overwrite or blend `pose` for the current clip); `body` runs at the end of
 * rig.update (spine / head / extra nodes / coat). Both must do nothing harmful when rig.clip is
 * null (idle) or rig.limp is true (wreck: no posing at all).
 */
export interface BodyAnimator {
  arm?(rig: RobotRig, slot: 'armL' | 'armR', pose: ArmPose): void;
  body?(rig: RobotRig, dt: number): void;
}
