/**
 * Phase 10A (sound): the ONE music / ambience controller. All content is original procedural
 * synthesis written here (no samples, no licences: see SOUND_LIST.md).
 *
 * Two slots: `music` (opening / ending / boss tracks) and `ambience` (one bed per region). Each slot
 * holds at most one live Piece; `setTrack` / `setAmbience` are idempotent (same id = nothing happens)
 * and crossfade otherwise (the old piece fades out and stops all its nodes, the new one fades in).
 * Every looping node (drones, noise beds, LFOs) belongs to a Piece and is stopped with it, so pause,
 * checkpoint retry, restart, cutscene skip or game over can never leave a duplicate loop running.
 *
 * Scheduling: `update()` is called once per rendered frame and schedules note events ~0.3 s ahead on
 * the audio clock (a lookahead sequencer). If the page stalls, missed steps are skipped, not burst.
 *
 * Cues for cutscenes (final timing is a later phase): the cinematic director sets `cine` (music id or
 * undefined = follow gameplay) when a scene starts / ends; a scene can `cue(id, fade)` mid-scene
 * (fade 0 = hard cut, used by the opening's hammer strike).
 */
export type MusicId = 'none' | 'opening' | 'ending' | 'captain' | 'sovereign';
export type AmbId = 'none' | 'slum' | 'industrial' | 'upper' | 'sanctum';

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const LOOKAHEAD = 0.3;

interface ToneOpts {
  type?: OscillatorType;
  attack?: number;
  /** End frequency (exponential glide over the note). */
  glide?: number;
  filter?: [BiquadFilterType, number, number?];
  pan?: number;
  detune?: number;
}

interface PieceDef {
  bpm: number;
  /** Output level of the piece (before the bus). */
  level?: number;
  setup?: (p: Piece, t: number) => void;
  /** Called for every 16th-note step `i` (from 0) at audio time `t`. */
  step: (p: Piece, i: number, t: number) => void;
}

/** One playing track / bed. Owns every node it creates; `stop` ends them all. */
export class Piece {
  readonly out: GainNode;
  private persistent: AudioScheduledSourceNode[] = [];
  private nextT: number;
  private stepI = 0;
  fading = false;
  endAt = Infinity;
  readonly stepDur: number;

  constructor(readonly id: string, private def: PieceDef, readonly ctx: BaseAudioContext, bus: AudioNode, private noise: AudioBuffer, t0: number, fadeIn: number) {
    this.out = ctx.createGain();
    this.out.gain.setValueAtTime(0.0001, t0);
    this.out.gain.linearRampToValueAtTime(def.level ?? 1, t0 + Math.max(0.03, fadeIn));
    this.out.connect(bus);
    this.stepDur = 60 / def.bpm / 4;
    this.nextT = t0 + 0.04;
    def.setup?.(this, t0);
  }

  get barDur() { return this.stepDur * 16; }
  /** Persistent (looping) nodes owned (debug). */
  get loopNodes() { return this.persistent.length; }

  pump(now: number, ahead = LOOKAHEAD) {
    if (this.fading) return;
    if (this.nextT < now - 0.25) {
      // stalled (hidden tab / long frame): skip the missed steps instead of bursting them
      const skip = Math.ceil((now - this.nextT) / this.stepDur);
      this.stepI += skip;
      this.nextT += skip * this.stepDur;
    }
    while (this.nextT < now + ahead) {
      if (this.nextT >= now - 0.02) this.def.step(this, this.stepI, this.nextT);
      this.stepI++;
      this.nextT += this.stepDur;
    }
  }

  /** Fade out (fade 0 = hard cut) and stop every looping node. */
  stop(now: number, fade: number) {
    if (this.fading) return;
    this.fading = true;
    const f = Math.max(0.02, fade);
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(0, now + f);
    for (const n of this.persistent) { try { n.stop(now + f + 0.05); } catch { /* already stopped */ } }
    this.endAt = now + f + 0.1;
  }

  dispose() {
    this.out.disconnect();
    this.persistent.length = 0;
  }

