import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tagArmor, tagFrame, type ArmorTag, type RobotLook, type Tier } from '../contract';

/**
 * Robot body kit: per-robot palettes + merged, cached primitive geometry (Phase 6, Phase 6.1 art pass).
 *
 * Performance model (50+ robots on the campaign map):
 * - A "segment" (frame of one rigid node, one detachable armour plate, or one moving sub-part of a
 *   tool / back part / core) is described by a recipe that adds primitives to a Bucket. All
 *   primitives of one material are merged into ONE mesh, so a segment is 1-4 draw calls. The merged
 *   geometry is cached by a deterministic key (kind / tier / spec) and shared by every robot.
 * - Cached geometries get a no-op `dispose()`: rig.dispose / part swaps call disposeObject(), which
 *   then frees the per-robot MATERIALS but keeps the shared geometry alive.
 * - Materials are created per palette = per robot body / per part instance (never shared across
 *   robots: the rig flashes / tints emissives per robot and per slot). Surface wear comes from a few
 *   module-wide procedural canvas textures (shared; material.dispose() does not free textures).
 * - Merged geometry gets box-projected UVs in metres (per triangle), so the wear textures have the
 *   same density on a bolt and on a chest plate.
 *
 * Tiers (Phase 6.1): lower = slum scrap (mismatched salvage colours, rust, grime, scratches),
 * mid = industrial work machines (maintained paint, hazard stripes, oil stains),
 * upper = clean military (white / silver / grey shells, graphite inlays, role colour as accent).
 */

// ------------------------------------------------------------------ palette
export type MatKey =
  | 'armor' | 'armor2' | 'rust' | 'frame' | 'inner' | 'rod' | 'trim' | 'paint'
  | 'eye' | 'glow' | 'lamp'
  /** Phase 6.1 art pass: black rubber (hoses, tyres, grips). */
  | 'rubber'
  /** Yellow / black hazard stripes (texture). Industrial marking, not repainted by donors. */
  | 'hazard'
  /** Part body colour (def.visual.color, tier finish) and part accent paint (def.visual.accent). */
  | 'part' | 'part2' | 'accent'
  /** Strong emissive in the part accent colour (laser coils, energy cells). */
  | 'energy'
  /** Heated barrel (the rig drives its emissive; one per part instance). */
  | 'heat'
  /** Phase 7 outfits: woven cloth / leather (hood, scarf, apron, cloak) and polished gold trim. */
  | 'cloth' | 'cloth2' | 'gold';

export interface PaletteOpts {
  /** Part body colour (tools / back parts / cores / vehicles). Default: look.bodyColor. */
  part?: number;
  /** Part accent colour. Default: role paint. */
  accent?: number;
}

const WHITE = new THREE.Color(0xffffff);
const RUST = new THREE.Color(0x8c4a26);
const UPPER_WHITE = new THREE.Color(0xeef1f4);
const UPPER_SILVER = new THREE.Color(0xa7afb9);
const GRAPHITE = new THREE.Color(0x2c3036);
/** Lower tier: the secondary plates are salvaged from other robots -> a different colour. */
const SALVAGE = [0x6c6a4c, 0x5b6670, 0x7a4a3a, 0x8f8045, 0x646058, 0x4f5a4a, 0x7a6a58];

/** Short tier code for geometry cache keys. */
export function tierCode(t: Tier | undefined): 'l' | 'm' | 'u' {
  return t === 'upper' ? 'u' : t === 'mid' ? 'm' : 'l';
}

/** Lazily created material set for ONE robot body or ONE part instance. */
export class Palette {
  readonly up: boolean;
  /** Phase 6.1: industrial tier (between salvaged lower and clean upper). */
  readonly mid: boolean;
  readonly low: boolean;
  readonly tier: Tier;
  /** 'l' | 'm' | 'u' (geometry cache keys). */
  readonly tk: 'l' | 'm' | 'u';
  private mats = new Map<MatKey, THREE.MeshStandardMaterial>();
  constructor(readonly look: RobotLook, readonly opts: PaletteOpts = {}) {
    this.tier = look.tier === 'upper' || look.tier === 'mid' ? look.tier : 'lower';
    this.up = this.tier === 'upper';
    this.mid = this.tier === 'mid';
    this.low = this.tier === 'lower';
    this.tk = tierCode(this.tier);
  }

  private vcMats = new Map<MatKey, THREE.MeshStandardMaterial>();

  /**
   * Phase 10A hybrid (GLB) meshes: the same palette material with vertexColors on (the GLB's COLOR_0
   * carries baked ambient occlusion / cavity, multiplied with the colour). One per key per palette, so
   * every robot / part instance still owns its materials (donor repaint never leaks to other robots).
   */
  getVC(k: MatKey): THREE.MeshStandardMaterial {
    let m = this.vcMats.get(k);
    if (!m) {
      m = this.get(k).clone();
      m.vertexColors = true;
      this.vcMats.set(k, m);
    }
    return m;
  }

