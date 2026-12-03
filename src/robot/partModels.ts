import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import { mesh, stdMat } from '../core/utils';
import { LEG_BUILDERS } from './legModels';

/**
 * Primitive placeholder models for parts.
 * Convention: origin = attachment joint. Arms extend along -Y (pivot rotation animates them).
 * `muzzle` marks where projectiles spawn; `tip` marks the striking end (for spark placement).
 * When Meshy GLBs arrive, replace the builder for a model id while keeping the same convention.
 */
export interface PartModel {
  object: THREE.Group;
  muzzle?: THREE.Object3D;
  tip: THREE.Object3D;
  /** Emissive accent materials (glow parts). */
  glow: THREE.MeshStandardMaterial[];
  /** Legs only: height of the hip / upper-body attachment above the ground. */
  hipHeight?: number;
  /** Per-frame procedural animation. Legs return an optional vertical body bob (m). */
  animate?: (a: LegsAnim) => number | void;
  /**
   * Named effect nodes weapon behaviours may animate (MeshBasicMaterial, so the rig's emissive
   * flash/telegraph logic leaves them alone): laser `lens`, blaster `core`, shield `field`.
   */
  fx?: Record<string, THREE.Object3D>;
}

/** Animation inputs for legs/chassis models (filled by the rig every frame). */
export interface LegsAnim {
  dt: number;
  /** Horizontal speed (m/s). */
  speed: number;
  /** speed / chassis max speed, 0..1+ */
  speed01: number;
  /** Signed heading change rate (rad/s), useful for track/wheel differential effects. */
  turnRate: number;
  /** Height above ground while airborne (thruster boost), else 0. */
  airborne: number;
  /** True while the chassis special ability (dash/ram/boost/nitro) is active. */
  abilityActive: boolean;
}

type Builder = (def: PartDef) => PartModel;