  // ------------------------------------------------------------------ instruments (one-shot)
  private dest(pan?: number): AudioNode {
    if (!pan) return this.out;
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.out);
    return p;
  }

  /** A note: oscillator -> (filter) -> AD envelope. */
  tone(t: number, freq: number, dur: number, gain: number, o: ToneOpts = {}) {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (o.glide) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.glide), t + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = c.createGain();
    const a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a + 0.01, dur));
    let src: AudioNode = osc;
    if (o.filter) {
      const f = c.createBiquadFilter();
      f.type = o.filter[0];
      f.frequency.value = o.filter[1];
      if (o.filter[2]) f.Q.value = o.filter[2];
      osc.connect(f);
      src = f;
    }
    src.connect(g);
    g.connect(this.dest(o.pan));
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  /** A noise burst through a filter. */
  noiseHit(t: number, dur: number, gain: number, type: BiquadFilterType, f: number, q = 1, attack = 0.003, pan?: number) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const flt = c.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    flt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, dur));
    src.connect(flt);
    flt.connect(g);
    g.connect(this.dest(pan));
    src.start(t, Math.random() * 2);
    src.stop(t + dur + 0.05);
  }

  /** Sustained chord: two detuned oscillators per note -> one lowpass -> attack / hold / release. */
  pad(t: number, freqs: number[], dur: number, gain: number, o: { type?: OscillatorType; attack?: number; release?: number; cutoff?: number; detune?: number } = {}) {
    const c = this.ctx;
    const flt = c.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = o.cutoff ?? 1200;
    flt.Q.value = 0.7;
    const g = c.createGain();
    const a = o.attack ?? 0.5, r = Math.min(o.release ?? 0.5, dur * 0.5);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.setValueAtTime(gain, t + Math.max(a, dur - r));
    g.gain.linearRampToValueAtTime(0, t + dur);
    flt.connect(g);
    g.connect(this.out);
    const det = o.detune ?? 7;
    for (const f of freqs) {
      for (const d of [-det, det]) {
        const osc = c.createOscillator();
        osc.type = o.type ?? 'sawtooth';
        osc.frequency.value = f;
        osc.detune.value = d;
        osc.connect(flt);
        osc.start(t);
        osc.stop(t + dur + 0.05);
      }
    }
  }

  /** Struck metal / bell: inharmonic partials with their own decays. */
  bell(t: number, f: number, partials: [number, number, number][], pan?: number) {
    for (const [ratio, gain, dur] of partials) this.tone(t, f * ratio, dur, gain, { type: 'sine', attack: 0.004, pan });
  }

  // ------------------------------------------------------------------ persistent (looping) layers
  /** A steady oscillator for the whole piece. */
  drone(freq: number, gain: number, type: OscillatorType = 'sine', filter?: [BiquadFilterType, number, number?]) {
    const c = this.ctx;
    const osc = c.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = c.createGain();
    g.gain.value = gain;
    let src: AudioNode = osc;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = filter[0];
      f.frequency.value = filter[1];
      if (filter[2]) f.Q.value = filter[2];
      osc.connect(f);
      src = f;
    }
    src.connect(g);
    g.connect(this.out);
    osc.start();
    this.persistent.push(osc);
  }

  /**
   * A looping filtered noise bed. `lfo` slowly moves the filter frequency or the level;
   * `am` chops it with a square wave (conveyor / rattle rhythm).
   */
  bed(gain: number, type: BiquadFilterType, f: number, q: number, lfo?: { rate: number; depth: number; target: 'freq' | 'gain' }, am?: number) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const flt = c.createBiquadFilter();
    flt.type = type;
    flt.frequency.value = f;
    flt.Q.value = q;
    const g = c.createGain();
    g.gain.value = am ? gain * 0.5 : gain;
    src.connect(flt);
    flt.connect(g);
    g.connect(this.out);
    src.start(0, Math.random() * 2);
    this.persistent.push(src);
    const mod = (rate: number, depth: number, param: AudioParam, wave: OscillatorType) => {
      const o = c.createOscillator();
      o.type = wave;
      o.frequency.value = rate;
      const d = c.createGain();
      d.gain.value = depth;
      o.connect(d);
      d.connect(param);
      o.start();
      this.persistent.push(o);
    };
    if (lfo) mod(lfo.rate, lfo.depth, lfo.target === 'freq' ? flt.frequency : g.gain, 'sine');
    if (am) mod(am, gain * 0.5, g.gain, 'square');
  }
}

