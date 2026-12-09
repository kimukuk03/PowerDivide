import type * as THREE from 'three';
import type { RigFxSink, RigSfx } from '../robot/contract';
import type { SfxName } from '../core/audio';
import type { Game } from './game';

/** Rig sound -> existing sfx preset (name, pitch). */
const SFX: Record<RigSfx, [SfxName, number]> = {
  // Phase 10A: a plate knocked off clanks and clatters; welding sounds like welding
  armorBreak: ['plateFall', 1],
  weld: ['weld', 1.1],
  spark: ['eject', 1.8],
};

/**
 * Phase 6: routes a rig's world effects (armour loss, sparks, welding) into game.effects / audio.
 * `detail()` is re-read on every call: 1 near the player, fading to 0 far away (B's damage system
 * skips debris / sparks under ~0.3, so far NPC fights stay cheap).
 */
export class GameRigFx implements RigFxSink {
  constructor(private game: Game, private detailFn: () => number) {}

  get detail() { return this.detailFn(); }

  sparks(pos: THREE.Vector3, count: number, color?: number, speed?: number) {
    this.game.effects.sparks(pos, Math.max(1, Math.round(count * this.detail)), color, speed);
  }

  debris(pos: THREE.Vector3, count: number, color: number, speed?: number) {
    this.game.effects.debris(pos, Math.max(1, Math.round(count * this.detail)), color, speed);
  }

  flash(pos: THREE.Vector3, color?: number, size?: number, life?: number) {
    this.game.effects.flash(pos, color, size, life);
  }

  smoke(pos: THREE.Vector3, count: number) {
    const fx = this.game.effects as unknown as { smoke?: (p: THREE.Vector3, n: number) => void };
    if (fx.smoke) fx.smoke(pos, count);
    else this.game.effects.debris(pos, Math.max(1, Math.round(count * 0.5)), 0x3a3a3a, 1.2);
  }

  sound(name: RigSfx, volume = 1) {
    const d = this.detail;
    if (d < 0.2) return;
    const [sfx, pitch] = SFX[name];
    this.game.audio.play(sfx, 0.06, volume * d, pitch);
  }
}

/** Effect detail from distance to the player (m): 1 within `full`, 0 beyond `none`. */
export function detailByDistance(d: number, full = 22, none = 42): number {
  if (d <= full) return 1;
  if (d >= none) return 0;
  return 1 - (d - full) / (none - full);
}
