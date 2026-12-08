import * as THREE from 'three';
import type { TerrainKind } from '../config/parts';
import type { AABB } from '../core/collision';
import { disposeObject } from '../core/utils';
import type { Game } from './game';

export interface TerrainBox extends AABB {
  kind: TerrainKind;
  /** Only debris uses hp. */
  hp: number;
  maxHp: number;
  /** Visual for this collider (removed when the box breaks). */
  mesh: THREE.Object3D | null;
  color: number;
}

export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * Owns every terrain collider of the current run plus "rough ground" zones.
 * Debris boxes can be damaged (weapons) or crushed (tracked chassis / ram).
 */
export class Terrain {
  readonly boxes: TerrainBox[] = [];
  readonly rough: Rect[] = [];

  constructor(private game: Game) {}

  add(def: { x: number; z: number; w: number; d: number; h: number; kind?: TerrainKind; hp?: number; color?: number }, mesh: THREE.Object3D | null): TerrainBox {
    const box: TerrainBox = {
      minX: def.x - def.w / 2, maxX: def.x + def.w / 2,
      minZ: def.z - def.d / 2, maxZ: def.z + def.d / 2,
      height: def.kind === 'gap' ? 0 : def.h,
      kind: def.kind ?? 'solid',
      hp: def.hp ?? 30, maxHp: def.hp ?? 30,
      mesh,
      color: def.color ?? 0x5a5040,
    };
    this.boxes.push(box);
    return box;
  }

  /** Phase 8: removes a collider (an opened boss gate). The mesh is the caller's. */
  remove(box: TerrainBox) {
    const i = this.boxes.indexOf(box);
    if (i >= 0) this.boxes.splice(i, 1);
  }

  addRough(r: Rect) { this.rough.push(r); }

  isRough(x: number, z: number) {
    for (const r of this.rough) if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) return true;
    return false;
  }

  /** Damages a debris box. Returns true if it broke. Other kinds are indestructible. */
  damage(box: TerrainBox, amount: number): boolean {
    if (box.kind !== 'debris' || !this.boxes.includes(box)) return false;
    box.hp -= amount;
    if (box.mesh) {
      // small shake to show the hit
      box.mesh.position.x += (Math.random() - 0.5) * 0.06;
      box.mesh.position.z += (Math.random() - 0.5) * 0.06;
    }
    if (box.hp <= 0) { this.breakBox(box); return true; }
    return false;
  }

  /** Damages every debris box touching a circle (explosions, hammer slams). */
  damageRadius(x: number, z: number, r: number, amount: number) {
    for (const b of [...this.boxes]) {
      if (b.kind !== 'debris') continue;
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      if ((x - cx) ** 2 + (z - cz) ** 2 <= r * r) this.damage(b, amount);
    }
  }

  /** Instantly destroys a debris box (crushed by tracks / ram). */
  breakBox(box: TerrainBox) {
    const i = this.boxes.indexOf(box);
    if (i < 0 || box.kind !== 'debris') return;
    this.boxes.splice(i, 1);
    const c = new THREE.Vector3((box.minX + box.maxX) / 2, box.height * 0.6, (box.minZ + box.maxZ) / 2);
    const fx = this.game.effects;
    fx.debris(c, 9, box.color, 6);
    fx.debris(c, 4, 0x3a3c40, 5);
    fx.sparks(c, 10, 0xffc060, 6);
    fx.ringPulse(c, 0xc0a070, 1.8, 0.3);
    if (box.mesh) {
      box.mesh.removeFromParent();
      disposeObject(box.mesh);
      box.mesh = null;
    }
    // scrap piles hold a little steel
    if (Math.random() < 0.5) this.game.pickups.addResource('steel', 1, c);
  }
}
