#!/usr/bin/env node
/**
 * POWER DIVIDE — `npm run review:art` (Phase 6.1)
 *
 * Captures review images of the REAL current models (art-preview.html capture presets + the real
 * game at its 45° camera) and packs them with a Korean README into
 *   review-out/phase6.1/*.png, README_REVIEW.md
 *   review-out/PowerDivide_Phase6.1_Review.zip
 *
 * Zero extra dependencies: Vite is started programmatically, system Chrome (fallback Edge) is driven
 * over the DevTools Protocol with Node's global WebSocket (Node 22+), software WebGL (SwiftShader).
 * The Phase 6 baseline is captured once from a temporary git worktree at tag `phase6-backup`
 * (outside the repo, node_modules junction) and cached in review-out/baseline-phase6/.
 *
 * Options: --no-baseline (skip the Phase 6 comparison)   --rebaseline (ignore the baseline cache)
 *          --only=Tier_Comparison,Damage_Stages            --keep-browser-log
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_BASE = path.join(ROOT, 'review-out');
const OUT = path.join(OUT_BASE, 'phase6.1');
const BASE_CACHE = path.join(OUT_BASE, 'baseline-phase6');
const ZIP = path.join(OUT_BASE, 'PowerDivide_Phase6.1_Review.zip');
const ARGS = new Set(process.argv.slice(2));
const ONLY = [...ARGS].find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? null;
const W = 1600, H = 900;

const BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const log = (...a) => console.log('[review:art]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function withTimeout(p, ms, what) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout (${ms} ms): ${what}`)), ms); })]).finally(() => clearTimeout(t));
}
function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  });
}
const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

// ------------------------------------------------------------------ cleanup registry
const cleanups = [];
let cleaned = false;
async function cleanupAll() {
  if (cleaned) return;
  cleaned = true;
  for (const f of cleanups.reverse()) {
    try { await f(); } catch (e) { console.warn('[review:art] cleanup:', e.message); }
  }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanupAll().finally(() => process.exit(130)); });

// ------------------------------------------------------------------ browser (CDP)
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.rej(new Error(`${p.method}: ${msg.error.message}`));
        else p.res(msg.result);
      } else for (const f of this.listeners.get(msg.method) ?? []) f(msg.params);
    };
    ws.onclose = () => { for (const p of this.pending.values()) p.rej(new Error('browser connection closed')); this.pending.clear(); };
  }
  static connect(url) {
    return new Promise((res, rej) => {
      const ws = new WebSocket(url);
      ws.onopen = () => res(new Cdp(ws));
      ws.onerror = () => rej(new Error(`cannot connect to ${url}`));
    });
  }
  send(method, params = {}, timeout = 30000) {
    const id = ++this.id;
    const p = new Promise((res, rej) => this.pending.set(id, { res, rej, method }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return withTimeout(p, timeout, method);
  }
  on(method, f) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(f);
    return () => { const l = this.listeners.get(method); l.splice(l.indexOf(f), 1); };
  }
  once(method, timeout, what) {
    let off;
    return withTimeout(new Promise((res) => { off = this.on(method, (p) => { off(); res(p); }); }), timeout, what).finally(() => off?.());
  }
  close() { try { this.ws.close(); } catch { /* gone */ } }
}

