import type { Page } from '@playwright/test';
import { clickIn, debugHandle, expect, expectRealLockUntouched, test } from './support.js';

/**
 * End-to-end (#8): drives the real built app through the full MVP loop —
 * pointer-lock capture, ordering at the computer, carrying a crate and
 * restocking a shelf, serving a queued customer at the till, and a day
 * rollover. Navigation uses the `?e2e=1` debug teleport in main.ts; every
 * action itself goes through real keyboard, pointer-lock and DOM paths.
 * CI runs it with the real pointer lock; `npm run test:e2e:local` runs it
 * with the fake lock (#24).
 */

/** The parts of the live state this test reads, copied out of the page. */
interface StateSnapshot {
  cash: number;
  day: number;
  reputation: number;
  dayTimeSeconds: number;
  carriedCrateId: string | null;
  shelves: { productId: string; stock: number }[];
  storage: { id: string; productId: string; quantity: number }[];
}

async function snapshot(page: Page): Promise<StateSnapshot> {
  return (await debugHandle(page)).evaluate(({ state }) => ({
    cash: state.cash,
    day: state.day,
    reputation: state.reputation,
    dayTimeSeconds: state.dayTimeSeconds,
    carriedCrateId: state.carriedCrateId,
    shelves: state.shelves.map((slot) => ({ productId: slot.productId, stock: slot.stock })),
    storage: state.storage.map((crate) => ({
      id: crate.id,
      productId: crate.productId,
      quantity: crate.quantity,
    })),
  }));
}

/**
 * The game loop's pause gate (#25), checked without waiting on wall-clock
 * time: the debug `advance` runs the same gate the frame loop does and
 * throws while it is closed.
 */
async function expectPaused(page: Page): Promise<void> {
  const blocked = await (
    await debugHandle(page)
  ).evaluate((debug) => {
    try {
      debug.advance(0.1);
      return false;
    } catch {
      return true;
    }
  });
  expect(blocked, 'simulation should be paused').toBe(true);
}

async function teleport(page: Page, x: number, z: number): Promise<void> {
  await (
    await debugHandle(page)
  ).evaluate(
    (debug, at) => {
      debug.teleport(at.x, at.z);
    },
    { x, z },
  );
}

