import * as THREE from 'three';
import { boxAtPoint } from '../core/collision';
import type { TerrainBox } from './terrain';
import type { Game } from './game';

export type Team = 'player' | 'enemy';

/**
 * Optional extras for `Projectiles.spawn` (all fields optional; omit for a plain rivet bullet).
 *
 * Explosive orb (Blaster Arm, enemy Hoppers): pass `blastRadius`. The orb explodes on contact
 * with an opposing robot, on terrain, on the ground (when lobbed) or at max range, and deals the
 * spawn `damage` to every opposing robot whose centre is within `blastRadius` (the drawn ring is
 * exactly that radius). No friendly fire / self damage: player orbs only hurt enemies, enemy orbs
 * only hurt the player (via `player.takeDamage(damage, dirFromBlastCentreToPlayer, knockback)`,
 * so a raised shield facing the blast reduces it). Player explosions also damage debris piles.
 *
 * e.g. enemy hopper: `g.projectiles.spawn('enemy', from, dir, 12, 14, 16, 5, { blastRadius: 2.2, color: 0xff7040 })`
 */
export interface ProjectileOpts {
  /** > 0 makes this an explosive orb with this blast radius (m). */
  blastRadius?: number;
  /** Visual. Defaults to 'orb' when blastRadius is set, else 'bullet'. */
  look?: 'bullet' | 'orb';
  /** Orb / explosion colour (default: purple for the player, orange for enemies). */
  color?: number;
  /** Orb visual radius (m), default 0.2. */
  size?: number;
  /** Contact radius vs robots (m). Default 0.18 for bullets, `size + 0.1` for orbs. */
  hitRadius?: number;
  /** Downward acceleration (m/s^2) for lobbed shots. They also explode/die on hitting the ground. */
  gravity?: number;
  /** Camera shake when the explosion goes off (default 0.15). */
  shake?: number;
}

interface Projectile {
  mesh: THREE.Object3D;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  knockback: number;
  team: Team;
  travelled: number;
  range: number;
  blastRadius: number;
  orb: boolean;
  color: number;
  hitRadius: number;
  gravity: number;
  shake: number;
  age: number;
  size: number;
}

const RADIUS = 0.18;
const ORB_COLOR: Record<Team, number> = { player: 0xb060ff, enemy: 0xff7a30 };

export class Projectiles {
  private list: Projectile[] = [];
  private geo = new THREE.CapsuleGeometry(0.07, 0.45, 2, 6);
  private orbGeo = new THREE.SphereGeometry(1, 14, 10);
  private orbCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private orbMats = new Map<number, THREE.MeshBasicMaterial>();
  private mats: Record<Team, THREE.MeshBasicMaterial> = {
    player: new THREE.MeshBasicMaterial({ color: 0x70e8ff }),
    enemy: new THREE.MeshBasicMaterial({ color: 0xff5a30 }),
  };

  constructor(private game: Game) {}

