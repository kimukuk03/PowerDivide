import * as THREE from 'three';
import type { PartDef } from '../config/parts';
import type { RobotLook } from './contract';
import { clamp, damp, mesh, stdMat } from '../core/utils';
import type { LegsAnim, PartModel } from './partModels';

/**
 * Leg / chassis models.
 * Convention: origin = ground centre under the robot, forward = +Z, robot's left = +X.
 * Each model reports `hipHeight` (where the upper body sits) and animates itself via `animate`.
 * `look` is the robot's visual identity (frame colour, tier) so legs match the owner.
 * Phase 6 (Agent A owns this file): bipeds expose hip / knee / ankle joints, armour is tagged with
 * tagArmor() (zones thigh / shin / foot / pelvis, chassisOuter / chassis), animate() gets LegsAnim.
 */
export type LegsBuilder = (def: PartDef, look: RobotLook) => PartModel;

function biped(_def: PartDef, look: RobotLook): PartModel {
  const bodyColor = look.bodyColor;
  const g = new THREE.Group();
  const body = stdMat(bodyColor);
  const dark = stdMat(0x2a2c31);
  const h = 0.95;
  g.add(mesh(new THREE.BoxGeometry(0.62, 0.25, 0.38), dark, 0, h, 0));
  const legs: THREE.Group[] = [];
  for (const x of [0.2, -0.2]) {
    const leg = new THREE.Group();
    leg.position.set(x, h - 0.05, 0);
    leg.add(mesh(new THREE.BoxGeometry(0.22, 0.48, 0.26), body, 0, -0.24, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.17, 0.42, 0.2), dark, 0, -0.66, 0));
    leg.add(mesh(new THREE.BoxGeometry(0.26, 0.1, 0.38), body, 0, -0.86, 0.05));
    g.add(leg);
    legs.push(leg);
  }
  let phase = 0;
  const tip = new THREE.Object3D();
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim) {
      phase += a.dt * (4 + 7 * a.speed01) * (a.speed01 > 0.05 ? 1 : 0);
      const swing = Math.sin(phase) * 0.65 * a.speed01;
      legs[0].rotation.x = swing;
      legs[1].rotation.x = -swing;
      return Math.abs(Math.sin(phase)) * 0.06 * a.speed01; // body bob
    },
  };
}

// ------------------------------------------------------------------ shared bits
/** Cylinder whose axis runs along X (wheels, rollers). Spin it with rotation.x. */
function cylX(r: number, w: number, seg = 12) {
  return new THREE.CylinderGeometry(r, r, w, seg).rotateZ(Math.PI / 2);
}

/** Cone with its base at the origin and its tip along `axis` (length 1; scale that axis to stretch). */
function flameGeo(r: number, axis: 'down' | 'back') {
  const g = new THREE.ConeGeometry(r, 1, 8, 1, true);
  if (axis === 'down') g.rotateX(Math.PI).translate(0, -0.5, 0);
  else g.rotateX(-Math.PI / 2).translate(0, 0, -0.5);
  return g;
}

function flameMat(color: number, opacity = 0.85) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
}

// ------------------------------------------------------------------ tracked
/**
 * Two tread units with plates running around a stadium-shaped loop, road-wheel hubs that roll,
 * and a hazard-coloured dozer blade in front. Left/right treads run at different speeds while turning.
 */
