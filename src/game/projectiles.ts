import * as THREE from 'three';
import { boxAtPoint } from '../core/collision';
import type { TerrainBox } from './terrain';
import type { Game } from './game';
import { isHostile, type Combatant } from './combat';

export type Team = 'player' | 'enemy';

/**
 * Projectile visuals. Phase 6 (conventional weapons):
 *  - 'rivet'  dark metal slug + short bright tracer (rivet gun, NPC ranged). 'bullet' = same look.
 *  - 'shell'  autocannon shell: dark slug with a brass band, orange tracer and a thin smoke trail.
 *  - 'orb'    legacy glowing energy orb (kept for future high-tech weapons).
 */
export type ProjectileLook = 'bullet' | 'rivet' | 'orb' | 'shell';

/**
 * Optional extras for `Projectiles.spawn` (all fields optional; omit for a plain rivet).
 *
 * Explosive round (autocannon / enemy blasters): pass `blastRadius`. It explodes on contact with
 * an opposing robot, on terrain, on the ground (when lobbed) or at max range, and deals the spawn
 * `damage` to every opposing robot whose centre is within `blastRadius` (the drawn ring is exactly
 * that radius). No friendly fire / self damage: player rounds only hurt enemies, enemy rounds only
 * hurt the player (via `player.takeDamage(damage, dirFromBlastCentreToPlayer, knockback)`, so a
 * raised shield facing the blast reduces it). Player explosions also damage debris piles.
 *
 * e.g. enemy autocannon: `g.projectiles.spawn('enemy', from, dir, 12, 14, 16, 5, { blastRadius: 2.2, look: 'shell' })`
 */
export interface ProjectileOpts {
  /** > 0 makes this an explosive round with this blast radius (m). */
  blastRadius?: number;
  /** Visual. Defaults to 'shell' when blastRadius is set, else 'rivet'. */
  look?: ProjectileLook;
  /** Orb / plasma explosion colour (orbs only; shells and rivets use team tracer colours). */
  color?: number;
  /** Visual radius (m), default 0.2 (shells scale with it). */
  size?: number;
  /** Contact radius vs robots (m). Default 0.18 for rivets, `size + 0.1` for explosive rounds. */
  hitRadius?: number;
  /** Downward acceleration (m/s^2) for lobbed shots. They also explode/die on hitting the ground. */
  gravity?: number;
  /** Camera shake when the explosion goes off (default 0.15). */
  shake?: number;
  /**
   * Phase 3: the robot that fired. Hits every robot hostile to it (see combat.isHostile), so NPC
   * shots can hit other factions and the player. Omitted: team 'player' = the player fired;
   * team 'enemy' = hits the player only (legacy behaviour).
   */
  source?: Combatant | null;
  /** Phase 6.1: fraction of damage that skips armour. */
  pierce?: number;
  /** Phase 6.1: long bright tracer (machine guns). */
  tracer?: boolean;
}

interface Projectile {
  mesh: THREE.Object3D;
  poolKey: string;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  knockback: number;
  team: Team;
  travelled: number;
  range: number;
  blastRadius: number;
  look: 'rivet' | 'orb' | 'shell';
  /** Explosive round: generous horizontal hit test (gameplay unchanged from the Phase 2 orb). */
  area: boolean;
  color: number;
  hitRadius: number;
  gravity: number;
  shake: number;
  age: number;
  size: number;
  smokeT: number;
  source: Combatant | null;
  pierce: number;
}

const RADIUS = 0.18;
const ORB_COLOR: Record<Team, number> = { player: 0xb060ff, enemy: 0xff7a30 };
/** Tracer colours: warm white for the player, angry orange-red for hostile fire. */
const RIVET_TRACER: Record<Team, number> = { player: 0xffe6a0, enemy: 0xff6a3a };
const SHELL_TRACER: Record<Team, number> = { player: 0xffb050, enemy: 0xff4a20 };
const FWD = new THREE.Vector3(0, 0, 1);
const POOL_PER_KEY = 48;

