import { t as tr } from '../../../i18n';
import { NO_ACTION } from '../../../robot/contract';
import type { SlotId } from '../../../config/parts';
import type { Wreck } from '../../wreck';
import type { CineActor, CineHost, Cinematic } from '../types';
import { Hider, SetDressing, V, camBlend, camShot, crossed, handOf, lerp, lerpA, seg, shot, smooth, weldFx, yawTo } from './kit';

/**
 * Phase 9 ENDING (~56 s, no words, no choice UI). Built on the real world and the REAL player rig:
 *  S1 the player walks to the sovereign's sealed wreck, kneels, reaches for her parts as it did all game
 *  S2 stops just short: looks at its own body, back at her parts, withdraws the hand, stands, leaves
 *  S3 at the furnace-side console: the refinery stops (LevelRuntime.setRefinery(false)); west hall, furnace
 *  S4 disarm: heavy weapons / back weapon / heavy legs / excess plates come off (real rig, eject effects,
 *     the parts drop as real pickups); both arms become plain basic arms; light armour stays
 *  S5 the same slum as the opening, transformed: clear blue sky, warm sun ('ending' atmosphere), calm life
 *  S6 mirror of the opening: first person of a small robot repaired by the disarmed player, who smiles;
 *     slow fade, POWER DIVIDE + credits. Done -> the game's clear screen.
 * finish(): refinery stopped + the real player disarmed (idempotent).
 */
const T = {
  fadeIn: 0.8,
  walk: [0.6, 4.4],
  reach: [4.6, 6.4],
  lookSelf: [7.0, 8.2],
  lookHer: [8.2, 9.2],
  withdraw: [9.2, 10.2],
  stand: [10.2, 10.9],
  leave: [10.9, 12.6],
  console: [12.6, 19.4],
  refinery: 14.2,
  west: [15.2, 17.3],
  furnace: [17.3, 19.4],
  disarm: [19.4, 29.4],
  slum: [30.0, 38.0],
  fp: [38.0, 56.0],
  plate: [38.8, 40.0],
  weld: [40.0, 44.2],
  smile: 44.8,
  fadeOut: [48.4, 51.4],
  credits: 51.4,
  end: 57.5,
};
const CONSOLE = { x: -22, z: -152.6 };
const DISARM = { x: -4.5, z: -136.5 };
/** The small robot's eye (first person in S6) and the player in front of it. */
const FP = { x: 0.6, z: 238.4, y: 1.25 };
const HEAVY_LEGS = new Set(['legs_tracked', 'legs_thruster', 'legs_wheeled']);

export class EndingScene implements Cinematic {
  readonly id = 'ending' as const;
  private h!: CineHost;
  private set: SetDressing | null = null;
  private hider!: Hider;
  private t = 0;
  private done = false;
  private p!: CineActor;
  private wreck: Wreck | null = null;
  private target = V();
  private approach = V();
  private from = V();
  private refineryOff = false;
  private disarmed = false;
  private steps: (() => void)[] = [];
  private stepAt: number[] = [];
  private slumOn = false;
  private small: CineActor | null = null;
  private folk: CineActor[] = [];
  private sfxT = 0;

  start(host: CineHost) {
    this.h = host;
    const g = host.game;
    this.hider = new Hider(g);
    host.letterbox(true);
    host.fade(1);
    const p = this.p = host.player();
    this.wreck = g.wrecks.list.find((w) => w.typeId === 'sovereign') ?? null;
    const w = this.wreck;
    if (w) {
      w.corePoint(this.target);
      const dx = p.pos.x - this.target.x, dz = p.pos.z - this.target.z, d = Math.hypot(dx, dz) || 1;
      this.approach.set(this.target.x + (dx / d) * 1.5, 0, this.target.z + (dz / d) * 1.5);
      // start within a few steps of her (the cut from the fight hides the jump)
      this.from.set(this.target.x + (dx / d) * Math.min(d, 6.5), 0, this.target.z + (dz / d) * Math.min(d, 6.5));
    } else {
      this.target.set(p.pos.x, 0.5, p.pos.z - 3);
      this.approach.copy(p.pos);
      this.from.copy(p.pos);
    }
    p.pos.copy(this.from);
    p.yaw = p.aimYaw = yawTo(p.pos.x, p.pos.z, this.target.x, this.target.z);
    p.rig.action = NO_ACTION;
    this.hider.around(this.target.x, this.target.z, 30, { npcs: false, wrecks: false, parts: false });
    this.update(0);
  }

