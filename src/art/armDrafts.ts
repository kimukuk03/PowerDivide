import * as THREE from 'three';
import { bbox, bolts, box, cable, cyl, cylX, cylZ, hose, jointX, m, node, piston, sph, type Palette } from './kit';

/**
 * Arm / weapon drafts. Same convention as src/robot/partModels.ts:
 * origin = shoulder joint (socket pivot), the arm extends along -Y, `muzzle` = projectile spawn,
 * `tip` = striking end. Weapon identity colours match the in-game parts so roles stay readable.
 * Phase 5: chunkier mecha construction (hinge joints, pistons, layered plates, hoses).
 */

export type ArmId = 'stub' | 'basic' | 'hammer' | 'gun' | 'laser' | 'blaster' | 'scrap' | 'shield';

export interface ArmDraft {
  object: THREE.Group;
  tip: THREE.Object3D;
  muzzle?: THREE.Object3D;
  /** Held item node (scrap plate), for the socket overlay. */
  held?: THREE.Object3D;
  /** Called every frame with the pivot angle (shield / plate follow the guard pose like the game). */
  update?: (pivotAngle: number) => void;
}

/** Review-page proposals (before/after) for the two reported rest-pose problems. */
export interface ArmFixes {
  /** Hammer: shorter haft (head centre -1.25 -> -1.08) + rest angle -0.35 -> -0.75 (see PROPOSED_REST). */
  hammer: boolean;
  /** Scrap plate: vertical at the outer side of the forearm at rest, face-forward only when raised. */
  plate: boolean;
}

interface Ctx { pal: Palette; up: boolean; side: 1 | -1; fix: ArmFixes }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Game weapon accent colours (src/config/parts.ts) so each weapon keeps its colour code. */
export const WEAPON_COLOR: Record<ArmId, number> = {
  stub: 0xffa040, basic: 0x8a8f96, hammer: 0xf2b630, gun: 0x40d0ff, laser: 0xff3a6a, blaster: 0xb060ff, scrap: 0x8a5a30, shield: 0x50ffd0,
};

/** Hammer head centre along the arm: current draft/game ≈ -1.25 / -1.2, proposal -1.08 / -1.05. */
export const HAMMER_HEAD_Y = { before: -1.25, after: -1.08 };
/** Proposed rest angle for 'slam' (rig.ts REST_ANGLE.slam is -0.35 today). */
export const PROPOSED_SLAM_REST = -0.75;

/** Scrap plate pose proposal, in pivot-local space (side = +1 armL / -1 armR). */
export const PLATE_POSE = {
  /** rig.setHeld today: hand position, model's face along the arm (tray when the arm hangs). */
  hand: [0.08, -1.0, 0.12] as const,
  /** Proposed rest: vertical against the outer side of the forearm, face outward, tilted 0.3 rad up. */
  rest: { pos: [0.24, -0.8, 0.06] as const, tilt: 0.3 },
};

export function buildArm(id: ArmId, pal: Palette, side: 1 | -1, fix: ArmFixes = { hammer: true, plate: true }): ArmDraft {
  const c: Ctx = { pal, up: pal.tier === 'upper', side, fix };
  switch (id) {
    case 'stub': return stub(c);
    case 'basic': return basic(c);
    case 'hammer': return hammer(c);
    case 'gun': return gun(c);
    case 'laser': return laser(c);
    case 'blaster': return blaster(c);
    case 'scrap': return scrap(c);
    case 'shield': return shield(c);
  }
}

