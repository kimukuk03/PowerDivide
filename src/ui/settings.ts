/**
 * Phase 10A (sound): volume settings panel (index.html #settings). Two ways in:
 *  - title screen button "사운드 설정" (the title waits while it is open)
 *  - [P] during play = pause: nothing simulates, world sounds go quiet, music drops to a low bed;
 *    [P] / [ESC] / the button resume.
 * Sliders: master / SFX (incl. ambience) / music, 0-100, saved in localStorage by Audio.setVolume.
 * Any first click / key unlocks audio (browser autoplay rule), so the title can already sound.
 */
import type { VolumeKind } from '../core/audio';
import { t } from '../i18n';
import type { Game } from '../game/game';

const KINDS: VolumeKind[] = ['master', 'sfx', 'music'];

export function installSettings(g: Game) {
  const panel = document.getElementById('settings');
  if (!panel) return;
  const head = document.getElementById('settings-head')!;
  const closeBtn = document.getElementById('settings-close')!;
  const a = g.audio;
  let mode: 'title' | 'pause' | null = null;

  for (const k of KINDS) {
    const input = document.getElementById(`vol-${k}`) as HTMLInputElement | null;
    const val = document.getElementById(`vol-${k}-val`);
    if (!input) continue;
    const show = () => { if (val) val.textContent = `${input.value}`; };
    input.value = String(Math.round(a.volumes[k] * 100));
    show();
    input.addEventListener('input', () => { a.setVolume(k, Number(input.value) / 100); show(); });
    // a short sample so the SFX level can be judged (silent while paused: world sounds are ducked)
    input.addEventListener('change', () => { if (k !== 'music') a.play('armorHit', 0.05); });
  }

  const open = (m: 'title' | 'pause') => {
    mode = m;
    a.unlock();
    g.paused = true;
    head.textContent = t(m === 'pause' ? 'settings.paused' : 'settings.title');
    closeBtn.textContent = t(m === 'pause' ? 'settings.resume' : 'settings.close');
    panel.classList.remove('hidden');
  };
  const close = () => {
    if (!mode) return;
    mode = null;
    g.paused = false;
    panel.classList.add('hidden');
    g.input.clearHeld();
    g.input.endStep();
    (document.activeElement as HTMLElement | null)?.blur?.();
  };

  document.getElementById('sound-btn')?.addEventListener('click', () => open('title'));
  closeBtn.addEventListener('click', close);
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyP') {
      if (mode === 'pause') close();
      else if (!mode && g.runState === 'playing') open('pause');
    } else if (e.code === 'Escape' && mode) close();
  });
  // first gesture unlocks audio; later gestures resume a suspended context
  const unlock = () => a.unlock();
  window.addEventListener('pointerdown', unlock, { capture: true });
  window.addEventListener('keydown', unlock, { capture: true });
}
