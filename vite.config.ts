import { defineConfig } from 'vite';

// base: './' keeps the build runnable from any static host sub-path (itch.io, GitHub Pages, etc.)
export default defineConfig({
  base: './',
  server: { port: 5173, open: false },
  build: { target: 'es2022', chunkSizeWarningLimit: 1000 },
});
