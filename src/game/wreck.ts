import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import type { SlotId } from '../config/parts';
import { RobotRig } from '../robot/rig';
import { lookFor } from '../config/looks';
import { clamp, lerp } from '../core/utils';
import type { ArmorZone, PartSkin, RobotLook } from '../robot/contract';
import type { PlateInfo } from '../robot/armorDamage';
import type { Combatant } from './combat';
import type { Game } from './game';

/**
 * Phase 3: robot wrecks. A destroyed robot leaves its body on the map; its remaining battery,
 * scrap and the parts it actually wore can be salvaged by the player AND by NPCs.
 *
 * OWNERSHIP RULES (no duplication):
 * - Battery / scrap transfers are atomic: `takeBattery` / `takeScrap` subtract and return what
 *   was actually removed, so two salvagers can never both get the same unit.
 * - Parts: a salvager must `reservePart` first (one owner at a time) and `takePart` at the end of
 *   its install / detach. `releasePart` on cancel / death. `takePart` fails if someone else holds
 *   the reservation or the part is gone.
 * - A wreck never disappears while it still holds loot (see Wrecks cleanup policy).
 *
 * VISUALS: the wreck owns the dead robot's rig (collapsed pose, dark core). Removing a part
 * removes that part's model from the wreck; the empty frame always stays.
 * Wrecks have NO colliders: they never block movement.
 */

export interface WreckPart {
  partId: string;
  /** false = destroyed in the fight: visible as scorched scrap but cannot be salvaged. */
  intact: boolean;
  reservedBy: Combatant | null;
  /** Phase 6.1: where this part instance came from (donor colours + missing plates). */
  skin?: PartSkin;
}

export interface WreckInit {
  /** Rig of the dying robot. The wreck takes ownership (disposes it later). */
  rig: RobotRig;
  pos: THREE.Vector3;
  /** Enemy type id (for names) or 'player'. */
  typeId: string;
  bodyColor: number;
  scale: number;
  battery: number;
  scrap: number;
  parts: Partial<Record<SlotId, { partId: string; intact: boolean; skin?: PartSkin }>>;
  /** Direction (yaw) the body topples toward. */
  fallYaw?: number;
  /** Skip the collapse animation (pre-placed wrecks). */
  settled?: boolean;
  /**
   * Phase 8: a sealed wreck (final boss) keeps its whole body and parts: nothing can be salvaged,
   * it is never cleaned up, and it is not an interaction target (the future ending uses it).
   */
  sealed?: boolean;
}

// ------------------------------------------------------------------ look / timing constants
/** Topple duration (s) until the body hits the ground. */
const FALL_TIME = 0.55;
/** Small bounce after impact (s). Collapse is done at FALL_TIME + BOUNCE_TIME. */
const BOUNCE_TIME = 0.25;
const FALL_ANGLE = 1.35;
const BOUNCE_ANGLE = 0.1;
/** Arm pivot angle of a limp arm (lies along the body). */
const LIMP_ARM = 0.15;
/** Occasional sparks stop after this age (s). */
const AFTER_SPARKS_END = 4;
/** Darkening factors (colour multiplier). */
const DARK_INTACT = 0.45;
const DARK_DESTROYED = 0.2;
const DARK_GLOW = 0.25;
const DARK_BASIC = 0.12;
/** The lowest point of the collapsed body may sink this far (m, before scale) into the ground. */
const SINK = 0.06;
const SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs', 'core'];

// ------------------------------------------------------------------ shared loot marker resources
type MarkerKind = 'battery' | 'scrap';
let markerGeo: THREE.RingGeometry | null = null;
const markerMats = new Map<string, THREE.MeshBasicMaterial>();

function markerMat(kind: MarkerKind, hi: boolean): THREE.MeshBasicMaterial {
  const key = `${kind}:${hi ? 1 : 0}`;
  let m = markerMats.get(key);
  if (!m) {
    const color = kind === 'battery' ? 0x40e0ff : 0xb4b8c0;
    const opacity = kind === 'battery' ? (hi ? 0.65 : 0.26) : (hi ? 0.5 : 0.16);
    m = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    markerMats.set(key, m);
  }
  return m;
}

