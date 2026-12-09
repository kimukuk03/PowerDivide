import * as THREE from 'three';
import { PARTS, type BackStats } from '../config/parts';
import { boxAtPoint, raycastBoxes } from '../core/collision';
import { angleDiff, clamp, yawOf } from '../core/utils';
import type { RobotRig } from '../robot/rig';
import { isHostile, type Combatant } from './combat';
import type { Game } from './game';

/**
 * Phase 6.1 back attachments (slot 'extra'), shared by the player and NPCs. Exactly four kinds:
 *  - autogun   shoulder turret: auto-aims at robots that are fighting its owner, weak assist fire, heats up.
 *  - shieldArm folding shield: swings to the side / back a threat is on, blocks hits from where the
 *              shield actually is (arms stay free).
 *  - maint     twin service arms: faster wreck repair / grafts (owner reads repairMul / installMul).
 *  - harpoon   [Q] cabled spear: light robots are reeled in, heavy ones drag the owner to them;
 *              reel time is capped so bosses can never be dragged around.
 * The visual side is the rig's back model driven by `rig.backDrive` (robot/models/backParts.ts).
 */
export interface BackOwner extends Combatant {
  readonly rig: RobotRig;
  /** Facing of the upper body (world yaw) - back drive yaws are relative to it. */
  readonly bodyYaw: number;
  /** Battery spend (owner applies its own multipliers). */
  spendBack(n: number): void;
  /** Weapon cooling x (core). */
  coolMul(): number;
  /** Who the turret may shoot right now (null = nobody). */
  backTarget(range: number): Combatant | null;
  /** Moves the owner by (dx, dz) with collision (harpoon drag). */
  displace(dx: number, dz: number): void;
}

/** Harpoon victims: can be dragged and briefly stunned. */
export interface Pullable extends Combatant {
  displace(dx: number, dz: number): void;
  stun?(t: number): void;
}

type HarpoonState = 'idle' | 'fly' | 'reel' | 'back';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

let cableGeo: THREE.BoxGeometry | null = null;
let headGeo: THREE.ConeGeometry | null = null;
let cableMat: THREE.MeshStandardMaterial | null = null;
let headMat: THREE.MeshStandardMaterial | null = null;

export class BackSystem {
  partId: string | null = null;
  stats: BackStats | null = null;
  // autogun
  heat = 0;
  lock = 0;
  private sinceShot = 9;
  private gunCd = 0;
  private gunTarget: Combatant | null = null;
  private retargetT = 0;
  // shield
  private threatYaw: number | null = null;
  private threatT = 0;
  // maint
  /** Set by the owner while repairing / grafting (arms animate). */
  working = false;
  // harpoon
  hState: HarpoonState = 'idle';
  hCd = 0;
  private hPos = new THREE.Vector3();
  private hVel = new THREE.Vector3();
  private hT = 0;
  private hTravel = 0;
  private hTarget: Pullable | null = null;
  private cable: THREE.Mesh | null = null;
  private head: THREE.Mesh | null = null;

  constructor(private game: Game, private owner: BackOwner) {}

  setPart(partId: string | null) {
    if (partId === this.partId) return;
    this.partId = partId;
    this.stats = partId ? PARTS[partId].back ?? null : null;
    this.heat = 0;
    this.lock = 0;
    this.gunTarget = null;
    this.endHarpoon();
    this.hCd = 0;
    this.owner.rig.setHeat('extra', null);
    const d = this.owner.rig.backDrive;
    d.yaw = null;
    d.deploy = 0;
    d.work = 0;
    d.out = false;
  }

  get kind() { return this.stats?.kind ?? null; }
  get repairMul() { return this.stats?.maint?.repairMul ?? 1; }
  get installMul() { return this.stats?.maint?.installMul ?? 1; }
  /** Harpoon ready 0..1 (HUD). */
  harpoonReady01() {
    const h = this.stats?.harpoon;
    if (!h) return 0;
    if (this.hState !== 'idle') return 0;
    return clamp(1 - this.hCd / h.cooldown, 0, 1);
  }

  /** A hit arrived (attacker -> owner direction): remembers the threat side for the shield. */
  noteHit(dir: THREE.Vector3) {
    if (dir.lengthSq() < 1e-6) return;
    this.threatYaw = yawOf(-dir.x, -dir.z);
    this.threatT = 2.5;
  }

