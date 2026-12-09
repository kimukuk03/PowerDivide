import * as THREE from 'three';
import { ENEMIES } from '../../config/enemies';
import { lookFor } from '../../config/looks';
import type { SlotId } from '../../config/parts';
import type { SfxName } from '../../core/audio';
import type { MusicId } from '../../core/music';
import { t } from '../../i18n';
import { RobotRig } from '../../robot/rig';
import type { Enemy } from '../enemy';
import type { Game } from '../game';
import { ALL_SLOTS } from '../player';
import { GameRigFx } from '../rigFx';
import { CINEMATICS } from './scenes';
import type { ActorSpec, CineActor, CineHost, CineId, Cinematic } from './types';

const SKIP_HOLD = 0.7;
/**
 * Phase 10A (sound): music when a scene starts ('none' = silence; the region ambience goes on).
 * Scenes may cue changes mid-scene (game.audio.music.cue). When a scene ends or is skipped the
 * override is dropped and the gameplay choice (core/soundDirector.ts) takes over again.
 */
const CINE_MUSIC: Record<CineId, [MusicId, number]> = {
  opening: ['opening', 3], midboss: ['none', 1.2], sovereign: ['none', 2], ending: ['ending', 4],
};
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _q = new THREE.Quaternion();

class Actor implements CineActor {
  readonly pos = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  aimYaw: number | null = null;
  visible = true;
  /** collapse: fall direction (world) + progress */
  private fall: { axis: THREE.Vector3; k: number } | null = null;

  constructor(readonly rig: RobotRig, readonly owned: boolean, private fx: GameRigFx | null) {}

  collapse(dir: THREE.Vector3, burst: number) {
    if (this.fall) return;
    this.rig.limp = true;
    _v.set(dir.x, 0, dir.z);
    if (_v.lengthSq() < 1e-6) _v.set(0, 0, 1);
    _v.normalize();
    this.fall = { axis: new THREE.Vector3().crossVectors(_up, _v).normalize(), k: 0 };
    // real armour plates burst off (visual: the cinematic removes the leftovers at the end)
    for (let i = 0; i < Math.max(1, burst); i++) this.rig.absorbHit(60, _v, 1);
    if (this.fx) this.fx.sparks(this.pos.clone().setY(1.2), 18);
  }

  step(dt: number) {
    const r = this.rig.root;
    r.visible = this.visible;
    r.position.copy(this.pos);
    if (this.fall) {
      this.fall.k = Math.min(1, this.fall.k + dt * 2.4);
      const k = this.fall.k;
      _q.setFromAxisAngle(this.fall.axis, (Math.PI / 2) * 0.92 * k * k);
      r.quaternion.copy(_q);
      r.position.y = this.pos.y - 0.25 * k;
    }
    const sp = this.fall ? 0 : this.speed;
    this.rig.update(dt, { speed: sp, speed01: Math.min(1, sp / 4), moveYaw: this.yaw, aimYaw: this.aimYaw ?? this.yaw });
  }
}

/**
 * Phase 9 cinematic host (main agent). See types.ts for the contract. Owns the cinematic camera,
 * the overlay (letterbox / fade / title / credits / skip hint), the actors, and the "seen" flags of
 * the run (a checkpoint retry never replays a cutscene).
 */
export class CineDirector implements CineHost {
  readonly cam: THREE.PerspectiveCamera;
  private scene: Cinematic | null = null;
  private onDone: (() => void) | null = null;
  private actors: Actor[] = [];
  private hidden: Enemy[] = [];
  private seenSet = new Set<CineId>();
  private shakeAmt = 0;
  private skipT = 0;
  private aiFrozen = true;
  private released = new Set<Enemy>();
  private plateMark = 0;
  private playerActor: Actor | null = null;
  time = 0;
  /** Where the world is looked at (atmosphere / lights / far-region wake-up follow this). */
  readonly focus = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly layer: HTMLElement;
  private readonly fadeEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly creditsEl: HTMLElement;
  private readonly skipEl: HTMLElement;
  private readonly skipBar: HTMLElement;

  constructor(readonly game: Game, aspect: number) {
    this.cam = new THREE.PerspectiveCamera(50, aspect, 0.05, 400);
    const el = (cls: string, parent: HTMLElement) => { const d = document.createElement('div'); d.className = cls; parent.appendChild(d); return d; };
    this.layer = el('cine-layer', document.body);
    this.layer.id = 'cine';
    el('cine-bar top', this.layer);
    el('cine-bar bottom', this.layer);
    this.fadeEl = el('cine-fade', this.layer);
    this.titleEl = el('cine-title', this.layer);
    this.creditsEl = el('cine-credits', this.layer);
    this.skipEl = el('cine-skip', this.layer);
    this.skipEl.textContent = t('cine.skip');
    this.skipBar = el('cine-skip-bar', this.skipEl);
  }

