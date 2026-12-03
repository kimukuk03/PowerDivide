import { BALANCE } from '../config/balance';
import { PARTS, type SlotId } from '../config/parts';
import { effectiveWeapon, loadoutUpkeep, type InteractTarget, type Loadout, type Menu, type Player, type RemoveOption } from '../game/player';
import type { Wreck } from '../game/wreck';
import { formatTime } from '../core/utils';
import { abilityReady01 } from '../game/locomotion';
import { abilityName, applyStaticText, enemyName, partDesc, partName, slotLabel, t } from '../i18n';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

type ToastKind = 'info' | 'good' | 'warn' | 'battery' | 'steel';

/** DOM HUD. Every visible string comes from the i18n table (src/i18n, Korean by default). */
export class Hud {
  private cache = new Map<string, string>();
  private lastMenu: Menu | null = null;
  private lastMenuSig = '';
  private toasts = $('toasts');
  private vignette = $('vignette');

  constructor() {
    applyStaticText();
  }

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
    this.lastMenuSig = '';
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

  update(p: Player, target: InteractTarget | null) {
    const B = BALANCE.battery;
    const batFrac = Math.max(0, p.battery / B.max);
    $('bat-fill').style.width = `${batFrac * 100}%`;
    this.set('bat-text', `${Math.max(0, p.battery).toFixed(0)} / ${B.max}`);
    const up = p.upkeep;
    this.set('upkeep', t('hud.perSec', { n: up.toFixed(2) }));
    this.set('drain', t('hud.perSec', { n: p.drainRate.toFixed(2) }));
    this.set('runtime', formatTime(p.battery / up));
    const low = batFrac < B.lowWarning && p.alive;
    this.show('low-power', low);
    $('bat-fill').classList.toggle('low', low);

    const D = BALANCE.durability;
    $('dur-fill').style.width = `${Math.max(0, p.durability / D.max) * 100}%`;
    this.set('dur-text', `${Math.max(0, p.durability).toFixed(0)} / ${D.max}`);
    this.set('steel', `${p.steel}`);
    this.set('repair-hint', p.steel >= BALANCE.steel.repairCost && p.durability < D.max ? t('hud.repairHint', { n: BALANCE.steel.repairCost }) : '');

    // the slot being worked on (install / remove). Detaching from a wreck keeps every slot free.
    const busySlot: SlotId | null = p.action && p.action.kind !== 'detach' ? p.action.slot : null;
    const busyTag = p.action?.kind === 'grab' ? t('tag.working') : t('tag.installing');

    // loadout: arms (live weapon state), extra, legs
    for (const slot of ['armL', 'armR'] as const) {
      const w = effectiveWeapon(p.loadout, slot);
      const id = p.loadout[slot] ?? 'stub';
      const busy = busySlot === slot;
      const a = p.arms[slot];
      let live = '';
      let bar: number;
      if (w.kind === 'laser') {
        const mul = typeof a.state.mul === 'number' ? (a.state.mul as number) : 1;
        live = a.active ? `  [x${mul.toFixed(1)}]` : '';
        bar = busy ? 0 : (mul - 1) / Math.max(0.01, (w.laser?.maxMul ?? 2) - 1);
        $(`${slot}-cd`).className = 'laser';
      } else if (w.kind === 'shield') {
        live = a.active ? `  ${t('tag.raised')}` : '';
        bar = busy ? 0 : a.active ? 1 : 0;
        $(`${slot}-cd`).className = 'shield';
      } else {
        bar = busy ? 0 : 1 - Math.max(0, a.cooldown) / Math.max(0.01, w.cooldown);
        $(`${slot}-cd`).className = '';
      }
      this.set(`${slot}-name`, partName(id) + (busy ? `  ${busyTag}` : live));
      this.set(`${slot}-stats`, `${weaponSummary(p.loadout, slot)} · ${upkeepShort(id)}`);
      $(`${slot}-cd`).style.width = `${clamp01(bar) * 100}%`;
      $(`${slot}-row`).classList.toggle('busy', busy);
    }
    const ex = p.loadout.extra;
    this.set('extra-name', ex ? partName(ex) + (busySlot === 'extra' ? `  ${t('tag.working')}` : '') : t('hud.extraEmpty'));
    this.set('extra-stats', ex ? `${describeMods(ex)} · ${upkeepShort(ex)}` : t('hud.extraHint'));
    $('extra-row').classList.toggle('busy', busySlot === 'extra');

    const legsId = p.loadout.legs ?? 'legs_biped';
    const legs = PARTS[legsId].legs!;
    const legsTag = busySlot === 'legs' ? `  ${busyTag}`
      : p.lastLoco?.abilityActive ? `  ${t('tag.ability', { name: abilityName(legs.ability.kind) })}` : '';
    this.set('legs-name', partName(legsId) + legsTag);
    this.set('legs-stats', `${legsSummary(legsId)} · ${upkeepShort(legsId)}`);
    $('legs-cd').style.width = `${clamp01(abilityReady01(legs, p.loco)) * 100}%`;
    $('legs-row').classList.toggle('busy', busySlot === 'legs');

    // install / remove / detach progress
    if (p.action) {
      const a = p.action;
      let label: string;
      if (a.kind === 'install') label = t('progress.install', { part: partName(a.partId), slot: slotLabel(a.slot) });
      else if (a.kind === 'detach') label = t('progress.detach', { part: partName(a.partId) });
      else label = t('progress.grab', { part: partName(a.partId), slot: slotLabel(a.slot) });
      this.set('progress-label', label);
      $('progress-fill').style.width = `${Math.min(1, a.t / a.total) * 100}%`;
      $('progress-fill').classList.toggle('remove', a.kind !== 'install');
    }
    this.show('progress', !!p.action);

    // menu (re-rendered when the menu changes or a wreck part's state changes)
    const sig = p.menu ? menuSignature(p.menu) : '';
    if (p.menu !== this.lastMenu || sig !== this.lastMenuSig) {
      this.lastMenu = p.menu;
      this.lastMenuSig = sig;
      if (p.menu) $('menu').innerHTML = renderMenu(p, p.menu);
    }
    this.show('menu', !!p.menu);

    // interaction prompt
    const prompt = !p.menu && !p.action && target && p.alive ? promptHtml(target) : '';
    if (prompt) this.set('prompt', prompt, true);
    this.show('prompt', !!prompt);
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const defaultFor = (slot: SlotId) => (slot === 'legs' ? 'legs_biped' : 'stub');
const upkeepShort = (id: string) => t('hud.upkeepShort', { n: PARTS[id].upkeep.toFixed(2) });

function promptHtml(target: InteractTarget): string {
  if (target.kind === 'part') {
    const id = target.pickup.partId;
    return `<b>[E]</b> ${esc(t('prompt.part', { part: partName(id) }))} <span class="dim">${esc(previewText(id))}</span>`;
  }
  const w = target.wreck;
  return `<b>[E]</b> ${esc(t('prompt.wreck', { name: enemyName(w.typeId) }))} <span class="dim">${esc(lootSummary(w))}</span>`;
}

/** "배터리 22 · 고철 3 · 파츠 2" (zeros omitted). */
function lootSummary(w: Wreck): string {
  const out: string[] = [];
  const bat = Math.floor(w.battery);
  if (bat > 0) out.push(t('loot.battery', { n: bat }));
  if (w.scrap > 0) out.push(t('loot.scrap', { n: w.scrap }));
  const parts = w.intactSlots().length;
  if (parts > 0) out.push(t('loot.parts', { n: parts }));
  return out.join(' · ');
}

function weaponLine(w: ReturnType<typeof effectiveWeapon>): string {
  const kind = t(`wkind.${w.kind}`);
  const rate = w.cooldown > 0 ? (1 / w.cooldown).toFixed(1) : '-';
  switch (w.kind) {
    case 'laser': {
      const max = w.damage * (w.laser?.maxMul ?? 1);
      return t('wsum.laser', { kind, min: w.damage.toFixed(0), max: max.toFixed(0), ramp: w.laser?.rampTime ?? 0, range: w.range, e: w.energyPerSec ?? 0 });
    }
    case 'shield':
      return t('wsum.shield', { kind, red: Math.round((w.shield?.reduction ?? 0) * 100), arc: w.shield?.arcDeg ?? 0, move: w.shield?.moveMul ?? 1, e: w.energyPerSec ?? 0 });
    case 'blaster':
      return t('wsum.blaster', { kind, dmg: w.damage.toFixed(0), radius: w.blast?.radius ?? 0, rate, range: w.range, e: w.energy });
    case 'projectile':
      return t('wsum.projectile', { kind, dmg: w.damage.toFixed(0), rate, range: w.range, e: w.energy });
    default:
      return t('wsum.melee', { kind, dmg: w.damage.toFixed(0), rate, range: w.range, e: w.energy });
  }
}

/** One-line weapon description for HUD / menus (with extra-slot modifiers applied). */
function weaponSummary(lo: Loadout, slot: 'armL' | 'armR') {
  return weaponLine(effectiveWeapon(lo, slot));
}

/** One-line chassis description. */
function legsSummary(id: string) {
  const l = PARTS[id].legs!;
  const traits: string[] = [t('legs.speed', { n: l.maxSpeed })];
  if (l.turnPenalty >= 0.2) traits.push(t('legs.turnPenalty'));
  if (l.accel < 12) traits.push(t('legs.slowAccel'));
  if (l.roughMul < 0.7) traits.push(t('legs.rough'));
  if (l.passes.includes('low')) traits.push(t('legs.low'));
  if (l.crushes) traits.push(t('legs.crush'));
  if (l.ability.kind === 'boost') traits.push(t('legs.hop'));
  traits.push(t('legs.ability', { name: abilityName(l.ability.kind), cd: l.ability.cooldown, e: l.ability.energy }));
  return traits.join(' · ');
}

function describeMods(id: string) {
  const m = PARTS[id].modifiers;
  if (!m) return '';
  const parts: string[] = [];
  if (m.damageMul) parts.push(t('mod.damage', { n: Math.round((m.damageMul - 1) * 100) }));
  if (m.rateMul) parts.push(t('mod.rate', { n: Math.round((m.rateMul - 1) * 100) }));
  return parts.join(', ');
}

/** Stats of a part on its own (no extra-slot modifiers) — for wreck listings. */
function partSummary(id: string): string {
  const def = PARTS[id];
  if (def.legs) return legsSummary(id);
  if (def.weapon) return weaponLine(effectiveWeapon({ armL: id, armR: null, extra: null, legs: null }, 'armL'));
  return describeMods(id);
}

function fmtDelta(n: number) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}

function armLine(lo: Loadout, slot: 'armL' | 'armR') {
  return `${esc(partName(effectiveWeapon(lo, slot).partId))}: ${esc(weaponSummary(lo, slot))}`;
}

function upkeepLine(p: Player, before: Loadout, after: Loadout) {
  const u0 = loadoutUpkeep(before), u1 = loadoutUpkeep(after);
  const cls = u1 > u0 ? 'worse' : 'better';
  const upk = t('menu.upkeepCmp', { a: u0.toFixed(2), b: `\u0001${u1.toFixed(2)}`, d: fmtDelta(u1 - u0) });
  const run = t('menu.runtimeCmp', { a: formatTime(p.battery / u0), b: `\u0001${formatTime(p.battery / u1)}` });
  // highlight the "after" value: everything from the marker to the end of the phrase
  const hl = (s: string) => esc(s).replace(/\u0001(.*)$/, `<span class="${cls}">$1</span>`);
  return `<div class="cmp">${hl(upk)} · ${hl(run)}</div>`;
}

export function previewText(partId: string): string {
  const def = PARTS[partId];
  const up = def.upkeep.toFixed(2);
  if (def.legs) return t('preview.legs', { speed: def.legs.maxSpeed, ability: abilityName(def.legs.ability.kind), up });
  if (def.weapon) return t('preview.arm', { kind: t(`wkind.${def.weapon.kind}`), up });
  return t('preview.extra', { mods: describeMods(partId), up });
}

/** Changes whenever the rendered menu content would (wreck part reservations / removals). */
function menuSignature(menu: Menu): string {
  const w = menu.kind === 'wreck' ? menu.wreck : menu.kind === 'install' && menu.source.kind === 'wreck' ? menu.source.wreck : null;
  if (!w) return menu.kind;
  return (Object.keys(w.parts) as SlotId[]).map((s) => {
    const wp = w.parts[s]!;
    return `${s}:${wp.partId}:${wp.intact ? 1 : 0}:${wp.reservedBy && !wp.reservedBy.isPlayer && wp.reservedBy.alive ? 1 : 0}`;
  }).join('|');
}

function renderMenu(p: Player, menu: Menu): string {
  if (menu.kind === 'wreck') return renderWreckMenu(menu.wreck, menu.options);
  const rows: string[] = [];
  let count = menu.options.length;
  if (menu.kind === 'install') {
    const newId = menu.partId;
    const def = PARTS[newId];
    const newName = esc(partName(newId));
    rows.push(`<div class="menu-title">${t('menu.install.title', { part: newName })}</div>`);
    const from = menu.source.kind === 'wreck' ? `${t('menu.install.fromWreck', { name: enemyName(menu.source.wreck.typeId) })} · ` : '';
    const note = def.slotType === 'legs' ? t('menu.install.legsNote') : t('menu.install.armNote');
    rows.push(`<div class="menu-desc">${esc(from + t('menu.install.desc', { desc: partDesc(newId), time: def.installTime }))} (${esc(note)})</div>`);
    menu.options.forEach((slot, i) => {
      const after: Loadout = { ...p.loadout, [slot]: newId };
      const cur = p.loadout[slot];
      const curName = esc(cur ? partName(cur) : slot === 'extra' ? t('menu.empty') : partName(defaultFor(slot)));
      let body = '';
      if (slot === 'legs') {
        const curLegs = cur ?? 'legs_biped';
        body = `<div class="cmp dim">${t('menu.now')}: ${esc(partName(curLegs))}: ${esc(legsSummary(curLegs))}</div>` +
          `<div class="cmp">${t('menu.new')}: ${newName}: ${esc(legsSummary(newId))}</div>`;
      } else if (slot === 'extra') {
        body = (['armL', 'armR'] as const).map((s) =>
          `<div class="cmp">${esc(slotLabel(s))}: ${t('menu.dps')} ${dps(p.loadout, s)} → <span class="better">${dps(after, s)}</span></div>`).join('');
      } else {
        const s = slot as 'armL' | 'armR';
        body = `<div class="cmp dim">${t('menu.now')}: ${armLine(p.loadout, s)}</div><div class="cmp">${t('menu.new')}: ${armLine(after, s)}</div>`;
      }
      const drop = cur && PARTS[cur].droppable ? ` <span class="dim">${esc(t('menu.dropNote', { part: partName(cur) }))}</span>` : '';
      rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${curName} → ${newName}${drop}${body}${upkeepLine(p, p.loadout, after)}</div>`);
    });
    if (menu.allowDetach) {
      count++;
      rows.push(`<div class="opt"><b>[${count}] ${esc(t('menu.detach'))}</b> <span class="dim">${esc(t('menu.detachNote', { time: Math.max(0.6, def.removeTime) }))}</span></div>`);
    }
  } else if (menu.kind === 'grab') {
    rows.push(`<div class="menu-title">${t('menu.grab.title', { part: esc(partName(menu.partId)) })}</div>`);
    rows.push(`<div class="menu-desc">${esc(partDesc(menu.partId))}</div>`);
    menu.options.forEach((slot, i) => {
      const cur = p.held[slot] ? partName(p.held[slot]!) : partName(p.loadout[slot] ?? 'stub');
      rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(t('menu.grab.opt', { arm: cur }))}</div>`);
    });
  } else {
    rows.push(`<div class="menu-title">${t('menu.remove.title')}</div>`);
    rows.push(`<div class="menu-desc">${esc(t('menu.remove.desc'))}</div>`);
    menu.options.forEach((opt: RemoveOption, i) => {
      const slot = opt.slot;
      if (opt.kind === 'held') {
        rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(t('menu.remove.held', { part: partName(p.held[opt.slot] ?? '') }))}</div>`);
        return;
      }
      const cur = p.loadout[slot]!;
      const after: Loadout = { ...p.loadout, [slot]: null };
      const result = slot === 'extra' ? t('menu.empty') : partName('stub');
      rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(partName(cur))} → ${esc(result)}${upkeepLine(p, p.loadout, after)}</div>`);
    });
  }
  rows.push(`<div class="menu-foot">${esc(t('menu.foot', { n: count }))}</div>`);
  return rows.join('');
}

