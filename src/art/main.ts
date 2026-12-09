/**
 * art-preview.html entry. Phase 6 review page (real game rig, appearance + animation) by default;
 * `?view=phase5` opens the archived Phase 5 static draft page (src/art/phase5, unchanged drafts).
 * Phase 10A: the hybrid GLB kits load first (`?art=p9` = Phase 9 procedural models for comparison).
 */
import { initHybridArt } from '../robot/hybrid/models';

if (new URLSearchParams(location.search).get('view') === 'phase5') void import('./phase5/main');
else void initHybridArt().catch(() => {}).finally(() => void import('./review/main'));
