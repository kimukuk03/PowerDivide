import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DraftRobot, type DraftConfig, type MarkerKind } from './draftRobot';
import { PALETTE_SWATCHES, type Tier } from './kit';
import type { HeadId } from './heads';
import type { TorsoId } from './upperDrafts';
import type { LegsId, Proportion } from './legDrafts';
import { HAMMER_HEAD_Y, PLATE_POSE, PROPOSED_SLAM_REST, type ArmId } from './armDrafts';
import { REST_ANGLE } from '../../robot/rig';
import { ARM_NOTES, HEAD_NOTES, LEGS_NOTES, PROP_NOTES, TIER_NOTES, TORSO_NOTES, type Note } from './notes';
import { GROWTH, HEAD_LABEL, HEAD_ORDER, ROLES, type RolePreset } from './roles';
import { CSS } from './style';

/**
 * Art pre-production review page (art-preview.html), Phase 5.
 * Standalone: builds its own scene from draft modules; the game is untouched.
 */

type Mode = 'single' | 'heads' | 'roles' | 'growth' | 'tiers' | 'props' | 'legs' | 'arms' | 'hammerFix' | 'plateFix';
type View = 'front' | 'side' | 'back' | 'orbit' | 'quarter' | 'quarterZoom' | 'gridBody' | 'gridHead';

interface State {
  mode: Mode;
  head: HeadId;
  torso: TorsoId;
  prop: Proportion;
  legs: LegsId;
  armL: ArmId;
  armR: ArmId;
  tier: Tier;
  back: boolean;
  guard: boolean;
  fixHammer: boolean;
  fixPlate: boolean;
  sockets: boolean;
  spin: boolean;
  yaw: number;
  view: View;
  /** Selected robot in a lineup (head pick, inset camera, notes). */
  target: number;
}

const state: State = {
  mode: 'single', head: 'worker', torso: 'std', prop: 'sd3', legs: 'biped', armL: 'basic', armR: 'gun', tier: 'lower',
  back: false, guard: false, fixHammer: true, fixPlate: true, sockets: false, spin: false, yaw: 0, view: 'front', target: 0,
};
/** Per-robot head pick in lineup modes, key `${mode}:${index}`. */
const headPick = new Map<string, HeadId>();

// game camera constants (src/core/cameraRig.ts preset persp52 / BALANCE.camera)
const GAME_FOV = 40, GAME_PITCH = THREE.MathUtils.degToRad(52), GAME_DIST = 20, GAME_TARGET_Y = 1;
const isGame = (v: View) => v === 'quarter' || v === 'quarterZoom';
const isGrid = (v: View) => v === 'gridBody' || v === 'gridHead';

// ------------------------------------------------------------------ DOM
const styleEl = document.createElement('style');
styleEl.textContent = CSS;
document.head.appendChild(styleEl);
const app = document.getElementById('art-app')!;
app.innerHTML = `
  <aside id="ctrl"><h1>POWER DIVIDE <span>외형 초안 검수 (Phase 5 아트 디렉션, 보관본) · <a href="?" style="color:#40c0e0">Phase 6 검수 페이지로</a></span></h1><div id="ctrl-body"></div></aside>
  <main id="view">
    <div id="labels"></div>
    <div id="readout"></div>
    <div id="legend" hidden></div>
    <div id="inset-frame"><span>게임 화면 실제 크기 (쿼터뷰 52°, FOV 40, 거리 20) · 선택 로봇 추적</span></div>
    <div id="viewbar"></div>
  </main>
  <aside id="notes"></aside>`;
const ctrl = document.getElementById('ctrl-body')!;
const viewEl = document.getElementById('view')!;
const labelsEl = document.getElementById('labels')!;
const readoutEl = document.getElementById('readout')!;
const legendEl = document.getElementById('legend')!;
const notesEl = document.getElementById('notes')!;
const insetFrame = document.getElementById('inset-frame')!;
const viewbar = document.getElementById('viewbar')!;

