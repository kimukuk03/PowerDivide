/**
 * Tiny synthesized SFX (WebAudio, no asset files). The context is created lazily on the first
 * user gesture (browsers block audio before that).
 *
 * Phase 10A (sound): every sound here is ORIGINAL procedural synthesis (no samples, no licences; see
 * SOUND_LIST.md). The graph is: voices -> sfx bus -> pause gain -> master -> limiter -> speakers;
 * music / ambience run in core/music.ts (music bus / ambience bus), locomotion loops in
 * core/soundLoops.ts. Volumes (master / sfx / music) persist in localStorage. Voice limits per sound
 * + a global cap keep big fights from turning into noise; `playAt` adds distance falloff + pan from
 * the listener (the player, or the cutscene focus).
 */
import { MusicController, renderPieceOffline } from './music';
import { LocoLoops } from './soundLoops';

export type SfxName =
  | 'hit' | 'heavyHit' | 'shot' | 'block' | 'explosion' | 'laser' | 'boost' | 'crush' | 'install' | 'pickup'
  | 'sizzle' | 'plasmaShot' | 'plasmaBoom' | 'shieldUp' | 'eject' | 'grab' | 'alert' | 'absorb'
  | 'rivetShot' | 'cannonShot' | 'shellBlast'
  | 'armorHit' | 'frameHit' | 'mgShot' | 'overheat' | 'odStart' | 'odEnd' | 'harpoon' | 'reel' | 'weld' | 'turret'
  // Phase 9 cutscenes (cinematic group): world sounds only, no voices / music
  | 'scrapCut' | 'chirp' | 'hammerImpact' | 'metalCrush' | 'oldGun' | 'truckEngine' | 'coatRelease'
  | 'energyCharge' | 'wind' | 'maintain' | 'whoosh' | 'thud' | 'powerDown' | 'ricochet'
  // Phase 10A: weapons / body / movement
  | 'hammerSwing' | 'hammerHit' | 'slamGround' | 'beamCharge' | 'beamRelease' | 'cableLink'
  | 'plateFall' | 'heavyFall' | 'plateFit' | 'servo' | 'stepLight' | 'stepMid' | 'stepHeavy';

/**
 * One synth voice. Phase 9 (additive): `attack` = fade-in seconds (swells: wind, engines),
 * `filter` = biquad on the voice (noise colour: lowpass rumble / bandpass hiss), `delay` = start offset.
 */
interface Voice {
  type: OscillatorType; f0: number; f1: number; dur: number; gain: number; noise?: boolean;
  attack?: number; delay?: number; filter?: { type: BiquadFilterType; f: number; q?: number };
}

/** Phase 10A: per-sound limits. `max` = concurrent instances, `vary` = random pitch spread (+-fraction). */
interface PresetOpts { max?: number; vary?: number }
const DEFAULT_MAX = 5;
const DEFAULT_VARY = 0.04;
/** Global cap on concurrent sfx instances (each is 2-8 short-lived nodes). */
const GLOBAL_MAX = 40;
const OPTS: Partial<Record<SfxName, PresetOpts>> = {
  mgShot: { max: 6, vary: 0.06 }, rivetShot: { max: 6, vary: 0.06 }, turret: { max: 4, vary: 0.06 },
  laser: { max: 3, vary: 0 }, sizzle: { max: 2 }, beamCharge: { max: 2, vary: 0 }, absorb: { max: 2, vary: 0 },
  armorHit: { max: 4, vary: 0.08 }, frameHit: { max: 4, vary: 0.06 }, hit: { max: 4, vary: 0.06 },
  plateFall: { max: 3, vary: 0.1 }, heavyFall: { max: 3, vary: 0.08 }, explosion: { max: 3 }, shellBlast: { max: 3 },
  stepLight: { max: 4, vary: 0.1 }, stepMid: { max: 4, vary: 0.08 }, stepHeavy: { max: 3, vary: 0.06 },
  reel: { max: 2 }, weld: { max: 3, vary: 0.1 }, alert: { max: 2, vary: 0 },
  // cutscene / one-shot story sounds: callers choose the pitch themselves
  scrapCut: { vary: 0 }, chirp: { vary: 0 }, hammerImpact: { vary: 0 }, metalCrush: { vary: 0 }, oldGun: { vary: 0 },
  truckEngine: { max: 2, vary: 0 }, coatRelease: { vary: 0 }, energyCharge: { vary: 0 }, wind: { max: 2, vary: 0 },
  maintain: { vary: 0 }, whoosh: { vary: 0 }, thud: { vary: 0 }, powerDown: { vary: 0 }, ricochet: { vary: 0 },
  install: { vary: 0 }, pickup: { vary: 0.02 }, odStart: { vary: 0 }, odEnd: { vary: 0 },
};

