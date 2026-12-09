import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { PARTS } from '../config/parts';
import { buildPartModel } from '../robot/partModels';
import { CORE_PICKUP_SCALE } from '../robot/models/cores';
import type { PartSkin } from '../robot/contract';
import { disposeObject, mesh, stdMat } from '../core/utils';
import { resolveCircle } from '../core/collision';
import type { Game } from './game';
import type { Combatant } from './combat';

/** A real part lying on the ground. Installing it removes it; removing a part creates one. */
export class PartPickup {
  readonly group = new THREE.Group();
  private ring: THREE.Mesh;
  private ringMat: THREE.MeshBasicMaterial;
  private model: THREE.Group;
  private vy = 0;
  private t = Math.random() * 10;
  highlighted = false;
  /** Phase 8: game time it was dropped (boss checkpoint cleanup). */
  born = 0;
  /** Phase 4: who is installing / grabbing this pickup (one owner at a time; player or NPC). */
  reservedBy: Combatant | null = null;
  /** Horizontal velocity while flying (emergency ejection). */
  readonly vel = new THREE.Vector3();
  /** True while still in the air (not interactable yet). */
  get flying() { return this.vy !== 0 || this.group.position.y > 0; }
  /** True while someone alive holds the reservation. */
  get reserved() { return !!this.reservedBy && this.reservedBy.alive; }

  constructor(readonly partId: string, readonly pos: THREE.Vector3, hop = false, readonly skin: PartSkin | null = null) {
    const def = PARTS[partId];
    const m = buildPartModel(def, skin ? { look: skin.look, side: 1 } : undefined);
    if (def.slotType === 'core') m.object.scale.multiplyScalar(CORE_PICKUP_SCALE);
    this.model = m.object;
    // lay the part on its side
    this.model.rotation.set(0, 0, Math.PI / 2);
    if (def.slotType === 'extra') this.model.rotation.set(-Math.PI / 2, 0, 0);
    const holder = new THREE.Group();
    holder.add(this.model);
    holder.position.y = 0.35;
    this.model.position.x = def.slotType === 'arm' && !def.held ? 0.6 : 0;
    if (def.held) this.model.rotation.set(0, 0, 0);
    this.group.add(holder);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: def.visual.accent, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false,
    });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 32), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.group.add(this.ring);
    this.group.position.copy(pos);
    if (hop) {
      this.group.position.y = 1.2;
      this.vy = 4;
    }
  }

  get def() { return PARTS[this.partId]; }

  update(dt: number) {
    this.t += dt;
    if (this.vel.lengthSq() > 1e-4) {
      this.group.position.addScaledVector(this.vel, dt);
      // slide to a stop once on the ground
      if (this.group.position.y <= 0) this.vel.multiplyScalar(Math.exp(-10 * dt));
    }
    if (this.vy !== 0 || this.group.position.y > 0) {
      this.vy -= 20 * dt;
      this.group.position.y += this.vy * dt;
      if (this.group.position.y <= 0) {
        this.group.position.y = 0;
        this.vy = 0;
      }
    }
    this.model.parent!.rotation.y += dt * 0.6;
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 4);
    this.ringMat.opacity = this.highlighted ? 0.75 + 0.25 * pulse : 0.3 + 0.2 * pulse;
    this.ring.scale.setScalar(this.highlighted ? 1.1 + 0.08 * pulse : 1);
  }

  dispose() {
    this.group.removeFromParent();
    disposeObject(this.group);
  }
}

