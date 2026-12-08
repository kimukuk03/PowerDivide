import * as THREE from 'three';
import type { ArmPose, BodyBuild, RobotLook, RigClip } from '../../contract';
import type { RobotRig } from '../../rig';
import type { ToolSpec } from '../tools';
import { SOCKET_LAYOUT } from '../../layout';
import { V, cyl, cylX, cylZ, frameSeg, plate, sph, torus } from '../bodyKit';
import { SpecialPalette, ease, lathe, latheAt, latheSector, lerp, ribbon, type MatFactory } from './sov_kit';
import { ROYAL_TOOLS } from './royal_tools';
import { patch } from './sov_shell';
import type { MatKey } from '../bodyKit';

/**
 * Phase 8 royal guard (Agent B). The sovereign's court guard: NOT the boss body and NOT a soldier.
 * Normal socket layout (it wears / drops normal-socket parts: guard_lance, guard_bolt, guard_aegis,
 * core_military, default legs). Rig scale 1.12 (config/enemies.ts).
 *
 * Look: curved white court armour (glazed ceramic finish) over a polished silver frame, a crested
 * helm with a narrow glowing visor, limited gold (collar rim, pauldron edges, crest edge, fauld hem),
 * integrated emitter lines (sternum, back fins, helm). Plates are tagged per zone:
 *   chest.L / chest.R (chest), back (back), gorget (chestOuter 1), shoulder.L / .R (shoulder),
 *   abdomen (pelvis 1), faulds (pelvis 0), helm (headOuter 1), crest (headOuter 0), mask (head).
 * Clips (contract.ts RigClip): lance (beam brace + recoil), bolt (cock + flick), dash (side-step
 * lean, dir +1 = to the robot's left), stagger. Idle: upright, chest out, very slight breathing;
 * the arm solver keeps full control of the arms outside clips.
 */

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
export const ROYAL_MATS: Partial<Record<MatKey, MatFactory>> = {
  armor: (l) => std({ color: new THREE.Color(0xeef0f2).lerp(new THREE.Color(l.bodyColor), 0.12), roughness: 0.22, metalness: 0.18, side: THREE.DoubleSide }),
  armor2: () => std({ color: 0x4a5059, roughness: 0.3, metalness: 0.72, side: THREE.DoubleSide }),
  frame: () => std({ color: 0x8d949e, roughness: 0.3, metalness: 0.7 }),
  trim: () => std({ color: 0xdfe3e8, roughness: 0.22, metalness: 0.75 }),
  inner: () => std({ color: 0x343840, roughness: 0.45, metalness: 0.4 }),
  rod: () => std({ color: 0xe8ecf0, roughness: 0.18, metalness: 0.85 }),
  gold: () => std({ color: 0xd8b466, roughness: 0.26, metalness: 0.75, emissive: 0x3a2808, emissiveIntensity: 0.45 }),
  eye: (l) => std({ color: 0x101820, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 2.6 }),
  glow: (l) => std({ color: 0x101820, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 1.4 }),
  energy: (l) => std({ color: 0x101820, roughness: 0.3, metalness: 0.1, emissive: l.eyeColor, emissiveIntensity: 2 }),
};

// ------------------------------------------------------------------ torso
/** Breastplate profile [r (x), y]; depth = r * ZS. */
const CHEST: [number, number][] = [[0.19, 0.34], [0.235, 0.44], [0.3, 0.56], [0.345, 0.67], [0.34, 0.78], [0.275, 0.88], [0.16, 0.95]];
const ZS = 0.62;
const INNER = CHEST.map(([r, y]) => [r - 0.045, y] as [number, number]);
const L = SOCKET_LAYOUT;

