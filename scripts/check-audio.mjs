#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 10A sound check. `node scripts/check-audio.mjs` (add `--wav` to also render review WAVs
 * into review-out/agentC/: music tracks, region beds, the main sfx; for listening only).
 * One browser through the shared harness (GPU first, global lock, own cleanup). Frames are driven with
 * a fake clock like smoke-p9. Audio is unlocked by a real (CDP) click, as a player's first click would.
 * Headless output is muted: this checks the GRAPH (tracks, voices, loops, bus gains), not how it sounds.
 * Checks: title ambience, campaign region beds, boss tracks, pause / resume, game over + checkpoint
 * retry, restart, opening cue (calm music -> hard cut at the hammer), cutscene skip, chassis loop,
 * volume sliders -> bus gains; at every point exactly <= 1 music voice + <= 1 ambience voice and no
 * growth of looping nodes. Exit code 1 on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import { launch, devServer, open, cleanupAll, ROOT } from './lib/harness.mjs';

const WAV = process.argv.includes('--wav');

const PAGE = String.raw`(async () => {
  const g = window.__game, a = g.audio, m = a.music, C = g.cine, B = g.bosses;
  window.requestAnimationFrame = () => 0;
  let T = 1000;
  const F = (sec, until) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { T += 1000 / 30; g.frame(T); if (until && until()) return i / 30; } return sec; };
  const S = (n) => { for (let i = 0; i < n; i++) { g.step(1/60); g.input.endStep(); } };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const hold = (code, on) => { if (on) g.input.keys.add(code); else g.input.keys.delete(code); };
  const key = (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code }));
  const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
  const oe = console.error; console.error = (...x) => { errors.push(x.map(String).join(' ')); oe(...x); };
  const snap = () => { const v = m.voices; return { music: m.current, amb: m.currentAmb, cine: m.cine ?? null, vMusic: v.music, vAmb: v.amb, fading: v.fading, loops: v.loops, starts: m.debug.starts, loco: a.loops.count, locoOn: a.loops.current, paused: a.paused }; };
  const one = (s) => s.vMusic <= 1 && s.vAmb <= 1 && (s.music === 'none') === (s.vMusic === 0);
  const r = {}, ok = {};

  r.ctx = a.context ? a.context.state : 'none';
  ok['1 a first click unlocks audio (context created)'] = a.ready;
  F(0.5);
  r.title = snap();
  ok['2 title: slum ambience, no music'] = r.title.amb === 'slum' && r.title.music === 'none' && one(r.title);

  // ---- volume sliders -> bus gains (squared curve)
  const vol0 = { ...a.volumes };
  a.setVolume('master', 1); a.setVolume('sfx', 0.5); a.setVolume('music', 0.5);
  r.gains = { master: a.busGain('master'), sfx: a.busGain('sfx'), music: a.busGain('music') };
  const slider = document.getElementById('vol-music');
  slider.value = '100'; slider.dispatchEvent(new Event('input'));
  r.gains.musicSlider = a.busGain('music');
  r.stored = JSON.parse(localStorage.getItem('pd.audio.v1') || '{}');
  ok['3 volume setters change the bus gains and persist'] = Math.abs(r.gains.master - 1) < 1e-3 && Math.abs(r.gains.sfx - 0.25) < 1e-3 && Math.abs(r.gains.music - 0.25) < 1e-3
    && Math.abs(r.gains.musicSlider - 1) < 1e-3 && r.stored.music === 1;
  for (const k of ['master', 'sfx', 'music']) a.setVolume(k, vol0[k]);

  // ---- campaign (no cutscenes): regions
  g.debug.noCine = true; g.debug.invincible = true; g.debug.infiniteBattery = true;
  g.beginRun('campaign'); F(1);
  r.reg = { slum: snap() };
  for (const [k, z] of [['industrial', 45], ['upper', -40], ['sanctum', -110]]) { g.debugTeleport(0, z); F(0.4); r.reg[k] = snap(); }
  g.debugTeleport(0, 230); F(0.4); r.reg.back = snap();
  ok['4 region ambience follows the player (slum / industrial / upper / sanctum), no region music'] =
    r.reg.slum.amb === 'slum' && r.reg.industrial.amb === 'industrial' && r.reg.upper.amb === 'upper' && r.reg.sanctum.amb === 'sanctum' && r.reg.back.amb === 'slum'
    && Object.values(r.reg).every((s) => s.music === 'none' && one(s));

  // ---- chassis loop: wheels while moving, built once
  const p = g.player;
  const legs0 = p.loadout.legs;
  p.loadout.legs = 'legs_wheeled'; p.rig.setPart('legs', 'legs_wheeled');
  hold('KeyD', true); F(1); r.loco = snap(); hold('KeyD', false);
  p.loadout.legs = legs0; p.rig.setPart('legs', legs0); F(0.3);
  r.locoAfter = snap();
  ok['5 wheels loop plays while driving, one graph, silent again on legs'] = r.loco.locoOn === 'wheeled' && r.loco.loco === 1 && r.locoAfter.locoOn === null && r.locoAfter.loco === 1;

  // ---- mid boss
  g.debugTeleport(0, 33); S(10); g.debugTeleport(0, 25); S(30); F(0.5);
  r.purge = snap();
  ok['6 Purge Captain fight -> captain track, one music voice'] = r.purge.music === 'captain' && r.purge.music !== 'none' && one(r.purge);

  // ---- pause / resume ([P])
  const starts0 = m.debug.starts;
  key('KeyP'); F(0.5);
  r.pause = { ...snap(), gamePaused: g.paused, panel: !document.getElementById('settings').classList.contains('hidden'), sfxBus: a.busGain('sfx') };
  key('KeyP'); F(0.5);
  r.resume = { ...snap(), gamePaused: g.paused };
  ok['7 pause: game halted, world sounds ducked, same captain track; resume: no restart / duplicate'] =
    r.pause.gamePaused && r.pause.paused && r.pause.panel && r.pause.music === 'captain' && one(r.pause)
    && !r.resume.gamePaused && !r.resume.paused && r.resume.music === 'captain' && m.debug.starts === starts0 && one(r.resume);

  // ---- game over -> checkpoint retry
  g.debug.invincible = false; p.iFrames = 0;
  p.takeDamage(99999, p.pos.clone().set(0, 0, 1), 0, null, { pierce: 1 });
  S(100); F(0.5);
  r.over = snap(); r.over.state = g.state;
  g.retryCheckpoint(); S(40); F(0.5);
  r.retry = snap(); r.retry.state = g.state;
  g.debug.invincible = true;
  ok['8 game over stops the boss track; checkpoint retry brings back exactly one'] = r.over.state === 'gameover' && r.over.music === 'none' && one(r.over)
    && r.retry.state === 'playing' && one(r.retry);

  // ---- sovereign
  B.debugKill('purge'); S(30);
  B.debugGoto('sovereign'); S(20); g.debugTeleport(0, -125); S(20); F(1);
  r.sov = snap();
  ok['9 Sovereign fight -> sovereign track (different from the captain), sanctum bed'] = r.sov.music === 'sovereign' && r.sov.amb === 'sanctum' && one(r.sov);

  // ---- restart (title -> new run)
  g.toTitle(); F(0.5); g.beginRun('campaign'); F(0.5);
  r.restart = snap();
  ok['10 restart: no music, slum bed, one of each at most'] = r.restart.music === 'none' && r.restart.amb === 'slum' && one(r.restart);

  // ---- opening cue: calm music, hard cut at the hammer; skip
  g.debug.noCine = false;
  C.unsee('opening'); C.play('opening'); F(5);
  r.open = snap();
  F(17.5); // past the hammer impact (21.3 s)
  r.openCut = snap();
  hold('Space', true); F(1.2); hold('Space', false); F(0.5);
  r.skip = { ...snap(), cineActive: C.active };
  ok['11 opening: calm "opening" track, CUT (none) at the hammer strike'] = r.open.music === 'opening' && r.open.cine === 'opening' && r.openCut.music === 'none' && r.openCut.cine === 'none';
  ok['12 cutscene skip drops the override; gameplay choice (none) again, one voice max'] = !r.skip.cineActive && r.skip.cine === null && r.skip.music === 'none' && one(r.skip);

  // ---- fade-outs are really released (real audio time has to pass)
  await wait(3200); F(0.2);
  r.settled = snap();
  r.ctxTime = a.context.currentTime;
  ok['13 after the fades: nothing left fading, loops = the one ambience bed'] = a.context.state !== 'running' || (r.settled.fading === 0 && r.settled.loops === r.title.loops);
  ok['14 chassis loops never duplicated (<= 3 graphs)'] = a.loops.count <= 3;
  r.played = a.stats.played; r.limited = a.stats.limited;
  r.errors = errors.slice(0, 8);
  ok['15 no runtime errors'] = errors.length === 0;
  return { r, ok };
})()`;

