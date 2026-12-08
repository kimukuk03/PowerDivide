/**
 * Tiny synthesized SFX (WebAudio, no asset files). The context is created lazily on the first
 * user gesture (browsers block audio before that).
 */
export type SfxName =
  | 'hit' | 'heavyHit' | 'shot' | 'block' | 'explosion' | 'laser' | 'boost' | 'crush' | 'install' | 'pickup'
  | 'sizzle' | 'plasmaShot' | 'plasmaBoom' | 'shieldUp' | 'eject' | 'grab' | 'alert' | 'absorb'
  | 'rivetShot' | 'cannonShot' | 'shellBlast'
  | 'armorHit' | 'frameHit' | 'mgShot' | 'overheat' | 'odStart' | 'odEnd' | 'harpoon' | 'reel' | 'weld' | 'turret'
  // Phase 9 cutscenes (cinematic group): world sounds only, no voices / music
  | 'scrapCut' | 'chirp' | 'hammerImpact' | 'metalCrush' | 'oldGun' | 'truckEngine' | 'coatRelease'
  | 'energyCharge' | 'wind' | 'maintain' | 'whoosh' | 'thud' | 'powerDown' | 'ricochet';

/**
 * One synth voice. Phase 9 (additive): `attack` = fade-in seconds (swells: wind, engines),
 * `filter` = biquad on the voice (noise colour: lowpass rumble / bandpass hiss), `delay` = start offset.
 */
