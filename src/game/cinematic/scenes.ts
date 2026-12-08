import type { Cinematic, CineId } from './types';

/**
 * Phase 9 cinematic registry (owned by the cinematic group). A missing id = no scene (the director
 * calls onDone at once, so the game flow still works without it).
 */
export const CINEMATICS: Partial<Record<CineId, () => Cinematic>> = {};