const ENC = String.raw`window.__enc = (f) => { const b = new Int16Array(f.length); let pk = 0; for (const v of f) pk = Math.max(pk, Math.abs(v)); const k = pk > 0.99 ? 0.99 / pk : 1; for (let i = 0; i < f.length; i++) b[i] = Math.max(-1, Math.min(1, f[i] * k)) * 32767; let s = ''; const u = new Uint8Array(b.buffer); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }; 1`;
/** [file name, JS expression returning samples] -- rendered one per call (small CDP messages). */
const RENDERS = [
  ...[['opening', 28], ['ending', 32], ['captain', 20], ['sovereign', 26]].map(([id, sec]) => [`music_${id}`, `__game.audio.constructor.renderPiece('music', '${id}', ${sec})`]),
  ...['slum', 'industrial', 'upper', 'sanctum'].map((id) => [`amb_${id}`, `__game.audio.constructor.renderPiece('amb', '${id}', 16)`]),
  ...['rivetShot', 'mgShot', 'cannonShot', 'hammerSwing', 'hammerHit', 'slamGround', 'beamCharge', 'beamRelease', 'harpoon', 'cableLink', 'reel', 'block', 'overheat',
    'armorHit', 'frameHit', 'plateFall', 'heavyFall', 'plateFit', 'weld', 'servo', 'stepLight', 'stepMid', 'stepHeavy'].map((n) => [`sfx_${n}`, `__game.audio.constructor.renderOffline('${n}')`]),
];

