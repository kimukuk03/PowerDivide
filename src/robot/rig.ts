import * as THREE from 'three';
import { PARTS, defaultPartFor, type AttackStyle, type LegsKind, type SlotId } from '../config/parts';
import { buildPartModel, type LegsOut, type PartModel } from './partModels';
import { angleDiff, clamp, dampAngle, disposeObject, easeOut, lerp } from '../core/utils';
import {
  DEFAULT_LOOK, NO_ACTION, guardRaise, newArmPose, newBackDrive,
  type ArmDrive, type ArmPose, type BackDrive, type BackUpdate, type BodyAnimator, type BodyBuild, type HeatState, type PartSkin, type RigAction, type RigClip,
  type RigFxSink, type RobotLook, type SocketLayout, type Stance,
} from './contract';
import { buildSpecialBody } from './models/boss';
import { SOCKET_LAYOUT } from './layout';
import { buildBody, type Manipulator } from './models/body';
import { ArmorDamage } from './armorDamage';
import { solveArmPose } from './anim/armPose';
import { applyBodyPose, resolveLegsYaw } from './anim/bodyPose';
import { applyStanceArm, applyStanceBody } from './anim/stance';

export { SOCKET_LAYOUT };

/**
 * Modular robot rig (Phase 6: jointed frame + detachable armour). See contract.ts for the full tree.
 *
 * root (world position, never rotated)
 *  └─ body (vertical lift while airborne)
 *      ├─ legs   (yaw = legs heading)  -> mount > legs/chassis model (swappable 'legs' slot)
 *      └─ upper  (yaw = aim, y = hipHeight + bob) > spine (lean/twist) > torso, neck > head, sockets
 *           sockets: armL / armR / back(extra)  each = socket(position) > pivot(shoulder) > mount(alignment) > model
 *
 * Gameplay code still drives each arm with ONE angle (setArmAngle). The arm solver (anim/armPose.ts)
 * turns it into shoulder / elbow / wrist joint angles, so weapons, NPCs and wrecks are unchanged.
 * Local forward is +Z; the robot's left side is +X.
 */

export interface Socket {
  socket: THREE.Group;
  pivot: THREE.Group;
  mount: THREE.Group;
  model: PartModel | null;
  partId: string | null;
}

interface EmissiveEntry {
  mat: THREE.MeshStandardMaterial;
  base: THREE.Color;
  slot: SlotId | null;
}

type ArmSlot = 'armL' | 'armR';

const WHITE = new THREE.Color(0xffffff);
const RED = new THREE.Color(0xff2a10);
const CYAN = new THREE.Color(0x40e0ff);
const AMBER = new THREE.Color(0xffa020);
const LOWRED = new THREE.Color(0xff2020);
const HEAT_DULL = new THREE.Color(0x5a0c00);
const HEAT_HOT = new THREE.Color(0xff6a10);
const HEAT_WHITE = new THREE.Color(0xffd0a0);
const OD_CORE = new THREE.Color(0xfff2c0);
const tmpColor = new THREE.Color();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
/** Phase 6 perf: geometry bounding radius (m) at or above which a mesh still casts a shadow at low shadow detail. */
const SHADOW_BIG_RADIUS = 0.3;

export const REST_ANGLE: Record<AttackStyle, number> = { jab: -0.3, slam: -0.35, shoot: -Math.PI / 2, beam: -Math.PI / 2, guard: -0.55 };
/** Shield arm raised in front of the body. */
export const GUARD_RAISED_ANGLE = -1.35;

/** Arm swing angle (rotation about X) for an attack style. */
export function armAngle(style: AttackStyle, windupFrac: number | null, sinceStrike: number): number {
  const rest = REST_ANGLE[style];
  if (style === 'jab') {
    if (windupFrac !== null) return lerp(rest, 0.55, easeOut(windupFrac));
    if (sinceStrike < 0.06) return lerp(0.55, -1.55, sinceStrike / 0.06);
    if (sinceStrike < 0.3) return lerp(-1.55, rest, (sinceStrike - 0.06) / 0.24);
    return rest;
  }
  if (style === 'slam') {
    if (windupFrac !== null) return lerp(rest, -2.9, easeOut(windupFrac));
    if (sinceStrike < 0.08) return lerp(-2.9, -0.6, sinceStrike / 0.08);
    if (sinceStrike < 0.35) return -0.6;
    if (sinceStrike < 0.8) return lerp(-0.6, rest, (sinceStrike - 0.35) / 0.45);
    return rest;
  }
  if (style === 'beam' || style === 'guard') return rest;
  // shoot: aim forward, recoil kick after firing, slight raise while charging
  if (windupFrac !== null) return rest - 0.08 * windupFrac;
  if (sinceStrike < 0.12) return rest + 0.3 * (1 - sinceStrike / 0.12);
  return rest;
}

