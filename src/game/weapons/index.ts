import { blaster } from './blaster';
import { laser } from './laser';
import { melee } from './melee';
import { projectile } from './projectile';
import { shield } from './shield';
import type { BehaviorTable } from './types';

/** WeaponKind -> behaviour module. New weapon kinds register here. */
export const WEAPON_BEHAVIORS: BehaviorTable = { melee, projectile, laser, blaster, shield };

export * from './types';
export { applyShield, shieldMoveMul } from './shield';
