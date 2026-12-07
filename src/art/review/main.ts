import * as THREE from 'three';
import { RobotRig } from '../../robot/rig';
import type { HeadKind } from '../../robot/contract';
import { ANIM_CLIPS, type AnimClip } from '../../robot/anim/clips';
import { PARTS } from '../../config/parts';
import { ENEMIES } from '../../config/enemies';
import { ROLE_LOOKS, lookFor } from '../../config/looks';
import { LIGHTING, type LightingPreset } from '../../config/lighting';
import { CAMERA_PRESETS } from '../../core/cameraRig';
import { enemyName, partName } from '../../i18n';
import { CSS } from './style';

/**
 * Phase 6 review page (art-preview.html): appearance AND animation of the REAL game rig.
 *
 * Everything is built through public APIs only: new RobotRig({ look }) with config/looks.ts,
 * rig.setPart / setHeld, rig.armor.forceStage, ANIM_CLIPS (robot/anim/clips.ts) and LIGHTING
 * presets. So whatever the body / joint / tool modules produce in the game is what this page shows.
 *
 * Accessibility for automated browser review: every control is a real <button> / <select> with a
 * Korean label, aria-label, aria-pressed on toggles, stable ids (clip-walk, stage-2, ...) and a
 * role="status" region announcing the last change. Nothing requires playing the game.
 * This is a developer tool page: Korean labels live here rather than in the game's string table.
 */

// ------------------------------------------------------------------ data
type Mode = 'single' | 'heads' | 'legs' | 'weapons' | 'armorFrame' | 'stages' | 'lower' | 'upper';
type View = 'front' | 'side' | 'back' | 'quarter';
type Light = 'legacy' | 'phase6' | 'split';
type ArmSlot = 'armL' | 'armR';

interface RobotCfg {
  role: string; // 'player' or an ENEMIES id
  armL: string | null;
  armR: string | null;
  legs: string | null;
  extra: string | null;
  stage: number;
  head?: HeadKind;
  title: string;
}

const PLAYER_COLORS = { bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 };
const HEADS: HeadKind[] = ['worker', 'raider', 'scavenger', 'warden', 'sentinel', 'lantern', 'heavy'];
const HEAD_LABEL: Record<HeadKind, string> = {
  worker: '범용 (플레이어)', raider: '레이더', scavenger: '스캐빈저', warden: '워든 (상층 경비)',
  sentinel: '센티널 (단안)', lantern: '랜턴 (정찰)', heavy: '중장',
};
const MODE_LABEL: Record<Mode, string> = {
  single: '단일 모델', heads: '역할 머리 비교', legs: '하체 비교', weapons: '무기 조합 비교',
  armorFrame: '장갑 vs 골격', stages: '손상 단계 0~4', lower: '하층 라인업', upper: '상층 라인업',
};
const VIEW_LABEL: Record<View, string> = { front: '정면', side: '측면 (왼쪽)', back: '후면', quarter: '쿼터뷰' };
const VIEW_YAW: Record<View, number> = { front: 0, side: -90, back: 180, quarter: 35 };
const VIEW_ELEV: Record<View, number> = { front: 8, side: 8, back: 8, quarter: 40 };
const LIGHT_LABEL: Record<Light, string> = { legacy: '기존 조명 (Phase 1~5)', phase6: 'Phase 6 조명', split: '좌우 비교 (기존 | Phase 6)' };
const STAGE_LABEL = ['0 · 완전 장갑', '1 · 어깨·가슴 외판 손실', '2 · 팔·다리 장갑 손실', '3 · 대부분 손실', '4 · 골격만'];
const SPEEDS: [string, number][] = [['025', 0.25], ['05', 0.5], ['1', 1], ['2', 2]];

const ARM_IDS = [...Object.values(PARTS).filter((p) => p.slotType === 'arm' && !p.held).map((p) => p.id), ...Object.values(PARTS).filter((p) => p.held).map((p) => p.id)];
const LEGS_IDS = Object.values(PARTS).filter((p) => p.slotType === 'legs').map((p) => p.id);
const EXTRA_IDS = Object.values(PARTS).filter((p) => p.slotType === 'extra').map((p) => p.id);
const ROLE_IDS = ['player', ...Object.keys(ENEMIES)];
const roleName = (r: string) => (r === 'player' ? '플레이어' : enemyName(r));
const pName = (id: string | null) => (id ? partName(id) : '없음');