// ------------------------------------------------------------------ scene (game-like lighting)
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.autoClear = false;
viewEl.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15171a);
scene.fog = new THREE.Fog(0x15171a, 45, 90);
scene.add(new THREE.HemisphereLight(0xb8c4d0, 0x3a3020, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
sun.position.set(12, 25, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 70 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
// review-only front fill light (off in the game views so those match the game lighting)
const fill = new THREE.DirectionalLight(0xc8d8ff, 0.7);
fill.position.set(-4, 3, 10);
scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.95, metalness: 0.05 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(60, 60, 0x4a4c50, 0x34363a);
grid.position.y = 0.004;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
const gameCam = new THREE.PerspectiveCamera(GAME_FOV, 1, 0.5, 250);
const cellCam = new THREE.PerspectiveCamera(30, 1, 0.05, 100);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1.2, 0);

// ------------------------------------------------------------------ lineups
interface Entry { cfg: DraftConfig; title: string }
let robots: { robot: DraftRobot; title: string }[] = [];

const fixes = () => ({ hammer: state.fixHammer, plate: state.fixPlate });

function baseCfg(): DraftConfig {
  return {
    head: state.head, torso: state.torso, prop: state.prop, legs: state.legs, armL: state.armL, armR: state.armR,
    back: state.back, tier: state.tier, guard: state.guard, fix: fixes(),
  };
}

function fromPreset(r: RolePreset): DraftConfig {
  return {
    head: r.head, torso: r.torso, prop: state.prop, legs: r.legs, armL: r.armL, armR: r.armR, back: r.back,
    tier: r.tier, partTier: r.partTier, guard: false, fix: fixes(), scale: r.scale,
  };
}

const LEG_LABEL: Record<LegsId, string> = { biped: '2족', tracked: '궤도', wheeled: '바퀴', thruster: '추진기' };
const ARM_LABEL: Record<ArmId, string> = {
  stub: '팔 잔해', basic: '기본 팔', hammer: '해머', gun: '리벳건', laser: '레이저', blaster: '블래스터', scrap: '고철판', shield: '방패',
};

function lineup(): Entry[] {
  const b = baseCfg();
  const lean: DraftConfig = { ...b, torso: 'std', legs: 'biped', armL: 'basic', armR: 'basic', back: false, guard: false };
  switch (state.mode) {
    case 'single': return [{ cfg: b, title: '' }];
    case 'heads': return HEAD_ORDER.map((h) => ({ cfg: { ...lean, head: h }, title: HEAD_LABEL[h] }));
    case 'roles': return ROLES.map((r) => ({ cfg: fromPreset(r), title: `${r.title} ×${r.scale}` }));
    case 'growth': return GROWTH.map((r) => ({ cfg: fromPreset(r), title: r.title }));
    case 'tiers': return [{ cfg: { ...b, tier: 'lower' }, title: '하층 (고철)' }, { cfg: { ...b, tier: 'upper' }, title: '상층 (엘리트)' }];
    case 'props': return [{ cfg: { ...b, prop: 'sd2' }, title: '1:2 대두 SD (비교)' }, { cfg: { ...b, prop: 'sd3' }, title: '1:3 표준 SD (1순위)' }];
    case 'legs': return (['biped', 'tracked', 'wheeled', 'thruster'] as LegsId[]).map((l) => ({ cfg: { ...b, legs: l }, title: LEG_LABEL[l] }));
    case 'arms': return ([['stub', 'basic'], ['hammer', 'gun'], ['laser', 'blaster'], ['scrap', 'shield']] as [ArmId, ArmId][])
      .map(([l, r]) => ({ cfg: { ...b, armL: l, armR: r, guard: false }, title: `왼 ${ARM_LABEL[l]} / 오른 ${ARM_LABEL[r]}` }));
    case 'hammerFix': {
      const h = (legs: LegsId, on: boolean): Entry => ({
        // hammer on the LEFT arm (+X) so the side view (camera at +X) shows it unoccluded
        cfg: { ...b, legs, armL: 'hammer', armR: 'basic', back: false, fix: { hammer: on, plate: state.fixPlate } },
        title: `${LEG_LABEL[legs]} · ${on ? '제안 (휴식 -0.75, 손잡이 단축)' : '현재 (휴식 -0.35)'}`,
      });
      return [h('biped', false), h('biped', true), h('tracked', false), h('tracked', true)];
    }
    case 'plateFix': {
      const p = (on: boolean, guard: boolean, title: string): Entry => ({
        cfg: { ...b, legs: 'biped', armL: 'scrap', armR: 'basic', back: false, guard, fix: { hammer: state.fixHammer, plate: on } }, title,
      });
      return [p(false, false, '현재 · 휴식 (쟁반)'), p(true, false, '제안 · 휴식 (전완 옆 세로)'), p(true, true, '가드 (현재/제안 동일)')];
    }
  }
}

const pickKey = (i: number) => `${state.mode}:${i}`;

// ------------------------------------------------------------------ socket overlay
const overlay = new THREE.Group();
overlay.renderOrder = 10;
scene.add(overlay);

const KIND_COLOR: Record<MarkerKind, number> = {
  shoulder: 0xffd040, back: 0xff60ff, head: 0x80ff80, core: 0x40e0ff, hip: 0xffffff, legs: 0xff8040,
  muzzle: 0xff3030, tip: 0xff9090, held: 0xc0a080,
};
const KIND_LABEL: Record<MarkerKind, string> = {
  shoulder: '어깨 피벗 armL/armR (노란 선 = 팔 방향 -Y)', back: '등 소켓 back(extra)', head: '머리 소켓 head',
  core: '코어 core', hip: 'upper 원점 (hipHeight)', legs: 'legs 마운트 (지면, 이동 방향 회전)',
  muzzle: 'muzzle (발사 지점)', tip: 'tip (타격 지점)', held: '손 / 든 물건 (setHeld holder)',
};

interface Gizmo { obj: THREE.Object3D; g: THREE.Group; label: HTMLDivElement | null }
let gizmos: Gizmo[] = [];

function noDepth<T extends THREE.Material>(mat: T): T {
  mat.depthTest = false;
  mat.depthWrite = false;
  mat.transparent = true;
  return mat;
}

function buildOverlay() {
  clearOverlay();
  const showLabels = robots.length === 1;
  robots.forEach(({ robot }) => {
    for (const mk of robot.markers) {
      const g = new THREE.Group();
      const dot = new THREE.Mesh(new THREE.SphereGeometry(mk.axes ? 0.05 : 0.045, 10, 8), noDepth(new THREE.MeshBasicMaterial({ color: KIND_COLOR[mk.kind] })));
      dot.renderOrder = 20;
      g.add(dot);
      if (mk.axes) {
        const ax = new THREE.AxesHelper(0.32);
        noDepth(ax.material as THREE.Material);
        ax.renderOrder = 20;
        g.add(ax);
      }
      if (mk.kind === 'shoulder') {
        const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -0.6, 0)]);
        const line = new THREE.Line(geo, noDepth(new THREE.LineBasicMaterial({ color: 0xffd040 })));
        line.renderOrder = 20;
        g.add(line);
      }
      overlay.add(g);
      let label: HTMLDivElement | null = null;
      if (showLabels) {
        label = document.createElement('div');
        label.className = 'lbl';
        label.textContent = mk.label;
        label.style.borderColor = '#' + KIND_COLOR[mk.kind].toString(16).padStart(6, '0');
        labelsEl.appendChild(label);
      }
      gizmos.push({ obj: mk.obj, g, label });
    }
    const at = new THREE.Vector3(0, 0.03, 0);
    const fwd = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), at, 1.3, 0x4080ff, 0.2, 0.12);
    const left = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), at, 1.0, 0xff4040, 0.2, 0.12);
    for (const a of [fwd, left]) a.traverse((o) => { const mm = (o as THREE.Mesh).material as THREE.Material | undefined; if (mm) noDepth(mm); o.renderOrder = 19; });
    const arrows = new THREE.Group();
    arrows.add(fwd, left);
    overlay.add(arrows);
    gizmos.push({ obj: robot.root, g: arrows, label: null });
  });
  legendEl.innerHTML = `<b>소켓 표준 (src/robot/rig.ts SOCKET_LAYOUT 과 동일)</b>
    <div class="row"><i style="background:#ff4040"></i>X+ = 로봇 왼쪽 &nbsp;<i style="background:#40ff40"></i>Y+ 위 &nbsp;<i style="background:#4080ff"></i>Z+ = 전방</div>
    ${(Object.keys(KIND_LABEL) as MarkerKind[]).map((k) => `<div class="row"><i style="background:#${KIND_COLOR[k].toString(16).padStart(6, '0')}"></i>${KIND_LABEL[k]}</div>`).join('')}
    <div class="sub">축 표시는 로봇 회전(yaw)과 함께 돈다. 바닥 화살표: 파랑 = 전방(+Z), 빨강 = 왼쪽(+X). 팔 피벗은 rot.z ±0.1(바깥) + rot.x 휴식각(REST_ANGLE).</div>`;
}

