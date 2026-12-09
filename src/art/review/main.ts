import * as THREE from 'three';
import type { RigClip } from '../../robot/contract';
import { RobotRig, type RigMotion } from '../../robot/rig';
import type { ArmorZone, BackDrive, HeadKind, RobotLook, Stance } from '../../robot/contract';
import { ANIM_CLIPS, type AnimClip } from '../../robot/anim/clips';
import { PARTS } from '../../config/parts';
import { ENEMIES } from '../../config/enemies';
import { ROLE_LOOKS, lookFor } from '../../config/looks';
import { LIGHTING, type LightingPreset } from '../../config/lighting';
import { CAMERA_PRESETS } from '../../core/cameraRig';
import { enemyName, partName } from '../../i18n';
import { CSS } from './style';
import { ART, HYBRID_MODELS } from '../../config/art';
import { ReviewFx } from './fx';

/**
 * Phase 6 review page (art-preview.html): appearance AND animation of the REAL game rig.
 *
 * Everything is built through public APIs only: new RobotRig({ look }) with config/looks.ts,
 * rig.setPart / setHeld, rig.armor.forceStage / paint / setCoverage, rig.backDrive, rig.overdrive,
 * ANIM_CLIPS (robot/anim/clips.ts) and LIGHTING presets. So whatever the body / joint / tool modules
 * produce in the game is what this page shows.
 *
 * Phase 6.1:
 * - default camera = the game's 45° view; framing auto-fits the robots' real bounding boxes
 * - clips play in place (root motion is cancelled by a "treadmill" node) and keep the loadout
 * - a small effects sink shows debris / welds / sparks / smoke / overdrive arcs like the game
 * - capture presets (`?preset=tiers&capture=1` ...) lay several robots out for `npm run review:art`;
 *   `window.__review.ready` turns true once the scene has settled.
 *
 * Accessibility for automated browser review: every control is a real <button> / <select> with a
 * Korean label, aria-label, aria-pressed on toggles, stable ids (clip-walk, stage-2, ...) and a
 * role="status" region announcing the last change. Nothing requires playing the game.
 * This is a developer tool page: Korean labels live here rather than in the game's string table.
 */

// ------------------------------------------------------------------ data
type Mode = 'single' | 'heads' | 'legs' | 'weapons' | 'armorFrame' | 'stages' | 'lower' | 'mid' | 'upper' | 'custom';
type View = 'game' | 'front' | 'side' | 'back' | 'quarter' | 'backq';
type Light = 'legacy' | 'phase6' | 'split';
type ArmSlot = 'armL' | 'armR';
type SkinSlot = 'armL' | 'armR' | 'legs' | 'extra' | 'core';

interface RobotCfg {
  role: string; // 'player' or an ENEMIES id
  armL: string | null;
  armR: string | null;
  legs: string | null;
  extra: string | null;
  stage: number;
  head?: HeadKind;
  title: string;
  /** Phase 6.1 capture presets ------------------------------------------------ */
  note?: string;
  core?: string | null;
  /** Real damage (hp 0..1) instead of a forced stage. */
  hp?: number;
  coverage?: number;
  /** Part built with a donor role's look (colour inheritance). */
  skins?: Partial<Record<SkinSlot, string>>;
  /** Armour zones repainted with a donor role's look. */
  paint?: [ArmorZone[], string][];
  back?: Partial<BackDrive>;
  overdrive?: number;
  /** Per-robot clip (frozen at clipT when given). */
  clip?: string;
  clipT?: number;
  /** Per-robot driver replacing any clip (called every frame; must call rig.update). */
  live?: (rig: RobotRig, t: number, dt: number) => void;
  /** Extra space before this robot (groups). */
  gap?: number;
  /** Row (0 = front); capture presets with groups. */
  row?: number;
  /** Phase 10A: 'p9' = build this robot with the Phase 9 procedural models (side-by-side comparisons). */
  art?: 'p9' | 'all';
}

const PLAYER_COLORS = { bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 };
const HEADS: HeadKind[] = ['worker', 'raider', 'scavenger', 'warden', 'sentinel', 'lantern', 'heavy', 'hood', 'welder', 'brute', 'crest'];
const HEAD_LABEL: Record<HeadKind, string> = {
  worker: '범용 (플레이어)', raider: '레이더', scavenger: '스캐빈저', warden: '워든 (상층 경비)',
  sentinel: '센티널 (단안)', lantern: '랜턴 (정찰)', heavy: '중장',
  hood: '두건 (빈민가 주민)', welder: '용접 마스크 (정비공)', brute: '불량배', crest: '장식 볏 (상류 시민)',
};
const MODE_LABEL: Record<Mode, string> = {
  single: '단일 모델', heads: '역할 머리 비교', legs: '하체 비교', weapons: '무기 조합 비교',
  armorFrame: '장갑 vs 골격', stages: '손상 단계 0~4', lower: '하층 라인업', mid: '중층 라인업', upper: '상층 라인업', custom: '캡처 프리셋',
};
const VIEW_LABEL: Record<View, string> = {
  game: '게임 시점 45°', front: '정면', side: '측면 (왼쪽)', back: '후면', quarter: '쿼터뷰 45°', backq: '후면 쿼터',
};
const VIEW_YAW: Record<View, number> = { game: 0, front: 0, side: -90, back: 180, quarter: 35, backq: 145 };
const VIEW_ELEV: Record<View, number> = { game: 45, front: 8, side: 8, back: 8, quarter: 45, backq: 35 };
const LIGHT_LABEL: Record<Light, string> = { legacy: '기존 조명 (Phase 1~5)', phase6: 'Phase 6 조명', split: '좌우 비교 (기존 | Phase 6)' };
const STAGE_LABEL = ['0 · 완전 장갑', '1 · 어깨·가슴 외판 손실', '2 · 팔·다리 장갑 손실', '3 · 대부분 손실', '4 · 골격만'];
const SPEEDS: [string, number][] = [['025', 0.25], ['05', 0.5], ['1', 1], ['2', 2]];

const ARM_IDS = [...Object.values(PARTS).filter((p) => p.slotType === 'arm' && !p.held).map((p) => p.id), ...Object.values(PARTS).filter((p) => p.held).map((p) => p.id)];
const LEGS_IDS = Object.values(PARTS).filter((p) => p.slotType === 'legs').map((p) => p.id);
const EXTRA_IDS = Object.values(PARTS).filter((p) => p.slotType === 'extra').map((p) => p.id);
const CORE_IDS = Object.values(PARTS).filter((p) => p.slotType === 'core').map((p) => p.id);
const ROLE_IDS = ['player', ...Object.keys(ENEMIES)];
const roleName = (r: string) => (r === 'player' ? '플레이어' : enemyName(r));
const pName = (id: string | null) => (id ? partName(id) : '없음');
const has = (id: string) => !!PARTS[id];

// Game-size inset candidates: the game's real camera presets (45° = Phase 6.1 default).
const INSET_CANDIDATES = ['persp35', 'persp45', 'persp52', 'persp65'].map((key) => {
  const p = CAMERA_PRESETS.find((c) => c.key === key);
  return { pitch: p?.pitchDeg ?? 45, fov: p?.fov ?? 40, dist: p?.distance ?? 19 };
});
const INSET_TILE = 170;

const params = new URLSearchParams(location.search);
const CAPTURE = params.get('capture') === '1';
const CAP_HEAD = CAPTURE ? 72 : 0;

interface State {
  mode: Mode;
  role: string;
  armL: string;
  armR: string;
  legs: string;
  extra: string;
  core: string;
  stage: number;
  view: View;
  yaw: number;
  zoom: number;
  light: Light;
  inset: boolean;
  winH: number;
  clipId: string | null;
  playing: boolean;
  loop: boolean;
  speed: number;
  t: number;
  target: number;
  /** Phase 6.1: cancel clip root motion (walk in place). */
  inPlace: boolean;
  /** Phase 6.1: world effects (debris, welds, sparks, smoke). */
  fx: boolean;
  /** Capture presets: robots + framing band (fraction of the bounding box height). */
  custom: RobotCfg[];
  fitY: [number, number];
  caption: string;
}

const state: State = {
  mode: 'single', role: 'player', armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_biped', extra: '', core: '',
  stage: 0, view: 'game', yaw: 0, zoom: 1, light: 'phase6', inset: !CAPTURE, winH: 900,
  clipId: null, playing: true, loop: true, speed: 1, t: 0, target: 0, inPlace: true, fx: true,
  custom: [], fitY: [0, 1], caption: '',
};

// ------------------------------------------------------------------ DOM helpers
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

const pressSync: (() => void)[] = [];
/** A real <button>; `pressed` makes it a toggle with aria-pressed kept in sync by syncUi(). */
function btn(parent: HTMLElement, id: string, label: string, onClick: () => void, pressed?: () => boolean, aria?: string) {
  const b = el('button', { type: 'button', id, 'aria-label': aria ?? label }, label);
  b.addEventListener('click', () => { onClick(); syncUi(); });
  if (pressed) pressSync.push(() => b.setAttribute('aria-pressed', String(pressed())));
  parent.appendChild(b);
  return b;
}

function group(parent: HTMLElement, title: string, id: string) {
  const sec = el('section', { id, 'aria-label': title });
  sec.appendChild(el('h2', {}, title));
  const box = el('div', { class: 'btns' });
  sec.appendChild(box);
  parent.appendChild(sec);
  return { sec, box };
}

const selectSync: (() => void)[] = [];
function selectField(parent: HTMLElement, id: string, label: string, opts: [string, string][], get: () => string, set: (v: string) => void) {
  const lab = el('label', { class: 'field', for: id }, label);
  const s = el('select', { id, 'aria-label': label });
  for (const [v, txt] of opts) s.appendChild(el('option', { value: v }, txt));
  s.addEventListener('change', () => { set(s.value); syncUi(); });
  selectSync.push(() => { s.value = get(); });
  lab.appendChild(s);
  parent.appendChild(lab);
  return s;
}

// ------------------------------------------------------------------ page skeleton
const styleEl = document.createElement('style');
styleEl.textContent = CSS;
document.head.appendChild(styleEl);
document.title = 'POWER DIVIDE — Phase 6.1 외형·애니메이션 검수';
if (CAPTURE) document.body.classList.add('capture');
const app = document.getElementById('art-app')!;
app.innerHTML = `
  <aside id="ctrl" aria-label="검수 조작"><h1>POWER DIVIDE <span>Phase 6.1 외형·애니메이션 검수 (실제 게임 리그)</span></h1></aside>
  <main id="view" aria-label="미리보기">
    <header id="cap-head"><h1 id="cap-title"></h1><p id="cap-sub"></p></header>
    <div id="labels"></div>
    <dl id="readout" aria-label="현재 선택 정보"></dl>
    <div id="status" role="status" aria-live="polite"></div>
    <div id="inset-title"></div>
    <div id="inset" aria-label="게임 화면 실제 크기 미리보기"></div>
  </main>`;
const ctrl = document.getElementById('ctrl')!;
const viewEl = document.getElementById('view')!;
const labelsEl = document.getElementById('labels')!;
const readoutEl = document.getElementById('readout')!;
const statusEl = document.getElementById('status')!;
const insetEl = document.getElementById('inset')!;
const insetTitle = document.getElementById('inset-title')!;

function announce(msg: string) {
  statusEl.textContent = msg;
}

// ------------------------------------------------------------------ scene
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(CAPTURE ? 1 : Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;
viewEl.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15171a);
scene.fog = new THREE.Fog(0x15171a, 35, 90);
const hemi = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 80 });
sun.shadow.bias = -0.0005;
const fill = new THREE.DirectionalLight();
scene.add(hemi, sun, sun.target, fill, fill.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.95, metalness: 0.05 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(60, 60, 0x4a4c50, 0x34363a);
grid.position.y = 0.004;
scene.add(grid);
const fx = new ReviewFx(scene);

const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 300);
const gameCam = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 250);
const fillDir = new THREE.Vector3();

function applyLighting(L: LightingPreset, focus: THREE.Vector3) {
  hemi.color.setHex(L.hemiSky);
  hemi.groundColor.setHex(L.hemiGround);
  hemi.intensity = L.hemiIntensity;
  sun.color.setHex(L.sunColor);
  sun.intensity = L.sunIntensity;
  sun.position.set(focus.x + 12, 25, focus.z + 8);
  sun.target.position.set(focus.x, 0, focus.z);
  fill.color.setHex(L.fillColor);
  fill.intensity = L.fillIntensity;
  fill.visible = L.fillIntensity > 0;
  fillDir.set(...L.fillDir).normalize();
  fill.target.position.set(focus.x, 0, focus.z);
  fill.position.copy(fill.target.position).addScaledVector(fillDir, 20);
  sun.target.updateMatrixWorld();
  fill.target.updateMatrixWorld();
}