export type VolumeKind = 'master' | 'sfx' | 'music';
const VOL_KEY = 'pd.audio.v1';
const VOL_DEFAULT: Record<VolumeKind, number> = { master: 0.8, sfx: 0.85, music: 0.6 };

function loadVolumes(): Record<VolumeKind, number> {
  const v = { ...VOL_DEFAULT };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(VOL_KEY) : null;
    if (raw) {
      const o = JSON.parse(raw) as Partial<Record<VolumeKind, number>>;
      for (const k of Object.keys(v) as VolumeKind[]) if (typeof o[k] === 'number' && isFinite(o[k]!)) v[k] = Math.min(1, Math.max(0, o[k]!));
    }
  } catch { /* private mode / bad json: defaults */ }
  return v;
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
    // Phase 10A: sub-bass punch so the cannon reads heavier than every other gun
    { type: 'sine', f0: 68, f1: 30, dur: 0.3, gain: 0.16 },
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
  // (Phase 10A: + the bolt cycling a moment later = mechanical rattle when re-triggered fast)
  mgShot: [
    { type: 'square', f0: 0, f1: 0, dur: 0.035, gain: 0.07, noise: true },
    { type: 'square', f0: 260, f1: 120, dur: 0.035, gain: 0.04 },
    { type: 'square', f0: 0, f1: 0, dur: 0.014, gain: 0.03, noise: true, delay: 0.022, filter: { type: 'highpass', f: 3500 } },
  ],
  // overheat (Phase 10A): fire cut-off relay clunk + exhaust steam + falling whine + cooling fan spinning down
  overheat: [
    { type: 'square', f0: 200, f1: 80, dur: 0.06, gain: 0.07 },
    { type: 'square', f0: 0, f1: 0, dur: 0.8, gain: 0.08, noise: true, attack: 0.04, filter: { type: 'highpass', f: 1800 } },
    { type: 'sine', f0: 1200, f1: 300, dur: 0.5, gain: 0.035 },
    { type: 'sawtooth', f0: 95, f1: 38, dur: 1.2, gain: 0.035, delay: 0.05, filter: { type: 'lowpass', f: 420, q: 2 } },
  ],
  // overdrive: rising machine whine / ending: falling cool-down sigh
  odStart: [{ type: 'sawtooth', f0: 110, f1: 340, dur: 0.35, gain: 0.08 }, { type: 'sine', f0: 600, f1: 1400, dur: 0.3, gain: 0.03 }],
  odEnd: [{ type: 'sawtooth', f0: 300, f1: 90, dur: 0.4, gain: 0.05 }, { type: 'square', f0: 0, f1: 0, dur: 0.4, gain: 0.05, noise: true }],
  // harpoon launch (Phase 10A: + the cable whizzing out behind the head)
  harpoon: [
    { type: 'square', f0: 0, f1: 0, dur: 0.08, gain: 0.12, noise: true },
    { type: 'triangle', f0: 900, f1: 300, dur: 0.12, gain: 0.06 },
    { type: 'sawtooth', f0: 1500, f1: 650, dur: 0.35, gain: 0.014, delay: 0.03, filter: { type: 'bandpass', f: 1400, q: 1.5 } },
  ],
  // reel-in winch (Phase 10A: + a ratchet click per pull)
  reel: [
    { type: 'sawtooth', f0: 220, f1: 260, dur: 0.08, gain: 0.03 },
    { type: 'square', f0: 0, f1: 0, dur: 0.02, gain: 0.04, noise: true, filter: { type: 'highpass', f: 3000 } },
  ],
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

  // ---- Phase 10A: weapons
  // hammer swing: heavy air pushed aside (low band noise swell + a deep moving tone)
  hammerSwing: [
    { type: 'square', f0: 0, f1: 0, dur: 0.34, gain: 0.07, noise: true, attack: 0.12, filter: { type: 'bandpass', f: 380, q: 0.8 } },
    { type: 'sine', f0: 95, f1: 62, dur: 0.3, gain: 0.04, attack: 0.1 },
  ],
  // hammer connecting: massive metal impact = sub thump + crack + two inharmonic rings + body clank
  hammerHit: [
    { type: 'sine', f0: 78, f1: 28, dur: 0.55, gain: 0.3 },
    { type: 'square', f0: 0, f1: 0, dur: 0.22, gain: 0.2, noise: true, filter: { type: 'lowpass', f: 2200 } },
    { type: 'triangle', f0: 312, f1: 300, dur: 0.9, gain: 0.05 },
    { type: 'triangle', f0: 527, f1: 515, dur: 0.7, gain: 0.035 },
    { type: 'square', f0: 140, f1: 60, dur: 0.12, gain: 0.06 },
  ],
  // hammer / slam hitting only the ground: dull thud + gravel
  slamGround: [
    { type: 'sine', f0: 72, f1: 30, dur: 0.4, gain: 0.2 },
    { type: 'square', f0: 0, f1: 0, dur: 0.35, gain: 0.11, noise: true, filter: { type: 'lowpass', f: 900 } },
    { type: 'square', f0: 0, f1: 0, dur: 0.1, gain: 0.04, noise: true, delay: 0.04, filter: { type: 'bandpass', f: 2600, q: 1 } },
  ],
  // beam charge-up (re-triggered while charging; the caller raises the pitch with the charge)
  beamCharge: [
    { type: 'sine', f0: 300, f1: 600, dur: 0.36, gain: 0.05, attack: 0.1 },
    { type: 'sawtooth', f0: 150, f1: 300, dur: 0.36, gain: 0.022, attack: 0.1, filter: { type: 'lowpass', f: 900 } },
  ],
  // beam release: bright zap falling + air crack + low push + a glassy shimmer
  beamRelease: [
    { type: 'sawtooth', f0: 2200, f1: 300, dur: 0.18, gain: 0.06 },
    { type: 'square', f0: 0, f1: 0, dur: 0.12, gain: 0.08, noise: true, filter: { type: 'highpass', f: 2500 } },
    { type: 'sine', f0: 110, f1: 45, dur: 0.35, gain: 0.17 },
    { type: 'triangle', f0: 1320, f1: 1290, dur: 0.4, gain: 0.025 },
  ],
  // harpoon head bites + cable snaps taut (metal tick + ring + low twang thrum)
  cableLink: [
    { type: 'square', f0: 0, f1: 0, dur: 0.04, gain: 0.08, noise: true, filter: { type: 'bandpass', f: 3000, q: 1 } },
    { type: 'triangle', f0: 1900, f1: 1840, dur: 0.25, gain: 0.04 },
    { type: 'sawtooth', f0: 112, f1: 96, dur: 0.42, gain: 0.05, filter: { type: 'lowpass', f: 520, q: 3 } },
    { type: 'triangle', f0: 222, f1: 205, dur: 0.5, gain: 0.04 },
  ],

  // ---- Phase 10A: body / damage
  // armour plate knocked off: break clank, then the plate clattering on the ground
  plateFall: [
    { type: 'triangle', f0: 1350, f1: 1200, dur: 0.12, gain: 0.07 },
    { type: 'square', f0: 0, f1: 0, dur: 0.04, gain: 0.06, noise: true, filter: { type: 'bandpass', f: 3000, q: 1 } },
    { type: 'triangle', f0: 1720, f1: 1660, dur: 0.08, gain: 0.04, delay: 0.28 },
    { type: 'square', f0: 0, f1: 0, dur: 0.05, gain: 0.04, noise: true, delay: 0.3, filter: { type: 'bandpass', f: 2500, q: 1.2 } },
    { type: 'triangle', f0: 1150, f1: 1100, dur: 0.07, gain: 0.035, delay: 0.39 },
    { type: 'triangle', f0: 1500, f1: 1480, dur: 0.06, gain: 0.022, delay: 0.47 },
  ],
  // a heavy part / limb landing: thud + short metal ring + small bounce
  heavyFall: [
    { type: 'sine', f0: 110, f1: 45, dur: 0.3, gain: 0.2 },
    { type: 'square', f0: 0, f1: 0, dur: 0.2, gain: 0.1, noise: true, filter: { type: 'lowpass', f: 1500 } },
    { type: 'triangle', f0: 620, f1: 600, dur: 0.35, gain: 0.04 },
    { type: 'square', f0: 0, f1: 0, dur: 0.06, gain: 0.05, noise: true, delay: 0.18, filter: { type: 'bandpass', f: 2000, q: 1 } },
  ],
  // a plate fitted onto a body: ratchet clicks + clamp clunk + metal seating
  plateFit: [
    { type: 'square', f0: 0, f1: 0, dur: 0.025, gain: 0.05, noise: true, filter: { type: 'highpass', f: 2500 } },
    { type: 'square', f0: 0, f1: 0, dur: 0.025, gain: 0.05, noise: true, delay: 0.06, filter: { type: 'highpass', f: 2500 } },
    { type: 'square', f0: 0, f1: 0, dur: 0.025, gain: 0.05, noise: true, delay: 0.12, filter: { type: 'highpass', f: 2500 } },
    { type: 'square', f0: 160, f1: 120, dur: 0.06, gain: 0.06, delay: 0.16 },
    { type: 'triangle', f0: 700, f1: 650, dur: 0.1, gain: 0.03, delay: 0.16 },
  ],
  // joint servo: short filtered motor whine
  servo: [
    { type: 'sawtooth', f0: 380, f1: 520, dur: 0.22, gain: 0.06, attack: 0.04, filter: { type: 'bandpass', f: 900, q: 2 } },
    { type: 'sine', f0: 760, f1: 1040, dur: 0.2, gain: 0.025, attack: 0.04 },
  ],
  // footsteps by weight class
  stepLight: [
    { type: 'square', f0: 0, f1: 0, dur: 0.04, gain: 0.045, noise: true, filter: { type: 'bandpass', f: 1800, q: 1 } },
    { type: 'triangle', f0: 520, f1: 380, dur: 0.04, gain: 0.02 },
  ],
  stepMid: [
    { type: 'sine', f0: 130, f1: 70, dur: 0.09, gain: 0.08 },
    { type: 'square', f0: 0, f1: 0, dur: 0.06, gain: 0.05, noise: true, filter: { type: 'lowpass', f: 1400 } },
    { type: 'triangle', f0: 300, f1: 240, dur: 0.05, gain: 0.02 },
  ],
  stepHeavy: [
    { type: 'sine', f0: 80, f1: 36, dur: 0.22, gain: 0.2 },
    { type: 'square', f0: 0, f1: 0, dur: 0.16, gain: 0.09, noise: true, filter: { type: 'lowpass', f: 700 } },
    { type: 'triangle', f0: 180, f1: 150, dur: 0.2, gain: 0.03 },
    { type: 'square', f0: 0, f1: 0, dur: 0.12, gain: 0.015, noise: true, delay: 0.05, filter: { type: 'highpass', f: 3000 } },
  ],
};

