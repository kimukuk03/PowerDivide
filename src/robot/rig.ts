import * as THREE from 'three';
import { PARTS, type AttackStyle, type SlotId } from '../config/parts';
import { buildPartModel, type PartModel } from './partModels';
import { clamp, dampAngle, disposeObject, easeOut, lerp, mesh, stdMat } from '../core/utils';

/**
 * Modular robot rig.
 *
 * root (world position, never rotated)
 *  ├─ legs   (yaw = movement direction)  -> hips, legL/legR pivots
 *  └─ upper  (yaw = aim direction)       -> torso, head, core, shoulder pads, sockets
 *       sockets: armL / armR / back(extra)  each = socket(position) > pivot(animation) > mount(part alignment) > model
 *
 * Head / torso / legs / shoulders / core are separate objects too, so they can be swapped
 * the same way in a later phase. In Phase 1 only armL, armR and extra(back) are swappable.
 * Local forward is +Z; the robot's left side is +X.
 */

export const SOCKET_LAYOUT = {
  hipHeight: 0.95,
  head: new THREE.Vector3(0, 0.98, 0),
  core: new THREE.Vector3(0, 0.42, 0.3),
  armL: new THREE.Vector3(0.62, 0.74, 0),
  armR: new THREE.Vector3(-0.62, 0.74, 0),
  back: new THREE.Vector3(0, 0.45, -0.3),
};

interface Socket {
  socket: THREE.Group;
  pivot: THREE.Group;
  mount: THREE.Group;
  model: PartModel | null;
  partId: string | null;
}

interface EmissiveEntry {
  mat: THREE.MeshStandardMaterial;
  base: THREE.Color;
  slot: SlotId | null;
}

const WHITE = new THREE.Color(0xffffff);
const RED = new THREE.Color(0xff2a10);
const CYAN = new THREE.Color(0x40e0ff);
const AMBER = new THREE.Color(0xffa020);
const LOWRED = new THREE.Color(0xff2020);
const tmpColor = new THREE.Color();

export const REST_ANGLE: Record<AttackStyle, number> = { jab: -0.3, slam: -0.35, shoot: -Math.PI / 2 };

/** Arm swing angle (rotation about X) for an attack style. */
export function armAngle(style: AttackStyle, windupFrac: number | null, sinceStrike: number): number {
  const rest = REST_ANGLE[style];
  if (style === 'jab') {
    if (windupFrac !== null) return lerp(rest, 0.55, easeOut(windupFrac));
    if (sinceStrike < 0.06) return lerp(0.55, -1.55, sinceStrike / 0.06);
    if (sinceStrike < 0.3) return lerp(-1.55, rest, (sinceStrike - 0.06) / 0.24);
    return rest;
  }
  if (style === 'slam') {
    if (windupFrac !== null) return lerp(rest, -2.9, easeOut(windupFrac));
    if (sinceStrike < 0.08) return lerp(-2.9, -0.6, sinceStrike / 0.08);
    if (sinceStrike < 0.35) return -0.6;
    if (sinceStrike < 0.8) return lerp(-0.6, rest, (sinceStrike - 0.35) / 0.45);
    return rest;
  }
  // shoot: aim forward, recoil kick after firing, slight raise while charging
  if (windupFrac !== null) return rest - 0.08 * windupFrac;
  if (sinceStrike < 0.12) return rest + 0.3 * (1 - sinceStrike / 0.12);
  return rest;
}

export class RobotRig {
  readonly root = new THREE.Group();
  readonly legs = new THREE.Group();
  readonly upper = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private head = new THREE.Group();
  private sockets: Record<SlotId, Socket>;
  private emissives: EmissiveEntry[] = [];
  private coreMat: THREE.MeshStandardMaterial;
  private coreBase = new THREE.Color();
  private walkPhase = 0;

  flash = 0;
  readonly telegraph: Record<SlotId, number> = { armL: 0, armR: 0, extra: 0 };
  /** 0..1, body lowered (used while installing parts). */
  crouch = 0;

