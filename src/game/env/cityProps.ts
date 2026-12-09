import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type LocalBox, type PropAnim, type PropBuildFn } from './builder';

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
 * Phase 10A:
 *  millHall   production hall: portal frames, sawtooth roof, smoke stacks, ducts, pipe bundle, loading
 *             bays (collide whole; occluder) - replaces the plain factory / warehouse boxes
 *  industry   cooling towers / stacks / blast furnace / gas holders beyond the outer wall (merged)
 *  milGate    military checkpoint gate dressing (pylons, gantry, floodlights, boom barriers; occluder)
 *  weldGantry robot welding station over a belt: posts on local -Z (collide), two animated arms
 *  pipeBridge high pipe truss along local X between two roofs (occluder)
 *  tower / terrace  reworked: setback tiers, mullion fins, sky garden, crown frame / piers, pavilion
 *  spire      energy mast with floating rings and a crystal (plinth collides)
 *  cityscape  refined towers, sky bridges and a monorail beyond the outer wall (merged)
 *  guideLines glowing lane lines + chevrons on the boulevard (flat)
 *  planter    white planter with geometric trees over a low plaza wall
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
      // Phase 10A: ordered white piers across the front + a gold cornice line under the parapet
      for (let x = -tw / 2 + 1.5; x < tw / 2 - 1; x += 3) b.box(0.35, th, 0.3, x, y0 + th / 2, z + td / 2 + 0.12, shade(col, 1.02));
      b.box(tw + 0.32, 0.1, 0.1, 0, y0 + th - 0.2, z + td / 2 + 0.2, GOLD);
      y0 = h * kh;
    });
    // Phase 10A: rooftop pavilion over the top tier: slim columns, gold ring roof, glowing energy dome
    { const z = -d / 2 + d * 0.17, y = h + 0.2;
      for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; b.cyl(0.14, 2.6, Math.cos(a) * 2.2, y + 1.3, z + Math.sin(a) * 2.2, col, false, 8); }
      b.cyl(2.6, 0.3, 0, y + 2.75, z, col, false, 18);
      b.ring(2.6, 0.08, 0, y + 2.95, z, GOLD, false, 24);
      b.shape(new THREE.SphereGeometry(1.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, y + 0.1, z, 0, 0, 0, 0xbfeaff, true); }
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
    // Phase 10A: an ordered setback tower instead of one white box: colonnaded podium with a gold
    // cornice, three tiers stepping in with silver mullion fins and lit glass bands, a sky garden on
    // the first setback, an open crown frame around a glowing energy core
    const w = p.w ?? 12, d = p.d ?? 12, h = p.h ?? 24, col = p.color ?? WHITE;
    b.box(w, 3.2, d, 0, 1.6, 0, shade(col, 0.95));
    b.box(w + 0.3, 0.3, d + 0.3, 0, 3.3, 0, GOLD);
    for (let x = -w / 2 + 1; x <= w / 2 - 0.9; x += (w - 2) / 5) b.cyl(0.28, 3.2, x, 1.6, d / 2 + 0.35, col, false, 10);
    b.box(w, 0.35, 0.9, 0, 3.05, d / 2 + 0.4, col);
    const tiers = [[0.66, 0.5], [0.52, 0.32], [0.38, 0.18]];
    let y = 3.4;
    tiers.forEach(([k, kh], i) => {
      const sw = w * k, sd = d * k, th = h * kh;
      b.box(sw, th, sd, 0, y + th / 2, 0, i === 1 ? shade(col, 0.97) : col);
      // lit glass bands on all four faces, between fins
      for (let gy = y + 1.4; gy < y + th - 0.6; gy += 2.4) {
        b.box(sw * 0.86, 0.7, 0.05, 0, gy, sd / 2 + 0.03, 0xbfe0f4, 0, true);
        b.box(sw * 0.86, 0.7, 0.05, 0, gy, -sd / 2 - 0.03, 0xbfe0f4, 0, true);
        b.box(0.05, 0.7, sd * 0.86, sw / 2 + 0.03, gy, 0, 0xbfe0f4, 0, true);
        b.box(0.05, 0.7, sd * 0.86, -sw / 2 - 0.03, gy, 0, 0xbfe0f4, 0, true);
      }
      // silver mullion fins (front / back) + corner piers
      for (const fx of [-0.33, 0, 0.33]) for (const s of [-1, 1]) b.box(0.18, th, 0.45, fx * sw, y + th / 2, s * (sd / 2 + 0.2), SILVER);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.55, th + 0.3, 0.55, sx * sw / 2, y + th / 2 + 0.15, sz * sd / 2, SILVER);
      y += th;
      b.box(sw + 0.5, 0.3, sd + 0.5, 0, y + 0.15, 0, GOLD);
      if (i === 0) { // sky garden on the first setback: planters + glowing trees
        for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
          const x = sx * (sw / 2 - 0.9), z = sz * (sd / 2 - 0.9);
          b.cyl(0.08, 0.9, x, y + 0.75, z, 0x8a8478, false, 6);
          b.cyl(0.6, 1.2, x, y + 1.6, z, 0x6ab88a, false, 8, 0.05);
        }
      }
      y += 0.3;
    });
    // crown: four slim posts and two gold rings around a glowing core, beacon on top
    const cw = w * 0.38 * 0.5;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.3, 4.2, 0.3, sx * cw, y + 2.1, sz * cw, SILVER);
    b.ring(cw * 1.3, 0.12, 0, y + 1.4, 0, GOLD, false, 24);
    b.ring(cw * 1.3, 0.12, 0, y + 3.6, 0, GOLD, false, 24);
    b.cyl(cw * 0.45, 2.4, 0, y + 2.4, 0, 0xbfeaff, true, 8);
    b.cyl(0.12, 3, 0, y + 5.5, 0, SILVER, false, 6);
    b.glowBox(0.4, 0.4, 0.4, 0, y + 7.1, 0, 0xff3040);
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

  // ------------------------------------------------------------------ Phase 10A industrial
  millHall(b, p) {
    // a working production hall instead of a plain box: exposed steel portal frames along both long
    // faces carrying a sawtooth north-light roof, two smoke stacks, roof ducts and fans, a pipe bundle
    // along the wall and lit loading bays (collides as the w x d x h box)
    const w = p.w ?? 12, d = p.d ?? 40, h = p.h ?? 7, col = p.color ?? 0x4e5358;
    const alongX = w >= d, L = alongX ? w : d, D = alongX ? d : w;
    const P = (u: number, v: number): [number, number] => (alongX ? [u, v] : [v, u]);
    const box = (lu: number, hy: number, dv: number, u: number, y: number, v: number, c: number, glow = false) => {
      const [x, z] = P(u, v);
      b.box(alongX ? lu : dv, hy, alongX ? dv : lu, x, y, z, c, 0, glow);
    };
    const steel = 0x3e4246, rust = 0x6a4a32;
    box(L, h, D, 0, h / 2, 0, col);
    box(L + 0.3, 0.9, D + 0.3, 0, 0.45, 0, shade(col, 0.7)); // concrete plinth
    box(L * 0.96, 0.3, 0.05, 0, h - 1.3, D / 2 + 0.03, shade(0xd8b060, 0.55), true);
    box(L * 0.96, 0.3, 0.05, 0, h - 1.3, -D / 2 - 0.03, shade(0xd8b060, 0.55), true);
    // portal frames: outside columns on both faces, a girder across the roof
    const nb = Math.max(2, Math.round(L / 6));
    for (let i = 0; i <= nb; i++) {
      const u = -L / 2 + (L * i) / nb;
      for (const s of [-1, 1]) {
        box(0.5, h + 2.2, 0.5, u, (h + 2.2) / 2, s * (D / 2 + 0.3), steel);
        if (i < nb) { const [ax, az] = P(u, s * (D / 2 + 0.3)), [cx, cz] = P(u + L / nb, s * (D / 2 + 0.3)); b.beam(ax, 1.2, az, cx, h, cz, 0.16, shade(steel, 1.2)); }
      }
      box(0.4, 0.6, D + 1.1, u, h + 2.0, 0, steel);
    }
    // sawtooth roof: teeth across the hall, glazing lit from inside (dim amber)
    const teeth = Math.max(2, Math.round(L / 3.5));
    for (let i = 0; i < teeth; i++) {
      const u = -L / 2 + (L * (i + 0.5)) / teeth, tl = L / teeth;
      const [x, z] = P(u - tl * 0.1, 0);
      b.rbox(alongX ? tl * 1.02 : D * 0.98, 0.12, alongX ? D * 0.98 : tl * 1.02, x, h + 0.75, z, alongX ? 0 : -0.42, 0, alongX ? 0.42 : 0, shade(col, 0.85));
      box(0.06, 1.25, D * 0.94, u + tl * 0.38, h + 0.7, 0, 0x2e3a40);
      box(0.08, 0.12, D * 0.9, u + tl * 0.38, h + 0.25, 0, 0xc89a50, true);
    }
    // two smoke stacks at the far end, bands and a red aviation light
    for (const k of [0, 1]) {
      const [x, z] = P(-L / 2 + 2.2 + k * 2.6, -D * 0.2 + k * 0.8);
      const sh = h + 11 + k * 3;
      b.cyl(0.85, sh, x, sh / 2, z, k ? 0x6a5a4a : 0x5a4a3a, false, 12, 0.7);
      for (const y of [h + 1, sh * 0.7, sh - 0.5]) b.cyl(0.9, 0.3, x, y, z, rust, false, 12);
      b.cyl(0.75, 0.2, x, sh + 0.1, z, 0x1c1a18, false, 12);
      b.glowBox(0.3, 0.3, 0.3, x, sh + 0.4, z, 0xff3020);
    }
    // roof duct along the ridge + fans
    { const [x, z] = P(0, -D * 0.28); b.hcyl(0.55, L * 0.7, x, h + 1.9, z, 0x6a6e72, alongX ? 0 : Math.PI / 2, false, 10); }
    for (let i = 0; i < 3; i++) {
      const [x, z] = P(-L * 0.25 + i * L * 0.25, D * 0.25);
      b.cyl(0.8, 0.6, x, h + 1.7, z, 0x4a4d52, false, 12);
      b.ring(0.8, 0.08, x, h + 2.05, z, 0xd0a020, false, 16);
    }
    // pipe bundle along the +v wall at 3.4 m
    for (const [r, dv, c] of [[0.28, 0.65, 0x3a6a7a], [0.18, 1.05, 0x7a5a30], [0.14, 1.35, 0x5a5f63]] as [number, number, number][]) {
      const [x, z] = P(0, D / 2 + dv);
      b.hcyl(r, L * 0.96, x, 3.4 + r, z, c, alongX ? 0 : Math.PI / 2, false, 10);
    }
    // loading bays on both long faces: dark opening, hazard frame, lit interior strip, canopy
    const bays = Math.max(1, Math.floor(L / 14));
    for (let i = 0; i < bays; i++) {
      const u = -L / 2 + (L * (i + 0.5)) / bays;
      for (const s of [-1, 1]) {
        box(3.6, 3.6, 0.1, u, 2.7, s * (D / 2 + 0.06), 0x16181a);
        box(3.0, 0.14, 0.12, u, 4.2, s * (D / 2 + 0.08), 0xffc070, true);
        box(4.0, 0.25, 0.25, u, 4.65, s * (D / 2 + 0.12), 0xd0a020);
        box(4.4, 0.12, 1.6, u, 5.0, s * (D / 2 + 0.8), steel);
        for (const e of [-1, 1]) box(0.25, 3.6, 0.2, u + e * 1.95, 2.7, s * (D / 2 + 0.12), 0x1c1c1c);
      }
    }
  },

  industry(b, p) {
    // heavy industry packed beyond the map wall along local X (no collision, not an occluder):
    // cooling towers, smoke stacks on a boiler house, a blast furnace with its skip incline, gas
    // holders, linked by pipe bridges on trestles
    const len = p.w ?? 40, dep = p.d ?? 10;
    b.flat(len + 2, dep + 2, 0, 0, 0x26241f, 0, 0.03);
    const steel = 0x3e4246, rust = 0x6a4a32, conc = 0x6a6862;
    let u = -len / 2 + 2, k = Math.floor(b.rnd() * 4);
    const tops: number[] = [];
    while (u < len / 2 - 5) {
      const kind = k++ % 4;
      if (kind === 0) { // cooling tower (two cones) on columns
        const r = Math.min(dep * 0.48, 4.6), x = u + r;
        b.cyl(r, 9, x, 4.5, 0, conc, false, 20, r * 0.72);
        b.cyl(r * 0.72, 5, x, 11.5, 0, shade(conc, 1.05), false, 20, r * 0.82);
        b.cyl(r * 0.84, 0.3, x, 14.1, 0, 0x4a4844, false, 20);
        tops.push(x); u += r * 2 + 1.5;
      } else if (kind === 1) { // boiler house with two smoke stacks
        b.box(7, 6, dep * 0.8, u + 3.5, 3, 0, 0x4e5056);
        b.box(7.2, 0.3, dep * 0.82, u + 3.5, 6.1, 0, rust);
        for (const [dx, sh] of [[1.8, 24], [5, 20]]) {
          b.cyl(0.9, sh, u + dx, sh / 2, -dep * 0.1, 0x5a4a3a, false, 12, 0.7);
          for (const y of [8, sh * 0.75, sh - 0.4]) b.cyl(0.95, 0.35, u + dx, y, -dep * 0.1, y > sh - 1 ? 0xd0d0c8 : rust, false, 12);
          b.glowBox(0.35, 0.35, 0.35, u + dx, sh + 0.4, -dep * 0.1, 0xff3020);
        }
        b.glowBox(5.5, 0.35, 0.05, u + 3.5, 4.5, dep * 0.4 + 0.03, 0xffa040);
        tops.push(u + 3.5); u += 8.5;
      } else if (kind === 2) { // blast furnace: shell, bustle ring, downcomers, skip incline
        const x = u + 3.5;
        b.cyl(2.6, 4, x, 2, 0, 0x3a3836, false, 14);
        b.cyl(2.4, 9, x, 8.5, 0, rust, false, 14, 1.8);
        b.ring(2.7, 0.35, x, 5, 0, 0x5a5f63, false, 18);
        b.cyl(1.0, 6, x, 16, 0, steel, false, 10, 0.8);
        for (const s of [-1, 1]) b.beam(x + s * 0.8, 18.5, 0, x + s * 3.2, 4, s * 1.5, 0.5, steel);
        b.beam(x + 2.4, 13, 0.3, x + 7, 0.5, dep * 0.3, 0.6, shade(steel, 1.2)); // skip incline
        b.glowBox(1.6, 0.8, 0.05, x, 1.6, 2.62, 0xff6a20);
        tops.push(x); u += 9;
      } else { // gas holder in a lattice of columns with ring girders
        const r = Math.min(dep * 0.45, 4.2), x = u + r + 0.5;
        b.cyl(r * 0.94, 8, x, 4, 0, 0x5a6066, false, 18);
        b.cyl(r * 0.94, 0.4, x, 8.2, 0, shade(0x5a6066, 0.8), false, 18, r * 0.7);
        for (let a = 0; a < 8; a++) b.box(0.3, 10, 0.3, x + Math.cos(a * Math.PI / 4) * r, 5, Math.sin(a * Math.PI / 4) * r, steel);
        for (const y of [3.3, 6.6, 9.9]) b.ring(r, 0.14, x, y, 0, steel, false, 20);
        tops.push(x); u += r * 2 + 1.5;
      }
    }
    for (let i = 1; i < tops.length; i++) {
      const x0 = tops[i - 1], x1 = tops[i], xm = (x0 + x1) / 2;
      b.hcyl(0.4, x1 - x0, xm, 7.2, dep * 0.38, 0x3a6a7a);
      b.hcyl(0.25, x1 - x0, xm, 7.9, dep * 0.38, 0x7a5a30);
      b.box(0.3, 7, 0.3, xm, 3.5, dep * 0.38, steel);
      b.box(0.3, 0.3, 1.4, xm, 7.0, dep * 0.38, steel);
    }
  },

  milGate(b, p) {
    // the regime's slum -> industry checkpoint gate (opening w along local X, both faces): armoured
    // pylons on the wall stubs, an overhead gantry with floodlights and the regime sign, raised boom
    // barriers and camera turrets (no collision: the divider wall already shapes the opening)
    const w = p.w ?? 10, h = p.h ?? 6, col = p.color ?? 0x4e535a;
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 + 1.3);
      b.box(2.4, h, 1.6, x, h / 2, 0, col);
      b.box(2.7, 0.5, 1.9, x, 0.25, 0, shade(col, 0.7));
      for (let y = 0.8; y < h - 0.8; y += 0.9) b.box(2.45, 0.32, 1.65, x, y, 0, Math.round(y / 0.9) % 2 ? 0xd0a020 : 0x1c1c1c);
      // raised boom barrier (post on the slum side of the opening, red-white arm swung up)
      const bx = x - sx * 1.45;
      b.box(0.5, 1.0, 0.5, bx, 0.5, 1.2, 0x3a3c40);
      b.beam(bx, 1.0, 1.2, bx - sx * 1.2, 5.0, 1.2, 0.18, 0xe8e8e0);
      for (let k = 0; k < 4; k++) { const t = 0.15 + k * 0.22; b.beam(bx - sx * 1.2 * t, 1.0 + 4 * t, 1.2, bx - sx * 1.2 * (t + 0.1), 1.0 + 4 * (t + 0.1), 1.2, 0.2, 0xc02818); }
      // camera turret + spikes on top
      b.box(0.35, 0.8, 0.35, x, h + 0.4, 0, 0x3a3c40);
      b.rbox(0.6, 0.35, 0.35, x, h + 0.9, 0.25, 0.35, 0, 0, 0x2a2c30);
      b.glowBox(0.12, 0.12, 0.05, x, h + 0.88, 0.45, 0xff2a18);
      for (let k = -1; k <= 1; k++) b.cyl(0.12, 0.7, x + k * 0.7, h + 0.35, -0.5, 0x5a5f63, false, 4, 0.01);
    }
    // overhead gantry with the regime sign facing the slum (+Z) and three floodlights
    b.box(w + 5.6, 1.3, 1.4, 0, h + 0.65, 0, shade(col, 0.85));
    b.box(w + 5.8, 0.15, 1.5, 0, h + 1.35, 0, 0xd0a020);
    b.box(w * 0.55, 1.0, 0.1, 0, h + 0.65, 0.75, 0x2a1210);
    b.glowBox(w * 0.45, 0.14, 0.05, 0, h + 0.95, 0.81, 0x40d0ff);
    b.glowBox(w * 0.45, 0.14, 0.05, 0, h + 0.35, 0.81, 0x40d0ff);
    b.box(0.6, 0.6, 0.06, 0, h + 0.65, 0.82, 0xd8d4c8);
    for (const x of [-w * 0.33, 0, w * 0.33]) {
      b.rbox(0.8, 0.5, 0.5, x, h - 0.15, 0.6, -0.6, 0, 0, 0x2a2c30);
      b.rbox(0.66, 0.36, 0.05, x, h - 0.3, 0.83, -0.6, 0, 0, 0xfff6dc, true);
    }
    b.disc(w * 0.45, 0, 4.5, 0x5e5a50, 0.04, 24); // pale light pool on the slum side
  },

  weldGantry(b, p) {
    // a robot welding station over a belt along local X: posts on the -Z side only (the belt side stays
    // open), a cantilever beam over the belt carrying two animated arms (CITY_ANIMS), lamp, cabinet
    const len = p.w ?? 12, h = p.h ?? 4.2, steel = 0x4a4d52;
    for (const x of [-len / 2 + 0.6, len / 2 - 0.6]) {
      b.box(0.4, h + 0.4, 0.4, x, (h + 0.4) / 2, -1.6, steel);
      b.box(0.7, 0.3, 0.7, x, 0.15, -1.6, 0x3a3c40);
      b.beam(x, h - 1.4, -1.6, x, h, -0.4, 0.15, shade(steel, 1.2));
    }
    b.box(len, 0.45, 0.45, 0, h + 0.2, -1.6, 0xd0a020);
    b.box(len, 0.3, 0.3, 0, h + 0.1, -0.6, steel);
    for (let x = -len / 2 + 1.5; x < len / 2; x += 3) b.box(0.25, 0.25, 1.2, x, h + 0.15, -1.1, steel);
    b.glowBox(len * 0.6, 0.06, 0.2, 0, h - 0.1, -0.6, 0xffe0a0);
    // drop columns down to the arm shoulders (the arms pivot at 2.6 m, see CITY_ANIMS)
    for (const k of [-0.22, 0.22]) {
      b.box(0.32, h - 2.5, 0.32, k * len, (h + 2.5) / 2, -0.6, 0xd0a020);
      b.cyl(0.3, 0.4, k * len, 2.6, -0.6, 0x3a3c40, false, 10);
    }
    b.box(0.9, 1.6, 0.6, -len / 2 + 1.6, 0.8, -1.7, 0x3a5a62);
    for (let k = 0; k < 3; k++) b.glowBox(0.12, 0.12, 0.04, -len / 2 + 1.35 + k * 0.25, 1.3, -1.38, k === 2 ? 0xff4030 : 0x60ff90);
    b.box(len * 0.9, 0.12, 0.12, 0, h + 0.5, -1.4, 0x1c1c1c);
  },

  pipeBridge(b, p) {
    // a high pipe bridge along local X between two roofs (truss + four pipes + glowing flow line)
    const len = p.w ?? 26, h = p.h ?? 7.6, steel = 0x3e4246;
    for (const s of [-1, 1]) {
      b.box(len, 0.25, 0.25, 0, h, s * 0.9, steel);
      b.box(len, 0.25, 0.25, 0, h + 1.6, s * 0.9, steel);
      for (let x = -len / 2; x < len / 2 - 0.1; x += 2) b.beam(x, h, s * 0.9, x + 2, h + 1.6, s * 0.9, 0.12, shade(steel, 1.2));
    }
    for (const [r, z, y, c] of [[0.35, -0.4, 0.45, 0x3a6a7a], [0.35, 0.4, 0.45, 0x3a6a7a], [0.22, -0.4, 1.15, 0x7a5a30], [0.18, 0.4, 1.15, 0x5a5f63]] as [number, number, number, number][]) b.hcyl(r, len, 0, h + y, z, c, 0, false, 10);
    b.box(len, 0.06, 0.04, 0, h + 0.95, 0, 0x30d0ff, 0, true);
    for (const x of [-len / 2, len / 2]) b.box(1.2, 0.6, 2.4, x, h - 0.3, 0, steel);
  },

  // ------------------------------------------------------------------ Phase 10A upper city
  spire(b, p) {
    // energy mast: a faceted shaft on a stepped plinth, gold collars, glowing channels and floating
    // rings, a crystal at the top (the city has power to spare). Collides at the plinth only.
    const h = p.h ?? 13, col = p.color ?? WHITE;
    b.box(2.4, 0.4, 2.4, 0, 0.2, 0, SILVER);
    b.box(1.9, 0.5, 1.9, 0, 0.65, 0, col);
    b.box(2.0, 0.08, 2.0, 0, 0.94, 0, GOLD);
    b.cyl(0.55, h * 0.75, 0, 0.9 + h * 0.375, 0, col, false, 6, 0.32);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
      b.box(0.08, h * 0.7, 0.08, Math.cos(a) * 0.46, 0.9 + h * 0.36, Math.sin(a) * 0.46, 0x9fe8ff, -a, true);
      b.beam(Math.cos(a) * 0.9, 0.95, Math.sin(a) * 0.9, Math.cos(a) * 0.45, 3.2, Math.sin(a) * 0.45, 0.14, SILVER);
    }
    for (const t of [0.3, 0.55, 0.78]) b.cyl(0.5 - t * 0.2, 0.18, 0, 0.9 + h * 0.75 * t, 0, GOLD, false, 6);
    for (const [t, r] of [[0.42, 1.1], [0.66, 0.85], [0.88, 0.6]]) b.ring(r, 0.05, 0, 0.9 + h * t, 0, 0xbfe8ff, true, 24);
    b.cyl(0.32, 1.6, 0, 0.9 + h * 0.75 + 0.8, 0, 0xd8f4ff, true, 4, 0.02);
    b.cyl(0.32, 0.5, 0, 0.9 + h * 0.75 - 0.25, 0, 0xd8f4ff, true, 4);
    b.disc(1.8, 0, 0, 0xd2dae4, 0.039, 24); // pale lit ground
  },

  cityscape(b, p) {
    // refined towers beyond the map wall along local X (no collision, not an occluder): podiums,
    // setback shafts with silver fins and glass bands, crowns with rings, sky bridges, a monorail
    const len = p.w ?? 40, dep = p.d ?? 9;
    b.flat(len + 2, dep + 2, 0, 0, 0x9aa0a8, 0, 0.03);
    const tops: [number, number][] = [];
    let u = -len / 2 + 1;
    while (u < len / 2 - 4) {
      const tw = 4.5 + b.rnd() * 2.5, x = u + tw / 2, th = 18 + b.rnd() * 22, col = b.rnd() < 0.5 ? WHITE : 0xd6dce4;
      b.box(tw + 1.6, 3, dep * 0.9, x, 1.5, 0, shade(col, 0.95));
      b.box(tw + 1.8, 0.25, dep * 0.92, x, 3.1, 0, GOLD);
      const t1 = th * 0.62, sw = tw, sd = Math.min(dep * 0.7, tw);
      b.box(sw, t1, sd, x, 3.2 + t1 / 2, 0, col);
      b.box(sw * 0.72, th - t1, sd * 0.72, x, 3.2 + t1 + (th - t1) / 2, 0, col);
      b.box(sw + 0.2, 0.3, sd + 0.2, x, 3.2 + t1, 0, SILVER);
      for (let y = 5; y < 3 + th - 1; y += 2.6) {
        const k = y < 3.2 + t1 ? 1 : 0.72;
        b.box(sw * k * 0.9, 0.45, 0.05, x, y, (sd * k) / 2 + 0.03, 0xbfe0f4, 0, true);
      }
      for (const fx of [-0.5, -0.17, 0.17, 0.5]) b.box(0.14, t1, 0.3, x + fx * sw, 3.2 + t1 / 2, sd / 2 + 0.1, SILVER);
      b.ring(sw * 0.45, 0.1, x, 3.4 + th, 0, GOLD, false, 20);
      b.cyl(0.12, 4, x, 3.2 + th + 2, 0, SILVER, false, 6);
      b.glowBox(0.3, 0.3, 0.3, x, 3.2 + th + 4.1, 0, 0xff3040);
      tops.push([x, 3.2 + t1 * 0.7]);
      u += tw + 2 + b.rnd() * 2;
    }
    for (let i = 1; i < tops.length; i++) {
      const [x0, y0] = tops[i - 1], [x1, y1] = tops[i], y = Math.min(y0, y1);
      b.box(x1 - x0, 1.0, 1.8, (x0 + x1) / 2, y, -dep * 0.1, WHITE);
      b.box(x1 - x0, 0.3, 1.82, (x0 + x1) / 2, y + 0.3, -dep * 0.1, 0x9fd8ff, 0, true);
    }
    // monorail on slender pylons along the front at 8 m
    b.box(len, 0.5, 0.9, 0, 8, dep * 0.45, SILVER);
    b.box(len, 0.06, 0.92, 0, 8.28, dep * 0.45, 0x60d8ff, 0, true);
    for (let x = -len / 2 + 3; x < len / 2; x += 8) { b.box(0.5, 8, 0.5, x, 4, dep * 0.45, WHITE); b.box(1.6, 0.3, 1.1, x, 7.6, dep * 0.45, GOLD); }
  },

  guideLines(b, p) {
    // clean road: glowing guide lines along the boulevard edges and chevrons pointing north (local -Z)
    const w = p.w ?? 12, d = p.d ?? 60, col = p.color ?? 0x7fe0ff;
    for (const s of [-1, 1]) b.flat(0.14, d, s * (w / 2 - 0.4), 0, col, 0, 0.042, true);
    for (let z = -d / 2 + 3; z < d / 2 - 2; z += 6) {
      for (const s of [-1, 1]) b.flat(0.16, 1.4, s * 0.55, z, col, s * 0.7, 0.042, true);
    }
  },

  planter(b, p) {
    // long white planter with clipped geometric trees, built over a low wall (w x d x 0.85)
    const w = p.w ?? 4, d = p.d ?? 0.8, h = p.h ?? 0.85;
    b.box(w + 0.3, h, d + 0.3, 0, h / 2, 0, WHITE);
    b.box(w + 0.4, 0.08, d + 0.4, 0, h + 0.02, 0, GOLD);
    b.box(w + 0.05, 0.04, d + 0.05, 0, h + 0.05, 0, 0x3a5a40);
    const L = Math.max(w, d), alongX = w >= d, n = Math.max(1, Math.round(L / 2));
    for (let i = 0; i < n; i++) {
      const u = -L / 2 + (L * (i + 0.5)) / n, x = alongX ? u : 0, z = alongX ? 0 : u;
      b.cyl(0.07, 1.0, x, h + 0.5, z, 0x8a8478, false, 6);
      b.cyl(0.55, 1.1, x, h + 1.4, z, i % 2 ? 0x6ab88a : 0x5aa87a, false, 8, 0.05);
      b.cyl(0.4, 0.8, x, h + 2.1, z, 0x7ac89a, false, 8, 0.02);
      b.ring(0.45, 0.03, x, h + 1.1, z, 0xbfe8ff, true, 12);
    }
  },
};