  /**
   * Shield arm block: returns the damage factor (1 = not blocked). The shield covers its arc around
   * its CURRENT yaw (it has to swing there first).
   */
  blockFactor(dir: THREE.Vector3): number {
    const s = this.stats?.shieldArm;
    const d = this.owner.rig.backDrive;
    if (!s || d.deploy < 0.7 || d.yaw === null || dir.lengthSq() < 1e-6) return 1;
    const attackerRel = angleDiff(this.owner.bodyYaw, yawOf(-dir.x, -dir.z));
    if (Math.abs(angleDiff(d.yaw, attackerRel)) > THREE.MathUtils.degToRad(s.arcDeg) / 2) return 1;
    d.since = 0;
    return 1 - s.reduction;
  }

  /** Fires the harpoon toward `aim` (world). Returns false if not possible now. */
  fireHarpoon(aim: THREE.Vector3): boolean {
    const h = this.stats?.harpoon;
    if (!h || this.hState !== 'idle' || this.hCd > 0) return false;
    const rig = this.owner.rig;
    rig.muzzleWorld('extra', this.hPos);
    _a.set(aim.x - this.hPos.x, 0, aim.z - this.hPos.z);
    if (_a.lengthSq() < 0.25) _a.set(Math.sin(this.owner.bodyYaw), 0, Math.cos(this.owner.bodyYaw));
    this.hVel.copy(_a.normalize()).multiplyScalar(h.speed);
    this.hState = 'fly';
    this.hT = 0;
    this.hTravel = 0;
    this.hTarget = null;
    this.hCd = h.cooldown;
    this.owner.spendBack(h.energy);
    rig.backDrive.out = true;
    rig.backDrive.since = 0;
    this.ensureMeshes();
    this.game.audio.play('harpoon', 0.05, this.vol());
    this.game.effects.muzzleFlash(this.hPos, _a, 0.8);
    return true;
  }

  update(dt: number, overdrive: boolean) {
    const s = this.stats;
    const d = this.owner.rig.backDrive;
    this.hCd -= dt;
    this.threatT -= dt;
    if (!s || !this.owner.alive) { this.endHarpoon(); return; }
    switch (s.kind) {
      case 'autogun': this.updateGun(dt, overdrive); break;
      case 'shieldArm': this.updateShield(dt); break;
      case 'maint':
        d.deploy = clamp(d.deploy + (this.working ? dt : -dt) * 3, 0, 1);
        d.work = this.working ? (d.work + dt * (overdrive ? 2.6 : 2)) % 1 : 0;
        d.yaw = null;
        break;
      case 'harpoon': this.updateHarpoon(dt); break;
    }
  }

  // ------------------------------------------------------------------ autogun
  private updateGun(dt: number, overdrive: boolean) {
    const g = this.stats!.autogun!;
    const d = this.owner.rig.backDrive;
    this.sinceShot += dt;
    this.gunCd -= dt;
    if (this.lock > 0) this.lock -= dt;
    if (this.sinceShot > g.heat.coolDelay || this.lock > 0) this.heat = Math.max(0, this.heat - g.heat.cool * this.owner.coolMul() * dt);
    this.retargetT -= dt;
    if (this.retargetT <= 0 || (this.gunTarget && !this.gunTarget.alive)) {
      this.retargetT = 0.25;
      this.gunTarget = this.owner.backTarget(g.range);
    }
    const t = this.gunTarget;
    let want: number | null = null;
    if (t) {
      const rel = angleDiff(this.owner.bodyYaw, yawOf(t.pos.x - this.owner.pos.x, t.pos.z - this.owner.pos.z));
      want = rel;
    }
    const cur = d.yaw ?? 0;
    const goal = want ?? 0;
    const step = g.turnRate * dt;
    const diff = angleDiff(cur, goal);
    d.yaw = cur + clamp(diff, -step, step);
    d.deploy = clamp(d.deploy + (t ? dt : -dt) * 4, 0, 1);
    this.owner.rig.setHeat('extra', { heat: this.heat, overheated: this.lock > 0 });
    if (!t || Math.abs(angleDiff(d.yaw, goal)) > 0.18 || this.gunCd > 0 || this.lock > 0) return;
    this.gunCd = g.interval / (overdrive ? 1.25 : 1);
    this.sinceShot = 0;
    d.since = 0;
    const rig = this.owner.rig;
    rig.muzzleWorld('extra', _a);
    const world = this.owner.bodyYaw + d.yaw + THREE.MathUtils.degToRad(g.spreadDeg) * (Math.random() - 0.5);
    _b.set(Math.sin(world), 0, Math.cos(world));
    this.game.projectiles.spawn(this.owner.isPlayer ? 'player' : 'enemy', _a, _b, g.speed, g.damage, g.range + 2, 0.3, {
      look: 'rivet', tracer: true, source: this.owner,
    });
    this.owner.spendBack(g.energy);
    const near = this.vol();
    if (near > 0.05) {
      this.game.effects.muzzleFlash(_a, _b, 0.5);
      this.game.audio.play('turret', 0.04, near);
    }
    this.heat += g.heat.perShot * (overdrive ? 1.5 : 1);
    if (this.heat >= 1) {
      this.heat = 1;
      this.lock = g.heat.lockout;
      if (near > 0.05) {
        this.game.effects.smoke(_a, 4, 0.2, 0x9a958c, 1, 0.5);
        this.game.audio.play('overheat', 0.3, near * 0.6);
      }
    }
  }

