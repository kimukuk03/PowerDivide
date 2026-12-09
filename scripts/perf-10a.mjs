#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 10A performance measurement. `node scripts/perf-10a.mjs`
 * Same spots as review:9 (slum dense, market, industrial, mid-boss arena, upper plaza, sanctum), game default camera.
 * Per spot, over a fixed real-time window (real requestAnimationFrame, the game's own frame()):
 *   avg fps, frame interval p50 / p95 / max (ms), frame CPU time (g.frame) p50 / p95 / max, per-frame JS breakdown
 *   (fixed steps / NPC update / rig update / render CPU), draw calls (total, robots, shadow pass), triangles,
 *   visible robots / their meshes, max frame time on the FIRST visit (shader compile / upload hitches).
 * Plus a cold "first sanctum entry" hitch on a fresh page: start in the slum, jump straight into the sanctum,
 * max frame time while it is first seen. And page start time (load -> game ready -> first frames).
 * One browser, GPU first (scripts/lib/harness.mjs, global browser lock), own Vite server; cleaned up at exit.
 * Output: review-out/perf-10a/<label>.json + a short table. Env: PERF_LABEL (default: commit), PERF_SECS (window, 4).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'perf-10a');
const W = 1600, H = 900;
const SECS = +(process.env.PERF_SECS ?? 4);
const log = (...a) => console.log('[perf:10a]', ...a);
const git = (a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();
const SPOTS = [['slum dense', -21.5, 179], ['slum market', 26, 177], ['industrial', 0, 60], ['mid arena', 0, 20], ['upper plaza', 0, -40], ['sanctum', 0, -135]];

const SETUP = String.raw`(() => {
  const g = window.__game;
  const raf = window.__realRaf = window.__realRaf || window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = () => 0; // the script drives frame() itself (same code path as the game loop)
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const goto = (x, z, secs = 3) => { g.debugTeleport(x, z); S(Math.round(secs * 60)); g.player.pos.set(x, 0, z); g.player.loco.vel.set(0, 0, 0); g.camera.snapTo(g.player.pos); };
  const campaign = () => { g.debug.noCine = true; g.beginRun('campaign'); g.debug.aiPaused = false; g.debug.infiniteBattery = true; g.debug.invincible = true; };
  window.__errs = []; window.addEventListener('error', (e) => window.__errs.push(String(e.message)));
  const oe = console.error; console.error = (...a) => { window.__errs.push(a.map(String).join(' ')); oe(...a); };
  // ---- per-frame JS breakdown (wrapped instance / prototype methods; ~0.1 ms overhead per frame)
  const T = { step: 0, npc: 0, rig: 0, render: 0, cull: 0 };
  const wrap = (obj, name, key) => { const f = obj[name]; obj[name] = function (...a) { const t0 = performance.now(); try { return f.apply(this, a); } finally { T[key] += performance.now() - t0; } }; };
  wrap(g, 'step', 'step');
  wrap(g.renderer, 'render', 'render');
  if (g.cullRobots) wrap(g, 'cullRobots', 'cull');
  const EnemyProto = g.enemies[0] && Object.getPrototypeOf(g.enemies[0]);
  if (EnemyProto) wrap(EnemyProto, 'update', 'npc');
  wrap(Object.getPrototypeOf(g.player.rig), 'update', 'rig');
  const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const r2 = (v) => +v.toFixed(2);
  /** Runs real rAF frames for 'ms'; returns interval / cpu stats + the JS breakdown per frame. */
  const run = (ms) => new Promise((res) => {
    for (const k in T) T[k] = 0;
    const iv = [], cpu = []; let last = 0; const t0 = performance.now();
    const tick = (now) => {
      const c0 = performance.now(); g.frame(now); cpu.push(performance.now() - c0);
      if (last) iv.push(now - last); last = now;
      if (performance.now() - t0 < ms) raf(tick); else {
        const n = cpu.length, sec = (performance.now() - t0) / 1000;
        const per = {}; for (const k in T) per[k] = r2(T[k] / n);
        res({ frames: n, fps: +(n / sec).toFixed(1), int50: r2(pct(iv, 0.5)), int95: r2(pct(iv, 0.95)), intMax: r2(Math.max(0, ...iv)),
          cpu50: r2(pct(cpu, 0.5)), cpu95: r2(pct(cpu, 0.95)), cpuMax: r2(Math.max(0, ...cpu)), per });
      }
    };
    raf(tick);
  });
  /** Draw-call split (total / main pass / without robots) + visible robot counts, one render each. */
  const counts = () => {
    const R = g.renderer, cam = g.camera.camera, info = R.info;
    g.frame(performance.now()); // cull state for this camera
    const draw = () => { info.reset(); R.render(g.scene, cam); return { calls: info.render.calls, tris: info.render.triangles }; };
    info.autoReset = false;
    const all = draw();
    R.shadowMap.autoUpdate = false; const main = draw(); R.shadowMap.autoUpdate = true;
    const roots = [g.player.rig.root, ...g.enemies.filter((e) => e.alive).map((e) => e.rig.root), ...g.wrecks.list.map((w) => w.rig.root)];
    const vis = roots.map((r) => r.visible); roots.forEach((r) => (r.visible = false));
    const env = draw();
    roots.forEach((r, i) => (r.visible = vis[i]));
    info.autoReset = true;
    // robots drawn in the main view: root visible and its bounding sphere in the frustum
    cam.updateMatrixWorld();
    const fr = new g.cullFrustum.constructor();
    fr.setFromProjectionMatrix(cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse));
    let robots = 0, meshes = 0, castMeshes = 0;
    for (const e of [g.player, ...g.enemies]) {
      if (!e.alive || !e.rig.root.visible) continue;
      g.cullSphere.center.set(e.pos.x, 1.5, e.pos.z); g.cullSphere.radius = Math.max(2, e.height ?? 2);
      if (!fr.intersectsSphere(g.cullSphere)) continue;
      robots++;
      e.rig.root.traverseVisible((o) => { if (o.isMesh) { meshes++; if (o.castShadow) castMeshes++; } });
    }
    return { calls: all.calls, tris: all.tris, mainCalls: main.calls, shadowCalls: all.calls - main.calls, robotCalls: all.calls - env.calls, envCalls: env.calls,
      visRobots: robots, visRobotMeshes: meshes, visRobotCasters: castMeshes, alive: g.enemies.filter((e) => e.alive).length,
      simulated: g.enemies.filter((e) => e.alive && g.progression.shouldSimulate(e)).length };
  };
  window.__pd = { g, S, goto, campaign, run, counts };
})()`;

let cdp, url;
let failed = false;
const ev = (js, t = 240000) => cdp.evaluate(js, t);
try {
  fs.mkdirSync(OUT, { recursive: true });
  ({ url } = await devServer({ log }));
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  const commit = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--', 'src']).length > 0;
  const label = process.env.PERF_LABEL || `${commit}${dirty ? '-dirty' : ''}`;
  log(`label ${label}, window ${SECS} s`);

  // ---------------------------------------------------------------- cold start + first sanctum entry (fresh page)
  const tNav = Date.now();
  await open(cdp, url, '!!window.__game', 60000);
  const readyMs = Date.now() - tNav;
  await ev(SETUP);
  const cold = await ev(String.raw`(async () => { const { g, S, campaign, run } = window.__pd;
    campaign(); const slum = await run(1500);
    // straight into the sanctum (gate open, as the boss checkpoint does), first frames there
    g.bosses.debugGoto('sovereign'); S(2); g.camera.snapTo(g.player.pos);
    const warmAtEntry = g.warmer ? { ...g.warmer.stats } : null;
    const first = await run(2000);
    const warm = warmAtEntry;
    return { warm, slumStart: { cpuMax: slum.cpuMax, intMax: slum.intMax }, sanctumFirst: { cpuMax: first.cpuMax, intMax: first.intMax, cpu95: first.cpu95 } }; })()`);
  log('cold', JSON.stringify({ readyMs, ...cold }));

  // ---------------------------------------------------------------- spots (fresh page, in order)
  await open(cdp, url, '!!window.__game', 60000);
  await ev(SETUP);
  await ev('window.__pd.campaign()');
  const spots = [];
  for (const [name, x, z] of SPOTS) {
    const m = await ev(String.raw`(async () => { const { g, goto, run, counts } = window.__pd; goto(${x}, ${z}, 3);
      const first = await run(1000);
      const w = await run(${SECS * 1000});
      return { firstVisitCpuMax: first.cpuMax, firstVisitIntMax: first.intMax, ...w, ...counts() }; })()`);
    spots.push({ spot: name, ...m });
    log(name, JSON.stringify(m));
  }
  const errors = await ev('window.__errs.slice(0, 5)');
  const result = { label, commit, dirty, renderer: b.renderer, gpu: b.gpu, size: [W, H], windowSec: SECS, readyMs, cold, spots, errors, at: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify(result, null, 2));
  log(`wrote review-out/perf-10a/${label}.json`);
  console.log(`\nWebGL: ${b.renderer} (${b.gpu ? 'hardware GPU' : 'SOFTWARE — not GPU numbers'})`);
  console.log('spot          fps   int p50/p95/max   cpu p50/p95/max   step  npc  rig  rend | calls (robot/shadow/env)  tris   visR meshes firstMax');
  for (const s of spots) {
    console.log(`${s.spot.padEnd(12)} ${String(s.fps).padStart(5)}  ${[s.int50, s.int95, s.intMax].map((v) => v.toFixed(1)).join('/').padEnd(16)}  ${[s.cpu50, s.cpu95, s.cpuMax].map((v) => v.toFixed(1)).join('/').padEnd(16)} ${s.per.step.toFixed(1).padStart(5)} ${s.per.npc.toFixed(1).padStart(4)} ${s.per.rig.toFixed(1).padStart(4)} ${s.per.render.toFixed(1).padStart(5)} | ${String(s.calls).padStart(5)} (${s.robotCalls}/${s.shadowCalls}/${s.envCalls})`.padEnd(120) + ` ${String(s.tris).padStart(7)} ${String(s.visRobots).padStart(4)} ${String(s.visRobotMeshes).padStart(6)} ${s.firstVisitCpuMax.toFixed(0).padStart(6)}`);
  }
  console.log(`start: page ready ${readyMs} ms · first sanctum entry: max frame CPU ${cold.sanctumFirst.cpuMax.toFixed(0)} ms (interval max ${cold.sanctumFirst.intMax.toFixed(0)} ms) · slum start max ${cold.slumStart.cpuMax.toFixed(0)} ms · pre-warm ${cold.warm ? `sync ${cold.warm.syncMs.toFixed(0)} ms, ${cold.warm.kinds} kinds, ${cold.warm.prepared}/${cold.warm.queued} queued materials prepared at sanctum entry (${cold.warm.idleMs.toFixed(0)} ms idle)` : '-'}`);
  if (errors.length) { console.log('runtime errors:', errors); failed = true; }
} catch (e) {
  failed = true;
  console.error('[perf:10a] FAILED:', e.stack || e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