function tracked(def: PartDef, look: RobotLook): PartModel {
  const bodyColor = look.bodyColor;
  const g = new THREE.Group();
  const frame = stdMat(bodyColor);
  const rubber = stdMat(def.visual.color, { roughness: 0.95, metalness: 0.1 });
  const plateMat = stdMat(0x1b1c1f, { roughness: 0.8, metalness: 0.5 });
  const accent = stdMat(def.visual.accent, { metalness: 0.5, roughness: 0.5 });
  const h = 0.75;
  const R = 0.26, L = 0.92, C = R + 0.025, X = 0.5, W = 0.32;
  const P = 2 * L + 2 * Math.PI * R;
  const N = 11;

  // hull, deck, dozer blade, exhausts
  g.add(mesh(new THREE.BoxGeometry(0.68, 0.32, 1.1), frame, 0, 0.5, 0));
  g.add(mesh(new THREE.BoxGeometry(0.84, 0.08, 0.86), plateMat, 0, h - 0.04, -0.02));
  const blade = mesh(new THREE.BoxGeometry(1.4, 0.36, 0.1), accent, 0, 0.3, L / 2 + R + 0.12);
  blade.rotation.x = -0.3;
  g.add(blade);
  for (const x of [0.28, -0.28]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.08, 0.4), frame, x, 0.36, L / 2 + R - 0.12));
  for (const x of [0.16, -0.16]) g.add(mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.34, 8), plateMat, x, 0.8, -0.5));

  const plateGeo = new THREE.BoxGeometry(W + 0.03, 0.05, (P / N) * 0.62);
  const hubGeo = cylX(R * 0.62, 0.05, 6);
  const sides: { plates: THREE.Mesh[]; hubs: THREE.Mesh[]; off: number }[] = [];
  for (const sx of [1, -1]) {
    const t = new THREE.Group();
    t.position.x = sx * X;
    g.add(t);
    t.add(mesh(new THREE.BoxGeometry(W - 0.04, 2 * R - 0.06, L), rubber, 0, C, 0));
    for (const z of [L / 2, -L / 2]) t.add(mesh(cylX(R - 0.03, W - 0.04, 14), rubber, 0, C, z));
    const plates: THREE.Mesh[] = [];
    for (let i = 0; i < N; i++) {
      const m = mesh(plateGeo, plateMat);
      t.add(m);
      plates.push(m);
    }
    const hubs: THREE.Mesh[] = [];
    for (const z of [-L / 2, 0, L / 2]) {
      const m = mesh(hubGeo, accent, sx * (W / 2 + 0.005), C, z);
      t.add(m);
      hubs.push(m);
    }
    sides.push({ plates, hubs, off: 0 });
  }

  /** Places a plate at arc-length s on the loop (bottom run moves backward as s grows). */
  const place = (m: THREE.Mesh, s: number) => {
    s = ((s % P) + P) % P;
    if (s < L) { m.position.set(0, C - R, L / 2 - s); m.rotation.x = 0; return; }
    s -= L;
    if (s < Math.PI * R) { const a = s / R; m.position.set(0, C - R * Math.cos(a), -L / 2 - R * Math.sin(a)); m.rotation.x = a; return; }
    s -= Math.PI * R;
    if (s < L) { m.position.set(0, C + R, -L / 2 + s); m.rotation.x = 0; return; }
    s -= L;
    const a = s / R;
    m.position.set(0, C + R * Math.cos(a), L / 2 + R * Math.sin(a));
    m.rotation.x = a;
  };
  const layout = () => {
    for (const side of sides) for (let i = 0; i < N; i++) place(side.plates[i], side.off + (i / N) * P);
  };
  layout();

  let t = 0;
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.3, L / 2 + R + 0.2);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim) {
      t += a.dt;
      // differential: turning left (turnRate > 0) runs the right tread faster
      const diff = clamp(a.turnRate, -8, 8) * X;
      sides[0].off += (a.speed - diff) * a.dt;
      sides[1].off += (a.speed + diff) * a.dt;
      for (const side of sides) for (const hb of side.hubs) hb.rotation.x = side.off / (R * 0.62);
      layout();
      const work = Math.min(1, a.speed01 + Math.abs(a.turnRate) * 0.15);
      return Math.sin(t * 38) * 0.012 * work + (a.abilityActive ? 0.03 : 0);
    },
  };
}

// ------------------------------------------------------------------ thruster
/**
 * Hover pod: round skirt with a glowing ring, twin side nacelles with rear and down jets, and a ground
 * glow that stays on the floor while the pod lifts. Flames swell during the boost.
 */
