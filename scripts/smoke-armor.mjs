#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 6.2 armour salvage smoke test. `npm run smoke:armor`
 * Real game, test map, fixed steps; [E] goes through real keydown/keyup events. One browser (GPU first),
 * own Vite server (or PD_URL), everything this script started is stopped at the end.
 * Prints one JSON line with every check + PASS/FAIL list. Exit code 1 on any failure.
 */
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';

const PAGE = String.raw`(async () => {
  const g = window.__game;
  window.requestAnimationFrame = () => 0; // we drive the simulation
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const tapE = () => { key('KeyE', true); S(2); key('KeyE', false); S(2); };
  // Phase 7: [E] targets are biased toward the mouse: point the (virtual) mouse at a world point
  const aimAt = (v) => { const q = g.aimPoint.clone().set(v.x, 0, v.z).project(g.camera.camera); g.input.mouseNdc.set(q.x, q.y); };
  const r = {}; const ok = {};
  const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
  g.beginRun('test'); g.debug.aiPaused = true; g.debug.infiniteBattery = true;
  const p = g.player;
  // open ground
  const clearAt = (x, z, R) => [...g.terrain.boxes].every((b) => Math.max(b.minX - x, 0, x - b.maxX) ** 2 + Math.max(b.minZ - z, 0, z - b.maxZ) ** 2 > R * R);
  let O = null; for (let rr = 0; rr < 90 && !O; rr += 2) for (let a = 0; a < 6.28 && !O; a += 0.3) { const x = rr * Math.cos(a), z = rr * Math.sin(a); if (clearAt(x, z, 14)) O = [x, z]; }
  g.debugTeleport(O[0], O[1]); S(10);
  const mine = () => p.rig.armor.debugPlates();
  const present = (list) => list.filter((x) => x.present).length;

  // ---- an armoured upper-tier robot 6 m away
  const e = g.spawnDebugEnemy('warden', O[0] + 6, O[1]);
  e.rig.armor.setCoverage(1); S(5);
  const eP0 = present(e.rig.armor.debugPlates());
  r.enemy = { type: 'warden', plates: eP0, frameHp: Math.round(e.hp), armor: Math.round(e.rig.armor.armor()) };
  const dir = new THREE_V(1, 0, 0);
  // hit from the player's side until 3 plates are off
  let shots = 0, frameLoss = 0;
  while (present(e.rig.armor.debugPlates()) > eP0 - 3 && shots < 200) { const h0 = e.hp; e.takeDamage(4, dir, 0, p, { kind: 'bullet' }); frameLoss += h0 - e.hp; shots++; S(1); }
  S(150); // plates fly and land (a bouncing plate may take longer)
  for (let i = 0; i < 300 && g.plates.count < eP0 - present(e.rig.armor.debugPlates()); i++) S(1);
  const ground1 = g.plates.count;
  r.strip = { shots, broke: eP0 - present(e.rig.armor.debugPlates()), ground: ground1, frameLossWhileArmoured: Math.round(frameLoss * 10) / 10, enemyAlive: e.alive };
  ok['1 plates fall off for real'] = ground1 >= 3;
  // ---- 2 persistence: 90 s later still there
  S(90 * 60);
  r.after90s = g.plates.count;
  ok['2 plates stay (90 s)'] = g.plates.count === ground1;
  // ---- 3 prompt near a plate
  p.rig.armor.setCoverage(0.15); S(2);
  // (a plate that fits an empty slot: the replace flow is covered by its own prompt)
  const fits = () => g.plates.list().find((q) => p.rig.armor.attachPlan(q.zone, q.tagId, q.module)?.mode === 'empty');
  // (which slots the 15 % start body has empty is random: if none of the fallen plates fits, start bare)
  if (!fits()) { p.rig.armor.setCoverage(0); S(2); }
  const gp = fits() ?? g.plates.list()[0];
  g.debugTeleport(gp.pos.x - 0.8, gp.pos.z); S(1); aimAt(gp.pos); S(2);
  const tg = p.interactTarget();
  const promptEl = document.getElementById('prompt');
  g.frame(performance.now()); // HUD draw
  r.prompt = { target: tg?.kind, same: tg?.plate === gp, text: promptEl ? promptEl.textContent : null };
  ok['3 [E] prompt on a ground plate'] = tg?.kind === 'plate' && !!(promptEl && /장갑판/.test(promptEl.textContent || ''));
  // ---- 4-8 take it
  const before = mine(); const pres0 = present(before); const g0 = g.plates.count; const target = tg.plate;
  tapE(); const mid = g.plates.count; S(40);
  const after = mine(); const added = after.filter((x) => x.present && !before.find((b) => b.key === x.key && b.present));
  r.take = { groundBefore: g0, groundDuringFlight: mid, groundAfter: g.plates.count, playerPlates: [pres0, present(after)], added };
  ok['4 one [E] = exactly one plate'] = present(after) === pres0 + 1 && g.plates.count === g0 - 1;
  ok['5 it is on the player body (visible)'] = added.length === 1 && added[0].visible;
  ok['6 keeps origin tier / colours + shape'] = added.length === 1 && added[0].tier === 'upper' && added[0].donor && added[0].shape;
  ok['7 damaged HP (40 % of max, min 4)'] = added.length === 1 && Math.abs(added[0].hp - Math.min(added[0].hpMax, Math.max(added[0].hpMax * 0.4, 4))) < 0.05 && added[0].hp < added[0].hpMax;
  ok['8 removed from the ground'] = !g.plates.list().includes(target);
  // ---- 9 kill the robot through the hole while other plates stay
  g.debugTeleport(O[0], O[1]); S(2);
  let n = 0; while (e.alive && n < 600) { e.takeDamage(4, dir, 0, p, { kind: 'bullet' }); n++; S(1); }
  S(120);
  const w = g.wrecks.list.find((x) => x.typeId === 'warden');
  r.kill = { shots: n, dead: !e.alive, wreckPlates: w ? w.plateCount() : null, ground: g.plates.count };
  ok['9 killed with armour still on'] = !e.alive && !!w && w.plateCount() > 0;
  // ---- 10 wreck: only plates it really wears
  const wp0 = w.plateCount(); const pp0 = present(mine()); const gr0 = g.plates.count;
  // clear stand-in: plates lying right at the wreck would (correctly) win the nearest-[E] target,
  // so open the wreck panel the way the [E] tap does when the wreck is the target
  g.debugTeleport(w.pos.x - 1.5, w.pos.z); S(3);
  r.wreckTarget = p.interactTarget()?.kind;
  p.openWreck(w); S(1); const menu = p.menu?.kind;
  const opts = p.menu?.options?.length ?? 0;
  key('Digit' + (opts + 1), true); S(1); key('Digit' + (opts + 1), false); S(60);
  r.wreck = { menu, wreckPlates: [wp0, w.plateCount()], player: [pp0, present(mine())], ground: [gr0, g.plates.count] };
  // Phase 7: one press = one armour MODULE (k real plates off the wreck -> on us or next to the wreck)
  const k = wp0 - w.plateCount();
  ok['10 wreck salvage takes a real module (k plates off the wreck, all accounted for)'] = k >= 1 && (present(mine()) - pp0) + (g.plates.count - gr0) === k;
  // ---- 11 repair (hold E): frame + attached plates only, never a new plate
  p.durability = 40; const pp1 = present(mine()); const sc0 = w.scrap;
  if (p.menu) { key('Escape', true); S(1); key('Escape', false); S(1); }
  // (salvaged plates were put down on the near side: stand on the far side and point at the wreck)
  g.debugTeleport(w.pos.x + 1.6, w.pos.z); S(1); aimAt(w.pos); S(2);
  r.repairTarget = p.interactTarget()?.kind;
  key('KeyE', true); S(150); key('KeyE', false); S(2);
  r.repair = { scrap: [sc0, w.scrap], frame: Math.round(p.durability), plates: [pp1, present(mine())] };
  ok['11 repair: frame up, no plate created'] = p.durability > 40 && present(mine()) === pp1;
  // ---- 12 own plates fall and can be taken back
  p.rig.armor.setCoverage(1); S(2); const own0 = present(mine()); const gb = g.plates.count; const lid = g.plates.lastId;
  p.durability = 999;
  for (let i = 0; i < 40 && present(mine()) > own0 - 2; i++) { p.takeDamage(5, new THREE_V(-1, 0, 0), 0, null, { kind: 'bullet' }); S(8); }
  S(300); // (debris rests after <= 4 s)
  const lost = own0 - present(mine());
  // (the plates that just fell off us: may be salvaged donor plates of any tier)
  const fresh = g.plates.list().filter((x) => x.id > lid);
  const myPlate = fresh.find((x) => p.rig.armor.attachPlan(x.zone, x.tagId, x.module)?.mode === 'empty' && !g.wrecks.nearest(x.pos, 2.5)) ?? fresh[0];
  let back = false;
  let ownT = null;
  if (myPlate) { g.debugTeleport(myPlate.pos.x - 0.3, myPlate.pos.z); S(1); aimAt(myPlate.pos); S(2); const c0 = present(mine()); const it = p.interactTarget(); ownT = it ? (it.kind === 'plate' ? (it.plate === myPlate ? 'same' : 'other-plate') + ':' + JSON.stringify(p.rig.armor.attachPlan(it.plate.zone, it.plate.tagId)) : it.kind) : null; if (it?.kind === 'plate') { tapE(); S(40); } back = present(mine()) === c0 + 1; }
  r.own = { lost, groundAdded: g.plates.count - gb, retaken: back, target: ownT, plate: myPlate && [myPlate.pos.x, myPlate.pos.y, myPlate.pos.z].map((v) => +v.toFixed(2)), me: [p.pos.x, p.pos.z].map((v) => +v.toFixed(2)), all: g.plates.list().map((x) => [x.look?.tier, +x.pos.x.toFixed(1), +x.pos.y.toFixed(2), +x.pos.z.toFixed(1)]) };
  ok['12 own plates drop and can be re-attached'] = lost >= 1 && back;
  // ---- 13 no duplication: plates on robots + ground are conserved through take / salvage
  const total = () => present(mine()) + g.plates.count + w.plateCount() + g.plates.inFlight();
  const t0 = total();
  const gp2 = g.plates.nearest(p.pos, 30); if (gp2) { g.debugTeleport(gp2.pos.x - 0.7, gp2.pos.z); S(2); tapE(); S(5); tapE(); S(20); }
  const tMid = total(); S(240);
  const t1 = total();
  r.conserve = [t0, tMid, t1];
  ok['13 no duplication (total plates conserved)'] = t0 === t1 && t0 === tMid;
  r.errors = errors;
  return { r, ok };
})()`;

let failed = false;
try {
  const { url } = await devServer({ log: (...a) => console.log('[smoke:armor]', ...a) });
  const b = await launch({ width: 1280, height: 720, log: (...a) => console.log('[smoke:armor]', ...a) });
  await open(b.cdp, url);
  const res = await b.cdp.evaluate(PAGE.replaceAll('THREE_V', 'g.player.pos.constructor'), 300000);
  console.log(JSON.stringify(res.r));
  for (const [k, v] of Object.entries(res.ok)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed = true; }
  if (res.r.errors.length) { console.log('page errors:', res.r.errors); failed = true; }
  console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
} catch (e) {
  failed = true;
  console.error('[smoke:armor] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
