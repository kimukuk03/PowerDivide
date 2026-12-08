import * as THREE from 'three';
import { ENCOUNTERS, SOVEREIGN } from '../../config/bosses';
import { t } from '../../i18n';
import { Enemy } from '../enemy';
import type { Game } from '../game';
import type { PlayerSnapshot } from '../player';
import type { TerrainBox } from '../terrain';
import { PurgeBrain } from './purge';
import { SovereignBrain } from './sovereign';

type Rect = { x: number; z: number; w: number; d: number };
const inRect = (r: Rect, x: number, z: number) => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2;

/** A boss gate: one terrain box + a shutter mesh that slides up into its frame when opened. */
class Gate {
  readonly mesh: THREE.Group;
  box: TerrainBox | null;
  open = false;
  private lift = 0;
  private lamps: THREE.MeshStandardMaterial;

  constructor(private game: Game, private def: { x: number; z: number; w: number; d: number; h: number }, tone: 'ind' | 'sanct') {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: tone === 'ind' ? 0x4a4640 : 0xdfe3e8, roughness: tone === 'ind' ? 0.7 : 0.35, metalness: 0.6 });
    const band = new THREE.MeshStandardMaterial({ color: tone === 'ind' ? 0xd0a020 : 0xc8a050, roughness: 0.5, metalness: 0.5 });
    this.lamps = new THREE.MeshStandardMaterial({ color: 0x300800, emissive: 0xff3010, emissiveIntensity: 1.6 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(def.w, def.h, def.d * 0.7), steel);
    slab.position.y = def.h / 2;
    g.add(slab);
    // horizontal ribs + hazard / gold band so it reads as a shut gate, not a wall
    const n = Math.max(3, Math.round(def.h / 1.2));
    for (let i = 0; i < n; i++) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.96, 0.12, def.d), i === 1 ? band : steel);
      rib.position.y = (i + 0.5) * (def.h / n);
      g.add(rib);
    }
    for (const sx of [-1, 1]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, def.d * 1.1), this.lamps);
      lamp.position.set(sx * (def.w / 2 - 0.5), def.h - 0.4, 0);
      g.add(lamp);
    }
    g.position.set(def.x, 0, def.z);
    g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    slab.userData.occluder = true;
    game.world.add(g);
    this.mesh = g;
    this.box = game.terrain.add({ x: def.x, z: def.z, w: def.w, d: def.d, h: def.h, kind: 'solid', color: 0x4a4640 }, null);
  }

  setOpen(open: boolean, instant = false) {
    if (open === this.open) return;
    this.open = open;
    if (open && this.box) { this.game.terrain.remove(this.box); this.box = null; }
    if (!open && !this.box) {
      const d = this.def;
      this.box = this.game.terrain.add({ x: d.x, z: d.z, w: d.w, d: d.d, h: d.h, kind: 'solid', color: 0x4a4640 }, null);
    }
    this.lamps.emissive.setHex(open ? 0x30ff70 : 0xff3010);
    if (instant) this.lift = open ? 1 : 0;
    if (open && !instant) {
      const p = new THREE.Vector3(this.def.x, 0.3, this.def.z);
      this.game.effects.debris(p, 10, 0x6a6660, 5);
      this.game.effects.smoke(p, 6, 0.5, 0x8a8680, 1.2, 0.5);
      this.game.audio.play('install', 0.2, 1);
    }
  }

  update(dt: number) {
    const target = this.open ? 1 : 0;
    if (this.lift === target) return;
    this.lift += Math.sign(target - this.lift) * Math.min(Math.abs(target - this.lift), dt / 2.2);
    this.mesh.position.y = this.lift * (this.def.h - 0.25);
  }
}

interface Checkpoint {
  boss: 'purge' | 'sovereign';
  snap: PlayerSnapshot;
  time: number;
  plateId: number;
}

/**
 * Phase 8 boss encounters of the campaign (main agent): spawns the Purge Captain (+ escorts) and the
 * Sovereign, keeps the two boss gates (industrial -> upper city: until the Purge Captain dies;
 * royal-guard hall -> furnace hall: until the royal guards are down), takes a checkpoint at each
 * boss entry, restores it after a death (player state + a fresh boss + its surroundings, items that
 * appeared after the checkpoint removed: no duplication), and ends the campaign after the final boss.
 */
export class BossDirector {
  purge: Enemy | null = null;
  sovereign: Enemy | null = null;
  purgeDead = false;
  sovereignDead = false;
  private sovBanner = false;
  private escorts: Enemy[] = [];
  private gates: { purge: Gate; sanct: Gate } | null = null;
  private checkpoint: Checkpoint | null = null;
  private clearT = -1;
  private campaign = false;
  private endingDone = false;

  constructor(private game: Game) {}