/** Motion inputs for RobotRig.update. */
export interface RigMotion {
  /** horizontal speed (m/s) */
  speed: number;
  /** speed / chassis max speed */
  speed01: number;
  /** heading of the legs/chassis (movement) */
  moveYaw: number;
  /** heading of the upper body (aim) */
  aimYaw: number;
  /** lift above ground (m) */
  airborne?: number;
  /** chassis ability active */
  ability?: boolean;
  /** snap legs yaw (chassis that handle their own heading) */
  instantLegs?: boolean;
}

/** Barrel glow colour for a heat state: dark -> dull red -> orange -> pulsing white-hot when overheated. */
function heatColor(h: HeatState | undefined, out: THREE.Color, time: number): THREE.Color {
  const x = h ? clamp(h.heat, 0, 1) : 0;
  if (x < 0.25 && !h?.overheated) return out.setRGB(0, 0, 0);
  if (h?.overheated) return out.copy(HEAT_HOT).lerp(HEAT_WHITE, 0.4 + 0.3 * Math.sin(time * 20)).multiplyScalar(1.6);
  const k = (x - 0.25) / 0.75;
  return k < 0.6 ? out.copy(HEAT_DULL).multiplyScalar(k / 0.6 * 1.4) : out.copy(HEAT_DULL).lerp(HEAT_HOT, (k - 0.6) / 0.4).multiplyScalar(1.4);
}

export class RobotRig {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly legs = new THREE.Group();
  readonly upper = new THREE.Group();
  /** Phase 6: lean / twist / crouch node under `upper` (A animates). */
  readonly spine = new THREE.Group();
  /** Phase 6: neck joint at SOCKET_LAYOUT.head; `head` is its child (look yaw / pitch). */
  readonly neck = new THREE.Group();
  readonly head = new THREE.Group();
  readonly sockets: Record<SlotId, Socket>;
  readonly look: RobotLook;
  readonly manipulator: Manipulator | null;
  /** Phase 6: visual armour loss (B). */
  readonly armor: ArmorDamage;
  /** Phase 6: arm drives (set by setArmAngle) and the solved poses. */
  readonly drives: Record<ArmSlot, ArmDrive>;
  readonly poses: Record<ArmSlot, ArmPose> = { armL: newArmPose(), armR: newArmPose() };
  hipHeight = SOCKET_LAYOUT.hipHeight;
  /** Phase 8: socket layout of this body (special bodies move the sockets). */
  readonly layout: SocketLayout;
  /**
   * Phase 9 cinematic expression (visual only, additive, default 0): head look offsets (rad) and a
   * smile 0..1 (the head model's child named 'eyes' squints into happy arcs: scale y down, lifted).
   */
  readonly expr = { headYaw: 0, headPitch: 0, headRoll: 0, smile: 0 };
  private eyes: THREE.Object3D | null | undefined;
  /** Phase 8: named clip the boss brain plays (contract.ts RigClip); null = idle / normal driving. */
  clip: RigClip | null = null;
  /** Phase 8: special body state values (e.g. sovereign coat: 1 worn, 0 shed). Animator reads them. */
  readonly bodyState: Record<string, number> = {};
  /** Phase 8: special body extra nodes (BodyBuild.fx). */
  readonly bodyFx: Record<string, THREE.Object3D>;
  private animator: BodyAnimator | null;
  private emissives: EmissiveEntry[] = [];
  private coreMat: THREE.MeshStandardMaterial;
  private coreBase = new THREE.Color();

  /** Phase 4: held item (scrap plate) per arm, mounted at the hand. */
  private held: Record<ArmSlot, { id: string; model: PartModel; holder: THREE.Group } | null> = { armL: null, armR: null };