function clearOverlay() {
  for (const gz of gizmos) {
    gz.g.removeFromParent();
    gz.g.traverse((o) => {
      const mm = o as THREE.Mesh;
      mm.geometry?.dispose();
      (mm.material as THREE.Material | undefined)?.dispose();
    });
    gz.label?.remove();
  }
  gizmos = [];
}

const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion();
function updateOverlay() {
  const on = state.sockets && !isGrid(state.view);
  overlay.visible = on;
  legendEl.hidden = !on;
  if (!on) { for (const gz of gizmos) if (gz.label) gz.label.style.display = 'none'; return; }
  const rect = renderer.domElement.getBoundingClientRect();
  for (const gz of gizmos) {
    gz.obj.getWorldPosition(tmpV);
    gz.g.position.copy(tmpV);
    gz.obj.getWorldQuaternion(tmpQ);
    gz.g.quaternion.copy(tmpQ);
    if (gz.label) {
      const p = tmpV.clone().project(camera);
      const visible = p.z < 1 && state.view !== 'quarter';
      gz.label.style.display = visible ? 'block' : 'none';
      gz.label.style.transform = `translate(${((p.x + 1) / 2) * rect.width + 10}px, ${((1 - p.y) / 2) * rect.height - 8}px)`;
    }
  }
}

// ------------------------------------------------------------------ build / layout
function rebuild() {
  for (const r of robots) r.robot.dispose();
  robots = [];
  lineup().forEach((e, i) => {
    const pick = headPick.get(pickKey(i));
    const cfg = pick ? { ...e.cfg, head: pick } : e.cfg;
    robots.push({ robot: new DraftRobot(cfg), title: e.title });
  });
  state.target = Math.min(state.target, robots.length - 1);
  for (const r of robots) scene.add(r.robot.root);
  layout();
  buildOverlay();
  renderTitles();
  renderTargets();
  renderNotes();
  renderReadout();
  syncButtons();
}

/** Robot footprint width (m) for spacing. */
const footprint = (r: DraftRobot) => 2.0 * (r.cfg.scale ?? 1) + 0.6;

/** Layout key: one row across X (front/back/orbit), one row along Z (side), two rows (game camera). */
type LayoutKind = 'rowX' | 'rowZ' | 'grid2';
const layoutKind = (v: View): LayoutKind => (isGame(v) && robots.length > 4 ? 'grid2' : v === 'side' ? 'rowZ' : 'rowX');

function layout() {
  const kind = layoutKind(state.view);
  const n = robots.length;
  const rows = kind === 'grid2' ? 2 : 1;
  const perRow = Math.ceil(n / rows);
  for (let row = 0; row < rows; row++) {
    const items = robots.slice(row * perRow, (row + 1) * perRow);
    const total = items.reduce((s, r) => s + footprint(r.robot), 0);
    let x = -total / 2;
    // front / game cameras sit at +Z looking toward -Z, so +X is screen-right: lay out left -> right.
    // side camera sits at +X looking toward -X, so screen-right is -Z.
    for (const it of items) {
      const w = footprint(it.robot);
      const c = x + w / 2;
      if (kind === 'rowZ') it.robot.root.position.set(0, 0, -c);
      else it.robot.root.position.set(c, 0, rows === 1 ? 0 : (row === 0 ? -2.2 : 2.2));
      x += w;
    }
  }
}