  update(dt: number): boolean {
    if (this.done) return true;
    const t = (this.t += dt);
    this.sfxT -= dt;
    if (t < T.console[0]) this.atWreck(t, dt);
    else if (t < T.disarm[0]) this.atConsole(t, dt);
    else if (t < T.slum[0]) this.disarm(t);
    else this.slum(t, dt);
    if (t >= T.end) { this.finish(); return true; }
    return false;
  }

  // ------------------------------------------------------------------ S1 + S2
  private atWreck(t: number, dt: number) {
    const h = this.h, p = this.p, r = p.rig;
    h.fade(t < T.fadeIn ? 1 - smooth(t / T.fadeIn) : t > T.console[0] - 0.6 ? smooth(seg(t, T.console[0] - 0.6, T.console[0])) : 0);
    const wk = seg(t, T.walk[0], T.walk[1]);
    const toHer = yawTo(p.pos.x, p.pos.z, this.target.x, this.target.z);
    if (t < T.leave[0]) {
      p.pos.copy(this.from).lerp(this.approach, smooth(wk));
      p.speed = wk > 0.05 && wk < 0.95 ? 1.4 : 0;
      p.yaw = p.aimYaw = lerpA(p.yaw, toHer, Math.min(1, dt * 4));
    }
    // kneel and reach (the real grab reach: arm + torso), hold, look at itself, at her, withdraw
    const reach = seg(t, T.reach[0], T.reach[1]) * (1 - seg(t, T.withdraw[0], T.withdraw[1]));
    if (t >= T.reach[0] && t < T.stand[1]) r.action = { kind: 'grab', slot: 'armL', progress: 0.45 * smooth(reach), lookYaw: toHer };
    else r.action = NO_ACTION;
    const self = smooth(seg(t, T.lookSelf[0], T.lookSelf[0] + 0.6)) * (1 - smooth(seg(t, T.lookHer[0], T.lookHer[0] + 0.6)));
    const her = smooth(seg(t, T.lookHer[0], T.lookHer[0] + 0.6)) * (1 - smooth(seg(t, T.withdraw[1], T.stand[1])));
    r.expr.headPitch = 0.55 * self + 0.3 * her;
    r.expr.headYaw = -0.55 * self;
    r.expr.headRoll = 0.12 * self;
    if (t >= T.leave[0]) {
      // turns away and walks off
      const k = seg(t, T.leave[0], T.leave[1]);
      p.yaw = p.aimYaw = lerpA(toHer, toHer + Math.PI * 0.85, smooth(seg(k, 0, 0.4)));
      if (k > 0.3) { p.pos.x += Math.sin(p.yaw) * 1.2 * dt; p.pos.z += Math.cos(p.yaw) * 1.2 * dt; p.speed = 1.2; }
    }
    if (crossed(t, dt, T.reach[0] + 0.4)) h.sfx('grab', 0.4, 0.8);
    if (crossed(t, dt, T.withdraw[0])) h.sfx('odEnd', 0.4, 0.8);

    // camera: low side tracking shot, then close on its head
    const tg = this.target, ap = this.approach;
    const dx = ap.x - tg.x, dz = ap.z - tg.z, d = Math.hypot(dx, dz) || 1;
    const nx = -dz / d, nz = dx / d;
    const mid = V((ap.x + tg.x) / 2, 0.9, (ap.z + tg.z) / 2);
    const side = shot(V(mid.x + nx * 4.6 + (dx / d) * 1.2, 1.5, mid.z + nz * 4.6 + (dz / d) * 1.2), mid, 42);
    const head = r.head.getWorldPosition(V());
    // from beside her wreck, looking back up at its face (her parts in the foreground)
    const close = shot(V(tg.x + nx * 1.3 - (dx / d) * 0.4, Math.max(1.2, head.y - 0.5), tg.z + nz * 1.3 - (dz / d) * 0.4), V(head.x, head.y - 0.25, head.z), 36);
    const kc = smooth(seg(t, T.lookSelf[0] - 0.8, T.lookSelf[0]));
    const ko = smooth(seg(t, T.stand[1], T.leave[1]));
    if (kc <= 0) camShot(h, side);
    else if (ko <= 0) camBlend(h, side, close, kc);
    else camBlend(h, close, shot(side.pos.clone().add(V(0, 0.6, 0)), mid, 44), ko);
  }