  get hasCheckpoint() { return !!this.checkpoint; }
  /** Boss shown on the HUD bar (the one the player is fighting / facing). */
  /**
   * Phase 8: during the final boss intro the camera frames the balcony (focus between the player and
   * her, lifted toward her); null = normal follow. A cutscene (Phase 9) can reuse this hook.
   */
  cameraFocus(out: THREE.Vector3): THREE.Vector3 | null {
    const s = this.sovereign;
    if (!s?.alive || this.game.cine.active) return null;
    const b = s.brain as SovereignBrain;
    if (b.intro === 'wait' || b.intro === 'done') return null;
    const p = this.game.player.pos;
    // 45° camera: something h m up projects ~h m further north on screen -> aim at her chest
    const up = b.liftNow + b.standLift; // her body is ~height up there too: scale the offset with the lift
    const spawnLift = ENCOUNTERS.sovereign.spawn.lift;
    return out.set(p.x + (s.pos.x - p.x) * 0.9, 0, p.z + (s.pos.z - p.z) * 0.9 - up * (1 + (s.height * 1.3) / spawnLift));
  }

  get hudBoss(): Enemy | null {
    const p = this.game.player.pos;
    const P = ENCOUNTERS.purge, S = ENCOUNTERS.sovereign;
    if (this.purge?.alive && (this.purge.brain as PurgeBrain).active && Math.abs(p.z - P.arena.z) < 40) return this.purge;
    if (this.sovereign?.alive && (this.sovereign.brain as SovereignBrain).intro !== 'wait' && p.z < S.gate.z + 8) return this.sovereign;
    return null;
  }

  /** New run (after setupRun built the level and the level's NPCs). */
  reset() {
    this.campaign = this.game.level.id === 'campaign';
    this.purge = this.sovereign = null;
    this.purgeDead = this.sovereignDead = this.sovBanner = false;
    this.escorts = [];
    this.checkpoint = null;
    this.clearT = -1;
    this.endingDone = false;
    this.gates = null;
    if (!this.campaign) return;
    this.gates = {
      purge: new Gate(this.game, ENCOUNTERS.purge.gate, 'ind'),
      sanct: new Gate(this.game, ENCOUNTERS.sovereign.gate, 'sanct'),
    };
    this.spawnPurge();
    this.spawnSovereign();
  }

  private spawnPurge() {
    const g = this.game, P = ENCOUNTERS.purge;
    const e = g.spawnBoss('purge_captain', P.spawn.x, P.spawn.z, P.spawn.yaw);
    e.brain = new PurgeBrain(g, e);
    this.purge = e;
    this.escorts = P.escorts.map((s) => g.spawnDebugEnemy(s.type, s.x, s.z, {
      faction: 'purge', role: 'guard', activity: 'post', battery01: 0.75, armor: 0.7,
      spot: { x: s.x, z: s.z, yaw: s.yaw }, loadout: 'loadout' in s ? s.loadout : undefined,
    })!).filter(Boolean);
  }

  private spawnSovereign(retry = false) {
    const g = this.game, S = ENCOUNTERS.sovereign;
    const e = g.spawnBoss('sovereign', S.spawn.x, S.spawn.z, S.spawn.yaw);
    const b = new SovereignBrain(g, e);
    e.brain = b;
    if (retry) b.retryStart();
    this.sovereign = e;
  }

  /** Per fixed step. Returns true when the campaign was just cleared (final boss down + delay). */
  update(dt: number): boolean {
    if (!this.campaign || !this.gates) return false;
    const g = this.game, p = g.player;
    this.gates.purge.update(dt);
    this.gates.sanct.update(dt);

    // ---- mid boss
    const pb = this.purge?.brain as PurgeBrain | undefined;
    if (this.purge && !this.purge.alive && !this.purgeDead) {
      this.purgeDead = true;
      this.gates.purge.setOpen(true);
      g.hud.toast(t('boss.gateOpen'), 'good');
      if (this.checkpoint?.boss === 'purge') this.checkpoint = null;
    }
    if (pb && this.purge?.alive && p.alive && inRect(ENCOUNTERS.purge.arena, p.pos.x, p.pos.z)) {
      if (!pb.isActive) {
        pb.activate();
        // Phase 9: first arrival = short recognition cutscene (same captain, same hammer); banner after it
        const banner = () => g.hud.banner(t('boss.purge.name'), t('boss.purge.sub'));
        if (!g.cine.seen('midboss')) g.cine.play('midboss', banner);
        else banner();
      }
      if (!this.checkpoint) this.take('purge');
    }

    // ---- royal guards -> sanctum gate
    if (!this.gates.sanct.open) {
      const guards = g.enemies.some((e) => e.alive && e.def.id === 'royal_guard');
      if (!guards) {
        this.gates.sanct.setOpen(true);
        g.hud.toast(t('boss.sanctOpen'), 'good');
      }
    }

    // ---- final boss
    const sb = this.sovereign?.brain as SovereignBrain | undefined;
    if (sb && this.sovereign?.alive && p.alive && this.gates.sanct.open && inRect(ENCOUNTERS.sovereign.arena, p.pos.x, p.pos.z)) {
      if (sb.intro === 'wait') {
        sb.begin();
        // Phase 9: the entrance is shot by the cinematic camera (her brain keeps running the intro)
        if (!g.cine.seen('sovereign')) g.cine.play('sovereign');
      }
      if (!this.checkpoint) this.take('sovereign');
    }
    // her name comes up once she has turned to face the hall (the shed itself stays unobstructed)
    if (sb && this.sovereign?.alive && !this.sovBanner && !g.cine.active && (sb.intro === 'stance' || sb.intro === 'descend' || sb.intro === 'done')) {
      this.sovBanner = true;
      g.hud.banner(t('boss.sovereign.name'), t('boss.sovereign.sub'));
    }
    if (this.sovereign && !this.sovereign.alive && !this.sovereignDead) {
      this.sovereignDead = true;
      this.checkpoint = null;
      this.clearT = SOVEREIGN.clearDelay;
      this.endingDone = false;
      // campaign combat ends: the remaining hostiles stand down
      for (const e of g.enemies) if (e.alive && e !== this.sovereign) e.bossEngage(null);
    }
    // Phase 9: after a short beat the ending cutscene plays; the run is cleared when it ends (or is skipped)
    if (this.clearT > 0) {
      this.clearT -= dt;
      if (this.clearT <= 0) g.cine.play('ending', () => { this.endingDone = true; });
    }
    if (this.endingDone) { this.endingDone = false; return true; }
    return false;
  }

