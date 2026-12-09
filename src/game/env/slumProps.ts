import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type LocalBox, type PropAnim, type PropBuildFn } from './builder';

/**
 * Phase 7: slum + checkpoint set dressing (makeshift housing, market, workshops, purge traces).
 * Kinds (w = local X, d = local Z, h = height; doors / fronts face local +Z):
 *  shacks      a block of 1-4 patched scrap huts filling w x d (collide: the whole block)
 *  walkway     overhead plank bridge along local X at height h (no collision)
 *  cables      sagging wires with a few bulbs along local X at height h (no collision; color = bulbs)
 *  stall       market stall: counter with parts + tarp (front +Z)
 *  partsPile   pile of arms / wheels / plates
 *  bench       workbench with vice, plates and a welding spark
 *  cutter      metal cutter (big saw disc)              machineArm  old industrial robot arm (h)
 *  charger     shared battery charging post (glowing cells, cables)
 *  collapsed   collapsed hut: leaning plates, fallen roof, scorch (purge trace)
 *  tracks      collection-truck tyre tracks along local X (d = track gauge)
 *  shards      scattered metal shards + scorch marks over w x d
 *  floor       flat ground patch (color) — muddy lanes, market sheets
 *  watchtower  checkpoint tower: legs, cabin, searchlight (w = footprint)
 *  truck       upper-class collection truck along local X (cab at +X)
 *  barrels     a few oil drums in w x d               fireBarrel  drum with a fire (warm glow)
 * Phase 8 (readability + lived-in detail, all merged into the 50 m chunks unless noted):
 *  shacks      + pale base curb, exterior stairs to roof rooms, asymmetric roof extensions, roof decks
 *              linking neighbouring huts, scrap satellite dishes / chimneys / water tanks (occluder)
 *  laundry     washing line across a lane at height h with rags / cloth / scrap hung on it
 *  weldBay     welding bay: canopy on posts, welding screens, a robot frame hung on a chain hoist,
 *              gas bottles, sparks (no collision: mechanics work under it)
 *  sortBench   parts-sorting area: long bench with colour-coded bins (arms / legs / cores / plates)
 *  coverCap    pale top edge + corner highlights for a cover box (w x d x h) so its edges read in the
 *              dark (no collision: sits on a terrain box)
 * Phase 10A (denser lived-in slum; all in-map kinds replace existing hut footprints):
 *  shacks      + some low huts carry a whole second storey (different heights per block)
 *  tenements   stacked 2-6 storey housing towers: cantilevered floors, outside stair flights,
 *              balconies, bridges between towers, drain pipes, lit windows (collide whole; occluder)
 *  outskirts   the same housing packed beyond the outer wall (no collision, merged chunk)
 *  workshop    repair garage, open front (+Z): robot on a repair stand under a hoist, tool wall, sign
 *  partsStore  open shed with racks of sorted salvage (arms / wheels / heads / plates) + counter
 *  purgeRuin   burnt-out two-storey shell with the regime's red cross, fallen slab, embers (occluder)
 *  slumPipes   salvaged pipe bundle between roofs along local X at height h (no collision)
 */

const HUT = [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x4a5464, 0x5a4a38, 0x6a6050, 0x5a3a30];
const PATCH = [0x8a7a5a, 0x7a4a30, 0x5a6a72, 0x6e7276, 0x8a6a40, 0x4a4e52, 0x9a8a70];
const ROOF = [0x5a4636, 0x6a6a64, 0x4e4a44, 0x7a5a3a];
/** Phase 8: pale curb / edge highlight (readability on the dark slum ground). */
const CURB = 0x9a9080;
const CLOTH = [0xb0a080, 0x8a5a4a, 0x5a7a8a, 0xc8b890, 0x6a7a5a, 0xa06a3a, 0x9aa0a4];

/** Maps (u along the long axis, v across) to local (x, z). */
function axes(w: number, d: number) {
  const alongX = w >= d;
  const L = alongX ? w : d, D = alongX ? d : w;
  const P = (u: number, v: number): [number, number] => (alongX ? [u, v] : [v, u]);
  return { alongX, L, D, P };
}

