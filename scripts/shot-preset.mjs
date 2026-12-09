#!/usr/bin/env node
// Phase 10A: screenshot art-preview capture presets in the real renderer (GPU first, global lock).
//   node scripts/shot-preset.mjs <outDir> <preset>[@art] [<preset>[@art] ...]
//   e.g. node scripts/shot-preset.mjs review-out/tmp p9a-sheet-warden@p9 p9a-sheet-warden
//   `@p9` = Phase 9 procedural models (?art=p9); `@upper,sovereign` = only those hybrids; none = defaults.
import fs from 'node:fs';
import path from 'node:path';
import { launch, devServer, open, cleanupAll, sleep } from './lib/harness.mjs';
const [outDir, ...items] = process.argv.slice(2);
if (!outDir || !items.length) { console.error('usage: shot-preset.mjs <outDir> <preset>[@art] ...'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
try {
  const { cdp, renderer } = await launch();
  const srv = await devServer();
  console.log('renderer:', renderer);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const it of items) {
    const [preset, art] = it.split('@');
    const q = `art-preview.html?preset=${preset.replace(/^preset-/, '')}&capture=1${art !== undefined ? '&art=' + art : ''}`;
    try {
      await open(cdp, srv.url.replace(/\/?$/, '/') + q, 'window.__review && window.__review.ready', 120000);
      await sleep(700);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' }, 60000);
      const f = path.join(outDir, `${preset}${art !== undefined ? '__' + art.replace(/,/g, '+') : ''}.png`);
      fs.writeFileSync(f, Buffer.from(data, 'base64'));
      console.log('saved', f);
    } catch (e) { console.log('FAILED', it, e.message); }
  }
} finally { await cleanupAll(); }
