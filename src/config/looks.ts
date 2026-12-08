import type { BodyKind, HeadKind, Outfit, RobotLook, Tier, TorsoKind } from '../robot/contract';

/**
 * Phase 6: visual identity per robot type (no stats). Head = role, torso = build class,
 * tier = lower (slum scrap: salvaged, mismatched, rusty) / mid (Phase 6.1: industrial work machines,
 * hazard paint, work lights) / upper (clean military, white / silver shells). Colours stay in
 * config/enemies.ts (bodyColor / eyeColor). Proposal values from ART_GUIDE.md 1.4, not final art.
 */
export interface RoleLook {
  head: HeadKind;
  torso: TorsoKind;
  tier: Tier;
  paint?: number;
  outfit?: Outfit;
  body?: BodyKind;
}

export const PLAYER_LOOK: RoleLook = { head: 'worker', torso: 'std', tier: 'lower' };

export const ROLE_LOOKS: Record<string, RoleLook> = {
  scrapper: { head: 'worker', torso: 'std', tier: 'lower' },
  raider: { head: 'raider', torso: 'light', tier: 'lower', paint: 0xc03020 },
  scavenger: { head: 'scavenger', torso: 'light', tier: 'lower', paint: 0xe0b020 },
  gunner: { head: 'sentinel', torso: 'std', tier: 'lower' },
  enforcer: { head: 'heavy', torso: 'heavy', tier: 'upper' },
  rover: { head: 'raider', torso: 'light', tier: 'lower' },
  lancer: { head: 'sentinel', torso: 'light', tier: 'upper' },
  hopper: { head: 'lantern', torso: 'light', tier: 'mid' },
  juggernaut: { head: 'heavy', torso: 'heavy', tier: 'mid' },
  worker: { head: 'worker', torso: 'heavy', tier: 'mid', paint: 0xd09020 },
  sentinel: { head: 'sentinel', torso: 'light', tier: 'upper' },
  warden: { head: 'warden', torso: 'std', tier: 'upper' },
  guardian: { head: 'heavy', torso: 'heavy', tier: 'upper' },
  // Phase 7 social roles (head / outfit built by the art work; values are a starting point)
  resident: { head: 'hood', torso: 'light', tier: 'lower', outfit: 'resident' },
  mechanic: { head: 'welder', torso: 'std', tier: 'lower', outfit: 'mechanic', paint: 0xd08a30 },
  thug: { head: 'brute', torso: 'std', tier: 'lower', outfit: 'thug', paint: 0xc02818 },
  vigilante: { head: 'sentinel', torso: 'std', tier: 'lower', outfit: 'vigilante', paint: 0xe8e8e0 },
  laborer: { head: 'worker', torso: 'heavy', tier: 'mid', outfit: 'laborer', paint: 0xe0a020 },
  citizen: { head: 'crest', torso: 'light', tier: 'upper', outfit: 'citizen', paint: 0xc8a050 },
  // Phase 8: special bodies (models/boss/*); head / torso are ignored by special body builders
  purge_captain: { head: 'heavy', torso: 'heavy', tier: 'mid', body: 'purge', paint: 0xff7a30 },
  royal_guard: { head: 'sentinel', torso: 'light', tier: 'upper', body: 'royal', paint: 0xd8b060 },
  sovereign: { head: 'crest', torso: 'light', tier: 'upper', body: 'sovereign', paint: 0xd8b060 },
};

export function lookFor(typeId: string | null, bodyColor: number, eyeColor: number): RobotLook {
  const r = (typeId && ROLE_LOOKS[typeId]) || PLAYER_LOOK;
  return { ...r, bodyColor, eyeColor };
}
