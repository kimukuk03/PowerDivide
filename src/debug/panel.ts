import type { Game } from '../game/game';

/**
 * Developer debug panel (Agent D owns src/debug/panel.ts and any new src/debug/* files).
 * CONTRACT STUB (main agent). Loaded with a dynamic import only when DEBUG_AVAILABLE (flags.ts),
 * so the submission build contains none of it.
 *
 * Use only existing, safe game APIs (game.debug flags, player fields, game.pickups.addPart,
 * Enemy constructor via game.spawnDebugEnemy, game.debugTeleport, rig.armor.forceStage ...).
 * Toggle key: F2. All text in Korean via src/i18n/ko.debug.ts.
 */
export function installDebugPanel(game: Game): void {
  void game;
}