  get(k: MatKey): THREE.MeshStandardMaterial {
    let m = this.mats.get(k);
    if (!m) {
      m = this.make(k);
      this.mats.set(k, m);
    }
    return m;
  }

  /** Main armour colour after the tier finish (upper = white shell tinted by the body colour). */
  static armorColor(look: RobotLook) {
    const c = new THREE.Color(look.bodyColor);
    return look.tier === 'upper' ? c.lerp(UPPER_WHITE, 0.72) : c;
  }

  /** Secondary armour colour (top faces / layered plates). Lower: a mismatched salvaged colour. */
  static armor2Color(look: RobotLook) {
    const c = new THREE.Color(look.bodyColor);
    if (look.tier === 'upper') return c.lerp(UPPER_SILVER, 0.8);
    if (look.tier === 'mid') return c.lerp(WHITE, 0.3);
    return c.lerp(new THREE.Color(SALVAGE[hash(look.bodyColor.toString(16)) % SALVAGE.length]), 0.55).lerp(WHITE, 0.14);
  }

  /** Role paint; without one: lower = pale armour tone, mid = hazard yellow, upper = body colour accent. */
  static paintColor(look: RobotLook): THREE.ColorRepresentation {
    if (look.paint !== undefined) return look.paint;
    if (look.tier === 'mid') return 0xe0a020;
    if (look.tier === 'upper') {
      const c = new THREE.Color(look.bodyColor);
      const hsl = { h: 0, s: 0, l: 0 };
      c.getHSL(hsl);
      // grey bodies (warden) take a dimmed eye colour as their accent
      if (hsl.s < 0.18) return new THREE.Color(look.eyeColor).lerp(GRAPHITE, 0.35);
      return c.setHSL(hsl.h, Math.min(1, hsl.s * 1.3), THREE.MathUtils.clamp(hsl.l, 0.32, 0.5));
    }
    if (look.head === 'heavy') return 0xd08a24;
    return Palette.armor2Color(look).lerp(WHITE, 0.25);
  }