  // ------------------------------------------------------------------ S3
  private atConsole(t: number, dt: number) {
    const h = this.h, p = this.p, r = p.rig;
    if (crossed(t, dt, T.console[0]) || p.pos.distanceTo(V(CONSOLE.x, 0, CONSOLE.z)) > 0.1) {
      p.pos.set(CONSOLE.x, 0, CONSOLE.z);
      p.yaw = p.aimYaw = Math.PI;
      p.speed = 0;
      r.expr.headPitch = r.expr.headYaw = r.expr.headRoll = 0;
    }
    h.fade(t < T.console[0] + 0.6 ? 1 - smooth(seg(t, T.console[0], T.console[0] + 0.6)) : t > T.console[1] - 0.4 ? smooth(seg(t, T.console[1] - 0.4, T.console[1])) * 0.6 : 0);
    r.action = t < T.refinery + 0.6 ? { kind: 'grab', slot: 'armR', progress: 0.32 * smooth(seg(t, T.console[0] + 0.4, T.refinery - 0.2)), lookYaw: Math.PI } : NO_ACTION;
    if (crossed(t, dt, T.refinery)) this.stopRefinery(true);
    if (t < T.west[0]) {
      camShot(h, shot(V(CONSOLE.x + 1.8, 2.6, CONSOLE.z + 3.2), V(CONSOLE.x - 0.4, 1.1, CONSOLE.z - 2.4), 42));
    } else if (t < T.furnace[0]) {
      // the west processing hall: disassembly rigs and belts standing still
      const k = smooth(seg(t, T.west[0], T.west[1]));
      camShot(h, shot(V(-29, lerp(9, 8, k), lerp(-94, -97, k)), V(-40, 2.2, -106), 50));
    } else {
      // the furnace: the feed has stopped
      const k = smooth(seg(t, T.furnace[0], T.furnace[1]));
      camShot(h, shot(V(lerp(9, 7, k), 3.2, lerp(-134, -137, k)), V(0, 7, -160), 46));
    }
  }

  private stopRefinery(fx: boolean) {
    if (this.refineryOff) return;
    this.refineryOff = true;
    const g = this.h.game;
    g.levelRuntime?.setRefinery?.(false);
    if (!fx) return;
    const at = V(CONSOLE.x, 1.3, CONSOLE.z - 1.9);
    g.effects.flash(at, 0x80ffb0, 0.6, 0.15);
    g.effects.ringPulse(at.clone().setY(0.1), 0x80ffb0, 3, 0.6);
    this.h.sfx('powerDown', 1, 1);
    this.h.sfx('install', 0.6, 0.7);
    this.h.shake(0.15);
  }

