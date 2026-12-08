#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 7 campaign map / environment check. `node scripts/env-shots.mjs [--no-shots]`
 *  1. counts: robots per region and role, wrecks, pickups, occluders, terrain boxes
 *  2. walkability: flood fill of the NPC 'walk' nav grid (biped clearance, gaps blocked) from the
 *     player start — the goal, every region exit, every spawn / spot / route point and every pickup
 *     must be reachable; plus A* legs along the main route (walk + track grids)
 *  3. screenshots (45 deg game camera, AI paused) of the review spots with draw calls per frame
 *     -> review-out/phase7-env/*.png + env.json
 * One browser (GPU first, scripts/lib/harness.mjs), own Vite server; everything is stopped at the end.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase7-env');
const W = 1280, H = 720;
const SHOTS = !process.argv.includes('--no-shots');
const log = (...a) => console.log('[env]', ...a);

/** Review spots: [name, x, z, extra camera distance (m, default 19), atmosphere override]. */
const SPOTS = [
  ['01_start_purge', 6, 236, 0],
  ['02_slum_overview', -15, 176, 16],
  ['03_living_commons', -21.5, 179, 0],
  ['04_market', 26, 179, 0],
  ['05_gang_alley', -18, 131, 0],
  ['06_open_yard', 16, 124, 4],
  ['07_checkpoint', 2, 99, 4],
  ['08_industrial_entry', 0, 74, 4],
  ['09_industrial_road', 37, 56, 4],
  ['10_midgate_arena', 0, 22, 8],
  ['11_upper_boulevard', 0, -16, 6],
  ['12_upper_plaza', 0, -38, 8],
  ['13_upper_towers', 0, -72, 6],
  ['14_sanctum_approach', 0, -100, 6],
  ['15_sanctum_furnace', 0, -140, 12],
  ['16_sanctum_belts', -30, -146, 6],
  ['17_ending_preset', -21.5, 179, 0, 'ending'],
];

let cdp;
const ev = (js, t = 240000) => cdp.evaluate(js, t);

const SETUP = String.raw`(() => {
  const g = window.__game;
  window.requestAnimationFrame = () => 0; // we drive the loop
  let T = 1e7;
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const render = (n = 1) => { for (let i = 0; i < n; i++) { T += 16.7; g.frame(T); } };
  window.__pd = { g, S, render };
})()`;