// ------------------------------------------------------------------ robots
interface Bot {
  cfg: RobotCfg;
  rig: RobotRig;
  /** position + view yaw */
  holder: THREE.Group;
  /** cancels clip root motion (walk in place) */
  tread: THREE.Group;
  scale: number;
  label: HTMLButtonElement;
  /** own clip time (per-robot clips / live drivers) */
  t: number;
  frozen: boolean;
  /** world-space bounds (grows while a clip plays; reset on rebuild / clip / view change) */
  box: THREE.Box3;
}
let bots: Bot[] = [];

const scaleOf = (role: string) => (role === 'player' ? 1 : ENEMIES[role]?.scale ?? 1);
const colorsOf = (role: string) => (role === 'player' || !ENEMIES[role] ? PLAYER_COLORS : ENEMIES[role]);
function lookOf(role: string): RobotLook {
  const c = colorsOf(role);
  return lookFor(role === 'player' ? null : role, c.bodyColor, c.eyeColor);
}

function applyLoadout(rig: RobotRig, cfg: RobotCfg) {
  const skin = (slot: SkinSlot) => (cfg.skins?.[slot] ? { look: lookOf(cfg.skins[slot]!) } : null);
  for (const slot of ['armL', 'armR'] as ArmSlot[]) {
    const id = cfg[slot];
    if (id && PARTS[id]?.held) {
      rig.setPart(slot, 'basic_arm', skin(slot));
      rig.setHeld(slot, id);
    } else {
      rig.setHeld(slot, null);
      rig.setPart(slot, id === 'stub' ? null : id, skin(slot));
    }
  }
  rig.setPart('extra', cfg.extra, skin('extra'));
  rig.setPart('legs', cfg.legs, skin('legs'));
  if (cfg.core !== undefined) rig.setPart('core', cfg.core, skin('core'));
  for (const [zones, donor] of cfg.paint ?? []) rig.armor.paint(zones, lookOf(donor));
  if (cfg.hp !== undefined) {
    rig.armor.forceStage(null);
    rig.setDamage(cfg.hp);
  } else rig.armor.forceStage(cfg.stage);
  if (cfg.coverage !== undefined) rig.armor.setCoverage(cfg.coverage);
  if (cfg.back) Object.assign(rig.backDrive, cfg.back);
  rig.overdrive = cfg.overdrive ?? 0;
}

const _box = new THREE.Box3();
const _size = new THREE.Vector3();

function buildBot(cfg: RobotCfg): Omit<Bot, 'label'> {
  const colors = colorsOf(cfg.role);
  const look = lookFor(cfg.role === 'player' ? null : cfg.role, colors.bodyColor, colors.eyeColor);
  if (cfg.head) look.head = cfg.head;
  const scale = scaleOf(cfg.role);
  // Phase 10A: a 'p9' robot is built with every hybrid switch off (parts too), then the switches return
  const prevArt = { ...ART.hybrid };
  if (cfg.art) for (const m of HYBRID_MODELS) ART.hybrid[m] = cfg.art === 'all';
  try {
    return buildBotInner(cfg, colors, look, scale);
  } finally { Object.assign(ART.hybrid, prevArt); }
}

function buildBotInner(cfg: RobotCfg, colors: { bodyColor: number; eyeColor: number }, look: RobotLook, scale: number): Omit<Bot, 'label'> {
  const rig = new RobotRig({ bodyColor: colors.bodyColor, eyeColor: colors.eyeColor, scale, look });
  rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const holder = new THREE.Group();
  const tread = new THREE.Group();
  holder.add(tread);
  tread.add(rig.root);
  scene.add(holder);
  rig.fx = state.fx ? fx : null;
  applyLoadout(rig, cfg);
  return { cfg, rig, holder, tread, scale, t: 0, frozen: false, box: new THREE.Box3() };
}

const selCfg = (over: Partial<RobotCfg> = {}): RobotCfg => ({
  role: state.role, armL: state.armL, armR: state.armR, legs: state.legs, extra: state.extra || null,
  ...(state.core ? { core: state.core } : {}),
  stage: state.stage, title: roleName(state.role), ...over,
});

function enemyCfg(id: string, over: Partial<RobotCfg> = {}): RobotCfg {
  const d = ENEMIES[id];
  return {
    role: id, armL: d.parts.armL ?? null, armR: d.parts.armR ?? null, legs: d.parts.legs ?? null, extra: d.parts.extra ?? null,
    ...(d.parts.core ? { core: d.parts.core } : {}),
    stage: state.stage, title: `${enemyName(id)} ×${d.scale}`, ...over,
  };
}