async function launchBrowser() {
  const exe = BROWSERS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('Chrome / Edge not found (looked in: ' + BROWSERS.join(', ') + ')');
  const port = await freePort();
  // fresh, writable profile folder (never the user's profile); removed at exit
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-chrome-review-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    `--window-size=${W},${H}`, '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
  ];
  const proc = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
  const exited = new Promise((res) => proc.once('exit', res));
  cleanups.push(async () => {
    if (proc.exitCode === null) {
      proc.kill();
      await Promise.race([exited, sleep(4000)]);
      if (proc.exitCode === null) try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ }
      await Promise.race([exited, sleep(3000)]);
    }
    for (let i = 0; i < 5; i++) {
      try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(500); }
    }
  });
  log(`browser: ${path.basename(exe)} (debug port ${port}, temp profile ${profile})`);
  let pageWs = null;
  const t0 = Date.now();
  while (!pageWs) {
    if (Date.now() - t0 > 20000) throw new Error('browser did not open its DevTools port in 20 s');
    if (proc.exitCode !== null) throw new Error(`browser exited early (code ${proc.exitCode})`);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      pageWs = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? null;
    } catch { /* not up yet */ }
    if (!pageWs) await sleep(250);
  }
  const cdp = await Cdp.connect(pageWs);
  cleanups.push(() => cdp.close());
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.exceptionThrown', (p) => log('  page exception:', p.exceptionDetails?.exception?.description?.split('\n')[0] ?? p.exceptionDetails?.text));
  cdp.on('Runtime.consoleAPICalled', (p) => {
    if (p.type === 'error' || ARGS.has('--keep-browser-log')) log(`  console.${p.type}:`, p.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300));
  });
  return new Page(cdp);
}