  // ------------------------------------------------------------------ S4
  private disarm(t: number) {
    const h = this.h, p = this.p, r = p.rig;
    if (!this.steps.length && !this.disarmed) {
      p.pos.set(DISARM.x, 0, DISARM.z);
      p.yaw = p.aimYaw = 0.35;
      r.action = NO_ACTION;
      this.planDisarm();
    }
    h.fade(t < T.disarm[0] + 0.5 ? 0.6 * (1 - smooth(seg(t, T.disarm[0], T.disarm[0] + 0.5))) : t > T.slum[0] - 0.6 ? smooth(seg(t, T.slum[0] - 0.6, T.slum[0])) : 0);
    for (let i = 0; i < this.steps.length; i++) {
      if (this.stepAt[i] >= 0 && t >= this.stepAt[i]) {
        this.stepAt[i] = -1;
        this.steps[i]();
        this.hider.around(DISARM.x, DISARM.z, 14, { npcs: false, wrecks: false, parts: false });
      }
    }
    // looks at its hands at the end: lighter, both arms
    r.expr.headPitch = t > T.disarm[1] - 2.4 ? 0.35 * smooth(seg(t, T.disarm[1] - 2.4, T.disarm[1] - 1.6)) : 0;
    const k = smooth(seg(t, T.disarm[0], T.disarm[1]));
    const fwd = V(Math.sin(p.yaw), 0, Math.cos(p.yaw)), right = V(-fwd.z, 0, fwd.x);
    const c = V(DISARM.x, 0, DISARM.z).addScaledVector(fwd, lerp(4.4, 3.4, k)).addScaledVector(right, lerp(1.8, 1.0, k)).setY(lerp(1.9, 1.6, k));
    camShot(h, shot(c, V(DISARM.x, 1.25, DISARM.z), 40));
  }

  /** One timed step per heavy item: back weapon, each non-basic arm, heavy legs, then the excess plates. */
  private planDisarm() {
    const g = this.h.game, P = g.player;
    const out: (() => void)[] = [];
    const eject = (slot: SlotId, put: string | null) => () => {
      const id = P.loadout[slot];
      const from = slot === 'extra' || slot === 'legs' ? P.rig.root.position.clone().setY(slot === 'legs' ? 0.6 : 1.6) : P.rig.socketWorld(slot, V());
      const skin = P.rig.partSkin(slot);
      P.debugEquip(slot, put);
      if (id) {
        const side = slot === 'armL' ? 1 : -1;
        const v = V(Math.cos(this.p.yaw) * side * 2.5, 0, -Math.sin(this.p.yaw) * side * 2.5);
        g.pickups.addPart(id, from, true, v, Math.max(0.6, from.y), skin);
      }
      g.effects.sparks(from, 16, 0xffc060, 7);
      g.effects.flash(from, 0xfff0c0, 0.45, 0.06);
      g.effects.debris(from, 3, 0x6a6a66, 4);
      this.h.sfx('eject', 0.9, 1);
    };
    const lo = P.loadout;
    if (lo.extra) out.push(eject('extra', null));
    if (lo.armR !== 'basic_arm') out.push(eject('armR', 'basic_arm'));
    if (lo.armL !== 'basic_arm') out.push(eject('armL', 'basic_arm'));
    if (lo.legs && HEAVY_LEGS.has(lo.legs)) out.push(eject('legs', 'legs_biped'));
    // excess armour: down to a light cover
    out.push(() => this.shedPlates(0.35, true));
    const t0 = T.disarm[0] + 1.0, span = (T.disarm[1] - 3.2) - t0;
    this.steps = out;
    this.stepAt = out.map((_, i) => t0 + (span * i) / Math.max(1, out.length - 1));
    out.push(() => { this.disarmed = true; });
    this.stepAt.push(T.disarm[1] - 3);
  }

  private shedPlates(keep: number, fx: boolean) {
    const g = this.h.game, r = g.player.rig, a = r.armor;
    if (!a.usesPlates) return;
    const { total } = a.plateCount();
    const at = V();
    let n = 0;
    while (a.presentPlates() > Math.ceil(total * keep) && n < 60) {
      if (!a.takePlate(at)) break;
      n++;
      if (fx && n % 2 === 0) { g.effects.debris(at, 1, 0x8a8e94, 4); g.effects.sparks(at, 2, 0xffd070, 4); }
    }
    if (fx && n) this.h.sfx('crush', 0.4, 1.4);
  }