test('full loop: order, carry, restock, serve, day rollover', async ({
  page,
  fakeLock,
  shopUrl,
}) => {
  // The whole loop runs ~80–100 s on a software-rendered CI runner, so the
  // 90 s default (right for every other spec) times out at random steps.
  test.setTimeout(180_000);
  const pressE = async (): Promise<void> => {
    await clickIn(page, fakeLock);
    await page.keyboard.press('e');
  };
  const pressQ = async (): Promise<void> => {
    await clickIn(page, fakeLock);
    await page.keyboard.press('q');
  };
  // #29 acceptance: the loop runs without console errors or uncaught exceptions.
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });

  await page.goto(shopUrl);
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('#hud')).toContainText('Cash£250.00');

  // The simulation is paused behind the click-to-capture prompt (#25):
  // no day time passes and no customers arrive before the player clicks in.
  await expectPaused(page);
  const start = await snapshot(page);
  expect(start.dayTimeSeconds).toBe(0);
  expect(start.reputation).toBe(3);

  // Capture the pointer lock by clicking the shop.
  await clickIn(page, fakeLock);

  // 1. Order 4 Wireless Mice at the shop computer.
  await teleport(page, 7.3, 1.8);
  await pressE();
  await expect(page.locator('.order-screen')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Shop computer opened');
  const mouseRow = page.locator('[data-product-id="mouse"]');
  await mouseRow.locator('input[aria-label="Wireless Mouse quantity"]').fill('4');
  await mouseRow.locator('button.order-place').click();
  await expect(page.locator('.order-message')).toContainText('Ordered 4 x Wireless Mouse');
  // The day clock is also frozen while the ordering screen is open (#25).
  await expectPaused(page);
  let state = await snapshot(page);
  expect(state.cash).toBeCloseTo(250 - 4 * 8);
  expect(state.storage).toHaveLength(1);
  expect(state.storage[0]?.productId).toBe('mouse');
  await page.keyboard.press('Escape');
  await expect(page.locator('.order-screen')).toBeHidden();

  // 2. Carry the crate from the back room to the mouse shelf.
  await teleport(page, -8, 5.3);
  await pressE();
  await expect(page.locator('#toast')).toContainText('Carrying Wireless Mouse x4.');
  state = await snapshot(page);
  expect(state.carriedCrateId).not.toBeNull();
  await expect(page.locator('#hud')).toContainText('CarryingWireless Mouse x4');

  // Put the crate back down (Q) instead of shelving it, then pick it up again.
  await pressQ();
  await expect(page.locator('#toast')).toContainText('Put down Wireless Mouse x4.');
  state = await snapshot(page);
  expect(state.carriedCrateId).toBeNull();
  expect(state.storage).toHaveLength(1);
  await teleport(page, -8, 5.3);
  await pressE();
  await expect(page.locator('#toast')).toContainText('Carrying Wireless Mouse x4.');

  await teleport(page, -8.5, -3.6);
  await pressE();
  await expect(page.locator('#toast')).toContainText(
    'Restocked 4 Wireless Mouse(s). Crate emptied.',
  );
  state = await snapshot(page);
  expect(state.shelves.find((slot) => slot.productId === 'mouse')?.stock).toBe(4);
  expect(state.storage).toHaveLength(0);
  expect(state.carriedCrateId).toBeNull();

  // Fixture only: top every shelf up and max reputation (which scales pick
  // chance, #27) so the next customer's pick always succeeds and the test
  // does not wait on price/stock/reputation dice rolls. The
  // order/carry/restock path above was exercised for real.
  await (
    await debugHandle(page)
  ).evaluate(({ state }) => {
    for (const slot of state.shelves) slot.stock = 8;
    state.reputation = 5;
  });

  // 3. Let a customer browse, pick and join the till queue, then serve them.
  // Fast-forward the real simulation rather than waiting on wall-clock
  // time: game time tracks the frame rate, and on a software-rendered CI
  // runner it runs at a fraction of real time, so a fixed wall-clock wait
  // for random spawns timed out (#31). Locally a customer queues within
  // ~30 game seconds; 300 leaves ample room for unlucky dice.
  await clickIn(page, fakeLock);
  const advanced = await (
    await debugHandle(page)
  ).evaluate((debug) => debug.advanceUntilQueued(300));
  expect(advanced).toBeLessThan(300);
  await expect(page.locator('#queue')).toBeVisible();
  const cashBeforeSale = (await snapshot(page)).cash;
  await teleport(page, -7.4, 1.8);
  await pressE();
  await expect(page.locator('.checkout-screen')).toBeVisible();
  await expect(page.locator('.checkout-pay')).toBeEnabled();
  // The day clock is frozen behind the checkout screen too (#25).
  await expectPaused(page);
  // The checkout screen is static (the simulation is paused behind it), so
  // skip Playwright's frame-by-frame stability wait, which a
  // software-rendered CI runner stretched past the test timeout (#24).
  // The sale toast below proves the click landed on the button.
  await page.locator('.checkout-pay').click({ force: true });
  await expect(page.locator('#toast')).toContainText('Sale complete:');
  expect((await snapshot(page)).cash).toBeGreaterThan(cashBeforeSale);

  // Back in the shop after paying (the clock is paused behind the checkout screen).
  await clickIn(page, fakeLock);

  // 4. Roll the day over (fixture: jump the day clock to the last half second)
  // and confirm the summary, the new day, and the day-close autosave.
  await (
    await debugHandle(page)
  ).evaluate(({ state }) => {
    state.dayTimeSeconds = 599.5;
  });
  await expect(page.locator('#day-summary')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#day-summary h2')).toHaveText('Day 1 complete');
  // ...and behind the day summary (#25).
  await expectPaused(page);
  await page.locator('#day-summary button').click();
  await expect(page.locator('#day-summary')).toBeHidden();
  expect((await snapshot(page)).day).toBe(2);
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('techshop-save');
    return raw ? (JSON.parse(raw) as { version: number; day: number }) : null;
  });
  expect(saved?.version).toBe(1);
  expect(saved?.day).toBe(2);
  expect(errors).toEqual([]);
  await expectRealLockUntouched(page, fakeLock);
});