class Page {
  constructor(cdp) { this.cdp = cdp; }
  async size(w, h) {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  }
  async goto(url, timeout = 60000) {
    const loaded = this.cdp.once('Page.loadEventFired', timeout, `load ${url}`);
    const r = await this.cdp.send('Page.navigate', { url });
    if (r.errorText) throw new Error(`navigate ${url}: ${r.errorText}`);
    await loaded;
  }
  async eval(expression, timeout = 30000) {
    const r = await this.cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, timeout);
    if (r.exceptionDetails) throw new Error(`eval: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  }
  async waitFor(expression, timeout, what) {
    const t0 = Date.now();
    for (;;) {
      let v = false;
      try { v = await this.eval(`!!(${expression})`, 10000); } catch { /* page still loading */ }
      if (v) return;
      if (Date.now() - t0 > timeout) throw new Error(`timeout (${timeout} ms) waiting for ${what ?? expression}`);
      await sleep(250);
    }
  }
  async shot(file, clip) {
    const r = await this.cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}), captureBeyondViewport: !!clip }, 60000);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    log(`  wrote ${path.relative(ROOT, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
  }
}

// ------------------------------------------------------------------ vite
async function startVite(root) {
  const { createServer } = await import('vite');
  const port = await freePort();
  const server = await createServer({
    root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'warn', clearScreen: false,
    server: { port, strictPort: true, host: '127.0.0.1', open: false, hmr: false },
  });
  await server.listen();
  cleanups.push(() => server.close());
  log(`vite: ${root} -> http://127.0.0.1:${port}/`);
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

// ------------------------------------------------------------------ captures
/** [file, art-preview preset, description (README)] */
const ART_SHOTS = [
  ['Tier_Comparison', 'tiers', '하층(고철 지대) / 중층(산업 구역) / 상층 구역의 대표 로봇을 같은 카메라(게임과 같은 45° 시점)로 나란히 배치. 크기는 게임의 실제 배율(×scale)입니다.'],
  ['LowerBody_Comparison', 'lowerbody', '같은 플레이어 상체에 하체만 바꿔 비교: 보행 / 캐터필러 / 추진기 / 바퀴 (45° 쿼터 시점).'],
  ['Damage_Stages', 'damage', '손상 단계 0~4: 완전 장갑 → 어깨·가슴 외판 손실 → 팔·다리 장갑 손실 → 대부분 손실(간헐 스파크) → 골격만(스파크·연기·코어 깜빡임). 스파크·연기는 무작위 타이밍이라 캡처 순간에 따라 보이는 양이 다릅니다.'],
  ['Part_Combinations', 'parts', '좌우 서로 다른 무기·등 부착물·하체·코어를 섞은 플레이어 조합 6종.'],
  ['Animation_States', 'anim', '실제 애니메이션 클립(src/robot/anim/clips.ts)을 고정 시간까지 재생해 멈춘 정지 화면: 대기 / 보행 / 해머 공격 / 리벳건 사격 / 팔 이식 / 하체 이식 / 수리 / 잔해 조사.'],
  ['Back_Attachments', 'back', '등 부착물 4종(어깨 자동포, 등 방패 암, 정비 보조팔, 작살 발사기)의 접힘 상태와 작동 상태(rig.backDrive로 구동), 후면 쿼터 시점.'],
  ['Core_Comparison', 'cores', '코어 5종(고철 / 표준 / 산업 / 군용 / 워로드)을 장착한 같은 플레이어의 가슴 확대 정면.'],
  ['Armor_Color_Inheritance', 'inherit', '가운데 플레이어의 장갑판(rig.armor.paint)과 파츠(rig.setPart(..., { look }))가 양옆 기증 로봇의 색을 이어받은 모습. 기증 로봇과 나란히 비교.'],
  ['Overdrive_States', 'overdrive', 'rig.overdrive = 0 / 0.5 / 1 (ability 활성) — 코어 과열 발광, 관절 아크 스파크, 배기 연기.'],
];
const GAME_SHOT = ['Gameplay_Scale_Comparison', '실제 게임(index.html, 테스트 맵)의 기본 45° 게임 카메라 화면. 플레이어 옆에 대형(가디언·저거넛) / 중형(거너) / 소형(레이더) 로봇을 배치(AI 정지). HUD 포함 실제 플레이 화면 크기 그대로입니다.'];
const VS_SHOT = ['Phase6_vs_Phase6_1', '왼쪽: Phase 6 기준본(태그 phase6-backup), 오른쪽: 현재 코드. 같은 검수 페이지 프리셋(손상 단계 / 하층 라인업 / 상층 라인업 / 해머+기관포 궤도)을 같은 창 크기로 캡처해 나란히 붙였습니다.'];
const VS_PRESETS = [['stages', '손상 단계 전체'], ['lineup', '역할 라인업 (하층)'], ['lineup-upper', '역할 라인업 (상층)'], ['hammer-cannon', '해머+기관포 궤도']];

const want = (name) => !ONLY || ONLY.includes(name);

async function captureArt(page, base, stamp, results) {
  for (const [name, preset] of ART_SHOTS) {
    if (!want(name)) continue;
    const file = path.join(OUT, `${name}.png`);
    try {
      log(`capture ${name} (preset=${preset})`);
      await page.size(W, H);
      await page.goto(`${base}art-preview.html?preset=${preset}&capture=1&stamp=${encodeURIComponent(stamp)}`);
      await page.waitFor('window.__review && window.__review.ready', 120000, `${name} ready`);
      await sleep(400);
      if (process.env.REVIEW_DEBUG) log('  debug:', JSON.stringify(await page.eval('window.__reviewDebug && window.__reviewDebug()')));
      await page.shot(file);
      results[name] = 'ok';
    } catch (e) {
      results[name] = `실패: ${e.message}`;
      log(`  FAILED ${name}: ${e.message}`);
    }
  }
}

async function captureGame(page, base, results) {
  const [name] = GAME_SHOT;
  if (!want(name)) return;
  const file = path.join(OUT, `${name}.png`);
  try {
    log(`capture ${name} (real game, 45° camera)`);
    await page.size(W, H);
    await page.goto(`${base}index.html?mode=test`);
    await page.waitFor('window.__game && window.__game.player', 120000, 'game ready');
    const info = await page.eval(`(() => {
      const g = window.__game;
      g.beginRun('test');
      g.debug.aiPaused = true;
      const boxes = g.obstacles || [];
      const enemies = g.enemies || [];
      const clear = (x, z) => enemies.every((e) => Math.hypot(e.pos.x - x, e.pos.z - z) > 18) &&
        boxes.every((b) => b.maxX < x - 11 || b.minX > x + 11 || b.maxZ < z - 8 || b.minZ > z + 6);
      let spot = null;
      for (let r = 0; r <= 45 && !spot; r += 5) for (let x = -45; x <= 45 && !spot; x += 5) for (let z = -45; z <= 45 && !spot; z += 5) {
        if (Math.max(Math.abs(x), Math.abs(z)) !== r) continue;
        if (clear(x, z)) spot = { x, z };
      }
      spot = spot || { x: g.level?.playerStart?.x ?? 0, z: g.level?.playerStart?.z ?? 0 };
      g.debugTeleport(spot.x, spot.z);
      const lineup = [['guardian', -8.5], ['juggernaut', -4.3], ['gunner', 3.0], ['raider', 5.6]];
      const out = [];
      for (const [type, dx] of lineup) {
        const e = g.spawnDebugEnemy(type, spot.x + dx, spot.z);
        if (e) out.push(type);
      }
      return { spot, spawned: out, preset: g.camera.preset && g.camera.preset.key };
    })()`);
    log(`  game: player at (${info.spot.x}, ${info.spot.z}), spawned ${info.spawned.join(', ')}, camera preset ${info.preset}`);
    await sleep(3500);
    await page.eval(`(() => {
      const g = window.__game, cam = g.camera.camera;
      const canvas = document.querySelector('canvas');
      const r = canvas.getBoundingClientRect();
      const KO = { guardian: '대형 · 가디언', juggernaut: '대형 · 저거넛', gunner: '중형 · 거너', raider: '소형 · 레이더' };
      const tag = (pos, hgt, text) => {
        const v = pos.clone(); v.y += hgt; v.project(cam);
        const d = document.createElement('div');
        d.textContent = text;
        d.style.cssText = 'position:fixed;z-index:99999;transform:translate(-50%,-100%);font:600 15px/1.3 "Malgun Gothic",sans-serif;color:#fff;background:rgba(10,12,15,.8);border:1px solid #50606a;padding:2px 8px;white-space:nowrap;pointer-events:none';
        d.style.left = (r.left + (v.x * 0.5 + 0.5) * r.width) + 'px';
        d.style.top = (r.top + (-v.y * 0.5 + 0.5) * r.height - 4) + 'px';
        document.body.appendChild(d);
      };
      tag(g.player.pos, 2.9, '플레이어 ×1.0');
      for (const e of g.enemies) if (KO[e.def.id] && e.pos.distanceTo(g.player.pos) < 12) tag(e.pos, 2.9 * e.def.scale, KO[e.def.id] + ' ×' + e.def.scale);
      const cap = document.createElement('div');
      cap.textContent = '실제 게임 화면 · 기본 45° 카메라 (' + (g.camera.preset ? g.camera.preset.key : '') + ') · AI 정지 상태로 배치';
      cap.style.cssText = 'position:fixed;z-index:99999;left:50%;top:8px;transform:translateX(-50%);font:600 14px "Malgun Gothic",sans-serif;color:#ffe08a;background:rgba(10,12,15,.8);padding:3px 12px;pointer-events:none';
      document.body.appendChild(cap);
    })()`);
    await sleep(300);
    await page.shot(file);
    results[name] = 'ok';
  } catch (e) {
    results[name] = `실패: ${e.message}`;
    log(`  FAILED ${name}: ${e.message}`);
  }
}

/** Same procedure for the baseline and the current page: preset, inset off, capture the 3D view area. */
async function capturePresetView(page, base, preset, file) {
  await page.size(W, H);
  await page.goto(`${base}art-preview.html?preset=${preset}`);
  await page.waitFor('window.__review', 60000, 'review page');
  await page.eval(`(() => { const b = document.getElementById('inset-toggle'); if (b && b.getAttribute('aria-pressed') === 'true') b.click(); })()`);
  // Phase 6 has no ready flag: give both pages the same settle time
  await sleep(3500);
  if (await page.eval(`'ready' in window.__review`)) await page.waitFor('window.__review.ready', 60000, 'ready');
  const rect = await page.eval(`(() => { const r = document.getElementById('view').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
  await page.shot(file, rect);
}

function addBaselineWorktree() {
  const dir = path.join(os.tmpdir(), `pd-phase6-baseline-${process.pid}`);
  log(`baseline: git worktree add ${dir} phase6-backup`);
  git(['worktree', 'add', '--detach', dir, 'phase6-backup']);
  const junction = path.join(dir, 'node_modules');
  const target = fs.realpathSync(path.join(ROOT, 'node_modules'));
  const remove = () => {
    // junction first (never delete through it: that would wipe the real install), then the worktree
    if (fs.existsSync(junction)) execFileSync('cmd', ['/c', 'rmdir', junction], { stdio: 'ignore' });
    if (fs.existsSync(dir)) git(['worktree', 'remove', '--force', dir]);
    log('baseline worktree removed');
  };
  cleanups.push(remove);
  execFileSync('cmd', ['/c', 'mklink', '/J', junction, target], { stdio: 'ignore' });
  return dir;
}

async function captureVs(page, base, results) {
  const [name] = VS_SHOT;
  if (!want(name) || ARGS.has('--no-baseline')) { results[name] = results[name] ?? '건너뜀'; return; }
  try {
    const cached = VS_PRESETS.every(([p]) => fs.existsSync(path.join(BASE_CACHE, `${p}.png`)));
    if (!cached || ARGS.has('--rebaseline')) {
      const dir = addBaselineWorktree();
      const vite = await startVite(dir);
      for (const [p] of VS_PRESETS) {
        log(`baseline Phase 6: preset=${p}`);
        await capturePresetView(page, vite.url, p, path.join(BASE_CACHE, `${p}.png`));
      }
      await vite.close();
    } else log('baseline Phase 6: using cache review-out/baseline-phase6/');
    const cur = path.join(OUT_BASE, 'current-phase6.1');
    for (const [p] of VS_PRESETS) {
      log(`current: preset=${p}`);
      await capturePresetView(page, base, p, path.join(cur, `${p}.png`));
    }
    // compose in the browser: two columns, one row per preset
    const img = (f) => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
    const rows = VS_PRESETS.map(([p, label]) => ({ label, a: img(path.join(BASE_CACHE, `${p}.png`)), b: img(path.join(cur, `${p}.png`)) }));
    await page.goto('about:blank');
    const height = await page.eval(`(async () => {
      const rows = ${JSON.stringify(rows)};
      document.body.style.cssText = 'margin:0;background:#101214;color:#fff;font:14px "Malgun Gothic",sans-serif;width:1600px';
      const head = document.createElement('div');
      head.innerHTML = '<div style="display:flex"><div style="flex:1;padding:10px 14px;font-size:20px;font-weight:700">Phase 6 (phase6-backup)</div><div style="flex:1;padding:10px 14px;font-size:20px;font-weight:700;color:#9fe8b0">Phase 6.1 (현재 코드)</div></div>';
      document.body.appendChild(head);
      for (const r of rows) {
        const cap = document.createElement('div');
        cap.textContent = '프리셋: ' + r.label;
        cap.style.cssText = 'padding:6px 14px;color:#8ab4c8;border-top:1px solid #2c3036';
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:4px';
        for (const src of [r.a, r.b]) { const i = new Image(); i.src = src; i.style.cssText = 'width:798px;display:block'; row.appendChild(i); await i.decode(); }
        document.body.append(cap, row);
      }
      return document.body.scrollHeight;
    })()`, 60000);
    await page.size(W, height);
    await page.shot(path.join(OUT, `${name}.png`), { x: 0, y: 0, width: W, height });
    results[name] = 'ok';
  } catch (e) {
    results[name] = `실패: ${e.message}`;
    log(`  FAILED ${name}: ${e.message}`);
  }
}

// ------------------------------------------------------------------ README + zip
function writeReadme(meta, results) {
  const all = [...ART_SHOTS.map(([n, , d]) => [n, d]), [GAME_SHOT[0], GAME_SHOT[1]], [VS_SHOT[0], VS_SHOT[1]]];
  const lines = [
    '# POWER DIVIDE — Phase 6.1 외형 검수 이미지',
    '',
    `- 캡처 일시: ${meta.date}`,
    `- Git 커밋: \`${meta.commit}\`${meta.dirty ? ' (커밋되지 않은 변경 포함)' : ''} · 브랜치 \`${meta.branch}\``,
    `- 생성 명령: \`npm run review:art\` (scripts/review-art.mjs) · 브라우저: ${meta.browser} 헤드리스, 소프트웨어 WebGL(SwiftShader)`,
    '',
    '**모든 이미지는 현재 코드의 실제 게임 로봇 리그(src/robot/rig.ts)와 실제 게임 화면을 그대로 렌더링한 캡처입니다. 컨셉 아트나 보정한 그림이 아닙니다.**',
    '모델은 아직 코드로 만든 임시(프로시저럴) 형상이며, GLB로 교체되면 같은 명령으로 다시 찍을 수 있습니다.',
    '소프트웨어 렌더링이라 실제 GPU 화면보다 안티에일리어싱·그림자 품질이 조금 다를 수 있습니다.',
    '',
    '검수 페이지 캡처는 `art-preview.html?preset=<이름>&capture=1` 화면입니다(브라우저에서 직접 열어 회전·클립 재생 가능).',
    '',
    '## 이미지 목록',
    '',
  ];
  for (const [n, d] of all) {
    const r = results[n] ?? '건너뜀';
    lines.push(`### ${n}.png${r === 'ok' ? '' : ` — ${r}`}`, '', d, '');
  }
  lines.push('## 참고', '', '- 수치(크기 배율, 파츠 구성)는 src/config/enemies.ts, src/config/parts.ts 기준입니다.', '- Phase 6 기준 이미지는 태그 `phase6-backup`을 임시 worktree로 꺼내 같은 방식으로 찍은 것입니다(review-out/baseline-phase6/ 에 캐시).', '');
  fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), lines.join('\n'), 'utf8');
  log(`  wrote ${path.relative(ROOT, path.join(OUT, 'README_REVIEW.md'))}`);
}

function zip() {
  const tar = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  if (fs.existsSync(ZIP)) fs.rmSync(ZIP);
  execFileSync(fs.existsSync(tar) ? tar : 'tar', ['-a', '-c', '-f', ZIP, '-C', OUT, '.'], { stdio: 'inherit' });
  log(`  wrote ${path.relative(ROOT, ZIP)} (${Math.round(fs.statSync(ZIP).size / 1024)} KB)`);
}

// ------------------------------------------------------------------ self test (Phase 6.1 review fixes)
async function selfTest(page, base) {
  const fails = [];
  const check = (ok, what) => { log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) fails.push(what); };
  const R = 'window.__review';
  await page.size(W, H);
  await page.goto(`${base}art-preview.html?capture=1`);
  await page.waitFor(`${R} && ${R}.ready`, 120000, 'review page');
  const robot = () => page.eval(`${R}.robots[0]`);
  const placement = () => page.eval(`${R}.placement[0]`);
  const play = async (clip, ms) => { await page.eval(`${R}.selectClip(${JSON.stringify(clip)})`); await sleep(ms); };
  await page.eval(`${R}.state.speed = 2`);