function wav(b64, rate = 22050) {
  const pcm = Buffer.from(b64, 'base64');
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

let failed = false;
try {
  const log = (...a) => console.log('[check:audio]', ...a);
  const { url } = await devServer({ log });
  const b = await launch({ width: 1280, height: 720, log });
  await open(b.cdp, url);
  // a real user gesture (autoplay rule): click on the title backdrop
  for (const type of ['mousePressed', 'mouseReleased']) await b.cdp.send('Input.dispatchMouseEvent', { type, x: 20, y: 20, button: 'left', clickCount: 1 });
  const res = await b.cdp.evaluate(PAGE, 600000);
  console.log(JSON.stringify(res.r));
  for (const [k, v] of Object.entries(res.ok)) { console.log(`${v ? 'PASS' : 'FAIL'}  ${k}`); if (!v) failed = true; }
  if (WAV) {
    const dir = path.join(ROOT, 'review-out', 'agentC');
    fs.mkdirSync(dir, { recursive: true });
    await b.cdp.evaluate(ENC);
    for (const [name, expr] of RENDERS) fs.writeFileSync(path.join(dir, `${name}.wav`), wav(await b.cdp.evaluate(`(async () => window.__enc(await ${expr}))()`, 300000)));
    log(`wrote ${RENDERS.length} WAVs to ${dir}`);
  }
  console.log(`renderer: ${b.renderer} (${b.gpu ? 'hardware' : 'software'})`);
} catch (e) {
  failed = true;
  console.error('[check:audio] FAILED:', e.message);
} finally {
  await cleanupAll();
}
process.exit(failed ? 1 : 0);
