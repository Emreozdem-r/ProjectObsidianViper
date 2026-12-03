/**
 * Keyboard / mouse state with per-frame "pressed" edges and pointer-lock mouse deltas.
 * Edges are consumed by the fixed-step simulation via `consumePressed` so a press is
 * never lost even when several fixed steps (or none) run in a render frame.
 */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  mouseDown: boolean[] = [false, false, false];
  private mousePressed: boolean[] = [false, false, false];
  private mouseReleased: boolean[] = [false, false, false];
  wheel = 0;
  locked = false;
  onLockChange: ((locked: boolean) => void) | null = null;

  constructor(private canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      if (!e.repeat) {
        this.down.add(e.code);
        this.pressed.add(e.code);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    window.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown = [false, false, false];
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Clamp pathological spikes some browsers emit on lock.
      const mx = Math.max(-300, Math.min(300, e.movementX));
      const my = Math.max(-300, Math.min(300, e.movementY));
      this.mouseDX += mx;
      this.mouseDY += my;
    });
    window.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button < 3) {
        this.mouseDown[e.button] = true;
        this.mousePressed[e.button] = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button < 3) {
        this.mouseDown[e.button] = false;
        this.mouseReleased[e.button] = true;
      }
    });
    window.addEventListener('wheel', (e) => {
      if (this.locked) this.wheel += Math.sign(e.deltaY);
    }, { passive: true });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) {
        this.mouseDown = [false, false, false];
      }
      this.onLockChange?.(this.locked);
    });
  }

  requestLock(): void {
    const p = (this.canvas as any).requestPointerLock?.();
    if (p && typeof p.catch === 'function') p.catch(() => { /* user gesture race; ignore */ });
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  isDown(code: string): boolean {
    return this.down.has(code);
  }

  /** True once per physical key press. */
  wasPressed(code: string): boolean {
    return this.pressed.has(code);
  }

  wasReleased(code: string): boolean {
    return this.released.has(code);
  }

  mouseWasPressed(b: number): boolean {
    return this.mousePressed[b];
  }

  mouseWasReleased(b: number): boolean {
    return this.mouseReleased[b];
  }

  /** Called after each fixed simulation step that read edges. */
  clearEdges(): void {
    this.pressed.clear();
    this.released.clear();
    this.mousePressed = [false, false, false];
    this.mouseReleased = [false, false, false];
    this.wheel = 0;
  }

  takeMouse(): [number, number] {
    const r: [number, number] = [this.mouseDX, this.mouseDY];
    this.mouseDX = 0;
    this.mouseDY = 0;
    return r;
  }
}
