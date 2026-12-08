#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 8 review material. `npm run review:8`
 * Real game / real rigs, NEW Phase 8 items only (spec §13):
 *   MidBoss_Design, MidBoss_Damage_Stages, MidBoss_Attacks, RoyalGuard_Design, FinalBoss_Design,
 *   FinalBoss_Outerwear_Comparison, FinalBoss_Attacks, Boss_Scale_Comparison, Refinery_Sanctuary_Updated
 * Model sheets = art-preview capture presets (preset-p8-*: the game's RobotRig + boss bodies + named clips);
 * attack / arena panels = the running game (boss brain, ground telegraphs, HUD boss bar).
 * + perf.json + README_REVIEW.md -> review-out/PowerDivide_Phase8_Review.zip
 * One browser, GPU first (scripts/lib/harness.mjs), own Vite server; everything it started is stopped at the end.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase8');
const ZIP = path.join(ROOT, 'review-out', 'PowerDivide_Phase8_Review.zip');
const W = 1600, H = 900;
const log = (...a) => console.log('[review:8]', ...a);
const git = (a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();

let cdp, url, commit, dirty;
const ev = (js, t = 240000) => cdp.evaluate(js, t);
const shot = async (clipH) => (await cdp.send('Page.captureScreenshot', clipH ? { format: 'png', clip: { x: 0, y: 0, width: W, height: clipH, scale: 1 } } : { format: 'png' }, 60000)).data;
const contentH = () => ev('Math.ceil(document.body.lastElementChild.getBoundingClientRect().bottom) + 4');
async function frameShot() {
  for (let i = 0; i < 3; i++) await ev('window.__pd.render()');
  await sleep(60);
  return shot();
}
const files = [];
function save(name, b64) {
  const f = path.join(OUT, `${name}.png`);
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  files.push(name);
  log(`wrote ${path.relative(ROOT, f)} (${Math.round(fs.statSync(f).size / 1024)} KB)`);
}
async function compose(name, title, sub, items, cols) {
  const html = `<html><body style="margin:0;background:#191919;color:#efefef;font-family:'Malgun Gothic',sans-serif">
  <div style="padding:14px 20px 6px;font-size:26px;font-weight:700">${title}</div>
  <div style="padding:0 20px 10px;font-size:14px;color:#9c9c9c">${sub}</div>
  <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;padding:0 12px 12px">
  ${items.map((it) => `<figure style="margin:0"><img style="width:100%;display:block;border-radius:4px" src="data:image/png;base64,${it.b64}">
    <figcaption style="font-size:15px;padding:6px 2px;color:#efefef">${it.cap}</figcaption></figure>`).join('')}
  </div></body></html>`;
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  await ev(`document.open(); document.write(${JSON.stringify(html)}); document.close(); new Promise(r => setTimeout(r, 400))`);
  const h = Math.min(5000, await contentH());
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: Math.max(h, 200), deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  save(name, await shot(h));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
}
const stamp = () => `커밋 ${commit}${dirty ? '+작업 중 변경' : ''}`;

const SETUP = String.raw`(() => {
  const g = window.__game;
  window.__realRaf = window.__realRaf || window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = () => 0; // we drive the loop
  let T = 1e7;
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const render = () => { T += 16.7; g.frame(T); };
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const tapE = () => { key('KeyE', true); S(2); key('KeyE', false); S(2); };
  const V = g.player.pos.constructor;
  const label = (text) => {
    let el = document.getElementById('pd-cap');
    if (!el) { el = document.createElement('div'); el.id = 'pd-cap'; el.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);background:rgba(10,10,10,.82);color:#ffe7a0;font:700 18px Malgun Gothic,sans-serif;padding:6px 14px;border-radius:6px;z-index:99;max-width:88%;text-align:center'; document.body.appendChild(el); }
    el.textContent = text; el.style.display = text ? '' : 'none';
  };
  const aimAt = (x, z) => { const q = g.aimPoint.clone().set(x, 0, z).project(g.camera.camera); g.input.mouseNdc.set(q.x, q.y); };
  /** Review-only camera distance (overviews further out than the game's zoom range; null = game default). */
  const camDist = (d) => { const c = g.camera; const base = c.preset.distance; c.targetDistance = c.distance = d ?? base; };
  const goto = (x, z, d, secs = 3) => { g.debugTeleport(x, z); camDist(d); S(Math.round(secs * 60)); g.player.pos.set(x, 0, z); g.player.loco.vel.set(0, 0, 0); camDist(d); g.camera.snapTo(g.player.pos); camDist(d); };
  const campaign = () => { g.beginRun('campaign'); g.debug.aiPaused = false; g.debug.infiniteBattery = true; g.debug.invincible = true; S(30); };
  const clearAt = (x, z, R) => g.terrain.boxes.every((b) => Math.max(b.minX - x, 0, x - b.maxX) ** 2 + Math.max(b.minZ - z, 0, z - b.maxZ) ** 2 > R * R);
  const openSpot = (R) => { for (let rr = 0; rr < 90; rr += 2) for (let a = 0; a < 6.28; a += 0.3) { const x = rr * Math.cos(a), z = rr * Math.sin(a); if (clearAt(x, z, R)) return [x, z]; } return [0, 0]; };
  const present = (rig) => rig.armor.debugPlates().filter((x) => x.present).length;
  const near = (x, z, r) => g.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - x, e.pos.z - z) < r).map((e) => e.role + ':' + e.statusInfo().state);
  window.__pd = { g, S, render, key, tapE, V, label, aimAt, camDist, goto, campaign, openSpot, present, near };
})()`;
const fresh = async () => { await open(cdp, url); await ev(SETUP); };

/** One region panel: go there, let the world run, capture. */
async function spot(x, z, dist, cap, secs = 4, lbl = '') {
  const info = await ev(`(() => { const { goto, label, near, g } = window.__pd; goto(${x}, ${z}, ${dist}, ${secs}); label(${JSON.stringify(lbl)}); return { near: window.__pd.near(${x}, ${z}, 25), atm: g.atmosphere.preset ? null : null }; })()`);
  return { b64: await frameShot(), cap, info };
}


/** Art-preview capture preset -> one screenshot (the page itself draws titles + the commit stamp). */
async function artShot(preset) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await open(cdp, `${url}art-preview.html?preset=${preset}&capture=1&stamp=${encodeURIComponent(commit)}`, 'window.__review && window.__review.ready', 120000);
  await sleep(600);
  return shot();
}
async function artSheet(name, preset, title) {
  try { save(name, await artShot(preset)); meta.sheets[name] = preset; }
  catch (e) { log(`art preset ${preset} failed: ${e.message}`); meta.sheets[name] = `FAILED ${e.message}`; }
  void title;
}

/** Game: wake a boss, run until `move` shows in the given clip phase, capture. */
const BOSS_RUN = String.raw`(async (which, want, phase, maxS, R) => {
  const { g, S, label } = window.__pd; const B = g.bosses; const e = which === 'purge' ? B.purge : B.sovereign;
  for (let i = 0; i < maxS * 60; i++) {
    S(1); g.player.durability = Math.max(g.player.durability, 120); g.player.battery = g.player.batteryMax;
    const a = i / 60 * 0.45; if (i % 30 === 0) g.player.pos.set(e.pos.x + Math.sin(a) * R, 0, e.pos.z + Math.cos(a) * R);
    const c = e.rig.clip; if (e.brain.dangerKey() === want && c && c.phase === phase && c.k > 0.55) { label(''); return { ok: true, t: +(i / 60).toFixed(1) }; }
  }
  return { ok: false };
})`;

let failed = false;
const meta = { sheets: {}, game: {} };
try {
  fs.mkdirSync(OUT, { recursive: true });
  ({ url } = await devServer({ log }));
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  commit = git(['rev-parse', '--short', 'HEAD']);
  dirty = git(['status', '--porcelain', '--', 'src']).length > 0;

  // ================================================================ model sheets (real rigs)
  await artSheet('MidBoss_Design', 'p8-midboss');
  await artSheet('MidBoss_Damage_Stages', 'p8-midboss-damage');
  await artSheet('RoyalGuard_Design', 'p8-royal');
  await artSheet('FinalBoss_Design', 'p8-sovereign');
  await artSheet('FinalBoss_Outerwear_Comparison', 'p8-coat');
  await artSheet('Boss_Scale_Comparison', 'p8-scale');
  const midPoses = await artShot('p8-midboss-attacks').catch(() => null);
  const sovPoses = await artShot('p8-sovereign-attacks').catch(() => null);

  // ================================================================ MidBoss_Attacks (game: telegraphs + boss bar)
  await fresh(); await ev('window.__pd.campaign()');
  await ev(`(() => { const { g, goto, S } = window.__pd; goto(0, 33, 22, 1); g.debugTeleport(0, 24); S(40); g.hud.update(g.player, null, g.progression); return 1; })()`);
  const midGame = [];
  for (const [mv, ph, R, cap] of [
    ['slam', 'hold', 6, '내려찍기 예고 — 해머를 머리 위로, 착탄 원이 차오름(방향은 예고 끝에 고정)'],
    ['slam', 'strike', 6, '내려찍기 착탄 — 실제 해머 끝 경로로 판정 + 충격파 고리'],
    ['sweep', 'hold', 5, '휩쓸기 예고 — 해머를 옆으로 당김, 부채꼴 표시'],
    ['charge', 'wind', 12, '돌진 예고 — 경로 띠(고정 후 직진, 벽에 부딪히면 경직)'],
    ['fire', 'strike', 13, '중화기 연사 — 총열 과열(붉은 발광) → 과열 시 연기·사격 중단'],
  ]) {
    const r = await ev(`${BOSS_RUN}('purge', '${mv}', '${ph}', 40, ${R})`, 300000);
    meta.game[`purge_${mv}_${ph}`] = r;
    if (r.ok) midGame.push({ b64: await frameShot(), cap: `${cap} (${r.t}초)` });
  }
  const mp = await ev(`(() => { const { g, S } = window.__pd; const e = g.bosses.purge; e.rig.armor.setCoverage(0.05); S(5); g.player.pos.set(e.pos.x, 0, e.pos.z + 9); for (let i = 0; i < 240 && e.brain.stateKey() !== 'berserk'; i++) S(1); for (let i = 0; i < 90; i++) S(1); return e.brain.stateKey(); })()`);
  midGame.push({ b64: await frameShot(), cap: `장갑을 거의 잃은 3단계(${mp}) — 골격 노출 + 과열 발광, 보스 바 상태 표시` });
  if (midPoses) midGame.push({ b64: midPoses, cap: '자세 클립 정지 화면(검수 페이지, 실제 리그) — 내려찍기·휩쓸기·돌진·사격·포효' });
  await compose('MidBoss_Attacks', '숙청대장 공격 — 예고(자세·바닥 표시) → 타격 (실제 게임)', `${stamp()} · 상단 보스 바: 이름·체력·장갑·상태·위험 기술 · 수치는 src/config/bosses.ts`, midGame, 2);

  // ================================================================ FinalBoss_Attacks (game) + intro
  await fresh(); await ev('window.__pd.campaign()');
  const intro = [];
  await ev(`(() => { const { g, S, goto } = window.__pd; g.bosses.debugGoto('sovereign'); S(20); goto(0, -116, 24, 1); g.debugTeleport(0, -124); S(2);
    // the intro is scripted: step closer so the balcony is in frame (review framing only)
    g.player.pos.set(0, 0, -133); g.camera.snapTo(g.player.pos); return 1; })()`);
  for (const [want, cap] of [['shed', '등장 ① 발코니에서 등을 돌린 채 — 외투를 벗어 던짐'], ['turn', '등장 ② 돌아섬'], ['descend', '등장 ③ 전투 자세 후 하강(이 동안 무적)']]) {
    const r = await ev(`(() => { const { g, S } = window.__pd; const b = g.bosses.sovereign.brain; for (let i = 0; i < 600 && b.intro !== '${want}'; i++) S(1); S(${want === 'shed' ? 60 : 30}); return b.intro; })()`);
    meta.game[`intro_${want}`] = r;
    intro.push({ b64: await frameShot(), cap });
  }
  await ev(`(() => { const { g, S } = window.__pd; const b = g.bosses.sovereign.brain; for (let i = 0; i < 600 && b.intro !== 'done'; i++) S(1); return 1; })()`);
  const fin = [...intro];
  for (const [mv, ph, R, cap] of [
    ['palm', 'wind', 9, '손바닥 빔 예고 — 손이 열리고 조준선'],
    ['volley', 'strike', 11, '에너지 볼트 연사 — 부채꼴로 흩어지는 구체'],
    ['chargeBeam', 'wind', 12, '충전 빔 — 양손으로 오래 모음(긴 예고, 이후 빈틈)'],
    ['strike', 'wind', 3, '근접 에너지 베기 예고 — 가까이 붙으면'],
  ]) {
    const r = await ev(`${BOSS_RUN}('sovereign', '${mv}', '${ph}', 45, ${R})`, 300000);
    meta.game[`sov_${mv}_${ph}`] = r;
    if (r.ok) fin.push({ b64: await frameShot(), cap: `${cap} (${r.t}초)` });
  }
  if (sovPoses) fin.push({ b64: sovPoses, cap: '자세 클립 정지 화면(검수 페이지, 실제 리그)' });
  await compose('FinalBoss_Attacks', '군주 — 등장 연출과 핵심 공격 (실제 게임)', `${stamp()} · 등장: 등 돌림 → 외투 벗기 → 돌아섬 → 자세 → 하강 · 쓰러지면 전체 잔해로 남음(장착 불가)`, fin, 2);

  // ================================================================ Refinery_Sanctuary_Updated + mid arena
  await fresh(); await ev('window.__pd.campaign()');
  const sanct = [];
  sanct.push(await spot(0, 22, 40, '중간 보스 아레나 — 상층으로 가는 관문(닫힘), 보스 처치 전 통과 불가'));
  sanct.push(await spot(0, -106, 40, '성역 앞 — 근위대가 지키는 관문(z -117)'));
  await ev(`(() => { const { g, S } = window.__pd; g.bosses.debugGoto('sovereign'); S(10); return 1; })()`);
  sanct.push(await spot(0, -128, 44, '성역 내부 — 정제 공정(용광로·도관·빛), 발코니의 군주'));
  sanct.push(await spot(0, -142, 30, '성역 최심부 — 발코니와 정제 장치 (근접)'));
  await compose('Refinery_Sanctuary_Updated', '성역·보스 아레나 — 웅장함과 정제 공정 (실제 게임)', `${stamp()} · 검수용으로 카메라 거리를 게임보다 멀게 둔 전경`, sanct, 2);

  // ---------------- perf per region (same method as Phase 7: real rAF frames + calls)
  await fresh(); await ev('window.__pd.campaign()');
  const perf = [];
  for (const [n, x, z] of [['빈민가 거주 구역(밀집)', -21.5, 179], ['빈민가 시장', 26, 177], ['산업', 0, 60], ['중간 보스 아레나', 0, 20], ['상층 광장', 0, -40], ['성역', 0, -135]]) {
    const m = await ev(`(async () => { const { g, goto, S } = window.__pd; goto(${x}, ${z}, null, 3);
      let t0 = performance.now(), n = 0;
      const raf = window.__realRaf; await new Promise((res) => { const tick = () => { n++; g.frame(performance.now()); if (performance.now() - t0 < 3000) raf(tick); else res(); }; raf(tick); });
      const fps = n / ((performance.now() - t0) / 1000);
      let s0 = performance.now(); S(120); const stepMs = (performance.now() - s0) / 120;
      g.renderer.info.autoReset = false; g.renderer.info.reset(); s0 = performance.now(); g.renderer.render(g.scene, g.camera.camera); const renderCpuMs = performance.now() - s0;
      const calls = g.renderer.info.render.calls, tris = g.renderer.info.render.triangles; g.renderer.info.autoReset = true;
      return { fps: +fps.toFixed(1), stepMs: +stepMs.toFixed(3), renderCpuMs: +renderCpuMs.toFixed(2), calls, tris, robots30m: g.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - ${x}, e.pos.z - ${z}) < 30).length, robots: g.enemies.filter((e) => e.alive).length }; })()`);
    perf.push({ spot: n, ...m });
    log('perf', n, JSON.stringify(m));
  }
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify({ renderer: b.renderer, gpu: b.gpu, commit, camera: 'game default (45°)', perf }, null, 2));
  meta.perf = perf;

  writeReadme({ renderer: b.renderer, gpu: b.gpu, ...meta });
  zip();
} catch (e) {
  failed = true;
  console.error('[review:8] FAILED:', e.stack || e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);

function writeReadme(m) {
  const P = m.perf ?? [];
  const lines = [
    '# POWER DIVIDE — Phase 8 검수 자료',
    '',
    `- 캡처 기준 커밋: \`${commit}\`${dirty ? ' (src에 커밋되지 않은 변경 포함)' : ''}`,
    `- WebGL 렌더러: ${m.renderer} (${m.gpu ? '하드웨어 GPU' : '소프트웨어 대체 실행'}) · 헤드리스 Chrome · 생성: \`npm run review:8\``,
    '- 모델 시트는 검수 페이지(art-preview.html)의 캡처 프리셋으로, 게임과 같은 RobotRig·보스 몸체·이름 있는 클립을 씁니다. 공격·아레나 화면은 실제 게임 실행 화면입니다.',
    '- 이번 Phase의 새 항목만 찍었습니다(이전 Phase 이미지는 다시 만들지 않음).',
    '',
    '## 이미지',
    '- **MidBoss_Design.png** — 숙청대장 정면/측면/후면/45°.',
    '- **MidBoss_Damage_Stages.png** — 장갑 온전 → 노출 → 광폭(실제 장갑 비율).',
    '- **MidBoss_Attacks.png** — 내려찍기·휩쓸기·돌진·중화기 예고와 타격, 3단계, 자세 클립.',
    '- **RoyalGuard_Design.png** — 근위대 4방향.',
    '- **FinalBoss_Design.png** — 군주 4방향(외투 벗은 상태).',
    '- **FinalBoss_Outerwear_Comparison.png** — 외투 착용/벗음, 정면·후면.',
    '- **FinalBoss_Attacks.png** — 등장 연출 3컷 + 손바닥 빔·볼트 연사·충전 빔·근접 베기 + 자세 클립.',
    '- **Boss_Scale_Comparison.png** — 플레이어/상층 경비/근위대/군주/숙청대장 실제 배율.',
    '- **Refinery_Sanctuary_Updated.png** — 중간 보스 아레나, 성역 관문, 성역 내부.',
    '',
    '## 게임 캡처 기록',
    '```json', JSON.stringify(m.game, null, 1), '```',
    '',
    '## 성능 (이 PC의 헤드리스 GPU 실행, 기본 45° 카메라, 참고용)',
    '',
    '| 지점 | fps | 스텝 ms | 렌더 CPU ms | 드로우콜 | 삼각형 | 30 m 내 로봇 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...P.map((p) => `| ${p.spot} | ${p.fps} | ${p.stepMs} | ${p.renderCpuMs} | ${p.calls} | ${p.tris} | ${p.robots30m} |`),
    '',
    '- Phase 7 기준(커밋 50e13b0): 빈민가 56.5 fps / 1851콜 / 15.2 ms, 시장 58.9 / 1666 / 15.7, 산업 59.9 / 541, 상층 59.3 / 1350, 성역 58.9 / 913.',
    `- 캠페인 전체 로봇 ${P[0]?.robots ?? '-'}기. 헤드리스 fps는 실제 플레이와 다를 수 있으며, 실제 체감 성능은 사용자 PC에서 확인이 필요합니다.`,
    '',
  ];
  fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), lines.join('\n'));
  log('wrote README_REVIEW.md');
}

function zip() {
  if (fs.existsSync(ZIP)) fs.rmSync(ZIP);
  const list = [...files.map((f) => `'${path.join(OUT, f + '.png')}'`), `'${path.join(OUT, 'README_REVIEW.md')}'`, `'${path.join(OUT, 'perf.json')}'`].join(',');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path ${list} -DestinationPath '${ZIP}'`], { stdio: 'ignore' });
  log(`wrote ${path.relative(ROOT, ZIP)} (${Math.round(fs.statSync(ZIP).size / 1024)} KB)`);
}
