import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import type { LevelDef, RegionDef } from '../config/level';
import { t } from '../i18n';
import type { Enemy } from './enemy';
import type { Game } from './game';

/**
 * Phase 5: campaign progression. Tracks which region the player is in, the current objective and
 * its world marker, the power-plant recharge field, the final console (prototype clear), and which
 * NPCs are simulated (region activation: far regions are frozen until the player gets close, so
 * they are neither wiped out nor drained before the player arrives, and regions already left keep
 * their state instead of being reset).
 *
 * The test map has no regions: everything simulates, no objective.
 */
export class Progression {
  level!: LevelDef;
  /** Region the player stands in (-1 = between regions / test map). */
  regionIndex = -1;
  /** Furthest region reached so far. */
  maxRegion = -1;
  cleared = false;
  /** Player is inside a recharge field this step. */
  charging = false;
  /** Player can press E at the final console. */
  atGoal = false;
  private marker: THREE.Group | null = null;
  private markerT = 0;
  private enemyRegion = new WeakMap<Enemy, number>();

  constructor(private game: Game) {}

  get regions(): RegionDef[] { return this.level.regions ?? []; }
  get isCampaign() { return this.regions.length > 0; }

  reset(level: LevelDef) {
    this.level = level;
    this.regionIndex = -1;
    this.maxRegion = -1;
    this.cleared = false;
    this.charging = false;
    this.atGoal = false;
    this.enemyRegion = new WeakMap();
    this.marker = null;
    if (this.isCampaign) {
      this.marker = buildMarker();
      this.game.world.add(this.marker);
    }
  }

  regionAt(x: number, z: number): number {
    const rs = this.regions;
    for (let i = 0; i < rs.length; i++) {
      const r = rs[i].rect;
      if (Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2) return i;
    }
    return -1;
  }

  /** Where the objective marker points now (current region's exit, the goal in the last region). */
  target(): { x: number; z: number } | null {
    if (!this.isCampaign || this.cleared) return null;
    // Phase 8: no guide beam while a boss fight is on (it would stand in the middle of the arena)
    if (this.game.bosses.hudBoss || this.game.cine.active) return null;
    const i = Math.max(0, this.maxRegion);
    if (i >= this.regions.length - 1 && this.level.goal) return this.level.goal;
    return this.regions[i].exit;
  }

  objectiveText(): string {
    if (!this.isCampaign) return '';
    if (this.cleared) return t('objective.cleared');
    const id = this.regions[Math.max(0, this.maxRegion)].id;
    // Phase 8: boss objectives
    const b = this.game.bosses;
    if (id === 'c_ind' && !b.purgeDead) return t('objective.purge');
    if (id === 'c_plant') {
      if (b.sovereignDead) return t('objective.after');
      if (this.game.enemies.some((e) => e.alive && e.def.id === 'royal_guard')) return t('objective.royal');
      return t('objective.sovereign');
    }
    return t(`objective.${id}`);
  }

  regionName(): string {
    if (!this.isCampaign) return '';
    const i = this.regionIndex >= 0 ? this.regionIndex : this.maxRegion;
    return i >= 0 ? t(`zone.${this.regions[i].id}`) : '';
  }

  /**
   * NPC activation: simulate NPCs in the player's region and its neighbours, or within
   * BALANCE.regions.activeRadius of the player. Others keep their state, frozen.
   */
  shouldSimulate(e: Enemy): boolean {
    if (!this.isCampaign) return true;
    const p = this.game.player.pos;
    const dx = e.pos.x - p.x, dz = e.pos.z - p.z;
    const R = BALANCE.regions.activeRadius;
    if (dx * dx + dz * dz < R * R) return true;
    let ri = this.enemyRegion.get(e);
    if (ri === undefined) { ri = this.regionAt(e.home.x, e.home.z); this.enemyRegion.set(e, ri); }
    const pr = this.regionIndex >= 0 ? this.regionIndex : this.maxRegion;
    return ri >= 0 && pr >= 0 && Math.abs(ri - pr) <= BALANCE.regions.neighbourRange;
  }

  /** Per fixed step. Returns true when the prototype was just cleared. */
  update(dt: number): boolean {
    if (!this.isCampaign) return false;
    const g = this.game;
    const p = g.player;
    const i = this.regionAt(p.pos.x, p.pos.z);
    if (i !== this.regionIndex) {
      this.regionIndex = i;
      if (i > this.maxRegion) {
        this.maxRegion = i;
        g.hud.banner(t(`zone.${this.regions[i].id}`), this.objectiveText());
      }
    }
    // power plant recharge field
    const reg = i >= 0 ? this.regions[i] : null;
    this.charging = !!reg?.charge && p.alive && p.battery < BALANCE.battery.max;
    if (this.charging && reg?.charge) {
      p.battery = Math.min(BALANCE.battery.max, p.battery + reg.charge * dt);
      this.markerT += dt;
      if (this.markerT > 0.12) {
        this.markerT = 0;
        g.effects.glint(p.pos.clone().setY(1.2 + Math.random() * 0.8), 0x40e0ff, 0.2, 0.25);
      }
    }
    // Phase 8: the old control console no longer ends the game; the final boss does (game/boss/director.ts)
    this.atGoal = false;
    return false;
  }

  /** Per render frame: animate the objective marker. */
  updateVisual(dt: number) {
    if (!this.marker) return;
    const tg = this.target();
    this.marker.visible = !!tg;
    if (!tg) return;
    this.marker.position.set(tg.x, 0, tg.z);
    this.marker.rotation.y += dt * 1.2;
    const s = 1 + Math.sin(performance.now() * 0.004) * 0.08;
    this.marker.children[1]?.scale.set(s, 1, s);
  }
}

/** Tall cyan light pillar + ground ring: visible from far away through the fog. */
function buildMarker(): THREE.Group {
  const g = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.0, 40), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 30, 16, 1, true), beamMat);
  beam.position.y = 15;
  g.add(ring, beam);
  return g;
}
