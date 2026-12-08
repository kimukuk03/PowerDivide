#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 7 smoke test. `npm run smoke:p7`
 * Real game, test map, fixed steps, real [E] key events. One browser (GPU first), own Vite server
 * (or PD_URL); everything this script started is stopped at the end (scripts/lib/harness.mjs).
 * Checks: social roles (civilians never attack, panic + cower, thug warning then attack, raider
 * attacks, vigilante protects), [E] hold chain salvage (empty slots only, no replace, no duplicate,
 * stops on release), part armour inheritance (eject + reinstall keeps plates), NPC ground-plate salvage.
 * Prints one JSON line + PASS/FAIL list. Exit code 1 on any failure.
 */
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';

const PAGE = String.raw`(async () => {
  const g = window.__game;
  window.requestAnimationFrame = () => 0; // we drive the simulation
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
  const tap = (code) => { key(code, true); S(2); key(code, false); S(2); };
  const aimAt = (v) => { const q = g.aimPoint.clone().set(v.x, 0, v.z).project(g.camera.camera); g.input.mouseNdc.set(q.x, q.y); };
  const r = {}; const ok = {};
  const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
  g.beginRun('test'); g.debug.infiniteBattery = true;
  const p = g.player;
  const clearAt = (x, z, R) => [...g.terrain.boxes].every((b) => Math.max(b.minX - x, 0, x - b.maxX) ** 2 + Math.max(b.minZ - z, 0, z - b.maxZ) ** 2 > R * R);
  const opens = []; for (let rr = 0; rr < 140 && opens.length < 6; rr += 3) for (let a = 0; a < 6.28 && opens.length < 6; a += 0.25) { const x = rr * Math.cos(a), z = rr * Math.sin(a); if (clearAt(x, z, 14) && opens.every((o) => Math.hypot(o[0] - x, o[1] - z) > 45)) opens.push([x, z]); }
  const st = (e) => e.statusInfo();
  const killOthers = () => { for (const e of g.enemies) if (e.alive) { e.alive = false; e.rig.root.visible = false; } };
  const mine = () => p.rig.armor.debugPlates();
  const present = (l) => l.filter((x) => x.present).length;
  killOthers(); S(2);

  // =================================================================== 1 civilians never attack the player
  let O = opens[0];
  g.debugTeleport(O[0], O[1]); S(5);
  const d0 = p.durability;
  const res = [0, 1, 2].map((i) => g.spawnDebugEnemy('resident', O[0] + 3 + i, O[1] + (i - 1) * 2));
  const mech = g.spawnDebugEnemy('mechanic', O[0] - 3, O[1] + 1);
  let engagedT = 0;
  for (let i = 0; i < 8 * 60; i++) { S(1); for (const e of [...res, mech]) if (st(e).targetIsPlayer) engagedT++; }
  r.civil = { engagedFrames: engagedT, frameLoss: d0 - p.durability, states: [...res, mech].map((e) => st(e).state) };
  ok['1 residents / mechanics never attack the player (8 s up close)'] = engagedT === 0 && p.durability >= d0;
  // =================================================================== 2 panic: combat noise nearby -> flee then cower
  g.emitNoise(new THREE_V(O[0] + 4, 0, O[1]), 'explosion', null);
  S(30); const st1 = res.map((e) => st(e).state);
  S(5 * 60); const st2 = res.map((e) => st(e).state);
  r.panic = { after05s: st1, after55s: st2 };
  ok['2 civilians flee / cower from a fight nearby (no fighting back)'] = st1.some((s) => s === 'flee' || s === 'cower') && [...st1, ...st2].every((s) => s !== 'fight' && s !== 'hunt');
  // =================================================================== 3 hurt by the player: run, vigilante steps in
  for (const e of [...res, mech]) { e.alive = false; e.rig.root.visible = false; }
  S(2);
  const vic = g.spawnDebugEnemy('resident', O[0] + 3, O[1]);
  const vig = g.spawnDebugEnemy('vigilante', O[0] - 8, O[1] + 6);
  S(30);
  vic.takeDamage(4, new THREE_V(1, 0, 0), 0, p, { kind: 'bullet' });
  S(60);
  r.hurt = { victim: st(vic).state, victimAtPlayer: st(vic).targetIsPlayer, vigilante: st(vig).state, vigilanteAtPlayer: st(vig).targetIsPlayer };
  ok['3 hurt resident runs (does not fight back)'] = st(vic).state === 'flee' && !st(vic).targetIsPlayer;
  ok['4 vigilante protects it (goes for the attacker)'] = st(vig).targetIsPlayer;
  vic.alive = false; vic.rig.root.visible = false; vig.alive = false; vig.rig.root.visible = false;
  // =================================================================== 5 thug: warning first, then attack if the player stays
  O = opens[1]; g.debugTeleport(O[0], O[1]); S(10);
  const thug = g.spawnDebugEnemy('thug', O[0] + 6, O[1]);
  let warnSeen = false, attackT = null;
  for (let i = 0; i < 6 * 60; i++) { S(1); const s = st(thug); if (s.state === 'warn') warnSeen = true; if (attackT === null && s.targetIsPlayer) attackT = i / 60; p.pos.set(O[0], 0, O[1]); }
  r.thug = { warnSeen, attackT };
  ok['5 thug warns before attacking'] = warnSeen && attackT !== null && attackT >= 1.0;
  thug.alive = false; thug.rig.root.visible = false;
  // thug warning cancelled when the player backs off
  const thug2 = g.spawnDebugEnemy('thug', O[0] + 6, O[1] + 3);
  let warned = false; for (let i = 0; i < 3 * 60 && !warned; i++) { S(1); p.pos.set(O[0], 0, O[1]); warned = st(thug2).state === 'warn'; }
  g.debugTeleport(O[0] - 30, O[1]); S(4 * 60);
  r.thugCancel = { warned, after: st(thug2).state, atPlayer: st(thug2).targetIsPlayer };
  ok['6 backing off cancels the thug warning (no attack)'] = warned && !st(thug2).targetIsPlayer;
  thug2.alive = false; thug2.rig.root.visible = false;
  // =================================================================== 7 raider role attacks on sight
  g.debugTeleport(O[0], O[1]); S(5);
  const rd = g.spawnDebugEnemy('raider', O[0] + 5, O[1], { role: 'raider' });
  let rdT = null; for (let i = 0; i < 4 * 60 && rdT === null; i++) { S(1); p.pos.set(O[0], 0, O[1]); if (st(rd).targetIsPlayer) rdT = i / 60; }
  r.raider = { attackT: rdT };
  ok['7 raider attacks the player'] = rdT !== null;
  rd.alive = false; rd.rig.root.visible = false;

  // =================================================================== 8-11 [E] hold chain salvage
  g.debug.aiPaused = true;
  O = opens[2]; g.debugTeleport(O[0], O[1]); S(5);
  const donor = g.spawnDebugEnemy('warden', O[0] + 3, O[1]);
  donor.rig.armor.setCoverage(1); S(3);
  const dir = new THREE_V(-1, 0, 0);
  for (let k = 0; k < 4; k++) { const ang = k * Math.PI / 2; const dv = new THREE_V(Math.cos(ang), 0, Math.sin(ang)); for (let i = 0; i < 30; i++) { donor.takeDamage(4, dv, 0, p, { kind: 'bullet' }); S(1); } }
  donor.hp = donor.def.hp; S(300);
  const ground0 = g.plates.count;
  p.rig.armor.setCoverage(0.15); S(2);
  const before = mine(); const pres0 = present(before);
  const keepHp = Object.fromEntries(before.filter((x) => x.present).map((x) => [x.key, x.hp]));
  const fitting = g.plates.list().filter((q) => p.rig.armor.attachPlan(q.zone, q.tagId, q.module)?.mode === 'empty');
  // walk next to the plates, point at one, hold [E]
  const c = g.plates.list().reduce((a, q) => (a.x += q.pos.x / g.plates.count, a.z += q.pos.z / g.plates.count, a), { x: 0, z: 0 });
  const near = g.plates.list().sort((a, b) => Math.hypot(a.pos.x - c.x, a.pos.z - c.z) - Math.hypot(b.pos.x - c.x, b.pos.z - c.z))[0];
  g.debugTeleport(near.pos.x - 0.6, near.pos.z); S(1); aimAt(near.pos); S(2);
  const total0 = present(mine()) + g.plates.count + present(donor.rig.armor.debugPlates()) + g.plates.inFlight();
  // stop on release: a hold released right after the chain started takes at most one plate
  const g1 = g.plates.count;
  key('KeyE', true); S(Math.round(0.34 * 60)); key('KeyE', false); S(90);
  r.release = { ground: [g1, g.plates.count], chaining: p.chaining };
  ok['11 releasing [E] stops the chain'] = g1 - g.plates.count <= 1 && g.plates.count > 0 && !p.chaining;
  aimAt(near.pos); S(1);
  key('KeyE', true); S(30); const midChain = p.chaining; S(150); key('KeyE', false); S(60);
  const after = mine();
  const before2 = before;
  const added = after.filter((x) => x.present && !before.find((b) => b.key === x.key && b.present));
  const replaced = Object.entries(keepHp).filter(([k, hp]) => { const a = after.find((x) => x.key === k); return !a || !a.present || Math.abs(a.hp - hp) > 0.01; });
  const total1 = present(mine()) + g.plates.count + present(donor.rig.armor.debugPlates()) + g.plates.inFlight();
  const keys = after.filter((x) => x.present).map((x) => x.key);
  r.chain = { ground: [ground0, g.plates.count], fittingInReach: fitting.length, added: added.length, replaced: replaced.length, chaining: midChain, total: [total0, total1], ownedAfter: present(after) - pres0 };
  ok['8 [E] hold takes several plates in a row'] = added.length >= 2;
  ok['9 chain only fills empty slots (no plate replaced)'] = replaced.length === 0;
  ok['10 no duplicates (plates conserved, no slot twice)'] = total0 === total1 && new Set(keys).size === keys.length;
  // =================================================================== 12 part armour inheritance (eject + reinstall)
  g.debug.aiPaused = true;
  O = opens[3]; g.debugTeleport(O[0], O[1]); S(5);
  p.rig.armor.setCoverage(1); S(2);
  // damage the left arm's plates a bit (real hits from the left) so the HP is not full
  const armHurt = () => mine().some((x) => x.key.startsWith('armL:') && (!x.present || x.hp < x.hpMax - 0.01)) && mine().some((x) => x.key.startsWith('armL:') && x.present);
  for (let i = 0; i < 80 && !armHurt(); i++) { const a = i * 0.7; p.durability = 999; p.takeDamage(1.5, new THREE_V(Math.cos(a), 0, Math.sin(a)), 0, null, { kind: 'bullet' }); S(8); }
  p.durability = 999;
  const armHurt0 = armHurt();
  const armBefore = mine().filter((x) => x.key.startsWith('armL:')).map((x) => ({ k: x.key, present: x.present, hp: x.hp, donor: x.donor, tier: x.tier }));
  p.eject({ kind: 'part', slot: 'armL' }); S(120);
  const pk = g.pickups.nearestPart(p.pos, 6);
  const ejected = !!pk && !p.loadout.armL;
  if (pk) { g.debugTeleport(pk.group.position.x - 0.5, pk.group.position.z); S(1); aimAt(pk.group.position); S(2); tap('KeyE'); S(2); tap('Digit1'); S(12 * 60); }
  const armAfter = mine().filter((x) => x.key.startsWith('armL:')).map((x) => ({ k: x.key, present: x.present, hp: x.hp, donor: x.donor, tier: x.tier }));
  const same = armBefore.length > 0 && armBefore.length === armAfter.length && armBefore.every((b) => { const a = armAfter.find((x) => x.k === b.k); return a && a.present === b.present && Math.abs(a.hp - b.hp) < 0.05 && a.donor === b.donor && a.tier === b.tier; });
  r.inherit = { ejected, reinstalled: !!p.loadout.armL, before: armBefore, after: armAfter, damaged: armHurt0 };
  ok['12 arm keeps its armour plates through eject + reinstall (HP / gone / donor)'] = armHurt0 && ejected && !!p.loadout.armL && same;

  // =================================================================== 13 NPCs salvage loose plates when safe
  g.debug.aiPaused = false;
  O = opens[4] ?? opens[1]; g.debugTeleport(O[0], O[1]); S(5);
  // plates to salvage: strip a donor far from the player, then remove it
  const d2 = g.spawnDebugEnemy('warden', O[0] + 20, O[1], { faction: 'dummy' });
  d2.rig.armor.setCoverage(1); g.debug.aiPaused = true; S(2);
  for (let k = 0; k < 4; k++) { const ang = k * Math.PI / 2; const dv = new THREE_V(Math.cos(ang), 0, Math.sin(ang)); for (let i = 0; i < 25; i++) { d2.takeDamage(4, dv, 0, null, { kind: 'bullet' }); S(1); } }
  S(300); d2.alive = false; d2.rig.root.visible = false;
  const scav = g.spawnDebugEnemy('resident', O[0] + 22, O[1] + 3, { armor: 0 });
  S(2);
  const sp0 = present(scav.rig.armor.debugPlates()); const gp0 = g.plates.count;
  const tot0 = sp0 + gp0 + g.plates.inFlight();
  g.debug.aiPaused = false;
  let salvT = null; for (let i = 0; i < 40 * 60; i++) { S(1); p.pos.set(O[0] - 10, 0, O[1]); if (salvT === null && present(scav.rig.armor.debugPlates()) > sp0) salvT = i / 60; }
  const sp1 = present(scav.rig.armor.debugPlates());
  const tot1 = sp1 + g.plates.count + g.plates.inFlight();
  r.npcSalvage = { groundBefore: gp0, ground: g.plates.count, residentPlates: [sp0, sp1], firstAt: salvT, total: [tot0, tot1] };
  ok['13 resident salvages loose plates for its empty slots'] = sp1 > sp0 && g.plates.count < gp0;
  ok['14 NPC salvage conserves plates (no duplication)'] = tot0 === tot1;
  // =================================================================== 16 the real slum lives on its own (no player involvement)
  (g.debug.noCine = true, g.beginRun('campaign')); g.debug.aiPaused = false; g.debug.infiniteBattery = false;
  g.debugTeleport(0, 241); S(10);
  g.player.pos.set(48, 0, 248); // corner of the start pocket, away from everyone
  const civ = g.enemies.filter((e) => e.rules.civilian && e.pos.z > 86);
  const civ0 = civ.filter((e) => e.alive).length;
  const counts = {}; for (const e of civ) counts[e.role] = (counts[e.role] || 0) + 1;
  let civAtk = 0;
  const states = {};
  for (let i = 0; i < 90 * 60; i++) {
    S(1);
    g.player.pos.set(48, 0, 248); g.player.durability = Math.max(g.player.durability, 50);
    if (i % 60 === 0) for (const e of civ) if (e.alive) { const s = st(e).state; states[s] = (states[s] || 0) + 1; if (s === 'fight' || s === 'hunt') civAtk++; }
  }
  const civ1 = civ.filter((e) => e.alive).length;
  const dead = civ.filter((e) => !e.alive).map((e) => ({ role: e.role, x: Math.round(e.pos.x), z: Math.round(e.pos.z), bat: +e.battery.toFixed(1), hp: +e.hp.toFixed(1), by: e.lastAttacker ? (e.lastAttacker.isPlayer ? 'player' : e.lastAttacker.role + '/' + e.lastAttacker.faction) : null }));
  r.slum = { dead, civilians: counts, alive: [civ0, civ1], civFightSamples: civAtk, states };
  ok['16 slum 90 s: civilians never pick fights; only raiders (opportunistic) may kill one'] = civAtk === 0 && dead.every((d) => d.by && /^(raider|scavenger)\//.test(d.by)) && civ0 - civ1 <= 3;
  ok['17 slum has daily activity (routine / work states seen)'] = (states.routine || 0) > civ0 * 20;
  r.errors = errors;
  ok['15 no runtime errors'] = errors.length === 0;
  return { r, ok };
})()`;

let failed = false;
try {
  const log = (...a) => console.log('[smoke:p7]', ...a);
  const { url } = await devServer({ log });
  const b = await launch({ width: 1280, height: 720, log });
  await open(b.cdp, url);
  const res = await b.cdp.evaluate(PAGE.replaceAll('THREE_V', 'g.player.pos.constructor'), 600000);
  console.log(JSON.stringify(res.r));
  for (const [k, v] of Object.entries(res.ok)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed = true; }
  console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
} catch (e) {
  failed = true;
  console.error('[smoke:p7] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
