import { describe, expect, it } from 'vitest';
import {
  CATALOGUE,
  isTierUnlocked,
  latchTierUnlocks,
  meetsTierThreshold,
  productById,
  unlockedTiers,
} from '../../src/core/catalogue.js';
import { checkoutCustomer } from '../../src/core/checkout.js';
import { placeOrder } from '../../src/core/inventory.js';
import { createSeededRandom, spawnCustomer } from '../../src/core/customers.js';
import {
  checkBankruptcy,
  isBankrupt,
  nextRentDay,
  rentDueInDays,
  tickDay,
  type DayEvent,
} from '../../src/core/day.js';
import {
  DAY_LENGTH_SECONDS,
  RENT_AMOUNT,
  createInitialState,
  type GameState,
} from '../../src/core/state.js';

/** Advance whole days by ticking exactly one day length per rollover. */
function fastForwardDays(state: GameState, days: number): DayEvent[] {
  const events: DayEvent[] = [];
  for (let i = 0; i < days; i++) events.push(...tickDay(state, DAY_LENGTH_SECONDS));
  return events;
}

function dayComplete(events: DayEvent[]): DayEvent[] {
  return events.filter((event) => event.type === 'dayComplete');
}

describe('tickDay rollover', () => {
  it('starts at day 1 with zero elapsed time and the starting reputation', () => {
    const state = createInitialState();
    expect(state.dayTimeSeconds).toBe(0);
    expect(state.dayStartReputation).toBe(2);
    expect(state.bankrupt).toBe(false);
  });

  it('does not roll over before 600 seconds', () => {
    const state = createInitialState();
    expect(tickDay(state, 599)).toEqual([]);
    expect(state.day).toBe(1);
    expect(state.dayTimeSeconds).toBe(599);
  });

  it('rolls over at 600s, resetting sales and capturing day-start reputation', () => {
    const state = createInitialState();
    state.salesTodayAmount = 120;
    state.salesTodayUnits = 7;
    state.reputation = 3.4;
    const first = state.shelves[0];
    const second = state.shelves[1];
    if (!first || !second) throw new Error('expected shelves');
    first.stock = 4;
    second.stock = 0;

    const events = tickDay(state, DAY_LENGTH_SECONDS);
    const completed = dayComplete(events);
    expect(completed).toHaveLength(1);
    if (completed[0]?.type !== 'dayComplete') throw new Error('expected dayComplete');
    const summary = completed[0].summary;
    expect(summary.day).toBe(1);
    expect(summary.salesAmount).toBe(120);
    expect(summary.salesUnits).toBe(7);
    expect(summary.stock).toEqual({
      stocked: 1,
      empty: state.shelves.length - 1,
      total: state.shelves.length,
    });
    expect(summary.reputationStart).toBe(2);
    expect(summary.reputationEnd).toBe(3.4);
    expect(summary.reputationChange).toBeCloseTo(1.4, 5);
    expect(summary.rentCharged).toBe(0);
    expect(summary.bankrupt).toBe(false);

    expect(state.day).toBe(2);
    expect(state.dayTimeSeconds).toBe(0);
    expect(state.salesTodayAmount).toBe(0);
    expect(state.salesTodayUnits).toBe(0);
    expect(state.dayStartReputation).toBe(3.4);
  });

  it('carries the remainder into the new day', () => {
    const state = createInitialState();
    const events = tickDay(state, DAY_LENGTH_SECONDS + 10);
    expect(dayComplete(events)).toHaveLength(1);
    expect(state.day).toBe(2);
    expect(state.dayTimeSeconds).toBe(10);
  });

  it('ignores non-positive dt', () => {
    const state = createInitialState();
    expect(tickDay(state, 0)).toEqual([]);
    expect(tickDay(state, -5)).toEqual([]);
    expect(state.dayTimeSeconds).toBe(0);
  });
});

