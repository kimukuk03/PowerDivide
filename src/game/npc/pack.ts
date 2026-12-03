import * as THREE from 'three';
import { isHostile, type Combatant, type NoiseEvent, type NpcStateKey, type PackRole } from '../combat';
import type { Enemy } from '../enemy';
import type { Game } from '../game';
import type { Player } from '../player';
import type { Wreck } from '../wreck';
import { NPC } from '../../config/npc';
import { markPlacedParts, noteGroundParts } from './forage';

/**
 * Phase 4: NPC packs (hyena-like pack hunters).
 *
 * A pack is a small group (3-4) of `packHunter` NPCs that share ONE goal. Members still run their
 * own movement / attacks / battery in enemy.ts; the pack decides WHERE the group goes and WHO it
 * fights, and hands each member an order (move to a formation / watch-ring point, rest, attack the
 * shared target from its flank angle, loot a wreck). Pack decisions run on a distance-based tick,
 * never every step. All tuning: NPC.pack in config/npc.ts.
 *
 * Contract used by the main agent: new Packs(game), register(enemy, key), packOf(enemy),
 * update(dt), clear(), list.
 */

export type PackGoal =
  /** Wander as a loose group around the home (leader walks to `Pack.roamPoint`). */
  | { kind: 'roam' }
  /** Whole pack rests (dormant) until `until` (pack clock). */
  | { kind: 'rest'; until: number }
  /** Heard a fight / death: walk there as a group and watch from a ring until it's over. */
  | { kind: 'investigate'; point: THREE.Vector3; since: number; watch: number; yaw: number }
  /** Shared target: members attack it from different directions, staggered. */
  | { kind: 'hunt'; target: Combatant; since: number; reason: 'prey' | 'defend' | 'steal' }
  /** Going for a wreck's battery / scrap / parts (may have to scare off whoever is at it). */
  | { kind: 'loot'; wreck: Wreck; since: number; yaw: number; contester: Combatant | null; mode: 'loot' | 'split' | 'fight' | 'wait' }
  /** Pack broke: run to `rally` (away from `from`). */
  | { kind: 'retreat'; from: THREE.Vector3; rally: THREE.Vector3; until: number }
  /** Gather at `rally` before roaming again. */
  | { kind: 'regroup'; rally: THREE.Vector3; since: number };

/** What one member should do now (cached object per member, rewritten in place). */
export interface PackOrder {
  kind: 'move' | 'rest' | 'attack' | 'loot';
  /** Mode for 'move' orders. */
  state: NpcStateKey;
  speedMul: number;
  target: Combatant | null;
  wreck: Wreck | null;
  /** HUD approach warning (see NpcStatus.approaching). */
  approaching: boolean;
}

interface Slot {
  role: PackRole;
  /** Formation offset around the leader (world-space angle, radius). */
  formAngle: number;
  formRadius: number;
  drift: number;
  reshuffleT: number;
  /** Attack angle off the front line (rad) and watch-ring angle / radius. */
  attackAngle: number;
  stalkAngle: number;
  stalkDist: number;
  strikeUntil: number;
  /** Fights the contester while the others loot. */
  guard: boolean;
  /** Nothing left on the loot wreck this member can use. */
  lootDone: boolean;
  order: PackOrder;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist2d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const DEG = Math.PI / 180;

/** Debug / sim counters (not gameplay). */
export interface PackStats { raids: number; raidsNearPlayer: number; hunts: number; steals: number; loots: number; retreats: number; contests: number }

export class Pack {
  readonly id: number;
  members: Enemy[] = [];
  goal: PackGoal = { kind: 'roam' };
  /** Home point / territory centre of the pack. */
  readonly home: THREE.Vector3;
  /** Members at creation (to judge losses). */
  initialSize = 0;
  /** Current centre of the alive members. */
  readonly centre = new THREE.Vector3();
  /** Sum of the members' combatPower (updated on pack ticks). */
  power = 0;
  avgBattery = 1;
  /** Where the leader is walking while roaming. */
  readonly roamPoint = new THREE.Vector3();
  /** Shared fight target (hunt target or the robot contesting the loot) + the front line yaw. */
  fightTarget: Combatant | null = null;
  frontYaw = 0;

  private slots = new Map<Enemy, Slot>();
  private t = 0;
  private tickT = Math.random() * 0.5;
  private pauseT = 0;
  private nextRaidT = rand(5, 15);
  private nextHuntT = rand(5, 15);
  private avoid = new Map<number, number>();
  private rolled = new WeakSet<NoiseEvent>();
  private noticed: Combatant | null = null;
  private hitBy: Combatant | null = null;
  private hitByT = -99;
  private lostInGoal = 0;
  private farT = 0;
  private lastStrikeT = -99;