// Game-size inset candidates (pitch, FOV, distance). 52 / 65 = CAMERA_PRESETS, 35 / 45 = extra candidates.
const presetFor = (pitch: number) => CAMERA_PRESETS.find((p) => p.type === 'persp' && p.pitchDeg === pitch);
const INSET_CANDIDATES = [35, 45, 52, 65].map((pitch) => {
  const p = presetFor(pitch);
  return { pitch, fov: p?.fov ?? 40, dist: p?.distance ?? 20 };
});
const INSET_TILE = 170;

interface State {
  mode: Mode;
  role: string;
  armL: string;
  armR: string;
  legs: string;
  extra: string;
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
}

const state: State = {
  mode: 'single', role: 'player', armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_biped', extra: '',
  stage: 0, view: 'front', yaw: 0, zoom: 1, light: 'phase6', inset: true, winH: 900,
  clipId: null, playing: true, loop: true, speed: 1, t: 0, target: 0,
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
document.title = 'POWER DIVIDE — Phase 6 외형·애니메이션 검수';
const app = document.getElementById('art-app')!;
app.innerHTML = `
  <aside id="ctrl" aria-label="검수 조작"><h1>POWER DIVIDE <span>Phase 6 외형·애니메이션 검수 (실제 게임 리그)</span></h1></aside>
  <main id="view" aria-label="미리보기">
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
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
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
interface Bot { cfg: RobotCfg; rig: RobotRig; holder: THREE.Group; scale: number; label: HTMLButtonElement }
let bots: Bot[] = [];

const scaleOf = (role: string) => (role === 'player' ? 1 : ENEMIES[role]?.scale ?? 1);

function applyLoadout(rig: RobotRig, cfg: RobotCfg) {
  for (const slot of ['armL', 'armR'] as ArmSlot[]) {
    const id = cfg[slot];
    if (id && PARTS[id]?.held) {
      rig.setPart(slot, 'basic_arm');
      rig.setHeld(slot, id);
    } else {
      rig.setHeld(slot, null);
      rig.setPart(slot, id === 'stub' ? null : id);
    }
  }
  rig.setPart('extra', cfg.extra);
  rig.setPart('legs', cfg.legs);
  rig.armor.forceStage(cfg.stage);
}

function buildBot(cfg: RobotCfg): Omit<Bot, 'label'> {
  const colors = cfg.role === 'player' ? PLAYER_COLORS : ENEMIES[cfg.role];
  const look = lookFor(cfg.role === 'player' ? null : cfg.role, colors.bodyColor, colors.eyeColor);
  if (cfg.head) look.head = cfg.head;
  const scale = scaleOf(cfg.role);
  const rig = new RobotRig({ bodyColor: colors.bodyColor, eyeColor: colors.eyeColor, scale, look });
  rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  applyLoadout(rig, cfg);
  const holder = new THREE.Group();
  holder.add(rig.root);
  scene.add(holder);
  return { cfg, rig, holder, scale };
}

const selCfg = (over: Partial<RobotCfg> = {}): RobotCfg => ({
  role: state.role, armL: state.armL, armR: state.armR, legs: state.legs, extra: state.extra || null,
  stage: state.stage, title: roleName(state.role), ...over,
});

function enemyCfg(id: string): RobotCfg {
  const d = ENEMIES[id];
  return {
    role: id, armL: d.parts.armL ?? null, armR: d.parts.armR ?? null, legs: d.parts.legs ?? null, extra: d.parts.extra ?? null,
    stage: state.stage, title: `${enemyName(id)} ×${d.scale}`,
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
    case 'upper': {
      const ids = Object.keys(ENEMIES).filter((id) => (ROLE_LOOKS[id]?.tier ?? 'lower') === state.mode);
      const list = ids.map(enemyCfg);
      if (state.mode === 'lower') list.unshift({ ...selCfg({ role: 'player', armL: 'basic_arm', armR: 'basic_arm', legs: 'legs_biped', extra: null }), title: '플레이어 (기본)' });
      return list;
    }
  }
}

function disposeBots() {
  const clip = currentClip();
  for (const b of bots) {
    clip?.reset?.(b.rig);
    b.rig.dispose();
    b.holder.removeFromParent();
    b.label.remove();
  }
  bots = [];
}

function rebuild() {
  disposeBots();
  const cfgs = lineup();
  // place side by side, spacing by scale
  const widths = cfgs.map((c) => 1.35 * scaleOf(c.role) + 0.55);
  const total = widths.reduce((a, b) => a + b, 0);
  let x = -total / 2;
  cfgs.forEach((cfg, i) => {
    const b = buildBot(cfg);
    b.holder.position.x = x + widths[i] / 2;
    x += widths[i];
    const label = el('button', { type: 'button', class: 'rlabel', id: `robot-${i}`, 'aria-label': `로봇 선택: ${cfg.title}` }, cfg.title);
    label.addEventListener('click', () => { state.target = i; announce(`선택: ${cfg.title}`); syncUi(); });
    labelsEl.appendChild(label);
    bots.push({ ...b, label });
  });
  state.target = Math.min(state.target, bots.length - 1);
  const clip = currentClip();
  if (clip) for (const b of bots) clip.setup?.(b.rig);
  applyYaw();
}

function applyYaw() {
  const yaw = THREE.MathUtils.degToRad(VIEW_YAW[state.view] + state.yaw);
  for (const b of bots) b.holder.rotation.y = yaw;
}

function applyStage() {
  const perBot = state.mode === 'armorFrame' || state.mode === 'stages';
  for (const b of bots) {
    if (!perBot) b.cfg.stage = state.stage;
    b.rig.armor.forceStage(b.cfg.stage);
  }
}

// ------------------------------------------------------------------ animation
function currentClip(): AnimClip | null {
  return state.clipId ? ANIM_CLIPS.find((c) => c.id === state.clipId) ?? null : null;
}

/** Switch clip: previous clip's reset(), restore the selected loadout, then the new clip's setup(). */
function selectClip(id: string | null) {
  const prev = currentClip();
  for (const b of bots) {
    prev?.reset?.(b.rig);
    applyLoadout(b.rig, b.cfg);
  }
  state.clipId = id;
  const clip = currentClip();
  state.t = 0;
  state.playing = true;
  if (clip) {
    state.loop = clip.loop;
    for (const b of bots) clip.setup?.(b.rig);
    announce(`애니메이션 재생: ${clip.label}`);
  } else announce('애니메이션 정지 (기본 자세)');
}

function restartClip() {
  const clip = currentClip();
  if (!clip) return;
  for (const b of bots) {
    clip.reset?.(b.rig);
    applyLoadout(b.rig, b.cfg);
    clip.setup?.(b.rig);
    clip.step(b.rig, 0, 0);
  }
  state.t = 0;
  state.playing = true;
  announce(`처음부터 재생: ${clip.label}`);
}

const IDLE = { speed: 0, speed01: 0, moveYaw: 0, aimYaw: 0 };

function stepAnimation(dt: number) {
  const clip = currentClip();
  if (!clip) {
    for (const b of bots) b.rig.update(dt, IDLE);
    return;
  }
  if (!state.playing) return;
  const sdt = dt * state.speed;
  state.t += sdt;
  if (state.t > clip.duration) {
    if (state.loop) state.t %= clip.duration;
    else { state.t = clip.duration; state.playing = false; announce(`재생 완료: ${clip.label}`); syncUi(); }
  }
  for (const b of bots) clip.step(b.rig, state.t, sdt);
}

// ------------------------------------------------------------------ presets
interface Preset { id: string; label: string; apply: () => void }
const setLoadout = (role: string, armL: string, armR: string, legs: string, extra = '') => Object.assign(state, { role, armL, armR, legs, extra });
const PRESETS: Preset[] = [
  { id: 'preset-player', label: '플레이어 기본', apply: () => { setLoadout('player', 'basic_arm', 'basic_arm', 'legs_biped'); Object.assign(state, { mode: 'single', stage: 0, view: 'front' }); } },
  { id: 'preset-hammer-cannon', label: '해머+기관포 궤도', apply: () => { setLoadout('player', 'hammer_arm', 'blaster_arm', 'legs_tracked'); Object.assign(state, { mode: 'single', view: 'quarter' }); } },
  { id: 'preset-shield-rivet', label: '방패+리벳건 경비', apply: () => { setLoadout('warden', 'shield_arm', 'gun_arm', 'legs_biped'); Object.assign(state, { mode: 'single', view: 'quarter' }); } },
  { id: 'preset-armor-frame', label: '장갑 vs 골격', apply: () => { Object.assign(state, { mode: 'armorFrame', view: 'front' }); } },
  { id: 'preset-stages', label: '손상 단계 전체', apply: () => { Object.assign(state, { mode: 'stages', view: 'front' }); } },
  { id: 'preset-lineup', label: '역할 라인업 (하층)', apply: () => { Object.assign(state, { mode: 'lower', view: 'quarter', stage: 0 }); } },
  { id: 'preset-lineup-upper', label: '역할 라인업 (상층)', apply: () => { Object.assign(state, { mode: 'upper', view: 'quarter', stage: 0 }); } },
  { id: 'preset-heads', label: '역할 머리 비교', apply: () => { setLoadout('player', 'basic_arm', 'basic_arm', 'legs_biped'); Object.assign(state, { mode: 'heads', view: 'front', stage: 0 }); } },
];

function applyPreset(p: Preset) {
  p.apply();
  state.yaw = 0;
  state.zoom = 1;
  state.target = 0;
  rebuild();
  announce(`비교 프리셋: ${p.label}`);
}

// ------------------------------------------------------------------ controls
{
  const g = group(ctrl, '비교 프리셋', 'grp-presets');
  for (const p of PRESETS) btn(g.box, p.id, p.label, () => applyPreset(p));
}
{
  const g = group(ctrl, '보기 모드', 'grp-mode');
  for (const m of Object.keys(MODE_LABEL) as Mode[]) {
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
  g.sec.appendChild(el('p', { class: 'hint' }, '라인업 모드에서는 각 역할의 실제 장착 파츠·크기를 사용합니다. 든 물건(찌그러진 철판)은 고철 팔 위에 쥔 상태로 표시합니다.'));
}
{
  const g = group(ctrl, '손상 단계 (장갑)', 'grp-stage');
  for (let s = 0; s <= 4; s++) {
    btn(g.box, `stage-${s}`, STAGE_LABEL[s], () => { state.stage = s; applyStage(); announce(`손상 단계 ${s} 적용`); }, () => state.stage === s, `손상 단계 ${STAGE_LABEL[s]}`);
  }
  g.sec.appendChild(el('p', { class: 'hint' }, '「장갑 vs 골격」·「손상 단계」 모드는 로봇마다 단계가 고정됩니다.'));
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
}
{
  const g = group(ctrl, '게임 화면 크기 미리보기', 'grp-inset');
  btn(g.box, 'inset-toggle', '실제 크기 인셋 표시', () => { state.inset = !state.inset; }, () => state.inset);
  btn(g.box, 'inset-h900', '기준 창 1600×900', () => { state.winH = 900; }, () => state.winH === 900);
  btn(g.box, 'inset-h1080', '기준 창 1920×1080', () => { state.winH = 1080; }, () => state.winH === 1080);
  g.sec.appendChild(el('p', { class: 'hint' }, '선택 로봇을 게임 카메라(피치/FOV/거리)로 1:1 픽셀 크기로 잘라 보여 줍니다. 52°·65°는 게임 프리셋 값, 35°·45°는 비교 후보(FOV 40, 거리 20).'));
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
  const sp = el('div', { class: 'btns', style: 'margin-top:4px' });
  g.sec.appendChild(sp);
  for (const [k, v] of SPEEDS) btn(sp, `speed-${k}`, `${v}×`, () => { state.speed = v; announce(`재생 속도 ${v}×`); }, () => state.speed === v, `재생 속도 ${v}배`);
  g.sec.appendChild(el('p', { class: 'hint' }, '클립은 제자리에서 재생됩니다(보행은 러닝머신처럼). 클립 전환 시 이전 클립을 초기화하고 선택한 파츠 구성을 복원한 뒤 새 클립을 준비합니다. 표시된 모든 로봇에 같은 클립이 적용됩니다.'));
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
    ['모델(역할)', c ? `${roleName(c.role)} · 머리 ${HEAD_LABEL[b.rig.look.head]} · ${b.rig.look.tier === 'upper' ? '상층' : '하층'} · ×${b.scale}` : '-'],
    ['왼팔', c ? pName(c.armL) : '-'],
    ['오른팔', c ? pName(c.armR) : '-'],
    ['하체', c ? pName(c.legs ?? 'legs_biped') : '-'],
    ['보조', c ? pName(c.extra) : '-'],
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

// ------------------------------------------------------------------ render
const focus = new THREE.Vector3();
const tmpV = new THREE.Vector3();
const capEls = [el('div', { class: 'split-cap' }, LIGHT_LABEL.legacy), el('div', { class: 'split-cap' }, LIGHT_LABEL.phase6)];
capEls.forEach((c) => viewEl.appendChild(c));

function fitCamera(aspect: number) {
  let minX = Infinity, maxX = -Infinity, maxS = 1;
  for (const b of bots) {
    minX = Math.min(minX, b.holder.position.x - 0.9 * b.scale);
    maxX = Math.max(maxX, b.holder.position.x + 0.9 * b.scale);
    maxS = Math.max(maxS, b.scale);
  }
  if (!bots.length) { minX = -1; maxX = 1; }
  const W = maxX - minX, H = 2.7 * maxS;
  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const d = (Math.max(H / 2 / tanV, W / 2 / (tanV * aspect)) * 1.4) / state.zoom;
  const el2 = THREE.MathUtils.degToRad(VIEW_ELEV[state.view]);
  const cx = (minX + maxX) / 2, cy = H * 0.42;
  cam.aspect = aspect;
  cam.updateProjectionMatrix();
  cam.position.set(cx, cy + Math.sin(el2) * d, Math.cos(el2) * d);
  cam.lookAt(cx, cy, 0);
  cam.updateMatrixWorld();
}

function placeLabels(x0: number, w: number, h: number) {
  bots.forEach((b, i) => {
    tmpV.set(0, 2.75 * b.scale, 0);
    b.holder.localToWorld(tmpV);
    tmpV.project(cam);
    const visible = tmpV.z < 1 && Math.abs(tmpV.x) <= 1.05;
    b.label.style.display = visible ? '' : 'none';
    b.label.style.left = `${x0 + (tmpV.x * 0.5 + 0.5) * w}px`;
    // stagger every other label in long lineups so neighbouring titles don't overlap
    b.label.style.top = `${(-tmpV.y * 0.5 + 0.5) * h - (bots.length > 3 && i % 2 ? 26 : 0)}px`;
  });
}

function render() {
  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  const target = bots[state.target];
  focus.set(0, 0, 0);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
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
  placeLabels(0, hw, h);

  // game-size inset: crop of a virtual game window at 1:1 pixel scale around the selected robot
  if (state.inset && target) {
    if (split) applyLighting(LIGHTING.phase6, focus);
    const winW = state.winH === 1080 ? 1920 : 1600, winH = state.winH;
    const cr = renderer.domElement.getBoundingClientRect();
    target.holder.getWorldPosition(tmpV);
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
      const y = h - yTop - th;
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
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  stepAnimation(dt);
  render();
  readoutT += dt;
  if (readoutT > 0.1) { readoutT = 0; syncReadout(); }
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ start
resize();
const initial = PRESETS.find((p) => p.id === `preset-${new URLSearchParams(location.search).get('preset')}`);
if (initial) applyPreset(initial);
else rebuild();
syncUi();
requestAnimationFrame(frame);

// handle for automated review / smoke tests
(window as unknown as { __review: unknown }).__review = {
  state,
  get robots() { return bots.map((b) => ({ title: b.cfg.title, stage: b.rig.damageStage, parts: { ...b.cfg }, legsKind: b.rig.legsKind })); },
  clips: ANIM_CLIPS.map((c) => c.id),
  get gpu() { return { ...renderer.info.memory }; },
};