/** Shoulder ball + armoured upper arm + elbow hinge + bicep piston, shared by most arms. */
function upperArm(c: Ctx, g: THREE.Group, mod: string, t = 1) {
  const { pal, up, side } = c;
  const joint = pal.joint(), inner = pal.inner();
  g.add(m(sph(0.16 * t, 12, 8), joint, 0, 0, 0));
  g.add(m(box(0.1 * t, 0.42, 0.1 * t), inner, 0, -0.26, 0)); // frame bone
  g.add(m(bbox(0.22 * t, 0.26, 0.24 * t, 0.03), pal.armor(mod + 'u' + side), 0, -0.22, 0.01));
  g.add(m(bbox(0.16 * t, 0.18, 0.04, 0.012), pal.armor2(mod + 'u2' + side), 0, -0.22, 0.13 * t + 0.01));
  jointX(g, 0.1 * t, 0.24 * t, joint, up ? pal.trim() : inner, 0, -0.5, 0);
  g.add(piston(V(0, -0.1, -0.14 * t), V(0, -0.58, -0.11 * t), joint, pal.rod(), 0.032));
  if (!up) g.add(hose([V(side * 0.12, -0.02, -0.06), V(side * 0.17, -0.25, -0.1), V(side * 0.11, -0.48, -0.08)], 0.018, pal.patch()));
  return -0.5;
}

/** Forearm block with an outer layered plate, panel inset and wrist ring. */
function forearm(c: Ctx, g: THREE.Group, mod: string) {
  const { pal, up, side } = c;
  g.add(m(bbox(0.25, 0.38, 0.27, 0.03), pal.armor(mod + 'f' + side), 0, -0.74, 0));
  g.add(m(bbox(0.05, 0.32, 0.25, 0.012), pal.armor2(mod + 'fo' + side), side * 0.145, -0.73, 0));
  g.add(m(box(0.14, 0.14, 0.02), pal.inner(), 0, -0.7, 0.137));
  g.add(m(cyl(0.12, 0.12, 0.05, 10), pal.joint(), 0, -0.95, 0));
  if (up) g.add(m(box(0.27, 0.025, 0.28), pal.trim(), 0, -0.57, 0));
  else g.add(m(box(0.1, 0.12, 0.02), pal.patch(), 0.04, -0.82, 0.14, 0, 0, 0.4));
}

/** Big SD fist: palm, knuckle guard, two-segment fingers, thumb on the inner side. */
function fist(c: Ctx, g: THREE.Group, y: number, mod: string) {
  const { pal, side } = c;
  const joint = pal.joint();
  g.add(m(bbox(0.3, 0.2, 0.3, 0.03), pal.armor(mod + 'hand' + side), 0, y, 0));
  g.add(m(bbox(0.32, 0.08, 0.1, 0.015), pal.armor2(mod + 'knk' + side), 0, y - 0.07, 0.12));
  for (let i = -1; i <= 1; i++) {
    g.add(m(bbox(0.075, 0.09, 0.09, 0.012), joint, i * 0.1, y - 0.15, 0.08));
    g.add(m(bbox(0.07, 0.08, 0.085, 0.012), joint, i * 0.1, y - 0.23, 0.11, 0.35));
  }
  g.add(m(bbox(0.08, 0.14, 0.09, 0.012), joint, -side * 0.17, y - 0.06, 0.12, 0, 0, -side * 0.3));
}

/** Severed arm stump (slot default in the game: 'stub'): broken shell, dangling hoses. */
function stub(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal } = c;
  const joint = pal.joint();
  g.add(m(sph(0.16, 12, 8), joint, 0, 0, 0));
  g.add(m(box(0.1, 0.26, 0.1), pal.inner(), 0, -0.16, 0));
  g.add(m(bbox(0.22, 0.16, 0.24, 0.03), pal.armor('stubu' + c.side), 0, -0.14, 0.01, 0.15, 0, 0.1));
  g.add(hose([V(0.03, -0.2, 0.03), V(0.06, -0.34, 0.06), V(0.02, -0.44, 0.1)], 0.018, pal.glow(WEAPON_COLOR.stub, 0.7)));
  g.add(hose([V(-0.04, -0.2, -0.02), V(-0.08, -0.32, -0.04), V(-0.06, -0.4, 0.0)], 0.016, pal.patch()));
  g.add(cable(V(0, -0.22, 0), V(0.03, -0.38, -0.05), pal.rod(), 0.01));
  g.add(m(sph(0.025, 6, 4), pal.glow(0xffd080, 2.5), 0.02, -0.45, 0.1));
  const tip = node(0, -0.4, 0);
  g.add(tip);
  return { object: g, tip };
}

