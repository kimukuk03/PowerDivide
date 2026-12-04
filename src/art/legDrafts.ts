import * as THREE from 'three';
import { bbox, box, cable, cyl, cylX, hose, jointX, m, piston, prism, sph, type Palette } from './kit';

/**
 * Leg / chassis drafts. Same convention as src/robot/legModels.ts:
 * origin = ground centre under the robot, forward +Z, robot's left +X, `hipHeight` = where the
 * upper body sits. Each silhouette is meant to read differently from the quarter-view camera.
 */

export type LegsId = 'biped' | 'tracked' | 'wheeled' | 'thruster';
export type Proportion = 'sd2' | 'sd3';

export interface LegsDraft {
  object: THREE.Group;
  hipHeight: number;
  /** Idle animation; returns vertical body bob (m). */
  animate?: (t: number) => number;
}

interface Ctx { pal: Palette; up: boolean; prop: Proportion }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function buildLegs(id: LegsId, pal: Palette, prop: Proportion): LegsDraft {
  const c: Ctx = { pal, up: pal.tier === 'upper', prop };
  switch (id) {
    case 'biped': return biped(c);
    case 'tracked': return tracked(c);
    case 'wheeled': return wheeled(c);
    case 'thruster': return thruster(c);
  }
}

/** Biped hip height per proportion: the SD 1:2 body is mostly made shorter here. */
export const BIPED_HIP: Record<Proportion, number> = { sd2: 0.7, sd3: 0.95 };

function biped(c: Ctx): LegsDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const h = BIPED_HIP[c.prop];
  const joint = pal.joint(), inner = pal.inner(), trim = pal.trim(), rod = pal.rod();
  // pelvis block + crotch armour
  g.add(m(bbox(0.56, 0.2, 0.38, 0.03), joint, 0, h, 0));
  g.add(m(prism([[0, 0.08], [0.06, 0.05], [0.04, -0.14], [0, -0.16]], 0.24), pal.armor2('crotch'), 0, h, 0.18));
  const reach = h - 0.05;
  const T = (reach - 0.2) * 0.45, S = (reach - 0.2) * 0.55;
  for (const sx of [1, -1]) {
    const leg = new THREE.Group();
    leg.position.set(sx * 0.27, reach, 0);
    const armor = pal.armor('leg' + sx), armor2 = pal.armor2('leg' + sx);
    jointX(leg, 0.11, 0.18, joint, up ? trim : inner, 0, 0, 0); // hip hinge
    // thigh: frame bone + armour shell + layered front plate
    leg.add(m(box(0.11, T, 0.11), inner, 0, -T / 2, 0));
    leg.add(m(bbox(0.22, T * 0.78, 0.26, 0.03), armor, 0, -T * 0.48, 0.01));
    leg.add(m(bbox(0.16, T * 0.55, 0.04, 0.012), armor2, 0, -T * 0.45, 0.15));
    // knee hinge + knee pad
    jointX(leg, 0.11, 0.24, joint, up ? trim : inner, 0, -T, 0);
    leg.add(m(prism([[0, -0.1], [0.08, -0.05], [0.08, 0.1], [0, 0.13]], 0.24), armor2, 0, -T, 0.09));
    // chunky SD shin (widens toward the ankle) + front shin plate + calf piston
    leg.add(m(cyl(0.16, 0.2, S, 4).rotateY(Math.PI / 4), armor, 0, -T - S / 2, 0));
    leg.add(m(bbox(0.2, S * 0.62, 0.05, 0.012), armor2, 0, -T - S * 0.45, 0.17, -0.1));
    leg.add(piston(V(0, -T - 0.02, -0.13), V(0, -T - S + 0.04, -0.2), joint, rod, 0.035));
    // ankle + layered foot: sole, upper, sloped toe cap, heel block
    leg.add(m(cylX(0.08, 0.2, 10), joint, 0, -reach + 0.17, 0));
    leg.add(m(bbox(0.36, 0.07, 0.6, 0.02), inner, 0, -reach + 0.035, 0.08));
    leg.add(m(bbox(0.32, 0.1, 0.4, 0.025), armor2, 0, -reach + 0.11, 0.04));
    leg.add(m(prism([[0, 0], [0.16, 0], [0.16, 0.04], [0, 0.13]], 0.32), armor, 0, -reach + 0.07, 0.22));
    leg.add(m(bbox(0.24, 0.12, 0.12, 0.02), joint, 0, -reach + 0.1, -0.2));
    if (up) {
      leg.add(m(box(0.3, 0.025, 0.04), trim, 0, -reach + 0.2, 0.36));
      leg.add(m(bbox(0.05, T * 0.85, 0.3, 0.012), armor2, sx * 0.14, -T / 2, 0));
      leg.add(m(box(0.04, 0.12, 0.04), pal.glow(pal.core, 0.7), sx * 0.19, -T - S * 0.4, 0.12));
    } else if (sx < 0) {
      // salvaged right leg: exposed hose + wrong-colour shin plate
      leg.add(hose([V(0.06, -T + 0.05, -0.15), V(0.12, -T - S * 0.4, -0.2), V(0.06, -T - S * 0.85, -0.22)], 0.018, pal.patch()));
      leg.add(m(bbox(0.2, S * 0.4, 0.05, 0.012), pal.armor('foreignshin'), 0.02, -T - S * 0.35, 0.18, -0.1, 0, 0.08));
    } else {
      leg.add(m(box(0.12, 0.1, 0.03), pal.patch(), 0.05, -T - S * 0.4, 0.19, 0, 0, 0.3));
    }
    g.add(leg);
  }
  return { object: g, hipHeight: h };
}

