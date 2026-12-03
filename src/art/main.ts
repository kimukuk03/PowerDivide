import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DraftRobot, type DraftConfig, type MarkerKind } from './draftRobot';
import { PALETTE_SWATCHES, type Tier } from './kit';
import type { HeadDesign } from './upperDrafts';
import type { LegsId, Proportion } from './legDrafts';
import type { ArmId } from './armDrafts';
import { ARM_NOTES, HEAD_NOTES, LEGS_NOTES, PROP_NOTES, TIER_NOTES, type Note } from './notes';
import { CSS } from './style';

/**
 * Phase 4 art pre-production review page (art-preview.html).
 * Standalone: builds its own scene from draft modules; the game is untouched.
 */

type View = 'orbit' | 'front' | 'side' | 'back' | 'quarter' | 'quarterZoom';

interface State {
  head: HeadDesign;
  prop: Proportion;
  legs: LegsId;
  armL: ArmId;
  armR: ArmId;
  tier: Tier;
  back: boolean;
  guard: boolean;
  compare: boolean;
  sockets: boolean;
  spin: boolean;
  yaw: number;
  view: View;
}

const state: State = {
  head: 'boxer', prop: 'sd2', legs: 'biped', armL: 'basic', armR: 'gun', tier: 'lower',
  back: false, guard: false, compare: false, sockets: false, spin: false, yaw: 0, view: 'front',
};

// game camera constants (src/core/cameraRig.ts preset persp52 / BALANCE.camera)
const GAME_FOV = 40, GAME_PITCH = THREE.MathUtils.degToRad(52), GAME_DIST = 20, GAME_TARGET_Y = 1;