function basic(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  upperArm(c, g, 'basic');
  forearm(c, g, 'basic');
  fist(c, g, -1.07, 'basic');
  const tip = node(0, -1.3, 0);
  g.add(tip);
  return { object: g, tip };
}

function hammer(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up, side } = c;
  const H = c.fix.hammer ? HAMMER_HEAD_Y.after : HAMMER_HEAD_Y.before;
  const hazard = new THREE.MeshStandardMaterial({ color: WEAPON_COLOR.hammer, roughness: up ? 0.4 : 0.85, metalness: 0.3, emissive: WEAPON_COLOR.hammer, emissiveIntensity: up ? 0.25 : 0.05 });
  const joint = pal.joint(), inner = pal.inner(), rod = pal.rod();
  // heavy shoulder + armoured upper arm
  g.add(m(sph(0.22, 12, 8), joint, 0, 0, 0));
  g.add(m(bbox(0.36, 0.4, 0.36, 0.04), pal.armor('hamu' + side), 0, -0.26, 0));
  g.add(m(bbox(0.06, 0.3, 0.3, 0.015), pal.armor2('hamus' + side), side * 0.2, -0.26, 0));
  jointX(g, 0.13, 0.34, joint, up ? pal.trim() : inner, 0, -0.5, 0);
  // haft (square column) + twin hydraulic rams down to the head
  const top = -0.55, bot = H + 0.25;
  g.add(m(bbox(0.2, top - bot, 0.2, 0.02), joint, 0, (top + bot) / 2, 0));
  for (const sx of [1, -1]) g.add(piston(V(sx * 0.15, top + 0.02, 0.02), V(sx * 0.15, bot, 0.02), hazard, rod, 0.05));
  // crusher head
  const headMat = up ? pal.armor2('hamhead') : pal.armor('hamhead' + side);
  if (up) {
    g.add(m(bbox(1.02, 0.48, 0.6, 0.05), headMat, 0, H, 0));
    g.add(m(box(1.06, 0.06, 0.64), pal.trim(), 0, H + 0.24, 0));
    g.add(m(bbox(0.7, 0.14, 0.62, 0.02), hazard, 0, H, 0));
    for (const sx of [1, -1]) g.add(m(box(0.08, 0.3, 0.05), pal.glow(WEAPON_COLOR.hammer, 0.35), sx * 0.4, H + 0.03, 0.31));
  } else {
    // salvaged engine block: two uneven chunks bolted together
    g.add(m(bbox(0.62, 0.48, 0.56, 0.04), headMat, 0.16, H, 0, 0, 0, 0.05));
    g.add(m(bbox(0.42, 0.42, 0.5, 0.04), pal.armor('hamhead2'), -0.36, H - 0.02, 0.02, 0, 0, -0.08));
    g.add(m(bbox(0.5, 0.1, 0.58, 0.02), hazard, 0.16, H + 0.15, 0));
    bolts(g, [[-0.08, H + 0.1, 0.29], [-0.08, H - 0.1, 0.29], [0.4, H + 0.05, 0.29]], pal.trim());
    g.add(m(box(0.18, 0.16, 0.03), pal.patch(), -0.3, H + 0.05, 0.27));
  }
  // teeth on the striking face (-Y)
  for (let i = -2; i <= 2; i++) {
    if (!up && i === 1) continue;
    g.add(m(new THREE.ConeGeometry(0.09, 0.16, 4).rotateX(Math.PI), joint, i * 0.2, H - 0.32, 0));
  }
  const tip = node(0, H - 0.37, 0);
  g.add(tip);
  return { object: g, tip };
}