  // 1-2. armour clips run on real hp even with a forced stage, and keep their end state
  await page.eval(`${R}.setLoadout({ stage: 0 })`);
  await page.eval(`${R}.state.speed = 2`);
  await play('armorLoss', 4500);
  check((await robot()).stage === 4, 'armorLoss: plates are gone at the end (stage 4) with forced stage 0 selected');
  await sleep(1500);
  check((await robot()).stage === 4, 'armorLoss: stays stripped after the clip ends (no loop)');
  await page.eval(`${R}.setLoadout({ stage: 4 })`);
  await page.eval(`${R}.state.speed = 2`);
  await play('repair', 4000);
  check((await robot()).stage === 0, 'repair: armour fully restored at the end (stage 0) with forced stage 4 selected');
  await sleep(1500);
  check((await robot()).stage === 0, 'repair: stays restored after the clip ends');

  // 3 + 5. locomotion keeps the chassis and stays in frame
  for (const legs of ['legs_tracked', 'legs_wheeled', 'legs_thruster', 'legs_biped']) {
    await page.eval(`${R}.setLoadout({ stage: 0, legs: '${legs}', armL: 'basic_arm', armR: 'basic_arm' })`);
    await page.eval(`${R}.state.speed = 2`);
    for (const clip of ['walk', 'turn']) {
      await play(clip, 1200);
      let drift = 0, inView = true;
      for (let i = 0; i < 4; i++) {
        const p = await placement();
        drift = Math.max(drift, p.drift);
        inView &&= p.inView;
        await sleep(400);
      }
      const r = await robot();
      check(r.legs === legs, `${clip}: keeps ${legs} (got ${r.legs})`);
      check(drift < 0.05 && inView, `${clip} + ${legs}: stays in place / in frame (drift ${drift.toFixed(3)} m)`);
    }
  }

