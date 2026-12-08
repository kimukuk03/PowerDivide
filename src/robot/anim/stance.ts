import * as THREE from 'three';
import type { RobotRig } from '../rig';
import type { ArmPose, Stance } from '../contract';
import { Palette, bbox, box, cyl, cylZ, part, sph, torus } from '../models/bodyKit';

/**
 * Phase 7: idle body language (contract.ts `Stance`). Owned by the art / animation work.
 *
 * Called by the rig every frame AFTER the normal pose was solved:
 *  - applyStanceBody(rig, dt): adds spine / head offsets (after applyBodyPose), updates the blend and
 *    places the stance props
 *  - applyStanceArm(rig, slot, pose): bends the solved arm pose toward the stance pose (in place)
 * The stance fades out (weight -> 0) while the rig runs an action (graft / salvage...), while the arm
 * is attacking (drive changed less than 0.5 s ago) and for dead / limp rigs; it never touches
 * gameplay values (aim, hitboxes, movement).
 *
 * Readability (45° camera, ~15-19 m): every stance is a big whole-body shape (lean, arm silhouette)
 * plus a slow loop (weight shift, gestures, tremble); each robot gets its own phase / tempo / amplitude
 * so a group never moves in lockstep. Heavy "bent" stances (work / weld / fitPlate / cower) ease off
 * while the robot walks.
 *
 * Props (decoration only, lazily created under rig.spine, hidden when not used, disposed with the rig
 * through rig.dispose() -> disposeObject(root)): 'carry' = scrap bundle between both hands,
 * 'fitPlate' = armour plate held to the own chest by the lead hand, 'weld' = welding torch in the
 * lead hand (sparks come from the NPC logic). They follow the real hand positions (wrist nodes), so
 * any arm part / length works; no rig hook needed.
 */
interface StanceState {
  cur: Stance;
  w: number;
  t: number;
  /** per-robot tempo / amplitude variation */
  tempo: number;
  amp: number;
  /** 0..1 eases bent stances off while walking */
  still: number;
  props: Partial<Record<PropKind, THREE.Object3D>>;
  pal: Palette | null;
}
type PropKind = 'carry' | 'plate' | 'torch';
const STATE = new WeakMap<RobotRig, StanceState>();

function stateOf(rig: RobotRig): StanceState {
  let s = STATE.get(rig);
  if (!s) STATE.set(rig, (s = { cur: 'neutral', w: 0, t: Math.random() * 10, tempo: 0.85 + Math.random() * 0.3, amp: 0.85 + Math.random() * 0.3, still: 1, props: {}, pal: null }));
  return s;
}

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Smooth 0..1 square wave (period p seconds, duty 50 %), for alternating gestures. */
const swap = (t: number, p: number) => 0.5 + 0.5 * Math.tanh(Math.sin((t / p) * Math.PI * 2) * 4);
const BENT: ReadonlySet<Stance> = new Set<Stance>(['work', 'weld', 'fitPlate', 'cower']);

/** Blend weight of the current stance (0..1). */
export function stanceWeight(rig: RobotRig): number {
  return STATE.get(rig)?.w ?? 0;
}

