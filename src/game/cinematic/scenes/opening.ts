import { VANTAGE_PILE } from '../../../config/campaign';
import * as THREE from 'three';
import { t as tr } from '../../../i18n';
import { PARTS } from '../../../config/parts';
import { NO_ACTION } from '../../../robot/contract';
import { buildPartModel } from '../../../robot/partModels';
import type { CineActor, CineHost, Cinematic } from '../types';
import {
  Hider, SetDressing, V, camBlend, crossed, easeIn, easeOut, handOf, lerp, lerpA, quarterShot, seg, shot, smooth, tracer, weldFx, yawTo,
  type Shot,
} from './kit';
import { CollectionTruck } from './vehicle';

/**
 * Phase 9 OPENING (~58 s, first person). No words: a dim overcast slum where robots live off scrap;
 * a friend repairs the player's arm and smiles; the Purge Captain's hammer (the real model, real
 * slam clip) crushes the friend; the slum's old guns bounce off the upper soldiers' armour; the same
 * hammer sweeps the player away (right arm torn off) onto a scrap pile; the player wakes up high up,
 * sees the friends' wrecks loaded onto a collection vehicle that leaves north, sees its arm gone;
 * the view pulls out of first person into the game's quarter view: POWER DIVIDE, then play.
 *
 * Set: the start pocket around the real player start (0, 241), looking north (-z). The real player
 * rig is the body (head hidden in first person); it ends exactly in the real game start state.
 */

/** Beat times (s). */
const T = {
  fadeIn: 2.2,
  friendArrive: [6.0, 8.6],
  s2: 9.0,
  plateUp: 12.0,
  weld: [13.4, 18.0],
  smile: 18.6,
  wind: 19.4, hold: 20.6, strike: 20.95, impact: 21.3, recover: 22.9,
  tiltUp: [22.0, 24.6],
  s4: 25.6,
  soldiersIn: [25.6, 29.0],
  fire: [27.8, 33.0],
  s5: 33.6,
  sweepWind: 34.0, sweepHold: 35.0, sweepStrike: 35.3, sweepHit: 35.52, sweepEnd: 35.75,
  flightEnd: 36.15,
  black: 36.2,
  wake: 37.8,
  load: [38.6, 44.6],
  reach: [44.2, 46.6],
  stump: [46.6, 49.0],
  drive: [48.6, 53.0],
  s7Black: [52.2, 53.2],
  pull: [53.8, 57.4],
  title: 54.6,
  end: 58.4,
};

const P0 = { x: 0, z: 241 };
const FRIEND = { x: 0, z: 239.45 };
/** Captain stands to the friend's left-front, its slam lands on the friend (reach 3.9 m at scale 2). */
const CAP = { x: -3.7, z: 238.1 };
/**
 * The tall scrap pile the sweep throws the player onto: the level's real VANTAGE_PILE (top slab
 * y = h, top landing ~(13.3, 248.3)). `h` here is the eye height on it (slumped, sitting up).
 */
const PILE = { x: VANTAGE_PILE.x + 0.9, z: VANTAGE_PILE.z - 0.9, h: VANTAGE_PILE.h + 0.7 };
const TRUCK0 = { x: 0.8, z: 236.0 };
/** Where the torn right arm comes to rest (on the pile top, a little behind-left of the eye). */
const ARM_REST = new THREE.Vector3(VANTAGE_PILE.x - 1.6, VANTAGE_PILE.h + 0.12, VANTAGE_PILE.z - 0.3);

const dirOf = (yaw: number, pitch: number, out: THREE.Vector3) =>
  out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));

interface Extra { a: CineActor; role: string; home: THREE.Vector3 }

export class OpeningScene implements Cinematic {
  readonly id = 'opening' as const;
  private h!: CineHost;
  private set!: SetDressing;
  private hider!: Hider;
  private t = 0;
  private player!: CineActor;
  private friend!: CineActor;
  private friend2!: CineActor;
  private gunnerFriend!: CineActor;
  private captain!: CineActor;
  private soldiers: CineActor[] = [];
  private shooters: CineActor[] = [];
  private extras: Extra[] = [];
  private truck!: CollectionTruck;
  private eyeH = 1.95;
  private crushed = 0;
  private down = new Set<CineActor>();
  private loaded: { a: CineActor; from: THREE.Vector3; slot: number }[] = [];
  private s7Done = false;
  private finished = false;
  private sfxT = 0;
  private readonly cam = { eye: V(), look: V(), dir: V() };

