import * as THREE from 'three';
import { box, cable, cyl, cylX, cylZ, m, node, sph, type Palette } from './kit';

/**
 * Arm / weapon drafts. Same convention as src/robot/partModels.ts:
 * origin = shoulder joint (socket pivot), the arm extends along -Y, `muzzle` = projectile spawn,
 * `tip` = striking end. Weapon identity colours match the in-game parts so roles stay readable.
 */

export type ArmId = 'basic' | 'hammer' | 'gun' | 'laser' | 'blaster' | 'scrap' | 'shield';

export interface ArmDraft {
  object: THREE.Group;
  tip: THREE.Object3D;
  muzzle?: THREE.Object3D;
  /** Held item node (scrap plate), for the socket overlay. */
  held?: THREE.Object3D;
  /** Called every frame with the pivot angle (shield plate follows guard pose like the game). */
  update?: (pivotAngle: number) => void;
}

interface Ctx { pal: Palette; up: boolean; side: 1 | -1 }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Game weapon accent colours (src/config/parts.ts) so each weapon keeps its colour code. */
export const WEAPON_COLOR: Record<ArmId, number> = {
  basic: 0x8a8f96, hammer: 0xf2b630, gun: 0x40d0ff, laser: 0xff3a6a, blaster: 0xb060ff, scrap: 0x8a5a30, shield: 0x50ffd0,
};

export function buildArm(id: ArmId, pal: Palette, side: 1 | -1): ArmDraft {
  const c: Ctx = { pal, up: pal.tier === 'upper', side };
  switch (id) {
    case 'basic': return basic(c);
    case 'hammer': return hammer(c);
    case 'gun': return gun(c);
    case 'laser': return laser(c);
    case 'blaster': return blaster(c);
    case 'scrap': return scrap(c);
    case 'shield': return shield(c);
  }
}

/** Shoulder ball + upper arm + elbow, shared by most arms. Returns the elbow y. */
function upperArm(c: Ctx, g: THREE.Group, mod: string, thick = 1) {
  const joint = c.pal.joint();
  g.add(m(sph(0.17 * thick, 12, 8), joint, 0, 0, 0));
  g.add(m(cyl(0.12 * thick, 0.105 * thick, 0.42, 10), c.pal.armor(mod + 'u' + c.side), 0, -0.25, 0));
  g.add(m(sph(0.13 * thick, 10, 8), joint, 0, -0.5, 0));
  if (!c.up) g.add(cable(V(0.1 * c.side, -0.05, -0.08), V(0.09 * c.side, -0.48, -0.1), c.pal.patch()));
  return -0.5;
}

function fist(c: Ctx, g: THREE.Group, y: number, mod: string) {
  const joint = c.pal.joint();
  g.add(m(box(0.32, 0.24, 0.32), c.pal.armor(mod + 'hand' + c.side), 0, y, 0));
  for (let i = -1; i <= 1; i++) g.add(m(box(0.08, 0.16, 0.09), joint, i * 0.1, y - 0.18, 0.08));
  g.add(m(box(0.08, 0.14, 0.09), joint, -c.side * 0.17, y - 0.08, 0.12, 0, 0, -c.side * 0.3)); // thumb (inner side)
}

function basic(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  upperArm(c, g, 'basic');
  g.add(m(box(0.24, 0.4, 0.24), c.pal.armor('basicf' + c.side), 0, -0.74, 0));
  if (c.up) {
    g.add(m(box(0.06, 0.36, 0.28), c.pal.armor2('guard'), c.side * 0.15, -0.74, 0));
    g.add(m(box(0.27, 0.03, 0.27), c.pal.trim(), 0, -0.56, 0));
  } else {
    g.add(m(box(0.1, 0.12, 0.02), c.pal.patch(), 0.04, -0.7, 0.125, 0, 0, 0.4));
  }
  fist(c, g, -1.05, 'basic');
  const tip = node(0, -1.25, 0);
  g.add(tip);
  return { object: g, tip };
}