function createMarker(scale: number): THREE.Mesh {
  if (!markerGeo) markerGeo = new THREE.RingGeometry(0.8, 1, 40);
  const m = new THREE.Mesh(markerGeo, markerMat('scrap', false));
  m.rotation.x = -Math.PI / 2;
  m.scale.setScalar(1.3 * scale);
  m.castShadow = false;
  m.receiveShadow = false;
  m.renderOrder = 1;
  // Geometry/materials are shared by all wrecks: disposeObject must skip them.
  m.userData.sharedResources = true;
  return m;
}

// ------------------------------------------------------------------ dead look bookkeeping
interface StdRec { mat: THREE.MeshStandardMaterial; c0: THREE.Color; e0: THREE.Color; f: number }
interface BasicRec { mat: THREE.MeshBasicMaterial; c0: THREE.Color; op0: number; additive: boolean }

const isAdditiveGlow = (m: THREE.Material) => m.transparent && m.blending === THREE.AdditiveBlending;
const tmpBox = new THREE.Box3();
const tmpV = new THREE.Vector3();
const tmpSphere = new THREE.Sphere();

let nextWreckId = 1;

export class Wreck {
  readonly id = nextWreckId++;
  readonly pos: THREE.Vector3;
  readonly typeId: string;
  readonly rig: RobotRig;
  readonly scale: number;
  battery: number;
  scrap: number;
  readonly parts: Partial<Record<SlotId, WreckPart>> = {};
  /** Game time (s) the wreck was created / last salvaged. */
  readonly bornAt: number;
  lastTouched: number;
  /** Seconds since death (drives the collapse animation). */
  age = 0;
  disposed = false;
  /** Set by the game while the player is in interaction range: brightens the loot marker. */
  highlighted = false;
  /** Direction (yaw) the body toppled toward. */
  readonly fallYaw: number;
  /** True once the collapse animation is over (the rig is static from then on). */
  settled = false;
  /** Phase 8: nothing can be taken (see WreckInit.sealed). */
  readonly sealed: boolean;

  private marker: THREE.Mesh;
  private markerKey = '';
  private roll: number;
  private startBodyY: number;
  private startArm = { armL: 0, armR: 0 };
  /** Body lift (rig-local units) of the final pose so the wreck does not sink into the ground. */
  private finalLift = 0;
  private stdRecs = new Map<THREE.Material, StdRec>();
  private basicRecs = new Map<THREE.Material, BasicRec>();
  private glowMeshes: THREE.Mesh[] = [];
  private impactDone = false;
  private sparkTimer = 0;
  /** Local points (rig space) the after-sparks come from. */
  private sparkPoints: THREE.Vector3[] = [];