export function applyStanceBody(rig: RobotRig, dt: number) {
  const s = stateOf(rig);
  s.t += dt * s.tempo;
  const want = rig.limp || rig.action.kind !== 'none' ? 'neutral' : rig.stance;
  if (want !== s.cur) {
    // fade the old stance out before the new one fades in
    s.w = damp(s.w, 0, 8, dt);
    if (s.w < 0.05) s.cur = want;
  } else s.w = damp(s.w, want === 'neutral' ? 0 : 1, 4, dt);
  const speed = Math.hypot(rig.localVel.x, rig.localVel.z);
  s.still = damp(s.still, clamp01(1.4 - speed), 6, dt);
  if (s.w < 0.002 || s.cur === 'neutral') { hideProps(s); return; }
  const w = s.w * (BENT.has(s.cur) ? 0.35 + 0.65 * s.still : 1), t = s.t, a = s.amp;
  let pitch = 0, roll = 0, yaw = 0, head = 0, headYaw = 0, drop = 0;
  switch (s.cur) {
    case 'relaxed':
      // slouch + slow weight shift + looking around
      pitch = 0.07 + Math.sin(t * 0.5) * 0.02; roll = Math.sin(t * 0.45) * 0.045 * a;
      head = 0.08 + Math.sin(t * 0.23) * 0.06; headYaw = Math.sin(t * 0.31) * 0.65 * a + Math.sin(t * 0.83) * 0.12;
      break;
    case 'chat':
      // turned a little toward the partner, nodding, rocking
      pitch = 0.03 + Math.sin(t * 0.9) * 0.02; yaw = Math.sin(t * 0.35) * 0.12; roll = Math.sin(t * 0.7) * 0.03;
      head = -0.06 + Math.max(0, Math.sin(t * 2.3)) * 0.12 * a; headYaw = Math.sin(t * 0.5) * 0.25;
      break;
    case 'aggressive':
      // hunched forward, bouncing on the toes, shoulders swinging (swagger)
      pitch = 0.2 + Math.sin(t * 4.2) * 0.03; roll = Math.sin(t * 2.1) * 0.08 * a; yaw = Math.sin(t * 1.05) * 0.12;
      head = -0.16; headYaw = Math.sin(t * 0.6) * 0.2; drop = 0.03 + Math.abs(Math.sin(t * 4.2)) * 0.02;
      break;
    case 'threaten':
      // lead shoulder forward, chest out, head jutting
      pitch = 0.16 + Math.sin(t * 6) * 0.015; yaw = -0.28; roll = 0.06;
      head = -0.2 + Math.sin(t * 9) * 0.03;
      break;
    case 'cower':
      // folded forward, head tucked, trembling
      pitch = 0.62; roll = Math.sin(t * 13) * 0.025; yaw = Math.sin(t * 0.9) * 0.08;
      head = 0.55; headYaw = Math.sin(t * 0.7) * 0.25; drop = 0.1;
      break;
    case 'work':
      // bent over the ground, rocking with the sorting motion, glancing up now and then
      pitch = 0.66 + Math.sin(t * 1.3) * 0.07 * a; yaw = Math.sin(t * 0.65) * 0.14;
      head = 0.35 - Math.max(0, Math.sin(t * 0.21)) * 0.3; headYaw = Math.sin(t * 0.4) * 0.2; drop = 0.06;
      break;
    case 'weld':
      // leaning in over the work, steady, tiny jitter
      pitch = 0.36; yaw = 0.18; head = 0.42 + Math.sin(t * 23) * 0.01; headYaw = -0.12; drop = 0.04;
      break;
    case 'carry':
      // leaning back against the load, heavy steps
      pitch = -0.1 + Math.sin(t * 1.6) * 0.02; roll = Math.sin(t * 0.8) * 0.03; head = 0.14;
      break;
    case 'fitPlate':
      // twisted toward the plate on the own chest, looking down at it
      pitch = 0.2; yaw = 0.3; roll = -0.06; head = 0.62; headYaw = 0.35;
      break;
  }
  rig.spine.rotation.x += pitch * w;
  rig.spine.rotation.y += yaw * w;
  rig.spine.rotation.z += roll * w;
  rig.spine.position.y -= drop * w;
  rig.head.rotation.x += head * w;
  rig.head.rotation.y += headYaw * w;
  updateProps(rig, s);
}

