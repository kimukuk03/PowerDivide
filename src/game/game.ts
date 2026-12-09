import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { TEST_LEVEL, type LevelDef } from '../config/level';
import { CAMPAIGN_LEVEL } from '../config/campaign';
import { Progression } from './progression';
import { Nav } from './nav';

/** Phase 5: 'campaign' = the real game (4 regions), 'test' = the dev test map (part depot etc.). */
export type GameMode = 'campaign' | 'test';
import { CameraRig } from '../core/cameraRig';
import { Input } from '../core/input';
import { separateCircles } from '../core/collision';
import { disposeObject } from '../core/utils';
import { Hud } from '../ui/hud';
import { NpcLabels } from '../ui/npcLabels';
import { t } from '../i18n';
import type { Combatant, NoiseEvent } from './combat';
import { Packs } from './npc/pack';
import { Wrecks } from './wreck';
import { Ecosystem } from './ecosystem';
import { ENEMIES } from '../config/enemies';
import { Effects } from './effects';
import { Enemy, type EnemySpawnOpts } from './enemy';
import { buildLevel, type LevelRuntime } from './level';
import { Occlusion } from './occlusion';
import { Tutorial } from './tutorial';
import { ArmorPickups } from './armorPickups';
import { Pickups } from './pickups';
import { Player } from './player';
import { Projectiles } from './projectiles';
import { Terrain } from './terrain';
import { Audio } from '../core/audio';
import { DEBUG_AVAILABLE, DebugState } from '../debug/flags';
import { LIGHTING } from '../config/lighting';
import { Atmosphere } from './atmosphere';
import { BossDirector } from './boss/director';
import { CineDirector } from './cinematic/director';
import { MaterialWarmer } from './perf';
// Phase 10A (sound): per-frame music / ambience / loops + the sound settings / pause panel
import { updateGameAudio } from '../core/soundDirector';
import { installSettings } from '../ui/settings';
const _camFocus = new THREE.Vector3();

type State = 'title' | 'playing' | 'gameover' | 'cleared';

export class Game {
  /** Phase 6 perf: robots within this distance (m) of the player keep full shadow detail. */
  static readonly SHADOW_FULL_DIST = 11;
  private shadowLodT = 0;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: CameraRig;
  readonly input: Input;
  readonly hud = new Hud();
  readonly labels = new NpcLabels();
  readonly effects: Effects;
  readonly projectiles: Projectiles;
  readonly pickups: Pickups;
  readonly wrecks: Wrecks;
  /** Phase 6.2: armour plates lying in the world (salvageable with [E]). */
  readonly plates: ArmorPickups;
  readonly ecosystem: Ecosystem;
  readonly packs: Packs;
  /** Phase 4: recent noises (fights, deaths, explosions) NPCs can hear. Oldest first. */
  noises: NoiseEvent[] = [];
  /** Everything that belongs to one run; disposed on restart. */
  world = new THREE.Group();
  terrain!: Terrain;
  readonly audio = new Audio();
  enemies: Enemy[] = [];
  player!: Player;
  readonly aimPoint = new THREE.Vector3();
  /** Phase 6: developer debug switches (debug/flags.ts). Always present; only the panel is optional. */
  readonly debug = new DebugState();
  /** Phase 10A perf: shader / material pre-warm per run (game/perf.ts). */
  readonly warmer: MaterialWarmer;

  /** All terrain colliders of the current run (alias kept from Phase 1). */
  get obstacles() { return this.terrain.boxes; }
  stats = { kills: 0, time: 0 };
  /** Alive robots (player first), rebuilt once per simulation step. Do not mutate. */
  private robotCache: Combatant[] = [];