  flash = 0;
  readonly telegraph: Record<SlotId, number> = { armL: 0, armR: 0, extra: 0, legs: 0, core: 0 };
  /** 0..1, generic body lowering (NPC salvage / dormant). Player interactions use `action`. */
  crouch = 0;
  /** Phase 6: current interaction pose (salvage / graft / repair ...). Set by player / NPC code. */
  action: RigAction = NO_ACTION;
  /** Phase 7: idle body language (NPC logic sets it; anim/stance.ts animates; visual only). */
  stance: Stance = 'neutral';
  /** Phase 6: where armour debris / sparks / weld effects go (null = no world effects). */
  fx: RigFxSink | null = null;
  /** Phase 6: dead / wreck: arms hang loosely regardless of weapon style. */
  limp = false;
  /** Phase 6: rig clock (s), advanced by update(). */
  time = 0;
  /** Phase 6: chassis kind of the current legs (A's gait / yaw policy). */
  legsKind: LegsKind = 'biped';
  /** Phase 6: graft preview (part assembling onto `slot`) managed from `action`. A positions `holder`. */
  graft: { slot: SlotId; partId: string; holder: THREE.Group; model: PartModel } | null = null;
  /** Phase 6: last legs output (bob / pitch / roll) and actual local velocity (A reads these). */
  legsOut: LegsOut = { bob: 0 };
  readonly localVel = { x: 0, z: 0 };
  /** Signed legs heading change rate (rad/s), last update. */
  turnRate = 0;
  /** Phase 6.1: where each installed part came from (donor look -> its colours). Missing = own look. */
  readonly skins: Partial<Record<SlotId, PartSkin>> = {};
  /** Phase 6.1: back attachment drive (gameplay writes it, the back model reads it every update). */
  readonly backDrive: BackDrive = newBackDrive();
  /** Phase 6.1: 0..1 overdrive intensity (core blaze, joint arcs, exhaust; legs anim gets ability=true). */
  overdrive = 0;
  /** Phase 6.1: heavy-weapon heat per slot (armL / armR / extra autogun) for the barrel glow. */
  private heat: Partial<Record<SlotId, HeatState>> = {};
  private heatMats = new Map<THREE.Material, SlotId>();
  private coreGlow: THREE.MeshStandardMaterial | null = null;
  private odFxT = 0;

  private lastPos = new THREE.Vector3();
  private hasLastPos = false;
  private sinceStrike: Record<ArmSlot, number> = { armL: 9, armR: 9 };