// ==================================================================== MUSIC
/**
 * The friend motif (opening, ending): [step, midi, length in 16ths] over two bars.
 * Opening: a plain music-box tune over everyday chords. Ending: the same notes, slower and warmer.
 */
const MOTIF: [number, number, number][] = [
  [0, 78, 4], [4, 81, 2], [6, 83, 2], [8, 81, 4], [12, 78, 2], [14, 76, 2],
  [16, 74, 8], [24, 76, 4], [28, 78, 4],
];
const ANSWER: [number, number, number][] = [
  [0, 81, 4], [4, 83, 4], [8, 86, 8], [16, 85, 6], [22, 83, 2], [24, 81, 8],
];
const noteAt = (phrase: [number, number, number][], rel: number) => phrase.find((n) => n[0] === rel);

/** OPENING: calm everyday slum morning. D major, soft pad + plucked bass + music box + the motif. No tension. */
const OPENING: PieceDef = {
  bpm: 80,
  level: 1.3,
  step(p, i, t) {
    const bar = Math.floor(i / 16), s = i % 16, sd = p.stepDur;
    const CH = [[62, 66, 69], [59, 62, 66], [55, 59, 62], [57, 61, 64]];
    const BASS = [38, 35, 43, 45];
    const c = bar % 4, ch = CH[c];
    if (s === 0) p.pad(t, ch.map(mtof), p.barDur, 0.016, { type: 'triangle', attack: 0.9, release: 0.9, cutoff: 1500, detune: 5 });
    if (s === 0 || s === 8) {
      p.tone(t, mtof(BASS[c]), sd * 7, 0.09, { type: 'sine', attack: 0.01 });
      p.tone(t, mtof(BASS[c] + 12), sd * 3, 0.018, { type: 'triangle', attack: 0.01 });
    }
    // music box: chord tones on 8ths, a bell partial an octave up
    if (s % 2 === 0 && bar >= 1) {
      const idx = [0, 1, 2, 1, 2, 1, 0, 1][s / 2];
      const m = ch[idx];
      p.tone(t, mtof(m), 0.55, 0.026, { type: 'sine', attack: 0.004 });
      p.tone(t, mtof(m + 12), 0.25, 0.007, { type: 'sine', attack: 0.002 });
    }
    // the motif: bars 2-3 and 6-7 of each 8-bar cycle
    const cyc = bar % 8;
    if (cyc === 2 || cyc === 3 || cyc === 6 || cyc === 7) {
      const n = noteAt(MOTIF, ((cyc % 4) - 2) * 16 + s);
      if (n) {
        p.tone(t, mtof(n[1]), n[2] * sd * 1.15, 0.045, { type: 'triangle', attack: 0.03, filter: ['lowpass', 2600] });
        p.tone(t, mtof(n[1]), n[2] * sd * 1.15, 0.02, { type: 'sine', attack: 0.03 });
      }
    }
  },
};