const BUILDERS: Record<string, Builder> = {
  /**
   * Phase 4 held scrap plate. Centred on the origin; thin along Y so that, mounted at the hand of
   * an arm (rig.setHeld), its face looks along the arm: forward when the arm is raised to guard.
   */
  scrap_plate(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color, { metalness: 0.55, roughness: 0.8 });
    const rust = stdMat(def.visual.accent, { metalness: 0.2, roughness: 0.95 });
    const dark = stdMat(0x2c2a28, { metalness: 0.4 });
    const W = 0.95, D = 0.85;
    const main = mesh(new THREE.BoxGeometry(W, 0.06, D), metal, 0, 0, 0);
    main.rotation.set(0.05, 0, -0.04);
    g.add(main);
    // dents / bent corner / rust patches / rivets
    const bent = mesh(new THREE.BoxGeometry(0.32, 0.06, 0.3), metal, W / 2 - 0.12, 0.04, D / 2 - 0.1);
    bent.rotation.set(0.35, 0.2, 0.25);
    g.add(bent);
    g.add(mesh(new THREE.BoxGeometry(0.34, 0.07, 0.22), rust, -0.2, -0.005, 0.18));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.07, 0.3), rust, 0.22, -0.005, -0.22));
    for (const [x, z] of [[-0.38, -0.33], [0.38, -0.33], [-0.38, 0.33], [0.05, 0.35]]) {
      g.add(mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.09, 6), dark, x, 0, z));
    }
    // strap the hand grips (behind the face, toward the arm)
    g.add(mesh(new THREE.BoxGeometry(0.4, 0.1, 0.1), dark, 0, 0.07, 0));
    const tip = new THREE.Object3D();
    const plate = new THREE.Object3D();
    plate.position.set(0, -0.1, 0);
    g.add(tip, plate);
    return { object: g, tip, glow: [], fx: { plate } };
  },
  stub(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color);
    const wire = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.6 });
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.28, 10), metal, 0, -0.14, 0));
    for (let i = 0; i < 3; i++) {
      const w = mesh(new THREE.BoxGeometry(0.03, 0.22, 0.03), wire, (i - 1) * 0.06, -0.36, (i % 2) * 0.05);
      w.rotation.z = (i - 1) * 0.4;
      g.add(w);
    }
    const tip = new THREE.Object3D();
    tip.position.set(0, -0.4, 0);
    g.add(tip);
    return { object: g, tip, glow: [wire] };
  },

  basic_arm(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color);
    const dark = stdMat(def.visual.accent);
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.45, 10), metal, 0, -0.25, 0));
    g.add(mesh(new THREE.SphereGeometry(0.12, 10, 8), dark, 0, -0.5, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.42, 0.2), metal, 0, -0.72, 0));
    g.add(mesh(new THREE.BoxGeometry(0.27, 0.22, 0.27), dark, 0, -1.0, 0));
    const tip = new THREE.Object3D();
    tip.position.set(0, -1.05, 0);
    g.add(tip);
    return { object: g, tip, glow: [] };
  },

  hammer_arm(def) {
    const g = new THREE.Group();
    const metal = stdMat(def.visual.color, { metalness: 0.5 });
    const hazard = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.15 });
    const dark = stdMat(0x2c2e33);
    g.add(mesh(new THREE.SphereGeometry(0.24, 12, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), metal, 0, -0.3, 0));
    // twin pistons
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), hazard, 0.13, -0.75, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 8), hazard, -0.13, -0.75, 0));
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.5, 0.26), dark, 0, -0.75, 0));
    // huge hammer head across the arm
    g.add(mesh(new THREE.BoxGeometry(0.9, 0.48, 0.52), metal, 0, -1.2, 0));
    g.add(mesh(new THREE.BoxGeometry(0.92, 0.12, 0.54), hazard, 0, -1.08, 0));
    g.add(mesh(new THREE.BoxGeometry(0.92, 0.12, 0.54), hazard, 0, -1.32, 0));
    const tip = new THREE.Object3D();
    tip.position.set(0, -1.4, 0);
    g.add(tip);
    return { object: g, tip, glow: [hazard] };
  },

  gun_arm(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.6, roughness: 0.4 });
    const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.8 });
    const dark = stdMat(0x23262b);
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.35, 10), body, 0, -0.2, 0));
    // receiver + drum magazine
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.4, 0.3), body, 0, -0.55, 0));
    const drum = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 12), dark, 0.2, -0.55, 0);
    drum.rotation.z = Math.PI / 2;
    g.add(drum);
    // long barrel
    g.add(mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.75, 10), dark, 0, -1.1, 0));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12), glow, 0, -0.95, 0).rotateX(Math.PI / 2));
    g.add(mesh(new THREE.TorusGeometry(0.1, 0.025, 6, 12), glow, 0, -1.25, 0).rotateX(Math.PI / 2));
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -1.5, 0);
    g.add(muzzle);
    return { object: g, muzzle, tip: muzzle, glow: [glow] };
  },

  overclock_coil(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.6 });
    const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 1.2 });
    g.add(mesh(new THREE.BoxGeometry(0.6, 0.7, 0.2), body, 0, 0, -0.05));
    g.add(mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.1, 12), body, 0, 0.25, -0.25));
    for (let i = 0; i < 3; i++) {
      const ring = mesh(new THREE.TorusGeometry(0.22, 0.045, 8, 16), glow, 0, -0.05 + i * 0.28, -0.25);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
    // vents
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 8), body, 0.3, 0.45, -0.1));
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.35, 8), body, -0.3, 0.45, -0.1));
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.8, -0.25);
    g.add(tip);
    return { object: g, tip, glow: [glow] };
  },

  // Focus Laser: slim arm, finned emitter housing with three glowing coil rings and a prism lens.
  laser_arm(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.65, roughness: 0.35 });
    const dark = stdMat(0x1e2026, { metalness: 0.5 });
    const coil = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 1.1 });
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xff7aa0 });
    const haloMat = new THREE.MeshBasicMaterial({ color: def.visual.accent, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    g.add(mesh(new THREE.SphereGeometry(0.16, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.4, 10), body, 0, -0.22, 0));
    // power cell on the side
    g.add(mesh(new THREE.BoxGeometry(0.1, 0.3, 0.16), coil, 0.13, -0.3, 0));
    // emitter housing
    g.add(mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.6, 12), body, 0, -0.7, 0));
    // cooling fins (flat plates crossing the barrel: reads as a "+" from above)
    g.add(mesh(new THREE.BoxGeometry(0.46, 0.34, 0.03), dark, 0, -0.68, 0));
    g.add(mesh(new THREE.BoxGeometry(0.03, 0.34, 0.46), dark, 0, -0.68, 0));
    for (let i = 0; i < 3; i++) {
      const r = mesh(new THREE.TorusGeometry(0.155 - i * 0.012, 0.03, 6, 16), coil, 0, -0.88 - i * 0.12, 0);
      r.rotation.x = Math.PI / 2;
      g.add(r);
    }
    g.add(mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.22, 10), dark, 0, -1.22, 0));
    // prism lens + additive halo
    const lens = new THREE.Group();
    lens.position.set(0, -1.38, 0);
    const prism = mesh(new THREE.OctahedronGeometry(0.1), lensMat, 0, 0, 0, false);
    prism.scale.set(1, 1.5, 1);
    const halo = mesh(new THREE.SphereGeometry(0.16, 10, 8), haloMat, 0, 0, 0, false);
    halo.name = 'halo';
    lens.add(prism, halo);
    g.add(lens);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -1.5, 0);
    g.add(muzzle);
    return { object: g, muzzle, tip: muzzle, glow: [coil], fx: { lens } };
  },

  // Plasma Blaster: short forearm into a wide bulbous chamber with a purple core and a flared mouth.
  blaster_arm(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.55, roughness: 0.4 });
    const dark = stdMat(0x24202a, { metalness: 0.4 });
    const accent = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.9 });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xd8a0ff });
    const coreGlow = new THREE.MeshBasicMaterial({ color: def.visual.accent, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    g.add(mesh(new THREE.SphereGeometry(0.18, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.3, 10), body, 0, -0.18, 0));
    // bulbous chamber (wide, squashed sphere)
    const bulb = mesh(new THREE.SphereGeometry(0.34, 14, 10), body, 0, -0.62, 0);
    bulb.scale.set(1, 1.15, 1);
    g.add(bulb);
    // ring bands around the bulb, slits that show the core
    for (const y of [-0.48, -0.76]) {
      const r = mesh(new THREE.TorusGeometry(0.33, 0.04, 6, 18), dark, 0, y, 0);
      r.rotation.x = Math.PI / 2;
      g.add(r);
    }
    const core = new THREE.Group();
    core.position.set(0, -0.62, 0);
    core.add(mesh(new THREE.SphereGeometry(0.2, 12, 8), coreMat, 0, 0, 0, false));
    core.add(mesh(new THREE.SphereGeometry(0.37, 12, 8), coreGlow, 0, 0, 0, false));
    g.add(core);
    // four side vents glowing purple
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const v = mesh(new THREE.BoxGeometry(0.08, 0.22, 0.08), accent, Math.cos(a) * 0.33, -0.62, Math.sin(a) * 0.33);
      g.add(v);
    }
    // wide flared mouth
    g.add(mesh(new THREE.CylinderGeometry(0.2, 0.3, 0.26, 14), dark, 0, -0.98, 0));
    const lip = mesh(new THREE.TorusGeometry(0.29, 0.05, 6, 18), accent, 0, -1.11, 0);
    lip.rotation.x = Math.PI / 2;
    g.add(lip);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, -1.2, 0);
    g.add(muzzle);
    return { object: g, muzzle, tip: muzzle, glow: [accent], fx: { core } };
  },

  // Bulwark Shield: a short arm carrying a big flat plate. At rest the plate hangs vertically
  // against the outer side; as the arm swings up to GUARD_RAISED_ANGLE the plate turns and slides
  // inward until it squarely covers the robot's front. The plate pose is derived from the pivot
  // angle inside updateMatrixWorld, so it works for any wielder (player or enemy) with no lag.
  shield_arm(def) {
    const g = new THREE.Group();
    const body = stdMat(def.visual.color, { metalness: 0.6, roughness: 0.45 });
    const dark = stdMat(0x2a2e34, { metalness: 0.5 });
    const edge = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 0.7 });
    g.add(mesh(new THREE.SphereGeometry(0.17, 10, 8), dark, 0, 0, 0));
    g.add(mesh(new THREE.BoxGeometry(0.2, 0.55, 0.2), body, 0, -0.3, 0));
    g.add(mesh(new THREE.BoxGeometry(0.26, 0.14, 0.26), dark, 0, -0.6, 0));

    // plate frame: normal +Z, width X, height Y (built facing world-forward)
    const W = 1.15, H = 1.2;
    const plateHolder = new THREE.Group();
    const plate = new THREE.Group();
    plate.add(mesh(new THREE.BoxGeometry(W, H, 0.08), body, 0, 0, 0));
    plate.add(mesh(new THREE.BoxGeometry(W * 0.7, H * 0.7, 0.05), dark, 0, 0, 0.05));
    // glowing rim (top / bottom / sides) and a vertical spine
    plate.add(mesh(new THREE.BoxGeometry(W + 0.04, 0.06, 0.1), edge, 0, H / 2, 0));
    plate.add(mesh(new THREE.BoxGeometry(W + 0.04, 0.06, 0.1), edge, 0, -H / 2, 0));
    plate.add(mesh(new THREE.BoxGeometry(0.06, H, 0.1), edge, W / 2, 0, 0));
    plate.add(mesh(new THREE.BoxGeometry(0.06, H, 0.1), edge, -W / 2, 0, 0));
    plate.add(mesh(new THREE.BoxGeometry(0.1, H * 0.8, 0.1), edge, 0, 0, 0.07));
    // energy field in front of the plate, shown while raised
    const fieldMat = new THREE.MeshBasicMaterial({ color: def.visual.accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const field = mesh(new THREE.PlaneGeometry(W + 0.3, H + 0.25), fieldMat, 0, 0, 0.16, false);
    field.visible = false;
    plate.add(field);
    // handle back to the arm
    plate.add(mesh(new THREE.BoxGeometry(0.16, 0.3, 0.2), dark, 0, 0, -0.12));
    plateHolder.add(plate);
    g.add(plateHolder);

    // side: +1 on the robot's left (armL, socket x > 0), -1 on the right
    let side = 1;
    g.addEventListener('added', () => {
      const socket = g.parent?.parent?.parent;
      if (socket && Math.abs(socket.position.x) > 1e-3) side = Math.sign(socket.position.x);
    });
    const REST = -0.55, RAISED = -1.35;
    const qRest = new THREE.Quaternion(), qRaised = new THREE.Quaternion(), qTmp = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const pRest = new THREE.Vector3(), pRaised = new THREE.Vector3();
    const holderUpdate = plateHolder.updateMatrixWorld.bind(plateHolder);
    plateHolder.updateMatrixWorld = (force?: boolean) => {
      const pivotAngle = g.parent?.parent?.rotation.x ?? REST;
      const k = THREE.MathUtils.clamp((REST - pivotAngle) / (REST - RAISED), 0, 1);
      const s = k * k * (3 - 2 * k);
      // raised: world orientation = identity  -> local = Rx(-RAISED)
      qRaised.setFromEuler(eul.set(-RAISED, 0, 0));
      // rest: plate hanging at the side, normal pointing outward (world = Rz*Ry(side*90deg)) -> local = Rx(-REST)*Rz*Ry
      // (top leaning outward ~30deg so the plate still reads from the high camera)
      qRest.setFromEuler(eul.set(-REST, 0, -side * 0.5)).multiply(qTmp.setFromEuler(eul.set(0, side * Math.PI / 2, 0)));
      plateHolder.quaternion.slerpQuaternions(qRest, qRaised, s);
      // rest: hanging at the side slightly outboard; raised: slid inward to centre on the torso
      pRest.set(side * 0.2, -0.72, 0.05);
      pRaised.set(-side * 0.52, -0.8, 0.12);
      plateHolder.position.lerpVectors(pRest, pRaised, s);
      field.visible = k > 0.9;
      holderUpdate(force);
    };

    const tip = new THREE.Object3D();
    tip.position.set(0, -0.8, 0.2);
    g.add(tip);
    return { object: g, tip, glow: [edge], fx: { field, plate } };
  },
};

/** Generic placeholder for arm parts whose model hasn't been built yet. */
function placeholderArm(def: PartDef): PartModel {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.25, 1.1, 0.25), stdMat(def.visual.color), 0, -0.55, 0));
  const glow = stdMat(def.visual.accent, { emissive: def.visual.accent, emissiveIntensity: 1 });
  g.add(mesh(new THREE.BoxGeometry(0.3, 0.2, 0.3), glow, 0, -1.1, 0));
  const tip = new THREE.Object3D();
  tip.position.set(0, -1.2, 0);
  g.add(tip);
  return { object: g, muzzle: tip, tip, glow: [glow] };
}

/** bodyColor: the owning robot's frame colour (used by legs so they match the torso). */
export function buildPartModel(def: PartDef, bodyColor = 0x888888): PartModel {
  const model = def.slotType === 'legs'
    ? (LEG_BUILDERS[def.visual.model] ?? LEG_BUILDERS.legs_biped)(def, bodyColor)
    : (BUILDERS[def.visual.model] ?? placeholderArm)(def);
  const s = def.visual.scale ?? 1;
  model.object.scale.setScalar(s);
  return model;
}