function buildTorso(torso: THREE.Group, pal: SpecialPalette) {
  const k = 'royal:torso';
  frameSeg(torso, pal, k + ':frame', (b) => {
    // waist bearing + spine + graphite chest core
    b.add('frame', cyl(0.11, 0.14, 0.16, 16), 0, 0.08, 0);
    b.add('trim', torus(0.13, 0.012, 5, 20), 0, 0.16, 0, Math.PI / 2, 0, 0, false);
    b.add('inner', lathe([[0.16, 0.16], [0.2, 0.3], ...INNER.slice(1)], 18, ZS), 0, 0, -0.01);
    b.add('frame', cyl(0.05, 0.05, 0.78, 10), 0, 0.55, -0.16);
    // clavicle bars to the shoulder sockets + joint balls
    for (const sx of [1, -1]) {
      b.rod('frame', V(sx * 0.18, 0.86, -0.02), V(sx * (L.armL.x - 0.08), L.armL.y + 0.02, 0), 0.035, 10);
      b.add('frame', sph(0.085, 14, 10), sx * (L.armL.x - 0.06), L.armL.y, 0);
      b.add('trim', cylX(0.07, 0.03, 14), sx * (L.armL.x - 0.13), L.armL.y, 0, 0, 0, 0, false);
    }
    // neck column (head socket at y 0.98)
    b.add('frame', cyl(0.06, 0.075, 0.16, 12), 0, 0.93, 0);
    for (const y of [0.9, 0.95]) b.add('trim', torus(0.068, 0.008, 4, 14), 0, y, 0, Math.PI / 2, 0, 0, false);
    // core housing ring (core part mounts at SOCKET_LAYOUT.core)
    b.add('trim', torus(0.12, 0.016, 6, 22), L.core.x, L.core.y, L.core.z - 0.03, 0, 0, 0, false);
  });

  // ---------------------------------------------------------------- breastplate halves
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'chest.L' : 'chest.R';
    plate(torso, pal, `${k}:${id}`, V(sx * 0.2, 0.64, 0.2), { id, region: 'torso', zone: 'chest', order: 0 }, (b) => {
      const a0 = sx > 0 ? 0.07 : -1.62;
      b.add('armor', latheSector(CHEST, a0, 1.55, 14, ZS), 0, 0, 0);
      // swept pectoral ridge (pearl) + emitter line under it
      const ridge = [0.25, 0.65, 1.05, 1.35].map((a, i) => latheAt(CHEST, sx * a, 0.74 - i * 0.045, ZS, 0.008));
      b.add('armor2', ribbon(ridge, (t) => 0.03 * (1 - 0.4 * t), 0.014, V(0, 1, 0), 12), 0, 0, 0);
      const glow = [0.3, 0.7, 1.05].map((a, i) => latheAt(CHEST, sx * a, 0.66 - i * 0.04, ZS, 0.006));
      b.add('glow', ribbon(glow, () => 0.009, 0.01, V(0, 1, 0), 8), 0, 0, 0);
    });
  }
  // ---------------------------------------------------------------- back + emitter fins
  plate(torso, pal, k + ':back', V(0, 0.62, -0.2), { id: 'back', region: 'back', zone: 'back', order: 0 }, (b) => {
    b.add('armor', latheSector(CHEST, Math.PI / 2 + 0.02, Math.PI - 0.04, 18, ZS), 0, 0, 0);
    for (const sx of [1, -1]) {
      const f = latheAt(CHEST, Math.PI + sx * 0.45, 0.7, ZS, 0.0);
      b.add('armor2', ribbon([V(f.x, 0.86, f.z), V(f.x * 1.05, 0.7, f.z - 0.05), V(f.x * 1.1, 0.5, f.z - 0.03)], (t) => 0.07 * (1 - 0.6 * t), 0.03, V(0, 0, 1), 10), 0, 0, 0);
      b.add('glow', ribbon([V(f.x * 1.02, 0.83, f.z - 0.03), V(f.x * 1.07, 0.7, f.z - 0.07), V(f.x * 1.1, 0.54, f.z - 0.05)], () => 0.012, 0.03, V(0, 0, 1), 8), 0, 0, 0);
    }
  });
  // ---------------------------------------------------------------- gorget (high court collar)
  plate(torso, pal, k + ':gorget', V(0, 0.95, -0.02), { id: 'gorget', region: 'torso', zone: 'chestOuter', order: 1 }, (b) => {
    // collar rises higher at the back (two sectors: low front, high back)
    b.add('armor', latheSector([[0.2, 0.88], [0.175, 0.94], [0.15, 0.99]], -1.2, 2.4, 14, 0.9), 0, 0, -0.02);
    b.add('armor', latheSector([[0.21, 0.88], [0.19, 0.96], [0.165, 1.06], [0.16, 1.1]], 1.15, Math.PI * 2 - 2.3, 16, 0.9), 0, 0, -0.02);
    b.add('gold', torus(1, 0.008, 5, 28, Math.PI * 2 * 0.37), 0, 0.99, -0.02, Math.PI / 2, 0, -Math.PI / 2 - 1.17, false, 0.152, 0.137, 1);
    b.add('gold', torus(1, 0.008, 5, 28, Math.PI * 2 * 0.63), 0, 1.1, -0.02, Math.PI / 2, 0, Math.PI / 2 - 1.98, false, 0.162, 0.146, 1);
    // gold court emblem on the sternum
    b.add('gold', new THREE.OctahedronGeometry(0.035), 0, 0.85, latheAt(CHEST, 0, 0.85, ZS).z + 0.01, 0, 0, 0, false, 0.9, 1.4, 0.4);
    b.add('energy', sph(0.014, 8, 6), 0, 0.85, latheAt(CHEST, 0, 0.85, ZS).z + 0.022, 0, 0, 0, false);
  });
  // ---------------------------------------------------------------- pauldrons
  for (const sx of [1, -1] as const) {
    const id = sx > 0 ? 'shoulder.L' : 'shoulder.R';
    const jx = sx * L.armL.x, jy = L.armL.y;
    plate(torso, pal, `${k}:${id}`, V(jx, jy + 0.12, 0), { id, region: 'torso', zone: 'shoulder', order: sx > 0 ? 0 : 1 }, (b) => {
      // Phase 9: sleek layered shell (flows inward toward the collar) + two cascading lames, fine gold edge
      const at = (g: THREE.BufferGeometry, mat: 'armor' | 'armor2' | 'gold', dy = 0) => b.add(mat, g, jx - sx * 0.01, jy - 0.01 + dy, 0, 0, 0, -sx * 0.28);
      const o = V(0, 0, 0);
      const sh = (t: number, a: number) => 1 + 0.35 * Math.max(0, -Math.cos(a)) ** 1.5 * Math.sin(t);
      at(patch(o, 0.15, 0.15, 0.16, 0, 1.2, -Math.PI, Math.PI, { sx, th: 0.014, nu: 26, nv: 8, shape: sh }), 'armor');
      at(patch(o, 0.154, 0.154, 0.164, 1.13, 1.19, -1.9, 1.9, { sx, th: 0.004, nu: 20, nv: 1, bevel: 0, shape: sh }), 'gold');
      at(patch(o, 0.15, 0.15, 0.155, 1.2, 1.5, -1.6, 1.6, { sx, th: 0.012, nu: 16, nv: 4 }), 'armor2', -0.018);
      at(patch(o, 0.146, 0.146, 0.148, 1.46, 1.76, -1.35, 1.35, { sx, th: 0.011, nu: 14, nv: 4 }), 'armor', -0.038);
      b.add('glow', ribbon([V(jx + sx * 0.1, jy - 0.035, 0.12), V(jx + sx * 0.15, jy - 0.06, 0.0), V(jx + sx * 0.1, jy - 0.035, -0.12)], () => 0.008, 0.01, V(0, 1, 0), 8), 0, 0, 0);
    });
  }
  // ---------------------------------------------------------------- abdomen lames + faulds
  plate(torso, pal, k + ':abdomen', V(0, 0.27, 0.1), { id: 'abdomen', region: 'torso', zone: 'pelvis', order: 1 }, (b) => {
    ([[0.33, 0.255, 'armor'], [0.255, 0.235, 'armor2'], [0.185, 0.22, 'armor']] as [number, number, 'armor' | 'armor2'][]).forEach(([y, r, mk]) => {
      b.add(mk, latheSector([[r * 0.93, y - 0.04], [r, y + 0.0], [r * 0.97, y + 0.04]], -1.9, 3.8, 16, 0.72), 0, 0, 0);
    });
  });
  const FAULD: [number, number][] = [[0.3, -0.13], [0.285, -0.06], [0.255, 0.02], [0.23, 0.08]];
  plate(torso, pal, k + ':faulds', V(0, -0.03, 0.14), { id: 'faulds', region: 'torso', zone: 'pelvis', order: 0 }, (b) => {
    // front tasset + two side tassets (gaps let the thighs swing)
    b.add('armor', latheSector(FAULD, -0.5, 1.0, 10, 0.75), 0, 0, 0);
    for (const sx of [1, -1]) b.add('armor2', latheSector(FAULD.map(([r, y]) => [r + 0.01, y + 0.02] as [number, number]), sx > 0 ? 1.0 : -1.9, 0.9, 8, 0.8), 0, 0, 0);
    const hem = [-0.48, -0.24, 0, 0.24, 0.48].map((a) => latheAt(FAULD, a, -0.12, 0.75, 0.006));
    b.add('gold', ribbon(hem, () => 0.012, 0.006, V(0, 1, 0), 10), 0, 0, 0);
  });

  // ---------------------------------------------------------------- core cowl (Phase 9)
  // The core part sits in front of the chest; an armoured cowl encloses it so only a narrow vertical
  // slit of its glow shows (integrated core, no exposed orb). Chest zone: falls with the chest, which
  // then exposes the core as damage.
  plate(torso, pal, k + ':cowl', V(0, L.core.y, L.core.z + 0.02), { id: 'coreCowl', region: 'torso', zone: 'chest', order: 1 }, (b) => {
    const c = V(0, L.core.y, L.core.z - 0.065);
    const R = { x: 0.14, y: 0.175, z: 0.1 };
    const half = Math.PI / 2;
    for (const [a0, a1] of [[-0.6, half - 0.11], [half + 0.11, Math.PI + 0.6]]) {
      b.add('armor2', patch(c, R.x, R.y, R.z, 0.22, Math.PI - 0.22, a0, a1, { th: 0.014, nu: 14, nv: 12 }), 0, 0, 0);
    }
    // graphite slit frame + fine gold line on the cowl crest
    for (const sx of [1, -1]) {
      const a = half - sx * 0.11;
      b.add('trim', patch(c, R.x * 1.01, R.y * 1.01, R.z * 1.01, 0.35, Math.PI - 0.35, a - 0.07 * sx * -1, a + 0.0, { th: 0.006, nu: 2, nv: 10, bevel: 0 }), 0, 0, 0);
    }
    b.add('gold', patch(c, R.x * 1.015, R.y * 1.015, R.z * 1.015, 0.22, 0.3, 0.3, Math.PI - 0.3, { th: 0.004, nu: 12, nv: 1, bevel: 0 }), 0, 0, 0);
  });

  // battery core glow (the rig colours it); the core part mounts in front of it
  return torso;
}