function renderWreckMenu(w: Wreck, options: SlotId[]): string {
  const rows: string[] = [];
  rows.push(`<div class="menu-title">${t('menu.wreck.title', { name: esc(enemyName(w.typeId)) })}</div>`);
  rows.push(`<div class="menu-desc">${esc(t('menu.wreck.desc'))}</div>`);
  options.forEach((slot, i) => {
    const wp = w.parts[slot];
    if (!wp) return;
    const id = wp.partId;
    const taken = !!wp.reservedBy && !wp.reservedBy.isPlayer && wp.reservedBy.alive;
    const summary = partSummary(id);
    rows.push(`<div class="opt${taken ? ' taken' : ''}"><b>[${i + 1}] ${esc(partName(id))}</b> <span class="dim">(${esc(slotLabel(slot))})</span>` +
      `${taken ? ` <span class="worse">${esc(t('menu.wreck.reserved'))}</span>` : ''}` +
      `<div class="cmp">${esc(summary ? `${summary} · ` : '')}${esc(t('menu.upkeepShortPlus', { n: PARTS[id].upkeep.toFixed(2) }))}</div></div>`);
  });
  if (options.length === 0) rows.push(`<div class="opt dim">${esc(t('menu.wreck.none'))}</div>`);
  // destroyed parts: shown for context, not selectable
  for (const slot of Object.keys(w.parts) as SlotId[]) {
    const wp = w.parts[slot]!;
    if (wp.intact) continue;
    rows.push(`<div class="opt broken">${esc(partName(wp.partId))} <span>(${esc(slotLabel(slot))})</span> ${esc(t('menu.wreck.broken'))}</div>`);
  }
  rows.push(`<div class="menu-foot">${esc(t('menu.foot.wreck', { n: Math.max(1, options.length) }))}</div>`);
  return rows.join('');
}

function dps(lo: Loadout, slot: 'armL' | 'armR') {
  const w = effectiveWeapon(lo, slot);
  if (w.kind === 'laser') return w.damage.toFixed(0);
  if (w.kind === 'shield' || w.cooldown <= 0) return '0';
  return (w.damage / w.cooldown).toFixed(0);
}
