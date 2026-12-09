// Phase 10A: rebuilds hybrid GLB kits from their Blender scripts (sequential; CPU heavy).
//   node blender/build.mjs            all kits (blender/models/*.py)
//   node blender/build.mjs upper_guard [--no-preview]
// Blender: BLENDER env var, else the default Windows install path. Output: src/assets/models/<kit>.glb,
// blender/source/<kit>.blend (editable), blender/preview/<kit>_*.png.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLENDER = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
if (!existsSync(BLENDER)) {
  console.error(`Blender not found at ${BLENDER}. Install Blender (free, blender.org) or set BLENDER=<path to blender.exe>.`);
  process.exit(1);
}
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = process.argv.slice(2).filter((a) => a.startsWith('--'));
const kits = args.length ? args : readdirSync(join(ROOT, 'blender/models')).filter((f) => f.endsWith('.py')).map((f) => f.slice(0, -3));
let fail = 0;
for (const kit of kits) {
  const t0 = Date.now();
  const r = spawnSync(BLENDER, ['-b', '--factory-startup', '-noaudio', '-P', join(ROOT, 'blender/models', kit + '.py'), '--', ...flags], { encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const line = out.split('\n').find((l) => l.startsWith('PD_EXPORT'));
  const err = out.split('\n').filter((l) => /Error|Traceback/.test(l)).slice(0, 8).join('\n');
  if (!line || r.status !== 0) { fail++; console.error(`[${kit}] FAILED (${r.status})\n${err || out.slice(-3000)}`); }
  else console.log(`[${kit}] ${line.trim()}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
}
process.exit(fail ? 1 : 0);
