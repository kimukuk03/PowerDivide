#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 9 smoke test (cutscene flow). `npm run smoke:p9`
 * Real game (campaign), frames driven with a fake clock (cutscenes run in frame(), real time).
 * One browser (GPU first), own Vite server (or PD_URL); everything started here is stopped at the end.
 * Checks: opening plays on a new campaign, skip by holding Space -> one-arm start state + HUD back,
 * opening runs to its end by itself, midboss cutscene on arena entry -> fight active, checkpoint retry
 * does not replay it, sovereign entrance -> her intro done and fight on, ending after her death ->
 * refinery stopped, player disarmed with two arms -> clear screen, ending skip, no runtime errors.
 * Prints one JSON line + PASS/FAIL list. Exit code 1 on any failure.
 */
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';

const PAGE = String.raw`(async () => {
  const g = window.__game;
  window.requestAnimationFrame = () => 0; // we drive the frames
  let T = 1000;
  const F = (sec, until) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { T += 1000 / 30; g.frame(T); if (until && until()) return i / 30; } return sec; };
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const hold = (code, on) => { if (on) g.input.keys.add(code); else g.input.keys.delete(code); };
  const r = {}; const ok = {};
  const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  const oe = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ')); oe(...a); };
  const C = g.cine, B = g.bosses;

  // =================================================================== 1-2 opening + skip
  g.beginRun('campaign');
  F(0.5);
  r.open0 = { active: C.active, id: C.id, cineClass: document.body.classList.contains('cine-on') };
  ok['1 a new campaign starts with the opening cutscene (HUD hidden)'] = C.active && C.id === 'opening' && r.open0.cineClass;
  F(3);
  hold('Space', true); F(1.2); hold('Space', false); F(0.3);
  const p = g.player;
  r.skip = { active: C.active, armL: p.loadout.armL, armR: p.loadout.armR, visible: p.rig.root.visible, cineClass: document.body.classList.contains('cine-on'), state: g.state, pos: [+p.pos.x.toFixed(1), +p.pos.z.toFixed(1)] };
  ok['2 holding Space skips it: normal play, one-arm start, player visible, HUD back'] = !C.active && g.state === 'playing' && !!p.loadout.armL && !p.loadout.armR && p.rig.root.visible && !r.skip.cineClass;

  // =================================================================== 3 opening plays to its end by itself
  C.unsee('opening'); C.play('opening');
  const dOpen = F(120, () => !C.active);
  r.openFull = { seconds: +dOpen.toFixed(1), active: C.active, armR: p.loadout.armR, visible: p.rig.root.visible };
  ok['3 the opening ends by itself (20-90 s) and leaves the start state intact'] = !C.active && dOpen > 20 && dOpen < 90 && !p.loadout.armR && p.rig.root.visible;

  // =================================================================== 4-5 midboss cutscene, checkpoint retry
  g.debug.invincible = true; g.debug.infiniteBattery = true;
  g.debugTeleport(0, 33); S(10);
  g.debugTeleport(0, 25); S(30);
  F(0.2);
  r.mid = { active: C.active, id: C.id };
  const dMid = F(30, () => !C.active);
  S(30);
  r.mid.seconds = +dMid.toFixed(1); r.mid.bossActive = B.purge?.brain?.isActive; r.mid.clip = B.purge?.rig.clip?.name ?? null;
  ok['4 entering the mid-boss arena plays the recognition cutscene, then the fight is on'] = r.mid.id === 'midboss' && !C.active && dMid < 15 && r.mid.bossActive;
  g.debug.invincible = false;
  p['iFrames'] = 0; p.takeDamage(99999, p.pos.clone().set(0, 0, 1), 0, null, { pierce: 1 });
  S(100);
  g.retryCheckpoint(); S(30); F(0.5);
  r.retry = { state: g.state, cine: C.active };
  ok['5 a checkpoint retry does not replay the cutscene'] = g.state === 'playing' && !C.active;

  // =================================================================== 6 sovereign entrance
  g.debug.invincible = true;
  B.debugKill('purge'); S(30);
  B.debugGoto('sovereign'); S(20); g.debugTeleport(0, -125); S(5); F(0.3);
  r.sov = { active: C.active, id: C.id };
  const dSov = F(40, () => !C.active);
  const sb = B.sovereign?.brain;
  F(3);
  r.sov.seconds = +dSov.toFixed(1); r.sov.intro = sb?.intro; r.sov.alive = B.sovereign?.alive;
  ok['6 the sovereign entrance cutscene plays (<= 20 s) and the fight starts after it'] = r.sov.id === 'sovereign' && dSov <= 20 && (sb?.intro === 'done' || sb?.intro === 'descend');

  // =================================================================== 7-8 ending (natural run), clear
  const lastPlate = g.plates.lastId;
  B.debugKill('sovereign');
  let t0 = 0; for (; t0 < 600 && !C.active; t0++) S(1);
  F(0.2);
  r.end = { started: C.active, id: C.id, afterSteps: t0 };
  const dEnd = F(180, () => !C.active);
  F(1);
  r.end.seconds = +dEnd.toFixed(1); r.end.state = g.state;
  r.end.loadout = { ...p.loadout };
  r.end.wreck = g.wrecks.list.some((w) => w.typeId === 'sovereign' || w.rig?.look?.body === 'sovereign');
  ok['7 the ending plays after the final boss falls and ends by itself'] = r.end.id === 'ending' && !C.active && dEnd > 20 && dEnd < 170;
  ok['8 after the ending: clear screen, player has both arms and no heavy weapon / back weapon'] = g.state === 'cleared' && !!p.loadout.armL && !!p.loadout.armR && !p.loadout.extra
    && !['hammer_arm', 'purge_hammer', 'purge_gun', 'blaster_arm'].includes(p.loadout.armL) && !['hammer_arm', 'purge_hammer', 'purge_gun', 'blaster_arm'].includes(p.loadout.armR);

  // =================================================================== 9 ending skip (fresh run)
  g.beginRun('campaign'); F(0.3); hold('Space', true); F(1.2); hold('Space', false);
  B.debugGoto('sovereign'); S(20); g.debugTeleport(0, -125); S(5); F(0.3); hold('Space', true); F(1.2); hold('Space', false); F(0.5);
  const sb2 = B.sovereign?.brain;
  r.sovSkip = { intro: sb2?.intro, cine: C.active };
  B.debugKill('sovereign');
  for (let i = 0; i < 600 && !C.active; i++) S(1);
  F(2); hold('Space', true); F(1.2); hold('Space', false); F(0.5);
  for (let i = 0; i < 30; i++) S(1);
  r.endSkip = { state: g.state, cine: C.active, armL: p.loadout.armL, armR: p.loadout.armR, extra: p.loadout.extra };
  ok['9 skipping the sovereign entrance / ending leaves a correct state (fight on / cleared + disarmed)'] = (sb2?.intro === 'done' || sb2?.intro === 'descend') && g.state === 'cleared' && !!p.loadout.armL && !!p.loadout.armR;

  r.errors = errors.slice(0, 10);
  ok['10 no runtime errors'] = errors.length === 0;
  return { r, ok };
})()`;

let failed = false;
try {
  const log = (...a) => console.log('[smoke:p9]', ...a);
  const { url } = await devServer({ log });
  const b = await launch({ width: 1280, height: 720, log });
  await open(b.cdp, url);
  const res = await b.cdp.evaluate(PAGE, 1500000);
  console.log(JSON.stringify(res.r));
  for (const [k, v] of Object.entries(res.ok)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed = true; }
  console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
} catch (e) {
  failed = true;
  console.error('[smoke:p9] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