  constructor(id: number, home: THREE.Vector3, private game: Game, private stats: PackStats) {
    this.id = id;
    this.home = home.clone();
    this.roamPoint.copy(home);
    this.centre.copy(home);
  }

  get alive() { return this.members.some((m) => m.alive); }
  get leader(): Enemy | null { return this.members[0] ?? null; }

  roleOf(e: Enemy): PackRole | null {
    return this.slots.get(e)?.role ?? null;
  }

  add(e: Enemy) {
    this.members.push(e);
    this.initialSize = this.members.length;
    this.slots.set(e, {
      role: 'flanker', formAngle: 0, formRadius: 3, drift: Math.random() < 0.5 ? -1 : 1, reshuffleT: 0,
      attackAngle: 0, stalkAngle: 0, stalkDist: 10, strikeUntil: 0, guard: false, lootDone: false,
      order: { kind: 'move', state: 'wander', speedMul: 0.4, target: null, wreck: null, approaching: false },
    });
    this.assignRoles();
  }

  /** Roles, formation slots, flank angles. Re-run whenever the pack size changes. */
  private assignRoles() {
    const n = this.members.length;
    const A = NPC.pack.attack;
    const S = NPC.pack.spacing;
    const base = Math.random() * Math.PI * 2;
    let side = Math.random() < 0.5 ? 1 : -1;
    this.members.forEach((m, i) => {
      const s = this.slots.get(m)!;
      s.formRadius = rand(S.min, S.max);
      s.formAngle = base + (i / Math.max(1, n - 1)) * Math.PI * 2 + rand(-0.4, 0.4);
      s.reshuffleT = rand(S.reshuffle[0], S.reshuffle[1]);
      s.stalkAngle = n <= 1 ? 0 : (i / (n - 1) - 0.5) * 100 * DEG + rand(-8, 8) * DEG;
      s.stalkDist = rand(NPC.pack.raid.stalkDist[0], NPC.pack.raid.stalkDist[1]);
      if (i === 0) { s.role = 'leader'; s.attackAngle = 0; return; }
      if (i === 1 && n >= 4) { s.role = 'striker'; s.attackAngle = side * A.strikerDeg * DEG; side = -side; return; }
      s.role = 'flanker';
      s.attackAngle = side * rand(A.flankDeg[0], A.flankDeg[1]) * DEG;
      side = -side;
    });
  }

  // ==================================================================== member hooks
  /** A member saw the player inside its aggro range (or another robot came close). */
  notice(r: Combatant) {
    if (!this.noticed) this.noticed = r;
  }

  /** A member was hit. The pack re-evaluates on its next tick (which is made immediate). */
  onMemberHit(_e: Enemy, src: Combatant | null) {
    if (!src || this.isMember(src)) return;
    this.hitBy = src;
    this.hitByT = this.t;
    this.tickT = Math.min(this.tickT, 0.05);
  }

  /** Nothing left on the loot wreck for this member. */
  markLootDone(e: Enemy) {
    const s = this.slots.get(e);
    if (s) s.lootDone = true;
  }

  isMember(r: Combatant) {
    return (r as Partial<Enemy>).packRef === this;
  }

  /** Two or more members sharing this target: melee swings are staggered via strike slots. */
  coordinates(t: Combatant) {
    return this.fightTarget === t && this.members.length > 1;
  }

  holdsStrike(e: Enemy) {
    return (this.slots.get(e)?.strikeUntil ?? 0) > this.t;
  }

  /** Ask for a strike slot (max N members closing in at once, at least strikeGap s apart). */
  requestStrike(e: Enemy): boolean {
    const A = NPC.pack.attack;
    const s = this.slots.get(e);
    if (!s) return true;
    if (s.strikeUntil > this.t) return true;
    if (this.t - this.lastStrikeT < A.strikeGap) return false;
    let active = 0;
    for (const o of this.slots.values()) if (o.strikeUntil > this.t) active++;
    if (active >= A.maxStrikers) return false;
    s.strikeUntil = this.t + A.strikeHold;
    this.lastStrikeT = this.t;
    return true;
  }

  releaseStrike(e: Enemy) {
    const s = this.slots.get(e);
    if (s) s.strikeUntil = 0;
  }

  /** World yaw (from the target) of this member's attack position: front line + its role angle. */
  attackYaw(e: Enemy): number {
    return this.frontYaw + (this.slots.get(e)?.attackAngle ?? 0);
  }

