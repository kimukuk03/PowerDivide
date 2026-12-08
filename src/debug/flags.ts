/**
 * Phase 6 developer debug mode (main agent: flags + game hooks; Agent D: panel UI).
 *
 * Availability:
 *  - `npm.cmd run dev` (dev server): always available, toggle with F2.
 *  - normal build (`npm.cmd run build`): only with `?debug=1` in the URL.
 *  - submission build (`npm.cmd run build:submit`, Vite mode 'submission'): compiled out entirely.
 */
export const DEBUG_AVAILABLE: boolean =
  import.meta.env.MODE !== 'submission' &&
  (import.meta.env.DEV || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug')));

/** Runtime switches the game reads every step (all false / null = normal play). */
export class DebugState {
  /** NPC AI frozen (they stand still, keep their state). */
  aiPaused = false;
  /** Phase 9 (tests): cutscenes are marked seen and skipped instantly (onDone runs at once). */
  noCine = false;
  /** Player takes no durability damage. */
  invincible = false;
  /** Player battery stays full. */
  infiniteBattery = false;
  /** Force the player's visual armour stage (0..4) regardless of durability; null = follow durability. */
  forceArmorStage: number | null = null;
  /** Force-play an animation clip on the player rig (robot/anim/clips.ts id); null = normal. */
  clip: { id: string; t: number } | null = null;
}