export function applyStanceArm(rig: RobotRig, slot: 'armL' | 'armR', pose: ArmPose) {
  const s = STATE.get(rig);
  if (!s || s.w < 0.002 || s.cur === 'neutral') return;
  const d = rig.drives[slot];
  // attacking arm (drive moved recently) keeps its combat pose
  const w = s.w * clamp01((d.time - 0.4) * 2) * (BENT.has(s.cur) ? 0.4 + 0.6 * s.still : 1);
  if (w <= 0) return;
  const side = d.side, a = s.amp;
  const t = s.t + (side > 0 ? 0 : 1.7);
  const lead = side > 0; // left arm leads one-handed stances
  // targets: shoulder pitch, yaw toward the body centre (mirrored below), outward roll, elbow, wrist
  let sp = pose.shoulderPitch, yi = 0, ro = pose.shoulderRoll * side, el = pose.elbow, wr = pose.wrist;
  switch (s.cur) {
    case 'relaxed':
      sp = -0.06 + Math.sin(t * 0.9) * 0.06 * a; ro = 0.04; el = -0.22 + Math.sin(t * 0.9 + 0.6) * 0.06; wr = 0.1;
      break;
    case 'chat': {
      // the two arms take turns gesturing (open hand rising and falling)
      const g = lead ? swap(s.t, 5.2) : 1 - swap(s.t, 5.2);
      const beat = Math.max(0, Math.sin(t * 3.1)) * a;
      sp = -0.1 - g * (0.55 + beat * 0.35); yi = 0.12 + g * 0.18; ro = 0.05 + g * 0.1; el = -0.35 - g * (0.9 - beat * 0.3); wr = -0.2 * g;
      break;
    }
    case 'aggressive': {
      // boxer guard, fists bobbing, occasional feint
      const feint = Math.max(0, Math.sin(t * 0.9 + (lead ? 0 : 2))) ** 8;
      sp = -1.0 - Math.sin(t * 4.2 + side) * 0.08 - feint * 0.35; yi = 0.3; ro = 0.12; el = -1.95 + feint * 0.9; wr = -0.25;
      break;
    }
    case 'threaten':
      if (lead) { sp = -1.85 + Math.sin(t * 9) * 0.07; yi = 0.12; ro = 0.05; el = -0.3 + Math.sin(t * 9 + 1) * 0.06; wr = -0.35; }
      else { sp = -0.55; yi = -0.1; ro = 0.38; el = -1.75; wr = -0.3; }
      break;
    case 'cower':
      // forearms crossed over the head, shaking
      sp = -2.45 + Math.sin(t * 14) * 0.04; yi = 0.5; ro = 0.22; el = -2.15 + Math.sin(t * 15 + 1) * 0.04; wr = -0.4;
      break;
    case 'work': {
      // both hands down at the ground in front, alternating pick-and-sort reaches
      const r = Math.sin(t * 2.4 + (lead ? 0 : Math.PI));
      sp = -0.75 + r * 0.32 * a; yi = 0.28; ro = 0.02; el = -0.45 - Math.max(0, -r) * 0.55; wr = -0.3 + r * 0.2;
      break;
    }
    case 'weld':
      if (lead) { sp = -1.05 + Math.sin(t * 31) * 0.012; yi = 0.32; ro = 0.0; el = -0.6; wr = -0.45; }
      else { sp = -0.7; yi = 0.4; ro = 0.05; el = -1.25 + Math.sin(t * 0.8) * 0.05; wr = -0.2; }
      break;
    case 'carry':
      // both forearms forward under the load in front of the chest
      sp = -0.72 + Math.sin(t * 1.6) * 0.03; yi = 0.42; ro = -0.06; el = -1.0; wr = -0.25;
      break;
    case 'fitPlate':
      if (lead) { sp = -1.05; yi = 0.62; ro = -0.1; el = -1.75; wr = -0.2; }
      else { const tap = Math.max(0, Math.sin(t * 7)) * 0.16; sp = -0.95 - tap; yi = 0.5; ro = -0.05; el = -1.55 + tap * 0.6; wr = -0.4; }
      break;
  }
  pose.shoulderPitch += (sp - pose.shoulderPitch) * w;
  pose.shoulderYaw += (-side * yi - pose.shoulderYaw) * w;
  pose.shoulderRoll += (side * ro - pose.shoulderRoll) * w;
  pose.elbow += (el - pose.elbow) * w;
  pose.wrist += (wr - pose.wrist) * w;
}

// ------------------------------------------------------------------ props
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

function hideProps(s: StanceState) {
  for (const k in s.props) s.props[k as PropKind]!.visible = false;
}

/** Hand centre (spine space) of an arm: wrist + 0.13 m along the forearm. false = no jointed arm. */
function hand(rig: RobotRig, slot: 'armL' | 'armR', out: THREE.Vector3): boolean {
  const arm = rig.sockets[slot].model?.arm;
  if (!arm) return false;
  arm.wrist.updateWorldMatrix(true, false);
  out.set(0, -0.13, 0).applyMatrix4(arm.wrist.matrixWorld);
  rig.spine.worldToLocal(out);
  return true;
}