function gun(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up, side } = c;
  const joint = pal.joint(), inner = pal.inner();
  upperArm(c, g, 'gun');
  // rivet-driver receiver
  g.add(m(bbox(0.32, 0.46, 0.36, 0.035), pal.armor('gunr' + side), 0, -0.78, 0));
  g.add(m(box(0.2, 0.2, 0.02), inner, 0, -0.74, 0.18));
  // rivet magazine on the outer side, rivet heads sticking out, feed hose
  g.add(m(bbox(0.14, 0.42, 0.24, 0.02), pal.armor2('mag'), side * 0.23, -0.74, 0));
  for (let i = 0; i < 4; i++) g.add(m(cylX(0.04, 0.1, 6), pal.trim(), side * 0.33, -0.6 - i * 0.1, 0.04));
  g.add(hose([V(side * 0.23, -0.95, -0.05), V(side * 0.15, -1.05, -0.12), V(0, -1.08, -0.1)], 0.02, joint));
  // recoil piston + short fat square barrel + flat driver nose
  g.add(piston(V(0, -0.98, -0.12), V(0, -1.3, -0.12), joint, pal.rod(), 0.03));
  g.add(m(bbox(0.18, 0.44, 0.18, 0.02), joint, 0, -1.22, 0));
  g.add(m(bbox(0.3, 0.08, 0.3, 0.015), up ? pal.trim() : joint, 0, -1.47, 0));
  g.add(m(new THREE.TorusGeometry(0.08, 0.025, 6, 12), pal.glow(WEAPON_COLOR.gun), 0, -1.52, 0, Math.PI / 2));
  if (up) {
    g.add(m(bbox(0.24, 0.3, 0.24, 0.02), pal.armor2('shroud'), 0, -1.1, 0));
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
  const { pal, up, side } = c;
  const joint = pal.joint();
  const coil = pal.glow(WEAPON_COLOR.laser, up ? 0.8 : 1.2);
  g.add(m(sph(0.15, 10, 8), joint, 0, 0, 0));
  g.add(m(bbox(0.16, 0.36, 0.18, 0.025), pal.armor('lasu' + side), 0, -0.22, 0));
  jointX(g, 0.09, 0.2, joint, pal.inner(), 0, -0.42, 0);
  // long slim emitter + side capacitor + cooling fins ("+" seen from above)
  g.add(m(cyl(0.12, 0.1, 0.8, 12), pal.armor('lasb' + side), 0, -0.82, 0));
  g.add(m(cyl(0.05, 0.05, 0.4, 8), pal.inner(), side * 0.14, -0.72, -0.05));
  const finMat = up ? pal.armor2('fin') : joint;
  g.add(m(bbox(up ? 0.62 : 0.44, 0.36, 0.03, 0.008), finMat, 0, -0.62, 0));
  if (up) g.add(m(bbox(0.03, 0.36, 0.62, 0.008), finMat, 0, -0.62, 0));
  else g.add(m(bbox(0.03, 0.26, 0.4, 0.008), finMat, 0, -0.58, 0.02, 0, 0, 0.15));
  for (let i = 0; i < 3; i++) g.add(m(new THREE.TorusGeometry(0.135, 0.03, 6, 16), coil, 0, -0.92 - i * 0.13, 0, Math.PI / 2));
  g.add(m(cyl(0.06, 0.1, 0.18, 10), joint, 0, -1.3, 0));
  const lens = m(new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: up ? 0xffb0c8 : 0xc0607a }), 0, -1.45, 0, 0, 0, 0, false);
  lens.scale.set(1, 1.5, 1);
  g.add(lens);
  if (up) g.add(m(sph(0.17, 10, 8), pal.halo(WEAPON_COLOR.laser, 0.4), 0, -1.45, 0, 0, 0, 0, false));
  else g.add(hose([V(0.12, -0.3, 0.05), V(0.16, -0.6, 0.08), V(0.13, -0.9, 0.06)], 0.016, pal.glow(0xffa040, 0.6)));
  const muzzle = node(0, -1.56, 0);
  g.add(muzzle);
  return { object: g, muzzle, tip: muzzle };
}

