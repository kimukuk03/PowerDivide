#!/usr/bin/env node
// Phase 10A: quick GLB kit check in the real dev page (loads, stats, instSeg plates / nodes / materials).
import { launch, devServer, open, cleanupAll } from './lib/harness.mjs';
const PAGE = String.raw`(async () => {
  const glb = await import('/src/robot/hybrid/glb.ts');
  const kit = await import('/src/robot/models/bodyKit.ts');
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => null);
  const out = { stats: glb.kitStats(), kits: {} };
  for (const s of out.stats) {
    const name = s.file.replace('.glb', '');
    const pal = new kit.Palette({ head: 'sentinel', torso: 'std', tier: 'upper', bodyColor: 0xc8cdd3, eyeColor: 0x60ffb0 });
    const segs = [];
    const parentCtor = window.__game.scene.constructor; // any Object3D ctor: use Group via scene.children? fallback
    for (const seg of ['torso','head','armU','armF','hand','pelvis','thigh','shin','foot']) {
      const g = new (Object.getPrototypeOf(window.__game.scene).constructor)();
      const r = glb.instSeg(g, pal, name, seg);
      if (r && r.count) {
        let vc = 0, mk = new Set();
        g.traverse((o) => { if (o.isMesh) { if (o.material.vertexColors) vc++; mk.add(o.material.name || o.userData.mk); } });
        segs.push({ seg, count: r.count, plates: [...r.plates.keys()], nodes: [...r.nodes.keys()], vcMeshes: vc, mats: [...mk] });
      }
    }
    out.kits[name] = segs;
  }
  return JSON.stringify(out);
})()`;
try {
  const { cdp, renderer } = await launch();
  const srv = await devServer();
  await open(cdp, srv.url);
  console.log('renderer', renderer);
  console.log(await cdp.evaluate(PAGE, 60000));
} finally { await cleanupAll(); }