  constructor(opts: { bodyColor: number; eyeColor: number; scale?: number; look?: Partial<RobotLook> }) {
    this.look = { ...DEFAULT_LOOK, ...opts.look, bodyColor: opts.bodyColor, eyeColor: opts.eyeColor };
    const bm: BodyBuild = (this.look.body && buildSpecialBody(this.look)) || buildBody(this.look);
    this.coreMat = bm.coreMat;
    this.manipulator = bm.manipulator;
    this.animator = bm.animator ?? null;
    this.bodyFx = bm.fx ?? {};
    const L = { ...SOCKET_LAYOUT, ...bm.layout };
    this.layout = L;
    this.hipHeight = L.hipHeight;

    // --- upper body ---
    this.upper.position.y = L.hipHeight;
    this.upper.add(this.spine);
    this.spine.add(bm.torso);
    this.neck.position.copy(L.head);
    this.neck.add(this.head);
    this.head.add(bm.head);
    this.spine.add(this.neck);

    const mkSocket = (pos: THREE.Vector3, outward: number): Socket => {
      const socket = new THREE.Group();
      socket.position.copy(pos);
      const pivot = new THREE.Group();
      pivot.rotation.order = 'YXZ'; // splay, then pitch, then horizontal swing (contract.ts)
      pivot.rotation.z = outward;
      const mount = new THREE.Group();
      pivot.add(mount);
      socket.add(pivot);
      this.spine.add(socket);
      return { socket, pivot, mount, model: null, partId: null };
    };
    // legs socket lives outside `upper`: it yaws with movement, not aim.
    const legsMount = new THREE.Group();
    this.legs.add(legsMount);
    this.sockets = {
      armL: mkSocket(L.armL, 0.1),
      armR: mkSocket(L.armR, -0.1),
      extra: mkSocket(L.back, 0),
      legs: { socket: this.legs, pivot: this.legs, mount: legsMount, model: null, partId: null },
      core: mkSocket(L.core, 0),
    };
    this.drives = {
      armL: { style: 'jab', angle: REST_ANGLE.jab, side: 1, limp: false, time: 0 },
      armR: { style: 'jab', angle: REST_ANGLE.jab, side: -1, limp: false, time: 0 },
    };

    this.body.add(this.legs, this.upper);
    this.root.add(this.body);
    this.root.scale.setScalar(opts.scale ?? 1);
    this.armor = new ArmorDamage(this.root);
    this.armor.onMaterials = () => this.collectEmissives();
    this.armor.ownLook = this.look;
    const socketKey = new Map<THREE.Object3D, string>();
    for (const k of Object.keys(this.sockets) as SlotId[]) socketKey.set(this.sockets[k].socket, k);
    this.armor.keyOf = (o) => {
      for (let x: THREE.Object3D | null = o; x && x !== this.root; x = x.parent) {
        if (x.userData.pdGraft) return '';
        const k = socketKey.get(x);
        if (k) return k;
      }
      return 'body';
    };
    this.setPart('legs', null); // default chassis; also collects emissive materials
    // Phase 10A perf: a rig the render culling hid (root.visible = false) is skipped by the renderer's
    // scene-wide matrix pass (a robot is ~250 nodes; most of the map's robots are off screen). Gameplay
    // reads never depend on that pass: they refresh their own chain (getWorldPosition / updateWorldMatrix /
    // updateMatrixWorld(true), which passes force). Showing the root again re-composes it and forces its subtree.
    const rootUpdate = this.root.updateMatrixWorld.bind(this.root);
    this.root.updateMatrixWorld = (force?: boolean) => { if (force || this.root.visible) rootUpdate(force); };
  }

  /** Style the arm currently fights with (held item overrides the part). */
  private armStyle(slot: ArmSlot): AttackStyle {
    const hid = this.held[slot]?.id;
    if (hid) return PARTS[hid].weapon?.style ?? 'guard';
    const id = this.sockets[slot].partId ?? defaultPartFor(slot);
    return (id && PARTS[id].weapon?.style) || 'jab';
  }

  /**
   * partId null => slot default (stub arm, empty extra, biped legs, junk core).
   * Phase 6.1: `skin` = where this part instance came from; it is built with the donor's look
   * (colour inheritance). Omitted = the robot's own look.
   */
  setPart(slot: SlotId, partId: string | null, skin?: PartSkin | null) {
    const s = this.sockets[slot];
    if (s.model) {
      s.mount.remove(s.model.object);
      disposeObject(s.model.object);
      s.model = null;
    }
    const id = partId ?? defaultPartFor(slot);
    s.partId = partId;
    if (skin && partId) this.skins[slot] = skin;
    else delete this.skins[slot];
    this.armor.resetOwner(slot, skin?.gone, skin?.look ?? null, skin?.plates ?? null);
    if (slot === 'core') this.coreGlow = null;
    if (id) {
      const def = PARTS[id];
      const model = buildPartModel(def, { look: skin?.look ?? this.look, side: slot === 'armR' ? -1 : 1 });
      const o = def.visual.mountOffset, r = def.visual.mountRotation;
      s.mount.position.set(o?.[0] ?? 0, o?.[1] ?? 0, o?.[2] ?? 0);
      s.mount.rotation.set(r?.[0] ?? 0, r?.[1] ?? 0, r?.[2] ?? 0);
      s.mount.add(model.object);
      s.model = model;
      if (slot === 'legs') this.legsKind = def.legs?.kind ?? 'biped';
      if (slot === 'core') this.coreGlow = model.glow[0] ?? null;
    }
    if (slot === 'legs') this.hipHeight = s.model?.hipHeight ?? this.layout.hipHeight;
    else if (slot === 'armL' || slot === 'armR') {
      this.moveHeldTo(slot);
      this.setArmAngle(slot, REST_ANGLE[this.armStyle(slot)]);
    }
    this.armor.rescan();
    this.collectEmissives();
  }

