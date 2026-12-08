import * as THREE from 'three';
import type { BodyBuild, RobotLook } from '../../contract';
import type { ToolSpec } from '../tools';
import type { LegsBuilder } from '../../legModels';
import { V, cylX, frameSeg, plate, sph, torus, type Bucket } from '../bodyKit';
import { SOV_MATS, SpecialPalette, addMat, gauss, lathe, ribbon, sculpt, smooth01 } from './sov_kit';
import { band, gaussK, patch, splits, tab } from './sov_shell';
import { SOV_ARM, buildSovArm } from './sov_arm';
import { buildSovLegs } from './sov_legs';
import { buildCoat, buildFloorCoat } from './sov_coat';
import { SOV_LAYOUT, sovereignAnimator } from './sov_anim';

/**
 * Final boss "Sovereign" (Phase 8 Agent B, Phase 9 Group B visual overhaul). Original design: a
 * refined high-end female android ruler. Glazed white ceramic armour panels with real thickness and
 * machined edges over a graphite inner body and a polished silver frame; restrained gold (collar,
 * circlet, pauldron rims); warm energy conduits (eye colour 0xffe0a0) that show through the panel
 * seams. The power core is fully inside the body: no exposed orb, its state reads as fine glow lines
 * (sternum seam, rib lines between the waist lames, spine channel, collar), driven by the animator.
 * Rig scale 1.42 (config/enemies.ts). Built in rig units: ~2.62 tall (≈ 3.7 m in the world).
 *
 * Files: sov_shell (thick panel geometry), sov_kit (palette / helpers / IK), sov_arm (arm + skinned
 * hand + forearm emitter), sov_legs (legs + gait), sov_coat (layered royal coat + floor coat), sov_anim
 * (idle + clips). This file: torso + head + wiring.
 *
 * Torso (origin = waist): graphite hourglass core + silver spine / clavicles / neck (frame, never
 * tagged). Armour plates (ids kept from Phase 8): chest.L / chest.R (chest: sculpted bust panels),
 * collar (chestOuter 1: V gorget with gold edge + raised back collar), flank.L / flank.R (chestOuter 0:
 * layered side panels), back (back: two shoulder-blade panels), shoulder.L / shoulder.R (shoulder:
 * three cascading lames with a gold rim), abdomen + waist (pelvis: shingled corset lames).
 * Head: silver skull with eye lenses + named 'eyes' group (rig.expr smile), sculpted faceplate (zone
 * head: falls last), cranium shell with ear discs (headOuter 1), swept "hair" blades + gold circlet
 * crown (headOuter 0). fx: coat (worn coat; rig.bodyState.coat 1 worn / 0 shed), orb, clasp.
 */

// ------------------------------------------------------------------ torso shape
/** Half-width profile [y, r] of the armoured torso surface (origin = waist). */
const TOR: [number, number][] = [
  [0.0, 0.108], [0.1, 0.096], [0.19, 0.1], [0.29, 0.122], [0.39, 0.15], [0.48, 0.17], [0.57, 0.182], [0.65, 0.19], [0.71, 0.194], [0.76, 0.182], [0.8, 0.14], [0.85, 0.08],
];
const ZS = 0.7;
/** Bust: forward sculpt of the chest panels (both sides). */
const bust = (phi: number, y: number) => 0.052 * gaussK(Math.abs(phi) - 0.5, 0.34) * gaussK(y - 0.56, 0.075) * smooth01(0.42, 0.5, y + 0.06);
/** Torso surface radius (+ a slightly flatter back). */
const torR = (phi: number, y: number, dr = 0) => {
  const back = Math.max(0, -Math.cos(phi));
  return tab(TOR, y) * (1 - 0.06 * back * smooth01(0.3, 0.7, y)) + dr + 0.012 * gaussK(Math.abs(phi) - 0.5, 0.34) * gaussK(y - 0.56, 0.08);
};
const torso3 = (phi: number, y: number, dr = 0) => V(Math.sin(phi) * torR(phi, y, dr), y, Math.cos(phi) * torR(phi, y, dr) * ZS + bust(phi, y));

/** Lames of the corset waist: [y0, y1] at the sides; the front dips into a chevron (corset V). */
const LAMES: [number, number][] = [[0.3, 0.405], [0.2, 0.305], [0.1, 0.205]];
/** Chevron dip of the lame edges toward the front centre. */
const chev = (phi: number) => -0.045 * gaussK(phi, 0.7);

