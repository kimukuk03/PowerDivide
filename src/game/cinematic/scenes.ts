import type { Cinematic, CineId } from './types';
import { EndingScene } from './scenes/ending';
import { MidbossScene } from './scenes/midboss';
import { OpeningScene } from './scenes/opening';
import { SovereignScene } from './scenes/sovereign';

/**
 * Phase 9 cinematic registry (owned by the cinematic group). A missing id = no scene (the director
 * calls onDone at once, so the game flow still works without it).
 */
export const CINEMATICS: Partial<Record<CineId, () => Cinematic>> = {
  opening: () => new OpeningScene(),
  midboss: () => new MidbossScene(),
  sovereign: () => new SovereignScene(),
  ending: () => new EndingScene(),
};