/** Phase 10A: anything with a world position (THREE.Vector3 fits). */
export interface SoundPos { x: number; z: number }

/** Builds one preset instance into `dest` starting at `now`; returns its end time. */
function buildPreset(ctx: BaseAudioContext, noise: AudioBuffer | null, name: SfxName, volume: number, pitch: number, dest: AudioNode, now: number): number {
  let end = now;
  for (const v of PRESETS[name]) {
    const t0 = now + (v.delay ?? 0);
    end = Math.max(end, t0 + v.dur);
    const g = ctx.createGain();
    const peak = Math.max(0.0002, v.gain * volume);
    if (v.attack) {
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + v.attack);
    } else g.gain.setValueAtTime(peak, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + v.dur);
    g.connect(dest);
    let out: AudioNode = g;
    if (v.filter) {
      const f = ctx.createBiquadFilter();
      f.type = v.filter.type;
      f.frequency.value = v.filter.f * (v.noise ? 1 : pitch);
      if (v.filter.q) f.Q.value = v.filter.q;
      f.connect(g);
      out = f;
    }
    if (v.noise) {
      if (!noise) continue;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = v.dur > 0.45; // the noise buffer is 0.5 s
      src.connect(out);
      src.start(t0);
      src.stop(t0 + v.dur);
    } else {
      const osc = ctx.createOscillator();
      osc.type = v.type;
      osc.frequency.setValueAtTime(Math.max(1, v.f0 * pitch), t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, v.f1 * pitch), t0 + v.dur);
      osc.connect(out);
      osc.start(t0);
      osc.stop(t0 + v.dur);
    }
  }
  return end;
}

