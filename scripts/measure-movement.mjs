#!/usr/bin/env node
/**
 * POWER DIVIDE — movement measurement (Phase 6.2). `npm run measure:move [-- --ref=phase6-backup]`
 *
 * Drives the real game (fixed 1/60 s steps, same calls as the game loop) and measures per chassis:
 *  - straight run from rest: speed after 0.25/0.5/1 s, top speed, time to cover 20 m
 *  - light vs heavy load (heavy = hammer + autocannon, full armour where the version has it)
 *  - wheels: circling a point at r ~7 m with 8-way WASD only (what a real player can press)
 *  - Shift held (Phase 6: special move, 6.1+: overdrive)
 *  - frame-rate independence: game.frame() fed 8/30/60/120 fps timestamps for 3 s of real time
 * `--ref=<git ref>` measures that version from a temporary git worktree (node_modules junction,
 * removed again by cmd rmdir — never rm -rf). Results: review-out/phase6.2/movement-<label>.json
 * Browser: GPU first (scripts/lib/harness.mjs). Sequential, one browser.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, onCleanup } from './lib/harness.mjs';

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const ref = arg('ref');
const label = arg('label') ?? (ref ? ref.replace(/[^\w.-]/g, '_') : 'current');
const log = (...a) => console.log('[measure]', ...a);
const OUT = path.join(ROOT, 'review-out', 'phase6.2');

function worktreeFor(refName) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-measure-'));
  fs.rmdirSync(dir);
  execFileSync('git', ['worktree', 'add', '--detach', dir, refName], { cwd: ROOT, stdio: 'ignore' });
  const nm = path.join(dir, 'node_modules');
  execFileSync('cmd', ['/c', 'mklink', '/J', nm, path.join(ROOT, 'node_modules')], { stdio: 'ignore' });
  onCleanup(() => {
    try { execFileSync('cmd', ['/c', 'rmdir', nm], { stdio: 'ignore' }); } catch { /* gone */ }
    if (fs.existsSync(path.join(ROOT, 'node_modules', 'three'))) execFileSync('git', ['worktree', 'remove', '--force', dir], { cwd: ROOT, stdio: 'ignore' });
  });
  return dir;
}