  /** Waiting point on the ring around the shared target (front / flank by role). */
  attackPoint(e: Enemy, t: Combatant, out: THREE.Vector3): THREE.Vector3 {
    const s = this.slots.get(e);
    const yaw = this.frontYaw + (s?.attackAngle ?? 0);
    const r = NPC.pack.attack.standoff + t.radius;
    return out.set(t.pos.x + Math.sin(yaw) * r, 0, t.pos.z + Math.cos(yaw) * r);
  }

  /** Point a member with a 'move' order walks to (recomputed every step, no allocation). */
  movePoint(e: Enemy, out: THREE.Vector3): THREE.Vector3 {
    const s = this.slots.get(e);
    const g = this.goal;
    const lead = this.leader;
    if (!s || !lead) return out.copy(e.pos);
    switch (g.kind) {
      case 'rest':
        return out.copy(e.pos);
      case 'investigate':
        return this.ringPoint(g.point, g.yaw + s.stalkAngle, s.stalkDist, out);
      case 'loot': {
        const w = g.wreck;
        if (s.lootDone && g.mode !== 'wait') return this.ringPoint(w.pos, s.formAngle, 2.6 + s.formRadius * 0.3, out);
        return this.ringPoint(w.pos, g.yaw + s.stalkAngle, s.stalkDist, out);
      }
      case 'retreat':
      case 'regroup':
        return this.ringPoint(g.rally, s.formAngle, e === lead ? 0 : s.formRadius, out);
      default:
        if (e === lead) return out.copy(this.pauseT > 0 ? e.pos : this.roamPoint);
        return this.ringPoint(lead.pos, s.formAngle, s.formRadius, out);
    }
  }

  /** Where a watching member looks (null = movement direction). */
  lookPoint(): THREE.Vector3 | null {
    const g = this.goal;
    if (g.kind === 'investigate') return g.point;
    if (g.kind === 'loot') return g.wreck.pos;
    return null;
  }

  private ringPoint(c: THREE.Vector3, yaw: number, r: number, out: THREE.Vector3) {
    return out.set(c.x + Math.sin(yaw) * r, 0, c.z + Math.cos(yaw) * r);
  }

  /** The member's current order (cached object, rewritten in place). Called on member think ticks. */
  orderFor(e: Enemy): PackOrder {
    const s = this.slots.get(e)!;
    const o = s.order;
    const g = this.goal;
    const P = NPC.pack;
    o.target = null;
    o.wreck = null;
    o.approaching = false;
    o.speedMul = P.roamSpeedMul;
    const player = this.game.player;
    const nearPlayer = (p: THREE.Vector3) => player.alive && dist2d(p, player.pos) <= P.approachWarnDist;
    switch (g.kind) {
      case 'rest':
        o.kind = 'rest';
        o.state = 'dormant';
        return o;
      case 'hunt':
        o.kind = 'attack';
        o.target = g.target;
        o.approaching = g.target.isPlayer || nearPlayer(g.target.pos);
        return o;
      case 'investigate': {
        this.movePoint(e, _o);
        const d = dist2d(e.pos, _o);
        o.kind = 'move';
        o.state = d > 4 ? 'search' : 'stalk';
        o.speedMul = d > 4 ? 0.8 : 0.4;
        o.approaching = nearPlayer(g.point);
        return o;
      }
      case 'loot': {
        o.approaching = nearPlayer(g.wreck.pos);
        if (g.contester && (g.mode === 'fight' || (g.mode === 'split' && s.guard)) && e.battery01() >= P.raid.grabOnly01) {
          o.kind = 'attack';
          o.target = g.contester;
          o.approaching ||= g.contester.isPlayer;
          return o;
        }
        if (g.mode === 'wait' || s.lootDone) {
          this.movePoint(e, _o);
          const d = dist2d(e.pos, _o);
          o.kind = 'move';
          o.state = d > 4 ? 'search' : 'stalk';
          o.speedMul = d > 4 ? 0.8 : 0.4;
          return o;
        }
        o.kind = 'loot';
        o.wreck = g.wreck;
        return o;
      }
      case 'retreat':
        o.kind = 'move';
        o.state = 'flee';
        o.speedMul = 1;
        return o;
      case 'regroup':
        o.kind = 'move';
        o.state = 'regroup';
        o.speedMul = P.regroupSpeedMul;
        return o;
      default: {
        o.kind = 'move';
        const lead = this.leader;
        if (e === lead) {
          o.state = 'wander';
          o.speedMul = P.roamSpeedMul;
          return o;
        }
        this.movePoint(e, _o);
        const d = dist2d(e.pos, _o);
        o.state = d > P.regroupDist ? 'regroup' : 'wander';
        o.speedMul = d > P.regroupDist ? P.regroupSpeedMul : d > 2 ? P.roamSpeedMul * 1.4 : P.roamSpeedMul;
        return o;
      }
    }
  }