  /**
   * Fires a projectile. The first seven parameters are unchanged from Phase 1; `opts` adds orbs,
   * explosions and lobbing (see ProjectileOpts).
   */
  spawn(team: Team, from: THREE.Vector3, dir: THREE.Vector3, speed: number, damage: number, range: number, knockback = 1, opts: ProjectileOpts = {}) {
    const blastRadius = opts.blastRadius ?? 0;
    const orb = (opts.look ?? (blastRadius > 0 ? 'orb' : 'bullet')) === 'orb';
    const color = opts.color ?? ORB_COLOR[team];
    const size = opts.size ?? 0.2;
    let mesh: THREE.Object3D;
    if (orb) {
      // white-hot core inside an additive coloured glow shell
      const core = new THREE.Mesh(this.orbGeo, this.orbCoreMat);
      core.scale.setScalar(size * 0.55);
      const shell = new THREE.Mesh(this.orbGeo, this.orbMat(color));
      shell.scale.setScalar(size);
      mesh = new THREE.Group();
      mesh.add(core, shell);
    } else {
      mesh = new THREE.Mesh(this.geo, this.mats[team]);
      // capsule is Y-aligned; point it along the flight direction
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    }
    mesh.traverse((o) => { o.userData.sharedResources = true; });
    mesh.position.copy(from);
    this.game.scene.add(mesh);
    this.list.push({
      mesh, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), damage, knockback, team, travelled: 0, range,
      blastRadius, orb, color, size,
      hitRadius: opts.hitRadius ?? (orb ? size + 0.1 : RADIUS),
      gravity: opts.gravity ?? 0,
      shake: opts.shake ?? 0.15,
      age: 0,
    });
  }

  private orbMat(color: number) {
    let m = this.orbMats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
      this.orbMats.set(color, m);
    }
    return m;
  }

  update(dt: number) {
    const g = this.game;
    const step = new THREE.Vector3();
    const prev = new THREE.Vector3();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      if (p.gravity) p.vel.y -= p.gravity * dt;
      // sub-step so fast bullets don't tunnel through thin walls / robots
      const dist = p.vel.length() * dt;
      const n = Math.max(1, Math.ceil(dist / 0.3));
      step.copy(p.vel).multiplyScalar(dt / n);
      let dead = false;
      for (let k = 0; k < n && !dead; k++) {
        prev.copy(p.pos);
        p.pos.add(step);
        p.travelled += step.length();
        const wall = boxAtPoint(p.pos.x, p.pos.y, p.pos.z, g.obstacles);
        const ground = p.gravity > 0 && p.pos.y <= 0.05;
        if (p.blastRadius > 0) {
          // explosive orb: blow up at the last free position on any contact
          if (wall || ground || p.travelled > p.range) {
            this.explode(p.team, wall ? prev : p.pos, p.blastRadius, p.damage, p.knockback, p.color, p.shake, p.vel);
            dead = true;
            break;
          }
          if (this.touchesTarget(p)) {
            this.explode(p.team, p.pos, p.blastRadius, p.damage, p.knockback, p.color, p.shake, p.vel);
            dead = true;
            break;
          }
          continue;
        }
        if (wall && p.team === 'player') g.terrain.damage(wall as TerrainBox, p.damage);
        if (p.travelled > p.range || wall || ground) {
          g.effects.sparks(p.pos, 4, p.team === 'player' ? 0x9ff0ff : 0xffa070, 4);
          dead = true;
          break;
        }
        if (p.team === 'player') {
          for (const e of g.enemies) {
            if (!e.alive) continue;
            if (p.orb ? this.orbHitsEnemy(p, e) : e.hitTest(p.pos, p.hitRadius)) {
              const dir = p.vel.clone().setY(0).normalize();
              e.takeDamage(p.damage, dir, p.knockback);
              g.effects.sparks(p.pos, 8, 0xffe080, 6);
              g.effects.flash(p.pos, 0xffffff, 0.25);
              dead = true;
              break;
            }
          }
        } else if (g.player.alive && g.player.hitTest(p.pos, p.hitRadius)) {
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
        if (p.orb) {
          // pulsing orb + short glowing trail
          const s = 1 + Math.sin(p.age * 40) * 0.12;
          p.mesh.scale.setScalar(s);
          g.effects.glint(p.pos, p.color, p.size * 0.7, 0.16);
        }
      }
    }
  }

  /** Orbs test horizontally (generous for small robots) with a loose height check. */
  private orbHitsEnemy(p: Projectile, e: Game['enemies'][number]) {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    const rr = e.radius + p.hitRadius;
    return dx * dx + dz * dz < rr * rr && p.pos.y <= e.height + 0.3;
  }

  private touchesTarget(p: Projectile) {
    const g = this.game;
    if (p.team === 'player') return g.enemies.some((e) => e.alive && this.orbHitsEnemy(p, e));
    return g.player.alive && g.player.hitTest(p.pos, p.hitRadius);
  }

  /**
   * Explosion centred on `pos` (horizontal radius). Damages every opposing robot whose centre is
   * within `radius`, plus debris piles for player explosions. Public so other code can trigger
   * blasts directly (e.g. self-destructing enemies). `fallbackDir` is used when a robot sits
   * exactly on the centre.
   */
  explode(team: Team, pos: THREE.Vector3, radius: number, damage: number, knockback: number, color = ORB_COLOR[team], shake = 0.15, fallbackDir?: THREE.Vector3) {
    const g = this.game;
    const c = pos.clone();
    const dirTo = (x: number, z: number) => {
      const d = new THREE.Vector3(x - c.x, 0, z - c.z);
      if (d.lengthSq() < 1e-6) d.set(fallbackDir?.x ?? 0, 0, fallbackDir?.z ?? 1);
      return d.lengthSq() < 1e-6 ? d.set(0, 0, 1) : d.normalize();
    };
    let hits = 0;
    if (team === 'player') {
      for (const e of g.enemies) {
        if (!e.alive) continue;
        if (Math.hypot(e.pos.x - c.x, e.pos.z - c.z) > radius) continue;
        const dir = dirTo(e.pos.x, e.pos.z);
        e.takeDamage(damage, dir, knockback);
        const hp = e.pos.clone().setY(1.2 * e.def.scale);
        g.effects.sparks(hp, 10, 0xe0b0ff, 7);
        g.effects.flash(hp, 0xffffff, 0.35, 0.07);
        hits++;
      }
      g.terrain.damageRadius(c.x, c.z, radius, damage);
    } else if (g.player.alive && Math.hypot(g.player.pos.x - c.x, g.player.pos.z - c.z) <= radius) {
      g.player.takeDamage(damage, dirTo(g.player.pos.x, g.player.pos.z), knockback);
      hits++;
    }
    g.effects.explosion(c, radius, color);
    g.camera.addShake(shake + (hits ? 0.05 : 0));
    g.audio.play('plasmaBoom', 0.05);
    if (hits && team === 'player') g.hitstop(0.03);
  }

  clear() {
    for (const p of this.list) this.game.scene.remove(p.mesh);
    this.list = [];
  }
}