/** ENDING: warm and peaceful; the same motif slower over broader chords, the music box echoes it. */
const ENDING: PieceDef = {
  bpm: 64,
  level: 1.7,
  step(p, i, t) {
    const bar = Math.floor(i / 16), s = i % 16, sd = p.stepDur;
    const CH = [[55, 59, 62, 66], [57, 61, 64, 69], [54, 57, 62, 66], [59, 62, 66, 69], [55, 59, 62, 67], [57, 62, 64, 69], [57, 61, 64, 67], [50, 57, 62, 66]];
    const BASS = [43, 45, 42, 47, 43, 45, 45, 38];
    const c = bar % 8, ch = CH[c];
    if (s === 0) {
      p.pad(t, ch.map(mtof), p.barDur, 0.013, { type: 'sawtooth', attack: 1.6, release: 1.4, cutoff: 900, detune: 9 });
      p.tone(t, mtof(BASS[c]), p.barDur * 0.95, 0.07, { type: 'sine', attack: 0.15 });
    }
    // harp: rising chord tones on 8ths, long ring
    if (s % 2 === 0 && bar >= 1) {
      const m = ch[[0, 1, 2, 3, 2, 1, 2, 3][s / 2]] + 12;
      p.tone(t, mtof(m), 1.4, 0.016, { type: 'triangle', attack: 0.006, filter: ['lowpass', 3000] });
    }
    // the motif (warm flute) on bars 2-3, the answer on bars 6-7
    const cyc = bar % 8;
    if (cyc >= 2 && cyc <= 3) {
      const n = noteAt(MOTIF, (cyc - 2) * 16 + s);
      if (n) {
        p.tone(t, mtof(n[1]), n[2] * sd * 1.2, 0.04, { type: 'sine', attack: 0.08 });
        p.tone(t, mtof(n[1] - 12), n[2] * sd * 1.2, 0.014, { type: 'triangle', attack: 0.08 });
        // second time round, the opening's music box remembers it an octave up
        if (Math.floor(bar / 8) % 2 === 1) p.tone(t + sd * 0.5, mtof(n[1] + 12), 0.5, 0.01, { type: 'sine' });
      }
    }
    if (cyc >= 6) {
      const n = noteAt(ANSWER, (cyc - 6) * 16 + s);
      if (n) {
        p.tone(t, mtof(n[1]), n[2] * sd * 1.2, 0.036, { type: 'sine', attack: 0.08 });
        p.tone(t, mtof(n[1] - 12), n[2] * sd * 1.2, 0.012, { type: 'triangle', attack: 0.08 });
      }
    }
  },
};

/** PURGE CAPTAIN: heavy aggressive industrial rhythm. E phrygian, kick + anvil + hydraulics + saw riff. */
const CAPTAIN: PieceDef = {
  bpm: 138,
  level: 1,
  step(p, i, t) {
    const bar = Math.floor(i / 16), s = i % 16, sd = p.stepDur;
    // kick
    if (s % 4 === 0 || (s === 14 && bar % 2 === 1)) {
      p.tone(t, 150, 0.3, 0.3, { type: 'sine', glide: 40 });
      p.noiseHit(t, 0.015, 0.06, 'highpass', 3000);
    }
    // anvil backbeat (inharmonic metal)
    if (s === 4 || s === 12) {
      p.tone(t, 840, 0.22, 0.03, { type: 'square', filter: ['bandpass', 1500, 4] });
      p.tone(t, 1393, 0.3, 0.018, { type: 'triangle' });
      p.noiseHit(t, 0.08, 0.06, 'bandpass', 2800, 1.2);
    }
    // hydraulic hats
    if (s % 4 === 2) p.noiseHit(t, 0.05, 0.022, 'highpass', 6000);
    if (s % 2 === 1 && bar % 4 >= 2) p.noiseHit(t, 0.03, 0.01, 'highpass', 7000);
    // saw bass riff
    const RIFF = [40, 0, 40, 40, 0, 41, 0, 40, 43, 0, 40, 40, 0, 46, 0, 41];
    const m = RIFF[s];
    if (m && bar >= 1) {
      for (const d of [-10, 10]) p.tone(t, mtof(m), sd * 1.6, 0.045, { type: 'sawtooth', detune: d, filter: ['lowpass', 650, 4], attack: 0.004 });
    }
    // power stab + giant press
    if (bar % 4 === 0 && s === 0) for (const n of [40, 47, 52]) p.tone(t, mtof(n), 1.4, 0.035, { type: 'sawtooth', filter: ['lowpass', 1200, 2], attack: 0.01 });
    if (bar % 4 === 2 && s === 0) {
      p.tone(t, 55, 1.0, 0.22, { type: 'sine', glide: 30 });
      p.noiseHit(t, 0.5, 0.07, 'lowpass', 400);
    }
    // alarm horn: E -> F (phrygian half step)
    if ((bar % 8 === 4 || bar % 8 === 6) && (s === 0 || s === 8)) {
      p.tone(t, mtof(s === 0 ? 64 : 65), sd * 6, 0.028, { type: 'square', filter: ['lowpass', 1800], attack: 0.02 });
    }
    if (bar % 2 === 1 && s === 15) p.noiseHit(t, 0.25, 0.025, 'highpass', 3000, 1, 0.05);
  },
};