function lineup(): RobotCfg[] {
  switch (state.mode) {
    case 'single': return [selCfg()];
    case 'heads': return HEADS.map((h) => selCfg({ head: h, title: HEAD_LABEL[h] }));
    case 'legs': return LEGS_IDS.map((l) => selCfg({ legs: l, title: partName(l) }));
    case 'weapons': return ([['basic_arm', 'basic_arm'], ['hammer_arm', 'gun_arm'], ['laser_arm', 'blaster_arm'], ['scrap_plate', 'shield_arm'], ['stub', 'stub']] as [string, string][])
      .map(([l, r]) => selCfg({ armL: l, armR: r, title: `왼 ${partName(l)} / 오른 ${partName(r)}` }));
    case 'armorFrame': return [selCfg({ stage: 0, title: '완전 장갑 (단계 0)' }), selCfg({ stage: 4, title: '골격 (단계 4)' })];
    case 'stages': return [0, 1, 2, 3, 4].map((s) => selCfg({ stage: s, title: `단계 ${STAGE_LABEL[s]}` }));
    case 'lower':
    case 'mid':
    case 'upper': {
      const ids = Object.keys(ENEMIES).filter((id) => (ROLE_LOOKS[id]?.tier ?? 'lower') === state.mode);
      const list = ids.map((id) => enemyCfg(id));
      if (state.mode === 'lower') list.unshift({ ...selCfg({ role: 'player', armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_biped', extra: null }), title: '플레이어 (기본)' });
      return list;
    }
    case 'custom': return state.custom.map((c) => ({ ...c }));
  }
}

function disposeBots() {
  for (const b of bots) {
    clipOf(b)?.reset?.(b.rig);
    b.rig.dispose();
    b.holder.removeFromParent();
    b.label.remove();
  }
  bots = [];
  fx.clear();
}

/** Width (m) a robot needs in the row: its real bounding box (any yaw), plus a margin. */
function footprint(rig: RobotRig): number {
  rig.root.updateWorldMatrix(true, true);
  _box.setFromObject(rig.root).getSize(_size);
  return Math.max(_size.x, _size.z, 0.8) + 0.5;
}

function rebuild() {
  disposeBots();
  const cfgs = lineup();
  const built = cfgs.map((cfg) => buildBot(cfg));
  // place side by side by the real model size (large robots never overlap their neighbours);
  // capture presets may use several rows (row 0 in front, higher rows further back)
  const sizes = built.map((b) => footprint(b.rig));
  const rows = [...new Set(cfgs.map((c) => c.row ?? 0))].sort((a, b) => a - b);
  let z = 0;
  for (const r of rows) {
    const idx = built.map((_, i) => i).filter((i) => (cfgs[i].row ?? 0) === r);
    const gapOf = (k: number) => (k > 0 ? cfgs[idx[k]].gap ?? 0 : 0);
    const total = idx.reduce((a, i, k) => a + sizes[i] + gapOf(k), 0);
    const depth = Math.max(...idx.map((i) => sizes[i]));
    let x = -total / 2;
    idx.forEach((i, k) => {
      x += gapOf(k);
      built[i].holder.position.set(x + sizes[i] / 2, 0, z - depth / 2);
      x += sizes[i];
    });
    z -= depth + 1.2;
  }
  built.forEach((b, i) => {
    const cfg = b.cfg;
    const label = el('button', { type: 'button', class: 'rlabel', id: `robot-${i}`, 'aria-label': `로봇 선택: ${cfg.title}` }, cfg.title);
    if (cfg.note) label.appendChild(el('small', {}, cfg.note));
    label.addEventListener('click', () => { state.target = i; announce(`선택: ${cfg.title}`); syncUi(); });
    labelsEl.appendChild(label);
    bots.push({ ...b, label });
  });
  state.target = Math.max(0, Math.min(state.target, bots.length - 1));
  applyYaw();
  const clip = currentClip();
  for (const b of bots) {
    if (b.cfg.live) continue;
    const own = b.cfg.clip ? ANIM_CLIPS.find((c) => c.id === b.cfg.clip) : null;
    if (own) {
      own.setup?.(b.rig);
      if (b.cfg.clipT !== undefined) freezeAt(b, own, b.cfg.clipT);
    } else clip?.setup?.(b.rig);
  }
  resetFraming();
}

/** Plays a clip from 0 to t with a fixed step (deterministic still) and freezes the robot there. */
function freezeAt(b: Bot, clip: AnimClip, t: number) {
  const step = 1 / 60;
  let tt = 0;
  clip.step(b.rig, 0, step);
  while (tt + step <= t) {
    tt += step;
    b.rig.setCoreLevel(1);
    clip.step(b.rig, tt, step);
  }
  b.t = t;
  b.frozen = true;
  syncTread(b);
}

function applyYaw() {
  const yaw = THREE.MathUtils.degToRad(VIEW_YAW[state.view] + state.yaw);
  for (const b of bots) b.holder.rotation.y = yaw;
  resetFraming();
}

function applyStage() {
  const perBot = state.mode === 'armorFrame' || state.mode === 'stages' || state.mode === 'custom';
  for (const b of bots) {
    if (!perBot) b.cfg.stage = state.stage;
    if (b.cfg.hp === undefined) b.rig.armor.forceStage(b.cfg.stage);
  }
}

// ------------------------------------------------------------------ animation
function currentClip(): AnimClip | null {
  return state.clipId ? ANIM_CLIPS.find((c) => c.id === state.clipId) ?? null : null;
}

/** The clip a robot plays: its own (capture presets) or the page's selected clip. */
function clipOf(b: Bot): AnimClip | null {
  if (b.cfg.live) return null;
  if (b.cfg.clip) return ANIM_CLIPS.find((c) => c.id === b.cfg.clip) ?? null;
  return currentClip();
}

const followsPageClip = (b: Bot) => !b.cfg.live && !b.cfg.clip;

/** Switch clip: previous clip's reset(), restore the selected loadout, then the new clip's setup(). */
function selectClip(id: string | null) {
  const prev = currentClip();
  for (const b of bots) {
    if (!followsPageClip(b)) continue;
    prev?.reset?.(b.rig);
    applyLoadout(b.rig, b.cfg);
  }
  state.clipId = id;
  const clip = currentClip();
  state.t = 0;
  state.playing = true;
  if (clip) {
    state.loop = clip.loop;
    for (const b of bots) if (followsPageClip(b)) clip.setup?.(b.rig);
    announce(`애니메이션 재생: ${clip.label}`);
  } else announce('애니메이션 정지 (기본 자세)');
  fx.clear();
  resetFraming();
}

function restartClip() {
  const clip = currentClip();
  if (!clip) return;
  for (const b of bots) {
    if (!followsPageClip(b)) continue;
    clip.reset?.(b.rig);
    applyLoadout(b.rig, b.cfg);
    clip.setup?.(b.rig);
    clip.step(b.rig, 0, 0);
  }
  state.t = 0;
  state.playing = true;
  announce(`처음부터 재생: ${clip.label}`);
}

const IDLE: RigMotion = { speed: 0, speed01: 0, moveYaw: 0, aimYaw: 0 };

/** Walk in place: the treadmill node cancels the clip's root motion (the gait still sees it). */
function syncTread(b: Bot) {
  const p = b.rig.root.position;
  if (state.inPlace) b.tread.position.set(-p.x, 0, -p.z);
  else b.tread.position.set(0, 0, 0);
}

function stepAnimation(dt: number) {
  const clip = currentClip();
  let ended = false;
  if (clip && state.playing) {
    state.t += dt * state.speed;
    if (state.t > clip.duration) {
      if (state.loop) state.t %= clip.duration;
      else { state.t = clip.duration; ended = true; }
    }
  }
  const sdt = dt * state.speed;
  for (const b of bots) {
    if (b.frozen) continue;
    b.rig.setCoreLevel(1); // full battery, like a fresh game robot (the game drives this every frame)
    if (b.cfg.live) {
      b.t += sdt;
      b.cfg.live(b.rig, b.t, sdt);
    } else if (b.cfg.clip) {
      const own = clipOf(b);
      if (own) {
        b.t += sdt;
        own.step(b.rig, own.loop ? b.t % own.duration : Math.min(b.t, own.duration), sdt);
      }
    } else if (!clip) b.rig.update(dt, IDLE);
    else if (state.playing) clip.step(b.rig, state.t, sdt);
    syncTread(b);
  }
  if (ended) { state.playing = false; announce(`재생 완료: ${clip!.label}`); syncUi(); }
  fx.update(dt);
}

// ------------------------------------------------------------------ presets
interface Preset { id: string; label: string; apply: () => void; capture?: boolean; settle?: number }
const setLoadout = (role: string, armL: string, armR: string, legs: string, extra = '') => Object.assign(state, { role, armL, armR, legs, extra });

const P = (over: Partial<RobotCfg> & { title: string }): RobotCfg => ({
  role: 'player', armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_biped', extra: null, stage: 0, ...over,
});
const stillMotion = (ability: boolean): RigMotion => ({ speed: 0, speed01: 0, moveYaw: 0, aimYaw: 0, ability });

function custom(caption: string, view: View, cfgs: RobotCfg[], fitY: [number, number] = [0, 1]) {
  Object.assign(state, { mode: 'custom', view, custom: cfgs, fitY, caption, stage: 0, clipId: null });
}

/** Representative robots per campaign region (lower = junk yard, mid = industrial, upper = upper district). */
const TIERS: [string, string[]][] = [
  ['하층', ['scrapper', 'raider', 'scavenger', 'gunner']],
  ['중층', ['worker', 'rover', 'hopper', 'juggernaut']],
  ['상층', ['warden', 'sentinel', 'lancer', 'enforcer', 'guardian']],
];

const CORE_KO: Record<string, string> = {
  core_junk: '고철 코어', core_common: '표준 코어', core_industrial: '산업용 코어', core_military: '군용 코어', core_warlord: '워로드 코어',
};

const BACKS: [string, string, Partial<BackDrive>, string][] = [
  ['back_autogun', '어깨 자동포', { yaw: 0.5, deploy: 1, since: 0.03 }, '조준·사격'],
  ['back_shield', '등 방패 암', { yaw: -0.7, deploy: 1 }, '전개(측면 방어)'],
  ['back_maint', '정비 보조팔', { deploy: 1, work: 0.5 }, '전개·용접'],
  ['back_harpoon', '작살 발사기', { yaw: 0.3, deploy: 1, out: true }, '발사(작살 나감)'],
];

/** Phase 7 social roles (outfits) and the stance each one shows by default in the review page. */
const SOCIAL: [string, Stance][] = [['resident', 'relaxed'], ['mechanic', 'work'], ['thug', 'aggressive'], ['vigilante', 'neutral'], ['laborer', 'carry'], ['citizen', 'chat']];
const STANCE_KO: Record<Stance, string> = {
  neutral: '기본', relaxed: '느긋함', aggressive: '공격적', threaten: '위협', cower: '움츠림', work: '작업(줍기)',
  weld: '용접', carry: '운반', fitPlate: '장갑판 맞추기', chat: '대화',
};
/** Live driver: holds a stance (re-applies the arm drives every frame like the game's NPC code). */
const stanceLive = (st: Stance) => (rig: RobotRig, _t: number, dt: number) => {
  rig.stance = st;
  rig.update(dt, IDLE);
  rig.setArmAngle('armL', rig.getArmAngle('armL'));
  rig.setArmAngle('armR', rig.getArmAngle('armR'));
};

const PRESETS: Preset[] = [
  { id: 'preset-player', label: '플레이어 기본', apply: () => { setLoadout('player', 'basic_arm', 'basic_arm', 'legs_biped'); Object.assign(state, { mode: 'single', stage: 0, view: 'game' }); } },
  { id: 'preset-hammer-cannon', label: '해머+기관포 궤도', apply: () => { setLoadout('player', 'hammer_arm', 'blaster_arm', 'legs_tracked'); Object.assign(state, { mode: 'single', view: 'quarter' }); } },
  { id: 'preset-shield-rivet', label: '방패+리벳건 경비', apply: () => { setLoadout('warden', 'shield_arm', 'gun_arm', 'legs_biped'); Object.assign(state, { mode: 'single', view: 'quarter' }); } },
  { id: 'preset-armor-frame', label: '장갑 vs 골격', apply: () => { Object.assign(state, { mode: 'armorFrame', view: 'front' }); } },
  { id: 'preset-stages', label: '손상 단계 전체', apply: () => { Object.assign(state, { mode: 'stages', view: 'front' }); } },
  { id: 'preset-lineup', label: '역할 라인업 (하층)', apply: () => { Object.assign(state, { mode: 'lower', view: 'quarter', stage: 0 }); } },
  { id: 'preset-lineup-mid', label: '역할 라인업 (중층)', apply: () => { Object.assign(state, { mode: 'mid', view: 'quarter', stage: 0 }); } },
  { id: 'preset-lineup-upper', label: '역할 라인업 (상층)', apply: () => { Object.assign(state, { mode: 'upper', view: 'quarter', stage: 0 }); } },
  { id: 'preset-heads', label: '역할 머리 비교', apply: () => { setLoadout('player', 'basic_arm', 'basic_arm', 'legs_biped'); Object.assign(state, { mode: 'heads', view: 'front', stage: 0 }); } },

  // ---- Phase 6.1 capture presets (npm run review:art); also usable interactively
  {
    id: 'preset-tiers', label: '[캡처] 티어 비교', capture: true,
    apply: () => custom('티어 비교 — 하층 / 중층 / 상층 대표 로봇 (게임 45° 시점, 실제 크기 비율)', 'game',
      TIERS.flatMap(([tier, ids], gi) => ids.filter((id) => ENEMIES[id]).map((id, i) => enemyCfg(id, { stage: 0, title: `${tier} · ${enemyName(id)}`, note: `×${ENEMIES[id].scale}`, row: gi, gap: i > 0 ? 0.3 : 0 })))),
  },
  {
    id: 'preset-lowerbody', label: '[캡처] 하체 비교', capture: true,
    apply: () => custom('하체 비교 — 보행 / 캐터필러 / 추진기 / 바퀴 (같은 상체)', 'quarter',
      ['legs_biped', 'legs_tracked', 'legs_thruster', 'legs_wheeled'].filter(has).map((l) => P({ legs: l, title: partName(l) }))),
  },
  {
    id: 'preset-damage', label: '[캡처] 손상 단계', capture: true, settle: 3,
    apply: () => custom('손상 단계 — 완전 장갑 → 외판 손실 → 골격 노출 → 스파크·연기', 'game', [
      P({ stage: 0, title: '단계 0', note: '완전 장갑' }),
      P({ stage: 1, title: '단계 1', note: '어깨·가슴 외판 손실' }),
      P({ stage: 2, title: '단계 2', note: '팔·다리 장갑 손실' }),
      P({ stage: 3, title: '단계 3', note: '대부분 손실 · 간헐 스파크' }),
      P({ stage: 4, title: '단계 4', note: '골격만 · 스파크·연기·코어 깜빡임' }),
    ]),
  },
  {
    id: 'preset-parts', label: '[캡처] 파츠 조합', capture: true,
    apply: () => custom('파츠 조합 — 좌우 다른 무기 · 등 부착물 · 하체 혼합', 'game', [
      P({ armL: 'gun_arm', armR: 'hammer_arm', legs: 'legs_tracked', title: '리벳건 / 해머', note: '캐터필러' }),
      P({ armL: 'shield_arm', armR: 'laser_arm', legs: 'legs_wheeled', extra: 'back_autogun', title: '방패 / 레이저', note: '바퀴 · 어깨 자동포' }),
      P({ armL: 'mg_arm', armR: 'blaster_arm', legs: 'legs_thruster', extra: 'back_harpoon', title: '기관총 / 기관포', note: '추진기 · 작살' }),
      P({ armL: 'scrap_plate', armR: 'gun_arm', extra: 'back_shield', title: '철판(쥠) / 리벳건', note: '보행 · 등 방패 암' }),
      P({ armL: 'hammer_arm', armR: 'hammer_arm', legs: 'legs_tracked', extra: 'back_maint', title: '해머 / 해머', note: '캐터필러 · 정비 보조팔' }),
      P({ armL: 'stub', armR: 'blaster_arm', legs: 'legs_wheeled', core: 'core_military', title: '빈 소켓 / 기관포', note: '바퀴 · 군용 코어' }),
    ].map((c, i) => ({ ...c, row: i < 3 ? 0 : 1 })).filter((c) => [c.armL, c.armR, c.legs, c.extra, c.core].every((id) => !id || id === 'stub' || has(id)))),
  },
  {
    id: 'preset-anim', label: '[캡처] 애니메이션 상태', capture: true,
    apply: () => {
      const base = { armL: 'gun_arm', armR: 'basic_arm' };
      let ROW = 0;
      custom('애니메이션 상태 — 실제 클립의 한 순간 (고정 시간 정지 화면)', 'quarter', [
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'idle', clipT: 1.0, title: '대기' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'walk', clipT: 0.62, title: '보행', note: '제자리 보행' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'hammer', clipT: 0.5, title: '해머 공격', note: '내려치기 직전' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'gun', clipT: 0.47, title: '리벳건 사격', note: '반동' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'graftArm', clipT: 2.1, title: '팔 이식', note: '오른팔에 해머 장착 중' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'graftLegs', clipT: 2.4, title: '하체 이식', note: '캐터필러 조립 중' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'repair', clipT: 1.9, title: '수리', note: '장갑 용접 복원 중' }),
        P({ ...base, row: ROW++ < 4 ? 0 : 1, clip: 'salvage', clipT: 1.6, title: '잔해 조사', note: '무릎 꿇기' }),
      ]);
    },
  },
  {
    id: 'preset-back', label: '[캡처] 등 부착물', capture: true, settle: 2.5,
    apply: () => custom('등 부착물 — 앞줄: 작동 상태 / 뒷줄: 접힌 상태 (후면 쿼터 시점, rig.backDrive 구동)', 'backq',
      BACKS.filter(([id]) => has(id)).flatMap(([id, name, drive, what], i) => [
        P({ extra: id, title: name, note: '접힘', row: 1, gap: i > 0 ? 0.4 : 0 }),
        P({
          extra: id, title: name, note: what, row: 0, gap: i > 0 ? 0.4 : 0,
          live: (rig, t, dt) => {
            Object.assign(rig.backDrive, drive);
            if (drive.since !== undefined) rig.backDrive.since = (t % 0.6) < 0.3 ? drive.since : 0.3;
            if (drive.work !== undefined) rig.backDrive.work = (t * 0.6) % 1;
            rig.update(dt, IDLE);
          },
        }),
      ])),
  },
  {
    id: 'preset-cores', label: '[캡처] 코어 비교', capture: true,
    apply: () => custom('코어 비교 — 고철 / 표준 / 산업 / 군용 / 워로드 (가슴 확대)', 'front',
      CORE_IDS.map((id) => P({ core: id, title: CORE_KO[id] ?? partName(id) })), [0.42, 1]),
  },
  {
    id: 'preset-inherit', label: '[캡처] 장갑 색 상속', capture: true,
    apply: () => custom('장갑·파츠 색 상속 — 가운데 플레이어의 파츠·장갑은 양옆 기증 로봇의 색을 그대로 가져옴', 'game', [
      enemyCfg('raider', { stage: 0, title: '기증: 레이더', note: '→ 어깨 장갑' }),
      enemyCfg('warden', { stage: 0, title: '기증: 워든', note: '→ 가슴 장갑 · 왼팔 방패' }),
      P({
        armL: 'shield_arm', armR: 'hammer_arm', legs: 'legs_wheeled', title: '플레이어 (혼합)', note: '어깨=레이더 · 가슴=워든 · 해머=저거넛 · 바퀴=스캐빈저', gap: 0.6,
        skins: { armL: 'warden', armR: 'juggernaut', legs: 'scavenger' },
        paint: [[['shoulder'], 'raider'], [['chestOuter', 'chest'], 'warden']],
      }),
      enemyCfg('juggernaut', { stage: 0, title: '기증: 저거넛', note: '→ 오른팔 해머', gap: 0.6 }),
      enemyCfg('scavenger', { stage: 0, title: '기증: 스캐빈저', note: '→ 바퀴 하체' }),
    ].filter((c) => !!ENEMIES[c.role] || c.role === 'player')),
  },
  {
    id: 'preset-overdrive', label: '[캡처] 오버드라이브', capture: true, settle: 2.5,
    apply: () => custom('오버드라이브 — 0 / 0.5 / 1 (코어 과열 발광 · 관절 아크 · 배기)', 'game', [0, 0.5, 1].map((v) => P({
      armL: 'gun_arm', armR: 'hammer_arm', title: `오버드라이브 ${v}`, note: v === 0 ? '평상시' : v < 1 ? '중간' : '최대',
      live: (rig, _t, dt) => { rig.overdrive = v; rig.setCoreLevel(1); rig.update(dt, stillMotion(v > 0)); },
    }))),
  },

  // ---- Phase 7 art pass
  {
    id: 'preset-social', label: '[캡처] Phase 7 사회 역할 (의상·자세)', capture: true, settle: 2.5,
    apply: () => custom('Phase 7 사회 역할 — 주민 / 정비공 / 불량배 / 자경단 / 노동자 / 상층 시민 (의상 + 기본 자세, 게임 45° 시점)', 'game',
      SOCIAL.filter(([id]) => ENEMIES[id]).map(([id, st], i) => enemyCfg(id, { stage: 0, title: enemyName(id), note: `${STANCE_KO[st]} · ×${ENEMIES[id].scale}`, gap: i > 0 ? 0.35 : 0, live: stanceLive(st) }))),
  },
  {
    id: 'preset-stances', label: '[캡처] Phase 7 자세 (stance)', capture: true, settle: 3,
    apply: () => custom('Phase 7 자세 — 앞줄: 불량배·주민 / 뒷줄: 정비공 작업 (rig.stance, 반복 동작의 한 순간)', 'game', ([
      ['thug', 'aggressive', 0], ['thug', 'threaten', 0], ['resident', 'relaxed', 0], ['resident', 'chat', 0], ['resident', 'cower', 0],
      ['mechanic', 'work', 1], ['mechanic', 'weld', 1], ['mechanic', 'carry', 1], ['mechanic', 'fitPlate', 1],
    ] as [string, Stance, number][]).filter(([id]) => ENEMIES[id]).map(([id, st, row], i) => enemyCfg(id, {
      stage: 0, title: STANCE_KO[st], note: enemyName(id), row, gap: i > 0 ? 0.35 : 0, live: stanceLive(st),
    }))),
  },
  {
    id: 'preset-frame-tiers', label: '[캡처] 티어별 장갑 vs 골격', capture: true,
    apply: () => custom('티어별 완전 장갑 vs 골격 — 하층 고철꾼 / 중층 작업 로봇(2족) / 상층 경비병 (실루엣 차이)', 'quarter', ([
      ['scrapper', '하층'], ['worker', '중층'], ['warden', '상층'],
    ] as [string, string][]).filter(([id]) => ENEMIES[id]).flatMap(([id, tier], i) => [
      enemyCfg(id, { legs: 'legs_biped', extra: null, stage: 0, title: `${tier} · 완전 장갑`, gap: i > 0 ? 0.8 : 0 }),
      enemyCfg(id, { legs: 'legs_biped', extra: null, stage: 4, title: `${tier} · 골격` }),
    ])),
  },
  {
    id: 'preset-heads7', label: '[캡처] Phase 7 머리 (티어별)', capture: true,
    apply: () => custom('Phase 7 머리 — 신규 4종(두건·용접 마스크·불량배·장식 볏) + 기존 7종, 각 역할의 실제 티어 색', 'front',
      ([['resident', 'hood'], ['mechanic', 'welder'], ['thug', 'brute'], ['citizen', 'crest'], ['scrapper', 'worker'], ['raider', 'raider'], ['scavenger', 'scavenger'],
        ['warden', 'warden'], ['sentinel', 'sentinel'], ['hopper', 'lantern'], ['juggernaut', 'heavy']] as [string, HeadKind][])
        .filter(([id]) => ENEMIES[id]).map(([id, h], i) => enemyCfg(id, { legs: 'legs_biped', extra: null, armL: 'basic_arm', armR: 'basic_arm', head: h, stage: 0, title: HEAD_LABEL[h], gap: i === 4 ? 0.6 : 0 })), [0.55, 1]),
  },

  // ---- Phase 8 bosses (npm run review:8): real boss rigs, named clips frozen at one moment
  {
    id: 'preset-p8-midboss', label: '[캡처] Phase 8 숙청대장 (정면·측면·후면·45°)', capture: true, settle: 2.5,
    apply: () => custom('숙청대장(중간 보스) — 정면 / 측면 / 후면 / 45° (실제 게임 리그, 거대 해머·중화기·어깨포)', 'front',
      VIEWS4.map(([deg, name], i) => enemyCfg('purge_captain', { stage: 0, title: name, note: '×' + ENEMIES.purge_captain.scale, gap: i > 0 ? 0.5 : 0, live: posed(deg) }))),
  },
  {
    id: 'preset-p8-midboss-damage', label: '[캡처] Phase 8 숙청대장 손상 단계', capture: true, settle: 2.5,
    apply: () => custom('숙청대장 손상 단계 — 장갑 온전(1단계) → 장갑 손실·내부 노출(2단계) → 골격·광폭(3단계)', 'quarter', [
      enemyCfg('purge_captain', { coverage: 1, title: '1단계 · 장갑 온전', note: '장갑 100%', live: posed(0) }),
      enemyCfg('purge_captain', { coverage: 0.5, title: '2단계 · 노출', note: '장갑 ≈50%', gap: 0.5, live: posed(0) }),
      enemyCfg('purge_captain', { coverage: 0.08, title: '3단계 · 광폭', note: '장갑 ≈0% · 과열 발광', gap: 0.5, live: posed(0, (rig) => { rig.overdrive = 1; }) }),
    ]),
  },
  {
    id: 'preset-p8-midboss-attacks', label: '[캡처] Phase 8 숙청대장 공격 자세', capture: true, settle: 2.5,
    apply: () => custom('숙청대장 공격 — 이름 있는 클립의 한 순간 (rig.clip: 내려찍기 / 휩쓸기 / 돌진 / 사격 / 포효)', 'quarter', ([
      ['slam', 'wind', 1, 0, '내려찍기 · 예고(머리 위)'], ['slam', 'strike', 0.9, 0, '내려찍기 · 타격'], ['sweep', 'wind', 1, 1, '휩쓸기 · 예고'],
      ['sweep', 'strike', 0.6, 1, '휩쓸기 · 타격'], ['charge', 'wind', 1, 0, '돌진 · 예고'], ['fire', 'strike', 0.3, 0, '중화기 사격'], ['roar', 'strike', 0.6, 0, '광폭 포효'],
    ] as [string, RigClip['phase'], number, number, string][]).map(([name, phase, k, dir, title], i) => enemyCfg('purge_captain', {
      stage: 0, title, row: i < 4 ? 0 : 1, gap: i % 4 ? 0.4 : 0, live: posed(0, (rig) => { rig.clip = { name, phase, k, dir }; }),
    }))),
  },
  {
    id: 'preset-p8-royal', label: '[캡처] Phase 8 근위대', capture: true, settle: 2.5,
    apply: () => custom('근위대 — 정면 / 측면 / 후면 / 45° (흰색·은색 전용 모델, 빔 창·볼트 발사기)', 'front',
      VIEWS4.map(([deg, name], i) => enemyCfg('royal_guard', { stage: 0, title: name, gap: i > 0 ? 0.4 : 0, live: posed(deg) }))),
  },
  {
    id: 'preset-p8-sovereign', label: '[캡처] Phase 8 군주 (정면·측면·후면·45°)', capture: true, settle: 2.5,
    apply: () => custom('군주(최종 보스) — 정면 / 측면 / 후면 / 45° (외투 벗은 전투 상태)', 'front',
      VIEWS4.map(([deg, name], i) => enemyCfg('sovereign', { stage: 0, title: name, gap: i > 0 ? 0.4 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = 0; }) }))),
  },
  {
    id: 'preset-p8-coat', label: '[캡처] Phase 8 군주 외투 비교', capture: true, settle: 2.5,
    apply: () => custom('군주 외투 — 외투 착용(등장) / 벗은 상태(전투), 정면과 후면', 'front', ([
      [1, 0, '외투 착용 · 정면'], [1, 180, '외투 착용 · 후면'], [0, 0, '외투 벗음 · 정면'], [0, 180, '외투 벗음 · 후면'],
    ] as [number, number, string][]).map(([coat, deg, title], i) => enemyCfg('sovereign', { stage: 0, title, gap: i === 2 ? 0.9 : i ? 0.4 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = coat; }) }))),
  },
  {
    id: 'preset-p8-sovereign-attacks', label: '[캡처] Phase 8 군주 공격 자세', capture: true, settle: 2.5,
    apply: () => custom('군주 공격 — 이름 있는 클립의 한 순간 (rig.clip)', 'quarter', ([
      ['shed', 'strike', 0.5, 0, '외투 벗기', 1], ['stance', 'strike', 1, 0, '전투 자세', 0], ['palm', 'strike', 0.5, 0, '손바닥 빔', 0], ['sweepBeam', 'wind', 1, 1, '휩쓸기 빔 · 예고', 0],
      ['volley', 'strike', 0.5, 0, '에너지 볼트 연사', 0], ['charge', 'wind', 0.8, 0, '충전 빔 · 모으기', 0], ['charge', 'strike', 0.4, 0, '충전 빔 · 발사', 0], ['strike', 'strike', 0.5, 0, '근접 에너지 베기', 0],
    ] as [string, RigClip['phase'], number, number, string, number][]).map(([name, phase, k, dir, title, coat], i) => enemyCfg('sovereign', {
      stage: 0, title, row: i < 4 ? 0 : 1, gap: i % 4 ? 0.4 : 0, live: posed(0, (rig) => { rig.bodyState.coat = coat; rig.clip = { name, phase, k, dir }; }),
    }))),
  },
  {
    id: 'preset-p8-scale', label: '[캡처] Phase 8 보스 크기 비교', capture: true, settle: 2.5,
    apply: () => custom('크기 비교 — 플레이어 / 상층 경비 / 근위대 / 군주 / 숙청대장 (실제 게임 배율)', 'front', [
      P({ title: '플레이어', note: '×1', live: posed(0) }),
      ...(['warden', 'royal_guard', 'sovereign', 'purge_captain'] as const).filter((id) => ENEMIES[id]).map((id) => enemyCfg(id, {
        stage: 0, gap: 0.4, note: '×' + ENEMIES[id].scale, live: posed(0, id === 'sovereign' ? (rig) => { rig.bodyState.coat = 0; } : undefined),
      })),
    ]),
  },
  // ---- Phase 9 A presets (general robot art overhaul: tiers, core protection, heads, lower bodies)
  ...(() => {
    const TIER_SET: [string, string][] = [['player', '플레이어'], ['scrapper', '하층 고철꾼'], ['mechanic', '하층 정비공'], ['resident', '하층 주민'],
      ['worker', '중층 작업'], ['laborer', '중층 노동자'], ['warden', '상층 경비'], ['sentinel', '상층 감시']];
    const tierBots = (over: Partial<RobotCfg> = {}) => TIER_SET.filter(([id]) => id === 'player' || ENEMIES[id]).map(([id, name], i) => (id === 'player'
      ? P({ title: name, note: '×1', live: posed(0), ...over })
      : enemyCfg(id, { legs: 'legs_biped', extra: null, stage: 0, title: name, note: '×' + ENEMIES[id].scale, gap: i > 0 ? 0.25 : 0, live: posed(0), ...over })));
    const STG = ['0 완전', '1 외판 손실', '2 팔다리 손실', '3 가슴 손실', '4 골격'];
    const coreRow = (id: string, name: string): RobotCfg[] => [0, 1, 2, 3, 4].map((s) => (id === 'player'
      ? P({ stage: s, title: `${name} · ${STG[s]}`, gap: s ? 0.25 : 0, live: posed(0) })
      : enemyCfg(id, { legs: 'legs_biped', extra: null, stage: s, title: `${name} · ${STG[s]}`, gap: s ? 0.25 : 0, live: posed(0) })));
    // player growth: real plate mode (game start coverage), then real chest modules salvaged from donor rigs are attached
    const grown = new WeakSet<RobotRig>();
    const grow = (donors: string[]) => (rig: RobotRig, _t: number, dt: number) => {
      if (!grown.has(rig)) {
        grown.add(rig);
        rig.armor.armorBudget = 80;
        rig.armor.enablePlates();
        rig.armor.setCoverage(0.15);
        for (const id of donors) {
          const c = colorsOf(id);
          const d = new RobotRig({ bodyColor: c.bodyColor, eyeColor: c.eyeColor, look: lookOf(id) });
          d.armor.armorBudget = 60;
          d.armor.enablePlates();
          const at: THREE.Vector3[] = [];
          for (const info of d.armor.salvageModule((z) => (z === 'chest' ? 1 : 0), at)) rig.armor.attach(info, null, null, false);
          d.dispose();
        }
      }
      rig.update(dt, IDLE);
    };
    const smile = (k: number, roll: number) => (rig: RobotRig, _t: number, dt: number) => { rig.expr.smile = k; rig.expr.headRoll = roll; rig.update(dt, IDLE); };
    const HEAD_SET: [string, string][] = [['scrapper', '고철꾼'], ['player', '플레이어'], ['resident', '주민'], ['mechanic', '정비공'], ['thug', '불량배'], ['raider', '레이더'],
      ['scavenger', '스캐빈저'], ['worker', '중층 작업'], ['laborer', '노동자'], ['juggernaut', '중장'], ['warden', '상층 경비'], ['sentinel', '상층 감시'], ['citizen', '상층 시민']];
    const presets: Preset[] = [
      { id: 'preset-p9a-tiers', label: '[캡처] Phase 9 티어 대표 (정면)', capture: true, settle: 2,
        apply: () => custom('Phase 9 티어 대표 모델 — 하층(노출 코어·고철) / 중층(산업 프레임) / 상층(층진 장갑) · 정면', 'front', tierBots()) },
      { id: 'preset-p9a-tiers-q', label: '[캡처] Phase 9 티어 대표 (45°)', capture: true, settle: 2,
        apply: () => custom('Phase 9 티어 대표 모델 — 게임 45° 시점', 'game', tierBots()) },
      { id: 'preset-p9a-tiers-side', label: '[캡처] Phase 9 티어 대표 (측면)', capture: true, settle: 2,
        apply: () => custom('Phase 9 티어 대표 모델 — 측면', 'side', tierBots()) },
      { id: 'preset-p9a-core-l', label: '[캡처] Phase 9 코어 보호 · 하층', capture: true, settle: 2,
        apply: () => custom('코어 보호 — 하층 고철꾼: 손상 단계 0~4 (코어 노출 + 임시 고철판)', 'front', coreRow('scrapper', '하층'), [0.3, 1]) },
      { id: 'preset-p9a-core-m', label: '[캡처] Phase 9 코어 보호 · 중층', capture: true, settle: 2,
        apply: () => custom('코어 보호 — 중층 작업 로봇: 손상 단계 0~4 (산업 프레임 · 판 사이 빛)', 'front', coreRow('worker', '중층'), [0.3, 1]) },
      { id: 'preset-p9a-core-u', label: '[캡처] Phase 9 코어 보호 · 상층', capture: true, settle: 2,
        apply: () => custom('코어 보호 — 상층 경비: 손상 단계 0~4 (층진 흉갑 · 이음새 빛)', 'front', coreRow('warden', '상층'), [0.3, 1]) },
      { id: 'preset-p9a-growth', label: '[캡처] Phase 9 플레이어 코어 보호 성장', capture: true, settle: 2,
        apply: () => custom('플레이어 성장 — 시작(코어 노출) → 하층/중층/상층 잔해의 가슴 모듈을 실제로 회수·용접 (기증자 색 유지)', 'front', [
          P({ title: '시작', note: '장갑 15%', live: grow([]) }),
          P({ title: '+ 고철꾼 가슴', gap: 0.3, live: grow(['scrapper']) }),
          P({ title: '+ 작업 로봇 가슴', gap: 0.3, live: grow(['worker']) }),
          P({ title: '+ 경비 가슴', gap: 0.3, live: grow(['warden']) }),
        ], [0.3, 1]) },
      { id: 'preset-p9a-heads', label: '[캡처] Phase 9 역할 머리', capture: true, settle: 2,
        apply: () => custom('Phase 9 역할 머리 — 하층 / 중층 / 상층 역할별 다른 머리·시각 센서', 'front',
          HEAD_SET.filter(([id]) => id === 'player' || ENEMIES[id]).map(([id, name], i) => (id === 'player' ? P({ title: name, gap: 0.15, live: posed(0) })
            : enemyCfg(id, { legs: 'legs_biped', extra: null, armL: 'basic_arm', armR: 'basic_arm', stage: 0, title: name, gap: i ? 0.15 : 0, live: posed(0) }))), [0.6, 1]) },
      { id: 'preset-p9a-heads-q', label: '[캡처] Phase 9 역할 머리 (45°)', capture: true, settle: 2,
        apply: () => custom('Phase 9 역할 머리 — 게임 45° 시점', 'quarter',
          HEAD_SET.filter(([id]) => id === 'player' || ENEMIES[id]).map(([id, name], i) => (id === 'player' ? P({ title: name, gap: 0.15, live: posed(0) })
            : enemyCfg(id, { legs: 'legs_biped', extra: null, armL: 'basic_arm', armR: 'basic_arm', stage: 0, title: name, gap: i ? 0.15 : 0, live: posed(0) }))), [0.55, 1]) },
      ...([['a', 0, 7], ['b', 7, 99]] as [string, number, number][]).map(([s, from, to]) => ({
        id: `preset-p9a-heads-${s}`, label: `[캡처] Phase 9 역할 머리 근접 ${s.toUpperCase()}`, capture: true, settle: 2,
        apply: () => custom('Phase 9 역할 머리 근접 — 상반신 (45° 위)', 'quarter',
          HEAD_SET.filter(([id]) => id === 'player' || ENEMIES[id]).slice(from, to).map(([id, name], i) => (id === 'player' ? P({ title: name, gap: i ? 0.1 : 0, live: posed(0) })
            : enemyCfg(id, { legs: 'legs_biped', extra: null, armL: 'basic_arm', armR: 'basic_arm', stage: 0, title: name, gap: i ? 0.1 : 0, live: posed(0) }))), [0.72, 1]),
      } as Preset)),
      { id: 'preset-p9a-smile', label: '[캡처] Phase 9 표정 (미소·기울임)', capture: true, settle: 2,
        apply: () => custom('컷신 표정 — rig.expr.smile (눈 노드 찌푸림) + 머리 기울임: 기본 / 미소', 'front', ([['player', '플레이어'], ['scrapper', '고철꾼'], ['mechanic', '정비공'], ['resident', '주민']] as [string, string][])
          .filter(([id]) => id === 'player' || ENEMIES[id]).flatMap(([id, name], i) => [0, 1].map((k) => (id === 'player'
            ? P({ title: `${name} · ${k ? '미소' : '기본'}`, gap: i || k ? 0.2 : 0, live: smile(k, k ? 0.22 : 0) })
            : enemyCfg(id, { legs: 'legs_biped', extra: null, armL: 'basic_arm', armR: 'basic_arm', stage: 0, title: `${name} · ${k ? '미소' : '기본'}`, gap: i || k ? 0.2 : 0, live: smile(k, k ? 0.22 : 0) })))), [0.6, 1]) },
      { id: 'preset-p9a-legs', label: '[캡처] Phase 9 하체 (45°)', capture: true, settle: 2,
        apply: () => custom('Phase 9 하체 — 보행 / 캐터필러 / 추진기 / 바퀴 · 기계 구조', 'quarter',
          ['legs_biped', 'legs_tracked', 'legs_thruster', 'legs_wheeled'].filter(has).map((l, i) => P({ legs: l, title: partName(l), gap: i ? 0.3 : 0 }))) },
      { id: 'preset-p9a-legs-side', label: '[캡처] Phase 9 하체 (측면)', capture: true, settle: 2,
        apply: () => custom('Phase 9 하체 — 측면', 'side',
          ['legs_biped', 'legs_tracked', 'legs_thruster', 'legs_wheeled'].filter(has).map((l, i) => P({ legs: l, title: partName(l), gap: i ? 0.3 : 0 }))) },
      { id: 'preset-p9a-lineup', label: '[캡처] Phase 9 일반 로봇 전체', capture: true, settle: 2,
        apply: () => custom('Phase 9 일반 로봇 전체 — 하층 / 중층 / 상층 (게임 45°)', 'game',
          TIERS.flatMap(([tier, ids], gi) => ids.filter((id) => ENEMIES[id]).map((id, i) => enemyCfg(id, { stage: 0, title: `${tier} · ${enemyName(id)}`, note: `×${ENEMIES[id].scale}`, row: gi, gap: i > 0 ? 0.3 : 0 })))) },
    ];
    // per-model sheets: front / 45° / side / back at full armour + front with the chest stripped (stage 3)
    for (const [id, name] of [['player', '플레이어'], ['scrapper', '하층 고철꾼'], ['mechanic', '하층 정비공'], ['worker', '중층 작업'], ['warden', '상층 경비'], ['sentinel', '상층 감시']] as [string, string][]) {
      const cfg = (deg: number, stage: number, title: string, gap: number): RobotCfg => (id === 'player'
        ? P({ stage, title, gap, live: posed(deg) })
        : enemyCfg(id, { legs: 'legs_biped', extra: null, stage, title, gap, live: posed(deg) }));
      presets.push({ id: `preset-p9a-sheet-${id}`, label: `[캡처] Phase 9 모델 시트 · ${name}`, capture: true, settle: 2,
        apply: () => custom(`${name} — 정면 / 45° / 측면 / 후면 / 가슴 장갑 손실(3단계)`, 'front', [
          cfg(0, 0, '정면', 0), cfg(45, 0, '45°', 0.2), cfg(-90, 0, '측면', 0.2), cfg(180, 0, '후면', 0.2), cfg(0, 3, '3단계 · 코어 노출', 0.3)]) });
    }
    return presets;
  })(),

  // ---- Phase 9 B presets (boss / royal guard visual overhaul): close-ups, coat, charge build-up.
  // Close-ups use 1-2 robots (the framing fits the row width first).
  {
    id: 'preset-p9b-sov', label: '[캡처] Phase 9 군주 (정면·측면·후면·45°)', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 군주 — 정면 / 측면 / 후면 / 45° (외투 벗은 전투 상태)', 'front',
      VIEWS4.map(([deg, name], i) => enemyCfg('sovereign', { stage: 0, title: name, gap: i > 0 ? 0.25 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = 0; }) }))),
  },
  ...([
    ['p9b-sov-close', '군주 상반신 정면 / 30°', [[0, '정면'], [30, '30°']], [0.5, 1], 1.5],
    ['p9b-sov-close2', '군주 상반신 측면 / 후면', [[-90, '측면'], [180, '후면']], [0.5, 1], 1.5],
    ['p9b-sov-face', '군주 얼굴 정면', [[0, '정면']], [0.86, 1], 3.2],
    ['p9b-sov-face2', '군주 얼굴 35° / 측면', [[35, '35°'], [-90, '측면']], [0.86, 1], 2.6],
    ['p9b-sov-legs', '군주 하반신 정면 / 측면', [[0, '정면'], [-90, '측면']], [0, 0.6], 1.2],
  ] as [string, string, [number, string][], [number, number], number][]).map(([id, cap, views, fit, zoom]): Preset => ({
    id: 'preset-' + id, label: `[캡처] Phase 9 ${cap}`, capture: true, settle: 2.5,
    apply: () => {
      custom(`Phase 9 ${cap}`, 'front', views.map(([deg, name], i) => enemyCfg('sovereign', {
        stage: 0, title: name, gap: i > 0 ? 0.1 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = 0; }),
      })), fit);
      queueMicrotask(() => { state.zoom = zoom; }); // applyPreset resets the zoom after apply()
    },
  })),
  {
    id: 'preset-p9b-coat', label: '[캡처] Phase 9 군주 외투', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 군주 외투 — 정면 / 45° / 측면 / 후면 (착용) + 벗기 중간', 'front', ([
      [1, 0, '착용 · 정면', null], [1, 45, '착용 · 45°', null], [1, -90, '착용 · 측면', null], [1, 180, '착용 · 후면', null], [1, 180, '벗기 · 0.45', 0.45],
    ] as [number, number, string, number | null][]).map(([coat, deg, title, shedK], i) => enemyCfg('sovereign', {
      stage: 0, title, gap: i ? 0.3 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = coat; rig.clip = shedK === null ? null : { name: 'shed', phase: 'strike', k: shedK }; }),
    }))),
  },
  {
    id: 'preset-p9b-coat-close', label: '[캡처] Phase 9 군주 외투 근접', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 군주 외투 근접 — 30° / 후면 150°', 'front', ([[30, '30°'], [150, '후면 150°']] as [number, string][]).map(([deg, title], i) => enemyCfg('sovereign', {
      stage: 0, title, gap: i ? 0.2 : 0, live: posed(deg, (rig) => { rig.bodyState.coat = 1; rig.clip = null; }),
    })), [0.3, 1]),
  },
  {
    id: 'preset-p9b-sov-attacks', label: '[캡처] Phase 9 군주 공격·충전', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 군주 — 예고·충전 단계 (rig.clip)', 'quarter', ([
      ['palm', 'wind', 0.5, 0, '손바닥 빔 · 예고'], ['palm', 'strike', 0.5, 0, '손바닥 빔 · 발사'], ['charge', 'wind', 0.35, 0, '충전 빔 · 모으기 초반'], ['charge', 'wind', 0.95, 0, '충전 빔 · 모으기 끝'],
      ['charge', 'strike', 0.4, 0, '충전 빔 · 발사'], ['sweepBeam', 'strike', 0.5, 1, '휩쓸기 빔'], ['volley', 'strike', 0.5, 0, '볼트 연사'], ['strike', 'strike', 0.5, 0, '근접 베기'],
    ] as [string, RigClip['phase'], number, number, string][]).map(([name, phase, k, dir, title], i) => enemyCfg('sovereign', {
      stage: 0, title, row: i < 4 ? 0 : 1, gap: i % 4 ? 0.3 : 0, live: posed(0, (rig) => { rig.bodyState.coat = 0; rig.clip = { name, phase, k, dir }; }),
    }))),
  },
  ...([
    ['p9b-sov-charge', '군주 충전 근접 — 대기 / 손바닥 예고', [[null, '대기'], [['palm', 'wind', 1], '손바닥 예고']]],
    ['p9b-sov-charge2', '군주 충전 근접 — 충전 0.5 / 충전 1.0', [[['charge', 'wind', 0.5], '충전 0.5'], [['charge', 'wind', 1], '충전 1.0']]],
  ] as [string, string, [[string, RigClip['phase'], number] | null, string][]][]).map(([id, cap, list]): Preset => ({
    id: 'preset-' + id, label: `[캡처] Phase 9 ${cap}`, capture: true, settle: 2.5,
    apply: () => {
      custom(`Phase 9 ${cap}`, 'front', list.map(([c, title], i) => enemyCfg('sovereign', {
        stage: 0, title, gap: i ? 0.15 : 0, live: posed(20, (rig) => { rig.bodyState.coat = 0; rig.clip = c ? { name: c[0], phase: c[1], k: c[2] } : null; }),
      })), [0.35, 1]);
      queueMicrotask(() => { state.zoom = 1.3; });
    },
  })),
  ...([
    ['p9b-purge-close', '숙청대장 근접 정면', [[0, '정면']]],
    ['p9b-purge-close2', '숙청대장 근접 35° / 측면', [[35, '35°'], [-90, '측면']]],
  ] as [string, string, [number, string][]][]).map(([id, cap, views]): Preset => ({
    id: 'preset-' + id, label: `[캡처] Phase 9 ${cap}`, capture: true, settle: 2.5,
    apply: () => {
      custom(`Phase 9 ${cap} (컷신 근접 시점)`, 'front', views.map(([deg, name], i) => enemyCfg('purge_captain', {
        stage: 0, title: name, gap: i > 0 ? 0.15 : 0, live: posed(deg),
      })), [0.4, 1]);
      queueMicrotask(() => { state.zoom = views.length > 1 ? 1.2 : 1.5; });
    },
  })),
  {
    id: 'preset-p9b-purge-attacks', label: '[캡처] Phase 9 숙청대장 예고 동작', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 숙청대장 — 내려찍기 예고·정점·착지 / 휩쓸기 예고·타격 / 사격', 'quarter', ([
      ['slam', 'wind', 0.5, 0, '내려찍기 · 예고 0.5'], ['slam', 'hold', 1, 0, '내려찍기 · 정점'], ['slam', 'recover', 0.1, 0, '내려찍기 · 착지'],
      ['sweep', 'hold', 1, 1, '휩쓸기 · 예고'], ['sweep', 'strike', 0.55, 1, '휩쓸기 · 타격'], ['fire', 'strike', 0.4, 0, '중화기 사격'],
    ] as [string, RigClip['phase'], number, number, string][]).map(([name, phase, k, dir, title], i) => enemyCfg('purge_captain', {
      stage: 0, title, row: i < 3 ? 0 : 1, gap: i % 3 ? 0.3 : 0, live: posed(0, (rig) => { rig.clip = { name, phase, k, dir }; }),
    }))),
  },
  {
    id: 'preset-p9b-royal', label: '[캡처] Phase 9 근위대', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 근위대 — 정면 / 측면 / 후면 / 45°', 'front',
      VIEWS4.map(([deg, name], i) => enemyCfg('royal_guard', { stage: 0, title: name, gap: i > 0 ? 0.25 : 0, live: posed(deg) }))),
  },
  {
    id: 'preset-p9b-royal-close', label: '[캡처] Phase 9 근위대 근접', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 근위대 근접 — 30° / 창 충전', 'front', ([
      [30, '30°', null], [20, '창 충전', ['lance', 'wind', 0.9]],
    ] as [number, string, [string, RigClip['phase'], number] | null][]).map(([deg, name, c], i) => enemyCfg('royal_guard', {
      stage: 0, title: name, gap: i > 0 ? 0.15 : 0, live: posed(deg, (rig) => { rig.clip = c ? { name: c[0], phase: c[1], k: c[2] } : null; }),
    })), [0.4, 1]),
  },
  {
    id: 'preset-p9b-game', label: '[캡처] Phase 9 보스 게임 시점', capture: true, settle: 2.5,
    apply: () => custom('Phase 9 게임 45° 시점 — 플레이어 / 근위대 / 군주 / 숙청대장', 'game', [
      P({ title: '플레이어', note: '×1', live: posed(0) }),
      ...(['royal_guard', 'sovereign', 'purge_captain'] as const).filter((id) => ENEMIES[id]).map((id) => enemyCfg(id, {
        stage: 0, gap: 0.4, note: '×' + ENEMIES[id].scale, live: posed(0, id === 'sovereign' ? (rig) => { rig.bodyState.coat = 0; } : undefined),
      })),
    ]),
  },
  // ---- end Phase 9 B presets

  // ---- Phase 10A presets: hybrid (Blender GLB) vs Phase 9 procedural, same page / light / camera
  ...(() => {
    const MODELS: [string, string][] = [['player', '하층 대표 · 플레이어'], ['scrapper', '하층 고철꾼'], ['warden', '상층 경비 (워든)'], ['sentinel', '상층 감시 (센티널)'], ['purge_captain', '숙청대장'], ['sovereign', '군주']];
    const boss = (id: string) => id === 'purge_captain' || id === 'sovereign';
    const shed = (id: string) => (id === 'sovereign' ? (rig: RobotRig) => { rig.bodyState.coat = 0; } : undefined);
    // the 10A side always shows the hybrid (even a model whose game default is still Phase 9)
    const cfgOf = (id: string, deg: number, over: Partial<RobotCfg> = {}): RobotCfg => (id === 'player'
      ? P({ title: '', live: posed(deg), art: 'all', ...over })
      : enemyCfg(id, { ...(boss(id) ? {} : { legs: 'legs_biped', extra: null }), stage: 0, title: '', live: posed(deg, shed(id)), art: 'all', ...over }));
    const gap = (id: string) => (boss(id) ? 0.45 : 0.25);
    const STG = ['0 완전 장갑', '1 외판 손실', '2 팔다리 손실', '3 가슴 손실 · 코어 노출', '4 골격'];
    const out: Preset[] = [];
    for (const [id, name] of MODELS) {
      const g = gap(id);
      out.push(
        { id: `preset-p10-cmp-${id}`, label: `[캡처] 10A 비교 · ${name} (정면·측면)`, capture: true, settle: 2.5,
          apply: () => custom(`${name} — Phase 9 절차적 모델 vs Phase 10A 혼합형(Blender GLB) · 같은 조명·카메라`, 'front', [
            cfgOf(id, 0, { art: 'p9', title: 'Phase 9 · 정면' }), cfgOf(id, 0, { title: '10A · 정면', gap: g }),
            cfgOf(id, -90, { art: 'p9', title: 'Phase 9 · 측면', gap: g * 1.6 }), cfgOf(id, -90, { title: '10A · 측면', gap: g })]) },
        { id: `preset-p10-cmpg-${id}`, label: `[캡처] 10A 비교 · ${name} (게임 45°)`, capture: true, settle: 2.5,
          apply: () => custom(`${name} — 게임 45° 시점: Phase 9 vs 10A`, 'game', [
            cfgOf(id, 0, { art: 'p9', title: 'Phase 9' }), cfgOf(id, 0, { title: '10A', gap: g }),
            cfgOf(id, 40, { art: 'p9', title: 'Phase 9 · 40°', gap: g * 1.6 }), cfgOf(id, 40, { title: '10A · 40°', gap: g })]) },
        { id: `preset-p10-close-${id}`, label: `[캡처] 10A 근접 · ${name}`, capture: true, settle: 2.5,
          apply: () => custom(`${name} — 컷씬 근접 시점(상반신): Phase 9 vs 10A`, 'front', [
            cfgOf(id, 20, { art: 'p9', title: 'Phase 9' }), cfgOf(id, 20, { title: '10A', gap: g })], [0.5, 1]) },
        { id: `preset-p10-sheet-${id}`, label: `[캡처] 10A 모델 시트 · ${name}`, capture: true, settle: 2.5,
          apply: () => custom(`${name} — Phase 10A 혼합형: 정면 / 측면 / 후면 / 45°`, 'front',
            VIEWS4.map(([deg, vn], i) => cfgOf(id, deg, { title: vn, gap: i ? g : 0 }))) },
        { id: `preset-p10-damage-${id}`, label: `[캡처] 10A 손상 단계 · ${name}`, capture: true, settle: 3,
          apply: () => custom(`${name} — Phase 10A 손상 단계 0~4 (실제 장갑판 분리)`, 'front',
            [0, 1, 2, 3, 4].map((s) => cfgOf(id, 20, { stage: s, title: STG[s], gap: s ? g : 0 }))) },
      );
    }
    // core protection: lower / upper at the stages that change the core cover, player growth with real salvage
    const coreRow = (id: string, name: string): RobotCfg[] => [0, 1, 3, 4].map((s, i) => cfgOf(id, 0, { stage: s, title: `${name} · ${STG[s]}`, gap: i ? 0.25 : 0 }));
    out.push(
      { id: 'preset-p10-core-l', label: '[캡처] 10A 코어 보호 · 하층', capture: true, settle: 2.5,
        apply: () => custom('코어 보호 (10A 혼합형) — 하층: 노출된 코어 + 비뚤게 덧댄 고철판', 'front', coreRow('scrapper', '하층'), [0.3, 1]) },
      { id: 'preset-p10-core-u', label: '[캡처] 10A 코어 보호 · 상층', capture: true, settle: 2.5,
        apply: () => custom('코어 보호 (10A 혼합형) — 상층: 다층 흉갑 이음새로만 새는 빛 → 가슴 장갑 손실 시 실제 노출', 'front', coreRow('warden', '상층'), [0.3, 1]) },
      // parts compatibility: donor-tier arms / legs / chest plates on other bodies (colour + shape inherited)
      { id: 'preset-p10-parts', label: '[캡처] 10A 파츠 호환', capture: true, settle: 2.5,
        apply: () => custom('파츠 호환 (10A) — 기증자 계층의 팔·하체·가슴판이 다른 몸에서도 그대로 (색·형태 계승)', 'front', [
          P({ title: '플레이어 기본', live: posed(20) }),
          P({ title: '+ 경비 왼팔 (상층 GLB)', gap: 0.25, skins: { armL: 'warden' }, live: posed(20) }),
          P({ title: '+ 경비 가슴판 도색', gap: 0.25, paint: [[['chest', 'chestOuter'], 'warden']], live: posed(20) }),
          P({ title: '+ 감시 하체', gap: 0.25, skins: { legs: 'sentinel' }, live: posed(20) }),
          enemyCfg('warden', { legs: 'legs_biped', extra: null, stage: 0, title: '경비 + 고철꾼 팔', gap: 0.3, skins: { armR: 'scrapper' }, live: posed(20) }),
          P({ title: '해머 + 기관포 · 궤도', gap: 0.3, armL: 'hammer_arm', armR: 'blaster_arm', legs: 'legs_tracked', live: posed(20) }),
        ]) },
    );
    return out;
  })(),
];

