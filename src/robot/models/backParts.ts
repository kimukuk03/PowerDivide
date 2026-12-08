import * as THREE from 'three';
import type { BackUpdate, ToolCtx, ToolModel, ToolUpdate } from '../contract';
import { stdMat } from '../../core/utils';
import { bbox, bolts, box, cyl, cylX, cylZ, hose, m, piston, sph } from '../kit';

/**
 * Phase 6.1 back attachments (extra slot). Origin = back socket (SOCKET_LAYOUT.back, upper space),
 * parts extend backwards (-Z) and up. Each model reads `rig.backDrive` through `update(u as BackUpdate)`.
 *
 * Node contract (contract.ts BackDrive):
 *  - autogun : fx.turret (yaw about Y), fx.barrel (recoil), muzzle, heatMats
 *  - shield  : fx.swing (yaw about Y around the socket), fx.boom (unfold about X), fx.plate (outer face)
 *  - maint   : fx.armL / fx.armR (service arm roots), fx.tipL / fx.tipR (weld points)
 *  - harpoon : fx.launcher (yaw), muzzle (cable origin), fx.spear (hidden while out)
 * Yaw in BackDrive is in ROBOT space (upper); the socket has no rotation, so local yaw = drive yaw.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

interface Mats {
  body: THREE.MeshStandardMaterial;
  body2: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  rod: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
}

function mats(ctx: ToolCtx): Mats {
  const up = ctx.look.tier === 'upper';
  const c = ctx.def.visual.color, a = ctx.def.visual.accent;
  return {
    body: stdMat(c, { roughness: up ? 0.42 : 0.78, metalness: up ? 0.55 : 0.45 }),
    body2: stdMat(new THREE.Color(c).multiplyScalar(0.75).getHex(), { roughness: 0.78, metalness: 0.45 }),
    dark: stdMat(0x2a2b2f, { roughness: 0.65, metalness: 0.55 }),
    rod: stdMat(0xb8bcc0, { roughness: 0.28, metalness: 0.92 }),
    paint: stdMat(a, { roughness: 0.6, metalness: 0.25, emissive: a, emissiveIntensity: 0.15 }),
    rubber: stdMat(0x2a2624, { roughness: 0.92, metalness: 0.05 }),
  };
}

const ease = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const easeAngle = (cur: number, target: number, rate: number, dt: number) => cur + wrap(target - cur) * (1 - Math.exp(-rate * dt));
const recoil = (since: number, dur: number) => (since >= dur ? 0 : (1 - since / dur) ** 2);

/** Mounting plate + bracket shared by all back parts. */
function mount(g: THREE.Object3D, k: Mats) {
  g.add(m(bbox(0.46, 0.5, 0.07, 0.012), k.dark, 0, 0.05, -0.03));
  bolts(g, [[-0.18, 0.24, -0.07], [0.18, 0.24, -0.07], [-0.18, -0.14, -0.07], [0.18, -0.14, -0.07]], k.rod, 'z', 0.018);
}