function hammer(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const hz = pal.glow(WEAPON_COLOR.hammer, up ? 0.35 : 0.5);
  const hazard = new THREE.MeshStandardMaterial({ color: WEAPON_COLOR.hammer, roughness: up ? 0.4 : 0.85, metalness: 0.3, emissive: WEAPON_COLOR.hammer, emissiveIntensity: up ? 0.25 : 0.05 });
  const joint = pal.joint();
  g.add(m(sph(0.22, 12, 8), joint, 0, 0, 0));
  g.add(m(box(0.34, 0.46, 0.34), pal.armor('hamu' + c.side), 0, -0.28, 0));
  // twin hydraulic rams
  for (const sx of [1, -1]) g.add(m(cyl(0.055, 0.055, 0.55, 8), hz, sx * 0.13, -0.74, 0));
  g.add(m(box(0.22, 0.55, 0.22), joint, 0, -0.74, 0));
  // crusher head: wide block across X with a toothed striking face (-Y)
  const headMat = up ? pal.armor2('hamhead') : pal.armor('hamhead' + c.side);
  if (up) {
    g.add(m(box(1.05, 0.5, 0.62), headMat, 0, -1.25, 0));
    g.add(m(box(1.1, 0.08, 0.66), pal.trim(), 0, -1.02, 0));
    g.add(m(box(0.7, 0.14, 0.64), hazard, 0, -1.25, 0.0));
    for (const sx of [1, -1]) g.add(m(box(0.08, 0.3, 0.05), hz, sx * 0.4, -1.22, 0.32));
  } else {
    // salvaged engine block: two uneven chunks bolted together
    g.add(m(box(0.62, 0.5, 0.58), headMat, 0.16, -1.25, 0, 0, 0, 0.05));
    g.add(m(box(0.42, 0.42, 0.5), pal.armor('hamhead2'), -0.36, -1.27, 0.02, 0, 0, -0.08));
    g.add(m(box(0.5, 0.1, 0.6), hazard, 0.16, -1.1, 0));
    g.add(m(box(0.18, 0.16, 0.03), pal.patch(), -0.3, -1.2, 0.27));
  }
  // teeth
  for (let i = -2; i <= 2; i++) {
    if (!up && i === 1) continue;
    g.add(m(new THREE.ConeGeometry(0.09, 0.18, 4).rotateX(Math.PI), joint, i * 0.2, -1.58, 0));
  }
  const tip = node(0, -1.62, 0);
  g.add(tip);
  return { object: g, tip };
}

function gun(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const joint = pal.joint();
  upperArm(c, g, 'gun');
  // rivet-driver receiver
  g.add(m(box(0.32, 0.48, 0.36), pal.armor('gunr' + c.side), 0, -0.78, 0));
  // rivet magazine on the outer side, rivet heads sticking out
  g.add(m(box(0.14, 0.42, 0.24), pal.armor2('mag'), c.side * 0.23, -0.74, 0));
  for (let i = 0; i < 4; i++) g.add(m(cylX(0.04, 0.1, 6), pal.trim(), c.side * 0.33, -0.6 - i * 0.1, 0.04));
  // short fat square barrel + flat driver nose
  g.add(m(box(0.18, 0.46, 0.18), joint, 0, -1.22, 0));
  g.add(m(box(0.3, 0.08, 0.3), up ? pal.trim() : joint, 0, -1.47, 0));
  g.add(m(new THREE.TorusGeometry(0.08, 0.025, 6, 12), pal.glow(WEAPON_COLOR.gun), 0, -1.52, 0, Math.PI / 2));
  if (up) {
    g.add(m(box(0.24, 0.3, 0.24), pal.armor2('shroud'), 0, -1.1, 0));
    g.add(m(box(0.04, 0.3, 0.04), pal.glow(WEAPON_COLOR.gun, 0.8), 0, -1.1, 0.13));
  } else {
    g.add(m(box(0.2, 0.1, 0.2), pal.patch(), 0, -1.2, 0, 0, 0.3, 0)); // tape wrap
  }
  const muzzle = node(0, -1.56, 0);
  g.add(muzzle);
  return { object: g, muzzle, tip: muzzle };
}