  // 4. weapon clips keep the loadout (a specific-weapon clip changes at most one arm)
  const L = 'laser_arm', Rr = 'shield_arm';
  const expect = { punchL: [L, Rr], punchR: [L, Rr], shield: [L, Rr], gun: ['gun_arm', Rr], hammer: [L, 'hammer_arm'], cannon: [L, 'blaster_arm'] };
  for (const [clip, [eL, eR]] of Object.entries(expect)) {
    await page.eval(`${R}.setLoadout({ stage: 0, legs: 'legs_biped', armL: '${L}', armR: '${Rr}' })`);
    await play(clip, 700);
    const r = await robot();
    check(r.armL === eL && r.armR === eR, `${clip}: arms ${r.armL} / ${r.armR} (expected ${eL} / ${eR})`);
  }
  await play(null, 300);
  const r0 = await robot();
  check(r0.armL === L && r0.armR === Rr, 'clip stop: the chosen loadout is restored');

  // 6. large robots fit the frame
  for (const role of ['guardian', 'enforcer', 'juggernaut']) {
    await page.eval(`(() => { const p = ${R}.state; ${R}.setLoadout({ stage: 0, role: '${role}', armL: 'hammer_arm', armR: 'blaster_arm', legs: 'legs_tracked' }); })()`);
    await sleep(1200);
    check((await placement()).inView, `${role}: whole model inside the frame`);
  }
  return fails;
}

