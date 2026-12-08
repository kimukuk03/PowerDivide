import * as THREE from 'three';
import { PURGE } from '../../config/bosses';
import { angleDiff, clamp, yawOf } from '../../core/utils';
import { REST_ANGLE } from '../../robot/rig';
import type { ClipPhase } from '../../robot/contract';
import { isHostile, type Combatant, type HitInfo } from '../combat';
import type { Enemy } from '../enemy';
import type { Game } from '../game';
import { Telegraphs } from './telegraph';

/** Phase 9: each attack has its own warning colour (slam = hot orange, sweep = amber, charge = red, gun = yellow line). */
const SLAM_C = 0xff5a10, SWEEP_C = 0xffa020, GUN_C = 0xffe040;
import type { BossBrain } from './types';

type MoveName = 'none' | 'slam' | 'sweep' | 'charge' | 'fire' | 'stagger' | 'roar';

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Distance from point p (xz) to segment a-b (xz). */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax, vz = bz - az;
  const l2 = vx * vx + vz * vz;
  const t = l2 > 1e-6 ? clamp(((px - ax) * vx + (pz - az) * vz) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

/**
 * Phase 8 mid boss brain: the Purge Captain. Hammer up close (vertical slam with a ground shock,
 * horizontal sweep), heavy gun at range (suppression bursts that overheat), a telegraphed hammer
 * charge. Its fight phase follows the REAL armour it has left: armoured -> exposed internals ->
 * bare-frame berserk (faster, shorter rests). Direction locks after each telegraph; no 180 deg snaps.
 * Damage of hammer swings is resolved along the real hammer tip path of the animated rig.
 */
export class PurgeBrain implements BossBrain {
  invulnerable = false;
  readonly sealedWreck = false;
  /** Sleeping at its post until the player enters the arena (director) or hits it. */
  active = false;
  phase: 1 | 2 | 3 = 1;
  private move: MoveName = 'none';
  private mphase: ClipPhase = 'wind';
  private mt = 0;
  private gapT = 1.2;
  private dir = 1;
  private lockedYaw = 0;
  private hitSet = new Set<Combatant>();
  private prevTip = new THREE.Vector3();
  private hasPrevTip = false;
  private contact = false;
  private impact = new THREE.Vector3();
  private chargeCd = 3;
  private gunCd = 1;
  private shots = 0;
  private shotT = 0;
  private heat = 0;
  private overT = 0;
  private poise = 0;
  private poiseT = 0;
  private staggerCd = 0;
  private roared = false;
  private lastMelee: 'slam' | 'sweep' = 'sweep';
  private smokeT = 0;
  private tele: Telegraphs;

  constructor(private game: Game, private e: Enemy) {
    this.tele = new Telegraphs(game.world);
    this.lockedYaw = e.facingYaw;
  }

  private get target(): Combatant | null {
    const p = this.game.player;
    return p.alive ? p : null;
  }

  activate() {
    if (this.active) return;
    this.active = true;
    this.gapT = 0.8;
    this.e.bossEngage(this.target);
    this.e.bossSfx('alert', 0.5, 1);
  }

  stateKey() { return this.phase === 1 ? 'armored' : this.phase === 2 ? 'exposed' : 'berserk'; }
  dangerKey() {
    if (this.move === 'none' || this.move === 'stagger' || this.move === 'roar' || this.mphase === 'recover') return null;
    return this.move === 'fire' && this.overT > 0 ? null : this.move;
  }

  update(dt: number) {
    const e = this.e, rig = e.rig;
    this.tele.clear();
    this.staggerCd -= dt;
    this.poiseT -= dt;
    if (this.poiseT <= 0) this.poise = Math.max(0, this.poise - 40 * dt);
    this.chargeCd -= dt;
    this.gunCd -= dt;
    this.coolGun(dt);

    // phase from the real armour left
    const a01 = e.armor01();
    const ph: 1 | 2 | 3 = a01 > PURGE.phaseArmor.exposed ? 1 : a01 > PURGE.phaseArmor.berserk ? 2 : 3;
    if (ph !== this.phase) {
      this.phase = ph;
      if (ph === 3 && !this.roared && this.move !== 'stagger') {
        this.roared = true;
        this.start('roar');
      }
    }
    rig.overdrive = this.phase === 3 ? 0.6 + 0.4 * Math.sin(rig.time * 9) ** 2 : 0;

    // rest arm drive (the body animator overrides it during clips)
    rig.setArmAngle('armR', REST_ANGLE.slam);
    rig.setArmAngle('armL', this.move === 'fire' ? REST_ANGLE.shoot : -0.6);

    const t = this.target;
    if (!this.active || !t) {
      this.idle(dt);
      return;
    }
    const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const yawTo = yawOf(dx, dz);

    if (this.move === 'none') {
      rig.clip = null;
      this.gapT -= dt * (this.phase === 3 ? PURGE.berserk.rateMul : 1);
      // walk in, turning at a heavy pace (no snaps)
      e.turnToward(yawTo, 2.4, dt);
      const want = dist > PURGE.meleeRange * 0.75;
      if (want) e.bossMove(dx / dist, dz / dist, PURGE.walkSpeedMul * (this.phase === 3 ? PURGE.berserk.speedMul : 1), t.pos);
      if (this.gapT <= 0) this.choose(dist, yawTo);
    } else this.stepMove(dt, t, dist, yawTo);
  }

  private idle(dt: number) {
    const e = this.e;
    e.rig.clip = null;
    this.move = 'none';
    // back to the post when the player is gone (died / left)
    const hx = e.home.x - e.pos.x, hz = e.home.z - e.pos.z;
    const hd = Math.hypot(hx, hz);
    if (hd > 1.5) {
      e.bossMove(hx / hd, hz / hd, 0.6, e.home);
      e.turnToward(yawOf(hx, hz), 2, dt);
    } else e.turnToward(0, 1.5, dt);
  }

  private choose(dist: number, yawTo: number) {
    const off = Math.abs(angleDiff(this.e.facingYaw, yawTo));
    const sees = this.e.bossSees(this.target!);
    if (dist <= PURGE.meleeRange) {
      // flank / rear: the sweep covers the sides; straight ahead the slam
      if (off > 0.7) this.start('sweep');
      else this.start(this.lastMelee === 'slam' && Math.random() < 0.65 ? 'sweep' : 'slam');
      return;
    }
    if (dist > 8 && dist < 18 && this.chargeCd <= 0 && sees && Math.random() < (this.phase === 1 ? 0.4 : 0.6)) {
      this.start('charge');
      return;
    }
    if (sees && this.gunCd <= 0 && this.overT <= 0 && dist < PURGE.gun.range) {
      this.start('fire');
      return;
    }
    this.gapT = 0.3; // keep walking in
  }

  private start(m: MoveName) {
    this.move = m;
    this.mphase = 'wind';
    this.mt = 0;
    this.hitSet.clear();
    this.hasPrevTip = false;
    this.contact = false;
    this.lockedYaw = this.e.facingYaw;
    if (m === 'slam' || m === 'sweep') this.lastMelee = m;
    // Phase 9: audible windups (hydraulics for the hammer, gun spin-up) so not everything is a red floor mark
    if (m === 'slam' || m === 'sweep') this.e.bossSfx('reel', 0.2, 0.55);
    else if (m === 'fire') this.e.bossSfx('turret', 0.2, 0.5);
    if (m === 'sweep') {
      // swing from the side away from the target toward it (it ends where the target is)
      const t = this.target;
      const side = t ? Math.sign(angleDiff(this.e.facingYaw, yawOf(t.pos.x - this.e.pos.x, t.pos.z - this.e.pos.z))) || 1 : 1;
      this.dir = side; // +1: target on the robot's left -> swing right -> left
    }
    if (m === 'fire') { this.shots = PURGE.gun.burst; this.shotT = 0; }
    if (m === 'roar') this.e.bossSfx('odStart', 0.2, 1);
  }

  private end() {
    this.move = 'none';
    this.e.rig.clip = null;
    this.e.rig.telegraph.armR = 0;
    this.e.rig.telegraph.armL = 0;
    const g = PURGE.gap;
    this.gapT = rand(g[0], g[1]) * (this.phase === 3 ? 0.6 : 1);
  }

  private next(p: ClipPhase) {
    this.mphase = p;
    this.mt = 0;
  }

  private stepMove(dt: number, t: Combatant, dist: number, yawTo: number) {
    const e = this.e, rig = e.rig;
    this.mt += dt;
    const P = PURGE;
    const fast = this.phase === 3 ? 1 / P.berserk.rateMul : 1;
    switch (this.move) {
      case 'slam': {
        const S = P.slam;
        const reach = S.reach;
        if (this.mphase === 'wind') {
          if (this.mt < S.wind * 0.65) e.turnToward(yawTo, 1.6, dt); // tracks, then locks
          else this.lockedYaw = e.facingYaw;
          const k = clamp(this.mt / S.wind, 0, 1);
          rig.clip = { name: 'slam', phase: 'wind', k };
          rig.telegraph.armR = k;
          const ix = e.pos.x + Math.sin(e.facingYaw) * reach, iz = e.pos.z + Math.cos(e.facingYaw) * reach;
          this.tele.circle(ix, iz, S.shockRadius, k, SLAM_C);
          if (this.mt >= S.wind) { this.lockedYaw = e.facingYaw; this.next('hold'); }
        } else if (this.mphase === 'hold') {
          rig.clip = { name: 'slam', phase: 'hold', k: clamp(this.mt / S.hold, 0, 1) };
          this.teleImpact(reach, S.shockRadius, 1);
          if (this.mt >= S.hold) this.next('strike');
        } else if (this.mphase === 'strike') {
          const k = clamp(this.mt / S.strike, 0, 1);
          rig.clip = { name: 'slam', phase: 'strike', k };
          this.teleImpact(reach, S.shockRadius, 1);
          this.swingHits(S.damage, S.knockback, 'slam', S.pierce, 0.95);
          if (!this.contact && (this.tipY() < 0.9 || k >= 1)) this.slamImpact();
          if (k >= 1) { rig.telegraph.armR = 0; this.next('recover'); }
        } else {
          rig.clip = { name: 'slam', phase: 'recover', k: clamp(this.mt / (S.recover * fast), 0, 1) };
          if (this.mt >= S.recover * fast) this.end();
        }
        e.setFacing(this.mphase === 'wind' ? e.facingYaw : this.lockedYaw);
        break;
      }
      case 'sweep': {
        const S = P.sweep;
        if (this.mphase === 'wind') {
          if (this.mt < S.wind * 0.6) e.turnToward(yawTo, 1.8, dt);
          const k = clamp(this.mt / S.wind, 0, 1);
          rig.clip = { name: 'sweep', phase: 'wind', k, dir: this.dir };
          rig.telegraph.armR = k;
          this.tele.sector(e.pos.x, e.pos.z, e.facingYaw, S.reach, S.arcDeg, k, SWEEP_C);
          if (this.mt >= S.wind) { this.lockedYaw = e.facingYaw; this.next('hold'); }
        } else if (this.mphase === 'hold') {
          rig.clip = { name: 'sweep', phase: 'hold', k: 1, dir: this.dir };
          this.tele.sector(e.pos.x, e.pos.z, this.lockedYaw, S.reach, S.arcDeg, 1, SWEEP_C);
          if (this.mt >= S.hold) this.next('strike');
        } else if (this.mphase === 'strike') {
          const k = clamp(this.mt / S.strike, 0, 1);
          rig.clip = { name: 'sweep', phase: 'strike', k, dir: this.dir };
          this.tele.sector(e.pos.x, e.pos.z, this.lockedYaw, S.reach, S.arcDeg, 1, SWEEP_C);
          this.swingHits(S.damage, S.knockback, 'melee', S.pierce, 1.0);
          if (k >= 1) { rig.telegraph.armR = 0; this.next('recover'); }
        } else {
          rig.clip = { name: 'sweep', phase: 'recover', k: clamp(this.mt / (S.recover * fast), 0, 1), dir: this.dir };
          if (this.mt >= S.recover * fast) this.end();
        }
        if (this.mphase !== 'wind') e.setFacing(this.lockedYaw);
        break;
      }
      case 'charge': {
        const C = P.charge;
        const len = C.speed * C.run;
        if (this.mphase === 'wind') {
          if (this.mt < C.wind * 0.6) e.turnToward(yawTo, 2.0, dt);
          const k = clamp(this.mt / C.wind, 0, 1);
          rig.clip = { name: 'charge', phase: 'wind', k };
          rig.telegraph.armR = k;
          this.tele.path(e.pos.x, e.pos.z, e.facingYaw, len, e.radius * 2 + 0.6, k);
          if (this.mt >= C.wind) { this.lockedYaw = e.facingYaw; this.next('strike'); e.bossSfx('odStart', 0.2, 0.9); }
        } else if (this.mphase === 'strike') {
          // committed run: only a slight correction (sidestepping works)
          e.turnToward(yawTo, C.turnRate, dt);
          const y = e.facingYaw;
          rig.clip = { name: 'charge', phase: 'strike', k: clamp(this.mt / C.run, 0, 1) };
          e.bossMove(Math.sin(y), Math.cos(y), C.speed / Math.max(1, e.moveSpeed));
          e.bossRush();
          this.chargeHits(C.damage, C.knockback, C.hitRadius);
          // wall: stopped dead -> stunned for a moment (punish window)
          if (this.mt > 0.3 && e.bossSpeed < 1.2) {
            e.bossShake(0.5);
            e.bossSfx('crush', 0.1, 1);
            this.game.effects.debris(_a.copy(e.pos).setY(2), 10, 0x55504a, 6);
            this.cooldownCharge();
            this.start('stagger');
            this.mt = -0.4; // longer stagger
            break;
          }
          if (this.mt >= C.run) { this.cooldownCharge(); this.next('recover'); }
        } else {
          rig.clip = { name: 'charge', phase: 'recover', k: clamp(this.mt / (C.recover * fast), 0, 1) };
          if (this.mt >= C.recover * fast) this.end();
        }
        break;
      }
      case 'fire': {
        const G = P.gun;
        if (this.mphase === 'wind') {
          e.turnToward(yawTo, 2.0, dt);
          const k = clamp(this.mt / G.wind, 0, 1);
          rig.clip = { name: 'fire', phase: 'wind', k };
          rig.telegraph.armL = k;
          const from = rig.muzzleWorld('armL', _a);
          this.tele.path(from.x, from.z, e.facingYaw, Math.min(dist, G.range), 0.35, k, GUN_C);
          if (this.mt >= G.wind) this.next('strike');
        } else if (this.mphase === 'strike') {
          // suppression: slow tracking (cover and strafing work), stops when the target hides
          e.turnToward(yawTo, 0.9, dt);
          rig.clip = { name: 'fire', phase: 'strike', k: (this.mt * 6) % 1 };
          rig.telegraph.armL = 0.6;
          if (dist > 9) e.bossMove(Math.sin(yawTo), Math.cos(yawTo), 0.35, t.pos);
          this.shotT -= dt;
          const sees = e.bossSees(t);
          while (this.shotT <= 0 && this.shots > 0 && this.overT <= 0) {
            this.shotT += G.interval;
            if (sees) this.fireShot(t);
            this.shots--;
          }
          if (this.shots <= 0 || this.overT > 0 || (!sees && this.mt > 0.5)) { rig.telegraph.armL = 0; this.next('recover'); }
        } else {
          rig.clip = { name: 'fire', phase: 'recover', k: clamp(this.mt / 0.6, 0, 1) };
          if (this.mt >= 0.6) { this.gunCd = this.overT > 0 ? this.overT : rand(1.2, 2.4); this.end(); }
        }
        break;
      }
      case 'stagger': {
        rig.clip = { name: 'stagger', phase: 'strike', k: clamp(this.mt / P.stagger.time, 0, 1) };
        rig.telegraph.armR = 0;
        rig.telegraph.armL = 0;
        if (this.mt >= P.stagger.time) this.end();
        break;
      }
      case 'roar': {
        const k = clamp(this.mt / 1.3, 0, 1);
        rig.clip = { name: 'roar', phase: k < 0.3 ? 'wind' : 'strike', k: k < 0.3 ? k / 0.3 : (k - 0.3) / 0.7 };
        if (Math.random() < 0.4) this.game.effects.sparks(_a.copy(e.pos).setY(e.height * 0.7), 3, 0xff9040, 6);
        if (this.mt > 0.4 && this.mt - dt <= 0.4) {
          e.bossShake(0.5);
          this.game.effects.ringPulse(_a.copy(e.pos).setY(0.2), 0xff6020, 7, 0.6);
          this.game.effects.smoke(_a.copy(e.pos).setY(e.height * 0.6), 6, 0.5, 0x5a5048, 1.4, 0.55);
        }
        if (this.mt >= 1.3) this.end();
        break;
      }
    }
  }

  private cooldownCharge() { this.chargeCd = this.phase === 3 ? 5 : 8; }

  private tipY(): number {
    return this.e.rig.muzzleWorld('armR', _a).y;
  }

  private teleImpact(reach: number, r: number, k: number) {
    const e = this.e;
    this.tele.circle(e.pos.x + Math.sin(this.lockedYaw) * reach, e.pos.z + Math.cos(this.lockedYaw) * reach, r, k, SLAM_C);
  }

  /**
   * Hammer hits along the REAL tip path this step: the head's motion segment (prev -> now) and the
   * haft (hand -> head) against every hostile robot not hit yet this swing.
   */
  private swingHits(damage: number, kb: number, kind: 'slam' | 'melee', pierce: number, headR: number) {
    const e = this.e, g = this.game;
    const tip = e.rig.muzzleWorld('armR', _a);
    const wrist = e.rig.model('armR')?.arm?.wrist;
    const hand = wrist ? wrist.getWorldPosition(_b) : e.rig.socketWorld('armR', _b);
    if (!this.hasPrevTip) { this.prevTip.copy(tip); this.hasPrevTip = true; }
    for (const r of g.robots()) {
      if (r === e || this.hitSet.has(r) || !isHostile(e, r)) continue;
      if (r.airborne > tip.y + 0.8) continue;
      const dHead = segDist(r.pos.x, r.pos.z, this.prevTip.x, this.prevTip.z, tip.x, tip.z);
      const dHaft = segDist(r.pos.x, r.pos.z, hand.x, hand.z, tip.x, tip.z);
      const lowEnough = Math.min(tip.y, this.prevTip.y) < r.height + r.airborne + 0.5;
      if (!lowEnough || Math.min(dHead - headR, dHaft - 0.45) > r.radius) continue;
      this.hitSet.add(r);
      // knockback away from the boss for slams, along the swing for sweeps
      if (kind === 'melee') _c.set(tip.x - this.prevTip.x, 0, tip.z - this.prevTip.z);
      else _c.set(r.pos.x - e.pos.x, 0, r.pos.z - e.pos.z);
      if (_c.lengthSq() < 1e-6) _c.set(r.pos.x - e.pos.x, 0, r.pos.z - e.pos.z);
      _c.normalize();
      r.takeDamage(damage, _c, kb, e, { kind, pierce });
      this.hitFx(r, kind === 'slam' ? 1 : 0.8);
    }
    this.prevTip.copy(tip);
  }

  private chargeHits(damage: number, kb: number, hitR: number) {
    const e = this.e;
    const fx = Math.sin(e.facingYaw), fz = Math.cos(e.facingYaw);
    for (const r of this.game.robots()) {
      if (r === e || this.hitSet.has(r) || !isHostile(e, r)) continue;
      const dx = r.pos.x - e.pos.x, dz = r.pos.z - e.pos.z;
      const along = dx * fx + dz * fz;
      if (along < 0 || Math.hypot(dx, dz) > e.radius + r.radius + hitR) continue;
      this.hitSet.add(r);
      // thrown forward and to the side it was on
      const side = Math.sign(dx * fz - dz * fx) || 1;
      _c.set(fx + fz * side * 0.8, 0, fz - fx * side * 0.8).normalize();
      r.takeDamage(damage, _c, kb, e, { kind: 'ram', pierce: 0.2 });
      this.hitFx(r, 1);
    }
  }

  private slamImpact() {
    const e = this.e, g = this.game, S = PURGE.slam;
    this.contact = true;
    const tip = e.rig.muzzleWorld('armR', _a);
    this.impact.set(tip.x, 0.2, tip.z);
    for (const r of g.robots()) {
      if (r === e || this.hitSet.has(r) || !isHostile(e, r)) continue;
      if (r.airborne >= 0.25) continue; // hovering robots ride over the shock
      const d = Math.hypot(r.pos.x - this.impact.x, r.pos.z - this.impact.z);
      if (d > S.shockRadius + r.radius) continue;
      this.hitSet.add(r);
      _c.set(r.pos.x - this.impact.x, 0, r.pos.z - this.impact.z);
      if (_c.lengthSq() < 1e-6) _c.set(Math.sin(this.lockedYaw), 0, Math.cos(this.lockedYaw));
      _c.normalize();
      const direct = d < 2.2 + r.radius;
      r.takeDamage(direct ? S.damage : S.damage * S.shockMul, _c, direct ? S.knockback : S.knockback * 0.5, e, { kind: 'slam', shock: !direct, pierce: S.pierce });
      if (direct) this.hitFx(r, 1);
    }
    g.effects.ringPulse(this.impact, 0xffa040, S.shockRadius, 0.45);
    g.effects.blastRing(this.impact, 0xff8030, S.shockRadius * 0.6, 0.35);
    g.effects.debris(this.impact, 12, 0x55504a, 7);
    g.effects.impactDust(this.impact, true);
    g.effects.fragments(this.impact, 6, 0x4a4540, 8);
    g.terrain.damageRadius(this.impact.x, this.impact.z, 3, 60);
    e.bossShake(0.55);
    e.bossSfx('heavyHit', 0.05, 1);
    e.bossSfx('crush', 0.05, 0.8);
  }

  private hitFx(r: Combatant, k: number) {
    const g = this.game;
    const p = _d.copy(r.pos).setY(r.height * 0.55 + r.airborne);
    g.effects.sparks(p, Math.round(16 * k), 0xffd060, 9);
    g.effects.flash(p, 0xffffff, 0.7 * k, 0.08);
    if (r.isPlayer) g.hitstop(0.07 * k);
  }

  private fireShot(t: Combatant) {
    const e = this.e, g = this.game, G = PURGE.gun;
    const from = e.rig.muzzleWorld('armL', _a);
    const d = Math.hypot(t.pos.x - from.x, t.pos.z - from.z);
    const tt = d / G.speed;
    const lead = e.def.leadAim ?? 0;
    _c.set(t.pos.x + t.vel.x * tt * lead - from.x, 0, t.pos.z + t.vel.z * tt * lead - from.z);
    // limited by the barrel's real facing (cannot shoot behind itself)
    const want = yawOf(_c.x, _c.z);
    const y = e.facingYaw + clamp(angleDiff(e.facingYaw, want), -0.5, 0.5);
    _c.set(Math.sin(y), 0, Math.cos(y)).applyAxisAngle(UP, THREE.MathUtils.degToRad((Math.random() - 0.5) * G.spreadDeg));
    from.y = Math.min(from.y, 2.2);
    g.projectiles.spawn('enemy', from, _c, G.speed, G.damage, G.range * 1.3, 1.6, { look: 'rivet', tracer: true, source: e });
    g.effects.muzzleFlash(from, _c, 1.6, 0xffa850);
    if (Math.random() < 0.3) g.effects.casing(from, _c, 1, true);
    const tool = e.rig.model('armL')?.tool;
    if (tool) tool.object.userData.kickAt = performance.now();
    e.bossSfx('mgShot', 0.04, 0.7);
    this.heat += G.heatPerShot;
    if (this.heat >= 1) {
      this.heat = 1;
      this.overT = G.lockout;
      e.bossSfx('overheat', 0.3, 1);
    }
    e.rig.setHeat('armL', { heat: this.heat, overheated: this.overT > 0 });
  }

  private coolGun(dt: number) {
    const e = this.e, G = PURGE.gun;
    if (this.overT > 0) {
      this.overT -= dt;
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = 0.12;
        this.game.effects.smoke(e.rig.muzzleWorld('armL', _a), 1, 0.3, 0x5c5854, 1.2, 0.5);
      }
      if (this.overT <= 0) this.heat = 0.6;
    } else if (this.move !== 'fire' || this.mphase !== 'strike') this.heat = Math.max(0, this.heat - G.cool * dt);
    e.rig.setHeat('armL', this.heat > 0 ? { heat: this.heat, overheated: this.overT > 0 } : null);
  }

  onHit(frame: number, amount: number, _dir: THREE.Vector3, hit: HitInfo | undefined, source: Combatant | null) {
    if (!this.active && source) this.activate();
    // stagger build-up from real frame damage and heavy impacts (no stun-lock: cooldown, never mid-strike)
    const S = PURGE.stagger;
    const heavy = hit?.kind === 'slam' || hit?.kind === 'ram' || hit?.kind === 'blast';
    this.poise += frame + (heavy ? amount * 0.4 : 0);
    this.poiseT = S.window;
    if (this.poise >= S.threshold && this.staggerCd <= 0 && this.mphase !== 'strike' && this.move !== 'roar') {
      this.poise = 0;
      this.staggerCd = S.cooldown;
      this.e.rig.flash = 1;
      this.start('stagger');
      this.e.bossSfx('frameHit', 0.1, 1);
    }
  }

  onDeath() {
    this.tele.dispose();
    this.e.rig.clip = null;
    this.e.rig.setHeat('armL', null);
  }

  dispose() {
    this.tele.dispose();
  }

  /** Debug / checkpoint: wake it up at once. */
  get isActive() { return this.active; }
}
