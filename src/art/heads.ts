import * as THREE from 'three';
import { bbox, bolts, box, cable, cyl, cylX, cylZ, hose, jointX, m, prism, sph, type Palette } from './kit';

/**
 * Phase 5 role heads (visual role identification only: no head stats / grafting this phase).
 * Built at "unit" size with the neck joint at the origin (= SOCKET_LAYOUT.head), +Z forward,
 * +X = robot's left. The caller scales them per proportion (HEAD_SCALE).
 *
 * Reference = the FEEL of short chunky deformed mecha (LBX / SD Gundam): big readable head
 * shapes, layered plates, visible joints. No V-fins, no human faces, no existing emblems.
 */

export type HeadId = 'worker' | 'raider' | 'scavenger' | 'warden' | 'sentinel' | 'lantern' | 'heavy' | 'boxer';

export interface HeadCtx {
  pal: Palette;
  up: boolean;
}

export interface HeadDraft {
  object: THREE.Group;
  /** Neck to top of the main head mass (without thin antennas), at unit scale. */
  height: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Role colour marks (paint), kept small: identification, not decoration. */
export const ROLE_PAINT = {
  raider: 0xc0301e,
  scavenger: 0xd8a420,
  warden: 0x3a6ec8,
  heavy: 0xd07a18,
};

export function buildHeadDraft(id: HeadId, c: HeadCtx): HeadDraft {
  switch (id) {
    case 'worker': return worker(c);
    case 'raider': return raider(c);
    case 'scavenger': return scavenger(c);
    case 'warden': return warden(c);
    case 'sentinel': return sentinel(c);
    case 'lantern': return lantern(c);
    case 'heavy': return heavy(c);
    case 'boxer': return boxer(c);
  }
}

function eyeMat(c: HeadCtx, lowerColor = 0xffb040, mul = 1.4) {
  return c.pal.glow(c.up ? c.pal.core : lowerColor, c.up ? 1 : mul);
}

/** Neck joint: short column + rotary ring + two small tendons (mechanical, not a "neck"). */
function neck(g: THREE.Group, c: HeadCtx, r = 0.1, h = 0.1) {
  const joint = c.pal.joint();
  g.add(m(cyl(r, r * 1.15, h, 10), joint, 0, h / 2, 0));
  g.add(m(new THREE.TorusGeometry(r * 1.1, 0.022, 6, 14), c.pal.inner(), 0, h * 0.35, 0, Math.PI / 2));
  for (const sx of [1, -1]) g.add(cable(V(sx * r * 0.8, 0.0, -r * 0.5), V(sx * r * 0.9, h + 0.04, -r * 0.7), c.pal.rod(), 0.014));
}

// ------------------------------------------------------------------ player default / lower general purpose
/** Worn angular sensor head: heavy brow, narrow worn visor, faceted jaw, ear actuators. Utility, not cute. */
function worker(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('whead'), armor2 = pal.armor2('whead'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim();
  neck(g, c);
  // cranium (chamfered) + faceted cheek plates angled toward the chin
  g.add(m(bbox(0.48, 0.32, 0.44, 0.04), armor, 0, 0.28, -0.02));
  for (const sx of [1, -1]) g.add(m(bbox(0.08, 0.24, 0.3, 0.02), armor2, sx * 0.25, 0.22, 0.07, 0, sx * 0.32, 0));
  // chin guard (sloped)
  g.add(m(prism([[-0.06, 0], [0.12, 0], [0.17, 0.09], [-0.06, 0.12]], 0.3), armor2, 0, 0.1, 0.12));
  // recessed visor band + worn glass
  g.add(m(box(0.42, 0.1, 0.06), inner, 0, 0.32, 0.2));
  g.add(m(box(0.36, 0.045, 0.02), eyeMat(c, 0xffb040, 1.2), 0, 0.325, 0.232));
  // heavy brow slab sloping forward over the visor
  g.add(m(prism([[-0.26, 0], [0.27, 0], [0.31, 0.035], [-0.26, 0.1]], 0.52), armor, 0, 0.41, 0));
  // ear actuators (hinge caps) + side sensor slits
  for (const sx of [1, -1]) {
    jointX(g, 0.075, 0.06, joint, trim, sx * 0.28, 0.27, -0.04);
    g.add(m(box(0.02, 0.1, 0.03), eyeMat(c, 0xffb040, 0.6), sx * 0.325, 0.27, -0.04));
  }
  // rear: vent block
  g.add(m(bbox(0.3, 0.16, 0.08, 0.02), joint, 0, 0.26, -0.25));
  for (let i = 0; i < 3; i++) g.add(m(box(0.24, 0.02, 0.02), inner, 0, 0.21 + i * 0.05, -0.295));
  // work lamp on the right brow + short straight whip antenna on the left rear
  g.add(m(bbox(0.1, 0.07, 0.09, 0.015), joint, -0.2, 0.49, 0.1));
  g.add(m(cylZ(0.03, 0.02, 8), pal.glow(0xfff0c0, up ? 0.6 : 0.9), -0.2, 0.49, 0.15));
  g.add(m(cyl(0.03, 0.035, 0.05, 6), trim, 0.17, 0.5, -0.15));
  g.add(m(cyl(0.01, 0.014, 0.26, 4), joint, 0.17, 0.65, -0.15));
  if (up) {
    g.add(m(box(0.5, 0.015, 0.02), trim, 0, 0.395, 0.27));
    bolts(g, [[0.18, 0.15, 0.2], [-0.18, 0.15, 0.2]], trim);
  } else {
    // visor crack, tape on the brow, dent, scratched paint
    g.add(m(box(0.012, 0.06, 0.025), inner, 0.07, 0.325, 0.236, 0, 0, 0.6));
    g.add(m(box(0.2, 0.05, 0.02), pal.patch(), 0.12, 0.46, 0.2, -0.5, 0, 0.15));
    g.add(m(bbox(0.12, 0.1, 0.04, 0.01), pal.armor('wdent'), -0.17, 0.17, 0.2, 0.25, 0.4, 0.1));
    bolts(g, [[0.18, 0.15, 0.2]], trim);
  }
  return { object: g, height: 0.51 };
}

// ------------------------------------------------------------------ raider (pack hunter)
/** Low, sharp, forward-swept wedge with a slit visor and mandible jaw. Pack shares it + red slash. */
function raider(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('rhead'), armor2 = pal.armor2('rhead'), joint = pal.joint(), inner = pal.inner();
  neck(g, c, 0.09, 0.07);
  // wedge skull: high at the back, sharp prow low in front
  g.add(m(prism([[-0.26, 0], [0.32, 0], [0.36, 0.05], [0.04, 0.22], [-0.26, 0.24]], 0.44), armor, 0, 0.07, 0));
  // dark under-face + mandible plates pointing forward
  g.add(m(bbox(0.34, 0.1, 0.36, 0.02), inner, 0, 0.08, 0.04));
  for (const sx of [1, -1]) g.add(m(prism([[-0.12, 0], [0.3, 0.02], [0.3, 0.06], [-0.12, 0.1]], 0.07), armor2, sx * 0.15, 0.02, 0.02, 0, -sx * 0.12, 0));
  // slit visor on the slope (rx = slope angle)
  g.add(m(box(0.34, 0.035, 0.03), inner, 0, 0.225, 0.19, 0.53));
  g.add(m(box(0.3, 0.018, 0.02), pal.glow(up ? 0xff4060 : 0xff3020, up ? 1.2 : 2), 0, 0.232, 0.2, 0.53));
  // swept-back side blades (horizontal, NOT a V crest)
  for (const sx of [1, -1]) g.add(m(prism([[-0.34, 0], [0.12, 0], [-0.34, 0.07]], 0.03, 0.005), armor2, sx * 0.235, 0.15, -0.04, 0, 0, -sx * 0.25));
  // low saw-tooth dorsal ridge (scrap blade bolted on)
  g.add(m(box(0.03, 0.04, 0.3), joint, 0, 0.32, -0.1));
  for (let i = 0; i < 4; i++) g.add(m(new THREE.ConeGeometry(0.035, 0.09, 4), joint, 0, 0.37, -0.22 + i * 0.08, -0.5));
  // pack marking: red diagonal slash on the skull top (shared by every pack member)
  g.add(m(box(0.08, 0.012, 0.36), pal.paint(0xc0301e), 0.06, 0.3, -0.05, 0, 0.5, 0, false));
  if (!up) {
    g.add(m(box(0.012, 0.05, 0.16), inner, -0.15, 0.2, 0.0, 0.3, 0, 0)); // scratch
    g.add(cable(V(0.18, 0.1, -0.2), V(0.12, 0.03, -0.1), pal.glow(0xffa040, 0.6)));
  }
  return { object: g, height: 0.34 };
}

// ------------------------------------------------------------------ scavenger
/** Salvage machine: small camera body, sensor cluster, roll cage, side work lamp, folded probe. */
function scavenger(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('shead'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim(), rod = pal.rod();
  // thin neck pole + exposed cables
  g.add(m(cyl(0.05, 0.07, 0.14, 8), joint, 0, 0.07, 0));
  g.add(hose([V(0.06, 0.0, -0.05), V(0.1, 0.08, -0.08), V(0.07, 0.15, -0.1)], 0.015, pal.patch()));
  // camera body
  g.add(m(bbox(0.36, 0.24, 0.32, 0.03), armor, 0, 0.25, -0.01));
  g.add(m(box(0.37, 0.07, 0.2), pal.paint(ROLE_PAINT.scavenger), 0, 0.34, -0.04)); // work paint band
  for (let i = 0; i < 3; i++) g.add(m(box(0.05, 0.072, 0.2), inner, -0.12 + i * 0.12, 0.34, -0.04, 0, 0, 0.5)); // hazard stripes
  // sensor cluster: big lens, small lens, IR dot (asymmetric = tool, not a face)
  g.add(m(cylZ(0.1, 0.08, 16), joint, 0.06, 0.24, 0.17));
  g.add(m(cylZ(0.075, 0.03, 16), pal.glow(up ? pal.core : 0x80e0a0, up ? 1 : 1.2), 0.06, 0.24, 0.215));
  g.add(m(new THREE.TorusGeometry(0.1, 0.018, 6, 16), trim, 0.06, 0.24, 0.21));
  g.add(m(cylZ(0.045, 0.06, 12), joint, -0.11, 0.29, 0.16));
  g.add(m(cylZ(0.032, 0.02, 12), pal.glow(up ? pal.core : 0x80e0a0, 0.9), -0.11, 0.29, 0.19));
  g.add(m(cylZ(0.022, 0.03, 8), pal.glow(0xff3020, 1.5), -0.11, 0.18, 0.16));
  // roll cage over the top
  for (const z of [0.07, -0.1]) {
    const arc = m(new THREE.TorusGeometry(0.2, 0.016, 5, 12, Math.PI), rod, 0, 0.33, z);
    g.add(arc);
  }
  g.add(m(box(0.02, 0.02, 0.2), rod, 0, 0.53, -0.015));
  // side work lamp on a bracket (left)
  g.add(m(box(0.12, 0.03, 0.03), joint, 0.22, 0.26, 0.02));
  g.add(m(cylZ(0.05, 0.1, 10), joint, 0.3, 0.26, 0.05));
  g.add(m(cylZ(0.04, 0.02, 10), pal.glow(0xfff0c0, up ? 0.7 : 1), 0.3, 0.26, 0.105));
  // folded probe antenna (right rear) with tiny claw
  g.add(m(cyl(0.012, 0.012, 0.22, 4), rod, -0.16, 0.45, -0.12, 0.6));
  g.add(m(cyl(0.012, 0.012, 0.16, 4), rod, -0.16, 0.5, 0.0, -0.9));
  g.add(m(box(0.05, 0.03, 0.03), joint, -0.16, 0.45, 0.07));
  if (!up) g.add(m(box(0.12, 0.08, 0.02), pal.patch(), 0.1, 0.16, 0.15, 0, 0, -0.3));
  return { object: g, height: 0.47 };
}

// ------------------------------------------------------------------ warden (upper guard)
/** Standardised trooper: helmet dome with brim, narrow visor, symmetric cheek guards, neck guard. */
function warden(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('whelm'), armor2 = pal.armor2('whelm'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim();
  neck(g, c, 0.1, 0.09);
  // face block (dark) behind the visor
  g.add(m(bbox(0.4, 0.28, 0.38, 0.03), inner, 0, 0.23, 0));
  // helmet: dome + brim band + front brim lip
  const dome = m(new THREE.SphereGeometry(0.27, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), armor, 0, 0.3, -0.01);
  dome.scale.set(1, 0.78, 1.08);
  g.add(dome);
  g.add(m(bbox(0.56, 0.06, 0.6, 0.02), armor2, 0, 0.31, 0));
  g.add(m(prism([[0, 0], [0.1, -0.02], [0.1, 0.02], [0, 0.05]], 0.5), armor2, 0, 0.3, 0.27));
  // low centre ridge (helmet seam, not a crest)
  g.add(m(bbox(0.06, 0.05, 0.42, 0.015), up ? trim : joint, 0, 0.505, -0.02));
  // narrow visor slit in a recess
  g.add(m(box(0.38, 0.07, 0.04), joint, 0, 0.245, 0.19));
  g.add(m(box(0.32, 0.022, 0.02), eyeMat(c, 0x60c0ff, 1.4), 0, 0.247, 0.212));
  // symmetric cheek guards + rebreather block
  for (const sx of [1, -1]) {
    g.add(m(bbox(0.07, 0.22, 0.32, 0.015), armor, sx * 0.24, 0.19, 0.03, 0, sx * 0.12, 0));
    g.add(m(box(0.02, 0.12, 0.02), pal.glow(ROLE_PAINT.warden, up ? 0.8 : 0.4), sx * 0.28, 0.19, 0.12));
  }
  g.add(m(bbox(0.18, 0.1, 0.1, 0.02), armor2, 0, 0.12, 0.18));
  for (let i = 0; i < 3; i++) g.add(m(box(0.12, 0.012, 0.02), inner, 0, 0.1 + i * 0.025, 0.235));
  // rear neck guard (two overlapping plates)
  g.add(m(prism([[0, 0], [-0.12, -0.14], [-0.08, -0.16], [0.04, -0.02]], 0.44), armor, 0, 0.3, -0.24));
  g.add(m(prism([[0, 0], [-0.1, -0.1], [-0.06, -0.12], [0.04, -0.02]], 0.36), armor2, 0, 0.19, -0.3));
  // unit number plate (paint) on the left side only: standardised marking, not an emblem
  g.add(m(box(0.02, 0.06, 0.1), pal.paint(ROLE_PAINT.warden), 0.285, 0.36, -0.06));
  if (!up) g.add(m(box(0.14, 0.05, 0.02), pal.patch(), -0.1, 0.4, 0.25, -0.3, 0, 0.2));
  return { object: g, height: 0.52 };
}

// ------------------------------------------------------------------ sentinel (surveillance / scout)
/** Monocular: ovoid head on a turret ring, one long lens barrel, rangefinder pod, short mast. */
function sentinel(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('senhead'), armor2 = pal.armor2('senhead'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim();
  // turret ring
  g.add(m(cyl(0.16, 0.18, 0.08, 16), joint, 0, 0.04, 0));
  g.add(m(new THREE.TorusGeometry(0.17, 0.02, 6, 18), up ? trim : inner, 0, 0.085, 0, Math.PI / 2));
  // ovoid body split in two shells (upper armour over a darker lower shell)
  const lower = m(sph(0.23, 16, 10), inner, 0, 0.25, -0.02);
  lower.scale.set(1, 0.8, 1.05);
  g.add(lower);
  const shell = m(new THREE.SphereGeometry(0.245, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), armor, 0, 0.25, -0.02);
  shell.scale.set(1, 0.9, 1.08);
  g.add(shell);
  // monocular lens barrel with focus rings
  g.add(m(cylZ(0.12, 0.2, 18), armor2, 0, 0.25, 0.22));
  for (const z of [0.16, 0.27]) g.add(m(new THREE.TorusGeometry(0.122, 0.018, 6, 18), up ? trim : joint, 0, 0.25, z));
  g.add(m(cylZ(0.1, 0.03, 18), inner, 0, 0.25, 0.325));
  const lens = m(cylZ(0.075, 0.03, 18), pal.glow(up ? 0xff5050 : 0xff6030, up ? 1.3 : 1.8), 0, 0.25, 0.335);
  g.add(lens);
  g.add(m(cylZ(0.03, 0.035, 10), inner, 0, 0.25, 0.345));
  if (up) g.add(m(sph(0.16, 12, 8), pal.halo(0xff5050, 0.3), 0, 0.25, 0.36, 0, 0, 0, false));
  // rangefinder pod on the left side
  g.add(m(bbox(0.08, 0.1, 0.2, 0.015), armor2, 0.25, 0.24, 0.02));
  g.add(m(cylZ(0.025, 0.02, 8), pal.glow(0xff3020, 1.2), 0.25, 0.24, 0.125));
  // short sensor mast with crossbar (straight, centred: no fins)
  g.add(m(cyl(0.015, 0.02, 0.2, 5), joint, -0.08, 0.52, -0.1));
  g.add(m(box(0.14, 0.02, 0.02), joint, -0.08, 0.6, -0.1));
  g.add(m(sph(0.02, 6, 4), pal.glow(0xff3020, 1.6), -0.15, 0.6, -0.1));
  if (!up) g.add(m(box(0.12, 0.06, 0.02), pal.patch(), -0.12, 0.34, 0.17, -0.4, 0, -0.3));
  return { object: g, height: 0.48 };
}

// ------------------------------------------------------------------ heavy assault (enforcer / juggernaut / guardian)
/** Small head sunk deep in a thick armoured collar; slit visor under a heavy hood. */
function heavy(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('hvhead'), armor2 = pal.armor2('hvhead'), inner = pal.inner(), trim = pal.trim();
  // thick octagonal collar (neck armour) + front collar plates covering the chin
  g.add(m(cyl(0.3, 0.34, 0.18, 8), armor2, 0, 0.09, 0, 0, Math.PI / 8));
  g.add(m(cyl(0.22, 0.22, 0.06, 8), inner, 0, 0.2, 0));
  for (const sx of [1, -1]) g.add(m(bbox(0.2, 0.2, 0.06, 0.015), armor, sx * 0.11, 0.2, 0.25, -0.2, sx * 0.35, 0));
  // small head block
  g.add(m(bbox(0.32, 0.22, 0.32, 0.03), armor, 0, 0.32, -0.02));
  // heavy hood over the visor
  g.add(m(prism([[-0.2, 0], [0.22, 0], [0.24, 0.05], [-0.2, 0.1]], 0.4), armor2, 0, 0.41, 0));
  // deep slit visor
  g.add(m(box(0.26, 0.06, 0.06), inner, 0, 0.34, 0.15));
  g.add(m(box(0.2, 0.022, 0.02), eyeMat(c, 0xff7020, 1.6), 0, 0.34, 0.17));
  // side armour blocks with vents
  for (const sx of [1, -1]) {
    g.add(m(bbox(0.09, 0.2, 0.28, 0.02), armor, sx * 0.2, 0.31, -0.02));
    for (let i = 0; i < 3; i++) g.add(m(box(0.012, 0.03, 0.2), inner, sx * 0.248, 0.26 + i * 0.05, -0.02));
  }
  bolts(g, [[0.26, 0.1, 0.22], [-0.26, 0.1, 0.22], [0.3, 0.1, -0.1], [-0.3, 0.1, -0.1]], trim);
  // hazard paint stripe on the collar
  g.add(m(box(0.36, 0.03, 0.02), pal.paint(ROLE_PAINT.heavy), 0, 0.03, 0.3, 0, 0, 0, false));
  if (up) g.add(m(box(0.42, 0.015, 0.02), trim, 0, 0.45, 0.24));
  else g.add(m(box(0.14, 0.06, 0.02), pal.patch(), 0.08, 0.46, 0.2, -0.4, 0, 0.2));
  return { object: g, height: 0.51 };
}

// ------------------------------------------------------------------ lantern (Phase 4 draft, now scout-only)
/** Cylinder cage head with one big round lens. Restricted to surveillance / scout robots. */
function lantern(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('lhead'), joint = pal.joint(), trim = pal.trim();
  neck(g, c);
  g.add(m(cyl(0.27, 0.29, 0.34, 18), armor, 0, 0.25, 0));
  g.add(m(new THREE.TorusGeometry(0.285, 0.035, 6, 20), up ? trim : joint, 0, 0.09, 0, Math.PI / 2));
  if (up) {
    g.add(m(new THREE.SphereGeometry(0.27, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), pal.armor2('lhead'), 0, 0.42, 0));
  } else {
    const cap = m(new THREE.SphereGeometry(0.27, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), pal.armor('lcap'), 0.02, 0.41, 0, 0, 0, 0.08);
    cap.scale.y = 0.8;
    g.add(cap);
  }
  const lensMat = pal.glow(up ? pal.core : 0xffc060, up ? 1 : 1.2);
  g.add(m(cylZ(0.13, 0.06, 18), lensMat, 0, 0.27, 0.27));
  g.add(m(new THREE.TorusGeometry(0.145, 0.03, 8, 20), up ? trim : joint, 0, 0.27, 0.29));
  if (up) g.add(m(sph(0.2, 12, 8), pal.halo(pal.core, 0.3), 0, 0.27, 0.32, 0, 0, 0, false));
  for (let i = -2; i <= 2; i++) {
    if (!up && i === 1) continue;
    const a = i * 0.5;
    const bar = m(box(0.03, 0.42, 0.03), up ? trim : joint, Math.sin(a) * 0.32, 0.27, Math.cos(a) * 0.32);
    if (!up && i === -1) bar.rotation.z = 0.25;
    g.add(bar);
  }
  const handle = m(new THREE.TorusGeometry(0.15, 0.028, 6, 14, Math.PI), up ? trim : joint, 0, 0.6, 0);
  if (!up) handle.rotation.z = 0.35;
  g.add(handle);
  return { object: g, height: 0.6 };
}

// ------------------------------------------------------------------ boxer (Phase 4 draft, kept for before/after)
function boxer(c: HeadCtx): HeadDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('head'), joint = pal.joint(), trim = pal.trim();
  g.add(m(cyl(0.1, 0.12, 0.1, 10), joint, 0, 0.04, 0));
  g.add(m(box(0.58, 0.44, 0.52), armor, 0, 0.3, 0));
  g.add(m(box(0.62, 0.07, 0.62), up ? pal.armor2('head') : pal.armor('roof'), 0, 0.55, 0.04));
  g.add(m(box(0.5, 0.15, 0.04), joint, 0, 0.34, 0.26));
  const eye = pal.glow(up ? pal.core : 0xffb040, up ? 1 : 1.4);
  g.add(m(box(0.15, 0.06, 0.03), eye, 0.12, 0.34, 0.285));
  g.add(m(box(0.15, 0.06, 0.03), up ? eye : joint, -0.12, 0.34, 0.285));
  for (let i = 0; i < 3; i++) g.add(m(box(0.3, 0.025, 0.03), joint, 0, 0.14 + i * 0.045, 0.265));
  for (const sx of [1, -1]) g.add(m(cylX(0.09, 0.06), up ? trim : joint, sx * 0.31, 0.3, -0.02));
  if (!up) {
    g.add(m(cyl(0.012, 0.015, 0.34, 4), joint, 0.22, 0.72, -0.12, 0, 0, -0.5));
    g.add(m(sph(0.025, 6, 4), pal.glow(0xff3020, 2), 0.3, 0.86, -0.12));
  }
  return { object: g, height: 0.59 };
}

/** Head scale per proportion (1:2 = big-head SD, 1:3 = standard SD, primary candidate). */
export const HEAD_SCALE: Record<'sd2' | 'sd3', number> = { sd2: 1.4, sd3: 1.08 };
