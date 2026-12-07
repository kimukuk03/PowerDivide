import * as THREE from 'three';
import { GUARD_RAISED_ANGLE, REST_ANGLE, SOCKET_LAYOUT } from '../../robot/rig';
import type { AttackStyle } from '../../config/parts';
import { disposeTree, makePalette, node, type Tier } from './kit';
import { buildTorso, type TorsoId } from './upperDrafts';
import { buildHeadDraft, HEAD_SCALE, type HeadId } from './heads';
import { buildLegs, type LegsId, type Proportion } from './legDrafts';
import { buildArm, buildBackPack, PROPOSED_SLAM_REST, type ArmDraft, type ArmFixes, type ArmId } from './armDrafts';

export interface DraftConfig {
  head: HeadId;
  torso: TorsoId;
  prop: Proportion;
  legs: LegsId;
  armL: ArmId;
  armR: ArmId;
  back: boolean;
  /** Body (torso / head) material tier. */
  tier: Tier;
  /** Grafted parts (arms / legs / back) material tier; defaults to `tier`. */
  partTier?: Tier;
  guard: boolean;
  fix: ArmFixes;
  /** Whole-robot scale (enemy roles use their ENEMIES[].scale). */
  scale?: number;
}

export type MarkerKind = 'shoulder' | 'back' | 'head' | 'core' | 'hip' | 'legs' | 'muzzle' | 'tip' | 'held';

export interface Marker {
  kind: MarkerKind;
  label: string;
  obj: THREE.Object3D;
  /** Show local axes (sockets) or just a point (muzzle/tip). */
  axes: boolean;
}

/** Attack style per draft arm -> rest angle comes straight from the game's REST_ANGLE table. */
const STYLE: Record<ArmId, AttackStyle> = {
  // scrap = basic arm holding the plate: the game drives it with the shield behaviour (guard rest)
  stub: 'jab', basic: 'jab', hammer: 'slam', gun: 'shoot', laser: 'beam', blaster: 'shoot', scrap: 'guard', shield: 'guard',
};

export function restAngle(id: ArmId, fix: ArmFixes): number {
  const style = STYLE[id];
  if (style === 'slam' && fix.hammer) return PROPOSED_SLAM_REST;
  return REST_ANGLE[style];
}

/**
 * Draft robot with the SAME hierarchy as RobotRig (src/robot/rig.ts):
 * root > body > legs (mount > legs model) / upper (y = hipHeight) > torso, head, sockets.
 * Arm sockets: socket(position) > pivot(rot.z = ±0.1 outward, rot.x = rest angle) > mount > model.
 */
export class DraftRobot {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly legs = new THREE.Group();
  readonly upper = new THREE.Group();
  readonly markers: Marker[] = [];
  /** Nominal head block height (m) and its top above ground, for the proportion readout. */
  readonly headHeight: number;
  readonly headTop: number;
  /** Head socket node (for head close-up framing). */
  readonly headNode: THREE.Object3D;
  private legsAnim?: (t: number) => number;
  private hip: number;
  private arms: { pivot: THREE.Group; draft: ArmDraft }[] = [];