/** Phase 8 view set for the 4-view sheets (degrees added to the page view yaw). */
const VIEWS4: [number, string][] = [[0, '정면'], [-90, '측면'], [180, '후면'], [45, '45°']];
/** Live driver: holds a pose (optional per-frame setter: clip / coat / overdrive) and turns this robot by `deg`. */
function posed(deg: number, set?: (rig: RobotRig) => void) {
  return (rig: RobotRig, _t: number, dt: number) => {
    set?.(rig);
    rig.update(dt, IDLE);
    if (rig.root.parent) rig.root.parent.rotation.y = THREE.MathUtils.degToRad(deg);
  };
}

let readyAt = Infinity;
function applyPreset(p: Preset) {
  if (state.clipId) selectClip(null);
  state.fitY = [0, 1];
  state.caption = p.label;
  p.apply();
  state.yaw = 0;
  state.zoom = 1;
  state.target = 0;
  rebuild();
  readyAt = performance.now() + 1000 * (p.settle ?? 1.5);
  capTitle.textContent = state.caption;
  announce(`비교 프리셋: ${p.label}`);
}

// ------------------------------------------------------------------ controls
{
  const g = group(ctrl, '비교 프리셋', 'grp-presets');
  for (const p of PRESETS) btn(g.box, p.id, p.label, () => applyPreset(p));
  g.sec.appendChild(el('p', { class: 'hint' }, '[캡처] 프리셋은 npm run review:art 가 찍는 화면입니다(?preset=tiers&capture=1 형식으로도 열림).'));
}
{
  const g = group(ctrl, '보기 모드', 'grp-mode');
  for (const m of Object.keys(MODE_LABEL) as Mode[]) {
    if (m === 'custom') continue;
    btn(g.box, `mode-${m}`, MODE_LABEL[m], () => { state.mode = m; state.target = 0; rebuild(); announce(`보기 모드: ${MODE_LABEL[m]}`); }, () => state.mode === m);
  }
}
{
  const g = group(ctrl, '모델 · 파츠 (선택 로봇 구성)', 'grp-loadout');
  const changed = (what: string) => () => { rebuild(); announce(`${what} 변경`); };
  const wrap = (set: (v: string) => void, what: string) => (v: string) => { set(v); changed(what)(); };
  selectField(g.sec, 'sel-role', '모델(역할)', ROLE_IDS.map((r): [string, string] => [r, roleName(r)]), () => state.role, wrap((v) => {
    state.role = v;
    if (v !== 'player') {
      const p = ENEMIES[v].parts;
      setLoadout(v, p.armL ?? 'stub', p.armR ?? 'stub', p.legs ?? 'legs_biped', p.extra ?? '');
    }
  }, '모델'));
  const armOpts = ARM_IDS.map((id): [string, string] => [id, PARTS[id].held ? `${partName(id)} (든 물건)` : partName(id)]);
  selectField(g.sec, 'sel-armL', '왼팔', armOpts, () => state.armL, wrap((v) => { state.armL = v; }, '왼팔'));
  selectField(g.sec, 'sel-armR', '오른팔', armOpts, () => state.armR, wrap((v) => { state.armR = v; }, '오른팔'));
  selectField(g.sec, 'sel-legs', '하체', LEGS_IDS.map((id): [string, string] => [id, partName(id)]), () => state.legs, wrap((v) => { state.legs = v; }, '하체'));
  selectField(g.sec, 'sel-extra', '보조', [['', '없음'], ...EXTRA_IDS.map((id): [string, string] => [id, partName(id)])], () => state.extra, wrap((v) => { state.extra = v; }, '보조 파츠'));
  selectField(g.sec, 'sel-core', '코어', [['', '기본'], ...CORE_IDS.map((id): [string, string] => [id, partName(id)])], () => state.core, wrap((v) => { state.core = v; }, '코어'));
  g.sec.appendChild(el('p', { class: 'hint' }, '라인업 모드에서는 각 역할의 실제 장착 파츠·크기를 사용합니다. 든 물건(찌그러진 철판)은 고철 팔 위에 쥔 상태로 표시합니다.'));
}
{
  const g = group(ctrl, '손상 단계 (장갑)', 'grp-stage');
  for (let s = 0; s <= 4; s++) {
    btn(g.box, `stage-${s}`, STAGE_LABEL[s], () => { state.stage = s; applyStage(); announce(`손상 단계 ${s} 적용`); }, () => state.stage === s, `손상 단계 ${STAGE_LABEL[s]}`);
  }
  btn(g.box, 'fx-toggle', '파편·스파크 효과', () => { state.fx = !state.fx; for (const b of bots) b.rig.fx = state.fx ? fx : null; if (!state.fx) fx.clear(); }, () => state.fx);
  g.sec.appendChild(el('p', { class: 'hint' }, '「장갑 vs 골격」·「손상 단계」 모드는 로봇마다 단계가 고정됩니다. 장갑 탈락·수리 클립은 강제 단계를 해제하고 실제 내구도로 재생합니다.'));
}
{
  const g = group(ctrl, '조명', 'grp-light');
  for (const l of Object.keys(LIGHT_LABEL) as Light[]) {
    btn(g.box, `light-${l}`, LIGHT_LABEL[l], () => { state.light = l; announce(`조명: ${LIGHT_LABEL[l]}`); }, () => state.light === l);
  }
}
{
  const g = group(ctrl, '카메라', 'grp-camera');
  for (const v of Object.keys(VIEW_LABEL) as View[]) {
    btn(g.box, `cam-${v}`, VIEW_LABEL[v], () => { state.view = v; applyYaw(); announce(`카메라: ${VIEW_LABEL[v]}`); }, () => state.view === v);
  }
  btn(g.box, 'zoom-in', '확대', () => { state.zoom = Math.min(4, state.zoom * 1.25); });
  btn(g.box, 'zoom-out', '축소', () => { state.zoom = Math.max(0.4, state.zoom / 1.25); });
  btn(g.box, 'zoom-reset', '확대 초기화', () => { state.zoom = 1; });
  const lab = el('label', { class: 'field', for: 'yaw' }, '회전');
  const yaw = el('input', { id: 'yaw', type: 'range', min: '-180', max: '180', step: '5', value: '0', 'aria-label': '모델 회전 (도)' });
  yaw.addEventListener('input', () => { state.yaw = Number(yaw.value); applyYaw(); syncReadout(); });
  selectSync.push(() => { yaw.value = String(state.yaw); });
  lab.appendChild(yaw);
  g.sec.appendChild(lab);
  btn(g.sec, 'yaw-reset', '회전 초기화', () => { state.yaw = 0; applyYaw(); });
  g.sec.appendChild(el('p', { class: 'hint' }, '화면 구도는 로봇의 실제 크기(경계 상자)에 맞춰 자동으로 맞춰집니다. 기본 시점은 게임 기본 카메라와 같은 45°입니다.'));
}
{
  const g = group(ctrl, '게임 화면 크기 미리보기', 'grp-inset');
  btn(g.box, 'inset-toggle', '실제 크기 인셋 표시', () => { state.inset = !state.inset; }, () => state.inset);
  btn(g.box, 'inset-h900', '기준 창 1600×900', () => { state.winH = 900; }, () => state.winH === 900);
  btn(g.box, 'inset-h1080', '기준 창 1920×1080', () => { state.winH = 1080; }, () => state.winH === 1080);
  g.sec.appendChild(el('p', { class: 'hint' }, '선택 로봇을 게임 카메라 프리셋(피치/FOV/거리)으로 1:1 픽셀 크기로 잘라 보여 줍니다. 45°(거리 19)가 Phase 6.1 기본값입니다.'));
}
{
  const g = group(ctrl, '애니메이션', 'grp-anim');
  btn(g.box, 'clip-none', '없음 (기본 자세)', () => selectClip(null), () => state.clipId === null);
  for (const c of ANIM_CLIPS) btn(g.box, `clip-${c.id}`, c.label, () => selectClip(c.id), () => state.clipId === c.id, `애니메이션 ${c.label}`);
  const ctl = el('div', { class: 'btns', style: 'margin-top:6px' });
  g.sec.appendChild(ctl);
  btn(ctl, 'anim-play', '재생 / 일시정지', () => {
    if (!currentClip()) return;
    if (!state.playing && !state.loop && state.t >= (currentClip()?.duration ?? 0)) { restartClip(); return; }
    state.playing = !state.playing;
    announce(state.playing ? '재생' : '일시정지');
  }, () => state.playing && !!currentClip());
  btn(ctl, 'anim-loop', '반복', () => { state.loop = !state.loop; }, () => state.loop);
  btn(ctl, 'anim-restart', '처음부터', () => restartClip());
  btn(ctl, 'anim-inplace', '제자리 보행', () => { state.inPlace = !state.inPlace; bots.forEach(syncTread); resetFraming(); }, () => state.inPlace);
  const sp = el('div', { class: 'btns', style: 'margin-top:4px' });
  g.sec.appendChild(sp);
  for (const [k, v] of SPEEDS) btn(sp, `speed-${k}`, `${v}×`, () => { state.speed = v; announce(`재생 속도 ${v}×`); }, () => state.speed === v, `재생 속도 ${v}배`);
  g.sec.appendChild(el('p', { class: 'hint' }, '보행 클립은 「제자리 보행」이 켜져 있으면 화면 중앙에서 걷습니다(하체는 실제 이동 속도를 받음). 클립은 선택한 파츠 구성을 유지합니다(특정 무기 클립은 그 무기가 있는 팔을 쓰고, 없으면 한쪽 팔에만 장착). 장갑 탈락·수리는 1회 재생 후 끝 상태를 유지합니다.'));
}
{
  const g = group(ctrl, '기타', 'grp-misc');
  btn(g.box, 'open-phase5', 'Phase 5 초안 (보관본) 열기', () => { location.search = '?view=phase5'; });
}

