import { describe, expect, it } from 'vitest';
import { applyEmptyShelfDrag, checkoutCustomer } from '../../src/core/checkout.js';
import { CATALOGUE } from '../../src/core/catalogue.js';
import {
  FIRST_SPAWN_SECONDS,
  SPAWN_INTERVAL_MAX_SECONDS,
  SPAWN_INTERVAL_MIN_SECONDS,
  createSeededRandom,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
} from '../../src/core/customers.js';
import { tickDay } from '../../src/core/day.js';
import {
  DAY_LENGTH_SECONDS,
  RENT_AMOUNT,
  RENT_EVERY_DAYS,
  createInitialState,
} from '../../src/core/state.js';

/**
 * Balance tuning (#8): cautious play (stock every Tier-1 shelf modestly and
 * serve promptly) should turn a profit on day one, while rent still costs a
 * visible £25/day. Spawns are sparser and patience tighter than the original
 * tuning so queues build up and rapid expansion risks cash and reputation.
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

  it('prices rent at a visible daily cost', () => {
    expect(RENT_AMOUNT / RENT_EVERY_DAYS).toBe(25);
  });
});

function simulateStockedDay(
  seed: number,
  stockPerShelf: number,
): {
  served: number;
  cashBeforeRollover: number;
  summarySalesUnits: number;
} {
  const state = createInitialState();
  for (const slot of state.shelves) {
    if (CATALOGUE.find((product) => product.id === slot.productId)?.tier === 1) {
      slot.stock = stockPerShelf;
    }
  }
  const rng = createSeededRandom(seed);
  let spawnTimer = 0;
  let nextSpawnIn = FIRST_SPAWN_SECONDS;
  let served = 0;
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
      if (state.customers.length < 4) spawnCustomer(state, rng);
    }
    tickCustomers(state, 0.5, rng);
    while (queuedCustomers(state).length > 0) {
      // Serve the front customer immediately, as a prompt player would.
      if (queuedCustomers(state).length === 0) break;
      const result = checkoutCustomer(state);
      if (!result.ok) break;
      served += 1;
    }
    applyEmptyShelfDrag(state, 0.5);
  }
  return { served, cashBeforeRollover: state.cash, summarySalesUnits };
}

describe('simulated stocked day', () => {
  it('turns a profit when every Tier-1 shelf is stocked and served promptly', () => {
    for (const seed of [1, 2, 42]) {
      const result = simulateStockedDay(seed, 4);
      expect(result.served).toBeGreaterThanOrEqual(3);
      expect(result.summarySalesUnits).toBe(result.served);
      expect(result.cashBeforeRollover).toBeGreaterThan(250);
    }
  });
});
