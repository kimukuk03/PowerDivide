import * as THREE from 'three';
import type { PropDef } from '../../config/level';
import { shade, type BeltCargo, type LocalBox, type PropAnim, type PropBuildFn } from './builder';
import { SLUM_ANIMS } from './slumProps';
import { CITY_ANIMS, column } from './cityProps';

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
 * Phase 9 (white refinery art + readable process + refinery stop):
 *  pillar / naveWall / balcony / furnace  grander (taller shafts, clerestory, dark stone bases, dark
 *               deck + bronze fascia, dark heat collar over the mouth): white robots stay readable
 *  beltFrames / beltHulls / beltLimbs  refining belts per stage (opened frames with the core inside,
 *               empty hulls into the furnace, cut-off limbs)
 *  archSpan     high rib arch (local X, springing at h; above the gameplay camera)
 *  apse         shrine wall + sun window + spires behind the furnace (collides: wall, spire bases)
 *  controlStation  furnace control station (ending console); screen / lamps are beacons
 *  supplyLine   dormant floor supply channel along local X; lights up when setRefinery(false)
 * Phase 10A (the refining chain reads end to end; grander furnace):
 *  furnace      + flying buttresses, a fluted flue stack with a glowing crown, molten pour spouts
 *  bodyHeap     intake bin heaped with collected lower-city bodies (start of the chain)
 *  castingRig   ladle pouring molten metal into moulds on the plate belt + quench hood (tower collides)
 *  ingotStack   recovered metal billets on a pallet (top layer still hot)
 *  armorRack    finished white armour sets on display frames (end of the chain)
 */

const WHITE = 0xeef1f5;
const SILVER = 0xb8c0ca;
const GOLD = 0xc8a040;
const HOT = 0xff6a20;
/** Phase 9 contrast palette: dark warm stone / bronze under the white (white robots stay readable). */
const STONE = 0x4e4842;
const BRONZE = 0x7a6248;
const DECK = 0x5a4e46;