  get active() { return !!this.scene; }
  get id(): CineId | null { return this.scene?.id ?? null; }
  seen(id: CineId) { return this.seenSet.has(id); }
  /** Debug (F2): allow a scene to play again. */
  unsee(id: CineId) { this.seenSet.delete(id); }
  /** NPC AI frozen this step (released enemies keep running). */
  frozen(e: Enemy) { return !!this.scene && this.aiFrozen && !this.released.has(e); }
  /** Let a real enemy (e.g. the sovereign running her scripted intro) keep updating during the scene. */
  release(e: Enemy) { this.released.add(e); }

  /** New run: forget seen flags, drop any running scene (no finish: the world is being rebuilt). */
  reset() {
    if (this.scene) this.end(false);
    this.seenSet.clear();
  }

  play(id: CineId, onDone?: () => void) {
    if (this.scene) this.end(true);
    const make = CINEMATICS[id];
    this.seenSet.add(id);
    if (!make || this.game.debug.noCine) { onDone?.(); return; }
    this.scene = make();
    this.onDone = onDone ?? null;
    this.time = 0;
    this.skipT = 0;
    this.aiFrozen = true;
    this.released.clear();
    this.plateMark = this.game.plates.lastId;
    this.shakeAmt = 0;
    this.cam.fov = 50;
    this.cam.position.copy(this.game.camera.camera.position);
    this.cam.quaternion.copy(this.game.camera.camera.quaternion);
    this.focus.copy(this.game.player.pos);
    this.game.projectiles.clear();
    document.body.classList.add('cine-on');
    this.game.input.clearHeld();
    const [mus, fade] = CINE_MUSIC[id] ?? ['none', 1.5];
    this.game.audio.music.cue(mus, fade); // Phase 10A: scene music cue
    this.scene.start(this);
  }

  /** Skip the running scene (world jumps to its end state). */
  skip() { if (this.scene) this.end(true); }

  /** Every rendered frame (real time). */
  update(dt: number) {
    const sc = this.scene;
    if (!sc) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    // hold Space / Enter / Esc to skip
    const inp = this.game.input;
    const held = inp.keys.has('Space') || inp.keys.has('Enter') || inp.keys.has('Escape');
    this.skipT = held ? this.skipT + dt : Math.max(0, this.skipT - dt * 2);
    this.skipEl.classList.toggle('show', this.skipT > 0 || this.time < 3);
    this.skipBar.style.width = `${Math.min(1, this.skipT / SKIP_HOLD) * 100}%`;
    inp.endStep();
    if (this.skipT >= SKIP_HOLD) { this.end(true); return; }
    let done = false;
    try { done = sc.update(dt); } catch (err) { console.error('[cine]', err); done = true; }
    for (const a of this.actors) a.step(dt);
    if (this.shakeAmt > 0) {
      this.shakeAmt = Math.max(0, this.shakeAmt - dt * 3);
      const s = this.shakeAmt * 0.25;
      this.cam.position.x += (Math.random() - 0.5) * s;
      this.cam.position.y += (Math.random() - 0.5) * s;
    }
    if (done) this.end(false);
  }

  private end(skipped: boolean) {
    const sc = this.scene;
    if (!sc) return;
    if (skipped) { try { sc.finish(); } catch (err) { console.error('[cine]', err); } }
    try { sc.dispose(); } catch (err) { console.error('[cine]', err); }
    this.scene = null;
    const g = this.game;
    g.audio.music.cine = undefined; // Phase 10A: music follows gameplay again
    for (const a of this.actors) {
      if (a === this.playerActor) continue;
      a.rig.root.parent?.remove(a.rig.root);
      a.rig.dispose();
    }
    this.actors = [];
    if (this.playerActor) {
      const r = this.playerActor.rig.root;
      r.visible = true;
      r.quaternion.identity();
      this.playerActor = null;
    }
    this.hidden = [];
    // armour plates knocked off cinematic actors stay out of the gameplay world
    g.plates.removeNewer(this.plateMark, g.player.pos.x, g.player.pos.z, 1e6);
    this.released.clear();
    g.atmosphere.override = null;
    this.letterbox(false);
    this.fade(0);
    this.title(null);
    this.credits(false);
    this.skipEl.classList.remove('show');
    document.body.classList.remove('cine-on');
    g.input.clearHeld();
    g.input.endStep();
    g.camera.snapTo(g.player.pos);
    const cb = this.onDone;
    this.onDone = null;
    cb?.();
  }