  /**
   * Removes a slot's model WITHOUT putting the slot default back (no stub arm / biped legs).
   * Used by wrecks when a part is salvaged; the torso/frame stays. hipHeight is kept so the
   * upper body does not move.
   */
  clearSlot(slot: SlotId) {
    const s = this.sockets[slot];
    if (s.model) {
      s.mount.remove(s.model.object);
      disposeObject(s.model.object);
      s.model = null;
    }
    s.partId = null;
    if (slot === 'armL' || slot === 'armR') this.moveHeldTo(slot);
    this.armor.rescan();
    this.collectEmissives();
  }

  /** Phase 4: put a held item (e.g. 'scrap_plate') in an arm's hand, or null to clear it. */
  setHeld(slot: ArmSlot, partId: string | null) {
    const cur = this.held[slot];
    if (cur) {
      cur.holder.removeFromParent();
      disposeObject(cur.holder);
      this.held[slot] = null;
    }
    if (partId) {
      const model = buildPartModel(PARTS[partId], { look: this.look, side: slot === 'armL' ? 1 : -1 });
      const holder = new THREE.Group();
      holder.add(model.object);
      this.held[slot] = { id: partId, model, holder };
      this.moveHeldTo(slot);
    }
    this.setArmAngle(slot, REST_ANGLE[this.armStyle(slot)]);
    this.armor.rescan();
    this.collectEmissives();
  }

  /** Mounts the held item at the hand: the arm part's wrist (grip offset) or, without joints, the old hand point. */
  private moveHeldTo(slot: ArmSlot) {
    const h = this.held[slot];
    if (!h) return;
    const wrist = this.sockets[slot].model?.arm?.wrist;
    h.holder.removeFromParent();
    if (wrist) {
      h.holder.position.set(0, -0.12, 0.06);
      wrist.add(h.holder);
    } else {
      h.holder.position.set(slot === 'armL' ? 0.08 : -0.08, -1.0, 0.12);
      this.sockets[slot].pivot.add(h.holder);
    }
  }

  /** Phase 6.1: skin of the part in `slot` as it is now (donor look + missing plate ids; Phase 7: + the plates it carries), for handing the part over. */
  partSkin(slot: SlotId): PartSkin {
    return { look: this.skins[slot]?.look ?? this.look, gone: this.armor.goneIds(slot), plates: this.armor.ownerPlates(slot) };
  }

  heldModel(slot: ArmSlot): PartModel | null {
    return this.held[slot]?.model ?? null;
  }

  /**
   * Drives an arm with the legacy single swing angle. The pose is solved and applied immediately
   * (weapons measure the muzzle right after setting the aim pose).
   * @param sinceStrike seconds since the weapon last fired / struck (tools: recoil, smoke)
   */
  setArmAngle(slot: ArmSlot, angle: number, sinceStrike?: number) {
    const d = this.drives[slot];
    if (Math.abs(d.angle - angle) > 0.02) d.time = 0;
    d.angle = angle;
    d.style = this.armStyle(slot);
    d.limp = this.limp;
    if (sinceStrike !== undefined) this.sinceStrike[slot] = sinceStrike;
    this.applyArm(slot, 0);
  }

  getArmAngle(slot: ArmSlot): number {
    return this.drives[slot].angle;
  }

  private applyArm(slot: ArmSlot, dt: number) {
    const s = this.sockets[slot];
    const d = this.drives[slot];
    const pose = solveArmPose(d, this.poses[slot]);
    if (!d.limp) {
      applyStanceArm(this, slot, pose);
      this.animator?.arm?.(this, slot, pose);
    }
    s.pivot.rotation.set(pose.shoulderPitch, pose.shoulderYaw, d.side * 0.1 + pose.shoulderRoll);
    const arm = s.model?.arm;
    if (arm) {
      arm.elbow.rotation.x = pose.elbow;
      arm.wrist.rotation.set(pose.wrist, pose.wristTwist, 0);
    }
    const raise = d.style === 'guard' ? guardRaise(d.angle, REST_ANGLE.guard, GUARD_RAISED_ANGLE) : 0;
    const u = { dt, raise, upper: this.upper, side: d.side, sinceStrike: this.sinceStrike[slot] };
    s.model?.tool?.update?.(u);
    this.held[slot]?.model.tool?.update?.(u);
  }

