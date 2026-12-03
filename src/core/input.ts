import * as THREE from 'three';

/**
 * Keyboard + mouse state. Edge-triggered presses are kept until a simulation step consumes
 * them (`endStep`), so presses are never lost on high-refresh displays where a frame may run
 * zero fixed steps.
 */
export class Input {
  readonly keys = new Set<string>();
  private pressed = new Set<string>();
  readonly mouseButtons = new Set<number>();
  private mousePressed = new Set<number>();
  /** Normalized device coords of the cursor (-1..1). */
  readonly mouseNdc = new THREE.Vector2(0, 0);
  wheel = 0;
  private disposers: (() => void)[] = [];

  constructor(target: HTMLElement) {
    const on = <K extends keyof WindowEventMap>(
      el: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.disposers.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };

    on(window, 'keydown', (e) => {
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    on(window, 'keyup', (e) => { this.keys.delete(e.code); });
    on(target, 'mousedown', (e) => {
      this.mouseButtons.add(e.button);
      this.mousePressed.add(e.button);
      e.preventDefault();
    });
    on(window, 'mouseup', (e) => { this.mouseButtons.delete(e.button); });
    on(window, 'mousemove', (e) => {
      const r = target.getBoundingClientRect();
      this.mouseNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    });
    on(target, 'wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    // No browser context menu over the game (right click = right arm).
    on(window, 'contextmenu', (e) => e.preventDefault());
    on(window, 'blur', () => this.clearHeld());
  }

  clearHeld() {
    this.keys.clear();
    this.mouseButtons.clear();
  }

  down(code: string) { return this.keys.has(code); }
  wasPressed(code: string) { return this.pressed.has(code); }
  /** Reads and clears an edge press (for per-frame handlers outside the fixed step). */
  consume(code: string) { return this.pressed.delete(code); }
  mouseDown(button: number) { return this.mouseButtons.has(button); }
  mouseWasPressed(button: number) { return this.mousePressed.has(button); }

  /** Returns 1-9 if a digit key was pressed this step, else 0. */
  digitPressed(): number {
    for (let i = 1; i <= 9; i++) {
      if (this.pressed.has(`Digit${i}`) || this.pressed.has(`Numpad${i}`)) return i;
    }
    return 0;
  }

  endStep() {
    this.pressed.clear();
    this.mousePressed.clear();
  }

  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  dispose() {
    this.disposers.forEach((d) => d());
    this.disposers = [];
  }
}
