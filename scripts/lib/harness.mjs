/**
 * POWER DIVIDE — shared test-browser / dev-server harness (Phase 6.2).
 *
 * - GPU first: headless Chrome is started with hardware ANGLE (D3D11). The real WebGL renderer
 *   string is read back; only if it is a software renderer (or WebGL is missing) do we fall back to
 *   SwiftShader, and only when allowed (`software: 'fallback'`, the default) or forced
 *   (`software: 'force'` / env PD_SOFTWARE_GL=1). Every result carries `renderer` + `gpu: boolean`
 *   so software numbers are never reported as GPU numbers.
 * - Ownership: a Vite server / browser is stopped at exit ONLY if this process started it. An
 *   existing server passed via `url` (or env PD_URL) is reused and left running.
 * - Cleanup runs on success, failure, exception, timeout, Ctrl+C: own browser process TREE
 *   (taskkill /T on our PID only — never by image name), temp profile folder, own Vite server.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const BROWSERS = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function withTimeout(p, ms, what) {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`timeout (${ms} ms): ${what}`)), ms); })]).finally(() => clearTimeout(t));
}
export function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.unref();
    s.on('error', rej);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); });
  });
}

// ------------------------------------------------------------------ cleanup registry
const cleanups = [];
let cleaned = false;
export function onCleanup(f) { cleanups.push(f); }
export async function cleanupAll() {
  if (cleaned) return;
  cleaned = true;
  for (const f of cleanups.reverse()) {
    try { await f(); } catch (e) { console.warn('[harness] cleanup:', e.message); }
  }
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanupAll().finally(() => process.exit(130)); });
process.on('uncaughtException', (e) => { console.error(e); cleanupAll().finally(() => process.exit(1)); });
process.on('unhandledRejection', (e) => { console.error(e); cleanupAll().finally(() => process.exit(1)); });

/** Kills a process tree WE started (by PID only). */
function killTree(proc) {
  if (!proc || proc.exitCode !== null || proc.pid === undefined) return;
  try { execFileSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { try { proc.kill(); } catch { /* gone */ } }
}

// ------------------------------------------------------------------ Vite
/**
 * Returns { url, owned }. Reuses `url` / env PD_URL if given (never stopped by us); otherwise
 * starts Vite programmatically on a free port inside this process and closes it at cleanup.
 */
export async function devServer({ url = process.env.PD_URL, root = ROOT, log = () => {} } = {}) {
  if (url) {
    const ok = await fetch(url).then((r) => r.ok).catch(() => false);
    if (!ok) throw new Error(`given server not reachable: ${url}`);
    log(`reusing server ${url} (not ours: left running)`);
    return { url, owned: false };
  }
  const { createServer } = await import(pathToVite(root));
  const port = await freePort();
  const server = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'error', server: { port, strictPort: true, host: '127.0.0.1' } });
  await server.listen();
  onCleanup(() => server.close());
  const u = `http://127.0.0.1:${port}/`;
  log(`vite (ours, closed at exit): ${u}`);
  return { url: u, owned: true, server };
}
function pathToVite(root) {
  const p = path.join(root, 'node_modules', 'vite', 'dist', 'node', 'index.js');
  return 'file:///' + p.replace(/\\/g, '/');
}

// ------------------------------------------------------------------ CDP
export class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map(); this.listeners = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.rej(new Error(`${p.method}: ${msg.error.message}`)); else p.res(msg.result);
      } else for (const f of this.listeners.get(msg.method) ?? []) f(msg.params);
    };
    ws.onclose = () => { for (const p of this.pending.values()) p.rej(new Error('browser connection closed')); this.pending.clear(); };
  }
  static connect(url) {
    return new Promise((res, rej) => { const ws = new WebSocket(url); ws.onopen = () => res(new Cdp(ws)); ws.onerror = () => rej(new Error(`cannot connect to ${url}`)); });
  }
  send(method, params = {}, timeout = 30000) {
    const id = ++this.id;
    const p = new Promise((res, rej) => this.pending.set(id, { res, rej, method }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return withTimeout(p, timeout, method);
  }
  on(method, f) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(f);
    return () => { const l = this.listeners.get(method); l.splice(l.indexOf(f), 1); };
  }
  once(method, timeout, what) {
    let off;
    return withTimeout(new Promise((res) => { off = this.on(method, (p) => { off(); res(p); }); }), timeout, what).finally(() => off?.());
  }
  async evaluate(expr, timeout = 120000) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, timeout);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  close() { try { this.ws.close(); } catch { /* gone */ } }
}