  // ==================================================================== pack brain
  update(dt: number) {
    this.t += dt;
    this.pauseT -= dt;
    // formation drift (cheap)
    const S = NPC.pack.spacing;
    for (const s of this.slots.values()) {
      s.formAngle += s.drift * S.driftSpeed * dt;
      s.reshuffleT -= dt;
    }
    this.tickT -= dt;
    if (this.tickT > 0) return;
    let lost = 0;
    if (this.members.some((m) => !m.alive)) {
      for (const m of this.members) if (!m.alive) { this.slots.delete(m); lost++; }
      this.members = this.members.filter((m) => m.alive);
      if (this.members.length) this.assignRoles();
    }
    this.lostInGoal += lost;
    if (!this.members.length) return;
    this.measure();
    const T = NPC.think;
    const P = NPC.pack.think;
    const pd = this.minPlayerDist();
    this.tickT = pd < T.nearDist ? P.near : pd < T.farDist ? P.mid : P.far;
    this.decide();
  }

  private slowest() {
    let s = Infinity;
    for (const m of this.members) s = Math.min(s, m.moveSpeed);
    return s;
  }

  private minPlayerDist() {
    let d = Infinity;
    for (const m of this.members) d = Math.min(d, m.playerDist);
    return d;
  }

  private measure() {
    this.centre.set(0, 0, 0);
    this.power = 0;
    let b = 0;
    for (const m of this.members) {
      this.centre.add(m.pos);
      this.power += m.combatPower();
      b += m.battery01();
    }
    const n = this.members.length;
    this.centre.multiplyScalar(1 / n);
    this.avgBattery = b / n;
  }

  /** Fighting strength of `r` plus its allies nearby, in pack terms. */
  threatOf(r: Combatant): number {
    const P = NPC.pack;
    let p = r.combatPower() * (r.isPlayer ? P.playerPowerMul : 1) * (this.isBusy(r) ? P.busyMul : 1);
    if (r.isPlayer) return p;
    for (const o of this.game.robots()) {
      if (o === r || o.isPlayer || o.faction !== r.faction || this.isMember(o)) continue;
      // sleeping allies don't join in
      if (dist2d(o.pos, r.pos) <= P.allyRadius && (o as Partial<Enemy>).state !== 'dormant') p += o.combatPower();
    }
    return p;
  }

  /** `r`'s own strength in pack terms (no allies). */
  private soloThreat(r: Combatant): number {
    const P = NPC.pack;
    return r.combatPower() * (r.isPlayer ? P.playerPowerMul : 1) * (this.isBusy(r) ? P.busyMul : 1);
  }

  private isBusy(r: Combatant) {
    if (r.isPlayer) return (r as Player).action?.kind === 'install';
    return !!(r as Partial<Enemy>).isGrafting;
  }

  private hostile(r: Combatant) {
    const lead = this.leader;
    return !!lead && !this.isMember(r) && isHostile(lead, r);
  }

  private setGoal(g: PackGoal) {
    this.goal = g;
    this.lostInGoal = 0;
    this.farT = 0;
    this.fightTarget = g.kind === 'hunt' ? g.target : g.kind === 'loot' ? g.contester : null;
    if (this.fightTarget) this.frontYaw = Math.atan2(this.centre.x - this.fightTarget.pos.x, this.centre.z - this.fightTarget.pos.z);
    for (const s of this.slots.values()) { s.lootDone = false; s.strikeUntil = 0; }
    // members re-read their orders right away
    for (const m of this.members) m.pokeThink();
  }

  /** Why the pack last went back to roaming (debug / tests). */
  lastRoamWhy = '';

  /** The raid's wreck: after a side fight / side loot the pack goes back for it. */
  private prize: Wreck | null = null;
  private prizeUntil = 0;

  private roam(why = '') {
    const pz = this.prize;
    this.prize = null;
    if (pz && !pz.disposed && pz.hasLoot() && this.t < this.prizeUntil && !(this.goal.kind === 'loot' && this.goal.wreck === pz) &&
      this.goal.kind !== 'regroup' && this.goal.kind !== 'retreat') {
      this.lastRoamWhy = `${why} > back to the prize`;
      this.loot(pz);
      return;
    }
    this.lastRoamWhy = why;
    this.setGoal({ kind: 'roam' });
    this.pauseT = 0;
    this.pickRoamPoint();
  }

