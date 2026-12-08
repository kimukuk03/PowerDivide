import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type LocalBox, type PropAnim, type PropBuildFn } from './builder';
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
 * Phase 8 (grandeur + a readable refining chain + the final arena):
 *  screenWall   ceremonial partition: white wall with a blind arcade, pilasters, gold band, finials
 *               (collide whole; occluder). Two of them close the hall at z -117 around the gate.
 *  sanctumGate  centrepiece of a gate opening of width w: two tall pylons (collide), high lintel with
 *               the regime crest (the opening itself stays empty for the main agent's shutter)
 *  hatch        belt passage through a wall (dark opening + frame + warning lights on both faces)
 *  hookRail     overhead hook rail along local X at height h: collected bodies arrive hanging (animated)
 *  conduit      floor energy conduit along local X; pulses race along it (animated); h = riser height
 *               at the +X end (0 = none)
 *  platePress   white gantry stamping press straddling a belt (pillars collide; ram animated)
 *  slagTrough   glowing slag channel in a silver basin (pair it with a 'low' obstacle box)
 *  disassembly  + two animated cutting arms reaching down to the belt running under it (local X)
 *  coreRig      + glowing cores lifted out of the remains belt (local +X, distance d) into the rig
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
    // Phase 8: the front rail is open at x -3..3 (the final boss steps off the deck there)
    for (const s of [-1, 1]) {
      const segs: [number, number][] = s > 0 ? [[-w / 2, -3], [3, w / 2]] : [[-w / 2, w / 2]];
      for (const [x0, x1] of segs) {
        b.box(x1 - x0, 0.12, 0.2, (x0 + x1) / 2, h + 1.1, s * (d / 2 - 0.1), GOLD);
        for (let x = x0 + 0.3; x <= x1; x += 0.7) b.cyl(0.07, 0.8, x, h + 0.7, s * (d / 2 - 0.1), WHITE, false, 6);
      }
    }
    for (const sx of [-1, 1]) { // gold newel posts at the opening
      b.box(0.4, 1.5, 0.4, sx * 3.2, h + 1.05, d / 2 - 0.1, GOLD);
      b.glowBox(0.25, 0.25, 0.25, sx * 3.2, h + 1.95, d / 2 - 0.1, 0xffe0a0);
    }
    // flat carpet runner over the deck centre (nothing raised: the boss stands at deck height)
    b.box(2.6, 0.03, d * 0.9, 0, h + 0.315, 0, 0x8a1c1c);
    b.box(2.8, 0.025, d * 0.92, 0, h + 0.31, 0, GOLD);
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
    for (const x of [-w / 2 + 2.5, w / 2 - 2.5]) {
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
    // Phase 8: open lift frame from the remains belt (local +X, distance d) up into the rig, with a
    // claw over the belt that picks the cores out (the cores themselves are animated)
    const dist = p.d ?? 0;
    if (dist > 0) {
      const x0 = dist, y0 = 1.15, x1 = 0.9, y1 = h - 0.9;
      const L = Math.hypot(x0 - x1, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
      for (const s of [-1, 1]) b.rbox(L, 0.1, 0.1, (x0 + x1) / 2, (y0 + y1) / 2 + 0.35, s * 0.4, 0, 0, a, SILVER);
      for (let k = 0.1; k < 1; k += 0.2) b.box(0.08, 0.08, 0.8, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k + 0.35, 0, GOLD);
      b.box(0.3, 3.0, 0.3, x0, 1.5 + 1.2, -0.9, WHITE);
      b.box(0.9, 0.25, 1.2, x0, 2.6, -0.4, WHITE);
      b.glowBox(0.5, 0.06, 0.5, x0, 2.45, -0.2, 0x60e8ff);
    }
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

  // ------------------------------------------------------------------ Phase 8
  screenWall(b, p) {
    const len = p.w ?? 40, h = p.h ?? 8, d = p.d ?? 1.6, col = p.color ?? WHITE;
    b.box(len, h, d, 0, h / 2, 0, col);
    b.box(len + 0.2, 0.7, d + 0.6, 0, 0.35, 0, SILVER);
    b.box(len + 0.3, 0.45, d + 0.7, 0, h + 0.22, 0, shade(col, 0.93));
    b.box(len + 0.1, 0.25, d + 0.5, 0, h - 0.35, 0, shade(col, 0.97));
    const bay = 5, nb = Math.max(1, Math.round(len / bay)), bw = len / nb;
    for (const s of [-1, 1]) {
      const fz = s * (d / 2);
      b.box(len, 0.12, 0.05, 0, h - 0.9, fz + s * 0.03, GOLD);
      for (let i = 0; i <= nb; i++) {
        const x = -len / 2 + bw * i;
        b.box(0.9, h - 0.6, 0.35, Math.max(-len / 2 + 0.45, Math.min(len / 2 - 0.45, x)), (h - 0.6) / 2 + 0.3, fz + s * 0.17, shade(col, 0.96));
      }
      for (let i = 0; i < nb; i++) {
        const x = -len / 2 + bw * (i + 0.5), aw = Math.min(3.2, bw - 1.4), ah = h * 0.55;
        // blind arch: recessed panel + round head + gold keystone + slit window
        b.box(aw, ah, 0.04, x, 0.7 + ah / 2, fz + s * 0.025, shade(col, 0.86));
        b.shape(new THREE.CircleGeometry(aw / 2, 16, 0, Math.PI), x, 0.7 + ah, fz + s * 0.025, 0, s > 0 ? 0 : Math.PI, 0, shade(col, 0.86));
        b.box(0.35, 0.5, 0.08, x, 0.7 + ah + aw / 2 + 0.1, fz + s * 0.04, GOLD);
        b.box(0.32, ah * 0.7, 0.03, x, 0.7 + ah * 0.48, fz + s * 0.05, 0xf4f8ff, 0, true);
      }
    }
    // finials along the top
    for (let x = -len / 2 + 1.25; x < len / 2; x += 2.5) b.cyl(0.22, 0.9, x, h + 0.9, 0, WHITE, false, 6, 0.05);
  },

  sanctumGate(b, p) {
    const w = p.w ?? 10, ph = 13, open = p.h ?? 6;
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 + 1.3);
      b.box(2.6, ph, 3.2, x, ph / 2, 0, WHITE);
      b.box(3.0, 0.8, 3.6, x, 0.4, 0, SILVER);
      for (const y of [open * 0.5, open + 0.2, ph - 1.2]) b.box(2.7, 0.25, 3.3, x, y, 0, GOLD);
      for (const s of [-1, 1]) {
        b.box(0.2, ph * 0.72, 0.05, x, ph * 0.42, s * 1.63, 0xfff4e0, 0, true);
        b.box(1.6, 0.3, 0.06, x, ph * 0.8, s * 1.64, GOLD);
      }
      b.cyl(1.2, 3.6, x, ph + 1.8, 0, WHITE, false, 8, 0.12);
      b.glowBox(0.4, 0.4, 0.4, x, ph + 3.8, 0, 0xffe0a0);
    }
    // high lintel over the shutter (the opening below it stays empty)
    b.box(w + 5.2, 1.8, 2.4, 0, open + 1.9, 0, WHITE);
    b.box(w + 5.6, 0.3, 2.7, 0, open + 2.95, 0, GOLD);
    b.box(w + 5.0, 0.2, 2.5, 0, open + 0.95, 0, SILVER);
    // the crest: gold ring + rays around a warm core, on both faces
    for (const s of [-1, 1]) {
      const z = s * 1.25, ry = s > 0 ? 0 : Math.PI;
      b.shape(new THREE.RingGeometry(1.3, 1.75, 32), 0, open + 4.9, z, 0, ry, 0, GOLD);
      b.shape(new THREE.CircleGeometry(1.3, 24), 0, open + 4.9, z - s * 0.01, 0, ry, 0, WHITE);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        b.rbox(0.18, k % 2 ? 0.8 : 1.3, 0.06, Math.cos(a) * 2.3, open + 4.9 + Math.sin(a) * 2.3, z, 0, 0, a - Math.PI / 2, GOLD);
      }
      b.box(0.9, 0.9, 0.08, 0, open + 4.9, z + s * 0.03, 0xffd890, 0, true);
    }
    b.box(3.4, 3.6, 0.6, 0, open + 4.9, 0, WHITE);
  },

  hatch(b, p) {
    const w = p.w ?? 2.6, h = p.h ?? 2.0, d = p.d ?? 1.6;
    for (const s of [-1, 1]) {
      const z = s * (d / 2 + 0.04);
      b.box(w, h, 0.05, 0, h / 2 + 0.3, z, 0x15100c);
      b.box(w + 0.5, 0.35, 0.2, 0, h + 0.45, z + s * 0.08, SILVER);
      for (const sx of [-1, 1]) b.box(0.25, h + 0.3, 0.2, sx * (w / 2 + 0.12), (h + 0.3) / 2 + 0.3, z + s * 0.08, SILVER);
      b.glowBox(w * 0.8, 0.08, 0.06, 0, h + 0.2, z + s * 0.13, HOT);
      for (const sx of [-1, 1]) b.glowBox(0.18, 0.18, 0.08, sx * (w / 2 + 0.12), h + 0.8, z + s * 0.12, 0xff3020);
    }
  },

  hookRail(b, p) {
    const len = p.w ?? 20, h = p.h ?? 4.2;
    b.box(len, 0.22, 0.22, 0, h, 0, SILVER);
    b.box(len, 0.06, 0.3, 0, h + 0.14, 0, GOLD);
    for (let x = -len / 2 + 1; x <= len / 2; x += 6) {
      b.box(0.3, h + 0.5, 0.3, x, (h + 0.5) / 2, -1.3, WHITE);
      b.box(0.24, 0.24, 1.5, x, h + 0.35, -0.6, WHITE);
      b.box(0.5, 0.1, 0.5, x, 0.05, -1.3, SILVER);
    }
  },

  conduit(b, p) {
    const len = p.w ?? 10, rh = p.h ?? 0;
    b.box(len, 0.16, 0.6, 0, 0.08, 0, SILVER);
    b.box(len, 0.03, 0.22, 0, 0.17, 0, 0x2a6a8a, 0, true);
    for (const s of [-1, 1]) b.box(len, 0.05, 0.06, 0, 0.18, s * 0.27, GOLD);
    for (let x = -len / 2 + 1.5; x < len / 2; x += 3) b.box(0.18, 0.2, 0.66, x, 0.1, 0, WHITE);
    if (rh > 0) {
      b.box(0.7, rh, 0.7, len / 2, rh / 2, 0, SILVER);
      b.box(0.25, rh, 0.05, len / 2, rh / 2, 0.37, 0x2a6a8a, 0, true);
      b.box(1.0, 0.4, 1.0, len / 2, rh + 0.2, 0, GOLD);
    }
  },

  platePress(b, p) {
    const w = p.w ?? 4.4, d = p.d ?? 3, h = p.h ?? 5;
    for (const sx of [-1, 1]) {
      b.box(0.6, h, d, sx * (w / 2 - 0.3), h / 2, 0, WHITE);
      b.box(0.65, 0.3, d + 0.1, sx * (w / 2 - 0.3), h * 0.4, 0, GOLD);
      b.glowBox(0.08, h * 0.6, 0.08, sx * (w / 2 - 0.3), h * 0.5, d / 2 + 0.02, 0xbfe8ff);
    }
    b.box(w + 0.3, 1.2, d, 0, h + 0.6, 0, WHITE);
    b.box(w + 0.4, 0.15, d + 0.1, 0, h + 1.25, 0, GOLD);
    b.cyl(0.5, 1.2, 0, h + 1.8, 0, SILVER, false, 12);
    b.glowBox(0.25, 0.25, 0.25, 0, h + 2.5, 0, 0x40e0ff);
  },

  slagTrough(b, p) {
    // encloses the 'low' terrain box of the same footprint (slightly larger: no z-fighting)
    const w = p.w ?? 1, d = p.d ?? 5, h = p.h ?? 0.8;
    b.box(w + 0.1, h + 0.04, d + 0.1, 0, (h + 0.04) / 2, 0, 0x6a6e74);
    b.box(w + 0.2, 0.1, d + 0.2, 0, h + 0.06, 0, SILVER);
    b.box(w * 0.7, 0.04, d * 0.94, 0, h + 0.12, 0, HOT, 0, true);
    b.box(w * 0.35, 0.04, d * 0.8, 0, h + 0.14, 0, 0xffc060, 0, true);
    for (const s of [-1, 1]) b.box(w + 0.22, 0.16, 0.16, 0, h * 0.5, s * (d / 2 + 0.06), GOLD);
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
  sanctumGate(p) {
    const w = p.w ?? 10;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 + 1.3), z: 0, w: 2.6, d: 3.2, h: 13 }));
  },
  platePress(p) {
    const w = p.w ?? 4.4, d = p.d ?? 3;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 - 0.3), z: 0, w: 0.6, d, h: p.h ?? 5 }));
  },
};