/** SOVEREIGN: elegant, imposing, precise electronics. C harmonic minor choir, exact arpeggio, bell tolls. */
const SOVEREIGN: PieceDef = {
  bpm: 104,
  level: 1.4,
  step(p, i, t) {
    const bar = Math.floor(i / 16), s = i % 16, sd = p.stepDur;
    const CH = [[60, 63, 67], [56, 60, 63], [53, 56, 60], [55, 59, 62]];
    const BASS = [36, 32, 29, 31];
    const c = bar % 4, ch = CH[c];
    if (s === 0) {
      p.pad(t, [...ch.map(mtof), mtof(ch[0] - 12)], p.barDur, 0.011, { type: 'sawtooth', attack: 0.6, release: 0.5, cutoff: 1300, detune: 9 });
      p.tone(t, mtof(BASS[c]), p.barDur * 0.95, 0.065, { type: 'triangle', attack: 0.05 });
      // timpani-like low boom
      p.tone(t, 70, 0.8, 0.14, { type: 'sine', glide: 56 });
      p.noiseHit(t, 0.3, 0.04, 'lowpass', 250);
    }
    if (bar % 2 === 0 && s === 0) p.bell(t, mtof(48), [[1, 0.045, 3.5], [2.76, 0.022, 2.5], [5.4, 0.011, 1.5], [8.93, 0.005, 1]]);
    // the precise arpeggio (enters on bar 2), alternating left / right
    if (bar >= 2) {
      const ext = [...ch, ...ch.map((n) => n + 12), ch[0] + 24];
      const PAT = [0, 2, 4, 1, 3, 5, 3, 1, 0, 2, 4, 6, 5, 3, 4, 2];
      p.tone(t, mtof(ext[PAT[s]] + 12), sd * 0.9, 0.02, { type: 'square', filter: ['lowpass', 2600], pan: s % 2 ? 0.35 : -0.35, attack: 0.003 });
    }
    // clock tick
    if (s === 4 || s === 12) p.tone(t, 3200, 0.03, 0.009, { type: 'sine' });
    // solemn lead in the second half of each 16 bars (with a quiet fifth, organ-like)
    if (bar % 16 >= 8 && (s === 0 || s === 8)) {
      const MEL = [[75, 74], [72, 70], [68, 72], [71, 67]];
      const n = MEL[c][s === 0 ? 0 : 1];
      p.tone(t, mtof(n), sd * 8, 0.03, { type: 'triangle', attack: 0.1 });
      p.tone(t, mtof(n - 5), sd * 8, 0.01, { type: 'sine', attack: 0.1 });
    }
  },
};

// ==================================================================== AMBIENCE (bpm 60: one step = 0.25 s)
/** SLUM: wind, creaking scrap, irregular far-off repair work, a low cold drone. */
const SLUM: PieceDef = {
  bpm: 60,
  setup(p) {
    p.bed(0.05, 'lowpass', 480, 0.7, { rate: 0.07, depth: 220, target: 'freq' });
    p.bed(0.016, 'bandpass', 900, 1.2, { rate: 0.13, depth: 0.012, target: 'gain' });
    p.drone(55, 0.011);
    p.drone(82.4, 0.005);
  },
  step(p, _i, t) {
    if (Math.random() < 0.025) {
      const f = rnd(110, 190);
      p.tone(t, f, rnd(0.5, 1), 0.02, { type: 'sawtooth', glide: f * 0.8, filter: ['bandpass', 600, 7], attack: 0.1, pan: rnd(-0.7, 0.7) });
    }
    if (Math.random() < 0.012) {
      const n = 2 + Math.floor(Math.random() * 3), f = rnd(900, 1400), pan = rnd(-0.8, 0.8);
      for (let k = 0; k < n; k++) {
        p.tone(t + k * 0.32, f, 0.12, 0.016, { type: 'triangle', pan });
        p.noiseHit(t + k * 0.32, 0.03, 0.014, 'bandpass', 2500, 1, 0.002, pan);
      }
    }
    if (Math.random() < 0.008) {
      const pan = rnd(-0.8, 0.8);
      for (let k = 0; k < 4; k++) p.noiseHit(t + k * rnd(0.05, 0.1), 0.03, 0.01, 'bandpass', rnd(2000, 3500), 2, 0.002, pan);
    }
  },
};

