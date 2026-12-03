import { BALANCE } from '../config/balance';
import { PARTS, SLOT_LABEL, type SlotId } from '../config/parts';
import { effectiveWeapon, loadoutUpkeep, type Loadout, type Menu, type Player } from '../game/player';
// NOTE: Phase 2 HUD additions (legs row, laser/shield state) are integrated by the main agent.
import { formatTime } from '../core/utils';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type ToastKind = 'info' | 'good' | 'warn' | 'battery' | 'steel';

/** DOM HUD. All in-game text is English (for international judges). */
export class Hud {
  private cache = new Map<string, string>();
  private lastMenu: Menu | null = null;
  private toasts = $('toasts');
  private vignette = $('vignette');

  private set(id: string, text: string, html = false) {
    if (this.cache.get(id) === text) return;
    this.cache.set(id, text);
    const el = $(id);
    if (html) el.innerHTML = text;
    else el.textContent = text;
  }

  private show(id: string, visible: boolean) {
    const key = `vis:${id}`;
    const v = visible ? '1' : '0';
    if (this.cache.get(key) === v) return;
    this.cache.set(key, v);
    $(id).classList.toggle('hidden', !visible);
  }

  reset() {
    this.cache.clear();
    this.lastMenu = null;
    this.toasts.innerHTML = '';
  }

  toast(msg: string, kind: ToastKind = 'info') {
    // merge repeated resource toasts
    const last = this.toasts.lastElementChild as HTMLElement | null;
    if (last && last.dataset.msg === msg && Number(last.dataset.t) > performance.now() - 600) {
      const n = Number(last.dataset.n) + 1;
      last.dataset.n = String(n);
      last.textContent = `${msg} x${n}`;
      return;
    }
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = msg;
    el.dataset.msg = msg;
    el.dataset.n = '1';
    el.dataset.t = String(performance.now());
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 6) this.toasts.firstElementChild!.remove();
    setTimeout(() => el.classList.add('fade'), 1800);
    setTimeout(() => el.remove(), 2400);
  }

  hurt() {
    this.vignette.classList.remove('hit');
    void this.vignette.offsetWidth; // restart animation
    this.vignette.classList.add('hit');
  }

  update(p: Player, nearPartName: { name: string; detail: string } | null) {
    const B = BALANCE.battery;
    const batFrac = Math.max(0, p.battery / B.max);
    $('bat-fill').style.width = `${batFrac * 100}%`;
    this.set('bat-text', `${Math.max(0, p.battery).toFixed(0)} / ${B.max}`);
    const up = p.upkeep;
    this.set('upkeep', `${up.toFixed(2)}/s`);
    this.set('drain', `${p.drainRate.toFixed(2)}/s`);
    this.set('runtime', formatTime(p.battery / up));
    const low = batFrac < B.lowWarning && p.alive;
    this.show('low-power', low);
    $('bat-fill').classList.toggle('low', low);

    const D = BALANCE.durability;
    $('dur-fill').style.width = `${Math.max(0, p.durability / D.max) * 100}%`;
    this.set('dur-text', `${Math.max(0, p.durability).toFixed(0)} / ${D.max}`);
    this.set('steel', `${p.steel}`);
    this.set('repair-hint', p.steel >= BALANCE.steel.repairCost && p.durability < D.max ? `[R] Repair (-${BALANCE.steel.repairCost})` : '');

    // loadout
    for (const slot of ['armL', 'armR'] as const) {
      const w = effectiveWeapon(p.loadout, slot);
      const id = p.loadout[slot] ?? 'stub';
      const busy = p.action?.slot === slot;
      this.set(`${slot}-name`, PARTS[id].name + (busy ? (p.action!.kind === 'install' ? '  [INSTALLING]' : '  [REMOVING]') : ''));
      this.set(`${slot}-stats`, `${w.kind !== 'melee' ? 'RANGED' : 'MELEE'} · DMG ${w.damage.toFixed(0)} · ${(1 / w.cooldown).toFixed(1)}/s · ${w.range}m · ${w.energy}E/hit · upkeep ${PARTS[id].upkeep.toFixed(2)}/s`);
      const a = p.arms[slot];
      const ready = busy ? 0 : 1 - Math.max(0, a.cooldown) / w.cooldown;
      $(`${slot}-cd`).style.width = `${Math.min(1, ready) * 100}%`;
      $(`${slot}-row`).classList.toggle('busy', busy);
    }
    const ex = p.loadout.extra;
    this.set('extra-name', ex ? PARTS[ex].name + (p.action?.slot === 'extra' ? '  [WORKING]' : '') : '(empty)');
    this.set('extra-stats', ex ? `${describeMods(ex)} · upkeep ${PARTS[ex].upkeep.toFixed(2)}/s` : 'Install an extra part from the ground');
    $('extra-row').classList.toggle('busy', p.action?.slot === 'extra');

    // install / remove progress
    if (p.action) {
      const a = p.action;
      const name = a.kind === 'install' ? a.pickup.def.name : PARTS[p.loadout[a.slot]!].name;
      this.set('progress-label', `${a.kind === 'install' ? 'INSTALLING' : 'REMOVING'} ${name} — ${SLOT_LABEL[a.slot]}  ·  immobile  ·  [ESC] cancel`);
      $('progress-fill').style.width = `${Math.min(1, a.t / a.total) * 100}%`;
      $('progress-fill').classList.toggle('remove', a.kind === 'remove');
    }
    this.show('progress', !!p.action);

    // menu
    if (p.menu !== this.lastMenu) {
      this.lastMenu = p.menu;
      if (p.menu) $('menu').innerHTML = renderMenu(p, p.menu);
    }
    this.show('menu', !!p.menu);

    // interaction prompt
    const prompt = !p.menu && !p.action && nearPartName && p.alive;
    if (prompt) this.set('prompt', `<b>[E]</b> ${nearPartName.name} <span class="dim">${nearPartName.detail}</span>`, true);
    this.show('prompt', !!prompt);
  }
}