function prop(rig: RobotRig, s: StanceState, kind: PropKind): THREE.Object3D {
  let p = s.props[kind];
  if (p) return p;
  // lower-tier scrap palette for loads / plates; the torch uses the robot's own tier
  s.pal ??= new Palette({ ...rig.look, tier: 'lower' });
  const pal = kind === 'torch' ? new Palette(rig.look) : s.pal;
  const at = new THREE.Vector3();
  if (kind === 'carry') {
    p = part(rig.spine, pal, 'stanceProp:carry', at, (b) => {
      // bundle of scrap: dented crate with a hazard band, bent plates and a pipe on top, straps
      b.add('armor2', bbox(0.58, 0.28, 0.36, 0.02), 0, 0, 0.0, 0.05, 0.06, 0);
      b.add('hazard', box(0.59, 0.06, 0.365), 0, 0.02, 0.0, 0.05, 0.06, 0);
      b.add('rust', bbox(0.46, 0.04, 0.38, 0.008), 0.03, 0.17, 0.0, 0.12, -0.1, 0.06);
      b.add('armor', bbox(0.32, 0.035, 0.28, 0.006), -0.08, 0.21, 0.03, -0.08, 0.2, -0.05);
      for (const x of [-0.18, 0.18]) b.add('rubber', box(0.04, 0.3, 0.38), x, 0.01, 0, 0.05, 0.06, 0);
      b.add('rod', cyl(0.022, 0.022, 0.5, 6), -0.02, 0.25, 0, 0, 0, Math.PI / 2 - 0.25);
    });
  } else if (kind === 'plate') {
    p = part(rig.spine, pal, 'stanceProp:plate', at, (b) => {
      // salvaged armour plate held flat against the chest (normal +Z), bright bare-metal edge
      b.add('armor2', bbox(0.5, 0.4, 0.04, 0.012), 0, 0, 0, 0, 0, 0.08);
      b.add('trim', box(0.52, 0.03, 0.045), 0, 0.19, 0.0, 0, 0, 0.08);
      b.add('rust', box(0.18, 0.12, 0.01), -0.1, -0.07, 0.024, 0, 0, 0.3);
      b.bolts('trim', [[0.19, 0.15, 0.025], [-0.19, 0.13, 0.025], [0.18, -0.15, 0.025]], 'z', 0.016);
    });
  } else {
    p = part(rig.spine, pal, `stanceProp:torch:${pal.tk}`, at, (b) => {
      // welding torch: grip + gas hose stub + nozzle with a hot tip (points along +Z)
      b.add('frame', cylZ(0.03, 0.16, 8), 0, 0, 0.02);
      b.add('rod', cylZ(0.012, 0.12, 6), 0, -0.02, 0.15, -0.5, 0, 0);
      b.add('lamp', sph(0.022, 6, 4), 0, -0.05, 0.21);
      b.add('rubber', torus(0.06, 0.012, 4, 8, Math.PI), 0, -0.03, -0.08, 0, Math.PI / 2, 0);
    });
  }
  p.traverse((o) => { (o as THREE.Mesh).castShadow = false; });
  p.name = 'stanceProp:' + kind;
  p.visible = false;
  s.props[kind] = p;
  return p;
}

function updateProps(rig: RobotRig, s: StanceState) {
  const want: PropKind | null = s.cur === 'carry' ? 'carry' : s.cur === 'fitPlate' ? 'plate' : s.cur === 'weld' ? 'torch' : null;
  for (const k in s.props) if (k !== want) s.props[k as PropKind]!.visible = false;
  if (!want || s.w < 0.55) { if (want && s.props[want]) s.props[want]!.visible = false; return; }
  rig.spine.updateWorldMatrix(true, false);
  if (want === 'carry') {
    if (!hand(rig, 'armL', _a) || !hand(rig, 'armR', _b)) return;
    const p = prop(rig, s, 'carry');
    p.position.addVectors(_a, _b).multiplyScalar(0.5);
    p.position.y += 0.08;
    p.rotation.set(0, 0, Math.atan2(_a.y - _b.y, _a.x - _b.x) * 0.5);
    p.visible = true;
  } else if (want === 'plate') {
    if (!hand(rig, 'armL', _a)) return;
    const p = prop(rig, s, 'plate');
    // pressed onto the chest in front of the lead hand
    p.position.set(_a.x - 0.08, _a.y + 0.04, Math.max(_a.z + 0.06, 0.5));
    p.rotation.set(-0.15, 0.25, 0.1);
    p.visible = true;
  } else {
    if (!hand(rig, 'armL', _a)) return;
    const p = prop(rig, s, 'torch');
    const arm = rig.sockets.armL.model!.arm!;
    // nozzle continues the forearm direction (down-forward at the work)
    p.position.copy(_a);
    p.lookAt(_b.set(0, -0.4, 0).applyMatrix4(arm.wrist.matrixWorld));
    p.visible = true;
  }
}

