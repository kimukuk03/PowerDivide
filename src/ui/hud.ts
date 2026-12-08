import { BALANCE } from '../config/balance';
import { PARTS, slotsForType, type SlotId } from '../config/parts';
import { partThumb } from './thumbs';
import { effectiveWeapon, loadoutUpkeep, partUpkeep, type InteractTarget, type Loadout, type Menu, type Player, type RemoveOption } from '../game/player';
import type { Wreck } from '../game/wreck';
import { formatTime } from '../core/utils';
import { applyStaticText, enemyName, partDesc, partName, slotLabel, t } from '../i18n';
import { versionLine } from '../version';
import type { Progression } from '../game/progression';
import type { Enemy } from '../game/enemy';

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
    // Phase 4: build label (single source: src/version.ts). Title card + bottom-right corner.
    const v = versionLine();
    for (const id of ['title-version', 'version-tag']) {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    }
    // Phase 8: compact play HUD by default; F1 shows the detail lines (upkeep, stats) + the controls list
    window.addEventListener('keydown', (ev) => {
      if (ev.code !== 'F1') return;
      ev.preventDefault();
      $('hud').classList.toggle('detail-on');
    });
  }

  /** Phase 8: boss bar (null = hidden). Pose / glow / ground telegraphs carry the danger; the bar only names the move. */
  bossBar(e: Enemy | null) {
    this.show('boss-bar', !!e);
    if (!e || !e.brain) return;
    const sov = e.def.id === 'sovereign';
    $('boss-bar').classList.toggle('sov', sov);
    this.set('bb-name', enemyName(e.def.id));
    const st = e.brain.stateKey();
    this.set('bb-state', st ? t(`boss.state.${st}`) : '');
    const mv = e.brain.dangerKey();
    this.set('bb-move', mv ? t(`boss.move.${mv}`) : '');
    $('bb-move').classList.toggle('on', !!mv);
    $('bb-hp').style.width = `${clamp01(e.hp01()) * 100}%`;
    $('bb-armor').style.width = `${clamp01(e.armor01()) * 100}%`;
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

  /** Phase 5: big centred region-entry banner (title + subtitle), fades out by itself. */
  banner(title: string, sub = '') {
    const el = $('banner');
    el.innerHTML = `<div class="b-title">${esc(title)}</div>${sub ? `<div class="b-sub">${esc(sub)}</div>` : ''}`;
    el.classList.remove('hidden', 'show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => el.classList.add('hidden'), 4200);
  }
  private bannerTimer = 0;

  /** Phase 5: battery gained (auto-absorb / charge): floating "+N" near the battery bar + bar flash. */
  batteryGain(n: number) {
    if (n < 0.5) return;
    const bar = $('bat-fill');
    bar.classList.remove('gain');
    void bar.offsetWidth;
    bar.classList.add('gain');
    const el = document.createElement('div');
    el.className = 'bat-float';
    el.textContent = t('hud.batGain', { n: Math.round(n) });
    $('vitals').appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  update(p: Player, target: InteractTarget | null, prog?: Progression) {
    const B = BALANCE.battery;
    const bmax = p.batteryMax;
    const batFrac = Math.max(0, p.battery / bmax);
    $('bat-fill').style.width = `${batFrac * 100}%`;
    this.set('bat-text', `${Math.max(0, p.battery).toFixed(0)} / ${bmax}`);
    const coreId = p.loadout.core ?? 'core_junk';
    const core = PARTS[coreId].core!;
    this.set('core-line', t('hud.coreLine', { core: partName(coreId), cap: core.capacity, cool: core.cooling.toFixed(1) }));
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
    // Phase 6.1 armour (plates) / overdrive core heat
    const arm = p.rig.armor;
    const full = arm.fullArmor();
    const pc = arm.plateCount();
    $('armor-fill').style.width = `${clamp01(full > 0 ? arm.armor() / full : 0) * 100}%`;
    // Phase 7: salvageable plates around the player (glow markers on the ground carry the same colours)
    const nb = p.platesNearby;
    const nearby = nb.n > 0
      ? ` <span class="dim">· ${esc(t(nb.upgrade ? 'hud.platesNearbyUp' : 'hud.platesNearby', { n: nb.n, fit: nb.fit, up: nb.upgrade }))}</span>` : '';
    this.set('armor-text', `${arm.armor().toFixed(0)} · ${esc(t('hud.plates', { a: pc.present, b: pc.total }))}${nearby}`, true);
    const od = $('od-fill');
    od.style.width = `${clamp01(p.overdrive ? 1 - p.odHeat : p.odLock ? p.odHeat : 1 - p.odHeat) * 100}%`;
    od.classList.toggle('active', p.overdrive);
    od.classList.toggle('lock', p.odLock);
    this.set('od-text', p.overdrive ? t('hud.odActive') : p.odLock ? t('hud.odCooling') : t('hud.odReady'));

    // the slot being worked on (install / grab). Detaching from a wreck keeps every slot free.
    // (Phase 4: removal is an instant ejection, so it never shows as a busy slot.)
    const busySlot: SlotId | null = p.action && p.action.kind !== 'detach' ? p.action.slot : null;
    const busyTag = p.action?.kind === 'grab' ? t('tag.grabbing') : t('tag.installing');

    // loadout: arms (live weapon state), extra, legs
    for (const slot of ['armL', 'armR'] as const) {
      const w = p.weaponOf(slot);
      const id = p.loadout[slot] ?? 'stub';
      const heldId = p.held[slot];
      const busy = busySlot === slot;
      const a = p.arms[slot];
      let live = '';
      let bar: number;
      if (heldId) {
        // Phase 4: held item (scrap plate) — the arm stays installed underneath, the button guards.
        live = `  ${t('tag.held')}${a.active ? `  ${t('tag.guarding')}` : ''}`;
        bar = busy ? 0 : a.active ? 1 : 0;
        $(`${slot}-cd`).className = 'shield';
      } else if (w.kind === 'laser') {
        const mul = typeof a.state.mul === 'number' ? (a.state.mul as number) : 1;
        live = a.active ? `  [x${mul.toFixed(1)}]` : '';
        bar = busy ? 0 : (mul - 1) / Math.max(0.01, (w.laser?.maxMul ?? 2) - 1);
        $(`${slot}-cd`).className = 'laser';
      } else if (w.kind === 'shield') {
        live = a.active ? `  ${t('tag.raised')}` : '';
        bar = busy ? 0 : a.active ? 1 : 0;
        $(`${slot}-cd`).className = 'shield';
      } else if (w.heat) {
        // Phase 6.1: heavy weapons show barrel heat (red = locked out)
        const over = a.lock > 0;
        live = over ? `  ${t('tag.overheat')}` : a.heat > 0.05 ? `  ${t('hud.heat', { n: Math.round(a.heat * 100) })}` : '';
        bar = busy ? 0 : a.heat;
        $(`${slot}-cd`).className = over ? 'overheat' : 'heat';
      } else {
        bar = busy ? 0 : 1 - Math.max(0, a.cooldown) / Math.max(0.01, w.cooldown);
        $(`${slot}-cd`).className = '';
      }
      const name = heldId ? t('hud.heldName', { arm: partName(id), item: partName(heldId) }) : partName(id);
      this.set(`${slot}-name`, name + (busy ? `  ${busyTag}` : live));
      const stats = heldId
        ? `${heldSummary(heldId)} · ${t('hud.upkeepShort', { n: (partUpkeep(id) + partUpkeep(heldId)).toFixed(2) })}`
        : `${weaponSummary(p.loadout, slot)} · ${upkeepShort(id)}`;
      this.set(`${slot}-stats`, stats);
      $(`${slot}-cd`).style.width = `${clamp01(bar) * 100}%`;
      $(`${slot}-row`).classList.toggle('busy', busy);
      $(`${slot}-row`).classList.toggle('held', !!heldId && !busy);
      $(`${slot}-row`).classList.toggle('guarding', !!heldId && !busy && a.active);
    }
    const ex = p.loadout.extra;
    const bk = p.back;
    const exTag = busySlot === 'extra' ? `  ${t('tag.working')}` : bk.hState !== 'idle' ? `  ${t('tag.harpoonOut')}` : bk.lock > 0 ? `  ${t('tag.overheat')}` : '';
    this.set('extra-name', ex ? partName(ex) + exTag : t('hud.extraEmpty'));
    this.set('extra-stats', ex ? `${backLine(ex)} · ${upkeepShort(ex)}` : t('hud.extraHint'));
    this.set('extra-key', bk.kind === 'harpoon' ? t('key.q') : t('key.extra'));
    const exBar = bk.kind === 'harpoon' ? bk.harpoonReady01() : bk.kind === 'autogun' ? bk.heat : 0;
    $('extra-cd').style.width = `${clamp01(exBar) * 100}%`;
    $('extra-cd').className = bk.kind === 'autogun' ? (bk.lock > 0 ? 'overheat' : 'heat') : '';
    $('extra-row').classList.toggle('busy', busySlot === 'extra');

    const legsId = p.loadout.legs ?? 'legs_biped';
    const legs = PARTS[legsId].legs!;
    const legsTag = busySlot === 'legs' ? `  ${busyTag}`
      : p.overdrive ? `  ${t('tag.overdrive')}` : '';
    this.set('legs-name', partName(legsId) + legsTag);
    this.set('legs-stats', `${legsSummary(legsId)} · ${upkeepShort(legsId)}`);
    $('legs-cd').style.width = `${clamp01(1 - p.coreHeat01()) * 100}%`;
    void legs;
    $('legs-row').classList.toggle('busy', busySlot === 'legs');

    // install / grab / detach progress (ejection is instant: no bar)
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

    // Phase 5: objective panel (campaign) + power-plant charge indicator
    const obj = prog?.isCampaign ? prog.objectiveText() : '';
    if (obj) {
      const tg = prog!.target();
      let dist = '';
      if (tg) {
        const dx = tg.x - p.pos.x, dz = tg.z - p.pos.z;
        const ang = Math.atan2(dx, -dz) * 180 / Math.PI; // screen-up = world -Z
        dist = `<span class="obj-arrow" style="transform:rotate(${ang.toFixed(0)}deg)">▲</span> ${Math.round(Math.hypot(dx, dz))}m`;
      }
      this.set('obj-region', prog!.regionName());
      this.set('obj-text', obj);
      this.set('obj-dist', dist, true);
    }
    this.show('objective', !!obj);
    this.show('charge', !!prog?.charging);

    // interaction prompt
    const goalPrompt = prog?.atGoal && p.alive ? `<b>[E]</b> ${esc(t('prompt.goal'))}` : '';
    const prompt = goalPrompt || (p.chaining ? `<b>[E]</b> ${esc(t('hud.chain'))}` : '') || (!p.menu && !p.action && target && p.alive ? promptHtml(target, p) : '');
    if (prompt) this.set('prompt', prompt, true);
    this.show('prompt', !!prompt);
  }
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Phase 5: player weapon energy as actually spent (x BALANCE.battery.playerAttackMul), 2 decimals. */
const pe = (n: number) => +(n * BALANCE.battery.playerAttackMul).toFixed(3);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const defaultFor = (slot: SlotId) => (slot === 'legs' ? 'legs_biped' : slot === 'core' ? 'core_junk' : 'stub');
const upkeepShort = (id: string) => t('hud.upkeepShort', { n: partUpkeep(id).toFixed(2) });

function promptHtml(target: InteractTarget, p: Player): string {
  if (target.kind === 'part') {
    const id = target.pickup.partId;
    if (target.pickup.def.held) {
      const sh = PARTS[id].weapon?.shield;
      const stats = sh ? t('prompt.heldStats', { red: Math.round(sh.reduction * 100), arc: sh.arcDeg, move: sh.moveMul }) : '';
      return `<b>[E]</b> ${esc(t('prompt.held', { part: partName(id) }))} <span class="dim">${esc(stats)}</span>`;
    }
    return `<b>[E]</b> ${esc(t('prompt.part', { part: partName(id) }))} <span class="dim">${esc(previewText(id))}</span>`;
  }
  if (target.kind === 'plate') {
    // Phase 6.2: exactly what [E] does with this plate
    const g = target.plate;
    const zone = t(`armorZone.${g.zone}`);
    const hp = Math.round(p.rig.armor.plateHpFor(g.zone, g.look, g.hp01));
    const plan = p.rig.armor.attachPlan(g.zone, g.tagId, g.module);
    const tier = t(`tier.${g.look?.tier ?? 'lower'}`);
    // Phase 7: hold hint whenever other plates around would fit an empty slot
    const hold = p.platesNearby.fit > (plan?.mode === 'empty' ? 1 : 0) ? `<br><span class="dim">${esc(t('prompt.plateHold'))}</span>` : '';
    if (!plan) return `<span class="dim">${esc(t('prompt.plateNoSlot', { zone, tier }))}</span>${hold}`;
    if (plan.mode === 'replace') return `<b>[E]</b> ${esc(t('prompt.plateReplace', { zone, tier, hp, old: Math.round(plan.hp) }))}${hold}`;
    return `<b>[E]</b> ${esc(t('prompt.plate', { zone, tier, hp }))}${hold}`;
  }
  const w = target.wreck;
  return `<b>${esc(enemyName(w.typeId))}</b> ${esc(t('prompt.wreck61'))} <span class="dim">${esc(lootSummary(w))}</span>`;
}

/** "배터리 22 · 고철 3 · 파츠 2" (zeros omitted). */
function lootSummary(w: Wreck): string {
  const out: string[] = [];
  const bat = Math.floor(w.battery);
  if (bat > 0) out.push(t('loot.battery', { n: bat }));
  else out.push(t(w.lastBatteryTaker === 'npc' ? 'loot.batteryTaken' : 'loot.batteryNone'));
  if (w.scrap > 0) out.push(t('loot.scrap', { n: w.scrap }));
  const parts = w.intactSlots().length;
  if (parts > 0) out.push(t('loot.parts', { n: parts }));
  const plates = w.plateCount();
  if (plates > 0) out.push(t('loot.plates', { n: plates }));
  return out.join(' · ');
}

function weaponLine(w: ReturnType<typeof effectiveWeapon>): string {
  const kind = t(`wkind.${w.kind}`);
  const rate = w.cooldown > 0 ? (1 / w.cooldown).toFixed(1) : '-';
  switch (w.kind) {
    case 'laser': {
      const max = w.damage * (w.laser?.maxMul ?? 1);
      return t('wsum.laser', { kind, min: w.damage.toFixed(0), max: max.toFixed(0), ramp: w.laser?.rampTime ?? 0, range: w.range, e: pe(w.energyPerSec ?? 0) });
    }
    case 'shield':
      return t('wsum.shield', { kind, red: Math.round((w.shield?.reduction ?? 0) * 100), arc: w.shield?.arcDeg ?? 0, move: w.shield?.moveMul ?? 1, e: pe(w.energyPerSec ?? 0) });
    case 'blaster':
      return t('wsum.blaster', { kind, dmg: w.damage.toFixed(0), radius: w.blast?.radius ?? 0, rate, range: w.range, e: pe(w.energy) });
    case 'projectile':
      return t('wsum.projectile', { kind, dmg: w.damage.toFixed(0), rate, range: w.range, e: pe(w.energy) });
    default:
      return t('wsum.melee', { kind, dmg: w.damage.toFixed(0), rate, range: w.range, e: pe(w.energy) });
  }
}

/** Phase 4: held item (scrap plate) guard line: "방어 -45% 정면 75° · 이동 x0.85 · ...". */
function heldSummary(id: string): string {
  const w = PARTS[id].weapon;
  const sh = w?.shield;
  if (!sh) return partDesc(id);
  return t('wsum.held', { red: Math.round(sh.reduction * 100), arc: sh.arcDeg, move: sh.moveMul, e: pe(w.energyPerSec ?? 0) });
}

/** Battery upkeep of a loadout plus held items. */
function totalUpkeep(lo: Loadout, held: Record<'armL' | 'armR', string | null>): number {
  let u = loadoutUpkeep(lo);
  for (const id of Object.values(held)) if (id) u += partUpkeep(id);
  return u;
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
  if (l.push) traits.push(t('legs.push'));
  if (l.knockbackMul <= 0.5) traits.push(t('legs.kbHeavy'));
  else if (l.knockbackMul >= 1.3) traits.push(t('legs.kbLight'));
  return traits.join(' · ');
}

/** Phase 6.1: back attachment / core one-liner. */
function backLine(id: string): string {
  const d = PARTS[id];
  const b = d.back;
  if (d.core) return t('core.stats', { cap: d.core.capacity, cool: d.core.cooling.toFixed(1) });
  if (!b) return describeMods(id);
  switch (b.kind) {
    case 'autogun': return t('back.autogun', { dmg: b.autogun!.damage, range: b.autogun!.range });
    case 'shieldArm': return t('back.shieldArm', { arc: b.shieldArm!.arcDeg, red: Math.round(b.shieldArm!.reduction * 100) });
    case 'maint': return t('back.maint', { rep: b.maint!.repairMul, inst: b.maint!.installMul });
    case 'harpoon': return t('back.harpoon', { range: b.harpoon!.range, cd: b.harpoon!.cooldown });
  }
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
  if (def.weapon) return weaponLine(effectiveWeapon({ armL: id, armR: null, extra: null, legs: null, core: null }, 'armL'));
  return backLine(id);
}

function fmtDelta(n: number) {
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}`;
}

function armLine(lo: Loadout, slot: 'armL' | 'armR') {
  return `${esc(partName(effectiveWeapon(lo, slot).partId))}: ${esc(weaponSummary(lo, slot))}`;
}

function upkeepLine(p: Player, before: Loadout, after: Loadout) {
  return upkeepLineN(p, totalUpkeep(before, p.held), totalUpkeep(after, p.held));
}

/** "유지 전력 a → b/s (±d) · 예상 가동 시간 a → b" for raw upkeep values. */
function upkeepLineN(p: Player, u0: number, u1: number) {
  const cls = u1 > u0 ? 'worse' : 'better';
  const upk = t('menu.upkeepCmp', { a: u0.toFixed(2), b: `\u0001${u1.toFixed(2)}`, d: fmtDelta(u1 - u0) });
  const run = t('menu.runtimeCmp', { a: formatTime(p.battery / u0), b: `\u0001${formatTime(p.battery / u1)}` });
  // highlight the "after" value: everything from the marker to the end of the phrase
  const hl = (s: string) => esc(s).replace(/\u0001(.*)$/, `<span class="${cls}">$1</span>`);
  return `<div class="cmp">${hl(upk)} · ${hl(run)}</div>`;
}

export function previewText(partId: string): string {
  const def = PARTS[partId];
  const up = partUpkeep(partId).toFixed(2);
  if (def.legs) return t('preview.legs', { speed: def.legs.maxSpeed, ability: t(`legs.od.${def.legs.kind}`), up });
  if (def.weapon) return t('preview.arm', { kind: t(`wkind.${def.weapon.kind}`), up });
  if (def.core) return t('preview.core', { cap: def.core.capacity });
  return t('preview.back', { line: backLine(partId), up });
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
  if (menu.kind === 'wreck') return renderWreckMenu(p, menu.wreck, menu.options);
  const rows: string[] = [];
  let count = menu.options.length;
  if (menu.kind === 'install') {
    const newId = menu.partId;
    const def = PARTS[newId];
    const newName = esc(partName(newId));
    rows.push(`<div class="menu-title">${t('menu.install.title', { part: newName })}</div>`);
    const from = menu.source.kind === 'wreck' ? `${t('menu.install.fromWreck', { name: enemyName(menu.source.wreck.typeId) })} · ` : '';
    const note = def.slotType === 'legs' ? t('menu.install.legsNote') : def.slotType === 'core' ? t('menu.install.coreNote') : t('menu.install.armNote');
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
      } else if (slot === 'core') {
        const a = PARTS[cur ?? 'core_junk'].core!, b = def.core!;
        body = `<div class="cmp">${esc(t('menu.wreck.cmpCore', { a: a.capacity, b: b.capacity }))}</div>`;
      } else if (slot === 'extra' && def.back) {
        body = `<div class="cmp dim">${t('menu.now')}: ${esc(cur ? `${partName(cur)}: ${backLine(cur)}` : t('menu.empty'))}</div><div class="cmp">${t('menu.new')}: ${newName}: ${esc(backLine(newId))}</div>`;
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
    const item = menu.partId;
    rows.push(`<div class="menu-title">${t('menu.grab.title', { part: esc(partName(item)) })}</div>`);
    rows.push(`<div class="menu-desc">${esc(t('menu.grab.desc', { desc: partDesc(item), time: PARTS[item].installTime }))}</div>`);
    menu.options.forEach((slot, i) => {
      const armId = p.loadout[slot] ?? 'stub';
      const old = p.held[slot];
      const replace = old ? ` <span class="dim">${esc(t('menu.grab.replaceNote', { part: partName(old) }))}</span>` : '';
      const nowLine = old
        ? `${esc(t('hud.heldName', { arm: partName(armId), item: partName(old) }))}: ${esc(heldSummary(old))}`
        : armLine(p.loadout, slot);
      const heldAfter = { ...p.held, [slot]: item };
      rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(t('menu.grab.opt', { arm: partName(armId) }))}${replace}` +
        `<div class="cmp dim">${t('menu.now')}: ${nowLine}</div>` +
        `<div class="cmp">${t('menu.new')}: ${esc(t('hud.heldName', { arm: partName(armId), item: partName(item) }))}: ${esc(heldSummary(item))}</div>` +
        `${upkeepLineN(p, totalUpkeep(p.loadout, p.held), totalUpkeep(p.loadout, heldAfter))}</div>`);
    });
  } else {
    rows.push(`<div class="menu-title">${t('menu.remove.title')}</div>`);
    rows.push(`<div class="menu-desc">${esc(t('menu.remove.desc'))}</div>`);
    const u0 = totalUpkeep(p.loadout, p.held);
    menu.options.forEach((opt: RemoveOption, i) => {
      const slot = opt.slot;
      if (opt.kind === 'held') {
        const id = p.held[opt.slot] ?? '';
        const heldAfter = { ...p.held, [opt.slot]: null };
        rows.push(`<div class="opt held"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(t('menu.remove.held', { part: partName(id) }))}` +
          ` <span class="dim">${esc(t('menu.remove.heldNote'))}</span>${upkeepLineN(p, u0, totalUpkeep(p.loadout, heldAfter))}</div>`);
        return;
      }
      const cur = p.loadout[slot]!;
      if (slot === 'legs') {
        rows.push(`<div class="opt taken"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(partName(cur))} <span class="dim">${esc(t('menu.remove.legsNote'))}</span></div>`);
        return;
      }
      const after: Loadout = { ...p.loadout, [slot]: null };
      const isArm = slot === 'armL' || slot === 'armR';
      const heldHere = isArm ? p.held[slot as 'armL' | 'armR'] : null;
      const heldAfter = heldHere ? { ...p.held, [slot]: null } : p.held;
      const result = slot === 'extra' ? t('menu.empty') : partName('stub');
      const dropsHeld = heldHere ? ` <span class="worse">${esc(t('menu.remove.dropsHeld', { part: partName(heldHere) }))}</span>` : '';
      rows.push(`<div class="opt"><b>[${i + 1}] ${esc(slotLabel(slot))}</b>: ${esc(partName(cur))} → ${esc(result)}` +
        ` <span class="eject-tag">${esc(t('menu.remove.partNote'))}</span>${dropsHeld}` +
        `${upkeepLineN(p, u0, totalUpkeep(after, heldAfter))}</div>`);
    });
  }
  const foot = menu.kind === 'remove' ? t('menu.foot.remove', { n: count }) : t('menu.foot', { n: count });
  rows.push(`<div class="menu-foot">${esc(foot)}</div>`);
  return rows.join('');
}