describe('rent timing', () => {
  it('reports the next rent day and days remaining', () => {
    const state = createInitialState();
    expect(nextRentDay(state)).toBe(6);
    expect(rentDueInDays(state)).toBe(5);
    state.day = 5;
    expect(nextRentDay(state)).toBe(6);
    expect(rentDueInDays(state)).toBe(1);
    state.day = 6;
    expect(nextRentDay(state)).toBe(11);
    expect(rentDueInDays(state)).toBe(5);
    state.day = 10;
    expect(rentDueInDays(state)).toBe(1);
  });

  it('charges rent only on rollovers into days 6 and 11, not days 2-5', () => {
    const state = createInitialState();
    const events = fastForwardDays(state, 4); // now on day 5
    expect(state.day).toBe(5);
    expect(state.cash).toBe(250);
    expect(events.some((event) => event.type === 'rentCharged')).toBe(false);

    const intoDay6 = tickDay(state, DAY_LENGTH_SECONDS);
    expect(state.day).toBe(6);
    expect(state.cash).toBe(250 - RENT_AMOUNT);
    expect(intoDay6).toContainEqual({ type: 'rentCharged', amount: RENT_AMOUNT, day: 6 });
    const summary = dayComplete(intoDay6)[0];
    if (summary?.type === 'dayComplete') expect(summary.summary.rentCharged).toBe(RENT_AMOUNT);

    const eventsTo11 = fastForwardDays(state, 5); // days 6 -> 11
    expect(state.day).toBe(11);
    expect(state.cash).toBe(250 - RENT_AMOUNT * 2);
    expect(eventsTo11.filter((event) => event.type === 'rentCharged')).toEqual([
      { type: 'rentCharged', amount: RENT_AMOUNT, day: 11 },
    ]);
  });

  it('rent pushing cash below zero sets bankrupt', () => {
    const state = createInitialState();
    fastForwardDays(state, 4); // day 5
    state.cash = 50;
    const events = tickDay(state, DAY_LENGTH_SECONDS);
    expect(state.cash).toBe(50 - RENT_AMOUNT);
    expect(state.bankrupt).toBe(true);
    expect(isBankrupt(state)).toBe(true);
    const summary = dayComplete(events)[0];
    if (summary?.type === 'dayComplete') expect(summary.summary.bankrupt).toBe(true);
  });

  it('checkBankruptcy flags negative cash', () => {
    const state = createInitialState();
    state.cash = -1;
    expect(checkBankruptcy(state)).toBe(true);
    expect(state.bankrupt).toBe(true);
  });
});

describe('tier unlocks', () => {
  it('always unlocks tier 1', () => {
    expect(isTierUnlocked({ unlockedTiers: [] }, 1)).toBe(true);
    expect(meetsTierThreshold({ cash: 0, reputation: 0 }, 1)).toBe(true);
  });

  it('requires both cash and reputation for tier 2', () => {
    expect(meetsTierThreshold({ cash: 499, reputation: 3 }, 2)).toBe(false);
    expect(meetsTierThreshold({ cash: 500, reputation: 2.4 }, 2)).toBe(false);
    expect(meetsTierThreshold({ cash: 500, reputation: 2.5 }, 2)).toBe(true);
  });

  it('requires both cash and reputation for tiers 3 and 4', () => {
    expect(meetsTierThreshold({ cash: 1500, reputation: 3.4 }, 3)).toBe(false);
    expect(meetsTierThreshold({ cash: 1499, reputation: 3.5 }, 3)).toBe(false);
    expect(meetsTierThreshold({ cash: 1500, reputation: 3.5 }, 3)).toBe(true);
    expect(meetsTierThreshold({ cash: 4000, reputation: 4.4 }, 4)).toBe(false);
    expect(meetsTierThreshold({ cash: 3999, reputation: 4.5 }, 4)).toBe(false);
    expect(meetsTierThreshold({ cash: 4000, reputation: 4.5 }, 4)).toBe(true);
  });

  it('latches every tier whose threshold is met, in order', () => {
    const state = createInitialState();
    expect(unlockedTiers(state)).toEqual([1]);
    state.cash = 500;
    state.reputation = 2.4;
    expect(latchTierUnlocks(state)).toEqual([]);
    state.reputation = 2.5;
    expect(latchTierUnlocks(state)).toEqual([2]);
    state.cash = 1500;
    state.reputation = 3.5;
    expect(latchTierUnlocks(state)).toEqual([3]);
    expect(unlockedTiers(state)).toEqual([1, 2, 3]);
  });

  it('only counts latched tiers as unlocked', () => {
    const state = createInitialState();
    state.cash = 5000;
    state.reputation = 5;
    expect(unlockedTiers(state)).toEqual([1]);
  });
});

