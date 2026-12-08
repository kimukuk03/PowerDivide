import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type LocalBox, type PropBuildFn } from './builder';

/**
 * Phase 7: industrial machinery and upper-city architecture.
 * Industrial (w = local X, d = local Z, h = height):
 *  press      huge stamping press; its ram is animated by env/runtime.ts
 *  crane      gantry crane spanning w along local X (legs collide only); trolley animated
 *  smelter    tall vessel with a glowing mouth + chimney (r = w/2)
 *  floorMark  painted floor ring / box lines (arena, loading bays): color = paint
 * Phase 8 mid-boss checkpoint (industrial -> upper-city gate):
 *  blastWall    concrete blast wall with hazard band + scorch (collide whole; bullet-blocking cover)
 *  floodlight   tall mast with a floodlight head aimed along local +Z + a pale light pool on the
 *               ground (only the mast collides)
 *  watchPlatform raised guard deck on four legs with railings, searchlight and ladder (collide whole)
 *  arenaFloor   steel deck plates, hazard ring, purge emblem and impact cracks (flat, w = diameter)
 *  checkGate    heavy military frame dressing a shut gate of width w (pylons collide, opening stays
 *               empty for the main agent's shutter), warning lights, purge sign
 *  scorch       burn marks / blast soot over w x d (flat)
 *  purgeBanner  tall red-black regime banner on a T-pole (no collision)
 * Upper city (white / silver, different scale and structure from the slum):
 *  paving     light stone tiles over w x d (color = base)
 *  colonnade  row of tall columns along local X with an architrave (each column collides)
 *  terrace    stepped terraced building (3 tiers stepping back toward local -Z)
 *  monument   stepped plinth + slender obelisk with a gold ring and a light core (w = plinth)
 *  fountain   round basin with glowing energy water (r = w/2)
 *  tower      tall slender tower with silver fins on a podium
 *  arch       ceremonial arch over an opening of width w (pylons collide only)
 *  lampW      elegant white street lamp (cold light)
 */

const WHITE = 0xe6eaef;
const SILVER = 0xb4bcc6;
const GOLD = 0xc8a040;