  constructor(opts: { bodyColor: number; eyeColor: number; scale?: number }) {
    const body = stdMat(opts.bodyColor);
    const dark = stdMat(0x2a2c31);
    const eye = stdMat(opts.eyeColor, { emissive: opts.eyeColor, emissiveIntensity: 1 });
    this.coreMat = stdMat(0x103040, { emissive: 0x40e0ff, emissiveIntensity: 1 });
    const h = SOCKET_LAYOUT.hipHeight;

    // --- legs ---
    this.legs.add(mesh(new THREE.BoxGeometry(0.62, 0.25, 0.38), dark, 0, h, 0));
    for (const [leg, x] of [[this.legL, 0.2], [this.legR, -0.2]] as const) {
      leg.position.set(x, h - 0.05, 0);
      leg.add(mesh(new THREE.BoxGeometry(0.22, 0.48, 0.26), body, 0, -0.24, 0));
      leg.add(mesh(new THREE.BoxGeometry(0.17, 0.42, 0.2), dark, 0, -0.66, 0));
      leg.add(mesh(new THREE.BoxGeometry(0.26, 0.1, 0.38), body, 0, -0.86, 0.05));
      this.legs.add(leg);
    }

    // --- upper body ---
    this.upper.position.y = h;
    this.upper.add(mesh(new THREE.BoxGeometry(0.95, 0.82, 0.55), body, 0, 0.45, 0));
    this.upper.add(mesh(new THREE.BoxGeometry(0.7, 0.2, 0.45), dark, 0, 0.03, 0));
    const core = mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 14), this.coreMat, 0, 0, 0);
    core.rotation.x = Math.PI / 2;
    core.position.copy(SOCKET_LAYOUT.core);
    this.upper.add(core);
    // shoulder pads (fixed "shoulder" sockets)
    for (const s of [SOCKET_LAYOUT.armL, SOCKET_LAYOUT.armR]) {
      this.upper.add(mesh(new THREE.BoxGeometry(0.3, 0.16, 0.42), dark, s.x * 0.92, s.y + 0.2, 0));
    }
    // head
    this.head.position.copy(SOCKET_LAYOUT.head);
    this.head.add(mesh(new THREE.BoxGeometry(0.46, 0.36, 0.42), body, 0, 0.18, 0));
    this.head.add(mesh(new THREE.BoxGeometry(0.36, 0.08, 0.05), eye, 0, 0.2, 0.22));
    this.head.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 4), dark, 0.15, 0.45, -0.05));
    this.upper.add(this.head);

    const mkSocket = (pos: THREE.Vector3, outward: number): Socket => {
      const socket = new THREE.Group();
      socket.position.copy(pos);
      const pivot = new THREE.Group();
      pivot.rotation.z = outward;
      const mount = new THREE.Group();
      pivot.add(mount);
      socket.add(pivot);
      this.upper.add(socket);
      return { socket, pivot, mount, model: null, partId: null };
    };
    this.sockets = {
      armL: mkSocket(SOCKET_LAYOUT.armL, 0.1),
      armR: mkSocket(SOCKET_LAYOUT.armR, -0.1),
      extra: mkSocket(SOCKET_LAYOUT.back, 0),
    };

    this.root.add(this.legs, this.upper);
    this.root.scale.setScalar(opts.scale ?? 1);
    this.collectEmissives();
  }

  /** partId null => stub for arms, empty for the extra slot. */
  setPart(slot: SlotId, partId: string | null) {
    const s = this.sockets[slot];
    if (s.model) {
      s.mount.remove(s.model.object);
      disposeObject(s.model.object);
      s.model = null;
    }
    const id = partId ?? (slot === 'extra' ? null : 'stub');
    s.partId = partId;
    if (id) {
      const def = PARTS[id];
      const model = buildPartModel(def);
      const o = def.visual.mountOffset, r = def.visual.mountRotation;
      s.mount.position.set(o?.[0] ?? 0, o?.[1] ?? 0, o?.[2] ?? 0);
      s.mount.rotation.set(r?.[0] ?? 0, r?.[1] ?? 0, r?.[2] ?? 0);
      s.mount.add(model.object);
      s.model = model;
    }
    s.pivot.rotation.x = slot === 'extra' ? 0 : REST_ANGLE[id ? PARTS[id].weapon?.style ?? 'jab' : 'jab'];
    this.collectEmissives();
  }

  setArmAngle(slot: 'armL' | 'armR', angle: number) {
    this.sockets[slot].pivot.rotation.x = angle;
  }

  /** World position of the slot's muzzle (or tip if no muzzle). */
  muzzleWorld(slot: SlotId, out: THREE.Vector3) {
    const m = this.sockets[slot].model;
    const node = m?.muzzle ?? m?.tip ?? this.sockets[slot].socket;
    this.root.updateMatrixWorld(true);
    return node.getWorldPosition(out);
  }

  socketWorld(slot: SlotId, out: THREE.Vector3) {
    this.root.updateMatrixWorld(true);
    return this.sockets[slot].socket.getWorldPosition(out);
  }

  setCoreLevel(frac: number) {
    if (frac > 0.5) this.coreBase.copy(CYAN);
    else if (frac > 0.25) this.coreBase.copy(AMBER);
    else this.coreBase.copy(LOWRED).multiplyScalar(0.5 + 0.5 * Math.abs(Math.sin(performance.now() * 0.008)));
    const e = this.emissives.find((x) => x.mat === this.coreMat);
    if (e) e.base.copy(this.coreBase);
  }

  update(dt: number, move01: number, moveYaw: number, aimYaw: number) {
    this.legs.rotation.y = dampAngle(this.legs.rotation.y, moveYaw, 14, dt);
    this.upper.rotation.y = dampAngle(this.upper.rotation.y, aimYaw, 22, dt);

    this.walkPhase += dt * (4 + 7 * move01) * (move01 > 0.05 ? 1 : 0);
    const swing = Math.sin(this.walkPhase) * 0.65 * move01;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    const bob = Math.abs(Math.sin(this.walkPhase)) * 0.06 * move01;
    this.upper.position.y = SOCKET_LAYOUT.hipHeight + bob - this.crouch * 0.18;
    this.upper.rotation.x = this.crouch * 0.18;
    this.head.rotation.x = this.crouch * 0.35;

    this.flash = Math.max(0, this.flash - dt * 6);
    for (const e of this.emissives) {
      tmpColor.copy(e.base);
      const t = e.slot ? this.telegraph[e.slot] : 0;
      if (t > 0) tmpColor.lerp(RED, clamp(t, 0, 1));
      if (this.flash > 0) tmpColor.lerp(WHITE, this.flash);
      e.mat.emissive.copy(tmpColor);
    }
  }

  private collectEmissives() {
    const old = new Map(this.emissives.map((e) => [e.mat, e.base]));
    this.emissives = [];
    const visit = (obj: THREE.Object3D, slot: SlotId | null) => {
      obj.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
        if (this.emissives.some((e) => e.mat === m)) return;
        let base = old.get(m);
        if (!base) {
          base = m.emissive.clone().multiplyScalar(m.emissiveIntensity);
          m.emissiveIntensity = 1;
        }
        this.emissives.push({ mat: m, base, slot });
      });
    };
    // Socket contents first so they're tagged with their slot.
    (Object.keys(this.sockets) as SlotId[]).forEach((k) => visit(this.sockets[k].socket, k));
    visit(this.root, null);
  }

  dispose() {
    this.root.removeFromParent();
    disposeObject(this.root);
  }
}
