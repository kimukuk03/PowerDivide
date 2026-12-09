import * as THREE from 'three';
import type { Effects } from './effects';

/**
 * Phase 10A perf: shader / material pre-warm for a freshly built run.
 *
 * Without it every material is prepared the first time it is drawn, synchronously inside that frame:
 *  - a new shader program variant = compile + link, waited for on first use (first sanctum entry: ~0.2 s);
 *  - every new material instance = parameter scan + uniform clone (~0.1-0.3 ms each; a robot owns ~20).
 *
 * start() (run setup, title screen / restart):
 *  1. one representative object per material "kind" (signature below) is compiled with
 *     renderer.compileAsync: every program variant the run uses (far regions, both bosses, cutscene sets
 *     already in the scene, occlusion fade variants, one of every effect kind) is requested at once and
 *     KHR_parallel_shader_compile builds them in the background while the title / first frames run
 *     (compiled on proxy meshes holding material CLONES, kept until the next run: the programs stay alive
 *     even if the robot they were taken from dies first);
 *  2. every other material is queued (nearest to the start first) and prepared a few at a time in browser
 *     idle time (requestIdleCallback, after the frame), so robots / regions seen later cost nothing new.
 * A signature that misses a program difference only means that variant compiles lazily as before.
 * Nothing here changes what is drawn: it only does early what the first render would do.
 */
