#!/usr/bin/env node
/**
 * POWER DIVIDE — core gameplay smoke test (Phase 6.1 paths, kept as a regression check). `npm run smoke`
 * Tutorial fight one-armed, wreck parts + skins, graft, hold-E repair, armour vs frame + pierce, core
 * swap, donor colours, overdrive, heat, harpoon, autogun, back shield. One browser (GPU first), own
 * Vite server (or PD_URL); everything this script started is stopped at the end.
 */
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';

let exitCode = 0;
try {
const { url } = await devServer({ log: (...a) => console.log('[smoke]', ...a) });
const b = await launch({ width: 1400, height: 860, log: (...a) => console.log('[smoke]', ...a) });
const c = { send: (m, p) => b.cdp.send(m, p), evaluate: (e) => b.cdp.evaluate(e, 300000) };
const errors = [];
b.cdp.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
b.cdp.on('Runtime.consoleAPICalled', (p) => { if (p.type === 'error') errors.push(p.args.map((a) => a.value ?? a.description).join(' ')); });
await open(b.cdp, url);
const R = await c.evaluate(`(async () => {
  const g = window.__game, out = {};
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const key = (code, down) => { if (down) { g.input.keys.add(code); g.input.pressed.add(code); } else g.input.keys.delete(code); };
  const near = (x, z, r) => g.enemies.filter(e => e.alive && Math.hypot(e.pos.x - x, e.pos.z - z) < r);
  // ---------------- campaign start state
  (g.debug.noCine = true, g.beginRun('campaign'));
  const p = g.player;
  out.start = { lo: { ...p.loadout }, bat: p.battery, bmax: p.batteryMax, plates: p.rig.armor.plateCount(), armor: +p.rig.armor.armor().toFixed(1), full: +p.rig.armor.fullArmor().toFixed(1), mass: +p.mass().toFixed(1), tut: g.tutorial && g.tutorial.step };
  const tut = near(p.pos.x, p.pos.z, 14);
  out.tutorialEnemy = tut.map(e => ({ type: e.def.id, d: +Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z).toFixed(1), hp: e.hp, armor: +e.rig.armor.armor().toFixed(1) }));
  out.hostileWithin25 = near(p.pos.x, p.pos.z, 25).length;
  // ---------------- one-arm fight vs the tutorial scrapper: real input, AI on
  const t0 = tut[0];
  let tFight = 0;
  if (t0) {
    for (let i = 0; i < 60 * 40 && t0.alive && p.alive; i++) {
      g.aimPoint.set(t0.pos.x, 1.3, t0.pos.z);
      const dx = t0.pos.x - p.pos.x, dz = t0.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      g.input.keys.delete('KeyW'); g.input.keys.delete('KeyS'); g.input.keys.delete('KeyA'); g.input.keys.delete('KeyD');
      if (d > 1.6) { if (dz < -0.4) g.input.keys.add('KeyW'); if (dz > 0.4) g.input.keys.add('KeyS'); if (dx < -0.4) g.input.keys.add('KeyA'); if (dx > 0.4) g.input.keys.add('KeyD'); }
      if (d < 2.2) g.input.mouseButtons.add(0); else g.input.mouseButtons.delete(0);
      S(1); tFight++;
    }
    ['KeyW','KeyS','KeyA','KeyD'].forEach(k => g.input.keys.delete(k)); g.input.mouseButtons.clear();
    out.fight = { won: !t0.alive, secs: +(tFight/60).toFixed(1), frame: +p.durability.toFixed(1), bat: +p.battery.toFixed(1), alive: p.alive };
  }
  // ---------------- wreck salvage: graft its arm into the empty right socket
  const w = g.wrecks.nearest(p.pos, 30, (x) => x.typeId === 'scrapper');
  if (w) {
    g.debugTeleport(w.pos.x + 1, w.pos.z + 1); S(30);
    out.wreck = { parts: Object.keys(w.parts), scrap: w.scrap, bat: +w.battery.toFixed(1), skin: !!w.skinOf('armR') };
    p.openWreck(w); out.menu = p.menu && p.menu.kind;
    p.pickWreckPart(w, 'armR');
    p.startInstall({ kind: 'wreck', wreck: w, slot: 'armR' }, 'basic_arm', 'armR');
    S(60 * 4);
    out.graft = { armR: p.loadout.armR, wreckHasArmR: !!w.parts.armR, tut: g.tutorial && g.tutorial.step };
    // ---------------- hold-E repair from the wreck
    p.durability = 40;
    const before = { frame: p.durability, armor: p.rig.armor.armor(), scrap: w.scrap, wreckPlates: w.rig.armor.visiblePlates() };
    key('KeyE', true); S(60 * 6); key('KeyE', false); S(2);
    out.repair = { before, after: { frame: +p.durability.toFixed(1), armor: +p.rig.armor.armor().toFixed(1), scrap: w.scrap, wreckPlates: w.rig.armor.visiblePlates() }, repairing: !!p.repairing };
    // drain the wreck fully: repair can never exceed the wreck's scrap
    p.durability = 5; p.rig.armor.setCoverage(0);
    key('KeyE', true); S(60 * 30); key('KeyE', false); S(2);
    out.repairEmpty = { scrap: w.scrap, frame: +p.durability.toFixed(1), armor: +p.rig.armor.armor().toFixed(1) };
    p.durability = 100; g.debug.invincible = true;
  }
  // ---------------- armour vs frame split (NPC + player)
  const e1 = g.spawnDebugEnemy('warden', p.pos.x + 6, p.pos.z);
  e1.rig.armor.setCoverage(1);
  const a0 = e1.rig.armor.armor(), h0 = e1.hp;
  const dir = new (p.pos.constructor)(1, 0, 0);
  e1.takeDamage(10, dir, 0, p, { kind: 'bullet' });
  const a1 = e1.rig.armor.armor(), h1 = e1.hp;
  e1.takeDamage(34, dir, 0, p, { kind: 'slam', pierce: 0.35 });
  out.split = { a0: +a0.toFixed(1), a1: +a1.toFixed(1), h0, h1, a2: +e1.rig.armor.armor().toFixed(1), h2: +e1.hp.toFixed(1), plates: e1.rig.armor.plateCount() };
  // Phase 6.2: a bare robot (no plates) takes every hit on the frame
  const eb = g.spawnDebugEnemy('warden', p.pos.x + 6, p.pos.z + 3); eb.rig.armor.setCoverage(0);
  const hb = eb.hp; eb.takeDamage(10, dir, 0, p, { kind: 'bullet' });
  out.bare = { plates: eb.rig.armor.plateCount().present, hpLoss: +(hb - eb.hp).toFixed(1), stage: eb.rig.damageStage };
  // colour inheritance: kill it, weld its plates
  e1.takeDamage(9999, dir, 0, p); S(5);
  const w2 = g.wrecks.list[g.wrecks.list.length - 1];
  out.coreInWreck = w2.parts.core && w2.parts.core.partId;
  // ---------------- core swap: capacity, no free energy
  g.debugTeleport(w2.pos.x + 1, w2.pos.z); S(5);
  p.battery = p.batteryMax; const wb = w2.battery;
  out.preCore = { alive: p.alive, action: p.action && p.action.kind, wreckCore: w2.parts.core && w2.parts.core.partId };
  p.startInstall({ kind: 'wreck', wreck: w2, slot: 'core' }, w2.parts.core.partId, 'core');
  out.preCore.started = p.action && p.action.kind; S(60 * 5);
  out.core = { core: p.loadout.core, bmax: p.batteryMax, bat: +p.battery.toFixed(1), oldCoreBackInWreck: w2.parts.core && w2.parts.core.partId, wreckBatDelta: +(w2.battery - wb).toFixed(1) };
  // donor colour: weld from a warden wreck (upper tier)
  p.rig.armor.setCoverage(0); p.durability = 100;
  const lookBefore = JSON.stringify(p.rig.look);
  key('KeyE', true); S(60 * 3); key('KeyE', false); S(2);
  // Phase 6.2: scrap repair never creates a plate (plates must be salvaged for real: smoke-armor.mjs)
  out.repairNoNewPlates = { ownLookSame: lookBefore === JSON.stringify(p.rig.look), plates: p.rig.armor.plateCount().present, frame: Math.round(p.durability) };
  // ---------------- overdrive
  p.battery = p.batteryMax; p.odHeat = 0; p.odLock = false;
  const b0 = p.battery; key('ShiftLeft', true); key('KeyW', true); S(60);
  out.od = { on: p.overdrive, drain1s: +(b0 - p.battery).toFixed(2), heat: +p.odHeat.toFixed(2), rigOd: +p.rig.overdrive.toFixed(2) };
  S(60 * 12); out.od.after12 = { on: p.overdrive, lock: p.odLock, heat: +p.odHeat.toFixed(2) };
  key('ShiftLeft', false); key('KeyW', false); S(60 * 3);
  // ---------------- per-arm heat (MG left, basic right)
  p.debugEquip('armL', 'mg_arm');
  g.aimPoint.set(p.pos.x, 1.3, p.pos.z - 10);
  g.input.mouseButtons.add(0); S(60 * 4); const hL = { heat: +p.arms.armL.heat.toFixed(2), lock: +p.arms.armL.lock.toFixed(2) };
  g.input.mouseButtons.add(2); S(30); const rRight = p.arms.armR.sinceStrike;
  g.input.mouseButtons.clear(); S(60 * 4);
  out.heat = { mgAfter4s: hL, rightArmStillSwings: rRight < 0.6, heatAfterRest: +p.arms.armL.heat.toFixed(2), lockAfterRest: +p.arms.armL.lock.toFixed(2) };
  // ---------------- harpoon (light target)
  p.debugEquip('extra', 'back_harpoon');
  const e2 = g.spawnDebugEnemy('scrapper', p.pos.x, p.pos.z - 9); e2.rig.armor.setCoverage(0);
  g.debug.aiPaused = true; S(2); g.debug.aiPaused = false;
  const d0 = Math.hypot(e2.pos.x - p.pos.x, e2.pos.z - p.pos.z);
  g.aimPoint.set(e2.pos.x, 1.3, e2.pos.z);
  key('KeyQ', true); S(1); key('KeyQ', false); S(60 * 1.6);
  out.harpoon = { d0: +d0.toFixed(1), d1: +Math.hypot(e2.pos.x - p.pos.x, e2.pos.z - p.pos.z).toFixed(1), ready: +p.back.harpoonReady01().toFixed(2), massRatio: +(e2.mass()/p.mass()).toFixed(2) };
  // ---------------- autogun shoots only at hostiles fighting us
  p.debugEquip('extra', 'back_autogun');
  const neutral = g.spawnDebugEnemy('scrapper', p.pos.x + 5, p.pos.z + 3); neutral.aggroPlayer = false;
  const projBefore = g.projectiles.list.length;
  g.debug.aiPaused = true; S(60); const neutralShots = p.back.heat;
  g.debug.aiPaused = false;
  e2.takeDamage(1, dir, 0, p); S(60 * 2);
  out.autogun = { heatNoThreat: +neutralShots.toFixed(2), heatAfterThreat: +p.back.heat.toFixed(2), projBefore };
  // ---------------- shield arm & maint quick checks
  p.debugEquip('extra', 'back_shield'); S(60);
  out.shield = { deploy: +p.rig.backDrive.deploy.toFixed(2), yaw: p.rig.backDrive.yaw && +p.rig.backDrive.yaw.toFixed(2) };
  out.alive = p.alive;
  out.robots = g.enemies.filter(e => e.alive).length;
  return out;
})()`);
console.log(JSON.stringify(R, null, 1));
console.log('ERRORS', errors.length, errors.slice(0, 8));
console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
exitCode = errors.length ? 1 : 0;
} catch (e) {
  console.error('[smoke] FAILED:', e.message);
  exitCode = 1;
} finally {
  await cleanupAll();
}
process.exit(exitCode);