  private pickRoamPoint() {
    const R = NPC.pack.roamRadius;
    const a = Math.random() * Math.PI * 2;
    const r = R * Math.sqrt(Math.random());
    this.roamPoint.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
  }

  /** Why the last retreat happened (debug / tests). */
  lastRetreat = '';

  private retreat(from: THREE.Vector3, avoid: Combatant | null, why = '') {
    this.lastRetreat = `${why} power ${Math.round(this.power)} vs ${avoid ? Math.round(this.threatOf(avoid)) : '?'}`;
    const R = NPC.pack.retreat;
    const dir = _v.set(this.centre.x - from.x, 0, this.centre.z - from.z);
    if (dir.lengthSq() < 1e-4) dir.set(this.home.x - from.x, 0, this.home.z - from.z);
    if (dir.lengthSq() < 1e-4) dir.set(1, 0, 0);
    dir.normalize();
    const rally = new THREE.Vector3(this.centre.x + dir.x * R.dist, 0, this.centre.z + dir.z * R.dist);
    // fall back toward home, unless home lies past the threat
    if ((this.home.x - this.centre.x) * dir.x + (this.home.z - this.centre.z) * dir.z > 0) rally.lerp(this.home, 0.5);
    if (avoid) this.avoid.set(avoid.uid, this.t + R.avoidTime);
    this.prize = null;
    this.setGoal({ kind: 'retreat', from: from.clone(), rally, until: this.t + R.time });
    this.nextHuntT = this.t + NPC.pack.huntCooldown;
    this.stats.retreats++;
  }

  private hunt(target: Combatant, reason: 'prey' | 'defend' | 'steal') {
    this.setGoal({ kind: 'hunt', target, since: this.t, reason });
    this.stats.hunts++;
    if (reason === 'steal') this.stats.steals++;
    if (reason !== 'defend' && this.game.player.alive && dist2d(target.pos, this.game.player.pos) < NPC.pack.alertDist) this.alert();
  }

  private loot(w: Wreck) {
    const yaw = Math.atan2(this.centre.x - w.pos.x, this.centre.z - w.pos.z);
    this.setGoal({ kind: 'loot', wreck: w, since: this.t, yaw, contester: null, mode: 'loot' });
    this.stats.loots++;
  }

  /** One 'alert' sound from the member closest to the player. */
  private alert() {
    let best: Enemy | null = null;
    for (const m of this.members) if (!best || m.playerDist < best.playerDist) best = m;
    best?.alertSfx();
  }

  private avoided(r: Combatant) {
    return (this.avoid.get(r.uid) ?? -1) > this.t;
  }

  private decide() {
    const g = this.goal;
    const P = NPC.pack;
    const lost = this.lostInGoal;
    // ---- someone hit a member: fight back as a pack or withdraw
    const hb = this.hitBy;
    if (hb && this.t - this.hitByT < 1.5) {
      this.hitBy = null;
      const busyWithIt = (g.kind === 'hunt' && g.target === hb) || (g.kind === 'loot' && g.contester === hb && g.mode !== 'wait');
      if (hb.alive && !busyWithIt && g.kind !== 'retreat' && this.hostile(hb)) {
        // a lone attacker the pack outguns is answered even if its friends are around (the hunt re-checks them)
        const threat = Math.min(this.threatOf(hb), this.soloThreat(hb) * P.engageRatio);
        if (this.power >= threat * P.defendRatio && dist2d(hb.pos, this.home) <= P.chaseMaxFromHome) this.hunt(hb, 'defend');
        else this.retreat(hb.pos, hb, 'hit-by-stronger');
        return;
      }
    }
    this.hitBy = null;

    // a much stronger awake robot (not the one we're after) right next to the pack: get out
    if (g.kind === 'hunt' || g.kind === 'loot' || g.kind === 'investigate' || g.kind === 'roam') {
      const focus = this.fightTarget;
      for (const r of this.game.robots()) {
        if (r === focus || r.isPlayer || !this.hostile(r) || (r as Partial<Enemy>).state === 'dormant') continue;
        if (dist2d(r.pos, this.centre) > P.dangerRadius) continue;
        if (this.soloThreat(r) * P.retreatRatio > this.power) {
          this.retreat(r.pos, r, 'danger-nearby');
          return;
        }
      }
    }

    switch (g.kind) {
      case 'hunt': {
        const tg = g.target;
        if (!tg.alive) {
          this.nextHuntT = this.t + P.huntCooldown;
          const w = this.game.wrecks.nearest(tg.pos, 4, (x) => x.hasLoot());
          if (w) this.loot(w); else this.roam();
          return;
        }
        if (!this.hostile(tg)) { this.roam(); return; }
        const threat = this.threatOf(tg);
        if (this.power < threat * P.retreatRatio || (lost > 0 && this.power < threat * P.continueRatio)) {
          this.retreat(tg.pos, tg, lost > 0 ? 'lost-members' : 'outmatched');
          return;
        }
        if (this.t - g.since > P.huntTimeout || dist2d(tg.pos, this.home) > P.chaseMaxFromHome) {
          this.avoid.set(tg.uid, this.t + P.retreat.avoidTime);
          this.nextHuntT = this.t + P.huntCooldown;
          this.roam();
          return;
        }
        let closest = Infinity;
        for (const m of this.members) closest = Math.min(closest, dist2d(m.pos, tg.pos));
        this.farT = closest > P.chaseFarDist ? this.farT + this.tickT : 0;
        if (this.farT > P.chaseFarTime) {
          // can't catch it (fast / fleeing prey): not worth the battery
          this.avoid.set(tg.uid, this.t + P.retreat.avoidTime);
          this.nextHuntT = this.t + P.huntCooldown;
          this.roam();
          return;
        }
        this.updateFront(tg);
        return;
      }
      case 'retreat':
        if (this.t >= g.until) this.setGoal({ kind: 'regroup', rally: g.rally, since: this.t });
        return;
      case 'regroup': {
        let all = true;
        for (const m of this.members) if (dist2d(m.pos, g.rally) > P.regroup.radius + 3) { all = false; break; }
        if (all || this.t - g.since > P.regroup.timeout) this.roam();
        return;
      }
      case 'investigate':
        this.decideInvestigate(g);
        return;
      case 'loot':
        this.decideLoot(g, lost);
        return;
      case 'rest':
        if (this.t >= g.until || this.noticed) { this.noticed = null; this.roam(); }
        else if (this.listen()) return;
        return;
      default:
        this.decideRoam();
    }
  }

