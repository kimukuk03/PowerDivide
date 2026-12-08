#!/usr/bin/env node
// `npm run check:gpu` — prints the WebGL renderer a headless test browser gets (GPU first, then SwiftShader fallback).
import { launch, cleanupAll } from './lib/harness.mjs';
try {
  const b = await launch({ width: 800, height: 600, log: (...a) => console.log('[gpu]', ...a) });
  console.log(`[gpu] result: ${b.gpu ? 'HARDWARE' : 'SOFTWARE'} — ${b.renderer}`);
} finally { await cleanupAll(); }