// ------------------------------------------------------------------ helm
const HY = 0.17; // helm centre above the neck pivot
function buildHead(head: THREE.Group, pal: SpecialPalette) {
  const k = 'royal:head';
  frameSeg(head, pal, k + ':frame', (b) => {
    b.add('frame', sph(1, 16, 12), 0, HY, 0, 0, 0, 0, true, 0.125, 0.14, 0.135);
    b.add('frame', cyl(0.05, 0.06, 0.08, 10), 0, 0.03, 0);
    // narrow visor slit (eye), integrated ear emitters
    b.add('inner', sph(1, 16, 8), 0, HY + 0.01, 0.03, 0, 0, 0, true, 0.118, 0.04, 0.12);
    b.add('eye', new THREE.BoxGeometry(0.17, 0.016, 0.02), 0, HY + 0.012, 0.128, 0, 0, 0, false);
    for (const sx of [1, -1]) {
      b.add('trim', cylX(0.04, 0.03, 14), sx * 0.135, HY, -0.01, 0, 0, 0, false);
      b.add('glow', cylX(0.024, 0.034, 12), sx * 0.137, HY, -0.01, 0, 0, 0, false);
    }
  });
  // face mask: brow + jaw guard around the visor slit (zone head: falls last)
  plate(head, pal, k + ':mask', V(0, HY, 0.11), { id: 'mask', region: 'head', zone: 'head', order: 0 }, (b) => {
    // brow (above the slit)
    b.add('armor', new THREE.SphereGeometry(1, 18, 6, -1.15, 2.3, 0.62 * Math.PI / 2, 0.36 * Math.PI / 2), 0, HY + 0.02, 0, 0, 0, 0, true, 0.135, 0.15, 0.145);
    // jaw guard (below the slit), narrowing to a chin point
    b.add('armor', new THREE.SphereGeometry(1, 18, 8, -1.2, 2.4, 0.51 * Math.PI, 0.32 * Math.PI), 0, HY + 0.0, 0.0, 0, 0, 0, true, 0.132, 0.17, 0.145);
    b.add('armor2', ribbon([V(0, HY - 0.025, 0.148), V(0, HY - 0.09, 0.13), V(0, HY - 0.145, 0.08)], (t) => 0.03 * (1 - 0.6 * t), 0.012, V(1, 0, 0), 8), 0, 0, 0);
  });
  // helm shell: domed cranium with cheek guards and a flared neck guard
  plate(head, pal, k + ':helm', V(0, HY + 0.08, -0.02), { id: 'helm', region: 'head', zone: 'headOuter', order: 1 }, (b) => {
    b.add('armor', new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, 0.52 * Math.PI), 0, HY + 0.02, -0.01, 0, 0, 0, true, 0.15, 0.16, 0.165);
    // flared neck guard (back)
    b.add('armor2', latheSector([[0.17, HY - 0.12], [0.16, HY - 0.06], [0.15, HY + 0.0]], Math.PI / 2 + 0.25, Math.PI - 0.5, 14, 1.05), 0, 0, -0.015);
    for (const sx of [1, -1]) {
      // cheek guard sweeping down beside the jaw
      b.add('armor', ribbon([V(sx * 0.15, HY + 0.03, 0.02), V(sx * 0.152, HY - 0.05, 0.05), V(sx * 0.12, HY - 0.12, 0.08)], (t) => 0.07 * (1 - 0.45 * t), 0.018, V(sx, 0, 0), 10), 0, 0, 0);
      b.add('gold', ribbon([V(sx * 0.158, HY + 0.035, 0.055), V(sx * 0.16, HY - 0.05, 0.085), V(sx * 0.128, HY - 0.12, 0.11)], () => 0.008, 0.012, V(sx, 0, 0), 8), 0, 0, 0);
    }
  });
  // crest: tall swept fin front -> back, gold edge, emitter line
  plate(head, pal, k + ':crest', V(0, HY + 0.2, -0.04), { id: 'crest', region: 'head', zone: 'headOuter', order: 0 }, (b) => {
    // Phase 9: low swept twin sensor fins (android, not a knight's crest), emitter line along each
    for (const sx of [1, -1]) {
      const fin = [V(sx * 0.07, HY + 0.12, 0.07), V(sx * 0.095, HY + 0.145, -0.06), V(sx * 0.11, HY + 0.13, -0.2), V(sx * 0.115, HY + 0.1, -0.29)];
      b.add('armor2', ribbon(fin, (t) => 0.045 * (1 - 0.7 * t) + 0.01, 0.014, V(1, 0.25 * sx, 0), 14), 0, 0, 0);
      b.add('glow', ribbon(fin.slice(0, 3).map((q) => V(q.x + sx * 0.008, q.y + 0.004, q.z)), () => 0.006, 0.006, V(1, 0.25 * sx, 0), 10), 0, 0, 0);
    }
    // central sensor ridge (graphite) with a fine gold line
    const ridge = [V(0, HY + 0.15, 0.1), V(0, HY + 0.18, -0.02), V(0, HY + 0.16, -0.16)];
    b.add('armor2', ribbon(ridge, (t) => 0.025 * (1 - 0.5 * t), 0.03, V(1, 0, 0), 12), 0, 0, 0);
    b.add('gold', ribbon(ridge.map((q) => V(0, q.y + 0.013, q.z)), () => 0.005, 0.032, V(1, 0, 0), 10), 0, 0, 0);
  });
}