  /** World position of the slot's muzzle (or tip if no muzzle). */
  muzzleWorld(slot: SlotId, out: THREE.Vector3) {
    const m = this.sockets[slot].model;
    const node = m?.muzzle ?? m?.tip ?? this.sockets[slot].socket;
    this.root.updateMatrixWorld(true);
    return node.getWorldPosition(out);
  }

  socketWorld(slot: SlotId, out: THREE.Vector3) {
    this.root.updateMatrixWorld(true);
    return this.sockets[slot].socket.getWorldPosition(out);
  }

  setCoreLevel(frac: number) {
    if (frac > 0.5) this.coreBase.copy(CYAN);
    else if (frac > 0.25) this.coreBase.copy(AMBER);
    else this.coreBase.copy(LOWRED).multiplyScalar(0.5 + 0.5 * Math.abs(Math.sin(performance.now() * 0.008)));
    this.coreBase.multiplyScalar(this.armor.coreFlicker); // Phase 6: unstable core at damage stage 3-4
    // Phase 6.1 overdrive: the core blazes white-hot and pulses
    if (this.overdrive > 0) {
      const p = 0.75 + 0.25 * Math.sin(this.time * 38);
      this.coreBase.lerp(OD_CORE, 0.6 * this.overdrive).multiplyScalar(1 + 1.6 * this.overdrive * p);
    }
    for (const e of this.emissives) if (e.mat === this.coreMat || e.mat === this.coreGlow) e.base.copy(this.coreBase);
  }

  /** Phase 6.1: heavy-weapon heat for the barrel glow of a slot (null clears it). */
  setHeat(slot: SlotId, h: HeatState | null) {
    if (h) this.heat[slot] = h;
    else delete this.heat[slot];
  }

  /** Model of a slot (e.g. to reach a weapon's muzzle or glow materials). */
  model(slot: SlotId): PartModel | null {
    return this.sockets[slot].model;
  }

  /**
   * Phase 6: overall durability -> visual armour stage. Call every step (cheap).
   * @param hitDirWorld direction of the last hit (attacker -> robot), to strip the nearest plates first.
   */
  setDamage(hp01: number, hitDirWorld?: THREE.Vector3 | null) {
    let local: THREE.Vector3 | null = null;
    if (hitDirWorld && hitDirWorld.lengthSq() > 1e-6) {
      this.upper.getWorldQuaternion(_q);
      local = _v.copy(hitDirWorld).applyQuaternion(_q.invert()).normalize();
    }
    this.armor.setHealth(hp01, local);
  }

  /**
   * Phase 6.1 real armour: one hit against the plates (see ArmorDamage.absorb). `hitDirWorld` =
   * attacker -> robot. Returns how much reaches the frame.
   */
  absorbHit(amount: number, hitDirWorld: THREE.Vector3 | null, pierce: number) {
    let local: THREE.Vector3 | null = null;
    if (hitDirWorld && hitDirWorld.lengthSq() > 1e-6) {
      this.upper.getWorldQuaternion(_q);
      local = _v.copy(hitDirWorld).applyQuaternion(_q.invert()).normalize();
    }
    return this.armor.absorb(amount, local, pierce, this.fx, this.root.parent);
  }

  /** Current visual armour stage 0..4. */
  get damageStage(): number {
    return this.armor.stage;
  }