function buildTorso(torso: THREE.Group, pal: SpecialPalette) {
  const k = 'sov9:torso';
  const L = SOV_LAYOUT;
  frameSeg(torso, pal, k + ':frame', (b) => {
    // graphite inner body (follows the armour 1.6 cm inside it), waist bearing
    b.add('inner', band((p, y) => torR(p, y, -0.016), -Math.PI, Math.PI, 0.0, 0.83, { zs: ZS, th: 0.01, nu: 28, nv: 14, dz: (p, y) => bust(p, y) * 0.8, bevel: 0 }), 0, 0, 0);
    b.add('frame', sph(1, 16, 10), 0, 0.02, -0.005, 0, 0, 0, true, 0.085, 0.05, 0.068);
    b.add('trim', torus(0.078, 0.007, 6, 26), 0, 0.045, -0.005, Math.PI / 2, 0, 0, false, 1, ZS * 1.05, 1);
    // spine channel (back seam): silver vertebrae + glow line
    for (let y = 0.1; y < 0.82; y += 0.045) b.add('frame', new THREE.BoxGeometry(0.03, 0.026, 0.02), 0, y, -torR(Math.PI, y) * ZS + 0.004, 0, 0, 0, false);
    b.add('glow', new THREE.BoxGeometry(0.006, 0.7, 0.006), 0, 0.45, -tab(TOR, 0.45) * ZS * 0.94 + 0.001, 0, 0, 0, false);
    // sternum core window: slim vertical light between the chest panels (the integrated core)
    b.add('glow', ribbon([torso3(0, 0.44, -0.004), torso3(0, 0.56, -0.004), torso3(0, 0.7, -0.004)], () => 0.008, 0.01, V(0, 0, 1), 10), 0, 0, 0);
    b.add('energy', ribbon([torso3(0, 0.52, -0.002), torso3(0, 0.565, -0.002), torso3(0, 0.61, -0.002)], (t) => 0.016 * Math.sin(Math.PI * t) + 0.004, 0.012, V(0, 0, 1), 8), 0, 0, 0);
    // fine conduit rings between the corset lames (status lines)
    for (const [, y1] of LAMES.slice(1)) {
      b.add('glow', band((p, y) => torR(p, y, -0.008), -2.0, 2.0, (p) => y1 + 0.004 + chev(p), (p) => y1 + 0.01 + chev(p), { zs: ZS, th: 0.004, nu: 24, nv: 1, bevel: 0 }), 0, 0, 0);
    }
    // under-bust conduits (curve under each chest panel)
    for (const sx of [1, -1]) {
      const pts = [0.08, 0.35, 0.65, 0.95, 1.15].map((a) => torso3(sx * a, chestY0(a) - 0.006, -0.004));
      b.add('glow', ribbon(pts, () => 0.006, 0.006, V(0, 1, 0), 12), 0, 0, 0);
    }
    // clavicles, shoulder sockets (inside the pauldrons)
    for (const S of [L.armL, L.armR]) {
      const sx = Math.sign(S.x);
      b.rod('frame', V(sx * 0.035, 0.785, 0.055), V(sx * 0.27, S.y + 0.03, 0.0), 0.011, 8);
      b.rod('frame', V(sx * 0.045, 0.77, -0.07), V(sx * 0.26, S.y + 0.02, -0.035), 0.01, 8);
      b.add('frame', sph(0.052, 14, 10), S.x * 0.9, S.y, S.z);
      b.add('trim', torus(0.046, 0.006, 6, 20), S.x * 0.84, S.y, S.z, 0, Math.PI / 2, 0, false);
      b.add('inner', cylX(0.04, 0.05, 14), S.x * 0.78, S.y, S.z);
    }
    // neck: slender segmented column, gold ring, front cords
    b.add('frame', lathe([[0.05, 0.78], [0.04, 0.82], [0.034, 0.87], [0.036, 0.915]], 16), 0, 0, -0.008);
    for (const y of [0.81, 0.845, 0.88]) b.add('trim', torus(0.037, 0.0045, 5, 18), 0, y, -0.008, Math.PI / 2, 0, 0, false);
    for (const sx of [1, -1]) b.rod('inner', V(sx * 0.028, 0.785, 0.03), V(sx * 0.012, 0.905, 0.022), 0.008, 6);
    b.rod('inner', V(0, 0.785, -0.04), V(0, 0.905, -0.03), 0.012, 6);
  });

  // ---- chest: sculpted bust panels with a sternum seam (the core window shows between them)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${k}:${id}`, V(sx * 0.09, 0.58, 0.1), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      const p0 = 0.024, p1 = 1.12;
      const a0 = sx > 0 ? p0 : -p1, a1 = sx > 0 ? p1 : -p0;
      b.add('armor', band((p, y) => torR(p, y, 0.004), a0, a1, (p) => chestY0(Math.abs(p)), (p) => 0.738 + 0.035 * (Math.abs(p) / p1) ** 1.5, { zs: ZS, th: 0.014, nu: 18, nv: 14, dz: bust }), 0, 0, 0);
      // pearl upper-chest lame over the top edge (layered), thin gold piping at its lower edge
      b.add('armor2', band((p, y) => torR(p, y, 0.013), sx > 0 ? 0.05 : -1.05, sx > 0 ? 1.05 : -0.05, (p) => 0.7 + 0.04 * (Math.abs(p) / 1.05) ** 1.5, (p) => 0.752 + 0.04 * (Math.abs(p) / 1.05) ** 1.5, { zs: ZS, th: 0.01, nu: 14, nv: 3, dz: bust }), 0, 0, 0);
      b.add('gold', band((p, y) => torR(p, y, 0.016), sx > 0 ? 0.06 : -1.04, sx > 0 ? 1.04 : -0.06, (p) => 0.696 + 0.04 * (Math.abs(p) / 1.05) ** 1.5, (p) => 0.703 + 0.04 * (Math.abs(p) / 1.05) ** 1.5, { zs: ZS, th: 0.004, nu: 14, nv: 1, dz: bust, bevel: 0 }), 0, 0, 0);
    });
  }
  // ---- collar: V gorget (gold edge) + standing back collar (chestOuter, falls first)
  plate(torso, pal, k + ':gorget', V(0, 0.8, 0.0), { id: 'collar', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    const y0 = (p: number) => 0.745 + 0.045 * (Math.abs(p) / 1.5) ** 1.2 - 0.02 * gaussK(p, 0.25);
    // front: low V neckline sweeping up to the shoulders
    b.add('armor2', band((_p, y) => tab(TOR, y) + 0.018 - (y - 0.75) * 0.5, -1.5, 1.5, y0, (p) => 0.775 + 0.06 * (Math.abs(p) / 1.5) ** 1.1 - 0.012 * gaussK(p, 0.35), { zs: ZS * 1.02, th: 0.012, nu: 22, nv: 3 }), 0, 0, 0);
    b.add('gold', band((_p, y) => tab(TOR, y) + 0.022 - (y - 0.75) * 0.5, -1.5, 1.5, (p) => y0(p) - 0.004, y0, { zs: ZS * 1.02, th: 0.006, nu: 22, nv: 1, bevel: 0 }), 0, 0, 0);
    // standing back collar: rises behind the neck like a royal collar, flared, gold rim
    const cr = (y: number) => 0.075 + (y - 0.8) * 0.45;
    b.add('armor', band((_p, y) => cr(y), 1.25, Math.PI * 2 - 1.25, 0.8, (p) => 0.93 + 0.035 * gaussK(p - Math.PI, 0.9), { zs: 0.95, th: 0.01, nu: 18, nv: 5, dz: () => -0.012 }), 0, 0, 0);
    b.add('gold', band((_p, y) => cr(y) + 0.002, 1.25, Math.PI * 2 - 1.25, (p) => 0.925 + 0.035 * gaussK(p - Math.PI, 0.9), (p) => 0.935 + 0.035 * gaussK(p - Math.PI, 0.9), { zs: 0.95, th: 0.006, nu: 18, nv: 1, dz: () => -0.012, bevel: 0 }), 0, 0, 0);
    // jewel at the V of the neckline (small, set flush)
    b.add('gold', sph(1, 10, 8), 0, 0.735, torso3(0, 0.735).z + 0.012, -0.4, 0, 0, false, 0.013, 0.019, 0.007);
    b.add('energy', sph(1, 10, 6), 0, 0.735, torso3(0, 0.735).z + 0.017, -0.4, 0, 0, false, 0.007, 0.011, 0.004);
  });
  // ---- flanks: two layered side panels under each arm (chestOuter)
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'flank.L' : 'flank.R';
    plate(torso, pal, `${k}:${id}`, V(sx * 0.17, 0.55, -0.01), { id, region: 'torso', zone: 'chestOuter', order: 0 }, (b) => {
      const [[a, bb], [c, d]] = splits(1.17, 1.95, 2, 0.03);
      const m = (x: number) => (sx > 0 ? x : -x);
      b.add('armor', band((p, y) => torR(p, y, 0.006), Math.min(m(a), m(bb)), Math.max(m(a), m(bb)), 0.42, 0.7, { zs: ZS, th: 0.012, nu: 6, nv: 8 }), 0, 0, 0);
      b.add('armor2', band((p, y) => torR(p, y, 0.004), Math.min(m(c), m(d)), Math.max(m(c), m(d)), 0.44, 0.69, { zs: ZS, th: 0.012, nu: 6, nv: 8 }), 0, 0, 0);
    });
  }
  // ---- back: two shoulder-blade panels with the glowing spine channel between them
  plate(torso, pal, k + ':back', V(0, 0.6, -0.12), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    for (const sx of [1, -1]) {
      const a0 = sx > 0 ? 1.98 : Math.PI + 0.045, a1 = sx > 0 ? Math.PI - 0.045 : Math.PI * 2 - 1.98;
      b.add('armor', band((p, y) => torR(p, y, 0.004), a0, a1, 0.42, (p) => 0.79 - 0.03 * gaussK(p - Math.PI, 0.3), { zs: ZS, th: 0.013, nu: 12, nv: 10 }), 0, 0, 0);
      // scapula lame (pearl, layered on top)
      const s0 = sx > 0 ? 2.15 : Math.PI + 0.25, s1 = sx > 0 ? Math.PI - 0.25 : Math.PI * 2 - 2.15;
      b.add('armor2', band((p, y) => torR(p, y, 0.016), s0, s1, 0.55, 0.72, { zs: ZS, th: 0.01, nu: 8, nv: 5 }), 0, 0, 0);
    }
  });
  // ---- pauldrons: three cascading lames over the shoulder ball, gold rim on the cap
  for (const S of [L.armL, L.armR]) {
    const sx = Math.sign(S.x);
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    plate(torso, pal, `${k}:${id}`, V(S.x * 1.06, S.y + 0.05, S.z), { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      // flatter shell sloped along the shoulder line; its inner side stretches toward the collar so the
      // pauldron flows out of the upper chest instead of sitting on the shoulder like a separate cup
      const at = (g: THREE.BufferGeometry, mat: 'armor' | 'armor2' | 'gold', dy = 0) => b.add(mat, g, S.x - sx * 0.012, S.y + 0.012 + dy, S.z - 0.004, 0, 0, -sx * 0.3);
      const o = V(0, 0, 0);
      const R = { x: 0.094, y: 0.072, z: 0.104 };
      const sh = (t: number, a: number) => 1 + 0.62 * Math.max(0, -Math.cos(a)) ** 1.5 * Math.sin(t) - 0.08 * Math.abs(Math.sin(a)) * Math.sin(t);
      at(patch(o, R.x, R.y, R.z, 0, 1.02, -Math.PI, Math.PI, { sx, th: 0.012, nu: 28, nv: 7, shape: sh }), 'armor');
      at(patch(o, R.x * 1.03, R.y * 1.03, R.z * 1.03, 0.94, 1.0, -1.9, 1.9, { sx, th: 0.004, nu: 20, nv: 1, bevel: 0, shape: sh }), 'gold');
      at(patch(o, R.x * 1.0, R.y * 1.0, R.z * 0.97, 1.0, 1.36, -1.6, 1.6, { sx, th: 0.011, nu: 16, nv: 4 }), 'armor2', -0.014);
      at(patch(o, R.x * 0.97, R.y * 0.97, R.z * 0.93, 1.32, 1.66, -1.35, 1.35, { sx, th: 0.01, nu: 14, nv: 4 }), 'armor', -0.03);
      // trapezius yoke: covers the clavicle / shoulder socket between the collar and the pauldron
      b.add('armor2', patch(V(0, S.y - 0.035, S.z - 0.005), Math.abs(S.x) + 0.02, 0.115, 0.115, 0.42, 1.38, -1.25, 1.25, { sx, th: 0.011, nu: 14, nv: 8 }), 0, 0, 0);
      b.add('gold', patch(V(0, S.y - 0.035, S.z - 0.005), Math.abs(S.x) + 0.0235, 0.1185, 0.1185, 0.42, 0.47, -1.2, 1.2, { sx, th: 0.004, nu: 14, nv: 1, bevel: 0 }), 0, 0, 0);
    });
  }
  // ---- corset waist: shingled lames (pelvis zone), the conduit rings glow between them
  // front lames dip into a corset chevron; the lower back is one smooth panel with the spine channel
  const lame = (b: Bucket, [y0, y1]: [number, number], mat: 'armor' | 'armor2') => {
    b.add(mat, band((p, y) => torR(p, y, 0.005) + 0.009 * smooth01(0.4, 1, (y - y0 - chev(p)) / (y1 - y0)), -2.05, 2.05, (p) => y0 + chev(p), (p) => y1 + chev(p), { zs: ZS, th: 0.011, nu: 30, nv: 4 }), 0, 0, 0);
  };
  plate(torso, pal, k + ':abdU', V(0, 0.33, 0.08), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    lame(b, LAMES[0], 'armor'); lame(b, LAMES[1], 'armor2');
  });
  plate(torso, pal, k + ':abdL', V(0, 0.15, 0.04), { id: 'waist', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
    lame(b, LAMES[2], 'armor');
    for (const sx of [1, -1]) {
      const a0 = sx > 0 ? 2.09 : Math.PI + 0.045, a1 = sx > 0 ? Math.PI - 0.045 : Math.PI * 2 - 2.09;
      b.add('armor', band((p, y) => torR(p, y, 0.006), a0, a1, 0.06, 0.4, { zs: ZS, th: 0.012, nu: 8, nv: 8 }), 0, 0, 0);
    }
    // gold belt: fine line along the lowest lame's chevron
    b.add('gold', band((p, y) => torR(p, y, 0.0165), -2.05, 2.05, (p) => LAMES[2][0] + chev(p) + 0.006, (p) => LAMES[2][0] + chev(p) + 0.012, { zs: ZS, th: 0.004, nu: 30, nv: 1, bevel: 0 }), 0, 0, 0);
  });
}

