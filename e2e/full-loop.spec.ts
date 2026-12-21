import { expect, test, type Page } from '@playwright/test';

/**
 * End-to-end (#8): drives the real built app through the full MVP loop —
 * pointer-lock capture, ordering at the computer, carrying a crate and
 * restocking a shelf, serving a queued customer at the till, and a day
 * rollover. Navigation uses the `?e2e=1` debug teleport in main.ts; every
 * action itself goes through real keyboard, pointer-lock and DOM paths.
 */

/** Snapshot of the `?e2e=1` debug state, and the shape used inside the
 * page for handle lookups (the two are kept in sync by hand). */
interface StateSnapshot {
  cash: number;
  day: number;
  reputation: number;
  dayTimeSeconds: number;
  carriedCrateId: string | null;
  shelves: { productId: string; stock: number }[];
  storage: { id: string; productId: string; quantity: number }[];
}

interface TechShopHandle {
  state: StateSnapshot;
  teleport(x: number, z: number): void;
  pointerLocked?: boolean;
  advanceUntilQueued(maxSeconds: number): number;
}

// Handle lookups must be inlined in every evaluate callback: functions
// defined in this test file do not exist in the page's context. The
// shared TechShopHandle type is compile-time only, so that is fine.
async function snapshot(page: Page): Promise<StateSnapshot> {
  return page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    const state = handle.state;
    return {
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
    };
  });
}

async function teleport(page: Page, x: number, z: number): Promise<void> {
  await page.evaluate(
    ({ x, z }) => {
      const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
      if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
      handle.teleport(x, z);
    },
    { x, z },
  );
}

async function expectPointerLocked(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.pointerLockElement === document.getElementById('game'),
    null,
    { timeout: 10_000 },
  );
}

async function ensureLocked(page: Page): Promise<void> {
  const locked = await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
    return handle?.pointerLocked ?? false;
  });
  if (!locked) {
    await page.mouse.click(640, 360);
    await expectPointerLocked(page);
  }
}

async function pressE(page: Page): Promise<void> {
  await ensureLocked(page);
  await page.keyboard.press('e');
}

async function pressQ(page: Page): Promise<void> {
  await ensureLocked(page);
  await page.keyboard.press('q');
}

test('full loop: order, carry, restock, serve, day rollover', async ({ page }) => {
  // #29 acceptance: the loop runs without console errors or uncaught exceptions.
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => {
    errors.push(`pageerror: ${error.message}`);
  });

  await page.goto('/?e2e=1');
  await expect(page.locator('#game')).toBeVisible();
  await expect(page.locator('#hud')).toContainText('Cash£250.00');

  // The simulation is paused behind the click-to-capture prompt (#25):
  // no day time passes and no customers arrive before the player clicks in.
  await page.waitForTimeout(1_500);
  let paused = await snapshot(page);
  expect(paused.dayTimeSeconds).toBe(0);
  expect(paused.reputation).toBe(3);

  // Capture the pointer lock by clicking the shop.
  await page.mouse.click(640, 360);
  await expectPointerLocked(page);

  // 1. Order 4 Wireless Mice at the shop computer.
  await teleport(page, 7.3, 1.8);
  await pressE(page);
  await expect(page.locator('.order-screen')).toBeVisible();
  await expect(page.locator('#toast')).toContainText('Shop computer opened');
  const mouseRow = page.locator('[data-product-id="mouse"]');
  await mouseRow.locator('input[aria-label="Wireless Mouse quantity"]').fill('4');
  await mouseRow.locator('button.order-place').click();
  await expect(page.locator('.order-message')).toContainText('Ordered 4 x Wireless Mouse');
  // The day clock is also frozen while the ordering screen is open (#25).
  paused = await snapshot(page);
  await page.waitForTimeout(1_000);
  expect((await snapshot(page)).dayTimeSeconds).toBe(paused.dayTimeSeconds);
  let state = await snapshot(page);
  expect(state.cash).toBeCloseTo(250 - 4 * 8);
  expect(state.storage).toHaveLength(1);
  expect(state.storage[0]?.productId).toBe('mouse');
  await page.keyboard.press('Escape');
  await expect(page.locator('.order-screen')).toBeHidden();

  // 2. Carry the crate from the back room to the mouse shelf.
  await teleport(page, -8, 5.3);
  await pressE(page);
  await expect(page.locator('#toast')).toContainText('Carrying Wireless Mouse x4.');
  state = await snapshot(page);
  expect(state.carriedCrateId).not.toBeNull();
  await expect(page.locator('#hud')).toContainText('CarryingWireless Mouse x4');

  // Put the crate back down (Q) instead of shelving it, then pick it up again.
  await pressQ(page);
  await expect(page.locator('#toast')).toContainText('Put down Wireless Mouse x4.');
  state = await snapshot(page);
  expect(state.carriedCrateId).toBeNull();
  expect(state.storage).toHaveLength(1);
  await teleport(page, -8, 5.3);
  await pressE(page);
  await expect(page.locator('#toast')).toContainText('Carrying Wireless Mouse x4.');

  await teleport(page, -8.5, -3.6);
  await pressE(page);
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
  await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    for (const slot of handle.state.shelves) slot.stock = 8;
    handle.state.reputation = 5;
  });

  // 3. Let a customer browse, pick and join the till queue, then serve them.
  // Fast-forward the real simulation rather than waiting on wall-clock
  // time: game time tracks the frame rate, and on a software-rendered CI
  // runner it runs at a fraction of real time, so a fixed wall-clock wait
  // for random spawns timed out (#31). Locally a customer queues within
  // ~30 game seconds; 300 leaves ample room for unlucky dice.
  await ensureLocked(page);
  const advanced = await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    return handle.advanceUntilQueued(300);
  });
  expect(advanced).toBeLessThan(300);
  await expect(page.locator('#queue')).toBeVisible();
  const cashBeforeSale = (await snapshot(page)).cash;
  await teleport(page, -7.4, 1.8);
  await pressE(page);
  await expect(page.locator('.checkout-screen')).toBeVisible();
  await expect(page.locator('.checkout-pay')).toBeEnabled();
  // The day clock is frozen behind the checkout screen too (#25).
  paused = await snapshot(page);
  await page.waitForTimeout(1_000);
  expect((await snapshot(page)).dayTimeSeconds).toBe(paused.dayTimeSeconds);
  // The checkout screen is static (the simulation is paused behind it), so
  // skip Playwright's frame-by-frame stability wait, which a
  // software-rendered CI runner stretched past the test timeout (#24).
  // The sale toast below proves the click landed on the button.
  await page.locator('.checkout-pay').click({ force: true });
  await expect(page.locator('#toast')).toContainText('Sale complete:');
  expect((await snapshot(page)).cash).toBeGreaterThan(cashBeforeSale);

  // Back in the shop after paying (the clock is paused behind the checkout screen).
  await ensureLocked(page);

  // 4. Roll the day over (fixture: jump the day clock to the last half second)
  // and confirm the summary, the new day, and the day-close autosave.
  await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: TechShopHandle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    handle.state.dayTimeSeconds = 599.5;
  });
  await expect(page.locator('#day-summary')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#day-summary h2')).toHaveText('Day 1 complete');
  // ...and behind the day summary (#25).
  paused = await snapshot(page);
  await page.waitForTimeout(1_000);
  expect((await snapshot(page)).dayTimeSeconds).toBe(paused.dayTimeSeconds);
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
});