  private updateFront(tg: Combatant) {
    const lead = this.leader;
    if (!lead) return;
    const want = Math.atan2(lead.pos.x - tg.pos.x, lead.pos.z - tg.pos.z);
    let d = want - this.frontYaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.frontYaw += d * 0.25;
  }

  private decideRoam() {
    const P = NPC.pack;
    if (this.listen()) return;
    // the player (or someone) walked up to a member: hunt it only if clearly weaker
    const n = this.noticed;
    this.noticed = null;
    if (n && n.alive && this.hostile(n) && !this.avoided(n)) {
      if (this.power >= this.threatOf(n) * P.engageRatio) { this.hunt(n, 'prey'); return; }
    }
    // low battery: go for a wreck holding battery
    if (this.avgBattery < P.lootHungry01) {
      const c = this.centre;
      const w = this.game.wrecks.nearest(c, P.lootRadius, (x) => x.battery >= 2 && dist2d(x.pos, this.home) <= P.raid.maxFromHome);
      if (w) { this.loot(w); return; }
    }
    // prey: hungry pack, or a badly hurt robot nearby
    if (this.t >= this.nextHuntT) {
      const prey = this.findPrey();
      if (prey) { this.hunt(prey, 'prey'); return; }
    }
    // roam legs and rests
    const lead = this.leader!;
    if (this.pauseT > 0) return;
    if (dist2d(lead.pos, this.roamPoint) < 1.6) {
      const near = this.minPlayerDist() < NPC.activity.nearDist;
      const chance = near ? P.nearRestChance : P.restChance;
      if (Math.random() < chance) {
        const r = near ? P.nearRest : P.rest;
        this.setGoal({ kind: 'rest', until: this.t + rand(r[0], r[1]) });
        return;
      }
      this.pauseT = rand(P.roamPause[0], P.roamPause[1]);
      this.pickRoamPoint();
      for (const s of this.slots.values()) {
        if (s.reshuffleT <= 0) {
          s.reshuffleT = rand(P.spacing.reshuffle[0], P.spacing.reshuffle[1]);
          s.formRadius = rand(P.spacing.min, P.spacing.max);
          s.formAngle += rand(-0.8, 0.8);
        }
      }
    }
  }

