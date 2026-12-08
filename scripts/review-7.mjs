#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 7 review material. `npm run review:7`
 * Real game captures of the NEW Phase 7 items only (spec §13):
 *   Slum_Overview, Slum_Daily_Life, Slum_Gang_Encounter, Armor_Salvage_Visibility, Armor_Salvage_Sequence,
 *   Industrial_Overview, UpperCity_Overview, Refinery_Sanctuary, Region_Atmosphere_Comparison,
 *   Updated_Robot_Models (art-preview capture presets = the real game rigs)
 * + perf.json (draw calls / fps per region spot) + README_REVIEW.md -> review-out/PowerDivide_Phase7_Review.zip
 * One browser, GPU first (scripts/lib/harness.mjs), own Vite server; everything it started is stopped at the end.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase7');
const ZIP = path.join(ROOT, 'review-out', 'PowerDivide_Phase7_Review.zip');
const W = 1600, H = 900;
const log = (...a) => console.log('[review:7]', ...a);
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
  const campaign = () => { (g.debug.noCine = true, g.beginRun('campaign')); g.debug.aiPaused = false; g.debug.infiniteBattery = true; g.debug.invincible = true; S(30); };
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

let failed = false;
const meta = {};
try {
  fs.mkdirSync(OUT, { recursive: true });
  ({ url } = await devServer({ log }));
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  commit = git(['rev-parse', '--short', 'HEAD']);
  dirty = git(['status', '--porcelain', '--', 'src']).length > 0;
  await fresh();

  // ================================================================ 1 Slum_Overview
  await ev('window.__pd.campaign()');
  const so = [];
  so.push(await spot(-21.5, 179, 46, '거주 구역 — 판잣집 격자, 공중 통로, 공용 마당(충전기·모닥불 통)', 5));
  so.push(await spot(26, 177, 46, '고철 시장 / 작업장 — 노점, 절단기, 기계 팔, 작업대', 4));
  so.push(await spot(-18, 131, 46, '위험 골목 — 4 m 골목과 불량배 마당', 4));
  so.push(await spot(-32, 222, 46, '외곽 고철장(기존 재사용) — 고철 더미, 약탈자 무리', 4));
  so.push(await spot(30, 232, 46, '숙청 흔적 — 무너진 판잣집, 흰 수거 트럭, 잔해(향후 오프닝용)', 4));
  so.push(await spot(2, 99, 46, '산업 구역 검문소 — 벽·감시탑·경비', 4));
  await compose('Slum_Overview', '빈민가 전경 — 실제 게임 화면 (검수용 원거리 카메라)', `${stamp()} · 캠페인 맵 · AI 작동 중 · 카메라 거리만 게임 확대 범위보다 멀게 설정`, so, 3);
  meta.slum = so.map((s) => s.info);
  await fresh();

  // ================================================================ 2 Slum_Daily_Life (centred on real NPCs doing their activity)
  await ev('window.__pd.campaign(); window.__pd.S(25 * 60)'); // let routines settle in
  const dl = [];
  const pickShot = async (filter, cap, d = 11) => {
    const f = await ev(`(() => { const { g, goto, near } = window.__pd;
      const e = g.enemies.find((e) => e.alive && e.pos.z > 86 && (${filter})(e));
      if (!e) return null; const x = e.pos.x + 2.2, z = e.pos.z + 2.2; goto(x, z, ${d}, 0.5); return { role: e.role, act: e.activity, x: Math.round(e.pos.x), z: Math.round(e.pos.z), near: near(x, z, 8) }; })()`);
    if (f) dl.push({ b64: await frameShot(), cap: `${cap} (${f.role}, ${f.x}, ${f.z})` });
    return f;
  };
  meta.daily = [];
  meta.daily.push(await pickShot("(e) => e.activity === 'chat' && e.statusInfo().state === 'routine' && e.role === 'resident'", '잡담 — 마주 보고 손짓, 비전투 자세'));
  meta.daily.push(await pickShot("(e) => (e.activity === 'weld' || e.activity === 'fitPlate') && e.statusInfo().state === 'routine'", '작업 — 용접 불꽃 / 판 맞추기'));
  meta.daily.push(await pickShot("(e) => (e.activity === 'carry' || e.activity === 'work' || e.activity === 'gather') && e.statusInfo().state === 'routine' && e.rules.civilian", '운반·작업·고철 줍기'));
  // a panic moment: an explosion noise next to a group of residents
  const pn = await ev(`(() => { const { g, goto, V, S } = window.__pd;
    const e = g.enemies.find((e) => e.alive && e.pos.z > 86 && e.role === 'resident' && g.enemies.filter((o) => o.alive && o.rules.civilian && o.pos.distanceTo(e.pos) < 6).length >= 3) ?? g.enemies.find((e) => e.alive && e.role === 'resident');
    goto(e.pos.x + 3, e.pos.z + 3, 15, 0.5); const at = new V(e.pos.x - 3, 0, e.pos.z - 1);
    g.emitNoise(at, 'explosion', null); g.effects.glowBurst(at.clone().setY(0.5), 0xffa040, 1.2, 0.8, 0.6); S(55);
    return window.__pd.near(e.pos.x, e.pos.z, 14); })()`);
  dl.push({ b64: await frameShot(), cap: '근처 폭발음 → 주민들이 반대쪽으로 달아남(반격 없음)' });
  await ev(`window.__pd.S(170)`);
  const pn2 = await ev(`(() => { const { g } = window.__pd; return window.__pd.near(g.player.pos.x, g.player.pos.z, 16); })()`);
  dl.push({ b64: await frameShot(), cap: '3초 뒤 — 웅크려 숨은 자세(머리 감싸기, 무릎 굽힘)' });
  meta.panic = { pn, pn2 };
  await compose('Slum_Daily_Life', '빈민가 일상 — 주민·정비공은 적이 아님', `${stamp()} · 실제 게임 · 머리 위 UI·대사 없이 자세·장비로 구분 · 활동 중인 NPC를 찾아 카메라를 맞춤`, dl, 3);
  await fresh();

  // ================================================================ 3 Slum_Gang_Encounter
  await ev('window.__pd.campaign()');
  const gang = [];
  const g0 = await ev(`(() => { const { goto, g, S, aimAt } = window.__pd; goto(-11.6, 128, 15, 0.05); aimAt(-12, 124);
    let warnAt = null;
    for (let i = 0; i < 4 * 60 && warnAt === null; i++) { S(1); g.player.pos.set(-11.6, 0, 128); if (g.enemies.some((e) => e.alive && e.role === 'thug' && e.statusInfo().state === 'warn')) warnAt = +(i / 60).toFixed(2); }
    S(10); return { warnAt, near: window.__pd.near(-11.6, 128, 14) }; })()`);
  gang.push({ b64: await frameShot(), cap: `① 불량배 마당에 들어서자 경고 — 위협 자세 + 붉은 바닥 고리 + 경고음 (${g0.warnAt ?? '-'}초)` });
  await ev(`(() => { const { g, S } = window.__pd; for (let i = 0; i < 100; i++) { S(1); g.player.pos.set(-11.6, 0, 128); } return 1; })()`);
  const g1 = await ev(`window.__pd.near(-11.6, 128, 14)`);
  gang.push({ b64: await frameShot(), cap: '② 그대로 머무르면 경고 1.4초 뒤 공격(무리로)' });
  const g2 = await ev(`(() => { const { g, S } = window.__pd; g.debugTeleport(-11.6, 145); for (let i = 0; i < 150; i++) S(1); return window.__pd.near(-11.6, 124, 20); })()`);
  meta.gang = { g0, g1, g2 };
  await compose('Slum_Gang_Encounter', '불량배 조우 — 경고 후 공격 (실제 게임)', `${stamp()} · 위험 골목 불량배 마당 B · 경고 중 공격 거리 +4 m 밖으로 물러나면 경고 해제(smoke:p7 6번 항목에서 확인)`, gang, 2);
  await fresh();

  // ================================================================ 4 Armor_Salvage_Visibility + 5 Armor_Salvage_Sequence
  const vis = [];
  const st = await ev(`(() => { const { g, S, V, openSpot, camDist } = window.__pd;
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true; g.debug.invincible = true;
    const O = openSpot(14); window.__pd.O = O; g.debugTeleport(O[0] - 3, O[1]); S(5);
    const e = g.spawnDebugEnemy('warden', O[0] + 2, O[1]); e.rig.armor.setCoverage(1);
    const e2 = g.spawnDebugEnemy('raider', O[0] + 1, O[1] + 4); e2.rig.armor.setCoverage(1);
    for (let k = 0; k < 6; k++) { const a = k * 1.05; const dv = new V(Math.cos(a), 0, Math.sin(a)); for (let i = 0; i < 6; i++) { e.takeDamage(5, dv, 0, g.player, { kind: 'bullet' }); e2.takeDamage(4, dv, 0, g.player, { kind: 'bullet' }); S(2); } }
    e.alive = false; e.rig.root.visible = false; e2.alive = false; e2.rig.root.visible = false;
    S(300); g.player.rig.armor.setCoverage(0.15); S(2);
    const c = g.plates.list().reduce((a, q) => (a.x += q.pos.x / g.plates.count, a.z += q.pos.z / g.plates.count, a), { x: 0, z: 0 });
    window.__pd.C = c; g.debugTeleport(c.x - 2.2, c.z); S(3); camDist(13); g.camera.snapTo(g.player.pos); camDist(13); S(20);
    return { plates: g.plates.count }; })()`);
  await ev(`(() => { const { g, aimAt, S, label } = window.__pd; const n = g.plates.nearest(g.player.pos, 3); if (n) aimAt(n.pos.x, n.pos.z); S(14);
    const nb = g.plates.nearby; label('민트 = 빈자리에 맞음 · 호박색 = 교체하면 더 좋음 · 회색 = 맞는 자리 없음  (주변 ' + nb.n + ' · 장착 가능 ' + nb.fit + ')'); return 1; })()`);
  vis.push({ b64: await frameShot(), cap: `거의 맨몸(장갑 15%) — 대부분 민트: 바닥 빛 + HUD "주변 장갑판 N · 장착 가능 M" + 안내 "[E 길게] 주변 장갑판 연속 회수"` });
  const v2 = await ev(`(() => { const { g, S, label } = window.__pd; g.player.rig.armor.setCoverage(1); S(14); const nb = g.plates.nearby; label('장갑 100% — 빈자리 없음: 회색(교체 가치 없음) / 호박색(교체하면 더 좋음)  (주변 ' + nb.n + ' · 교체 가치 ' + nb.upgrade + ')'); return { ...nb }; })()`);
  vis.push({ b64: await frameShot(), cap: `장갑 100% — 같은 판들이 회색·호박색으로 바뀜 (교체 가치 ${v2.upgrade}장)` });

  const seq = [];
  await ev(`(() => { const { g, S, label, aimAt } = window.__pd; g.player.rig.armor.setCoverage(0.15); S(3); label(''); const c = window.__pd.C;
    const n = g.plates.nearest(g.player.pos, 4); if (n) aimAt(n.pos.x, n.pos.z); S(2);
    window.__pd.p0 = window.__pd.present(g.player.rig); window.__pd.gr0 = g.plates.count; window.__pd.key('KeyE', true); S(22); return 1; })()`);
  seq.push({ b64: await frameShot(), cap: '① E 길게(0.3초) — 첫 판이 날아옴' });
  await ev(`window.__pd.S(30)`);
  seq.push({ b64: await frameShot(), cap: '② 계속 누름 — 0.22초마다 다음 판(빈자리에 맞는 것만)' });
  await ev(`window.__pd.S(45)`);
  seq.push({ b64: await frameShot(), cap: '③ 연속 회수 중 — 하단 "장갑판 연속 회수 중…(E를 놓으면 중단)"' });
  const sq = await ev(`(() => { const { g, S, key, present } = window.__pd; S(120); key('KeyE', false); S(60); return { added: present(g.player.rig) - window.__pd.p0, ground: [window.__pd.gr0, g.plates.count] }; })()`);
  seq.push({ b64: await frameShot(), cap: `④ 완료 — ${sq.added}장 장착, 교체 없음 · 남은 판은 맞는 빈자리가 없는 것` });
  meta.salvage = { st, v2, sq };
  await compose('Armor_Salvage_Visibility', '바닥 장갑판 가시성 — 색이 "내 몸 기준 의미"를 표시', `${stamp()} · 테스트 맵 · 판 자체의 원래 색·손상 표현은 그대로, 바닥 빛만 추가(인스턴싱 1 드로우콜)`, vis, 2);
  await compose('Armor_Salvage_Sequence', '연쇄 회수 — E 길게 누르기 (실제 게임)', `${stamp()} · E 짧게 = 판 하나(기존 그대로) · E 길게 = 4 m 안 빈자리용 판을 하나씩 · 놓으면 즉시 중단 · 잔해 대상일 때는 수리`, seq, 2);
  await fresh();

  // ================================================================ 6-8 region overviews
  await ev('window.__pd.campaign()');
  const ind = [
    await spot(0, 74, 46, '산업 입구 — 프레스, 진입 컨베이어, 노동자'),
    await spot(37, 56, 46, '바퀴 도로 — 크레인, 도로변 컨베이어'),
    await spot(0, 22, 46, '중간 보스 게이트 공간(비워 둠, 바닥 표식) — 보스 로직 없음'),
  ];
  await compose('Industrial_Overview', '산업 구역 — 주황 조명, 움직이는 컨베이어·크레인·프레스', `${stamp()} · 실제 게임 · 검수용 원거리 카메라`, ind, 3);
  await fresh(); await ev('window.__pd.campaign()');

  const up = [
    await spot(0, -16, 46, '대로 — 아치, 열주, 테라스'),
    await spot(0, -40, 46, '광장 — 기념비, 분수, 시민과 병사'),
    await spot(0, -72, 46, '탑과 아치 관문 — 흰 경계벽'),
  ];
  await compose('UpperCity_Overview', '상층 도시 — 흰색·은색 건축, 밝은 하늘', `${stamp()} · 실제 게임 · 검수용 원거리 카메라`, up, 3);
  await fresh(); await ev('window.__pd.campaign()');

  const sa = [
    await spot(0, -100, 46, '성역 접근로 — 열주, 아치, 친위대 자리(받침대)'),
    await spot(0, -140, 46, '거대 용광로 + 발코니 — 주황 불빛(향후 보스 컷신 자리)'),
    await spot(-30, -146, 46, '해체·코어 회수 라인, 잔해 컨베이어'),
    await spot(28, -125, 46, '정련 도가니, 흰 장갑판 라인'),
  ];
  await compose('Refinery_Sanctuary', '중앙 정련 성역 (기반만) — 흰색·은색·금색, 대성당 같은 구조', `${stamp()} · 실제 게임 · 보스 로직 없음 · 검수용 원거리 카메라`, sa, 2);
  await fresh(); await ev('window.__pd.campaign()');

  meta.regions = { ind: ind.map((s) => s.info), up: up.map((s) => s.info), sa: sa.map((s) => s.info) };

  // ================================================================ 9 Region_Atmosphere_Comparison (same camera)
  const atm = [];
  for (const [x, z, cap] of [[-21.5, 179, '빈민가 — 어두운 흐린 하늘'], [0, 60, '산업 — 주황'], [0, -40, '상층 — 밝은 파란 하늘'], [0, -135, '성역 — 차가운 흰빛 + 용광로']]) {
    atm.push(await spot(x, z, 30, cap, 6));
  }
  await ev(`(() => { const { g, goto } = window.__pd; g.atmosphere.override = 'ending'; goto(-21.5, 179, 30, 6); return 1; })()`);
  atm.push({ b64: await frameShot(), cap: '(향후) 엔딩 프리셋 — 같은 빈민가, 따뜻한 맑은 하늘' });
  await ev(`(() => { window.__pd.g.atmosphere.override = null; return 1; })()`);
  await compose('Region_Atmosphere_Comparison', '지역별 대기 프리셋 비교 — 같은 카메라 거리', `${stamp()} · src/config/atmosphere.ts 데이터 · 지역 경계에서 ±12 m 혼합`, atm, 3);
  await fresh(); await ev('window.__pd.campaign()');


  // ---------------- perf per region (real rAF frames + calls)
  const perf = [];
  for (const [n, x, z] of [['빈민가 거주 구역(밀집)', -21.5, 179], ['빈민가 시장', 26, 177], ['산업', 0, 60], ['상층 광장', 0, -40], ['성역 용광로', 0, -140]]) {
    const m = await ev(`(async () => { const { g, goto, S, camDist } = window.__pd; goto(${x}, ${z}, null, 3);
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

  // ================================================================ 10 Updated_Robot_Models (art-preview capture presets)
  const art = [];
  for (const [preset, cap] of [['social', '사회 역할별 외형 — 주민·정비공·불량배·자경단·노동자·시민(의상은 장식, 충돌·장갑 없음)'], ['frame-tiers', '계층별 골격·장갑 — 하층(고철 판, 피스톤) / 중층(산업 슬래브) / 상층(조형 외피·금 장식)'], ['heads7', '새 머리 4종 — 후드 / 용접공 / 불량배 / 볏'], ['stances', '자세 — 잡담·위협·웅크림·작업·용접·운반·판 맞추기(소품)']]) {
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
      await open(cdp, `${url}art-preview.html?preset=${preset}&capture=1&stamp=${encodeURIComponent(commit)}`, 'window.__review && window.__review.ready', 120000);
      await sleep(600);
      art.push({ b64: await shot(), cap });
    } catch (e) { log(`art preset ${preset} failed: ${e.message}`); art.push({ b64: '', cap: `${cap} — 캡처 실패: ${e.message}` }); }
  }
  await compose('Updated_Robot_Models', '로봇 외형 개선 — 실제 게임 리그(검수 페이지 캡처 프리셋)', `${stamp()} · art-preview.html?preset=social / frame-tiers / heads7 / stances`, art.filter((a) => a.b64), 2);

  writeReadme({ renderer: b.renderer, gpu: b.gpu, ...meta });
  zip();
} catch (e) {
  failed = true;
  console.error('[review:7] FAILED:', e.stack || e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);

function writeReadme(m) {
  const P = m.perf ?? [];
  const lines = [
    '# POWER DIVIDE — Phase 7 검수 자료',
    '',
    `- 캡처 기준 커밋: \`${commit}\`${dirty ? ' (src에 커밋되지 않은 변경 포함)' : ''}`,
    `- WebGL 렌더러: ${m.renderer} (${m.gpu ? '하드웨어 GPU' : '소프트웨어 대체 실행'}) · 헤드리스 Chrome · 생성: \`npm run review:7\``,
    '- 모든 이미지는 실제 게임 코드를 실행한 화면입니다(연출용 보정 없음). 지역 전경만 카메라 거리를 게임 확대 범위보다 멀게 두었습니다(검수용).',
    '- 이번 Phase의 새 항목만 찍었습니다(이전 Phase 이미지는 다시 만들지 않음).',
    '',
    '## 이미지',
    '- **Slum_Overview.png** — 거주 구역, 시장/작업장, 위험 골목, 외곽 고철장, 숙청 흔적, 검문소.',
    '- **Slum_Daily_Life.png** — 잡담·작업·용접·운반, 폭발음에 달아나 웅크리는 주민.',
    `- **Slum_Gang_Encounter.png** — 불량배 경고(위협 자세·붉은 고리) → 공격. 경고 발생 ${m.gang?.g0?.warnAt ?? '-'}초.`,
    `- **Armor_Salvage_Visibility.png** — 바닥 빛 색(민트/호박/회색), HUD 주변 개수, 길게 누르기 안내. 바닥 판 ${m.salvage?.st?.plates ?? '-'}장.`,
    `- **Armor_Salvage_Sequence.png** — E 길게 연쇄 회수 4단계. ${m.salvage?.sq?.added ?? '-'}장 장착, 교체 없음.`,
    '- **Industrial_Overview.png / UpperCity_Overview.png / Refinery_Sanctuary.png** — 지역 구조.',
    '- **Region_Atmosphere_Comparison.png** — 빈민가·산업·상층·성역 + 향후 엔딩 프리셋.',
    '- **Updated_Robot_Models.png** — 역할 외형, 계층별 골격·장갑, 새 머리, 자세(검수 페이지 = 실제 게임 리그).',
    '',
    '## 성능 (이 PC의 헤드리스 GPU 실행, 기본 45° 카메라, 참고용)',
    '',
    '| 지점 | fps | 스텝 ms | 렌더 CPU ms | 드로우콜 | 삼각형 | 30 m 내 로봇 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...P.map((p) => `| ${p.spot} | ${p.fps} | ${p.stepMs} | ${p.renderCpuMs} | ${p.calls} | ${p.tris} | ${p.robots30m} |`),
    '',
    `- 캠페인 전체 로봇 ${P[0]?.robots ?? '-'}기. 헤드리스 fps는 실제 플레이와 다를 수 있으며, 실제 체감 성능은 사용자 PC에서 확인이 필요합니다.`,
    '',
  ];
  fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), lines.join('\n'));
  log('wrote README_REVIEW.md');
}

function zip() {
  if (fs.existsSync(ZIP)) fs.rmSync(ZIP);
  // only this Phase's review files (not the movement measurement json)
  const list = [...files.map((f) => `'${path.join(OUT, f + '.png')}'`), `'${path.join(OUT, 'README_REVIEW.md')}'`, `'${path.join(OUT, 'perf.json')}'`].join(',');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path ${list} -DestinationPath '${ZIP}'`], { stdio: 'ignore' });
  log(`wrote ${path.relative(ROOT, ZIP)} (${Math.round(fs.statSync(ZIP).size / 1024)} KB)`);
}
