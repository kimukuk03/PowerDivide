import * as THREE from 'three';
import { boxAtPoint } from '../core/collision';
import type { TerrainBox } from './terrain';
import type { Game } from './game';

export type Team = 'player' | 'enemy';

interface Projectile {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  knockback: number;
  team: Team;
  travelled: number;
  range: number;
}

const RADIUS = 0.18;

export class Projectiles {
  private list: Projectile[] = [];
  private geo = new THREE.CapsuleGeometry(0.07, 0.45, 2, 6);
  private mats: Record<Team, THREE.MeshBasicMaterial> = {
    player: new THREE.MeshBasicMaterial({ color: 0x70e8ff }),
    enemy: new THREE.MeshBasicMaterial({ color: 0xff5a30 }),
  };

  constructor(private game: Game) {}

  spawn(team: Team, from: THREE.Vector3, dir: THREE.Vector3, speed: number, damage: number, range: number, knockback = 1) {
    const mesh = new THREE.Mesh(this.geo, this.mats[team]);
    mesh.userData.sharedResources = true;
    mesh.position.copy(from);
    // capsule is Y-aligned; point it along the flight direction
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.game.scene.add(mesh);
    this.list.push({ mesh, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), damage, knockback, team, travelled: 0, range });
  }

  update(dt: number) {
    const g = this.game;
    const step = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      // sub-step so fast bullets don't tunnel through thin walls / robots
      const dist = p.vel.length() * dt;
      const n = Math.max(1, Math.ceil(dist / 0.3));
      step.copy(p.vel).multiplyScalar(dt / n);
      let dead = false;
      for (let k = 0; k < n && !dead; k++) {
        p.pos.add(step);
        p.travelled += step.length();
        const wall = boxAtPoint(p.pos.x, p.pos.y, p.pos.z, g.obstacles);
        if (wall && p.team === 'player') g.terrain.damage(wall as TerrainBox, p.damage);
        if (p.travelled > p.range || wall) {
          g.effects.sparks(p.pos, 4, p.team === 'player' ? 0x9ff0ff : 0xffa070, 4);
          dead = true;
          break;
        }
        if (p.team === 'player') {
          for (const e of g.enemies) {
            if (!e.alive) continue;
            if (e.hitTest(p.pos, RADIUS)) {
              const dir = p.vel.clone().setY(0).normalize();
              e.takeDamage(p.damage, dir, p.knockback);
              g.effects.sparks(p.pos, 8, 0xffe080, 6);
              g.effects.flash(p.pos, 0xffffff, 0.25);
              dead = true;
              break;
            }
          }
        } else if (g.player.alive && g.player.hitTest(p.pos, RADIUS)) {
          const dir = p.vel.clone().setY(0).normalize();
          g.player.takeDamage(p.damage, dir, p.knockback);
          g.effects.sparks(p.pos, 8, 0xff8040, 6);
          dead = true;
        }
      }
      if (dead) {
        this.game.scene.remove(p.mesh);
        this.list.splice(i, 1);
      } else {
        p.mesh.position.copy(p.pos);
      }
    }
  }

  clear() {
    for (const p of this.list) this.game.scene.remove(p.mesh);
    this.list = [];
  }
}
