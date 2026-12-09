/**
 * Phase 10A: side-effect imports that register the hybrid model implementations (registerHybrid).
 * One module per representative model; each has a single owner (see MODEL_PIPELINE.md).
 * Imported once at boot (main.ts / review pages) before any robot is built.
 */
import { applyArtOverride } from '../../config/art';
import { preloadKits } from './glb';

/** Boot: URL override, register the model modules, load every GLB kit. */
export async function initHybridArt(search = typeof location !== 'undefined' ? location.search : '') {
  applyArtOverride(search);
  const mods = import.meta.glob('./models/*.ts', { eager: true });
  void mods;
  await preloadKits();
}