const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'];
const SOFT_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];

async function startBrowser(exe, { width, height, software, log }) {
  const port = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-chrome-test-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, '--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    ...(software ? SOFT_ARGS : GPU_ARGS),
    `--window-size=${width},${height}`, '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
  ];
  const proc = spawn(exe, args, { stdio: 'ignore', windowsHide: true });
  const exited = new Promise((res) => proc.once('exit', res));
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    killTree(proc);
    await Promise.race([exited, sleep(3000)]);
    for (let i = 0; i < 6; i++) { try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(500); } }
  };
  onCleanup(stop);
  let pageWs = null;
  const t0 = Date.now();
  while (!pageWs) {
    if (Date.now() - t0 > 20000) { await stop(); throw new Error('browser did not open its DevTools port in 20 s'); }
    if (proc.exitCode !== null) { await stop(); throw new Error(`browser exited early (code ${proc.exitCode})`); }
    try { pageWs = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')?.webSocketDebuggerUrl ?? null; } catch { /* not up */ }
    if (!pageWs) await sleep(250);
  }
  const cdp = await Cdp.connect(pageWs);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  log(`browser pid ${proc.pid} (${software ? 'SOFTWARE SwiftShader' : 'GPU requested'}), profile ${profile}`);
  return { cdp, proc, stop };
}

const RENDERER_JS = `(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2') || c.getContext('webgl');
  if (!gl) return 'none'; const e = gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); })()`;
export const isSoftwareRenderer = (r) => !r || r === 'none' || /swiftshader|llvmpipe|software|basic render/i.test(r);

/**
 * Launches a headless browser. GPU first; returns { cdp, renderer, gpu, stop }.
 * software: 'fallback' (default) | 'never' | 'force'.
 */
/**
 * Phase 7: machine-wide browser lock (os.tmpdir()/pd-browser.lock holding the owner PID). Heavy
 * browser tests from parallel agents / worktrees therefore always run one after another. A lock
 * whose PID is no longer alive is taken over. Released at cleanup.
 */
const LOCK = path.join(os.tmpdir(), 'pd-browser.lock');
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
async function acquireBrowserLock(log) {
  const t0 = Date.now();
  let said = false;
  for (;;) {
    try {
      fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
      onCleanup(() => { try { if (fs.readFileSync(LOCK, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK); } catch { /* gone */ } });
      return;
    } catch {
      let owner = 0;
      try { owner = +fs.readFileSync(LOCK, 'utf8'); } catch { continue; }
      if (!owner || owner === process.pid || !pidAlive(owner)) { try { fs.unlinkSync(LOCK); } catch { /* raced */ } continue; }
      if (!said) { log(`waiting for another test browser (pid ${owner}) to finish — browser tests run one at a time`); said = true; }
      if (Date.now() - t0 > 30 * 60 * 1000) throw new Error('browser lock: waited 30 min');
      await sleep(2000);
    }
  }
}

export async function launch({ width = 1600, height = 900, software = process.env.PD_SOFTWARE_GL === '1' ? 'force' : 'fallback', log = console.log } = {}) {
  const exe = BROWSERS.find((p) => fs.existsSync(p));
  if (!exe) throw new Error('Chrome / Edge not found');
  await acquireBrowserLock(log);
  if (software !== 'force') {
    const b = await startBrowser(exe, { width, height, software: false, log });
    const renderer = await b.cdp.evaluate(RENDERER_JS).catch(() => 'none');
    if (!isSoftwareRenderer(renderer)) { log(`WebGL renderer: ${renderer} (hardware)`); return { ...b, renderer, gpu: true }; }
    log(`WebGL renderer: ${renderer} — no hardware acceleration in this browser`);
    await b.stop();
    if (software === 'never') throw new Error('hardware WebGL not available');
    log('falling back to SOFTWARE rendering (SwiftShader) explicitly — numbers are NOT GPU numbers');
  }
  const b = await startBrowser(exe, { width, height, software: true, log });
  const renderer = await b.cdp.evaluate(RENDERER_JS).catch(() => 'none');
  log(`WebGL renderer: ${renderer} (software)`);
  return { ...b, renderer, gpu: false };
}

/** Navigates and waits for `cond` (JS expression) to become truthy. */
export async function open(cdp, url, cond = '!!window.__game', timeoutMs = 30000) {
  await cdp.send('Page.navigate', { url });
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (await cdp.evaluate(cond).catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`page not ready: ${url}`);
}
