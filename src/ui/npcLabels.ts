import * as THREE from 'three';
import type { NpcStateKey, NpcStatus } from '../game/combat';
import { t } from '../i18n';

/**
 * Phase 3: small overhead status labels for NPC robots (state word, hp / battery bars, graft
 * progress, "targets the player" marker). DOM-pooled inside #npc-labels; each label only touches
 * the DOM when a displayed value changes.
 *
 * Usage (game loop): labels.update(statuses, camera, player.pos, width, height) every frame;
 * labels.cycleMode() on key L; labels.clear() on restart.
 */
export type NpcLabelMode = 'near' | 'all' | 'off';

const MODES: NpcLabelMode[] = ['near', 'all', 'off'];
const MAX_LABELS = 24;
/** 'near' mode: always shown within this distance (m). */
const NEAR_RADIUS = 16;
/** 'near' mode: "interesting" states / recently hurt NPCs are shown up to this distance (m). */
const NOTABLE_RADIUS = 30;
const NOTABLE_STATES = new Set<NpcStateKey>(['flee', 'salvage', 'graft', 'hunt', 'fight']);
/** Off-screen margin in px. */
const MARGIN = 40;

interface Label {
  root: HTMLDivElement;
  state: HTMLSpanElement;
  mark: HTMLSpanElement;
  hp: HTMLDivElement;
  bat: HTMLDivElement;
  graftRow: HTMLDivElement;
  graft: HTMLDivElement;
  // last written values
  vis: boolean;
  x: number;
  y: number;
  stateKey: string;
  stateCls: string;
  marked: boolean;
  hpW: number;
  batW: number;
  graftW: number; // -1 = hidden
}

export class NpcLabels {
  private container: HTMLElement;
  private pool: Label[] = [];
  private _mode: NpcLabelMode = 'near';
  private v = new THREE.Vector3();
  private picked: { s: NpcStatus; d: number }[] = [];

  constructor(container?: HTMLElement) {
    let el = container ?? document.getElementById('npc-labels');
    if (!el) {
      el = document.createElement('div');
      el.id = 'npc-labels';
      (document.getElementById('hud') ?? document.body).prepend(el);
    }
    this.container = el;
  }

  get mode(): NpcLabelMode {
    return this._mode;
  }

  /** near -> all -> off -> near. Returns the new mode (toast with t('toast.labels', { mode: t(`labels.${mode}`) })). */
  cycleMode(): NpcLabelMode {
    this._mode = MODES[(MODES.indexOf(this._mode) + 1) % MODES.length];
    if (this._mode === 'off') this.hideFrom(0);
    return this._mode;
  }

  /** Hides every label (e.g. on restart / game over). Keeps the pool. */
  clear() {
    this.hideFrom(0);
  }

  update(statuses: NpcStatus[], camera: THREE.Camera, playerPos: THREE.Vector3, width: number, height: number) {
    if (this._mode === 'off') { this.hideFrom(0); return; }

    // 1) choose which NPCs get a label (nearest first, capped)
    const picked = this.picked;
    picked.length = 0;
    for (const s of statuses) {
      const d = Math.hypot(s.anchor.x - playerPos.x, s.anchor.z - playerPos.z);
      if (this._mode === 'near') {
        const notable = s.recentlyHurt || NOTABLE_STATES.has(s.state) || s.targetIsPlayer || s.graft01 !== null;
        if (!(d <= NEAR_RADIUS || (notable && d <= NOTABLE_RADIUS))) continue;
      }
      picked.push({ s, d });
    }
    picked.sort((a, b) => a.d - b.d);

    // 2) project + write
    let used = 0;
    for (const { s } of picked) {
      if (used >= MAX_LABELS) break;
      this.v.copy(s.anchor).project(camera);
      if (this.v.z > 1 || this.v.z < -1) continue; // behind the camera / beyond far plane
      const x = Math.round((this.v.x + 1) * 0.5 * width);
      const y = Math.round((1 - this.v.y) * 0.5 * height);
      if (x < -MARGIN || x > width + MARGIN || y < -MARGIN || y > height + MARGIN) continue;
      this.write(this.label(used++), s, x, y);
    }
    this.hideFrom(used);
  }

  private label(i: number): Label {
    let l = this.pool[i];
    if (l) return l;
    const root = document.createElement('div');
    root.className = 'npcl';
    root.style.display = 'none';
    const head = document.createElement('div');
    head.className = 'npcl-head';
    const mark = document.createElement('span');
    mark.className = 'npcl-mark';
    mark.textContent = t('npc.targetsPlayer');
    mark.style.display = 'none';
    const state = document.createElement('span');
    state.className = 'npcl-state';
    head.append(mark, state);
    const bar = (cls: string) => {
      const row = document.createElement('div');
      row.className = `npcl-bar ${cls}`;
      const fill = document.createElement('div');
      row.appendChild(fill);
      return { row, fill };
    };
    const hp = bar('hp'), bat = bar('bat'), graft = bar('graft');
    graft.row.style.display = 'none';
    root.append(head, hp.row, bat.row, graft.row);
    this.container.appendChild(root);
    l = {
      root, state, mark, hp: hp.fill, bat: bat.fill, graftRow: graft.row, graft: graft.fill,
      vis: false, x: NaN, y: NaN, stateKey: '', stateCls: '', marked: false, hpW: -1, batW: -1, graftW: -1,
    };
    this.pool.push(l);
    return l;
  }

  private write(l: Label, s: NpcStatus, x: number, y: number) {
    if (!l.vis) { l.root.style.display = ''; l.vis = true; }
    if (x !== l.x || y !== l.y) {
      l.x = x; l.y = y;
      l.root.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
    if (s.state !== l.stateKey) {
      l.stateKey = s.state;
      l.state.textContent = t(`npc.state.${s.state}`);
    }
    const cls = `npcl-state st-${s.state}${s.recentlyHurt ? ' hurt' : ''}`;
    if (cls !== l.stateCls) { l.stateCls = cls; l.state.className = cls; }
    if (s.targetIsPlayer !== l.marked) {
      l.marked = s.targetIsPlayer;
      l.mark.style.display = s.targetIsPlayer ? '' : 'none';
    }
    const hpW = Math.round(clamp01(s.hp01) * 100);
    if (hpW !== l.hpW) { l.hpW = hpW; l.hp.style.width = `${hpW}%`; }
    const batW = Math.round(clamp01(s.battery01) * 100);
    if (batW !== l.batW) { l.batW = batW; l.bat.style.width = `${batW}%`; }
    const gW = s.graft01 === null ? -1 : Math.round(clamp01(s.graft01) * 100);
    if (gW !== l.graftW) {
      if ((gW < 0) !== (l.graftW < 0)) l.graftRow.style.display = gW < 0 ? 'none' : '';
      l.graftW = gW;
      if (gW >= 0) l.graft.style.width = `${gW}%`;
    }
  }

  private hideFrom(i: number) {
    for (let k = i; k < this.pool.length; k++) {
      const l = this.pool[k];
      if (l.vis) { l.root.style.display = 'none'; l.vis = false; }
    }
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