// ------------------------------------------------------------------ DOM
const styleEl = document.createElement('style');
styleEl.textContent = CSS;
document.head.appendChild(styleEl);
const app = document.getElementById('art-app')!;
app.innerHTML = `
  <aside id="ctrl"><h1>POWER DIVIDE <span>외형 초안 검수 (Phase 4)</span></h1><div id="ctrl-body"></div></aside>
  <main id="view">
    <div id="labels"></div>
    <div id="readout"></div>
    <div id="legend" hidden></div>
    <div id="inset-frame"><span>게임 화면 실제 크기 (쿼터뷰 52°, FOV 40, 거리 20)</span></div>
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
scene.fog = new THREE.Fog(0x15171a, 35, 70);
scene.add(new THREE.HemisphereLight(0xb8c4d0, 0x3a3020, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.0);
sun.position.set(12, 25, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 60 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);
// review-only front fill light (off in the game views so those match the game lighting)
const fill = new THREE.DirectionalLight(0xc8d8ff, 0.7);
fill.position.set(-4, 3, 10);
scene.add(fill);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: 0x2a2926, roughness: 0.95, metalness: 0.05 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const grid = new THREE.GridHelper(40, 40, 0x4a4c50, 0x34363a);
grid.position.y = 0.004;
scene.add(grid);

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 200);
const gameCam = new THREE.PerspectiveCamera(GAME_FOV, 1, 0.5, 250);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1.2, 0);

// ------------------------------------------------------------------ robots + socket overlay
let robots: { robot: DraftRobot; title: string }[] = [];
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
  muzzle: 'muzzle (발사 지점)', tip: 'tip (타격 지점)', held: '손 / 든 물건 (setHeld)',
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
    // world-direction arrows under the robot (forward +Z, left +X)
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
  overlay.visible = state.sockets;
  legendEl.hidden = !state.sockets;
  if (!state.sockets) { for (const gz of gizmos) if (gz.label) gz.label.style.display = 'none'; return; }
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

function rebuild() {
  for (const r of robots) r.robot.dispose();
  robots = [];
  const base: DraftConfig = { head: state.head, prop: state.prop, legs: state.legs, armL: state.armL, armR: state.armR, back: state.back, tier: state.tier, guard: state.guard };
  if (state.compare) {
    robots.push({ robot: new DraftRobot({ ...base, legs: 'biped', armL: 'basic', armR: 'scrap', back: false, tier: 'lower' }), title: '하층 기본형' });
    robots.push({ robot: new DraftRobot({ ...base, legs: 'tracked', armL: 'hammer', armR: 'blaster', back: true, tier: 'upper' }), title: '상층 중장형' });
    // front / game cameras sit at +Z looking toward -Z, so +X is screen-right
    robots[0].robot.root.position.x = -1.5;
    robots[1].robot.root.position.x = 1.5;
  } else {
    robots.push({ robot: new DraftRobot(base), title: '' });
  }
  for (const r of robots) scene.add(r.robot.root);
  buildOverlay();
  renderTitles();
  renderNotes();
  renderReadout();
  syncButtons();
}

// ------------------------------------------------------------------ views
function setView(v: View) {
  state.view = v;
  const tgt = new THREE.Vector3(0, 1.25, 0);
  const d = state.compare ? 10 : 7.2;
  camera.zoom = 1;
  camera.clearViewOffset();
  camera.fov = 35;
  controls.enabled = true;
  if (v === 'front') camera.position.set(0, tgt.y + 0.5, d);
  else if (v === 'side') camera.position.set(d, tgt.y + 0.5, 0);
  else if (v === 'back') camera.position.set(0, tgt.y + 0.5, -d);
  else if (v === 'orbit') camera.position.set(d * 0.7, tgt.y + 2.2, d * 0.7);
  else {
    // in-game quarter view: same fov / pitch / distance / target height as CameraRig
    camera.fov = GAME_FOV;
    tgt.set(0, GAME_TARGET_Y, 0);
    camera.position.set(0, GAME_TARGET_Y + Math.sin(GAME_PITCH) * GAME_DIST, Math.cos(GAME_PITCH) * GAME_DIST);
    controls.enabled = false;
    if (v === 'quarterZoom') camera.zoom = 3;
  }
  controls.target.copy(tgt);
  camera.lookAt(tgt);
  resize();
  syncButtons();
}

function resize() {
  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  renderer.setSize(w, h);
  const W = window.innerWidth, H = window.innerHeight;
  if (state.view === 'quarter' || state.view === 'quarterZoom') {
    // crop of a full-window game frame: robot appears at exactly its in-game pixel size
    camera.aspect = W / H;
    camera.setViewOffset(W, H, (W - w) / 2, (H - h) / 2, w, h);
  } else {
    camera.aspect = w / h;
  }
  camera.updateProjectionMatrix();
  gameCam.aspect = W / H;
  gameCam.position.set(0, GAME_TARGET_Y + Math.sin(GAME_PITCH) * GAME_DIST, Math.cos(GAME_PITCH) * GAME_DIST);
  gameCam.lookAt(0, GAME_TARGET_Y, 0);
  const { iw, ih } = insetSize();
  gameCam.setViewOffset(W, H, (W - iw) / 2, (H - ih) / 2, iw, ih);
  gameCam.updateProjectionMatrix();
  insetFrame.style.width = iw + 'px';
  insetFrame.style.height = ih + 'px';
}

function insetSize() {
  return { iw: state.compare ? 340 : 260, ih: 200 };
}

// ------------------------------------------------------------------ UI
type Opt<T> = { id: T; label: string };
const buttons: { el: HTMLButtonElement; active: () => boolean }[] = [];

function group<K extends keyof State>(title: string, key: K, opts: Opt<State[K]>[], hint?: string) {
  const sec = document.createElement('section');
  sec.innerHTML = `<h3>${title}</h3>`;
  const row = document.createElement('div');
  row.className = 'btns';
  for (const o of opts) {
    const b = document.createElement('button');
    b.textContent = o.label;
    b.onclick = () => { state[key] = o.id; rebuild(); if (key === 'compare') setView(state.view); };
    row.appendChild(b);
    buttons.push({ el: b, active: () => state[key] === o.id });
  }
  sec.appendChild(row);
  if (hint) sec.insertAdjacentHTML('beforeend', `<p class="hint">${hint}</p>`);
  ctrl.appendChild(sec);
  return sec;
}

const ARM_OPTS: Opt<ArmId>[] = [
  { id: 'basic', label: '기본 팔' }, { id: 'hammer', label: '해머' }, { id: 'gun', label: '리벳건' },
  { id: 'laser', label: '레이저' }, { id: 'blaster', label: '블래스터' }, { id: 'scrap', label: '고철판' }, { id: 'shield', label: '방패' },
];

group('모드', 'compare', [{ id: false, label: '단일 조립' }, { id: true, label: '비교: 하층 기본 vs 상층 중장' }],
  '비교 모드는 머리/비율 선택만 반영하고 나머지는 고정 구성.');
group('계급 재질', 'tier', [{ id: 'lower', label: '하층 (고철)' }, { id: 'upper', label: '상층 (엘리트)' }]);
group('머리 / 몸통 디자인', 'head', [{ id: 'boxer', label: '박서 (상자형)' }, { id: 'lantern', label: '랜턴 (원통 케이지)' }]);
group('비율 (머리:몸)', 'prop', [{ id: 'sd2', label: '1:2 대두 SD' }, { id: 'sd3', label: '1:3 표준 SD' }]);
group('하체', 'legs', [{ id: 'biped', label: '2족' }, { id: 'tracked', label: '궤도' }, { id: 'wheeled', label: '바퀴' }, { id: 'thruster', label: '추진기' }]);
group('왼팔 (armL, +X)', 'armL', ARM_OPTS);
group('오른팔 (armR, -X)', 'armR', ARM_OPTS);
group('등 소켓 (extra)', 'back', [{ id: false, label: '없음' }, { id: true, label: '팩 (하층: 배터리 / 상층: 반응로)' }]);
group('방패·고철판 자세', 'guard', [{ id: false, label: '휴식' }, { id: true, label: '가드 (들어올림)' }]);

{
  const sec = document.createElement('section');
  sec.innerHTML = `<h3>표시</h3>`;
  const row = document.createElement('div');
  row.className = 'btns';
  const toggle = (label: string, key: 'sockets' | 'spin') => {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { state[key] = !state[key]; syncButtons(); };
    row.appendChild(b);
    buttons.push({ el: b, active: () => state[key] });
  };
  toggle('소켓 오버레이', 'sockets');
  toggle('자동 회전', 'spin');
  sec.appendChild(row);
  const yaw = document.createElement('div');
  yaw.className = 'yaw';
  yaw.innerHTML = `<label>로봇 방향 <input type="range" min="-180" max="180" step="5" value="0"><span>0°</span></label>`;
  const input = yaw.querySelector('input')!;
  const out = yaw.querySelector('span')!;
  input.oninput = () => { state.yaw = Number(input.value); out.textContent = `${state.yaw}°`; };
  sec.appendChild(yaw);
  ctrl.appendChild(sec);
}

const VIEWS: Opt<View>[] = [
  { id: 'front', label: '정면' }, { id: 'side', label: '측면 (왼쪽 +X)' }, { id: 'back', label: '후면' }, { id: 'orbit', label: '자유 궤도' },
  { id: 'quarter', label: '게임 쿼터뷰 (실제 크기)' }, { id: 'quarterZoom', label: '게임 쿼터뷰 ×3' },
];
for (const v of VIEWS) {
  const b = document.createElement('button');
  b.textContent = v.label;
  b.onclick = () => setView(v.id);
  viewbar.appendChild(b);
  buttons.push({ el: b, active: () => state.view === v.id });
}

function syncButtons() {
  for (const b of buttons) b.el.classList.toggle('on', b.active());
}

function noteHtml(tag: string, n: Note) {
  return `<article><h4><em>${tag}</em>${n.name}</h4>
    <p><b>역할</b> ${n.role}</p><p><b>실루엣 의도</b> ${n.silhouette}</p><p><b>가독성</b> ${n.readability}</p></article>`;
}

function swatches(t: Tier) {
  return `<div class="sw">${PALETTE_SWATCHES[t].map((s) => `<span><i style="background:#${s.color.toString(16).padStart(6, '0')}"></i>${s.label}</span>`).join('')}</div>`;
}

function renderNotes() {
  let html = '<h2>초안 노트</h2><p class="disclaimer">프리미티브로 만든 디자인 방향 검토용 초안. 최종 아트가 아니며 게임 모델을 대체하지 않음. LBX·SD 건담의 "느낌"(대두, 큰 어깨, 과장된 무기)만 참고, 특정 디자인·V안테나·얼굴·문양은 사용하지 않음.</p>';
  if (state.compare) {
    html += noteHtml('하층', TIER_NOTES.lower) + swatches('lower') + noteHtml('상층', TIER_NOTES.upper) + swatches('upper');
    html += noteHtml('머리', HEAD_NOTES[state.head]) + noteHtml('비율', PROP_NOTES[state.prop]);
    html += noteHtml('하층 하체', LEGS_NOTES.biped) + noteHtml('상층 하체', LEGS_NOTES.tracked);
    html += noteHtml('하층 오른팔', ARM_NOTES.scrap) + noteHtml('상층 왼팔', ARM_NOTES.hammer) + noteHtml('상층 오른팔', ARM_NOTES.blaster);
  } else {
    html += noteHtml('계급', TIER_NOTES[state.tier]) + swatches(state.tier);
    html += noteHtml('머리/몸통', HEAD_NOTES[state.head]) + noteHtml('비율', PROP_NOTES[state.prop]) + noteHtml('하체', LEGS_NOTES[state.legs]);
    html += noteHtml('왼팔', ARM_NOTES[state.armL]);
    if (state.armR !== state.armL) html += noteHtml('오른팔', ARM_NOTES[state.armR]);
  }
  notesEl.innerHTML = html;
}

const titleEls: HTMLDivElement[] = [];
function renderTitles() {
  titleEls.forEach((e) => e.remove());
  titleEls.length = 0;
  for (const r of robots) {
    if (!r.title) continue;
    const d = document.createElement('div');
    d.className = 'rtitle';
    d.textContent = r.title;
    viewEl.appendChild(d);
    titleEls.push(d);
  }
}

function renderReadout() {
  const r = robots[0].robot;
  const total = r.headTop, hh = r.headHeight;
  readoutEl.textContent = robots.length === 1
    ? `머리 꼭대기 ${total.toFixed(2)} m (안테나·장식 제외, 현재 게임 로봇 약 2.2 m) · 머리 ${hh.toFixed(2)} m · 머리:몸 = 1:${((total - hh) / hh).toFixed(1)} · 소켓 위치 = rig.ts`
    : '비교 모드 · 같은 모듈/소켓 표준, 재질·발광·장갑 완성도만 다름';
}

// ------------------------------------------------------------------ loop
const timer = new THREE.Timer();
function frame(now?: number) {
  requestAnimationFrame(frame);
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  const t = timer.getElapsed();
  if (state.spin) { state.yaw = ((state.yaw + dt * 30 + 180) % 360) - 180; }
  for (const r of robots) {
    r.robot.root.rotation.y = THREE.MathUtils.degToRad(state.yaw);
    r.robot.update(t);
  }
  if (controls.enabled) controls.update();
  updateOverlay();
  // robot titles above heads
  const rect = renderer.domElement.getBoundingClientRect();
  robots.forEach((r, i) => {
    const el = titleEls[i];
    if (!el) return;
    const p = r.robot.root.position.clone().setY(3.0).project(camera);
    el.style.transform = `translate(-50%, 0) translate(${((p.x + 1) / 2) * rect.width}px, ${((1 - p.y) / 2) * rect.height}px)`;
  });

  const w = viewEl.clientWidth, h = viewEl.clientHeight;
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, w, h);
  renderer.clear();
  fill.visible = !state.view.startsWith('quarter');
  renderer.render(scene, camera);
  fill.visible = false;
  // inset: game-scale quarter view (hidden while the main view already is the game view)
  const showInset = state.view !== 'quarter';
  insetFrame.style.display = showInset ? 'block' : 'none';
  if (showInset) {
    const { iw, ih } = insetSize();
    const x = w - iw - 12, y = 12;
    overlay.visible = false;
    renderer.setScissorTest(true);
    renderer.setScissor(x, y, iw, ih);
    renderer.setViewport(x, y, iw, ih);
    renderer.clear();
    renderer.render(scene, gameCam);
    renderer.setScissorTest(false);
    overlay.visible = state.sockets;
  }
}

window.addEventListener('resize', resize);
rebuild();
setView('front');
frame();

// test / screenshot hook (also aliased as __game for the headless harness)
const api = {
  state,
  set(p: Partial<State>) {
    const { view, ...rest } = p;
    Object.assign(state, rest);
    rebuild();
    setView(view ?? state.view);
    if (p.yaw !== undefined) {
      const input = document.querySelector<HTMLInputElement>('.yaw input');
      if (input) input.value = String(p.yaw);
    }
  },
  projectedHeightPx() {
    // in-game pixel height of robot 0 with the game camera at the current window size
    const box = new THREE.Box3().setFromObject(robots[0].robot.root);
    const cam = gameCam.clone();
    cam.clearViewOffset();
    cam.updateProjectionMatrix();
    const a = new THREE.Vector3(0, box.min.y, 0).project(cam), b = new THREE.Vector3(0, box.max.y, 0).project(cam);
    return Math.round(((b.y - a.y) / 2) * window.innerHeight);
  },
};
(window as unknown as Record<string, unknown>).__art = api;
(window as unknown as Record<string, unknown>).__game = api;