  private make(k: MatKey): THREE.MeshStandardMaterial {
    const { look, tier } = this;
    const up = tier === 'upper', mid = tier === 'mid';
    const wear = wearTex(tier);
    const std = (color: THREE.ColorRepresentation, roughness: number, metalness: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    const partCol = new THREE.Color(this.opts.part ?? look.bodyColor);
    const accent = this.opts.accent ?? Palette.paintColor(look);
    // No env map in the game: keep metalness low or the faces turn black.
    switch (k) {
      case 'armor': return std(Palette.armorColor(look), up ? 0.46 : mid ? 0.58 : 0.82, up ? 0.22 : mid ? 0.28 : 0.2, { map: wear });
      case 'armor2': return std(Palette.armor2Color(look), up ? 0.3 : mid ? 0.6 : 0.8, up ? 0.45 : 0.22, { map: wear });
      case 'rust': return up
        ? std(new THREE.Color(look.bodyColor).lerp(GRAPHITE, 0.82), 0.4, 0.4, { map: wear })
        : mid
          ? std(new THREE.Color(look.bodyColor).multiplyScalar(0.55), 0.72, 0.3, { map: wear })
          : std(new THREE.Color(look.bodyColor).lerp(RUST, 0.68), 0.95, 0.12, { map: wearTex('rust') });
      case 'frame': return std(up ? 0x4e545c : mid ? 0x55585d : 0x5c5852, up ? 0.42 : 0.62, 0.5, { map: up ? null : wear });
      case 'inner': return std(up ? 0x1c1f24 : mid ? 0x26282b : 0x2b2825, 0.7, 0.35);
      case 'rod': return std(0xd0d4d8, 0.26, 0.65);
      case 'trim': return up ? std(0x8d949d, 0.3, 0.65) : mid ? std(0x3c3f44, 0.5, 0.5, { map: wear }) : std(0x9a9a96, 0.55, 0.5, { map: wear });
      case 'paint': return std(Palette.paintColor(look), up ? 0.32 : mid ? 0.55 : 0.85, 0.2, { map: up ? null : wear });
      case 'eye': return std(0x151515, 0.4, 0.1, { emissive: look.eyeColor, emissiveIntensity: up ? 2.2 : mid ? 1.6 : 1.3 });
      case 'glow': return std(0x202020, 0.4, 0.1, { emissive: look.eyeColor, emissiveIntensity: up ? 1.2 : mid ? 0.7 : 0.45 });
      case 'lamp': return std(0x303030, 0.4, 0.1, { emissive: 0xfff0c0, emissiveIntensity: up ? 0.9 : 1.15 });
      case 'rubber': return std(0x1e1d1c, 0.92, 0.05);
      case 'hazard': return std(up ? 0xffffff : mid ? 0xf4f0e8 : 0xb8b0a0, mid ? 0.6 : 0.85, 0.15, { map: wearTex(up || mid ? 'hazard' : 'hazardL') });
      case 'part': return std(up ? partCol.clone().lerp(UPPER_SILVER, 0.45) : partCol, up ? 0.36 : mid ? 0.58 : 0.78, up ? 0.45 : 0.35, { map: wear });
      case 'part2': return std(up ? partCol.clone().lerp(UPPER_WHITE, 0.55) : partCol.clone().multiplyScalar(0.72), up ? 0.34 : 0.75, 0.35, { map: wear });
      case 'accent': return std(accent, up ? 0.38 : mid ? 0.55 : 0.8, 0.25, { emissive: accent, emissiveIntensity: up ? 0.22 : 0.1, map: up ? null : wear });
      case 'energy': return std(0x301018, 0.4, 0.1, { emissive: accent, emissiveIntensity: up ? 1.6 : 1.1 });
      case 'heat': return std(0x34363a, 0.5, 0.7, { emissive: 0x000000 });
      case 'cloth': return std(Palette.clothColor(look), 1, 0, { map: wearTex('cloth') });
      case 'cloth2': return std(Palette.clothColor(look).multiplyScalar(0.62).lerp(new THREE.Color(0x6a5a44), 0.35), 1, 0, { map: wearTex('cloth') });
      case 'gold': return std(up ? 0xd9b25a : 0xb8913e, up ? 0.28 : 0.5, 0.75, { emissive: 0x3a2a08, emissiveIntensity: 0.6 });
    }
  }

  /** Phase 7 outfit cloth: resident = drab dyed rags, mechanic = leather, citizen = deep body-tinted robe. */
  static clothColor(look: RobotLook): THREE.Color {
    switch (look.outfit) {
      case 'citizen': {
        const c = new THREE.Color(look.paint ?? look.bodyColor);
        const hsl = { h: 0, s: 0, l: 0 };
        c.getHSL(hsl);
        // deep wine / teal robe from the accent hue (gold accent -> deep wine)
        return new THREE.Color().setHSL(hsl.s < 0.15 || (hsl.h > 0.08 && hsl.h < 0.2) ? 0.97 : hsl.h, 0.42, 0.24);
      }
      case 'mechanic': return new THREE.Color(0x5e432c);
      case 'thug': return new THREE.Color(0x2c2624);
      case 'vigilante': return new THREE.Color(0x3c4438);
      case 'laborer': return new THREE.Color(0xe06a1c);
      default: return new THREE.Color(CLOTH[hash(look.bodyColor.toString(16) + 'c') % CLOTH.length]);
    }
  }
}

/** Phase 7: slum rag colours (faded dyes). */
const CLOTH = [0x6b5a43, 0x4f5a4c, 0x5e4a50, 0x7a6248, 0x48545e, 0x6a6a5a];

// ------------------------------------------------------------------ shared wear textures
type TexKind = Tier | 'rust' | 'hazard' | 'hazardL' | 'cloth';
const TEX = new Map<TexKind, THREE.Texture | null>();

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Tileable 256 px wear map (multiplied with the material colour): grime blotches, rust streaks,
 * scratches, panel seams, pixel noise. Strength by tier. null outside the browser.
 */
export function wearTex(kind: TexKind): THREE.Texture | null {
  if (TEX.has(kind)) return TEX.get(kind)!;
  if (typeof document === 'undefined') { TEX.set(kind, null); return null; }
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const r = rng(kind.length * 7919 + kind.charCodeAt(0));
  const P = {
    lower: { base: '#dcd7cf', blot: 70, blotA: 0.32, streak: 26, scratch: 90, seam: 0, noise: 22 },
    mid: { base: '#ebe9e5', blot: 34, blotA: 0.2, streak: 6, scratch: 45, seam: 0.22, noise: 12 },
    upper: { base: '#f7f8f9', blot: 6, blotA: 0.06, streak: 0, scratch: 6, seam: 0.16, noise: 5 },
    rust: { base: '#d8c4b0', blot: 110, blotA: 0.42, streak: 30, scratch: 20, seam: 0, noise: 30 },
    hazard: { base: '#000', blot: 14, blotA: 0.15, streak: 0, scratch: 30, seam: 0, noise: 10 },
    hazardL: { base: '#000', blot: 60, blotA: 0.35, streak: 12, scratch: 70, seam: 0, noise: 24 },
    cloth: { base: '#e4ddd2', blot: 40, blotA: 0.3, streak: 10, scratch: 0, seam: 0, noise: 26 },
  }[kind];
  c.fillStyle = P.base;
  c.fillRect(0, 0, S, S);
  if (kind === 'hazard' || kind === 'hazardL') {
    // 45° yellow / black stripes, period 64 px (tileable)
    c.fillStyle = '#f0b020';
    c.fillRect(0, 0, S, S);
    c.fillStyle = '#1c1c1c';
    for (let i = -S; i < S * 2; i += 64) {
      c.beginPath();
      c.moveTo(i, 0); c.lineTo(i + 32, 0); c.lineTo(i + 32 - S, S); c.lineTo(i - S, S);
      c.closePath();
      c.fill();
    }
  }
  // wrap-around drawing helper (keeps the tile seamless)
  const wrap = (x: number, y: number, rad: number, f: (x: number, y: number) => void) => {
    for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
      if (x + ox + rad < 0 || x + ox - rad > S || y + oy + rad < 0 || y + oy - rad > S) continue;
      f(x + ox, y + oy);
    }
  };
  const dirt = kind === 'rust' ? [70, 34, 14] : [46, 38, 30];
  for (let i = 0; i < P.blot; i++) {
    const x = r() * S, y = r() * S, rad = 6 + r() * (kind === 'rust' ? 30 : 38), a = P.blotA * (0.3 + r() * 0.7);
    wrap(x, y, rad, (px, py) => {
      const gr = c.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, `rgba(${dirt[0]},${dirt[1]},${dirt[2]},${a})`);
      gr.addColorStop(1, `rgba(${dirt[0]},${dirt[1]},${dirt[2]},0)`);
      c.fillStyle = gr;
      c.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
  // rust / oil streaks running down (canvas y down = texture v down on side faces)
  for (let i = 0; i < P.streak; i++) {
    const x = r() * S, y = r() * S, len = 20 + r() * 70, w = 1.5 + r() * 4;
    wrap(x, y + len / 2, len, (px, py) => {
      const gr = c.createLinearGradient(px, py - len / 2, px, py + len / 2);
      const col = kind === 'mid' ? '30,28,26' : '110,56,24';
      gr.addColorStop(0, `rgba(${col},${0.35 + r() * 0.2})`);
      gr.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = gr;
      c.fillRect(px - w / 2, py - len / 2, w, len);
    });
  }
  // scratches: short bright (bare metal) and dark lines
  for (let i = 0; i < P.scratch; i++) {
    const x = r() * S, y = r() * S, len = 4 + r() * 18, a = r() * Math.PI;
    const light = r() < 0.65;
    c.strokeStyle = light ? `rgba(255,255,255,${0.35 + r() * 0.35})` : `rgba(20,18,16,${0.25 + r() * 0.3})`;
    c.lineWidth = light ? 1 : 1.2;
    wrap(x, y, len, (px, py) => {
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      c.stroke();
    });
  }
  // panel seams (one tile = 0.55 m: seams every ~0.27 m) + rivet dots
  if (P.seam > 0) {
    c.fillStyle = `rgba(0,0,0,${P.seam})`;
    c.fillRect(0, 0, S, 2);
    c.fillRect(0, 0, 2, S);
    c.fillStyle = `rgba(0,0,0,${P.seam * 0.6})`;
    c.fillRect(0, S / 2, S, 1);
    for (const [x, y] of [[8, 8], [S - 8, 8], [8, S / 2 + 7], [S - 8, S / 2 + 7]]) c.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  // pixel noise
  const img = c.getImageData(0, 0, S, S);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * P.noise;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  c.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  TEX.set(kind, tex);
  return tex;
}

// ------------------------------------------------------------------ primitives (fresh geometry, mutated by the bucket)
export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
/** Chamfered box (45° bevel on every edge). */
export function bbox(w: number, h: number, d: number, r = 0.025) {
  const rr = Math.max(0.002, Math.min(r, w / 2 - 0.002, h / 2 - 0.002, d / 2 - 0.002));
  return new RoundedBoxGeometry(w, h, d, 1, rr);
}
export const cyl = (rt: number, rb: number, h: number, seg = 10) => new THREE.CylinderGeometry(rt, rb, h, seg);
export const cylX = (r: number, w: number, seg = 12) => new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2);
export const cylZ = (r: number, d: number, seg = 12) => new THREE.CylinderGeometry(r, r, d, seg).rotateX(Math.PI / 2);
export const sph = (r: number, ws = 10, hs = 8) => new THREE.SphereGeometry(r, ws, hs);
export const torus = (r: number, t: number, rs = 6, ts = 14, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc);

/** Side profile [z, y] extruded `width` along X (centred). */
export function prism(profile: [number, number][], width: number, bevel = 0.01) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, width / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, width - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(width - 2 * b) / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** Front profile [x, y] extruded `depth` along Z (centred). */
export function slab(profile: [number, number][], depth: number, bevel = 0.01) {
  const s = new THREE.Shape();
  s.moveTo(profile[0][0], profile[0][1]);
  for (const p of profile.slice(1)) s.lineTo(p[0], p[1]);
  s.closePath();
  const b = Math.min(bevel, depth / 4);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, depth - 2 * b), bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 1 });
  geo.translate(0, 0, -(depth - 2 * b) / 2);
  return geo;
}