// ------------------------------------------------------------------ readout
function syncReadout() {
  const b = bots[state.target];
  const c = b?.cfg;
  const clip = currentClip();
  const rows: [string, string][] = [
    ['보기 모드', `${MODE_LABEL[state.mode]} (${bots.length}기)`],
    ['선택 로봇', c ? `${state.target + 1}. ${c.title}` : '-'],
    ['모델(역할)', c ? `${roleName(c.role)} · 머리 ${HEAD_LABEL[b.rig.look.head]} · ${b.rig.look.tier === 'upper' ? '상층' : b.rig.look.tier === 'mid' ? '중층' : '하층'} · ×${b.scale}` : '-'],
    ['왼팔', c ? pName(c.armL) : '-'],
    ['오른팔', c ? pName(c.armR) : '-'],
    ['하체', c ? pName(c.legs ?? 'legs_biped') : '-'],
    ['보조', c ? pName(c.extra) : '-'],
    ['코어', b ? pName(b.rig.sockets.core.partId ?? 'core_junk') : '-'],
    ['손상 단계', b ? `${b.rig.damageStage} (${STAGE_LABEL[b.rig.damageStage] ?? ''})` : '-'],
    ['애니메이션', clip ? `${clip.label} · ${state.t.toFixed(2)} / ${clip.duration.toFixed(2)}초 · ${state.playing ? '재생' : '일시정지'} · ${state.loop ? '반복' : '1회'} · ${state.speed}×` : '없음 (기본 자세)'],
    ['조명', LIGHT_LABEL[state.light]],
    ['카메라', `${VIEW_LABEL[state.view]} · 회전 ${state.yaw}° · 확대 ${state.zoom.toFixed(2)}×`],
  ];
  readoutEl.replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));
}

