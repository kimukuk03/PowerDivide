import { ENEMIES } from '../../config/enemies';
import type { Tier } from './kit';
import type { HeadId } from './heads';
import type { TorsoId } from './upperDrafts';
import type { LegsId } from './legDrafts';
import type { ArmId } from './armDrafts';

/**
 * Role presets for the review lineups. Loadouts mirror src/config/enemies.ts (existing parts only);
 * head / torso / tier are the Phase 5 ART proposal (visual only, no stats).
 */
export interface RolePreset {
  id: string;
  title: string;
  head: HeadId;
  torso: TorsoId;
  tier: Tier;
  partTier?: Tier;
  legs: LegsId;
  armL: ArmId;
  armR: ArmId;
  back: boolean;
  /** In-game scale (ENEMIES[id].scale), 1 for the player. */
  scale: number;
}

const sc = (id: string) => ENEMIES[id]?.scale ?? 1;

export const ROLES: RolePreset[] = [
  { id: 'player', title: '플레이어 (하층 범용)', head: 'worker', torso: 'std', tier: 'lower', legs: 'biped', armL: 'basic', armR: 'basic', back: false, scale: 1 },
  { id: 'raider', title: '레이더 (무리 사냥꾼)', head: 'raider', torso: 'light', tier: 'lower', legs: 'biped', armL: 'basic', armR: 'basic', back: false, scale: sc('raider') },
  { id: 'scavenger', title: '스캐빈저 (청소부)', head: 'scavenger', torso: 'light', tier: 'lower', legs: 'wheeled', armL: 'stub', armR: 'basic', back: false, scale: sc('scavenger') },
  { id: 'worker', title: '작업 로봇 (산업)', head: 'worker', torso: 'std', tier: 'lower', legs: 'tracked', armL: 'basic', armR: 'hammer', back: false, scale: sc('worker') },
  { id: 'sentinel', title: '센티널 (감시/정찰)', head: 'sentinel', torso: 'light', tier: 'upper', legs: 'thruster', armL: 'basic', armR: 'laser', back: false, scale: sc('sentinel') },
  { id: 'warden', title: '워든 (상층 경비)', head: 'warden', torso: 'std', tier: 'upper', legs: 'biped', armL: 'shield', armR: 'gun', back: false, scale: sc('warden') },
  { id: 'enforcer', title: '인포서 (중장 돌격)', head: 'heavy', torso: 'heavy', tier: 'upper', legs: 'biped', armL: 'gun', armR: 'hammer', back: true, scale: sc('enforcer') },
  { id: 'juggernaut', title: '저거넛 (중장 하층)', head: 'heavy', torso: 'heavy', tier: 'lower', legs: 'tracked', armL: 'shield', armR: 'hammer', back: false, scale: sc('juggernaut') },
  { id: 'guardian', title: '가디언 (발전소 수호)', head: 'heavy', torso: 'heavy', tier: 'upper', legs: 'tracked', armL: 'blaster', armR: 'hammer', back: true, scale: sc('guardian') },
];

/** Player growth: starting junk -> mid upgraded -> heavy (grafted upper-tier parts on a lower body). */
export const GROWTH: RolePreset[] = [
  { id: 'g0', title: '① 시작: 고철 로봇 (한쪽 팔 잔해)', head: 'worker', torso: 'std', tier: 'lower', legs: 'biped', armL: 'stub', armR: 'basic', back: false, scale: 1 },
  { id: 'g1', title: '② 중반: 개조 (리벳건 + 고철판 + 배터리팩)', head: 'worker', torso: 'std', tier: 'lower', legs: 'biped', armL: 'scrap', armR: 'gun', back: true, scale: 1 },
  { id: 'g2', title: '③ 후반: 중장 (상층 파츠 이식)', head: 'worker', torso: 'std', tier: 'lower', partTier: 'upper', legs: 'tracked', armL: 'blaster', armR: 'hammer', back: true, scale: 1 },
];

/** Role head lineup order (same body, different heads). */
export const HEAD_ORDER: HeadId[] = ['worker', 'raider', 'scavenger', 'warden', 'sentinel', 'lantern', 'heavy', 'boxer'];

export const HEAD_LABEL: Record<HeadId, string> = {
  worker: '범용 (플레이어 기본)',
  raider: '레이더',
  scavenger: '스캐빈저',
  warden: '워든 (상층 경비)',
  sentinel: '센티널 (단안)',
  lantern: '랜턴 (정찰 전용)',
  heavy: '중장 (인포서·가디언)',
  boxer: '박서 (Phase 4 구안)',
};
