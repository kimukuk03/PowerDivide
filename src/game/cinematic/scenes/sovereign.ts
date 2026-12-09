import { ENCOUNTERS } from '../../../config/bosses';
import type { SovereignBrain } from '../../boss/sovereign';
import type { Enemy } from '../../enemy';
import type { CineHost, Cinematic } from '../types';
import { V, camBlend, camShot, crossed, lerp, quarterShot, seg, shot, smooth, type Shot } from './kit';

/**
 * Phase 9 FINAL BOSS entrance (~11 s), shot around the REAL sovereign running her real scripted
 * intro (wait -> shed -> turn -> stance -> descend -> done, boss/sovereign.ts). The scene steps her
 * Enemy itself (not host.release) so each beat can run at its own pace: a held establishing shot,
 * the shed slowed down, the turn, the stance, the descent at near full speed. Shots:
 *  S1 her back on the balcony above the red furnace (white sanctum + furnace + her in one frame)
 *  S2 the ceremonial coat comes off (3/4 behind, deck level)
 *  S3 she turns to the hall: telephoto over the player's shoulder (ragged player + her, one frame)
 *  S4 stance, emitters light up; she glides down to her fight position; the view returns to the game.
 * finish(): if her intro is not done -> skipIntro() (landed, fighting). Her brain never runs past
 * 'done' inside the scene (no attacks on a frozen player).
 */
const RATE: Record<string, number> = { shed: 0.6, turn: 0.5, stance: 0.55, descend: 0.9 };
const HOLD = 2.6;

export class SovereignScene implements Cinematic {
  readonly id = 'sovereign' as const;
  private h!: CineHost;
  private e: Enemy | null = null;
  private b: SovereignBrain | null = null;
  private t = 0;
  private done = false;
  private phaseT = 0;
  private lastIntro = '';
  private endT = -1;
  private q!: Shot;
  private from: Shot | null = null;
  private coatOn = true;

  start(host: CineHost) {
    this.h = host;
    const g = host.game, e = g.bosses.sovereign;
    host.letterbox(true);
    const b = e?.brain as SovereignBrain | undefined;
    if (!e?.alive || !b || b.intro === 'done') { this.done = true; return; }
    this.e = e;
    this.b = b;
    this.coatOn = (e.rig.bodyState.coat ?? 1) > 0.5;
    // end on the game's 45 deg view, centred between the player and her landing (the gate stays behind)
    const L = ENCOUNTERS.sovereign.landing, pp = g.player.pos;
    this.q = quarterShot(g, V(lerp(pp.x, L.x, 0.45), 0, lerp(pp.z, L.z, 0.45)));
    host.sfx('wind', 0.5, 0.8);
    this.update(0);
  }

  update(dt: number): boolean {
    if (this.done) return true;
    const h = this.h, g = h.game, e = this.e!, b = this.b!;
    const t = (this.t += dt);
    if (!e.alive || t > 20) { this.finish(); return true; }

    // ---- drive her (frozen by the host): idle hold first, then her real intro at per-beat speed
    if (t < HOLD || b.intro === 'done') {
      const r = e.rig;
      r.root.position.copy(e.pos);
      r.root.position.y += b.standLift;
      r.expr.headPitch = t < HOLD ? 0.3 : 0; // looking down into the furnace
      r.update(dt, { speed: 0, speed01: 0, moveYaw: e.facingYaw, aimYaw: e.facingYaw, airborne: b.liftNow });
    } else {
      e.rig.expr.headPitch = 0;
      e.update(dt * (RATE[b.intro] ?? 1));
    }
    if (b.intro !== this.lastIntro) { this.lastIntro = b.intro; this.phaseT = 0; this.onPhase(b.intro); }
    this.phaseT += dt;
    if (this.coatOn && (e.rig.bodyState.coat ?? 1) < 0.5) { this.coatOn = false; h.sfx('coatRelease', 1, 1); }
    // emitters waking during the stance
    if (b.intro === 'stance' || b.intro === 'descend') {
      for (const s of ['armL', 'armR'] as const) {
        if (Math.random() < 0.3) g.effects.glint(e.rig.muzzleWorld(s, V()), 0xffd890, 0.1 + Math.random() * 0.08, 0.1);
      }
    }

    // ---- camera
    const S = ENCOUNTERS.sovereign.spawn, pp = g.player.pos;
    const chest = e.rig.head.getWorldPosition(V()); chest.y -= 0.6;
    if (t < HOLD + 0.15 && b.intro !== 'done') {
      // S1: from the hall, high: her back, the balcony, the red furnace beyond
      const k = smooth(seg(t, 0, HOLD + 0.15));
      camShot(h, shot(V(lerp(7, 4.5, k), lerp(9.5, 8.6, k), lerp(-134, -139, k)), V(0, lerp(7.2, 7.0, k), S.z - 5), 42));
    } else if (b.intro === 'shed') {
      // S2: deck level, 3/4 behind her: the coat slides off
      const k = smooth(seg(this.phaseT, 0, 2.6));
      camShot(h, shot(V(lerp(4.2, 3.4, k), S.lift + 2.6, S.z + lerp(4.6, 4.0, k)), V(chest.x, chest.y - 0.3, chest.z), 44));
    } else if (b.intro === 'turn') {
      // S3: over the player's shoulder, long lens: the ragged player small in front, her turning above
      const k = smooth(seg(this.phaseT, 0, 2.2));
      camShot(h, shot(V(pp.x + 0.8, 2.5, pp.z + lerp(3.4, 3.0, k)), V(chest.x + 0.6, chest.y - lerp(1.6, 1.1, k), chest.z), lerp(26, 22, k)));
    } else if (b.intro === 'stance') {
      // S4a: front, medium: the stance and the emitters
      const k = smooth(seg(this.phaseT, 0, 1.5));
      camShot(h, shot(V(lerp(2.6, 2.0, k), S.lift + 1.8, S.z + lerp(5.2, 4.4, k)), chest, 36));
    } else {
      // S4b: she glides down; the camera eases back to the game view
      if (!this.from) {
        const c = g.cine.cam, d = c.getWorldDirection(V());
        this.from = shot(c.position.clone(), c.position.clone().addScaledVector(d, 8), c.fov);
      }
      if (b.intro === 'done' && this.endT < 0) { this.endT = t; g.effects.ringPulse(V(e.pos.x, 0.1, e.pos.z), 0xffc060, 4, 0.5); }
      const k = smooth(seg(this.phaseT, 0.2, 1.9));
      const mid = shot(V(pp.x + 4, 5, pp.z - 4), V(e.pos.x, 2.5, e.pos.z), 46);
      if (k < 0.5) camBlend(h, this.from, mid, smooth(k / 0.5)); else camBlend(h, mid, this.q, smooth((k - 0.5) / 0.5));
      if (this.endT >= 0 && t - this.endT > 0.5 && k >= 1) return true;
    }
    if (crossed(t, dt, HOLD)) h.sfx('odStart', 0.5, 0.7);
    return false;
  }

  private onPhase(p: string) {
    const h = this.h;
    if (p === 'stance') { h.sfx('energyCharge', 1, 1); h.game.audio.music.cue('sovereign', 2.5); } // Phase 10A: her theme rises
    if (p === 'descend') h.sfx('boost', 0.5, 0.7);
  }

  finish() {
    if (this.done) return;
    this.done = true;
    const b = this.b;
    if (this.e?.alive && b && b.intro !== 'done') b.skipIntro();
    if (this.e) this.e.rig.expr.headPitch = 0;
  }

  dispose() {
    if (this.e) this.e.rig.expr.headPitch = 0;
  }
}