/** Battery cells and steel scrap: absorbed automatically by walking near. */
export class Resource {
  readonly group = new THREE.Group();
  vel = new THREE.Vector3();
  t = Math.random() * 10;
  /** Phase 8: game time it appeared (boss checkpoint cleanup). */
  born = 0;
  constructor(readonly kind: 'battery' | 'steel', readonly amount: number, readonly pos: THREE.Vector3, readonly big: boolean) {
    if (kind === 'battery') {
      const s = big ? 1.4 : 1;
      const mat = stdMat(0x0a2a35, { emissive: 0x40e0ff, emissiveIntensity: 1.3 });
      const cap = stdMat(0x30343a);
      const g = new THREE.Group();
      g.add(mesh(new THREE.CylinderGeometry(0.16 * s, 0.16 * s, 0.45 * s, 10), mat, 0, 0, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.17 * s, 0.17 * s, 0.07 * s, 10), cap, 0, 0.25 * s, 0));
      g.add(mesh(new THREE.CylinderGeometry(0.17 * s, 0.17 * s, 0.07 * s, 10), cap, 0, -0.25 * s, 0));
      g.position.y = 0.55;
      this.group.add(g);
    } else {
      const mat = stdMat(0x9aa0a8, { metalness: 0.8, roughness: 0.4 });
      const n = this.big ? 5 : 3;
      for (let i = 0; i < n; i++) {
        const b = mesh(new THREE.BoxGeometry(0.25 + Math.random() * 0.3, 0.08, 0.15 + Math.random() * 0.2), mat,
          (Math.random() - 0.5) * 0.6, 0.1 + i * 0.07, (Math.random() - 0.5) * 0.6);
        b.rotation.y = Math.random() * Math.PI;
        this.group.add(b);
      }
    }
    this.group.position.copy(pos);
  }
}

export class Pickups {
  parts: PartPickup[] = [];
  private resources: Resource[] = [];

  constructor(private game: Game) {}

  /**
   * @param vel Phase 4: horizontal launch velocity (emergency ejection). The part flies, lands,
   *            slides to a stop and is pushed out of terrain every step until it settles.
   */
  addPart(partId: string, pos: THREE.Vector3, hop = true, vel?: THREE.Vector3, lift = 1.2, skin: PartSkin | null = null) {
    const p = new PartPickup(partId, new THREE.Vector3(pos.x, 0, pos.z), hop, skin);
    if (hop) p.group.position.y = lift;
    if (vel) p.vel.set(vel.x, 0, vel.z);
    // keep it out of walls
    resolveCircle(p.group.position, 0.6, this.game.obstacles);
    p.pos.set(p.group.position.x, 0, p.group.position.z);
    this.game.world.add(p.group);
    p.born = this.game.stats.time;
    this.parts.push(p);
    return p;
  }

  /** Claim a ground part for an install / grab. Fails if gone or claimed by someone else alive. */
  reservePart(p: PartPickup, by: Combatant): boolean {
    if (!this.parts.includes(p) || p.flying) return false;
    if (p.reserved && p.reservedBy !== by) return false;
    p.reservedBy = by;
    return true;
  }

  releasePart(p: PartPickup, by: Combatant) {
    if (p.reservedBy === by) p.reservedBy = null;
  }

  /** Removes a ground part if `by` may take it (unclaimed or claimed by `by`). Atomic. */
  takePart(p: PartPickup, by: Combatant): boolean {
    if (!this.parts.includes(p)) return false;
    if (p.reserved && p.reservedBy !== by) return false;
    this.removePart(p);
    return true;
  }

  /** Ground parts within `radius` (NPC foraging). */
  partsNear(pos: THREE.Vector3, radius: number): PartPickup[] {
    const r2 = radius * radius;
    return this.parts.filter((p) => !p.flying && p.group.position.distanceToSquared(pos) <= r2);
  }

  removePart(p: PartPickup) {
    const i = this.parts.indexOf(p);
    if (i >= 0) this.parts.splice(i, 1);
    p.dispose();
  }

  addResource(kind: 'battery' | 'steel', amount: number, pos: THREE.Vector3, scatter = true, big = false): Resource {
    const r = new Resource(kind, amount, new THREE.Vector3(pos.x, 0, pos.z), big);
    if (scatter) {
      const a = Math.random() * Math.PI * 2;
      r.vel.set(Math.cos(a) * 2.5, 5, Math.sin(a) * 2.5);
      r.group.position.y = 0.8;
    }
    r.born = this.game.stats.time;
    this.game.world.add(r.group);
    this.resources.push(r);
    return r;
  }