  constructor(private game: Game, init: WreckInit) {
    this.rig = init.rig;
    this.pos = init.pos.clone().setY(0);
    this.typeId = init.typeId;
    this.scale = init.scale;
    this.sealed = !!init.sealed;
    this.battery = Math.max(0, init.battery);
    this.scrap = Math.max(0, Math.round(init.scrap));
    for (const [slot, p] of Object.entries(init.parts) as [SlotId, { partId: string; intact: boolean; skin?: PartSkin }][]) {
      if (p) this.parts[slot] = { partId: p.partId, intact: p.intact, reservedBy: null, skin: p.skin };
    }
    this.bornAt = game.stats.time;
    this.lastTouched = this.bornAt;
    if (this.rig.root.parent !== game.world) game.world.add(this.rig.root);
    this.rig.root.position.copy(this.pos);
    this.rig.root.rotation.set(0, 0, 0);

    this.fallYaw = init.fallYaw ?? Math.random() * Math.PI * 2;
    this.roll = (Math.random() - 0.5) * 0.5;

    // Body yaws toward the fall direction; legs/upper keep their world heading.
    const { body, legs, upper } = this.rig;
    body.rotation.order = 'YXZ';
    body.rotation.set(0, this.fallYaw, 0);
    legs.rotation.y -= this.fallYaw;
    upper.rotation.y -= this.fallYaw;
    this.startBodyY = body.position.y;
    this.startArm.armL = this.rig.getArmAngle('armL');
    this.startArm.armR = this.rig.getArmAngle('armR');

    // Destroyed parts: broken / tilted.
    for (const slot of SLOTS) {
      const p = this.parts[slot];
      if (p && !p.intact) this.breakSlot(slot);
    }

    // Phase 6.2: its broken skeleton is repair scrap (hold [E]); plates it still wears are salvaged as plates
    if (this.rig.armor.usesPlates && !this.sealed) this.scrap += BALANCE.repair.wreckFrameScrap;
    if (this.sealed) {
      this.battery = 0;
      this.scrap = 0;
      for (const k of Object.keys(this.parts) as SlotId[]) delete this.parts[k];
    }

    this.collectLook();
    this.computeFinalLift();

    this.marker = createMarker(this.scale);
    this.marker.position.set(this.pos.x, 0.03, this.pos.z);
    game.world.add(this.marker);
    this.updateMarker();

    if (init.settled) {
      this.age = FALL_TIME + BOUNCE_TIME + AFTER_SPARKS_END;
      this.impactDone = true;
      this.applyPose(1, 0);
      this.applyLook(1);
      this.settle();
    } else {
      // computeFinalLift froze the matrices; the collapse animates every frame until settle().
      this.rig.root.traverse((o) => { o.matrixAutoUpdate = true; });
      this.applyPose(0, 0);
    }
  }

  /** Slots whose part is still on the wreck and salvageable. */
  intactSlots(): SlotId[] {
    return (Object.keys(this.parts) as SlotId[]).filter((s) => this.parts[s]?.intact);
  }

  /** True if anything can still be taken. */
  hasLoot(): boolean {
    return this.battery >= 0.5 || this.scrap > 0 || this.intactSlots().length > 0;
  }

  get empty() { return !this.hasLoot(); }

  /** True if any part is currently reserved by a living salvager. */
  hasReservation(): boolean {
    for (const p of Object.values(this.parts)) if (p?.reservedBy && p.reservedBy.alive) return true;
    return false;
  }

  /** Phase 5: who last drained battery from this wreck (for "why is it empty?" feedback). */
  lastBatteryTaker: 'player' | 'npc' | null = null;
  /** Battery the wreck held when it was created (0 = the robot died of power loss). */
  initialBattery = -1;

  /** Removes up to `max` battery. Returns the amount removed. Atomic (no double collection). */
  takeBattery(max: number, by?: { isPlayer: boolean } | null): number {
    const n = Math.max(0, Math.min(this.battery, max));
    this.battery -= n;
    if (this.battery < 0.5) this.battery = 0;
    if (n > 0) {
      this.touch();
      this.lastBatteryTaker = by?.isPlayer ? 'player' : 'npc';
    }
    return n;
  }

  /** Phase 5: approximate world position of the fallen torso's core (energy stream source). */
  corePoint(out: THREE.Vector3): THREE.Vector3 {
    return out.set(
      this.pos.x + Math.sin(this.fallYaw) * 0.9 * this.scale,
      0.45 * this.scale,
      this.pos.z + Math.cos(this.fallYaw) * 0.9 * this.scale,
    );
  }
  private glowT = Math.random();

  /** Phase 6.1: skin of a salvageable part (null = the wreck robot's own look). */
  skinOf(slot: SlotId): PartSkin | null {
    // Phase 7: read live from the wreck body (plates salvaged off it since death are really gone)
    if (!this.parts[slot]) return null;
    const live = this.rig.partSkin(slot);
    return { ...live, look: this.parts[slot]?.skin?.look ?? live.look };
  }

