import * as THREE from 'three';
import type { Game } from '../game/game';
import { BALANCE } from '../config/balance';
import { PARTS, type SlotId } from '../config/parts';
import { ENEMIES } from '../config/enemies';
import { CAMERA_PRESETS } from '../core/cameraRig';
import { ANIM_CLIPS } from '../robot/anim/clips';
import { enemyName, partName, slotLabel, t } from '../i18n';
import { PANEL_CSS } from './panelStyle';

/**
 * Developer debug panel (Agent D). Loaded with a dynamic import only when DEBUG_AVAILABLE
 * (flags.ts), so the submission build contains none of it. Toggle: F2.
 *
 * Uses only public game APIs: game.debug flags, player fields / debugEquip, game.pickups.addPart,
 * game.spawnDebugEnemy, game.debugTeleport, game.camera.setPreset. It never fakes features.
 *
 * Input isolation: the game's Input listens for mousedown on the canvas and keydown / mouseup on
 * window. The panel lives outside the canvas, so clicks on it never fire weapons; we additionally
 * stop mouse events from bubbling to window, stop key events while a form field has focus (digits
 * typed into a number box must not trigger hotkeys) and blur buttons after a click (Space / Enter
 * then go back to the game, not to the last clicked button).
 */

const SLOTS: SlotId[] = ['armL', 'armR', 'extra', 'legs', 'core'];

/** Phase 6.1 test builds (F2): one click swaps the whole loadout (dev only, compiled out of the submission build). */
const BUILDS: { id: string; lo: Partial<Record<SlotId, string | null>>; armor: number }[] = [
  { id: 'start', lo: { armL: 'basic_arm', armR: null, extra: null, legs: 'legs_biped', core: 'core_junk' }, armor: 0.15 },
  { id: 'brawler', lo: { armL: 'basic_arm', armR: 'hammer_arm', extra: 'back_harpoon', legs: 'legs_biped', core: 'core_common' }, armor: 0.6 },
  { id: 'gunner', lo: { armL: 'mg_arm', armR: 'gun_arm', extra: 'back_autogun', legs: 'legs_wheeled', core: 'core_industrial' }, armor: 0.4 },
  { id: 'fortress', lo: { armL: 'shield_arm', armR: 'blaster_arm', extra: 'back_shield', legs: 'legs_tracked', core: 'core_military' }, armor: 1 },
  { id: 'skimmer', lo: { armL: 'laser_arm', armR: 'mg_arm', extra: 'back_maint', legs: 'legs_thruster', core: 'core_military' }, armor: 0.5 },
];
const STAGE_PCTS = [100, 75, 50, 25, 10];

type El = HTMLElement;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(id: string, label: string, onClick: () => void, aria?: string): HTMLButtonElement {
  const b = h('button', { type: 'button', id, 'aria-label': aria ?? label }, label);
  b.addEventListener('click', onClick);
  return b;
}

function toggle(id: string, label: string, get: () => boolean, set: (v: boolean) => void): HTMLButtonElement {
  const b = button(id, label, () => { set(!get()); sync(); });
  const sync = () => { const on = get(); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on); };
  sync();
  (b as HTMLButtonElement & { sync?: () => void }).sync = sync;
  return b;
}

function section(root: El, title: string, id: string): HTMLElement {
  const s = h('section', { id, 'aria-label': title });
  s.appendChild(h('h3', {}, title));
  root.appendChild(s);
  return s;
}

function row(parent: El, ...kids: El[]): HTMLDivElement {
  const r = h('div', { class: 'dbg-row' });
  kids.forEach((k) => r.appendChild(k));
  parent.appendChild(r);
  return r;
}

function select(id: string, label: string, options: [string, string][]): HTMLSelectElement {
  const s = h('select', { id, 'aria-label': label });
  for (const [v, txt] of options) s.appendChild(h('option', { value: v }, txt));
  return s;
}

const fmt = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '-');

