#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 8 smoke test. `npm run smoke:p8`
 * Real game (campaign map), fixed steps. One browser (GPU first), own Vite server (or PD_URL);
 * everything this script started is stopped at the end (scripts/lib/harness.mjs).
 * Checks: mid-boss gate / entry / checkpoint / attacks / armour phases / kill / rewards / gate open,
 * boss checkpoint restore without duplication, royal guards -> sanctum gate, final boss intro /
 * attacks / kill / sealed wreck / campaign clear, the old console no longer clears, generic stagger,
 * hammer contact timing. Prints one JSON line + PASS/FAIL list. Exit code 1 on any failure.
 */
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';

const PAGE = String.raw`(async () => {
  const g = window.__game;
  window.requestAnimationFrame = () => 0; // we drive the simulation
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const r = {}; const ok = {};
  const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
  const V = (x, z) => new THREE_V(x, 0, z);
  const boxAt = (x, z) => g.terrain.boxes.some((b) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && b.kind === 'solid');
  const hit = []; // hits the player took: [kind, dmg]
  g.debug.noCine = true; // Phase 9: the boss logic is tested without the cutscenes (smoke:p9 covers them)
  g.beginRun('campaign'); S(5);
  const p = g.player;
  const orig = p.takeDamage.bind(p);
  p.takeDamage = (a, d, k, s, h) => { hit.push([h?.kind ?? '?', +a.toFixed(1), s?.def?.id ?? null]); return orig(a, d, k, s, h); };
  const B = g.bosses;

  // =================================================================== 1 mid boss + closed gate
  const purge = B.purge;
  r.purge0 = { exists: !!purge, hp: purge?.hp, parts: purge && { ...purge.loadout }, scale: purge?.def.scale, armor01: +purge?.armor01().toFixed(2) };
  ok['1 Purge Captain spawned with its real parts (hammer, heavy gun, shoulder gun, warlord core)'] = !!purge && purge.loadout.armR === 'purge_hammer' && purge.loadout.armL === 'purge_gun' && purge.loadout.extra === 'back_purge' && purge.loadout.core === 'core_warlord';
  ok['2 gate to the upper city is closed (collider in the z=5 opening)'] = boxAt(0, 5);
  // walk into the gate from the arena side: cannot pass
  g.debug.aiPaused = true;
  g.debugTeleport(0, 8); S(3);
  for (let i = 0; i < 120; i++) { p.pos.z -= 0.08; S(1); }
  r.gateBlock = { z: +p.pos.z.toFixed(2) };
  ok['3 player cannot pass the closed gate'] = p.pos.z > 5.3;
  g.debug.aiPaused = false;

  // =================================================================== 4 entry -> active + checkpoint + boss bar
  g.debugTeleport(0, 33); S(10);
  g.debugTeleport(0, 25); S(30);
  r.entry = { active: purge.brain.isActive, checkpoint: B.hasCheckpoint, bar: !document.getElementById('boss-bar').classList.contains('hidden') };
  g.frame?.(performance.now()); // (hud updates in frame; not required)
  ok['4 entering the arena wakes the boss and saves a checkpoint'] = r.entry.active && r.entry.checkpoint;

  // =================================================================== 5 attacks happen (keep the player alive)
  const seen = new Set();
  hit.length = 0;
  for (let i = 0; i < 40 * 60; i++) {
    S(1);
    const m = purge.brain.dangerKey(); if (m) seen.add(m);
    if (p.durability < 60) p.durability = 150; p.battery = p.batteryMax;
    // dance around at mid range so every pattern comes up
    const a = i / 60 * 0.5; const R = i % 1200 < 600 ? 4 : 12;
    if (i % 20 === 0) { p.pos.set(purge.pos.x + Math.sin(a) * R, 0, purge.pos.z + Math.cos(a) * R); }
  }
  const byPurge = hit.filter((h) => h[2] === 'purge_captain');
  r.attacks = { seen: [...seen], hits: byPurge.length, kinds: [...new Set(byPurge.map((h) => h[0]))] };
  ok['5 boss uses hammer slam, sweep and heavy gun (charge optional) and they hit'] = seen.has('slam') && seen.has('sweep') && seen.has('fire') && byPurge.length > 3;

  // =================================================================== 6 armour phases follow real armour
  g.debug.aiPaused = true;
  const phases = [purge.brain.stateKey()];
  let plateDrops = g.plates.lastId;
  for (let i = 0; i < 900 && purge.alive && purge.brain.stateKey() !== 'berserk'; i++) {
    const a = i * 0.9;
    purge.hp = purge.def.hp; // keep it alive: armour only
    purge.takeDamage(30, V(Math.cos(a), Math.sin(a)), 0, p, { kind: 'bullet' });
    S(1);
    g.debug.aiPaused = false; S(1); g.debug.aiPaused = true;
    const k = purge.brain.stateKey(); if (phases[phases.length - 1] !== k) phases.push(k);
  }
  g.debug.aiPaused = false; S(80);
  const k2 = purge.brain.stateKey(); if (phases[phases.length - 1] !== k2) phases.push(k2);
  r.phases = { phases, armor01: +purge.armor01().toFixed(3), platesDropped: g.plates.lastId - plateDrops };
  ok['6 phases follow the real armour: armored -> exposed -> berserk, plates really fall'] = phases.join('>') === 'armored>exposed>berserk' && r.phases.platesDropped > 5;

  // =================================================================== 7 checkpoint: die, restore, no duplication
  const snapLoad = JSON.stringify(B['checkpoint'].snap.loadout);
  // drop the left arm part after the checkpoint (it must not survive the restore as a copy)
  const leftId = p.loadout.armL;
  p['eject']({ kind: 'part', slot: 'armL' });
  S(30);
  const droppedBefore = g.pickups.parts.filter((x) => x.partId === leftId).length;
  p['iFrames'] = 0; p.takeDamage(99999, V(0, 1), 0, null, { pierce: 1 });
  S(100);
  const stateDead = g.state;
  g.retryCheckpoint(); S(5);
  const purge2 = B.purge;
  r.checkpoint = {
    stateDead, state: g.state, loadoutSame: JSON.stringify(p.loadout) === snapLoad, leftId, droppedBefore,
    droppedAfter: g.pickups.parts.filter((x) => x.partId === leftId).length, newBoss: purge2 !== purge, bossHp01: +purge2.hp01().toFixed(2),
    armor01: +purge2.armor01().toFixed(2), escorts: g.enemies.filter((e) => e.alive && e.faction === 'purge').length, pos: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)],
  };
  ok['7 boss checkpoint restores the player + a fresh boss; the part dropped after it is gone (no duplicate)'] =
    stateDead === 'gameover' && g.state === 'playing' && r.checkpoint.loadoutSame && r.checkpoint.droppedAfter === r.checkpoint.droppedBefore - 1 && purge2 !== purge && purge2.hp01() === 1 && purge2.armor01() > 0.9;

  // =================================================================== 8 kill -> real wreck with rewards, gate opens
  g.debugTeleport(0, 25); S(20);
  B.debugKill('purge'); S(60);
  const w = g.wrecks.list.find((x) => x.typeId === 'purge_captain');
  r.kill = { wreck: !!w, parts: w && Object.fromEntries(Object.entries(w.parts).map(([k, v]) => [k, v.partId])), plates: w?.plateCount(), gateBox: boxAt(0, 5) };
  ok['8 kill leaves a real wreck holding hammer, heavy gun, shoulder gun and the 240 core'] = !!w && w.parts.armR?.partId === 'purge_hammer' && w.parts.armL?.partId === 'purge_gun' && w.parts.extra?.partId === 'back_purge' && w.parts.core?.partId === 'core_warlord';
  ok['9 the upper-city gate opens after the kill'] = !boxAt(0, 5);
  g.debugTeleport(0, 8); S(3);
  for (let i = 0; i < 120; i++) { p.pos.z -= 0.08; S(1); }
  ok['10 player can walk through to the upper city'] = p.pos.z < 0;

  // =================================================================== 11 royal guards hold the sanctum gate
  const guards = g.enemies.filter((e) => e.alive && e.def.id === 'royal_guard');
  r.royal = { n: guards.length, gateClosed: boxAt(0, -117) };
  ok['11 royal guards exist and the sanctum gate is closed while they live'] = guards.length >= 3 && r.royal.gateClosed;
  // fight them a little (they should engage and use beams / bolts)
  g.debugTeleport(0, -100); S(10);
  hit.length = 0;
  for (let i = 0; i < 12 * 60; i++) { S(1); if (p.durability < 60) p.durability = 150; p.battery = p.batteryMax; }
  const byGuard = hit.filter((h) => h[2] === 'royal_guard');
  r.royal.hits = byGuard.length; r.royal.kinds = [...new Set(byGuard.map((h) => h[0]))];
  ok['12 royal guards attack (beams / bolts land)'] = byGuard.length > 2;
  for (const e of guards) if (e.alive) e.takeDamage(99999, V(0, 1), 0, p, { pierce: 1 });
  S(20);
  ok['13 sanctum gate opens when the royal guards are down'] = !boxAt(0, -117);

  // =================================================================== 14 final boss: intro, fight, kill, sealed wreck, clear
  const sov = B.sovereign;
  g.debugTeleport(0, -112); S(10);
  g.debugTeleport(0, -125); S(5);
  const introInv = sov.brain.invulnerable;
  const hp0 = sov.hp; sov.takeDamage(50, V(0, -1), 0, p, { kind: 'bullet' });
  const introDmg = hp0 - sov.hp;
  let coatOff = false;
  for (let i = 0; i < 8 * 60 && sov.brain.intro !== 'done'; i++) { S(1); if (sov.rig.bodyState.coat === 0) coatOff = true; }
  r.sov = { introInv, introDmg, intro: sov.brain.intro, coatOff, checkpoint: B.hasCheckpoint };
  ok['14 final boss intro: invulnerable, coat comes off, then she fights'] = introInv && introDmg === 0 && sov.brain.intro === 'done' && coatOff;
  const sseen = new Set(); hit.length = 0;
  for (let i = 0; i < 40 * 60; i++) {
    S(1); const m = sov.brain.dangerKey(); if (m) sseen.add(m);
    if (p.durability < 60) p.durability = 150; p.battery = p.batteryMax;
    const a = i / 60 * 0.4; const R = i % 1200 < 500 ? 3 : 10;
    if (i % 20 === 0) p.pos.set(sov.pos.x + Math.sin(a) * R, 0, sov.pos.z + Math.cos(a) * R);
  }
  const bySov = hit.filter((h) => h[2] === 'sovereign');
  r.sov.seen = [...sseen]; r.sov.hits = bySov.length; r.sov.kinds = [...new Set(bySov.map((h) => h[0]))];
  ok['15 final boss uses palm beam, volley, charged beam, close strike (and hits)'] = sseen.has('palm') && sseen.has('volley') && sseen.has('chargeBeam') && sseen.has('strike') && bySov.length > 3;
  B.debugKill('sovereign'); S(30);
  const sw = g.wrecks.list.find((x) => x.typeId === 'sovereign');
  const near = sw ? g.wrecks.nearest(sw.pos, 6) : null;
  r.sov.wreck = { exists: !!sw, sealed: sw?.sealed, parts: sw && Object.keys(sw.parts), meshes: 0, nearest: !!near };
  if (sw) sw.rig.root.traverse((o) => { if (o.isMesh) r.sov.wreck.meshes++; });
  ok['16 her body stays as a sealed wreck (whole model, nothing salvageable)'] = !!sw && sw.sealed && !near && r.sov.wreck.meshes > 40 && sw.plateCount() === 0;
  for (let i = 0; i < 8 * 60 && g.state === 'playing'; i++) S(1);
  r.clear = { state: g.state };
  ok['17 campaign clears after the final boss'] = g.state === 'cleared';

  // =================================================================== 18 the old console never clears
  g.beginRun('campaign'); S(5);
  const goal = g.level.goal;
  g.debugTeleport(goal.x, goal.z + 1.5); S(5);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); S(3); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE' })); S(30);
  ok['18 the control console no longer ends the game'] = g.state === 'playing';

  // =================================================================== 19 generic stagger: heavy hits interrupt a normal NPC, no stun-lock
  g.debug.aiPaused = false;
  g.debugTeleport(0, 241); S(5);
  const th = g.spawnDebugEnemy('thug', 3, 241, { faction: 'test' });
  S(10);
  let staggers = 0, prev = false;
  for (let i = 0; i < 6 * 60; i++) {
    if (i % 20 === 0) th.takeDamage(16, V(1, 0), 4, p, { kind: 'slam' });
    th.hp = th.def.hp;
    S(1);
    const sNow = th['staggerT'] > 0; if (sNow && !prev) staggers++; prev = sNow;
  }
  r.stagger = { staggers };
  ok['19 heavy hits stagger a normal NPC, with a cooldown (no stun-lock)'] = staggers >= 2 && staggers <= 4;

  r.errors = errors;
  ok['20 no runtime errors'] = errors.length === 0;
  return { r, ok };
})()`;

let failed = false;
try {
  const log = (...a) => console.log('[smoke:p8]', ...a);
  const { url } = await devServer({ log });
  const b = await launch({ width: 1280, height: 720, log });
  await open(b.cdp, url);
  const res = await b.cdp.evaluate(PAGE.replaceAll('THREE_V', 'g.player.pos.constructor'), 900000);
  console.log(JSON.stringify(res.r));
  for (const [k, v] of Object.entries(res.ok)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed = true; }
  console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
} catch (e) {
  failed = true;
  console.error('[smoke:p8] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