function blaster(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up, side } = c;
  const joint = pal.joint();
  g.add(m(sph(0.18, 10, 8), joint, 0, 0, 0));
  g.add(m(cyl(0.13, 0.15, 0.3, 10), pal.armor('blau' + side), 0, -0.18, 0));
  jointX(g, 0.1, 0.26, joint, pal.inner(), 0, -0.3, 0);
  const bulb = m(sph(0.36, 16, 12), pal.armor('blab' + side), 0, -0.64, 0);
  bulb.scale.set(1, 1.12, 1);
  if (!up) bulb.scale.set(1.05, 1.08, 0.94); // dented tank
  g.add(bulb);
  const coreGlow = pal.glow(WEAPON_COLOR.blaster, up ? 1 : 1.4);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.add(m(box(0.07, 0.26, 0.07), coreGlow, Math.cos(a) * 0.35, -0.64, Math.sin(a) * 0.35));
  }
  for (const y of [-0.46, -0.82]) g.add(m(new THREE.TorusGeometry(0.34, 0.035, 6, 18), up ? pal.trim() : joint, 0, y, 0, Math.PI / 2));
  // coolant lines from the shoulder around the tank
  g.add(hose([V(side * 0.12, -0.2, -0.1), V(side * 0.3, -0.45, -0.25), V(side * 0.2, -0.9, -0.22)], 0.022, up ? pal.glow(WEAPON_COLOR.blaster, 0.4) : pal.patch()));
  g.add(m(cyl(0.2, 0.34, 0.28, 16), joint, 0, -1.02, 0));
  g.add(m(new THREE.TorusGeometry(0.33, 0.05, 6, 18), coreGlow, 0, -1.16, 0, Math.PI / 2));
  if (up) g.add(m(sph(0.45, 12, 8), pal.halo(WEAPON_COLOR.blaster, 0.25), 0, -0.64, 0, 0, 0, 0, false));
  else for (const y of [-0.56, -0.72]) g.add(m(new THREE.TorusGeometry(0.37, 0.02, 4, 18), pal.patch(), 0, y, 0, Math.PI / 2 + 0.1));
  const muzzle = node(0, -1.24, 0);
  g.add(muzzle);
  return { object: g, muzzle, tip: muzzle };
}

/**
 * A found, dented plate held in a basic hand.
 * before = current rig.setHeld contract: holder fixed at the hand, plate face along the arm
 *          -> horizontal "tray" whenever the arm hangs (rest -0.55).
 * after  = proposed: pose blended by the pivot angle (like the game's shield_arm): at rest the
 *          plate stands vertical against the outer side of the forearm; raised to guard it turns
 *          face-forward in front of the hand (same pose as today's guard).
 */
function scrap(c: Ctx): ArmDraft {
  const arm = basic(c);
  const g = arm.object;
  const { pal, side } = c;
  const holder = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x6e665a, roughness: 0.8, metalness: 0.55 });
  const rust = new THREE.MeshStandardMaterial({ color: 0x8a5a30, roughness: 0.95, metalness: 0.2 });
  const dark = pal.joint();
  // built thin along Y (face normal = arm axis), exactly like partModels.scrap_plate
  holder.add(m(bbox(0.9, 0.06, 0.8, 0.02), metal, 0, 0, 0, 0.05, 0, -0.04));
  holder.add(m(box(0.3, 0.06, 0.28), metal, 0.36, 0.05, 0.3, 0.4, 0.2, 0.3)); // bent corner
  holder.add(m(box(0.22, 0.06, 0.2), metal, -0.48, -0.01, -0.22, 0, 0.4, 0.1)); // torn flap
  holder.add(m(box(0.32, 0.07, 0.2), rust, -0.2, -0.005, 0.18));
  holder.add(m(box(0.2, 0.07, 0.3), rust, 0.2, -0.005, -0.22));
  for (const [x, z] of [[-0.36, -0.32], [0.36, -0.32], [-0.36, 0.3], [0.04, 0.34]]) holder.add(m(cyl(0.035, 0.035, 0.09, 6), dark, x, 0, z));
  holder.add(m(box(0.4, 0.1, 0.1), dark, 0, 0.07, 0)); // grip strap
  g.add(holder);
  const pHand = new THREE.Vector3(side * PLATE_POSE.hand[0], PLATE_POSE.hand[1], PLATE_POSE.hand[2]);
  if (!c.fix.plate) {
    holder.position.copy(pHand);
    return { ...arm, held: holder };
  }
  const REST = -0.55, RAISED = -1.35; // REST_ANGLE.guard / GUARD_RAISED_ANGLE
  const r = PLATE_POSE.rest;
  // rest (world): face normal (+Y of the model) -> outward ±X tilted up by `tilt`; long edge along Z.
  // local = Rx(-REST) * Rz(-side*(PI/2 - tilt))
  const qRest = new THREE.Quaternion().setFromEuler(new THREE.Euler(-REST, 0, 0))
    .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -side * (Math.PI / 2 - r.tilt))));
  const qRaised = new THREE.Quaternion(); // today's orientation: face along the arm = forward when raised
  const pRest = new THREE.Vector3(side * r.pos[0], r.pos[1], r.pos[2]);
  const update = (angle: number) => {
    const k = THREE.MathUtils.clamp((REST - angle) / (REST - RAISED), 0, 1);
    const s = k * k * (3 - 2 * k);
    holder.quaternion.slerpQuaternions(qRest, qRaised, s);
    holder.position.lerpVectors(pRest, pHand, s);
  };
  update(REST);
  return { ...arm, held: holder, update };
}

