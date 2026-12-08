import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type LocalBox, type PropBuildFn } from './builder';
import { column } from './cityProps';

/**
 * Phase 7: central refining sanctum. Pure white architecture, precise silver machinery, limited
 * gold; the brutal process (robot remains -> furnace -> white armour) reads from above.
 * Kinds (w = local X, d = local Z, h = height; fronts face local +Z):
 *  pillar       tall sanctum column (w = diameter-ish footprint)
 *  naveWall     long white wall with pilasters, slit windows and a gold band (collide whole)
 *  pedestal     white plinth with gold trim + emblem (royal-guard placeholder)
 *  balcony      raised platform spanning w at deck height h, support towers at both ends (only
 *               the towers collide: robots walk underneath), stairs down the outer sides
 *  furnace      the giant central furnace (r = w/2), glowing mouth toward +Z; glow animated
 *  disassembly  gantry with robot carcasses on hooks, claws and sparks
 *  coreRig      core recovery rig: ring frame with glowing cores in tubes
 *  crucible     molten-metal pot on a stand (refining)
 *  plateStack   finished white armour plates on a rack
 *  inlay        gold floor inlay: rings (d = 0) or a straight runner w x d
 * Conveyor variants 'beltRemains' / 'beltPlates' are built in props.ts (shared belt builder).
 */

const WHITE = 0xeef1f5;
const SILVER = 0xb8c0ca;
const GOLD = 0xc8a040;
const HOT = 0xff6a20;

