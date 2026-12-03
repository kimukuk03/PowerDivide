import * as THREE from 'three';
import { ENEMIES, type EnemyAttack, type EnemyDef } from '../config/enemies';
import { PARTS, type LegsStats, type SlotId } from '../config/parts';
import { RobotRig, armAngle, REST_ANGLE, GUARD_RAISED_ANGLE } from '../robot/rig';
import { raycastBoxes, resolveCircle } from '../core/collision';
import { angleDiff, clamp, damp, yawOf } from '../core/utils';
import { createLocoState, groundBlocks, stepLocomotion, terrainRideHeight, type LocoState } from './locomotion';
import type { Game } from './game';
import { newUid, type Combatant, type NpcStatus } from './combat';
import type { Loadout } from './weapons/types';
import { BALANCE } from '../config/balance';

/** Spawn options (Phase 3). */
export interface EnemySpawnOpts {
  /** Faction id; same-faction robots don't fight each other. Default: the enemy type id. */
  faction?: string;
  /** Starting battery fraction 0..1 (default: random within the type's range). */
  battery01?: number;
  /** Override worn parts (slot -> part id, null = empty) for test scenes. */
  loadout?: Partial<Loadout>;
}

type State = 'idle' | 'chase' | 'windup' | 'beam' | 'recover' | 'return';



/**
 * Enemy robot. Wears real parts (= its drops) and moves with the same chassis code as the player,
 * so a wheeled Rover really corners like a car and a tracked Juggernaut crushes scrap.
 */
export class Enemy implements Combatant {
  readonly uid = newUid();
  readonly isPlayer = false;
  faction: string;
  loadout: Loadout;
  battery = 50;
  batteryMax = 100;
  readonly def: EnemyDef;
  readonly rig: RobotRig;
  readonly pos: THREE.Vector3;
  readonly home: THREE.Vector3;
  private legs: LegsStats;
  private loco: LocoState;
  private knock = new THREE.Vector3();
  hp: number;
  alive = true;
  private state: State = 'idle';
  private stateT = 0;
  private aggro = false;
  private facing = Math.random() * Math.PI * 2;
  private cooldowns: number[];
  private current: EnemyAttack | null = null;
  private burstLeft = 0;
  private burstT = 0;
  private sinceStrike: Record<'armL' | 'armR', number> = { armL: 9, armR: 9 };
  private strafeDir = Math.random() < 0.5 ? 1 : -1;
  private strafeT = 0;
  private stuckT = 0;
  private boostT = 2 + Math.random() * 3;
  private beamTick = 0;
  private lastPos = new THREE.Vector3();
  private ride = 0;
  // telegraph visuals
  private teleCone: THREE.Mesh;
  private teleLine: THREE.Mesh;
  private beam: THREE.Mesh;
  private hpBar: THREE.Group;
  private hpFill: THREE.Mesh;
  private hpShowT = 0;
  /** Seconds of immunity to repeated tracked-ram hits. */
  ramImmune = 0;