  update(dt: number, m: RigMotion) {
    this.time += dt;
    // actual velocity from root motion (knockback / dash included), in the legs' frame
    const p = this.root.position;
    let vx = 0, vz = 0;
    if (this.hasLastPos && dt > 0) {
      const dx = p.x - this.lastPos.x, dz = p.z - this.lastPos.z;
      if (dx * dx + dz * dz < 4) { vx = dx / dt; vz = dz / dt; } // ignore teleports
    }
    this.lastPos.copy(p);
    this.hasLastPos = true;

    const prevYaw = this.legs.rotation.y;
    const legYaw = resolveLegsYaw(this.legsKind, m.moveYaw, m.aimYaw, m.speed, this.legs.rotation.y);
    this.legs.rotation.y = m.instantLegs ? legYaw : dampAngle(this.legs.rotation.y, legYaw, 14, dt);
    this.turnRate = dt > 0 ? angleDiff(prevYaw, this.legs.rotation.y) / dt : 0;
    const ly = this.legs.rotation.y, c = Math.cos(ly), s = Math.sin(ly);
    // world (vx, vz) -> legs local: rotate by -yaw (forward +Z, left +X)
    this.localVel.x = vx * c - vz * s;
    this.localVel.z = vx * s + vz * c;
    this.upper.rotation.y = dampAngle(this.upper.rotation.y, m.aimYaw, 22, dt);
    this.body.position.y = m.airborne ?? 0;

    this.updateGraft();
    const legsModel = this.sockets.legs.model;
    const out = legsModel?.animate?.({
      dt, speed: m.speed, speed01: m.speed01, turnRate: this.turnRate, airborne: m.airborne ?? 0, abilityActive: !!m.ability,
      localVel: this.localVel, crouch: this.crouch, action: this.action, time: this.time,
    });
    this.legsOut = typeof out === 'number' ? { bob: out } : out ?? { bob: 0 };
    const pose = applyBodyPose(this, { dt, aimYaw: m.aimYaw, speed: m.speed, speed01: m.speed01, airborne: m.airborne ?? 0, ability: !!m.ability });
    applyStanceBody(this, dt);
    this.upper.position.y = this.hipHeight + this.legsOut.bob + pose.lift;

    for (const slot of ['armL', 'armR'] as ArmSlot[]) this.drives[slot].time += dt;

    this.armor.update(dt, this.fx, this.root.parent);

    // Phase 6.1: back attachment (turret / shield arm / service arms / harpoon) follows its drive
    const back = this.sockets.extra.model?.tool;
    if (back?.update) {
      this.backDrive.since += dt;
      const u: BackUpdate = { dt, raise: 0, upper: this.upper, side: 1, sinceStrike: this.backDrive.since, drive: this.backDrive };
      back.update(u);
    }
    this.updateOverdriveFx(dt);
    // Phase 8: special body animator (boss clips; re-applies the arms so clip poses win)
    if (this.animator && !this.limp) {
      this.animator.body?.(this, dt);
      if (this.animator.arm) { this.applyArm('armL', 0); this.applyArm('armR', 0); }
    }

    this.applyExpr();

    this.flash = Math.max(0, this.flash - dt * 6);
    // Phase 10A perf: emissive tints are visual only; a culled rig (not drawn) skips them until it is shown again
    if (!this.root.visible) return;
    for (const e of this.emissives) {
      const hs = this.heatMats.get(e.mat);
      if (hs) {
        heatColor(this.heat[hs], tmpColor, this.time);
        if (this.flash > 0) tmpColor.lerp(WHITE, this.flash * 0.5);
        e.mat.emissive.copy(tmpColor);
        continue;
      }
      tmpColor.copy(e.base);
      const t = e.slot ? this.telegraph[e.slot] : 0;
      if (t > 0) tmpColor.lerp(RED, clamp(t, 0, 1));
      if (this.flash > 0) tmpColor.lerp(WHITE, this.flash);
      e.mat.emissive.copy(tmpColor);
    }
  }

  private applyExpr() {
    const x = this.expr;
    if (!x.headYaw && !x.headPitch && !x.headRoll && !x.smile && !this.eyes) return;
    this.head.rotation.x += x.headPitch;
    this.head.rotation.y += x.headYaw;
    this.head.rotation.z += x.headRoll;
    if (this.eyes === undefined) this.eyes = this.head.getObjectByName('eyes') ?? null;
    if (this.eyes) {
      const k = THREE.MathUtils.clamp(x.smile, 0, 1);
      this.eyes.scale.y = 1 - 0.7 * k;
      this.eyes.position.y = (this.eyes.userData.baseY ??= this.eyes.position.y) + 0.012 * k;
    }
  }

