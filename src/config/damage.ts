import type { ArmorZone } from '../robot/contract';

/**
 * Phase 6 visual armour damage (Agent B owns after the contract). Purely visual: no per-part hp,
 * no armour value. Stage is derived from the robot's overall durability fraction.
 *
 *   stage 0: 100-76 %  full armour (the shoulder / outer chest plates start dropping near 75 %)
 *   stage 1:  75-51 %  shoulder / outer chest plates gone
 *   stage 2:  50-26 %  arm & leg armour gone, joints and frame exposed
 *   stage 3:  25-11 %  most armour gone, intermittent sparks
 *   stage 4:  10- 1 %  almost bare frame, unstable core glow / sparks / smoke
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
  /**
   * Progressive loss: a zone's plates fall one by one over the last `zoneLead` fraction of the hp
   * interval BEFORE its stage threshold (0 = all at once exactly at the threshold). With 0.5 the
   * shoulders drop between 87.5 % and 75 %. forceStage() ignores this (exact stage look).
   */
  zoneLead: 0.5,

  // ---------------------------------------------------------------- debris (cosmetic only)
  /** Hard cap of flying / resting plates across ALL robots; the oldest is removed first. */
  maxDebris: 30,
  /** Seconds a plate rests on the ground before it shrinks away (+ shrinkTime). */
  debrisLife: 3.2,
  shrinkTime: 0.5,
  /** Launch speed (m/s): horizontal outward range, upward range. */
  launchSide: [1.4, 3.0] as const,
  launchUp: [2.4, 4.0] as const,
  gravity: 14,
  /** Vertical speed kept after the single bounce. */
  bounce: 0.35,
  /** Below this RigFxSink.detail plates are just hidden (no debris / sparks / sound). */
  minDetail: 0.3,

  // ---------------------------------------------------------------- exposed-frame effects
  /** Seconds between irregular spark bursts at stage 3 / 4 (random within the range, near robots). */
  sparkInterval: { 3: [1.0, 2.4], 4: [0.45, 1.2] } as Record<number, readonly [number, number]>,
  /** Seconds between smoke puffs at stage 4 (only if the sink supports smoke). */
  smokeInterval: [0.8, 1.6] as const,
  /** Weld-back scale-in time on repair (s). */
  weldTime: 0.22,
};