// ------------------------------------------------------------------ shoulder autogun
function autogun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  const heat = stdMat(0x34363a, { roughness: 0.5, metalness: 0.7, emissive: 0x000000 });
  mount(g, k);
  // pylon rising over the right shoulder
  g.add(m(bbox(0.14, 0.5, 0.14, 0.02), k.body2, -0.22, 0.42, -0.14));
  g.add(piston(V(-0.12, 0.1, -0.1), V(-0.2, 0.55, -0.16), k.dark, k.rod, 0.03));
  const turret = new THREE.Group();
  turret.position.set(-0.22, 0.74, -0.14);
  turret.add(m(cyl(0.13, 0.15, 0.08, 12), k.dark, 0, -0.02, 0));
  turret.add(m(bbox(0.26, 0.18, 0.3, 0.02), k.body, 0, 0.1, 0));
  turret.add(m(box(0.27, 0.035, 0.31), k.paint, 0, 0.16, 0, 0, 0, 0, false));
  turret.add(m(bbox(0.1, 0.12, 0.14, 0.01), k.body2, 0.17, 0.08, -0.04)); // ammo can
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.1, 0.15);
  barrel.add(m(cylZ(0.045, 0.32, 10), heat, 0, 0, 0.16));
  barrel.add(m(cylZ(0.06, 0.08, 10), k.dark, 0, 0, 0.04));
  barrel.add(m(cylZ(0.05, 0.06, 8), k.dark, 0, 0, 0.33));
  turret.add(barrel);
  const muzzle = node(barrel, 0, 0, 0.37);
  g.add(turret);
  g.add(hose([V(-0.1, 0.0, -0.1), V(-0.3, 0.3, -0.2), V(-0.26, 0.66, -0.2)], 0.02, k.rubber, 10));
  let yaw = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [k.paint], heatMats: [heat], fx: { turret, barrel },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      yaw = easeAngle(yaw, d.yaw ?? 0, 10, u.dt);
      turret.rotation.y = yaw;
      barrel.position.z = 0.15 - 0.05 * recoil(d.since, 0.07);
    },
  };
}

// ------------------------------------------------------------------ back shield arm
function shieldArm(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  mount(g, k);
  const swing = new THREE.Group(); // yaws around the back socket
  swing.position.set(0, 0.35, -0.12);
  swing.add(m(cyl(0.11, 0.11, 0.12, 12), k.dark, 0, 0, 0));
  const boom = new THREE.Group(); // unfolds outward
  swing.add(boom);
  boom.add(m(bbox(0.1, 0.1, 0.7, 0.015), k.body2, 0, 0, -0.35));
  boom.add(piston(V(0.06, -0.05, -0.05), V(0.06, 0.02, -0.55), k.dark, k.rod, 0.025));
  const head = new THREE.Group();
  head.position.set(0, 0, -0.72);
  boom.add(head);
  // shield: tall plate, face looking outward (-Z of the boom = away from the robot)
  const plateG = new THREE.Group();
  plateG.position.set(0, -0.15, -0.06);
  plateG.add(m(bbox(0.78, 1.05, 0.07, 0.02), k.body, 0, 0, 0));
  plateG.add(m(box(0.8, 0.07, 0.075), k.paint, 0, 0.36, 0, 0, 0, 0, false));
  plateG.add(m(box(0.5, 0.14, 0.02), k.dark, 0, 0.05, -0.045, 0, 0, 0, false)); // viewport slot
  head.add(plateG);
  const face = node(plateG, 0, 0, -0.06);
  let yaw = Math.PI, dep = 0, flinch = 0;
  return {
    object: g, tip: face, glow: [k.paint], fx: { swing, boom, plate: face },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      dep = ease(dep, d.deploy, 9, u.dt);
      // stowed = lying flat on the back; deployed = boom swings to the side the drive asks for
      const target = d.yaw ?? Math.PI;
      yaw = easeAngle(yaw, target, 8, u.dt);
      swing.rotation.y = wrap(yaw - Math.PI) * dep;
      boom.rotation.x = (1 - dep) * -1.25 + dep * 0.05;
      boom.scale.z = 0.55 + 0.45 * dep;
      flinch = recoil(d.since, 0.18);
      head.position.z = -0.72 * (0.55 + 0.45 * dep) + 0.08 * flinch;
      plateG.rotation.x = (1 - dep) * 1.2;
    },
  };
}