export const SLUM_BUILDERS: Record<string, PropBuildFn> = {
  shacks(b, p) {
    const w = p.w ?? 8, d = p.d ?? 6, h = p.h ?? 3.4;
    const { alongX, L, D, P } = axes(w, d);
    const n = Math.max(1, Math.round(L / 4.5));
    const sl = L / n;
    // Phase 8: pale base curb around the whole block (path / cover edges read in the dark)
    for (const s of [-1, 1]) {
      b.box(w + 0.1, 0.14, 0.1, 0, 0.07, s * (d / 2), CURB);
      b.box(0.1, 0.14, d + 0.1, s * (w / 2), 0.07, 0, CURB);
    }
    const heights: number[] = [];
    // one hut per block gets exterior stairs up to a roof room (inside the footprint: the block collides whole)
    const stairHut = D >= 5 && b.rnd() < 0.7 ? Math.floor(b.rnd() * n) : -1;
    const stairSide = b.rnd() < 0.5 ? -1 : 1;
    for (let i = 0; i < n; i++) {
      const c = -L / 2 + sl * (i + 0.5);
      let hh = h * (0.72 + b.rnd() * 0.32);
      const col = p.color ?? HUT[Math.floor(b.rnd() * HUT.length)];
      const stairs = i === stairHut;
      const bodyD = stairs ? D * 0.97 - 0.9 : D * 0.97;
      const [x, z] = P(c, stairs ? -stairSide * 0.45 : 0);
      const bw = alongX ? sl * 0.97 : bodyD, bd = alongX ? bodyD : sl * 0.97;
      b.box(bw, hh, bd, x, hh / 2, z, col);
      // Phase 10A: some low huts got a whole second storey built on top (other material, slab line,
      // a dark window band): the blocks read as buildings of different heights, not one roof level
      if (!stairs && hh < 4.4 && b.rnd() < 0.32) {
        const up = 2.2 + b.rnd() * 0.5, ucol = HUT[Math.floor(b.rnd() * HUT.length)];
        b.box(bw + 0.08, 0.16, bd + 0.08, x, hh + 0.08, z, 0x2a2622);
        b.box(bw * 0.94, up, bd * 0.94, x, hh + 0.16 + up / 2, z, ucol);
        const [wx, wz] = P(c, D / 2 * 0.94 + 0.03);
        const lit = b.rnd() < 0.5;
        b.box(alongX ? sl * 0.5 : 0.05, 0.45, alongX ? 0.05 : sl * 0.5, wx, hh + up * 0.6, wz, lit ? 0xffb860 : 0x1a1816, 0, lit);
        hh += up + 0.16;
      }
      heights.push(hh);
      if (stairs) {
        // stair flight along the long face, rising toward +u, landing at the top + rail
        const steps = Math.max(5, Math.round(hh / 0.32));
        const run = Math.min(sl * 0.85, 4.2), u0 = c - run / 2, sv = stairSide * (D / 2 - 0.45);
        for (let k = 0; k < steps; k++) {
          const su = u0 + (run * (k + 0.5)) / steps, sy = (hh * (k + 1)) / steps;
          const [sx, sz] = P(su, sv);
          b.box(alongX ? run / steps + 0.02 : 0.8, 0.1, alongX ? 0.8 : run / steps + 0.02, sx, sy, sz, k % 2 ? 0x7a6a50 : 0x6a5a44);
        }
        const slope = Math.atan2(hh, run);
        const [s1x, s1z] = P(c, sv + stairSide * 0.38);
        b.rbox(alongX ? run * 1.1 : 0.05, 0.05, alongX ? 0.05 : run * 1.1, s1x, hh / 2 + 0.9, s1z, alongX ? 0 : -slope, 0, alongX ? slope : 0, 0x9a8a6a);
        for (let k = 0; k < steps; k += 2) {
          const su = u0 + (run * (k + 0.5)) / steps, top = (hh * (k + 1)) / steps;
          const [px, pz] = P(su, sv + stairSide * 0.38);
          b.box(0.05, top, 0.05, px, top / 2, pz, 0x3a3634);
        }
      }
      // patched plates on both long faces (welded on, different colours)
      for (const side of [-1, 1]) {
        const np = 2 + Math.floor(b.rnd() * 3);
        for (let k = 0; k < np; k++) {
          const pw = 0.7 + b.rnd() * 1.3, ph = 0.6 + b.rnd() * 1.1;
          const pu = c + (b.rnd() - 0.5) * (sl - pw) * 0.9;
          const py = 0.4 + b.rnd() * (hh - ph - 0.3) + ph / 2;
          const [px, pz] = P(pu, side * (D / 2 + 0.02));
          b.box(alongX ? pw : 0.05, ph, alongX ? 0.05 : pw, px, py, pz, PATCH[Math.floor(b.rnd() * PATCH.length)], 0);
          // weld seams
          if (b.rnd() < 0.5) {
            const [sx, sz] = P(pu, side * (D / 2 + 0.05));
            b.box(alongX ? pw : 0.03, 0.04, alongX ? 0.03 : pw, sx, py + ph / 2, sz, 0x3a3634);
          }
        }
      }
      // slanted corrugated roof (overhangs a little; above the collider is fine)
      const roofCol = ROOF[Math.floor(b.rnd() * ROOF.length)];
      const slope = (b.rnd() < 0.5 ? -1 : 1) * (0.1 + b.rnd() * 0.12);
      b.rbox(alongX ? sl * 1.02 : D * 1.12, 0.1, alongX ? D * 1.12 : sl * 1.02, x, hh + 0.12, z, alongX ? slope : 0, 0, alongX ? 0 : slope, roofCol);
      for (let r = -sl / 2 + 0.4; r < sl / 2; r += 0.6) {
        const [rx, rz] = P(c + r, 0);
        b.rbox(alongX ? 0.06 : D * 1.1, 0.05, alongX ? D * 1.1 : 0.06, rx, hh + 0.19, rz, alongX ? slope : 0, 0, alongX ? 0 : slope, shade(roofCol, 0.75));
      }
      // door + window on a random long face
      const fs = b.rnd() < 0.5 ? -1 : 1;
      const du = c + (b.rnd() - 0.5) * (sl - 1.4) * 0.6;
      const [dx, dz] = P(du, fs * (D / 2 + 0.03));
      b.box(alongX ? 0.95 : 0.06, 1.9, alongX ? 0.06 : 0.95, dx, 0.95, dz, 0x1a1816);
      const [cx2, cz2] = P(du, fs * (D / 2 + 0.25));
      b.box(alongX ? 1.3 : 0.5, 0.08, alongX ? 0.5 : 1.3, cx2, 2.05, cz2, roofCol); // little canopy
      if (b.rnd() < 0.75) {
        const wu = du + (du < c ? 1.2 : -1.2);
        const [wx, wz] = P(wu, fs * (D / 2 + 0.04));
        b.box(alongX ? 0.7 : 0.06, 0.5, alongX ? 0.06 : 0.7, wx, 1.55, wz, 0xffb860, 0, true);
        b.box(alongX ? 0.8 : 0.08, 0.06, alongX ? 0.08 : 0.8, wx, 1.83, wz, 0x2a2826);
      }
      // Phase 8: asymmetric roof room (setback toward one end), its own slanted roof + lit window
      const ext = stairs || b.rnd() < 0.4;
      if (ext && sl > 3) {
        const eu = c + (stairs ? sl * 0.18 : (b.rnd() < 0.5 ? -1 : 1) * sl * 0.2), el = sl * 0.5, ed = D * 0.55, eh = 1.7 + b.rnd() * 0.5;
        const [ex, ez] = P(eu, (b.rnd() - 0.5) * D * 0.2);
        const ecol = p.color ? shade(p.color, 1.12) : HUT[Math.floor(b.rnd() * HUT.length)];
        b.box(alongX ? el : ed, eh, alongX ? ed : el, ex, hh + 0.15 + eh / 2, ez, ecol);
        b.rbox(alongX ? el * 1.12 : ed * 1.15, 0.08, alongX ? ed * 1.15 : el * 1.12, ex, hh + eh + 0.25, ez, alongX ? 0.18 : 0, 0, alongX ? 0 : 0.18, ROOF[Math.floor(b.rnd() * ROOF.length)]);
        const [wx, wz] = P(eu, stairSide * (ed / 2 + 0.03));
        b.box(alongX ? 0.6 : 0.05, 0.45, alongX ? 0.05 : 0.6, wx, hh + 0.15 + eh * 0.6, wz, 0xffc070, 0, true);
        const [px2, pz2] = P(eu + el / 2 + 0.05, 0);
        b.box(alongX ? 0.06 : ed * 0.6, eh * 0.7, alongX ? ed * 0.6 : 0.06, px2, hh + 0.15 + eh * 0.45, pz2, PATCH[Math.floor(b.rnd() * PATCH.length)]);
      }
      // stovepipe / antenna / water drum / scrap dish / chimney / water tank on the roof
      const roll = b.rnd();
      const [tx, tz] = P(c + (b.rnd() - 0.5) * sl * 0.5, (b.rnd() - 0.5) * D * 0.4);
      if (roll < 0.2) { b.cyl(0.12, 1.3, tx, hh + 0.75, tz, 0x3a3634, false, 8); b.cyl(0.18, 0.12, tx, hh + 1.42, tz, 0x2a2826, false, 8); }
      else if (roll < 0.35) { b.box(0.05, 1.8, 0.05, tx, hh + 1.0, tz, 0x4a4d52); b.box(0.7, 0.04, 0.04, tx, hh + 1.7, tz, 0x4a4d52); }
      else if (roll < 0.5) b.cyl(0.45, 0.9, tx, hh + 0.6, tz, 0x4a5a5a, false, 10);
      else if (roll < 0.68) { // scrap satellite dish on a post
        b.box(0.08, 0.9, 0.08, tx, hh + 0.55, tz, 0x4a4d52);
        b.shape(new THREE.CylinderGeometry(0.62, 0.12, 0.22, 12, 1, true), tx, hh + 1.1, tz, -0.7, b.rnd() * 6, 0, PATCH[Math.floor(b.rnd() * PATCH.length)]);
        b.box(0.05, 0.05, 0.5, tx, hh + 1.25, tz, 0x2a2826);
      } else if (roll < 0.82) { // makeshift brick-and-plate chimney with embers
        b.box(0.5, 1.6, 0.5, tx, hh + 0.85, tz, 0x5a4034);
        b.box(0.62, 0.12, 0.62, tx, hh + 1.7, tz, 0x2a2420);
        b.box(0.3, 0.05, 0.3, tx, hh + 1.77, tz, 0xff7a30, 0, true);
      } else { // rain-water tank on stilts
        for (const [a, q] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.06, 0.6, 0.06, tx + a * 0.35, hh + 0.4, tz + q * 0.35, 0x3a3634);
        b.cyl(0.5, 0.8, tx, hh + 1.1, tz, 0x3a5a62, false, 12);
        b.cyl(0.52, 0.06, tx, hh + 1.3, tz, 0x2a3a40, false, 12);
      }
      // roof deck linking this hut to the previous one (planks + rail at the lower roof)
      if (i > 0 && b.rnd() < 0.55) {
        const y = Math.min(hh, heights[i - 1]) + 0.2;
        const [kx, kz] = P(c - sl / 2, (b.rnd() - 0.5) * D * 0.3);
        b.box(alongX ? 1.6 : 1.0, 0.08, alongX ? 1.0 : 1.6, kx, y, kz, 0x6a5a44);
        const [rx2, rz2] = P(c - sl / 2, 0.5);
        b.box(alongX ? 1.6 : 0.05, 0.05, alongX ? 0.05 : 1.6, rx2, y + 0.7, rz2, 0x8a7a5a);
      }
    }
    // clutter along the base (inside the footprint)
    const nc = Math.floor(L / 3);
    for (let k = 0; k < nc; k++) {
      const [x, z] = P(-L / 2 + 0.5 + b.rnd() * (L - 1), (b.rnd() < 0.5 ? -1 : 1) * (D / 2 - 0.35));
      if (b.rnd() < 0.5) b.cyl(0.3, 0.85, x, 0.43, z, b.rnd() < 0.5 ? 0x6a4a30 : 0x3a4a48, false, 10);
      else b.box(0.6, 0.5, 0.5, x, 0.25, z, 0x5a4a38, b.rnd());
    }
  },

  walkway(b, p) {
    const len = p.w ?? 6, wd = p.d ?? 1.3, h = p.h ?? 3.9;
    const col = p.color ?? 0x5a5048;
    b.box(len, 0.12, wd, 0, h, 0, col);
    for (let x = -len / 2 + 0.3; x < len / 2; x += 0.55) b.box(0.42, 0.04, wd * 0.98, x, h + 0.08, 0, shade(col, 0.8 + (Math.abs(x * 7) % 3) * 0.1));
    for (const s of [-1, 1]) {
      b.box(len, 0.06, 0.06, 0, h + 0.85, s * (wd / 2 - 0.03), 0x6a6458);
      for (let x = -len / 2 + 0.2; x <= len / 2; x += 1.2) b.box(0.06, 0.85, 0.06, x, h + 0.42, s * (wd / 2 - 0.03), 0x4a4640);
    }
    // under-girder + a hanging cable
    b.box(len, 0.25, 0.15, 0, h - 0.18, 0, 0x3a3634);
    b.box(len * 0.8, 0.03, 0.03, 0, h - 0.6, wd / 2 - 0.1, 0x1a1a1a);
  },

  cables(b, p) {
    // thin dark wires (the camera is close above them); bulbs only when a colour is given
    const len = p.w ?? 10, h = p.h ?? 4.6, bulb = p.color;
    const wires: [number, number, number][] = [[-0.25, h, 0.7], [0.1, h + 0.25, 0.9], [0.35, h - 0.2, 0.5]];
    wires.forEach(([oz, y0, sag], wi) => {
      const seg = 8;
      for (let i = 0; i < seg; i++) {
        const t0 = i / seg, t1 = (i + 1) / seg;
        const x0 = -len / 2 + len * t0, x1 = -len / 2 + len * t1;
        const y0s = y0 - sag * 4 * t0 * (1 - t0), y1s = y0 - sag * 4 * t1 * (1 - t1);
        const sl = Math.hypot(x1 - x0, y1s - y0s);
        b.rbox(sl, 0.022, 0.022, (x0 + x1) / 2, (y0s + y1s) / 2, oz, 0, 0, Math.atan2(y1s - y0s, x1 - x0), 0x2a2826);
      }
      if (wi === 1 && bulb !== undefined) {
        for (let t = 0.12; t < 0.95; t += 0.16) {
          const y = y0 - sag * 4 * t * (1 - t) - 0.12;
          b.box(0.1, 0.12, 0.1, -len / 2 + len * t, y, oz, bulb, 0, true);
        }
      }
    });
    // rags / signs hanging on the low wire
    for (let t = 0.25; t < 0.8; t += 0.3 + b.rnd() * 0.2) {
      const y = h - 0.2 - 0.5 * 4 * t * (1 - t);
      b.box(0.5, 0.6, 0.03, -len / 2 + len * t, y - 0.35, 0.35, PATCH[Math.floor(b.rnd() * PATCH.length)]);
    }
  },

  stall(b, p) {
    const w = p.w ?? 3, d = p.d ?? 2.2;
    const tarp = p.color ?? [0x8a5a3a, 0x4a6a7a, 0x7a6a3a, 0x6a3a3a, 0x5a6a4a][Math.floor(b.rnd() * 5)];
    // counter at the front, crates at the back
    b.box(w, 0.9, d * 0.42, 0, 0.45, d * 0.24, 0x5a4a38);
    b.box(w + 0.05, 0.06, d * 0.46, 0, 0.92, d * 0.24, 0x6e665a);
    for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.45 + b.rnd() * 0.25) {
      const r = b.rnd();
      if (r < 0.3) b.cyl(0.12 + b.rnd() * 0.08, 0.25, x, 1.07, d * 0.24, 0x5a5f63, false, 10);
      else if (r < 0.55) b.box(0.3, 0.18, 0.22, x, 1.04, d * 0.24, PATCH[Math.floor(b.rnd() * PATCH.length)], b.rnd());
      else if (r < 0.75) { b.box(0.16, 0.12, 0.16, x, 1.0, d * 0.24, 0x3a3c40); b.box(0.08, 0.06, 0.02, x, 1.02, d * 0.24 + 0.09, 0x40d0ff, 0, true); }
      else b.hcyl(0.07, 0.6, x, 1.0, d * 0.24, 0x6a6458, b.rnd() * 3);
    }
    b.box(w * 0.4, 0.7, d * 0.35, -w * 0.25, 0.35, -d * 0.28, 0x4d4436);
    b.box(w * 0.3, 0.5, d * 0.3, w * 0.28, 0.25, -d * 0.3, 0x5a5048, 0.2);
    // poles + sloping tarp (high at the back)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const ph = sz < 0 ? 2.75 : 2.35;
      b.box(0.08, ph, 0.08, sx * (w / 2 - 0.05), ph / 2, sz * (d / 2 - 0.05), 0x4a4640);
    }
    b.rbox(w + 0.3, 0.05, d + 0.4, 0, 2.6, 0, -0.18, 0, 0, tarp);
    b.rbox(w + 0.32, 0.3, 0.04, 0, 2.28, d / 2 + 0.18, 0, 0, 0, shade(tarp, 0.8));
    b.box(0.05, 0.05, 0.05, 0, 2.2, d / 2 + 0.1, 0xffc070, 0, true);
  },

  partsPile(b, p) {
    const w = p.w ?? 2.4, d = p.d ?? 2, h = p.h ?? 1.1;
    b.box(w * 0.8, h * 0.45, d * 0.8, 0, h * 0.22, 0, 0x4a4238, 0.1);
    const n = Math.round(w * d * 2.2);
    for (let i = 0; i < n; i++) {
      const x = (b.rnd() - 0.5) * w * 0.85, z = (b.rnd() - 0.5) * d * 0.85;
      const r = Math.hypot(x / w, z / d);
      const y = h * (0.45 + (0.5 - r) * 0.8) * (0.6 + b.rnd() * 0.5);
      const k = b.rnd();
      const col = PATCH[Math.floor(b.rnd() * PATCH.length)];
      if (k < 0.25) { // wheel
        b.shape(cylGeo(0.34, 0.2, 12), x, y, z, Math.PI / 2 + (b.rnd() - 0.5) * 1.2, b.rnd() * 3, 0, 0x1c1c1e);
      } else if (k < 0.5) { // arm: upper + forearm + claw
        const yaw = b.rnd() * Math.PI;
        b.rbox(0.7, 0.22, 0.22, x, y, z, 0, yaw, 0.2, col);
        b.rbox(0.55, 0.18, 0.18, x + Math.cos(yaw) * 0.55, y - 0.08, z - Math.sin(yaw) * 0.55, 0, yaw, -0.3, shade(col, 0.85));
      } else if (k < 0.75) b.rbox(0.8, 0.06, 0.6, x, y, z, (b.rnd() - 0.5) * 0.8, b.rnd() * 3, (b.rnd() - 0.5) * 0.8, col); // plate
      else b.rbox(0.35, 0.3, 0.3, x, y, z, b.rnd(), b.rnd() * 3, b.rnd(), b.rnd() < 0.3 ? 0x3a3c40 : col);
    }
  },

  bench(b, p) {
    const w = p.w ?? 2.4, d = p.d ?? 1.1;
    b.box(w, 0.1, d, 0, 0.95, 0, 0x4a4438);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.1, 0.9, 0.1, sx * (w / 2 - 0.1), 0.45, sz * (d / 2 - 0.1), 0x3a3634);
    b.box(w * 0.9, 0.06, d * 0.8, 0, 0.3, 0, 0x3a3634); // shelf
    b.box(0.5, 0.3, 0.4, -w / 2 + 0.4, 0.45, 0, 0x5a4a38);
    // vice + plate being worked
    b.box(0.25, 0.25, 0.3, w / 2 - 0.35, 1.12, 0, 0x2a5a6a);
    b.rbox(0.9, 0.05, 0.6, -0.1, 1.04, 0, 0.05, 0.3, 0, 0x8a8478);
    // tool board at the back
    b.box(w, 1.2, 0.06, 0, 1.6, -d / 2 + 0.03, 0x3e3a34);
    for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.35) b.box(0.05, 0.3 + b.rnd() * 0.3, 0.04, x, 1.75, -d / 2 + 0.08, 0x6a6e72);
    // welding spark + work lamp
    b.box(0.12, 0.12, 0.12, 0.15, 1.1, 0.05, 0xfff0b0, 0, true);
    b.box(0.3, 0.05, 0.3, 0.15, 1.02, 0.05, 0xff9030, 0, true);
    b.box(0.05, 0.6, 0.05, -w / 2 + 0.2, 1.3, -d / 2 + 0.2, 0x4a4d52);
    b.box(0.3, 0.08, 0.2, -w / 2 + 0.35, 1.6, -d / 2 + 0.25, 0xffe0a0, 0, true);
  },

  cutter(b, p) {
    const w = p.w ?? 3, d = p.d ?? 1.6;
    b.box(w, 0.9, d, 0, 0.45, 0, 0x4a4d50);
    b.box(w * 1.05, 0.08, d * 1.05, 0, 0.92, 0, 0xc89a20);
    for (const sx of [-1, 1]) b.box(0.3, 2.4, 0.3, sx * 0.9, 1.2 + 0.9, -d / 2 + 0.2, 0x5a5f63);
    b.box(2.1, 0.35, 0.4, 0, 3.15, -d / 2 + 0.2, 0x5a5f63);
    // saw disc (vertical, in the local XY plane) with a hot edge
    b.shape(cylGeo(0.85, 0.06, 28), 0, 1.75, 0, Math.PI / 2, 0, 0, 0x8a8e92);
    b.shape(torusGeo(0.85, 0.04, 28), 0, 1.75, 0, 0, 0, 0, 0xff5020, true);
    b.box(0.5, 0.5, 0.5, 0, 2.7, -0.05, 0x3a3c40);
    // plate being fed + offcuts
    b.box(w * 0.7, 0.05, d * 0.6, -0.4, 0.98, 0.1, 0x8a8478);
    b.box(0.1, 0.1, 0.1, 0, 1.0, 0.05, 0xfff0b0, 0, true);
    b.box(0.6, 0.3, 0.5, w / 2 - 0.4, 1.1, 0.3, 0xd0a020);
  },

  machineArm(b, p) {
    const h = p.h ?? 5, col = p.color ?? 0xa08a30;
    b.cyl(1.0, 0.5, 0, 0.25, 0, 0x3a3c40, false, 16);
    b.cyl(0.7, 0.8, 0, 0.9, 0, col, false, 16);
    for (let k = 0; k < 6; k++) b.box(0.25, 0.08, 0.05, Math.cos(k) * 0.72, 0.9, Math.sin(k) * 0.72, 0x1c1c1c, -k);
    const a1 = 0.45, l1 = h * 0.55, a2 = -0.9, l2 = h * 0.45;
    const sx = 0, sy = 1.3;
    const ex = sx + Math.sin(a1) * l1, ey = sy + Math.cos(a1) * l1;
    b.rbox(0.55, l1, 0.5, (sx + ex) / 2, (sy + ey) / 2, 0, 0, 0, -a1, col);
    b.hcyl(0.35, 0.7, ex, ey, 0, 0x3a3c40, Math.PI / 2);
    const fx = ex + Math.sin(a1 + a2 + 1.4) * l2, fy = ey - Math.cos(a1 + a2 + 1.4) * l2 * 0.3 - l2 * 0.5;
    const fl = Math.hypot(fx - ex, fy - ey);
    b.rbox(0.4, fl, 0.4, (ex + fx) / 2, (ey + fy) / 2, 0, 0, 0, Math.atan2(fx - ex, fy - ey) * -1, shade(col, 0.9));
    // claw
    b.box(0.5, 0.3, 0.5, fx, fy - 0.15, 0, 0x3a3c40);
    for (const s of [-1, 1]) b.rbox(0.1, 0.6, 0.15, fx + s * 0.22, fy - 0.55, 0, 0, 0, s * 0.3, 0x5a5f63);
    // hazard bands + hoses
    b.box(0.58, 0.15, 0.53, sx + Math.sin(a1) * l1 * 0.2, sy + Math.cos(a1) * l1 * 0.2, 0, 0x1c1c1c);
    b.hcyl(0.06, l1 * 0.9, (sx + ex) / 2 + 0.3, (sy + ey) / 2, 0.3, 0x2a2a2a, 0);
    b.box(0.12, 0.12, 0.12, fx, fy - 0.35, 0.3, 0xffa030, 0, true);
  },

  charger(b) {
    b.box(1.6, 0.2, 1.6, 0, 0.1, 0, 0x3a3c40);
    b.box(0.5, 2.6, 0.5, 0, 1.3, 0, 0x4a5058);
    b.box(1.2, 0.1, 1.2, 0, 2.7, 0, 0x5a4636);
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const x = Math.sin(a) * 0.3, z = Math.cos(a) * 0.3;
      for (let j = 0; j < 3; j++) b.box(Math.abs(x) > 0.1 ? 0.06 : 0.3, 0.22, Math.abs(z) > 0.1 ? 0.06 : 0.3, x, 0.8 + j * 0.32, z, j < 2 - (k % 2) ? 0x60ff90 : 0x1a3a22, 0, j < 2 - (k % 2));
      // cable to a floor socket
      const fx = Math.sin(a) * 1.6, fz = Math.cos(a) * 1.6;
      b.rbox(0.05, 0.05, 1.4, (x + fx) / 2, 0.12, (z + fz) / 2, 0, a, 0, 0x1c1c1c);
      b.box(0.3, 0.15, 0.3, fx, 0.08, fz, 0x3a3c40, a);
      b.box(0.12, 0.05, 0.12, fx, 0.17, fz, 0x60ff90, 0, true);
    }
    b.box(0.6, 0.4, 0.05, 0, 2.2, 0.27, 0xd0a020);
    b.box(0.2, 0.2, 0.06, 0, 2.2, 0.3, 0x60ff90, 0, true);
  },

  collapsed(b, p) {
    const w = p.w ?? 5, d = p.d ?? 4, h = p.h ?? 1.6;
    b.disc(Math.max(w, d) * 0.62, 0, 0, 0x151311, 0.042, 20);
    const col = p.color ?? HUT[Math.floor(b.rnd() * HUT.length)];
    // fallen roof sheet + leaning wall plates + broken posts
    b.rbox(w * 0.9, 0.1, d * 0.7, 0, h * 0.45, 0, 0.35, (b.rnd() - 0.5) * 0.4, 0.12, ROOF[Math.floor(b.rnd() * ROOF.length)]);
    for (let i = 0; i < 4; i++) {
      const x = (b.rnd() - 0.5) * w * 0.7, z = (b.rnd() - 0.5) * d * 0.7;
      b.rbox(1.2 + b.rnd() * 1.4, 0.08, 0.9 + b.rnd(), x, 0.4 + b.rnd() * h * 0.5, z, (b.rnd() - 0.5) * 1.6, b.rnd() * 3, (b.rnd() - 0.5) * 1.2, i % 2 ? col : PATCH[Math.floor(b.rnd() * PATCH.length)]);
    }
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1]]) {
      const ph = 0.6 + b.rnd() * h;
      b.rbox(0.12, ph, 0.12, sx * w * 0.42, ph / 2, sz * d * 0.42, (b.rnd() - 0.5) * 0.5, 0, (b.rnd() - 0.5) * 0.5, 0x3a3634);
    }
    // a door frame still standing + embers
    b.box(0.12, 2.0, 0.12, -w * 0.2, 1.0, d * 0.45, 0x3a3634);
    b.box(1.0, 0.12, 0.12, -w * 0.2 + 0.45, 2.0, d * 0.45, 0x3a3634);
    for (let i = 0; i < 3; i++) b.box(0.15, 0.06, 0.15, (b.rnd() - 0.5) * w * 0.6, 0.08, (b.rnd() - 0.5) * d * 0.6, 0xff6020, 0, true);
  },

  tracks(b, p) {
    const len = p.w ?? 20, gauge = p.d ?? 2.4;
    for (const s of [-1, 1]) {
      b.flat(len, 0.55, 0, s * gauge / 2, 0x161412, 0, 0.047);
      for (let x = -len / 2 + 0.3; x < len / 2; x += 0.7) b.flat(0.22, 0.5, x, s * gauge / 2, 0x0e0d0c, 0, 0.049);
    }
  },

  shards(b, p) {
    const w = p.w ?? 6, d = p.d ?? 6;
    const n = Math.round(w * d * 0.55);
    for (let i = 0; i < n; i++) {
      const x = (b.rnd() - 0.5) * w, z = (b.rnd() - 0.5) * d;
      const s = 0.12 + b.rnd() * 0.35;
      const col = b.rnd() < 0.15 ? 0xc8ccd0 : PATCH[Math.floor(b.rnd() * PATCH.length)];
      b.rbox(s * 1.6, 0.03, s, x, 0.06, z, (b.rnd() - 0.5) * 0.3, b.rnd() * 3, (b.rnd() - 0.5) * 0.3, col);
    }
    for (let i = 0; i < Math.max(1, Math.round(w * d / 30)); i++) b.disc(0.8 + b.rnd() * 1.4, (b.rnd() - 0.5) * w * 0.8, (b.rnd() - 0.5) * d * 0.8, 0x141210, 0.043, 14);
  },

  floor(b, p) {
    const w = p.w ?? 6, d = p.d ?? 6, col = p.color ?? 0x2e2a24;
    b.flat(w, d, 0, 0, col, 0, 0.034);
    // sparse grime blotches
    for (let i = 0; i < Math.round(w * d / 25); i++) b.disc(0.5 + b.rnd() * 1.2, (b.rnd() - 0.5) * w * 0.85, (b.rnd() - 0.5) * d * 0.85, shade(col, 0.75), 0.036, 10);
  },

  watchtower(b, p) {
    const s = (p.w ?? 2.6) / 2, h = p.h ?? 6.5, col = p.color ?? 0x6a7078;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) b.box(0.25, h, 0.25, sx * s * 0.8, h / 2, sz * s * 0.8, col);
    for (let y = 1.2; y < h - 1; y += 1.6) {
      b.box(s * 1.7, 0.1, 0.1, 0, y, s * 0.8, col);
      b.box(s * 1.7, 0.1, 0.1, 0, y, -s * 0.8, col);
      b.box(0.1, 0.1, s * 1.7, s * 0.8, y, 0, col);
      b.box(0.1, 0.1, s * 1.7, -s * 0.8, y, 0, col);
    }
    b.box(s * 2.3, 1.7, s * 2.3, 0, h + 0.85, 0, shade(col, 1.15));
    b.box(s * 2.5, 0.15, s * 2.5, 0, h + 1.8, 0, shade(col, 0.7));
    b.box(s * 2.0, 0.4, 0.05, 0, h + 1.2, s * 1.16, 0x9fd8ff, 0, true); // window band (upper-tech glass)
    b.box(s * 2.32, 0.08, s * 2.32, 0, h + 0.2, 0, 0x40d0ff, 0, true);  // cyan trim: the regime's tech
    // searchlight looking down the approach (+Z)
    b.box(0.5, 0.4, 0.6, s * 0.6, h + 2.1, s * 0.6, 0x3a3c40);
    b.box(0.36, 0.3, 0.05, s * 0.6, h + 2.08, s * 0.92, 0xf0f8ff, 0, true);
    b.box(0.08, h + 0.9, 0.5, 0, (h + 0.9) / 2, s * 0.95, 0x3a3c40); // ladder
  },

  truck(b, p) {
    const L = p.w ?? 8, W = p.d ?? 2.8, col = p.color ?? 0xd8dde4;
    // chassis, wheels
    b.box(L, 0.5, W * 0.9, 0, 0.95, 0, 0x3a3e44);
    for (const x of [-L / 2 + 1.1, -L / 2 + 2.3, L / 2 - 1.3]) for (const s of [-1, 1]) {
      b.shape(cylGeo(0.62, 0.45, 16), x, 0.62, s * (W / 2 - 0.2), Math.PI / 2, 0, 0, 0x1c1c1e);
      b.shape(cylGeo(0.3, 0.47, 10), x, 0.62, s * (W / 2 - 0.2), Math.PI / 2, 0, 0, 0x8a9098);
    }
    // cab (+X): white shell, dark glass, cyan running light
    b.box(2.2, 2.1, W, L / 2 - 1.1, 2.2, 0, col);
    b.box(0.08, 0.9, W * 0.86, L / 2 - 0.0, 2.55, 0, 0x1a2a3a);
    b.box(0.06, 0.12, W * 0.9, L / 2 + 0.02, 1.6, 0, 0x40e0ff, 0, true);
    b.box(2.25, 0.1, W * 1.02, L / 2 - 1.1, 3.28, 0, 0x9aa2ac);
    b.box(0.2, 0.2, 0.2, L / 2 - 1.1, 3.45, 0, 0xff4030, 0, true);
    // collection bin full of remains
    const bl = L - 2.6;
    const bx = -L / 2 + bl / 2 + 0.1;
    b.box(bl, 0.15, W, bx, 1.28, 0, shade(col, 0.8));
    for (const s of [-1, 1]) b.box(bl, 1.5, 0.12, bx, 2.0, s * (W / 2 - 0.06), col);
    b.box(0.12, 1.5, W, bx - bl / 2 + 0.06, 2.0, 0, col);
    b.box(0.12, 1.5, W, bx + bl / 2 - 0.06, 2.0, 0, col);
    b.box(bl * 0.98, 0.08, 0.14, bx, 2.3, W / 2 - 0.02, 0x40e0ff, 0, true);
    for (let i = 0; i < 9; i++) {
      const x = bx + (b.rnd() - 0.5) * (bl - 0.6), z = (b.rnd() - 0.5) * (W - 0.6);
      b.rbox(0.6 + b.rnd() * 0.5, 0.3, 0.4, x, 2.6 + b.rnd() * 0.3, z, b.rnd(), b.rnd() * 3, b.rnd(), PATCH[Math.floor(b.rnd() * PATCH.length)]);
    }
    // a hanging robot leg over the rim (the cargo is what it is)
    b.rbox(0.25, 1.1, 0.25, bx - 0.8, 2.3, W / 2 + 0.15, 0.3, 0, 0, 0x6a5040);
    b.box(bl * 0.4, 0.35, 0.05, bx, 1.75, W / 2 + 0.01, 0xd0a020);
  },

  fireBarrel(b) {
    b.cyl(0.36, 0.95, 0, 0.48, 0, 0x4a3a30, false, 12);
    for (const y of [0.25, 0.7]) b.cyl(0.37, 0.05, 0, y, 0, 0x2a2420, false, 12);
    b.cyl(0.3, 0.05, 0, 0.97, 0, 0xff6a20, true, 10);
    b.cyl(0.16, 0.35, 0, 1.12, 0, 0xffb040, true, 6, 0.02);
    for (let k = 0; k < 4; k++) b.box(0.08, 0.06, 0.08, Math.cos(k * 1.6) * 0.2, 1.0, Math.sin(k * 1.6) * 0.2, 0xffd070, 0, true);
  },

  barrels(b, p) {
    const w = p.w ?? 2, d = p.d ?? 1.6;
    const n = Math.max(2, Math.round(w * d * 0.9));
    for (let i = 0; i < n; i++) {
      const x = (b.rnd() - 0.5) * (w - 0.6), z = (b.rnd() - 0.5) * (d - 0.6);
      const col = [0x6a4a30, 0x3a4a48, 0x7a6a3a, 0x4a3a3a][Math.floor(b.rnd() * 4)];
      if (b.rnd() < 0.8) { b.cyl(0.3, 0.9, x, 0.45, z, col, false, 12); b.cyl(0.31, 0.05, x, 0.7, z, shade(col, 0.7), false, 12); }
      else b.hcyl(0.3, 0.9, x, 0.3, z, col, b.rnd() * 3);
    }
  },

  // ------------------------------------------------------------------ Phase 8
  laundry(b, p) {
    const len = p.w ?? 8, h = p.h ?? 3.2;
    const seg = 6, sag = 0.35;
    for (let i = 0; i < seg; i++) {
      const t0 = i / seg, t1 = (i + 1) / seg;
      const x0 = -len / 2 + len * t0, x1 = -len / 2 + len * t1;
      const y0 = h - sag * 4 * t0 * (1 - t0), y1 = h - sag * 4 * t1 * (1 - t1);
      b.rbox(Math.hypot(x1 - x0, y1 - y0), 0.025, 0.025, (x0 + x1) / 2, (y0 + y1) / 2, 0, 0, 0, Math.atan2(y1 - y0, x1 - x0), 0x2a2826);
    }
    for (let t = 0.08; t < 0.94; t += 0.07 + b.rnd() * 0.06) {
      const y = h - sag * 4 * t * (1 - t);
      const k = b.rnd(), x = -len / 2 + len * t;
      if (k < 0.6) { // cloth / tarp rag
        const cw = 0.35 + b.rnd() * 0.45, ch = 0.4 + b.rnd() * 0.5;
        b.rbox(cw, ch, 0.03, x, y - ch / 2 - 0.02, 0, (b.rnd() - 0.5) * 0.15, 0, (b.rnd() - 0.5) * 0.1, CLOTH[Math.floor(b.rnd() * CLOTH.length)]);
      } else if (k < 0.85) { // a washed scrap plate hung up to dry
        b.rbox(0.45, 0.35, 0.03, x, y - 0.2, 0, 0, 0, (b.rnd() - 0.5) * 0.3, PATCH[Math.floor(b.rnd() * PATCH.length)]);
      } else { // a cable bundle / spare hose
        b.box(0.08, 0.7, 0.08, x, y - 0.35, 0, 0x1c1c1c);
      }
    }
  },

  weldBay(b, p) {
    const w = p.w ?? 5, d = p.d ?? 4, h = p.h ?? 3.4;
    // floor sheet with oil stains, canopy on four posts
    b.flat(w, d, 0, 0, 0x524a40, 0, 0.037);
    for (let i = 0; i < 3; i++) b.disc(0.4 + b.rnd() * 0.5, (b.rnd() - 0.5) * w * 0.7, (b.rnd() - 0.5) * d * 0.7, 0x26221e, 0.039, 12);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.12, h, 0.12, sx * (w / 2 - 0.1), h / 2, sz * (d / 2 - 0.1), 0x4a4640);
    b.rbox(w + 0.4, 0.06, d + 0.5, 0, h + 0.1, 0, 0.12, 0, 0, 0x6a5a40);
    for (let x = -w / 2; x <= w / 2; x += 0.5) b.rbox(0.05, 0.04, d + 0.5, x, h + 0.16, 0, 0.12, 0, 0, 0x4e4434);
    // chain hoist with a stripped robot frame hanging over the work spot
    b.box(w * 0.9, 0.15, 0.15, 0, h - 0.1, 0, 0x3a3634);
    b.box(0.3, 0.3, 0.3, 0, h - 0.35, 0, 0xd0a020);
    b.box(0.03, 0.9, 0.03, 0, h - 0.95, 0, 0x1c1c1c);
    b.box(0.7, 0.75, 0.45, 0, h - 1.8, 0, 0x6a5040);
    b.box(0.4, 0.35, 0.35, 0, h - 1.25, 0.05, 0x5c5e5a);
    b.rbox(0.18, 0.8, 0.18, 0.42, h - 2.2, 0, 0, 0, 0.35, 0x5a4a38);
    // welding screens (dark green) on the back + one side
    b.box(w * 0.7, 1.7, 0.05, 0, 0.95, -d / 2 + 0.2, 0x2a4a3a);
    b.box(0.05, 1.7, d * 0.5, -w / 2 + 0.25, 0.95, -d * 0.15, 0x2a4a3a);
    for (const x of [-w * 0.3, 0, w * 0.3]) b.box(0.06, 1.75, 0.08, x, 0.9, -d / 2 + 0.2, 0x4a4640);
    // gas bottles + welder box + sparks and the arc glow
    for (let i = 0; i < 3; i++) b.cyl(0.16, 1.2, w / 2 - 0.4 - i * 0.38, 0.6, -d / 2 + 0.45, i % 2 ? 0x8a3a2a : 0x3a5a7a, false, 10);
    b.box(0.6, 0.5, 0.45, -w / 2 + 0.6, 0.25, d / 2 - 0.5, 0x2a5a6a);
    b.box(0.2, 0.05, 0.05, -w / 2 + 0.6, 0.52, d / 2 - 0.27, 0x60ff90, 0, true);
    b.glowBox(0.16, 0.16, 0.16, 0.1, h - 2.05, 0.25, 0xe8f4ff);
    for (let i = 0; i < 7; i++) b.glowBox(0.05, 0.05, 0.05, (b.rnd() - 0.5) * 1.2, 0.05 + b.rnd() * 0.04, 0.4 + (b.rnd() - 0.5) * 1.2, 0xffc060);
    b.glowBox(0.5, 0.06, 0.25, -w / 2 + 0.3, h - 0.2, d / 2 - 0.3, 0xffe0a0); // work lamp
  },

  sortBench(b, p) {
    const w = p.w ?? 4, d = p.d ?? 1.2;
    b.box(w, 0.1, d, 0, 0.9, 0, 0x4a4438);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(0.1, 0.85, 0.1, sx * (w / 2 - 0.1), 0.43, sz * (d / 2 - 0.1), 0x3a3634);
    // colour-coded bins under the bench (painted tags: arms / legs / cores / plates)
    const tags = [0xd0a020, 0x4a8ad0, 0x40d0a0, 0xc05030];
    const nb = Math.max(2, Math.floor(w / 1));
    for (let i = 0; i < nb; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / nb, tag = tags[i % 4];
      b.box(w / nb - 0.1, 0.45, d * 0.8, x, 0.25, 0, 0x3a3e40);
      b.box(w / nb - 0.12, 0.1, 0.03, x, 0.38, d * 0.41, tag);
      for (let k = 0; k < 3; k++) {
        const kx = x + (b.rnd() - 0.5) * (w / nb - 0.35);
        if (i % 4 === 0) b.rbox(0.45, 0.12, 0.12, kx, 0.52 + k * 0.05, 0, 0, b.rnd() * 3, 0.3, PATCH[Math.floor(b.rnd() * PATCH.length)]);
        else if (i % 4 === 1) b.shape(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10), kx, 0.52 + k * 0.08, 0, Math.PI / 2, b.rnd() * 3, 0, 0x1c1c1e);
        else if (i % 4 === 2) b.box(0.14, 0.14, 0.14, kx, 0.52, (b.rnd() - 0.5) * 0.3, k ? 0x40d0a0 : 0x2a5a4a, 0, k === 0);
        else b.rbox(0.4, 0.04, 0.3, kx, 0.5 + k * 0.05, 0, 0.1, b.rnd(), 0, PATCH[Math.floor(b.rnd() * PATCH.length)]);
      }
    }
    // parts being sorted on the bench top, shelf board behind, hanging lamp
    for (let i = 0; i < 5; i++) b.rbox(0.3 + b.rnd() * 0.3, 0.1, 0.2, (b.rnd() - 0.5) * w * 0.8, 1.0, (b.rnd() - 0.5) * d * 0.5, 0, b.rnd() * 3, 0, PATCH[Math.floor(b.rnd() * PATCH.length)]);
    b.box(w, 1.4, 0.06, 0, 1.65, -d / 2 + 0.03, 0x3e3a34);
    for (let y = 1.2; y < 2.3; y += 0.5) b.box(w * 0.95, 0.05, 0.3, 0, y, -d / 2 + 0.18, 0x4a4438);
    for (let i = 0; i < 6; i++) b.box(0.25, 0.2, 0.2, -w / 2 + 0.4 + b.rnd() * (w - 0.8), 1.32 + Math.floor(b.rnd() * 2) * 0.5, -d / 2 + 0.2, tags[i % 4]);
    b.box(0.03, 0.8, 0.03, 0, 2.3, 0, 0x1c1c1c);
    b.glowBox(0.5, 0.08, 0.3, 0, 1.9, 0, 0xffe0a0);
  },

  coverCap(b, p) {
    const w = p.w ?? 2, d = p.d ?? 2, h = p.h ?? 2.4;
    for (const s of [-1, 1]) {
      b.box(w + 0.06, 0.08, 0.08, 0, h + 0.02, s * (d / 2), CURB);
      b.box(0.08, 0.08, d + 0.06, s * (w / 2), h + 0.02, 0, CURB);
      for (const t of [-1, 1]) b.box(0.07, h, 0.07, s * (w / 2), h / 2, t * (d / 2), shade(CURB, 0.75));
    }
  },

  // ------------------------------------------------------------------ Phase 9 (cutscene locations)
  scrapMountain(b, p) {
    // high scrap pile against the fence: tapering layers of crushed bales, girders, a car shell,
    // tyres and dumped robot bodies, with a flat steel slab on top (h) where a flung robot can land
    // and look down on the start yard (collide: w x d x h)
    const w = p.w ?? 8, d = p.d ?? 3.5, h = p.h ?? 5;
    const layers = 6;
    for (let l = 0; l < layers; l++) {
      const k = 1 - l / layers, lh = h / layers;
      const lw = w * (0.45 + 0.55 * k), ld = d * (0.55 + 0.45 * k);
      const cx = (b.rnd() - 0.5) * 0.4, cz = (b.rnd() - 0.5) * 0.3;
      b.rbox(lw, lh * 1.05, ld, cx, lh * (l + 0.5), cz, (b.rnd() - 0.5) * 0.08, (b.rnd() - 0.5) * 0.3, (b.rnd() - 0.5) * 0.08, PATCH[l % PATCH.length]);
      // sheets / plates slumped against the layer edges: breaks the stacked-box silhouette into a heap
      for (const sx of [-1, 1]) b.rbox(0.9 + b.rnd() * 0.8, 0.08, ld * 0.8, cx + sx * (lw / 2 + 0.15), lh * (l + 0.4), cz, 0, 0, sx * (0.9 + b.rnd() * 0.4), PATCH[(l + 3) % PATCH.length]);
      // bale bands
      b.rbox(lw + 0.04, 0.06, ld + 0.04, cx, lh * (l + 0.85), cz, 0, 0, 0, 0x2a2826);
    }
    // rubble skirt around the base (low, inside / just outside the footprint)
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, x = Math.cos(a) * w * 0.5, z = Math.sin(a) * d * 0.5;
      b.rbox(0.6 + b.rnd() * 0.8, 0.3 + b.rnd() * 0.4, 0.5 + b.rnd() * 0.5, x * 0.95, 0.25, z * 0.95, (b.rnd() - 0.5) * 0.6, b.rnd() * 3, (b.rnd() - 0.5) * 0.6, PATCH[i % PATCH.length]);
    }
    // a crushed car shell half buried on the west flank, tyres, girders sticking out
    b.rbox(2.6, 1.0, 1.5, -w * 0.32, 1.6, 0.4, 0.2, 0.3, -0.35, 0x5a6a72);
    b.rbox(1.4, 0.6, 1.3, -w * 0.32 + 0.2, 2.2, 0.4, 0.2, 0.3, -0.35, 0x3a4a52);
    for (let i = 0; i < 5; i++) b.shape(cylGeo(0.38, 0.24, 12), (b.rnd() - 0.5) * w * 0.7, 0.5 + b.rnd() * h * 0.6, d * 0.42, Math.PI / 2 + (b.rnd() - 0.5) * 0.8, b.rnd() * 3, 0, 0x1c1c1e);
    b.rbox(0.25, 0.25, 4.5, w * 0.36, h * 0.62, 0.2, 0.5, 0.4, 0, 0x6a4a30);
    b.rbox(0.22, 0.22, 3.6, -w * 0.12, h * 0.8, -0.3, -0.6, -0.5, 0.2, 0x5a4a38);
    // dumped lower-class robot bodies on the flanks (what the collection truck did not take)
    for (const [x, y, yaw] of [[w * 0.22, h * 0.45, 0.4], [-w * 0.05, h * 0.25, -0.8], [w * 0.4, h * 0.18, 2.1]]) {
      b.rbox(0.7, 0.35, 0.5, x, y, d * 0.46, 0.4, yaw, 0, 0x6a5040);
      b.rbox(0.32, 0.3, 0.3, x + Math.cos(yaw) * 0.55, y + 0.1, d * 0.46 - Math.sin(yaw) * 0.55, 0.4, yaw, 0, 0x5c5e5a);
      b.rbox(0.6, 0.12, 0.12, x - Math.cos(yaw) * 0.5, y - 0.1, d * 0.5, 0.2, yaw + 0.6, 0.3, 0x4a4e52);
    }
    // flat landing slab on top (y = h) + a bent railing post
    b.rbox(2.6, 0.18, 2.0, 0.3, h - 0.05, 0.1, 0.03, 0.15, -0.02, 0x4a4e52);
    b.rbox(2.65, 0.05, 2.05, 0.3, h + 0.04, 0.1, 0.03, 0.15, -0.02, 0x6e7276);
    b.rbox(0.1, 1.4, 0.1, 1.5, h + 0.5, -0.7, 0.3, 0, 0.4, 0x3a3634);
  },

  supplyLamp(b, p) {
    // a dead slum street lamp (no power reaches the lower city): the bulb is a beacon that lights up
    // when the refinery stops and the supply opens (SLUM_ANIMS)
    const h = p.h ?? 4.2;
    b.box(0.5, 0.25, 0.5, 0, 0.12, 0, 0x3a3634);
    b.rbox(0.14, h, 0.14, 0, h / 2, 0, 0, 0, 0.03, 0x4a4640);
    b.box(1.0, 0.12, 0.14, 0.4, h, 0, 0x4a4640);
    b.box(0.5, 0.16, 0.36, 0.8, h - 0.1, 0, 0x2a2826);
    b.rbox(0.04, 1.4, 0.04, 0.1, h - 0.9, 0.08, 0.5, 0, 0, 0x1c1c1c); // dangling cable
  },

  // ------------------------------------------------------------------ Phase 10A (environment art)
  tenements: (b, p) => tenementBlock(b, p),
  outskirts: (b, p) => tenementBlock(b, p, true),

  workshop(b, p) {
    // repair garage, open front (local +Z) with a raised roll-up door: a robot on a repair stand under
    // a hoist, tool wall, lit interior, a sign board on the roof edge (the whole block collides)
    const w = p.w ?? 8, d = p.d ?? 7, h = p.h ?? 4.2, col = p.color ?? 0x5a5448;
    const t = 0.25, fz = d / 2;
    b.flat(w, 2.2, 0, fz + 1.1, 0x2a2622, 0, 0.037); // oily apron in front
    for (let i = 0; i < 3; i++) b.disc(0.4 + b.rnd() * 0.6, (b.rnd() - 0.5) * w * 0.7, fz + 0.6 + b.rnd() * 1.2, 0x181614, 0.039, 10);
    b.box(w, 0.12, d, 0, 0.06, 0, 0x3a3632); // concrete pad
    b.box(w, h, t, 0, h / 2, -fz + t / 2, col); // back wall
    for (const sx of [-1, 1]) b.box(t, h, d, sx * (w / 2 - t / 2), h / 2, 0, shade(col, 0.92));
    // header over the opening + the rolled-up door drum
    b.box(w, 1.0, t, 0, h - 0.5, fz - t / 2, shade(col, 0.85));
    b.hcyl(0.32, w - 0.6, 0, h - 1.15, fz - 0.4, 0x6a6458);
    for (let x = -w / 2 + 0.6; x < w / 2 - 0.4; x += 0.6) b.box(0.04, 0.2, 0.05, x, h - 1.45, fz - 0.1, 0x3a3632);
    // roof: slanted sheet + two light skylights
    b.rbox(w + 0.5, 0.12, d + 0.6, 0, h + 0.2, 0, -0.08, 0, 0, ROOF[Math.floor(b.rnd() * ROOF.length)]);
    // interior: darker floor, lit back wall, work lamp strip
    b.box(w - 2 * t, 0.02, d - t * 2, 0, 0.13, 0, 0x24201c);
    b.box(w * 0.7, 0.1, 0.06, 0, h - 1.4, -fz + t + 0.04, 0xffe0a0, 0, true);
    b.box(w - 2 * t - 0.1, h * 0.55, 0.04, 0, h * 0.32, -fz + t + 0.03, 0x4a4036);
    // tool wall: board + hanging tools
    b.box(w * 0.4, 1.3, 0.05, -w * 0.22, 1.7, -fz + t + 0.06, 0x3e3a34);
    for (let k = 0; k < 6; k++) b.box(0.06, 0.35 + b.rnd() * 0.3, 0.05, -w * 0.38 + k * w * 0.065, 1.85, -fz + t + 0.1, 0x8a8e92);
    // repair stand with a robot frame (no limbs on one side, open chest glowing) + hoist chain
    const rx = w * 0.12, rz = d * 0.05;
    b.box(1.4, 0.3, 1.0, rx, 0.27, rz, 0xd0a020);
    for (const s of [-1, 1]) b.box(0.12, 1.9, 0.12, rx + s * 0.6, 1.25, rz - 0.4, 0x4a4d52);
    b.box(1.35, 0.12, 0.12, rx, 2.2, rz - 0.4, 0x4a4d52);
    b.box(0.75, 0.9, 0.5, rx, 1.6, rz, 0x6a5040); // torso
    b.box(0.5, 0.4, 0.42, rx, 2.25, rz + 0.04, 0x5c5e5a); // head
    b.box(0.3, 0.06, 0.03, rx, 2.27, rz + 0.26, 0x60e8ff, 0, true);
    b.box(0.3, 0.3, 0.05, rx, 1.65, rz + 0.27, 0x40d0a0, 0, true); // exposed core
    b.rbox(0.18, 0.9, 0.18, rx + 0.5, 1.4, rz, 0, 0, 0.35, 0x5a4a38); // the one remaining arm
    for (const s of [-1, 1]) b.box(0.18, 0.9, 0.18, rx + s * 0.2, 0.75, rz, 0x4a4e52);
    b.box(0.2, 0.12, 0.12, rx - 0.45, 1.75, rz + 0.1, 0xfff0b0, 0, true); // weld spark
    b.box(0.25, 0.25, d * 0.9, rx, h - 0.4, 0, 0x3a3634); // hoist beam (runs out over the apron)
    b.box(0.25, 0.25, 1.4, rx, h - 0.4, fz + 0.7, 0x3a3634);
    b.box(0.35, 0.3, 0.35, rx, h - 0.7, fz + 1.1, 0xd0a020);
    b.box(0.03, 1.4, 0.03, rx, h - 1.55, fz + 1.1, 0x1c1c1c);
    b.box(0.25, 0.25, 0.1, rx, h - 2.3, fz + 1.1, 0x5a5f63);
    // spare parts: a wheel stack and a crate inside by the opening
    for (let k = 0; k < 3; k++) b.shape(cylGeo(0.36, 0.22, 12), -w * 0.32, 0.25 + k * 0.23, fz - 0.8, 0, 0, 0, 0x1c1c1e);
    b.box(0.9, 0.7, 0.7, -w * 0.32 + 1.1, 0.47, fz - 0.9, 0x6a5a3a, 0.2);
    // sign board on the roof edge: a wrench-and-bolt pictogram in warm lights
    const sy = h + 0.95;
    b.box(w * 0.55, 1.1, 0.1, 0, sy, fz - 0.1, 0x2a2622);
    b.box(w * 0.55 + 0.1, 0.07, 0.12, 0, sy + 0.55, fz - 0.08, 0xffb040, 0, true);
    b.box(w * 0.55 + 0.1, 0.07, 0.12, 0, sy - 0.55, fz - 0.08, 0xffb040, 0, true);
    b.rbox(1.1, 0.16, 0.05, -0.3, sy, fz - 0.02, 0, 0, 0.6, 0xffd070, true);
    b.shape(torusGeo(0.24, 0.07, 10), 0.35, sy + 0.05, fz - 0.02, 0, 0, 0, 0xffd070, true);
    for (const sx of [-1, 1]) b.box(0.08, 0.9, 0.08, sx * w * 0.24, h + 0.4, fz - 0.15, 0x3a3634);
  },

  partsStore(b, p) {
    // parts storage: an open shed (front +Z) with tall racks of sorted salvage (arms, legs, wheels,
    // heads, plates), a lifting hook and the keeper's counter (the whole block collides)
    const w = p.w ?? 8, d = p.d ?? 6, h = p.h ?? 4.2;
    b.box(w, 0.12, d, 0, 0.06, 0, 0x3a3632);
    b.box(w, h, 0.2, 0, h / 2, -d / 2 + 0.1, 0x4e4a42);
    for (const sx of [-1, 1]) for (const z of [-d / 2 + 0.15, d / 2 - 0.15]) b.box(0.18, h, 0.18, sx * (w / 2 - 0.1), h / 2, z, 0x4a4640);
    b.box(0.18, h, 0.18, 0, h / 2, d / 2 - 0.15, 0x4a4640);
    b.rbox(w + 0.6, 0.1, d + 0.8, 0, h + 0.15, 0.1, 0.1, 0, 0, 0x6a5a40);
    b.box(w + 0.6, 0.25, 0.12, 0, h, d / 2 + 0.3, 0x4e4434);
    // racks: 3 rows across the depth, 3 shelves each
    const nr = 3, tags = [0xd0a020, 0x4a8ad0, 0x40d0a0, 0xc05030];
    for (let r = 0; r < nr; r++) {
      const z = -d / 2 + 0.6 + r * (d - 1.6) / (nr - 1) * 0.8, rw = w - 1.0;
      for (const sx of [-1, 0, 1]) b.box(0.08, h - 0.6, 0.6, sx * rw / 2, (h - 0.6) / 2, z, 0x3a3634);
      for (let s = 0; s < 3; s++) {
        const y = 0.5 + s * (h - 1.2) / 3;
        b.box(rw, 0.06, 0.62, 0, y, z, 0x4a4438);
        b.box(0.5, 0.12, 0.03, -rw / 2 + 0.4 + ((r * 3 + s) % 4) * 0.2, y - 0.08, z + 0.32, tags[(r + s) % 4]);
        const kind = (r + s) % 4;
        for (let x = -rw / 2 + 0.35; x < rw / 2 - 0.2; x += 0.55 + b.rnd() * 0.2) {
          const c = PATCH[Math.floor(b.rnd() * PATCH.length)];
          if (kind === 0) b.rbox(0.5, 0.16, 0.16, x, y + 0.12, z, 0, b.rnd() * 0.6, 0.1, c); // arms
          else if (kind === 1) b.shape(cylGeo(0.22, 0.14, 10), x, y + 0.25, z, Math.PI / 2, 0, 0, 0x1c1c1e); // wheels on edge
          else if (kind === 2) { b.box(0.32, 0.28, 0.3, x, y + 0.17, z, c); b.box(0.2, 0.04, 0.02, x, y + 0.2, z + 0.16, 0x2a0a06); } // heads, dark eyes
          else b.rbox(0.45, 0.05, 0.4, x, y + 0.08, z, 0.15, b.rnd(), 0, c); // plates
        }
      }
    }
    // keeper's counter at the front with a scale lamp, lifting hook over the aisle
    b.box(w * 0.5, 0.95, 0.6, -w * 0.2, 0.48, d / 2 - 0.4, 0x5a4a38);
    b.box(0.3, 0.2, 0.3, -w * 0.32, 1.05, d / 2 - 0.4, 0x3a5a62);
    b.glowBox(0.35, 0.06, 0.25, -w * 0.1, h - 0.5, d / 2 - 0.6, 0xffe0a0);
    b.box(w * 0.9, 0.18, 0.18, 0, h - 0.25, 0.3, 0x3a3634);
    b.box(0.03, 1.2, 0.03, w * 0.25, h - 0.95, 0.3, 0x1c1c1c);
    b.rbox(0.6, 0.18, 0.18, w * 0.25, h - 1.65, 0.3, 0, 0.3, 0.4, 0x6a5040);
  },

  purgeRuin(b, p) {
    // a two-storey block the purge squads burned out: charred walls with broken tops, the upper floor
    // slab fallen in, the regime's red cross on the wall, embers, a destroyed resident at the door.
    // Front = local +Z. Collides as one block (w x d x h).
    const w = p.w ?? 6, d = p.d ?? 4.5, h = p.h ?? 4.5;
    const char = [0x2e2824, 0x3a322c, 0x46392e, 0x2a2622];
    b.disc(Math.max(w, d) * 0.75, 0, 0, 0x121010, 0.041, 20);
    // walls as stepped segments of uneven height (broken silhouette)
    const wallRun = (len: number, cx: number, cz: number, alongX: boolean, face: number) => {
      const n = Math.max(2, Math.round(len / 1.1));
      for (let i = 0; i < n; i++) {
        const u = -len / 2 + (len * (i + 0.5)) / n;
        const sh = h * (0.35 + b.rnd() * 0.65) * (i % 3 === 1 ? 0.6 : 1);
        const c = char[Math.floor(b.rnd() * char.length)];
        b.box(alongX ? len / n + 0.02 : 0.22, sh, alongX ? 0.22 : len / n + 0.02, alongX ? cx + u : cx, sh / 2, alongX ? cz : cz + u, c);
        if (b.rnd() < 0.3) b.box(alongX ? len / n * 0.5 : 0.24, 0.5, alongX ? 0.24 : len / n * 0.5, alongX ? cx + u : cx, sh * 0.6, alongX ? cz + face * 0.01 : cz + u, 0x0e0c0b); // burnt hole
      }
    };
    wallRun(w, 0, -d / 2 + 0.11, true, -1);
    wallRun(d, -w / 2 + 0.11, 0, false, -1);
    wallRun(d * 0.6, w / 2 - 0.11, -d * 0.2, false, 1);
    // front wall: only the left part and a door frame survived
    b.box(w * 0.35, h * 0.7, 0.22, -w * 0.32, h * 0.35, d / 2 - 0.11, char[1]);
    b.box(0.2, 2.2, 0.22, -w * 0.1, 1.1, d / 2 - 0.11, char[0]);
    b.box(1.2, 0.2, 0.22, -w * 0.1 + 0.5, 2.2, d / 2 - 0.11, char[0]);
    // collapsed upper floor slab leaning into the room, sagging beams
    b.rbox(w * 0.8, 0.22, d * 0.6, w * 0.08, h * 0.32, -d * 0.1, 0.45, 0.15, -0.12, 0x4a4038);
    b.beam(-w / 2 + 0.3, h * 0.55, d * 0.2, w / 2 - 0.6, h * 0.2, d * 0.1, 0.2, 0x241e1a);
    b.beam(-w / 2 + 0.3, h * 0.6, -d * 0.25, w * 0.2, 0.3, -d * 0.1, 0.2, 0x241e1a);
    // the regime's mark: a red cross sprayed on the back wall's outer face (seen from the lane)
    for (const s of [-1, 1]) b.rbox(1.6, 0.14, 0.03, -w * 0.25, h * 0.4, -d / 2 - 0.01, 0, 0, s * 0.75, 0x8a1c14);
    for (const s of [-1, 1]) b.rbox(1.3, 0.12, 0.03, -w * 0.32, h * 0.38, d / 2 + 0.01, 0, 0, s * 0.75, 0x8a1c14);
    // rubble + embers + a destroyed resident slumped by the door
    for (let i = 0; i < 7; i++) b.rbox(0.5 + b.rnd() * 0.7, 0.2 + b.rnd() * 0.25, 0.4 + b.rnd() * 0.5, (b.rnd() - 0.5) * w * 0.8, 0.15, (b.rnd() - 0.5) * d * 0.7, b.rnd() * 0.4, b.rnd() * 3, b.rnd() * 0.4, char[i % 4]);
    for (let i = 0; i < 4; i++) b.glowBox(0.14, 0.05, 0.14, (b.rnd() - 0.5) * w * 0.6, 0.12, (b.rnd() - 0.5) * d * 0.5, 0xff6020);
    b.rbox(0.7, 0.4, 0.5, w * 0.18, 0.3, d / 2 - 0.4, 0.3, 0.5, 0, 0x6a5040);
    b.rbox(0.36, 0.32, 0.32, w * 0.18 + 0.45, 0.2, d / 2 - 0.25, 0.2, 0.5, 0.6, 0x5c5e5a);
    b.rbox(0.6, 0.12, 0.12, w * 0.18 - 0.5, 0.12, d / 2 - 0.3, 0, 1.2, 0, 0x4a4e52);
    // smoke-blackened chimney still standing
    b.box(0.5, h + 1.2, 0.5, w / 2 - 0.5, (h + 1.2) / 2, -d / 2 + 0.5, 0x3a2e28);
  },

  slumPipes(b, p) {
    // a bundle of salvaged pipes run along local X at height h between roofs (no collision): mismatched
    // colours, clamps, a patched leak, one hanging cable
    const len = p.w ?? 8, h = p.h ?? 4.2;
    const runs: [number, number, number][] = [[0.16, 0, 0x5a6a72], [0.11, 0.32, 0x7a4a30], [0.08, -0.26, 0x4a4e52]];
    for (const [r, oz, c] of runs) b.hcyl(r, len, 0, h + r * 0.5, oz, p.color ?? c, 0, false, 8);
    for (let x = -len / 2 + 0.8; x < len / 2; x += 2.6) {
      b.box(0.1, 0.42, 0.85, x, h + 0.08, 0.03, 0x2a2826);
      b.box(0.04, 0.9, 0.04, x, h + 0.65, 0.03, 0x2a2826);
    }
    const lx = (b.rnd() - 0.5) * len * 0.6;
    b.hcyl(0.22, 0.6, lx, h, 0, 0x8a7a5a, 0, false, 8); // patch sleeve
    b.box(0.03, 1.1, 0.03, -lx * 0.5, h - 0.55, 0.32, 0x1c1c1c);
  },
};