/** Under-bust edge of the chest panels (|phi|). */
function chestY0(a: number) {
  return 0.43 - 0.022 * gaussK(a - 0.5, 0.34) + 0.03 * smooth01(0.85, 1.15, a);
}

// ------------------------------------------------------------------ head
/** Head ellipsoid (radii) and centre, head space (origin = neck joint, face +Z). */
const HR = V(0.088, 0.126, 0.106);
const HC = V(0, 0.15, 0.0);

/** Face sculpt on the unit sphere (front = +Z). */
function faceShape(v: THREE.Vector3) {
  let { x, y, z } = v;
  if (y < 0) {
    const t = -y;
    x *= 1 - 0.38 * Math.pow(t, 1.55);
    z *= 1 - 0.07 * t * t;
  }
  if (y > 0.3) x *= 1 + 0.035 * (y - 0.3);
  const wf = smooth01(0.15, 0.7, z);
  const ax = Math.abs(x);
  let dz = 0;
  dz += 0.1 * gauss(x, 0.08) * gauss(y + 0.25, 0.12);         // nose
  dz += 0.035 * gauss(x, 0.065) * gauss(y - 0.0, 0.14);       // bridge
  dz -= 0.08 * gauss(ax - 0.36, 0.15) * gauss(y - 0.07, 0.1); // eye sockets
  dz += 0.03 * gauss(ax - 0.31, 0.22) * gauss(y - 0.23, 0.06); // brow
  dz += 0.04 * gauss(ax - 0.5, 0.15) * gauss(y + 0.1, 0.12);  // cheekbones
  dz -= 0.02 * gauss(ax - 0.5, 0.12) * gauss(y + 0.36, 0.1);  // under the cheekbones
  dz += 0.038 * gauss(x, 0.18) * gauss(y + 0.545, 0.042);     // upper lip
  dz += 0.044 * gauss(x, 0.15) * gauss(y + 0.645, 0.048);     // lower lip
  dz -= 0.024 * gauss(x, 0.19) * gauss(y + 0.595, 0.014);     // lip line
  dz -= 0.014 * gauss(x, 0.05) * gauss(y + 0.42, 0.05);       // philtrum
  dz += 0.05 * gauss(x, 0.2) * gauss(y + 0.83, 0.085);        // chin
  v.set(x, y, z + dz * wf);
}

