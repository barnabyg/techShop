import { describe, expect, it } from 'vitest';
import {
  applyEmptyShelfDrag,
  applyOutOfStockDeparture,
  applyPatienceDeparture,
  checkoutCustomer,
} from '../../src/core/checkout.js';
import { CATALOGUE, unlockedTiers, type Product } from '../../src/core/catalogue.js';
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
import { isBankrupt, rentDueInDays, tickDay } from '../../src/core/day.js';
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
    expect(RENT_AMOUNT / RENT_EVERY_DAYS).toBe(60);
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

type GameStateT = ReturnType<typeof createInitialState>;

interface Strategy {
  /** Called at the start of every day, before any customer arrives. */
  readonly onDayStart: (state: GameStateT) => void;
  /** Called every RESTOCK_VISIT_SECONDS of in-game time. */
  readonly onRestockVisit: (state: GameStateT) => void;
}

interface DayRecord {
  readonly day: number;
  readonly cash: number;
  readonly reputation: number;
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
function buyAndShelve(state: GameStateT, products: readonly Product[], budget: number): void {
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
 * Play `days` whole days headlessly with the real core functions and a
 * seeded RNG: spawn on the game's interval, serve every queued customer
 * at once (a prompt player), apply every reputation rule main.ts applies,
 * and let `strategy` decide stocking and pricing.
 */
function simulateDays(seed: number, days: number, strategy: Strategy): DayRecord[] {
  const state = createInitialState();
  const rng = createSeededRandom(seed);
  const records: DayRecord[] = [];
  let spawnTimer = 0;
  let nextSpawnIn = FIRST_SPAWN_SECONDS;
  let restockTimer = 0;
  strategy.onDayStart(state);
  strategy.onRestockVisit(state);
  while (records.length < days && !state.bankrupt) {
    spawnTimer += SIM_STEP_SECONDS;
    if (spawnTimer >= nextSpawnIn) {
      spawnTimer = 0;
      nextSpawnIn =
        SPAWN_INTERVAL_MIN_SECONDS +
        rng() * (SPAWN_INTERVAL_MAX_SECONDS - SPAWN_INTERVAL_MIN_SECONDS);
      if (state.customers.length < MAX_CUSTOMERS) spawnCustomer(state, rng);
    }
    for (const event of tickCustomers(state, SIM_STEP_SECONDS, rng)) {
      if (event.type !== 'left') continue;
      if (event.reason === 'patience') applyPatienceDeparture(state, event.customerId);
      if (event.reason === 'out-of-stock') applyOutOfStockDeparture(state, event.customerId);
    }
    while (queuedCustomers(state).length > 0 && checkoutCustomer(state).ok) {
      // Serve the whole queue immediately.
    }
    applyEmptyShelfDrag(state, SIM_STEP_SECONDS);
    let rolledOver = false;
    for (const event of tickDay(state, SIM_STEP_SECONDS)) {
      if (event.type !== 'dayComplete') continue;
      rolledOver = true;
      records.push({
        day: event.summary.day,
        cash: state.cash,
        reputation: state.reputation,
        tiers: [...state.unlockedTiers],
        bankrupt: state.bankrupt,
      });
    }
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

/**
 * Keep every Tier-1 shelf topped up at default prices first, then put
 * any spare cash into the other unlocked tiers, holding back the rent
 * once it is due within two days.
 */
const cautious: Strategy = {
  onDayStart: () => undefined,
  onRestockVisit: (state) => {
    const reserve = rentDueInDays(state) <= 2 ? RENT_AMOUNT : 0;
    for (const tier of unlockedTiers(state)) {
      const products = CATALOGUE.filter((product) => product.tier === tier);
      buyAndShelve(state, products, state.cash - reserve);
    }
  },
};

const AGGRESSIVE_PRICE_MULTIPLIER = 1.6;

/**
 * Each morning, spend all cash on the highest unlocked tier at 60% above
 * default prices, and never restock anything else.
 */
const aggressive: Strategy = {
  onDayStart: (state) => {
    const tier = Math.max(...unlockedTiers(state));
    const products = CATALOGUE.filter((product) => product.tier === tier);
    for (const product of products) {
      state.prices[product.id] = Math.round(product.defaultSellPrice * AGGRESSIVE_PRICE_MULTIPLIER);
    }
    buyAndShelve(state, products, state.cash);
  },
  onRestockVisit: () => undefined,
};

/** Few seeds keep the suite fast; each ten-day run costs ~0.2 s. */
const BALANCE_SEEDS = [1, 2, 3, 4];
/** Searched in order until one goes bankrupt (the search stops there). */
const AGGRESSIVE_SEEDS = Array.from({ length: 20 }, (_, index) => index + 1);

describe('ten-day strategies (#27)', () => {
  it('cautious play stays solvent, reaches Tier 2 by about day 3-5, and earns reputation slowly', () => {
    for (const seed of BALANCE_SEEDS) {
      const records = simulateDays(seed, 10, cautious);
      expect(records, `seed ${String(seed)}`).toHaveLength(10);
      expect(records.every((record) => !record.bankrupt && record.cash >= 0)).toBe(true);
      const tier2Day = records.find((record) => record.tiers.includes(2))?.day;
      expect(tier2Day, `seed ${String(seed)} Tier-2 day`).toBeGreaterThanOrEqual(3);
      expect(tier2Day, `seed ${String(seed)} Tier-2 day`).toBeLessThanOrEqual(5);
      // Reputation recorded at the end of days 1-4, i.e. before day 5 begins.
      for (const record of records.slice(0, 4)) {
        expect(record.reputation, `seed ${String(seed)} day ${String(record.day)}`).toBeLessThan(
          4.5,
        );
      }
    }
  });

  it('aggressive expansion goes bankrupt within ten days for some seeds', () => {
    const bankruptSeed = AGGRESSIVE_SEEDS.find((seed) =>
      simulateDays(seed, 10, aggressive).some((record) => record.bankrupt),
    );
    expect(bankruptSeed).toBeDefined();
  });

  it('the same high prices with cautious stocking and a rent reserve stay solvent', () => {
    // Control for the test above: the risk comes from spending everything
    // on stock before rent, not from the prices alone.
    const pricedCautious: Strategy = {
      onDayStart: (state) => {
        for (const product of CATALOGUE) {
          state.prices[product.id] = Math.round(
            product.defaultSellPrice * AGGRESSIVE_PRICE_MULTIPLIER,
          );
        }
      },
      onRestockVisit: cautious.onRestockVisit,
    };
    for (const seed of BALANCE_SEEDS) {
      expect(
        simulateDays(seed, 10, pricedCautious).some((record) => record.bankrupt),
        `seed ${String(seed)}`,
      ).toBe(false);
    }
  });
});