function laser(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const joint = pal.joint();
  const coil = pal.glow(WEAPON_COLOR.laser, up ? 0.8 : 1.2);
  g.add(m(sph(0.15, 10, 8), joint, 0, 0, 0));
  g.add(m(cyl(0.08, 0.09, 0.4, 10), pal.armor('lasu' + c.side), 0, -0.22, 0));
  // long slim emitter
  g.add(m(cyl(0.12, 0.1, 0.8, 12), pal.armor('lasb' + c.side), 0, -0.82, 0));
  // cross fins: a "+" when seen from above / behind
  const finMat = up ? pal.armor2('fin') : joint;
  g.add(m(box(up ? 0.62 : 0.44, 0.36, 0.03), finMat, 0, -0.62, 0));
  if (up) g.add(m(box(0.03, 0.36, 0.62), finMat, 0, -0.62, 0));
  else g.add(m(box(0.03, 0.26, 0.4), finMat, 0, -0.58, 0.02, 0, 0, 0.15)); // cracked fin
  for (let i = 0; i < 3; i++) g.add(m(new THREE.TorusGeometry(0.135, 0.03, 6, 16), coil, 0, -0.92 - i * 0.13, 0, Math.PI / 2));
  g.add(m(cyl(0.06, 0.1, 0.18, 10), joint, 0, -1.3, 0));
  const lens = m(new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: up ? 0xffb0c8 : 0xc0607a }), 0, -1.45, 0, 0, 0, 0, false);
  lens.scale.set(1, 1.5, 1);
  g.add(lens);
  if (up) g.add(m(sph(0.17, 10, 8), pal.halo(WEAPON_COLOR.laser, 0.4), 0, -1.45, 0, 0, 0, 0, false));
  else g.add(cable(V(0.12, -0.3, 0.05), V(0.13, -0.9, 0.06), pal.glow(0xffa040, 0.6)));
  const muzzle = node(0, -1.56, 0);
  g.add(muzzle);
  return { object: g, muzzle, tip: muzzle };
}

function blaster(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up } = c;
  const joint = pal.joint();
  g.add(m(sph(0.18, 10, 8), joint, 0, 0, 0));
  g.add(m(cyl(0.13, 0.15, 0.3, 10), pal.armor('blau' + c.side), 0, -0.18, 0));
  const bulb = m(sph(0.36, 16, 12), pal.armor('blab' + c.side), 0, -0.64, 0);
  bulb.scale.set(1, 1.12, 1);
  if (!up) bulb.scale.set(1.05, 1.08, 0.94); // dented tank
  g.add(bulb);
  // core slits
  const coreGlow = pal.glow(WEAPON_COLOR.blaster, up ? 1 : 1.4);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.add(m(box(0.07, 0.26, 0.07), coreGlow, Math.cos(a) * 0.35, -0.64, Math.sin(a) * 0.35));
  }
  for (const y of [-0.46, -0.82]) g.add(m(new THREE.TorusGeometry(0.34, 0.035, 6, 18), up ? pal.trim() : joint, 0, y, 0, Math.PI / 2));
  // flared mouth
  g.add(m(cyl(0.2, 0.34, 0.28, 16), joint, 0, -1.02, 0));
  g.add(m(new THREE.TorusGeometry(0.33, 0.05, 6, 18), coreGlow, 0, -1.16, 0, Math.PI / 2));
  if (up) g.add(m(sph(0.45, 12, 8), pal.halo(WEAPON_COLOR.blaster, 0.25), 0, -0.64, 0, 0, 0, 0, false));
  else {
    for (const y of [-0.56, -0.72]) g.add(m(new THREE.TorusGeometry(0.37, 0.02, 4, 18), pal.patch(), 0, y, 0, Math.PI / 2 + 0.1));
  }
  const muzzle = node(0, -1.24, 0);
  g.add(muzzle);
  return { object: g, muzzle, tip: muzzle };
}