/** INDUSTRIAL: press, machines, conveyors: a repetitive mechanical rhythm. */
const INDUSTRIAL: PieceDef = {
  bpm: 60,
  setup(p) {
    p.drone(50, 0.02, 'sawtooth', ['lowpass', 180]);
    p.drone(100, 0.007);
    p.bed(0.014, 'bandpass', 1500, 2, undefined, 7);
  },
  step(p, i, t) {
    const c = i % 8;
    if (c === 0) { p.tone(t, 62, 0.45, 0.065, { type: 'sine', glide: 32 }); p.noiseHit(t, 0.3, 0.032, 'lowpass', 400); }
    if (c === 3) p.noiseHit(t, 0.5, 0.013, 'highpass', 2500, 1, 0.05);
    if (c === 5) { p.tone(t, 700, 0.15, 0.013, { type: 'triangle' }); p.tone(t, 1130, 0.12, 0.007, { type: 'square', filter: ['bandpass', 1100, 5] }); }
    if (i % 32 === 16) p.tone(t, 120, 0.2, 0.03, { type: 'square', glide: 80, filter: ['lowpass', 600] });
    if (Math.random() < 0.01) p.noiseHit(t, 1.2, 0.014, 'bandpass', 3000, 0.7, 0.3, rnd(-0.6, 0.6));
  },
};

/** UPPER CITY: stable precise machine hum, exact ticks, cold orderly chimes. */
const UPPER: PieceDef = {
  bpm: 60,
  setup(p) {
    p.drone(110, 0.007);
    p.drone(220, 0.004);
    p.drone(330.6, 0.0025);
    p.bed(0.003, 'highpass', 4000, 0.7);
  },
  step(p, i, t) {
    if (i % 4 === 0) p.tone(t, 2600, 0.02, 0.004, { type: 'sine' });
    if (i % 32 === 0) {
      p.tone(t, mtof(88), 1.4, 0.006, { type: 'sine' });
      p.tone(t + 0.18, mtof(83), 1.6, 0.005, { type: 'sine' });
    }
    if (Math.random() < 0.006) p.noiseHit(t, 2.2, 0.013, 'bandpass', 600, 0.6, 0.9, rnd(-0.7, 0.7));
  },
};

/** SANCTUM: low resonance, solemn and uneasy; furnace roar, refinery bubbles, deep bell. */
const SANCTUM: PieceDef = {
  bpm: 60,
  setup(p) {
    p.drone(41.2, 0.028);
    p.drone(41.7, 0.018);
    p.drone(61.8, 0.01);
    p.drone(123.6, 0.003);
    p.bed(0.035, 'lowpass', 170, 0.8, { rate: 0.18, depth: 0.02, target: 'gain' });
  },
  step(p, i, t) {
    if (i % 48 === 0) p.bell(t, 55, [[1, 0.02, 6], [2.0, 0.012, 5], [2.92, 0.008, 3.5], [4.16, 0.004, 2.5]]);
    if (Math.random() < 0.03) p.noiseHit(t, rnd(0.15, 0.35), 0.012, 'bandpass', rnd(250, 750), 3, 0.01, rnd(-0.6, 0.6));
    if (Math.random() < 0.006) p.tone(t, 70, 2.2, 0.014, { type: 'sawtooth', glide: 58, filter: ['bandpass', 300, 8], attack: 0.6 });
  },
};

const MUSIC_DEFS: Record<Exclude<MusicId, 'none'>, PieceDef> = { opening: OPENING, ending: ENDING, captain: CAPTAIN, sovereign: SOVEREIGN };
const AMB_DEFS: Record<Exclude<AmbId, 'none'>, PieceDef> = { slum: SLUM, industrial: INDUSTRIAL, upper: UPPER, sanctum: SANCTUM };

// ==================================================================== controller
export class MusicController {
  private ctx: BaseAudioContext | null = null;
  private musicBus: AudioNode | null = null;
  private ambBus: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private music: Piece | null = null;
  private amb: Piece | null = null;
  private fadingOut: Piece[] = [];
  private wantMusic: MusicId = 'none';
  private musicFade = 1.5;
  private wantAmb: AmbId = 'none';
  private ambFade = 2.5;
  /**
   * Cutscene override: a music id while a scene wants one ('none' = silence), undefined = follow
   * the gameplay choice. Set by the cinematic director on play / end and by scene cues.
   */
  cine: MusicId | undefined = undefined;
  cineFade = 1.5;
  /** Debug counters (scripts/check-audio.mjs). */
  readonly debug = { starts: 0, ambStarts: 0 };