export const SANCTUM_BUILDERS: Record<string, PropBuildFn> = {
  pillar(b, p) {
    // Phase 9: grander - dark stepped plinth, the shaft rises ~8 m above the collider height (h), gold
    // bands, a deep capital with an impost block and a lantern finial (the sanctum reads as a nave)
    const h = p.h ?? 12, r = (p.w ?? 1.8) * 0.3, top = h + 8, col = p.color ?? WHITE;
    b.cyl(r * 1.55, 0.45, 0, 0.22, 0, STONE, false, 8);
    b.cyl(r * 1.38, 0.5, 0, 0.7, 0, shade(STONE, 1.25), false, 8);
    b.cyl(r * 1.42, 0.07, 0, 0.98, 0, GOLD, false, 8);
    column(b, 0, 0, top, col, r);
    for (const y of [3.2, h * 0.62, h + 2]) b.cyl(r * 1.06, 0.14, 0, y, 0, GOLD, false, 12);
    b.cyl(r * 1.25, 0.9, 0, top + 0.1, 0, col, false, 12, r * 1.6);
    b.box(r * 3.6, 0.7, r * 3.6, 0, top + 0.9, 0, WHITE);
    b.box(r * 3.75, 0.12, r * 3.75, 0, top + 1.28, 0, GOLD);
    b.cyl(r * 0.5, 1.4, 0, top + 2.0, 0, WHITE, false, 8, r * 0.12);
    b.glowBox(0.3, 0.3, 0.3, 0, top + 2.9, 0, 0xffe6b0);
    b.glowBox(0.12, h * 0.5, 0.12, 0, h * 0.45, r * 1.05, 0xfff4e0);
  },

  naveWall(b, p) {
    const len = p.w ?? 40, h = p.h ?? 9, d = p.d ?? 1.4, col = p.color ?? WHITE;
    b.box(len, h, d, 0, h / 2, 0, col);
    // Phase 9: dark stone wainscot (robots in front of the wall stay readable) + a clerestory that
    // lifts the nave ~8 m above the collider: tall glowing windows between gold-capped buttresses
    for (const s of [-1, 1]) {
      b.box(len, 1.6, 0.06, 0, 1.1, s * (d / 2 + 0.03), STONE);
      b.box(len, 0.08, 0.08, 0, 1.92, s * (d / 2 + 0.05), GOLD);
    }
    const ch = 8;
    b.box(len, ch, d * 0.7, 0, h + 0.5 + ch / 2, 0, shade(col, 0.97));
    b.box(len + 0.4, 0.5, d + 0.4, 0, h + 0.75 + ch, 0, WHITE);
    b.box(len + 0.3, 0.1, d + 0.3, 0, h + 0.45 + ch, 0, GOLD);
    for (let x = -len / 2 + 2.5; x < len / 2; x += 5) {
      for (const s of [-1, 1]) {
        b.box(1.0, ch + 0.4, 0.5, x, h + 0.5 + ch / 2, s * (d * 0.35 + 0.25), WHITE);
        b.box(1.1, 0.3, 0.6, x, h + 0.7 + ch, s * (d * 0.35 + 0.25), GOLD);
        b.box(1.1, ch * 0.62, 0.04, x + 2.5 < len / 2 ? x + 2.5 : x - 2.5, h + 0.5 + ch * 0.45, s * (d * 0.35 + 0.02), 0xfff2dc, 0, true);
      }
    }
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
    // Phase 9: dark stone deck top + bronze front fascia: the white-silver sovereign stands out against
    // it and against the furnace glow behind her (the deck height itself is unchanged)
    b.box(w - 0.3, 0.01, d - 0.3, 0, h + 0.305, 0, DECK);
    b.box(w, 0.42, 0.06, 0, h - 0.02, d / 2 + 0.03, BRONZE);
    b.box(w, 0.06, 0.08, 0, h + 0.2, d / 2 + 0.06, GOLD);
    b.box(w + 0.4, 0.2, d + 0.4, 0, h - 0.4, 0, SILVER);
    for (let x = -w / 2 + 3.5; x < w / 2 - 1; x += 7) b.box(5.6, 0.7, d * 0.9, x, h - 0.8, 0, shade(BRONZE, 1.2));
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
    // Phase 9: dark heat collar above the mouth with glowing vents (contrast behind the balcony) and
    // the stepped hearth floor in front of it
    const cy0 = 1 + mh + 0.55, cy1 = 1 + h * 0.62 - 0.2;
    b.cyl(r * 1.035, cy1 - cy0, 0, (cy0 + cy1) / 2, 0, 0x3a3430, false, 36, r * 0.955);
    for (let k = 0; k < 9; k++) {
      const a = Math.PI / 2 + ((k - 4) / 9) * Math.PI * 0.9;
      b.box(0.35, (cy1 - cy0) * 0.6, 0.06, Math.cos(a) * r * 1.03, (cy0 + cy1) / 2, Math.sin(a) * r * 1.03, HOT, Math.PI / 2 - a, true);
    }
    b.cyl(r * 1.04, 0.12, 0, cy0, 0, GOLD, false, 36);
    b.cyl(r * 1.04, 0.12, 0, cy1, 0, GOLD, false, 36);
    b.cyl(r * 1.45, 0.06, 0, 0.03, 0, STONE, false, 40);
    // Phase 10A: monumental scale above the collider. Four flying buttresses (flanking the mouth and at
    // the back) from piers on the base ring up to the shoulder; a fluted flue stack rising out of the
    // crown to ~2.3x the body with gold collars and a glowing vent crown; molten spouts with pour
    // streams into hot basins either side of the mouth (red furnace light against white stone)
    const top = 1 + h * 1.02;
    for (const a of [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4]) {
      const c = Math.cos(a), sn = Math.sin(a), pr = r * 1.12;
      b.box(1.1, h * 0.42, 1.1, c * pr, h * 0.21, sn * pr, WHITE, -a);
      b.box(1.25, 0.25, 1.25, c * pr, h * 0.42 + 0.1, sn * pr, GOLD, -a);
      b.beam(c * pr, h * 0.4, sn * pr, c * r * 0.82, h * 0.78, sn * r * 0.82, 0.7, shade(WHITE, 0.95));
      b.beam(c * pr, h * 0.4 + 0.45, sn * pr, c * r * 0.82, h * 0.78 + 0.45, sn * r * 0.82, 0.12, GOLD);
      b.cyl(0.35, 2.2, c * pr, h * 0.42 + 1.3, sn * pr, WHITE, false, 6, 0.05);
    }
    const fr = r * 0.26, fh = h * 1.3;
    b.cyl(fr, fh, 0, top + fh / 2, 0, WHITE, false, 16, fr * 0.82);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box(0.22, fh * 0.92, 0.22, Math.cos(a) * fr * 0.98, top + fh * 0.48, Math.sin(a) * fr * 0.98, SILVER, -a);
    }
    for (const t of [0.12, 0.45, 0.78]) b.cyl(fr * 1.12 - t * fr * 0.18, 0.35, 0, top + fh * t, 0, GOLD, false, 16);
    b.cyl(fr * 1.1, 1.2, 0, top + fh + 0.6, 0, shade(WHITE, 0.95), false, 16, fr * 0.9);
    b.cyl(fr * 0.85, 0.3, 0, top + fh + 1.3, 0, HOT, true, 16);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      b.box(0.5, 0.9, 0.08, Math.cos(a) * fr * 1.12, top + fh + 0.55, Math.sin(a) * fr * 1.12, 0xffb040, Math.PI / 2 - a, true);
    }
    for (const sx of [-1, 1]) {
      const x = sx * (mw / 2 + 1.6), z = r * 0.75;
      b.rbox(1.6, 0.4, 0.8, x, 4.2, z + 0.3, 0, 0, sx * -0.3, SILVER);
      b.glowBox(0.3, 3.2, 0.3, x + sx * 0.6, 2.5, z + 0.55, 0xff8a30);
      b.box(2.0, 0.6, 1.2, x + sx * 0.6, 0.3, z + 0.6, 0x5a5f66);
      b.glowBox(1.7, 0.05, 0.95, x + sx * 0.6, 0.62, z + 0.6, HOT);
    }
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
      b.box(0.05, 1.2, 0.05, x, h - 0.75, 0, 0x2a2a2a);
      b.box(0.5, 0.45, 0.45, x, h - 1.55, 0.05, shade(col, 0.8));  // head (bowed)
      b.box(0.3, 0.07, 0.04, x, h - 1.55, 0.29, i % 3 ? 0x2a0a06 : 0xff3020, 0, i % 3 === 0); // dead / last eye
      b.box(0.8, 0.9, 0.5, x, h - 2.3, 0, col);           // torso
      for (const y of [-2.1, -2.35, -2.6]) b.box(0.84, 0.06, 0.54, x, h + y, 0, shade(col, 1.3)); // ribs
      b.box(0.5, 0.3, 0.42, x, h - 2.95, 0, shade(col, 0.85)); // pelvis
      // limbs being cut off: one arm left on the even ones, legs dangling
      if (i % 2 === 0) b.rbox(0.18, 1.0, 0.18, x + 0.55, h - 2.5, 0, 0, 0, 0.25, shade(col, 0.9));
      else b.box(0.12, 0.12, 0.08, x + 0.45, h - 2.0, 0, 0xffe8c0, 0, true); // glowing cut
      for (const s of [-1, 1]) b.box(0.2, 1.1, 0.2, x + s * 0.17, h - 3.65, 0, shade(col, 0.75));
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
      // (the warning lamps above are beacons: SANCTUM_ANIMS.hatch)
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

  // ------------------------------------------------------------------ Phase 9
  /** Refining belts after the disassembly rigs (cargo per stage: opened frames / empty hulls / cut limbs). */
  beltFrames: (b, p) => refineBelt(b, p),
  beltHulls: (b, p) => refineBelt(b, p),
  beltLimbs: (b, p) => refineBelt(b, p),

  archSpan(b, p) {
    // a high white rib arch from local x -w/2 to +w/2, springing at h (well above the gameplay camera:
    // it frames the nave in cutscenes and wide shots), gold soffit line + keystone
    const w = p.w ?? 12, h = p.h ?? 21, rise = w * 0.42, n = 14, t = 0.9, dep = 0.8;
    const pt = (k: number) => {
      const a = Math.PI * k; // semi-ellipse
      return { x: -Math.cos(a) * w / 2, y: h + Math.sin(a) * rise };
    };
    for (let i = 0; i < n; i++) {
      const a = pt(i / n), c = pt((i + 1) / n);
      const len = Math.hypot(c.x - a.x, c.y - a.y) + 0.08, ang = Math.atan2(c.y - a.y, c.x - a.x);
      b.rbox(len, t, dep, (a.x + c.x) / 2, (a.y + c.y) / 2, 0, 0, 0, ang, WHITE);
      b.rbox(len, 0.08, dep + 0.06, (a.x + c.x) / 2 + Math.sin(ang) * t * 0.5, (a.y + c.y) / 2 - Math.cos(ang) * t * 0.5, 0, 0, 0, ang, GOLD);
    }
    b.box(0.8, 1.3, dep + 0.2, 0, h + rise + 0.3, 0, GOLD);
    b.glowBox(0.3, 0.3, dep + 0.24, 0, h + rise - 0.2, 0, 0xffe6b0);
    for (const sx of [-1, 1]) b.box(1.4, 0.8, dep + 0.3, sx * w / 2, h - 0.2, 0, WHITE);
  },

  apse(b, p) {
    // the shrine wall behind the furnace (against the north wall): a tall white reredos with ribbed
    // buttresses, a gold sun window high above the furnace crown and two gold-tipped spires.
    // Flat panel along local X (front faces +Z); colliders: wall + spire bases.
    const w = p.w ?? 36, h = p.h ?? 26, d = p.d ?? 1.2;
    b.box(w, 1.2, d + 0.6, 0, 0.6, 0, STONE);
    b.box(w, h, d, 0, h / 2, 0, WHITE);
    b.box(w * 0.55, 6, d + 0.4, 0, h + 3, 0, shade(WHITE, 0.97));
    b.box(w * 0.25, 5, d + 0.3, 0, h + 8.5, 0, WHITE);
    b.box(w * 0.57, 0.3, d + 0.6, 0, h + 0.1, 0, GOLD);
    for (let k = 0; k <= 6; k++) {
      const x = -w / 2 + 2 + ((w - 4) * k) / 6;
      b.box(1.3, h + 1, 0.8, x, (h + 1) / 2, d / 2 + 0.3, shade(WHITE, 0.95));
      b.box(1.4, 0.3, 0.9, x, h + 1.1, d / 2 + 0.3, GOLD);
      b.box(0.14, h * 0.55, 0.04, x, h * 0.55, d / 2 + 0.72, 0xfff2dc, 0, true);
    }
    // sun window: rings + rays around a warm disc, high above the furnace crown
    const cy = h + 1.5, fz = d / 2 + 0.05;
    b.shape(new THREE.CircleGeometry(4.2, 32), 0, cy, fz, 0, 0, 0, 0xffd890, true);
    b.shape(new THREE.RingGeometry(4.2, 4.9, 40), 0, cy, fz + 0.03, 0, 0, 0, GOLD);
    b.shape(new THREE.RingGeometry(2.0, 2.3, 32), 0, cy, fz + 0.04, 0, 0, 0, GOLD);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, r1 = 6.2 + (k % 2 ? 0 : 0.7);
      b.rbox(0.22, 4.2, 0.08, Math.cos(a) * 3.2, cy + Math.sin(a) * 3.2, fz + 0.05, 0, 0, a - Math.PI / 2, GOLD);
      b.rbox(0.3, k % 2 ? 2.2 : 3.6, 0.08, Math.cos(a) * r1, cy + Math.sin(a) * r1, fz, 0, 0, a - Math.PI / 2, GOLD);
    }
    // the regime's spires flanking the furnace
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 7), z = d / 2 + 1.2;
      b.box(2.2, 1.0, 2.2, x, 0.5, z, STONE);
      b.box(1.6, h * 0.8, 1.6, x, h * 0.4 + 1, z, WHITE);
      for (const y of [h * 0.3, h * 0.6, h * 0.8 + 1]) b.box(1.75, 0.2, 1.75, x, y, z, GOLD);
      b.cyl(1.1, 7, x, h * 0.8 + 4.5, z, WHITE, false, 8, 0.1);
      b.glowBox(0.35, 0.35, 0.35, x, h * 0.8 + 8.2, z, 0xffe0a0);
      b.box(0.12, h * 0.6, 0.04, x, h * 0.4, z + 0.82, 0xfff2dc, 0, true);
    }
  },

  controlStation(b, p) {
    // Phase 9: the furnace control station (the ending console). Dais, angled white desk with gold
    // trim, screens on a white frame (the big centre screen + status lamps are beacons: red
    // "extraction" while the refinery runs, cyan "open supply" after setRefinery(false)) and a gold
    // supply-map relief (furnace -> line -> lower city) above them. The operator stands at local +Z.
    const w = p.w ?? 5, d = p.d ?? 1.6, h = p.h ?? 1.1;
    b.box(w + 2.4, 0.16, d + 3.2, 0, 0.08, 0.7, STONE);
    b.box(w + 2.6, 0.04, 0.12, 0, 0.17, d / 2 + 2.3, GOLD);
    b.box(w, h * 0.8, d * 0.8, 0, h * 0.4, 0, WHITE);
    b.rbox(w + 0.2, 0.12, d, 0, h, 0.05, -0.22, 0, 0, SILVER);
    b.rbox(w * 0.85, 0.03, d * 0.6, 0, h + 0.07, 0.1, -0.22, 0, 0, 0x16202a);
    for (let i = 0; i < 9; i++) b.rbox(0.2, 0.03, 0.12, -w * 0.38 + i * w * 0.095, h + 0.1, 0.25 + (i % 2) * 0.18, -0.22, 0, 0, i % 3 ? 0x40e0ff : 0xffc060, true);
    b.box(w + 0.3, 0.08, 0.08, 0, h + 0.12, d / 2 + 0.02, GOLD);
    // screen frame
    const fz = -d / 2 - 0.45;
    b.box(w * 1.3, 4.2, 0.35, 0, 2.1, fz, WHITE);
    b.box(w * 1.34, 0.25, 0.45, 0, 4.3, fz, GOLD);
    b.box(w * 1.3, 0.3, 0.5, 0, 0.15, fz, SILVER);
    for (const sx of [-1, 1]) {
      b.box(0.35, 4.8, 0.5, sx * w * 0.67, 2.4, fz, WHITE);
      b.box(0.4, 0.2, 0.55, sx * w * 0.67, 4.85, fz, GOLD);
      b.box(w * 0.28, 1.5, 0.05, sx * w * 0.42, 2.2, fz + 0.2, 0x10161c);
      for (let k = 0; k < 4; k++) b.box(w * 0.22, 0.05, 0.03, sx * w * 0.42, 1.7 + k * 0.3, fz + 0.23, 0x60c8e8, 0, true);
    }
    // supply-map relief above the screens: the furnace (top) feeding a line down to the lower city
    b.box(1.0, 0.04, 0.05, 0, 3.95, fz + 0.2, GOLD);
    b.box(0.06, 0.6, 0.05, 0, 3.6, fz + 0.2, GOLD);
    b.box(1.8, 0.04, 0.05, 0, 3.3, fz + 0.2, GOLD);
    b.box(0.3, 0.3, 0.05, 0, 4.0, fz + 0.2, GOLD);
  },

  supplyLine(b, p) {
    // dormant energy supply channel in the floor along local X (lights up when the supply opens)
    const len = p.w ?? 20;
    b.flat(len, 0.62, 0, 0, 0x7a6a54, 0, 0.05);
    for (const s of [-1, 1]) b.flat(len, 0.08, 0, s * 0.3, GOLD, 0, 0.052);
    for (let x = -len / 2 + 2; x < len / 2; x += 4) b.flat(0.12, 0.62, x, 0, SILVER, 0, 0.053);
  },

  // ------------------------------------------------------------------ Phase 10A (readable refining chain)
  bodyHeap(b, p) {
    // the intake: a white-rimmed bin heaped with collected lower-city robots (rusty bodies, heads,
    // limbs) waiting for the hook rail - dark, disordered matter against the clean white hall
    const w = p.w ?? 3.6, d = p.d ?? 5, h = p.h ?? 1.2;
    b.box(w, h, d, 0, h / 2, 0, 0x5a5f66);
    b.box(w + 0.2, 0.18, d + 0.2, 0, h + 0.05, 0, WHITE);
    for (const s of [-1, 1]) b.box(w + 0.24, 0.08, 0.08, 0, h + 0.18, s * (d / 2 + 0.1), GOLD);
    b.glowBox(w * 0.5, 0.12, 0.05, 0, h * 0.6, d / 2 + 0.03, HOT);
    const cols = [0x6a5040, 0x5c5e5a, 0x4a5c58, 0x7a6a50, 0x5a4a38];
    const n = Math.round(w * d * 1.1);
    for (let i = 0; i < n; i++) {
      const x = (b.rnd() - 0.5) * w * 0.85, z = (b.rnd() - 0.5) * d * 0.85;
      const y = h + 0.15 + (1 - Math.hypot(x / w, z / d) * 1.6) * 0.9 * b.rnd();
      const c = cols[i % cols.length], k = b.rnd();
      if (k < 0.35) { // torso with a dead eye slit on its head
        b.rbox(0.7, 0.5, 0.45, x, y, z, b.rnd() - 0.5, b.rnd() * 3, b.rnd() - 0.5, c);
        b.rbox(0.36, 0.32, 0.32, x + 0.4, y + 0.2, z, b.rnd(), b.rnd() * 3, 0, shade(c, 0.85));
      } else if (k < 0.75) b.rbox(0.9, 0.18, 0.18, x, y, z, b.rnd(), b.rnd() * 3, b.rnd(), shade(c, 0.9)); // limb
      else b.rbox(0.55, 0.06, 0.45, x, y, z, b.rnd() - 0.5, b.rnd() * 3, b.rnd() - 0.5, c); // torn plate
    }
  },

  castingRig(b, p) {
    // metal recovery -> new armour: a white tower beside the plate belt (local -Z) with a gold-trimmed
    // cantilever over the belt (local X) holding a tilted ladle that pours molten metal into a mould
    // tray on the belt; a blue quench hood further down the line (collides: the tower only)
    const len = p.w ?? 7, h = p.h ?? 6;
    b.box(1.6, h, 1.6, 0, h / 2, -2.2, WHITE);
    b.box(1.9, 0.5, 1.9, 0, 0.25, -2.2, SILVER);
    for (const y of [h * 0.35, h - 0.3]) b.box(1.7, 0.18, 1.7, 0, y, -2.2, GOLD);
    b.box(0.08, h * 0.6, 0.05, 0, h * 0.5, -1.38, 0xfff4e0, 0, true);
    b.box(1.0, 0.7, 3.2, 0, h - 0.6, -0.8, WHITE);
    b.box(1.05, 0.1, 3.25, 0, h - 0.2, -0.8, GOLD);
    // ladle on a yoke, tilted toward the belt, glowing metal inside + the pour stream
    b.box(0.15, 1.6, 0.15, -0.6, h - 1.7, 0.2, SILVER);
    b.box(0.15, 1.6, 0.15, 0.6, h - 1.7, 0.2, SILVER);
    b.shape(new THREE.CylinderGeometry(0.75, 0.55, 1.1, 14), 0, h - 2.6, 0.2, 0.5, 0, 0, 0x6a6e74);
    b.shape(new THREE.CylinderGeometry(0.66, 0.66, 0.06, 14), 0, h - 2.05, 0.45, 0.5, 0, 0, HOT, true);
    b.glowBox(0.18, h - 3.5, 0.18, 0, (h - 3.5) / 2 + 0.95, 0.55, 0xffa040);
    // mould tray on the belt + glowing cast
    b.box(1.4, 0.2, 1.1, 0, 1.06, 0.1, 0x3a3e44);
    b.glowBox(1.1, 0.04, 0.8, 0, 1.17, 0.1, 0xff7a30);
    // quench hood over the belt further along +X: white housing, cold blue light underneath
    const qx = len / 2 - 1.2;
    for (const s of [-1, 1]) b.box(0.3, 2.6, 0.3, qx + s * 0.9, 1.3, -1.0, SILVER);
    b.box(2.4, 0.8, 2.2, qx, 2.9, 0, WHITE);
    b.box(2.45, 0.1, 2.25, qx, 3.35, 0, GOLD);
    b.glowBox(2.0, 0.05, 1.6, qx, 2.48, 0, 0x9fe8ff);
  },

  armorRack(b, p) {
    // the product: finished white armour sets on display frames along local X (chest shell, pauldrons,
    // helmet with gold crest and blue visor) on a white dais with a gold edge (collides whole)
    const w = p.w ?? 3.2, d = p.d ?? 1.2, n = Math.max(1, Math.round(w / 1.6));
    b.box(w, 0.35, d, 0, 0.17, 0, WHITE);
    b.box(w + 0.1, 0.06, d + 0.1, 0, 0.37, 0, GOLD);
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + (w * (i + 0.5)) / n;
      b.box(0.12, 1.6, 0.12, x, 1.15, -0.1, SILVER);
      b.box(0.7, 0.08, 0.3, x, 0.42, -0.1, SILVER);
      // chest shell (two angled halves) + collar
      for (const s of [-1, 1]) b.rbox(0.42, 0.72, 0.16, x + s * 0.19, 1.55, 0.05, 0.12, s * -0.35, 0, s > 0 ? 0xf4f6fa : 0xe6eaf0);
      b.box(0.62, 0.1, 0.36, x, 1.95, -0.02, GOLD);
      b.rbox(0.5, 0.35, 0.14, x, 1.05, 0.04, -0.1, 0, 0, 0xe6eaf0);
      // pauldrons
      for (const s of [-1, 1]) {
        b.rbox(0.38, 0.16, 0.42, x + s * 0.48, 1.92, -0.05, 0, 0, s * -0.35, WHITE);
        b.rbox(0.4, 0.04, 0.44, x + s * 0.48, 1.98, -0.05, 0, 0, s * -0.35, GOLD);
      }
      // helmet + crest + visor
      b.box(0.34, 0.36, 0.38, x, 2.28, -0.05, WHITE);
      b.box(0.06, 0.2, 0.4, x, 2.52, -0.05, GOLD);
      b.box(0.26, 0.05, 0.02, x, 2.3, 0.15, 0x60d8ff, 0, true);
    }
  },

  ingotStack(b, p) {
    // recovered metal: cast silver billets stacked crosswise on a pallet, the top layer still glowing
    const w = p.w ?? 2, d = p.d ?? 1.4, layers = Math.max(2, Math.round((p.h ?? 1) / 0.22));
    b.box(w, 0.15, d, 0, 0.08, 0, 0x5a5f66);
    for (let l = 0; l < layers; l++) {
      const along = l % 2 === 0, n = 4, y = 0.25 + l * 0.2, hot = l === layers - 1;
      for (let i = 0; i < n; i++) {
        const o = -0.5 + (i + 0.5) / n;
        if (along) b.box(w * 0.94, 0.17, d / n * 0.8, 0, y, o * d, hot ? 0xff9a50 : SILVER, 0, hot);
        else b.box(w / n * 0.8, 0.17, d * 0.94, o * w, y, 0, hot ? 0xff9a50 : shade(SILVER, 1.06), 0, hot);
      }
    }
  },

};


