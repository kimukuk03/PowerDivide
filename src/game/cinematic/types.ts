import type * as THREE from 'three';
import type { RobotRig } from '../../robot/rig';
import type { RobotLook, Stance } from '../../robot/contract';
import type { SlotId } from '../../config/parts';
import type { SfxName } from '../../core/audio';
import type { Game } from '../game';
import type { Enemy } from '../enemy';

/**
 * Phase 9 cinematic contract (main agent). In-game cutscenes built from the real world, real robot
 * rigs (the same models / named clips the fights use) and a cinematic camera. No dialogue, no
 * narration, no explanatory captions: only the title / credits text is allowed.
 *
 * Ownership: this file, `director.ts` (the host) and the Game hooks = main agent.
 * Scenes (`scenes/*.ts` + `scenes.ts` registry) = cinematic group (C).
 *
 * Life cycle: Game asks the director to play an id -> `CINEMATICS[id]()` builds a Cinematic ->
 * `start(host)` once -> `update(dt)` every rendered frame (real time, dt <= 0.1) until it returns true
 * -> `dispose()`. Skipping calls `finish()` first: the scene must leave the WORLD in its end state
 * (e.g. the opening leaves nothing behind; the sovereign entrance leaves her landed and fighting;
 * the ending leaves the player disarmed) and then `dispose()` is called. The host itself removes every
 * actor, restores camera / fog / HUD / input, so a scene never has to clean those up.
 *
 * While a cinematic runs the gameplay world keeps stepping (effects, debris, projectiles, levelRuntime),
 * the player receives NO input and is frozen, NPC AI is paused (host.freezeAI can release it for a
 * scene that wants background life), and the HUD is hidden. The gameplay camera is not used: the scene
 * MUST call host.camera(...) in every update (the host keeps the last pose if it does not).
 */
export type CineId = 'opening' | 'midboss' | 'sovereign' | 'ending';

export interface Cinematic {
  readonly id: CineId;
  start(host: CineHost): void;
  /** Real-time step. Return true when the scene is over. */
  update(dt: number): boolean;
  /** Skip: jump the world to the scene's end state (idempotent; update() is not called after it). */
  finish(): void;
  dispose(): void;
}

/** A cinematic-only robot (not an Enemy: no AI, no collisions, no damage). Removed by the host at the end. */
export interface ActorSpec {
  /** ENEMIES id for the look + default parts (scale too), or 'player' (the player's base look). */
  type: string;
  /** Overrides for the worn parts (null = empty socket, e.g. the player's lost right arm). */
  parts?: Partial<Record<SlotId, string | null>>;
  look?: Partial<RobotLook>;
  scale?: number;
  /** Armour coverage 0..1 (plates really present), default 1 for upper / 0.7 others. */
  coverage?: number;
  x: number;
  z: number;
  yaw?: number;
  stance?: Stance;
}

export interface CineActor {
  readonly rig: RobotRig;
  /** World position (y = lift). The host copies it to rig.root every frame. */
  readonly pos: THREE.Vector3;
  yaw: number;
  /** Walk speed fed to the rig's locomotion animation this frame (0 = standing); the scene moves pos itself. */
  speed: number;
  /** Aim yaw for the arms (defaults to yaw). */
  aimYaw: number | null;
  /** Set false to hide (e.g. the friend after being crushed, replaced by debris). */
  visible: boolean;
  /** Turn it into a wreck-like collapse: limp + falls; armour plates burst off (real plates, visual only). */
  collapse(dir: THREE.Vector3, burst: number): void;
}

export interface CineHost {
  readonly game: Game;
  /** Seconds since start (real time). */
  readonly time: number;
  /** Camera pose for this frame (world). fov in degrees (default 50), roll in radians. */
  camera(pos: THREE.Vector3, look: THREE.Vector3, fov?: number, roll?: number): void;
  /** Short camera shake (decays by itself). */
  shake(amount: number): void;
  /** 0 = clear, 1 = black (instant; animate it yourself). */
  fade(alpha: number): void;
  /** Letterbox bars on / off (animated by the host). */
  letterbox(on: boolean): void;
  /** Big centred title text (only POWER DIVIDE / credits are allowed: no story text). null = hide. */
  title(text: string | null, sub?: string): void;
  /** Rolling credits panel on the ending (i18n keys credits.*). */
  credits(on: boolean): void;
  /** Atmosphere preset override (config/atmosphere ids, e.g. 'slum', 'ending'), null = region default. */
  atmosphere(id: string | null): void;
  /** Spawns a cinematic actor (see ActorSpec). */
  actor(spec: ActorSpec): CineActor;
  /** Hides real NPCs within r of (x, z) for the scene (restored at the end). */
  hideNpcs(x: number, z: number, r: number): void;
  /** NPC AI frozen (default true while a cinematic runs). */
  freezeAI(on: boolean): void;
  sfx(name: SfxName, vol?: number, pitch?: number): void;
  /**
   * The REAL player rig as an actor (its real parts, colours, plates, core): the scene poses / moves it
   * (pos, yaw, visible, rig.stance, rig.setArmAngle...). The gameplay player is frozen meanwhile; at the
   * end the rig is shown again at the gameplay position. Use for the ending (kneel, reach, disarm).
   * For the first-person opening simply hide it (visible = false).
   */
  player(): CineActor;
  /** Let a real enemy keep its AI / brain running during the scene (e.g. the sovereign's scripted intro). */
  release(e: Enemy): void;
  /** Seen flags of this run (a checkpoint retry never replays a scene). */
  seen(id: CineId): boolean;
}
