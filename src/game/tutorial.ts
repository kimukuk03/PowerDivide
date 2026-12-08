import { t } from '../i18n';
import type { Player } from './player';
import type { Game } from './game';

/**
 * Phase 6.1 natural tutorial: ONE short hint at a time, in order, advancing on what the player
 * actually does (or after a while). No dialogue / narration: control hints only. Campaign only.
 *
 *  fight -> absorb -> inspect -> graft -> repair -> arms -> overdrive -> done
 */
type Step = 'fight' | 'absorb' | 'inspect' | 'graft' | 'repair' | 'plate' | 'arms' | 'overdrive' | 'done';
const ORDER: Step[] = ['fight', 'absorb', 'inspect', 'graft', 'repair', 'plate', 'arms', 'overdrive', 'done'];
/** Hints that move on by themselves after this many seconds (s). */
const TIMEOUT: Partial<Record<Step, number>> = { absorb: 9, repair: 14, plate: 14, arms: 8, overdrive: 12 };
/** Events that complete a step. */
export type TutorialEvent = 'kill' | 'absorb' | 'inspect' | 'graft' | 'repair' | 'plate' | 'overdrive' | 'core';

export class Tutorial {
  private i = 0;
  private t = 0;
  private el: HTMLElement | null;

  constructor(private game: Game) {
    this.el = document.getElementById('tutorial');
    this.render();
  }

  get step(): Step { return ORDER[this.i]; }

  note(ev: TutorialEvent) {
    const s = this.step;
    const match: Partial<Record<TutorialEvent, Step[]>> = {
      kill: ['fight'], absorb: ['fight', 'absorb'], inspect: ['inspect'], graft: ['fight', 'absorb', 'inspect', 'graft'],
      repair: ['repair'], plate: ['plate'], overdrive: ['overdrive'],
    };
    if (match[ev]?.includes(s)) this.advance();
  }

  update(dt: number, p: Player) {
    if (this.step === 'done') return;
    this.t += dt;
    const lim = TIMEOUT[this.step];
    if (lim !== undefined && this.t > lim) this.advance();
    // skip what the player already did on their own
    if (this.step === 'inspect' && p.menu?.kind === 'wreck') this.advance();
    if (this.step === 'overdrive' && p.overdrive) this.advance();
    if (this.step === 'graft' && p.loadout.armR && p.loadout.armL) this.advance();
  }

  private advance() {
    this.i = Math.min(ORDER.length - 1, this.i + 1);
    this.t = 0;
    this.render();
  }

  private render() {
    if (!this.el) return;
    const s = this.step;
    if (s === 'done') { this.el.classList.add('hidden'); return; }
    this.el.textContent = t(`tut.${s}`);
    this.el.classList.remove('hidden');
  }

  dispose() {
    this.el?.classList.add('hidden');
    void this.game;
  }
}