describe('catalogue tiers', () => {
  it('has at least two products per tier', () => {
    for (const tier of [1, 2, 3, 4] as const) {
      expect(CATALOGUE.filter((product) => product.tier === tier).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('keeps margins strictly increasing by tier', () => {
    const margin = (product: (typeof CATALOGUE)[number]): number =>
      product.defaultSellPrice - product.wholesaleCost;
    const tiers = [1, 2, 3, 4] as const;
    for (let i = 1; i < tiers.length; i++) {
      const lower = tiers[i - 1];
      const upper = tiers[i];
      if (lower === undefined || upper === undefined) continue;
      const lowerMax = Math.max(...CATALOGUE.filter((p) => p.tier === lower).map(margin));
      const upperMin = Math.min(...CATALOGUE.filter((p) => p.tier === upper).map(margin));
      expect(upperMin).toBeGreaterThan(lowerMax);
    }
  });

  it('keeps wholesale costs above the previous tier cheapest product', () => {
    const tiers = [1, 2, 3, 4] as const;
    for (let i = 1; i < tiers.length; i++) {
      const lower = tiers[i - 1];
      const upper = tiers[i];
      if (lower === undefined || upper === undefined) continue;
      const lowerMin = Math.min(
        ...CATALOGUE.filter((p) => p.tier === lower).map((p) => p.wholesaleCost),
      );
      const upperMin = Math.min(
        ...CATALOGUE.filter((p) => p.tier === upper).map((p) => p.wholesaleCost),
      );
      expect(upperMin).toBeGreaterThan(lowerMin);
    }
  });
});

describe('spawnCustomer tier gating', () => {
  it('never picks a locked-tier product when only tier 1 is unlocked', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const state = createInitialState();
      expect(unlockedTiers(state)).toEqual([1]);
      const customer = spawnCustomer(state, createSeededRandom(seed));
      const wanted = CATALOGUE.find((product) => product.id === customer.wantedProductId);
      expect(wanted?.tier).toBe(1);
    }
  });
});

/** Serve one queued customer through the real checkout (the latch point). */
function serveOne(state: ReturnType<typeof createInitialState>): void {
  state.customers.push({
    id: `customer-${String(state.customers.length + 1)}`,
    phase: 'queued',
    wantedProductId: 'headset',
    basket: [{ productId: 'headset', quantity: 1 }],
    position: { x: 0, z: 0 },
    facing: 0,
    speed: 1,
    patience: 40,
    maxPatience: 40,
    waypoints: [],
    waypointIndex: 0,
    pickAttempted: true,
    queueIndex: 0,
  });
  expect(checkoutCustomer(state).ok).toBe(true);
}

describe('tier unlocks are latched (#25)', () => {
  it('keeps Tier 2 orderable and in demand after buying a GPU drops cash below £500', () => {
    const state = createInitialState();
    state.reputation = 3;
    state.cash = 480;
    serveOne(state); // +£48 headset: cash £528 crosses £500
    expect(isTierUnlocked(state, 2)).toBe(true);

    expect(placeOrder(state, [{ productId: 'gpu', quantity: 1 }]).ok).toBe(true);
    expect(state.cash).toBe(348);

    expect(isTierUnlocked(state, 2)).toBe(true);
    expect(unlockedTiers(state)).toEqual([1, 2]);
    const tier2Wanted = Array.from({ length: 50 }, (_, index) => index + 1).some((seed) => {
      const customer = spawnCustomer(state, createSeededRandom(seed));
      return productById(customer.wantedProductId).tier === 2;
    });
    expect(tier2Wanted).toBe(true);
  });

  it('latches an unlock reached at checkout', () => {
    const state = createInitialState();
    state.reputation = 3;
    state.cash = 480;
    serveOne(state);
    state.cash = 0;
    expect(isTierUnlocked(state, 2)).toBe(true);
  });

  it('keeps a tier unlocked when reputation later falls below the threshold', () => {
    const state = createInitialState();
    state.cash = 1600;
    state.reputation = 3.6;
    serveOne(state);
    state.reputation = 1;
    state.cash = 10;
    expect(unlockedTiers(state)).toEqual([1, 2, 3]);
  });

  it('does not unlock a tier that was never reached', () => {
    const state = createInitialState();
    tickDay(state, DAY_LENGTH_SECONDS);
    expect(unlockedTiers(state)).toEqual([1]);
  });
});