  private take(boss: 'purge' | 'sovereign') {
    const g = this.game;
    this.checkpoint = { boss, snap: g.player.snapshot(), time: g.stats.time, plateId: g.plates.lastId };
    g.hud.toast(t('boss.checkpoint'), 'info');
  }

  /**
   * Restore the boss checkpoint after a death: the player gets the snapshot back at the arena entry,
   * the boss (+ escorts) are rebuilt fresh, and everything that appeared after the checkpoint in
   * the arena (wrecks, plates, resources; dropped parts anywhere) is removed.
   */
  restore(): boolean {
    const cp = this.checkpoint;
    if (!cp || !this.campaign) return false;
    const g = this.game;
    const E = cp.boss === 'purge' ? ENCOUNTERS.purge : ENCOUNTERS.sovereign;
    const cx = E.arena.x, cz = E.arena.z, R = 45;
    g.projectiles.clear();
    // world items newer than the checkpoint
    g.pickups.removeSince(cp.time, cx, cz, R);
    g.plates.removeNewer(cp.plateId, cx, cz, R);
    for (const w of [...g.wrecks.list]) {
      if (w.bornAt > cp.time && Math.hypot(w.pos.x - cx, w.pos.z - cz) < R) g.wrecks.remove(w);
    }
    // a fresh boss (and escorts)
    if (cp.boss === 'purge') {
      for (const e of [this.purge, ...this.escorts]) if (e?.alive) g.removeEnemy(e);
      this.spawnPurge();
    } else {
      if (this.sovereign?.alive) g.removeEnemy(this.sovereign);
      this.spawnSovereign(true);
    }
    g.player.restoreSnapshot(cp.snap, E.checkpoint.x, E.checkpoint.z);
    // the same checkpoint stays for the next try
    g.camera.snapTo(g.player.pos);
    return true;
  }

  // ------------------------------------------------------------------ debug (DEV / F2 panel only)
  /** Debug: jump to a boss fight. */
  debugGoto(boss: 'purge' | 'sovereign') {
    if (!this.campaign || !this.gates) return;
    const g = this.game;
    if (boss === 'purge') {
      const c = ENCOUNTERS.purge.checkpoint;
      g.debugTeleport(c.x, c.z);
    } else {
      for (const e of g.enemies) if (e.alive && e.def.id === 'royal_guard') g.removeEnemy(e);
      this.gates.sanct.setOpen(true, true);
      const c = ENCOUNTERS.sovereign.checkpoint;
      g.debugTeleport(c.x, c.z);
    }
  }

  /** Debug: kill a boss at once (wreck + rewards like a real kill). */
  debugKill(boss: 'purge' | 'sovereign') {
    const e = boss === 'purge' ? this.purge : this.sovereign;
    if (!e?.alive) return;
    const sb = e.brain as SovereignBrain;
    if (boss === 'sovereign' && sb.intro !== 'done') sb.skipIntro();
    e.takeDamage(1e6, new THREE.Vector3(0, 0, 1), 0, this.game.player, { pierce: 1 });
  }

  debugArmor(boss: 'purge' | 'sovereign', frac: number) {
    const e = boss === 'purge' ? this.purge : this.sovereign;
    e?.rig.armor.setCoverage(frac);
  }
}
