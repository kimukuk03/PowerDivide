import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../../robot/rig';
import { bbox, bolts, box, cable, cyl, cylZ, hose, jointX, m, piston, prism, sph, type Palette } from './kit';

/**
 * Phase 5 torso drafts. Coordinates are the rig's `upper` local space (origin = hip, +Z forward,
 * +X = robot's left). Sockets (head / core / shoulders / back) stay exactly at SOCKET_LAYOUT.
 * Torsos are now separate from heads (head = role identification, torso = weight class).
 */

export type TorsoId = 'light' | 'std' | 'heavy';

export interface UpperCtx {
  pal: Palette;
  up: boolean;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function buildTorso(id: TorsoId, c: UpperCtx): THREE.Group {
  if (id === 'light') return lightTorso(c);
  if (id === 'heavy') return heavyTorso(c);
  return stdTorso(c);
}

/** Core gem at SOCKET_LAYOUT.core inside a framed housing. */
function core(c: UpperCtx, g: THREE.Group, r: number, frameW: number) {
  const p = SOCKET_LAYOUT.core;
  g.add(m(bbox(frameW, frameW * 0.9, 0.08, 0.02), c.pal.joint(), p.x, p.y, p.z - 0.01));
  g.add(m(new THREE.TorusGeometry(r + 0.025, 0.022, 6, 18), c.up ? c.pal.trim() : c.pal.inner(), p.x, p.y, p.z + 0.035));
  g.add(m(cylZ(r, 0.1, 18), c.pal.glow(c.pal.core), p.x, p.y, p.z + 0.02));
  if (c.up) g.add(m(sph(r * 1.7, 14, 10), c.pal.halo(c.pal.core, 0.35), p.x, p.y, p.z + 0.06, 0, 0, 0, false));
}

/** Waist: rotary joint + layered abdomen segments. */
function waist(c: UpperCtx, g: THREE.Group, w: number) {
  const { pal } = c;
  g.add(m(cyl(0.2, 0.23, 0.18, 12), pal.joint(), 0, 0.09, 0));
  g.add(m(new THREE.TorusGeometry(0.22, 0.025, 6, 16), pal.inner(), 0, 0.16, 0, Math.PI / 2));
  g.add(m(bbox(w, 0.1, 0.42, 0.025), pal.armor2('abd1'), 0, 0.23, 0.01));
  g.add(m(bbox(w * 1.08, 0.1, 0.44, 0.025), pal.armor('abd2'), 0, 0.33, 0.015));
}

/** Shoulder actuator at the socket (the pivot stays at the socket centre). */
function shoulderActuator(c: UpperCtx, g: THREE.Group, s: THREE.Vector3, r: number) {
  jointX(g, r, 0.18, c.pal.joint(), c.up ? c.pal.trim() : c.pal.inner(), s.x * 0.82, s.y, 0);
}

/** Layered pauldron: base shell + overlapping top plate + front lip, drooping outward. */
function pauldron(c: UpperCtx, g: THREE.Group, s: THREE.Vector3, sx: number, k: number, key: string) {
  const { pal, up } = c;
  const pad = new THREE.Group();
  pad.position.set(s.x * (0.98 + 0.06 * (k - 1)), s.y + 0.2 * k, 0);
  pad.rotation.z = -sx * 0.12;
  pad.add(m(bbox(0.42 * k, 0.28 * k, 0.56 * k, 0.04), pal.armor(key + sx), 0, 0, 0));
  pad.add(m(bbox(0.46 * k, 0.07, 0.6 * k, 0.02), pal.armor2(key + 't' + sx), sx * 0.02, 0.16 * k, 0));
  pad.add(m(prism([[0, 0], [0.08, -0.08], [0.08, 0.06], [0, 0.1]], 0.4 * k), pal.armor2(key + 'f' + sx), 0, -0.02, 0.28 * k));
  pad.add(m(box(0.04, 0.2 * k, 0.5 * k), up ? pal.trim() : pal.inner(), sx * 0.22 * k, -0.02, 0));
  bolts(pad, [[sx * 0.235 * k, 0.06, 0.18 * k], [sx * 0.235 * k, 0.06, -0.18 * k]], pal.trim(), 'x');
  if (up) pad.add(m(box(0.03, 0.04, 0.5 * k), pal.glow(pal.core, 0.6), sx * 0.24 * k, -0.1 * k, 0));
  g.add(pad);
}

/** Lower tier: one pauldron lost -> bare frame, loose cables. */
function lostPauldron(c: UpperCtx, g: THREE.Group, s: THREE.Vector3) {
  const { pal } = c;
  const joint = pal.joint();
  g.add(m(box(0.06, 0.28, 0.06), joint, s.x * 0.95, s.y + 0.2, 0.15));
  g.add(m(box(0.06, 0.28, 0.06), joint, s.x * 0.95, s.y + 0.2, -0.15));
  g.add(m(box(0.38, 0.04, 0.38), joint, s.x * 0.95, s.y + 0.34, 0));
  g.add(hose([V(s.x * 0.6, s.y + 0.28, 0.1), V(s.x * 0.95, s.y + 0.18, 0.12), V(s.x * 1.05, s.y + 0.02, 0.05)], 0.02, pal.glow(0xffa040, 0.6)));
  g.add(cable(V(s.x * 0.7, s.y + 0.3, -0.1), V(s.x * 1.0, s.y + 0.08, -0.12), pal.patch()));
}

// ------------------------------------------------------------------ standard (player default / worker / warden)
function stdTorso(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('torso'), armor2 = pal.armor2('torso'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim();
  waist(c, g, 0.6);
  // chest frame + layered front plates angled outward
  g.add(m(bbox(0.84, 0.52, 0.5, 0.04), inner, 0, 0.66, -0.01));
  for (const sx of [1, -1]) g.add(m(bbox(0.42, 0.36, 0.09, 0.025), armor, sx * 0.21, 0.7, 0.25, 0.06, -sx * 0.16, 0));
  g.add(m(bbox(0.9, 0.16, 0.56, 0.03), armor2, 0, 0.9, 0)); // upper chest / collar plate
  g.add(m(bbox(0.86, 0.48, 0.1, 0.03), armor, 0, 0.66, -0.25)); // back plate
  // side ribs (exposed frame between front and back)
  for (const sx of [1, -1]) for (let i = 0; i < 3; i++) g.add(m(box(0.04, 0.035, 0.36), joint, sx * 0.43, 0.52 + i * 0.1, 0));
  core(c, g, 0.11, 0.32);
  // collar / neck mount
  g.add(m(bbox(0.4, 0.08, 0.34, 0.02), joint, 0, 0.97, 0));
  for (const sx of [1, -1]) {
    const s = sx > 0 ? SOCKET_LAYOUT.armL : SOCKET_LAYOUT.armR;
    shoulderActuator(c, g, s, 0.15);
    if (!up && sx < 0) lostPauldron(c, g, s);
    else pauldron(c, g, s, sx, 1, 'pad');
  }
  // back spine block (behind it sits the back socket)
  g.add(m(bbox(0.3, 0.42, 0.1, 0.02), joint, 0, 0.62, -0.32));
  if (up) {
    g.add(m(box(0.92, 0.02, 0.58), trim, 0, 0.82, 0));
    g.add(m(box(0.03, 0.22, 0.03), pal.glow(pal.core, 0.6), 0.36, 0.7, 0.3));
    g.add(m(box(0.03, 0.22, 0.03), pal.glow(pal.core, 0.6), -0.36, 0.7, 0.3));
  } else {
    // bolted foreign patch plate + hoses from the spine to the chest
    g.add(m(bbox(0.3, 0.24, 0.04, 0.01), pal.armor('patchplate'), -0.22, 0.62, 0.31, 0, 0, 0.12));
    bolts(g, [[-0.33, 0.52, 0.335], [-0.11, 0.55, 0.335], [-0.33, 0.72, 0.335]], trim);
    g.add(hose([V(-0.3, 0.3, -0.2), V(-0.48, 0.45, -0.05), V(-0.42, 0.6, 0.2)], 0.025, pal.patch()));
    g.add(m(box(0.18, 0.06, 0.02), pal.patch(), 0.25, 0.5, 0.3, 0, 0, -0.3));
  }
  return g;
}

// ------------------------------------------------------------------ light (raider / scavenger / sentinel)
function lightTorso(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('ltorso'), armor2 = pal.armor2('ltorso'), joint = pal.joint(), inner = pal.inner(), rod = pal.rod();
  // exposed waist: joint + two struts (no abdomen armour)
  g.add(m(cyl(0.16, 0.2, 0.16, 10), joint, 0, 0.08, 0));
  for (const sx of [1, -1]) g.add(piston(V(sx * 0.12, 0.12, 0), V(sx * 0.18, 0.42, 0.02), joint, rod, 0.035));
  g.add(m(box(0.08, 0.36, 0.08), inner, 0, 0.3, -0.05)); // spine
  // narrow chest cage: frame + small front plate + rib bars
  g.add(m(bbox(0.66, 0.4, 0.42, 0.03), inner, 0, 0.68, -0.02));
  g.add(m(bbox(0.56, 0.24, 0.08, 0.02), armor, 0, 0.8, 0.21));
  for (let i = 0; i < 3; i++) g.add(m(box(0.6, 0.03, 0.04), joint, 0, 0.5 + i * 0.07, 0.19));
  g.add(m(bbox(0.7, 0.1, 0.46, 0.02), armor2, 0, 0.92, -0.01));
  core(c, g, 0.09, 0.24);
  g.add(m(cyl(0.14, 0.16, 0.06, 10), joint, 0, 0.96, 0));
  for (const sx of [1, -1]) {
    const s = sx > 0 ? SOCKET_LAYOUT.armL : SOCKET_LAYOUT.armR;
    // strut from chest to the shoulder actuator (shoulders stay at the standard socket)
    g.add(m(box(0.24, 0.08, 0.12), joint, s.x * 0.62, s.y + 0.04, 0));
    shoulderActuator(c, g, s, 0.13);
    const pad = m(bbox(0.3, 0.16, 0.38, 0.03), pal.armor('lpad' + sx), s.x * 0.98, s.y + 0.15, 0, 0, 0, -sx * 0.2);
    g.add(pad);
  }
  g.add(hose([V(0.1, 0.9, -0.2), V(0.25, 0.7, -0.28), V(0.15, 0.4, -0.15)], 0.02, up ? pal.glow(pal.core, 0.5) : pal.patch()));
  // small back frame for the back socket
  g.add(m(box(0.3, 0.3, 0.06), joint, 0, 0.55, -0.26));
  if (!up) g.add(m(box(0.16, 0.12, 0.02), pal.patch(), 0.15, 0.82, 0.255, 0, 0, 0.3));
  return g;
}

// ------------------------------------------------------------------ heavy (enforcer / juggernaut / guardian)
function heavyTorso(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('htorso'), armor2 = pal.armor2('htorso'), joint = pal.joint(), inner = pal.inner(), trim = pal.trim(), rod = pal.rod();
  waist(c, g, 0.7);
  // armoured skirt plates (front / sides)
  g.add(m(bbox(0.46, 0.24, 0.06, 0.015), armor2, 0, 0.02, 0.27, -0.22));
  for (const sx of [1, -1]) g.add(m(bbox(0.06, 0.24, 0.38, 0.015), armor, sx * 0.36, 0.04, 0, 0, 0, sx * 0.2));
  // big chest + sloped prow + back
  g.add(m(bbox(1.02, 0.58, 0.62, 0.05), armor, 0, 0.64, -0.02));
  g.add(m(prism([[0, 0], [0.12, 0.06], [0.12, 0.34], [0, 0.42]], 0.86), armor2, 0, 0.48, 0.28));
  g.add(m(bbox(1.06, 0.14, 0.66, 0.03), armor2, 0, 0.94, -0.02));
  // high neck collar (stacked rings around the head socket)
  g.add(m(cyl(0.3, 0.34, 0.1, 8), joint, 0, 1.0, 0, 0, Math.PI / 8));
  // chest vents
  for (const sx of [1, -1]) for (let i = 0; i < 3; i++) g.add(m(box(0.16, 0.025, 0.04), inner, sx * 0.3, 0.72 - i * 0.06, 0.29));
  core(c, g, 0.12, 0.34);
  for (const sx of [1, -1]) {
    const s = sx > 0 ? SOCKET_LAYOUT.armL : SOCKET_LAYOUT.armR;
    shoulderActuator(c, g, s, 0.18);
    pauldron(c, g, s, sx, 1.3, 'hpad');
    // shoulder hydraulics from the chest side up into the pauldron
    g.add(piston(V(s.x * 0.48, 0.5, -0.22), V(s.x * 0.86, s.y + 0.16, -0.2), joint, rod, 0.04));
  }
  // back: reinforced spine + exhaust stubs
  g.add(m(bbox(0.42, 0.5, 0.12, 0.03), joint, 0, 0.62, -0.36));
  for (const sx of [1, -1]) g.add(m(cyl(0.05, 0.06, 0.22, 8), up ? trim : joint, sx * 0.3, 1.02, -0.26));
  if (up) {
    g.add(m(box(1.04, 0.02, 0.64), trim, 0, 0.36, -0.02));
    g.add(m(box(0.6, 0.03, 0.02), pal.glow(pal.core, 0.6), 0, 0.88, 0.31));
  } else {
    g.add(m(bbox(0.34, 0.26, 0.04, 0.01), pal.armor('hpatch'), 0.26, 0.6, 0.32, 0, 0, -0.1));
    bolts(g, [[0.12, 0.5, 0.345], [0.4, 0.52, 0.345], [0.12, 0.7, 0.345], [0.4, 0.72, 0.345]], trim);
    g.add(hose([V(-0.4, 0.3, 0.1), V(-0.56, 0.5, 0.2), V(-0.45, 0.8, 0.3)], 0.03, pal.patch()));
  }
  return g;
}