/**
 * Phase 10A: a block of stacked multi-storey tenements filling w x d (long axis = w or d), front =
 * local +Z (alongX) / +X. Towers of 2-5 storeys with cantilevered upper floors, outside stair flights,
 * balconies, bridges between towers, drain pipes, lit windows and roof clutter. `outskirts` = the same
 * housing packed beyond the map wall (no collision, never between camera and player).
 */
function tenementBlock(b: Parameters<PropBuildFn>[0], p: PropDef, outskirts = false) {
  const w = p.w ?? 12, d = p.d ?? 7, h = p.h ?? 8;
  const { alongX, L, D, P } = axes(w, d);
  // boxes in (u along, y, v across) space
  const box = (lu: number, hy: number, dv: number, u: number, y: number, v: number, c: number, glow = false) => {
    const [x, z] = P(u, v);
    b.box(alongX ? lu : dv, hy, alongX ? dv : lu, x, y, z, c, 0, glow);
  };
  if (outskirts) { const [gx, gz] = P(0, 0); b.flat(alongX ? L + 2 : D + 2, alongX ? D + 2 : L + 2, gx, gz, 0x2c2822, 0, 0.03); }
  else for (const s of [-1, 1]) { box(L + 0.1, 0.14, 0.1, 0, 0.07, s * D / 2, CURB); box(0.1, 0.14, D + 0.1, s * L / 2, 0.07, 0, CURB); }
  const towers: { u: number; tw: number; top: number }[] = [];
  let u0 = -L / 2;
  while (u0 < L / 2 - 1.5) {
    const tw = Math.min(L / 2 - u0, 3.4 + b.rnd() * 2.6);
    const uc = u0 + tw / 2;
    const storeys = Math.max(2, Math.min(6, Math.round((h * (0.55 + b.rnd() * 0.45)) / 2.7)));
    let y = 0, cant = 0;
    for (let s = 0; s < storeys; s++) {
      const sh = 2.4 + b.rnd() * 0.6;
      const sw = tw * (s === 0 ? 0.98 : 0.82 + b.rnd() * 0.22);
      // upper storeys cantilever toward the front (outskirts) or stay inside the footprint (in-map)
      const sd = D * (s === 0 ? 0.97 : 0.72 + b.rnd() * 0.25);
      cant = s === 0 ? 0 : outskirts ? (b.rnd() - 0.3) * 0.9 : Math.min((D - sd) / 2, (b.rnd() - 0.4) * 0.8);
      const su = uc + (s === 0 ? 0 : (b.rnd() - 0.5) * (tw - sw) * 0.8);
      const c = p.color && s === 0 ? p.color : HUT[Math.floor(b.rnd() * HUT.length)];
      // upper storeys sit back-aligned, pushed toward the front by the cantilever
      const vc = s === 0 ? 0 : -D / 2 + sd / 2 + Math.max(0, cant + (D - sd) * 0.4);
      box(sw, sh, sd, su, y + sh / 2, vc, c);
      if (!outskirts || s % 2) box(sw + 0.12, 0.14, sd + 0.12, su, y + sh, vc, 0x2a2622); // floor slab edge
      // front windows: lit (warm) or dark, a patch plate
      const fv = vc + sd / 2 + 0.03;
      // (outskirts: fewer, larger windows - they only fill the screen edge; keep their triangle cost low)
      const nw = outskirts ? Math.min(2, Math.max(1, Math.floor(sw / 2.2))) : Math.max(1, Math.floor(sw / 1.6));
      for (let k = 0; k < nw; k++) {
        const wu = su - sw / 2 + (sw * (k + 0.5)) / nw;
        const lit = b.rnd() < 0.45;
        box(0.7, 0.55, 0.05, wu, y + sh * 0.58, fv, lit ? (b.rnd() < 0.8 ? 0xffb860 : 0x9fd8c0) : 0x1a1816, lit);
      }
      if (!outskirts && b.rnd() < 0.5) box(0.8 + b.rnd(), 0.7 + b.rnd() * 0.6, 0.05, su + (b.rnd() - 0.5) * sw * 0.5, y + sh * 0.35, fv + 0.01, PATCH[Math.floor(b.rnd() * PATCH.length)]);
      // balcony on struts (upper storeys, front)
      if (s > 0 && b.rnd() < (outskirts ? 0.15 : 0.45)) {
        const bu = su + (b.rnd() - 0.5) * sw * 0.4, bw = 1.4 + b.rnd() * 0.8;
        box(bw, 0.1, 0.9, bu, y + 0.05, fv + 0.45, 0x6a5a44);
        box(bw, 0.05, 0.05, bu, y + 0.9, fv + 0.88, 0x8a7a5a);
        for (const e of [-1, 1]) { const [x0, z0] = P(bu + e * bw / 2, fv); const [x1, z1] = P(bu + e * bw / 2, fv + 0.88); b.beam(x0, y - 0.7, z0, x1, y, z1, 0.06, 0x3a3634); }
        if (b.rnd() < 0.5) box(0.5, 0.6, 0.03, bu, y + 0.5, fv + 0.9, CLOTH[Math.floor(b.rnd() * CLOTH.length)]);
      }
      y += sh + 0.14;
    }
    // roof: slanted sheet + clutter
    const roll = b.rnd();
    const [rx, rz] = P(uc, -D * 0.1);
    b.rbox(alongX ? tw * 0.85 : D * 0.75, 0.1, alongX ? D * 0.75 : tw * 0.85, rx, y + 0.15, rz, alongX ? 0.12 : 0, 0, alongX ? 0 : 0.12, ROOF[Math.floor(b.rnd() * ROOF.length)]);
    if (roll < 0.35) { b.cyl(0.6, 1.0, rx, y + 0.9, rz, 0x3a5a62, false, 10); b.box(0.06, 0.6, 0.06, rx + 0.4, y + 0.3, rz, 0x3a3634); }
    else if (roll < 0.6) { b.box(0.05, 2.4, 0.05, rx, y + 1.3, rz, 0x4a4d52); b.box(0.9, 0.04, 0.04, rx, y + 2.2, rz, 0x4a4d52); b.glowBox(0.1, 0.1, 0.1, rx, y + 2.55, rz, 0xff4030); }
    else if (roll < 0.8) { b.box(0.08, 0.8, 0.08, rx, y + 0.5, rz, 0x4a4d52); b.shape(new THREE.CylinderGeometry(0.7, 0.14, 0.25, 10, 1, true), rx, y + 0.95, rz, -0.7, b.rnd() * 6, 0, PATCH[Math.floor(b.rnd() * PATCH.length)]); }
    // drain pipe down one corner
    const [px, pz] = P(uc + tw / 2 - 0.25, D / 2 - 0.2);
    b.box(0.12, y, 0.12, px, y / 2, pz, 0x3a3e40);
    towers.push({ u: uc, tw, top: y });
    u0 += tw;
  }
  // outside stair flights zig-zagging up the front of one tower
  const st = towers[Math.floor(b.rnd() * towers.length)];
  if (st && st.top > 5) {
    // (in the map the ground flight is left out: the stairs start above head height, off the lane)
    const fv = D / 2 + (outskirts ? 0.5 : 0.4);
    const flights = Math.floor(st.top / 2.7) - 1;
    for (let f = outskirts ? 0 : 1; f < flights; f++) {
      const dir = f % 2 ? -1 : 1, ya = f * 2.7 + 0.1, yb = ya + 2.7;
      const ua = st.u - dir * st.tw * 0.35, ub = st.u + dir * st.tw * 0.35;
      const [ax, az] = P(ua, fv), [bx, bz] = P(ub, fv);
      b.beam(ax, ya, az, bx, yb, bz, 0.12, 0x6a5a44);
      const [cx, cz] = P(ua, fv + 0.32), [dx, dz] = P(ub, fv + 0.32);
      b.beam(cx, ya + 0.9, cz, dx, yb + 0.9, dz, 0.05, 0x8a7a5a);
      box(1.1, 0.1, 0.8, ub, yb, fv, 0x5a4a38); // landing
    }
  }
  // bridges between neighbouring towers (planks + rail) and wires
  for (let i = 1; i < towers.length; i++) {
    const a = towers[i - 1], c = towers[i];
    const y = Math.min(a.top, c.top) - 2.6;
    if (y > 2 && b.rnd() < 0.5) {
      const um = (a.u + a.tw / 2 + c.u - c.tw / 2) / 2;
      box(1.6, 0.1, 0.9, um, y, D * 0.15, 0x6a5a44);
      box(1.6, 0.05, 0.05, um, y + 0.85, D * 0.15 + 0.42, 0x8a7a5a);
    }
    const [x0, z0] = P(a.u, D / 2 + 0.2), [x1, z1] = P(c.u, D / 2 + 0.2);
    b.beam(x0, a.top - 0.4, z0, x1, c.top - 0.9, z1, 0.03, 0x1c1a18);
  }
}

/** Phase 9: animated pieces of slum kinds (beacons that react to setRefinery). */
export const SLUM_ANIMS: Record<string, (p: PropDef) => PropAnim[]> = {
  supplyLamp(p) {
    const h = p.h ?? 4.2, r = p.rot ?? 0;
    return [{ type: 'beacon', x: p.x + 0.8 * Math.cos(r), y: h - 0.22, z: p.z - 0.8 * Math.sin(r), color: 0x24201c, open: 0xffe0a0, w: 0.46, h: 0.1, d: 0.32, yaw: r, pool: 3.2 }];
  },
};


// wheel / disc helpers (vertical discs need a rotated cylinder)
function cylGeo(r: number, h: number, seg: number) { return new THREE.CylinderGeometry(r, r, h, seg); }
function torusGeo(r: number, t: number, seg: number) { return new THREE.TorusGeometry(r, t, 6, seg); }

/** Custom solid boxes (local frame) for slum kinds that should not block their whole w x d. */
export const SLUM_COLLIDERS: Record<string, (p: PropDef) => LocalBox[]> = {};