  /**
   * Phase 6.1 overdrive visuals beyond the core: electric arcs at the shoulder / hip joints and
   * exhaust puffs from the back while overdriven (only when the rig has a world effects sink).
   */
  private updateOverdriveFx(dt: number) {
    const fx = this.fx;
    if (!fx || this.overdrive <= 0.05 || fx.detail < 0.3) return;
    this.odFxT -= dt;
    if (this.odFxT > 0) return;
    this.odFxT = 0.07 + Math.random() * 0.08;
    const slots: SlotId[] = ['armL', 'armR', 'legs', 'extra'];
    const s = slots[(Math.random() * slots.length) | 0];
    if (s === 'legs') this.upper.getWorldPosition(_v);
    else this.sockets[s].socket.getWorldPosition(_v);
    fx.sparks(_v, 2 + Math.round(2 * fx.detail), 0x9fe8ff, 3);
    if (Math.random() < 0.35) {
      this.sockets.extra.socket.getWorldPosition(_v);
      _v.y += 0.35 * this.root.scale.y;
      fx.smoke?.(_v, 1);
    }
  }

  /** Phase 6: drops any interaction pose and graft preview right away (death -> wreck, restart). */
  clearAction() {
    this.action = NO_ACTION;
    this.endGraft();
  }

  /** Builds / disposes the assembling part preview from `action` (graftArm / graftLegs / graftExtra). */
  private updateGraft() {
    const a = this.action;
    const want = (a.kind === 'graftArm' || a.kind === 'graftLegs' || a.kind === 'graftExtra') && a.slot && a.newPartId ? a : null;
    if (this.graft && (!want || want.slot !== this.graft.slot || want.newPartId !== this.graft.partId)) this.endGraft();
    if (want && !this.graft) {
      const slot = want.slot!;
      const model = buildPartModel(PARTS[want.newPartId!], { look: want.newPartLook ?? this.look, side: slot === 'armR' ? -1 : 1 });
      const holder = new THREE.Group();
      holder.userData.pdGraft = true;
      holder.add(model.object);
      // arms / back: under the socket (sibling of the pivot); legs: under the legs node
      (slot === 'legs' ? this.legs : this.sockets[slot].socket).add(holder);
      this.graft = { slot, partId: want.newPartId!, holder, model };
    }
  }

  private endGraft() {
    if (!this.graft) return;
    const g = this.graft;
    g.holder.removeFromParent();
    disposeObject(g.holder);
    const s = this.sockets[g.slot];
    s.mount.visible = true;
    s.mount.position.set(0, 0, 0);
    s.mount.scale.setScalar(1);
    const o = s.partId ? PARTS[s.partId].visual.mountOffset : undefined;
    if (o) s.mount.position.set(o[0], o[1], o[2]);
    this.graft = null;
  }

  private shadowFull = true;
  private shadowDirty = false;
  /**
   * Phase 6 perf (shadow LOD): with full = false only large meshes cast shadows (the shadow pass was
   * ~97 casters per robot). Cheap when nothing changed; part swaps mark it dirty.
   */
  setShadowDetail(full: boolean) {
    if (full === this.shadowFull && !this.shadowDirty) return;
    this.shadowFull = full;
    this.shadowDirty = false;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const ud = m.userData;
      if (ud.pdCast === undefined) {
        ud.pdCast = m.castShadow;
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        ud.pdBig = (m.geometry.boundingSphere?.radius ?? 0) >= SHADOW_BIG_RADIUS;
      }
      m.castShadow = ud.pdCast && (full || ud.pdBig);
    });
  }

  private collectEmissives() {
    this.shadowDirty = true;
    this.heatMats.clear();
    for (const k of ['armL', 'armR', 'extra'] as SlotId[]) {
      for (const hm of this.sockets[k].model?.tool?.heatMats ?? []) this.heatMats.set(hm, k);
    }
    const old = new Map(this.emissives.map((e) => [e.mat, e.base]));
    this.emissives = [];
    const visit = (obj: THREE.Object3D, slot: SlotId | null) => {
      obj.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
        if (this.emissives.some((e) => e.mat === m)) return;
        let base = old.get(m);
        if (!base) {
          base = m.emissive.clone().multiplyScalar(m.emissiveIntensity);
          m.emissiveIntensity = 1;
        }
        this.emissives.push({ mat: m, base, slot });
      });
    };
    // Socket contents first so they're tagged with their slot.
    (Object.keys(this.sockets) as SlotId[]).forEach((k) => visit(this.sockets[k].socket, k));
    visit(this.root, null);
  }

  dispose() {
    this.endGraft();
    this.armor.dispose();
    this.root.removeFromParent();
    disposeObject(this.root);
  }
}