export class MaterialWarmer {
  private queue: THREE.Object3D[] = [];
  private qi = 0;
  private batch: THREE.Object3D[] = [];
  /** compile() target: walks only `batch` (compile accepts any Object3D; lights come from the scene). */
  private readonly holder = new THREE.Object3D();
  private idleId = 0;
  private avgMs = 0.25;
  private run = 0;
  /** Stats of the last start() (debug / perf script). */
  stats = { syncMs: 0, kinds: 0, queued: 0, prepared: 0, idleMs: 0 };

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.holder.traverse = (cb) => { for (const o of this.batch) cb(o); };
  }

  start(scene: THREE.Scene, camera: THREE.Camera, focus: THREE.Vector3, extra: THREE.Object3D[], effects: Effects) {
    const t0 = performance.now();
    const run = ++this.run;
    const props = this.renderer.properties;
    effects.warmUp(new THREE.Vector3(focus.x, -60, focus.z));
    const kinds = new Map<string, THREE.Object3D>();
    const rest: { o: THREE.Object3D; d: number }[] = [];
    const seen = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    let top: THREE.Object3D = scene;
    const visit = (o: THREE.Object3D) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!mat) return;
      let fresh = false, sig = '';
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (props.has(m)) continue; // already prepared (drawn before / persistent)
        fresh = true;
        sig += signature(o, m);
        for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) textures.add(v as THREE.Texture);
      }
      if (!fresh) return;
      if (!kinds.has(sig)) kinds.set(sig, o);
      // (distance of the robot / prop group the object belongs to: its top node under the world)
      for (top = o; top.parent && top.parent.parent && top.parent.parent !== scene; top = top.parent);
      rest.push({ o, d: (top.position.x - focus.x) ** 2 + (top.position.z - focus.z) ** 2 });
    };
    scene.traverse(visit);
    for (const o of extra) visit(o);
    for (const t of textures) this.renderer.initTexture(t);
    // One program holder per kind: a proxy mesh with a CLONE of the material, kept until the next run is
    // warmed. (Compiling the scene object itself is not enough: if that robot dies / swaps the part first,
    // its material is disposed and the program is released before anyone else used it.)
    const keep: THREE.Mesh[] = [];
    this.batch = [];
    for (const o of kinds.values()) {
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !(m as unknown as THREE.BatchedMesh).isBatchedMesh) {
        const proxy = new THREE.Mesh(m.geometry, Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone());
        proxy.receiveShadow = m.receiveShadow;
        keep.push(proxy);
        this.batch.push(proxy);
      } else this.batch.push(o);
    }
    void this.renderer.compileAsync(this.holder, camera, scene).catch(() => { /* disposed meanwhile */ });
    this.batch = [];
    for (const p of this.keep) for (const x of Array.isArray(p.material) ? p.material : [p.material]) x.dispose();
    this.keep = keep;
    effects.clear(); // particles back to the pool; their materials / programs stay
    rest.sort((a, b) => a.d - b.d);
    this.queue = rest.map((r) => r.o);
    this.qi = 0;
    this.stats = { syncMs: performance.now() - t0, kinds: kinds.size, queued: this.queue.length, prepared: 0, idleMs: 0 };
    this.schedule(scene, camera, run);
  }
  /** Program holders of the current run (see start). */
  private keep: THREE.Mesh[] = [];

  /** True while queued materials are still waiting for idle time. */
  get pending() { return this.qi < this.queue.length; }

  private schedule(scene: THREE.Scene, camera: THREE.Camera, run: number) {
    if (this.idleId || !this.pending) return;
    const ric = (globalThis as { requestIdleCallback?: (cb: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const cb = (budget: number) => {
      this.idleId = 0;
      if (run !== this.run) return;
      this.step(scene, camera, budget);
      this.schedule(scene, camera, run);
    };
    this.idleId = ric
      ? ric((d) => cb(Math.min(4, d.timeRemaining() - 1)), { timeout: 500 })
      : (setTimeout(() => cb(2), 50) as unknown as number);
  }

  /** Prepares queued materials for about `budgetMs`. */
  private step(scene: THREE.Scene, camera: THREE.Camera, budgetMs: number) {
    if (budgetMs < 0.5) budgetMs = 0.5; // (timeout fired: do a little anyway)
    const props = this.renderer.properties;
    const n = Math.max(1, Math.min(32, Math.floor(budgetMs / this.avgMs)));
    const b: THREE.Object3D[] = [];
    while (b.length < n && this.qi < this.queue.length) {
      const o = this.queue[this.qi++];
      if (!attached(o, scene)) continue; // removed meanwhile (part swap, death, restart)
      const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[];
      if ((Array.isArray(mat) ? mat : [mat]).every((m) => props.has(m))) continue; // drawn meanwhile
      b.push(o);
    }
    if (!b.length) return;
    const t0 = performance.now();
    this.batch = b;
    this.renderer.compile(this.holder, camera, scene);
    this.batch = [];
    const ms = performance.now() - t0;
    this.avgMs = this.avgMs * 0.7 + (ms / b.length) * 0.3;
    this.stats.prepared += b.length;
    this.stats.idleMs += ms;
  }

  /** Stops the idle queue (teardown). */
  stop() {
    this.run++;
    this.queue = [];
    this.qi = 0;
  }
}


function attached(o: THREE.Object3D, scene: THREE.Object3D) {
  let x: THREE.Object3D | null = o;
  while (x.parent) x = x.parent;
  return x === scene;
}

/**
 * Approximate program signature of (object, material): what three.js puts into a program cache key that
 * differs between this game's materials. Same signature = same program (almost always); a miss only means
 * that variant is compiled lazily.
 */
function signature(o: THREE.Object3D, m: THREE.Material): string {
  const a = m as THREE.Material & Record<string, unknown>;
  const geo = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  const col = geo?.attributes.color;
  let maps = '';
  for (const k of ['map', 'emissiveMap', 'normalMap', 'bumpMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'lightMap', 'envMap', 'displacementMap', 'specularMap', 'gradientMap', 'matcap']) {
    const t = a[k] as THREE.Texture | null | undefined;
    if (t) maps += `${k}:${t.colorSpace}:${t.channel},`;
  }
  const shader = (m as THREE.ShaderMaterial).isShaderMaterial ? m.uuid : '';
  return [
    m.type, o.type, (o as THREE.InstancedMesh).isInstancedMesh ? !!(o as THREE.InstancedMesh).instanceColor : '-',
    col ? col.itemSize : 0, !!geo?.attributes.uv, !!geo?.attributes.normal, !!geo?.attributes.tangent, geo?.morphAttributes.position?.length ?? 0,
    a.vertexColors, m.side, m.transparent, m.depthWrite, m.alphaTest > 0, m.alphaHash, a.flatShading, a.fog, m.toneMapped, m.premultipliedAlpha,
    m.dithering, a.wireframe, a.sizeAttenuation, m.blending, maps, JSON.stringify(m.defines ?? ''), m.customProgramCacheKey(), shader, o.receiveShadow,
  ].join('|') + ';';
}