/** Designed shield: hex tower plate on the forearm, energy boss. Rest = hangs at the outer side. */
function shield(c: Ctx): ArmDraft {
  const g = new THREE.Group();
  const { pal, up, side } = c;
  upperArm(c, g, 'sh');
  forearm(c, g, 'sh');
  const hex = new THREE.Shape();
  const pts: [number, number][] = [[0, 0.7], [0.46, 0.45], [0.46, -0.4], [0, -0.75], [-0.46, -0.4], [-0.46, 0.45]];
  hex.moveTo(...pts[0]);
  for (const p of pts.slice(1)) hex.lineTo(...p);
  hex.closePath();
  const hexGeo = (depth: number) => new THREE.ExtrudeGeometry(hex, { depth, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }).translate(0, 0, -depth / 2);
  const plate = new THREE.Group(); // normal +Z, built facing forward
  plate.add(m(hexGeo(0.07), pal.armor('shplate' + side), 0, 0, 0));
  const rim = m(hexGeo(0.05), up ? pal.trim() : pal.joint(), 0, 0, -0.03);
  rim.scale.set(1.08, 1.06, 1);
  plate.add(rim);
  const inner = m(hexGeo(0.03), pal.armor2('shinner'), 0, 0, 0.05);
  inner.scale.set(0.72, 0.72, 1);
  plate.add(inner);
  plate.add(m(cylZ(0.12, 0.08, 16), pal.glow(WEAPON_COLOR.shield, up ? 1 : 1.3), 0, 0.05, 0.1));
  bolts(plate, [[0.32, 0.36, 0.06], [-0.32, 0.36, 0.06], [0.32, -0.32, 0.06], [-0.32, -0.32, 0.06]], pal.trim());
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
  const pRest = new THREE.Vector3(side * 0.24, -0.74, 0.04), pRaised = new THREE.Vector3(-side * 0.52, -0.82, 0.14);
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
  g.add(m(bbox(0.5, 0.5, 0.08, 0.015), joint, 0, 0, -0.04));
  if (up) {
    // sealed reactor pack: housing, glowing window, twin vent stacks
    g.add(m(bbox(0.62, 0.7, 0.34, 0.04), pal.armor('pack'), 0, 0.1, -0.24));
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
    g.add(hose([V(0.27, 0.36, -0.22), V(0.2, 0.42, -0.1), V(0.1, 0.1, -0.05)], 0.02, pal.glow(0xffa040, 0.6)));
    g.add(m(box(0.12, 0.2, 0.02), pal.patch(), -0.2, 0.0, -0.36, 0, 0, 0.3));
  }
  const tip = node(0, 0.6, -0.24);
  g.add(tip);
  return { object: g, tip };
}