function rowWidth() {
  if (!robots.length) return 2;
  let lo = Infinity, hi = -Infinity;
  for (const r of robots) {
    const w = footprint(r.robot) / 2;
    const p = r.robot.root.position;
    const c = layoutKind(state.view) === 'rowZ' ? -p.z : p.x;
    lo = Math.min(lo, c - w);
    hi = Math.max(hi, c + w);
  }
  return hi - lo;
}

// ------------------------------------------------------------------ views
function setView(v: View) {
  state.view = v;
  layout();
  const maxScale = Math.max(...robots.map((r) => r.robot.cfg.scale ?? 1));
  const tgt = new THREE.Vector3(0, 1.25 * maxScale, 0);
  camera.zoom = 1;
  camera.clearViewOffset();
  camera.fov = 35;
  controls.enabled = !isGrid(v);
  const aspect = Math.max(0.5, viewEl.clientWidth / Math.max(1, viewEl.clientHeight));
  const halfH = Math.tan(THREE.MathUtils.degToRad(35 / 2));
  const fitW = (rowWidth() / 2 + 0.6) / (halfH * aspect);
  const fitH = (1.6 * maxScale) / halfH;
  const d = Math.max(7.2, fitW, fitH);
  if (v === 'front') camera.position.set(0, tgt.y + 0.5, d);
  else if (v === 'side') camera.position.set(d, tgt.y + 0.5, 0);
  else if (v === 'back') camera.position.set(0, tgt.y + 0.5, -d);
  else if (v === 'orbit') camera.position.set(d * 0.7, tgt.y + 2.2, d * 0.7);
  else if (isGame(v)) {
    // in-game quarter view: same fov / pitch / distance / target height as CameraRig
    camera.fov = GAME_FOV;
    tgt.set(0, GAME_TARGET_Y, 0);
    camera.position.set(0, GAME_TARGET_Y + Math.sin(GAME_PITCH) * GAME_DIST, Math.cos(GAME_PITCH) * GAME_DIST);
    controls.enabled = false;
    if (v === 'quarterZoom') {
      // up to x3, but keep the whole lineup in frame
      const visW = (viewEl.clientWidth / window.innerHeight) * 2 * GAME_DIST * Math.tan(THREE.MathUtils.degToRad(GAME_FOV / 2));
      camera.zoom = THREE.MathUtils.clamp((visW * 0.9) / Math.max(1, rowWidth()), 1, 3);
    }
  }
  controls.target.copy(tgt);
  camera.lookAt(tgt);
  resize();
  renderTitles();
  syncButtons();
}