  /** Phase 6.1: the look armour welded from this wreck takes (the dead robot's colours). */
  get donorLook(): RobotLook {
    return this.rig.look;
  }

  /** Phase 6.2: armour plates this wreck REALLY still wears (lost-in-combat plates are on the ground). */
  plateCount(): number {
    return this.disposed || this.sealed ? 0 : this.rig.armor.presentPlates();
  }

  /**
   * Phase 6.2: takes one real plate off the wreck (removed from its model; its real HP fraction,
   * look and shape go with it). `prefer` ranks zones. Writes the plate's world position. null = none left.
   */
  salvagePlate(prefer: (zone: ArmorZone, tagId: string) => number, out: THREE.Vector3): PlateInfo | null {
    if (this.disposed || this.sealed) return null;
    const info = this.rig.armor.salvagePlate(prefer, out);
    if (!info) return null;
    if (this.settled) this.refreshStatic();
    this.touch();
    return info;
  }

  /**
   * Phase 7: takes a whole armour MODULE (e.g. the left leg's plates) off the wreck — only plates it
   * really still wears. Writes each plate's world position into `outAt`. Empty = none left.
   */
  salvageModule(prefer: (zone: ArmorZone, tagId: string) => number, outAt: THREE.Vector3[]): PlateInfo[] {
    if (this.disposed || this.sealed) return [];
    const list = this.rig.armor.salvageModule(prefer, outAt);
    if (!list.length) return list;
    if (this.settled) this.refreshStatic();
    this.touch();
    return list;
  }

  /** Phase 7: armour modules still (partly) on this wreck. */
  modules() {
    return this.disposed || this.sealed ? [] : this.rig.armor.moduleSummary().filter((m) => m.present > 0);
  }

  /** Removes up to `max` scrap (default all). Returns the amount removed. */
  takeScrap(max = Infinity): number {
    const n = Math.max(0, Math.min(this.scrap, Math.floor(max)));
    this.scrap -= n;
    if (n > 0) this.touch();
    return n;
  }

  isReserved(slot: SlotId) {
    return !!this.parts[slot]?.reservedBy;
  }

  /** Claims a part for an install / detach. Returns false if missing, destroyed or already claimed. */
  reservePart(slot: SlotId, by: Combatant): boolean {
    const p = this.parts[slot];
    if (!p || !p.intact) return false;
    if (p.reservedBy && p.reservedBy !== by && p.reservedBy.alive) return false;
    p.reservedBy = by;
    return true;
  }

  releasePart(slot: SlotId, by: Combatant) {
    const p = this.parts[slot];
    if (p && p.reservedBy === by) p.reservedBy = null;
  }

  /** Releases every reservation held by `by` (on its death). */
  releaseAll(by: Combatant) {
    for (const p of Object.values(this.parts)) if (p && p.reservedBy === by) p.reservedBy = null;
  }

  /**
   * Removes the part from the wreck and returns its id (null if gone, destroyed or reserved by
   * someone else). Updates the wreck visual.
   */
  takePart(slot: SlotId, by: Combatant): string | null {
    const p = this.parts[slot];
    if (!p || !p.intact) return null;
    if (p.reservedBy && p.reservedBy !== by && p.reservedBy.alive) return null;
    delete this.parts[slot];
    this.onPartRemoved(slot);
    this.touch();
    return p.partId;
  }

  /**
   * Puts a part into an EMPTY slot of the wreck (e.g. the arm an NPC swapped out).
   * Returns false if the slot is occupied (caller then drops it on the ground).
   */
  storePart(slot: SlotId, partId: string, skin?: PartSkin): boolean {
    if (this.parts[slot]) return false;
    this.parts[slot] = { partId, intact: true, reservedBy: null, skin };
    this.onPartStored(slot, partId, skin);
    this.touch();
    return true;
  }

  private touch() {
    this.lastTouched = this.game.stats.time;
  }