  start(host: CineHost) {
    this.h = host;
    const g = host.game;
    this.set = new SetDressing(g);
    this.hider = new Hider(g);
    this.hider.around(P0.x, P0.z - 8, 26);
    host.letterbox(true);
    host.fade(1);
    host.atmosphere('opening');
    g.atmosphere.reset(g.level);
    this.set.skyDome(0x5a544a, 0x2e2c2a, 0x3a342c);

    // ---- set dressing: scrap heaps, a bench, a work lamp, the pile the player lands on
    this.set.scrapHeap(-7.5, 233, 2.2, 2.3, 1);
    this.set.scrapHeap(8.2, 236.5, 1.8, 1.9, 2);
    this.set.scrapHeap(-3.5, 227.5, 2.6, 2.6, 3);
    this.set.scrapHeap(9.5, 229, 2.4, 3.2, 4);
    this.set.scrapHeap(-10.5, 240.5, 1.6, 1.6, 5);
    this.set.bench(-4.4, 236.4, 0.2);
    this.set.lamp(-4.2, 2.6, 236.2, 0xffb860, 5, 8);
    this.set.lamp(4.4, 2.5, 234.6, 0xffc070, 4, 7);

    // ---- the player's real body: both arms (the right one is lost in this scene), head hidden in first person
    const p = this.player = host.player();
    p.pos.set(P0.x, 0, P0.z);
    p.yaw = Math.PI;
    p.aimYaw = Math.PI;
    p.rig.setPart('armR', 'basic_arm');
    p.rig.head.visible = false;
    p.rig.action = NO_ACTION;
    p.rig.root.updateMatrixWorld(true);
    const hp = p.rig.head.getWorldPosition(V());
    this.eyeH = Math.max(1.2, hp.y + 0.06);

    // ---- the friend (teal-striped mechanic), a second friend (yellow resident) and a slum gunner friend
    this.friend = host.actor({ type: 'mechanic', x: 2.6, z: 238.4, yaw: -1.2, look: { paint: 0x30b0b0, eyeColor: 0x9ff0d0 }, coverage: 0.7 });
    this.friend.rig.setHeld('armL', 'scrap_plate');
    this.friend2 = host.actor({ type: 'resident', x: 1.9, z: 240.6, yaw: -1.9, look: { paint: 0xe0b040 }, stance: 'chat', coverage: 0.5 });
    this.gunnerFriend = host.actor({ type: 'vigilante', x: 3.4, z: 236.6, yaw: Math.PI, look: { paint: 0xd06a30 }, stance: 'relaxed', coverage: 0.6 });
    this.shooters = [this.gunnerFriend, host.actor({ type: 'gunner', x: -2.6, z: 235.4, yaw: Math.PI, stance: 'relaxed', coverage: 0.5 })];

    // ---- slum daily life
    const ex = (type: string, x: number, z: number, yaw: number, role: string, stance: Parameters<CineHost['actor']>[0]['stance'], look?: object) => {
      const a = host.actor({ type, x, z, yaw, stance, look, coverage: 0.5 });
      this.extras.push({ a, role, home: a.pos.clone() });
      return a;
    };
    ex('laborer', -5.6, 236.0, Math.PI / 2 + 0.2, 'cutter', 'work');
    ex('resident', -2.4, 233.0, 0.4, 'sizer', 'fitPlate');
    ex('mechanic', 4.4, 234.9, Math.PI, 'welder', 'weld');
    ex('scrapper', 4.4, 233.7, 0, 'patient', 'relaxed');
    ex('laborer', -8, 230.2, Math.PI / 2, 'carrier', 'carry');
    ex('resident', -6.2, 239.0, 2.2, 'chatA', 'chat', { paint: 0x8a6ac0 });
    ex('scrapper', -5.0, 240.2, -0.9, 'chatB', 'chat');
    ex('resident', 6.6, 240.0, -1.3, 'sitter', 'relaxed');

    // ---- the Purge Captain (real model, real parts, real clips): hidden until its hammer comes down
    this.captain = host.actor({ type: 'purge_captain', x: CAP.x, z: CAP.z, yaw: yawTo(CAP.x, CAP.z, FRIEND.x, FRIEND.z), coverage: 1 });
    this.captain.visible = false;
    // ---- upper soldiers (size class above the slum), arriving from the north
    this.soldiers = [
      host.actor({ type: 'warden', x: -1.0, z: 222, yaw: 0, coverage: 1 }),
      host.actor({ type: 'sentinel', x: 3.5, z: 221, yaw: 0, coverage: 1 }),
      host.actor({ type: 'sentinel', x: -4.5, z: 220, yaw: 0, coverage: 1 }),
    ];
    for (const s of this.soldiers) s.visible = false;
    // ---- the collection vehicle (enters during the blackout)
    this.truck = new CollectionTruck();
    this.truck.root.visible = false;
    this.set.add(this.truck.root);
    this.update(0);
  }

  update(dt: number): boolean {
    const h = this.h;
    const t = (this.t += dt);
    if (this.finished) return true;
    this.sfxT -= dt;
    h.fade(t < T.fadeIn ? 1 - smooth(t / T.fadeIn) : 0);

    this.life(t, dt);
    this.friendBeat(t, dt);
    this.captainBeat(t, dt);
    this.fight(t, dt);
    this.aftermath(t, dt);
    this.tornStep();
    this.camera(t, dt);

    if (crossed(t, dt, T.title)) h.title(tr('cine.title'));
    if (t >= T.end) { this.finish(); return true; }
    return false;
  }