function describeMods(id: string) {
  const m = PARTS[id].modifiers;
  if (!m) return '';
  const parts: string[] = [];
  if (m.damageMul) parts.push(`+${Math.round((m.damageMul - 1) * 100)}% DMG`);
  if (m.rateMul) parts.push(`+${Math.round((m.rateMul - 1) * 100)}% attack speed`);
  return parts.join(', ');
}

function fmtDelta(n: number) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}

function armLine(lo: Loadout, slot: 'armL' | 'armR') {
  const w = effectiveWeapon(lo, slot);
  return `${w.partName}: ${w.kind !== 'melee' ? 'ranged' : 'melee'} DMG ${w.damage.toFixed(0)}, ${(1 / w.cooldown).toFixed(1)}/s (DPS ${(w.damage / w.cooldown).toFixed(0)}), ${w.range}m, ${w.energy}E/hit`;
}

function upkeepLine(p: Player, before: Loadout, after: Loadout) {
  const u0 = loadoutUpkeep(before), u1 = loadoutUpkeep(after);
  const cls = u1 > u0 ? 'worse' : 'better';
  return `<div class="cmp">Upkeep ${u0.toFixed(2)} → <span class="${cls}">${u1.toFixed(2)}/s (${fmtDelta(u1 - u0)})</span>` +
    ` · Est. runtime ${formatTime(p.battery / u0)} → <span class="${cls}">${formatTime(p.battery / u1)}</span></div>`;
}

export function previewText(partId: string): string {
  const def = PARTS[partId];
  const w = def.weapon;
  if (w) return `${w.kind !== 'melee' ? 'Ranged' : 'Melee'} · DMG ${w.damage} · ${(1 / w.cooldown).toFixed(1)}/s · upkeep +${def.upkeep.toFixed(2)}/s`;
  return `${describeMods(partId)} · upkeep +${def.upkeep.toFixed(2)}/s`;
}

function renderMenu(p: Player, menu: Menu): string {
  const rows: string[] = [];
  if (menu.kind === 'install') {
    const newId = menu.pickup.partId;
    const def = PARTS[newId];
    rows.push(`<div class="menu-title">INSTALL <b>${def.name}</b> — choose slot</div>`);
    rows.push(`<div class="menu-desc">${def.description} · install time ${def.installTime}s (you can't move; that slot can't attack)</div>`);
    menu.options.forEach((slot, i) => {
      const after: Loadout = { ...p.loadout, [slot]: newId };
      const cur = p.loadout[slot];
      const curName = cur ? PARTS[cur].name : slot === 'extra' ? '(empty)' : PARTS.stub.name;
      let body = '';
      if (slot === 'legs') {
        body = '';
      } else if (slot === 'extra') {
        body = (['armL', 'armR'] as const).map((s) =>
          `<div class="cmp">${SLOT_LABEL[s]}: DPS ${dps(p.loadout, s)} → <span class="better">${dps(after, s)}</span></div>`).join('');
      } else {
        const s = slot as 'armL' | 'armR';
        body = `<div class="cmp dim">now: ${armLine(p.loadout, s)}</div><div class="cmp">new: ${armLine(after, s)}</div>`;
      }
      const drop = cur && PARTS[cur].droppable ? ` <span class="dim">(${curName} will drop to the ground)</span>` : '';
      rows.push(`<div class="opt"><b>[${i + 1}] ${SLOT_LABEL[slot]}</b>: ${curName} → ${def.name}${drop}${body}${upkeepLine(p, p.loadout, after)}</div>`);
    });
  } else {
    rows.push(`<div class="menu-title">REMOVE PART — choose slot</div>`);
    rows.push(`<div class="menu-desc">The part drops to the ground and can be re-installed later.</div>`);
    menu.options.forEach((slot: SlotId, i) => {
      const cur = p.loadout[slot]!;
      const after: Loadout = { ...p.loadout, [slot]: null };
      const result = slot === 'extra' ? '(empty)' : PARTS.stub.name;
      rows.push(`<div class="opt"><b>[${i + 1}] ${SLOT_LABEL[slot]}</b>: ${PARTS[cur].name} → ${result} <span class="dim">(${PARTS[cur].removeTime}s)</span>${upkeepLine(p, p.loadout, after)}</div>`);
    });
  }
  rows.push(`<div class="menu-foot">[1-${menu.options.length}] select · [ESC] close</div>`);
  return rows.join('');
}

function dps(lo: Loadout, slot: 'armL' | 'armR') {
  const w = effectiveWeapon(lo, slot);
  return (w.damage / w.cooldown).toFixed(0);
}
