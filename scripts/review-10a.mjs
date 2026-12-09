#!/usr/bin/env node
/**
 * POWER DIVIDE — Phase 10A review assets. `node scripts/review-10a.mjs [--skip-shots] [--skip-perf]`
 *
 * 1. Art sheets: art-preview capture presets (real RobotRig; Phase 10A presets put a Phase 9 procedural robot
 *    next to the hybrid GLB robot in the same page / light / camera) -> review-out/phase10a/shots/*.png
 *    (scripts/shot-preset.mjs, GPU first, global browser lock).
 * 2. Composite review images (ffmpeg vstack / hstack) -> review-out/phase10a/*.png with the names the
 *    user asked for (Art_Pipeline_Comparison, LowerTier_Hybrid_Model, ...).
 * 3. Environment before / after sheet from review-out/phase10a/env/{before,after}-cam (Group B captures).
 * 4. Performance: scripts/perf-10a.mjs (label = commit) -> review-out/phase10a/perf/.
 * 5. README_REVIEW.md (commit, renderer, status notes) + ZIP review-out/PowerDivide_Phase10A_Review.zip.
 * Status notes (unfinished models) come from review-out/phase10a/status.json if present ({ "<image>": "note" }).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/harness.mjs';

const OUT = path.join(ROOT, 'review-out', 'phase10a');
const SHOTS = path.join(OUT, 'shots');
const ZIP = path.join(ROOT, 'review-out', 'PowerDivide_Phase10A_Review.zip');
const ARGS = new Set(process.argv.slice(2));
const log = (...a) => console.log('[review:10a]', ...a);
const git = (a) => execFileSync('git', a, { cwd: ROOT }).toString().trim();
const commit = git(['rev-parse', '--short', 'HEAD']);
const dirty = !!git(['status', '--porcelain', '--untracked-files=no']);
fs.mkdirSync(SHOTS, { recursive: true });

const M = ['player', 'warden', 'purge_captain', 'sovereign'];
const PRESETS = [
  ...M.flatMap((m) => [`p10-cmp-${m}`, `p10-cmpg-${m}`, `p10-close-${m}`, `p10-sheet-${m}`, `p10-damage-${m}`]),
  'p10-cmp-scrapper', 'p10-cmp-sentinel', 'p10-core-l', 'p10-core-u', 'p10-parts', 'p9a-growth', 'p9b-sov-face@all', 'p9b-sov-face@p9', 'p9b-purge-attacks', 'p9b-sov-attacks@all',
];

let renderer = 'unknown';
if (!ARGS.has('--skip-shots')) {
  const r = spawnSync('node', [path.join(ROOT, 'scripts/shot-preset.mjs'), SHOTS, ...PRESETS], { cwd: ROOT, encoding: 'utf8', env: { ...process.env } });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  renderer = (out.match(/renderer: (.*)/) ?? [])[1] ?? renderer;
  log(out.split('\n').filter((l) => /saved|FAILED|renderer/.test(l)).join('\n'));
  fs.writeFileSync(path.join(SHOTS, 'renderer.txt'), renderer);
} else if (fs.existsSync(path.join(SHOTS, 'renderer.txt'))) renderer = fs.readFileSync(path.join(SHOTS, 'renderer.txt'), 'utf8');

const shot = (n) => path.join(SHOTS, n.replace('@', '__') + '.png');
/** ffmpeg stack: rows of image lists (each row hstacked, rows vstacked), every image scaled to width w. */
function sheet(name, rows, w = 1600) {
  const files = rows.flat().filter((f) => fs.existsSync(f));
  if (!files.length) { log(`skip ${name}: no source images`); return null; }
  const args = ['-y', '-loglevel', 'error'];
  for (const f of files) args.push('-i', f);
  const fr = [];
  let k = 0;
  const rowLabels = [];
  for (const row of rows) {
    const have = row.filter((f) => fs.existsSync(f));
    if (!have.length) continue;
    const cw = Math.round(w / have.length / 2) * 2;
    const labels = have.map(() => { const l = `s${k}`; fr.push(`[${k}:v]scale=${cw}:-2[${l}]`); k++; return `[${l}]`; });
    const rl = `r${rowLabels.length}`;
    if (labels.length > 1) fr.push(`${labels.join('')}hstack=inputs=${labels.length}[${rl}]`);
    else fr.push(`${labels[0]}copy[${rl}]`);
    rowLabels.push(`[${rl}]`);
  }
  if (rowLabels.length > 1) fr.push(`${rowLabels.join('')}vstack=inputs=${rowLabels.length}[out]`);
  else fr.push(`${rowLabels[0]}copy[out]`);
  const file = path.join(OUT, name);
  const r = spawnSync('ffmpeg', [...args, '-filter_complex', fr.join(';'), '-map', '[out]', '-frames:v', '1', file], { stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) { log(`ffmpeg failed for ${name}`); return null; }
  log('wrote', name);
  return name;
}

const made = [];
const add = (n) => n && made.push(n);
add(sheet('Art_Pipeline_Comparison.png', M.map((m) => [shot(`p10-cmpg-${m}`)])));
add(sheet('Art_Pipeline_Comparison_Front.png', M.map((m) => [shot(`p10-cmp-${m}`)])));
add(sheet('LowerTier_Hybrid_Model.png', [[shot('p10-sheet-player')], [shot('p10-close-player')], [shot('p10-cmp-scrapper')]]));
add(sheet('UpperGuard_Hybrid_Model.png', [[shot('p10-sheet-warden')], [shot('p10-close-warden')], [shot('p10-cmp-sentinel')]]));
add(sheet('MidBoss_Hybrid_Model.png', [[shot('p10-sheet-purge_captain')], [shot('p10-close-purge_captain')], [shot('p9b-purge-attacks')]]));
add(sheet('FinalBoss_Hybrid_Model.png', [[shot('p10-sheet-sovereign')], [shot('p10-close-sovereign')], [shot('p9b-sov-face@p9'), shot('p9b-sov-face@all')], [shot('p9b-sov-attacks@all')]]));
add(sheet('Hybrid_Core_Protection.png', [[shot('p10-core-l')], [shot('p10-core-u')], [shot('p9a-growth')]]));
add(sheet('Hybrid_Damage_Stages.png', M.map((m) => [shot(`p10-damage-${m}`)])));
add(sheet('Hybrid_Part_Compatibility.png', [[shot('p10-parts')]]));
// environment before / after (same free cameras)
const ENV = path.join(OUT, 'env');
const envPairs = ['A1_slum_street', 'A3_slum_workshop', 'A4_purge_ruins', 'B1_industrial_overview', 'B3_industrial_gate', 'C1_upper_plaza', 'D1_sanctum_overview', 'D3_refine_furnace', 'D7_casting'];
add(sheet('Environment_Before_After.png', envPairs.map((p) => [path.join(ENV, 'before-cam', p + '.png'), path.join(ENV, 'after-cam', p + '.png')])));

// performance
let perf = null;
if (!ARGS.has('--skip-perf')) {
  const r = spawnSync('node', [path.join(ROOT, 'scripts/perf-10a.mjs')], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PERF_LABEL: `phase10a-${commit}` } });
  log((r.stdout ?? '').split('\n').slice(-14).join('\n'));
  const f = path.join(ROOT, 'review-out', 'perf-10a', `phase10a-${commit}.json`);
  if (fs.existsSync(f)) { fs.mkdirSync(path.join(OUT, 'perf'), { recursive: true }); fs.copyFileSync(f, path.join(OUT, 'perf', path.basename(f))); perf = path.basename(f); }
}