function renderWreckMenu(p: Player, w: Wreck, options: SlotId[]): string {
  const rows: string[] = [];
  rows.push(`<div class="menu-title">${t('menu.wreck.title', { name: esc(enemyName(w.typeId)) })}</div>`);
  rows.push(`<div class="menu-desc">${esc(t('menu.wreck.desc61'))}</div>`);
  const cards: string[] = [];
  options.forEach((slot, i) => {
    const wp = w.parts[slot];
    if (!wp) return;
    const id = wp.partId;
    const taken = !!wp.reservedBy && !wp.reservedBy.isPlayer && wp.reservedBy.alive;
    const summary = partSummary(id);
    const img = partThumb(id, wp.skin?.look ?? w.donorLook);
    // compare with what the player wears in the matching slot(s)
    const mine = slotsForType(PARTS[id].slotType).map((s) => p.loadout[s] ? partName(p.loadout[s]!) : (s === 'extra' ? t('menu.empty') : partName(defaultFor(s))));
    cards.push(`<div class="wk-card${taken ? ' taken' : ''}">${img ? `<img src="${img}" alt="">` : ''}` +
      `<div class="wk-name">[${i + 1}] ${esc(partName(id))}</div><div class="dim small">${esc(slotLabel(slot))}` +
      `${taken ? ` <span class="worse">${esc(t('menu.wreck.reserved'))}</span>` : ''}</div>` +
      `<div class="cmp">${esc(summary ? `${summary} · ` : '')}${esc(t('menu.upkeepShortPlus', { n: partUpkeep(id).toFixed(2) }))}</div>` +
      `<div class="cmp dim">${esc(t('menu.wreck.cmpNow', { part: [...new Set(mine)].join(' / ') }))}</div></div>`);
  });
  if (cards.length) rows.push(`<div class="wk-grid">${cards.join('')}</div>`);
  // Phase 6.2: plates the wreck really still wears (taken one per press)
  const plates = w.plateCount();
  if (plates > 0) rows.push(`<div class="opt">[${options.length + 1}] ${esc(t('menu.wreck.plates', { n: plates }))}</div>`);
  if (options.length === 0 && plates === 0) rows.push(`<div class="opt dim">${esc(t('menu.wreck.none'))}</div>`);
  // destroyed parts: shown for context, not selectable
  for (const slot of Object.keys(w.parts) as SlotId[]) {
    const wp = w.parts[slot]!;
    if (wp.intact) continue;
    rows.push(`<div class="opt broken">${esc(partName(wp.partId))} <span>(${esc(slotLabel(slot))})</span> ${esc(t('menu.wreck.broken'))}</div>`);
  }
  if (w.scrap > 0) rows.push(`<div class="menu-desc">${esc(t('toast.holdToRepair', { n: w.scrap }))}</div>`);
  rows.push(`<div class="menu-foot">${esc(t('menu.foot.wreck', { n: Math.max(1, options.length + (plates > 0 ? 1 : 0)) }))}</div>`);
  return rows.join('');
}

function dps(lo: Loadout, slot: 'armL' | 'armR') {
  const w = effectiveWeapon(lo, slot);
  if (w.kind === 'laser') return w.damage.toFixed(0);
  if (w.kind === 'shield' || w.cooldown <= 0) return '0';
  return (w.damage / w.cooldown).toFixed(0);
}
