import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerInput } from '../src/input.js';
import { installFakeDom, pressKey } from './support/fakeDom.js';

/**
 * The input layer owns pointer-lock state (#24): with `fakeLock` (the
 * `?e2e=1&fakelock=1` mode for local Playwright runs) it keeps a flag and
 * never touches the browser's pointer lock, which on Windows clips the
 * real mouse cursor; without it, it uses the real lock.
 */

function fakeCanvas(): { canvas: HTMLCanvasElement; requests: () => number } {
  let requests = 0;
  const canvas = {
    requestPointerLock: () => {
      requests += 1;
      return Promise.resolve();
    },
  };
  return { canvas: canvas as unknown as HTMLCanvasElement, requests: () => requests };
}

function setup(fakeLock: boolean) {
  const dom = installFakeDom();
  const { canvas, requests } = fakeCanvas();
  const interacts = vi.fn();
  const lockChanges: boolean[] = [];
  const input = new PlayerInput(
    canvas,
    {
      onInteract: interacts,
      onPutDown: () => undefined,
      onLook: () => undefined,
      onLockChange: (locked) => lockChanges.push(locked),
    },
    { fakeLock },
  );
  return { dom, canvas, requests, interacts, lockChanges, input };
}

/** Let a pending fake-lock grant (deferred like the real one) land. */
async function nextTask(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PlayerInput fake pointer lock', () => {
  it('locks and releases without calling the browser pointer-lock API', async () => {
    const { dom, requests, input, lockChanges } = setup(true);
    expect(input.locked).toBe(false);
    input.requestLock();
    await nextTask();
    expect(input.locked).toBe(true);
    input.releaseLock();
    expect(input.locked).toBe(false);
    expect(requests()).toBe(0);
    expect(dom.exitCalls()).toBe(0);
    expect(lockChanges).toEqual([true, false]);
  });

  it('acts on E only while the fake lock is held', async () => {
    const { dom, input, interacts } = setup(true);
    pressKey(dom.window, 'KeyE');
    expect(interacts).not.toHaveBeenCalled();
    input.requestLock();
    await nextTask();
    pressKey(dom.window, 'KeyE');
    expect(interacts).toHaveBeenCalledTimes(1);
  });

  it('Escape releases the fake lock, as the browser does for a real one', async () => {
    const { dom, input } = setup(true);
    input.requestLock();
    await nextTask();
    pressKey(dom.window, 'Escape');
    expect(input.locked).toBe(false);
  });

  it('an Escape that dismisses an overlay and re-locks ends up locked', async () => {
    // main.ts closes the day summary on Escape and asks for the lock again;
    // its listener runs before the input layer's.
    const dom = installFakeDom();
    const shell: { input?: PlayerInput } = {};
    dom.window.addEventListener('keydown', (event) => {
      if ((event as KeyboardEvent).code === 'Escape') shell.input?.requestLock();
    });
    const input = new PlayerInput(
      fakeCanvas().canvas,
      { onInteract: () => undefined, onPutDown: () => undefined, onLook: () => undefined },
      { fakeLock: true },
    );
    shell.input = input;
    pressKey(dom.window, 'Escape');
    await nextTask();
    expect(input.locked).toBe(true);
  });
});

describe('PlayerInput real pointer lock', () => {
  it('requests and exits the browser lock and reports its state', () => {
    const { dom, canvas, requests, input, lockChanges } = setup(false);
    input.requestLock();
    expect(requests()).toBe(1);
    // The browser grants the lock asynchronously and announces it.
    dom.document.pointerLockElement = canvas;
    dom.document.dispatchEvent(new Event('pointerlockchange'));
    expect(input.locked).toBe(true);
    input.releaseLock();
    expect(dom.exitCalls()).toBe(1);
    expect(lockChanges).toEqual([true]);
  });
});