  /** Nearest ground resource of `kind` (for NPC foraging). */
  nearestResource(pos: THREE.Vector3, radius: number, kind: 'battery' | 'steel'): Resource | null {
    let best: Resource | null = null;
    let bestD = radius * radius;
    for (const r of this.resources) {
      if (r.kind !== kind || r.vel.y > 0) continue;
      const dx = r.group.position.x - pos.x, dz = r.group.position.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = r; }
    }
    return best;
  }

  /** True while `r` still lies on the map. */
  hasResource(r: Resource) {
    return this.resources.includes(r);
  }

  /** NPC absorbs a ground resource: removes it atomically and returns its amount (0 if already gone). */
  claimResource(r: Resource): number {
    const i = this.resources.indexOf(r);
    if (i < 0) return 0;
    this.resources.splice(i, 1);
    this.game.effects.ringPulse(r.group.position, r.kind === 'battery' ? 0x40e0ff : 0xc0c8d0, 1.5);
    r.group.removeFromParent();
    disposeObject(r.group);
    return r.amount;
  }

  /**
   * Phase 8 boss checkpoint: removes parts / resources that appeared after `since` within `radius`
   * of (x, z) (parts: anywhere), so a restored player can't keep both the item and its copy.
   */
  removeSince(since: number, x: number, z: number, radius: number) {
    const r2 = radius * radius;
    for (const p of [...this.parts]) if (p.born > since) this.removePart(p);
    for (const r of [...this.resources]) {
      if (r.born <= since) continue;
      const dx = r.group.position.x - x, dz = r.group.position.z - z;
      if (dx * dx + dz * dz > r2) continue;
      this.resources.splice(this.resources.indexOf(r), 1);
      r.group.removeFromParent();
      disposeObject(r.group);
    }
  }

  /** Number of ground resources of a kind (ecosystem supply cap). */
  countResources(kind: 'battery' | 'steel') {
    return this.resources.reduce((n, r) => n + (r.kind === kind ? 1 : 0), 0);
  }

  nearestPart(pos: THREE.Vector3, radius: number): PartPickup | null {
    let best: PartPickup | null = null;
    let bestD = radius * radius;
    for (const p of this.parts) {
      if (p.reserved || p.flying) continue;
      const dx = p.group.position.x - pos.x, dz = p.group.position.z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  update(dt: number) {
    const player = this.game.player;
    const P = BALANCE.pickups;
    for (const p of this.parts) {
      const wasFlying = p.flying || p.vel.lengthSq() > 1e-4;
      const wasAir = p.flying;
      p.update(dt);
      if (wasAir && !p.flying) this.game.audio.playAt('heavyFall', p.group.position, 0.05, 0.8); // Phase 10A: part lands
      if (wasFlying) {
        // keep ejected parts out of walls and inside the map
        const gp = p.group.position;
        const hit = resolveCircle(gp, 0.5, this.game.obstacles, (b) => b.kind !== 'gap');
        if (hit) p.vel.multiplyScalar(0.3);
        p.pos.set(gp.x, 0, gp.z);
      }
    }

    for (let i = this.resources.length - 1; i >= 0; i--) {
      const r = this.resources[i];
      const gp = r.group.position;
      r.t += dt;
      // toss physics
      if (r.vel.lengthSq() > 0 || gp.y > 0) {
        r.vel.y -= 20 * dt;
        gp.addScaledVector(r.vel, dt);
        if (gp.y <= 0) { gp.y = 0; r.vel.set(0, 0, 0); }
        resolveCircle(gp, 0.3, this.game.obstacles);
      }
      r.group.rotation.y += dt * 1.5;
      if (r.kind === 'battery') r.group.children[0].position.y = 0.55 + Math.sin(r.t * 3) * 0.08;

      if (!player.alive || r.vel.y > 0) continue;
      const dx = player.pos.x - gp.x, dz = player.pos.z - gp.z;
      const d = Math.hypot(dx, dz);
      if (d < P.absorbRadius) {
        if (r.kind === 'battery') player.addBattery(r.amount);
        else player.addSteel(r.amount);
        this.game.effects.ringPulse(gp, r.kind === 'battery' ? 0x40e0ff : 0xc0c8d0, 1.5);
        r.group.removeFromParent();
        disposeObject(r.group);
        this.resources.splice(i, 1);
      } else if (d < P.magnetRadius) {
        const k = (P.magnetSpeed * dt) / d;
        gp.x += dx * Math.min(1, k);
        gp.z += dz * Math.min(1, k);
      }
    }
  }

  clear() {
    for (const p of this.parts) p.dispose();
    for (const r of this.resources) { r.group.removeFromParent(); disposeObject(r.group); }
    this.parts = [];
    this.resources = [];
  }
}
