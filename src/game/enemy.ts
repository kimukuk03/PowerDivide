import * as THREE from 'three';
import { ENEMIES, type EnemyAttack, type EnemyDef } from '../config/enemies';
import { PARTS, type SlotId } from '../config/parts';
import { RobotRig, armAngle, REST_ANGLE } from '../robot/rig';
import { resolveCircle } from '../core/collision';
import { groundBlocks } from './locomotion';
import { angleDiff, clamp, damp, yawOf } from '../core/utils';
import type { Game } from './game';

type State = 'idle' | 'chase' | 'windup' | 'recover' | 'return';

const tmp = new THREE.Vector3();

export class Enemy {
  readonly def: EnemyDef;
  readonly rig: RobotRig;
  readonly pos: THREE.Vector3;
  readonly home: THREE.Vector3;
  private vel = new THREE.Vector3();
  private knock = new THREE.Vector3();
  hp: number;
  alive = true;
  private state: State = 'idle';
  private stateT = 0;
  private aggro = false;
  private facing = Math.random() * Math.PI * 2;
  private moveYaw = this.facing;
  private cooldowns: number[];
  private current: EnemyAttack | null = null;
  private burstLeft = 0;
  private burstT = 0;
  private sinceStrike: Record<'armL' | 'armR', number> = { armL: 9, armR: 9 };
  private strafeDir = Math.random() < 0.5 ? 1 : -1;
  private strafeT = 0;
  private stuckT = 0;
  // telegraph visuals
  private teleCone: THREE.Mesh;
  private teleLine: THREE.Mesh;
  private hpBar: THREE.Group;
  private hpFill: THREE.Mesh;
  private hpShowT = 0;
  /** Seconds of immunity to repeated tracked-ram hits. */
  ramImmune = 0;