  constructor(private game: Game, type: string, x: number, z: number, opts: EnemySpawnOpts = {}) {
    this.def = ENEMIES[type];
    if (!this.def) throw new Error(`Unknown enemy type: ${type}`);
    this.faction = opts.faction ?? type;
    this.loadout = {
      armL: this.def.parts.armL ?? null, armR: this.def.parts.armR ?? null,
      extra: this.def.parts.extra ?? null, legs: this.def.parts.legs ?? null, ...opts.loadout,
    };
    this.battery = this.batteryMax * (opts.battery01 ?? 0.6);
    this.hp = this.def.hp;
    this.pos = new THREE.Vector3(x, 0, z);
    this.home = this.pos.clone();
    this.legs = PARTS[this.def.parts.legs ?? 'legs_biped'].legs!;
    this.loco = createLocoState(this.pos, this.facing);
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
    // Sustained enemy laser beam
    this.beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1), new THREE.MeshBasicMaterial({ color: 0xff3a6a, transparent: true, opacity: 0.9 }));
    this.beam.visible = false;
    game.world.add(this.beam);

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
  get airborne() { return this.loco.airborne; }
  hp01() { return clamp(this.hp / this.def.hp, 0, 1); }
  battery01() { return clamp(this.battery / this.batteryMax, 0, 1); }
  combatPower() {
    let dps = 0;
    for (const a of this.def.attacks) dps += a.kind === 'laser' ? a.damage * (a.beamDuration ?? 1) / a.cooldown : a.damage * (a.burst ?? 1) / a.cooldown;
    return Math.max(1, this.hp) * dps;
  }

  statusInfo(): NpcStatus {
    return {
      uid: this.uid, typeId: this.def.id, faction: this.faction, state: this.aggro ? 'fight' : 'wander',
      anchor: new THREE.Vector3(this.pos.x, this.height + 0.6 + this.loco.airborne, this.pos.z),
      hp01: this.hp01(), battery01: this.battery01(), targetIsPlayer: this.aggro, recentlyHurt: this.hpShowT > 0, graft01: null,
    };
  }

  hitTest(p: THREE.Vector3, r: number) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const rr = this.radius + r;
    const lift = this.loco.airborne;
    return dx * dx + dz * dz < rr * rr && p.y >= lift && p.y <= this.height + lift;
  }

  /** True while a shield-bearing enemy is guarding (not mid-attack). */
  private get guarding() {
    return !!this.def.guard && this.state !== 'windup' && this.state !== 'recover' && this.state !== 'beam';
  }

  /** @param dir direction the hit travels (attacker -> this enemy). */
  takeDamage(amount: number, dir: THREE.Vector3, knockback: number, source: Combatant | null = this.game.player) {
    if (!this.alive) return;
    const guard = this.def.guard;
    if (guard && this.guarding && dir.lengthSq() > 0) {
      // attacker is at -dir; blocked if inside the frontal arc
      const attackerYaw = yawOf(-dir.x, -dir.z);
      if (Math.abs(angleDiff(this.facing, attackerYaw)) <= THREE.MathUtils.degToRad(guard.arcDeg) / 2) {
        amount *= 1 - guard.reduction;
        knockback *= 0.3;
        const p = this.pos.clone().addScaledVector(dir, -this.radius).setY(1.3 * this.def.scale);
        this.game.effects.sparks(p, 6, 0x80ffe0, 5);
        this.game.audio.play('block', 0.06, 0.7);
      }
    }
    this.hp -= amount;
    this.rig.flash = 1;
    this.aggro = true;
    this.hpShowT = 4;
    // heavier robots get pushed less
    this.knock.addScaledVector(dir, knockback / this.def.scale);
    if (this.hp <= 0) this.die(source);
  }

  private die(killer: Combatant | null) {
    this.alive = false;
    const g = this.game;
    const center = this.pos.clone().setY(1.2 * this.def.scale);
    g.effects.debris(center, Math.round(10 * this.def.scale), this.def.bodyColor, 7);
    g.effects.debris(center, 5, 0x3a3c40, 6);
    g.effects.sparks(center, 24, 0xffd060, 10);
    g.effects.flash(center, 0xffe0a0, 1.0 * this.def.scale, 0.12);
    g.effects.ringPulse(this.pos, 0xffa040, 3 * this.def.scale, 0.5);
    g.camera.addShake(0.25 * this.def.scale);
    g.audio.play('explosion', 0.05, 0.6);
    // Phase 3: leave a wreck holding the remaining battery, scrap and the parts it wore.
    const parts: Partial<Record<SlotId, { partId: string; intact: boolean }>> = {};
    for (const slot of ['armL', 'armR', 'extra', 'legs'] as SlotId[]) {
      const id = this.loadout[slot];
      if (!id || !PARTS[id]?.droppable) continue;
      const rule = this.def.drops.parts.find((d) => d.slot === slot);
      const original = this.def.parts[slot] === id;
      parts[slot] = { partId: id, intact: !original || (rule ? Math.random() <= rule.chance : false) };
    }
    g.wrecks.fromRobot({
      rig: this.rig, pos: this.pos, typeId: this.def.id, bodyColor: this.def.bodyColor, scale: this.def.scale,
      battery: Math.max(0, this.battery) * BALANCE.wreck.batteryRecovery, scrap: this.def.drops.steel, parts,
      fallYaw: this.facing + Math.PI,
    });
    this.disposeExtras();
    g.onRobotDeath(this, killer);
  }

  update(dt: number) {
    if (!this.alive) return;
    const g = this.game;
    const player = g.player;
    const toP = new THREE.Vector3(player.pos.x - this.pos.x, 0, player.pos.z - this.pos.z);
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
    if (this.def.leashRadius && fromHome > this.def.leashRadius && this.state !== 'windup' && this.state !== 'beam') {
      this.aggro = false;
      this.state = 'return';
    }
    if (this.state === 'return' && fromHome < 2) this.state = 'idle';
    if (this.aggro && (this.state === 'idle' || (this.state === 'return' && dist < this.def.aggroRange * 0.6 && fromHome < (this.def.leashRadius ?? 1e9) * 0.8))) {
      this.state = 'chase';
    }

    const wantMove = new THREE.Vector3();
    let speedMul = 1;
    let useAbility = false;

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
          if (this.cooldowns[i] > 0 || this.loco.airborne > 0) continue;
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
            speedMul = this.legs.kind === 'wheeled' ? 0.8 : 0.5;
          }
        } else {
          const stop = this.meleeRange() * 0.6 + player.radius;
          if (dist > stop) wantMove.copy(toward);
        }
        // Simple special-movement AI: thruster robots hop to reposition now and then.
        if (this.legs.ability.kind === 'boost') {
          this.boostT -= dt;
          if (this.boostT <= 0 && wantMove.lengthSq() > 0) { useAbility = true; this.boostT = 4 + Math.random() * 3; }
        }
        break;
      }
      case 'windup': {
        const a = this.current!;
        const frac = clamp(this.stateT / a.windup, 0, 1);
        // Melee locks its direction at 60% of the windup so the player can dodge sideways.
        if (a.kind !== 'melee' || frac < 0.6) this.facing = yawToPlayer;
        // Lunge: short forward step at the end of the windup (stepping straight back is no free dodge).
        if (a.kind === 'melee' && a.lunge && frac > 0.6 && dist > this.radius + player.radius + 0.3) {
          wantMove.set(Math.sin(this.facing), 0, Math.cos(this.facing));
          speedMul = a.lunge / this.def.speed;
        }
        this.rig.telegraph[a.slot] = frac;
        this.updateTelegraph(a, frac);
        if (this.stateT >= a.windup) this.execute(a);
        break;
      }
      case 'beam':
        this.updateBeam(dt);
        break;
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

    // ---- movement through the shared chassis code
    if (wantMove.lengthSq() > 0) wantMove.normalize();
    this.lastPos.copy(this.pos);
    const loco = stepLocomotion(this.legs, this.loco, this.pos, {
      move: wantMove, ability: useAbility, locked: false,
      speedMul: (this.def.speed / this.legs.maxSpeed) * speedMul,
      aimYaw: this.facing,
    }, { terrain: g.terrain, radius: this.radius, effects: g.effects, spend: () => {} }, dt);
    if (this.knock.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.exp(-8 * dt));
      if (this.loco.airborne <= 0) resolveCircle(this.pos, this.radius, g.obstacles, groundBlocks(this.legs));
    }
    // simple unstick: if pushing into a wall, slide sideways for a moment
    const expected = this.def.speed * speedMul * dt;
    if (wantMove.lengthSq() > 0 && this.pos.distanceTo(this.lastPos) < expected * 0.25 && this.loco.airborne <= 0) {
      this.stuckT += dt;
      if (this.stuckT > 0.4) {
        this.knock.set(-wantMove.z * this.strafeDir, 0, wantMove.x * this.strafeDir).multiplyScalar(3);
        this.stuckT = 0;
        this.strafeDir *= -1;
      }
    } else this.stuckT = 0;

    // ---- visuals
    this.rig.root.position.copy(this.pos);
    const moveYaw = loco.speed < 0.3 && !loco.instantHeading ? this.facing : loco.heading;
    this.ride = damp(this.ride, terrainRideHeight(this.legs, this.pos, this.radius, g.obstacles), 12, dt);
    this.rig.update(dt, {
      speed: loco.speed, speed01: clamp(loco.speed01, 0, 1.5), moveYaw, aimYaw: this.facing,
      airborne: Math.max(this.loco.airborne, this.ride), ability: loco.abilityActive, instantLegs: loco.instantHeading,
    });
    for (const slot of ['armL', 'armR'] as const) {
      const style = PARTS[this.def.parts[slot] ?? 'stub'].weapon?.style ?? 'jab';
      const winding = (this.state === 'windup' || this.state === 'beam') && this.current?.slot === slot;
      if (!winding) this.rig.telegraph[slot] = Math.max(0, this.rig.telegraph[slot] - dt * 5);
      let angle: number;
      if (style === 'guard') angle = this.guarding && this.aggro ? GUARD_RAISED_ANGLE : REST_ANGLE.guard;
      else if (style === 'beam') angle = REST_ANGLE.beam;
      else {
        const frac = winding && this.state === 'windup' ? clamp(this.stateT / this.current!.windup, 0, 1) : null;
        angle = frac !== null || this.sinceStrike[slot] < 2 ? armAngle(style, frac, this.sinceStrike[slot]) : REST_ANGLE[style];
      }
      this.rig.setArmAngle(slot, angle);
    }
    if (this.state !== 'windup') { this.teleCone.visible = false; this.teleLine.visible = false; }
    if (this.state !== 'beam') this.beam.visible = false;

    // HP bar billboard
    this.hpShowT -= dt;
    this.hpBar.visible = this.hpShowT > 0;
    if (this.hpBar.visible) {
      this.hpBar.position.set(this.pos.x, this.height + 0.5 + this.loco.airborne, this.pos.z);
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
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.01) return true;
    return raycastBoxes(this.pos.x, 1.6, this.pos.z, dx / d, dz / d, d, this.game.obstacles).box === null;
  }

  private startAttack(i: number) {
    const a = this.def.attacks[i];
    this.current = a;
    this.cooldowns[i] = a.cooldown;
    this.state = 'windup';
    this.stateT = 0;
    this.loco.vel.multiplyScalar(0.2);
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
      const full = from.distanceTo(to);
      const len = Math.min(full, a.range);
      this.teleLine.visible = true;
      this.teleLine.position.copy(from).lerp(to, len / 2 / Math.max(0.01, full));
      this.teleLine.lookAt(to);
      const thick = a.kind === 'laser' ? 2 : 1;
      this.teleLine.scale.set(thick + frac * 1.5, thick + frac * 1.5, len);
      const mat = this.teleLine.material as THREE.MeshBasicMaterial;
      mat.color.setHex(a.kind === 'laser' ? 0xff3a6a : a.kind === 'blaster' ? 0xb060ff : 0xff3020);
      mat.opacity = 0.25 + 0.6 * frac;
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
      const within = d <= reach + p.radius && p.airborne < 1;
      const ang = Math.abs(angleDiff(this.facing, yawOf(dx, dz)));
      const tipPos = new THREE.Vector3();
      this.rig.muzzleWorld(a.slot, tipPos);
      tipPos.y = Math.max(0.2, tipPos.y);
      if (this.def.scale > 1.2) {
        g.effects.ringPulse(tipPos, 0xffa040, reach, 0.3);
        g.effects.debris(tipPos.clone().setY(0.2), 6, 0x55504a, 5);
        g.camera.addShake(0.2);
        g.audio.play('heavyHit', 0.05, 0.6);
      }
      if (within && (ang <= THREE.MathUtils.degToRad(a.arcDeg) / 2 || d < this.radius + p.radius + 0.2)) {
        const dir = new THREE.Vector3(dx, 0, dz).normalize();
        p.takeDamage(a.damage, dir, a.knockback ?? 3);
      }
    } else if (a.kind === 'laser') {
      this.state = 'beam';
      this.beamTick = 0;
    } else {
      this.burstLeft = a.burst ?? 1;
      this.fire(a);
    }
  }

  /** Sustained laser: slowly tracks the player (sidestep to escape), damage in 0.2 s ticks. */
  private updateBeam(dt: number) {
    const a = this.current!;
    const g = this.game;
    const p = g.player;
    const yawTo = yawOf(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
    const maxTurn = 1.1 * dt;
    this.facing += clamp(angleDiff(this.facing, yawTo), -maxTurn, maxTurn);
    this.rig.telegraph[a.slot] = 1;

    const from = new THREE.Vector3();
    this.rig.setArmAngle(a.slot, REST_ANGLE.beam);
    this.rig.muzzleWorld(a.slot, from);
    const dir = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    let len = raycastBoxes(from.x, from.y, from.z, dir.x, dir.z, a.range, g.obstacles).dist;
    // does the beam cross the player?
    const rel = new THREE.Vector3(p.pos.x - from.x, 0, p.pos.z - from.z);
    const along = rel.dot(dir);
    const hitPlayer = p.alive && along > 0 && along < len && Math.abs(rel.x * dir.z - rel.z * dir.x) < p.radius + 0.1 && p.airborne < 1;
    if (hitPlayer) len = along;
    this.beamTick -= dt;
    if (hitPlayer && this.beamTick <= 0) {
      this.beamTick = 0.2;
      p.takeDamage(a.damage * 0.2, dir, 0.5);
      g.effects.sparks(from.clone().addScaledVector(dir, len), 4, 0xff6090, 4);
    }
    this.beam.visible = true;
    this.beam.position.copy(from).addScaledVector(dir, len / 2);
    this.beam.lookAt(from.clone().addScaledVector(dir, len));
    const w = 0.8 + Math.sin(this.stateT * 40) * 0.2;
    this.beam.scale.set(w, w, Math.max(0.01, len));
    g.audio.play('laser', 0.07, 0.6);

    if (this.stateT >= (a.beamDuration ?? 1.2)) {
      this.state = 'recover';
      this.stateT = 0;
      this.sinceStrike[a.slot] = 0;
      this.beam.visible = false;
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
    if (a.kind === 'blaster') this.spawnBlast(a, from, dir);
    else g.projectiles.spawn('enemy', from, dir, a.projectileSpeed ?? 16, a.damage, a.range * 1.4, 2);
    g.effects.flash(from, a.kind === 'blaster' ? 0xc080ff : 0xff9050, 0.3);
    g.audio.play('shot', 0.05, 0.5);
  }

  /** Enemy blaster orb: explodes on impact; a raised player shield still applies. */
  private spawnBlast(a: EnemyAttack, from: THREE.Vector3, dir: THREE.Vector3) {
    this.game.projectiles.spawn('enemy', from, dir, a.projectileSpeed ?? 11, a.damage, a.range * 1.3, 4,
      { blastRadius: a.blastRadius ?? 2.2, color: 0xff7040, look: 'orb' });
  }

  dispose() {
    this.rig.dispose();
    this.disposeExtras();
  }

  private disposeExtras() {
    for (const o of [this.teleCone, this.teleLine, this.beam, this.hpBar]) {
      o.removeFromParent();
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        m.geometry?.dispose();
        (m.material as THREE.Material | undefined)?.dispose();
      });
    }
  }
}
