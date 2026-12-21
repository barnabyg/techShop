import { describe, expect, it } from 'vitest';
import {
  applyEmptyShelfDrag,
  applyPatienceDeparture,
  checkoutCustomer,
} from '../../src/core/checkout.js';
import { CATALOGUE } from '../../src/core/catalogue.js';
import {
  FIRST_SPAWN_SECONDS,
  MAX_CUSTOMERS,
  SPAWN_INTERVAL_MAX_SECONDS,
  SPAWN_INTERVAL_MIN_SECONDS,
  createSeededRandom,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
} from '../../src/core/customers.js';
import { tickDay } from '../../src/core/day.js';
import { placeOrder, pickUpCrate, placeCrateAtShelf } from '../../src/core/inventory.js';
import {
  DAY_LENGTH_SECONDS,
  RENT_AMOUNT,
  RENT_EVERY_DAYS,
  createInitialState,
} from '../../src/core/state.js';

/**
 * Balance tuning (#8): cautious play (buying Tier-1 stock for real and
 * serving promptly) should turn a profit on day one, while rent still
 * costs a visible £25/day average. Spawns are sparser and patience
 * tighter than the original tuning so queues build up and rapid
 * expansion risks cash and reputation.
 */

describe('spawn tuning', () => {
  it('spaces spawns out with the first arrival quick', () => {
    expect(FIRST_SPAWN_SECONDS).toBeLessThan(SPAWN_INTERVAL_MIN_SECONDS);
    expect(SPAWN_INTERVAL_MIN_SECONDS).toBeLessThan(SPAWN_INTERVAL_MAX_SECONDS);
    expect(SPAWN_INTERVAL_MAX_SECONDS - SPAWN_INTERVAL_MIN_SECONDS).toBeLessThanOrEqual(10);
  });

  it('gives customers a tighter patience window', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const customer = spawnCustomer(createInitialState(), createSeededRandom(seed), 'mouse');
      expect(customer.patience).toBeGreaterThanOrEqual(25);
      expect(customer.patience).toBeLessThan(50);
      expect(customer.maxPatience).toBe(customer.patience);
    }
  });

  it('prices rent at a visible daily average', () => {
    expect(RENT_AMOUNT / RENT_EVERY_DAYS).toBe(25);
  });
});

/** Buy `quantity` of every Tier-1 product through the real order path and
 * carry each crate onto its shelf, so stock costs wholesale cash. */
function stockTier1Shelves(state: ReturnType<typeof createInitialState>, quantity: number): void {
  const lines = CATALOGUE.filter((product) => product.tier === 1).map((product) => ({
    productId: product.id,
    quantity,
  }));
  const order = placeOrder(state, lines);
  expect(order.ok).toBe(true);
  for (const crate of [...state.storage]) {
    expect(pickUpCrate(state, crate.id).ok).toBe(true);
    const shelf = state.shelves.find((slot) => slot.productId === crate.productId);
    expect(shelf).toBeDefined();
    if (shelf) expect(placeCrateAtShelf(state, shelf.id).ok).toBe(true);
  }
  expect(state.storage).toHaveLength(0);
}

function simulateStockedDay(
  seed: number,
  stockPerShelf: number,
): {
  served: number;
  /** Units sold at the till; baskets can hold several items (#28). */
  servedUnits: number;
  cashBeforeRollover: number;
  summarySalesUnits: number;
} {
  const state = createInitialState();
  stockTier1Shelves(state, stockPerShelf);
  const rng = createSeededRandom(seed);
  let spawnTimer = 0;
  let nextSpawnIn = FIRST_SPAWN_SECONDS;
  let served = 0;
  let servedUnits = 0;
  let summarySalesUnits = -1;
  for (let elapsed = 0; elapsed < DAY_LENGTH_SECONDS; elapsed += 0.5) {
    for (const event of tickDay(state, 0.5)) {
      if (event.type === 'dayComplete') summarySalesUnits = event.summary.salesUnits;
    }
    spawnTimer += 0.5;
    if (spawnTimer >= nextSpawnIn) {
      spawnTimer = 0;
      nextSpawnIn =
        SPAWN_INTERVAL_MIN_SECONDS +
        rng() * (SPAWN_INTERVAL_MAX_SECONDS - SPAWN_INTERVAL_MIN_SECONDS);
      if (state.customers.length < MAX_CUSTOMERS) spawnCustomer(state, rng);
    }
    tickCustomers(state, 0.5, rng);
    while (queuedCustomers(state).length > 0) {
      // Serve the front customer immediately, as a prompt player would.
      const result = checkoutCustomer(state);
      if (!result.ok) break;
      served += 1;
      servedUnits += result.value.units;
    }
    applyEmptyShelfDrag(state, 0.5);
  }
  return { served, servedUnits, cashBeforeRollover: state.cash, summarySalesUnits };
}

describe('simulated stocked day', () => {
  it('turns a profit when every Tier-1 shelf is bought and served promptly', () => {
    for (const seed of [1, 2, 42]) {
      const result = simulateStockedDay(seed, 2);
      expect(result.served).toBeGreaterThanOrEqual(3);
      expect(result.summarySalesUnits).toBe(result.servedUnits);
      expect(result.cashBeforeRollover).toBeGreaterThan(250);
    }
  });
});

describe('rapid expansion risk', () => {
  it('spending into an expensive order leaves rent unpaid and bankrupt', () => {
    const state = createInitialState();
    state.cash = 300;
    state.reputation = 3; // Tier 2 unlocked (£500 cash is the UI gate; core order is cash-only)
    expect(placeOrder(state, [{ productId: 'gpu', quantity: 1 }]).ok).toBe(true);
    expect(state.cash).toBe(120); // £180 graphics card, below the £125 rent
    // Five quiet days: no sales, rent lands on the rollover into day 6.
    for (let i = 0; i < RENT_EVERY_DAYS * DAY_LENGTH_SECONDS; i += 1) {
      tickDay(state, 1);
    }
    expect(state.day).toBe(6);
    expect(state.cash).toBe(-5);
    expect(state.bankrupt).toBe(true);
  });

  it('a queued customer who waits out patience leaves and costs reputation', () => {
    const state = createInitialState();
    const customer = spawnCustomer(state, createSeededRandom(7), 'mouse');
    customer.phase = 'queued';
    customer.patience = 1;
    const events = tickCustomers(state, 2, createSeededRandom(8));
    expect(events).toContainEqual({ type: 'left', customerId: customer.id, reason: 'patience' });
    const reputationBefore = state.reputation;
    applyPatienceDeparture(state, customer.id);
    expect(state.reputation).toBeCloseTo(reputationBefore - 0.2, 5);
  });
});