export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ Phase 9 faceted / mechanical primitives
/** Flat-shaded copy (non-indexed, one normal per triangle): low-poly shells read as cut plates, not balls. */
export function flat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('normal');
  n.computeVertexNormals();
  return n;
}

/** Unit faceted ellipsoid (radius 1, scale per use): flat-shaded low-poly sphere. */
export const fsph = (ws = 8, hs = 6) => flat(new THREE.SphereGeometry(1, ws, hs));

/** Inward miter offset of a closed polygon (counter-clockwise or clockwise), clamped. */
function insetPoly(pts: [number, number][], d: number): [number, number][] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const ccw = area > 0 ? 1 : -1;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], c = pts[i], q = pts[(i + 1) % n];
    // inward normals of the two edges at c
    let e1x = c[0] - p[0], e1y = c[1] - p[1];
    let e2x = q[0] - c[0], e2y = q[1] - c[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    const n1x = -e1y * ccw, n1y = e1x * ccw, n2x = -e2y * ccw, n2y = e2x * ccw;
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    const cos = Math.max(0.35, mx * n1x + my * n1y);
    const k = Math.min(d / cos, Math.min(l1, l2) * 0.45);
    out.push([c[0] + mx * k, c[1] + my * k]);
  }
  return out;
}

/**
 * Phase 9 faceted armour plate: a front profile [x, y] extruded `depth` along Z with SHARP 45°
 * chamfer facets on the front edges (front face inset by `bevel`) and optionally on the back edges.
 * Flat shaded: every facet catches the light separately (cut steel, not a rounded toy block).
 * `bulge` pushes the front face forward in the middle (a shallow pyramid / keel), metres.
 */
