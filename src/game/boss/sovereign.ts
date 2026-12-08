import * as THREE from 'three';
import { ENCOUNTERS, SOVEREIGN } from '../../config/bosses';
import { angleDiff, clamp, easeOut, lerp, yawOf } from '../../core/utils';
import { REST_ANGLE } from '../../robot/rig';
import type { ClipPhase } from '../../robot/contract';
import { buildDroppedCoat } from '../../robot/models/boss';
import { raycastBoxes } from '../../core/collision';
import { isHostile, type Combatant, type HitInfo } from '../combat';
import type { BeamLook } from '../effects';
import type { Enemy } from '../enemy';
import type { Game } from '../game';
import { Telegraphs } from './telegraph';
import type { BossBrain } from './types';

type MoveName = 'none' | 'palm' | 'sweepBeam' | 'volley' | 'charge' | 'strike' | 'hover' | 'stagger';
type IntroStep = 'wait' | 'shed' | 'turn' | 'stance' | 'descend' | 'done';

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const rand = (a: number, b: number) => a + Math.random() * (b - a);

const BEAM: BeamLook = { color: 0xffc870, coreColor: 0xfff6e0, width: 0.09, glowWidth: 0.32, glowOpacity: 0.55, tipSize: 0.35 };
const BEAM_CHARGED: BeamLook = { color: 0xffb040, coreColor: 0xffffff, width: 0.22, glowWidth: 0.8, glowOpacity: 0.7, tipSize: 0.8 };
const GOLD = 0xffc060;
/** Phase 9: beam lanes read as her cold energy (cyan-white), the charged beam heats white -> orange. */
const BEAM_C = 0x9fe8ff, CHARGE_C = 0xf4f0ff, CHARGE_HOT = 0xff7020;

/**
 * Phase 8 final boss brain: the Sovereign. Intro (on the balcony, back turned: the ceremonial coat
 * comes off, she turns, takes her stance and glides down), then restrained, precise fighting:
 * palm beam, sweeping beam (phase 2), energy bolt volley with limited prediction, a long-telegraphed
 * charged beam with a clear punish window, close-range energy strike, short hover repositioning.
 * Beams hit exactly along the drawn beam. Her wreck is sealed (body and parts stay whole).
 */
export class SovereignBrain implements BossBrain {
  readonly sealedWreck = true;
  intro: IntroStep = 'wait';
  /** Ranged decisions since the last charged beam. */
  private sinceCharge = 0;
  private introT = 0;
  private move: MoveName = 'none';
  private mphase: ClipPhase = 'wind';
  private mt = 0;
  private gapT = 1;
  private dir = 1;
  private lockedYaw = 0;
  private beamYaw = 0;
  private hitSet = new Set<Combatant>();
  private tick = 0;
  private shots = 0;
  private shotT = 0;
  private hoverCd = 2;
  private hoverVec = new THREE.Vector3();
  private closeT = 0;
  private poise = 0;
  private poiseT = 0;
  private staggerCd = 0;
  private strafe = 1;
  private strafeT = 0;
  private lift = 0;
  private last: MoveName = 'none';
  private tele: Telegraphs;
  private coat: THREE.Object3D | null = null;

  constructor(private game: Game, private e: Enemy) {
    this.tele = new Telegraphs(game.world);
    const S = ENCOUNTERS.sovereign.spawn;
    this.lift = S.lift;
    e.rig.bodyState.coat = 1;
  }

  get invulnerable() { return this.intro !== 'done'; }
  /** Scripted position (intro): locomotion / collisions are skipped, pos is set by the brain. */
  get scripted() { return this.intro !== 'done'; }
  /** Flying lift (descent / hover): legs blend into the hover pose. */
  get liftNow() { return this.standing ? 0 : this.lift; }
  /** Standing on the balcony deck before the descent. */
  get standLift() { return this.standing ? this.lift : 0; }
  private get standing() { return this.intro === 'wait' || this.intro === 'shed' || this.intro === 'turn' || this.intro === 'stance'; }