export class Audio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private last = new Map<SfxName, number>();
  /** Separate throttle for positional sounds (NPCs no longer swallow the player's own sounds). */
  private lastAt = new Map<SfxName, number>();
  /** End times of live instances per sound (voice limit) + total. */
  private live = new Map<SfxName, number[]>();
  private liveTotal = 0;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxPause: GainNode | null = null;
  private musicPause: GainNode | null = null;
  muted = false;
  paused = false;
  readonly volumes = loadVolumes();
  /** Phase 10A: the one music / ambience controller (owns every music and ambience loop). */
  readonly music = new MusicController();
  /** Phase 10A: the player's chassis loops (wheels / tracks / hover), created once. */
  readonly loops = new LocoLoops();
  /** Listener position (player, or the cutscene focus); set every frame by core/soundDirector.ts. */
  readonly listener = { x: 0, z: 0 };
  /** Debug counters (scripts/check-audio.mjs). */
  readonly stats = { played: 0, limited: 0 };

  get ready() { return !!this.ctx; }
  get context() { return this.ctx; }

  /** Call from a user gesture (click / key) to unlock audio. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume(); return; }
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      const mk = (sec: number) => {
        const len = Math.floor(ctx.sampleRate * sec);
        const b = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = b.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        return b;
      };
      this.noise = mk(0.5);
      // buses: sfx -> pause -> master, music -> pause -> master, master -> soft limiter -> out
      const lim = ctx.createDynamicsCompressor();
      lim.threshold.value = -10; lim.knee.value = 8; lim.ratio.value = 6; lim.attack.value = 0.003; lim.release.value = 0.2;
      lim.connect(ctx.destination);
      this.master = ctx.createGain();
      this.master.connect(lim);
      this.sfxPause = ctx.createGain();
      this.sfxPause.connect(this.master);
      this.musicPause = ctx.createGain();
      this.musicPause.connect(this.master);
      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(this.sfxPause);
      this.musicBus = ctx.createGain();
      this.musicBus.connect(this.musicPause);
      this.applyVolumes();
      this.applyPause(true);
      // ambience sits under the SFX volume (environment sounds), music under the music volume.
      // 3 s noise for the beds (no audible 0.5 s loop)
      const amb = ctx.createGain();
      amb.connect(this.sfxBus);
      const long = mk(3);
      this.music.attach(ctx, this.musicBus, amb, long);
      this.loops.attach(ctx, this.sfxBus, long);
      // a hidden tab stops the frame loop: suspend so music / loops do not drift or burst on return
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend();
        else void this.ctx.resume();
      });
    } catch { this.ctx = null; }
  }

  // ------------------------------------------------------------------ volume / pause
  setVolume(kind: VolumeKind, v: number) {
    this.volumes[kind] = Math.min(1, Math.max(0, v));
    try { localStorage.setItem(VOL_KEY, JSON.stringify(this.volumes)); } catch { /* ignore */ }
    this.applyVolumes();
  }

  /** Current gain of a bus (tests / UI); null before unlock. */
  busGain(kind: VolumeKind): number | null {
    const n = kind === 'master' ? this.master : kind === 'sfx' ? this.sfxBus : this.musicBus;
    return n ? n.gain.value : null;
  }

  /** Slider 0..1 -> gain (squared: 50 % sounds about half as loud). */
  private static curve(v: number) { return v * v; }

  private applyVolumes() {
    if (!this.master || !this.sfxBus || !this.musicBus) return;
    this.master.gain.value = Audio.curve(this.volumes.master);
    this.sfxBus.gain.value = Audio.curve(this.volumes.sfx);
    this.musicBus.gain.value = Audio.curve(this.volumes.music);
  }

  /** Pause: world sounds (sfx, ambience, loops) go quiet, music drops to a low bed. */
  setPaused(on: boolean) {
    if (on === this.paused) return;
    this.paused = on;
    this.applyPause(false);
  }

  private applyPause(instant: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.sfxPause || !this.musicPause) return;
    const s = this.paused ? 0 : 1, m = this.paused ? 0.3 : 1;
    if (instant) { this.sfxPause.gain.value = s; this.musicPause.gain.value = m; return; }
    const t = ctx.currentTime;
    for (const [n, v] of [[this.sfxPause, s], [this.musicPause, m]] as [GainNode, number][]) {
      n.gain.cancelScheduledValues(t);
      n.gain.setValueAtTime(n.gain.value, t);
      n.gain.linearRampToValueAtTime(v, t + 0.25);
    }
  }

  // ------------------------------------------------------------------ one-shots
  /** Plays a preset. `minGap` throttles rapid repeats (seconds); `pitch` scales all frequencies. */
  play(name: SfxName, minGap = 0.03, volume = 1, pitch = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted || this.paused) return;
    const now = ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < minGap) return;
    this.last.set(name, now);
    this.emit(ctx, name, volume, pitch, 0);
  }

  /**
   * Phase 10A: a sound at a world position. Linear falloff from the listener (`full` m = full volume,
   * `none` m = silent) + stereo pan by the screen-x offset (the camera never rotates: +x = right).
   */
  playAt(name: SfxName, pos: SoundPos, minGap = 0.03, volume = 1, pitch = 1, full = 14, none = 42) {
    const ctx = this.ctx;
    if (!ctx || this.muted || this.paused) return;
    const dx = pos.x - this.listener.x, dz = pos.z - this.listener.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const k = d <= full ? 1 : d >= none ? 0 : 1 - (d - full) / (none - full);
    if (k * volume < 0.02) return;
    const now = ctx.currentTime;
    if (now - (this.lastAt.get(name) ?? -1) < minGap) return;
    this.lastAt.set(name, now);
    this.emit(ctx, name, volume * k, pitch, Math.max(-0.7, Math.min(0.7, dx / 18)));
  }

  private emit(ctx: AudioContext, name: SfxName, volume: number, pitch: number, pan: number) {
    const now = ctx.currentTime;
    const o = OPTS[name];
    const max = o?.max ?? DEFAULT_MAX;
    // voice limit (per sound + global): prune finished instances first
    let ends = this.live.get(name);
    if (!ends) { ends = []; this.live.set(name, ends); }
    for (let i = ends.length - 1; i >= 0; i--) if (ends[i] <= now) { ends.splice(i, 1); this.liveTotal--; }
    if (this.liveTotal >= GLOBAL_MAX) this.pruneAll(now);
    if (ends.length >= max || this.liveTotal >= GLOBAL_MAX) { this.stats.limited++; return; }
    const vary = o?.vary ?? DEFAULT_VARY;
    if (vary > 0) pitch *= 1 + (Math.random() * 2 - 1) * vary;
    let dest: AudioNode = this.sfxBus!;
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(dest);
      dest = p;
    }
    ends.push(buildPreset(ctx, this.noise, name, volume, pitch, dest, now));
    this.liveTotal++;
    this.stats.played++;
  }

  /** Review helper: renders one preset offline (mono samples) for listening (scripts/check-audio.mjs). */
  static async renderOffline(name: SfxName, pitch = 1, sampleRate = 22050): Promise<Float32Array> {
    let len = 0;
    for (const v of PRESETS[name]) len = Math.max(len, (v.delay ?? 0) + v.dur);
    const ctx = new OfflineAudioContext(1, Math.ceil((len + 0.2) * sampleRate), sampleRate);
    const n = ctx.createBuffer(1, sampleRate / 2, sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    buildPreset(ctx, n, name, 1.5, pitch, ctx.destination, 0.05);
    return (await ctx.startRendering()).getChannelData(0);
  }

  private pruneAll(now: number) {
    let n = 0;
    for (const ends of this.live.values()) {
      for (let i = ends.length - 1; i >= 0; i--) if (ends[i] <= now) ends.splice(i, 1);
      n += ends.length;
    }
    this.liveTotal = n;
  }

  /** Live one-shot instances (debug). */
  get liveVoices() { if (this.ctx) this.pruneAll(this.ctx.currentTime); return this.liveTotal; }

  /** Review helper: renders a music track / ambience offline (scripts/check-audio.mjs). */
  static renderPiece(kind: 'music' | 'amb', id: string, seconds: number) { return renderPieceOffline(kind, id, seconds); }

  /** Phase 10A: preset names (offline rendering for review). */
  static presetNames(): SfxName[] { return Object.keys(PRESETS) as SfxName[]; }
}