export const CITY_BUILDERS: Record<string, PropBuildFn> = {
  // ------------------------------------------------------------------ industrial
  press(b, p) {
    const w = p.w ?? 5, d = p.d ?? 4, h = p.h ?? 7, col = p.color ?? 0x6a6040;
    b.box(w, 1.0, d, 0, 0.5, 0, 0x3a3c40);
    b.box(w * 0.7, 0.3, d * 0.7, 0, 1.15, 0, 0x2a2c30); // bed
    for (const sx of [-1, 1]) {
      b.box(0.9, h, d * 0.8, sx * (w / 2 - 0.45), h / 2, 0, col);
      for (let y = 1.4; y < h - 1; y += 0.8) b.box(0.95, 0.3, d * 0.82, sx * (w / 2 - 0.45), y, 0, y % 1.6 < 0.8 ? 0xd0a020 : 0x1c1c1c);
    }
    b.box(w + 0.4, 1.6, d, 0, h + 0.8, 0, shade(col, 0.85));
    b.cyl(0.6, 1.4, 0, h + 2.3, 0, 0x4a4d52, false, 12); // hydraulic cylinder
    b.glowBox(0.3, 0.3, 0.3, w / 2 + 0.1, h + 1.2, d / 2, 0xffa030);
    b.glowBox(0.3, 0.3, 0.3, -w / 2 - 0.1, h + 1.2, d / 2, 0xffa030);
    // stamped plates waiting by the bed
    for (let i = 0; i < 3; i++) b.box(1.1, 0.06, 0.8, w / 2 + 0.9, 0.04 + i * 0.07, (i - 1) * 0.15, 0x8a8478);
  },

  crane(b, p) {
    const span = p.w ?? 24, h = p.h ?? 8, col = p.color ?? 0xd0a020;
    for (const sx of [-1, 1]) {
      const x = sx * span / 2;
      for (const sz of [-1, 1]) b.box(0.5, h, 0.5, x, h / 2, sz * 1.2, col);
      b.box(0.6, 0.4, 3.2, x, 0.2, 0, 0x3a3c40);
      for (let y = 1.5; y < h - 0.5; y += 2) b.rbox(0.15, 2.8, 0.15, x, y, 0, 0.7, 0, 0, shade(col, 0.8));
      b.box(0.6, 0.6, 3.0, x, h - 0.3, 0, col);
    }
    for (const sz of [-1, 1]) b.box(span + 0.6, 0.6, 0.4, 0, h + 0.1, sz * 0.8, col);
    for (let x = -span / 2 + 1; x < span / 2; x += 2) b.box(0.08, 0.6, 1.6, x, h + 0.1, 0, 0x1c1c1c);
    b.glowBox(0.3, 0.3, 0.3, -span / 2, h + 0.6, 0, 0xffa030);
    b.glowBox(0.3, 0.3, 0.3, span / 2, h + 0.6, 0, 0xffa030);
  },

  smelter(b, p) {
    const r = (p.w ?? 5) / 2, h = p.h ?? 7, col = p.color ?? 0x5a4a3a;
    b.cyl(r * 1.1, 0.6, 0, 0.3, 0, 0x3a3c40, false, 20);
    b.cyl(r, h * 0.7, 0, h * 0.35 + 0.6, 0, col, false, 20, r * 0.9);
    b.cyl(r * 0.9, h * 0.2, 0, h * 0.8 + 0.6, 0, shade(col, 0.8), false, 20, r * 0.45);
    b.cyl(r * 0.35, h * 0.5, 0, h * 1.15, 0, 0x3a3634, false, 12);
    for (const y of [1.2, h * 0.4, h * 0.65]) b.cyl(r * 1.03, 0.2, 0, y, 0, shade(col, 0.6), false, 20);
    // glowing tap hole + molten channel toward +Z
    b.glowBox(r * 0.7, 0.8, 0.1, 0, 1.6, r * 1.0, 0xff7020);
    b.box(0.6, 0.25, r * 0.9, 0, 0.5, r * 1.3, 0x2a2826);
    b.glowBox(0.35, 0.06, r * 0.85, 0, 0.64, r * 1.3, 0xff8a30);
    b.glowBox(0.4, 0.4, 0.4, 0, h * 1.4 + 0.2, 0, 0xff4030);
  },

  floorMark(b, p) {
    const w = p.w ?? 20, d = p.d ?? 0, col = p.color ?? 0xd0a020;
    if (!d) { // ring
      b.shape(new THREE.RingGeometry(w / 2 - 0.25, w / 2, 48), 0, 0.046, 0, -Math.PI / 2, 0, 0, col);
      b.shape(new THREE.RingGeometry(w / 2 - 1.4, w / 2 - 1.15, 48), 0, 0.046, 0, -Math.PI / 2, 0, 0, shade(col, 0.6));
      return;
    }
    for (const s of [-1, 1]) {
      b.flat(w, 0.22, 0, s * (d / 2 - 0.11), col, 0, 0.046);
      b.flat(0.22, d, s * (w / 2 - 0.11), 0, col, 0, 0.046);
    }
  },

  // ------------------------------------------------------------------ Phase 8 mid-boss checkpoint
  blastWall(b, p) {
    const w = p.w ?? 4, d = p.d ?? 1.2, h = p.h ?? 2.6, col = p.color ?? 0x6a6e72;
    b.box(w, h, d, 0, h / 2, 0, col);
    b.box(w + 0.3, 0.35, d + 0.4, 0, 0.17, 0, shade(col, 0.7)); // footing
    b.box(w + 0.06, 0.12, d + 0.06, 0, h - 0.06, 0, 0xb0b4b8); // pale top edge (reads against the dark floor)
    // vertical seams + hazard band + soot on both long faces
    const along = w >= d, L = along ? w : d;
    for (const s of [-1, 1]) {
      for (let u = -L / 2 + 1.2; u < L / 2 - 0.4; u += 1.2) {
        if (along) b.box(0.05, h * 0.92, 0.04, u, h / 2, s * (d / 2 + 0.02), shade(col, 0.6));
        else b.box(0.04, h * 0.92, 0.05, s * (w / 2 + 0.02), h / 2, u, shade(col, 0.6));
      }
      for (let u = -L / 2 + 0.3; u < L / 2 - 0.2; u += 0.6) {
        const c = Math.round(u / 0.6) % 2 ? 0xd0a020 : 0x1c1c1c;
        if (along) b.box(0.6, 0.3, 0.04, u + 0.3, 0.7, s * (d / 2 + 0.03), c);
        else b.box(0.04, 0.3, 0.6, s * (w / 2 + 0.03), 0.7, u + 0.3, c);
      }
      if (b.rnd() < 0.7) {
        const u = (b.rnd() - 0.5) * L * 0.6;
        if (along) b.box(1.2, 1.0, 0.03, u, h * 0.62, s * (d / 2 + 0.04), 0x24201c);
        else b.box(0.03, 1.0, 1.2, s * (w / 2 + 0.04), h * 0.62, u, 0x24201c);
      }
    }
  },

  floodlight(b, p) {
    const h = p.h ?? 7;
    b.box(1.0, 0.3, 1.0, 0, 0.15, 0, 0x3a3c40);
    b.box(0.3, h, 0.3, 0, h / 2, 0, 0x5a5f66);
    for (let y = 1; y < h - 1; y += 1.4) b.rbox(0.08, 1.4, 0.08, 0.16, y + 0.7, 0, 0, 0, 0.5, 0x4a4d52);
    b.box(2.6, 0.2, 0.3, 0, h, 0, 0x4a4d52);
    for (const sx of [-0.9, 0, 0.9]) {
      b.rbox(0.7, 0.55, 0.45, sx, h + 0.3, 0.25, 0.55, 0, 0, 0x2a2c30);
      b.rbox(0.56, 0.42, 0.05, sx, h + 0.22, 0.49, 0.55, 0, 0, 0xfff6dc, true);
    }
    // pale light pool where the lamps point (reads as lit ground, costs nothing)
    const reach = p.d ?? 9;
    b.disc(reach * 0.42, 0, reach, 0x7a7466, 0.04, 24);
    b.disc(reach * 0.26, 0, reach, 0x8e877a, 0.041, 20);
  },

  watchPlatform(b, p) {
    const w = p.w ?? 3, d = p.d ?? 3, h = p.h ?? 3.2, col = p.color ?? 0x5a5f66;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.3, h, 0.3, sx * (w / 2 - 0.2), h / 2, sz * (d / 2 - 0.2), col);
    for (const sz of [-1, 1]) b.rbox(0.12, Math.hypot(w, h) * 0.85, 0.12, 0, h / 2, sz * (d / 2 - 0.2), 0, 0, Math.atan2(w, h), shade(col, 0.8));
    b.box(w * 0.9, h - 0.4, d * 0.9, 0, (h - 0.4) / 2, 0, 0x4a4844); // sandbagged base (the whole footprint blocks)
    for (let y = 0.25; y < h - 0.6; y += 0.5) b.box(w * 0.92, 0.08, d * 0.92, 0, y, 0, 0x5a5448);
    b.box(w + 0.4, 0.25, d + 0.4, 0, h, 0, shade(col, 1.1));
    for (const s of [-1, 1]) {
      b.box(w + 0.4, 0.9, 0.08, 0, h + 0.55, s * (d / 2 + 0.16), 0x6a6e72);
      b.box(0.08, 0.9, d + 0.4, s * (w / 2 + 0.16), h + 0.55, 0, 0x6a6e72);
      b.box(w + 0.4, 0.1, 0.1, 0, h + 1.0, s * (d / 2 + 0.16), 0xd0a020);
    }
    // canopy + searchlight + red beacon
    for (const sx of [-1, 1]) b.box(0.12, 1.9, 0.12, sx * (w / 2), h + 1.05, -d / 2, col);
    b.rbox(w + 0.6, 0.08, d * 0.7, 0, h + 2.05, -d * 0.2, 0.12, 0, 0, 0x3a3c40);
    b.rbox(0.7, 0.5, 0.6, w * 0.3, h + 1.35, d * 0.3, 0.4, 0, 0, 0x2a2c30);
    b.rbox(0.5, 0.36, 0.05, w * 0.3, h + 1.3, d * 0.3 + 0.32, 0.4, 0, 0, 0xf0f8ff, true);
    b.glowBox(0.25, 0.25, 0.25, -w * 0.35, h + 2.3, -d * 0.35, 0xff3020);
    b.box(0.5, h + 0.9, 0.08, -w / 2 - 0.05, (h + 0.9) / 2, d / 2 + 0.1, 0x3a3c40); // ladder
  },

  arenaFloor(b, p) {
    const R = (p.w ?? 26) / 2;
    // steel deck plates (two tones) inside the ring
    for (let x = -R; x < R; x += 3) for (let z = -R; z < R; z += 3) {
      const cx = x + 1.5, cz = z + 1.5;
      if (Math.hypot(cx, cz) > R - 1.2) continue;
      b.flat(2.9, 2.9, cx, cz, ((Math.round(x / 3) + Math.round(z / 3)) & 1) ? 0x4a4c4e : 0x444648, 0, 0.036);
    }
    // hazard ring (yellow / black segments) + inner warning line
    const seg = 40;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      b.flat(0.6, (2 * Math.PI * R) / seg * 0.98, Math.cos(a) * (R - 0.5), Math.sin(a) * (R - 0.5), i % 2 ? 0xd0a020 : 0x1c1c1c, -a, 0.045);
    }
    b.shape(new THREE.RingGeometry(R - 2.2, R - 2.0, 48), 0, 0.046, 0, -Math.PI / 2, 0, 0, 0xa08030);
    // regime emblem: chevron + gear ring, slightly faded
    b.shape(new THREE.RingGeometry(2.6, 3.1, 32), 0, 0.047, 0, -Math.PI / 2, 0, 0, 0x8a2a20);
    for (const s of [-1, 1]) b.flat(0.6, 3.2, s * 0.9, 0.2, 0x8a2a20, s * 0.6, 0.047);
    // hammer impact cracks + soot
    for (let i = 0; i < 5; i++) {
      const a = b.rnd() * Math.PI * 2, r = 3 + b.rnd() * (R - 6);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      b.disc(0.9 + b.rnd() * 0.8, x, z, 0x262422, 0.048, 12);
      for (let k = 0; k < 5; k++) b.flat(0.07, 1.2 + b.rnd() * 1.4, x, z, 0x121110, b.rnd() * Math.PI, 0.049);
    }
  },

  checkGate(b, p) {
    const w = p.w ?? 10, h = p.h ?? 5.5, col = p.color ?? 0x50555c;
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 + 1.25);
      b.box(2.5, h, 2.4, x, h / 2, 0, col);
      b.box(2.7, 0.4, 2.6, x, 0.2, 0, shade(col, 0.7));
      for (let y = 0.6; y < h - 0.6; y += 0.8) b.box(2.55, 0.3, 2.45, x, y, 0, (y / 0.8) % 2 < 1 ? 0xd0a020 : 0x1c1c1c);
      // red warning lights on the inner faces (the gate is shut until the captain falls)
      for (const sz of [-1, 1]) {
        b.glowBox(0.3, 0.5, 0.1, x - sx * 1.27, h - 1, sz * 0.9, 0xff2a18);
        b.glowBox(0.3, 0.5, 0.1, x - sx * 1.27, 1.6, sz * 0.9, 0xff2a18);
      }
      b.glowBox(0.5, 0.5, 0.5, x, h + 2.25, 0, 0xff3020);
    }
    // overhead gantry + purge sign facing the arena (+Z)
    b.box(w + 5, 1.2, 1.6, 0, h + 1.1, 0, shade(col, 0.85));
    b.box(w + 5.2, 0.15, 1.7, 0, h + 1.75, 0, 0xd0a020);
    b.box(w * 0.6, 1.1, 0.12, 0, h + 1.1, 0.86, 0x2a1210);
    b.glowBox(w * 0.52, 0.18, 0.05, 0, h + 1.35, 0.93, 0xff4a20);
    b.glowBox(w * 0.52, 0.18, 0.05, 0, h + 0.85, 0.93, 0xff4a20);
    for (let i = 0; i < 6; i++) b.glowBox(0.25, 0.12, 1.64, -w / 2 + (w * (i + 0.5)) / 6, h + 0.47, 0, 0xffa030);
  },

  scorch(b, p) {
    const w = p.w ?? 6, d = p.d ?? 6;
    const n = Math.max(2, Math.round((w * d) / 10));
    for (let i = 0; i < n; i++) {
      const x = (b.rnd() - 0.5) * w * 0.8, z = (b.rnd() - 0.5) * d * 0.8, r = 0.7 + b.rnd() * 1.4;
      b.disc(r, x, z, 0x161412, 0.043 + i * 0.0002, 14);
      for (let k = 0; k < 4; k++) b.flat(0.18, r * 1.8, x, z, 0x1e1b18, b.rnd() * Math.PI, 0.044 + i * 0.0002);
    }
  },

  purgeBanner(b, p) {
    const h = p.h ?? 6, w = p.w ?? 1.6;
    b.box(0.5, 0.3, 0.5, 0, 0.15, 0, 0x3a3c40);
    b.box(0.16, h, 0.16, 0, h / 2, 0, 0x4a4d52);
    b.box(w + 0.4, 0.12, 0.12, 0, h - 0.1, 0, 0x4a4d52);
    b.box(w, h * 0.55, 0.05, 0, h - 0.2 - h * 0.275, 0.1, 0x7a1612);
    b.box(w, 0.18, 0.06, 0, h - 0.3, 0.1, 0x1c1c1c);
    b.box(w, 0.18, 0.06, 0, h - 0.2 - h * 0.55, 0.1, 0x1c1c1c);
    b.box(w * 0.5, w * 0.5, 0.06, 0, h - 0.2 - h * 0.25, 0.12, 0xd8d4c8);
    b.rbox(w * 0.12, w * 0.55, 0.07, 0, h - 0.2 - h * 0.25, 0.14, 0, 0, 0.6, 0x1c1c1c);
  },

  // ------------------------------------------------------------------ upper city
  paving(b, p) {
    const w = p.w ?? 10, d = p.d ?? 10, col = p.color ?? 0x9aa0a8;
    b.flat(w, d, 0, 0, col, 0, 0.033);
    const joint = shade(col, 0.82), step = 2.5;
    for (let x = -w / 2 + step; x < w / 2 - 0.1; x += step) b.flat(0.06, d, x, 0, joint, 0, 0.036);
    for (let z = -d / 2 + step; z < d / 2 - 0.1; z += step) b.flat(w, 0.06, 0, z, joint, 0, 0.036);
    // bright border band
    for (const s of [-1, 1]) {
      b.flat(w, 0.4, 0, s * (d / 2 - 0.2), shade(col, 1.18), 0, 0.038);
      b.flat(0.4, d, s * (w / 2 - 0.2), 0, shade(col, 1.18), 0, 0.038);
    }
  },

  colonnade(b, p) {
    const len = p.w ?? 20, h = p.h ?? 7, d = p.d ?? 1.6, col = p.color ?? WHITE;
    for (const x of columnXs(len)) column(b, x, 0, h, col);
    b.box(len + 1.2, 0.7, d, 0, h + 0.35, 0, col);
    b.box(len + 1.5, 0.25, d + 0.3, 0, h + 0.82, 0, shade(col, 0.92));
    b.box(len + 1.0, 0.08, 0.04, 0, h + 0.2, d / 2 + 0.02, GOLD);
    b.box(len * 0.98, 0.1, 0.05, 0, h + 0.55, d / 2 + 0.03, 0xbfe8ff, 0, true);
  },

  terrace(b, p) {
    const w = p.w ?? 22, d = p.d ?? 18, h = p.h ?? 12, col = p.color ?? WHITE;
    const tiers = [[1, 1, 0.42], [0.86, 0.64, 0.72], [0.62, 0.34, 1]];
    let y0 = 0;
    tiers.forEach(([kw, kd, kh], i) => {
      const tw = w * kw, td = d * kd, th = h * kh - y0;
      const z = -d / 2 + td / 2;
      b.box(tw, th, td, 0, y0 + th / 2, z, i === 1 ? shade(col, 0.96) : col);
      // glass band + balustrade + planters at the tier's front edge
      b.box(tw * 0.9, th * 0.32, 0.05, 0, y0 + th * 0.55, z + td / 2 + 0.03, 0x9ab8d0, 0, true);
      b.box(tw, 0.12, 0.25, 0, y0 + th + 0.9, z + td / 2 - 0.15, SILVER);
      for (let x = -tw / 2 + 0.3; x <= tw / 2; x += 1.1) b.box(0.08, 0.9, 0.08, x, y0 + th + 0.45, z + td / 2 - 0.15, SILVER);
      for (let x = -tw / 2 + 2; x < tw / 2 - 1; x += 4) {
        b.box(1.6, 0.5, 0.7, x, y0 + th + 0.25, z + td / 2 - 0.7, SILVER);
        b.box(1.4, 0.08, 0.5, x, y0 + th + 0.52, z + td / 2 - 0.7, 0x60e0c0, 0, true);
      }
      b.box(tw + 0.3, 0.25, td + 0.3, 0, y0 + th + 0.05, z, shade(col, 0.9));
      y0 = h * kh;
    });
    // entrance portal at ground level
    b.box(4, 3.6, 0.3, 0, 1.8, d / 2 + 0.1, 0x2a3038);
    b.box(4.6, 0.3, 0.5, 0, 3.75, d / 2 + 0.2, GOLD);
    b.glowBox(3.6, 0.1, 0.1, 0, 3.4, d / 2 + 0.3, 0xbfe8ff);
    for (const sx of [-1, 1]) b.cyl(0.35, 3.6, sx * 2.6, 1.8, d / 2 + 0.4, col, false, 12);
  },

  monument(b, p) {
    const w = p.w ?? 5, h = p.h ?? 12;
    for (let i = 0; i < 3; i++) b.box(w * (1 - i * 0.2), 0.5, w * (1 - i * 0.2), 0, 0.25 + i * 0.5, 0, i === 2 ? SILVER : WHITE);
    b.box(w * 0.42, 0.06, w * 0.42 + 0.02, 0, 1.52, 0, GOLD);
    b.cyl(w * 0.16, h, 0, 1.5 + h / 2, 0, WHITE, false, 4, w * 0.05);
    b.ring(w * 0.3, 0.12, 0, 1.5 + h * 0.62, 0, GOLD, false, 24);
    b.cyl(w * 0.09, 0.9, 0, 1.5 + h * 0.62, 0, 0xbfe8ff, true, 8);
    b.glowBox(0.3, 0.3, 0.3, 0, 1.5 + h + 0.2, 0, 0xfff4d0);
    // four light lances around the base
    for (let k = 0; k < 4; k++) {
      const a = (k + 0.5) * Math.PI / 2;
      b.box(0.25, 2.4, 0.25, Math.cos(a) * w * 0.62, 1.2, Math.sin(a) * w * 0.62, SILVER);
      b.glowBox(0.18, 0.5, 0.18, Math.cos(a) * w * 0.62, 2.6, Math.sin(a) * w * 0.62, 0xbfe8ff);
    }
  },

  fountain(b, p) {
    const r = (p.w ?? 6) / 2;
    b.cyl(r, 0.6, 0, 0.3, 0, WHITE, false, 28);
    b.cyl(r * 0.9, 0.05, 0, 0.58, 0, 0x60d8ff, true, 28);
    b.ring(r - 0.1, 0.12, 0, 0.62, 0, SILVER, false, 28);
    b.cyl(r * 0.25, 1.6, 0, 1.2, 0, WHITE, false, 12, r * 0.12);
    b.cyl(r * 0.4, 0.15, 0, 1.95, 0, SILVER, false, 16);
    b.cyl(r * 0.1, 0.8, 0, 2.4, 0, 0x9fe8ff, true, 8);
  },

  tower(b, p) {
    const w = p.w ?? 12, d = p.d ?? 12, h = p.h ?? 24, col = p.color ?? WHITE;
    b.box(w, 3.2, d, 0, 1.6, 0, shade(col, 0.95));
    b.box(w + 0.3, 0.3, d + 0.3, 0, 3.3, 0, GOLD);
    const sw = w * 0.62, sd = d * 0.62;
    b.box(sw, h, sd, 0, 3.4 + h / 2, 0, col);
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.5, h * 1.05, 0.5, sx * sw / 2, 3.4 + h * 0.525, sz * sd / 2, SILVER);
    for (let y = 5; y < h + 2; y += 3) {
      b.box(sw * 0.8, 0.5, 0.05, 0, y, sd / 2 + 0.03, 0xbfe0f4, 0, true);
      b.box(0.05, 0.5, sd * 0.8, sw / 2 + 0.03, y, 0, 0xbfe0f4, 0, true);
      b.box(0.05, 0.5, sd * 0.8, -sw / 2 - 0.03, y, 0, 0xbfe0f4, 0, true);
    }
    b.cyl(sw * 0.35, 2.5, 0, 3.4 + h + 1.25, 0, SILVER, false, 8, sw * 0.1);
    b.ring(sw * 0.36, 0.12, 0, 3.4 + h + 0.4, 0, GOLD, false, 20);
    b.glowBox(0.4, 0.4, 0.4, 0, 3.4 + h + 2.8, 0, 0xff3040);
    // ground floor portal
    b.box(3.2, 2.8, 0.2, 0, 1.4, d / 2 + 0.05, 0x2a3038);
    b.glowBox(3.0, 0.1, 0.1, 0, 2.9, d / 2 + 0.12, 0xbfe8ff);
  },

  arch(b, p) {
    const w = p.w ?? 10, h = p.h ?? 8, col = p.color ?? WHITE;
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 + 0.9);
      b.box(1.8, h, 1.8, x, h / 2, 0, col);
      b.box(2.1, 0.4, 2.1, x, 0.2, 0, SILVER);
      b.box(2.0, 0.25, 2.0, x, h - 0.6, 0, GOLD);
      b.box(0.12, h * 0.7, 0.05, x, h * 0.45, 0.93, 0xbfe8ff, 0, true);
    }
    b.box(w + 3.6, 1.4, 2.0, 0, h + 0.7, 0, col);
    b.box(w + 3.9, 0.3, 2.3, 0, h + 1.55, 0, shade(col, 0.9));
    b.box(w * 0.5, 0.12, 0.05, 0, h + 0.7, 1.02, GOLD);
    b.glowBox(1.0, 1.0, 0.06, 0, h + 0.7, 1.04, 0xfff0c8);
  },

  lampW(b, p) {
    const h = p.h ?? 5.5;
    b.box(0.5, 0.25, 0.5, 0, 0.12, 0, SILVER);
    b.cyl(0.09, h, 0, h / 2, 0, WHITE, false, 8);
    b.ring(0.35, 0.04, 0, h - 0.3, 0, GOLD, false, 16);
    b.cyl(0.22, 0.5, 0, h + 0.1, 0, 0xeaf6ff, true, 10);
    b.cyl(0.28, 0.08, 0, h + 0.38, 0, SILVER, false, 10);
  },
};

