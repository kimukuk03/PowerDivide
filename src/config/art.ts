/**
 * Phase 10A: hybrid art pipeline switches (main agent owns this file).
 *
 * Each representative model can run on its Blender-made GLB exterior ("hybrid") or on the Phase 9
 * procedural model. Hybrid builders return null whenever their switch is off or the GLB kit failed
 * to load, so the procedural model is always the fallback (nothing of Phase 9 was removed).
 *
 * URL override (dev / review): `?art=p9` = every model procedural (Phase 9 look),
 * `?art=upper,sovereign` = only the listed hybrid models on. Absent = the defaults below.
 */
export type HybridModel = 'lower' | 'upper' | 'purge' | 'sovereign';
export const HYBRID_MODELS: HybridModel[] = ['lower', 'upper', 'purge', 'sovereign'];

export const ART: { hybrid: Record<HybridModel, boolean> } = {
  // sovereign: hybrid built (stage 2) but NOT clearly more beautiful than Phase 9 (face = organic sculpting
  // limit of code-driven modelling) -> Phase 9 stays the default until the user reviews it (`?art=all`).
  hybrid: { lower: true, upper: true, purge: true, sovereign: false },
};

/** Applies the `?art=` URL override (called once at boot, before any robot is built). */
export function applyArtOverride(search: string) {
  const v = new URLSearchParams(search).get('art');
  if (v === null) return;
  const on = new Set(v.split(',').map((s) => s.trim()));
  for (const m of HYBRID_MODELS) ART.hybrid[m] = on.has(m) || on.has('all');
}
