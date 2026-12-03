import { defineConfig } from 'vite';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';

/** Short git hash for the in-game version label ('*' = uncommitted changes). Never fails the build. */
function gitCommit(): string {
  try {
    const hash = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    const dirty = execSync('git status --porcelain --untracked-files=no', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    return dirty ? `${hash}*` : hash;
  } catch {
    return 'unknown';
  }
}

// base: './' keeps the build runnable from any static host sub-path (itch.io, GitHub Pages, etc.)
export default defineConfig({
  base: './',
  server: { port: 5173, open: false },
  define: {
    __COMMIT__: JSON.stringify(gitCommit()),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      // Phase 4: art pre-production review page ships next to the game (not linked from it).
      input: {
        main: resolve(__dirname, 'index.html'),
        art: resolve(__dirname, 'art-preview.html'),
      },
    },
  },
});