  attach(ctx: BaseAudioContext, musicBus: AudioNode, ambBus: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.musicBus = musicBus;
    this.ambBus = ambBus;
    this.noise = noise;
  }

  /** Music track playing now (not counting fade-outs). */
  get current(): MusicId { return (this.music?.id as MusicId) ?? 'none'; }
  get currentAmb(): AmbId { return (this.amb?.id as AmbId) ?? 'none'; }
  /** Live music voices (0 or 1), ambience voices (0 or 1), pieces still fading out, looping nodes. */
  get voices() {
    let loops = (this.music?.loopNodes ?? 0) + (this.amb?.loopNodes ?? 0);
    for (const p of this.fadingOut) loops += p.loopNodes;
    return { music: this.music ? 1 : 0, amb: this.amb ? 1 : 0, fading: this.fadingOut.length, loops };
  }

  /** Idempotent: asking for the track that already plays does nothing. `fade` 0 = hard cut. */
  setTrack(id: MusicId, fade = 1.5) {
    this.wantMusic = id;
    this.musicFade = fade;
    this.apply();
  }

  setAmbience(id: AmbId, fade = 2.5) {
    this.wantAmb = id;
    this.ambFade = fade;
    this.apply();
  }

  /** Scene cue (cutscenes): switch the cutscene's music now. fade 0 = hard cut. */
  cue(id: MusicId, fade = 1.5) {
    this.cine = id;
    this.cineFade = fade;
    this.setTrack(id, fade);
  }

  /** Every frame: switch if needed, schedule ahead, drop finished fade-outs. */
  update() {
    const ctx = this.ctx;
    if (!ctx) return;
    this.apply();
    const now = ctx.currentTime;
    this.music?.pump(now);
    this.amb?.pump(now);
    for (let i = this.fadingOut.length - 1; i >= 0; i--) {
      const p = this.fadingOut[i];
      if (now > p.endAt) { p.dispose(); this.fadingOut.splice(i, 1); }
    }
  }

  /** Everything off (fade). */
  stopAll(fade = 0.5) {
    this.setTrack('none', fade);
    this.setAmbience('none', fade);
  }

  private apply() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.current !== this.wantMusic) {
      if (this.music) { this.music.stop(now, this.musicFade); this.fadingOut.push(this.music); this.music = null; }
      if (this.wantMusic !== 'none') {
        this.music = new Piece(this.wantMusic, MUSIC_DEFS[this.wantMusic], ctx, this.musicBus!, this.noise!, now, this.musicFade);
        this.debug.starts++;
      }
    }
    if (this.currentAmb !== this.wantAmb) {
      if (this.amb) { this.amb.stop(now, this.ambFade); this.fadingOut.push(this.amb); this.amb = null; }
      if (this.wantAmb !== 'none') {
        this.amb = new Piece(this.wantAmb, AMB_DEFS[this.wantAmb], ctx, this.ambBus!, this.noise!, now, this.ambFade);
        this.debug.ambStarts++;
      }
    }
  }
}

/**
 * Review helper: renders `seconds` of a music track / ambience offline (no speakers involved).
 * Returns mono samples; used by scripts/check-audio.mjs to write WAVs for listening.
 */
export async function renderPieceOffline(kind: 'music' | 'amb', id: string, seconds: number, sampleRate = 22050): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(seconds * sampleRate), sampleRate);
  const len = sampleRate * 3;
  const noise = ctx.createBuffer(1, len, sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const def = kind === 'music' ? MUSIC_DEFS[id as Exclude<MusicId, 'none'>] : AMB_DEFS[id as Exclude<AmbId, 'none'>];
  const bus = ctx.createGain();
  bus.gain.value = kind === 'music' ? 0.6 : 1.4;
  bus.connect(ctx.destination);
  const p = new Piece(id, def, ctx, bus, noise, 0, 0.5);
  p.pump(0, seconds);
  const buf = await ctx.startRendering();
  return buf.getChannelData(0);
}
