import { expect, test, type Page } from '@playwright/test';

/**
 * Render hygiene (#30): customer visuals must not leak GPU resources, and
 * the HUD and till-queue overlays must not be rebuilt on frames where
 * their values have not changed. Customers are injected as fixtures through
 * the `?e2e=1` state handle; the real game loop and renderers do the rest.
 */

interface RendererInfo {
  geometries: number;
  textures: number;
}

/** Minimal shape of the in-page debug handle used by these tests. */
interface Handle {
  state: {
    customers: Record<string, unknown>[];
    shelves: { stock: number }[];
    prices: Record<string, number>;
    cash: number;
  };
  refresh(): void;
  teleport(x: number, z: number): void;
  rendererInfo: RendererInfo;
  advance(seconds: number): void;
}

async function openShop(page: Page): Promise<void> {
  await page.goto('/?e2e=1');
  await expect(page.locator('#game')).toBeVisible();
  // Click in: the simulation is paused behind the start prompt (#25), and
  // the batches below need patience to tick down and customers to leave.
  // Wait for main.ts to finish wiring input (the handle is installed last):
  // under parallel load an early click can land before the listener exists.
  await page.waitForFunction(() => '__techshop' in window, null, { timeout: 30_000 });
  await page.mouse.click(640, 360);
  await page.waitForFunction(
    () => document.pointerLockElement === document.getElementById('game'),
    null,
    { timeout: 10_000 },
  );
  await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    // Full shelves: no empty-shelf reputation drag changing the HUD.
    for (const slot of handle.state.shelves) slot.stock = 8;
    handle.state.customers = [];
    // Look down the shop towards the till queue so customer meshes and
    // patience sprites are in view (and therefore uploaded to the GPU).
    handle.teleport(-7.5, -1);
  });
}

/**
 * Inject a batch of queued customers whose patience runs out mid-batch, so
 * their patience sprites change several times and most of them leave.
 */
async function runCustomerBatch(page: Page, batch: number): Promise<void> {
  await page.evaluate((batch) => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    for (let i = 0; i < 6; i += 1) {
      handle.state.customers.push({
        id: `e2e-${String(batch)}-${String(i)}`,
        phase: 'queued',
        wantedProductId: 'mouse',
        basket: [],
        position: { x: -7.6 + (i % 3) * 0.8, z: 2.9 - Math.floor(i / 3) * 0.8 },
        facing: 0,
        speed: 1.2,
        patience: 2.4 + i * 0.3,
        maxPatience: 30,
        waypoints: [],
        waypointIndex: 0,
        pickAttempted: true,
        queueIndex: i,
      });
    }
  }, batch);
  // Step game time deterministically, a slice per rendered frame, so the
  // patience sprites change several times on screen and the batch runs
  // out of patience. A wall-clock wait would not do: game time tracks the
  // frame rate, which on a software-rendered CI runner is well below real
  // time (#31).
  await page.evaluate(async () => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    for (let i = 0; i < 10; i += 1) {
      handle.advance(0.5);
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    }
  });
}

/** Remove every customer and read renderer stats once the scene is empty. */
async function settledRendererInfo(page: Page): Promise<RendererInfo> {
  return page.evaluate(async () => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    const frame = (): Promise<void> =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      });
    // A real spawn can land between clearing and rendering; retry until a
    // couple of frames have rendered with no customers at all.
    // Bounded: a spawn every attempt would mean something else is wrong.
    for (let attempt = 0; attempt < 50; attempt++) {
      handle.state.customers = [];
      await frame();
      await frame();
      await frame();
      if (handle.state.customers.length === 0) {
        const info = handle.rendererInfo;
        return { geometries: info.geometries, textures: info.textures };
      }
    }
    throw new Error('customers kept spawning: the scene never settled empty');
  });
}

/** Count DOM mutations under `selector` over `ms` milliseconds. */
async function mutationsOver(page: Page, selector: string, ms: number): Promise<number> {
  return page.evaluate(
    ({ selector, ms }) =>
      new Promise<number>((resolve) => {
        const target = document.querySelector(selector);
        if (!target) throw new Error(`${selector} missing`);
        let count = 0;
        const observer = new MutationObserver((records) => {
          count += records.length;
        });
        observer.observe(target, { childList: true, subtree: true, characterData: true });
        setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, ms);
      }),
    { selector, ms },
  );
}

test('customer geometry and textures return to a stable baseline', async ({ page }) => {
  await openShop(page);
  // Warm-up batch: shared customer geometry/materials upload once here.
  await runCustomerBatch(page, 0);
  const baseline = await settledRendererInfo(page);

  for (const batch of [1, 2]) {
    await runCustomerBatch(page, batch);
    expect(await settledRendererInfo(page)).toEqual(baseline);
  }
});

