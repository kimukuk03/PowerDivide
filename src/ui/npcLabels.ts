import * as THREE from 'three';
import type { NpcStateKey, NpcStatus } from '../game/combat';
import { enemyName, t } from '../i18n';

/**
 * Phase 3: small overhead status labels for NPC robots (state word, hp / battery bars, graft
 * progress, "targets the player" marker). DOM-pooled inside #npc-labels; each label only touches
 * the DOM when a displayed value changes.
 *
 * Phase 4 additions (no extra wiring: all driven from update()):
 * - archetype tag: pack hunters show "무리" in their pack colour (leader gets a ▲), scavengers "수집".
 * - 'near' mode also shows NPCs with `approaching` within APPROACH_RADIUS.
 * - approach warning: chevron markers on the screen edge pointing at off-screen approaching NPCs
 *   (one per pack, nearest member; one per solo NPC), plus a banner "약탈꾼 무리 접근 중"
 *   (once per pack per BANNER_COOLDOWN s). The warning works in every label mode, even 'off'.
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
/** 'near' mode + edge markers: approaching NPCs are shown up to this distance (m). */
const APPROACH_RADIUS = 35;
const NOTABLE_STATES = new Set<NpcStateKey>(['flee', 'salvage', 'graft', 'hunt', 'fight', 'stalk', 'regroup', 'warn', 'cower']);
/** Off-screen margin in px. */
const MARGIN = 40;
/** Edge markers: distance from the screen edge (px) and max count. */
const EDGE_INSET = 34;
const MAX_ARROWS = 8;
/** A projected point inside this many px of the edge counts as "off-screen" for the markers. */
const ONSCREEN_PAD = 24;
/** Banner: once per pack per this many seconds (ms). */
const BANNER_COOLDOWN = 20000;
const BANNER_SHOW = 3200;
/** HUD panels the edge markers slide around (ids), re-measured every PANEL_REFRESH ms. */
const PANEL_IDS = ['vitals', 'loadout', 'controls', 'fps', 'version-tag'];
const PANEL_REFRESH = 500;
const PANEL_PAD = 18;

/** Pack colours by packId (cycled). Also used by the overhead "무리" tag. */
const PACK_COLORS = ['#ff9a40', '#d47cff', '#4fe0c8', '#ffd84a', '#ff6f9a', '#8fb8ff'];
export const packColor = (packId: number | null): string =>
  packId === null ? '#ff8a6a' : PACK_COLORS[((packId % PACK_COLORS.length) + PACK_COLORS.length) % PACK_COLORS.length];

interface Label {
  root: HTMLDivElement;
  tag: HTMLSpanElement;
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
  tagSig: string;
  marked: boolean;
  hpW: number;
  batW: number;
  graftW: number; // -1 = hidden
}

interface Arrow {
  root: HTMLDivElement;
  dist: HTMLSpanElement;
  vis: boolean;
  sig: string;
}

export class NpcLabels {
  private container: HTMLElement;
  private pool: Label[] = [];
  private arrows: Arrow[] = [];
  private banner: HTMLDivElement;
  private bannerUntil = 0;
  private lastBanner = new Map<number, number>();
  private _mode: NpcLabelMode = 'near';
  private v = new THREE.Vector3();
  private picked: { s: NpcStatus; d: number }[] = [];
  private nearestOf = new Map<string, { s: NpcStatus; d: number }>();
  private panels: { l: number; t: number; r: number; b: number }[] = [];
  private panelsAt = -1e9;