const status = fs.existsSync(path.join(OUT, 'status.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'status.json'), 'utf8')) : {};
fs.copyFileSync(path.join(ROOT, 'SOUND_LIST.md'), path.join(OUT, 'SOUND_LIST.md'));
fs.copyFileSync(path.join(ROOT, 'MODEL_PIPELINE.md'), path.join(OUT, 'MODEL_PIPELINE.md'));
const readme = [
  '# POWER DIVIDE — Phase 10A 검수 자료',
  '',
  `- 캡처 기준 커밋: \`${commit}\`${dirty ? ' (+작업 중 변경)' : ''} · 렌더러: ${renderer}`,
  '- 모델 이미지는 검수 페이지(art-preview.html) 캡처 프리셋입니다. 게임과 같은 RobotRig로 그리며, "Phase 9" 표시 로봇은 같은 페이지·조명·카메라에서 절차적 모델로 만든 실제 비교 대상입니다.',
  '- 컨셉 아트가 아니라 현재 코드의 실제 렌더링입니다. 외형의 최종 판단은 사용자 검수입니다.',
  '',
  '## 이미지',
  ...made.map((n) => `- ${n}${status[n] ? ` — **${status[n]}**` : ''}`),
  '',
  '## 기타',
  '- `env/before-cam`, `env/after-cam`: 환경 미술 개선 전후(같은 카메라). `env/before`, `env/after`: 게임 시점 26곳.',
  '- `sound/*.wav`: 음악 4곡·지역 환경음 4종·효과음 23종을 오프라인 렌더링한 파일(절차적 합성, 자체 제작). 목록과 출처는 `SOUND_LIST.md`.',
  `- \`perf/\`: 성능 측정(JSON). ${perf ? `최종: ${perf}` : ''} 기준선: baseline-b112b9d.json(Phase 9 상태).`,
  '- `MODEL_PIPELINE.md`: 모델 제작 규격과 방법.',
  '- 소리가 포함된 게임플레이 영상은 만들지 못했습니다(헤드리스 브라우저는 오디오를 캡처하지 못함). 대신 WAV 파일로 직접 들을 수 있습니다.',
];
fs.writeFileSync(path.join(OUT, 'README_REVIEW.md'), readme.join('\n'));

// zip (stills + sheets + sound + perf + env pairs + docs; raw shots included)
fs.rmSync(ZIP, { force: true });
const items = ['*.png', '*.md', 'shots', 'sound', 'perf', 'env'].map((p) => `'${path.join(OUT, p)}'`).join(',');
execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path ${items} -DestinationPath '${ZIP}'`], { stdio: 'ignore' });
log('zip', ZIP, `${(fs.statSync(ZIP).size / 1e6).toFixed(1)} MB`);
