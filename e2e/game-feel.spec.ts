import { expect, test, type Page } from '@playwright/test';

/**
 * Game feel (#28): mute toggle persistence, departure alerts and pricing
 * guidance, driven through the real built app. Customers are injected as
 * fixtures through the `?e2e=1` state handle, and game time is stepped
 * with `advance` rather than waited for: game time tracks the frame rate,
 * which on a software-rendered CI runner is well below real time (#31).
 */

interface Handle {
  state: {
    customers: Record<string, unknown>[];
    shelves: { productId: string; stock: number }[];
  };
  teleport(x: number, z: number): void;
  advance(seconds: number): void;
}

async function clickIn(page: Page): Promise<void> {
  // The debug handle is installed after the input listeners, so a click
  // before it exists can land before main.ts is listening (slow, loaded CI).
  await page.waitForFunction(() => '__techshop' in window, null, { timeout: 30_000 });
  await page.mouse.click(640, 360);
  await page.waitForFunction(
    () => document.pointerLockElement === document.getElementById('game'),
    null,
    { timeout: 10_000 },
  );
}

test('mute toggle persists across reloads', async ({ page }) => {
  await page.goto('/?e2e=1');
  const mute = page.locator('#mute');
  await expect(mute).toHaveText('Sound: on (M)');
  await mute.click();
  await expect(mute).toHaveText('Sound: off (M)');
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(page.locator('#mute')).toHaveText('Sound: off (M)');
  // The M key toggles it back while playing.
  await clickIn(page);
  await page.keyboard.press('m');
  await expect(page.locator('#mute')).toHaveText('Sound: on (M)');
});

test('an out-of-stock walk-out shows an alert naming the product', async ({ page }) => {
  await page.goto('/?e2e=1');
  await clickIn(page);
  const alerts = await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    handle.state.customers = [];
    // Standing at the (empty) headset shelf, about to try to pick.
    const front = { x: 1.7, z: -3.6 };
    handle.state.customers.push({
      id: 'e2e-headset',
      phase: 'browsing',
      wantedProductId: 'headset',
      basket: [],
      position: { ...front },
      facing: 0,
      speed: 1.2,
      patience: 30,
      maxPatience: 30,
      waypoints: [{ ...front, shelfId: 'shelf-4' }],
      waypointIndex: 0,
      pickAttempted: false,
      queueIndex: 0,
    });
    // Step the simulation so the pick is attempted against the empty shelf.
    handle.advance(1);
    // Read the alert in the same task: alerts expire after a few
    // wall-clock seconds, which a software-rendered CI runner can spend
    // on one frame before a polling assertion first looks (#24).
    return document.getElementById('alerts')?.textContent ?? '';
  });
  expect(alerts).toContain('A customer left — Stereo Headset out of stock');
});

test('the ordering screen explains how price affects demand', async ({ page }) => {
  await page.goto('/?e2e=1');
  await clickIn(page);
  await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    handle.teleport(7.3, 1.8);
  });
  await page.keyboard.press('e');
  await expect(page.locator('.order-screen')).toBeVisible();
  await expect(page.locator('.order-pricing-hint')).toContainText('below the default');
  const row = page.locator('[data-product-id="mouse"]');
  // A fresh shop's neutral reputation (3/5) converts 80% of willing buyers.
  await expect(row.locator('.order-demand')).toHaveText(
    'Demand 80% — at default price; reputation cuts 20%',
  );
  const price = row.locator('input[aria-label="Wireless Mouse sell price"]');
  await price.fill('22.5');
  await price.dispatchEvent('change');
  await expect(row.locator('.order-demand')).toHaveText(
    'Demand 32% — above default; reputation cuts 20%',
  );
});