  // ------------------------------------------------------------------ background life (S1, fleeing in S4)
  private life(t: number, dt: number) {
    const g = this.h.game;
    const panic = t > T.s4;
    for (const e of this.extras) {
      const a = e.a, r = a.rig;
      if (panic && e.role !== 'gone') {
        // everyone runs south-west / east away from the soldiers or ducks behind scrap
        if (e.role === 'sizer' || e.role === 'sitter') { r.stance = 'cower'; a.speed = 0; continue; }
        const away = e.home.x < 0 ? -1 : 1;
        a.yaw = yawTo(a.pos.x, a.pos.z, a.pos.x + away * 2, a.pos.z + 1.2);
        r.stance = 'neutral';
        a.speed = 3.6;
        a.pos.x += Math.sin(a.yaw) * a.speed * dt;
        a.pos.z += Math.cos(a.yaw) * a.speed * dt;
        if (Math.hypot(a.pos.x - P0.x, a.pos.z - P0.z) > 18) { a.visible = false; e.role = 'gone'; }
        continue;
      }
      if (e.role === 'carrier') {
        // carries a scrap bundle across the lane, back and forth
        const k = (t * 0.11) % 2, u = k < 1 ? k : 2 - k;
        a.pos.x = lerp(-8, 7, smooth(u));
        a.yaw = k < 1 ? Math.PI / 2 : -Math.PI / 2;
        a.speed = Math.abs(Math.sin(Math.PI * u)) > 0.05 ? 1.4 : 0;
      }
      if (e.role === 'cutter' && t < T.s4) {
        // cutting scrap: sparks fly off the lead hand toward the ground
        const hp = handOf(r, 'armL', V());
        if (Math.random() < 0.6) g.effects.sparks(hp, 2, 0xffc860, 4.5);
        if (this.sfxT <= 0 && t < T.s2 + 2) { this.sfxT = 0.55; this.h.sfx('scrapCut', 0.5, 0.9 + Math.random() * 0.2); }
      }
      if (e.role === 'welder' && t < T.s4) weldFx(g, handOf(r, 'armL', V()), 0.8);
      if (e.role === 'sizer' && t < T.s4) {
        // holds the plate against itself, tilts to check the size, re-cuts (short sparks)
        r.expr.headPitch = 0.25 + 0.15 * Math.sin(t * 0.9);
        if (Math.sin(t * 0.7) > 0.93) g.effects.sparks(handOf(r, 'armR', V()), 1, 0xffd070, 3);
      }
    }
  }

