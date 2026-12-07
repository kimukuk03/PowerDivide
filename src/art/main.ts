/**
 * art-preview.html entry. Phase 6 review page (real game rig, appearance + animation) by default;
 * `?view=phase5` opens the archived Phase 5 static draft page (src/art/phase5, unchanged drafts).
 */
if (new URLSearchParams(location.search).get('view') === 'phase5') void import('./phase5/main');
else void import('./review/main');