function thruster(def: PartDef, look: RobotLook): PartModel {
  const bodyColor = look.bodyColor;
  const g = new THREE.Group();
  const pod = new THREE.Group();
  g.add(pod);
  const frame = stdMat(bodyColor);
  const shell = stdMat(def.visual.color, { metalness: 0.6, roughness: 0.4 });
  const dark = stdMat(0x1e2024, { metalness: 0.5 });
  const ringMat = new THREE.MeshBasicMaterial({ color: def.visual.accent });
  const flame = flameMat(def.visual.accent);
  const h = 1.0;

  pod.add(mesh(new THREE.CylinderGeometry(0.62, 0.42, 0.32, 18), frame, 0, 0.6, 0));
  pod.add(mesh(new THREE.CylinderGeometry(0.5, 0.56, 0.14, 18), dark, 0, h - 0.07, 0));
  pod.add(mesh(new THREE.CylinderGeometry(0.3, 0.2, 0.2, 12), dark, 0, 0.36, 0));
  const ring = mesh(new THREE.TorusGeometry(0.62, 0.045, 6, 28), ringMat, 0, 0.77, 0, false);
  ring.rotation.x = Math.PI / 2;
  pod.add(ring);

  const downFlames: THREE.Mesh[] = [];
  const rearFlames: THREE.Mesh[] = [];
  const main = mesh(flameGeo(0.17, 'down'), flame, 0, 0.26, 0, false);
  pod.add(main);
  downFlames.push(main);
  for (const sx of [1, -1]) {
    const n = new THREE.Group();
    n.position.set(sx * 0.74, 0.62, -0.05);
    pod.add(n);
    pod.add(mesh(new THREE.BoxGeometry(0.24, 0.1, 0.34), frame, sx * 0.56, 0.66, -0.05));
    const body = mesh(new THREE.CylinderGeometry(0.15, 0.17, 0.78, 10), shell, 0, 0, 0);
    body.rotation.x = Math.PI / 2;
    n.add(body);
    n.add(mesh(new THREE.TorusGeometry(0.15, 0.03, 6, 14), ringMat, 0, 0, 0.39, false));
    const nozzle = mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.12, 10), dark, 0, 0, -0.44);
    nozzle.rotation.x = Math.PI / 2;
    n.add(nozzle);
    const rf = mesh(flameGeo(0.11, 'back'), flame, 0, 0, -0.5, false);
    n.add(rf);
    rearFlames.push(rf);
    const df = mesh(flameGeo(0.1, 'down'), flame, 0, -0.15, 0, false);
    n.add(df);
    downFlames.push(df);
  }

  // ground glow (outside the pod: it stays on the floor as the robot lifts)
  const glowMat = new THREE.MeshBasicMaterial({ color: def.visual.accent, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
  const groundGlow = mesh(new THREE.CircleGeometry(0.72, 24), glowMat, 0, 0.03, 0, false);
  groundGlow.rotation.x = -Math.PI / 2;
  g.add(groundGlow);

  let t = Math.random() * 10;
  let lean = 0, bank = 0, boost = 0;
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.5, 0);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim) {
      t += a.dt;
      boost = damp(boost, a.abilityActive ? 1 : 0, a.abilityActive ? 25 : 6, a.dt);
      const bob = Math.sin(t * 3.1) * 0.045 + Math.sin(t * 7.3) * 0.012;
      pod.position.y = bob;
      lean = damp(lean, Math.min(1, a.speed01) * 0.16 + boost * 0.18, 6, a.dt);
      bank = damp(bank, clamp(-a.turnRate * 0.05, -0.3, 0.3), 6, a.dt);
      pod.rotation.x = lean;
      pod.rotation.z = bank;
      const flick = 0.85 + Math.random() * 0.3;
      const down = (0.3 + 0.2 * Math.min(1, a.speed01) + boost * 0.45) * flick;
      for (const f of downFlames) f.scale.set(1 + boost * 0.2, down, 1 + boost * 0.2);
      const rear = (0.12 + 0.3 * Math.min(1, a.speed01) + boost * 0.75) * flick;
      for (const f of rearFlames) f.scale.set(1 + boost * 0.25, 1 + boost * 0.25, rear);
      groundGlow.position.y = 0.03 - a.airborne;
      groundGlow.scale.setScalar(1 + boost * 0.15);
      glowMat.opacity = (0.16 + boost * 0.14) * (1 - Math.min(0.7, a.airborne * 0.4)) * flick;
      return bob;
    },
  };
}