export class Projectiles {
  private list: Projectile[] = [];
  private orbGeo = new THREE.SphereGeometry(1, 14, 10);
  private orbCoreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  private orbMats = new Map<number, THREE.MeshBasicMaterial>();
  // conventional rounds (shared, never disposed per shot); geometry is built along +Z
  private rivetGeo = new THREE.CapsuleGeometry(0.045, 0.12, 2, 6).rotateX(Math.PI / 2);
  private rivetTracerGeo = new THREE.BoxGeometry(0.04, 0.04, 0.6).translate(0, 0, -0.34);
  private shellGeo = new THREE.CapsuleGeometry(0.08, 0.2, 3, 8).rotateX(Math.PI / 2);
  private shellBandGeo = new THREE.CylinderGeometry(0.087, 0.087, 0.045, 8).rotateX(Math.PI / 2).translate(0, 0, -0.06);
  private shellTracerGeo = new THREE.BoxGeometry(0.075, 0.075, 0.5).translate(0, 0, -0.42);
  private slugMat = new THREE.MeshBasicMaterial({ color: 0x5a5650 });
  private shellMat = new THREE.MeshStandardMaterial({ color: 0x3c3a36, metalness: 0.7, roughness: 0.4, emissive: 0x201a12 });
  private bandMat = new THREE.MeshStandardMaterial({ color: 0xb08a40, metalness: 0.8, roughness: 0.35, emissive: 0x302010 });
  private tracerMats = new Map<number, THREE.MeshBasicMaterial>();
  /** Reusable projectile objects per look / team. */
  private pool = new Map<string, THREE.Object3D[]>();

  constructor(private game: Game) {}

  /**
   * Fires a projectile. The first seven parameters are unchanged from Phase 1; `opts` adds
   * explosive rounds and lobbing (see ProjectileOpts).
   */
  spawn(team: Team, from: THREE.Vector3, dir: THREE.Vector3, speed: number, damage: number, range: number, knockback = 1, opts: ProjectileOpts = {}) {
    const blastRadius = opts.blastRadius ?? 0;
    const req = opts.look ?? (blastRadius > 0 ? 'shell' : 'rivet');
    const look = req === 'bullet' ? 'rivet' : req;
    const area = look === 'orb' || look === 'shell';
    const color = opts.color ?? ORB_COLOR[team];
    const size = opts.size ?? 0.2;
    const poolKey = look === 'orb' ? `orb:${color}` : `${look}:${team}`;
    const mesh = this.pool.get(poolKey)?.pop() ?? this.build(look, team, color);
    if (look === 'orb') {
      mesh.children[0].scale.setScalar(size * 0.55);
      mesh.children[1].scale.setScalar(size);
      mesh.scale.setScalar(1);
    } else {
      mesh.quaternion.setFromUnitVectors(FWD, dir);
      mesh.scale.setScalar(look === 'shell' ? size / 0.2 : 1);
      // Phase 6.1: machine-gun tracers are longer streaks
      if (look === 'rivet') mesh.children[1].scale.set(opts.tracer ? 1.4 : 1, opts.tracer ? 1.4 : 1, opts.tracer ? 2.4 : 1);
    }
    mesh.position.copy(from);
    this.game.scene.add(mesh);
    this.list.push({
      mesh, poolKey, pos: from.clone(), vel: dir.clone().multiplyScalar(speed), damage, knockback, team, travelled: 0, range,
      blastRadius, look, area, color, size,
      hitRadius: opts.hitRadius ?? (area ? size + 0.1 : RADIUS),
      gravity: opts.gravity ?? 0,
      shake: opts.shake ?? 0.15,
      age: 0,
      smokeT: 0.02,
      source: opts.source ?? (team === 'player' ? this.game.player : null),
      pierce: opts.pierce ?? 0,
    });
  }

