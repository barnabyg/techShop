import { test as base, expect, type JSHandle, type Page } from '@playwright/test';
import type { TechShopDebug } from '../src/e2eDebug.js';

/**
 * Shared Playwright helpers (#24).
 *
 * Lock modes: the `real-lock` project takes the browser's real pointer
 * lock (Linux CI only); the `fake-lock` project loads `?fakelock=1`, so
 * the input layer keeps a flag instead. On Windows, headless Chromium's
 * real pointer lock clips the user's actual mouse cursor, so real-lock
 * tests refuse to run there, and fake-lock pages have
 * `requestPointerLock` replaced before any app code runs: even a broken
 * flag cannot take the real lock.
 */

export interface LockOptions {
  /** Load the game with `?fakelock=1` and forbid the real pointer lock. */
  readonly fakeLock: boolean;
}

export const test = base.extend<LockOptions & { shopUrl: string }>({
  fakeLock: [false, { option: true }],
  shopUrl: async ({ fakeLock }, use) => {
    await use(fakeLock ? '/?e2e=1&fakelock=1' : '/?e2e=1');
  },
  page: async ({ page, fakeLock }, use) => {
    if (!fakeLock && process.platform === 'win32') {
      throw new Error(
        'Real pointer lock clips the Windows mouse cursor: run `npm run test:e2e:local` (fake lock) instead.',
      );
    }
    if (fakeLock) {
      await page.addInitScript(() => {
        const calls = { count: 0 };
        Object.defineProperty(window, '__realLockRequests', { get: () => calls.count });
        Element.prototype.requestPointerLock = function () {
          calls.count += 1;
          return Promise.reject(new Error('fake-lock run: real pointer lock is forbidden'));
        };
      });
    }
    await use(page);
  },
});

export { expect };

/** The `?e2e=1` debug handle, typed by the app's own TechShopDebug. */
export async function debugHandle(page: Page): Promise<JSHandle<TechShopDebug>> {
  // The handle is installed after main.ts wires its input listeners, so
  // waiting for it also means a click will be heard (slow, loaded CI).
  await page.waitForFunction(() => window.__techshop !== undefined, null, { timeout: 30_000 });
  return page.evaluateHandle(() => {
    const handle = window.__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    return handle;
  });
}

/**
 * In fake-lock runs, prove the real pointer lock was never taken: the
 * browser reports no lock element and the app never asked for one.
 */
export async function expectRealLockUntouched(page: Page, fakeLock: boolean): Promise<void> {
  if (!fakeLock) return;
  const real = await page.evaluate(() => ({
    element: document.pointerLockElement === null ? null : 'locked',
    requests: (window as unknown as { __realLockRequests: number }).__realLockRequests,
  }));
  expect(real).toEqual({ element: null, requests: 0 });
}

/** Wait until the game reports the mouse captured (real or fake lock). */
export async function expectCaptured(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__techshop?.pointerLocked === true, null, {
    timeout: 10_000,
  });
}

/** Click into the shop and wait for capture; no-op when already captured. */
export async function clickIn(page: Page, fakeLock: boolean): Promise<void> {
  const handle = await debugHandle(page);
  if (await handle.evaluate((debug) => debug.pointerLocked)) return;
  await page.mouse.click(640, 360);
  await expectCaptured(page);
  await expectRealLockUntouched(page, fakeLock);
}

export { makeCustomer } from '../tests/support/fixtures.js';
