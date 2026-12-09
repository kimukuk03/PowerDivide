/**
 * Phase 10A (sound): the player's chassis loops: wheels, tracks, hover thrust. Original procedural
 * synthesis (see SOUND_LIST.md). Each loop graph is built ONCE per audio context, the first time
 * that chassis is used, and is never rebuilt: switching legs / pausing / restarting only moves gain
 * targets, so loops can never be duplicated. Bounded: at most 3 graphs x ~6 nodes.
 */
export type LoopKind = 'wheeled' | 'tracked' | 'thruster';

interface Loop {
  out: GainNode;
  /** Sets the loop's targets for a speed (0..1+) and overdrive; returns the output level. */
  drive: (s: number, od: boolean, t: number) => number;
}

const TC = 0.08; // setTargetAtTime constant (s)

export class LocoLoops {
  private ctx: BaseAudioContext | null = null;
  private bus: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private loops = new Map<LoopKind, Loop>();
  private active: LoopKind | null = null;

  attach(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer) {
    this.ctx = ctx;
    this.bus = bus;
    this.noise = noise;
  }

  /** Loop graphs alive (debug: never more than 3). */
  get count() { return this.loops.size; }
  /** The chassis loop currently audible (debug). */
  get current() { return this.active; }

  /**
   * Every frame. `kind` null = all loops silent (biped / no chassis / not playing / paused).
   * Cheap: only AudioParam targets move.
   */
  set(kind: LoopKind | null, speed01: number, overdrive: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (kind && !this.loops.has(kind)) this.loops.set(kind, this.build(kind));
    this.active = kind;
    const s = Math.max(0, Math.min(1.4, speed01));
    for (const [k, l] of this.loops) {
      const level = k === kind ? l.drive(s, overdrive, t) : 0;
      l.out.gain.setTargetAtTime(level, t, TC);
    }
  }

  private build(kind: LoopKind): Loop {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.bus!);
    const noiseSrc = (f: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = f;
      flt.frequency.value = freq;
      flt.Q.value = q;
      src.connect(flt);
      src.start();
      return flt;
    };
    if (kind === 'wheeled') {
      // electric drive motor (saw through a lowpass that opens with speed) + tyre roll noise
      const motor = ctx.createOscillator();
      motor.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 2;
      motor.connect(lp);
      const mg = ctx.createGain();
      mg.gain.value = 0.6;
      lp.connect(mg);
      mg.connect(out);
      const roll = noiseSrc('bandpass', 520, 0.8);
      const rg = ctx.createGain();
      roll.connect(rg);
      rg.connect(out);
      motor.start();
      return {
        out,
        drive: (s, od, t) => {
          motor.frequency.setTargetAtTime(45 + 75 * s + (od ? 35 : 0), t, TC);
          lp.frequency.setTargetAtTime(260 + 900 * s, t, TC);
          rg.gain.setTargetAtTime(0.7 * Math.min(1, s * 1.4), t, TC);
          return 0.012 + 0.05 * Math.min(1, s * 1.3) + (od ? 0.012 : 0);
        },
      };
    }
    if (kind === 'tracked') {
      // diesel-ish engine + track-link clatter (band noise chopped by a square LFO at link rate)
      const eng = ctx.createOscillator();
      eng.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      eng.connect(lp);
      const eg = ctx.createGain();
      eg.gain.value = 0.7;
      lp.connect(eg);
      eg.connect(out);
      const clat = noiseSrc('bandpass', 1100, 1.5);
      const am = ctx.createGain();
      am.gain.value = 0.5;
      clat.connect(am);
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      const depth = ctx.createGain();
      depth.gain.value = 0.5;
      lfo.connect(depth);
      depth.connect(am.gain);
      const cg = ctx.createGain();
      am.connect(cg);
      cg.connect(out);
      eng.start();
      lfo.start();
      return {
        out,
        drive: (s, od, t) => {
          eng.frequency.setTargetAtTime(36 + 40 * s + (od ? 14 : 0), t, TC);
          lfo.frequency.setTargetAtTime(2.5 + 12 * s, t, TC);
          cg.gain.setTargetAtTime(Math.min(1, s * 1.5), t, TC);
          return 0.014 + 0.06 * Math.min(1, s * 1.2) + (od ? 0.015 : 0);
        },
      };
    }
    // thruster: jet hiss + turbine whine (audible even when hovering still)
    const jet = noiseSrc('bandpass', 1400, 0.6);
    const jg = ctx.createGain();
    jet.connect(jg);
    jg.connect(out);
    const whine = ctx.createOscillator();
    whine.type = 'sine';
    const wg = ctx.createGain();
    wg.gain.value = 0.25;
    whine.connect(wg);
    wg.connect(out);
    whine.start();
    return {
      out,
      drive: (s, od, t) => {
        jet.frequency.setTargetAtTime(1100 + 700 * s + (od ? 600 : 0), t, TC);
        jg.gain.setTargetAtTime(0.8 + 0.4 * s, t, TC);
        whine.frequency.setTargetAtTime(190 + 130 * s + (od ? 220 : 0), t, TC);
        return 0.02 + 0.035 * Math.min(1, s) + (od ? 0.03 : 0);
      },
    };
  }
}
