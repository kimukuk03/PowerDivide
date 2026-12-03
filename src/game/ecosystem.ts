import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { LEVEL } from '../config/level';
import { t } from '../i18n';
import { Enemy } from './enemy';
import type { Game } from './game';
import type { Resource } from './pickups';

/**
 * Phase 3 test-map ecosystem upkeep. NOT the final respawn design:
 * - Reinforcements: when the NPC population falls below a fraction of the starting count,
 *   one light robot walks in from a far map edge every `reinforceInterval` s, capped per run.
 *   Each newcomer is its own faction (a loner), so it competes with everybody.
 * - Supply drops: a battery pack lands at a random supply point every `supplyInterval` s while
 *   fewer than `supplyMaxActive` supply packs are lying around. Player and NPCs race for them.
 */
export class Ecosystem {
  reinforced = 0;
  private initialCount = 0;
  private reinforceT = 0;
  private supplyT = 0;
  private supplies: Resource[] = [];
  private typeIdx = 0;

  constructor(private game: Game) {}

  reset(initialCount: number) {
    this.initialCount = initialCount;
    this.reinforced = 0;
    this.reinforceT = BALANCE.ecosystem.reinforceInterval;
    this.supplyT = BALANCE.ecosystem.supplyInterval;
    this.supplies = [];
    this.typeIdx = 0;
  }

  update(dt: number) {
    const E = BALANCE.ecosystem;
    const g = this.game;

    this.reinforceT -= dt;
    if (this.reinforceT <= 0) {
      this.reinforceT = E.reinforceInterval;
      const live = g.enemies.filter((e) => e.alive).length;
      if (live < this.initialCount * E.reinforceBelow && this.reinforced < E.maxReinforcements) this.reinforce();
    }

    this.supplyT -= dt;
    if (this.supplyT <= 0) {
      this.supplyT = E.supplyInterval;
      this.supplies = this.supplies.filter((r) => g.pickups.hasResource(r));
      if (this.supplies.length < E.supplyMaxActive) this.dropSupply();
    }
  }

  private reinforce() {
    const g = this.game;
    const R = LEVEL.reinforcements;
    // farthest entry point from the player (never pops in on screen)
    let best = R.points[0];
    let bestD = -1;
    for (const p of R.points) {
      const d = Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z);
      if (d > bestD) { bestD = d; best = p; }
    }
    const type = R.types[this.typeIdx++ % R.types.length];
    this.reinforced++;
    const e = new Enemy(g, type, best.x, best.z, { faction: `wild${this.reinforced}`, battery01: 0.6 });
    g.enemies.push(e);
    if (bestD < 40) g.hud.toast(t('toast.reinforce'));
  }

  private dropSupply() {
    const g = this.game;
    const pts = LEVEL.supplyPoints;
    const free = pts.filter((p) => !this.supplies.some((r) => Math.hypot(r.pos.x - p.x, r.pos.z - p.z) < 3));
    if (!free.length) return;
    const p = free[Math.floor(Math.random() * free.length)];
    const pos = new THREE.Vector3(p.x, 0, p.z);
    this.supplies.push(g.pickups.addResource('battery', BALANCE.ecosystem.supplyAmount, pos, false, true));
    g.effects.ringPulse(pos, 0x40e0ff, 3, 0.8);
    if (Math.hypot(p.x - g.player.pos.x, p.z - g.player.pos.z) < 35) g.hud.toast(t('toast.supply'), 'battery');
  }
}