/**
 * Set every shelf's stock (and optionally nudge a price), refresh the shop
 * meshes and read renderer stats a few frames later, with the camera on
 * the shop floor so every shelf bay is drawn.
 */
async function shelvesAt(page: Page, stock: number, priceBump: number): Promise<RendererInfo> {
  return page.evaluate(
    async ({ stock, priceBump }) => {
      const handle = (window as unknown as { __techshop?: Handle }).__techshop;
      if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
      const frame = (): Promise<void> =>
        new Promise((resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      handle.state.customers = [];
      for (const slot of handle.state.shelves) slot.stock = stock;
      handle.state.prices.mouse = 12 + priceBump;
      handle.refresh();
      handle.teleport(0, 2.5);
      // Bounded: a spawn every attempt would mean something else is wrong.
      for (let attempt = 0; attempt < 50; attempt++) {
        handle.state.customers = [];
        await frame();
        await frame();
        await frame();
        if (handle.state.customers.length === 0) {
          const info = handle.rendererInfo;
          return { geometries: info.geometries, textures: info.textures };
        }
      }
      throw new Error('customers kept spawning: the shop never settled empty');
    },
    { stock, priceBump },
  );
}

test('shelf geometry and textures stay bounded across stock and price refreshes', async ({
  page,
}) => {
  await openShop(page);
  // Warm-up: shared customer geometry (a spawn can land mid-test) and
  // every product shape and shelf texture upload once here.
  await runCustomerBatch(page, 0);
  await shelvesAt(page, 8, 0);
  await shelvesAt(page, 3, 0);
  const baseline = await shelvesAt(page, 8, 0);

  // A leak rebuilds every shelf each round, so it adds dozens of
  // geometries/textures per round. A one-off lazy upload (e.g. a customer
  // part or product shape first drawn mid-test) adds one or two once.
  // Allow that one-off slack; three leaking rounds would blow far past it.
  const ONE_OFF_SLACK = 2;
  for (const round of [1, 2, 3]) {
    await shelvesAt(page, 3, round);
    await shelvesAt(page, 0, round);
    await shelvesAt(page, 8, round);
    const info = await shelvesAt(page, 8, 0);
    expect(info.geometries).toBeLessThanOrEqual(baseline.geometries + ONE_OFF_SLACK);
    expect(info.textures).toBeLessThanOrEqual(baseline.textures + ONE_OFF_SLACK);
  }
});

test('HUD and queue are only rebuilt when their values change', async ({ page }) => {
  await openShop(page);
  await expect(page.locator('#hud')).toContainText('Cash£250.00');

  expect(await mutationsOver(page, '#hud', 1_000)).toBe(0);

  // A queued customer whose patience is pinned, so the queue's displayed
  // values cannot change while we watch.
  await page.evaluate(() => {
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (!handle) throw new Error('__techshop debug handle missing (load the page with ?e2e=1)');
    handle.state.customers = [];
    const customer: Record<string, unknown> = {
      id: 'e2e-pinned',
      phase: 'queued',
      wantedProductId: 'mouse',
      basket: [{ productId: 'mouse', quantity: 1 }],
      position: { x: -7.6, z: 2.9 },
      facing: 0,
      speed: 1.2,
      maxPatience: 30,
      waypoints: [],
      waypointIndex: 0,
      pickAttempted: true,
      queueIndex: 0,
    };
    let pinned = 30;
    Object.defineProperty(customer, 'patience', {
      get: () => pinned,
      set: () => undefined,
      enumerable: true,
    });
    (window as unknown as { __pinPatience?: (value: number) => void }).__pinPatience = (
      value: number,
    ) => {
      pinned = value;
    };
    handle.state.customers.push(customer);
  });
  // Player-facing queue rows (#28): basket size and total, never the id.
  await expect(page.locator('#queue')).toContainText('1. 1 item, £15.00 — 30s');
  await expect(page.locator('#queue')).not.toContainText('e2e-pinned');

  expect(await mutationsOver(page, '#queue', 1_000)).toBe(0);

  // Changed values still reach the DOM.
  await page.evaluate(() => {
    (window as unknown as { __pinPatience: (value: number) => void }).__pinPatience(12);
    const handle = (window as unknown as { __techshop?: Handle }).__techshop;
    if (handle) handle.state.cash = 300;
  });
  await expect(page.locator('#queue')).toContainText('1. 1 item, £15.00 — 12s');
  await expect(page.locator('#hud')).toContainText('Cash£300.00');
});
