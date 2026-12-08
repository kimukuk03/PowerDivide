/**
 * Tiny synthesized SFX (WebAudio, no asset files). The context is created lazily on the first
 * user gesture (browsers block audio before that).
 */
export type SfxName =
  | 'hit' | 'heavyHit' | 'shot' | 'block' | 'explosion' | 'laser' | 'boost' | 'crush' | 'install' | 'pickup'
  | 'sizzle' | 'plasmaShot' | 'plasmaBoom' | 'shieldUp' | 'eject' | 'grab' | 'alert' | 'absorb'
  | 'rivetShot' | 'cannonShot' | 'shellBlast'
  | 'armorHit' | 'frameHit' | 'mgShot' | 'overheat' | 'odStart' | 'odEnd' | 'harpoon' | 'reel' | 'weld' | 'turret';

interface Voice { type: OscillatorType; f0: number; f1: number; dur: number; gain: number; noise?: boolean }

const PRESETS: Record<SfxName, Voice[]> = {
  hit: [{ type: 'square', f0: 220, f1: 90, dur: 0.07, gain: 0.12 }, { type: 'square', f0: 0, f1: 0, dur: 0.05, gain: 0.08, noise: true }],
  heavyHit: [{ type: 'sawtooth', f0: 120, f1: 40, dur: 0.22, gain: 0.2 }, { type: 'square', f0: 0, f1: 0, dur: 0.15, gain: 0.15, noise: true }],
  shot: [{ type: 'square', f0: 900, f1: 300, dur: 0.05, gain: 0.05 }],
  // metallic clang: two inharmonic tones + a short noise tick
  block: [
    { type: 'triangle', f0: 1400, f1: 1100, dur: 0.16, gain: 0.13 },
    { type: 'square', f0: 2270, f1: 2050, dur: 0.07, gain: 0.04 },
    { type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.08, noise: true },
  ],
  explosion: [{ type: 'sawtooth', f0: 90, f1: 30, dur: 0.35, gain: 0.18 }, { type: 'square', f0: 0, f1: 0, dur: 0.3, gain: 0.18, noise: true }],
  // continuous beam hum (re-triggered every ~0.08 s while firing; pitch follows the ramp)
  laser: [{ type: 'sawtooth', f0: 380, f1: 400, dur: 0.1, gain: 0.03 }, { type: 'sine', f0: 760, f1: 800, dur: 0.1, gain: 0.025 }],
  // beam burning into a target
  sizzle: [{ type: 'square', f0: 0, f1: 0, dur: 0.09, gain: 0.06, noise: true }, { type: 'sawtooth', f0: 1800, f1: 1200, dur: 0.05, gain: 0.015 }],
  // blaster: low "thoomp" with a rising wobble, very different from the rivet's click
  plasmaShot: [{ type: 'sine', f0: 140, f1: 420, dur: 0.16, gain: 0.16 }, { type: 'triangle', f0: 600, f1: 180, dur: 0.12, gain: 0.06 }],
  plasmaBoom: [
    { type: 'sine', f0: 180, f1: 40, dur: 0.4, gain: 0.22 },
    { type: 'square', f0: 0, f1: 0, dur: 0.25, gain: 0.16, noise: true },
    { type: 'triangle', f0: 900, f1: 200, dur: 0.18, gain: 0.05 },
  ],
  shieldUp: [{ type: 'triangle', f0: 300, f1: 620, dur: 0.1, gain: 0.07 }],
  // Phase 6 conventional weapons
  // rivet gun: pneumatic "chk" - short air burst + low thunk + metal tick
  rivetShot: [
    { type: 'square', f0: 0, f1: 0, dur: 0.045, gain: 0.07, noise: true },
    { type: 'square', f0: 420, f1: 140, dur: 0.06, gain: 0.05 },
    { type: 'triangle', f0: 2100, f1: 1600, dur: 0.03, gain: 0.025 },
  ],
  // autocannon: heavy report - noise crack + deep falling body + mechanical clack
  cannonShot: [
    { type: 'square', f0: 0, f1: 0, dur: 0.16, gain: 0.2, noise: true },
    { type: 'sawtooth', f0: 120, f1: 42, dur: 0.22, gain: 0.17 },
    { type: 'square', f0: 340, f1: 110, dur: 0.06, gain: 0.07 },
  ],
  // shell detonation: long noise roar + sub thump + low rumble
  shellBlast: [
    { type: 'square', f0: 0, f1: 0, dur: 0.42, gain: 0.2, noise: true },
    { type: 'sine', f0: 95, f1: 32, dur: 0.45, gain: 0.25 },
    { type: 'sawtooth', f0: 210, f1: 55, dur: 0.25, gain: 0.07 },
  ],
  boost: [{ type: 'square', f0: 0, f1: 0, dur: 0.35, gain: 0.12, noise: true }, { type: 'sawtooth', f0: 160, f1: 320, dur: 0.3, gain: 0.06 }],
  crush: [{ type: 'square', f0: 0, f1: 0, dur: 0.2, gain: 0.14, noise: true }, { type: 'square', f0: 140, f1: 60, dur: 0.15, gain: 0.08 }],
  install: [{ type: 'sine', f0: 500, f1: 900, dur: 0.18, gain: 0.08 }],
  pickup: [{ type: 'sine', f0: 700, f1: 1000, dur: 0.08, gain: 0.05 }],
  // Phase 4: emergency ejection - explosive bolt "ka-chunk" + metal ring
  eject: [
    { type: 'square', f0: 0, f1: 0, dur: 0.08, gain: 0.16, noise: true },
    { type: 'sawtooth', f0: 320, f1: 70, dur: 0.12, gain: 0.12 },
    { type: 'triangle', f0: 1700, f1: 1500, dur: 0.18, gain: 0.05 },
  ],
  // Phase 5: battery absorb hum (re-triggered while draining a wreck)
  absorb: [{ type: 'sine', f0: 420, f1: 880, dur: 0.14, gain: 0.05 }, { type: 'triangle', f0: 1320, f1: 1760, dur: 0.1, gain: 0.02 }],
  // picking up a scrap plate: dull metal scrape
  grab: [{ type: 'triangle', f0: 260, f1: 180, dur: 0.12, gain: 0.08 }, { type: 'square', f0: 0, f1: 0, dur: 0.06, gain: 0.05, noise: true }],
  // Phase 6.1: armour plate hit - bright metal clank; frame hit - electric crackle + dull thud
  armorHit: [
    { type: 'triangle', f0: 1650, f1: 1250, dur: 0.09, gain: 0.07 },
    { type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.06, noise: true },
  ],
  frameHit: [
    { type: 'sawtooth', f0: 2600, f1: 900, dur: 0.06, gain: 0.04 },
    { type: 'square', f0: 0, f1: 0, dur: 0.07, gain: 0.07, noise: true },
    { type: 'sine', f0: 160, f1: 70, dur: 0.1, gain: 0.08 },
  ],
  // machine gun: tight crack, re-triggered fast
  mgShot: [{ type: 'square', f0: 0, f1: 0, dur: 0.035, gain: 0.07, noise: true }, { type: 'square', f0: 260, f1: 120, dur: 0.035, gain: 0.04 }],
  // overheat: steam hiss + falling whine
  overheat: [{ type: 'square', f0: 0, f1: 0, dur: 0.6, gain: 0.08, noise: true }, { type: 'sine', f0: 1200, f1: 300, dur: 0.5, gain: 0.04 }],
  // overdrive: rising machine whine / ending: falling cool-down sigh
  odStart: [{ type: 'sawtooth', f0: 110, f1: 340, dur: 0.35, gain: 0.08 }, { type: 'sine', f0: 600, f1: 1400, dur: 0.3, gain: 0.03 }],
  odEnd: [{ type: 'sawtooth', f0: 300, f1: 90, dur: 0.4, gain: 0.05 }, { type: 'square', f0: 0, f1: 0, dur: 0.4, gain: 0.05, noise: true }],
  harpoon: [{ type: 'square', f0: 0, f1: 0, dur: 0.08, gain: 0.12, noise: true }, { type: 'triangle', f0: 900, f1: 300, dur: 0.12, gain: 0.06 }],
  reel: [{ type: 'sawtooth', f0: 220, f1: 260, dur: 0.08, gain: 0.03 }],
  weld: [{ type: 'square', f0: 0, f1: 0, dur: 0.12, gain: 0.05, noise: true }, { type: 'sine', f0: 2400, f1: 2000, dur: 0.1, gain: 0.015 }],
  turret: [{ type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.04, noise: true }, { type: 'square', f0: 520, f1: 260, dur: 0.03, gain: 0.025 }],
  // a pack noticed you / is closing in: two short rising chirps
  alert: [{ type: 'square', f0: 520, f1: 760, dur: 0.07, gain: 0.05 }, { type: 'square', f0: 760, f1: 980, dur: 0.07, gain: 0.04 }],
};

export class Audio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<SfxName, number>();
  muted = false;

  /** Call from a user gesture (click / key) to unlock audio. */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch { this.ctx = null; }
  }

  /** Plays a preset. `minGap` throttles rapid repeats (seconds); `pitch` scales all frequencies. */
  play(name: SfxName, minGap = 0.03, volume = 1, pitch = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < minGap) return;
    this.last.set(name, now);
    for (const v of PRESETS[name]) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(v.gain * volume, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + v.dur);
      g.connect(ctx.destination);
      if (v.noise && this.noise) {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.connect(g);
        src.start(now);
        src.stop(now + v.dur);
      } else {
        const o = ctx.createOscillator();
        o.type = v.type;
        o.frequency.setValueAtTime(Math.max(1, v.f0 * pitch), now);
        o.frequency.exponentialRampToValueAtTime(Math.max(1, v.f1 * pitch), now + v.dur);
        o.connect(g);
        o.start(now);
        o.stop(now + v.dur);
      }
    }
  }
}