function tracked(c: Ctx): LegsDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const h = 0.75;
  const R = 0.27, L = 1.0, W = 0.34, X = 0.5;
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.95, metalness: 0.1 });
  const plate = new THREE.MeshStandardMaterial({ color: up ? 0x2a2c30 : 0x3a3530, roughness: 0.7, metalness: 0.5 });
  const joint = pal.joint();
  g.add(m(bbox(0.64, 0.32, 0.9, 0.04), pal.armor('hull'), 0, 0.5, 0));
  for (const sx of [1, -1]) for (const z of [0.3, -0.3]) g.add(piston(V(sx * 0.3, 0.62, z), V(sx * 0.42, 0.3, z * 1.1), joint, pal.rod(), 0.03));
  g.add(m(box(0.56, 0.12, 0.4), joint, 0, h - 0.04, 0));
  // front headlight / tow block
  g.add(m(box(0.4, 0.14, 0.1), up ? pal.trim() : joint, 0, 0.42, 0.48));
  g.add(m(box(0.14, 0.06, 0.03), pal.glow(up ? pal.core : 0xffc060), 0.12, 0.45, 0.535));
  for (const sx of [1, -1]) {
    const t = new THREE.Group();
    t.position.x = sx * X;
    g.add(t);
    t.add(m(box(W, 2 * R - 0.04, L), rubber, 0, R, 0));
    for (const z of [L / 2, -L / 2]) t.add(m(cylX(R - 0.02, W), rubber, 0, R, z));
    // tread plates on top and bottom runs
    const n = 7;
    for (let i = 0; i < n; i++) {
      if (!up && sx < 0 && (i === 2 || i === 5)) continue; // lower: missing plates
      const z = -L / 2 + (i + 0.5) * (L / n);
      t.add(m(box(W + 0.03, 0.05, L / n * 0.6), plate, 0, 2 * R, z));
      t.add(m(box(W + 0.03, 0.05, L / n * 0.6), plate, 0, 0.01, z));
    }
    for (const z of [-L / 2, 0, L / 2]) {
      if (!up && sx > 0 && z === 0) continue; // lower: lost hub cap
      t.add(m(cylX(0.15, 0.05, 8), up ? pal.trim() : pal.armor2('hub'), sx * (W / 2 + 0.02), R, z));
    }
    if (up) {
      // armoured side skirts over the top half of the track
      t.add(m(box(0.06, 0.3, L + 0.3), pal.armor('skirt'), sx * (W / 2 + 0.06), R + 0.16, 0));
      t.add(m(box(0.07, 0.04, L + 0.3), pal.trim(), sx * (W / 2 + 0.065), R + 0.02, 0));
      t.add(m(box(W + 0.12, 0.05, L + 0.3), pal.armor2('fender'), 0, 2 * R + 0.06, 0));
    }
  }
  if (!up) {
    g.add(m(box(0.24, 0.16, 0.03), pal.patch(), -0.15, 0.52, 0.455, 0, 0, 0.2));
    g.add(cable(V(0.2, 0.65, -0.4), V(0.4, 0.55, -0.5), pal.glow(0xffa040, 0.6)));
    g.add(m(cyl(0.05, 0.06, 0.3, 6), joint, -0.18, 0.75, -0.38)); // exhaust stack
  } else {
    for (const sx of [1, -1]) g.add(m(cyl(0.05, 0.06, 0.26, 8), pal.trim(), sx * 0.18, 0.78, -0.38));
  }
  return { object: g, hipHeight: h };
}

