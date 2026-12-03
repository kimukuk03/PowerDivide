import type { EnemyAttack, EnemyDef } from '../../config/enemies';
import { NPC, NPC_ATTACK_PROFILES, type NpcAttackProfile } from '../../config/npc';
import { PARTS, type LegsStats } from '../../config/parts';
import { BALANCE } from '../../config/balance';
import type { Loadout } from '../weapons/types';

/**
 * NPC combat stats derived from the parts an NPC ACTUALLY wears.
 * - An arm still holding the def's original part keeps the def's hand-tuned attacks (balance of
 *   unchanged enemies is untouched).
 * - Any other part uses the generic profile in config/npc.ts (x overclock coil if worn).
 */
export interface NpcCombat {
  attacks: EnemyAttack[];
  guard: { arcDeg: number; reduction: number } | null;
  /** Arm holding the guarding shield (guard is off while that arm is being grafted). */
  guardSlot: 'armL' | 'armR' | null;
  preferredRange: [number, number] | undefined;
  legs: LegsStats;
  /** Chassis speed for the AI (def.speed scaled by the new legs' top speed). */
  speed: number;
  /** Sustained DPS of all attacks (for combatPower). */
  dps: number;
  /** Battery/s upkeep before the activity multiplier (same formula as the player). */
  upkeep: number;
  /** Widest melee arc (deg) for the telegraph cone. */
  meleeArcDeg: number;
}

const ARMS = ['armL', 'armR'] as const;

export function attackDps(a: NpcAttackProfile): number {
  if (a.kind === 'laser') return (a.damage * (a.beamDuration ?? 1.2)) / a.cooldown;
  return (a.damage * (a.burst ?? 1)) / a.cooldown;
}

/** Same as player.loadoutUpkeep, but an empty legs slot counts the default biped chassis. */
export function npcUpkeep(loadout: Loadout): number {
  let u = BALANCE.battery.baseUpkeep;
  for (const s of ['armL', 'armR', 'extra'] as const) {
    const id = loadout[s];
    if (id) u += PARTS[id].upkeep;
  }
  u += PARTS[loadout.legs ?? 'legs_biped'].upkeep;
  return u;
}

export function legsOfLoadout(loadout: Loadout): LegsStats {
  return PARTS[loadout.legs ?? 'legs_biped'].legs!;
}

export function deriveCombat(def: EnemyDef, loadout: Loadout): NpcCombat {
  const attacks: EnemyAttack[] = [];
  let allOriginal = true;
  let guard: NpcCombat['guard'] = null;
  let guardSlot: NpcCombat['guardSlot'] = null;
  const coil = loadout.extra === 'overclock_coil';
  for (const slot of ARMS) {
    const id = loadout[slot] ?? 'stub';
    const original = id === (def.parts[slot] ?? 'stub');
    if (PARTS[id]?.weapon?.kind === 'shield' && !guard) {
      guard = original && def.guard ? def.guard : NPC.shieldGuard;
      guardSlot = slot;
    }
    if (original) {
      for (const a of def.attacks) if (a.slot === slot) attacks.push(a);
      continue;
    }
    allOriginal = false;
    const p = NPC_ATTACK_PROFILES[id];
    if (!p) continue;
    attacks.push({
      ...p, slot,
      damage: p.damage * (coil ? NPC.overclock.damageMul : 1),
      cooldown: p.cooldown / (coil ? NPC.overclock.rateMul : 1),
    });
  }
  let preferredRange: [number, number] | undefined;
  if (allOriginal) preferredRange = def.preferredRange;
  else {
    let r = 0;
    for (const a of attacks) if (a.kind !== 'melee') r = Math.max(r, a.range);
    if (r > 0) preferredRange = [Math.max(4, r * NPC.preferredBand[0]), r * NPC.preferredBand[1]];
  }
  const legs = legsOfLoadout(loadout);
  const origLegs = PARTS[def.parts.legs ?? 'legs_biped'].legs!;
  let dps = 0;
  let meleeArcDeg = 0;
  for (const a of attacks) {
    dps += attackDps(a);
    if (a.kind === 'melee') meleeArcDeg = Math.max(meleeArcDeg, a.arcDeg);
  }
  return {
    attacks, guard, guardSlot, preferredRange, legs,
    speed: def.speed * (legs.maxSpeed / origLegs.maxSpeed),
    dps, upkeep: npcUpkeep(loadout), meleeArcDeg: meleeArcDeg || 90,
  };
}

/** Graft desirability of an arm part (generic profile DPS x range factor). Shield: see shieldKeepScore. */
export function weaponScore(partId: string | null): number {
  const id = partId ?? 'stub';
  const p = NPC_ATTACK_PROFILES[id];
  if (!p) return PARTS[id]?.weapon?.kind === 'shield' ? NPC.weaponScore.shieldKeepScore : 0;
  const ws = NPC.weaponScore;
  let s = attackDps(p) * (1 + (Math.min(p.range, ws.rangeRef) / ws.rangeRef) * ws.rangeBonus);
  if (p.blastRadius) s *= ws.splashMul;
  return s;
}

export function legsScore(partId: string | null): number {
  return NPC.legsScore[PARTS[partId ?? 'legs_biped'].legs!.kind] ?? 1;
}