// ------------------------------------------------------------------ main
async function main() {
  if (ARGS.has('--selftest')) {
    const vite = await startVite(ROOT);
    const page = await launchBrowser();
    const fails = await selfTest(page, vite.url);
    log(fails.length ? `self test: ${fails.length} failure(s)` : 'self test: all ok');
    return fails.length ? 1 : 0;
  }
  const commit = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  const now = new Date();
  const date = `${now.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' })} KST`;
  const stamp = `· 커밋 ${commit}${dirty ? '*' : ''} · ${date}`;
  const browser = path.basename(BROWSERS.find((p) => fs.existsSync(p)) ?? '?');
  log(`commit ${commit}${dirty ? ' (dirty)' : ''}, output ${path.relative(ROOT, OUT)}`);

  if (fs.existsSync(OUT) && !ONLY) fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const results = {};
  const vite = await startVite(ROOT);
  const page = await launchBrowser();
  await captureArt(page, vite.url, stamp, results);
  await captureGame(page, vite.url, results);
  await captureVs(page, vite.url, results);
  writeReadme({ date, commit, dirty, branch, browser }, results);
  zip();
  const failed = Object.entries(results).filter(([, r]) => r !== 'ok' && r !== '건너뜀');
  log(failed.length ? `done with ${failed.length} failure(s): ${failed.map(([n]) => n).join(', ')}` : 'done: all captures ok');
  return failed.length ? 1 : 0;
}

let code = 1;
try {
  code = await main();
} catch (e) {
  console.error('[review:art] FAILED:', e.stack ?? e.message);
  code = 1;
} finally {
  await cleanupAll();
}
process.exit(code);