export const SANCTUM_BUILDERS: Record<string, PropBuildFn> = {
  pillar(b, p) {
    const h = p.h ?? 12, r = (p.w ?? 1.8) * 0.3;
    column(b, 0, 0, h, p.color ?? WHITE, r);
    b.box(r * 3.4, 0.6, r * 3.4, 0, h + 0.3, 0, WHITE);
    b.glowBox(0.12, h * 0.5, 0.12, 0, h * 0.45, r * 1.05, 0xfff4e0);
  },

  naveWall(b, p) {
    const len = p.w ?? 40, h = p.h ?? 9, d = p.d ?? 1.4, col = p.color ?? WHITE;
    b.box(len, h, d, 0, h / 2, 0, col);
    b.box(len + 0.2, 0.6, d + 0.5, 0, 0.3, 0, SILVER);
    b.box(len + 0.4, 0.5, d + 0.6, 0, h + 0.25, 0, shade(col, 0.92));
    for (const s of [-1, 1]) {
      b.box(len, 0.1, 0.04, 0, h - 0.8, s * (d / 2 + 0.03), GOLD);
      for (let x = -len / 2 + 2.5; x < len / 2; x += 5) {
        b.box(0.8, h, 0.3, x, h / 2, s * (d / 2 + 0.15), shade(col, 0.95));
        b.box(0.45, h * 0.55, 0.04, x + 2.5 < len / 2 ? x + 2.5 : x - 2.5, h * 0.5, s * (d / 2 + 0.02), 0xf4f8ff, 0, true);
      }
    }
  },

  pedestal(b, p) {
    const w = p.w ?? 2.2, h = p.h ?? 1.3;
    b.box(w, h, w, 0, h / 2, 0, WHITE);
    b.box(w + 0.2, 0.15, w + 0.2, 0, h, 0, GOLD);
    b.box(w + 0.3, 0.2, w + 0.3, 0, 0.1, 0, SILVER);
    b.glowBox(w * 0.3, w * 0.3, 0.05, 0, h * 0.55, w / 2 + 0.03, 0xffd890);
  },

  balcony(b, p) {
    const w = p.w ?? 28, h = p.h ?? 5, d = p.d ?? 4;
    // deck with arches underneath
    b.box(w, 0.6, d, 0, h, 0, WHITE);
    b.box(w + 0.4, 0.2, d + 0.4, 0, h - 0.4, 0, SILVER);
    for (let x = -w / 2 + 3.5; x < w / 2 - 1; x += 7) b.box(5.6, 0.7, d * 0.9, x, h - 0.8, 0, shade(WHITE, 0.94));
    // front balustrade (+Z: looks down on the arena) with a gold rail; back rail toward the furnace
    for (const s of [-1, 1]) {
      b.box(w, 0.12, 0.2, 0, h + 1.1, s * (d / 2 - 0.1), GOLD);
      for (let x = -w / 2 + 0.3; x <= w / 2; x += 0.7) b.cyl(0.07, 0.8, x, h + 0.7, s * (d / 2 - 0.1), WHITE, false, 6);
    }
    // centre lectern / dais where the final boss will stand
    b.box(3.2, 0.2, d * 0.7, 0, h + 0.4, 0, GOLD);
    b.box(2.6, 0.08, d * 0.5, 0, h + 0.52, 0, 0x8a1c1c);
    // support towers + stairs down the outer sides
    for (const sx of [-1, 1]) {
      const tx = sx * (w / 2 + 1.75);
      b.box(3.5, h + 3, d + 1, tx, (h + 3) / 2, 0, WHITE);
      b.box(3.7, 0.3, d + 1.2, tx, h + 3.1, 0, GOLD);
      b.cyl(1.1, 2.6, tx, h + 4.5, 0, WHITE, false, 8, 0.15);
      b.glowBox(0.3, h * 0.8, 0.05, tx, h * 0.5, (d + 1) / 2 + 0.03, 0xfff4e0);
      for (let i = 0; i < 8; i++) {
        const top = (h * (8 - i)) / 8;
        b.box(1.6, top, 0.6, tx + sx * 2.55, top / 2, -d / 2 + 0.3 + i * 0.6, shade(WHITE, 0.9 + (i % 2) * 0.04));
      }
    }
    // ceremonial banners hanging from the front edge
    for (const x of [-w / 4, w / 4]) {
      b.box(1.4, 3.2, 0.05, x, h - 1.9, d / 2 + 0.05, WHITE);
      b.box(1.4, 0.12, 0.06, x, h - 0.4, d / 2 + 0.06, GOLD);
      b.glowBox(0.5, 0.5, 0.06, x, h - 1.6, d / 2 + 0.08, 0xffc870);
    }
  },

  furnace(b, p) {
    const r = (p.w ?? 15) / 2, h = p.h ?? 14;
    // stepped white base
    b.cyl(r * 1.2, 0.5, 0, 0.25, 0, SILVER, false, 40);
    b.cyl(r * 1.1, 0.5, 0, 0.75, 0, WHITE, false, 40);
    // body: white shell, silver bands, gold ribs, tapering crown
    b.cyl(r, h * 0.62, 0, 1 + h * 0.31, 0, WHITE, false, 36, r * 0.92);
    for (const y of [2, h * 0.35, h * 0.58]) b.cyl(r * 1.02, 0.35, 0, y, 0, SILVER, false, 36);
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      if (Math.abs(Math.sin(a) - 1) < 0.2) continue; // keep the mouth clear (+Z)
      b.box(0.25, h * 0.6, 0.25, Math.cos(a) * r * 1.0, 1 + h * 0.3, Math.sin(a) * r * 1.0, GOLD, -a);
    }
    b.cyl(r * 0.92, h * 0.22, 0, 1 + h * 0.62 + h * 0.11, 0, shade(WHITE, 0.96), false, 36, r * 0.55);
    b.cyl(r * 0.5, h * 0.35, 0, 1 + h * 0.84 + h * 0.17, 0, WHITE, false, 24, r * 0.3);
    b.ring(r * 0.56, 0.18, 0, 1 + h * 0.84, 0, GOLD, false, 32);
    // the mouth: a tall glowing opening facing the arena (+Z), with a gold frame
    const mw = r * 0.9, mh = h * 0.45;
    b.box(mw, mh, 0.3, 0, 1 + mh / 2, r * 0.96, 0x2a0e06);
    b.glowBox(mw * 0.86, mh * 0.88, 0.1, 0, 1 + mh / 2, r * 1.04, 0xff5a10);
    b.glowBox(mw * 0.5, mh * 0.55, 0.12, 0, 1 + mh * 0.4, r * 1.08, 0xffb040);
    b.box(mw + 0.6, 0.5, 0.5, 0, 1 + mh + 0.25, r * 1.02, GOLD);
    for (const sx of [-1, 1]) b.box(0.4, mh, 0.5, sx * (mw / 2 + 0.2), 1 + mh / 2, r * 1.02, GOLD);
    // hot spill plate in front of the mouth
    b.box(mw, 0.1, 2, 0, 0.55, r * 1.1 + 1, 0x3a1a10);
    b.glowBox(mw * 0.6, 0.04, 1.8, 0, 0.62, r * 1.1 + 1, HOT);
    // feed chutes from both sides (the belts arrive at local x = +-r)
    for (const sx of [-1, 1]) {
      b.rbox(3.2, 0.5, 1.6, sx * (r + 0.8), 2.6, r * 0.3, 0, 0, sx * -0.35, SILVER);
      b.glowBox(0.6, 0.6, 1.2, sx * (r - 0.2), 3.2, r * 0.3, HOT);
    }
    // crown light
    b.glowBox(0.6, 0.6, 0.6, 0, 1 + h * 1.02 + 0.6, 0, 0xffe0a0);
  },

  disassembly(b, p) {
    const w = p.w ?? 8, d = p.d ?? 4, h = p.h ?? 6;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.4, h, 0.4, sx * (w / 2 - 0.2), h / 2, sz * (d / 2 - 0.2), SILVER);
    for (const sz of [-1, 1]) b.box(w, 0.5, 0.4, 0, h, sz * (d / 2 - 0.2), WHITE);
    b.box(w, 0.3, 0.3, 0, h - 0.1, 0, SILVER);
    b.box(w, 0.3, d, 0, 0.15, 0, 0x8a9098);
    // carcasses hanging on hooks: dark lower-class frames, limbs missing
    const n = Math.max(2, Math.floor(w / 2.2));
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / n;
      const col = [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x7a6a50][i % 4];
      b.box(0.05, 1.4, 0.05, x, h - 0.85, 0, 0x2a2a2a);
      b.box(0.9, 1.1, 0.6, x, h - 2.1, 0, col);          // torso
      b.box(0.5, 0.45, 0.45, x, h - 1.35, 0.05, shade(col, 0.8)); // head
      if (i % 2) b.rbox(0.25, 1.1, 0.25, x + 0.55, h - 2.5, 0, 0, 0, 0.3, shade(col, 0.9)); // one arm left
      b.box(0.3, 0.12, 0.12, x, h - 1.3, 0.3, i % 3 ? 0x2a0a06 : 0xff3020, 0, i % 3 === 0); // dead / last eye
      b.box(0.4, 0.8, 0.3, x - 0.2, h - 3.0, 0, shade(col, 0.7));
    }
    // cutting claws + sparks
    for (const sx of [-1, 1]) {
      b.rbox(0.25, 2.0, 0.25, sx * w * 0.3, h - 1.2, d / 2 - 0.6, 0.4, 0, 0, WHITE);
      b.glowBox(0.15, 0.15, 0.15, sx * w * 0.3, h - 2.2, d / 2 - 0.2, 0xfff0b0);
    }
    b.box(w * 0.9, 0.12, 0.05, 0, h + 0.3, d / 2 - 0.05, GOLD);
  },

  coreRig(b, p) {
    const r = (p.w ?? 5) / 2, h = p.h ?? 5;
    b.cyl(r, 0.4, 0, 0.2, 0, SILVER, false, 24);
    b.ring(r * 0.9, 0.2, 0, h, 0, WHITE, false, 28);
    b.ring(r * 0.9, 0.08, 0, h - 0.4, 0, GOLD, false, 28);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const x = Math.cos(a) * r * 0.8, z = Math.sin(a) * r * 0.8;
      b.box(0.2, h, 0.2, x * 1.12, h / 2, z * 1.12, WHITE);
      b.cyl(0.3, 1.8, x, 1.6, z, 0x9ab8d0, false, 10);
      b.cyl(0.18, 0.5, x, 1.6, z, k % 2 ? 0x40e0ff : 0xffc060, true, 10);
    }
    b.cyl(0.8, h * 0.6, 0, h * 0.3 + 0.4, 0, SILVER, false, 16);
    b.cyl(0.45, 0.6, 0, h * 0.6 + 0.7, 0, 0xffd890, true, 16);
    b.box(r * 1.6, 0.15, 0.4, 0, h - 0.2, 0, SILVER);
  },

  crucible(b, p) {
    const r = (p.w ?? 3.6) / 2;
    for (const sx of [-1, 1]) b.box(0.4, 3.4, 0.6, sx * (r + 0.4), 1.7, 0, SILVER);
    b.hcyl(0.18, r * 2 + 1.2, 0, 3.0, 0, GOLD);
    b.cyl(r, 2.2, 0, 2.2, 0, 0x6a6e74, false, 20, r * 1.1);
    b.cyl(r * 1.12, 0.2, 0, 3.3, 0, SILVER, false, 20);
    b.cyl(r * 0.95, 0.06, 0, 3.32, 0, HOT, true, 20);
    b.rbox(0.5, 0.3, 1.0, 0, 3.0, r + 0.4, -0.5, 0, 0, SILVER);
    b.glowBox(0.25, 1.6, 0.25, 0, 1.6, r + 0.8, 0xff8a30); // pour stream
    b.box(1.6, 0.5, 1.2, 0, 0.25, r + 0.9, 0x5a5f66);
    b.glowBox(1.3, 0.05, 0.9, 0, 0.52, r + 0.9, HOT);
  },

  plateStack(b, p) {
    const w = p.w ?? 2.4, d = p.d ?? 1.2;
    b.box(w, 0.2, d, 0, 0.1, 0, SILVER);
    for (const sx of [-1, 1]) b.box(0.12, 1.8, d, sx * (w / 2 - 0.06), 0.9, 0, SILVER);
    for (let i = 0; i < 7; i++) b.rbox(w * 0.84, 0.08, d * 0.85, 0, 0.3 + i * 0.22, 0, 0.12, 0, 0, i % 3 ? 0xf4f6fa : 0xe0e4ea);
    b.box(w * 0.86, 0.04, 0.04, 0, 1.85, d / 2, GOLD);
  },

  inlay(b, p) {
    const w = p.w ?? 20, d = p.d ?? 0, col = p.color ?? GOLD;
    if (!d) {
      for (const k of [1, 0.78]) b.shape(ringGeo(w / 2 * k - 0.18, w / 2 * k), 0, 0.047, 0, -Math.PI / 2, 0, 0, col);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.flat(0.14, w * 0.11, Math.cos(a) * w * 0.445, Math.sin(a) * w * 0.445, col, -a + Math.PI / 2, 0.047);
      }
      return;
    }
    b.flat(w, d, 0, 0, 0xdfe3e8, 0, 0.044);
    for (const s of [-1, 1]) b.flat(w, 0.16, 0, s * (d / 2 - 0.3), col, 0, 0.047);
    for (let x = -w / 2 + 2; x < w / 2; x += 4) b.flat(0.5, 0.5, x, 0, col, Math.PI / 4, 0.047);
  },
};

function ringGeo(r0: number, r1: number) { return new THREE.RingGeometry(r0, r1, 48); }

export const SANCTUM_COLLIDERS: Record<string, (p: PropDef) => LocalBox[]> = {
  balcony(p) {
    const w = p.w ?? 28, h = p.h ?? 5, d = p.d ?? 4;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 + 1.75), z: 0, w: 3.5, d: d + 1, h: h + 3 }));
  },
  furnace(p) {
    const r = (p.w ?? 15) / 2;
    // body square inscribed-ish + the hot spill plate stays walkable
    return [{ x: 0, z: 0, w: r * 1.8, d: r * 1.8, h: 12 }, { x: 0, z: 0, w: r * 2.2, d: r * 1.2, h: 12 }];
  },
  pillar(p) {
    const w = (p.w ?? 1.8) * 0.85;
    return [{ x: 0, z: 0, w, d: w, h: p.h ?? 12 }];
  },
};
