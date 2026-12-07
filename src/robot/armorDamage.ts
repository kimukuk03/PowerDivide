import * as THREE from 'three';
import { DAMAGE } from '../config/damage';
import { armorTagOf, type ArmorTag, type RigFxSink } from './contract';

/**
 * Visual armour loss / restore for one robot (Agent B owns this file).
 * CONTRACT STUB (main agent): hides / shows tagged plates by stage, no flying debris yet.
 *
 * API used by rig.ts (keep the signatures):
 *   new ArmorDamage(root)            root = rig.root
 *   rescan()                         after any part swap / held item change: re-collect tagged plates,
 *                                    apply the CURRENT stage instantly (no debris, no sound)
 *   setHealth(hp01, hitDirLocal?)    every step; cheap when the stage does not change.
 *                                    hitDirLocal = hit direction in `upper` space (attacker -> robot) or null
 *   forceStage(stage | null)         debug / review override (null = follow health)
 *   update(dt, fx, world)            per frame: flying plates, sparks; world = scene parent for debris
 *   stage                            current stage 0..4
 *   dispose()
 * Rules: never spawn unlimited debris; repair (stage going down) restores plates with a short weld
 * effect; detached plates are cosmetic only (no pickups -> no scrap duplication).
 */
export function stageFor(hp01: number): number {
  let s = 0;
  for (const t of DAMAGE.stageAt) if (hp01 <= t) s++;
  return s;
}

export class ArmorDamage {
  private plates: { obj: THREE.Object3D; tag: ArmorTag }[] = [];
  private hpStage = 0;
  private forced: number | null = null;

  constructor(private root: THREE.Object3D) {}

  get stage(): number {
    return this.forced ?? this.hpStage;
  }

  rescan() {
    this.plates = [];
    this.root.traverse((o) => {
      const tag = armorTagOf(o);
      if (tag) this.plates.push({ obj: o, tag });
    });
    this.apply();
  }

  setHealth(hp01: number, _hitDirLocal?: THREE.Vector3 | null) {
    const s = stageFor(hp01);
    if (s === this.hpStage) return;
    this.hpStage = s;
    this.apply();
  }

  forceStage(stage: number | null) {
    this.forced = stage;
    this.apply();
  }

  update(_dt: number, _fx: RigFxSink | null, _world: THREE.Object3D | null) {}

  private apply() {
    const st = this.stage;
    for (const p of this.plates) p.obj.visible = st < DAMAGE.zoneStage[p.tag.zone];
  }

  dispose() {
    this.plates = [];
  }
}