function facePoint(ux: number, uy: number) {
  const v = V(ux, uy, Math.sqrt(Math.max(0, 1 - ux * ux - uy * uy)));
  faceShape(v);
  return v.multiply(HR).add(HC);
}

/** Almond eye lens (flat, facing +Z), width w, height h. */
function almond(w: number, h: number, th: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.quadraticCurveTo(-w * 0.1, h * 1.05, w / 2, h * 0.18);
  s.quadraticCurveTo(w * 0.05, -h * 0.75, -w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, -h * 0.15, -th / 2);
  return g;
}

function buildHead(head: THREE.Group, pal: SpecialPalette, look: RobotLook) {
  const k = 'sov9:head';
  frameSeg(head, pal, k + ':frame', (b) => {
    b.add('frame', new THREE.CylinderGeometry(0.031, 0.035, 0.09, 12), 0, 0.02, -0.008);
    b.add('trim', torus(0.034, 0.0045, 5, 16), 0, 0.045, -0.008, Math.PI / 2, 0, 0, false);
    // silver skull + graphite cap (seen only when the shells are gone)
    b.add('frame', sculpt(faceShape, 18, 14), HC.x, HC.y, HC.z - 0.006, 0, 0, 0, true, HR.x * 0.93, HR.y * 0.93, HR.z * 0.9);
    b.add('inner', sph(1, 14, 10), HC.x, HC.y + 0.02, HC.z - 0.02, 0, 0, 0, true, HR.x * 0.96, HR.y * 0.92, HR.z * 0.92);
  });
  // eyes: almond lenses in dark sockets, a named group so cutscenes can squint them (rig.expr.smile)
  const eyes = new THREE.Group();
  eyes.name = 'eyes';
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2a2218, roughness: 0.25, metalness: 0.1, emissive: look.eyeColor, emissiveIntensity: 2.4 });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.35, metalness: 0.5 });
  const eGeo = almond(0.03, 0.0105, 0.004), sGeo = almond(0.037, 0.0145, 0.003);
  const eyeY = facePoint(0.36, 0.075).y;
  eyes.position.y = eyeY; // the rig squints the group about its own origin (scale y)
  for (const sx of [1, -1]) {
    const e = facePoint(sx * 0.36, 0.075).setY(0);
    const sock = new THREE.Mesh(sGeo, sockMat);
    sock.position.set(e.x, e.y + 0.001, e.z + 0.0035);
    sock.rotation.set(0.12, sx * 0.3, 0);
    sock.scale.x = sx; // mirror (outer corner lifted)
    const lens = new THREE.Mesh(eGeo, eyeMat);
    lens.position.set(e.x, e.y + 0.0012, e.z + 0.0058);
    lens.rotation.set(0.12, sx * 0.3, 0);
    lens.scale.x = sx;
    eyes.add(sock, lens);
  }
  head.add(eyes);
  // faceplate (zone head: last to go): porcelain mask, lash lines, cheek seams, soft lips
  plate(head, pal, k + ':face', V(0, 0.15, 0.08), { id: 'face', region: 'head', zone: 'head', order: 0 }, (b) => {
    b.add('armor', sculpt(faceShape, 40, 30, 0.13 * Math.PI, 0.74 * Math.PI, 0.21 * Math.PI, 0.7 * Math.PI), HC.x, HC.y, HC.z, 0, 0, 0, true, HR.x, HR.y, HR.z);
    for (const sx of [1, -1]) {
      // upper lash line: thin graphite sweep lifting at the outer corner
      const a = facePoint(sx * 0.2, 0.115), m = facePoint(sx * 0.36, 0.145), c = facePoint(sx * 0.53, 0.15);
      b.add('inner', ribbon([V(a.x, a.y, a.z + 0.001), V(m.x, m.y + 0.002, m.z + 0.002), V(c.x + sx * 0.004, c.y + 0.006, c.z)], (t) => 0.0035 + 0.002 * Math.sin(Math.PI * t), 0.003, V(0, 0, 1), 8), 0, 0, 0);
      // brow line (fine silver)
      const l0 = facePoint(sx * 0.16, 0.24), l1 = facePoint(sx * 0.36, 0.27), l2 = facePoint(sx * 0.55, 0.235);
      b.add('trim', ribbon([V(l0.x, l0.y, l0.z + 0.001), V(l1.x, l1.y, l1.z + 0.002), V(l2.x, l2.y, l2.z)], () => 0.0032, 0.003, V(0, 1, 0), 8), 0, 0, 0);
      // cheek seam: panel line from the outer eye down to the jaw
      const s0 = facePoint(sx * 0.62, 0.02), s1 = facePoint(sx * 0.6, -0.3), s2 = facePoint(sx * 0.42, -0.62);
      b.add('inner', ribbon([V(s0.x, s0.y, s0.z + 0.0005), V(s1.x, s1.y, s1.z + 0.0008), V(s2.x, s2.y, s2.z + 0.0005)], () => 0.0022, 0.002, V(0, 0, 1), 10), 0, 0, 0);
    }
    // lips: a soft champagne tint on the sculpted lips
    const lp = facePoint(0, -0.6);
    b.add('gold', sph(1, 14, 8), lp.x, lp.y, lp.z - 0.0045, 0, 0, 0, false, 0.017, 0.0062, 0.005);
  });
  // cranium shell + ear discs (headOuter, second)
  plate(head, pal, k + ':shell', V(0, 0.17, -0.04), { id: 'head.shell', region: 'head', zone: 'headOuter', order: 1 }, (b) => {
    b.add('armor2', new THREE.SphereGeometry(1, 24, 14, 0.86 * Math.PI, 1.28 * Math.PI, 0, 0.74 * Math.PI), HC.x, HC.y + 0.004, HC.z - 0.004, 0, 0, 0, true, HR.x * 1.05, HR.y * 1.04, HR.z * 1.06);
    for (const sx of [1, -1]) {
      b.add('armor', cylX(0.031, 0.014, 20), sx * HR.x * 1.03, HC.y - 0.008, -0.012);
      b.add('gold', torus(0.026, 0.0032, 5, 22), sx * (HR.x * 1.03 + 0.0075), HC.y - 0.008, -0.012, 0, Math.PI / 2, 0, false);
      b.add('glow', torus(0.015, 0.0022, 4, 18), sx * (HR.x * 1.03 + 0.0078), HC.y - 0.008, -0.012, 0, Math.PI / 2, 0, false);
      // swept ear blade (antenna fin) flowing back
      b.add('armor2', ribbon([V(sx * (HR.x + 0.012), HC.y + 0.01, -0.02), V(sx * (HR.x + 0.02), HC.y + 0.045, -0.07), V(sx * (HR.x + 0.012), HC.y + 0.075, -0.13)], (t) => 0.018 * (1 - 0.75 * t), 0.006, V(sx, 0, 0), 10), 0, 0, 0);
    }
  });
  // swept "hair": layered sculpted blades from the hairline to the nape + gold circlet crown
  plate(head, pal, k + ':crown', V(0, 0.25, -0.07), { id: 'head.crown', region: 'head', zone: 'headOuter', order: 0 }, (b) => {
    // main swept shell rising back from the hairline
    b.add('armor', sculpt((v) => {
      const a = Math.atan2(v.x, v.y);
      const g = 0.03 * Math.pow(Math.max(0, Math.cos(a * 8)), 5) * Math.max(0, -v.z * 0.6 + 0.4);
      v.multiplyScalar(1 - g);
    }, 30, 16, 0, Math.PI * 2, 0, 0.6 * Math.PI), 0, 0.205, -0.05, -0.6, 0, 0, true, 0.094, 0.145, 0.12);
    // one wide swept blade per temple, hugging the shell and flowing back to the nape (sculpted hair)
    for (const sx of [1, -1]) {
      b.add('armor2', ribbon([V(sx * 0.062, 0.25, 0.06), V(sx * 0.094, 0.24, -0.02), V(sx * 0.098, 0.19, -0.1), V(sx * 0.07, 0.1, -0.15), V(sx * 0.035, 0.0, -0.15)],
        (t) => 0.05 * (1 - 0.55 * t), 0.01, V(sx, 0.35, 0), 18), 0, 0, 0);
    }
    // nape sweep: long tapering blade down behind the neck
    b.add('armor2', ribbon([V(0, 0.17, -0.13), V(0, 0.07, -0.14), V(0, -0.04, -0.11), V(0, -0.12, -0.08)], (t) => 0.075 * (1 - 0.7 * t), 0.012, V(0, 0, -1), 14), 0, 0, 0);
    // tiara: fine gold band on the brow rising to one slim central peak, lying back along the crown
    b.add('gold', torus(1, 0.0042, 5, 40, Math.PI * 1.1), 0, 0.226, -0.006, Math.PI / 2 + 0.24, 0, -Math.PI * 0.05, false, HR.x * 0.99, HR.z * 1.03, 1);
    const top = facePoint(0, 0.5);
    b.add('gold', ribbon([V(0, top.y - 0.004, top.z + 0.002), V(0, top.y + 0.03, top.z - 0.012), V(0, top.y + 0.055, top.z - 0.045)], (t) => 0.016 * (1 - 0.85 * t), 0.004, V(0, 0.3, 1), 10), 0, 0, 0);
    for (const sx of [1, -1]) {
      const q = facePoint(sx * 0.42, 0.44);
      b.add('gold', ribbon([V(q.x, q.y, q.z), V(q.x * 1.1, q.y + 0.022, q.z - 0.02), V(q.x * 1.15, q.y + 0.036, q.z - 0.05)], (t) => 0.01 * (1 - 0.8 * t), 0.004, V(sx * 0.5, 0.3, 1), 8), 0, 0, 0);
    }
    const f = facePoint(0, 0.52);
    b.add('energy', sph(1, 10, 6), 0, f.y + 0.003, f.z + 0.008, -0.3, 0, 0, false, 0.0065, 0.01, 0.004);
  });
}