  constructor(readonly cfg: DraftConfig) {
    const pal = makePalette(cfg.tier);
    const partPal = makePalette(cfg.partTier ?? cfg.tier);
    const up = cfg.tier === 'upper';

    // legs
    const legsMount = new THREE.Group();
    this.legs.add(legsMount);
    const legs = buildLegs(cfg.legs, partPal, cfg.prop);
    legsMount.add(legs.object);
    this.legsAnim = legs.animate;
    this.hip = legs.hipHeight;
    this.markers.push({ kind: 'legs', label: `legs 마운트 (지면 원점, hipHeight ${legs.hipHeight.toFixed(2)})`, obj: legsMount, axes: true });

    // upper body
    this.upper.position.y = this.hip;
    this.upper.add(buildTorso(cfg.torso, { pal, up }));
    const head = new THREE.Group();
    head.position.copy(SOCKET_LAYOUT.head);
    const hd = buildHeadDraft(cfg.head, { pal, up });
    const h = hd.object;
    h.scale.setScalar(HEAD_SCALE[cfg.prop]);
    this.headHeight = hd.height * HEAD_SCALE[cfg.prop];
    this.headTop = this.hip + SOCKET_LAYOUT.head.y + this.headHeight;
    this.headNode = head;
    head.add(h);
    this.upper.add(head);
    this.markers.push({ kind: 'hip', label: 'upper 원점 (= hipHeight)', obj: this.upper, axes: true });
    this.markers.push({ kind: 'head', label: fmt('head', SOCKET_LAYOUT.head), obj: head, axes: false });
    const core = node().translateX(SOCKET_LAYOUT.core.x).translateY(SOCKET_LAYOUT.core.y).translateZ(SOCKET_LAYOUT.core.z);
    this.upper.add(core);
    this.markers.push({ kind: 'core', label: fmt('core', SOCKET_LAYOUT.core), obj: core, axes: false });

    const mkSocket = (key: 'armL' | 'armR', id: ArmId) => {
      const pos = SOCKET_LAYOUT[key];
      const side: 1 | -1 = key === 'armL' ? 1 : -1;
      const socket = new THREE.Group();
      socket.position.copy(pos);
      const pivot = new THREE.Group();
      pivot.rotation.z = side * 0.1;
      pivot.rotation.x = cfg.guard && (id === 'shield' || id === 'scrap') ? GUARD_RAISED_ANGLE : restAngle(id, cfg.fix);
      const mount = new THREE.Group();
      pivot.add(mount);
      socket.add(pivot);
      this.upper.add(socket);
      const draft = buildArm(id, partPal, side, cfg.fix);
      mount.add(draft.object);
      this.arms.push({ pivot, draft });
      this.markers.push({ kind: 'shoulder', label: `${key} 피벗 ${fmtV(pos)}`, obj: pivot, axes: true });
      if (draft.muzzle) this.markers.push({ kind: 'muzzle', label: `${key} muzzle`, obj: draft.muzzle, axes: false });
      else this.markers.push({ kind: 'tip', label: `${key} tip`, obj: draft.tip, axes: false });
      if (draft.held) this.markers.push({ kind: 'held', label: `${key} 손 (held)`, obj: draft.held, axes: true });
    };
    mkSocket('armL', cfg.armL);
    mkSocket('armR', cfg.armR);

    const back = new THREE.Group();
    back.position.copy(SOCKET_LAYOUT.back);
    this.upper.add(back);
    if (cfg.back) back.add(buildBackPack(partPal).object);
    this.markers.push({ kind: 'back', label: fmt('back(extra)', SOCKET_LAYOUT.back), obj: back, axes: true });

    this.body.add(this.legs, this.upper);
    this.root.add(this.body);
    this.root.scale.setScalar(cfg.scale ?? 1);
  }

  /** Total height (m), for the proportion readout. */
  height(): number {
    this.root.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(this.root).max.y - this.root.position.y;
  }

  /** World-space head centre (for close-up cameras). */
  headWorld(out: THREE.Vector3): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    this.headNode.getWorldPosition(out);
    out.y += this.headHeight * 0.5 * (this.cfg.scale ?? 1);
    return out;
  }

  update(t: number) {
    const bob = this.legsAnim?.(t) ?? 0;
    this.upper.position.y = this.hip + bob;
    for (const a of this.arms) a.draft.update?.(a.pivot.rotation.x);
  }

  dispose() {
    this.root.removeFromParent();
    disposeTree(this.root);
  }
}

const fmtV = (v: THREE.Vector3) => `(${v.x}, ${v.y}, ${v.z})`;
const fmt = (name: string, v: THREE.Vector3) => `${name} ${fmtV(v)}`;