function resize() {
  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  renderer.setSize(w, h);
  const W = window.innerWidth, H = window.innerHeight;
  if (isGame(state.view)) {
    // crop of a full-window game frame: robots appear at exactly their in-game pixel size
    camera.aspect = W / H;
    camera.setViewOffset(W, H, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    camera.aspect = w / h;
  }
  camera.updateProjectionMatrix();
  const { iw, ih } = insetSize();
  insetFrame.style.width = iw + 'px';
  insetFrame.style.height = ih + 'px';
}

/** Game camera centred on the selected robot (cropped around the screen centre = real pixel size). */
function aimGameCam() {
  const W = window.innerWidth, H = window.innerHeight;
  const r = robots[state.target]?.robot;
  const p = r ? r.root.position : new THREE.Vector3();
  gameCam.aspect = W / H;
  gameCam.position.set(p.x, GAME_TARGET_Y + Math.sin(GAME_PITCH) * GAME_DIST, p.z + Math.cos(GAME_PITCH) * GAME_DIST);
  gameCam.lookAt(p.x, GAME_TARGET_Y, p.z);
  const { iw, ih } = insetSize();
  gameCam.setViewOffset(W, H, (W - iw) / 2, (H - ih) / 2, iw, ih);
  gameCam.updateProjectionMatrix();
}

function insetSize() {
  return { iw: 300, ih: 210 };
}

/** Grid cells (CSS px, origin top-left) for the close-up views. */
function gridCells() {
  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  const n = robots.length;
  const top = 70, pad = 6;
  const cols = n <= 3 ? n : n <= 4 ? 4 : n <= 6 ? 3 : 4;
  const rows = Math.ceil(n / cols);
  const cw = (w - pad * (cols + 1)) / cols, ch = (h - top - pad * (rows + 1)) / rows;
  return robots.map((_, i) => ({ x: pad + (i % cols) * (cw + pad), y: top + pad + Math.floor(i / cols) * (ch + pad), w: cw, h: ch }));
}

// ------------------------------------------------------------------ UI
type Opt<T> = { id: T; label: string };
const buttons: { el: HTMLButtonElement; active: () => boolean }[] = [];

function section(title: string, hint?: string) {
  const sec = document.createElement('section');
  sec.innerHTML = `<h3>${title}</h3>`;
  const row = document.createElement('div');
  row.className = 'btns';
  sec.appendChild(row);
  if (hint) sec.insertAdjacentHTML('beforeend', `<p class="hint">${hint}</p>`);
  ctrl.appendChild(sec);
  return row;
}

function group<K extends keyof State>(title: string, key: K, opts: Opt<State[K]>[], hint?: string) {
  const row = section(title, hint);
  for (const o of opts) {
    const b = document.createElement('button');
    b.textContent = o.label;
    b.onclick = () => {
      state[key] = o.id;
      if (key === 'mode') state.target = 0;
      rebuild();
      setView(key === 'mode' && state.view === 'gridHead' && o.id !== 'heads' ? 'front' : state.view);
    };
    row.appendChild(b);
    buttons.push({ el: b, active: () => state[key] === o.id });
  }
  return row;
}

const ARM_OPTS: Opt<ArmId>[] = (Object.keys(ARM_LABEL) as ArmId[]).map((id) => ({ id, label: ARM_LABEL[id] }));

group('모드', 'mode', [
  { id: 'single', label: '단일 조립' }, { id: 'heads', label: '역할 머리 비교' }, { id: 'roles', label: '역할별 로봇 (게임 배율)' },
  { id: 'growth', label: '성장: 시작 → 개조 → 중장' }, { id: 'tiers', label: '하층 vs 상층' }, { id: 'props', label: '1:2 vs 1:3' },
  { id: 'legs', label: '하체 4종' }, { id: 'arms', label: '무기 전체' }, { id: 'hammerFix', label: '해머 휴식 수정 전/후' },
  { id: 'plateFix', label: '고철판 자세 수정 전/후' },
], '비교 모드는 아래 선택값(비율·계급 등)을 공통으로 쓰고 비교 대상만 바꾼다. 역할/성장 모드는 프리셋 구성.');

const targetRow = section('선택 로봇 (머리 교체 대상 · 미니 게임 화면 추적)', '화면의 로봇을 클릭해도 선택된다. 머리 버튼은 단일 모드에서는 조립 로봇, 비교 모드에서는 선택 로봇의 머리를 바꾼다.');
{
  const b = document.createElement('button');
  b.textContent = '머리 선택 초기화';
  b.onclick = () => { for (const k of [...headPick.keys()]) if (k.startsWith(state.mode + ':')) headPick.delete(k); rebuild(); setView(state.view); };
  targetRow.parentElement!.appendChild(b);
}

{
  const row = section('머리 (역할 식별)', '랜턴은 감시/정찰 전용. 박서는 Phase 4 구안(비교용).');
  for (const h of HEAD_ORDER) {
    const b = document.createElement('button');
    b.textContent = HEAD_LABEL[h];
    b.onclick = () => {
      if (state.mode === 'single') state.head = h;
      else headPick.set(pickKey(state.target), h);
      rebuild();
      setView(state.view);
    };
    row.appendChild(b);
    buttons.push({ el: b, active: () => robots[state.target]?.robot.cfg.head === h });
  }
}
group('비율 (머리:몸)', 'prop', [{ id: 'sd3', label: '1:3 표준 SD (1순위)' }, { id: 'sd2', label: '1:2 대두 SD (비교)' }]);
group('계급 재질', 'tier', [{ id: 'lower', label: '하층 (고철)' }, { id: 'upper', label: '상층 (엘리트)' }], '역할/성장 모드는 프리셋 계급을 사용.');
group('몸통 (체급)', 'torso', [{ id: 'light', label: '경량' }, { id: 'std', label: '표준' }, { id: 'heavy', label: '중장' }]);
group('하체', 'legs', [{ id: 'biped', label: '2족' }, { id: 'tracked', label: '궤도' }, { id: 'wheeled', label: '바퀴' }, { id: 'thruster', label: '추진기' }]);
group('왼팔 (armL, +X)', 'armL', ARM_OPTS);
group('오른팔 (armR, -X)', 'armR', ARM_OPTS);
group('등 소켓 (extra)', 'back', [{ id: false, label: '없음' }, { id: true, label: '팩 (하층: 배터리 / 상층: 반응로)' }]);
group('방패·고철판 자세', 'guard', [{ id: false, label: '휴식' }, { id: true, label: '가드 (들어올림)' }]);
group('제안 수정: 해머', 'fixHammer', [{ id: false, label: '현재 계약' }, { id: true, label: '제안 적용' }], '제안 = 휴식각 -0.75 + 머리 중심 -1.08 (현재 -0.35 / -1.25).');
group('제안 수정: 고철판', 'fixPlate', [{ id: false, label: '현재 계약' }, { id: true, label: '제안 적용' }], '제안 = 휴식 시 전완 바깥 세로, 가드 시 현재 자세.');

{
  const row = section('표시');
  const toggle = (label: string, key: 'sockets' | 'spin') => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { state[key] = !state[key]; syncButtons(); };
    row.appendChild(b);
    buttons.push({ el: b, active: () => state[key] });
  };
  toggle('소켓 오버레이', 'sockets');
  toggle('자동 회전', 'spin');
  const yaw = document.createElement('div');
  yaw.className = 'yaw';
  yaw.innerHTML = `<label>로봇 방향 <input type="range" min="-180" max="180" step="5" value="0"><span>0°</span></label>`;
  const input = yaw.querySelector('input')!;
  const out = yaw.querySelector('span')!;
  input.oninput = () => { state.yaw = Number(input.value); out.textContent = `${state.yaw}°`; };
  row.parentElement!.appendChild(yaw);
}

