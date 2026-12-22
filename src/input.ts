import { PLAYER_START } from './core/layout.js';

const LOOK_SENSITIVITY = 0.0022;
const MAX_PITCH = 1.4;

export interface PlayerInputHandlers {
  /** E while the mouse is captured. */
  onInteract(): void;
  /** Q while the mouse is captured. */
  onPutDown(): void;
  /** The view direction changed. */
  onLook(): void;
  /** The mouse was captured or released. */
  onLockChange?(locked: boolean): void;
}

export interface PlayerInputOptions {
  /**
   * Keep a locked flag instead of using the browser's pointer lock
   * (`?e2e=1&fakelock=1`, #24). Headless Chromium's pointer lock on
   * Windows clips the real mouse cursor, so local Playwright runs must
   * never take it; Linux CI still exercises the real lock.
   */
  readonly fakeLock?: boolean;
}

/**
 * Keyboard and pointer-lock mouse-look state for the first-person player.
 * Owns which keys are held, the yaw/pitch of the view and whether the
 * mouse is captured; the rest of the game reads lock state only through
 * here (`locked`, `requestLock`, `releaseLock`).
 */
export class PlayerInput {
  readonly keys = new Set<string>();
  yaw = PLAYER_START.yaw;
  pitch = 0;
  private readonly fakeLock: boolean;
  private fakeLocked = false;
  private pendingFakeLock: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly handlers: PlayerInputHandlers,
    options: PlayerInputOptions = {},
  ) {
    this.fakeLock = options.fakeLock ?? false;
    if (!this.fakeLock) {
      document.addEventListener('pointerlockchange', () => {
        handlers.onLockChange?.(this.locked);
      });
    }
    window.addEventListener('keydown', (event) => {
      this.keys.add(event.code);
      // The browser drops a held lock on Escape; mirror that for the fake
      // one, but leave a lock this same Escape asked for (still pending).
      if (event.code === 'Escape' && this.fakeLock) this.setFakeLocked(false);
      if (!this.locked) return;
      if (event.code === 'KeyE') handlers.onInteract();
      else if (event.code === 'KeyQ') handlers.onPutDown();
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    document.addEventListener('mousemove', (event) => {
      if (!this.locked) return;
      this.yaw -= event.movementX * LOOK_SENSITIVITY;
      this.pitch = Math.max(
        -MAX_PITCH,
        Math.min(MAX_PITCH, this.pitch - event.movementY * LOOK_SENSITIVITY),
      );
      handlers.onLook();
    });
  }

  get locked(): boolean {
    if (this.fakeLock) return this.fakeLocked;
    return document.pointerLockElement === this.canvas;
  }

  requestLock(): void {
    if (this.locked) return;
    if (!this.fakeLock) {
      void this.canvas.requestPointerLock();
      return;
    }
    // Granted after the current event, like the real lock: an Escape that
    // dismisses an overlay and re-locks must not then release it again.
    if (this.pendingFakeLock !== undefined) return;
    this.pendingFakeLock = setTimeout(() => {
      this.pendingFakeLock = undefined;
      this.setFakeLocked(true);
    }, 0);
  }

  releaseLock(): void {
    if (!this.fakeLock) {
      document.exitPointerLock();
      return;
    }
    clearTimeout(this.pendingFakeLock);
    this.pendingFakeLock = undefined;
    this.setFakeLocked(false);
  }

  private setFakeLocked(locked: boolean): void {
    if (this.fakeLocked === locked) return;
    this.fakeLocked = locked;
    this.handlers.onLockChange?.(locked);
  }

  /** Forget held keys and face the start direction (after a teleport). */
  reset(): void {
    this.keys.clear();
    this.yaw = PLAYER_START.yaw;
    this.pitch = 0;
  }
}
