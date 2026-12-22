import { queuedCustomers } from './core/customers.js';
import type { GameState } from './core/state.js';

/**
 * E2E seam: only installed when the page is loaded with `?e2e=1` (the
 * Playwright suite). Exposes live state and a teleport for the player so
 * tests can reach interactables deterministically; all actions still go
 * through the real keyboard, pointer-lock and DOM paths.
 */
export interface TechShopDebug {
  readonly state: GameState;
  teleport(x: number, z: number): void;
  readonly pointerLocked: boolean;
  /** Renderer statistics (#15 leak check): geometries/textures/calls. */
  readonly rendererInfo: RendererInfo;
  /** Re-run shelf + storage refreshes against current state (e2e only). */
  refresh(): void;
  /**
   * Run the real simulation forward in fixed 0.1s steps until a customer
   * is queued at the till or `maxSeconds` of game time pass; returns the
   * game seconds advanced. Game time otherwise advances with the frame
   * rate (capped per frame), so on a slow software-rendered CI runner it
   * runs well below wall-clock speed and fixed wall-clock waits for
   * customers time out (#31). Throws while the simulation is paused (#25)
   * so a lost pointer lock fails loudly instead of silently stalling.
   */
  advanceUntilQueued(maxSeconds: number): number;
  /**
   * Run the real simulation forward exactly `seconds` of game time in the
   * same fixed 0.1s steps, for tests that need game time to pass (patience
   * running out) without waiting on the frame rate (#31). Throws while the
   * simulation is paused (#25).
   */
  advance(seconds: number): void;
}

export interface RendererInfo {
  readonly calls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
}

/** What the shell lends the debug handle. */
export interface DebugDeps {
  readonly state: GameState;
  teleport(x: number, z: number): void;
  pointerLocked(): boolean;
  rendererInfo(): RendererInfo;
  refresh(): void;
  paused(): boolean;
  /** One frame of the shell's simulation step, including its UI effects. */
  simulate(dt: number): void;
}

declare global {
  interface Window {
    __techshop?: TechShopDebug;
  }
}

const STEP_SECONDS = 0.1;

export function installE2eDebug(deps: DebugDeps): void {
  /**
   * Step in fixed increments for up to `maxSeconds`, stopping early once
   * `done()` holds or the game pauses itself (e.g. the day summary opens,
   * as the real loop would); returns the game seconds advanced.
   */
  function stepFixed(maxSeconds: number, done: () => boolean): number {
    if (deps.paused()) throw new Error('e2e step: simulation is paused');
    let advanced = 0;
    while (advanced < maxSeconds - 1e-9 && !done() && !deps.paused()) {
      deps.simulate(STEP_SECONDS);
      advanced += STEP_SECONDS;
    }
    return advanced;
  }

  window.__techshop = {
    state: deps.state,
    teleport: (x, z) => {
      deps.teleport(x, z);
    },
    get pointerLocked() {
      return deps.pointerLocked();
    },
    get rendererInfo() {
      return deps.rendererInfo();
    },
    refresh: () => {
      deps.refresh();
    },
    advanceUntilQueued: (maxSeconds) =>
      stepFixed(maxSeconds, () => queuedCustomers(deps.state).length > 0),
    advance: (seconds) => {
      stepFixed(seconds, () => false);
    },
  };
}