  // ------------------------------------------------------------------ shield arm
  private updateShield(dt: number) {
    const s = this.stats!.shieldArm!;
    const d = this.owner.rig.backDrive;
    // threat: last hit side, else the robot attacking us
    let threat: number | null = this.threatT > 0 ? this.threatYaw : null;
    if (threat === null) {
      const t = this.owner.backTarget(14);
      if (t) threat = yawOf(t.pos.x - this.owner.pos.x, t.pos.z - this.owner.pos.z);
    }
    let want: number;
    if (threat === null) want = Math.PI; // covers the back while idle
    else {
      const rel = angleDiff(this.owner.bodyYaw, threat);
      // the arms cover the front: the shield takes the side / back the threat is on
      const front = THREE.MathUtils.degToRad(50);
      want = Math.abs(rel) < front ? Math.sign(rel || 1) * front * 1.6 : rel;
    }
    const deployed = threat !== null;
    d.deploy = clamp(d.deploy + (deployed ? dt / s.deployTime : -dt / (s.deployTime * 2)), 0, 1);
    const cur = d.yaw ?? Math.PI;
    const step = s.turnRate * dt;
    d.yaw = cur + clamp(angleDiff(cur, want), -step, step);
    if (d.deploy > 0.3) this.owner.spendBack(s.energyPerSec * dt);
  }

