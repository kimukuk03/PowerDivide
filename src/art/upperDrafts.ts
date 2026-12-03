import * as THREE from 'three';
import { SOCKET_LAYOUT } from '../robot/rig';
import { box, cable, cyl, cylX, cylZ, m, sph, type Palette } from './kit';

/**
 * Torso + head drafts. Coordinates are the rig's `upper` local space (origin = hip, +Z forward,
 * +X = robot's left). Sockets (head / core / shoulders / back) stay exactly at SOCKET_LAYOUT.
 */

export type HeadDesign = 'boxer' | 'lantern';

export interface UpperCtx {
  pal: Palette;
  up: boolean;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ================================================================== torsos
export function buildTorso(design: HeadDesign, c: UpperCtx): THREE.Group {
  return design === 'boxer' ? boxerTorso(c) : lanternTorso(c);
}

/** Core gem at SOCKET_LAYOUT.core (shared by both designs). */
function coreGem(c: UpperCtx, g: THREE.Group, r: number) {
  const p = SOCKET_LAYOUT.core;
  const core = m(cylZ(r, 0.1, 18), c.pal.glow(c.pal.core), p.x, p.y, p.z + 0.02);
  g.add(core);
  if (c.up) g.add(m(sph(r * 1.7, 14, 10), c.pal.halo(c.pal.core, 0.35), p.x, p.y, p.z + 0.06, 0, 0, 0, false));
}

function boxerTorso(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('torso'), armor2 = pal.armor2('torso'), joint = pal.joint(), trim = pal.trim();
  g.add(m(box(0.55, 0.26, 0.4), joint, 0, 0.1, 0)); // waist
  g.add(m(box(0.8, 0.22, 0.5), armor2, 0, 0.27, 0)); // abdomen
  g.add(m(box(1.0, 0.6, 0.6), armor, 0, 0.62, 0)); // chest block
  g.add(m(box(0.5, 0.1, 0.42), joint, 0, 0.95, 0)); // collar
  // core housing (square frame around the gem)
  const cp = SOCKET_LAYOUT.core;
  g.add(m(box(0.38, 0.34, 0.06), joint, 0, cp.y, 0.3));
  coreGem(c, g, 0.12);
  // chest vents
  for (const sx of [1, -1]) for (let i = 0; i < 3; i++) g.add(m(box(0.06, 0.16, 0.03), joint, sx * (0.24 + i * 0.09), 0.78, 0.305));
  // shoulder blocks: big SD pauldrons sitting over the arm sockets (socket stays the joint)
  for (const sx of [1, -1]) {
    const s = sx > 0 ? SOCKET_LAYOUT.armL : SOCKET_LAYOUT.armR;
    const missing = !up && sx < 0; // lower tier: right pauldron lost -> bare frame
    if (missing) {
      g.add(m(box(0.08, 0.3, 0.08), joint, s.x * 0.95, s.y + 0.2, 0.15));
      g.add(m(box(0.08, 0.3, 0.08), joint, s.x * 0.95, s.y + 0.2, -0.15));
      g.add(m(box(0.42, 0.05, 0.42), joint, s.x * 0.95, s.y + 0.35, 0));
      g.add(cable(V(s.x * 0.7, s.y + 0.25, 0.1), V(s.x * 1.05, s.y + 0.05, 0.05), pal.glow(0xffa040, 0.6)));
      g.add(cable(V(s.x * 0.7, s.y + 0.3, -0.1), V(s.x * 1.0, s.y + 0.08, -0.12), pal.patch()));
      continue;
    }
    const padMat = pal.armor('pad' + sx);
    const pad = m(box(0.46, 0.36, 0.62), padMat, s.x * 1.02, s.y + 0.2, 0);
    if (!up) pad.rotation.set(0.08, 0, 0.12 * sx);
    g.add(pad);
    g.add(m(box(0.48, 0.06, 0.64), up ? trim : joint, s.x * 1.02, s.y + 0.03, 0));
    if (up) {
      g.add(m(box(0.5, 0.08, 0.66), armor2, s.x * 1.02, s.y + 0.42, 0));
      g.add(m(box(0.04, 0.3, 0.5), pal.glow(pal.core, 0.6), s.x * 1.25, s.y + 0.2, 0));
    }
  }
  if (up) {
    g.add(m(box(1.04, 0.14, 0.64), armor2, 0, 0.86, 0)); // chest band
    g.add(m(box(1.06, 0.03, 0.66), trim, 0, 0.32, 0));
    // skirt plates front / back
    g.add(m(box(0.5, 0.24, 0.06), armor2, 0, 0.0, 0.26, -0.25));
    g.add(m(box(0.5, 0.24, 0.06), armor, 0, 0.0, -0.26, 0.25));
    for (const sx of [1, -1]) g.add(m(box(0.06, 0.24, 0.36), armor, sx * 0.34, 0.02, 0, 0, 0, sx * 0.2));
  } else {
    // bolted patch plate from another robot + rust
    g.add(m(box(0.34, 0.28, 0.04), pal.armor('patchplate'), 0.24, 0.5, 0.31, 0, 0, 0.12));
    for (const [x, y] of [[0.12, 0.38], [0.36, 0.42], [0.12, 0.6], [0.36, 0.64]]) g.add(m(cylZ(0.025, 0.05, 6), pal.trim(), x, y, 0.33));
    g.add(m(box(0.22, 0.14, 0.02), pal.patch(), -0.28, 0.45, 0.305, 0, 0, -0.2));
    g.add(cable(V(-0.2, 0.18, 0.2), V(-0.38, 0.4, 0.28), joint));
  }
  return g;
}

function lanternTorso(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('ltorso'), armor2 = pal.armor2('ltorso'), joint = pal.joint(), trim = pal.trim();
  g.add(m(cyl(0.26, 0.3, 0.26, 14), joint, 0, 0.1, 0)); // waist
  const barrel = m(cyl(0.5, 0.44, 0.74, 20), armor, 0, 0.6, 0);
  barrel.scale.z = 0.72;
  g.add(barrel);
  for (const y of [0.3, 0.9]) {
    const r = m(new THREE.TorusGeometry(0.48, 0.045, 6, 24), up ? trim : armor2, 0, y, 0, Math.PI / 2);
    r.scale.y = 0.72; // torus lies in XY before rotation; after rotateX its Y-scale squashes Z
    g.add(r);
  }
  // round core window
  const cp = SOCKET_LAYOUT.core;
  const ring = m(new THREE.TorusGeometry(0.17, 0.04, 8, 20), up ? trim : joint, 0, cp.y, cp.z + 0.04);
  g.add(ring);
  coreGem(c, g, 0.14);
  g.add(m(cyl(0.3, 0.34, 0.08, 16), joint, 0, 0.98, 0)); // neck ring
  // dome pauldrons
  for (const sx of [1, -1]) {
    const s = sx > 0 ? SOCKET_LAYOUT.armL : SOCKET_LAYOUT.armR;
    if (!up && sx < 0) {
      // mismatched: a square pad bolted on where the dome was lost
      g.add(m(box(0.44, 0.3, 0.5), pal.armor('foreignpad'), s.x * 1.02, s.y + 0.2, 0, 0.1, 0, -0.15));
      g.add(m(box(0.1, 0.2, 0.1), joint, s.x * 0.85, s.y + 0.1, 0));
      continue;
    }
    const dome = m(new THREE.SphereGeometry(0.34, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), pal.armor('dome' + sx), s.x * 1.02, s.y + 0.1, 0);
    dome.scale.set(1, 0.9, 1.05);
    g.add(dome);
    g.add(m(new THREE.TorusGeometry(0.33, 0.04, 6, 20), up ? trim : joint, s.x * 1.02, s.y + 0.1, 0, Math.PI / 2));
    if (up) g.add(m(box(0.05, 0.05, 0.6), pal.glow(pal.core, 0.7), s.x * 1.02, s.y + 0.43, 0));
  }
  if (up) {
    // glowing seam lines on the barrel
    for (const a of [-0.9, 0.9]) {
      g.add(m(box(0.03, 0.4, 0.03), pal.glow(pal.core, 0.6), Math.sin(a) * 0.47, 0.6, Math.cos(a) * 0.34));
    }
    g.add(m(box(0.54, 0.22, 0.06), armor2, 0, 0.0, 0.24, -0.3));
  } else {
    // straps holding the dented barrel together + rust
    for (const y of [0.5, 0.72]) {
      const strap = m(new THREE.TorusGeometry(0.5, 0.025, 4, 20), joint, 0, y, 0, Math.PI / 2 + 0.05);
      strap.scale.y = 0.73;
      g.add(strap);
    }
    g.add(m(box(0.2, 0.18, 0.05), pal.patch(), 0.28, 0.75, 0.27, 0, 0.5, 0.3));
    g.add(cable(V(0.18, 0.25, 0.25), V(0.34, 0.12, 0.1), pal.glow(0xffa040, 0.6)));
  }
  return g;
}

// ================================================================== heads
/** Built at "unit" size (about 0.55 tall). The caller scales it for the proportion. */
export function buildHead(design: HeadDesign, c: UpperCtx): THREE.Group {
  return design === 'boxer' ? boxerHead(c) : lanternHead(c);
}

function boxerHead(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('head'), joint = pal.joint(), trim = pal.trim();
  g.add(m(cyl(0.1, 0.12, 0.1, 10), joint, 0, 0.04, 0));
  g.add(m(box(0.58, 0.44, 0.52), armor, 0, 0.3, 0));
  // cab roof overhang (forward peak shades the visor)
  g.add(m(box(0.62, 0.07, 0.62), up ? pal.armor2('head') : pal.armor('roof'), 0, 0.55, 0.04));
  // recessed visor band + twin eye bars
  g.add(m(box(0.5, 0.15, 0.04), joint, 0, 0.34, 0.26));
  const eye = pal.glow(up ? pal.core : 0xffb040, up ? 1 : 1.4);
  g.add(m(box(0.15, 0.06, 0.03), eye, 0.12, 0.34, 0.285));
  g.add(m(box(0.15, 0.06, 0.03), up ? eye : joint, -0.12, 0.34, 0.285)); // lower: right eye dead
  // chin grill
  for (let i = 0; i < 3; i++) g.add(m(box(0.3, 0.025, 0.03), joint, 0, 0.14 + i * 0.045, 0.265));
  // ear bolts
  for (const sx of [1, -1]) g.add(m(cylX(0.09, 0.06), up ? trim : joint, sx * 0.31, 0.3, -0.02));
  if (up) {
    // horizontal sensor bar on the roof (no fins / crests)
    g.add(m(box(0.42, 0.06, 0.12), trim, 0, 0.62, -0.02));
    g.add(m(box(0.36, 0.03, 0.02), pal.glow(pal.core), 0, 0.62, 0.045));
    for (const sx of [1, -1]) g.add(m(box(0.06, 0.2, 0.3), pal.armor2('head'), sx * 0.31, 0.18, 0.12));
    g.add(m(box(0.64, 0.02, 0.64), trim, 0, 0.515, 0.04));
  } else {
    // bent single antenna, tape across the brow, dent
    const ant = m(cyl(0.012, 0.015, 0.34, 4), joint, 0.22, 0.72, -0.12, 0, 0, -0.5);
    g.add(ant);
    g.add(m(sph(0.025, 6, 4), pal.glow(0xff3020, 2), 0.3, 0.86, -0.12));
    g.add(m(box(0.34, 0.06, 0.02), pal.patch(), -0.1, 0.45, 0.262, 0, 0, 0.15));
    g.add(m(box(0.16, 0.12, 0.04), pal.armor('dent'), 0.2, 0.18, 0.25, 0.2, 0.3, 0.1));
  }
  return g;
}

function lanternHead(c: UpperCtx) {
  const g = new THREE.Group();
  const { pal, up } = c;
  const armor = pal.armor('lhead'), joint = pal.joint(), trim = pal.trim();
  g.add(m(cyl(0.1, 0.12, 0.1, 10), joint, 0, 0.04, 0));
  g.add(m(cyl(0.27, 0.29, 0.34, 18), armor, 0, 0.25, 0));
  g.add(m(new THREE.TorusGeometry(0.285, 0.035, 6, 20), up ? trim : joint, 0, 0.09, 0, Math.PI / 2));
  // top cap
  if (up) {
    g.add(m(new THREE.SphereGeometry(0.27, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), pal.armor2('lhead'), 0, 0.42, 0));
  } else {
    const cap = m(new THREE.SphereGeometry(0.27, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), pal.armor('lcap'), 0.02, 0.41, 0, 0, 0, 0.08);
    cap.scale.y = 0.8;
    g.add(cap);
  }
  // big round lens
  const lensMat = pal.glow(up ? pal.core : 0xffc060, up ? 1 : 1.2);
  g.add(m(cylZ(0.13, 0.06, 18), lensMat, 0, 0.27, 0.27));
  g.add(m(new THREE.TorusGeometry(0.145, 0.03, 8, 20), up ? trim : joint, 0, 0.27, 0.29));
  if (up) g.add(m(sph(0.2, 12, 8), pal.halo(pal.core, 0.3), 0, 0.27, 0.32, 0, 0, 0, false));
  // lantern cage bars across the front
  for (let i = -2; i <= 2; i++) {
    if (!up && i === 1) continue; // lower: missing bar
    const a = i * 0.5;
    const bar = m(box(0.03, 0.42, 0.03), up ? trim : joint, Math.sin(a) * 0.32, 0.27, Math.cos(a) * 0.32);
    if (!up && i === -1) bar.rotation.z = 0.25; // bent
    g.add(bar);
  }
  // carry handle on top (the lantern motif)
  const handle = m(new THREE.TorusGeometry(0.15, 0.028, 6, 14, Math.PI), up ? trim : joint, 0, 0.6, 0);
  if (!up) handle.rotation.z = 0.35;
  g.add(handle);
  if (!up) g.add(m(box(0.14, 0.1, 0.03), pal.patch(), -0.2, 0.2, 0.19, 0, -0.7, 0));
  return g;
}

/** Head scale per proportion (see notes: 1:2 = head about 1/3 of total height on biped legs). */
export const HEAD_SCALE: Record<'sd2' | 'sd3', number> = { sd2: 1.35, sd3: 1.05 };
/** Head block height at unit scale (neck to roof / cap, without antenna or handle), for the ratio readout. */
export const HEAD_UNIT_HEIGHT: Record<HeadDesign, number> = { boxer: 0.59, lantern: 0.69 };