  /** Director: the player entered the furnace hall. */
  begin() {
    if (this.intro !== 'wait') return;
    this.intro = this.retry ? 'stance' : 'shed';
    this.introT = 0;
    this.e.bossSfx('odStart', 0.3, 0.8);
  }

  /** Checkpoint retry: the coat is already off; she waits facing the hall, then only takes her stance and descends. */
  retryStart() {
    this.e.rig.bodyState.coat = 0;
    this.e.setFacing(0);
    this.retry = true;
  }
  private retry = false;

  /** Debug: skip the intro. */
  skipIntro() {
    if (this.intro === 'done') return;
    this.e.rig.bodyState.coat = 0;
    const L = ENCOUNTERS.sovereign.landing;
    this.e.pos.set(L.x, 0, L.z);
    this.lift = 0;
    this.e.setFacing(0);
    this.intro = 'done';
    this.e.bossEngage(this.game.player);
  }

  stateKey() {
    if (this.intro !== 'done') return 'intro';
    return this.e.hp01() > SOVEREIGN.phase2Hp ? 'poised' : 'unbound';
  }
  dangerKey() {
    if (this.intro !== 'done' || this.move === 'none' || this.move === 'stagger' || this.move === 'hover' || this.mphase === 'recover') return null;
    return this.move === 'charge' ? 'chargeBeam' : this.move;
  }

  private get target(): Combatant | null {
    const p = this.game.player;
    return p.alive ? p : null;
  }

  update(dt: number) {
    const e = this.e, rig = e.rig;
    this.tele.clear();
    rig.setArmAngle('armR', REST_ANGLE.beam - 1.1);
    rig.setArmAngle('armL', REST_ANGLE.beam - 1.1);
    if (this.intro !== 'done') { this.stepIntro(dt); return; }
    this.staggerCd -= dt;
    this.hoverCd -= dt;
    this.poiseT -= dt;
    if (this.poiseT <= 0) this.poise = Math.max(0, this.poise - 40 * dt);
    this.lift = Math.max(0, this.lift - dt * 2);

    const t = this.target;
    if (!t) { rig.clip = null; this.move = 'none'; return; }
    const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z;
    const dist = Math.hypot(dx, dz);
    const yawTo = yawOf(dx, dz);
    this.closeT = dist < 4 ? this.closeT + dt : 0;

    if (this.move === 'none') {
      rig.clip = null;
      const p2 = e.hp01() <= SOVEREIGN.phase2Hp;
      this.gapT -= dt * (p2 ? 1.25 : 1);
      e.turnToward(yawTo, 4, dt);
      this.reposition(dt, dist, dx, dz, t);
      if (this.gapT <= 0) this.choose(dist, p2);
    } else this.stepMove(dt, t, dist, yawTo);
  }