const VIEWS: Opt<View>[] = [
  { id: 'front', label: '정면' }, { id: 'side', label: '측면 (왼쪽 +X)' }, { id: 'back', label: '후면' }, { id: 'orbit', label: '자유 궤도' },
  { id: 'quarter', label: '게임 쿼터뷰 (실제 크기)' }, { id: 'quarterZoom', label: '게임 쿼터뷰 확대 (최대 ×3)' },
  { id: 'gridBody', label: '전신 클로즈업 그리드' }, { id: 'gridHead', label: '머리 클로즈업 그리드' },
];
for (const v of VIEWS) {
  const b = document.createElement('button');
  b.textContent = v.label;
  b.onclick = () => setView(v.id);
  viewbar.appendChild(b);
  buttons.push({ el: b, active: () => state.view === v.id });
}

function renderTargets() {
  targetRow.innerHTML = '';
  robots.forEach((r, i) => {
    const b = document.createElement('button');
    b.textContent = r.title || '조립 로봇';
    b.classList.toggle('on', i === state.target);
    b.onclick = () => selectTarget(i);
    targetRow.appendChild(b);
  });
}

function selectTarget(i: number) {
  state.target = i;
  renderTargets();
  renderNotes();
  renderReadout();
  syncButtons();
}

function syncButtons() {
  for (const b of buttons) b.el.classList.toggle('on', b.active());
}

// click a robot to select it
const ray = new THREE.Raycaster();
let downAt: [number, number] | null = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const px = e.clientX - rect.left, py = e.clientY - rect.top;
  if (isGrid(state.view)) {
    const i = gridCells().findIndex((c) => px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h);
    if (i >= 0) selectTarget(i);
    return;
  }
  ray.setFromCamera(new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1), camera);
  const hits = ray.intersectObjects(robots.map((r) => r.robot.root), true);
  if (!hits.length) return;
  const i = robots.findIndex((r) => { let o: THREE.Object3D | null = hits[0].object; while (o) { if (o === r.robot.root) return true; o = o.parent; } return false; });
  if (i >= 0) selectTarget(i);
});

// ------------------------------------------------------------------ notes
function noteHtml(tag: string, n: Note | undefined) {
  if (!n) return '';
  return `<article><h4><em>${tag}</em>${n.name}</h4>
    <p><b>역할</b> ${n.role}</p><p><b>실루엣 의도</b> ${n.silhouette}</p><p><b>가독성</b> ${n.readability}</p></article>`;
}

function swatches(t: Tier) {
  return `<div class="sw">${PALETTE_SWATCHES[t].map((s) => `<span><i style="background:#${s.color.toString(16).padStart(6, '0')}"></i>${s.label}</span>`).join('')}</div>`;
}

const f2 = (v: number) => v.toFixed(2);

const MODE_NOTE: Record<Mode, string> = {
  single: '모든 선택값으로 로봇 1대를 조립. 소켓 오버레이로 GLB 원점/축 확인.',
  heads: '같은 표준 몸통(2족, 기본 팔)에 역할 머리만 교체. 머리 = 역할 식별(시각 전용, 스탯·이식 없음). "머리 클로즈업 그리드"와 "게임 쿼터뷰"를 함께 볼 것.',
  roles: 'src/config/enemies.ts 의 실제 장비 + 게임 배율(scale)로 역할 라인업. 머리·몸통·계급은 Phase 5 제안. 게임 쿼터뷰에서는 2줄 배치.',
  growth: '플레이어 성장 실루엣: ① 팔 하나 잃은 고철 → ② 주운 무기·판·배터리팩 → ③ 상층 파츠 이식(팔·하체·등은 상층 재질, 몸통·머리는 하층 그대로).',
  tiers: '같은 구성, 계급 재질만 다름(모듈 공유 + 재질 교체 = 에셋 수 절약).',
  props: '같은 구성, 비율만 다름. 1:3 이 1순위 후보, 1:2 는 비교용.',
  legs: '하체 4종. 쿼터뷰에서 바닥 윤곽(2족 = 기둥 2개, 궤도 = 넓은 사각, 바퀴 = 높은 원, 추진기 = 팽이 + 발광 링)으로 구분.',
  arms: '기존 무기 7종 + 팔 잔해. 무기 색 코드는 게임 parts.ts accent 와 동일.',
  hammerFix: '검수 지적: 휴식 자세에서 해머 머리가 다리/궤도에 박힘. 하체(2족·궤도)마다 현재 계약 → 제안 순서. 해머는 왼팔(+X)에 달아 측면 뷰에서 보이게 함. 측면·게임 쿼터뷰 확대로 비교.',
  plateFix: '검수 지적: 고철판이 휴식 시 쟁반처럼 보임(특히 위에서 보는 게임 카메라). 현재 휴식 / 제안 휴식 / 가드 비교. 고철판은 왼팔(+X), 휴식각 = REST_ANGLE.guard(-0.55, 게임과 동일). 게임 쿼터뷰 확대로 볼 것.',
};