/** Refining belt (same look as props.ts beltRemains: gold rails, silver legs, dark top). */
function refineBelt(b: Parameters<PropBuildFn>[0], p: PropDef) {
  const len = p.w ?? 8, wd = p.d ?? 1.4, h = p.h ?? 0.9, top = 0x2a2c30, rail = GOLD, leg = SILVER;
  b.box(len, 0.12, wd, 0, h, 0, top);
  for (let x = -len / 2 + 0.25; x < len / 2; x += 0.5) b.box(0.05, 0.02, wd * 0.96, x, h + 0.07, 0, shade(top, 1.6));
  for (const sz of [-1, 1]) b.box(len, 0.3, 0.12, 0, h - 0.05, sz * (wd / 2 + 0.03), rail);
  for (let x = -len / 2 + 0.6; x < len / 2; x += 2) b.box(0.15, h - 0.1, wd * 0.9, x, (h - 0.1) / 2, 0, leg);
  for (const sx of [-1, 1]) b.hcyl(0.18, wd, sx * (len / 2 - 0.1), h - 0.05, 0, shade(leg, 0.8), Math.PI / 2);
}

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
  castingRig(p) { return [{ x: 0, z: -2.2, w: 1.6, d: 1.6, h: p.h ?? 6 }]; },
  apse(p) {
    const w = p.w ?? 36, h = p.h ?? 26, d = p.d ?? 1.2;
    return [{ x: 0, z: 0, w, d: d + 0.6, h }, ...[-1, 1].map((sx) => ({ x: sx * (w / 2 - 7), z: d / 2 + 1.2, w: 2.2, d: 2.2, h }))];
  },
};