  // ------------------------------------------------------------------ visuals
  protected onPartRemoved(slot: SlotId) {
    if (this.disposed) return;
    this.rig.clearSlot(slot);
    if (this.settled) this.refreshStatic();
    this.updateMarker();
  }

  protected onPartStored(slot: SlotId, partId: string, skin?: PartSkin) {
    if (this.disposed) return;
    this.rig.setPart(slot, partId, skin);
    // setPart resets the arm to its weapon rest angle: let it hang limp again.
    if (slot === 'armL' || slot === 'armR') {
      this.startArm[slot] = LIMP_ARM;
      this.rig.setArmAngle(slot, LIMP_ARM);
    }
    const obj = this.rig.model(slot)?.object;
    if (obj) this.darkenNow(obj, DARK_INTACT);
    if (this.settled) this.refreshStatic();
    this.updateMarker();
  }

  /** Tilts a destroyed part so it reads as broken. */
  private breakSlot(slot: SlotId) {
    const obj = this.rig.model(slot)?.object;
    if (!obj) return;
    const k = slot === 'legs' ? 0.35 : 1;
    obj.rotation.x += (Math.random() - 0.5) * 0.6 * k;
    obj.rotation.z += (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.25) * k;
    obj.position.y -= 0.04 * k;
  }

  /** Records every material's original look (slot parts first, tagged with their dark factor). */
  private collectLook() {
    const visit = (root: THREE.Object3D, f: number) => {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial && isAdditiveGlow(m)) {
            if (!this.glowMeshes.includes(mesh)) this.glowMeshes.push(mesh);
          }
          if (this.stdRecs.has(m) || this.basicRecs.has(m)) continue;
          if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = m as THREE.MeshStandardMaterial;
            const e0 = sm.emissive.clone().multiplyScalar(sm.emissiveIntensity);
            const glowing = e0.r + e0.g + e0.b > 0.05;
            this.stdRecs.set(m, { mat: sm, c0: sm.color.clone(), e0, f: glowing ? Math.min(f, DARK_GLOW) : f });
          } else if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
            const bm = m as THREE.MeshBasicMaterial;
            this.basicRecs.set(m, { mat: bm, c0: bm.color.clone(), op0: bm.opacity, additive: isAdditiveGlow(bm) });
          }
        }
      });
    };
    for (const slot of SLOTS) {
      const obj = this.rig.model(slot)?.object;
      if (obj) visit(obj, this.parts[slot] && !this.parts[slot]!.intact ? DARK_DESTROYED : DARK_INTACT);
    }
    visit(this.rig.root, DARK_INTACT);
  }

  /** k = 0 alive look .. 1 fully dead look. */
  private applyLook(k: number) {
    for (const r of this.stdRecs.values()) {
      r.mat.color.copy(r.c0).multiplyScalar(lerp(1, r.f, k));
      r.mat.emissive.copy(r.e0).multiplyScalar(1 - k);
      r.mat.emissiveIntensity = 1;
    }
    for (const r of this.basicRecs.values()) {
      if (r.additive) r.mat.opacity = r.op0 * (1 - k);
      else r.mat.color.copy(r.c0).multiplyScalar(lerp(1, DARK_BASIC, k));
    }
    if (k >= 1) for (const m of this.glowMeshes) m.visible = false;
  }

  /** Immediately applies the dead look to a freshly added object (stored part). */
  private darkenNow(root: THREE.Object3D, f: number) {
    const done = new Set<THREE.Material>();
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (isAdditiveGlow(m)) mesh.visible = false;
        if (done.has(m)) continue;
        done.add(m);
        if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = m as THREE.MeshStandardMaterial;
          const glowing = sm.emissive.r + sm.emissive.g + sm.emissive.b > 0.05 && sm.emissiveIntensity > 0;
          sm.color.multiplyScalar(glowing ? Math.min(f, DARK_GLOW) : f);
          sm.emissive.setRGB(0, 0, 0);
        } else if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial && !isAdditiveGlow(m)) {
          (m as THREE.MeshBasicMaterial).color.multiplyScalar(DARK_BASIC);
        }
      }
    });
  }

  /**
   * @param fall 0 upright .. 1 lying on the ground
   * @param bounce 0..1 bounce progress after impact
   */
  private applyPose(fall: number, bounce: number) {
    const { body } = this.rig;
    const b = bounce > 0 && bounce < 1 ? Math.sin(Math.PI * bounce) : 0;
    body.rotation.x = FALL_ANGLE * fall - BOUNCE_ANGLE * b;
    body.rotation.z = this.roll * fall;
    body.position.y = lerp(this.startBodyY, this.finalLift, fall) + 0.05 * b;
    const limp = clamp(fall * 1.6, 0, 1);
    this.rig.setArmAngle('armL', lerp(this.startArm.armL, LIMP_ARM, limp));
    this.rig.setArmAngle('armR', lerp(this.startArm.armR, LIMP_ARM, limp));
  }

  /** Recomposes every local matrix of the rig (it is static: matrixAutoUpdate is off). */
  private freezeMatrices() {
    this.rig.root.traverse((o) => {
      o.updateMatrix();
      o.matrixAutoUpdate = false;
    });
  }

  /**
   * Computes the body lift of the final pose so the lowest visible point rests (almost) on the
   * ground. Leaves the rig in the final pose with that lift applied.
   */
  private computeFinalLift() {
    this.finalLift = 0;
    this.applyPose(1, 0);
    this.rig.body.position.y = 0;
    this.freezeMatrices();
    this.rig.root.updateMatrixWorld(true);
    let minY = Infinity;
    this.rig.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
      const mat = mesh.material as THREE.Material;
      if (!Array.isArray(mat) && isAdditiveGlow(mat)) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      tmpBox.copy(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld);
      if (tmpBox.min.y < minY) minY = tmpBox.min.y;
    });
    if (isFinite(minY)) {
      const liftWorld = Math.max(0, -minY - SINK * this.scale);
      this.finalLift = liftWorld / Math.max(0.01, this.scale);
    }
    this.rig.body.position.y = this.finalLift;
  }

  /** Collapse finished: final pose, no more per-frame transform work. */
  private settle() {
    this.settled = true;
    this.applyPose(1, 0);
    this.freezeMatrices();
    this.rig.root.updateMatrixWorld(true);
    // Points the after-sparks come from: broken parts first, else torso / sockets.
    this.sparkPoints = [];
    for (const slot of SLOTS) {
      const p = this.parts[slot];
      if (p && !p.intact) this.sparkPoints.push(this.rig.socketWorld(slot, new THREE.Vector3()));
    }
    if (!this.sparkPoints.length) {
      this.sparkPoints.push(this.rig.upper.getWorldPosition(new THREE.Vector3()));
      this.sparkPoints.push(this.rig.socketWorld('armL', new THREE.Vector3()));
      this.sparkPoints.push(this.rig.socketWorld('armR', new THREE.Vector3()));
    }
    // Look records are no longer needed (stored parts are darkened directly).
    this.stdRecs.clear();
    this.basicRecs.clear();
    this.glowMeshes = [];
  }

  /** After a part change on a settled wreck: re-rest the body and recompose matrices once. */
  private refreshStatic() {
    this.computeFinalLift();
    this.applyPose(1, 0);
    this.freezeMatrices();
  }

  private updateMarker() {
    let key = '';
    if (this.battery >= 0.5) key = 'battery';
    else if (this.hasLoot()) key = 'scrap';
    if (key) key += this.highlighted ? ':1' : ':0';
    if (key === this.markerKey) return;
    this.markerKey = key;
    this.marker.visible = !!key;
    if (key) this.marker.material = markerMat(this.battery >= 0.5 ? 'battery' : 'scrap', this.highlighted);
  }

  /** Approximate world bounding sphere (for visibility checks). */
  boundingSphere(out: THREE.Sphere): THREE.Sphere {
    out.center.set(this.pos.x, 0.6 * this.scale, this.pos.z);
    out.radius = 2.5 * this.scale;
    return out;
  }

  update(dt: number) {
    if (this.disposed) return;
    this.age += dt;
    if (this.initialBattery < 0) this.initialBattery = this.battery;
    this.updateMarker();
    // Phase 5: wrecks that still hold battery glow cyan at the core (only near the player: cheap)
    if (this.battery >= 0.5) {
      this.glowT -= dt;
      const pp = this.game.player.pos;
      if (this.glowT <= 0 && Math.abs(pp.x - this.pos.x) < 30 && Math.abs(pp.z - this.pos.z) < 30) {
        this.glowT = 0.45 + Math.random() * 0.3;
        this.game.effects.glint(this.corePoint(tmpV), 0x40e0ff, (0.14 + Math.min(0.2, this.battery / 200)) * this.scale, 0.5);
      }
    }
    // Phase 6: armour plates knocked off just before death keep flying / fading
    this.rig.armor.update(dt, this.rig.fx, this.game.world);
    if (this.age > FALL_TIME + BOUNCE_TIME + AFTER_SPARKS_END) return;

    if (!this.settled) {
      const fx = this.game.effects;
      if (this.age < FALL_TIME) {
        const s = this.age / FALL_TIME;
        this.applyPose(s * s, 0);
      } else {
        if (!this.impactDone) {
          this.impactDone = true;
          // Body hits the ground: metal debris, sparks, dust ring.
          tmpV.set(0, 0.35 * this.scale, 0).add(this.pos);
          tmpV.x += Math.sin(this.fallYaw) * 0.9 * this.scale;
          tmpV.z += Math.cos(this.fallYaw) * 0.9 * this.scale;
          fx.debris(tmpV, Math.round(3 + 3 * this.scale), 0x3a3c40, 4);
          fx.sparks(tmpV, 10, 0xffd060, 5);
          fx.flash(tmpV, 0xffc080, 0.35 * this.scale, 0.08);
          fx.ringPulse(tmpV, 0x8a8478, 1.8 * this.scale, 0.45);
        }
        this.applyPose(1, (this.age - FALL_TIME) / BOUNCE_TIME);
      }
      this.applyLook(clamp(this.age / (FALL_TIME + BOUNCE_TIME * 0.5), 0, 1));
      if (this.age >= FALL_TIME + BOUNCE_TIME) {
        this.applyLook(1);
        this.settle();
        this.sparkTimer = 0.2;
      }
      return;
    }

    // Occasional dying sparks / glints for a few seconds.
    this.sparkTimer -= dt;
    if (this.sparkTimer <= 0 && this.sparkPoints.length) {
      this.sparkTimer = 0.35 + Math.random() * 0.6;
      const p = this.sparkPoints[(Math.random() * this.sparkPoints.length) | 0];
      tmpV.copy(p);
      tmpV.y += 0.1;
      const fx = this.game.effects;
      if (Math.random() < 0.7) fx.sparks(tmpV, 2 + ((Math.random() * 3) | 0), 0xffd060, 3);
      else fx.glint(tmpV, 0xff9040, 0.12 * this.scale, 0.25);
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.marker.removeFromParent();
    this.rig.dispose();
    this.stdRecs.clear();
    this.basicRecs.clear();
    this.glowMeshes = [];
    this.sparkPoints = [];
  }
}