  private findPrey(): Combatant | null {
    const P = NPC.pack;
    const hungry = this.avgBattery < P.hungry01;
    let best: Combatant | null = null;
    let bestScore = -Infinity;
    for (const r of this.game.robots()) {
      if (!this.hostile(r) || this.avoided(r)) continue;
      const d = dist2d(r.pos, this.centre);
      if (d > P.preyRadius || dist2d(r.pos, this.home) > P.chaseMaxFromHome) continue;
      const wounded = r.hp01() < P.woundedHp01;
      if (!hungry && !wounded) continue;
      // faster than the pack (e.g. a wheeled scavenger): not worth chasing unless it's bolted down or hurt
      const sp = (r as Partial<Enemy>).moveSpeed;
      if (sp !== undefined && sp > this.slowest() * 1.05 && !wounded && !this.isBusy(r)) continue;
      const threat = this.threatOf(r);
      if (this.power < threat * P.engageRatio) continue;
      const score = this.power / Math.max(1, threat) - d * 0.05 + (wounded ? 1 : 0);
      if (score > bestScore) { bestScore = score; best = r; }
    }
    return best;
  }

  /** Heard a fight / death nearby? Maybe raid it (chance, cooldown, hunger, distance). */
  private listen(): boolean {
    const R = NPC.pack.raid;
    if (this.t < this.nextRaidT) return false;
    const heard = this.game.noisesHeardAt(this.centre);
    for (const n of heard) {
      if (this.rolled.has(n)) continue;
      this.rolled.add(n);
      if (n.source && this.isMember(n.source)) continue;
      if (dist2d(n.pos, this.home) > R.maxFromHome) continue;
      const chance = this.avgBattery < R.hungry01 ? R.hungryChance : R.chance;
      if (Math.random() >= chance) continue;
      // commit: walk there as a group and watch first
      this.nextRaidT = this.t + rand(R.cooldown[0], R.cooldown[1]);
      const yaw = Math.atan2(this.centre.x - n.pos.x, this.centre.z - n.pos.z);
      this.setGoal({ kind: 'investigate', point: n.pos.clone(), since: this.t, watch: 0, yaw });
      this.prize = this.game.wrecks.nearest(n.pos, R.wreckRadius, (x) => x.hasLoot());
      this.prizeUntil = this.t + R.stalkTimeout + R.lootTimeout;
      this.stats.raids++;
      const p = this.game.player;
      if (p.alive && dist2d(n.pos, p.pos) < NPC.pack.alertDist) {
        this.stats.raidsNearPlayer++;
        this.alert();
      }
      return true;
    }
    return false;
  }

  /** Last time (game clock) a combat noise happened within `r` of `p`, or -inf. */
  private lastCombatNear(p: THREE.Vector3, r: number) {
    let last = -Infinity;
    for (const n of this.game.noises) {
      if (n.kind === 'death') continue;
      if (dist2d(n.pos, p) <= r && n.time > last) last = n.time;
    }
    return last;
  }

  private decideInvestigate(g: Extract<PackGoal, { kind: 'investigate' }>) {
    const P = NPC.pack;
    const R = P.raid;
    const now = this.game.stats.time;
    const lead = this.leader!;
    if (this.t - g.since > R.stalkTimeout) { this.roam('stalk-timeout'); return; }
    // arrived at the watch ring?
    const ring = (R.stalkDist[0] + R.stalkDist[1]) / 2;
    if (dist2d(this.centre, g.point) < ring + 5 || dist2d(lead.pos, g.point) < ring + 3) g.watch += this.tickT || 0.5;
    else return;
    // steal: a fighter near the spot that the pack can beat now
    let strongest: Combatant | null = null;
    let strongestThreat = 0;
    for (const r of this.game.robots()) {
      if (!this.hostile(r) || dist2d(r.pos, g.point) > 9) continue;
      const th = this.threatOf(r);
      if (th > strongestThreat) { strongestThreat = th; strongest = r; }
    }
    const quiet = now - this.lastCombatNear(g.point, 10) >= R.quietTime;
    if (g.watch < R.minWatch) return;
    const w = this.game.wrecks.nearest(g.point, R.wreckRadius, (x) => x.hasLoot());
    if (w && this.prize !== w) {
      // remembered: a side fight (steal / defend) doesn't make the pack forget the raid's wreck
      this.prize = w;
      this.prizeUntil = this.t + R.stalkTimeout + R.lootTimeout;
    }
    if (strongest && !this.avoided(strongest) && this.power >= strongestThreat * P.engageRatio && (!quiet || strongest.hp01() < P.woundedHp01)) {
      this.hunt(strongest, 'steal');
      return;
    }
    // still fighting there: wait, unless whoever is at the wreck is bolted down grafting (easy mark)
    const busyMark = !!strongest && !!w && this.isBusy(strongest) && dist2d(strongest.pos, w.pos) <= R.contestRadius &&
      this.power >= strongestThreat * P.defendRatio;
    if (!quiet && !busyMark) return;
    if (w) { this.loot(w); return; }
    if (g.watch > R.minWatch + 6) this.roam('nothing-to-loot');
  }