  // ------------------------------------------------------------------ harpoon
  private updateHarpoon(dt: number) {
    const h = this.stats!.harpoon!;
    const d = this.owner.rig.backDrive;
    const st = this.hState;
    if (st === 'idle') { d.out = false; d.work = 0; return; }
    const rig = this.owner.rig;
    const g = this.game;
    rig.muzzleWorld('extra', _a);
    if (st === 'fly') {
      const stepLen = this.hVel.length() * dt;
      const n = Math.max(1, Math.ceil(stepLen / 0.4));
      for (let i = 0; i < n && this.hState === 'fly'; i++) {
        this.hPos.addScaledVector(this.hVel, dt / n);
        this.hTravel += stepLen / n;
        if (boxAtPoint(this.hPos.x, this.hPos.y, this.hPos.z, g.obstacles)) {
          g.effects.sparks(this.hPos, 6, 0xffd080, 4);
          this.hState = 'back';
          break;
        }
        for (const r of g.robots()) {
          if (!isHostile(this.owner, r) || !r.hitTest(this.hPos, 0.3)) continue;
          this.hTarget = r as unknown as Pullable;
          this.hState = 'reel';
          this.hT = 0;
          _b.copy(this.hVel).setY(0).normalize();
          r.takeDamage(h.damage, _b, 0, this.owner, { kind: 'bullet', point: this.hPos.clone() });
          (r as unknown as Pullable).stun?.(h.stun * (r.mass() < this.owner.mass() ? 1 : 0.3));
          g.effects.sparks(this.hPos, 10, 0xffc060, 6);
          g.audio.play('heavyHit', 0.05, this.vol());
          g.audio.play('cableLink', 0.05, this.vol()); // Phase 10A: hook bites, cable snaps taut
          break;
        }
        if (this.hState === 'fly' && this.hTravel > h.range) this.hState = 'back';
      }
    } else if (st === 'reel') {
      const t = this.hTarget;
      this.hT += dt;
      if (!t || !t.alive || this.hT > h.maxPull) this.hState = 'back';
      else {
        const dx = this.owner.pos.x - t.pos.x, dz = this.owner.pos.z - t.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= h.stopDist + t.radius + this.owner.radius - 0.6) this.hState = 'back';
        else {
          // mass ratio decides who moves: light targets fly in, heavy ones drag the owner
          const ratio = t.mass() / Math.max(1, this.owner.mass());
          const speed = h.pullSpeed * dt;
          const ux = dx / dist, uz = dz / dist;
          if (ratio < 0.85) t.displace(ux * speed * clamp(1 / Math.max(ratio, 0.4), 1, 1.4), uz * speed * clamp(1 / Math.max(ratio, 0.4), 1, 1.4));
          else if (ratio > 1.25) this.owner.displace(-ux * speed * 0.85, -uz * speed * 0.85);
          else {
            t.displace(ux * speed * 0.5, uz * speed * 0.5);
            this.owner.displace(-ux * speed * 0.5, -uz * speed * 0.5);
          }
          this.hPos.set(t.pos.x, t.height * 0.5 + t.airborne, t.pos.z);
          d.work = (d.work + dt * 3) % 1;
          if (Math.random() < 0.3) g.audio.play('reel', 0.07, this.vol() * 0.7);
        }
      }
    } else if (st === 'back') {
      _b.copy(_a).sub(this.hPos);
      const len = _b.length();
      const step = 40 * dt;
      if (len <= step) { this.endHarpoon(); return; }
      this.hPos.addScaledVector(_b, step / len);
    }
    // line visibility check (cable cut by walls while reeling)
    if (this.hState === 'reel') {
      _b.set(this.hPos.x - _a.x, 0, this.hPos.z - _a.z);
      const len = _b.length();
      if (len > 0.5 && raycastBoxes(_a.x, 1.7, _a.z, _b.x / len, _b.z / len, len - 0.6, g.obstacles).box) this.hState = 'back';
    }
    this.drawCable(_a);
  }

  private ensureMeshes() {
    if (!cableGeo) {
      cableGeo = new THREE.BoxGeometry(0.035, 0.035, 1).translate(0, 0, 0.5);
      headGeo = new THREE.ConeGeometry(0.09, 0.32, 6).rotateX(Math.PI / 2);
      cableMat = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.6, metalness: 0.6 });
      headMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.35, metalness: 0.9, emissive: 0x401808 });
    }
    if (!this.cable) {
      this.cable = new THREE.Mesh(cableGeo, cableMat!);
      this.head = new THREE.Mesh(headGeo!, headMat!);
      this.cable.userData.sharedResources = this.head.userData.sharedResources = true;
      this.cable.castShadow = false;
      this.game.world.add(this.cable, this.head);
    }
    this.cable.visible = this.head!.visible = true;
  }

  private drawCable(from: THREE.Vector3) {
    if (!this.cable || !this.head) return;
    const len = from.distanceTo(this.hPos);
    this.cable.position.copy(from);
    this.cable.scale.set(1, 1, Math.max(0.01, len));
    this.cable.lookAt(this.hPos);
    this.head.position.copy(this.hPos);
    if (len > 0.01) this.head.lookAt(_c.copy(this.hPos).sub(from).normalize().add(this.hPos));
  }

  private endHarpoon() {
    this.hState = 'idle';
    this.hTarget = null;
    if (this.cable) this.cable.visible = false;
    if (this.head) this.head.visible = false;
    const d = this.owner.rig.backDrive;
    d.out = false;
  }

  /** Sound / effect volume by distance to the player. */
  private vol() {
    const p = this.game.player;
    if (this.owner.isPlayer) return 1;
    const dd = Math.hypot(p.pos.x - this.owner.pos.x, p.pos.z - this.owner.pos.z);
    return dd > 30 ? 0 : 1 - dd / 30;
  }

  dispose() {
    this.cable?.removeFromParent();
    this.head?.removeFromParent();
    this.cable = this.head = null;
  }
}
