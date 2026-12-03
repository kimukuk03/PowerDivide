import { armAngle } from '../../robot/rig';
import type { WeaponBehavior, WeaponCtx } from './types';

/** TODO(Agent B): implement. Stub keeps the arm idle. */
export const blaster: WeaponBehavior = {
  update(ctx: WeaponCtx) {
    ctx.arm.sinceStrike += ctx.dt;
    return armAngle(ctx.w.style, null, ctx.arm.sinceStrike);
  },
};