function fixNotes() {
  return `<article><h4><em>제안</em>해머 휴식 자세 (rig 계약 변경안)</h4>
    <p><b>원인</b> REST_ANGLE.slam ${REST_ANGLE.slam} rad 에서 머리(중심 ${HAMMER_HEAD_Y.before}, 폭 ~1.0 m)가 거의 수직으로 매달려 어깨 피벗(x 0.62)에서 안쪽 다리(x 0.27±0.18) 및 궤도(x 0.5±0.2)와 겹침.</p>
    <p><b>제안</b> ① rig.ts REST_ANGLE.slam: ${REST_ANGLE.slam} → <b>${PROPOSED_SLAM_REST}</b> (해머를 앞으로 들고 있는 준비 자세, 다리 앞쪽으로 빠짐) ② partModels.hammer_arm 손잡이 0.15~0.17 m 단축 (머리 중심 -1.2 → -1.05, tip -1.4 → -1.25). armAngle 'slam' 공식은 그대로(내려찍기 후 -0.6 유지 → 휴식각으로 복귀).</p>
    <p><b>영향</b> 해머 사거리 판정은 config 수치(range)라 무관. 휴식 중 머리가 앞으로 나와 정면 실루엣이 더 위협적. 플레이어·인포서·저거넛·작업 로봇·가디언 공통.</p></article>
    <article><h4><em>제안</em>고철판 들기 자세 (rig.setHeld 계약 변경안)</h4>
    <p><b>원인</b> setHeld 는 holder 를 손 위치 (±${PLATE_POSE.hand[0]}, ${PLATE_POSE.hand[1]}, ${PLATE_POSE.hand[2]}) 에 고정하고 모델 면이 팔 방향(-Y). 가드(-1.35)에서는 정면을 막지만 휴식(-0.55)에서는 수평 = 쟁반.</p>
    <p><b>제안 (권장 B: 데이터 기반)</b> PartDef.visual 에 <code>heldPose?: { rest: { pos, rot }, raised: { pos, rot } }</code> 추가(왼팔 기준, 오른팔은 x·회전 미러). rig.update 에서 held 마다 k = clamp((REST_ANGLE.guard - pivot.rotation.x) / (REST_ANGLE.guard - GUARD_RAISED_ANGLE)) 로 holder 위치 lerp + 회전 slerp. 고철판 값: rest pos (±${PLATE_POSE.rest.pos[0]}, ${PLATE_POSE.rest.pos[1]}, ${PLATE_POSE.rest.pos[2]}), rest rot = Rx(+0.55)·Rz(∓(π/2-${PLATE_POSE.rest.tilt})) / raised = 현재 값(손 위치, 무회전).</p>
    <p><b>대안 A</b> shield_arm 처럼 scrap_plate 모델 내부에서 updateMatrixWorld 로 부모 피벗 각도를 읽어 자세 계산(rig 무변경, 대신 GLB 교체 시 로직이 모델 빌더에 남음).</p>
    <p><b>영향</b> shield.ts 의 막기 판정·fx.plate 위치는 그대로(가드 시 자세 동일).</p></article>`;
}

function renderNotes() {
  const sel = robots[state.target]?.robot.cfg;
  let html = `<h2>초안 노트</h2><p class="disclaimer">프리미티브로 만든 디자인 방향 검토용 초안. 최종 아트가 아니며 게임 모델을 대체하지 않음. LBX·SD 건담의 "느낌"(짧고 굵은 비율, 큰 어깨, 겹친 장갑판, 노출 관절·피스톤)만 참고. 기존 캐릭터·V안테나·얼굴형·문양·무기 디자인은 사용하지 않음. 상세 규격은 ART_GUIDE.md.</p>`;
  html += `<article><h4><em>모드</em>${MODE_NOTE[state.mode]}</h4></article>`;
  if (state.mode === 'hammerFix' || state.mode === 'plateFix') html += fixNotes();
  if (sel) {
    const t = robots[state.target].title;
    if (t) html += `<p class="disclaimer">선택: <b>${t}</b></p>`;
    html += noteHtml('머리', HEAD_NOTES[sel.head]);
    html += noteHtml('몸통', TORSO_NOTES[sel.torso]);
    html += noteHtml('비율', PROP_NOTES[sel.prop]);
    html += noteHtml('계급', TIER_NOTES[sel.tier]) + swatches(sel.tier);
    if (sel.partTier && sel.partTier !== sel.tier) html += noteHtml('이식 파츠 계급', TIER_NOTES[sel.partTier]);
    html += noteHtml('하체', LEGS_NOTES[sel.legs]);
    html += noteHtml('왼팔', ARM_NOTES[sel.armL]);
    if (sel.armR !== sel.armL) html += noteHtml('오른팔', ARM_NOTES[sel.armR]);
  }
  if (state.mode !== 'hammerFix' && state.mode !== 'plateFix') html += fixNotes();
  notesEl.innerHTML = html;
}

const titleEls: HTMLDivElement[] = [];
function renderTitles() {
  titleEls.forEach((e) => e.remove());
  titleEls.length = 0;
  for (const r of robots) {
    const d = document.createElement('div');
    d.className = 'rtitle';
    d.textContent = r.title;
    d.style.display = r.title ? 'block' : 'none';
    viewEl.appendChild(d);
    titleEls.push(d);
  }
}

function projectedPx(r: DraftRobot) {
  const box = new THREE.Box3().setFromObject(r.root);
  const cam = gameCam.clone();
  cam.clearViewOffset();
  cam.updateProjectionMatrix();
  const p = r.root.position;
  const a = new THREE.Vector3(p.x, box.min.y, p.z).project(cam), b = new THREE.Vector3(p.x, box.max.y, p.z).project(cam);
  return Math.round(((b.y - a.y) / 2) * window.innerHeight);
}

