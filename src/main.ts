import { Game } from './game/game';
import { initHybridArt } from './robot/hybrid/models';

const container = document.getElementById('app')!;
// Phase 10A: GLB exteriors load before the first robot is built (a failed kit = procedural fallback)
void initHybridArt().catch((err) => console.warn('[hybrid] init failed', err)).finally(() => {
  try {
    const game = new Game(container);
    // Dev-only handle for smoke tests / console debugging. Stripped from production builds.
    if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div style="color:#f88;padding:24px;font-family:monospace">Failed to start: ${String(err)}<br>WebGL may be unavailable in this browser.</div>`;
  }
});