  private build(look: 'rivet' | 'orb' | 'shell', team: Team, color: number): THREE.Object3D {
    const g = new THREE.Group();
    if (look === 'orb') {
      // white-hot core inside an additive coloured glow shell
      g.add(new THREE.Mesh(this.orbGeo, this.orbCoreMat), new THREE.Mesh(this.orbGeo, this.orbMat(color)));
    } else if (look === 'shell') {
      g.add(new THREE.Mesh(this.shellGeo, this.shellMat), new THREE.Mesh(this.shellBandGeo, this.bandMat),
        new THREE.Mesh(this.shellTracerGeo, this.tracerMat(SHELL_TRACER[team])));
    } else {
      g.add(new THREE.Mesh(this.rivetGeo, this.slugMat), new THREE.Mesh(this.rivetTracerGeo, this.tracerMat(RIVET_TRACER[team])));
    }
    g.traverse((o) => { o.userData.sharedResources = true; });
    return g;
  }

  private release(p: Projectile) {
    this.game.scene.remove(p.mesh);
    let arr = this.pool.get(p.poolKey);
    if (!arr) { arr = []; this.pool.set(p.poolKey, arr); }
    if (arr.length < POOL_PER_KEY) arr.push(p.mesh);
  }

  private orbMat(color: number) {
    let m = this.orbMats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
      this.orbMats.set(color, m);
    }
    return m;
  }

  private tracerMat(color: number) {
    let m = this.tracerMats.get(color);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
      this.tracerMats.set(color, m);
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
          // explosive round: blow up at the last free position on any contact
          if (wall || ground || p.travelled > p.range) {
            this.explode(p.team, wall ? prev : p.pos, p.blastRadius, p.damage, p.knockback, p.color, p.shake, p.vel, p.source, p.look === 'orb' ? 'orb' : 'shell');
            dead = true;
            break;
          }
          if (this.touchesTarget(p)) {
            this.explode(p.team, p.pos, p.blastRadius, p.damage, p.knockback, p.color, p.shake, p.vel, p.source, p.look === 'orb' ? 'orb' : 'shell');
            dead = true;
            break;
          }
          continue;
        }
        if (wall && p.source?.isPlayer) g.terrain.damage(wall as TerrainBox, p.damage);
        if (p.travelled > p.range || wall || ground) {
          g.effects.sparks(p.pos, 4, p.team === 'player' ? 0xffd890 : 0xffa070, 4);
          if (wall) g.effects.smoke(prev, 1, 0.1, 0x6e685e, 0.5, 0.35);
          dead = true;
          break;
        }
        const victim = this.firstVictim(p);
        if (victim) {
          const dir = p.vel.clone().setY(0).normalize();
          victim.takeDamage(p.damage, dir, p.knockback, p.source, { kind: 'bullet', pierce: p.pierce, point: p.pos.clone() });
          if (victim.isPlayer) g.effects.sparks(p.pos, 8, 0xff8040, 6);
          else {
            g.effects.sparks(p.pos, 8, 0xffe080, 6);
            g.effects.flash(p.pos, 0xffffff, 0.25);
          }
          dead = true;
        }
      }
      if (dead) {
        this.release(p);
        this.list.splice(i, 1);
      } else {
        p.mesh.position.copy(p.pos);
        if (p.look === 'orb') {
          // pulsing orb + short glowing trail
          const s = 1 + Math.sin(p.age * 40) * 0.12;
          p.mesh.scale.setScalar(s);
          g.effects.glint(p.pos, p.color, p.size * 0.7, 0.16);
        } else {
          if (p.gravity) p.mesh.quaternion.setFromUnitVectors(FWD, step.copy(p.vel).normalize());
          if (p.look === 'shell') {
            // thin smoke trail (capped by Effects.MAX_SMOKE)
            p.smokeT -= dt;
            if (p.smokeT <= 0) {
              p.smokeT = 0.04;
              g.effects.smoke(p.pos, 1, 0.08 * (p.size / 0.2), 0x77716a, 0.25, 0.22);
            }
          }
        }
      }
    }
  }

  /** Robots this projectile may hurt. */
  private targets(p: Projectile): Combatant[] {
    const g = this.game;
    if (p.source) return g.robots().filter((r) => isHostile(p.source, r));
    return p.team === 'enemy' && g.player.alive ? [g.player] : [];
  }

  private firstVictim(p: Projectile): Combatant | null {
    for (const r of this.targets(p)) {
      if (p.area ? this.orbHitsEnemy(p, r) : r.hitTest(p.pos, p.hitRadius)) return r;
    }
    return null;
  }

  /** Explosive rounds test horizontally (generous for small robots) with a loose height check. */
  private orbHitsEnemy(p: Projectile, e: Combatant) {
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z;
    const rr = e.radius + p.hitRadius;
    return dx * dx + dz * dz < rr * rr && p.pos.y <= e.height + e.airborne + 0.3;
  }

  private touchesTarget(p: Projectile) {
    return this.firstVictim(p) !== null;
  }

  /**
   * Explosion centred on `pos` (horizontal radius). Damages every opposing robot whose centre is
   * within `radius`, plus debris piles for player explosions. Public so other code can trigger
   * blasts directly (e.g. self-destructing enemies). `fallbackDir` is used when a robot sits
   * exactly on the centre. `style` 'shell' = conventional detonation (default for explosive
   * rounds), 'orb' = legacy plasma burst in `color`.
   */
  explode(team: Team, pos: THREE.Vector3, radius: number, damage: number, knockback: number, color = ORB_COLOR[team], shake = 0.15, fallbackDir?: THREE.Vector3, source?: Combatant | null, style: 'shell' | 'orb' = 'shell') {
    const g = this.game;
    const src = source === undefined ? (team === 'player' ? g.player : null) : source;
    const c = pos.clone();
    const dirTo = (x: number, z: number) => {
      const d = new THREE.Vector3(x - c.x, 0, z - c.z);
      if (d.lengthSq() < 1e-6) d.set(fallbackDir?.x ?? 0, 0, fallbackDir?.z ?? 1);
      return d.lengthSq() < 1e-6 ? d.set(0, 0, 1) : d.normalize();
    };
    const victims: Combatant[] = src ? g.robots().filter((r) => isHostile(src, r)) : (g.player.alive ? [g.player] : []);
    let hits = 0;
    let hitNpc = false;
    for (const r of victims) {
      if (Math.hypot(r.pos.x - c.x, r.pos.z - c.z) > radius) continue;
      r.takeDamage(damage, dirTo(r.pos.x, r.pos.z), knockback, src, { kind: 'blast', pierce: 0.15 });
      if (!r.isPlayer) {
        const hp = r.pos.clone().setY(r.height * 0.5);
        g.effects.sparks(hp, 10, style === 'shell' ? 0xffc060 : 0xe0b0ff, 7);
        g.effects.flash(hp, 0xffffff, 0.35, 0.07);
        hitNpc = true;
      }
      hits++;
    }
    if (src?.isPlayer) g.terrain.damageRadius(c.x, c.z, radius, damage);
    if (style === 'shell') g.effects.shellBlast(c, radius);
    else g.effects.explosion(c, radius, color);
    g.emitNoise(c, 'explosion', src);
    // NPC-vs-NPC blasts far away shouldn't shake the player's camera much
    const far = Math.hypot(c.x - g.player.pos.x, c.z - g.player.pos.z) > 18;
    g.camera.addShake(far ? 0.02 : shake + (hits ? 0.05 : 0));
    g.audio.play(style === 'shell' ? 'shellBlast' : 'plasmaBoom', 0.05, far ? 0.35 : 1);
    if (hitNpc && src?.isPlayer) g.hitstop(0.03);
  }

  clear() {
    for (const p of this.list) this.release(p);
    this.list = [];
  }
}