function wheeled(c: Ctx): LegsDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const h = 0.88;
  const R = 0.42;
  const tyre = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.95, metalness: 0.05 });
  const joint = pal.joint();
  g.add(m(bbox(0.6, 0.22, 0.42, 0.03), pal.armor('whip'), 0, h, 0));
  for (const sx of [1, -1]) {
    // wheel-leg strut from hip down to the axle
    g.add(m(bbox(0.14, h - R + 0.06, 0.2, 0.02), pal.armor('strut' + sx), sx * 0.34, (h + R) / 2, 0));
    g.add(piston(V(sx * 0.3, h - 0.05, -0.14), V(sx * 0.45, R + 0.05, -0.12), joint, pal.rod(), 0.03));
    const w = new THREE.Group();
    w.position.set(sx * 0.55, R, 0);
    if (!up && sx < 0) w.rotation.z = 0.08; // lower: bent axle (camber)
    w.add(m(cylX(R, 0.24, 20), tyre, 0, 0, 0));
    // tread blocks around the tyre
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      w.add(m(box(0.26, 0.06, 0.1), tyre, 0, Math.sin(a) * R, Math.cos(a) * R, a));
    }
    w.add(m(cylX(0.24, 0.26, 16), up ? pal.trim() : pal.armor2('hub' + sx), 0, 0, 0));
    for (let i = 0; i < 3; i++) w.add(m(box(0.28, 0.36, 0.05), joint, 0, 0, 0, (i / 3) * Math.PI));
    g.add(w);
    if (up) {
      // fender arcs over the wheels
      g.add(m(new THREE.CylinderGeometry(R + 0.1, R + 0.1, 0.3, 16, 1, true, -Math.PI / 2.2, Math.PI / 1.1).rotateZ(Math.PI / 2), pal.armor('fender'), sx * 0.55, R, 0));
      g.add(m(box(0.04, 0.04, 0.4), pal.glow(pal.core, 0.7), sx * 0.72, R + 0.42, 0));
    }
  }
  // rear stabiliser caster
  g.add(m(box(0.1, 0.08, 0.5), joint, 0, 0.32, -0.38, 0.5));
  g.add(m(cylX(0.12, 0.1, 10), tyre, 0, 0.12, -0.6));
  // front bumper + headlight
  g.add(m(box(0.5, 0.1, 0.08), up ? pal.trim() : joint, 0, 0.66, 0.26));
  g.add(m(box(0.2, 0.06, 0.03), pal.glow(up ? pal.core : 0xffc060), 0, 0.72, 0.3));
  if (!up) g.add(m(box(0.18, 0.12, 0.03), pal.patch(), 0.15, 0.9, 0.215, 0, 0, -0.25));
  return { object: g, hipHeight: h };
}

function thruster(c: Ctx): LegsDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const h = 0.95;
  const joint = pal.joint();
  const hover = new THREE.Group();
  g.add(hover);
  hover.add(m(cyl(0.32, 0.36, 0.14, 16), joint, 0, h - 0.03, 0));
  const skirt = m(cyl(0.52, 0.3, 0.44, up ? 8 : 7), pal.armor('skirt'), 0, 0.66, 0);
  if (!up) skirt.rotation.z = 0.05;
  hover.add(skirt);
  hover.add(m(new THREE.TorusGeometry(0.31, 0.04, 6, 18), pal.glow(up ? 0x60d0ff : 0xff9030, 0.8), 0, 0.44, 0, Math.PI / 2));
  // side fins (stabilisers)
  for (const sx of [1, -1]) {
    hover.add(m(box(0.34, 0.06, 0.4), pal.armor2('fin' + sx), sx * 0.58, 0.62, -0.05, 0, 0, -sx * 0.4));
  }
  hover.add(m(box(0.08, 0.3, 0.36), pal.armor2('rfin'), 0, 0.72, -0.48, 0.3));
  // nozzles + flames
  const flameColor = up ? 0x60d0ff : 0xff9030;
  const flames: THREE.Mesh[] = [];
  const nozzles: [number, number][] = [[0, 0.16], [0.16, -0.1], [-0.16, -0.1]];
  nozzles.forEach(([x, z], i) => {
    hover.add(m(cyl(0.08, 0.11, 0.16, 10), up ? pal.trim() : joint, x, 0.38, z));
    if (!up && i === 2) return; // lower: dead nozzle
    const fl = m(new THREE.ConeGeometry(0.08, 1, 8, 1, true).rotateX(Math.PI).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ color: flameColor, transparent: true, opacity: up ? 0.85 : 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
      x, 0.3, z, 0, 0, 0, false);
    fl.scale.y = up ? 0.3 : 0.18;
    hover.add(fl);
    flames.push(fl);
  });
  if (up) hover.add(m(sph(0.3, 12, 8), pal.halo(flameColor, 0.25), 0, 0.22, 0, 0, 0, 0, false));
  else hover.add(m(box(0.2, 0.14, 0.03), pal.patch(), 0.22, 0.7, 0.4, 0, 0.5, 0.1));
  // ground shadow / hover wash ring (not part of the hovering body)
  const wash = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.55, 24), new THREE.MeshBasicMaterial({ color: flameColor, transparent: true, opacity: up ? 0.22 : 0.1, depthWrite: false }));
  wash.rotation.x = -Math.PI / 2;
  wash.position.y = 0.02;
  g.add(wash);
  return {
    object: g, hipHeight: h,
    animate(t) {
      const bob = Math.sin(t * 2.2) * 0.04;
      hover.position.y = bob;
      flames.forEach((f, i) => { f.scale.y = (up ? 0.28 : 0.16) + Math.abs(Math.sin(t * 23 + i * 2)) * (up ? 0.08 : 0.06); });
      return bob;
    },
  };
}