// ------------------------------------------------------------------ animator
const env = (c: RigClip) => (c.phase === 'wind' ? ease(c.k) : c.phase === 'recover' ? 1 - ease(c.k) : 1);
const lanceSlot = (rig: RobotRig) => (rig.sockets.armL.partId === 'guard_lance' && rig.sockets.armR.partId !== 'guard_lance' ? 'armL' : 'armR');
const boltSlot = (rig: RobotRig) => (rig.sockets.armR.partId === 'guard_bolt' && rig.sockets.armL.partId !== 'guard_bolt' ? 'armR' : 'armL');

function royalAnimator(): NonNullable<BodyBuild['animator']> {
  let breath = Math.random() * 6;
  return {
    arm(rig, slot, pose: ArmPose) {
      const c = rig.clip;
      if (!c || rig.limp) return;
      const side = slot === 'armL' ? 1 : -1;
      const w = env(c);
      switch (c.name) {
        case 'lance': {
          if (slot === lanceSlot(rig)) {
            // brace the emitter level along the aim line; recoil kick at the shot
            const kick = c.phase === 'strike' ? (1 - c.k) ** 2 : 0;
            pose.shoulderPitch = lerp(pose.shoulderPitch, -1.52 + 0.3 * kick, w);
            pose.shoulderRoll = lerp(pose.shoulderRoll, -side * 0.08, w);
            pose.elbow = lerp(pose.elbow, -0.06 - 0.25 * kick, w);
            pose.wrist = lerp(pose.wrist, 0, w);
          } else {
            // off arm tucked to the chest (steady, disciplined)
            pose.shoulderPitch = lerp(pose.shoulderPitch, -0.35, w * 0.8);
            pose.elbow = lerp(pose.elbow, -1.5, w * 0.8);
            pose.shoulderYaw = lerp(pose.shoulderYaw, -side * 0.25, w * 0.8);
          }
          break;
        }
        case 'bolt': {
          if (slot !== boltSlot(rig)) break;
          // wind: cocked back by the shoulder; strike: fast flick out to full extension
          let p = -0.35, e = -1.75, wr = -0.5;
          if (c.phase === 'strike') {
            const s = Math.min(1, c.k / 0.35);
            const f = 1 - (1 - s) ** 3;
            p = lerp(-0.35, -1.55, f); e = lerp(-1.75, -0.05, f); wr = lerp(-0.5, 0.15, f);
          } else if (c.phase === 'recover') {
            p = -1.55; e = -0.05; wr = 0.15;
          }
          pose.shoulderPitch = lerp(pose.shoulderPitch, p, w);
          pose.elbow = lerp(pose.elbow, e, w);
          pose.wrist = lerp(pose.wrist, wr, w);
          break;
        }
        case 'dash': {
          // compact: both arms pulled in close
          pose.shoulderPitch = lerp(pose.shoulderPitch, -0.45, w * 0.7);
          pose.elbow = lerp(pose.elbow, -1.1, w * 0.7);
          pose.shoulderRoll = lerp(pose.shoulderRoll, side * 0.05, w * 0.7);
          break;
        }
        case 'stagger': {
          const e = c.phase === 'wind' ? Math.sin(Math.min(1, c.k) * Math.PI * 0.5) : w;
          pose.shoulderPitch += 0.4 * e;
          pose.shoulderRoll += side * 0.35 * e;
          pose.elbow = lerp(pose.elbow, -0.5, e * 0.6);
          break;
        }
      }
    },
    body(rig, dt) {
      if (rig.limp) return;
      breath += dt;
      // disciplined posture: chest out, chin level, slow breathing
      rig.spine.rotation.x += -0.025 + 0.006 * Math.sin(breath * 1.6);
      const c = rig.clip;
      if (!c) return;
      const w = env(c);
      switch (c.name) {
        case 'lance': {
          const kick = c.phase === 'strike' ? (1 - c.k) ** 2 : 0;
          const ls = lanceSlot(rig) === 'armL' ? 1 : -1;
          // square the lance shoulder to the target, lean back into the beam
          rig.spine.rotation.y += -ls * 0.22 * w;
          rig.spine.rotation.x += (-0.04 - 0.1 * kick) * w;
          rig.head.rotation.y += ls * 0.18 * w;
          break;
        }
        case 'bolt': {
          const bs = boltSlot(rig) === 'armL' ? 1 : -1;
          const flick = c.phase === 'strike' ? Math.min(1, c.k / 0.35) : c.phase === 'recover' ? 1 : 0;
          rig.spine.rotation.y += bs * (0.18 - 0.38 * flick) * w;
          break;
        }
        case 'dash': {
          const d = c.dir ?? 1;
          rig.spine.rotation.z += -d * 0.22 * w;
          rig.spine.rotation.x += 0.08 * w;
          rig.head.rotation.z += d * 0.12 * w;
          break;
        }
        case 'stagger': {
          const e = c.phase === 'wind' ? Math.sin(Math.min(1, c.k) * Math.PI * 0.5) : w;
          rig.spine.rotation.x += -0.28 * e;
          rig.spine.rotation.z += 0.06 * e * Math.sin(rig.time * 20) * (c.phase === 'recover' ? 1 - c.k : 1);
          rig.head.rotation.x += -0.2 * e;
          break;
        }
      }
    },
  };
}

export function BODY(look: RobotLook): BodyBuild {
  const pal = new SpecialPalette(look, ROYAL_MATS);
  const torso = new THREE.Group();
  torso.userData.pdTorso = true;
  buildTorso(torso, pal);
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x103040, emissive: 0x40e0ff, emissiveIntensity: 1.4, roughness: 0.35, metalness: 0.1 });
  const core = new THREE.Mesh(cylZ(0.095, 0.07, 18), coreMat);
  core.position.copy(L.core).add(V(0, 0, -0.05));
  core.userData.pdCore = true;
  torso.add(core);
  const head = new THREE.Group();
  buildHead(head, pal);
  return { torso, head, coreMat, manipulator: null, animator: royalAnimator() };
}

export const TOOLS: Record<string, ToolSpec> = ROYAL_TOOLS;
