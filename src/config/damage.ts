import type { ArmorZone } from '../robot/contract';

/**
 * Phase 6 visual armour damage (Agent B owns after the contract). Purely visual: no per-part hp,
 * no armour value. Stage is derived from the robot's overall durability fraction.
 *
 *   stage 0: 100-76 %  full armour
 *   stage 1:  75-51 %  some shoulder / outer chest plates gone
 *   stage 2:  50-26 %  arm & leg armour gone, joints and frame exposed
 *   stage 3:  25-11 %  most armour gone, intermittent sparks
 *   stage 4:  10- 1 %  almost bare frame, unstable core glow / sparks
 *   (0 % = existing death -> wreck)
 */
export const DAMAGE = {
  /** stage n is reached when hp01 <= stageAt[n - 1]. Tune freely. */
  stageAt: [0.75, 0.5, 0.25, 0.1] as const,
  /** Stage at which each armour zone is fully gone. Plates of a zone may fall over a range of hp (order). */
  zoneStage: {
    shoulder: 1, chestOuter: 1,
    upperArm: 2, forearm: 2, thigh: 2, shin: 2, chassisOuter: 2,
    chest: 3, back: 3, pelvis: 3, headOuter: 3, chassis: 3,
    foot: 4, head: 4,
  } satisfies Record<ArmorZone, number>,
};