  private state: State = 'title';
  /** Phase 10A (sound): settings / pause panel open = nothing simulates (ui/settings.ts). */
  paused = false;
  get runState(): State { return this.state; }
  /** Phase 5 */
  mode: GameMode = new URLSearchParams(location.search).get('mode') === 'test' ? 'test' : 'campaign';
  level: LevelDef = TEST_LEVEL;
  readonly progression: Progression;
  /** Phase 8: boss encounters, gates, boss checkpoints, campaign end. */
  readonly bosses: BossDirector;
  /** Phase 9: in-game cutscenes (cinematic/director.ts). */
  readonly cine: CineDirector;
  /** Phase 9: the opening plays once per browser session (a restart goes straight to play). */
  private openingShown = false;
  nav!: Nav;
  private sun: THREE.DirectionalLight;
  readonly atmosphere: Atmosphere;
  /** Phase 7: animated environment of the current run (game/level.ts). */
  levelRuntime: LevelRuntime | null = null;
  private fill: THREE.DirectionalLight;
  private fillDir = new THREE.Vector3();
  private reticle: THREE.Group;
  private raycaster = new THREE.Raycaster();
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BALANCE.aimHeight);
  private accumulator = 0;
  private lastTime = 0;
  private hitstopT = 0;
  private deadT = 0;
  private fpsT = 0;
  private fpsFrames = 0;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);
    this.warmer = new MaterialWarmer(this.renderer);

    this.scene.background = new THREE.Color(0x15171a);
    this.scene.fog = new THREE.Fog(0x15171a, 35, 70);
    // Phase 6: brighter hemisphere + camera-side fill so joints / armour read at quarter-view scale
    const L = LIGHTING.phase6;
    const hemi = new THREE.HemisphereLight(L.hemiSky, L.hemiGround, L.hemiIntensity);
    this.scene.add(hemi);
    this.fill = new THREE.DirectionalLight(L.fillColor, L.fillIntensity);
    this.fillDir.set(...L.fillDir).normalize();
    this.scene.add(this.fill, this.fill.target);
    this.sun = new THREE.DirectionalLight(L.sunColor, L.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 80;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);
    // Phase 7: region sky / fog / light presets (config/atmosphere.ts)
    this.atmosphere = new Atmosphere(this.scene, hemi, this.sun, this.fill);

    this.camera = new CameraRig(container.clientWidth / container.clientHeight);
    this.input = new Input(this.renderer.domElement);
    this.effects = new Effects(this.scene);
    this.projectiles = new Projectiles(this);
    this.pickups = new Pickups(this);
    this.wrecks = new Wrecks(this);
    this.plates = new ArmorPickups(this);
    this.ecosystem = new Ecosystem(this);
    this.packs = new Packs(this);

    // ground reticle at the aim point
    this.reticle = new THREE.Group();
    const rmat = new THREE.MeshBasicMaterial({ color: 0x9ff0ff, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 24), rmat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), rmat);
    ring.rotation.x = dot.rotation.x = -Math.PI / 2;
    this.reticle.add(ring, dot);
    this.scene.add(this.reticle);

    window.addEventListener('resize', () => this.onResize());
    this.progression = new Progression(this);
    this.bosses = new BossDirector(this);
    this.cine = new CineDirector(this, container.clientWidth / container.clientHeight);
    document.getElementById('restart-btn')!.addEventListener('click', () => this.beginRun());
    document.getElementById('checkpoint-btn')?.addEventListener('click', () => this.retryCheckpoint());
    document.getElementById('start-btn')!.addEventListener('click', () => this.beginRun('campaign'));
    // (the developer test map is not part of the submission build)
    if (import.meta.env.MODE === 'submission') {
      document.getElementById('test-btn')?.remove();
      // Phase 8: developer info / keys are not part of the submission build
      document.getElementById('fps')?.classList.add('hidden');
      for (const k of ['key.v', 'ctl.camera', 'key.l', 'ctl.labels']) document.querySelectorAll(`[data-i18n="${k}"]`).forEach((el) => el.remove());
    }
    else document.getElementById('test-btn')?.addEventListener('click', () => this.beginRun('test'));
    document.getElementById('clear-restart-btn')?.addEventListener('click', () => this.beginRun());
    document.getElementById('clear-title-btn')?.addEventListener('click', () => this.toTitle());

    this.setupRun();
    this.showOverlay('title');
    installSettings(this); // Phase 10A: sound settings (title) / pause panel [P]
    this.renderer.setAnimationLoop((t) => this.frame(t));
    // Phase 6: developer debug panel (F2). Dynamic import: compiled out of the submission build.
    if (DEBUG_AVAILABLE) void import('../debug/panel').then((m) => m.installDebugPanel(this));
  }

  // ------------------------------------------------------------------ run lifecycle
  /** Phase 6.1: camera occlusion fade of tall structures between the camera and the player. */
  occlusion: Occlusion | null = null;
  /** Phase 6.1: sequential control hints (campaign only). */
  tutorial: Tutorial | null = null;

  private setupRun() {
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.terrain = new Terrain(this);
    this.level = this.mode === 'test' ? TEST_LEVEL : CAMPAIGN_LEVEL;
    const L = this.level;
    this.levelRuntime = buildLevel(this.world, this.terrain, L);
    this.occlusion = new Occlusion(this.world);
    this.nav = new Nav(this.terrain, L.bounds);
    this.stats = { kills: 0, time: 0 };
    this.player = new Player(this, L.playerStart.x, L.playerStart.z);
    this.progression.reset(L);
    this.noises = [];
    this.enemies = L.enemies.map((e) => new Enemy(this, e.type, e.x, e.z, {
      faction: e.faction, battery01: e.battery01, loadout: e.loadout, archetype: e.archetype, pack: e.pack, hp01: e.hp01, armor: e.armor,
      role: e.role, activity: e.activity, spot: e.spot, route: e.route,
    }));
    for (const e of this.enemies) if (e.packKey) this.packs.register(e, e.packKey);
    this.refreshRobots();
    for (const w of L.wrecks) {
      const def = ENEMIES[w.type];
      this.wrecks.spawnPrefab({
        pos: new THREE.Vector3(w.x, 0, w.z), typeId: w.type, bodyColor: def.bodyColor, eyeColor: def.eyeColor,
        scale: def.scale, loadout: w.loadout, battery: w.battery, scrap: w.scrap,
      });
    }
    this.cine.reset();
    this.bosses.reset();
    this.ecosystem.reset(this.enemies.length);
    for (const p of L.parts) this.pickups.addPart(p.id, new THREE.Vector3(p.x, 0, p.z), false);
    for (const b of L.batteries) this.pickups.addResource('battery', b.amount, new THREE.Vector3(b.x, 0, b.z), false, true);
    for (const s of L.scrap) this.pickups.addResource('steel', s.amount, new THREE.Vector3(s.x, 0, s.z), false, true);
    this.camera.snapTo(this.player.pos);
    this.atmosphere.reset(L);
    this.hud.reset();
    this.tutorial = this.mode === 'campaign' ? new Tutorial(this) : null;
    this.deadT = 0;
    this.hitstopT = 0;
    this.accumulator = 0;
    // Phase 10A perf: every shader program of the new run compiles in the background, the remaining
    // materials are prepared in idle time (game/perf.ts): no first-sight stalls (sanctum, new crowds)
    this.warmer.start(this.scene, this.camera.camera, this.player.pos, this.occlusion.warmProxies(), this.effects);
  }

  private teardownRun() {
    this.warmer.stop();
    for (const e of this.enemies) if (e.alive) e.dispose();
    this.enemies = [];
    this.pickups.clear();
    this.wrecks.clear();
    this.packs.clear();
    this.noises = [];
    this.projectiles.clear();
    this.effects.clear();
    this.player.dispose();
    this.tutorial?.dispose();
    this.tutorial = null;
    this.occlusion?.clear();
    this.occlusion = null;
    // last: disposing robots above settles their flying plates into the pickup list
    this.plates.clear();
    this.scene.remove(this.world);
    disposeObject(this.world);
  }

  /**
   * Start from the title, or restart after game over / clear. Fully rebuilds the run state.
   * Phase 5: `mode` switches between the campaign and the dev test map.
   */
  beginRun(mode?: GameMode) {
    const switching = !!mode && mode !== this.mode;
    if (mode) this.mode = mode;
    if (this.state === 'gameover' || this.state === 'cleared' || switching) {
      this.teardownRun();
      this.setupRun();
    }
    this.state = 'playing';
    this.audio.unlock();
    this.input.clearHeld();
    this.input.endStep();
    this.labels.clear();
    this.showOverlay(null);
    // Phase 9: the first campaign run of the session starts with the opening cutscene
    if (this.mode === 'campaign' && !this.openingShown) {
      this.openingShown = true;
      this.cine.play('opening');
    }
  }

  /** Back to the title screen (fresh run of the current mode behind it). */
  toTitle() {
    this.teardownRun();
    this.setupRun();
    this.state = 'title';
    this.labels.clear();
    this.showOverlay('title');
  }

  // ------------------------------------------------------------------ Phase 6 debug API (debug/panel.ts)
  /** Debug: spawns an NPC of `type` (config/enemies.ts id) at (x, z). */
  spawnDebugEnemy(type: string, x: number, z: number, opts: EnemySpawnOpts = {}): Enemy | null {
    if (!ENEMIES[type]) return null;
    const e = new Enemy(this, type, x, z, opts);
    this.enemies.push(e);
    this.refreshRobots();
    return e;
  }

  /** Phase 8: spawns a boss robot (its brain is attached by the boss director). */
  spawnBoss(type: string, x: number, z: number, yaw: number): Enemy {
    const e = new Enemy(this, type, x, z, { faction: type === 'purge_captain' ? 'purge' : 'plantGuard', battery01: 1, armor: 1 });
    e.setFacing(yaw);
    this.enemies.push(e);
    this.refreshRobots();
    return e;
  }

  /** Phase 8: removes a living NPC without a wreck (boss checkpoint reset). */
  removeEnemy(e: Enemy) {
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    if (e.alive) { e.alive = false; e.dispose(); }
    this.refreshRobots();
  }

  /** Phase 8: game over -> back to the last boss checkpoint (no reload, no save slots). */
  retryCheckpoint() {
    if (this.state !== 'gameover' && !(this.state === 'playing' && !this.player.alive)) return;
    if (!this.bosses.restore()) return;
    this.state = 'playing';
    this.deadT = 0;
    this.hitstopT = 0;
    this.accumulator = 0;
    this.input.clearHeld();
    this.input.endStep();
    this.labels.clear();
    this.showOverlay(null);
  }

  /** Debug: moves the player to (x, z) (drops any action / menu) and snaps the camera. */
  debugTeleport(x: number, z: number) {
    const p = this.player;
    if (p.action) p.cancelAction(true);
    p.menu = null;
    p.pos.set(x, 0, z);
    p.loco.vel.set(0, 0, 0);
    this.camera.snapTo(p.pos);
  }

  hitstop(t: number) {
    this.hitstopT = Math.max(this.hitstopT, t);
  }

  // ------------------------------------------------------------------ loop
  private frame(timeMs: number) {
    const now = timeMs / 1000;
    // Phase 6.2: up to 0.25 s per frame / 15 fixed steps, so game time keeps up with real time down to
    // ~4 fps (was 0.1 s / 8 steps: below 10 fps the whole game ran in slow motion). One step is ~1 ms.
    const dt = Math.min(0.25, this.lastTime ? Math.max(0, now - this.lastTime) : 0);
    this.lastTime = now;
    // Phase 10A (sound): music / ambience / loops follow the state; while paused nothing else runs
    // (the last rendered frame stays on screen under the pause panel)
    updateGameAudio(this, this.state, dt);
    if (this.paused) { this.input.endStep(); return; }

    this.updateAim();
    const wheel = this.input.consumeWheel();
    if (wheel) this.camera.zoom(wheel);
    // Dev: cycle camera framing presets for comparison (V)
    if (DEBUG_AVAILABLE && this.input.consume('KeyL')) {
      const m = this.labels.cycleMode();
      if (m === 'off') this.labels.clear();
      this.hud.toast(t('toast.labels', { mode: t(`labels.${m}`) }));
    }
    if (DEBUG_AVAILABLE && this.input.consume('KeyV')) {
      this.hud.toast(t('toast.camera', { name: this.camera.cyclePreset() }));
      this.updateAim();
    }

    if (this.state === 'title' || this.state === 'gameover' || this.state === 'cleared') {
      if (this.state === 'gameover' && this.bosses.hasCheckpoint && (this.input.wasPressed('Enter') || this.input.wasPressed('Space'))) this.retryCheckpoint();
      else if (this.input.wasPressed('Enter') || this.input.wasPressed('Space')) this.beginRun(this.state === 'title' ? 'campaign' : undefined);
      else if (this.state === 'title' && this.input.wasPressed('KeyT')) this.beginRun('test');
      this.input.endStep();
    }

    if (this.state === 'playing' || this.state === 'gameover') {
      if (this.hitstopT > 0) {
        this.hitstopT -= dt;
      } else {
        const step = BALANCE.fixedStep;
        this.accumulator += dt;
        let steps = 0;
        while (this.accumulator >= step && steps < 15) {
          this.step(step);
          this.accumulator -= step;
          steps++;
        }
        if (steps === 15) this.accumulator = 0;
      }
    }

    // Phase 9: a running cutscene owns the camera; the world is lit / woken around what it looks at
    const cine = this.cine.active;
    if (cine) this.cine.update(dt);
    const focus = this.cine.active ? this.cine.focus : this.player.pos;
    if (!this.cine.active) {
      // Phase 8: the final boss intro pulls the camera toward the balcony (aim offset ignored)
      const bossFocus = this.state === 'playing' ? this.bosses.cameraFocus(_camFocus) : null;
      if (bossFocus) this.camera.update(dt, bossFocus, bossFocus);
      else this.camera.update(dt, this.player.pos, this.aimPoint);
      this.occlusion?.update(this.camera.camera, this.player.pos, dt);
      // re-raycast with this frame's final camera so the reticle/aim never lags a frame
      this.updateAim();
    }
    this.atmosphere.update(dt, focus);
    this.levelRuntime?.update(dt, focus);
    this.sun.position.set(focus.x + 12, 25, focus.z + 8);
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.fill.target.position.set(focus.x, 0, focus.z);
    this.fill.position.copy(this.fill.target.position).addScaledVector(this.fillDir, 20);
    this.reticle.position.set(this.aimPoint.x, 0.05, this.aimPoint.z);
    this.reticle.visible = this.state === 'playing' && this.player.alive && !this.cine.active;
    this.progression.updateVisual(dt);

    const near = this.player.interactTarget();
    for (const p of this.pickups.parts) p.highlighted = near?.kind === 'part' && near.pickup === p;
    for (const w of this.wrecks.list) w.highlighted = near?.kind === 'wreck' && near.wreck === w;
    this.hud.update(this.player, near, this.progression);
    const boss = this.state === 'playing' ? this.bosses.hudBoss : null;
    this.hud.bossBar(boss);
    document.getElementById('objective')?.classList.toggle('under-boss', !!boss);
    document.getElementById('tutorial')?.classList.toggle('under-boss', !!boss);
    if (this.state === 'playing' && !this.cine.active) {
      this.labels.update(this.enemies.map((e) => e.statusInfo()), this.camera.camera, this.player.pos, this.container.clientWidth, this.container.clientHeight);
    }

    this.cullRobots();
    this.renderer.render(this.scene, this.cine.active ? this.cine.cam : this.camera.camera);

    // debug fps (cheap)
    this.fpsFrames++;
    this.fpsT += dt;
    if (this.fpsT > 0.5) {
      document.getElementById('fps')!.textContent = t('hud.fps', { fps: Math.round(this.fpsFrames / this.fpsT), name: this.camera.preset.name });
      this.fpsT = 0;
      this.fpsFrames = 0;
    }
  }

  private step(dt: number) {
    const cine = this.cine.active;
    const playing = this.state === 'playing';
    if (playing && this.player.alive && !cine) this.stats.time += dt;
    this.refreshRobots();
    this.nav.beginStep();
    // Phase 5: the final console takes [E] before the player's own interaction handling
    const cleared = playing && (this.progression.update(dt) || this.bosses.update(dt));
    // Phase 9: during a cutscene the player is frozen (no input, no drain) and NPC AI is paused
    if (!cine) this.player.update(dt, this.input);
    if (playing && !cine) this.tutorial?.update(dt, this.player);
    // Phase 5: far regions are frozen until the player comes near (state kept, no drain)
    for (const e of this.enemies) if (this.progression.shouldSimulate(e) && !this.cine.frozen(e)) e.update(dt);
    // Phase 6 perf: robots away from the player cast shadows only from their large meshes
    this.shadowLodT -= dt;
    if (this.shadowLodT <= 0) {
      this.shadowLodT = 0.25;
      const pp = this.player.pos, r2 = Game.SHADOW_FULL_DIST * Game.SHADOW_FULL_DIST;
      const near = (q: THREE.Vector3) => (q.x - pp.x) ** 2 + (q.z - pp.z) ** 2 < r2;
      for (const e of this.enemies) if (e.alive) e.rig.setShadowDetail(near(e.pos));
      for (const w of this.wrecks.list) w.rig.setShadowDetail(near(w.pos));
    }
    // robots shouldn't overlap
    const live = this.enemies.filter((e) => e.alive);
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        separateCircles(live[i].pos, live[i].radius, live[i].def.scale, live[j].pos, live[j].radius, live[j].def.scale);
      }
      if (this.player.alive) {
        // Player is "heavier" so enemies can't shove it through walls; while installing/removing
        // it is bolted down and cannot be pushed at all.
        const w = this.player.isLocked ? 1000 : 2;
        separateCircles(this.player.pos, this.player.radius, w, live[i].pos, live[i].radius, live[i].def.scale);
      }
    }
    this.enemies = this.enemies.filter((e) => e.alive);
    this.refreshRobots();
    this.projectiles.update(dt);
    this.wrecks.update(dt);
    this.plates.update(dt);
    if (playing && this.level.ecosystemUpkeep) this.ecosystem.update(dt);
    this.packs.update(dt);
    this.pruneNoises();
    this.pickups.update(dt);
    this.effects.update(dt);
    this.input.endStep();

    if (cleared) {
      this.progression.cleared = true;
      this.state = 'cleared';
      this.labels.clear();
      this.showOverlay('cleared');
    }

    if (playing && !this.player.alive) {
      this.deadT += dt;
      if (this.deadT > 1.3) {
        this.state = 'gameover';
        this.labels.clear();
        this.showOverlay('gameover');
      }
    }
  }

  /** Alive robots (player + NPCs). Cached per step; safe to iterate, don't mutate. */
  robots(): readonly Combatant[] {
    return this.robotCache;
  }

  private refreshRobots() {
    this.robotCache = [];
    if (this.player?.alive) this.robotCache.push(this.player);
    for (const e of this.enemies) if (e.alive) this.robotCache.push(e);
  }

  /** Called by an NPC when it dies (after it has left its wreck). `killer` null = power loss / unknown. */
  /**
   * Phase 4: something audible happened at `pos`. Nearby noises of the same kind within
   * BALANCE.noise.mergeDist / mergeTime are merged (keeps the list tiny during long fights).
   * Radius defaults per kind from BALANCE.noise.
   */
  emitNoise(pos: THREE.Vector3, kind: NoiseEvent['kind'], source: Combatant | null = null, radius = BALANCE.noise.radius[kind]) {
    const N = BALANCE.noise;
    const now = this.stats.time;
    for (let i = this.noises.length - 1; i >= 0; i--) {
      const n = this.noises[i];
      if (now - n.time > N.mergeTime) break;
      if (n.kind === kind && Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z) < N.mergeDist) {
        n.time = now;
        n.radius = Math.max(n.radius, radius);
        n.source = source ?? n.source;
        return;
      }
    }
    this.noises.push({ pos: new THREE.Vector3(pos.x, 0, pos.z), radius, kind, time: now, source });
  }

  /** Noises audible at `pos` (inside their radius) not older than `maxAge` seconds. */
  noisesHeardAt(pos: THREE.Vector3, maxAge: number = BALANCE.noise.memory): NoiseEvent[] {
    const now = this.stats.time;
    return this.noises.filter((n) => now - n.time <= maxAge && Math.hypot(n.pos.x - pos.x, n.pos.z - pos.z) <= n.radius);
  }

  private pruneNoises() {
    const now = this.stats.time;
    if (this.noises.length && now - this.noises[0].time > BALANCE.noise.memory) {
      this.noises = this.noises.filter((n) => now - n.time <= BALANCE.noise.memory);
    }
  }

  onRobotDeath(victim: Combatant, killer: Combatant | null) {
    this.emitNoise(victim.pos, 'death', killer);
    if (killer?.isPlayer) { this.stats.kills++; this.tutorial?.note('kill'); }
  }

  // Phase 7: whole-robot render culling. A robot rig has ~170 meshes; robots far outside the view
  // (and its shadow margin) are hidden as a whole so the renderer does not walk / test / shadow them.
  // Visual only: armour, hits and AI never read the root's visibility (armorDamage isShown stops at the root).
  private readonly cullFrustum = new THREE.Frustum();
  private readonly cullMat = new THREE.Matrix4();
  private readonly cullSphere = new THREE.Sphere();
  private cullRobots() {
    const cam = this.cine.active ? this.cine.cam : this.camera.camera;
    cam.updateMatrixWorld();
    this.cullMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.cullFrustum.setFromProjectionMatrix(this.cullMat);
    const P = this.cine.active ? this.cine.focus : this.player.pos;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const near = (e.pos.x - P.x) ** 2 + (e.pos.z - P.z) ** 2 < 18 * 18; // shadows reach in from just outside
      // (Phase 8: tall bosses / the balcony: the sphere grows with the robot)
      this.cullSphere.center.set(e.pos.x, Math.max(1.5, e.height * 0.5 + 2), e.pos.z);
      this.cullSphere.radius = Math.max(6, e.height + 3);
      e.rig.root.visible = !this.cine.hides(e) && (near || this.cullFrustum.intersectsSphere(this.cullSphere));
    }
    // Phase 10A: wrecks too (a wreck keeps its whole rig: ~200 nodes each). Their flying plates / markers live in the world.
    for (const w of this.wrecks.list) {
      if (w.disposed) continue;
      const near = (w.pos.x - P.x) ** 2 + (w.pos.z - P.z) ** 2 < 18 * 18;
      w.boundingSphere(this.cullSphere).radius += 1.5; // (+ shadow reach)
      w.rig.root.visible = near || this.cullFrustum.intersectsSphere(this.cullSphere);
    }
  }

  private updateAim() {
    this.raycaster.setFromCamera(this.input.mouseNdc, this.camera.camera);
    const hit = this.raycaster.ray.intersectPlane(this.aimPlane, new THREE.Vector3());
    if (hit) this.aimPoint.copy(hit);
  }

  private showOverlay(kind: 'title' | 'gameover' | 'cleared' | null) {
    document.getElementById('title')!.classList.toggle('hidden', kind !== 'title');
    document.getElementById('gameover')!.classList.toggle('hidden', kind !== 'gameover');
    document.getElementById('cleared')?.classList.toggle('hidden', kind !== 'cleared');
    if (kind === 'cleared') {
      const sec = Math.floor(this.stats.time);
      document.getElementById('clear-stats')!.textContent =
        t('clear.stats', { time: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, kills: this.stats.kills });
    }
    if (kind === 'gameover') {
      document.getElementById('checkpoint-btn')?.classList.toggle('hidden', !this.bosses.hasCheckpoint);
      document.getElementById('go-reason')!.textContent = this.player.deathReason;
      const sec = Math.floor(this.stats.time);
      document.getElementById('go-stats')!.textContent =
        t('go.stats', { time: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`, kills: this.stats.kills });
    }
  }

  private onResize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.resize(w / h);
    this.cine.resize(w / h);
  }
}