  /** The real player as the ending leaves it (idempotent; also the skip path). */
  private disarmNow() {
    const P = this.h.game.player;
    if (P.loadout.extra) P.debugEquip('extra', null);
    if (P.loadout.armR !== 'basic_arm') P.debugEquip('armR', 'basic_arm');
    if (P.loadout.armL !== 'basic_arm') P.debugEquip('armL', 'basic_arm');
    if (P.loadout.legs && HEAVY_LEGS.has(P.loadout.legs)) P.debugEquip('legs', 'legs_biped');
    this.shedPlates(0.35, false);
    this.disarmed = true;
  }

  // ------------------------------------------------------------------ S5 + S6
  private slum(t: number, dt: number) {
    const h = this.h, g = h.game;
    if (!this.slumOn) this.buildSlum();
    // folk: calm maintenance, small sparks, one carrier strolling
    for (const [i, a] of this.folk.entries()) {
      if (a.rig.stance === 'weld' && Math.random() < 0.5) weldFx(g, handOf(a.rig, 'armL', V()), 0.6);
      if (i === 0) { const k = (t * 0.06) % 2, u = k < 1 ? k : 2 - k; a.pos.x = lerp(-7, 6, smooth(u)); a.yaw = k < 1 ? Math.PI / 2 : -Math.PI / 2; a.speed = 1.1; }
    }
    if (this.sfxT <= 0) { this.sfxT = 1.6 + Math.random(); h.sfx(Math.random() < 0.5 ? 'maintain' : 'chirp', 0.35, 0.9 + Math.random() * 0.3); }
    if (t < T.fp[0]) {
      h.fade(1 - smooth(seg(t, T.slum[0] + 0.2, T.slum[0] + 1.6)) + (t > T.fp[0] - 0.35 ? smooth(seg(t, T.fp[0] - 0.35, T.fp[0])) : 0));
      // S5: wide, warm: the same start pocket, calm life
      const k = smooth(seg(t, T.slum[0], T.fp[0]));
      camShot(h, shot(V(lerp(6.5, 4.2, k), lerp(3.4, 2.3, k), lerp(244.5, 242.5, k)), V(lerp(-2, -0.5, k), 1.2, 235), 50));
      this.set!.follow(g.cine.cam);
      return;
    }
    // S6: first person of a small robot; the disarmed player repairs it and smiles
    const s = this.small!, r = s.rig;
    const tf = t;
    h.fade(tf < T.fp[0] + 0.35 ? 1 - smooth(seg(tf, T.fp[0], T.fp[0] + 0.35)) : tf > T.fadeOut[0] ? smooth(seg(tf, T.fadeOut[0], T.fadeOut[1])) : 0);
    if (tf >= T.plate[0] && tf < T.weld[1]) r.setArmAngle('armL', lerp(-0.3, -0.8, smooth(seg(tf, T.plate[0], T.plate[1]))));
    const welding = tf >= T.weld[0] && tf < T.weld[1];
    // no rig 'repair' action here: its built-in torch sparks are huge this close to the eye; the
    // right hand works the seam instead (small glints below)
    r.action = NO_ACTION;
    if (welding) r.setArmAngle('armR', -0.95 + 0.06 * Math.sin(tf * 5));
    else if (tf < T.weld[1] + 1) r.setArmAngle('armR', lerp(-0.95, -0.3, smooth(seg(tf, T.weld[1], T.weld[1] + 0.8))));
    r.crouch = tf < T.weld[1] ? 0.7 : lerp(r.crouch, 0.3, Math.min(1, dt * 3));
    const seam = V(FP.x + 0.15, 0.85, FP.z - 0.5);
    if (welding) {
      // right under the eye: tiny glints, not particle sparks (those read as huge blocks this close)
      if (Math.random() < 0.5) g.effects.glint(seam.clone().add(V((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.04, 0)), Math.random() < 0.3 ? 0xffffff : 0xffd070, 0.03 + Math.random() * 0.03, 0.08);
      if (this.sfxT <= 0.8 && Math.random() < dt * 3) h.sfx(Math.random() < 0.6 ? 'weld' : 'maintain', 0.6, 1.1);
    }
    if (crossed(tf, dt, T.weld[1])) { r.setHeld('armL', null); r.setArmAngle('armL', -0.3); h.sfx('maintain', 0.8, 1.2); }
    const sk = smooth(seg(tf, T.smile, T.smile + 1.0));
    r.expr.smile = sk;
    r.expr.headRoll = 0.25 * sk;
    r.expr.headPitch = welding ? 0.35 : -0.15 * sk;
    if (crossed(tf, dt, T.smile + 0.5)) h.sfx('chirp', 0.8, 1.2);
    if (crossed(tf, dt, T.credits)) { h.title(tr('cine.title')); h.credits(true); h.sfx('wind', 0.4, 1.1); }
    // the eye: down at the hands on its chest while welded, then up into the face
    const head = r.head.getWorldPosition(V());
    const eye = V(FP.x, FP.y, FP.z);
    const down = smooth(seg(tf, T.plate[0], T.plate[1])) * (1 - smooth(seg(tf, T.weld[1] - 0.2, T.smile)));
    const look = head.clone().lerp(seam, 0.4 * down);
    look.y -= 0.05;
    camShot(h, shot(eye, look, lerp(50, 46, sk)));
    this.set!.follow(g.cine.cam);
  }

  private buildSlum() {
    const h = this.h, g = h.game;
    this.slumOn = true;
    this.stopRefinery(false);
    if (!this.disarmed) this.disarmNow();
    h.atmosphere('ending');
    g.atmosphere.reset(g.level);
    this.set = new SetDressing(g);
    this.set.skyDome(0xd4e6f2, 0x4f94d8, 0x9a8a70);
    this.hider.around(0, 236, 26);
    // calm residents: a carrier, someone welding another's arm, plates sized, a chat, a small one resting
    const a = (type: string, x: number, z: number, yaw: number, stance: Parameters<CineHost['actor']>[0]['stance'], look?: object) => {
      const r = h.actor({ type, x, z, yaw, stance, look, coverage: 0.6 });
      this.folk.push(r);
      return r;
    };
    a('laborer', -7, 230.5, Math.PI / 2, 'carry');
    a('mechanic', -3.2, 233.6, Math.PI / 2, 'weld');
    a('scrapper', -2.0, 233.6, -Math.PI / 2, 'relaxed');
    a('resident', 3.6, 232.8, -0.6, 'fitPlate', { paint: 0xe0b040 });
    a('resident', -5.6, 238.4, 2.3, 'chat', { paint: 0x8a6ac0 });
    a('vigilante', -4.4, 239.6, -0.8, 'chat');
    a('mechanic', 4.6, 236.6, -1.2, 'relaxed', { paint: 0x30b0b0 });
    // the disarmed player (a small body: both basic arms, light armour) repairing a small robot (the eye)
    const P = g.player.loadout;
    const s = this.small = h.actor({
      type: 'player', x: FP.x, z: FP.z - 1.85, yaw: 0, coverage: 0.35,
      parts: { armL: 'basic_arm', armR: 'basic_arm', extra: null, legs: P.legs && !HEAVY_LEGS.has(P.legs) ? P.legs : null, core: P.core },
    });
    s.rig.setHeld('armL', 'scrap_plate');
    s.aimYaw = 0;
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.stopRefinery(false);
    if (!this.disarmed) this.disarmNow();
    const p = this.h.game.player;
    p.rig.expr.headPitch = p.rig.expr.headYaw = p.rig.expr.headRoll = 0;
    p.rig.action = NO_ACTION;
  }

  dispose() {
    this.hider.restore();
    this.set?.dispose();
    const r = this.h.game.player.rig;
    r.expr.headPitch = r.expr.headYaw = r.expr.headRoll = r.expr.smile = 0;
  }
}
