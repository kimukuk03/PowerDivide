import { Game } from './game/game';

const container = document.getElementById('app')!;
try {
  const game = new Game(container);
  // Dev-only handle for smoke tests / console debugging. Stripped from production builds.
  if (import.meta.env.DEV) (window as unknown as { __game: Game }).__game = game;
} catch (err) {
  console.error(err);
  container.innerHTML = `<div style="color:#f88;padding:24px;font-family:monospace">Failed to start: ${String(err)}<br>WebGL may be unavailable in this browser.</div>`;
}