export function facet(profile: [number, number][], depth: number, bevel = 0.02, opts: { back?: number; bulge?: number } = {}) {
  const bf = Math.max(0, Math.min(bevel, depth * 0.45));
  const bb = Math.max(0, Math.min(opts.back ?? 0, depth * 0.45));
  const z0 = -depth / 2, z1 = depth / 2;
  const outer = profile;
  const front = bf > 0 ? insetPoly(outer, bf) : outer;
  const back = bb > 0 ? insetPoly(outer, bb) : outer;
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { tri(a, b, c); tri(a, c, d); };
  const n = outer.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const a = outer[i], b = outer[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const ccw = area > 0;
  const zf = z1, zfo = z1 - bf, zbo = z0 + bb, zb = z0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [a, b] = ccw ? [i, j] : [j, i];
    // side wall (outer ring) zbo -> zfo
    quad([outer[a][0], outer[a][1], zbo], [outer[b][0], outer[b][1], zbo], [outer[b][0], outer[b][1], zfo], [outer[a][0], outer[a][1], zfo]);
    // front chamfer facet
    if (bf > 0) quad([outer[a][0], outer[a][1], zfo], [outer[b][0], outer[b][1], zfo], [front[b][0], front[b][1], zf], [front[a][0], front[a][1], zf]);
    // back chamfer facet
    if (bb > 0) quad([back[a][0], back[a][1], zb], [back[b][0], back[b][1], zb], [outer[b][0], outer[b][1], zbo], [outer[a][0], outer[a][1], zbo]);
  }
  // faces (front optionally bulged to a centre apex)
  const cap = (ring: [number, number][], z: number, dir: 1 | -1, bulge: number) => {
    if (bulge > 0 && dir > 0) {
      let cx = 0, cy = 0;
      for (const p of ring) { cx += p[0]; cy += p[1]; }
      cx /= ring.length; cy /= ring.length;
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length;
        const [a, b] = ccw ? [i, j] : [j, i];
        tri([ring[a][0], ring[a][1], z], [ring[b][0], ring[b][1], z], [cx, cy, z + bulge]);
      }
      return;
    }
    const idx = THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const [a, b, c] of idx) {
      const A = [ring[a][0], ring[a][1], z], B = [ring[b][0], ring[b][1], z], C = [ring[c][0], ring[c][1], z];
      // triangulateShape returns CCW triangles in the shape's own winding; orient to face `dir`
      const cr = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
      if ((cr > 0) === (dir > 0)) tri(A, B, C); else tri(A, C, B);
    }
  };
  cap(front, zf, 1, opts.bulge ?? 0);
  cap(back, zb, -1, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Side profile [z, y] faceted plate extruded `width` along X, chamfered on BOTH sides (keels, fins, wedges). */
export function facetX(profile: [number, number][], width: number, bevel = 0.015, bulge = 0) {
  return facet(profile, width, bevel, { back: bevel, bulge }).rotateY(-Math.PI / 2);
}

/** Top profile [x, z] faceted plate extruded `height` along Y (z = forward), chamfered on the top edges. */
export function facetY(profile: [number, number][], height: number, bevel = 0.015, bulge = 0) {
  return facet(profile.map(([x, z]) => [x, -z] as [number, number]), height, bevel, { bulge }).rotateX(-Math.PI / 2);
}

/** Spur gear (teeth on the rim) facing +Z, radius r (tip), width w. Axis X: `.rotateY(Math.PI / 2)`. */
export function gear(r: number, w: number, teeth = 10, hole = 0) {
  const s = new THREE.Shape();
  const ri = r * 0.8, n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = (i % 4 === 1 || i % 4 === 2) ? r : ri;
    if (i === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  if (hole > 0) {
    const h = new THREE.Path();
    h.absarc(0, 0, hole, 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 6 });
  geo.translate(0, 0, -w / 2);
  return geo;
}
export const gearX = (r: number, w: number, teeth = 10, hole = 0) => gear(r, w, teeth, hole).rotateY(Math.PI / 2);

// ------------------------------------------------------------------ bucket (one segment)
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Collects primitives of one rigid segment, grouped by material (+ shadow flag). */
export class Bucket {
  readonly parts = new Map<string, THREE.BufferGeometry[]>();
  /** Segment origin: coordinates passed to add() are in the parent's space; geometry is stored relative to this. */
  constructor(readonly origin = new THREE.Vector3()) {}

  add(mat: MatKey, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true, sx = 1, sy = 1, sz = 1) {
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _p.set(x - this.origin.x, y - this.origin.y, z - this.origin.z);
    _s.set(sx, sy, sz);
    _m.compose(_p, _q, _s);
    geo.applyMatrix4(_m);
    // One mesh per material per segment (draw calls matter more than tiny shadow casters).
    void shadow;
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(geo);
    return this;
  }

  /** Cylinder from a to b (absolute coords). */
  rod(mat: MatKey, a: THREE.Vector3, b: THREE.Vector3, r: number, seg = 6, shadow = true) {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const geo = new THREE.CylinderGeometry(r, r, len, seg);
    _q.setFromUnitVectors(UP, d.normalize());
    _m.makeRotationFromQuaternion(_q);
    geo.applyMatrix4(_m);
    const c = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    return this.add(mat, geo, c.x, c.y, c.z, 0, 0, 0, shadow);
  }

  /** Hydraulic piston a -> b: sleeve half + chrome rod half + end eyes. */
  piston(a: THREE.Vector3, b: THREE.Vector3, r = 0.035, sleeve: MatKey = 'frame') {
    const mid = new THREE.Vector3().lerpVectors(a, b, 0.55);
    this.rod(sleeve, a, mid, r, 8);
    this.rod('rod', new THREE.Vector3().lerpVectors(a, b, 0.48), b, r * 0.5, 6, false);
    for (const p of [a, b]) this.add(sleeve, sph(r * 0.95, 6, 4), p.x, p.y, p.z, 0, 0, 0, false);
    return this;
  }

  /** Curved hose through absolute points. */
  hose(mat: MatKey, pts: THREE.Vector3[], r: number, seg = 10) {
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 5);
    return this.add(mat, geo, 0, 0, 0, 0, 0, 0, false);
  }

  /** Bolt heads; axis = face normal. */
  bolts(mat: MatKey, pts: [number, number, number][], axis: 'x' | 'y' | 'z' = 'z', r = 0.02) {
    for (const [x, y, z] of pts) {
      const geo = new THREE.CylinderGeometry(r, r, 0.022, 6);
      if (axis === 'z') geo.rotateX(Math.PI / 2);
      else if (axis === 'x') geo.rotateZ(Math.PI / 2);
      this.add(mat, geo, x, y, z, 0, 0, 0, false);
    }
    return this;
  }

  /**
   * Phase 9 functional hydraulic ram a -> b: barrel with end gland + chrome rod, a clevis fork at the
   * barrel end (two cheek plates + pin) and a rod-end eye with pin, plus a supply hose looping off the
   * barrel base. Reads as a working actuator with real attachment points.
   */
  ram(a: THREE.Vector3, b: THREE.Vector3, r = 0.03, sleeve: MatKey = 'frame', hose: MatKey | null = 'rubber') {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const dir = d.clone().normalize();
    const m = new THREE.Vector3().lerpVectors(a, b, 0.56);
    this.rod(sleeve, new THREE.Vector3().addScaledVector(dir, r * 1.4).add(a), m, r, 8);
    this.rod(sleeve, new THREE.Vector3().addScaledVector(dir, -0.02).add(m), new THREE.Vector3().addScaledVector(dir, 0.015).add(m), r * 1.22, 8); // gland
    this.rod('rod', m, new THREE.Vector3().addScaledVector(dir, -r * 1.2).add(b), r * 0.48, 6, false);
    // pins perpendicular to the ram, in its bending plane (pins along X when the ram lies in YZ)
    const side = Math.abs(dir.x) < 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const ax = side.clone().sub(dir.clone().multiplyScalar(side.dot(dir))).normalize();
    for (const [p, eye] of [[a, false], [b, true]] as [THREE.Vector3, boolean][]) {
      this.rod('trim', p.clone().addScaledVector(ax, -r * 1.25), p.clone().addScaledVector(ax, r * 1.25), r * 0.42, 6, false); // pin
      if (eye) this.rod(sleeve, p.clone().addScaledVector(ax, -r * 0.55), p.clone().addScaledVector(ax, r * 0.55), r * 0.85, 8);
      else for (const s of [1, -1]) this.rod(sleeve, p.clone().addScaledVector(ax, s * r * 0.95).addScaledVector(dir, -r * 0.2), p.clone().addScaledVector(ax, s * r * 0.95).addScaledVector(dir, r * 1.5), r * 0.55, 4);
    }
    if (hose && len > 0.12) {
      const h0 = new THREE.Vector3().copy(a).addScaledVector(dir, r * 2.2);
      const off = new THREE.Vector3().crossVectors(dir, ax).normalize().multiplyScalar(r * 2.2);
      this.hose(hose, [h0.clone().add(off.clone().multiplyScalar(0.5)), h0.clone().add(off).addScaledVector(dir, len * 0.15), m.clone().add(off.clone().multiplyScalar(0.55))], r * 0.32, 6);
    }
    return this;
  }

  /** Phase 9 power conduit through absolute points: hose + ribbed collars (cable bundle / armoured pipe). */
  conduit(mat: MatKey, pts: THREE.Vector3[], r: number, collar: MatKey = 'trim', collars = 3, seg = 12) {
    const curve = new THREE.CatmullRomCurve3(pts);
    this.add(mat, new THREE.TubeGeometry(curve, seg, r, 6), 0, 0, 0, 0, 0, 0, false);
    for (let i = 1; i <= collars; i++) {
      const t = i / (collars + 1);
      const p = curve.getPoint(t), tg = curve.getTangent(t);
      const geo = new THREE.CylinderGeometry(r * 1.45, r * 1.45, r * 1.6, 8);
      _q.setFromUnitVectors(UP, tg);
      _m.makeRotationFromQuaternion(_q);
      geo.applyMatrix4(_m);
      this.add(collar, geo, p.x, p.y, p.z, 0, 0, 0, false);
    }
    return this;
  }

  /** Phase 9 geared joint along X: hub, toothed drive ring on the `side` face, bearing cap on the other. */
  gearJoint(r: number, w: number, x: number, y: number, z: number, side: 1 | -1 = 1, body: MatKey = 'frame', ring: MatKey = 'trim') {
    this.add(body, cylX(r, w, 12), x, y, z);
    this.add(ring, gearX(r * 1.2, 0.03, 12), x + side * (w / 2 + 0.012), y, z, 0, 0, 0, false);
    this.add('inner', cylX(r * 0.5, 0.03, 8), x + side * (w / 2 + 0.03), y, z, 0, 0, 0, false);
    this.add(ring, cylX(r * 0.75, 0.025, 10), x - side * (w / 2 + 0.01), y, z, 0, 0, 0, false);
    return this;
  }

  /** Hinge actuator along X: body cylinder + end caps. */
  hinge(r: number, w: number, x: number, y: number, z: number, body: MatKey = 'frame', cap: MatKey = 'trim') {
    this.add(body, cylX(r, w, 12), x, y, z);
    for (const s of [1, -1]) this.add(cap, cylX(r * 0.7, 0.025, 10), x + s * (w / 2 + 0.01), y, z, 0, 0, 0, false);
    return this;
  }
}

// ------------------------------------------------------------------ cache + instantiation
type GeoSet = [string, THREE.BufferGeometry][];
const CACHE = new Map<string, GeoSet>();
const noop = () => {};

function normalise(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
  if (!n.attributes.normal) n.computeVertexNormals();
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
  if (n !== g) g.dispose();
  n.clearGroups();
  return n;
}

/** Builds (or fetches) the merged geometry set of one segment. */
export function segmentGeo(key: string, origin: THREE.Vector3, recipe: (b: Bucket) => void): GeoSet {
  let set = CACHE.get(key);
  if (set) return set;
  const b = new Bucket(origin.clone());
  recipe(b);
  set = [];
  for (const [mk, list] of b.parts) {
    const merged = mergeGeometries(list.map(normalise), false);
    for (const g of list) g.dispose();
    if (!merged) continue;
    boxUV(merged);
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    merged.dispose = noop; // shared across robots: never freed by disposeObject
    set.push([mk, merged]);
  }
  CACHE.set(key, set);
  return set;
}

/**
 * Box-projected UVs in metres, chosen per triangle from its face normal (no stretching on curved
 * primitives, same wear-texture density everywhere). One texture tile = 1 / UV_SCALE m.
 */
const UV_SCALE = 1.8;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3();
function boxUV(g: THREE.BufferGeometry) {
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i + 2 < pos.count; i += 3) {
    _a.fromBufferAttribute(pos, i); _b.fromBufferAttribute(pos, i + 1); _c.fromBufferAttribute(pos, i + 2);
    _n.subVectors(_c, _b).cross(_b.clone().sub(_a));
    const ax = Math.abs(_n.x), ay = Math.abs(_n.y), az = Math.abs(_n.z);
    for (let j = 0; j < 3; j++) {
      const v = j === 0 ? _a : j === 1 ? _b : _c;
      let u: number, w: number;
      if (ax >= ay && ax >= az) { u = v.z; w = v.y; } else if (ay >= az) { u = v.x; w = v.z; } else { u = v.x; w = v.y; }
      uv[(i + j) * 2] = u * UV_SCALE;
      uv[(i + j) * 2 + 1] = w * UV_SCALE;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Number of cached segment geometries (debug). */
export const geoCacheSize = () => CACHE.size;

function instantiate(set: GeoSet, pal: Palette, parent: THREE.Object3D) {
  for (const [mk, geo] of set) {
    const mesh = new THREE.Mesh(geo, pal.get(mk as MatKey));
    // Phase 6.1 contract: armour recolouring (donor paint) swaps materials by this key.
    mesh.userData.mk = mk;
    // emissive accents / tiny trims do not need to cast shadows
    const small = mk === 'eye' || mk === 'glow' || mk === 'lamp' || mk === 'paint' || mk === 'energy' || mk === 'hazard' || mk === 'rod' || mk === 'gold';
    mesh.castShadow = !small;
    mesh.receiveShadow = !small;
    parent.add(mesh);
  }
}

/** Inner-frame segment: meshes added directly to `parent` (origin = parent origin). */
export function frameSeg(parent: THREE.Object3D, pal: Palette, key: string, recipe: (b: Bucket) => void) {
  const g = new THREE.Group();
  tagFrame(g);
  instantiate(segmentGeo(key, new THREE.Vector3(), recipe), pal, g);
  parent.add(g);
  return g;
}

/**
 * One detachable armour plate: a group positioned at `at` (its pivot = spin centre when it flies off,
 * scale centre when it is welded back). Recipe coordinates are in the PARENT's space.
 */
export function plate(parent: THREE.Object3D, pal: Palette, key: string, at: THREE.Vector3, tag: ArmorTag, recipe: (b: Bucket) => void) {
  const g = new THREE.Group();
  g.position.copy(at);
  instantiate(segmentGeo(key, at, recipe), pal, g);
  tagArmor(g, tag);
  parent.add(g);
  return g;
}

/**
 * Generic rigid sub-part (moving tool barrel, turret, ...): a group at `at`; recipe coordinates are in
 * the PARENT's space (like plate(), without an armour tag).
 */
export function part(parent: THREE.Object3D, pal: Palette, key: string, at: THREE.Vector3, recipe: (b: Bucket) => void) {
  const g = new THREE.Group();
  g.position.copy(at);
  instantiate(segmentGeo(key, at, recipe), pal, g);
  parent.add(g);
  return g;
}

// ------------------------------------------------------------------ Phase 7 live pistons
const ZERO3 = new THREE.Vector3();
const _lpB = new THREE.Vector3();
const _lpD = new THREE.Vector3();

/**
 * Telescoping hydraulic piston across a joint (Phase 7). The piston lives under `parent` (the rigid
 * segment it starts on); `a` = its anchor in parent space. `joint` = the moving node (a CHILD of
 * `parent`, e.g. elbow / knee) and `b` = the far anchor in joint space. The sleeve hangs from A toward
 * B and the chrome rod from B toward A; both keep their length, so the piston slides in and out as
 * the joint bends (no stretching). Two meshes (sleeve material + 'rod'), geometry cached.
 *
 * Re-aimed in an updateMatrixWorld override from the joint's LOCAL matrix (joint must be a direct
 * child of `parent`), so traversal order does not matter. Node names: piston / pistonSleeve / pistonRod.
 */
export function livePiston(parent: THREE.Object3D, pal: Palette, key: string, a: THREE.Vector3, joint: THREE.Object3D, b: THREE.Vector3,
  r: number, sleeveLen: number, rodLen: number, sleeve: MatKey = 'frame') {
  const g = new THREE.Group();
  g.name = 'piston';
  const sl = part(g, pal, `lp:${key}:s:${r}:${sleeveLen}:${sleeve}`, ZERO3, (bk) => {
    bk.add(sleeve, cyl(r, r, sleeveLen, 8), 0, sleeveLen / 2, 0);
    bk.add(sleeve, cyl(r * 1.25, r * 1.25, 0.035, 8), 0, sleeveLen - 0.02, 0); // gland ring
    bk.add(sleeve, sph(r * 1.1, 6, 4), 0, 0, 0);
  });
  sl.name = 'pistonSleeve';
  const rd = part(g, pal, `lp:${key}:r:${r}:${rodLen}`, ZERO3, (bk) => {
    bk.add('rod', cyl(r * 0.5, r * 0.5, rodLen, 6), 0, rodLen / 2, 0);
    bk.add('rod', sph(r * 0.85, 6, 4), 0, 0, 0);
  });
  rd.name = 'pistonRod';
  for (const o of [sl, rd]) o.traverse((m) => { (m as THREE.Mesh).castShadow = false; });
  sl.position.copy(a);
  const base = g.updateMatrixWorld.bind(g);
  g.updateMatrixWorld = (force?: boolean) => {
    const p = g.parent;
    if (p && joint.parent === p) {
      // far anchor in parent space
      joint.updateMatrix();
      _lpB.copy(b).applyMatrix4(joint.matrix);
      // g sits at the parent's origin with identity transform
      _lpD.subVectors(_lpB, a);
      const len = _lpD.length();
      if (len > 1e-5) {
        _lpD.multiplyScalar(1 / len);
        sl.quaternion.setFromUnitVectors(UP, _lpD);
        rd.position.copy(_lpB);
        rd.quaternion.setFromUnitVectors(UP, _lpD.negate());
      }
    }
    base(force);
  };
  parent.add(g);
  return g;
}

/** Deterministic hash (lower-tier variation must be stable for the geometry cache). */
export function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return Math.abs(h);
}
