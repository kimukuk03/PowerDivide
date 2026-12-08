// Single source of truth for the build label shown in-game (title screen + bottom-right corner).
// Bump PHASE when a new Phase is integrated into `main`. The commit hash is injected at
// dev-server start / build time by vite.config.ts (`*` suffix = working tree had uncommitted changes).

declare const __COMMIT__: string;
declare const __BUILD_DATE__: string;

export const VERSION = {
  game: 'POWER DIVIDE',
  phase: 'Phase 6.2',
  channel: 'Development Build',
  commit: typeof __COMMIT__ === 'string' ? __COMMIT__ : 'dev',
  buildDate: typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '',
} as const;

/** e.g. "Phase 4 · Development Build · a1b2c3d" */
export function versionLine(): string {
  return `${VERSION.phase} · ${VERSION.channel} · ${VERSION.commit}`;
}