  constructor(container?: HTMLElement) {
    let el = container ?? document.getElementById('npc-labels');
    if (!el) {
      el = document.createElement('div');
      el.id = 'npc-labels';
      (document.getElementById('hud') ?? document.body).prepend(el);
    }
    this.container = el;
    this.banner = document.createElement('div');
    this.banner.className = 'npc-banner';
    this.banner.style.display = 'none';
    // the banner sits above the panels (#npc-labels is behind them)
    (document.getElementById('hud') ?? document.body).appendChild(this.banner);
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

  /** Hides every label, edge marker and banner (e.g. on restart / game over). Keeps the pools. */
  clear() {
    this.hideFrom(0);
    this.hideArrowsFrom(0);
    this.banner.style.display = 'none';
    this.bannerUntil = 0;
    this.lastBanner.clear();
    this.panelsAt = -1e9;
  }

  update(statuses: NpcStatus[], camera: THREE.Camera, playerPos: THREE.Vector3, width: number, height: number) {
    this.updateApproach(statuses, camera, playerPos, width, height);

    if (this._mode === 'off') { this.hideFrom(0); return; }

    // 1) choose which NPCs get a label (nearest first, capped)
    const picked = this.picked;
    picked.length = 0;
    for (const s of statuses) {
      const d = Math.hypot(s.anchor.x - playerPos.x, s.anchor.z - playerPos.z);
      if (this._mode === 'near') {
        const notable = s.recentlyHurt || NOTABLE_STATES.has(s.state) || s.targetIsPlayer || s.graft01 !== null;
        if (!(d <= NEAR_RADIUS || (notable && d <= NOTABLE_RADIUS) || (s.approaching && d <= APPROACH_RADIUS))) continue;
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

  // ------------------------------------------------------------------ approach warning

  private updateApproach(statuses: NpcStatus[], camera: THREE.Camera, playerPos: THREE.Vector3, width: number, height: number) {
    // nearest approaching member per pack (key "p<id>") / per solo NPC (key "u<uid>")
    const groups = this.nearestOf;
    groups.clear();
    for (const s of statuses) {
      if (!s.approaching) continue;
      const d = Math.hypot(s.anchor.x - playerPos.x, s.anchor.z - playerPos.z);
      if (d > APPROACH_RADIUS) continue;
      const key = s.packId !== null ? `p${s.packId}` : `u${s.uid}`;
      const g = groups.get(key);
      if (!g || d < g.d) groups.set(key, { s, d });
    }

    // banner: once per pack per BANNER_COOLDOWN
    const now = performance.now();
    for (const { s } of groups.values()) {
      if (s.packId === null) continue;
      const last = this.lastBanner.get(s.packId);
      if (last !== undefined && now - last < BANNER_COOLDOWN) continue;
      this.lastBanner.set(s.packId, now);
      this.banner.textContent = `▲ ${t('npc.approach.pack', { name: enemyName(s.typeId) })}`;
      this.banner.style.setProperty('--pack', packColor(s.packId));
      this.banner.style.display = '';
      this.banner.classList.remove('show');
      void this.banner.offsetWidth; // restart the animation
      this.banner.classList.add('show');
      this.bannerUntil = now + BANNER_SHOW;
    }
    if (this.bannerUntil && now > this.bannerUntil) {
      this.banner.style.display = 'none';
      this.bannerUntil = 0;
    }

    // edge markers for the off-screen ones
    let used = 0;
    const cx = width / 2, cy = height / 2;
    for (const { s, d } of groups.values()) {
      if (used >= MAX_ARROWS) break;
      this.v.copy(s.anchor).project(camera);
      let px = (this.v.x + 1) * 0.5 * width;
      let py = (1 - this.v.y) * 0.5 * height;
      if (this.v.z > 1) { px = 2 * cx - px; py = 2 * cy - py; } // behind the camera: mirror
      const onScreen = this.v.z <= 1 && px > ONSCREEN_PAD && px < width - ONSCREEN_PAD && py > ONSCREEN_PAD && py < height - ONSCREEN_PAD;
      if (onScreen) continue;
      const dx = px - cx, dy = py - cy;
      if (Math.abs(dx) < 1e-3 && Math.abs(dy) < 1e-3) continue;
      const k = Math.min((cx - EDGE_INSET) / Math.max(1e-3, Math.abs(dx)), (cy - EDGE_INSET) / Math.max(1e-3, Math.abs(dy)));
      let ex = cx + dx * k, ey = cy + dy * k;
      [ex, ey] = this.avoidPanels(ex, ey, width, height, now);
      const x = Math.round(ex), y = Math.round(ey);
      const ang = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
      const a = this.arrow(used++);
      const color = packColor(s.packId);
      const sig = `${x},${y},${ang},${color},${Math.round(d)}`;
      if (!a.vis) { a.root.style.display = ''; a.vis = true; }
      if (sig !== a.sig) {
        a.sig = sig;
        a.root.style.transform = `translate(${x}px, ${y}px)`;
        a.root.style.setProperty('--pack', color);
        a.root.style.setProperty('--rot', `${ang}deg`);
        a.dist.textContent = t('npc.approach.dist', { n: Math.round(d) });
      }
    }
    this.hideArrowsFrom(used);
  }

  /** Moves an edge point out of any HUD panel (to the nearest side that stays on screen). */
  private avoidPanels(x: number, y: number, width: number, height: number, now: number): [number, number] {
    if (now - this.panelsAt > PANEL_REFRESH) {
      this.panelsAt = now;
      this.panels.length = 0;
      const base = this.container.getBoundingClientRect();
      for (const id of PANEL_IDS) {
        const el = document.getElementById(id);
        if (!el || el.offsetParent === null) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        this.panels.push({ l: r.left - base.left - PANEL_PAD, t: r.top - base.top - PANEL_PAD, r: r.right - base.left + PANEL_PAD, b: r.bottom - base.top + PANEL_PAD });
      }
    }
    const inside = (px: number, py: number) => this.panels.some((p) => px > p.l && px < p.r && py > p.t && py < p.b);
    const ok = (px: number, py: number) =>
      px >= EDGE_INSET * 0.5 && px <= width - EDGE_INSET * 0.5 && py >= EDGE_INSET * 0.5 && py <= height - EDGE_INSET * 0.5 && !inside(px, py);
    if (!inside(x, y)) return [x, y];
    let best: [number, number] = [x, y], bd = Infinity;
    for (const p of this.panels) {
      for (const o of [[p.l, y], [p.r, y], [x, p.t], [x, p.b]] as [number, number][]) {
        if (!ok(o[0], o[1])) continue;
        const dd = Math.abs(o[0] - x) + Math.abs(o[1] - y);
        if (dd < bd) { bd = dd; best = o; }
      }
    }
    x = best[0]; y = best[1];
    return [x, y];
  }

  private arrow(i: number): Arrow {
    let a = this.arrows[i];
    if (a) return a;
    const root = document.createElement('div');
    root.className = 'npc-edge';
    root.style.display = 'none';
    const chev = document.createElement('div');
    chev.className = 'npc-edge-chev';
    chev.innerHTML = '<i></i><i></i>';
    const dist = document.createElement('span');
    dist.className = 'npc-edge-dist';
    root.append(chev, dist);
    this.container.appendChild(root);
    a = { root, dist, vis: false, sig: '' };
    this.arrows.push(a);
    return a;
  }

  private hideArrowsFrom(i: number) {
    for (let k = i; k < this.arrows.length; k++) {
      const a = this.arrows[k];
      if (a.vis) { a.root.style.display = 'none'; a.vis = false; }
    }
  }

  // ------------------------------------------------------------------ overhead labels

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
    const tag = document.createElement('span');
    tag.className = 'npcl-tag';
    tag.style.display = 'none';
    const state = document.createElement('span');
    state.className = 'npcl-state';
    head.append(mark, tag, state);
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
      root, tag, state, mark, hp: hp.fill, bat: bat.fill, graftRow: graft.row, graft: graft.fill,
      vis: false, x: NaN, y: NaN, stateKey: '', stateCls: '', tagSig: '', marked: false, hpW: -1, batW: -1, graftW: -1,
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
    // archetype tag
    const tagSig = s.archetype === 'packHunter' ? `pack:${s.packId}:${s.packRole}:${s.approaching ? 1 : 0}`
      : s.archetype === 'scavenger' ? 'scav' : '';
    if (tagSig !== l.tagSig) {
      l.tagSig = tagSig;
      if (!tagSig) {
        l.tag.style.display = 'none';
      } else {
        l.tag.style.display = '';
        if (s.archetype === 'packHunter') {
          l.tag.className = `npcl-tag pack${s.packRole === 'leader' ? ' leader' : ''}${s.approaching ? ' approaching' : ''}`;
          l.tag.textContent = (s.packRole === 'leader' ? '▲' : '') + t('npc.tag.pack');
          l.tag.style.setProperty('--pack', packColor(s.packId));
          l.tag.title = s.packRole ? t(`npc.role.${s.packRole}`) : '';
        } else {
          l.tag.className = 'npcl-tag scav';
          l.tag.textContent = t('npc.tag.scavenger');
          l.tag.style.removeProperty('--pack');
          l.tag.title = '';
        }
      }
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
