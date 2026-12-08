#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 6.2 review material. `npm run review:62`
 * Real game captures (test map, 45° camera, AI paused while staging) of the Phase 6.2 changes:
 *   Armor_Drop_Persistence, Armor_Pickup_Sequence, Partial_Armor_Corpse, Recovered_Armor_Appearance,
 *   Wheel_Circling_Frames (frame strip in place of a GIF), Movement_Balance_Comparison (chart of
 *   review-out/phase6.2/movement-*.json written by `npm run measure:move`) + perf.json (many ground
 *   plates) + README_REVIEW.md -> review-out/PowerDivide_Phase6.2_Review.zip
 * One browser, GPU first (scripts/lib/harness.mjs), own Vite server; everything is stopped at the end.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase6.2');
const ZIP = path.join(ROOT, 'review-out', 'PowerDivide_Phase6.2_Review.zip');
const W = 1600, H = 900;
const log = (...a) => console.log('[review:62]', ...a);
const git = (a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();

let cdp;
const ev = (js, t = 240000) => cdp.evaluate(js, t);
async function shot(clipH) {
  const r = await cdp.send('Page.captureScreenshot', clipH ? { format: 'png', clip: { x: 0, y: 0, width: W, height: clipH, scale: 1 } } : { format: 'png' }, 60000);
  return r.data;
}
/** Content height of a composed page. */
const contentH = () => ev('Math.ceil(document.body.lastElementChild.getBoundingClientRect().bottom) + 4');
/** Renders one real frame (HUD + scene) then grabs it. */
async function frameShot() {
  await ev('window.__pd.render()');
  await sleep(60);
  return shot();
}
function save(name, b64) {
  const f = path.join(OUT, `${name}.png`);
  fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  log(`wrote ${path.relative(ROOT, f)} (${Math.round(fs.statSync(f).size / 1024)} KB)`);
}

/** Composes screenshots (base64) with captions on a plain page and captures it. */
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
  const h = Math.min(4000, await contentH());
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: Math.max(h, 200), deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  save(name, await shot(h));
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
}