function syncUi() {
  pressSync.forEach((f) => f());
  selectSync.forEach((f) => f());
  bots.forEach((b, i) => b.label.setAttribute('aria-pressed', String(i === state.target)));
  insetEl.hidden = !state.inset;
  insetTitle.hidden = !state.inset;
  syncReadout();
}

// ------------------------------------------------------------------ inset tiles
const tiles = INSET_CANDIDATES.map((c) => {
  const tile = el('div', { class: 'tile', id: `inset-${c.pitch}`, style: `width:${INSET_TILE}px;height:${INSET_TILE}px` });
  tile.appendChild(el('span', {}, `${c.pitch}° · FOV ${c.fov} · 거리 ${c.dist}`));
  insetEl.appendChild(tile);
  return { ...c, tile };
});

// ------------------------------------------------------------------ framing (auto-fit to the real bounds)
const focus = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const capEls = [el('div', { class: 'split-cap' }, LIGHT_LABEL.legacy), el('div', { class: 'split-cap' }, LIGHT_LABEL.phase6)];
capEls.forEach((c) => viewEl.appendChild(c));
const capTitle = document.getElementById('cap-title')!;
const capSub = document.getElementById('cap-sub')!;
capSub.textContent = `POWER DIVIDE ${params.get('stamp') ?? ''} · 현재 코드의 실제 게임 로봇 리그를 그대로 렌더링한 캡처 (컨셉 아트 아님)`;

