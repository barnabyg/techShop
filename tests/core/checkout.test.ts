import { describe, expect, it } from 'vitest';
import {
  applyEmptyShelfDrag,
  applyOutOfStockDeparture,
  applyPatienceDeparture,
  basketTotal,
  checkoutCustomer,
  frontCustomer,
} from '../../src/core/checkout.js';
import {
  createSeededRandom,
  spawnCustomer,
  tickCustomers,
  type Customer,
} from '../../src/core/customers.js';
import { productById } from '../../src/core/catalogue.js';
import { DAY_LENGTH_SECONDS, createInitialState } from '../../src/core/state.js';

function queuedCustomer(overrides: Partial<Customer> = {}): Customer {
  return {
    id: 'customer-1',
    phase: 'queued',
    wantedProductId: 'mouse',
    basket: [{ productId: 'mouse', quantity: 2 }],
    position: { x: -7.6, z: 2.9 },
    facing: 0,
    speed: 1,
    patience: 40,
    maxPatience: 40,
    waypoints: [],
    waypointIndex: 0,
    pickAttempted: true,
    queueIndex: 0,
    ...overrides,
  };
}

describe('basketTotal', () => {
  it('uses player-set sell prices', () => {
    const state = createInitialState();
    state.prices.mouse = 20;
    expect(basketTotal(state, queuedCustomer())).toBe(40);
  });

  it('falls back to the catalogue default when no price is set', () => {
    const state = createInitialState();
    delete state.prices.mouse;
    expect(basketTotal(state, queuedCustomer())).toBe(30);
  });
});

describe('checkoutCustomer', () => {
  it('adds the total to cash, records sales, and removes the customer', () => {
    const state = createInitialState();
    state.customers.push(queuedCustomer());
    const result = checkoutCustomer(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.total).toBe(30);
    expect(state.cash).toBe(280);
    expect(state.salesTodayAmount).toBe(30);
    expect(state.salesTodayUnits).toBe(2);
    expect(state.customers).toHaveLength(0);
  });

  it('gives the larger reputation gain when served promptly', () => {
    const state = createInitialState();
    state.customers.push(queuedCustomer({ patience: 40, maxPatience: 40 }));
    const result = checkoutCustomer(state);
    expect(result.ok).toBe(true);
    expect(state.reputation).toBeCloseTo(2.01);
  });

  it('gives the smaller reputation gain when patience is running low', () => {
    const state = createInitialState();
    state.customers.push(queuedCustomer({ patience: 5, maxPatience: 40 }));
    const result = checkoutCustomer(state);
    expect(result.ok).toBe(true);
    expect(state.reputation).toBeCloseTo(2.005);
  });

  it('rejects checkout with an empty queue', () => {
    const state = createInitialState();
    expect(checkoutCustomer(state).ok).toBe(false);
    expect(state.cash).toBe(250);
  });

  it('serves only the front of the queue', () => {
    const state = createInitialState();
    state.customers.push(
      queuedCustomer({ id: 'customer-1', queueIndex: 0 }),
      queuedCustomer({ id: 'customer-2', queueIndex: 1 }),
    );
    expect(frontCustomer(state)?.id).toBe('customer-1');
    expect(checkoutCustomer(state, 'customer-2').ok).toBe(false);
    expect(checkoutCustomer(state, 'customer-1').ok).toBe(true);
    expect(frontCustomer(state)?.id).toBe('customer-2');
  });

  it('never lets reputation exceed the maximum', () => {
    const state = createInitialState();
    state.reputation = 5;
    state.customers.push(queuedCustomer());
    expect(checkoutCustomer(state).ok).toBe(true);
    expect(state.reputation).toBe(5);
  });
});

describe('applyPatienceDeparture', () => {
  it('reduces reputation when a queued customer runs out of patience', () => {
    const state = createInitialState();
    state.customers.push(queuedCustomer({ phase: 'leaving', patience: 0 }));
    expect(applyPatienceDeparture(state, 'customer-1')).toBe(-0.1);
    expect(state.reputation).toBeCloseTo(1.9);
  });

  it('does nothing for an unknown or still-queued customer', () => {
    const state = createInitialState();
    state.customers.push(queuedCustomer({ phase: 'queued' }));
    expect(applyPatienceDeparture(state, 'customer-1')).toBe(0);
    expect(applyPatienceDeparture(state, 'nope')).toBe(0);
    expect(state.reputation).toBe(2);
  });

  it('never lets reputation fall below zero', () => {
    const state = createInitialState();
    state.reputation = 0.1;
    state.customers.push(queuedCustomer({ phase: 'leaving', patience: 0 }));
    applyPatienceDeparture(state, 'customer-1');
    expect(state.reputation).toBe(0);
  });
});

describe('applyOutOfStockDeparture (#27)', () => {
  it('costs reputation when a customer finds their wanted shelf empty and leaves', () => {
    const state = createInitialState();
    state.reputation = 3;
    const customer = spawnCustomer(state, createSeededRandom(1), 'mouse');
    const rng = createSeededRandom(2);
    let left = false;
    for (let step = 0; step < 200 && !left; step++) {
      for (const event of tickCustomers(state, 0.5, rng)) {
        if (event.type === 'left' && event.reason === 'out-of-stock') {
          expect(event.customerId).toBe(customer.id);
          expect(applyOutOfStockDeparture(state, event.customerId)).toBe(-0.05);
          left = true;
        }
      }
    }
    expect(left).toBe(true);
    expect(state.reputation).toBeCloseTo(2.95);
  });

  it('does nothing for an unknown customer or one who is not leaving', () => {
    const state = createInitialState();
    state.reputation = 3;
    state.customers.push(queuedCustomer({ phase: 'queued' }));
    expect(applyOutOfStockDeparture(state, 'customer-1')).toBe(0);
    expect(applyOutOfStockDeparture(state, 'nope')).toBe(0);
    expect(state.reputation).toBe(3);
  });
});

describe('applyEmptyShelfDrag', () => {
  it('decays reputation while any shelf is empty', () => {
    const state = createInitialState();
    expect(applyEmptyShelfDrag(state, 100)).toBeCloseTo(-0.05);
    expect(state.reputation).toBeCloseTo(1.95);
  });

  it('does not decay when every shelf is stocked', () => {
    const state = createInitialState();
    for (const slot of state.shelves) slot.stock = 1;
    expect(applyEmptyShelfDrag(state, 100)).toBe(0);
    expect(state.reputation).toBe(2);
  });

  it('ignores empty shelves of locked tiers: a fresh game with Tier 1 full loses nothing over a day (#25)', () => {
    const state = createInitialState();
    for (const slot of state.shelves) {
      if (productById(slot.productId).tier === 1) slot.stock = 1;
    }
    expect(applyEmptyShelfDrag(state, DAY_LENGTH_SECONDS)).toBe(0);
    expect(state.reputation).toBe(2);
  });

  it('decays once an empty shelf belongs to an unlocked tier', () => {
    const state = createInitialState();
    for (const slot of state.shelves) {
      if (productById(slot.productId).tier === 1) slot.stock = 1;
    }
    state.unlockedTiers = [1, 2];
    expect(applyEmptyShelfDrag(state, 100)).toBeCloseTo(-0.05);
  });

  it('ignores non-positive dt', () => {
    const state = createInitialState();
    expect(applyEmptyShelfDrag(state, 0)).toBe(0);
    expect(applyEmptyShelfDrag(state, -5)).toBe(0);
  });
});