/** Local prop point -> world (same yaw convention as the props: x' = x cos + z sin, z' = -x sin + z cos). */
function world(p: PropDef, lx: number, lz: number) {
  const r = p.rot ?? 0, c = Math.cos(r), s = Math.sin(r);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

/** Phase 8: animated pieces requested by sanctum kinds (played by env/runtime.ts). */
export const SANCTUM_ANIMS: Record<string, (p: PropDef) => PropAnim[]> = {
  hookRail(p) {
    const len = p.w ?? 20, h = p.h ?? 4.2;
    const a = world(p, -len / 2 + 0.3, 0), b = world(p, len / 2 - 0.3, 0);
    return [{ type: 'belt', ax: a.x, az: a.z, bx: b.x, bz: b.z, y: h - 0.15, cargo: 'carcass', speed: 0.8 }];
  },
  conduit(p) {
    const len = p.w ?? 10, rh = p.h ?? 0;
    const a = world(p, -len / 2, 0), b = world(p, len / 2, 0);
    const out: PropAnim[] = [{ type: 'belt', ax: a.x, az: a.z, bx: b.x, bz: b.z, y: 0.22, cargo: 'pulse', speed: 5 }];
    if (rh > 0) out.push({ type: 'belt', ax: b.x, az: b.z, bx: b.x, bz: b.z, y: 0.3, by: rh, cargo: 'pulse', speed: 4 });
    return out;
  },
  disassembly(p) {
    const w = p.w ?? 8, d = p.d ?? 4, r = p.rot ?? 0, out: PropAnim[] = [];
    [-0.25, 0.25].forEach((k, i) => {
      const side = i ? -1 : 1; // one arm from each side beam, reaching to the belt under the centre line
      const pv = world(p, k * w, side * (d / 2 - 0.2));
      out.push({ type: 'arm', x: pv.x, y: 2.7, z: pv.z, yaw: r + side * Math.PI / 2, len: d / 2 - 0.35, phase: (p.z * 0.17 + i * 0.5) % 1 });
    });
    return out;
  },
  coreRig(p) {
    // cores lifted from the remains belt (local +X at distance d) up into the rig, then up its spine
    const dist = p.d ?? 6, h = p.h ?? 5.5;
    const a = world(p, dist, 0), c = world(p, 0.9, 0);
    return [
      { type: 'belt', ax: a.x, az: a.z, bx: c.x, bz: c.z, y: 1.15, by: h - 0.9, cargo: 'core', speed: 0.9 },
      { type: 'belt', ax: p.x, az: p.z, bx: p.x, bz: p.z, y: h * 0.6 + 1.0, by: h + 2.2, cargo: 'core', speed: 0.6 },
    ];
  },
  platePress(p) {
    return [{ type: 'press', x: p.x, z: p.z, rot: (p.rot ?? 0), h: p.h ?? 5, w: (p.w ?? 4.4) - 0.4 }];
  },
};