// ------------------------------------------------------------------ body build
export function BODY(look: RobotLook): BodyBuild {
  const pal = new SpecialPalette(look, SOV_MATS);
  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  buildTorso(torso, pal);
  const headInner = new THREE.Group();
  buildHead(headInner, pal, look);
  const head = new THREE.Group();
  head.add(headInner);

  // coat (worn at fight start; animated by the animator)
  const coat = buildCoat(look);
  torso.add(coat.group);
  // charge gather between the palms: a small compressed point of light + halo (positioned by the animator)
  const orb = new THREE.Mesh(sph(0.07, 16, 12), addMat(0xffe6b8, 0.7));
  const orbCore = new THREE.Mesh(sph(0.035, 12, 8), addMat(0xffffff, 0.95));
  orb.add(orbCore);
  orb.name = 'orb';
  orb.visible = false;
  orb.onBeforeRender = () => {
    // self-hide when nobody drives it any more (wreck)
    if (performance.now() - ((orb.userData.stamp as number) ?? 0) > 300) orb.visible = false;
  };
  torso.add(orb);

  // the rig drives coreMat from the battery level (cyan / amber / red): her power core is integrated
  // (glow conduits, animated by the animator), so this material stays unattached
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0xffe0a0 });
  return {
    torso, head, coreMat, manipulator: null,
    layout: {
      hipHeight: SOV_LAYOUT.hipHeight,
      head: SOV_LAYOUT.head.clone(),
      core: SOV_LAYOUT.core.clone(),
      armL: SOV_LAYOUT.armL.clone(),
      armR: SOV_LAYOUT.armR.clone(),
      back: SOV_LAYOUT.back.clone(),
    },
    animator: sovereignAnimator(coat, orb, torso, [pal.get('glow'), pal.get('energy')]),
    fx: { coat: coat.group, orb, clasp: coat.clasp },
  };
}

export const TOOLS: Record<string, ToolSpec> = {
  sovereign_arm: { frame: SOV_ARM, build: buildSovArm },
};

export const LEGS: Record<string, LegsBuilder> = {
  legs_sovereign: (def, look) => buildSovLegs(def, look),
};

export function buildDroppedCoat(look: RobotLook): THREE.Object3D {
  return buildFloorCoat(look);
}