// ------------------------------------------------------------------ maintenance arms
function maint(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  mount(g, k);
  g.add(m(cylX(0.1, 0.5, 12), k.body2, 0, 0.32, -0.12));
  const arms: THREE.Group[] = [];
  const tips: THREE.Object3D[] = [];
  for (const sx of [1, -1]) {
    const root = new THREE.Group();
    root.position.set(sx * 0.26, 0.32, -0.12);
    root.add(m(sph(0.07, 10, 8), k.dark, 0, 0, 0));
    const a1 = new THREE.Group();
    root.add(a1);
    a1.add(m(bbox(0.07, 0.07, 0.42, 0.012), k.body, 0, 0, 0.2));
    a1.add(m(box(0.075, 0.02, 0.2), k.paint, 0, 0.04, 0.2, 0, 0, 0, false));
    const a2 = new THREE.Group();
    a2.position.z = 0.42;
    a1.add(a2);
    a2.add(m(sph(0.05, 8, 6), k.dark, 0, 0, 0));
    a2.add(m(bbox(0.05, 0.05, 0.32, 0.01), k.body2, 0, 0, 0.16));
    a2.add(m(cyl(0.025, 0.01, 0.08, 6), k.rod, 0, 0, 0.34, Math.PI / 2, 0, 0, false));
    const tip = node(a2, 0, 0, 0.38);
    g.add(root);
    arms.push(root);
    tips.push(tip);
  }
  let dep = 0;
  return {
    object: g, tip: tips[0], glow: [k.paint], fx: { armL: arms[0], armR: arms[1], tipL: tips[0], tipR: tips[1] },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      dep = ease(dep, d.deploy, 6, u.dt);
      for (let i = 0; i < 2; i++) {
        const sx = i === 0 ? 1 : -1;
        const wob = Math.sin(performance.now() * 0.012 + i * 2) * 0.18 * d.work;
        // folded: pointing back and down; deployed: over the shoulder to the front, working
        arms[i].rotation.set(-2.4 * (1 - dep) + (-0.5 + wob) * dep, sx * (0.2 + 0.4 * dep), 0);
        const a2 = arms[i].children[1].children.find((c) => c.position.z > 0.4) ?? null;
        if (a2) a2.rotation.x = 1.4 * (1 - dep) + (0.7 - wob) * dep;
      }
    },
  };
}

// ------------------------------------------------------------------ tow harpoon
function harpoon(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const k = mats(ctx);
  mount(g, k);
  g.add(m(bbox(0.12, 0.36, 0.12, 0.015), k.body2, 0.22, 0.36, -0.12));
  const launcher = new THREE.Group();
  launcher.position.set(0.22, 0.62, -0.1);
  launcher.add(m(cylX(0.1, 0.16, 12), k.dark, 0, 0, 0));          // reel drum
  launcher.add(m(cylX(0.075, 0.18, 12), k.paint, 0, 0, 0, 0, 0, 0, false));
  launcher.add(m(bbox(0.14, 0.12, 0.42, 0.015), k.body, 0, 0.06, 0.18)); // tube
  const spear = new THREE.Group();
  spear.add(m(cylZ(0.022, 0.4, 6), k.rod, 0, 0.06, 0.32));
  spear.add(m(new THREE.ConeGeometry(0.05, 0.14, 6).rotateX(Math.PI / 2), k.paint, 0, 0.06, 0.55));
  launcher.add(spear);
  const muzzle = node(launcher, 0, 0.06, 0.42);
  g.add(launcher);
  let yaw = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [k.paint], fx: { launcher, spear },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      yaw = easeAngle(yaw, d.yaw ?? 0, 12, u.dt);
      launcher.rotation.y = yaw;
      launcher.children[0].rotation.x += u.dt * 20 * d.work;
      spear.visible = !d.out;
    },
  };
}

const BUILDERS: Record<string, (ctx: ToolCtx) => ToolModel> = {
  back_autogun: autogun,
  back_shield: shieldArm,
  back_maint: maint,
  back_harpoon: harpoon,
};

/** Returns null for back parts that are not Phase 6.1 attachments (legacy overclock coil). */
export function buildBackAttachment(ctx: ToolCtx): ToolModel | null {
  const b = BUILDERS[ctx.def.visual.model];
  return b ? b(ctx) : null;
}
