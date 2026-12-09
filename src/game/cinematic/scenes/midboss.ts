import type { Enemy } from '../../enemy';
import type { CineHost, Cinematic } from '../types';
import { V, camBlend, crossed, lerp, lerpA, quarterShot, seg, shot, smooth, yawTo, type Shot } from './kit';

/**
 * Phase 9 MID BOSS recognition (~5 s). The same Purge Captain as in the opening (the real boss
 * enemy, its real rig and slam clip): the camera looks up its hammer to its head the same way the
 * opening did, it turns to the player, swings the hammer up and plants it in the ground (shock dust),
 * heaves it back to its stance; the view returns to the game camera and the fight starts.
 * Its AI is frozen meanwhile: the scene steps only its rig. finish() leaves rig.clip = null.
 */
const T = { tilt: [0.2, 1.8], wind: 1.7, strike: 2.55, impact: 2.8, recover: 3.9, blend: [3.9, 5.1], end: 5.2 };

export class MidbossScene implements Cinematic {
  readonly id = 'midboss' as const;
  private h!: CineHost;
  private e: Enemy | null = null;
  private t = 0;
  private done = false;
  private a!: Shot;
  private b!: Shot;
  private q!: Shot;
  private yaw0 = 0;
  private yaw1 = 0;

  start(host: CineHost) {
    this.h = host;
    const g = host.game, e = g.bosses.purge;
    host.letterbox(true);
    if (!e?.alive) { this.done = true; return; }
    this.e = e;
    const p = g.player.pos;
    this.yaw0 = e.facingYaw;
    this.yaw1 = yawTo(e.pos.x, e.pos.z, p.x, p.z);
    // low shot from just in front of the player, looking up at the captain (the opening's angle)
    const dx = e.pos.x - p.x, dz = e.pos.z - p.z, d = Math.hypot(dx, dz) || 1;
    const fx = dx / d, fz = dz / d;
    this.a = shot(V(e.pos.x - fx * 6 + fz * 1.6, 0.5, e.pos.z - fz * 6 - fx * 1.6), V(), 54);
    // 3/4 front of the captain, chest high
    this.b = shot(V(e.pos.x - fx * 9 - fz * 4.5, 2.6, e.pos.z - fz * 9 + fx * 4.5), V(e.pos.x, 3.4, e.pos.z), 46);
    this.q = quarterShot(g, p);
    host.sfx('heavyHit', 0.5, 0.6);
    this.update(0);
  }

  update(dt: number): boolean {
    if (this.done) return true;
    const h = this.h, g = h.game, e = this.e!;
    const t = (this.t += dt);
    if (!e.alive) { this.finish(); return true; }
    const r = e.rig;
    // turns to the player while the camera climbs it
    e.setFacing(lerpA(this.yaw0, this.yaw1, smooth(seg(t, 0.3, 1.6))));
    if (t < T.wind) r.clip = null;
    else if (t < T.strike) r.clip = { name: 'slam', phase: 'wind', k: seg(t, T.wind, T.strike) };
    else if (t < T.impact) r.clip = { name: 'slam', phase: 'strike', k: seg(t, T.strike, T.impact) };
    else r.clip = { name: 'slam', phase: 'recover', k: seg(t, T.impact, T.recover + 0.5) };
    r.expr.headPitch = t < T.wind ? 0.25 * smooth(seg(t, 0.8, 1.6)) : 0;
    if (crossed(t, dt, T.wind)) h.sfx('reel', 1, 0.5);
    if (crossed(t, dt, T.impact)) {
      // planted in the floor in front of it: a show of force, nothing is hit
      const tip = r.muzzleWorld('armR', V()).setY(0.2);
      g.effects.impactDust(tip, true);
      g.effects.ringPulse(tip, 0xffa040, 4.5, 0.45);
      g.effects.debris(tip, 10, 0x55504a, 6);
      h.sfx('hammerImpact', 1, 0.9);
      g.audio.music.cue('captain', 0.2); // Phase 10A: the fight music lands with the hammer
      h.shake(0.5);
    }
    if (crossed(t, dt, T.recover)) { r.flash = 0.6; h.sfx('alert', 0.8, 0.8); }
    // the frozen boss is not stepped by the game: animate its rig here
    r.root.position.copy(e.pos);
    r.update(dt, { speed: 0, speed01: 0, moveYaw: e.facingYaw, aimYaw: e.facingYaw });

    // camera
    const head = r.head.getWorldPosition(V());
    const hammer = r.muzzleWorld('armR', V());
    if (t < T.tilt[1]) {
      const k = smooth(seg(t, T.tilt[0], T.tilt[1]));
      this.a.look.copy(hammer).lerp(head, k);
      this.a.fov = lerp(54, 60, k);
      h.camera(this.a.pos, this.a.look, this.a.fov);
    } else if (t < T.blend[0]) {
      const k = smooth(seg(t, T.tilt[1], T.tilt[1] + 0.5));
      const from = shot(this.a.pos, head.clone(), 60);
      camBlend(h, from, this.b, k);
    } else camBlend(h, this.b, this.q, smooth(seg(t, T.blend[0], T.blend[1])));
    if (t >= T.end) { this.finish(); return true; }
    return false;
  }

  finish() {
    if (this.done) return;
    this.done = true;
    const e = this.e;
    if (!e) return;
    e.rig.clip = null;
    e.rig.expr.headPitch = 0;
    e.setFacing(this.yaw1);
  }

  dispose() {
    if (this.e) { this.e.rig.clip = null; this.e.rig.expr.headPitch = 0; }
  }
}
