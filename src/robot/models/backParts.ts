import * as THREE from 'three';
import type { BackUpdate, ToolCtx, ToolModel, ToolUpdate } from '../contract';
import { Palette, V, bbox, box, cyl, cylX, cylZ, part, sph, torus, type Bucket } from './bodyKit';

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
 *
 * Art pass: every rigid piece is one merged, cached segment (bodyKit part()); colours come from the
 * part (def.visual.color / accent) with the donor look's tier finish (lower grime + rust,
 * mid hazard bands, upper silver body + graphite trim). `heat` is per instance.
 */

const ZERO = new THREE.Vector3();

function node(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const o = new THREE.Object3D();
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

const palFor = (ctx: ToolCtx) => new Palette(ctx.look, { part: ctx.def.visual.color, accent: ctx.def.visual.accent });
const seg = (parent: THREE.Object3D, pal: Palette, key: string, recipe: (b: Bucket) => void, at = ZERO) => part(parent, pal, key, at, recipe);
/** Group at a pivot; segment recipes added to it use coordinates relative to the pivot. */
function pivot(parent: THREE.Object3D, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

const ease = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const easeAngle = (cur: number, target: number, rate: number, dt: number) => cur + wrap(target - cur) * (1 - Math.exp(-rate * dt));
const recoil = (since: number, dur: number) => (since >= dur ? 0 : (1 - since / dur) ** 2);

/** Mounting plate + bracket shared by all back parts (+ tier mark). */
function mount(b: Bucket, pal: Palette) {
  b.add('frame', bbox(0.46, 0.5, 0.07, 0.012), 0, 0.05, -0.03);
  b.bolts('trim', [[-0.18, 0.24, -0.07], [0.18, 0.24, -0.07], [-0.18, -0.14, -0.07], [0.18, -0.14, -0.07]], 'z', 0.018);
  if (pal.tk === 'm') b.add('hazard', box(0.4, 0.05, 0.02), 0, -0.14, -0.075, 0, 0, 0, false);
  else if (pal.tk === 'l') b.add('rust', box(0.14, 0.12, 0.02), 0.1, 0.12, -0.075, 0, 0, 0.3, false);
}

// ------------------------------------------------------------------ shoulder autogun
function autogun(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const k = `back:autogun:${pal.tk}`;
  seg(g, pal, k, (b) => {
    mount(b, pal);
    // pylon rising over the right shoulder, lift piston, ammo feed hose
    b.add('part2', bbox(0.14, 0.5, 0.14, 0.02), -0.22, 0.42, -0.14);
    b.piston(V(-0.12, 0.1, -0.1), V(-0.2, 0.55, -0.16), 0.03, 'frame');
    b.hose('rubber', [V(-0.1, 0.0, -0.1), V(-0.3, 0.3, -0.2), V(-0.26, 0.66, -0.2)], 0.02, 10);
  });
  const turret = pivot(g, -0.22, 0.74, -0.14);
  seg(turret, pal, k + ':turret', (b) => {
    b.add('frame', cyl(0.13, 0.15, 0.08, 12), 0, -0.02, 0);
    b.add('part', bbox(0.26, 0.18, 0.3, pal.tk === 'u' ? 0.05 : 0.02), 0, 0.1, 0);
    b.add('accent', box(0.27, 0.035, 0.31), 0, 0.16, 0);
    b.add('part2', bbox(0.1, 0.12, 0.14, 0.01), 0.17, 0.08, -0.04);       // ammo can
    b.add('frame', bbox(0.05, 0.08, 0.1, 0.01), -0.15, 0.12, 0.02);       // sight
    b.add('glow', box(0.01, 0.03, 0.02), -0.15, 0.13, 0.075, 0, 0, 0, false);
  });
  const barrel = pivot(turret, 0, 0.1, 0.15);
  seg(barrel, pal, k + ':barrel', (b) => {
    b.add('frame', cylZ(0.06, 0.08, 10), 0, 0, 0.04);
    b.add('heat', cylZ(0.045, 0.32, 10), 0, 0, 0.16);
    for (let i = 0; i < 3; i++) b.add('frame', cylZ(0.052, 0.02, 10), 0, 0, 0.1 + i * 0.08);
    b.add('frame', cylZ(0.05, 0.06, 8), 0, 0, 0.33);
  });
  const muzzle = node(barrel, 0, 0, 0.37);
  let yaw = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], heatMats: [pal.get('heat')], fx: { turret, barrel },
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
  const pal = palFor(ctx);
  const k = `back:shield:${pal.tk}`;
  seg(g, pal, k, (b) => mount(b, pal));
  const swing = pivot(g, 0, 0.35, -0.12); // yaws around the back socket
  seg(swing, pal, k + ':hub', (b) => {
    b.add('frame', cyl(0.11, 0.11, 0.12, 12), 0, 0, 0);
    b.add('trim', torus(0.11, 0.015, 5, 14), 0, 0.06, 0, Math.PI / 2, 0, 0, false);
  });
  const boom = pivot(swing, 0, 0, 0); // unfolds outward
  seg(boom, pal, k + ':boom', (b) => {
    b.add('part2', bbox(0.1, 0.1, 0.7, 0.015), 0, 0, -0.35);
    b.piston(V(0.06, -0.05, -0.05), V(0.06, 0.02, -0.55), 0.025, 'frame');
    b.add('accent', box(0.105, 0.02, 0.3), 0, 0.05, -0.4, 0, 0, 0, false);
  });
  const head = pivot(boom, 0, 0, -0.72);
  // shield: tall plate, face looking outward (-Z of the boom = away from the robot)
  const plateG = pivot(head, 0, -0.15, -0.06);
  seg(plateG, pal, k + ':plate', (b) => {
    b.add('part', bbox(0.78, 1.05, 0.07, pal.tk === 'u' ? 0.04 : 0.02), 0, 0, 0);
    b.add('part2', bbox(0.6, 0.62, 0.03, 0.012), 0, -0.1, -0.045);
    b.add('accent', box(0.8, 0.07, 0.075), 0, 0.36, 0);
    b.add('inner', box(0.5, 0.14, 0.02), 0, 0.2, -0.045, 0, 0, 0, false); // viewport slot
    b.bolts('trim', [[-0.32, 0.45, -0.045], [0.32, 0.45, -0.045], [-0.32, -0.45, -0.045], [0.32, -0.45, -0.045]], 'z', 0.02);
    if (pal.tk === 'm') b.add('hazard', box(0.7, 0.06, 0.02), 0, -0.42, -0.05, 0, 0, 0, false);
    else if (pal.tk === 'l') b.add('rust', box(0.2, 0.18, 0.02), -0.2, -0.25, -0.05, 0, 0, 0.3, false);
  });
  const face = node(plateG, 0, 0, -0.06);
  let yaw = Math.PI, dep = 0, flinch = 0;
  return {
    object: g, tip: face, glow: [pal.get('accent')], fx: { swing, boom, plate: face },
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
  const pal = palFor(ctx);
  const k = `back:maint:${pal.tk}`;
  seg(g, pal, k, (b) => {
    mount(b, pal);
    b.add('part2', cylX(0.1, 0.5, 12), 0, 0.32, -0.12);              // drive drum
    b.add('accent', cylX(0.104, 0.08, 12), 0, 0.32, -0.12);
    b.add('part', bbox(0.3, 0.16, 0.12, 0.02), 0, 0.12, -0.12);       // tool bin
    b.add('lamp', sph(0.025, 6, 4), 0.12, 0.42, -0.12, 0, 0, 0, false); // status lamp
  });
  const arms: THREE.Group[] = [];
  const fores: THREE.Group[] = [];
  const tips: THREE.Object3D[] = [];
  for (const sx of [1, -1] as const) {
    const root = pivot(g, sx * 0.26, 0.32, -0.12);
    seg(root, pal, `${k}:a1:${sx}`, (b) => {
      b.add('frame', sph(0.07, 10, 8), 0, 0, 0);
      b.add('part', bbox(0.07, 0.07, 0.42, 0.012), 0, 0, 0.2);
      b.add('accent', box(0.075, 0.02, 0.2), 0, 0.04, 0.2, 0, 0, 0, false);
      b.piston(V(0, -0.05, 0.04), V(0, -0.04, 0.36), 0.018, 'frame');
    });
    const a2 = pivot(root, 0, 0, 0.42);
    seg(a2, pal, `${k}:a2:${sx}`, (b) => {
      b.add('frame', sph(0.05, 8, 6), 0, 0, 0);
      b.add('part2', bbox(0.05, 0.05, 0.32, 0.01), 0, 0, 0.16);
      // tool heads: left = welding torch (lamp tip), right = gripper claw
      if (sx > 0) {
        b.add('rod', cyl(0.025, 0.01, 0.08, 6), 0, 0, 0.34, Math.PI / 2, 0, 0);
        b.add('lamp', sph(0.014, 6, 4), 0, 0, 0.38, 0, 0, 0, false);
      } else for (const cx of [1, -1]) b.add('frame', box(0.015, 0.03, 0.08), cx * 0.022, 0, 0.35, 0, cx * 0.25, 0);
    });
    const tip = node(a2, 0, 0, 0.38);
    arms.push(root);
    fores.push(a2);
    tips.push(tip);
  }
  let dep = 0;
  return {
    object: g, tip: tips[0], glow: [pal.get('accent')], fx: { armL: arms[0], armR: arms[1], tipL: tips[0], tipR: tips[1] },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      dep = ease(dep, d.deploy, 6, u.dt);
      for (let i = 0; i < 2; i++) {
        const sx = i === 0 ? 1 : -1;
        const wob = Math.sin(performance.now() * 0.012 + i * 2) * 0.18 * d.work;
        // folded (Phase 8): upper arm raised up-and-back behind the head, forearm folded back DOWN along
        // the back (it used to point forward over the head and hide the welder face);
        // deployed: over the shoulder to the front, working
        arms[i].rotation.set(-2.5 * (1 - dep) + (-0.5 + wob) * dep, sx * (0.45 + 0.15 * dep), 0);
        fores[i].rotation.x = -1.4 * (1 - dep) + (0.7 - wob) * dep;
      }
    },
  };
}

// ------------------------------------------------------------------ tow harpoon
function harpoon(ctx: ToolCtx): ToolModel {
  const g = new THREE.Group();
  const pal = palFor(ctx);
  const k = `back:harpoon:${pal.tk}`;
  seg(g, pal, k, (b) => {
    mount(b, pal);
    b.add('part2', bbox(0.12, 0.36, 0.12, 0.015), 0.22, 0.36, -0.12);
    b.add('frame', cyl(0.1, 0.11, 0.05, 12), 0.22, 0.56, -0.1);       // slew ring
  });
  const launcher = pivot(g, 0.22, 0.62, -0.1);
  seg(launcher, pal, k + ':launcher', (b) => {
    b.add('part', bbox(0.14, 0.12, 0.42, pal.tk === 'u' ? 0.04 : 0.015), 0, 0.06, 0.18); // tube
    b.add('frame', cylZ(0.05, 0.06, 10), 0, 0.06, 0.4);
    b.add('frame', bbox(0.04, 0.16, 0.2, 0.01), 0.08, 0.0, 0.05);       // reel bracket
    b.add('trim', box(0.145, 0.02, 0.3), 0, 0.125, 0.2, 0, 0, 0, false);
  });
  const reel = pivot(launcher, 0, 0, 0);
  seg(reel, pal, k + ':reel', (b) => {
    b.add('frame', cylX(0.1, 0.16, 12), 0, 0, 0);
    b.add('accent', cylX(0.075, 0.18, 12), 0, 0, 0);
    for (let i = 0; i < 4; i++) b.add('rod', box(0.19, 0.016, 0.03), 0, 0, 0, (i / 4) * Math.PI, 0, 0, false); // cable turns / spokes
  });
  const spear = pivot(launcher, 0, 0, 0);
  seg(spear, pal, k + ':spear', (b) => {
    b.add('rod', cylZ(0.022, 0.4, 6), 0, 0.06, 0.32);
    b.add('accent', new THREE.ConeGeometry(0.05, 0.14, 6).rotateX(Math.PI / 2), 0, 0.06, 0.55);
    for (const sx of [1, -1]) b.add('rod', box(0.012, 0.012, 0.08), sx * 0.04, 0.06, 0.49, 0, sx * 0.5, 0, false); // barbs
  });
  const muzzle = node(launcher, 0, 0.06, 0.42);
  let yaw = 0;
  return {
    object: g, muzzle, tip: muzzle, glow: [pal.get('accent')], fx: { launcher, spear },
    update(u: ToolUpdate) {
      const d = (u as BackUpdate).drive;
      if (!d) return;
      yaw = easeAngle(yaw, d.yaw ?? 0, 12, u.dt);
      launcher.rotation.y = yaw;
      reel.rotation.x += u.dt * 20 * d.work;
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
  if (!b) return null;
  const m = b(ctx);
  // Phase 7: back attachments read too small next to the torso; everything (fx nodes, muzzle)
  // is scaled about the back socket inside one wrapper, so node names / drive logic are unchanged.
  const inner = new THREE.Group();
  inner.name = 'backScale';
  inner.scale.setScalar(BACK_SCALE);
  while (m.object.children.length) inner.add(m.object.children[0]);
  m.object.add(inner);
  return m;
}

/** Phase 7: visual size of the back attachments relative to the Phase 6.1 models. */
export const BACK_SCALE = 1.22;