  resize(aspect: number) {
    this.cam.aspect = aspect;
    this.cam.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ CineHost
  camera(pos: THREE.Vector3, look: THREE.Vector3, fov = 50, roll = 0) {
    this.cam.position.copy(pos);
    this.look.copy(look);
    this.cam.up.set(0, 1, 0);
    this.cam.lookAt(look);
    if (roll) this.cam.rotateZ(roll);
    if (Math.abs(this.cam.fov - fov) > 1e-3) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); }
    this.focus.set(look.x, 0, look.z);
  }

  shake(amount: number) { this.shakeAmt = Math.min(2, this.shakeAmt + amount); }
  fade(alpha: number) { this.fadeEl.style.opacity = String(THREE.MathUtils.clamp(alpha, 0, 1)); }
  letterbox(on: boolean) { this.layer.classList.toggle('bars', on); }

  title(text: string | null, sub?: string) {
    this.titleEl.classList.toggle('show', !!text);
    if (text) this.titleEl.innerHTML = `<div class="t">${text}</div>${sub ? `<div class="s">${sub}</div>` : ''}`;
  }

  credits(on: boolean) {
    if (on && !this.creditsEl.childElementCount) {
      for (const k of ['credits.title', 'credits.line1', 'credits.line2', 'credits.line3', 'credits.thanks']) {
        const d = document.createElement('div');
        d.textContent = t(k);
        this.creditsEl.appendChild(d);
      }
    }
    this.creditsEl.classList.toggle('show', on);
  }

  atmosphere(id: string | null) { this.game.atmosphere.override = id; }

  actor(spec: ActorSpec): CineActor {
    const g = this.game;
    const isPlayer = spec.type === 'player';
    const def = isPlayer ? null : ENEMIES[spec.type];
    if (!isPlayer && !def) throw new Error(`cine actor: unknown type ${spec.type}`);
    const bodyColor = def?.bodyColor ?? g.player.rig.look.bodyColor, eyeColor = def?.eyeColor ?? g.player.rig.look.eyeColor;
    const rig = new RobotRig({
      bodyColor, eyeColor, scale: spec.scale ?? def?.scale ?? 1,
      look: { ...(isPlayer ? g.player.rig.look : lookFor(spec.type, bodyColor, eyeColor)), ...spec.look },
    });
    const fx = new GameRigFx(g, () => 1);
    rig.fx = fx;
    const base: Partial<Record<SlotId, string | null>> = def
      ? { armL: def.parts.armL ?? null, armR: def.parts.armR ?? null, extra: def.parts.extra ?? null, legs: def.parts.legs ?? null, core: def.parts.core ?? 'core_common' }
      : { armL: 'basic_arm', armR: 'basic_arm', extra: null, legs: null, core: 'core_junk' };
    const parts = { ...base, ...spec.parts };
    for (const s of ALL_SLOTS) rig.setPart(s, parts[s] ?? null);
    rig.armor.armorBudget = (def?.hp ?? 100);
    rig.armor.enablePlates();
    rig.armor.setCoverage(spec.coverage ?? (rig.look.tier === 'upper' ? 1 : 0.7));
    if (spec.stance) rig.stance = spec.stance;
    const a = new Actor(rig, true, fx);
    a.pos.set(spec.x, 0, spec.z);
    a.yaw = spec.yaw ?? 0;
    rig.root.position.copy(a.pos);
    g.world.add(rig.root);
    a.step(0);
    this.actors.push(a);
    return a;
  }

  player(): CineActor {
    if (this.playerActor) return this.playerActor;
    const p = this.game.player;
    const a = new Actor(p.rig, false, null);
    a.pos.copy(p.pos);
    a.yaw = p.aimYaw;
    this.playerActor = a;
    this.actors.push(a);
    return a;
  }

  hideNpcs(x: number, z: number, r: number) {
    for (const e of this.game.enemies) {
      if (!e.alive || this.hidden.includes(e)) continue;
      if (Math.hypot(e.pos.x - x, e.pos.z - z) < r) this.hidden.push(e);
    }
  }

  /** Real NPC hidden by the running scene (Game.cullRobots keeps it invisible). */
  hides(e: Enemy) { return !!this.scene && this.hidden.includes(e); }

  freezeAI(on: boolean) { this.aiFrozen = on; }
  sfx(name: SfxName, vol = 1, pitch = 1) { this.game.audio.play(name, 0.02, vol, pitch); }
}