/** Local prop point -> world (same yaw convention as the props: x' = x cos + z sin, z' = -x sin + z cos). */
function world(p: PropDef, lx: number, lz: number) {
  const r = p.rot ?? 0, c = Math.cos(r), s = Math.sin(r);
  return { x: p.x + lx * c + lz * s, z: p.z - lx * s + lz * c };
}

/** Phase 9: cargo belt along local X (same convention as props.ts conveyors). */
function beltAnim(p: PropDef, cargo: BeltCargo): PropAnim[] {
  const len = p.w ?? 8, a = world(p, -len / 2 + 0.4, 0), b = world(p, len / 2 - 0.4, 0);
  return [{ type: 'belt', ax: a.x, az: a.z, bx: b.x, bz: b.z, y: (p.h ?? 0.9) + 0.06, cargo, speed: 0.8 }];
}

/** Regime indicator colours: red / amber while the refinery runs, cyan once the supply is open. */
const LAMP_RED = 0xff3020, LAMP_AMBER = 0xffa020, LAMP_OPEN = 0x6cf6ff;

/** Phase 8: animated pieces requested by sanctum kinds (played by env/runtime.ts). Phase 9: + slum kinds. */
export const SANCTUM_ANIMS: Record<string, (p: PropDef) => PropAnim[]> = {
  ...SLUM_ANIMS,
  ...CITY_ANIMS,
  beltFrames: (p) => beltAnim(p, 'frame'),
  beltHulls: (p) => beltAnim(p, 'hull'),
  beltLimbs: (p) => beltAnim(p, 'limbs'),
  supplyLine(p) {
    const len = p.w ?? 20, a = world(p, -len / 2, 0), b = world(p, len / 2, 0);
    return [{ type: 'supply', ax: a.x, az: a.z, bx: b.x, bz: b.z, y: 0.06 }];
  },
  hatch(p) {
    // blinking red warning lamps on both faces (the bodies keep coming) -> steady cyan when stopped
    const w = p.w ?? 2.6, h = p.h ?? 2.0, d = p.d ?? 1.6, out: PropAnim[] = [];
    for (const s of [-1, 1]) for (const sx of [-1, 1]) {
      const q = world(p, sx * (w / 2 + 0.12), s * (d / 2 + 0.16));
      out.push({ type: 'beacon', x: q.x, y: h + 0.8, z: q.z, color: LAMP_RED, open: LAMP_OPEN, blink: true, w: 0.2, h: 0.2, d: 0.2 });
    }
    return out;
  },
  controlStation(p) {
    const w = p.w ?? 5, d = p.d ?? 1.6, r = p.rot ?? 0, fz = -d / 2 - 0.45 + 0.2;
    const c = world(p, 0, fz), out: PropAnim[] = [
      // the big centre screen: red "extraction" -> cyan "open supply"
      { type: 'beacon', x: c.x, y: 2.25, z: c.z, color: 0xc02818, open: 0x40d8ff, w: w * 0.5, h: 1.9, d: 0.05, yaw: r },
    ];
    for (const sx of [-1, 1]) {
      const q = world(p, sx * w * 0.67, fz + 0.1);
      out.push({ type: 'beacon', x: q.x, y: 5.1, z: q.z, color: LAMP_RED, open: LAMP_OPEN, blink: true, w: 0.35, h: 0.35, d: 0.35 });
    }
    for (let k = 0; k < 5; k++) {
      const q = world(p, (k - 2) * 0.55, d / 2 - 0.25);
      out.push({ type: 'beacon', x: q.x, y: (p.h ?? 1.1) + 0.02, z: q.z, color: k === 2 ? LAMP_RED : LAMP_AMBER, open: LAMP_OPEN, w: 0.3, h: 0.05, d: 0.16, yaw: r });
    }
    return out;
  },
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
    // amber warning lamp on the gantry top (blinks while the arms cut)
    const top = world(p, 0, 0);
    out.push({ type: 'beacon', x: top.x, y: (p.h ?? 6) + 0.6, z: top.z, color: LAMP_AMBER, open: LAMP_OPEN, blink: true, w: 0.35, h: 0.35, d: 0.35 });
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
  furnace(p) {
    // status lamps along the hearth step in front of the mouth
    const r = (p.w ?? 15) / 2, out: PropAnim[] = [];
    for (let k = 0; k < 7; k++) {
      const a = Math.PI / 2 + ((k - 3) / 7) * Math.PI * 0.75;
      const q = world(p, Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2);
      out.push({ type: 'beacon', x: q.x, y: 0.62, z: q.z, color: k === 3 ? LAMP_RED : LAMP_AMBER, open: LAMP_OPEN, w: 0.5, h: 0.12, d: 0.5 });
    }
    return out;
  },
};
