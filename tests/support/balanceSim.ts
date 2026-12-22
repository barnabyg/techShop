import { expect } from 'vitest';
import { checkoutCustomer } from '../../src/core/checkout.js';
import { CATALOGUE, unlockedTiers, type Product } from '../../src/core/catalogue.js';
import { createSeededRandom, queuedCustomers } from '../../src/core/customers.js';
import { isBankrupt, rentDueInDays } from '../../src/core/day.js';
import { createSpawnClock, stepSimulation } from '../../src/core/simulation.js';
import { placeOrder, pickUpCrate, placeCrateAtShelf } from '../../src/core/inventory.js';
import { RENT_AMOUNT, createInitialState, type GameState } from '../../src/core/state.js';

/**
 * Headless multi-day play for the balance tests (#27): the real core
 * functions, a seeded RNG, a prompt player serving every queued customer,
 * and a pluggable stocking/pricing strategy.
 */

export interface Strategy {
  /** Called at the start of every day, before any customer arrives. */
  readonly onDayStart: (state: GameState) => void;
  /** Called every RESTOCK_VISIT_SECONDS of in-game time. */
  readonly onRestockVisit: (state: GameState) => void;
}

export interface DayRecord {
  readonly day: number;
  readonly cash: number;
  readonly reputation: number;
  /** Highest reputation reached at any step of the day. */
  readonly peakReputation: number;
  readonly tiers: readonly number[];
  readonly bankrupt: boolean;
}

const RESTOCK_VISIT_SECONDS = 60;
/** Two-second steps: customer routing (#26) dominates the cost, and 2 s is
 * still finer than spawn spacing, patience and restock cadence. */
const SIM_STEP_SECONDS = 2;

/**
 * Spend up to `budget` on `products`, one unit at a time round-robin so
 * every shelf gets some stock, capped by shelf space; then carry every
 * crate onto its shelf through the real order and shelving paths.
 */
export function buyAndShelve(state: GameState, products: readonly Product[], budget: number): void {
  const quantities = new Map<string, number>();
  let remaining = budget;
  let bought = true;
  while (bought) {
    bought = false;
    for (const product of products) {
      const shelf = state.shelves.find((slot) => slot.productId === product.id);
      const planned = quantities.get(product.id) ?? 0;
      if (!shelf || shelf.stock + planned >= shelf.capacity) continue;
      if (product.wholesaleCost > remaining) continue;
      remaining -= product.wholesaleCost;
      quantities.set(product.id, planned + 1);
      bought = true;
    }
  }
  if (quantities.size === 0) return;
  const order = placeOrder(
    state,
    [...quantities].map(([productId, quantity]) => ({ productId, quantity })),
  );
  expect(order.ok).toBe(true);
  for (const crate of [...state.storage]) {
    expect(pickUpCrate(state, crate.id).ok).toBe(true);
    const shelf = state.shelves.find((slot) => slot.productId === crate.productId);
    if (shelf) expect(placeCrateAtShelf(state, shelf.id).ok).toBe(true);
  }
}

/**
 * Play `days` whole days headlessly: step the real simulation
 * (stepSimulation, as main.ts does), serve every queued customer at once,
 * and let `strategy` decide stocking and pricing. Stops early on bankruptcy.
 */
export function simulateDays(seed: number, days: number, strategy: Strategy): DayRecord[] {
  const state = createInitialState();
  const rng = createSeededRandom(seed);
  const clock = createSpawnClock();
  const records: DayRecord[] = [];
  let restockTimer = 0;
  let peakReputation = state.reputation;
  strategy.onDayStart(state);
  strategy.onRestockVisit(state);
  while (records.length < days && !state.bankrupt) {
    let rolledOver = false;
    for (const event of stepSimulation(state, clock, SIM_STEP_SECONDS, rng)) {
      if (event.type !== 'dayComplete') continue;
      rolledOver = true;
      records.push({
        day: event.summary.day,
        cash: state.cash,
        reputation: state.reputation,
        peakReputation: Math.max(peakReputation, state.reputation),
        tiers: [...state.unlockedTiers],
        bankrupt: state.bankrupt,
      });
    }
    if (rolledOver) peakReputation = state.reputation;
    while (queuedCustomers(state).length > 0 && checkoutCustomer(state).ok) {
      // Serve the whole queue immediately.
    }
    peakReputation = Math.max(peakReputation, state.reputation);
    restockTimer += SIM_STEP_SECONDS;
    if (rolledOver && !isBankrupt(state)) {
      strategy.onDayStart(state);
      restockTimer = RESTOCK_VISIT_SECONDS;
    }
    if (restockTimer >= RESTOCK_VISIT_SECONDS) {
      restockTimer = 0;
      strategy.onRestockVisit(state);
    }
  }
  return records;
}

export function wentBankrupt(records: readonly DayRecord[]): boolean {
  return records.some((record) => record.bankrupt);
}

/** Hold the rent back once it is due within two days. */
export function rentReserve(state: GameState): number {
  return rentDueInDays(state) <= 2 ? RENT_AMOUNT : 0;
}

/**
 * Keep every Tier-1 shelf topped up at default prices first, then put
 * any spare cash into the other unlocked tiers, holding back the rent
 * once it is due within two days.
 */
export const cautious: Strategy = {
  onDayStart: () => undefined,
  onRestockVisit: (state) => {
    const reserve = rentReserve(state);
    for (const tier of unlockedTiers(state)) {
      const products = CATALOGUE.filter((product) => product.tier === tier);
      buyAndShelve(state, products, state.cash - reserve);
    }
  },
};

/** Set every price to `markup` × default, kept in pence: whole-pound
 * rounding quantised the markup and made bankruptcy rates jump about. */
export function markUpPrices(state: GameState, markup: number): void {
  for (const product of CATALOGUE) {
    state.prices[product.id] = Math.round(product.defaultSellPrice * markup * 100) / 100;
  }
}

/**
 * Rapid expansion: mark everything up by `markup`, and on every restock
 * visit spend cash on the highest unlocked tiers first. `reserve(state)`
 * is cash held back from each spend; `() => 0` is all-in.
 */
export function expansion(markup: number, reserve: (state: GameState) => number): Strategy {
  return {
    onDayStart: (state) => {
      markUpPrices(state, markup);
    },
    onRestockVisit: (state) => {
      for (const tier of [...unlockedTiers(state)].sort((a, b) => b - a)) {
        const products = CATALOGUE.filter((product) => product.tier === tier);
        buyAndShelve(state, products, state.cash - reserve(state));
      }
    },
  };
}
