/**
 * Phase 10A (sound): maps the game state to sound once per rendered frame (called from Game.frame).
 * Everything is derived from the current state every frame, so restart / checkpoint retry / cutscene
 * skip / game over can never leave the wrong (or a duplicated) track or loop behind:
 *  - listener = player (or the cutscene focus)
 *  - ambience = the region under the listener (slum / industrial / upper city / sanctum)
 *  - music = cutscene cue if a scene set one, else boss track while a boss fight is on the HUD,
 *    'ending' on the clear screen, otherwise none (regions have ambience only)
 *  - pause ducks (Audio.setPaused), chassis loops follow the player's legs + speed,
 *    footsteps by weight class for the player and nearby biped NPCs (distance-based stride).
 */
import type { Game } from '../game/game';
import type { Enemy } from '../game/enemy';
import type { AmbId, MusicId } from './music';
import type { LoopKind } from './soundLoops';
import type { SfxName } from './audio';

const REGION_AMB: Record<string, AmbId> = { c_junk: 'slum', c_ind: 'industrial', c_upper: 'upper', c_plant: 'sanctum' };
/** NPC footsteps only this close to the listener (m). */
const STEP_RANGE = 20;

let lastAmb: AmbId = 'slum';
let playerStep = 0;
const lastPos = { x: 0, z: 0, ok: false };
const npcStep = new WeakMap<Enemy, number>();

/** Distance per footstep (m) for a biped at speed v (half a gait cycle, see BIPED stride). */
const stepLen = (v: number, scale: number) => 0.5 * Math.min(0.55 + 0.28 * v, 2.3) * scale;

/** Footstep sound by mass (player ~14-40, bosses 100+). */
function stepSfx(mass: number): SfxName {
  return mass < 24 ? 'stepLight' : mass < 45 ? 'stepMid' : 'stepHeavy';
}

export function updateGameAudio(g: Game, state: string, dt: number) {
  const a = g.audio;
  const m = a.music;
  const playing = state === 'playing';
  const cine = g.cine.active;
  a.setPaused(g.paused && playing);
  if (!a.ready) return;

  // ---- listener
  const L = cine ? g.cine.focus : g.player.pos;
  a.listener.x = L.x;
  a.listener.z = L.z;

  // ---- ambience: region under the listener (between regions: keep the last one)
  const prog = g.progression;
  if (prog.isCampaign) {
    const ri = prog.regionAt(L.x, L.z);
    if (ri >= 0) lastAmb = REGION_AMB[prog.regions[ri].id] ?? lastAmb;
  } else lastAmb = 'industrial';
  m.setAmbience(lastAmb);

  // ---- music
  let track: MusicId = 'none';
  let fade = 2;
  if (cine && m.cine !== undefined) { track = m.cine; fade = m.cineFade; }
  else if (state === 'cleared') track = 'ending';
  else if (playing && !cine) {
    const boss = g.bosses.hudBoss;
    if (boss) track = boss === g.bosses.purge ? 'captain' : 'sovereign';
    if (boss) fade = 1;
  }
  m.setTrack(track, fade);
  m.update();

  // ---- chassis loops + footsteps (live play only)
  const p = g.player;
  let loop: LoopKind | null = null;
  let speed01 = 0;
  const live = playing && !cine && !g.paused && p.alive;
  if (live) {
    const kind = p.rig.legsKind;
    const v = Math.hypot(p.vel.x, p.vel.z);
    if (kind === 'biped') {
      if (lastPos.ok) {
        playerStep += Math.hypot(p.pos.x - lastPos.x, p.pos.z - lastPos.z);
        if (v > 0.6 && p.airborne < 0.1 && playerStep > stepLen(v, 1)) {
          playerStep = 0;
          a.play(stepSfx(p.mass()), 0.08, 0.7);
        }
      }
    } else {
      loop = kind;
      speed01 = v / Math.max(1, p.legs.maxSpeed);
    }
    lastPos.x = p.pos.x; lastPos.z = p.pos.z; lastPos.ok = true;

    // nearby biped NPCs
    for (const e of g.enemies) {
      if (!e.alive || e.rig.legsKind !== 'biped' || e.playerDist > STEP_RANGE) continue;
      const ev = Math.hypot(e.vel.x, e.vel.z);
      if (ev < 0.6) continue;
      const acc = (npcStep.get(e) ?? 0) + ev * dt;
      if (acc > stepLen(ev / e.def.scale, e.def.scale)) {
        npcStep.set(e, 0);
        a.playAt(stepSfx(e.mass()), e.pos, 0.05, 0.6, 1 / Math.sqrt(e.def.scale), 5, STEP_RANGE);
      } else npcStep.set(e, acc);
    }
  } else lastPos.ok = false;
  a.loops.set(loop, speed01, live && !!p.overdrive);
}