const fitBox = new THREE.Box3();
let fitT = 0;
/** Union of every robot's world bounds. Grows while clips play so the camera does not pump. */
function measure(reset: boolean) {
  if (reset) fitBox.makeEmpty();
  for (const b of bots) {
    b.rig.root.updateWorldMatrix(true, true);
    _box.setFromObject(b.rig.root);
    if (_box.isEmpty()) continue;
    _box.min.y = Math.max(0, _box.min.y);
    if (reset) b.box.copy(_box);
    else b.box.union(_box);
    fitBox.union(b.box);
  }
}
function resetFraming() {
  for (const b of bots) b.box.makeEmpty();
  measure(true);
}

const _c = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
function fitCamera(aspect: number) {
  const el2 = THREE.MathUtils.degToRad(VIEW_ELEV[state.view]);
  _dir.set(0, Math.sin(el2), Math.cos(el2));
  _up.set(0, Math.cos(el2), -Math.sin(el2));
  const box = fitBox.isEmpty() ? _box.set(_p.set(-1, 0, -1), _c.set(1, 2.4, 1)) : fitBox;
  const h = box.max.y - box.min.y;
  const y0 = box.min.y + h * state.fitY[0], y1 = box.min.y + h * state.fitY[1];
  _c.set((box.min.x + box.max.x) / 2, (y0 + y1) / 2, (box.min.z + box.max.z) / 2);
  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const tanH = tanV * aspect;
  // labels sit above the robots: keep ~12 % free at the top, 5 % elsewhere
  const mH = 0.92, mV = 0.8;
  let d = 1;
  for (let i = 0; i < 8; i++) {
    _p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? y1 : y0, i & 4 ? box.max.z : box.min.z).sub(_c);
    const depth = _p.dot(_dir);
    d = Math.max(d, depth + Math.abs(_p.x) / (tanH * mH), depth + Math.abs(_p.dot(_up)) / (tanV * mV));
  }
  d /= state.zoom;
  // shift the aim a little up so the free band is above the robots (labels)
  _c.addScaledVector(_up, -0.06 * d * tanV);
  cam.aspect = aspect;
  cam.updateProjectionMatrix();
  cam.position.copy(_c).addScaledVector(_dir, d);
  cam.lookAt(_c);
  cam.updateMatrixWorld();
  focus.set(_c.x, 0, _c.z);
}