/** All wrecks of the current run. */
export class Wrecks {
  list: Wreck[] = [];
  private cleanupTimer = 0;
  private frustum = new THREE.Frustum();
  private projView = new THREE.Matrix4();

  constructor(private game: Game) {}

  /** Turns a dying robot's rig into a wreck. The rig must not be disposed by the robot. */
  fromRobot(init: WreckInit): Wreck {
    const w = new Wreck(this.game, init);
    this.list.push(w);
    return w;
  }

  /**
   * Pre-placed wreck for test scenes: builds its own rig wearing `loadout` and starts collapsed.
   * Every listed part is intact unless listed in `destroyed`.
   */
  spawnPrefab(opts: {
    pos: THREE.Vector3; typeId: string; bodyColor: number; eyeColor: number; scale?: number;
    loadout: Partial<Record<SlotId, string>>; battery: number; scrap: number; fallYaw?: number;
    /** Slots whose part is shown destroyed (scorched, not salvageable). */
    destroyed?: SlotId[];
  }): Wreck {
    const rig = new RobotRig({ bodyColor: opts.bodyColor, eyeColor: opts.eyeColor, scale: opts.scale ?? 1, look: lookFor(opts.typeId, opts.bodyColor, opts.eyeColor) });
    rig.limp = true;
    // Phase 6: pre-placed wrecks look battered (visual armour stage 2-3)
    rig.setDamage(Math.random() < 0.5 ? 0.4 : 0.2);
    const parts: WreckInit['parts'] = {};
    for (const [slot, id] of Object.entries(opts.loadout) as [SlotId, string][]) {
      if (!id) continue;
      rig.setPart(slot, id);
      parts[slot] = { partId: id, intact: !opts.destroyed?.includes(slot) };
    }
    return this.fromRobot({
      rig, pos: opts.pos, typeId: opts.typeId, bodyColor: opts.bodyColor, scale: opts.scale ?? 1,
      battery: opts.battery, scrap: opts.scrap, parts, fallYaw: opts.fallYaw ?? Math.random() * Math.PI * 2, settled: true,
    });
  }