/** Phase 10A: animated pieces of industrial kinds (merged into SANCTUM_ANIMS, played by env/runtime.ts). */
export const CITY_ANIMS: Record<string, (p: PropDef) => PropAnim[]> = {
  weldGantry(p) {
    // two arms hanging from the cantilever beam (local z -0.6), reaching toward the belt (local +Z)
    const len = p.w ?? 12, r = p.rot ?? 0, c = Math.cos(r), s = Math.sin(r);
    return [-0.22, 0.22].map((k, i) => {
      const lx = k * len, lz = -0.6;
      return { type: 'arm' as const, x: p.x + lx * c + lz * s, y: 2.6, z: p.z - lx * s + lz * c, yaw: r - Math.PI / 2, len: 1.2, phase: (i * 0.45 + Math.abs(p.x) * 0.07) % 1 };
    });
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
  // Phase 10A
  spire(p) { return [{ x: 0, z: 0, w: 2.0, d: 2.0, h: p.h ?? 13 }]; },
  weldGantry(p) {
    const len = p.w ?? 12, h = p.h ?? 4.2;
    return [-len / 2 + 0.6, len / 2 - 0.6].map((x) => ({ x, z: -1.6, w: 0.7, d: 0.7, h }));
  },
  floodlight(p) { return [{ x: 0, z: 0, w: 0.8, d: 0.8, h: p.h ?? 7 }]; },
  checkGate(p) {
    const w = p.w ?? 10, h = p.h ?? 5.5;
    return [-1, 1].map((sx) => ({ x: sx * (w / 2 + 1.25), z: 0, w: 2.5, d: 2.4, h }));
  },
};