  private decideLoot(g: Extract<PackGoal, { kind: 'loot' }>, lost: number) {
    const P = NPC.pack;
    const R = P.raid;
    const w = g.wreck;
    if (w.disposed || !w.hasLoot() || this.t - g.since > R.lootTimeout) { this.roam(w.disposed || !w.hasLoot() ? 'loot-empty' : 'loot-timeout'); return; }
    let allDone = true;
    for (const m of this.members) {
      const s = this.slots.get(m)!;
      // a hungry member that gave up earlier (blocked path, part taken) gets another try
      if (s.lootDone && w.battery >= 1 && m.battery01() < 0.9 && m.state !== 'salvage') s.lootDone = false;
      if (!s.lootDone) allDone = false;
    }
    if (allDone && this.t - g.since > 2) { this.roam('loot-all-done'); return; }
    // who's at the wreck?
    let c: Combatant | null = null;
    let cThreat = 0;
    for (const r of this.game.robots()) {
      if (!this.hostile(r) || dist2d(r.pos, w.pos) > R.contestRadius) continue;
      const th = this.threatOf(r);
      if (th > cThreat) { cThreat = th; c = r; }
    }
    if (!c) {
      if (g.contester || g.mode !== 'loot') {
        g.contester = null;
        g.mode = 'loot';
        this.fightTarget = null;
        for (const m of this.members) m.pokeThink();
      }
      return;
    }
    if (lost > 0 && this.power < cThreat * P.continueRatio) { this.retreat(c.pos, c, 'lost-at-loot'); return; }
    const busy = this.isBusy(c);
    let mode: typeof g.mode;
    if (this.power >= cThreat * R.splitRatio || (busy && this.power >= cThreat * P.defendRatio)) mode = 'split';
    else if (this.power >= cThreat * P.engageRatio) mode = 'fight';
    else mode = 'wait';
    // nearly flat: no fighting over it, everyone just grabs what it can
    if (this.avgBattery < R.grabOnly01 && mode !== 'wait') mode = 'loot';
    if (c !== g.contester || mode !== g.mode) {
      if (mode !== 'wait' && g.mode === 'wait') this.stats.contests++;
      g.contester = c;
      g.mode = mode;
      this.fightTarget = mode === 'wait' ? null : c;
      if (this.fightTarget) this.frontYaw = Math.atan2(this.centre.x - c.pos.x, this.centre.z - c.pos.z);
      // guards: the leader + striker (split keeps at least one looter)
      const n = this.members.length;
      const guards = mode === 'split' ? Math.max(1, Math.floor(n / 2)) : 0;
      this.members.forEach((m, i) => { this.slots.get(m)!.guard = i < guards; });
      if (mode !== 'wait' && c.isPlayer && dist2d(c.pos, this.game.player.pos) < 1) this.alert();
      for (const m of this.members) m.pokeThink();
    } else if (this.fightTarget) this.updateFront(c);
  }
}

const _o = new THREE.Vector3();
const _v = new THREE.Vector3();

export class Packs {
  list: Pack[] = [];
  /** Counters for tests / tuning (not gameplay). */
  stats: PackStats = { raids: 0, raidsNearPlayer: 0, hunts: 0, steals: 0, loots: 0, retreats: 0, contests: 0 };
  private byKey = new Map<string, Pack>();
  private nextId = 1;
  private scanParts = true;
  private partScanT = 0;

  constructor(private game: Game) {}

  /** Called once per spawned NPC that has a pack key (same key = same pack). */
  register(e: Enemy, key: string) {
    let p = this.byKey.get(key);
    if (!p) {
      p = new Pack(this.nextId++, e.pos, this.game, this.stats);
      this.byKey.set(key, p);
      this.list.push(p);
    }
    p.add(e);
    e.packRef = p;
  }

  packOf(e: Enemy): Pack | null {
    return e.packRef ?? null;
  }

  update(dt: number) {
    if (this.scanParts) {
      // ground parts lying around at run start belong to the map (NPCs never forage them)
      this.scanParts = false;
      markPlacedParts(this.game);
    }
    this.partScanT -= dt;
    if (this.partScanT <= 0) {
      this.partScanT = 1;
      noteGroundParts(this.game);
    }
    for (const p of this.list) if (p.members.length) p.update(dt);
  }

  clear() {
    this.list = [];
    this.byKey.clear();
    this.scanParts = true;
    this.stats = { raids: 0, raidsNearPlayer: 0, hunts: 0, steals: 0, loots: 0, retreats: 0, contests: 0 };
  }
}