function placeLabels(x0: number, top: number, w: number, h: number) {
  // several rows: the front row's labels go under the feet so they never cover the row behind
  const multiRow = bots.some((b) => (b.cfg.row ?? 0) > 0);
  const rowLen = (r: number) => bots.filter((b) => (b.cfg.row ?? 0) === r).length;
  bots.forEach((b, i) => {
    const below = multiRow && (b.cfg.row ?? 0) === 0;
    const bx = b.box.isEmpty() ? null : b.box;
    if (bx) tmpV.set((bx.min.x + bx.max.x) / 2, below ? bx.min.y : bx.max.y, below ? bx.max.z : (bx.min.z + bx.max.z) / 2);
    else { tmpV.set(0, below ? 0 : 2.75 * b.scale, 0); b.holder.localToWorld(tmpV); }
    tmpV.project(cam);
    const visible = tmpV.z < 1 && Math.abs(tmpV.x) <= 1.05;
    b.label.style.display = visible ? '' : 'none';
    b.label.style.left = `${x0 + (tmpV.x * 0.5 + 0.5) * w}px`;
    b.label.style.transform = below ? 'translate(-50%, 0)' : '';
    // stagger every other label in long rows so neighbouring titles don't overlap
    const stagger = rowLen(b.cfg.row ?? 0) > 4 && i % 2 ? (CAPTURE ? 40 : 26) : 0;
    const y = top + (-tmpV.y * 0.5 + 0.5) * h;
    b.label.style.top = below ? `${y + 6 + stagger}px` : `${Math.max(CAPTURE ? 44 : 22, y - 6 - stagger)}px`;
  });
}

// ------------------------------------------------------------------ render
const _sz = new THREE.Vector2();
function render() {
  const w = viewEl.clientWidth, H = viewEl.clientHeight;
  // keep the drawing buffer in step with the layout (no resize event when only the layout changes)
  renderer.getSize(_sz);
  if (_sz.x !== w || _sz.y !== H) renderer.setSize(w, H);
  const h = H - CAP_HEAD;
  const target = bots[state.target];
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, H);
  renderer.setClearColor(0x15171a);
  renderer.clear();
  const split = state.light === 'split';
  // the main view uses the area left of the inset so the lineup is never hidden behind it
  const ew = state.inset ? Math.max(200, w - (2 * INSET_TILE + 40)) : w;
  const hw = split ? Math.floor(ew / 2) : ew;
  capEls.forEach((c, i) => { c.hidden = !split; c.style.left = `${i * hw + 10}px`; c.style.top = '8px'; });
  readoutEl.style.top = split ? '40px' : '10px';
  fitCamera(hw / h);
  const passes: ('legacy' | 'phase6')[] = split ? ['legacy', 'phase6'] : [state.light === 'legacy' ? 'legacy' : 'phase6'];
  passes.forEach((k, i) => {
    applyLighting(LIGHTING[k], focus);
    renderer.setScissorTest(true);
    renderer.setScissor(i * hw, 0, hw, h);
    renderer.setViewport(i * hw, 0, hw, h);
    renderer.render(scene, cam);
  });
  renderer.setScissorTest(false);
  placeLabels(0, CAP_HEAD, hw, h);

  // game-size inset: crop of a virtual game window at 1:1 pixel scale around the selected robot
  if (state.inset && target) {
    if (split) applyLighting(LIGHTING.phase6, focus);
    const winW = state.winH === 1080 ? 1920 : 1600, winH = state.winH;
    const cr = renderer.domElement.getBoundingClientRect();
    target.rig.root.getWorldPosition(tmpV);
    insetTitle.textContent = `게임 화면 실제 크기 (${winW}×${winH} 창 기준 1:1) · 선택: ${target.cfg.title}`;
    const firstRect = tiles[0].tile.getBoundingClientRect();
    insetTitle.style.top = `${firstRect.top - cr.top - 42}px`;
    for (const c of tiles) {
      const r = c.tile.getBoundingClientRect();
      const x = r.left - cr.left + 1, yTop = r.top - cr.top + 1, tw = r.width - 2, th = r.height - 2;
      const p = THREE.MathUtils.degToRad(c.pitch);
      gameCam.fov = c.fov;
      gameCam.aspect = winW / winH;
      gameCam.setViewOffset(winW, winH, (winW - tw) / 2, (winH - th) / 2, tw, th);
      gameCam.position.set(tmpV.x, 1 + Math.sin(p) * c.dist, tmpV.z + Math.cos(p) * c.dist);
      gameCam.lookAt(tmpV.x, 1, tmpV.z);
      gameCam.updateMatrixWorld();
      const y = H - yTop - th;
      renderer.setScissorTest(true);
      renderer.setScissor(x, y, tw, th);
      renderer.setViewport(x, y, tw, th);
      renderer.clear();
      renderer.render(scene, gameCam);
    }
    renderer.setScissorTest(false);
  }
}

function resize() {
  renderer.setSize(viewEl.clientWidth, viewEl.clientHeight);
}
window.addEventListener('resize', resize);
renderer.domElement.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.zoom = THREE.MathUtils.clamp(state.zoom * (e.deltaY > 0 ? 1 / 1.1 : 1.1), 0.4, 4);
  syncReadout();
}, { passive: false });

let last = performance.now();
let readoutT = 0;
let frames = 0;
let ready = false;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  stepAnimation(dt);
  fitT += dt;
  if (fitT > 0.25) { fitT = 0; measure(false); }
  render();
  frames++;
  if (!ready && frames > 8 && now >= readyAt) {
    measure(false);
    render();
    ready = true;
  }
  readoutT += dt;
  if (readoutT > 0.1) { readoutT = 0; syncReadout(); }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ start
resize();
const initial = PRESETS.find((p) => p.id === `preset-${params.get('preset')}`);
if (initial) applyPreset(initial);
else {
  rebuild();
  readyAt = performance.now() + 1500;
}
syncUi();
requestAnimationFrame(frame);

// handle for automated review / smoke tests (scripts/review-art.mjs waits for `ready`)
(window as unknown as { __review: unknown }).__review = {
  state,
  get ready() { return ready; },
  presets: PRESETS.map((p) => ({ id: p.id.replace(/^preset-/, ''), label: p.label, capture: !!p.capture })),
  get robots() { return bots.map((b) => ({ title: b.cfg.title, stage: b.rig.damageStage, parts: { ...b.cfg, live: undefined }, legsKind: b.rig.legsKind, core: b.rig.sockets.core.partId, legs: b.rig.sockets.legs.partId, armL: b.rig.sockets.armL.partId, armR: b.rig.sockets.armR.partId })); },
  clips: ANIM_CLIPS.map((c) => c.id),
  selectClip: (id: string | null) => { selectClip(id); syncUi(); },
  /** Self-test: set the single-robot loadout (keeps the selected clip off) and rebuild. */
  setLoadout: (l: Partial<Pick<State, 'role' | 'armL' | 'armR' | 'legs' | 'extra' | 'stage'>>) => { selectClip(null); Object.assign(state, { mode: 'single' }, l); rebuild(); syncUi(); },
  /** Self-test: per robot, metres the model has drifted from its slot and whether it is inside the view. */
  get placement() {
    return bots.map((b) => {
      b.rig.root.updateWorldMatrix(true, false);
      const p = b.rig.root.getWorldPosition(new THREE.Vector3());
      const drift = Math.hypot(p.x - b.holder.position.x, p.z - b.holder.position.z);
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.box.max.x : b.box.min.x, i & 2 ? b.box.max.y : b.box.min.y, i & 4 ? b.box.max.z : b.box.min.z).project(cam));
      return { drift, inView: corners.every((c) => Math.abs(c.x) <= 1.001 && Math.abs(c.y) <= 1.001) };
    });
  },
  get gpu() { return { ...renderer.info.memory }; },
};
(window as unknown as { __reviewDebug: unknown }).__reviewDebug = () => ({
  canvas: [renderer.domElement.width, renderer.domElement.height, renderer.domElement.style.width, renderer.domElement.style.height],
  view: [viewEl.clientWidth, viewEl.clientHeight],
  cam: [cam.position.toArray().map((v) => +v.toFixed(2)), cam.aspect, cam.fov],
  fitBox: [fitBox.min.toArray(), fitBox.max.toArray()],
  bots: bots.map((b) => ({ x: b.holder.position.x, box: [b.box.min.toArray(), b.box.max.toArray()], label: [b.label.style.left, b.label.style.top] })),
});