  // ------------------------------------------------------------------ intro (simple start; cutscene later)
  private stepIntro(dt: number) {
    const e = this.e, rig = e.rig, I = SOVEREIGN.intro;
    const S = ENCOUNTERS.sovereign.spawn, L = ENCOUNTERS.sovereign.landing;
    this.introT += dt;
    switch (this.intro) {
      case 'wait':
        rig.clip = null;
        e.setFacing(this.retry ? 0 : S.yaw);
        e.pos.set(S.x, 0, S.z);
        break;
      case 'shed': {
        const k = this.introT / I.shed;
        rig.clip = { name: 'shed', phase: k < 0.4 ? 'wind' : k < 0.85 ? 'strike' : 'recover', k: k < 0.4 ? k / 0.4 : k < 0.85 ? (k - 0.4) / 0.45 : (k - 0.85) / 0.15 };
        if (k >= 0.85 && rig.bodyState.coat !== 0) {
          rig.bodyState.coat = 0;
          this.dropCoat();
        }
        if (k >= 1) { this.intro = 'turn'; this.introT = 0; }
        break;
      }
      case 'turn': {
        const k = clamp(this.introT / I.turn, 0, 1);
        rig.clip = { name: 'turn', phase: 'strike', k };
        e.setFacing(S.yaw + angleDiff(S.yaw, 0) * easeOut(k));
        if (k >= 1) { this.intro = 'stance'; this.introT = 0; e.bossSfx('shieldUp', 0.3, 0.8); }
        break;
      }
      case 'stance': {
        const k = clamp(this.introT / I.stance, 0, 1);
        rig.clip = { name: 'stance', phase: 'strike', k };
        e.setFacing(0);
        if (k >= 1) { this.intro = 'descend'; this.introT = 0; }
        break;
      }
      case 'descend': {
        const k = clamp(this.introT / I.descend, 0, 1);
        rig.clip = { name: 'hover', phase: 'strike', k };
        const ek = easeOut(k);
        e.pos.set(lerp(S.x, L.x, ek), 0, lerp(S.z, L.z, ek));
        this.lift = S.lift * (1 - k * k) + Math.sin(k * Math.PI) * 0.6;
        if (Math.random() < 0.5) this.game.effects.glint(_a.copy(e.pos).setY(this.lift + 0.2), GOLD, 0.4, 0.3);
        if (k >= 1) {
          this.lift = 0;
          this.intro = 'done';
          this.gapT = 1.0;
          this.game.effects.ringPulse(_a.copy(e.pos).setY(0.1), GOLD, 4, 0.5);
          e.bossShake(0.2);
          e.bossEngage(this.target);
        }
        break;
      }
    }
  }

  private dropCoat() {
    const e = this.e;
    const coat = buildDroppedCoat(e.rig.look);
    // behind her on the balcony deck (she faces the furnace while shedding)
    coat.position.set(e.pos.x - Math.sin(e.facingYaw) * 1.3, this.lift, e.pos.z - Math.cos(e.facingYaw) * 1.3);
    coat.rotation.y = e.facingYaw;
    coat.scale.setScalar(e.def.scale);
    this.game.world.add(coat);
    this.coat = coat;
  }