/** A found, dented plate held in a basic hand (rig.setHeld convention: hand at (±0.08, -1.0, 0.12)). */
function scrap(c: Ctx): ArmDraft {
  const arm = basic(c);
  const g = arm.object;
  const pal = c.pal;
  const holder = new THREE.Group();
  holder.position.set(c.side * 0.08, -1.0, 0.12);
  const metal = new THREE.MeshStandardMaterial({ color: 0x6e665a, roughness: 0.8, metalness: 0.55 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.95, metalness: 0.2 });
  const dark = pal.joint();
  // thin along Y: the face looks along the arm (forward when the arm is raised to guard)
  holder.add(m(box(0.9, 0.06, 0.8), metal, 0, 0, 0, 0.05, 0, -0.04));
  holder.add(m(box(0.3, 0.06, 0.28), metal, 0.36, 0.05, 0.3, 0.4, 0.2, 0.3)); // bent corner
  holder.add(m(box(0.22, 0.06, 0.2), metal, -0.48, -0.01, -0.22, 0, 0.4, 0.1)); // torn flap
  holder.add(m(box(0.32, 0.07, 0.2), rust, -0.2, -0.005, 0.18));
  holder.add(m(box(0.2, 0.07, 0.3), rust, 0.2, -0.005, -0.22));
  for (const [x, z] of [[-0.36, -0.32], [0.36, -0.32], [-0.36, 0.3], [0.04, 0.34]]) holder.add(m(cyl(0.035, 0.035, 0.09, 6), dark, x, 0, z));
  holder.add(m(box(0.4, 0.1, 0.1), dark, 0, 0.07, 0)); // grip strap
  g.add(holder);
  return { ...arm, held: holder };
}

/** Designed shield: hex tower plate on the forearm, energy boss. Rest = hangs at the outer side. */
function shield(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up, side } = c;
  upperArm(c, g, 'sh');
  g.add(m(box(0.24, 0.36, 0.24), pal.armor('shf' + side), 0, -0.72, 0));
  const hex = new THREE.Shape();
  const pts: [number, number][] = [[0, 0.7], [0.46, 0.45], [0.46, -0.4], [0, -0.75], [-0.46, -0.4], [-0.46, 0.45]];
  hex.moveTo(...pts[0]);
  for (const p of pts.slice(1)) hex.lineTo(...p);
  hex.closePath();
  const hexGeo = (depth: number) => new THREE.ExtrudeGeometry(hex, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
  const plate = new THREE.Group(); // normal +Z, built facing forward
  plate.add(m(hexGeo(0.08), pal.armor('shplate' + side), 0, 0, 0));
  const rim = m(hexGeo(0.06), up ? pal.trim() : pal.joint(), 0, 0, -0.03);
  rim.scale.set(1.08, 1.06, 1);
  plate.add(rim);
  const inner = m(hexGeo(0.04), pal.armor2('shinner'), 0, 0, 0.05);
  inner.scale.set(0.72, 0.72, 1);
  plate.add(inner);
  plate.add(m(cylZ(0.12, 0.08, 16), pal.glow(WEAPON_COLOR.shield, up ? 1 : 1.3), 0, 0.05, 0.1));
  if (up) {
    plate.add(m(box(0.04, 0.9, 0.03), pal.glow(WEAPON_COLOR.shield, 0.6), 0.3, 0, 0.07));
    plate.add(m(box(0.04, 0.9, 0.03), pal.glow(WEAPON_COLOR.shield, 0.6), -0.3, 0, 0.07));
    plate.add(m(sph(0.18, 10, 8), pal.halo(WEAPON_COLOR.shield, 0.35), 0, 0.05, 0.12, 0, 0, 0, false));
  } else {
    plate.add(m(box(0.24, 0.2, 0.03), pal.patch(), 0.18, -0.35, 0.065, 0, 0, 0.3));
  }
  plate.add(m(box(0.16, 0.3, 0.2), pal.joint(), 0, 0, -0.12)); // forearm clamp
  const holder = new THREE.Group();
  holder.add(plate);
  g.add(holder);
  // pose: rest -0.55 -> plate vertical at the outer side; guard -1.35 -> squarely in front (like the game)
  const REST = -0.55, RAISED = -1.35;
  const qRest = new THREE.Quaternion().setFromEuler(new THREE.Euler(-REST, 0, -side * 0.35))
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, side * Math.PI / 2, 0)));
  const qRaised = new THREE.Quaternion().setFromEuler(new THREE.Euler(-RAISED, 0, 0));
  const pRest = new THREE.Vector3(side * 0.22, -0.74, 0.04), pRaised = new THREE.Vector3(-side * 0.52, -0.82, 0.14);
  const update = (angle: number) => {
    const k = THREE.MathUtils.clamp((REST - angle) / (REST - RAISED), 0, 1);
    const s = k * k * (3 - 2 * k);
    holder.quaternion.slerpQuaternions(qRest, qRaised, s);
    holder.position.lerpVectors(pRest, pRaised, s);
  };
  update(REST);
  const tip = node(0, -0.8, 0.2);
  g.add(tip);
  return { object: g, tip, update };
}

