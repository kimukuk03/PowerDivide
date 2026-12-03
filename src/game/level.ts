import * as THREE from 'three';
import { LEVEL } from '../config/level';
import type { TerrainKind } from '../config/parts';
import type { Terrain } from './terrain';
import { mesh, stdMat } from '../core/utils';

/** Builds the static junkyard into `world` and returns its collision boxes. */
export function buildLevel(world: THREE.Group, terrain: Terrain) {
  const S = LEVEL.halfSize;

  // ground
  const ground = mesh(new THREE.PlaneGeometry(S * 2 + 20, S * 2 + 20), stdMat(0x2a2926, { roughness: 0.95, metalness: 0.05 }), 0, 0, 0);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;
  world.add(ground);
  const grid = new THREE.GridHelper(S * 2, S, 0x3a3833, 0x33312d);
  grid.position.y = 0.01;
  world.add(grid);

  // zones: tinted floor patches with a painted label
  for (const z of LEVEL.zones) {
    const patch = mesh(new THREE.PlaneGeometry(z.w, z.d), stdMat(z.color, { roughness: 1, metalness: 0 }), z.x, 0.02, z.z);
    patch.rotation.x = -Math.PI / 2;
    patch.castShadow = false;
    world.add(patch);
    world.add(makeFloorLabel(z.name, z.x, z.z - z.d / 2 + 1.2, z.name.startsWith('DANGER') ? '#ff6a50' : '#c9c2b0'));
  }

  const addBox = (x: number, z: number, w: number, d: number, h: number, color: number, kind: TerrainKind = 'solid', hp?: number) => {
    let m: THREE.Mesh;
    if (kind === 'gap') {
      // chasm: dark pit slightly below the floor
      m = mesh(new THREE.BoxGeometry(w, 0.05, d), stdMat(0x050506, { roughness: 1, metalness: 0 }), x, 0.03, z, false);
    } else {
      m = mesh(new THREE.BoxGeometry(w, h, d), stdMat(color, { roughness: 0.85 }), x, h / 2, z);
    }
    world.add(m);
    terrain.add({ x, z, w, d, h, kind, hp, color }, m);
  };

  // perimeter walls
  const H = LEVEL.wallHeight;
  addBox(0, -S - 0.5, S * 2 + 2, 1, H, 0x3b3a38);
  addBox(0, S + 0.5, S * 2 + 2, 1, H, 0x3b3a38);
  addBox(-S - 0.5, 0, 1, S * 2, H, 0x3b3a38);
  addBox(S + 0.5, 0, 1, S * 2, H, 0x3b3a38);

  const junkColors = [0x6b5a45, 0x5a5f63, 0x74603c, 0x4d5850];
  LEVEL.obstacles.forEach((o, i) => addBox(o.x, o.z, o.w, o.d, o.h, o.color ?? junkColors[i % junkColors.length], o.kind, o.hp));
  for (const r of LEVEL.rough) terrain.addRough({ minX: r.x - r.w / 2, maxX: r.x + r.w / 2, minZ: r.z - r.d / 2, maxZ: r.z + r.d / 2 });

  // hazard stripes at the danger gate
  for (let i = -4; i < 4; i++) {
    const s = mesh(new THREE.PlaneGeometry(0.5, 1.6), stdMat(i % 2 ? 0xd0a020 : 0x202020, { roughness: 1 }), i + 0.5, 0.03, -17.2);
    s.rotation.x = -Math.PI / 2;
    s.rotation.z = 0.5;
    s.castShadow = false;
    world.add(s);
  }

  // non-colliding small junk for texture
  const rnd = mulberry(7);
  const junkMat = stdMat(0x4a4640, { roughness: 0.9 });
  for (let i = 0; i < 70; i++) {
    const x = (rnd() * 2 - 1) * (S - 2), z = (rnd() * 2 - 1) * (S - 2);
    const s = 0.15 + rnd() * 0.35;
    const j = mesh(new THREE.BoxGeometry(s * 1.6, s * 0.4, s), junkMat, x, s * 0.2, z);
    j.rotation.y = rnd() * Math.PI;
    world.add(j);
  }
}

function makeFloorLabel(text: string, x: number, z: number, color: string) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.font = 'bold 40px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.7;
  ctx.fillText(text, 256, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(8, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.04, z);
  return m;
}

function mulberry(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