  constructor(private game: Game, type: string, x: number, z: number) {
    this.def = ENEMIES[type];
    this.hp = this.def.hp;
    this.pos = new THREE.Vector3(x, 0, z);
    this.home = this.pos.clone();
    this.cooldowns = this.def.attacks.map(() => 0.5 + Math.random());
    this.rig = new RobotRig({ bodyColor: this.def.bodyColor, eyeColor: this.def.eyeColor, scale: this.def.scale });
    for (const slot of ['armL', 'armR', 'extra', 'legs'] as SlotId[]) this.rig.setPart(slot, this.def.parts[slot] ?? null);
    this.rig.root.position.copy(this.pos);
    game.world.add(this.rig.root);

    // Telegraph: red cone on the ground for melee, aim laser for ranged.
    const melee = this.def.attacks.find((a) => a.kind === 'melee');
    const arc = THREE.MathUtils.degToRad(melee?.arcDeg ?? 90);
    const coneGeo = new THREE.CircleGeometry(1, 24, Math.PI / 2 - arc / 2, arc);
    this.teleCone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    this.teleCone.rotation.x = -Math.PI / 2;
    this.teleCone.visible = false;
    game.world.add(this.teleCone);
    this.teleLine = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.8 }));
    this.teleLine.visible = false;
    game.world.add(this.teleLine);

    // HP bar (shown after taking damage)
    this.hpBar = new THREE.Group();
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.14), new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false }));
    this.hpFill = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 0.1), new THREE.MeshBasicMaterial({ color: 0xff5040, depthTest: false }));
    this.hpFill.position.z = 0.001;
    bg.renderOrder = 10; this.hpFill.renderOrder = 11;
    this.hpBar.add(bg, this.hpFill);
    this.hpBar.visible = false;
    game.world.add(this.hpBar);
  }

  get radius() { return this.def.radius; }
  get height() { return 2.3 * this.def.scale; }

  hitTest(p: THREE.Vector3, r: number) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const rr = this.radius + r;
    return dx * dx + dz * dz < rr * rr && p.y >= 0 && p.y <= this.height;
  }

  takeDamage(amount: number, dir: THREE.Vector3, knockback: number) {
    if (!this.alive) return;
    this.hp -= amount;
    this.rig.flash = 1;
    this.aggro = true;
    this.hpShowT = 4;
    // heavier robots get pushed less
    this.knock.addScaledVector(dir, knockback / this.def.scale);
    if (this.hp <= 0) this.die();
  }

  private die() {
    this.alive = false;
    const g = this.game;
    const center = this.pos.clone().setY(1.2 * this.def.scale);
    g.effects.debris(center, Math.round(10 * this.def.scale), this.def.bodyColor, 7);
    g.effects.debris(center, 5, 0x3a3c40, 6);
    g.effects.sparks(center, 24, 0xffd060, 10);
    g.effects.flash(center, 0xffe0a0, 1.0 * this.def.scale, 0.12);
    g.effects.ringPulse(this.pos, 0xffa040, 3 * this.def.scale, 0.5);
    g.camera.addShake(0.25 * this.def.scale);
    g.stats.kills++;

    // Drops: battery cells, steel, and the parts it was actually wearing.
    const d = this.def.drops;
    const cells = Math.max(1, Math.round(d.battery / 15));
    for (let i = 0; i < cells; i++) g.pickups.addResource('battery', d.battery / cells, this.pos);
    if (d.steel > 0) g.pickups.addResource('steel', d.steel, this.pos);
    for (const drop of d.parts) {
      const id = this.def.parts[drop.slot];
      if (!id || !PARTS[id]?.droppable || Math.random() > drop.chance) continue;
      const a = Math.random() * Math.PI * 2;
      g.pickups.addPart(id, tmp.set(this.pos.x + Math.cos(a) * 1.2, 0, this.pos.z + Math.sin(a) * 1.2));
    }
    this.dispose();
  }

  update(dt: number) {
    if (!this.alive) return;
    const g = this.game;
    const player = g.player;
    const toP = tmp.set(player.pos.x - this.pos.x, 0, player.pos.z - this.pos.z);
    const dist = toP.length();
    const yawToPlayer = yawOf(toP.x, toP.z);
    this.stateT += dt;
    this.ramImmune -= dt;
    for (let i = 0; i < this.cooldowns.length; i++) this.cooldowns[i] -= dt;
    this.sinceStrike.armL += dt;
    this.sinceStrike.armR += dt;

    // aggro / leash
    const fromHome = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    if (!player.alive) this.aggro = false;
    else if (dist < this.def.aggroRange) this.aggro = true;
    if (this.def.leashRadius && fromHome > this.def.leashRadius && this.state !== 'windup') {
      this.aggro = false;
      this.state = 'return';
    }
    if (this.state === 'return' && fromHome < 2) this.state = 'idle';
    if (this.aggro && (this.state === 'idle' || (this.state === 'return' && dist < this.def.aggroRange * 0.6 && fromHome < (this.def.leashRadius ?? 1e9) * 0.8))) {
      this.state = 'chase';
    }

    const wantMove = new THREE.Vector3();
    let speedMul = 1;

    switch (this.state) {
      case 'idle':
        this.facing += Math.sin(this.stateT * 0.7) * dt * 0.3;
        break;
      case 'return': {
        wantMove.set(this.home.x - this.pos.x, 0, this.home.z - this.pos.z).normalize();
        // regenerate slowly while walking home
        this.hp = Math.min(this.def.hp, this.hp + this.def.hp * 0.1 * dt);
        break;
      }
      case 'chase': {
        if (!this.aggro) { this.state = 'idle'; break; }
        this.facing = yawToPlayer;
        // pick an attack
        for (let i = 0; i < this.def.attacks.length; i++) {
          const a = this.def.attacks[i];
          if (this.cooldowns[i] > 0) continue;
          const reach = a.kind === 'melee' ? a.range * this.def.scale * 0.5 + player.radius + this.radius * 0.5 : a.range;
          if (dist <= reach && (a.kind === 'melee' || this.hasLineOfSight())) {
            this.startAttack(i);
            break;
          }
        }
        if (this.state !== 'chase') break;
        const pr = this.def.preferredRange;
        const toward = toP.clone().normalize();
        if (pr) {
          if (dist > pr[1] || !this.hasLineOfSight()) wantMove.copy(toward);
          else if (dist < pr[0]) wantMove.copy(toward).negate();
          else {
            this.strafeT -= dt;
            if (this.strafeT <= 0) { this.strafeDir *= -1; this.strafeT = 1.5 + Math.random() * 1.5; }
            wantMove.set(-toward.z * this.strafeDir, 0, toward.x * this.strafeDir);
            speedMul = 0.5;
          }
        } else {
          const stop = this.meleeRange() * 0.6 + player.radius;
          if (dist > stop) wantMove.copy(toward);
        }
        break;
      }
      case 'windup': {
        const a = this.current!;
        const frac = clamp(this.stateT / a.windup, 0, 1);
        // Melee locks its direction at 60% of the windup so the player can dodge.
        if (a.kind === 'ranged' || frac < 0.6) this.facing = yawToPlayer;
        this.rig.telegraph[a.slot] = frac;
        this.updateTelegraph(a, frac);
        if (this.stateT >= a.windup) this.execute(a);
        break;
      }
      case 'recover': {
        const a = this.current;
        if (a && this.burstLeft > 0) {
          this.burstT -= dt;
          if (this.burstT <= 0) this.fire(a);
        }
        if (this.stateT > 0.45 && this.burstLeft <= 0) {
          this.state = this.aggro ? 'chase' : 'idle';
          this.current = null;
        }
        break;
      }
    }

    // movement
    const speed = this.def.speed * speedMul;
    if (wantMove.lengthSq() > 0) {
      wantMove.normalize();
      this.vel.x = damp(this.vel.x, wantMove.x * speed, 10, dt);
      this.vel.z = damp(this.vel.z, wantMove.z * speed, 10, dt);
      this.moveYaw = yawOf(wantMove.x, wantMove.z);
    } else {
      this.vel.x = damp(this.vel.x, 0, 12, dt);
      this.vel.z = damp(this.vel.z, 0, 12, dt);
    }
    const before = this.pos.clone();
    this.pos.addScaledVector(this.vel, dt);
    this.pos.addScaledVector(this.knock, dt);
    this.knock.multiplyScalar(Math.exp(-8 * dt));
    const blocked = resolveCircle(this.pos, this.radius, g.obstacles, groundBlocks(PARTS[this.def.parts.legs ?? 'legs_biped'].legs!));
    // simple unstick: if pushing into a wall, slide sideways for a moment
    if (blocked && wantMove.lengthSq() > 0 && this.pos.distanceTo(before) < speed * dt * 0.3) {
      this.stuckT += dt;
      if (this.stuckT > 0.3) {
        this.knock.set(-wantMove.z * this.strafeDir, 0, wantMove.x * this.strafeDir).multiplyScalar(3);
        this.stuckT = 0;
      }
    } else this.stuckT = 0;

    // visuals
    this.rig.root.position.copy(this.pos);
    const move01 = clamp(Math.hypot(this.vel.x, this.vel.z) / this.def.speed, 0, 1);
    if (move01 < 0.1) this.moveYaw = this.facing;
    this.rig.update(dt, { speed: move01 * this.def.speed, speed01: move01, moveYaw: this.moveYaw, aimYaw: this.facing });
    for (const slot of ['armL', 'armR'] as const) {
      const style = PARTS[this.def.parts[slot] ?? 'stub'].weapon?.style ?? 'jab';
      const winding = this.state === 'windup' && this.current?.slot === slot;
      if (!winding) this.rig.telegraph[slot] = Math.max(0, this.rig.telegraph[slot] - dt * 5);
      // Enemies animate with their own (slower) windup, reusing the part's swing style.
      const frac = winding ? clamp(this.stateT / this.current!.windup, 0, 1) : null;
      const angle = frac !== null || this.sinceStrike[slot] < 2 ? armAngle(style, frac, this.sinceStrike[slot]) : REST_ANGLE[style];
      this.rig.setArmAngle(slot, angle);
    }
    if (this.state !== 'windup') { this.teleCone.visible = false; this.teleLine.visible = false; }

    // HP bar billboard
    this.hpShowT -= dt;
    this.hpBar.visible = this.hpShowT > 0;
    if (this.hpBar.visible) {
      this.hpBar.position.set(this.pos.x, this.height + 0.5, this.pos.z);
      this.hpBar.quaternion.copy(g.camera.camera.quaternion);
      const f = clamp(this.hp / this.def.hp, 0, 1);
      this.hpFill.scale.x = Math.max(0.001, f);
      this.hpFill.position.x = -0.58 * (1 - f);
    }
  }

  private meleeRange() {
    const m = this.def.attacks.find((a) => a.kind === 'melee');
    return (m?.range ?? 1.5) * this.def.scale * 0.5 + this.radius;
  }

  private hasLineOfSight() {
    const p = this.game.player.pos;
    const steps = 12;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = this.pos.x + (p.x - this.pos.x) * t;
      const z = this.pos.z + (p.z - this.pos.z) * t;
      for (const b of this.game.obstacles) {
        if (b.height >= 1.6 && x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ) return false;
      }
    }
    return true;
  }

  private startAttack(i: number) {
    const a = this.def.attacks[i];
    this.current = a;
    this.cooldowns[i] = a.cooldown;
    this.state = 'windup';
    this.stateT = 0;
    this.vel.multiplyScalar(0.2);
  }

  private updateTelegraph(a: EnemyAttack, frac: number) {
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
      const p = this.game.player.pos;
      const from = new THREE.Vector3();
      this.rig.muzzleWorld(a.slot, from);
      const to = new THREE.Vector3(p.x, from.y, p.z);
      const len = Math.min(from.distanceTo(to), a.range);
      this.teleLine.visible = true;
      this.teleLine.position.copy(from).lerp(to, len / 2 / Math.max(0.01, from.distanceTo(to)));
      this.teleLine.lookAt(to);
      this.teleLine.scale.set(1 + frac * 1.5, 1 + frac * 1.5, len);
      (this.teleLine.material as THREE.MeshBasicMaterial).opacity = 0.25 + 0.6 * frac;
    }
  }

  private meleeReachWorld(a: EnemyAttack) {
    return a.range * this.def.scale * 0.5 + this.radius + 0.4;
  }

  private execute(a: EnemyAttack) {
    const g = this.game;
    this.state = 'recover';
    this.stateT = 0;
    this.sinceStrike[a.slot] = 0;
    this.rig.telegraph[a.slot] = 0;
    if (a.kind === 'melee') {
      const reach = this.meleeReachWorld(a);
      const p = g.player;
      const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      const within = d <= reach + p.radius;
      const ang = Math.abs(angleDiff(this.facing, yawOf(dx, dz)));
      const tipPos = new THREE.Vector3();
      this.rig.muzzleWorld(a.slot, tipPos);
      tipPos.y = Math.max(0.2, tipPos.y);
      if (this.def.scale > 1.2) {
        g.effects.ringPulse(tipPos, 0xffa040, reach, 0.3);
        g.effects.debris(tipPos.clone().setY(0.2), 6, 0x55504a, 5);
        g.camera.addShake(0.2);
      }
      if (within && (ang <= THREE.MathUtils.degToRad(a.arcDeg) / 2 || d < this.radius + p.radius + 0.2)) {
        const dir = new THREE.Vector3(dx, 0, dz).normalize();
        p.takeDamage(a.damage, dir, a.knockback ?? 3);
      }
    } else {
      this.burstLeft = a.burst ?? 1;
      this.fire(a);
    }
  }

  private fire(a: EnemyAttack) {
    const g = this.game;
    this.burstLeft--;
    this.burstT = a.burstInterval ?? 0.15;
    this.sinceStrike[a.slot] = 0;
    const from = new THREE.Vector3();
    this.rig.muzzleWorld(a.slot, from);
    const p = g.player.pos;
    const dir = new THREE.Vector3(p.x - from.x, 0, p.z - from.z).normalize();
    // slight spread on bursts
    if ((a.burst ?? 1) > 1) dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 0.12);
    from.y = Math.min(from.y, 1.6);
    g.projectiles.spawn('enemy', from, dir, a.projectileSpeed ?? 16, a.damage, a.range * 1.4, 2);
    g.effects.flash(from, 0xff9050, 0.3);
  }

  dispose() {
    this.rig.dispose();
    for (const o of [this.teleCone, this.teleLine, this.hpBar]) {
      o.removeFromParent();
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
    }
  }
}
