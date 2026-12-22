import { describe, expect, it } from 'vitest';
import { applyPatienceDeparture, checkoutCustomer } from '../../src/core/checkout.js';
import { CATALOGUE } from '../../src/core/catalogue.js';
import {
  createSeededRandom,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
} from '../../src/core/customers.js';
import { tickDay } from '../../src/core/day.js';
import { createSpawnClock, stepSimulation } from '../../src/core/simulation.js';
import { placeOrder, pickUpCrate, placeCrateAtShelf } from '../../src/core/inventory.js';
import { DAY_LENGTH_SECONDS, RENT_EVERY_DAYS, createInitialState } from '../../src/core/state.js';
import { cautious, simulateDays } from '../support/balanceSim.js';

/**
 * Balance tuning (#8): cautious play (buying Tier-1 stock for real and
 * serving promptly) should turn a profit on day one, while rent still
 * costs a visible £60/day average (£300 every five days). The rapid
 * expansion comparison lives in balance-expansion.test.ts so the two
 * multi-day sweeps run on separate workers.
 */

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
  const clock = createSpawnClock();
  let served = 0;
  let servedUnits = 0;
  let summarySalesUnits = -1;
  let cashBeforeRollover = state.cash;
  for (let elapsed = 0; elapsed <= DAY_LENGTH_SECONDS; elapsed += 0.5) {
    cashBeforeRollover = state.cash;
    for (const event of stepSimulation(state, clock, 0.5, rng)) {
      if (event.type === 'dayComplete') summarySalesUnits = event.summary.salesUnits;
    }
    if (summarySalesUnits >= 0) break;
    while (queuedCustomers(state).length > 0) {
      // Serve the front customer immediately, as a prompt player would.
      const result = checkoutCustomer(state);
      if (!result.ok) break;
      served += 1;
      servedUnits += result.value.units;
    }
  }
  return { served, servedUnits, cashBeforeRollover, summarySalesUnits };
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
    // placeOrder only checks cash; tier gating is the ordering screen's job.
    expect(placeOrder(state, [{ productId: 'gpu', quantity: 1 }]).ok).toBe(true);
    expect(state.cash).toBe(120); // £180 graphics card, below the £300 rent
    // Five quiet days: no sales, rent lands on the rollover into day 6.
    for (let i = 0; i < RENT_EVERY_DAYS * DAY_LENGTH_SECONDS; i += 1) {
      tickDay(state, 1);
    }
    expect(state.day).toBe(6);
    expect(state.cash).toBe(-180);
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
    expect(state.reputation).toBeCloseTo(reputationBefore - 0.1, 5);
  });
});

/** Few seeds keep the suite fast; each ten-day run costs ~0.05 s. */
const BALANCE_SEEDS = [1, 2, 3, 4, 5, 6];

describe('ten-day strategies (#27)', () => {
  it('cautious play stays solvent, reaches Tier 2 within days and earns reputation slowly', () => {
    for (const seed of BALANCE_SEEDS) {
      const records = simulateDays(seed, 10, cautious);
      expect(records, `seed ${String(seed)}`).toHaveLength(10);
      expect(records.every((record) => !record.bankrupt && record.cash >= 0)).toBe(true);
      // The neutral start (3) already meets Tier 2's 2.5: cash gates it.
      const tier2Day = records.find((record) => record.tiers.includes(2))?.day;
      expect(tier2Day, `seed ${String(seed)} Tier-2 day`).toBeGreaterThanOrEqual(2);
      expect(tier2Day, `seed ${String(seed)} Tier-2 day`).toBeLessThanOrEqual(4);
      // Tier 3 (3.5) takes days of good service, Tier 4 (4.5) about a week.
      const tier3Day = records.find((record) => record.tiers.includes(3))?.day;
      expect(tier3Day, `seed ${String(seed)} Tier-3 day`).toBeGreaterThanOrEqual(3);
      // Peak reputation at any moment of days 1-4, i.e. before day 5 begins.
      for (const record of records.slice(0, 4)) {
        expect(
          record.peakReputation,
          `seed ${String(seed)} day ${String(record.day)}`,
        ).toBeLessThan(4.5);
      }
    }
  });
});