let failed = false;
try {
  fs.mkdirSync(OUT, { recursive: true });
  const { url } = await devServer({ log });
  const b = await launch({ width: W, height: H, log });
  cdp = b.cdp;
  const errors = [];
  cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await open(cdp, url);
  await ev(SETUP);

  // ---------------------------------------------------------------- counts + walkability
  const R = await ev(String.raw`(() => {
    const { g, S } = window.__pd;
    const t0 = performance.now();
    g.beginRun('campaign');
    const buildMs = Math.round(performance.now() - t0);
    g.debug.aiPaused = true; g.debug.invincible = true;
    S(2);
    const L = g.level, P = g.progression, out = { buildMs };
    const regionId = (x, z) => { const i = P.regionAt(x, z); return i >= 0 ? L.regions[i].id : 'none'; };
    // robots per region / role / type
    const per = {};
    L.enemies.forEach((e) => {
      const r = regionId(e.x, e.z); per[r] ??= { total: 0, role: {}, type: {} };
      per[r].total++; const role = e.role ?? '(default)';
      per[r].role[role] = (per[r].role[role] ?? 0) + 1; per[r].type[e.type] = (per[r].type[e.type] ?? 0) + 1;
    });
    out.robots = { total: L.enemies.length, alive: g.enemies.filter((e) => e.alive).length, per };
    out.wrecks = L.wrecks.length; out.batteries = L.batteries.length; out.scrap = L.scrap.length; out.props = (L.props ?? []).length;
    out.occluders = g.occlusion.count; out.terrainBoxes = g.terrain.boxes.length;
    // walk grid flood fill from the start
    const nav = g.nav, cols = nav.cols, rows = nav.rows, minX = L.bounds.minX, minZ = L.bounds.minZ;
    const reach = (kind) => {
      const gr = nav.grid(kind), seen = new Uint8Array(cols * rows);
      const cell = (x, z) => { const c = Math.floor(x - minX), r = Math.floor(z - minZ); return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c; };
      const s = cell(L.playerStart.x, L.playerStart.z); const q = [s]; seen[s] = 1;
      while (q.length) { const i = q.pop(); const c = i % cols, r = (i / cols) | 0;
        for (const [dc, dr] of [[1,0],[-1,0],[0,1],[0,-1]]) { const nc = c + dc, nr = r + dr; if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue; const j = nr * cols + nc; if (!seen[j] && !gr[j]) { seen[j] = 1; q.push(j); } } }
      // a point counts as reachable if any cell within 1.6 m is reached (spots sit next to benches)
      const ok = (x, z) => { for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const i = cell(x + dx * 0.8, z + dz * 0.8); if (i >= 0 && seen[i]) return true; } return false; };
      const fails = [];
      const chk = (what, x, z) => { if (!ok(x, z)) fails.push(what + ' (' + x.toFixed(1) + ',' + z.toFixed(1) + ')'); };
      if (L.goal) chk('goal', L.goal.x, L.goal.z + 2);
      L.regions.forEach((r) => chk('exit ' + r.id, r.exit.x, r.exit.z));
      L.enemies.forEach((e, i) => { chk('spawn#' + i + ' ' + e.type, e.x, e.z); if (e.spot) chk('spot#' + i + ' ' + e.type, e.spot.x, e.spot.z); (e.route ?? []).forEach((p, k) => chk('route#' + i + '.' + k + ' ' + e.type, p.x, p.z)); });
      L.batteries.forEach((p) => chk('battery', p.x, p.z)); L.scrap.forEach((p) => chk('scrap', p.x, p.z));
      L.parts.forEach((p) => chk('part ' + p.id, p.x, p.z)); L.wrecks.forEach((w) => chk('wreck ' + w.type, w.x, w.z));
      let n = 0; for (let i = 0; i < seen.length; i++) n += seen[i];
      return { reachedCells: n, fails };
    };
    out.walk = reach('walk');
    out.track = reach('track');
    // A* legs along the main route (short legs: the A* node budget is 4000)
    const V = g.player.pos.constructor;
    const legs = [[0,241],[0,203],[-28,190],[-21.5,176],[-28,150],[-31,128],[-26,108],[-10,96],[0,84],[-6,72],[-30,68],[-40,62],[-39.5,51],[-47.5,46],[-39.5,40],[-40,28],[-20,22],[0,16],[0,3],[0,-12],[-14,-34],[-9,-50],[-9,-64],[0,-80],[0,-92],[0,-110],[-12,-125],[0,-141]];
    const legsEast = [[0,203],[26,190],[26,160],[40,150],[45,120],[44,104],[30,96],[8,92],[0,84],[20,72],[37,60],[37,30],[20,18],[0,16]];
    const runLegs = (pts, kind) => { const fails = []; for (let i = 0; i + 1 < pts.length; i++) { nav.beginStep(); const p = nav.findPath(kind, new V(pts[i][0], 0, pts[i][1]), new V(pts[i+1][0], 0, pts[i+1][1])); if (!p) fails.push(pts[i] + ' -> ' + pts[i+1]); } return fails; };
    out.legs = { walkWest: runLegs(legs, 'walk'), walkEast: runLegs(legs.slice(0, 1).concat(legsEast), 'walk'), track: runLegs(legs, 'track') };
    // spawns / pickups inside solid boxes
    const inSolid = (x, z) => g.terrain.boxes.some((b) => b.kind !== 'gap' && x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ);
    out.inside = [];
    L.enemies.forEach((e, i) => { if (inSolid(e.x, e.z)) out.inside.push('spawn#' + i + ' ' + e.type + ' ' + e.x + ',' + e.z); });
    [...L.batteries.map((p) => ['battery', p]), ...L.scrap.map((p) => ['scrap', p]), ...L.parts.map((p) => ['part', p]), ...L.wrecks.map((p) => ['wreck', p])].forEach(([k, p]) => { if (inSolid(p.x, p.z)) out.inside.push(k + ' ' + p.x + ',' + p.z); });
    // start pocket (smoke-core concepts)
    const sp = L.playerStart;
    out.startNear = g.enemies.filter((e) => Math.hypot(e.pos.x - sp.x, e.pos.z - sp.z) < 25).map((e) => e.def.id + '@' + Math.hypot(e.pos.x - sp.x, e.pos.z - sp.z).toFixed(1));
    return out;
  })()`);
  log(JSON.stringify(R, null, 1));

  // ---------------------------------------------------------------- screenshots + draw calls
  const shots = [];
  if (SHOTS) {
    for (const [name, x, z, zoom, atmo] of SPOTS) {
      const info = await ev(`(() => { const { g, S, render } = window.__pd;
        g.atmosphere.override = ${atmo ? JSON.stringify(atmo) : 'null'};
        g.debugTeleport(${x}, ${z}); g.player.loco.vel.set(0, 0, 0); S(2);
        g.camera.targetDistance = g.camera.distance = 19 + ${zoom};
        render(150);
        const i = g.renderer.info.render;
        const a = g.atmosphere.preset;
        const calls = i.calls, tris = i.triangles;
        // environment share: hide every robot / wreck rig for one frame
        const roots = [...g.enemies.map((e) => e.rig && e.rig.root), ...g.wrecks.list.map((w) => w.rig && w.rig.root)].filter(Boolean);
        roots.forEach((o) => { o.userData.__v = o.visible; o.visible = false; });
        render(1); const envCalls = i.calls;
        roots.forEach((o) => { o.visible = o.userData.__v; });
        render(1);
        const r = { calls, envCalls, tris, robots: g.enemies.filter((e) => e.alive && Math.hypot(e.pos.x - ${x}, e.pos.z - ${z}) < 30).length, sky: a.skyColor.toString(16), fog: [Math.round(a.fogNear), Math.round(a.fogFar)] };
        return r; })()`);
      await sleep(50);
      const s = await cdp.send('Page.captureScreenshot', { format: 'png' }, 60000);
      fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.data, 'base64'));
      shots.push({ name, x, z, ...info });
      log(name, JSON.stringify(info));
    }
  }
  fs.writeFileSync(path.join(OUT, 'env.json'), JSON.stringify({ renderer: b.renderer, gpu: b.gpu, ...R, shots, errors }, null, 1));
  log('ERRORS', errors.length, errors.slice(0, 6));
  log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
  if (errors.length) failed = true;
} catch (e) {
  console.error('[env] FAILED:', e.message);
  failed = true;
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