const PAGE = String.raw`(async () => {
  const g = window.__game;
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const K = g.input.keys;
  const p = () => g.player;
  const r2 = (v) => Math.round(v * 100) / 100;
  function reset(lo, armor) {
    g.beginRun('test'); g.debug.aiPaused = true; g.debug.invincible = true; g.debug.infiniteBattery = true; // movement only: battery never stops the run
    for (const [slot, id] of Object.entries(lo)) { try { p().debugEquip(slot, id); } catch (e) {} }
    if (p().rig.armor.setCoverage) p().rig.armor.setCoverage(armor);
    g.debugTeleport(0, 0); K.clear(); S(30);
    // find open ground: walk the spiral of candidate spots until 12 m around is free of blockers
    return true;
  }
  function spot(x, z) { g.debugTeleport(x, z); p().loco.vel.set(0, 0, 0); S(2); }
  function dirOf(keys) {
    const a = p().pos.clone(); for (const k of keys) K.add(k); S(20); for (const k of keys) K.delete(k);
    const d = p().pos.clone().sub(a); d.y = 0; S(40); return d.normalize();
  }
  const out = { version: document.title, renderer: null };
  const L = (id) => ({ armL: 'basic_arm', armR: null, extra: null, legs: id });
  const H = (id) => ({ armL: 'hammer_arm', armR: 'blaster_arm', extra: null, legs: id });
  const LEGS = ['legs_biped', 'legs_wheeled', 'legs_tracked', 'legs_thruster'];
  // open, smooth ground: no blocker / rough zone within 13 m (same search in every version)
  g.beginRun('test');
  const clearAt = (x, z, R) => [...g.terrain.boxes, ...g.terrain.rough].every((b) => Math.max(b.minX - x, 0, x - b.maxX) ** 2 + Math.max(b.minZ - z, 0, z - b.maxZ) ** 2 > R * R);
  let OPEN = null, CLEAR = 0;
  for (const R of [24, 20, 16, 13]) {
    for (let r = 0; r < 90 && !OPEN; r += 2) for (let a = 0; a < 6.28 && !OPEN; a += 0.3) { const x = r * Math.cos(a), z = r * Math.sin(a); if (clearAt(x, z, R)) { OPEN = [x, z]; CLEAR = R; } }
    if (OPEN) break;
  }
  out.clearRadius = CLEAR;
  if (!OPEN) throw new Error('no open spot');
  out.openSpot = OPEN.map(r2);
  out.legs = {};
  for (const legs of LEGS) {
    const row = {};
    for (const [load, lo, armor] of [['light', L(legs), 0.15], ['heavy', H(legs), 1]]) {
      reset(lo, armor); spot(...OPEN);
      // calibrate W direction (screen-up)
      const w = dirOf(['KeyW']); spot(OPEN[0] - w.x * (CLEAR - 2), OPEN[1] - w.z * (CLEAR - 2));
      const a = p().pos.clone(); let t20 = null; const sp = {};
      K.add('KeyW');
      for (let i = 1; i <= 240; i++) {
        S(1);
        const d = Math.hypot(p().pos.x - a.x, p().pos.z - a.z);
        if (t20 === null && d >= 20) t20 = i / 60;
        const v = Math.hypot(p().loco.vel.x, p().loco.vel.z); sp.top = Math.max(sp.top ?? 0, v);
        if (i === 15 || i === 30 || i === 60) sp['v' + i] = v;
        if (i === 120) sp.d2 = d;
      }
      K.delete('KeyW');
      row[load] = { mass: p().mass ? r2(p().mass()) : null, v025: r2(sp.v15), v05: r2(sp.v30), v1: r2(sp.v60), top: r2(sp.top), t20m: t20 && r2(t20), dist2s: r2(sp.d2) };
      // Shift held
      spot(OPEN[0] - w.x * (CLEAR - 2), OPEN[1] - w.z * (CLEAR - 2)); const b = p().pos.clone(); K.add('KeyW'); K.add('ShiftLeft'); K.add('ShiftRight');
      let vmax = 0; for (let i = 0; i < 120; i++) { S(1); vmax = Math.max(vmax, Math.hypot(p().loco.vel.x, p().loco.vel.z)); }
      K.delete('KeyW'); K.delete('ShiftLeft'); K.delete('ShiftRight');
      row[load].shift2s = { dist: r2(Math.hypot(p().pos.x - b.x, p().pos.z - b.z)), vmax: r2(vmax) };
    }
    out.legs[legs] = row;
  }
  // wheels circling a centre at r = 7 with 8-way keys (light + heavy)
  out.circle = {};
  for (const [load, lo, armor] of [['light', L('legs_wheeled'), 0.15], ['heavy', H('legs_wheeled'), 1]]) {
    reset(lo, armor); spot(...OPEN);
    const W = dirOf(['KeyW']); spot(...OPEN); const D = dirOf(['KeyD']);
    const combos = [['KeyW'], ['KeyW','KeyD'], ['KeyD'], ['KeyS','KeyD'], ['KeyS'], ['KeyS','KeyA'], ['KeyA'], ['KeyW','KeyA']]
      .map((ks) => { const v = { x: 0, z: 0 }; for (const k of ks) { const s = k === 'KeyW' ? [W,1] : k === 'KeyS' ? [W,-1] : k === 'KeyD' ? [D,1] : [D,-1]; v.x += s[0].x * s[1]; v.z += s[0].z * s[1]; } const l = Math.hypot(v.x, v.z); return { ks, x: v.x / l, z: v.z / l }; });
    const c = { x: OPEN[0], z: OPEN[1] }; spot(c.x + 7, c.z);
    let path = 0, prev = p().pos.clone(), rs = [], vs = [];
    for (let i = 0; i < 600; i++) {
      const dx = p().pos.x - c.x, dz = p().pos.z - c.z, r = Math.hypot(dx, dz);
      // tangent (counter-clockwise) + radial correction toward r = 7
      let tx = -dz / r, tz = dx / r; const corr = (r - 7) * 0.35; tx -= dx / r * corr; tz -= dz / r * corr;
      let best = combos[0], bd = -9; for (const cb of combos) { const d = cb.x * tx + cb.z * tz; if (d > bd) { bd = d; best = cb; } }
      K.clear(); for (const k of best.ks) K.add(k);
      S(1);
      path += Math.hypot(p().pos.x - prev.x, p().pos.z - prev.z); prev.copy(p().pos);
      if (i >= 120) { rs.push(r); vs.push(Math.hypot(p().loco.vel.x, p().loco.vel.z)); }
    }
    K.clear();
    const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    out.circle[load] = { avgSpeed: r2(avg(vs)), minSpeed: r2(Math.min(...vs)), avgRadius: r2(avg(rs)), path10s: r2(path) };
  }
  // frame-rate independence via the real frame() loop (3 s of wall time per rate)
  out.fps = {}; let T = 2e7;
  for (const fps of [8, 30, 60, 120]) {
    reset(L('legs_biped'), 0.15); spot(...OPEN);
    const dtMs = 1000 / fps; T += 5000; let t = T; g.frame(t);
    const a = p().pos.clone(); K.add('KeyW');
    const n = Math.round(3 * fps); for (let i = 0; i < n; i++) { t += dtMs; g.frame(t); } T = t;
    K.delete('KeyW');
    out.fps[fps] = r2(Math.hypot(p().pos.x - a.x, p().pos.z - a.z));
  }
  return out;
})()`;

let failed = false;
try {
  let root = ROOT;
  if (ref) { root = worktreeFor(ref); log(`worktree ${ref} -> ${root}`); }
  const { url } = await devServer({ root, url: ref ? undefined : process.env.PD_URL, log });
  const b = await launch({ width: 1280, height: 720, log });
  // stop the game's own rAF loop from also stepping during measurement: we drive frame() ourselves
  await open(b.cdp, url);
  await b.cdp.evaluate(`(() => { const g = window.__game; g.frame = g.frame ?? g['frame']; window.requestAnimationFrame = () => 0; })()`);
  const res = await b.cdp.evaluate(PAGE, 300000);
  res.renderer = b.renderer; res.gpu = b.gpu; res.ref = ref ?? 'working tree';
  res.commit = execFileSync('git', ['rev-parse', '--short', ref ?? 'HEAD'], { cwd: ROOT }).toString().trim();
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, `movement-${label}.json`);
  fs.writeFileSync(file, JSON.stringify(res, null, 2));
  log(`wrote ${file}`);
  console.log(JSON.stringify(res));
} catch (e) {
  failed = true;
  console.error('[measure] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
