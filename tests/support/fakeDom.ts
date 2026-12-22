import { vi } from 'vitest';

/**
 * The few browser globals the input, audio and render code touch, for
 * Vitest's node environment: `window` and `document` as plain event
 * targets, an `HTMLInputElement` class for "is the player typing?" checks,
 * and `document.createElement('canvas')` with a 2D context that accepts
 * every drawing call (canvas textures are built, never looked at). Call
 * `vi.unstubAllGlobals()` after each test.
 */
export class FakeInputElement extends EventTarget {}

export interface FakeDom {
  readonly window: EventTarget;
  readonly document: EventTarget & {
    pointerLockElement: unknown;
    exitPointerLock(): void;
    createElement(tag: string): unknown;
  };
  /** Real pointer-lock calls made against the fake document. */
  readonly exitCalls: () => number;
}

/** Swallows drawing calls; text measures 10 px per character. */
function fakeContext2d(): unknown {
  const gradient = { addColorStop: () => undefined };
  const methods: Record<string, unknown> = {
    measureText: (text: string) => ({ width: text.length * 10 }),
    createLinearGradient: () => gradient,
  };
  return new Proxy(
    {},
    {
      get: (_target, key: string) => methods[key] ?? (() => undefined),
      set: () => true,
    },
  );
}

export function installFakeDom(): FakeDom {
  const win = new EventTarget();
  let exits = 0;
  const doc: FakeDom['document'] = Object.assign(new EventTarget(), {
    pointerLockElement: null,
    exitPointerLock(): void {
      exits += 1;
    },
    createElement(tag: string): unknown {
      if (tag !== 'canvas') throw new Error(`fake DOM: no <${tag}>`);
      return { width: 0, height: 0, getContext: () => fakeContext2d() };
    },
  });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('HTMLInputElement', FakeInputElement);
  return { window: win, document: doc, exitCalls: () => exits };
}

/** A keydown/keyup as the input code reads it: `code`, `repeat`, `target`. */
export function keyEvent(
  type: 'keydown' | 'keyup',
  code: string,
  init: { repeat?: boolean; target?: EventTarget } = {},
): Event {
  const event = new Event(type);
  Object.defineProperties(event, {
    code: { value: code },
    repeat: { value: init.repeat ?? false },
  });
  if (init.target) Object.defineProperty(event, 'target', { value: init.target });
  return event;
}

/** Dispatch a key event; when `target` is given it is reported as the event target. */
export function pressKey(
  on: EventTarget,
  code: string,
  init: { repeat?: boolean; target?: EventTarget } = {},
): void {
  on.dispatchEvent(keyEvent('keydown', code, init));
  on.dispatchEvent(keyEvent('keyup', code, init));
}
