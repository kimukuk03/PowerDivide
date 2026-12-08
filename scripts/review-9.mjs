#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 9 review material. `npm run review:9`
 * NEW Phase 9 items only (spec §18):
 *   Robot_Art_Overhaul_Comparison, Tier_Core_Protection, Core_Armor_Damage_Stages, Robot_Gameplay_Closeup_Comparison,
 *   LowerBody_Mechanical_Details, MidBoss_Updated, RoyalGuard_Updated, FinalBoss_Updated, FinalBoss_Outerwear,
 *   Refinery_Sanctuary_Updated (stills) + Opening_Cinematic, MidBoss_Encounter, FinalBoss_Entrance, Ending_Cinematic
 *   (real in-game cutscene frame sequences -> MP4 (ffmpeg, if installed) + contact sheet PNG).
 * "Before" panels = real Phase 8 captures kept in review-out/phase9/_base (art presets at the Phase 8 models) and
 * review-out/phase8 (the Phase 8 review sheets). Model sheets = art-preview capture presets (the game's RobotRig).
 * + perf.json + README_REVIEW.md -> review-out/PowerDivide_Phase9_Review.zip
 * One browser, GPU first (scripts/lib/harness.mjs), own Vite server; everything it started is stopped at the end.
 * Env: P9_ONLY=stills|cine|perf to run one part (the others are kept from the last run).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase9');
const BASE = path.join(OUT, '_base');
const P8 = path.join(ROOT, 'review-out', 'phase8');
const ZIP = path.join(ROOT, 'review-out', 'PowerDivide_Phase9_Review.zip');
const W = 1600, H = 900;
const VW = 1280, VH = 720, FPS = 20;
const ONLY = process.env.P9_ONLY ?? '';
const log = (...a) => console.log('[review:9]', ...a);
const git = (a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();

let cdp, url, commit, dirty;
const ev = (js, t = 240000) => cdp.evaluate(js, t);
const shot = async (clipH, fmt = 'png') => (await cdp.send('Page.captureScreenshot', clipH ? { format: 'png', clip: { x: 0, y: 0, width: W, height: clipH, scale: 1 } } : fmt === 'jpeg' ? { format: 'jpeg', quality: 82 } : { format: 'png' }, 60000)).data;
const contentH = () => ev('Math.ceil(document.body.lastElementChild.getBoundingClientRect().bottom) + 4');
const size = (w, h) => cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
const fileB64 = (f) => (fs.existsSync(f) ? fs.readFileSync(f).toString('base64') : null);

function save(name, b64) {
  const f = path.join(OUT, `${name}.png`);
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  log(`wrote ${path.relative(ROOT, f)} (${Math.round(fs.statSync(f).size / 1024)} KB)`);
}
async function compose(name, title, sub, items, cols) {
  items = items.filter((it) => it && it.b64);
  const html = `<html><body style="margin:0;background:#191919;color:#efefef;font-family:'Malgun Gothic',sans-serif">
  <div style="padding:14px 20px 6px;font-size:26px;font-weight:700">${title}</div>
  <div style="padding:0 20px 10px;font-size:14px;color:#9c9c9c">${sub}</div>
  <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:0 12px 12px">
  ${items.map((it) => `<figure style="margin:0"><img style="width:100%;display:block;border-radius:4px;${it.before ? 'outline:3px solid #7a5a3a' : ''}" src="data:image/${it.jpg ? 'jpeg' : 'png'};base64,${it.b64}">
    <figcaption style="font-size:15px;padding:6px 2px;color:${it.before ? '#d8b890' : '#efefef'}">${it.before ? '[이전 Phase 8] ' : ''}${it.cap}</figcaption></figure>`).join('')}
  </div></body></html>`;
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  await ev(`document.open(); document.write(${JSON.stringify(html)}); document.close(); new Promise(r => setTimeout(r, 600))`);
  const h = Math.min(6000, await contentH());
  await size(W, Math.max(h, 200));
  await sleep(200);
  save(name, await shot(h));
  await size(W, H);
}
const stamp = () => `커밋 ${commit}${dirty ? '+작업 중 변경' : ''}`;

/** Art-preview capture preset -> one screenshot (the page draws titles + the commit stamp). */
async function art(preset, cap) {
  try {
    await size(W, H);
    await open(cdp, `${url}art-preview.html?preset=${preset}&capture=1&stamp=${encodeURIComponent(commit)}`, 'window.__review && window.__review.ready', 120000);
    await sleep(700);
    return { b64: await shot(), cap };
  } catch (e) { log(`art preset ${preset} failed: ${e.message}`); return null; }
}
const before = (file, cap) => { const b64 = fileB64(file); return b64 ? { b64, cap, before: true } : null; };

const SETUP = String.raw`(() => {
  const g = window.__game;
  window.__realRaf = window.__realRaf || window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = () => 0; // we drive the loop
  let T = 1e7;
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const F = (n, dt) => { for (let i = 0; i < n; i++) { T += dt * 1000; g.frame(T); } };
  const render = () => F(1, 1/60);
  const camDist = (d) => { const c = g.camera; const base = c.preset.distance; c.targetDistance = c.distance = d ?? base; };
  const goto = (x, z, d, secs = 3) => { g.debugTeleport(x, z); camDist(d); S(Math.round(secs * 60)); g.player.pos.set(x, 0, z); g.player.loco.vel.set(0, 0, 0); camDist(d); g.camera.snapTo(g.player.pos); camDist(d); };
  const campaign = (cine) => { g.debug.noCine = !cine; g.beginRun('campaign'); g.debug.aiPaused = false; g.debug.infiniteBattery = true; g.debug.invincible = true; };
  window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
  const oe = console.error; console.error = (...a) => { window.__errs.push(a.map(String).join(' ')); oe(...a); };
  window.__pd = { g, S, F, render, camDist, goto, campaign };
})()`;
const fresh = async () => { await open(cdp, url); await ev(SETUP); };

async function spot(x, z, dist, cap, secs = 4, extra = '') {
  await ev(`(() => { const { goto, g, render } = window.__pd; goto(${x}, ${z}, ${dist}, ${secs}); ${extra} for (let i = 0; i < 4; i++) render(); return 1; })()`);
  await sleep(60);
  return { b64: await shot(), cap };
}

// ------------------------------------------------------------------ cutscene recording
const CINE = {
  opening: { file: 'Opening_Cinematic', title: '오프닝 (1인칭) — 빈민가의 일상 · 친구의 정비 · 해머 · 저항 · 피격 · 수거 · 게임 시작',
    setup: `campaign(true);` },
  midboss: { file: 'MidBoss_Encounter', title: '중간 보스 재등장 — 같은 숙청대장, 같은 해머',
    setup: `campaign(true); F(3, 1/30); g.cine.skip(); F(3, 1/30); g.bosses.debugGoto('purge'); S(20); g.debugTeleport(0, 25);` },
  sovereign: { file: 'FinalBoss_Entrance', title: '최종 보스 등장 — 용광로를 내려다보는 군주 · 외피 해제 · 뒤돌아봄 · 전투 자세',
    setup: `campaign(true); F(3, 1/30); g.cine.skip(); F(3, 1/30); g.bosses.debugGoto('sovereign'); S(20); g.debugTeleport(0, -125);` },
  ending: { file: 'Ending_Cinematic', title: '엔딩 — 마지막 전리품 · 멈춤 · 정련 정지 · 무장 해제 · 맑아진 빈민가 · 처음과 같은 장면',
    // a fully armed late-game body (real parts) so the disarm has something to put down
    setup: `campaign(true); F(3, 1/30); g.cine.skip(); F(3, 1/30); g.bosses.debugGoto('sovereign'); S(20); g.debugTeleport(0, -128); S(5);
      const p = g.player; p.debugEquip('armR', 'purge_hammer'); p.debugEquip('armL', 'purge_gun'); p.debugEquip('extra', 'back_purge'); p.debugEquip('legs', 'legs_tracked'); p.debugEquip('core', 'core_warlord');
      p.rig.armor.setCoverage(0.9); S(5); g.bosses.debugKill('sovereign');` },
};

async function recordCine(id) {
  const C = CINE[id];
  const dir = path.join(OUT, 'cine', C.file);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  await size(VW, VH);
  await fresh();
  await ev(`(() => { const { g, S, F, campaign } = window.__pd; ${C.setup} return 1; })()`);
  let started = false;
  for (let i = 0; i < 900 && !started; i++) started = await ev(`(() => { const { g, S, F } = window.__pd; if (!g.cine.active) { S(1); F(1, 1/60); } return g.cine.active && g.cine.id === '${id}'; })()`);
  if (!started) { log(`cutscene ${id} did not start`); return { ok: false }; }
  const frames = [];
  let n = 0, t = 0;
  for (; n < 200 * FPS; n++) {
    const st = await ev(`(() => { const { g, F } = window.__pd; F(1, ${1 / FPS}); return { on: g.cine.active, t: g.cine.time }; })()`);
    if (!st.on) break;
    t = st.t;
    const b64 = await shot(0, 'jpeg');
    const f = path.join(dir, `f_${String(n).padStart(5, '0')}.jpg`);
    fs.writeFileSync(f, Buffer.from(b64, 'base64'));
    frames.push({ f, t });
  }
  // a second after it ends (back in the game view / clear screen)
  await ev(`(() => { const { F } = window.__pd; F(${FPS}, ${1 / FPS}); return 1; })()`);
  const afterB64 = await shot(0, 'jpeg');
  const info = await ev(`(() => { const g = window.__game, p = g.player; return { state: g.state, loadout: { ...p.loadout }, errors: window.__errs.slice(0, 5) }; })()`);
  log(`cutscene ${id}: ${frames.length} frames, ${t.toFixed(1)} s, after=${JSON.stringify(info)}`);
  // MP4 (real-time: one captured frame per 1/FPS s of cutscene time)
  let video = null;
  const ff = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f_%05d.jpg'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', '-preset', 'veryfast', path.join(OUT, `${C.file}.mp4`)], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (ff.status === 0) { video = `${C.file}.mp4`; log(`wrote ${video}`); } else log('ffmpeg not available or failed: frames only');
  // contact sheet: ~16 frames evenly + the frame after
  const pick = 15, sel = [];
  for (let i = 0; i < pick; i++) sel.push(frames[Math.min(frames.length - 1, Math.round((i / (pick - 1)) * (frames.length - 1)))]);
  const items = sel.map((fr) => ({ b64: fs.readFileSync(fr.f).toString('base64'), jpg: true, cap: `${fr.t.toFixed(1)} s` }));
  items.push({ b64: afterB64, jpg: true, cap: `종료 후 (${info.state === 'cleared' ? '클리어 화면' : '게임 화면'})` });
  await compose(C.file, C.title, `${stamp()} · 실제 게임 컷씬 프레임 (연속 프레임 ${frames.length}장 = cine/${C.file}/, ${video ? `영상 ${video}` : '영상 없음'}) · 대사·자막 없음`, items, 4);
  return { ok: true, frames: frames.length, seconds: +t.toFixed(1), video, after: info };
}

let failed = false;
const meta = { cine: {}, perf: null };
try {
  fs.mkdirSync(OUT, { recursive: true });
  ({ url } = await devServer({ log }));
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  await size(W, H);
  commit = git(['rev-parse', '--short', 'HEAD']);
  dirty = git(['status', '--porcelain', '--', 'src']).length > 0;
  meta.renderer = b.renderer; meta.gpu = b.gpu;

  if (!ONLY || ONLY === 'stills') {
    // ================================================================ general robots
    await compose('Robot_Art_Overhaul_Comparison', '일반 로봇 외형 개편 — 이전(Phase 8) / 현재 (하층·중층·상층 대표)', `${stamp()} · 같은 검수 프리셋·같은 배율`, [
      before(path.join(BASE, 'base_p9a-tiers.png'), '티어 대표 정면'), await art('p9a-tiers', '현재 — 티어 대표 정면'),
      before(path.join(BASE, 'base_p9a-tiers-q.png'), '티어 대표 45°'), await art('p9a-tiers-q', '현재 — 티어 대표 45° (게임 각도)'),
      await art('p9a-tiers-side', '현재 — 측면'), await art('p9a-lineup', '현재 — 일반 로봇 전체'),
    ], 2);
    await compose('Tier_Core_Protection', '계층별 코어 보호 구조 + 플레이어 성장', `${stamp()} · 보호판은 실제 장갑판(가슴 영역): 하층 노출 · 중층 산업 프레임 · 상층 다층 흉갑`, [
      await art('p9a-tiers', '하층 / 중층 / 상층 — 완전 장갑 상태의 코어'),
      before(path.join(BASE, 'base_p9a-growth.png'), '플레이어 코어 보호 성장'), await art('p9a-growth', '현재 — 시작(노출) → 회수한 가슴판으로 보호 증가(기증자 색 유지)'),
    ], 1);
    await compose('Core_Armor_Damage_Stages', '코어 보호 장갑 손상 단계 (실제 장갑 상태 연동)', `${stamp()} · 완전 → 부분 손상 → 심각 → 골격(코어 직접 노출)`, [
      await art('p9a-core-l', '하층'), await art('p9a-core-m', '중층'),
      before(path.join(BASE, 'base_p9a-core-u.png'), '상층'), await art('p9a-core-u', '현재 — 상층'),
    ], 1);
    await fresh(); await ev('window.__pd.campaign(false)');
    const slum = await spot(-21.5, 179, null, '게임 시점(45°) — 빈민가 밀집 구역의 실제 로봇들', 5);
    const ind = await spot(0, 60, null, '게임 시점(45°) — 산업 구역', 5);
    const up = await spot(0, -40, null, '게임 시점(45°) — 상층 (경비 체급 1.3~1.4)', 5);
    await compose('Robot_Gameplay_Closeup_Comparison', '게임 시점과 근접 시점 — 역할별 머리·얼굴·표정', `${stamp()}`, [
      before(path.join(BASE, 'base_p9a-heads.png'), '역할 머리 근접'), await art('p9a-heads', '현재 — 역할 머리 근접'),
      await art('p9a-heads-q', '현재 — 역할 머리 45°'), await art('p9a-smile', '현재 — 컷씬 표정 (미소 눈·고개 기울임)'),
      slum, ind, up,
    ], 2);
    await compose('LowerBody_Mechanical_Details', '하체 4종 기계 디테일 (이동 수치 변경 없음)', `${stamp()} · 이족 · 바퀴 · 무한궤도 · 부유`, [
      before(path.join(BASE, 'base_p9a-legs.png'), '하체 45°'), await art('p9a-legs', '현재 — 하체 45°'), await art('p9a-legs-side', '현재 — 하체 측면'),
    ], 1);
    // ================================================================ bosses
    await compose('MidBoss_Updated', '숙청대장 외형 보강 (같은 체급·같은 해머·같은 공격)', `${stamp()}`, [
      before(path.join(P8, 'MidBoss_Design.png'), '숙청대장'), await art('p9b-purge-close', '현재 — 근접 정면 (오프닝 시점)'),
      await art('p9b-purge-close2', '현재 — 근접 측면/후면'), await art('p9b-purge-attacks', '현재 — 공격 예고 자세 (해머 들기·유압·비틀기)'),
    ], 2);
    await compose('RoyalGuard_Updated', '친위대 — 상층 군인보다 한 세대 앞선 기체', `${stamp()} · 배율 1.35`, [
      before(path.join(P8, 'RoyalGuard_Design.png'), '친위대'), await art('p9b-royal', '현재 — 4방향'), await art('p9b-royal-close', '현재 — 근접'),
    ], 2);
    await compose('FinalBoss_Updated', '군주 — 정교한 최고급 여성형 안드로이드', `${stamp()} · 공격 5종·빔 원점 유지`, [
      before(path.join(P8, 'FinalBoss_Design.png'), '군주'), await art('p9b-sov', '현재 — 4방향'),
      await art('p9b-sov-close', '현재 — 상반신 근접'), await art('p9b-sov-face', '현재 — 얼굴'),
      await art('p9b-sov-legs', '현재 — 하반신'), await art('p9b-sov-charge2', '현재 — 에너지 충전 진행'),
      await art('p9b-sov-attacks', '현재 — 공격 자세'), await art('p9b-game', '현재 — 게임 시점'),
    ], 2);
    await compose('FinalBoss_Outerwear', '군주 의복 — 왕실 외투 (스스로 해제)', `${stamp()}`, [
      before(path.join(P8, 'FinalBoss_Outerwear_Comparison.png'), '외투'), await art('p9b-coat', '현재 — 외투 착용/해제'), await art('p9b-coat-close', '현재 — 외투 근접'),
    ], 2);
    // ================================================================ sanctum
    await fresh(); await ev('window.__pd.campaign(false)');
    const sanct = [];
    await ev(`(() => { const { g, S } = window.__pd; g.bosses.debugGoto('sovereign'); S(10); return 1; })()`);
    sanct.push(await spot(0, -128, 46, '성역 전경 — 기둥·아치·고창, 용광로와 발코니', 4));
    sanct.push(await spot(-34, -112, 34, '정련 공정 — 수거된 하층 로봇 → 해체 → 코어 회수 → 용광로', 4));
    sanct.push(await spot(0, -146, 28, '용광로와 발코니 (근접) — 어두운 바닥·청동 발코니로 대비', 4));
    sanct.push(await spot(-22, -150, 26, '제어 스테이션 (엔딩 조작 지점)', 4));
    sanct.push(await spot(0, -128, 46, '정련 정지 + 공급 개방 상태 (엔딩: setRefinery(false))', 7, `g.levelRuntime?.setRefinery?.(false);`));
    sanct.push(await spot(13, 241, 30, '빈민가 오프닝·엔딩 무대 — 전망 고철 더미와 수거 차량 길', 4, `g.levelRuntime?.setRefinery?.(true);`));
    await compose('Refinery_Sanctuary_Updated', '백색 정련 성역과 제련 공정 (실제 게임)', `${stamp()} · 검수용으로 카메라 거리를 게임보다 멀게 둔 전경`, sanct, 2);
  }

  if (!ONLY || ONLY === 'cine') {
    for (const id of ['opening', 'midboss', 'sovereign', 'ending']) {
      try { meta.cine[id] = await recordCine(id); } catch (e) { log(`cutscene ${id} failed: ${e.message}`); meta.cine[id] = { ok: false, error: e.message }; failed = true; }
    }
    await size(W, H);
  }

  if (!ONLY || ONLY === 'perf') {
    await fresh(); await ev('window.__pd.campaign(false)');
    const perf = [];
    for (const [n, x, z] of [['빈민가 거주 구역(밀집)', -21.5, 179], ['빈민가 시장', 26, 177], ['산업', 0, 60], ['중간 보스 아레나', 0, 20], ['상층 광장', 0, -40], ['성역', 0, -135]]) {
      const m = await ev(`(async () => { const { g, goto, S } = window.__pd; goto(${x}, ${z}, null, 3);
        let t0 = performance.now(), n = 0;
        const raf = window.__realRaf; await new Promise((res) => { const tick = () => { n++; g.frame(performance.now()); if (performance.now() - t0 < 3000) raf(tick); else res(); }; raf(tick); });
        const fps = n / ((performance.now() - t0) / 1000);
        let s0 = performance.now(); S(120); const stepMs = (performance.now() - s0) / 120;
        g.renderer.info.autoReset = false; g.renderer.info.reset(); s0 = performance.now(); g.renderer.render(g.scene, g.camera.camera); const renderCpuMs = performance.now() - s0;
        const calls = g.renderer.info.render.calls, tris = g.renderer.info.render.triangles; g.renderer.info.autoReset = true;
        return { fps: +fps.toFixed(1), stepMs: +stepMs.toFixed(3), renderCpuMs: +renderCpuMs.toFixed(2), calls, tris, robots30m: g.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - ${x}, e.pos.z - ${z}) < 30).length }; })()`);
      perf.push({ spot: n, ...m });
      log('perf', n, JSON.stringify(m));
    }
    fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify({ renderer: b.renderer, gpu: b.gpu, commit, camera: 'game default (45°)', perf }, null, 2));
    meta.perf = perf;
  }
  if (!meta.perf && fs.existsSync(path.join(OUT, 'perf.json'))) meta.perf = JSON.parse(fs.readFileSync(path.join(OUT, 'perf.json'), 'utf8')).perf;
  const metaFile = path.join(OUT, 'meta.json');
  const prev = fs.existsSync(metaFile) ? JSON.parse(fs.readFileSync(metaFile, 'utf8')) : {};
  const all = { ...prev, ...meta, cine: { ...(prev.cine ?? {}), ...meta.cine }, commit, renderer: b.renderer, gpu: b.gpu };
  fs.writeFileSync(metaFile, JSON.stringify(all, null, 2));
  writeReadme(all);
  zip();
} catch (e) {
  failed = true;
  console.error('[review:9] FAILED:', e.stack || e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);

function writeReadme(m) {
  const P = m.perf ?? [];
  const C = m.cine ?? {};
  const cl = (id, name) => { const c = C[id]; return c?.ok ? `- **${name}** — ${c.seconds} s, 프레임 ${c.frames}장 (cine/${name}/), ${c.video ? `영상 ${c.video}` : '영상 없음'}, 종료 후 상태 \`${c.after?.state}\`` : `- **${name}** — 생성 실패 ${c?.error ?? ''}`; };
  const lines = [
    '# POWER DIVIDE — Phase 9 검수 자료',
    '',
    `- 캡처 기준 커밋: \`${m.commit}\` (브랜치 phase9)`,
    `- WebGL 렌더러: ${m.renderer} (${m.gpu ? '하드웨어 GPU' : '소프트웨어 대체 실행'}) · 헤드리스 Chrome · 생성: \`npm run review:9\``,
    '- 모델 시트는 검수 페이지(art-preview.html) 캡처 프리셋으로, 게임과 같은 RobotRig·몸체·이름 있는 클립을 씁니다. [이전 Phase 8] 표시 패널은 Phase 8 모델의 실제 캡처입니다.',
    '- 컷씬은 실제 게임 실행 화면을 컷씬 시간 1/20초마다 찍은 연속 프레임이며, 영상(MP4)은 그 프레임을 실시간 속도로 이은 것입니다. 소리는 포함되지 않습니다.',
    '',
    '## 이미지',
    '- **Robot_Art_Overhaul_Comparison.png** — 하층·중층·상층 대표, 이전/현재 비교.',
    '- **Tier_Core_Protection.png** — 계층별 코어 보호(완전 장갑) + 플레이어 코어 보호 성장.',
    '- **Core_Armor_Damage_Stages.png** — 하층·중층·상층 손상 단계별 코어 노출.',
    '- **Robot_Gameplay_Closeup_Comparison.png** — 역할 머리 근접·45°·표정, 게임 시점의 실제 로봇.',
    '- **LowerBody_Mechanical_Details.png** — 하체 4종.',
    '- **MidBoss_Updated.png / RoyalGuard_Updated.png / FinalBoss_Updated.png / FinalBoss_Outerwear.png** — 보스·친위대.',
    '- **Refinery_Sanctuary_Updated.png** — 성역 건축, 제련 공정, 정지·공급 개방 상태, 빈민가 무대.',
    '',
    '## 컷씬',
    cl('opening', 'Opening_Cinematic'), cl('midboss', 'MidBoss_Encounter'), cl('sovereign', 'FinalBoss_Entrance'), cl('ending', 'Ending_Cinematic'),
    '- 각 컷씬의 대표 프레임 시트: 같은 이름의 PNG.',
    '',
    '## 성능 (이 PC의 헤드리스 GPU 실행, 기본 45° 카메라, 참고용)',
    '',
    '| 지점 | fps | 스텝 ms | 렌더 CPU ms | 드로우콜 | 삼각형 | 30 m 내 로봇 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...P.map((p) => `| ${p.spot} | ${p.fps} | ${p.stepMs} | ${p.renderCpuMs} | ${p.calls} | ${p.tris} | ${p.robots30m} |`),
    '',
    '- Phase 8 기준(review:8, 커밋 3114ae9): 빈민가 56.5 fps / 1836콜 / 13.3 ms, 시장 59.0 / 1415 / 12.9, 산업 58.6 / 574, 중간 보스 아레나 59.3 / 1143, 상층 59.8 / 1017, 성역 58.5 / 249.',
    '- 헤드리스 fps는 실제 플레이와 다를 수 있으며, 실제 체감 성능은 사용자 PC에서 확인이 필요합니다.',
    '',
  ];
  fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), lines.join('\n'));
  log('wrote README_REVIEW.md');
}

function zip() {
  if (fs.existsSync(ZIP)) fs.rmSync(ZIP);
  // stills + contact sheets + videos + README + perf (frame folders stay on disk: too big for the zip)
  const list = fs.readdirSync(OUT).filter((f) => /\.(png|mp4|md|json)$/.test(f)).map((f) => `'${path.join(OUT, f)}'`).join(',');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path ${list} -DestinationPath '${ZIP}'`], { stdio: 'ignore' });
  log(`wrote ${path.relative(ROOT, ZIP)} (${Math.round(fs.statSync(ZIP).size / 1024)} KB)`);
}