export function installDebugPanel(game: Game): void {
  if (document.getElementById('debug-panel')) return;
  const style = h('style', { id: 'debug-panel-style' });
  style.textContent = PANEL_CSS;
  document.head.appendChild(style);

  const panel = h('aside', { id: 'debug-panel', role: 'dialog', 'aria-label': t('debug.title'), hidden: '' });
  const head = h('div', { class: 'dbg-head' });
  head.appendChild(h('h2', {}, t('debug.title')));
  head.appendChild(button('dbg-close', t('debug.close'), () => setOpen(false)));
  panel.appendChild(head);
  panel.appendChild(h('p', { class: 'dbg-hint' }, t('debug.hint')));
  document.body.appendChild(panel);

  // ---------------------------------------------------------------- input isolation
  for (const type of ['mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup'] as const) {
    panel.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === 'contextmenu') e.stopImmediatePropagation();
    });
  }
  const isField = (el: EventTarget | null) => el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement;
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    panel.addEventListener(type, (e) => {
      const ke = e as KeyboardEvent;
      if (ke.code === 'F2') return; // let the toggle work everywhere
      if (isField(ke.target)) {
        ke.stopPropagation();
        if (type === 'keydown' && ke.code === 'Escape') (ke.target as HTMLElement).blur();
      }
    });
  }
  // a clicked button keeps focus; Space / Enter would then click it again instead of reaching the game
  panel.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (b) b.blur();
  });

  // ---------------------------------------------------------------- status
  const statusSec = section(panel, t('debug.sec.status'), 'dbg-status');
  const dl = h('dl', { class: 'dbg-dl', role: 'status', 'aria-live': 'off' });
  statusSec.appendChild(dl);
  const fields: Record<string, HTMLElement> = {};
  const addField = (key: string, label: string) => {
    dl.appendChild(h('dt', {}, label));
    const dd = h('dd', { id: `dbg-st-${key}` });
    dl.appendChild(dd);
    fields[key] = dd;
  };
  addField('fps', t('debug.st.fps'));
  addField('dur', t('debug.st.durability'));
  addField('bat', t('debug.st.battery'));
  addField('steel', t('debug.st.steel'));
  addField('upkeep', t('debug.st.upkeep'));
  for (const s of SLOTS) addField(`slot-${s}`, slotLabel(s));
  addField('held', t('debug.st.held'));
  addField('legs', t('debug.st.legs'));
  addField('action', t('debug.st.action'));
  addField('clip', t('debug.st.clip'));
  addField('armor', t('debug.st.armor'));
  addField('camera', t('debug.st.camera'));
  addField('npc', t('debug.st.npc'));
  addField('wrecks', t('debug.st.wrecks'));
  addField('region', t('debug.st.region'));

  // ---------------------------------------------------------------- resources
  const max = BALANCE.durability.max;
  const resSec = section(panel, t('debug.sec.res'), 'dbg-res');
  const durIn = h('input', { id: 'dbg-dur-input', type: 'number', min: '1', max: String(max), step: '1', 'aria-label': t('debug.res.setDur') });
  const batIn = h('input', { id: 'dbg-bat-input', type: 'number', min: '1', max: '240', step: '1', 'aria-label': t('debug.res.setBat') });
  const setDur = (v: number) => { const p = game.player; if (p.alive) p.durability = THREE.MathUtils.clamp(v, 1, max); refresh(); };
  const setBat = (v: number) => { const p = game.player; if (p.alive) p.battery = THREE.MathUtils.clamp(v, 1, p.batteryMax); refresh(); };
  row(resSec, h('label', { for: 'dbg-dur-input' }, t('debug.res.setDur')), durIn,
    button('dbg-dur-apply', t('debug.res.apply'), () => setDur(Number(durIn.value)), `${t('debug.res.setDur')} ${t('debug.res.apply')}`));
  row(resSec, h('label', { for: 'dbg-bat-input' }, t('debug.res.setBat')), batIn,
    button('dbg-bat-apply', t('debug.res.apply'), () => setBat(Number(batIn.value)), `${t('debug.res.setBat')} ${t('debug.res.apply')}`));
  row(resSec,
    button('dbg-bat-100', '100%', () => setBat(game.player.batteryMax), `${t('debug.st.battery')} 100%`),
    button('dbg-bat-50', '50%', () => setBat(game.player.batteryMax * 0.5), `${t('debug.st.battery')} 50%`),
    button('dbg-bat-10', '10%', () => setBat(game.player.batteryMax * 0.1), `${t('debug.st.battery')} 10%`),
    button('dbg-repair', t('debug.res.repair'), () => setDur(max)),
    button('dbg-armor-full', t('debug.res.armorFull'), () => { game.player.rig.armor.setCoverage(1); refresh(); }),
    button('dbg-armor-none', t('debug.res.armorNone'), () => { game.player.rig.armor.setCoverage(0); refresh(); }),
  );
  resSec.appendChild(h('h4', {}, t('debug.res.stageCompare')));
  row(resSec, ...STAGE_PCTS.map((pct) => button(`dbg-dur-${pct}`, `${pct}%`, () => setDur((max * pct) / 100), `${t('debug.st.durability')} ${pct}%`)));
  const forceSel = select('dbg-force-stage', t('debug.res.forceStage'), [
    ['auto', t('debug.res.forceAuto')], ...[0, 1, 2, 3, 4].map((n): [string, string] => [String(n), `${n}`]),
  ]);
  forceSel.addEventListener('change', () => {
    game.debug.forceArmorStage = forceSel.value === 'auto' ? null : Number(forceSel.value);
    refresh();
  });
  row(resSec, h('label', { for: 'dbg-force-stage' }, t('debug.res.forceStage')), forceSel);
  const toggles = [
    toggle('dbg-infinite', t('debug.res.infinite'), () => game.debug.infiniteBattery, (v) => { game.debug.infiniteBattery = v; }),
    toggle('dbg-invincible', t('debug.res.invincible'), () => game.debug.invincible, (v) => { game.debug.invincible = v; }),
    toggle('dbg-aipause', t('debug.res.aiPause'), () => game.debug.aiPaused, (v) => { game.debug.aiPaused = v; }),
  ];
  row(resSec, ...toggles);

  // ---------------------------------------------------------------- parts
  const partsSec = section(panel, t('debug.sec.parts'), 'dbg-parts');
  const partOpts = (slot: SlotId): [string, string][] => {
    const type = slot === 'armL' || slot === 'armR' ? 'arm' : slot;
    const list = Object.values(PARTS).filter((p) => p.slotType === type && !p.held && p.id !== 'stub' && !p.legacy);
    const opts: [string, string][] = list.map((p) => [p.id, partName(p.id)]);
    if (slot !== 'legs' && slot !== 'core') opts.unshift(['', t('debug.parts.empty')]);
    return opts;
  };
  const deadNote = h('p', { class: 'dbg-hint', hidden: '' }, t('debug.parts.deadHint'));
  partsSec.appendChild(deadNote);
  const equipSels: Partial<Record<SlotId, HTMLSelectElement>> = {};
  // selects show the current loadout when the panel opens (not on every refresh: that could
  // overwrite a choice between picking it and pressing the button)
  const syncEquip = () => { for (const s of SLOTS) { const e = equipSels[s]; if (e) e.value = game.player.loadout[s] ?? ''; } };
  for (const slot of SLOTS) {
    const sel = select(`dbg-equip-${slot}-select`, `${slotLabel(slot)} ${t('debug.parts.equip')}`, partOpts(slot));
    equipSels[slot] = sel;
    row(partsSec, h('label', { for: sel.id }, slotLabel(slot)), sel,
      button(`dbg-equip-${slot}`, t('debug.parts.equip'), () => {
        if (!game.player.alive) return;
        game.player.debugEquip(slot, sel.value || null);
        refresh();
      }, `${slotLabel(slot)} ${t('debug.parts.equip')}`));
  }
  row(partsSec, ...BUILDS.map((b) => button(`dbg-build-${b.id}`, t(`debug.build.${b.id}`), () => {
    const p = game.player;
    if (!p.alive) return;
    for (const s of SLOTS) p.debugEquip(s, b.lo[s] ?? null);
    p.rig.armor.setCoverage(b.armor);
    p.battery = p.batteryMax;
    syncEquip();
    refresh();
  })));
  const dropSel = select('dbg-drop-select', t('debug.parts.drop'),
    Object.values(PARTS).filter((p) => p.droppable).map((p): [string, string] => [p.id, partName(p.id)]));
  dropSel.value = 'scrap_plate';
  row(partsSec, dropSel, button('dbg-drop', t('debug.parts.drop'), () => {
    const p = game.player;
    const dir = aimDir();
    const pos = new THREE.Vector3(p.pos.x + dir.x * 1.8, 0, p.pos.z + dir.z * 1.8);
    game.pickups.addPart(dropSel.value, pos, false);
  }));
  partsSec.appendChild(h('p', { class: 'dbg-hint' }, t('debug.parts.dropHint')));

  // ---------------------------------------------------------------- spawn
  const spawnSec = section(panel, t('debug.sec.spawn'), 'dbg-spawn');
  // (Phase 8: bosses come from the boss director only; see the boss section)
  const enemySel = select('dbg-spawn-select', t('debug.sec.spawn'), Object.keys(ENEMIES).filter((id) => id !== 'purge_captain' && id !== 'sovereign').map((id): [string, string] => [id, `${enemyName(id)} (${id})`]));
  const spawn = (n: number) => {
    const p = game.player;
    const dir = aimDir();
    for (let i = 0; i < n; i++) {
      const side = (i - (n - 1) / 2) * 1.8;
      game.spawnDebugEnemy(enemySel.value, p.pos.x + dir.x * 5 - dir.z * side, p.pos.z + dir.z * 5 + dir.x * side);
    }
    refresh();
  };
  row(spawnSec, enemySel);
  row(spawnSec, button('dbg-spawn-1', t('debug.spawn.one'), () => spawn(1)), button('dbg-spawn-3', t('debug.spawn.three'), () => spawn(3)));

  // ---------------------------------------------------------------- world: regions + camera
  const worldSec = section(panel, t('debug.sec.world'), 'dbg-world');
  const regionHead = h('h4', {}, t('debug.world.teleport'));
  const regionRow = h('div', { class: 'dbg-row', id: 'dbg-regions' });
  worldSec.append(regionHead, regionRow);
  let regionKey = '';
  const buildRegions = () => {
    const regs = game.progression.regions;
    const key = regs.map((r) => r.id).join(',');
    if (key === regionKey) return;
    regionKey = key;
    regionRow.replaceChildren();
    regionHead.hidden = regionRow.hidden = regs.length === 0;
    regs.forEach((r, i) => {
      regionRow.appendChild(button(`dbg-region-${i}`, t(`zone.${r.id}`), () => {
        if (!game.player.alive) return;
        game.debugTeleport(r.rect.x, r.rect.z);
        refresh();
      }));
    });
  };
  const camSel = select('dbg-camera', t('debug.world.camera'), CAMERA_PRESETS.map((p, i): [string, string] => [String(i), p.name]));
  camSel.addEventListener('change', () => { game.camera.setPreset(Number(camSel.value)); refresh(); });
  row(worldSec, h('label', { for: 'dbg-camera' }, t('debug.world.camera')), camSel);

  // ---------------------------------------------------------------- Phase 8 bosses (campaign only)
  const bossSec = section(panel, t('debug.sec.boss'), 'dbg-boss');
  const B = game.bosses;
  row(bossSec,
    button('dbg-boss-purge', t('debug.boss.gotoPurge'), () => { B.debugGoto('purge'); refresh(); }),
    button('dbg-boss-sov', t('debug.boss.gotoSov'), () => { B.debugGoto('sovereign'); refresh(); }));
  row(bossSec,
    button('dbg-boss-purge-armor', t('debug.boss.purgeArmor'), () => { B.debugArmor('purge', 0); refresh(); }),
    button('dbg-boss-purge-kill', t('debug.boss.killPurge'), () => { B.debugKill('purge'); refresh(); }),
    button('dbg-boss-sov-kill', t('debug.boss.killSov'), () => { B.debugKill('sovereign'); refresh(); }));

  // ---------------------------------------------------------------- Phase 9 cutscenes (campaign only)
  const cineSec = section(panel, t('debug.sec.cine'), 'dbg-cine');
  const C = game.cine;
  row(cineSec,
    button('dbg-cine-opening', t('debug.cine.opening'), () => {
      const s = game.level.playerStart;
      game.debugTeleport(s.x, s.z);
      C.play('opening');
    }),
    button('dbg-cine-midboss', t('debug.cine.midboss'), () => { C.unsee('midboss'); C.play('midboss'); }));
  row(cineSec,
    button('dbg-cine-sov', t('debug.cine.sovereign'), () => { C.unsee('sovereign'); B.debugGoto('sovereign'); game.debugTeleport(0, -125); refresh(); }),
    button('dbg-cine-ending', t('debug.cine.ending'), () => { B.debugGoto('sovereign'); B.debugKill('sovereign'); refresh(); }));

  // ---------------------------------------------------------------- ecosystem
  const ecoSec = section(panel, t('debug.sec.eco'), 'dbg-eco');
  const ecoSum = h('p', { id: 'dbg-eco-summary' });
  const ecoList = h('ul', { id: 'dbg-eco-list', class: 'dbg-list' });
  ecoSec.append(ecoSum, ecoList);

  // ---------------------------------------------------------------- animation
  const animSec = section(panel, t('debug.sec.anim'), 'dbg-anim');
  const clipSel = select('dbg-clip-select', t('debug.sec.anim'), ANIM_CLIPS.map((c): [string, string] => [c.id, c.label]));
  row(animSec, clipSel,
    button('dbg-clip-play', t('debug.anim.play'), () => { game.debug.clip = { id: clipSel.value, t: 0 }; refresh(); }),
    button('dbg-clip-stop', t('debug.anim.stop'), () => { game.debug.clip = null; refresh(); }));
  animSec.appendChild(h('p', { class: 'dbg-hint' }, t('debug.anim.note')));

  // ---------------------------------------------------------------- helpers
  function aimDir(): THREE.Vector3 {
    const p = game.player;
    const d = new THREE.Vector3(game.aimPoint.x - p.pos.x, 0, game.aimPoint.z - p.pos.z);
    if (d.lengthSq() < 0.01) d.set(0, 0, 1);
    return d.normalize();
  }

  // ---------------------------------------------------------------- refresh (4 Hz while open)
  let frames = 0;
  let fpsT = performance.now();
  let fps = 0;
  const countFrame = () => {
    frames++;
    if (!panel.hidden) requestAnimationFrame(countFrame);
  };

  function refresh() {
    const p = game.player;
    const now = performance.now();
    if (now - fpsT > 400) { fps = (frames * 1000) / (now - fpsT); frames = 0; fpsT = now; }
    fields.fps.textContent = fmt(fps, 0);
    fields.dur.textContent = `${fmt(p.durability)} / ${max}${p.alive ? '' : ` (${t('debug.st.dead')})`}`;
    fields.bat.textContent = `${fmt(p.battery)} / ${p.batteryMax}`;
    fields.steel.textContent = `${fmt(p.rig.armor.armor(), 0)} (${p.rig.armor.plateCount().present}/${p.rig.armor.plateCount().total})`;
    fields.upkeep.textContent = t('debug.st.perSec', { upkeep: fmt(p.upkeep, 3), drain: fmt(p.drainRate, 3) });
    for (const s of SLOTS) {
      const id = p.loadout[s];
      fields[`slot-${s}`].textContent = id ? `${partName(id)} (${id})` : t('debug.none');
    }
    const held = (['armL', 'armR'] as const).filter((s) => p.held[s]).map((s) => `${slotLabel(s)}: ${partName(p.held[s]!)}`);
    fields.held.textContent = held.length ? held.join(', ') : t('debug.none');
    const rig = p.rig;
    fields.legs.textContent = rig.legsKind;
    const a = rig.action;
    fields.action.textContent = `${a.kind}${a.slot ? ` [${a.slot}]` : ''} ${fmt(a.progress * 100, 0)}%`;
    const clip = game.debug.clip;
    fields.clip.textContent = clip ? `${ANIM_CLIPS.find((c) => c.id === clip.id)?.label ?? clip.id} · ${fmt(clip.t, 2)}s` : t('debug.none');
    fields.armor.textContent = game.debug.forceArmorStage !== null
      ? t('debug.st.armorForced', { stage: rig.damageStage }) : String(rig.damageStage);
    fields.camera.textContent = game.camera.preset.name;
    if (document.activeElement !== camSel) camSel.value = String(game.camera.presetIndex);
    const aliveNpc = game.enemies.filter((e) => e.alive).length;
    fields.npc.textContent = String(aliveNpc);
    const wrecks = game.wrecks.list;
    fields.wrecks.textContent = String(wrecks.length);
    const pr = game.progression;
    fields.region.textContent = !pr.isCampaign ? t('debug.st.testMap')
      : pr.regionIndex >= 0 ? `${pr.regionIndex} · ${t(`zone.${pr.regions[pr.regionIndex].id}`)}` : t('debug.st.between');
    deadNote.hidden = p.alive;
    toggles.forEach((b) => (b as HTMLButtonElement & { sync?: () => void }).sync?.());
    if (document.activeElement !== forceSel) forceSel.value = game.debug.forceArmorStage === null ? 'auto' : String(game.debug.forceArmorStage);
    buildRegions();

    // ecosystem / wrecks
    const withBat = wrecks.filter((w) => w.battery >= 0.5);
    const withScrap = wrecks.filter((w) => w.scrap > 0);
    const batSum = wrecks.reduce((s, w) => s + w.battery, 0);
    ecoSum.textContent = t('debug.eco.summary', { npc: aliveNpc, wrecks: wrecks.length, withBat: withBat.length, withScrap: withScrap.length, bat: fmt(batSum, 0) });
    const useful = wrecks.filter((w) => w.battery >= 0.5 || w.scrap > 0)
      .map((w) => ({ w, d: Math.hypot(w.pos.x - p.pos.x, w.pos.z - p.pos.z) }))
      .sort((x, y) => x.d - y.d);
    ecoList.replaceChildren(...useful.slice(0, 8).map(({ w, d }) =>
      h('li', {}, t('debug.eco.row', { name: enemyName(w.typeId), bat: fmt(w.battery, 0), scrap: w.scrap, dist: fmt(d, 0) }))));
    if (useful.length > 8) ecoList.appendChild(h('li', {}, t('debug.eco.more', { n: useful.length - 8 })));
  }

  // ---------------------------------------------------------------- open / close
  let timer = 0;
  function setOpen(open: boolean) {
    panel.hidden = !open;
    window.clearInterval(timer);
    if (open) {
      frames = 0;
      fpsT = performance.now();
      requestAnimationFrame(countFrame);
      syncEquip();
      refresh();
      timer = window.setInterval(refresh, 250);
    } else if (panel.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F2' || e.repeat) return;
    e.preventDefault();
    e.stopPropagation();
    setOpen(panel.hidden !== false);
  }, { capture: true });

  // dev handle for automated checks
  (window as unknown as { __debugPanel?: { open: (v: boolean) => void } }).__debugPanel = { open: setOpen };
}
