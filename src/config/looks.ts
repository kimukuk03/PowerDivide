import type { HeadKind, RobotLook, Tier, TorsoKind } from '../robot/contract';

/**
 * Phase 6: visual identity per robot type (no stats). Head = role, torso = build class,
 * tier = lower (salvaged, mismatched, rusty) / upper (clean military). Colours stay in
 * config/enemies.ts (bodyColor / eyeColor). Proposal values from ART_GUIDE.md 1.4, not final art.
 */
export interface RoleLook {
  head: HeadKind;
  torso: TorsoKind;
  tier: Tier;
  paint?: number;
}

export const PLAYER_LOOK: RoleLook = { head: 'worker', torso: 'std', tier: 'lower' };

export const ROLE_LOOKS: Record<string, RoleLook> = {
  scrapper: { head: 'worker', torso: 'std', tier: 'lower' },
  raider: { head: 'raider', torso: 'light', tier: 'lower', paint: 0xc03020 },
  scavenger: { head: 'scavenger', torso: 'light', tier: 'lower', paint: 0xe0b020 },
  gunner: { head: 'worker', torso: 'std', tier: 'lower' },
  enforcer: { head: 'heavy', torso: 'heavy', tier: 'upper' },
  rover: { head: 'raider', torso: 'light', tier: 'lower' },
  lancer: { head: 'sentinel', torso: 'light', tier: 'upper' },
  hopper: { head: 'lantern', torso: 'light', tier: 'lower' },
  juggernaut: { head: 'heavy', torso: 'heavy', tier: 'lower' },
  worker: { head: 'worker', torso: 'std', tier: 'lower', paint: 0xd09020 },
  sentinel: { head: 'sentinel', torso: 'light', tier: 'upper' },
  warden: { head: 'warden', torso: 'std', tier: 'upper' },
  guardian: { head: 'heavy', torso: 'heavy', tier: 'upper' },
};

export function lookFor(typeId: string | null, bodyColor: number, eyeColor: number): RobotLook {
  const r = (typeId && ROLE_LOOKS[typeId]) || PLAYER_LOOK;
  return { ...r, bodyColor, eyeColor };
}