  /** Nearest wreck within `radius` that passes `filter`. */
  nearest(pos: THREE.Vector3, radius: number, filter?: (w: Wreck) => boolean): Wreck | null {
    let best: Wreck | null = null;
    let bestD = radius * radius;
    for (const w of this.list) {
      if (w.sealed) continue; // Phase 8: the final boss wreck is never a target
      const dx = w.pos.x - pos.x, dz = w.pos.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD && (!filter || filter(w))) { bestD = d; best = w; }
    }
    return best;
  }

  inRadius(pos: THREE.Vector3, radius: number): Wreck[] {
    const r2 = radius * radius;
    return this.list.filter((w) => {
      const dx = w.pos.x - pos.x, dz = w.pos.z - pos.z;
      return dx * dx + dz * dz <= r2;
    });
  }

  /** Removes and disposes a wreck. */
  remove(w: Wreck) {
    const i = this.list.indexOf(w);
    if (i >= 0) this.list.splice(i, 1);
    w.dispose();
  }

  update(dt: number) {
    for (const w of this.list) w.update(dt);
    this.cleanupTimer -= dt;
    if (this.cleanupTimer <= 0) {
      this.cleanupTimer = 1;
      if (this.list.length > BALANCE.wreck.softCap) this.cleanup();
    }
  }

  /**
   * Soft-cap cleanup: removes the OLDEST wrecks that are empty, untouched for minCleanupAge and
   * not visible (outside the camera frustum and far from the player). Loot is never removed.
   */
  private cleanup() {
    const g = this.game;
    const cam = g.camera.camera;
    cam.updateMatrixWorld();
    this.projView.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    const now = g.stats.time;
    const player = g.player?.pos;
    const victims: Wreck[] = [];
    let excess = this.list.length - BALANCE.wreck.softCap;
    // list is in creation order: oldest first.
    for (const w of this.list) {
      if (excess <= 0) break;
      if (w.sealed || w.hasLoot() || w.hasReservation()) continue;
      if (now - w.lastTouched < BALANCE.wreck.minCleanupAge) continue;
      if (player && Math.hypot(w.pos.x - player.x, w.pos.z - player.z) <= 25) continue;
      if (this.frustum.intersectsSphere(w.boundingSphere(tmpSphere))) continue;
      victims.push(w);
      excess--;
    }
    for (const w of victims) this.remove(w);
  }

  clear() {
    for (const w of this.list) w.dispose();
    this.list = [];
    this.cleanupTimer = 0;
  }
}
