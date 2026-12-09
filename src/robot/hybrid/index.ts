import type { ArmFrameSpec, BodyBuild, RobotLook, ToolCtx } from '../contract';
import type { ArmFrame } from '../models/armFrame';
import type { LegGeoKit } from '../models/boss/royal_legs';
import { ART, type HybridModel } from '../../config/art';

/**
 * Phase 10A hybrid model registry (main agent owns this file; see MODEL_PIPELINE.md).
 *
 * Model modules (src/robot/hybrid/<model>.ts, one owner each) register an implementation with
 * registerHybrid() (imported for side effects by hybrid/models.ts). Every hook returns null to fall
 * back to the procedural Phase 9 model (switch off, kit not loaded, look not covered).
 *
 * Which looks a model covers (hybridOf):
 *  purge      look.body === 'purge'                     (mid boss: body + its own arm / leg variants)
 *  sovereign  look.body === 'sovereign'                 (final boss)
 *  upper      tier 'upper', no special body             (upper-city guards / citizens)
 *  lower      tier 'lower', no special body             (slum robots INCLUDING the player)
 * Mid tier and the royal guard stay procedural in 10A.
 *
 * Arms / legs follow the PART's look (the donor), not the wearer: an upper arm grafted onto the
 * player stays an upper hybrid arm, exactly like the procedural parts keep their donor tier.
 */
export interface HybridImpl {
  /** Torso + head (+ manipulator / layout / animator for bosses). */
  body?(look: RobotLook): BodyBuild | null;
  /** Arm frame (shoulder > elbow > wrist) for a normal arm part of this look. */
  arm?(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame | null;
  /** Biped leg geometry (pelvis / thigh / shin / foot under the animated biped nodes). */
  legs?(look: RobotLook): LegGeoKit | null;
}

const IMPLS: Partial<Record<HybridModel, HybridImpl>> = {};

export function registerHybrid(model: HybridModel, impl: HybridImpl) {
  IMPLS[model] = impl;
}

/** Representative model that covers this look (null = procedural only). */
export function hybridOf(look: RobotLook): HybridModel | null {
  if (look.body === 'purge') return 'purge';
  if (look.body === 'sovereign') return 'sovereign';
  if (look.body) return null;
  if (look.tier === 'upper') return 'upper';
  if (look.tier === 'lower' || !look.tier) return 'lower';
  return null;
}

function impl(look: RobotLook): HybridImpl | null {
  const m = hybridOf(look);
  if (!m || !ART.hybrid[m]) return null;
  return IMPLS[m] ?? null;
}

export function hybridBody(look: RobotLook): BodyBuild | null {
  return impl(look)?.body?.(look) ?? null;
}

export function hybridArm(spec: ArmFrameSpec, ctx: ToolCtx): ArmFrame | null {
  return impl(ctx.look)?.arm?.(spec, ctx) ?? null;
}

export function hybridLegs(look: RobotLook): LegGeoKit | null {
  return impl(look)?.legs?.(look) ?? null;
}
