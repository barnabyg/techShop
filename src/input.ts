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
}

/**
 * Keyboard and pointer-lock mouse-look state for the first-person player.
 * Owns which keys are held and the yaw/pitch of the view; the game loop
 * reads them each frame.
 */
export class PlayerInput {
  readonly keys = new Set<string>();
  yaw = PLAYER_START.yaw;
  pitch = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    handlers: PlayerInputHandlers,
  ) {
    window.addEventListener('keydown', (event) => {
      this.keys.add(event.code);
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
    return document.pointerLockElement === this.canvas;
  }

  requestLock(): void {
    if (!this.locked) void this.canvas.requestPointerLock();
  }

  /** Forget held keys and face the start direction (after a teleport). */
  reset(): void {
    this.keys.clear();
    this.yaw = PLAYER_START.yaw;
    this.pitch = 0;
  }
}