  // ------------------------------------------------------------------ fighting
  /** Smooth repositioning: keeps a mid range, circles slowly; never runs away for long. */
  private reposition(dt: number, dist: number, dx: number, dz: number, t: Combatant) {
    const e = this.e;
    const tx = dx / Math.max(dist, 1e-3), tz = dz / Math.max(dist, 1e-3);
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafe *= -1; this.strafeT = rand(2, 3.5); }
    if (dist > 13) e.bossMove(tx, tz, 0.8, t.pos);
    else if (dist < 6) e.bossMove(-tx * 0.8 - tz * this.strafe * 0.6, -tz * 0.8 + tx * this.strafe * 0.6, 0.55);
    else e.bossMove(-tz * this.strafe, tx * this.strafe, 0.4);
  }

  private lastRanged: MoveName = 'none';

  private choose(dist: number, p2: boolean) {
    const t = this.target!;
    const sees = this.e.bossSees(t);
    if (dist < 3.8) {
      if (this.hoverCd <= 0 && this.closeT > 1.4 && Math.random() < 0.5) { this.start('hover'); return; }
      this.start('strike');
      return;
    }
    if (!sees) { this.gapT = 0.3; return; }
    const r = Math.random();
    const opts: MoveName[] = ['palm', 'volley', 'palm', 'volley'];
    if (p2) opts.push('sweepBeam', 'sweepBeam');
    // the charged beam is her signature: random, but never more than 5 ranged moves without it
    this.sinceCharge++;
    if (this.last !== 'charge' && dist > 7 && (r < (p2 ? 0.28 : 0.18) || this.sinceCharge > 5)) { this.sinceCharge = 0; this.start('charge'); return; }
    // Phase 9: ranged picks rotate (the same beam twice in a row is rare), so palm / volley / sweep all come up
    const fresh = opts.filter((o) => o !== this.lastRanged);
    let m = fresh[(Math.random() * fresh.length) | 0];
    if (m === this.last && Math.random() < 0.6) m = opts[(Math.random() * opts.length) | 0];
    this.lastRanged = m;
    this.start(m);
  }

  private start(m: MoveName) {
    this.move = m;
    this.mphase = 'wind';
    this.mt = 0;
    this.tick = 0;
    this.hitSet.clear();
    this.lockedYaw = this.e.facingYaw;
    if (m !== 'stagger' && m !== 'hover') this.last = m;
    if (m === 'sweepBeam') this.dir = Math.random() < 0.5 ? 1 : -1;
    // Phase 9: a precise energy hum on every windup; the charged beam has its own long rising tone
    if (m === 'charge') this.e.bossSfx('odStart', 0.2, 0.7);
    else if (m === 'palm' || m === 'sweepBeam' || m === 'volley') this.e.bossSfx('absorb', 0.2, 0.45);
    if (m === 'volley') { this.shots = SOVEREIGN.volley.count; this.shotT = 0; }
    if (m === 'hover') {
      // glide to the side and back a little (never far)
      const t = this.target;
      const y = t ? yawOf(t.pos.x - this.e.pos.x, t.pos.z - this.e.pos.z) : this.e.facingYaw;
      const s = Math.random() < 0.5 ? 1 : -1;
      this.hoverVec.set(Math.cos(y) * s - Math.sin(y) * 0.6, 0, -Math.sin(y) * s - Math.cos(y) * 0.6).normalize();
      this.hoverCd = SOVEREIGN.hover.cooldown;
      this.e.bossSfx('boost', 0.2, 0.7);
    }
  }

  private end() {
    this.move = 'none';
    this.e.rig.clip = null;
    this.e.rig.telegraph.armL = 0;
    this.e.rig.telegraph.armR = 0;
    const g = SOVEREIGN.gap;
    this.gapT = rand(g[0], g[1]);
  }

  private next(p: ClipPhase) { this.mphase = p; this.mt = 0; this.tick = 0; }

  private stepMove(dt: number, t: Combatant, _dist: number, yawTo: number) {
    const e = this.e, rig = e.rig, V = SOVEREIGN;
    this.mt += dt;
    switch (this.move) {
      case 'palm': {
        const P = V.palm;
        if (this.mphase === 'wind') {
          if (this.mt < P.wind * 0.7) e.turnToward(yawTo, 3, dt);
          const k = clamp(this.mt / P.wind, 0, 1);
          rig.clip = { name: 'palm', phase: 'wind', k };
          rig.telegraph.armR = k;
          this.chargeGlow('armR', k);
          const from = rig.muzzleWorld('armR', _a);
          this.tele.path(from.x, from.z, e.facingYaw, P.range, P.width * 2, k, BEAM_C);
          if (this.mt >= P.wind) { this.lockedYaw = e.facingYaw; this.next('strike'); e.bossSfx('laser', 0.1, 1); }
        } else if (this.mphase === 'strike') {
          rig.clip = { name: 'palm', phase: 'strike', k: clamp(this.mt / P.strike, 0, 1) };
          e.setFacing(this.lockedYaw);
          this.fireBeam(dt, 'armR', this.lockedYaw, P.range, P.dps, P.width, BEAM);
          if (this.mt >= P.strike) { rig.telegraph.armR = 0; this.next('recover'); }
        } else this.recover('palm', P.recover);
        break;
      }
      case 'sweepBeam': {
        const P = V.sweepBeam;
        const half = THREE.MathUtils.degToRad(P.arcDeg) / 2;
        if (this.mphase === 'wind') {
          if (this.mt < P.wind * 0.6) e.turnToward(yawTo, 2.5, dt);
          const k = clamp(this.mt / P.wind, 0, 1);
          rig.clip = { name: 'sweepBeam', phase: 'wind', k, dir: this.dir };
          rig.telegraph.armL = k;
          this.chargeGlow('armL', k);
          this.tele.sector(e.pos.x, e.pos.z, e.facingYaw, P.range, P.arcDeg, k, GOLD);
          if (this.mt >= P.wind) { this.lockedYaw = e.facingYaw; this.next('strike'); e.bossSfx('laser', 0.1, 1); }
        } else if (this.mphase === 'strike') {
          const k = clamp(this.mt / P.strike, 0, 1);
          rig.clip = { name: 'sweepBeam', phase: 'strike', k, dir: this.dir };
          // telegraphed rotation: from one edge of the drawn sector to the other
          this.beamYaw = this.lockedYaw - this.dir * half + this.dir * 2 * half * k;
          e.setFacing(this.lockedYaw + (this.beamYaw - this.lockedYaw) * 0.5);
          this.tele.sector(e.pos.x, e.pos.z, this.lockedYaw, P.range, P.arcDeg, 0.5, GOLD);
          this.fireBeam(dt, 'armL', this.beamYaw, P.range, P.dps, P.width, BEAM);
          if (k >= 1) { rig.telegraph.armL = 0; this.next('recover'); }
        } else this.recover('sweepBeam', P.recover);
        break;
      }
      case 'volley': {
        const P = V.volley;
        if (this.mphase === 'wind') {
          e.turnToward(yawTo, 3, dt);
          const k = clamp(this.mt / P.wind, 0, 1);
          rig.clip = { name: 'volley', phase: 'wind', k };
          rig.telegraph.armL = k;
          this.chargeGlow('armL', k);
          if (this.mt >= P.wind) this.next('strike');
        } else if (this.mphase === 'strike') {
          e.turnToward(yawTo, 2, dt);
          rig.clip = { name: 'volley', phase: 'strike', k: clamp(1 - this.shots / P.count, 0, 1) };
          this.shotT -= dt;
          if (this.shotT <= 0 && this.shots > 0) {
            this.shotT = P.interval;
            this.bolt(t, P.count - this.shots);
            this.shots--;
          }
          if (this.shots <= 0) { rig.telegraph.armL = 0; this.next('recover'); }
        } else this.recover('volley', P.recover);
        break;
      }
      case 'charge': {
        const P = V.charge;
        if (this.mphase === 'wind') {
          // long, loud telegraph: slow tracking during the first half, then locked
          if (this.mt < P.wind * 0.5) e.turnToward(yawTo, 1.4, dt);
          const k = clamp(this.mt / P.wind, 0, 1);
          rig.clip = { name: 'charge', phase: 'wind', k };
          rig.telegraph.armL = k;
          rig.telegraph.armR = k;
          rig.overdrive = k;
          const from = this.handsMid(_a);
          this.tele.path(from.x, from.z, e.facingYaw, P.range, P.width * 2 + 0.6, k, k < 0.7 ? CHARGE_C : CHARGE_HOT);
          if (Math.random() < 0.6) this.game.effects.energyMote(_b.copy(from).add(_c.set(rand(-1.5, 1.5), rand(-1, 1.5), rand(-1.5, 1.5))), from, GOLD, 0.35);
          if (this.mt % 0.4 < dt) e.bossSfx('absorb', 0.1, 0.4 + 0.6 * k);
          if (this.mt >= P.wind) { this.lockedYaw = e.facingYaw; this.next('strike'); e.bossShake(0.35); e.bossSfx('plasmaBoom', 0.1, 1); }
        } else if (this.mphase === 'strike') {
          rig.clip = { name: 'charge', phase: 'strike', k: clamp(this.mt / P.strike, 0, 1) };
          e.setFacing(this.lockedYaw);
          rig.overdrive = 1;
          this.fireBeam(dt, 'both', this.lockedYaw, P.range, P.dps, P.width, BEAM_CHARGED);
          if (this.mt >= P.strike) { rig.telegraph.armL = 0; rig.telegraph.armR = 0; this.next('recover'); }
        } else {
          // punish window: spent, venting heat
          rig.overdrive = Math.max(0, 1 - this.mt);
          if (Math.random() < 0.3) this.game.effects.smoke(_a.copy(e.pos).setY(e.height * 0.6), 1, 0.25, 0xd8d0c0, 1, 0.35);
          this.recover('charge', P.recover);
        }
        break;
      }
      case 'strike': {
        const P = V.strike;
        if (this.mphase === 'wind') {
          if (this.mt < P.wind * 0.7) e.turnToward(yawTo, 5, dt);
          const k = clamp(this.mt / P.wind, 0, 1);
          rig.clip = { name: 'strike', phase: 'wind', k };
          rig.telegraph.armR = k;
          this.tele.sector(e.pos.x, e.pos.z, e.facingYaw, P.reach + e.radius, P.arcDeg, k, GOLD);
          if (this.mt >= P.wind) { this.lockedYaw = e.facingYaw; this.next('strike'); }
        } else if (this.mphase === 'strike') {
          const k = clamp(this.mt / P.strike, 0, 1);
          rig.clip = { name: 'strike', phase: 'strike', k };
          e.setFacing(this.lockedYaw);
          e.bossMove(Math.sin(this.lockedYaw), Math.cos(this.lockedYaw), 1.2);
          if (k >= 0.4 && !this.hitSet.size) this.melee(P.damage, P.knockback, P.reach, P.arcDeg);
          if (k >= 1) { rig.telegraph.armR = 0; this.next('recover'); }
        } else this.recover('strike', P.recover);
        break;
      }
      case 'hover': {
        const H = V.hover;
        const k = clamp(this.mt / H.time, 0, 1);
        rig.clip = { name: 'hover', phase: 'strike', k };
        this.lift = Math.max(this.lift, Math.sin(k * Math.PI) * 0.7);
        e.bossMove(this.hoverVec.x, this.hoverVec.z, H.speed / Math.max(1, e.moveSpeed));
        e.bossRush();
        e.turnToward(yawTo, 5, dt);
        if (Math.random() < 0.6) this.game.effects.glint(_a.copy(e.pos).setY(0.3), GOLD, 0.35, 0.25);
        if (k >= 1) this.end();
        break;
      }
      case 'stagger': {
        rig.clip = { name: 'stagger', phase: 'strike', k: clamp(this.mt / V.stagger.time, 0, 1) };
        rig.telegraph.armL = 0;
        rig.telegraph.armR = 0;
        rig.overdrive = 0;
        if (this.mt >= V.stagger.time) this.end();
        break;
      }
    }
  }

  private recover(name: string, time: number) {
    this.e.rig.clip = { name, phase: 'recover', k: clamp(this.mt / time, 0, 1) };
    if (this.mt >= time) { this.e.rig.overdrive = 0; this.end(); }
  }

  private chargeGlow(slot: 'armL' | 'armR', k: number) {
    if (Math.random() < 0.25 + 0.5 * k) this.game.effects.glint(this.e.rig.muzzleWorld(slot, _d), GOLD, 0.15 + 0.3 * k, 0.12);
  }

  private handsMid(out: THREE.Vector3) {
    const l = this.e.rig.muzzleWorld('armL', _d);
    out.copy(l);
    this.e.rig.muzzleWorld('armR', _d);
    return out.add(_d).multiplyScalar(0.5);
  }

  /** Beam along `yaw` from the hand(s): stops at walls; damages the first hostile robot on it (0.1 s ticks). */
  private fireBeam(dt: number, slot: 'armL' | 'armR' | 'both', yaw: number, range: number, dps: number, width: number, look: BeamLook) {
    const e = this.e, g = this.game;
    const from = slot === 'both' ? this.handsMid(_a) : e.rig.muzzleWorld(slot, _a);
    from.y = Math.max(0.9, Math.min(from.y, e.height * 0.75));
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    let len = raycastBoxes(from.x, from.y, from.z, dx, dz, range, g.obstacles).dist;
    let hit: Combatant | null = null;
    for (const r of g.robots()) {
      if (r === e || !isHostile(e, r)) continue;
      const rx = r.pos.x - from.x, rz = r.pos.z - from.z;
      const along = rx * dx + rz * dz;
      if (along <= 0 || along >= len) continue;
      if (Math.abs(rx * dz - rz * dx) < r.radius + width) { hit = r; len = along; }
    }
    const to = _b.set(from.x + dx * len, from.y, from.z + dz * len);
    g.effects.beam(this, from, to, look);
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.1;
      if (hit) {
        hit.takeDamage(dps * 0.1, _c.set(dx, 0, dz), 0.6, e, { kind: 'beam' });
        g.effects.sparks(to, 5, GOLD, 5);
        g.effects.glint(to, 0xffe0b0, 0.6, 0.12);
      } else if (len < range - 0.1) g.effects.sparks(to, 2, GOLD, 3);
    }
    e.bossSfx('laser', 0.08, 0.7);
  }

  private bolt(t: Combatant, i: number) {
    const e = this.e, g = this.game, P = SOVEREIGN.volley;
    const from = e.rig.muzzleWorld(i % 2 ? 'armR' : 'armL', _a);
    from.y = Math.min(Math.max(from.y, 1), 2.2);
    const d = Math.hypot(t.pos.x - from.x, t.pos.z - from.z);
    const tt = d / P.speed;
    _c.set(t.pos.x + t.vel.x * tt * P.lead - from.x, 0, t.pos.z + t.vel.z * tt * P.lead - from.z).normalize();
    // fan: alternate small offsets so a sidestep beats most of the volley
    const off = ((i % 3) - 1) * THREE.MathUtils.degToRad(P.spreadDeg) * 0.5;
    _c.applyAxisAngle(UP, off);
    g.projectiles.spawn('enemy', from, _c, P.speed, P.damage, 30, 1.5, { look: 'orb', color: GOLD, size: 0.16, blastRadius: 0.7, source: e });
    g.effects.glint(from, GOLD, 0.35, 0.1);
    e.bossSfx('plasmaShot', 0.05, 0.6);
  }

  private melee(damage: number, kb: number, reach: number, arcDeg: number) {
    const e = this.e, g = this.game;
    const half = THREE.MathUtils.degToRad(arcDeg) / 2;
    for (const r of g.robots()) {
      if (r === e || !isHostile(e, r)) continue;
      const dx = r.pos.x - e.pos.x, dz = r.pos.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > reach + e.radius + r.radius) continue;
      if (Math.abs(angleDiff(this.lockedYaw, yawOf(dx, dz))) > half && d > e.radius + r.radius + 0.3) continue;
      this.hitSet.add(r);
      r.takeDamage(damage, _c.set(dx, 0, dz).normalize(), kb, e, { kind: 'melee', pierce: 0.3 });
      const p = _d.copy(r.pos).setY(r.height * 0.6);
      g.effects.sparks(p, 14, GOLD, 8);
      g.effects.flash(p, 0xfff0c0, 0.6, 0.08);
      if (r.isPlayer) g.hitstop(0.06);
    }
    const tip = e.rig.muzzleWorld('armR', _a);
    g.effects.glowBurst(tip, GOLD, 0.2, 1.2, 0.18);
    e.bossSfx('hit', 0.05, 0.9);
  }

  onHit(frame: number, amount: number, _dir: THREE.Vector3, hit: HitInfo | undefined) {
    const S = SOVEREIGN.stagger;
    const heavy = hit?.kind === 'slam' || hit?.kind === 'ram' || hit?.kind === 'blast';
    // the charged beam's recovery is the punish window: she staggers easier then
    const mul = this.move === 'charge' && this.mphase === 'recover' ? 2 : 1;
    this.poise += (frame + (heavy ? amount * 0.4 : 0)) * mul;
    this.poiseT = S.window;
    if (this.poise >= S.threshold && this.staggerCd <= 0 && this.mphase !== 'strike') {
      this.poise = 0;
      this.staggerCd = S.cooldown;
      this.e.rig.flash = 1;
      this.game.effects.hideBeam(this);
      this.start('stagger');
    }
  }

  onDeath() {
    this.game.effects.hideBeam(this);
    this.tele.dispose();
    this.e.rig.clip = null;
    this.e.rig.overdrive = 0;
  }

  dispose() {
    this.game.effects.hideBeam(this);
    this.tele.dispose();
    if (this.coat) { this.coat.removeFromParent(); this.coat = null; }
  }
}