function renderReadout() {
  const r = robots[state.target]?.robot;
  if (!r) return;
  aimGameCam();
  const s = r.cfg.scale ?? 1;
  const total = r.headTop * s, hh = r.headHeight * s;
  readoutEl.textContent = `${robots.length > 1 ? `[${robots[state.target].title}] ` : ''}머리 꼭대기 ${f2(total)} m (안테나 제외${s !== 1 ? `, 게임 배율 ×${s}` : ''}) · 머리 ${f2(hh)} m · 머리:몸 = 1:${((total - hh) / hh).toFixed(1)} · 게임 화면 높이 약 ${projectedPx(r)} px (현재 창 ${window.innerHeight}px 기준)`;
}

// ------------------------------------------------------------------ loop
const timer = new THREE.Timer();
const tmpH = new THREE.Vector3();
function frame(now?: number) {
  requestAnimationFrame(frame);
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();
  if (state.spin) state.yaw = ((state.yaw + dt * 30 + 180) % 360) - 180;
  for (const r of robots) {
    r.robot.root.rotation.y = THREE.MathUtils.degToRad(state.yaw);
    r.robot.update(t);
  }
  if (controls.enabled) controls.update();
  updateOverlay();

  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  const rect = renderer.domElement.getBoundingClientRect();
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.clear();
  fill.visible = !isGame(state.view);

  if (isGrid(state.view)) {
    // one camera per robot, others hidden: a contact sheet of close-ups
    const cells = gridCells();
    const yaw = THREE.MathUtils.degToRad(state.yaw);
    robots.forEach((r, i) => {
      const c = cells[i];
      const s = r.robot.cfg.scale ?? 1;
      const head = state.view === 'gridHead';
      const target = head ? r.robot.headWorld(tmpH) : r.robot.root.position.clone().setY(1.25 * s);
      // fit a frame of (fw x fh) metres into the cell
      const t15 = Math.tan(THREE.MathUtils.degToRad(15));
      const k = head ? s * (r.robot.cfg.prop === 'sd2' ? 1.3 : 1) : s;
      const fw = (head ? 1.25 : 3.0) * k, fh = (head ? 1.0 : 3.0) * k;
      const dist = Math.max(fh / 2 / t15, fw / 2 / (t15 * (c.w / c.h)));
      const dir = new THREE.Vector3(0.55, head ? 0.32 : 0.3, 1).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      cellCam.aspect = c.w / c.h;
      cellCam.fov = 30;
      cellCam.position.copy(target).addScaledVector(dir, dist);
      cellCam.lookAt(target);
      cellCam.updateProjectionMatrix();
      robots.forEach((o, j) => { o.robot.root.visible = j === i; });
      const y = h - c.y - c.h;
      renderer.setScissorTest(true);
      renderer.setScissor(c.x, y, c.w, c.h);
      renderer.setViewport(c.x, y, c.w, c.h);
      renderer.setClearColor(i === state.target ? 0x1d2a30 : 0x15171a);
      renderer.clear();
      renderer.render(scene, cellCam);
      const el = titleEls[i];
      if (el) { el.style.display = 'block'; el.textContent = r.title || '조립 로봇'; el.style.transform = `translate(${c.x + 4}px, ${c.y + 4}px)`; }
    });
    robots.forEach((o) => { o.robot.root.visible = true; });
    renderer.setClearColor(0x15171a);
    renderer.setScissorTest(false);
  } else {
    renderer.render(scene, camera);
    robots.forEach((r, i) => {
      const el = titleEls[i];
      if (!el || !r.title) return;
      const s = r.robot.cfg.scale ?? 1;
      const p = r.robot.root.position.clone().setY(isGame(state.view) ? 3.0 * s : 3.1 * s).project(camera);
      el.style.transform = `translate(-50%, 0) translate(${((p.x + 1) / 2) * rect.width}px, ${((1 - p.y) / 2) * rect.height}px)`;
      el.classList.toggle('sel', i === state.target && robots.length > 1);
    });
  }
  fill.visible = false;

  // inset: game-scale quarter view following the selected robot
  const showInset = state.view !== 'quarter' && !isGrid(state.view);
  insetFrame.style.display = showInset ? 'block' : 'none';
  if (showInset) {
    aimGameCam();
    const { iw, ih } = insetSize();
    const x = w - iw - 12, y = 12;
    overlay.visible = false;
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, iw, ih);
    renderer.setViewport(x, y, iw, ih);
    renderer.clear();
    renderer.render(scene, gameCam);
    renderer.setScissorTest(false);
    overlay.visible = state.sockets && !isGrid(state.view);
  }
}

window.addEventListener('resize', () => { resize(); setView(state.view); renderReadout(); });
rebuild();
setView('front');
frame();

// test / screenshot hook (also aliased as __game for the headless harness)
const api = {
  state,
  set(p: Partial<State> & { heads?: Record<number, HeadId> }) {
    const { view, heads, ...rest } = p;
    Object.assign(state, rest);
    if (heads) for (const [i, h] of Object.entries(heads)) headPick.set(pickKey(Number(i)), h);
    rebuild();
    setView(view ?? state.view);
    if (p.yaw !== undefined) {
      const input = document.querySelector<HTMLInputElement>('.yaw input');
      if (input) input.value = String(p.yaw);
    }
  },
  robots: () => robots.map((r) => ({ title: r.title, head: r.robot.cfg.head, px: projectedPx(r.robot), height: +(r.robot.headTop * (r.robot.cfg.scale ?? 1)).toFixed(2) })),
  projectedHeightPx() {
    return robots[state.target] ? projectedPx(robots[state.target].robot) : 0;
  },
};
(window as unknown as Record<string, unknown>).__art = api;
(window as unknown as Record<string, unknown>).__game = api;