// ------------------------------------------------------------------ in-game staging helpers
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
    if (!el) { el = document.createElement('div'); el.id = 'pd-cap'; el.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);background:rgba(10,10,10,.82);color:#ffe7a0;font:700 18px Malgun Gothic,sans-serif;padding:6px 14px;border-radius:6px;z-index:99'; document.body.appendChild(el); }
    el.textContent = text; el.style.display = text ? '' : 'none';
  };
  const clearAt = (x, z, R) => g.terrain.boxes.every((b) => Math.max(b.minX - x, 0, x - b.maxX) ** 2 + Math.max(b.minZ - z, 0, z - b.maxZ) ** 2 > R * R);
  const openSpot = (R) => { for (let rr = 0; rr < 90; rr += 2) for (let a = 0; a < 6.28; a += 0.3) { const x = rr * Math.cos(a), z = rr * Math.sin(a); if (clearAt(x, z, R)) return [x, z]; } return [0, 0]; };
  const present = (rig) => rig.armor.debugPlates().filter((x) => x.present).length;
  window.__pd = { g, S, render, key, tapE, V, label, openSpot, present };
})()`;

let failed = false;
try {
  fs.mkdirSync(OUT, { recursive: true });
  const { url } = await devServer({ log });
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await open(cdp, url);
  await ev(SETUP);
  const commit = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--', 'src']).length > 0;

  // ---------------- 1 Armor_Drop_Persistence
  const drop = await ev(`(() => { const { g, S, V, openSpot, present, label } = window.__pd;
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true; g.debug.invincible = true;
    const O = openSpot(14); window.__pd.O = O; g.debugTeleport(O[0] - 4, O[1]); S(5);
    const e = g.spawnDebugEnemy('warden', O[0] + 3, O[1]); e.rig.armor.setCoverage(1);
    const e2 = g.spawnDebugEnemy('raider', O[0] + 2, O[1] + 4); e2.rig.armor.setCoverage(1);
    window.__pd.e = e;
    for (let i = 0; i < 9; i++) { e.takeDamage(5, new V(1, 0, 0.2 * (i % 3 - 1)), 0, g.player, { kind: 'bullet' }); S(3); }
    for (let i = 0; i < 5; i++) { e2.takeDamage(5, new V(0.3, 0, -1), 0, g.player, { kind: 'bullet' }); S(3); }
    S(240); const n0 = g.plates.count; S(60 * 60); // one minute of game time
    label('떨어진 장갑판 ' + g.plates.count + '개 — 60초(게임 시간) 뒤에도 그대로 남아 있음 · 원래 주인 색 유지, 손상되어 어둡게');
    return { n0, n60: g.plates.count, warden: present(e.rig), raider: present(e2.rig) }; })()`);
  save('Armor_Drop_Persistence', await frameShot());
  log('drop', JSON.stringify(drop));

  // ---------------- 2 Armor_Pickup_Sequence (3 frames)
  const seq = [];
  const pk = await ev(`(() => { const { g, S, label } = window.__pd;
    const gp = g.plates.list().filter((x) => x.look && x.look.tier === 'upper').sort((a, b) => a.pos.x - b.pos.x)[0] ?? g.plates.list()[0];
    g.debugTeleport(gp.pos.x - 1.0, gp.pos.z + 0.3); S(3); label(''); g.camera.zoom(-6);
    return { zone: gp.zone, tier: gp.look && gp.look.tier, target: g.player.interactTarget()?.kind }; })()`);
  for (let i = 0; i < 4; i++) await ev('window.__pd.render()');
  seq.push({ b64: await frameShot(), cap: `① 장갑판 근처: 바닥 고리 표시 + 하단 안내 "[E] … 장갑판 줍기 → 빈자리에 장착"` });
  await ev(`(() => { const { tapE, S } = window.__pd; tapE(); S(10); })()`);
  seq.push({ b64: await frameShot(), cap: '② [E] 한 번: 판 하나가 몸으로 날아옴 (정비 팔 작동)' });
  const pk2 = await ev(`(() => { const { g, S } = window.__pd; S(40); const a = g.player.rig.armor.debugPlates().filter((x) => x.present && x.donor); return a.map((x) => x.key + ' ' + x.tier + ' ' + x.hp + '/' + x.hpMax); })()`);
  seq.push({ b64: await frameShot(), cap: `③ 장착 완료: 원래 색·형태, 손상된 내구도(${pk2[0] ?? '-'})` });
  await compose('Armor_Pickup_Sequence', '장갑판 회수 · 장착 순서 (실제 게임 화면)', `커밋 ${commit}${dirty ? '+작업 중 변경' : ''} · 대상: ${pk.tier} ${pk.zone}`, seq, 3);
  await open(cdp, url); await ev(SETUP);

  // ---------------- 3 Partial_Armor_Corpse
  const corpse = await ev(`(() => { const { g, S, V, openSpot, present, label } = window.__pd;
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true; g.debug.invincible = true;
    const O = openSpot(14); g.debugTeleport(O[0] - 4.5, O[1] - 1.5); S(5);
    const e = g.spawnDebugEnemy('enforcer', O[0], O[1]); e.rig.armor.setCoverage(1);
    let n = 0; while (e.alive && n < 600) { e.takeDamage(5, new V(1, 0, 0), 0, g.player, { kind: 'bullet' }); n++; S(1); }
    S(200); const w = g.wrecks.list[g.wrecks.list.length - 1];
    g.camera.zoom(-3);
    label('왼쪽에서만 공격해 처치 — 구멍(골격)으로 피해가 들어가 쓰러짐 · 잔해에 장갑판 ' + w.plateCount() + '장이 실제로 남아 있음 (바닥: ' + g.plates.count + '장)');
    return { shots: n, wreckPlates: w.plateCount(), ground: g.plates.count }; })()`);
  for (let i = 0; i < 4; i++) await ev('window.__pd.render()');
  save('Partial_Armor_Corpse', await frameShot());
  log('corpse', JSON.stringify(corpse));

  // ---------------- 4 Recovered_Armor_Appearance (before / after, close)
  const before = await ev(`(() => { const { g, S, openSpot, label } = window.__pd;
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true; g.debug.invincible = true;
    const O = openSpot(14); window.__pd.O = O; g.debugTeleport(O[0], O[1]); S(5); g.player.rig.armor.setCoverage(0.15); S(2);
    g.camera.zoom(-6); label('회수 전: 시작 상태(장갑 15%, 하층 고철 골격)'); return 1; })()`);
  for (let i = 0; i < 4; i++) await ev('window.__pd.render()');
  const b1 = await frameShot();
  const rec = await ev(`(() => { const { g, S, V, present, label, tapE } = window.__pd; const O = window.__pd.O;
    const e = g.spawnDebugEnemy('guardian', O[0] + 5, O[1]); e.rig.armor.setCoverage(1);
    let k = 0; while (e.alive && k < 900) { e.takeDamage(6, new V(1, 0, (k % 5 - 2) * 0.4), 0, g.player, { kind: 'bullet' }); k++; S(1); }
    S(240);
    const p = g.player; let took = 0;
    for (let i = 0; i < 40 && took < 12; i++) {
      const gp = g.plates.nearest(p.pos, 40, (x) => !!p.rig.armor.attachPlan(x.zone, x.tagId) && p.rig.armor.attachPlan(x.zone, x.tagId).mode === 'empty');
      if (!gp) break; g.debugTeleport(gp.pos.x - 0.5, gp.pos.z); S(2);
      if (p.interactTarget()?.kind !== 'plate') continue;
      const c = present(p.rig); tapE(); S(40); if (present(p.rig) > c) took++;
    }
    // salvage intact plates from the guardian wreck too
    const w = g.wrecks.list[g.wrecks.list.length - 1];
    if (w) { g.debugTeleport(w.pos.x - 1.6, w.pos.z); S(2); for (let i = 0; i < 6; i++) { p.salvageWreckPlate(w); S(40); } }
    g.debugTeleport(O[0], O[1]); p.loco.vel.set(0, 0, 0); S(4);
    const list = p.rig.armor.debugPlates().filter((x) => x.present && x.donor);
    label('회수 후: 상층 수호자에게서 주운 흰 장갑판 ' + list.length + '장 — 원래 색·형태, 손상 판은 비뚤어짐');
    return { tookGround: took, donorPlates: list.length, sample: list.slice(0, 6).map((x) => x.key + ' ' + x.hp + '/' + x.hpMax) }; })()`);
  for (let i = 0; i < 4; i++) await ev('window.__pd.render()');
  const b2 = await frameShot();
  await compose('Recovered_Armor_Appearance', '회수한 장갑의 외형 — 다른 로봇의 판이 실제로 내 몸에 붙음', `커밋 ${commit}${dirty ? '+작업 중 변경' : ''} · 같은 카메라 확대 · 상층 판은 흰색/은색 재질과 곡면 형태를 그대로 가져옴(내 골격 자리에 맞춰 크기 조정)`,
    [{ b64: b1, cap: '회수 전 (시작 상태)' }, { b64: b2, cap: `회수 후 (상층 판 ${rec.donorPlates}장)` }], 2);
  log('recovered', JSON.stringify(rec));
  await open(cdp, url); await ev(SETUP);

  // ---------------- 5 Wheel_Circling_Frames (a strip instead of a GIF)
  const strip = [];
  await ev(`(() => { const { g, S, openSpot, label } = window.__pd;
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true; g.debug.invincible = true;
    const p = g.player; p.debugEquip('legs', 'legs_wheeled'); p.debugEquip('armR', 'mg_arm');
    const O = openSpot(16); window.__pd.O = O; g.debugTeleport(O[0] + 7, O[1]); S(5);
    const e = g.spawnDebugEnemy('gunner', O[0], O[1]); window.__pd.e = e; label(''); return 1; })()`);
  const CIRCLE = `(() => { const { g, S, V } = window.__pd; const O = window.__pd.O; const p = g.player; const K = g.input.keys;
    for (let i = 0; i < 40; i++) {
      const dx = p.pos.x - O[0], dz = p.pos.z - O[1], r = Math.hypot(dx, dz);
      const tx = -dz / r - dx / r * (r - 7) * 0.35, tz = dx / r - dz / r * (r - 7) * 0.35;
      // screen-relative keys: W = -z, D = +x at this camera
      K.clear(); if (tz < -0.38) K.add('KeyW'); if (tz > 0.38) K.add('KeyS'); if (tx > 0.38) K.add('KeyD'); if (tx < -0.38) K.add('KeyA');
      g.aimPoint.set(O[0], 0, O[1]); g.input.mouseButtons.add(2); S(1);
    }
    return Math.hypot(p.loco.vel.x, p.loco.vel.z).toFixed(1); })()`;
  for (let i = 0; i < 6; i++) {
    const v = await ev(CIRCLE);
    strip.push({ b64: await frameShot(), cap: `${((i + 1) * 40 / 60).toFixed(2)}초 · 속도 ${v} m/s · 기관총 사격 중` });
  }
  await ev(`(() => { window.__pd.g.input.keys.clear(); window.__pd.g.input.mouseButtons.clear(); return 1; })()`);
  await compose('Wheel_Circling_Frames', '바퀴 선회 사격 — 적을 중심으로 원을 그리며 사격 (실제 게임, 0.67초 간격)', `커밋 ${commit}${dirty ? '+작업 중 변경' : ''} · WASD 8방향 입력만 사용(실제 플레이 입력과 동일) · GIF 대신 프레임 묶음`, strip, 3);
  await open(cdp, url); await ev(SETUP);

  // ---------------- perf: many plates on the ground (real rAF frames on this GPU)
  const perf = await ev(`(async () => { const { g, S, V } = window.__pd;
    (g.debug.noCine = true, g.beginRun('campaign')); g.debug.aiPaused = false; g.debug.infiniteBattery = true; g.debug.invincible = true; S(60);
    const p = g.player;
    const measure = async () => {
      // real browser frames (vsync / headless pacing) for 3 s, plus CPU cost of one step and one render
      let t0 = performance.now(), n = 0;
      const raf = window.__realRaf; await new Promise((res) => { const tick = () => { n++; g.frame(performance.now()); if (performance.now() - t0 < 3000) raf(tick); else res(); }; raf(tick); });
      const fps = n / ((performance.now() - t0) / 1000);
      let s0 = performance.now(); S(120); const stepMs = (performance.now() - s0) / 120;
      g.renderer.info.autoReset = false; g.renderer.info.reset(); s0 = performance.now(); g.renderer.render(g.scene, g.camera.camera); const renderCpuMs = performance.now() - s0;
      const calls = g.renderer.info.render.calls, tris = g.renderer.info.render.triangles; g.renderer.info.autoReset = true;
      return { fps: +fps.toFixed(1), stepMs: +stepMs.toFixed(3), renderCpuMs: +renderCpuMs.toFixed(2), calls, tris };
    };
    const base = await measure();
    // strip armoured robots near the player until ~150 plates lie around
    const near = g.enemies.filter((e) => e.alive).sort((a, b) => a.pos.distanceTo(p.pos) - b.pos.distanceTo(p.pos)).slice(0, 12);
    for (const e of near) { e.rig.armor.setCoverage(1); for (let i = 0; i < 30; i++) e.takeDamage(4, new V(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(), 0, null, { kind: 'bullet' }); }
    S(300);
    // and lay extra plates right around the player (same objects the game makes) up to 150
    const src = g.plates.list();
    let k = 0; while (g.plates.count < 150 && src.length) { const s = src[k++ % src.length]; const o = s.obj.clone(true); o.position.set(p.pos.x + (Math.random() - 0.5) * 30, 0.05, p.pos.z + (Math.random() - 0.5) * 30); g.world.add(o); o.updateMatrixWorld(true); g.plates.add({ obj: o, zone: s.zone, tagId: s.tagId, look: s.look, hp01: s.hp01 }); }
    const many = await measure();
    let q0 = performance.now(); for (let i = 0; i < 1000; i++) g.plates.nearest(p.pos, 1.6); const nearestUs = (performance.now() - q0);
    return { plates: g.plates.count, robots: g.enemies.filter((e) => e.alive).length, base, many, nearestQueryUs: +nearestUs.toFixed(1) };
  })()`);
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify({ renderer: b.renderer, gpu: b.gpu, commit, ...perf }, null, 2));
  log('perf', JSON.stringify(perf));

  // ---------------- 6 Movement_Balance_Comparison (chart of the measured JSON)
  const runs = [['Phase 6', 'movement-phase6-backup.json'], ['Phase 6.1', 'movement-phase6.1-backup.json'], ['Phase 6.2', 'movement-phase6.2.json']]
    .map(([n, f]) => [n, fs.existsSync(path.join(OUT, f)) ? JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8')) : null]).filter((x) => x[1]);
  await chart(runs, commit);

  writeReadme({ commit, dirty, renderer: b.renderer, gpu: b.gpu, drop, corpse, rec, perf, runs });
  zip();
} catch (e) {
  failed = true;
  console.error('[review:62] FAILED:', e.stack || e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);

// ------------------------------------------------------------------ chart (static small multiples, validated palette)
async function chart(runs, commit) {
  const COLORS = ['#338ced', '#e76624', '#00a888']; // dataviz default categorical slots 1-3, dark mode (validated: all checks pass on #191919)
  const LEGS = [['legs_biped', '2족'], ['legs_wheeled', '바퀴'], ['legs_tracked', '무한궤도'], ['legs_thruster', '부유']];
  const panels = [
    { t: '최고 속도 (m/s) — 가벼운 몸 (시작 장비)', rows: LEGS.map(([id, n]) => [n, runs.map(([, d]) => d.legs[id].light.top)]) },
    { t: '최고 속도 (m/s) — 무거운 장비 (해머+기관포, 6.1 이후는 장갑 100%)', rows: LEGS.map(([id, n]) => [n, runs.map(([, d]) => d.legs[id].heavy.top)]) },
    { t: '2초 동안 이동 거리 (m) — 정지 상태에서 출발 (가속 포함)', rows: LEGS.map(([id, n]) => [n, runs.map(([, d]) => d.legs[id].light.dist2s)]) },
    { t: '바퀴 선회(반경 7 m, WASD 8방향) 평균 속도 (m/s)', rows: [['가벼움', runs.map(([, d]) => d.circle.light.avgSpeed)], ['무거움', runs.map(([, d]) => d.circle.heavy.avgSpeed)]] },
    { t: 'Shift 2초 최고 속도 (m/s) — 6: 특수 이동은 누르는 순간 발동이라 유지 입력으론 미발동, 6.1/6.2: 오버드라이브', rows: LEGS.map(([id, n]) => [n, runs.map(([, d]) => d.legs[id].light.shift2s.vmax)]) },
    { t: '실제 3초 동안 2족 이동 거리 (m) — FPS별 (게임 시간 일관성)', rows: ['8', '30', '60', '120'].map((f) => [`${f} fps`, runs.map(([, d]) => d.fps[f])]) },
  ];
  const max = (p) => Math.max(...p.rows.flatMap((r) => r[1]), 1) * 1.08;
  const bar = (v, m, c) => `<div style="display:flex;align-items:center;gap:6px;height:16px;margin:2px 0"><div style="height:12px;width:${Math.max(1, (v / m) * 100)}%;max-width:78%;background:${c};border-radius:0 4px 4px 0"></div><span style="font-size:12px;color:#efefef">${v ?? '-'}</span></div>`;
  const html = `<div style="padding:14px 20px 4px;font-size:26px;font-weight:700">이동 속도 비교 — Phase 6 / 6.1 / 6.2 (실측)</div>
  <div style="padding:0 20px 8px;font-size:13px;color:#9c9c9c">같은 테스트 맵 열린 지점, 고정 1/60초 스텝, 같은 입력 · npm run measure:move · 측정 커밋: ${runs.map(([n, d]) => `${n} ${d.commit}`).join(' · ')} · 렌더러: ${runs[runs.length - 1][1].renderer} · 자동 측정은 조작감·재미를 판정하지 않음</div>
  <div style="display:flex;gap:16px;padding:0 20px 6px;font-size:14px">${runs.map(([n], i) => `<span><span style="display:inline-block;width:12px;height:12px;background:${COLORS[i]};border-radius:2px;margin-right:6px"></span>${n}</span>`).join('')}</div>
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;padding:6px 20px 16px">
  ${panels.map((p) => { const m = max(p); return `<div style="background:#222;border-radius:6px;padding:10px 12px"><div style="font-size:14px;font-weight:700;margin-bottom:6px">${p.t}</div>
    ${p.rows.map(([n, vals]) => `<div style="display:grid;grid-template-columns:64px 1fr;align-items:center;margin:4px 0;border-top:1px solid #2e2e2e;padding-top:3px"><div style="font-size:13px;color:#9c9c9c">${n}</div><div>${vals.map((v, i) => bar(v, m, COLORS[i])).join('')}</div></div>`).join('')}</div>`; }).join('')}
  </div>`;
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  await ev(`document.open(); document.write(${JSON.stringify(`<html><body style="margin:0;background:#191919;color:#efefef;font-family:'Malgun Gothic',sans-serif">${html}</body></html>`)}); document.close(); new Promise(r => setTimeout(r, 300))`);
  const h = await contentH();
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: Math.max(h, 200), deviceScaleFactor: 1, mobile: false });
  await sleep(150);
  save('Movement_Balance_Comparison', await shot(h));
  void commit;
}

function writeReadme(m) {
  const mv = (n) => m.runs.find((r) => r[0] === n)?.[1];
  const r6 = mv('Phase 6'), r61 = mv('Phase 6.1'), r62 = mv('Phase 6.2');
  const sp = (d, id) => d ? `${d.legs[id].light.top} / ${d.legs[id].heavy.top}` : '-';
  const lines = [
    '# POWER DIVIDE — Phase 6.2 검수 자료',
    '',
    `- 캡처 기준 커밋: \`${m.commit}\`${m.dirty ? ' (src에 커밋되지 않은 변경 포함 — 최종 커밋과 다를 수 있음)' : ''}`,
    `- WebGL 렌더러: ${m.renderer} (${m.gpu ? '하드웨어 GPU' : '소프트웨어 대체 실행'}) · 헤드리스 Chrome · 생성: \`npm run review:62\``,
    '- 모든 이미지는 실제 게임 코드를 그대로 실행한 화면입니다(연출용 보정 없음). 배치는 테스트 맵에서 AI를 멈추고 스크립트로 피해를 주어 만들었습니다.',
    '',
    '## 이미지',
    `- **Armor_Drop_Persistence.png** — 전투로 떨어진 장갑판이 60초(게임 시간) 후에도 남아 있음 (${m.drop.n0} → ${m.drop.n60}개).`,
    '- **Armor_Pickup_Sequence.png** — 장갑판 근처 안내 → [E] 한 번에 한 장이 날아와 장착 → 원래 색·형태와 손상된 내구도.',
    `- **Partial_Armor_Corpse.png** — 한쪽에서만 공격해 노출된 골격으로 처치, 잔해에 장갑판 ${m.corpse.wreckPlates}장이 남음.`,
    `- **Recovered_Armor_Appearance.png** — 상층 수호자의 흰 장갑판 ${m.rec.donorPlates}장을 주워 붙인 전후 비교.`,
    '- **Wheel_Circling_Frames.png** — 바퀴로 적 주위를 선회하며 기관총 사격(GIF 대신 0.67초 간격 프레임 6장).',
    '- **Movement_Balance_Comparison.png** — Phase 6 / 6.1 / 6.2 실측 비교(아래 표와 같은 값).',
    '',
    '## 이동 실측 (최고 속도 m/s, 가벼움 / 무거움)',
    '',
    '| 하체 | Phase 6 | Phase 6.1 | Phase 6.2 |',
    '| --- | --- | --- | --- |',
    ...[['legs_biped', '2족'], ['legs_wheeled', '바퀴'], ['legs_tracked', '무한궤도'], ['legs_thruster', '부유']].map(([id, n]) => `| ${n} | ${sp(r6, id)} | ${sp(r61, id)} | ${sp(r62, id)} |`),
    `| 바퀴 선회 평균(가벼움) | ${r6?.circle.light.avgSpeed ?? '-'} | ${r61?.circle.light.avgSpeed ?? '-'} | ${r62?.circle.light.avgSpeed ?? '-'} |`,
    '',
    'Phase 6은 무게 개념이 없어 가벼움/무거움이 같습니다. Phase 6.1의 극단적 감속은 무게 비율 계산 버그(질량 자체를 비율로 사용) 때문입니다.',
    '',
    '## 성능 (이 PC의 헤드리스 GPU 실행, 참고용)',
    '',
    `- 캠페인 시작 지역, 로봇 ${m.perf.robots}기: 기본 ${m.perf.base.fps} fps · 스텝 ${m.perf.base.stepMs} ms · 렌더 CPU ${m.perf.base.renderCpuMs} ms · 드로우콜 ${m.perf.base.calls}`,
    `- 바닥 장갑판 ${m.perf.plates}장: ${m.perf.many.fps} fps · 스텝 ${m.perf.many.stepMs} ms · 렌더 CPU ${m.perf.many.renderCpuMs} ms · 드로우콜 ${m.perf.many.calls}`,
    `- 근처 장갑판 검색 1000회: ${m.perf.nearestQueryUs} ms (공간 격자)`,
    '- 헤드리스 브라우저의 fps는 화면 주사율·창 상태에 따라 실제 플레이와 다릅니다. 실제 체감 성능과 CPU 사용률은 사용자 PC에서 직접 확인이 필요합니다.',
    '',
  ];
  fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), lines.join('\n'));
  log('wrote README_REVIEW.md');
}

function zip() {
  if (fs.existsSync(ZIP)) fs.rmSync(ZIP);
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path '${OUT}\\*' -DestinationPath '${ZIP}'`], { stdio: 'ignore' });
  log(`wrote ${path.relative(ROOT, ZIP)} (${Math.round(fs.statSync(ZIP).size / 1024)} KB)`);
}