// ------------------------------------------------------------------ wheeled
/**
 * Four big wheels at the corners of a low frame (an X-shaped footprint from above), front-wheel
 * steering, spinning hub spokes, accent nose and spoiler, twin exhausts that flame during nitro.
 */
function wheeled(def: PartDef, look: RobotLook): PartModel {
  const bodyColor = look.bodyColor;
  const g = new THREE.Group();
  const frame = stdMat(bodyColor);
  const tireMat = stdMat(0x18191b, { roughness: 0.95, metalness: 0.05 });
  const chassis = stdMat(def.visual.color, { metalness: 0.5 });
  const accent = stdMat(def.visual.accent, { metalness: 0.4, roughness: 0.45 });
  const flame = flameMat(0xff7a30);
  const h = 0.8;
  const R = 0.33, Wd = 0.28, X = 0.66, Zf = 0.6, Zb = -0.6;

  g.add(mesh(new THREE.BoxGeometry(0.76, 0.24, 1.5), chassis, 0, 0.5, 0));
  g.add(mesh(new THREE.BoxGeometry(0.82, 0.08, 0.8), frame, 0, h - 0.04, 0));
  g.add(mesh(new THREE.BoxGeometry(0.66, 0.18, 0.26), accent, 0, 0.44, 0.86));
  for (const z of [Zf, Zb]) g.add(mesh(new THREE.BoxGeometry(2 * X - 0.1, 0.09, 0.1), chassis, 0, R, z));
  // spoiler
  g.add(mesh(new THREE.BoxGeometry(1.12, 0.06, 0.24), accent, 0, 0.9, -0.84));
  for (const x of [0.3, -0.3]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.28, 0.08), frame, x, 0.74, -0.82));

  const tireGeo = cylX(R, Wd, 16);
  const hubGeo = cylX(R * 0.55, Wd + 0.03, 6);
  const spokeGeo = new THREE.BoxGeometry(Wd + 0.05, R * 1.7, 0.08);
  const spins: THREE.Group[] = [];
  const steers: THREE.Group[] = [];
  for (const z of [Zf, Zb]) {
    for (const sx of [1, -1]) {
      const steer = new THREE.Group();
      steer.position.set(sx * X, R, z);
      g.add(steer);
      const spin = new THREE.Group();
      steer.add(spin);
      spin.add(mesh(tireGeo, tireMat));
      spin.add(mesh(hubGeo, accent));
      spin.add(mesh(spokeGeo, frame));
      spins.push(spin);
      if (z === Zf) steers.push(steer);
    }
  }

  const flames: THREE.Mesh[] = [];
  for (const x of [0.2, -0.2]) {
    const pipe = mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 8), frame, x, 0.45, -0.82);
    pipe.rotation.x = Math.PI / 2;
    g.add(pipe);
    const f = mesh(flameGeo(0.08, 'back'), flame, x, 0.45, -0.97, false);
    f.visible = false;
    g.add(f);
    flames.push(f);
  }

  let roll = 0, steerA = 0, t = 0;
  const tip = new THREE.Object3D();
  tip.position.set(0, 0.45, 0.95);
  g.add(tip);
  return {
    object: g, tip, glow: [], hipHeight: h,
    animate(a: LegsAnim) {
      t += a.dt;
      roll += (a.speed / R) * a.dt;
      for (const s of spins) s.rotation.x = roll;
      steerA = damp(steerA, clamp(a.turnRate * 0.12, -0.5, 0.5), 14, a.dt);
      for (const s of steers) s.rotation.y = steerA;
      const len = a.abilityActive ? 0.6 + Math.random() * 0.4 : 0;
      for (const f of flames) {
        f.visible = len > 0;
        f.scale.set(1, 1, len);
      }
      return Math.sin(t * 30) * 0.008 * Math.min(1, a.speed01);
    },
  };
}

export const LEG_BUILDERS: Record<string, LegsBuilder> = {
  legs_biped: biped,
  legs_tracked: tracked,
  legs_thruster: thruster,
  legs_wheeled: wheeled,
};