interface Voice {
  type: OscillatorType; f0: number; f1: number; dur: number; gain: number; noise?: boolean;
  attack?: number; delay?: number; filter?: { type: BiquadFilterType; f: number; q?: number };
}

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

  // ---- Phase 9 cutscenes
  // angle grinder on scrap: bright band noise + a screaming disc tone
  scrapCut: [
    { type: 'square', f0: 0, f1: 0, dur: 0.45, gain: 0.05, noise: true, attack: 0.03, filter: { type: 'bandpass', f: 3200, q: 1.2 } },
    { type: 'sawtooth', f0: 1850, f1: 1700, dur: 0.45, gain: 0.012, attack: 0.03 },
  ],
  // friendly non-verbal chirp (two soft rising blips, like a small machine's "hm-hm")
  chirp: [
    { type: 'sine', f0: 880, f1: 1320, dur: 0.09, gain: 0.05 },
    { type: 'sine', f0: 1100, f1: 1650, dur: 0.11, gain: 0.045, delay: 0.12 },
  ],
  // giant hammer hitting: deep sub thump + crack + long low ring
  hammerImpact: [
    { type: 'sine', f0: 90, f1: 28, dur: 0.7, gain: 0.32 },
    { type: 'square', f0: 0, f1: 0, dur: 0.35, gain: 0.22, noise: true, filter: { type: 'lowpass', f: 1800 } },
    { type: 'triangle', f0: 420, f1: 260, dur: 0.9, gain: 0.04 },
  ],
  // metal body crushed: crunching noise bursts + bent-metal groan
  metalCrush: [
    { type: 'square', f0: 0, f1: 0, dur: 0.18, gain: 0.16, noise: true, filter: { type: 'bandpass', f: 900, q: 0.8 } },
    { type: 'square', f0: 0, f1: 0, dur: 0.22, gain: 0.12, noise: true, delay: 0.09, filter: { type: 'bandpass', f: 1600, q: 1 } },
    { type: 'sawtooth', f0: 210, f1: 70, dur: 0.5, gain: 0.07 },
  ],
  // old slum gun: thin dry pop
  oldGun: [{ type: 'square', f0: 0, f1: 0, dur: 0.06, gain: 0.08, noise: true, filter: { type: 'highpass', f: 900 } }, { type: 'square', f0: 520, f1: 200, dur: 0.05, gain: 0.03 }],
  // bullet glancing off heavy armour
  ricochet: [{ type: 'triangle', f0: 2600, f1: 1100, dur: 0.16, gain: 0.04 }, { type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.04, noise: true }],
  // collection truck: low diesel-like throb (re-trigger every ~0.5 s while it runs)
  truckEngine: [
    { type: 'sawtooth', f0: 48, f1: 52, dur: 0.6, gain: 0.07, attack: 0.08 },
    { type: 'square', f0: 0, f1: 0, dur: 0.6, gain: 0.05, noise: true, attack: 0.08, filter: { type: 'lowpass', f: 260 } },
  ],
  // heavy cloth / coat sliding off: soft long noise swish, falling
  coatRelease: [
    { type: 'square', f0: 0, f1: 0, dur: 0.9, gain: 0.07, noise: true, attack: 0.25, filter: { type: 'bandpass', f: 700, q: 0.7 } },
    { type: 'sine', f0: 240, f1: 120, dur: 0.6, gain: 0.03, delay: 0.5 },
  ],
  // energy emitters spinning up: rising clean tones
  energyCharge: [
    { type: 'sine', f0: 220, f1: 880, dur: 0.9, gain: 0.06, attack: 0.3 },
    { type: 'triangle', f0: 440, f1: 1760, dur: 0.9, gain: 0.025, attack: 0.3 },
  ],
  // wind gust: long filtered noise swell
  wind: [{ type: 'square', f0: 0, f1: 0, dur: 2.2, gain: 0.05, noise: true, attack: 0.9, filter: { type: 'lowpass', f: 520 } }],
  // gentle maintenance: soft ratchet ticks + a small servo
  maintain: [
    { type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.04, noise: true, filter: { type: 'highpass', f: 2000 } },
    { type: 'square', f0: 0, f1: 0, dur: 0.03, gain: 0.035, noise: true, delay: 0.1, filter: { type: 'highpass', f: 2000 } },
    { type: 'sine', f0: 600, f1: 760, dur: 0.18, gain: 0.02, delay: 0.16 },
  ],
  // flung through the air
  whoosh: [{ type: 'square', f0: 0, f1: 0, dur: 0.6, gain: 0.09, noise: true, attack: 0.15, filter: { type: 'bandpass', f: 500, q: 0.6 } }],
  // body slams into a scrap pile: dull heavy thud + rattle
  thud: [
    { type: 'sine', f0: 120, f1: 40, dur: 0.35, gain: 0.25 },
    { type: 'square', f0: 0, f1: 0, dur: 0.4, gain: 0.08, noise: true, delay: 0.05, filter: { type: 'lowpass', f: 1200 } },
  ],
  // the refinery stops: big machinery winding down
  powerDown: [
    { type: 'sawtooth', f0: 160, f1: 30, dur: 2.4, gain: 0.07 },
    { type: 'sine', f0: 620, f1: 90, dur: 2.0, gain: 0.03 },
    { type: 'square', f0: 0, f1: 0, dur: 1.6, gain: 0.05, noise: true, filter: { type: 'lowpass', f: 400 } },
  ],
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
      const t0 = now + (v.delay ?? 0);
      const g = ctx.createGain();
      if (v.attack) {
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(v.gain * volume, t0 + v.attack);
      } else g.gain.setValueAtTime(v.gain * volume, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + v.dur);
      g.connect(ctx.destination);
      let out: AudioNode = g;
      if (v.filter) {
        const f = ctx.createBiquadFilter();
        f.type = v.filter.type;
        f.frequency.value = v.filter.f * (v.noise ? 1 : pitch);
        if (v.filter.q) f.Q.value = v.filter.q;
        f.connect(g);
        out = f;
      }
      if (v.noise && this.noise) {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = v.dur > 0.45; // the noise buffer is 0.5 s
        src.connect(out);
        src.start(t0);
        src.stop(t0 + v.dur);
      } else {
        const o = ctx.createOscillator();
        o.type = v.type;
        o.frequency.setValueAtTime(Math.max(1, v.f0 * pitch), t0);
        o.frequency.exponentialRampToValueAtTime(Math.max(1, v.f1 * pitch), t0 + v.dur);
        o.connect(out);
        o.start(t0);
        o.stop(t0 + v.dur);
      }
    }
  }
}