  // ------------------------------------------------------------------ S2: the friend repairs, smiles
  private friendBeat(t: number, dt: number) {
    const f = this.friend, r = f.rig, g = this.h.game;
    if (this.crushed) {
      // flattened by the hammer (mechanical: the frame folds, nothing organic)
      const k = smooth(seg(this.t, this.crushed, this.crushed + 0.14));
      r.root.scale.set(1 + 0.15 * k, 1 - 0.42 * k, 1 + 0.1 * k);
      return;
    }
    const [a0, a1] = T.friendArrive;
    if (t < a1) {
      const k = smooth(seg(t, a0, a1));
      f.pos.set(lerp(2.6, FRIEND.x, k), 0, lerp(238.4, FRIEND.z, k));
      f.yaw = t < a0 ? -1.2 : lerp(-1.2, 0, smooth(seg(t, a0 + 1, a1)));
      f.speed = t > a0 && t < a1 - 0.4 ? 1.1 : 0;
      if (crossed(t, dt, a1 - 0.3)) this.h.sfx('chirp', 0.7, 1);
      return;
    }
    f.speed = 0;
    f.yaw = 0;
    f.aimYaw = 0;
    // look at the player's right arm (screen left of the friend), crouch a little
    const work = t >= T.s2 && t < T.smile;
    r.crouch = work ? 0.35 : lerp(r.crouch, 0, Math.min(1, dt * 3));
    r.expr.headYaw = work ? 0.35 + 0.1 * Math.sin(t * 1.3) : lerp(r.expr.headYaw, 0, Math.min(1, dt * 4));
    r.expr.headPitch = work ? 0.25 : lerp(r.expr.headPitch, -0.12, Math.min(1, dt * 4));
    // plate up against the arm, then weld it on (service arm + torch sparks at the joint)
    if (t >= T.plateUp && t < T.weld[1]) r.setArmAngle('armL', -1.15 + 0.05 * Math.sin(t * 2));
    const weldOn = t >= T.weld[0] && t < T.weld[1];
    // (no rig 'repair' action: its built-in torch sparks are huge half a metre from the eye)
    r.action = NO_ACTION;
    if (weldOn) r.setArmAngle('armR', -1.0 + 0.06 * Math.sin(t * 5));
    else if (t >= T.weld[1] && t < T.weld[1] + 1) r.setArmAngle('armR', lerp(-1.0, -0.3, smooth(seg(t, T.weld[1], T.weld[1] + 0.8))));
    // the player holds its damaged right arm out for the friend
    const pr = this.player.rig;
    if (t >= T.s2 - 0.5 && t < T.smile + 0.4) pr.setArmAngle('armR', lerp(-0.3, -1.2, smooth(seg(t, T.s2 - 0.5, T.s2 + 0.8))));
    else if (t < T.wind) pr.setArmAngle('armR', lerp(-1.2, -0.3, smooth(seg(t, T.smile + 0.4, T.smile + 1.2))));
    if (weldOn) {
      // weld seam on the forearm (kept small: it is half a metre from the eye)
      const at = this.player.rig.socketWorld('armR', V()).lerp(handOf(pr, 'armR', V()), 0.62);
      if (Math.random() < 0.5) g.effects.glint(at.clone().add(V((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.04, 0)), Math.random() < 0.3 ? 0xffffff : 0xffd070, 0.03 + Math.random() * 0.03, 0.08);
      if (Math.random() < 0.08) g.effects.flash(at, 0xcfe8ff, 0.06, 0.04);
      if (this.sfxT <= 0) { this.sfxT = 0.5 + Math.random() * 0.3; this.h.sfx(Math.random() < 0.7 ? 'weld' : 'maintain', 0.8, 1); }
    }
    if (crossed(t, dt, T.weld[1])) { r.setHeld('armL', null); r.setArmAngle('armL', -0.3); this.h.sfx('maintain', 0.9, 1.1); }
    // finishes, looks up at the player and smiles (eyes squint, head tilt)
    if (t >= T.smile) {
      const k = smooth(seg(t, T.smile, T.smile + 0.9));
      r.expr.smile = k;
      r.expr.headRoll = 0.28 * k;
      r.expr.headPitch = -0.18 * k;
      if (crossed(t, dt, T.smile + 0.5)) this.h.sfx('chirp', 0.8, 1.15);
    }
  }

  // ------------------------------------------------------------------ S3 / S5: the captain's hammer
  private captainBeat(t: number, dt: number) {
    const c = this.captain, r = c.rig;
    if (t < T.wind) return;
    c.visible = true;
    c.aimYaw = c.yaw;
    if (t < T.s5) {
      // vertical slam (real clip), slowed a little for the camera
      if (t < T.hold) r.clip = { name: 'slam', phase: 'wind', k: seg(t, T.wind, T.hold) };
      else if (t < T.strike) r.clip = { name: 'slam', phase: 'hold', k: seg(t, T.hold, T.strike) };
      else if (t < T.impact) r.clip = { name: 'slam', phase: 'strike', k: seg(t, T.strike, T.impact) };
      else r.clip = { name: 'slam', phase: 'recover', k: seg(t, T.impact, T.recover + 1.2) };
      if (crossed(t, dt, T.strike)) this.h.sfx('reel', 1, 0.5);
      if (crossed(t, dt, T.impact)) this.crush();
      // after the slam it looks down at the player
      r.expr.headPitch = t > T.impact + 1 ? 0.35 * smooth(seg(t, T.impact + 1, T.impact + 2)) : 0;
      if (t > T.s4 + 1) {
        // steps toward the player (the sweep needs it a bit closer and facing it)
        const k = smooth(seg(t, T.s4 + 2, T.s5));
        c.pos.set(lerp(CAP.x, -3.2, k), 0, lerp(CAP.z, 238.6, k));
        c.speed = k > 0 && k < 1 ? 1.2 : 0;
        c.yaw = lerpA(yawTo(CAP.x, CAP.z, FRIEND.x, FRIEND.z), yawTo(-3.2, 238.6, P0.x, P0.z), k);
      }
      return;
    }
    c.speed = 0;
    c.yaw = yawTo(c.pos.x, c.pos.z, P0.x, P0.z);
    r.expr.headPitch = 0.2;
    // horizontal sweep (real clip): dir -1 = from its left across to its right (the player flies east)
    const dir = 1;
    if (t < T.sweepHold) r.clip = { name: 'sweep', phase: 'wind', k: seg(t, T.sweepWind, T.sweepHold), dir };
    else if (t < T.sweepStrike) r.clip = { name: 'sweep', phase: 'hold', k: 1, dir };
    else if (t < T.sweepEnd) r.clip = { name: 'sweep', phase: 'strike', k: seg(t, T.sweepStrike, T.sweepEnd), dir };
    else r.clip = { name: 'sweep', phase: 'recover', k: seg(t, T.sweepEnd, T.sweepEnd + 1.2), dir };
    if (crossed(t, dt, T.sweepWind)) this.h.sfx('reel', 1, 0.55);
    if (crossed(t, dt, T.sweepHit)) this.sweepHit();
    if (t > T.black + 0.5) c.visible = false;
  }

  private crush() {
    const h = this.h, g = h.game, f = this.friend;
    this.crushed = this.t;
    const at = V(FRIEND.x, 0.4, FRIEND.z);
    f.collapse(V(0.2, 0, -1), 4);
    f.rig.expr.smile = 0;
    g.effects.flash(at.clone().setY(1.2), 0xfff0d0, 1.4, 0.08);
    g.effects.sparks(at.clone().setY(1.0), 28, 0xffd060, 9);
    g.effects.debris(at, 16, 0x4a4540, 7);
    g.effects.fragments(at, 12, 0x2f8a8a, 8); // the friend's teal paint chips
    g.effects.impactDust(at, true);
    g.effects.ringPulse(at.clone().setY(0.1), 0xffa040, 4, 0.4);
    g.audio.music.cue('none', 0); // Phase 10A: the calm music is CUT by the hammer (no warning before it)
    h.sfx('hammerImpact', 1.2, 1);
    h.sfx('metalCrush', 1, 1);
    h.shake(1.1);
  }

  private sweepHit() {
    const h = this.h, g = h.game, p = this.player;
    const sock = p.rig.socketWorld('armR', V());
    // the right arm is torn off at the socket
    p.rig.setPart('armR', null);
    g.effects.sparks(sock, 26, 0xffd060, 10);
    g.effects.flash(sock, 0xffffff, 1.0, 0.07);
    g.effects.debris(sock, 8, 0x6a6a66, 8);
    g.effects.fragments(sock, 8, 0x8a8e94, 9);
    h.sfx('hammerImpact', 1, 1.3);
    h.sfx('whoosh', 1, 1);
    h.shake(0.8);
    // the torn arm (the same part model) tumbles away and lands on the pile top
    const arm = buildPartModel(PARTS.basic_arm, { look: p.rig.look, side: -1 }).object;
    arm.traverse((o) => { o.castShadow = true; });
    arm.position.copy(sock);
    this.set.add(arm);
    this.torn = { obj: arm, from: sock.clone(), t0: this.t };
  }

  /** Torn arm flight (0.7 s ballistic arc, spinning) to its rest spot on the pile top. */
  private tornStep() {
    const T0 = this.torn;
    if (!T0) return;
    const k = seg(this.t, T0.t0, T0.t0 + 0.7);
    T0.obj.position.copy(T0.from).lerp(ARM_REST, k);
    T0.obj.position.y += Math.sin(Math.PI * k) * 2.2;
    T0.obj.rotation.set(k * 7 + 1.2, k * 3, k * 5 + 0.4);
    if (k >= 1 && !T0.landed) { T0.landed = true; this.h.game.effects.debris(ARM_REST, 4, 0x4a3e32, 3); }
  }

  // ------------------------------------------------------------------ S4: helpless resistance
  private fight(t: number, dt: number) {
    const h = this.h, g = h.game;
    if (t < T.soldiersIn[0] || t > T.black) return;
    const [i0, i1] = T.soldiersIn;
    const spots = [V(-0.6, 0, 233.6), V(3.4, 0, 232.4), V(-3.6, 0, 231.8)];
    this.soldiers.forEach((s, i) => {
      s.visible = true;
      const k = seg(t, i0 + i * 0.4, i1 + i * 0.4);
      const from = [V(-1.0, 0, 222), V(3.5, 0, 221), V(-4.5, 0, 220)][i];
      s.pos.copy(from).lerp(spots[i], easeOut(k));
      s.speed = k > 0 && k < 1 ? 2.6 : 0;
      s.yaw = 0;
      s.aimYaw = yawTo(s.pos.x, s.pos.z, i === 0 ? this.friend2.pos.x : this.shooters[i % 2].pos.x, i === 0 ? this.friend2.pos.z : this.shooters[i % 2].pos.z);
    });
    // slum shooters fire their old guns: rounds glance off the soldiers' armour
    const [f0, f1] = T.fire;
    this.shooters.forEach((s, i) => {
      if (s.visible === false || this.down.has(s)) return;
      s.rig.stance = 'neutral';
      const tgt = this.soldiers[i === 0 ? 1 : 0];
      s.yaw = s.aimYaw = yawTo(s.pos.x, s.pos.z, tgt.pos.x, tgt.pos.z);
      if (t > f0 && t < f1 && Math.random() < dt * 5) {
        const from = s.rig.muzzleWorld('armR', V());
        const hit = tgt.pos.clone().setY(1.6 + Math.random() * 0.8);
        hit.x += (Math.random() - 0.5) * 0.6;
        tracer(g, from, hit, 0xffd890, 0.08);
        g.effects.muzzleFlash(from, hit.clone().sub(from), 1, 0xffc860);
        g.effects.sparks(hit, 5, 0xfff0b0, 6);
        tgt.rig.flash = 0.35;
        h.sfx('oldGun', 0.7, 0.9 + Math.random() * 0.2);
        if (Math.random() < 0.6) h.sfx('ricochet', 0.6, 0.8 + Math.random() * 0.5);
      }
    });
    // the yellow friend runs at the warden with its bare fists and is batted down
    const f2 = this.friend2, w = this.soldiers[0];
    const runK = seg(t, T.fire[0] + 0.6, T.fire[0] + 2.2);
    if (t > T.s4 && !this.down.has(f2)) {
      f2.rig.stance = 'aggressive';
      const target = w.pos.clone().add(V(0.6, 0, 1.4));
      const from = V(1.9, 0, 240.6);
      f2.pos.copy(from).lerp(target, easeIn(runK));
      f2.yaw = f2.aimYaw = yawTo(f2.pos.x, f2.pos.z, w.pos.x, w.pos.z);
      f2.speed = runK > 0 && runK < 1 ? 3.8 : 0;
      if (runK >= 1) {
        this.down.add(f2);
        f2.rig.setArmAngle('armR', -1.5);
        w.rig.setArmAngle('armL', -1.3);
        f2.collapse(V(0.2, 0, 1), 3);
        g.effects.sparks(f2.pos.clone().setY(1.4), 16, 0xffd060, 7);
        h.sfx('heavyHit', 1, 0.8);
        h.sfx('metalCrush', 0.8, 1.2);
      }
    }
    // soldiers answer: precise shots, the orange gunner friend goes down
    if (t > T.fire[0] + 2.6 && t < T.fire[1] + 1) {
      const s = this.soldiers[1], tgt = this.gunnerFriend;
      if (!this.down.has(tgt) && Math.random() < dt * 6) {
        const from = s.rig.muzzleWorld('armR', V());
        tracer(g, from, tgt.pos.clone().setY(1.3), 0x80e0ff, 0.12);
        g.effects.flash(from, 0xa0f0ff, 0.3, 0.05);
        h.sfx('laser', 0.6, 1);
      }
      if (crossed(t, dt, T.fire[1] - 1.0)) {
        this.down.add(tgt);
        tgt.collapse(V(-0.2, 0, 1), 3);
        g.effects.sparks(tgt.pos.clone().setY(1.3), 18, 0xa0f0ff, 7);
        h.sfx('frameHit', 1, 0.9);
      }
      const s2 = this.soldiers[2], t2 = this.shooters[1];
      if (!this.down.has(t2) && t > T.fire[0] + 3.4 && Math.random() < dt * 4) {
        const from = s2.rig.muzzleWorld('armR', V());
        tracer(g, from, t2.pos.clone().setY(1.3), 0x80e0ff, 0.12);
        h.sfx('laser', 0.5, 1.1);
      }
      if (crossed(t, dt, T.fire[1] - 0.2)) {
        this.down.add(t2);
        t2.collapse(V(0.3, 0, 1), 2);
        h.sfx('frameHit', 0.8, 1);
      }
    }
  }

  // ------------------------------------------------------------------ S6: wreck collection
  private aftermath(t: number, dt: number) {
    const h = this.h, g = h.game;
    if (t < T.black + 0.5) return;
    const tr0 = this.truck;
    if (crossed(t, dt, T.black + 0.6)) {
      // during the blackout: the vehicle has come in, the soldiers stand by it, the captain is gone
      tr0.root.visible = true;
      tr0.root.position.set(TRUCK0.x, 0, TRUCK0.z);
      tr0.root.rotation.y = Math.PI;
      this.soldiers[0].pos.set(TRUCK0.x - 2.2, 0, TRUCK0.z + 2.4);
      this.soldiers[1].pos.set(TRUCK0.x + 2.4, 0, TRUCK0.z + 1.0);
      this.soldiers[2].pos.set(TRUCK0.x - 1.6, 0, TRUCK0.z - 3.2);
      for (const s of this.soldiers) { s.speed = 0; s.yaw = s.aimYaw = Math.PI * 0.9; }
      for (const s of this.extras) s.a.visible = false;
      // the wrecks (friends recognisable by their paint) wait by the vehicle
      const wrecks = [this.friend, this.friend2, this.gunnerFriend];
      const lay = [V(TRUCK0.x - 1.4, 0, TRUCK0.z + 4.6), V(TRUCK0.x + 1.6, 0, TRUCK0.z + 4.2), V(TRUCK0.x + 2.8, 0, TRUCK0.z + 2.6)];
      wrecks.forEach((w, i) => {
        w.pos.copy(lay[i]);
        this.loaded.push({ a: w, from: lay[i].clone(), slot: i });
      });
      this.shooters[1].visible = false;
    }
    // crane loads the wrecks one after the other
    const [l0, l1] = T.load;
    const per = (l1 - l0) / this.loaded.length;
    this.loaded.forEach((L, i) => {
      const k = seg(t, l0 + i * per, l0 + (i + 1) * per);
      if (k <= 0) return;
      const to = tr0.cargo(L.slot, V());
      const up = Math.sin(Math.PI * Math.min(1, k * 1.15)) * 2.6;
      L.a.pos.copy(L.from).lerp(to, smooth(seg(k, 0.15, 0.85)));
      L.a.pos.y = Math.max(k >= 1 ? to.y : 0, lerp(0, to.y, smooth(seg(k, 0.6, 0.9))) + up);
      tr0.crane.rotation.y = lerp(0.9 - i * 0.5, 0, smooth(seg(k, 0.2, 0.8)));
      if (crossed(t, dt, l0 + i * per + 0.2)) h.sfx('reel', 0.7, 0.8);
      if (crossed(t, dt, l0 + (i + 1) * per - 0.15)) { h.sfx('thud', 0.6, 1.2); g.effects.sparks(to, 6, 0xffd060, 3); }
    });
    // engine idles, then drives off north (toward the industrial zone / the upper city)
    const [d0, d1] = T.drive;
    const k = seg(t, d0, d1);
    const z = TRUCK0.z - 30 * easeIn(k);
    const moved = Math.abs(z - tr0.root.position.z);
    tr0.root.position.z = z;
    tr0.update(dt, moved);
    for (const L of this.loaded) if (k > 0) { const c = tr0.cargo(L.slot, V()); L.a.pos.copy(c); }
    for (const [i, s] of this.soldiers.entries()) {
      if (k > 0) { s.pos.z -= 6.5 * easeIn(k) * dt * (1 + i * 0.1); s.speed = 2.5; s.yaw = Math.PI; }
    }
    if (this.sfxT <= 0 && t > T.black + 0.8 && t < d1 + 1) {
      this.sfxT = 0.5;
      h.sfx('truckEngine', Math.max(0.15, 0.9 - 0.75 * k), 1 + 0.3 * k);
    }
  }

  // ------------------------------------------------------------------ camera
  private camera(t: number, dt: number) {
    const h = this.h, g = h.game, p = this.player, C = this.cam;
    const eye = C.eye.set(p.pos.x, this.eyeH, p.pos.z);
    let yaw = Math.PI, pitch = -0.05, fov = 52, roll = 0;
    if (t < T.s2) {
      // S1: looking around the workshop lane (left: cutter / plate sizer, right: welder pair), back to the friend
      const k1 = smooth(seg(t, 0.5, 4.2)), k2 = smooth(seg(t, 4.2, 7.0)), k3 = smooth(seg(t, 7.0, 8.8));
      yaw = Math.PI - 0.45 + k1 * 0.0 + k2 * 0.9 - k3 * 0.45;
      yaw = Math.PI + lerp(lerp(0.5, -0.55, k2), -0.05, k3);
      pitch = lerp(-0.08, -0.2, k3);
      yaw += Math.sin(t * 0.7) * 0.02;
    } else if (t < T.wind) {
      // S2: looking down at the friend's hands on the right arm, then up into its face
      const kd = smooth(seg(t, T.s2, T.s2 + 1.5)), ku = smooth(seg(t, T.smile - 0.6, T.smile + 0.6));
      const fh = this.friend.rig.head.getWorldPosition(V());
      const faceYaw = yawTo(eye.x, eye.z, fh.x, fh.z), facePitch = Math.atan2(fh.y - eye.y, Math.hypot(fh.x - eye.x, fh.z - eye.z));
      const arm = this.player.rig.socketWorld('armR', V()).lerp(handOf(this.player.rig, 'armR', V()), 0.6);
      const armYaw = yawTo(eye.x, eye.z, arm.x, arm.z), armPitch = Math.atan2(arm.y - eye.y, Math.hypot(arm.x - eye.x, arm.z - eye.z));
      const workYaw = lerpA(faceYaw, armYaw, 0.55), workPitch = lerp(facePitch, armPitch, 0.6);
      yaw = lerpA(lerpA(Math.PI - 0.05, workYaw, kd), faceYaw, ku);
      pitch = lerp(lerp(-0.2, workPitch, kd), facePitch - 0.04, ku);
      fov = lerp(52, 44, ku);
    } else if (t < T.s4) {
      // S3: on the friend's smile; the hammer falls into frame; jolt; tilt up the haft to the captain
      const kTilt = smooth(seg(t, T.tiltUp[0], T.tiltUp[1]));
      const capYaw = yawTo(P0.x, P0.z, this.captain.pos.x, this.captain.pos.z);
      const head = this.captain.rig.head.getWorldPosition(V());
      const capPitch = Math.atan2(head.y - this.eyeH, Math.hypot(head.x - P0.x, head.z - P0.z));
      const jolt = t > T.impact ? Math.exp(-(t - T.impact) * 5) * 0.25 : 0;
      const fh = this.faceAim ??= (() => { const h0 = this.friend.rig.head.getWorldPosition(V()); return { y: yawTo(P0.x, P0.z, h0.x, h0.z), p: Math.atan2(h0.y - this.eyeH, Math.hypot(h0.x - P0.x, h0.z - P0.z)) }; })();
      // after the impact the eye drops to the wreck, then climbs the haft to the captain
      const kDrop = smooth(seg(t, T.impact + 0.05, T.impact + 0.5));
      yaw = lerpA(fh.y, capYaw, kTilt);
      pitch = lerp(lerp(fh.p - 0.04, -0.45, kDrop) - jolt * 1.4, capPitch * 0.92, kTilt);
      fov = lerp(44, 64, kTilt);
      // knocked back half a step
      eye.z += 0.25 * smooth(seg(t, T.impact, T.impact + 0.3));
    } else if (t < T.s5) {
      // S4: turn to the street: soldiers march in, old guns fire, the yellow friend charges
      const capYaw = yawTo(P0.x, P0.z, this.captain.pos.x, this.captain.pos.z);
      const kIn = smooth(seg(t, T.s4, T.s4 + 1.4));
      const kBack = smooth(seg(t, T.s5 - 1.6, T.s5));
      const ch = this.captain.rig.head.getWorldPosition(V());
      const chPitch = Math.atan2(ch.y - this.eyeH, Math.hypot(ch.x - P0.x, ch.z - P0.z)) * 0.6;
      const fight = Math.PI - 0.16 + 0.1 * Math.sin((t - T.s4) * 0.6);
      yaw = lerpA(lerpA(capYaw, fight, kIn), capYaw + 0.1, kBack);
      pitch = lerp(lerp(0.4, 0.0, kIn), chPitch, kBack);
      fov = lerp(lerp(64, 48, kIn), 58, kBack);
      eye.z += 0.25;
      eye.x += Math.sin(t * 1.7) * 0.03;
    } else if (t < T.sweepHit) {
      // S5: the captain turns; the hammer comes sideways
      const head = this.captain.rig.head.getWorldPosition(V());
      yaw = yawTo(P0.x, P0.z, this.captain.pos.x, this.captain.pos.z) + 0.1;
      pitch = Math.atan2(head.y - this.eyeH, Math.hypot(head.x - P0.x, head.z - P0.z)) * 0.6;
      fov = 58;
      eye.z += 0.25;
    } else if (t < T.black) {
      // hit: fast spin through the air onto the scrap pile (short: no motion sickness)
      const k = seg(t, T.sweepHit, T.flightEnd);
      const top = V(PILE.x - 0.6, PILE.h + 0.2, PILE.z - 0.4);
      eye.set(P0.x, this.eyeH, P0.z + 0.25).lerp(top, easeOut(k));
      eye.y += Math.sin(Math.PI * k) * 2.2;
      yaw = Math.PI + 1.2 + k * Math.PI * 3.2;
      pitch = -0.2 + Math.sin(k * 9) * 0.5;
      roll = k * 2.4;
      fov = 70;
      if (crossed(t, dt, T.flightEnd)) { h.sfx('thud', 1.2, 0.9); h.sfx('metalCrush', 0.6, 0.7); h.shake(0.9); g.effects.debris(top, 10, 0x4a3e32, 5); }
    } else if (t < T.s7Black[1] - 0.05 && !this.s7Done) {
      // S6: wakes up high on the pile; the view rights itself; looks down at the vehicle; reaches; sees the arm gone
      const top = V(PILE.x - 0.6, PILE.h + 0.15, PILE.z - 0.4);
      eye.copy(top);
      const wake = seg(t, T.wake, T.wake + 3);
      // blackout -> flickering wake-up
      const fl = t < T.wake ? 1 : 1 - smooth(wake) + (wake < 0.7 && Math.sin(t * 23) > 0.6 ? 0.35 : 0);
      h.fade(Math.max(fl, t > T.s7Black[0] ? smooth(seg(t, T.s7Black[0], T.s7Black[1] - 0.2)) : 0));
      const truckP = this.truck.root.position;
      const toTruck = yawTo(top.x, top.z, truckP.x, truckP.z + 2);
      const down = Math.atan2(1.2 - top.y, Math.hypot(truckP.x - top.x, truckP.z - top.z));
      const kr = smooth(seg(t, T.reach[0], T.reach[1])), ks = smooth(seg(t, T.stump[0], T.stump[0] + 1)), kb = smooth(seg(t, T.stump[1] - 0.8, T.stump[1]));
      const stumpYaw = yawTo(top.x, top.z, ARM_REST.x, ARM_REST.z), stumpPitch = Math.atan2(ARM_REST.y + 0.2 - top.y, Math.hypot(ARM_REST.x - top.x, ARM_REST.z - top.z));
      yaw = lerpA(toTruck, stumpYaw, ks * (1 - kb));
      pitch = lerp(lerp(down, down + 0.1, kr), stumpPitch, ks * (1 - kb));
      yaw = lerpA(yaw, toTruck - 0.05, kb);
      pitch = lerp(pitch, down * 0.6, kb);
      roll = lerp(0.4, 0.06, smooth(seg(t, T.wake, T.wake + 5))) + Math.sin(t * 0.8) * 0.02;
      fov = 54;
      // the body lies against the pile: reach out with the left hand toward the vehicle
      p.pos.set(top.x, top.y - this.eyeH + 0.05, top.z);
      p.yaw = p.aimYaw = toTruck;
      // while it looks for its right arm the body is out of the way (the eye sits in the shoulder line)
      p.rig.body.visible = !(t > T.stump[0] + 0.3 && t < T.stump[1] - 0.3);
      if (t > T.reach[0]) p.rig.setArmAngle('armL', lerp(-0.3, -1.45, kr) + 0.04 * Math.sin(t * 3));
      if (t > T.stump[0] && t < T.stump[1] && Math.random() < dt * 8) g.effects.sparks(p.rig.socketWorld('armR', V()), 3, 0xffd060, 2.5);
      if (crossed(t, dt, T.wake)) h.sfx('wind', 0.8, 1);
    } else {
      // S7: back on its feet at the real start spot; the camera leaves the head and rises to the game view
      if (!this.s7Done) this.toStartState();
      const k = smooth(seg(t, T.pull[0], T.pull[1]));
      h.fade(1 - smooth(seg(t, T.s7Black[1], T.pull[0] + 0.3)));
      // over the (missing) right shoulder, low and close: one arm, bare frame
      const fp = shot(V(P0.x + 1.0, this.eyeH + 0.15, P0.z + 1.7), V(P0.x - 0.3, this.eyeH - 0.45, P0.z - 4), 50);
      const q = this.quarter ??= quarterShot(g, p.pos);
      // rise behind the head first (no clipping through the body), then over to the quarter view
      const mid = shot(V(P0.x + 0.6, this.eyeH + 2.6, P0.z + 4.5), V(P0.x, 1, P0.z - 3), 46);
      if (k < 0.35) camBlend(h, fp, mid, smooth(k / 0.35)); else camBlend(h, mid, q, smooth((k - 0.35) / 0.65));
      this.set.follow(h.game.cine.cam);
      return;
    }
    // the eye sits a little in front of the head (clear of the own collar / shoulder plates)
    if (t < T.sweepHit || t >= T.black) { eye.x += Math.sin(yaw) * 0.2; eye.z += Math.cos(yaw) * 0.2; }
    dirOf(yaw, pitch, C.dir);
    C.look.copy(eye).add(C.dir);
    h.camera(eye, C.look, fov, roll);
    this.set.follow(h.game.cine.cam);
    // the body follows the head (first person): arms stay in view
    if (t < T.sweepHit) { p.yaw = lerpA(p.yaw, yaw, Math.min(1, dt * 3)); p.aimYaw = p.yaw; }
  }
  private quarter: Shot | null = null;
  private torn: { obj: THREE.Object3D; from: THREE.Vector3; t0: number; landed?: boolean } | null = null;
  private faceAim: { y: number; p: number } | null = null;

  /** The real game start state (one arm, standing at the start, head back on, no leftovers in view). */
  private toStartState() {
    const g = this.h.game, p = this.player;
    this.s7Done = true;
    p.pos.set(P0.x, 0, P0.z);
    p.yaw = p.aimYaw = Math.PI;
    p.rig.head.visible = true;
    p.rig.setPart('armR', g.player.loadout.armR);
    p.rig.setArmAngle('armL', -0.3);
    p.rig.action = NO_ACTION;
    p.rig.crouch = 0;
    p.rig.root.quaternion.identity();
    // the set leaves with the blackout; hidden gameplay things come back now (no pop at the hand-off)
    this.set.root.visible = false;
    this.truck.root.visible = false;
    for (const a of [this.friend, this.friend2, this.gunnerFriend, this.captain, ...this.soldiers, ...this.shooters, ...this.extras.map((e) => e.a)]) a.visible = false;
    this.hider.restore();
    this.h.atmosphere(null);
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    const g = this.h.game;
    if (!this.s7Done) this.toStartState();
    const p = g.player;
    // the gameplay player keeps its real start state (the rig's armR follows the real loadout)
    p.rig.setPart('armR', p.loadout.armR);
    p.rig.head.visible = true;
    p.rig.root.position.copy(p.pos);
  }

  dispose() {
    this.hider.restore();
    const r = this.h.game.player.rig;
    r.head.visible = true;
    r.expr.headYaw = r.expr.headPitch = r.expr.headRoll = r.expr.smile = 0;
    this.set.dispose();
  }
}