/** Column x positions of a colonnade of length `len` (one every ~4 m, both ends included). */
export function columnXs(len: number): number[] {
  const n = Math.max(2, Math.round(len / 4) + 1);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(-len / 2 + (len * i) / (n - 1));
  return out;
}

/** A tall classical-futurist column (plinth, fluted shaft, gold-banded capital). */
export function column(b: Parameters<PropBuildFn>[0], x: number, z: number, h: number, col: number, r = 0.42) {
  b.box(r * 2.6, 0.5, r * 2.6, x, 0.25, z, SILVER);
  b.cyl(r, h - 1.1, x, 0.5 + (h - 1.1) / 2, z, col, false, 12);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    b.box(0.07, h - 1.3, 0.07, x + Math.cos(a) * r * 0.98, 0.5 + (h - 1.1) / 2, z + Math.sin(a) * r * 0.98, shade(col, 0.88));
  }
  b.cyl(r * 1.15, 0.12, x, h - 0.66, z, GOLD, false, 12);
  b.box(r * 2.5, 0.5, r * 2.5, x, h - 0.35, z, col);
}

export const CITY_COLLIDERS: Record<string, (p: PropDef) => LocalBox[]> = {
  colonnade(p) {
    return columnXs(p.w ?? 20).map((x) => ({ x, z: 0, w: 1.1, d: 1.1, h: p.h ?? 7 }));
  },
  crane(p) {
    const span = p.w ?? 24, h = p.h ?? 8;
    return [-1, 1].map((sx) => ({ x: sx * span / 2, z: 0, w: 0.8, d: 3.2, h }));
  },
  arch(p) {
    const w = p.w ?? 10, h = p.h ?? 8;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 + 0.9), z: 0, w: 2.0, d: 2.0, h }));
  },
  lampW() { return [{ x: 0, z: 0, w: 0.5, d: 0.5, h: 5 }]; },
  floodlight(p) { return [{ x: 0, z: 0, w: 0.8, d: 0.8, h: p.h ?? 7 }]; },
  checkGate(p) {
    const w = p.w ?? 10, h = p.h ?? 5.5;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 + 1.25), z: 0, w: 2.5, d: 2.4, h }));
  },
};