/** Back socket (extra slot) draft: extends toward -Z from SOCKET_LAYOUT.back. */
export function buildBackPack(pal: Palette): { object: THREE.Group; tip: THREE.Object3D } {
  const g = new THREE.Group();
  const up = pal.tier === 'upper';
  const joint = pal.joint();
  g.add(m(box(0.5, 0.5, 0.08), joint, 0, 0, -0.04));
  if (up) {
    // sealed reactor pack: housing, glowing window, twin vent stacks
    g.add(m(box(0.62, 0.7, 0.34), pal.armor('pack'), 0, 0.1, -0.24));
    g.add(m(box(0.64, 0.05, 0.36), pal.trim(), 0, 0.46, -0.24));
    g.add(m(cylZ(0.15, 0.06, 16), pal.glow(pal.core), 0, 0.1, -0.42));
    g.add(m(sph(0.22, 12, 8), pal.halo(pal.core, 0.3), 0, 0.1, -0.45, 0, 0, 0, false));
    for (const sx of [1, -1]) {
      g.add(m(cyl(0.08, 0.1, 0.6, 10), pal.armor2('stack'), sx * 0.26, 0.55, -0.24));
      g.add(m(new THREE.TorusGeometry(0.085, 0.02, 6, 12), pal.glow(pal.core, 0.6), sx * 0.26, 0.82, -0.24, Math.PI / 2));
    }
  } else {
    // three mismatched battery cells strapped to a frame
    for (let i = -1; i <= 1; i++) {
      g.add(m(cyl(0.13, 0.13, 0.55 - Math.abs(i) * 0.08, 10), pal.armor('cell' + i), i * 0.27, 0.05, -0.22));
      g.add(m(cyl(0.05, 0.05, 0.06, 6), pal.trim(), i * 0.27, 0.36 - Math.abs(i) * 0.04, -0.22));
    }
    g.add(m(box(0.86, 0.06, 0.32), joint, 0, -0.08, -0.22));
    g.add(m(box(0.86, 0.06, 0.32), joint, 0, 0.18, -0.22));
    g.add(cable(V(0.27, 0.36, -0.22), V(0.1, 0.1, -0.05), pal.glow(0xffa040, 0.6)));
    g.add(m(box(0.12, 0.2, 0.02), pal.patch(), -0.2, 0.0, -0.36, 0, 0, 0.3));
  }
  const tip = node(0, 0.6, -0.24);
  g.add(tip);
  return { object: g, tip };
}
