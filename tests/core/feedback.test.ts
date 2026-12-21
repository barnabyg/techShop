import { describe, expect, it } from 'vitest';
import {
  PRICE_DEMAND_EXPLANATION,
  departureMessage,
  itemCount,
  outOfStockMissMessage,
  priceDemandHint,
  queueRowText,
} from '../../src/core/feedback.js';
import { createInitialState } from '../../src/core/state.js';
import type { Customer } from '../../src/core/customers.js';

function queuedCustomer(basket: Customer['basket'], patience = 30): Customer {
  return {
    id: 'customer-7',
    phase: 'queued',
    wantedProductId: 'mouse',
    basket,
    position: { x: 0, z: 0 },
    facing: 0,
    speed: 1,
    patience,
    maxPatience: 40,
    waypoints: [],
    waypointIndex: 0,
    pickAttempted: true,
    queueIndex: 0,
  };
}

describe('departureMessage', () => {
  it('names the product for an out-of-stock walk-out', () => {
    expect(
      departureMessage({ type: 'left', customerId: 'c', reason: 'out-of-stock', productId: 'gpu' }),
    ).toBe('A customer left — Graphics Card out of stock');
  });

  it('distinguishes low stock from price', () => {
    expect(
      departureMessage({ type: 'left', customerId: 'c', reason: 'low-stock', productId: 'mouse' }),
    ).toBe('A customer left — too few Wireless Mouse on the shelf');
    expect(
      departureMessage({ type: 'left', customerId: 'c', reason: 'price', productId: 'mouse' }),
    ).toBe('A customer left — Wireless Mouse too expensive');
  });

  it('blames reputation when neither price nor stock was the cause', () => {
    expect(
      departureMessage({ type: 'left', customerId: 'c', reason: 'reputation', productId: 'mouse' }),
    ).toBe("A customer left — not sold on the shop's reputation");
  });

  it('reports patience walk-outs from the queue', () => {
    expect(departureMessage({ type: 'left', customerId: 'c', reason: 'patience' })).toBe(
      'A customer left the queue — waited too long',
    );
  });
});

describe('queueRowText', () => {
  it('shows basket size, total and patience without internal ids', () => {
    const state = createInitialState();
    const customer = queuedCustomer([
      { productId: 'mouse', quantity: 2 },
      { productId: 'cable', quantity: 1 },
    ]);
    const text = queueRowText(state, customer, 0);
    expect(text).not.toContain('customer-7');
    expect(text).toBe('1. 3 items, £37.00 — 30s');
  });

  it('uses the singular for one item', () => {
    const state = createInitialState();
    expect(queueRowText(state, queuedCustomer([{ productId: 'mouse', quantity: 1 }], 9.2), 1)).toBe(
      '2. 1 item, £15.00 — 10s',
    );
  });
});

describe('priceDemandHint', () => {
  it('reports full demand at or below the default price with top reputation', () => {
    const state = createInitialState();
    state.reputation = 5;
    expect(priceDemandHint(state, 'mouse')).toBe('Demand 100% — at default price');
    state.prices.mouse = 10;
    expect(priceDemandHint(state, 'mouse')).toBe('Demand 100% — below default adds no demand');
  });

  it('reports reduced demand above the default price', () => {
    const state = createInitialState();
    state.reputation = 5;
    state.prices.mouse = 22.5; // 1.5x default
    expect(priceDemandHint(state, 'mouse')).toBe('Demand 40% — above default');
  });

  it('includes the reputation factor when reputation lowers demand', () => {
    // A neutral starting shop (3/5) converts 80% of willing buyers.
    const state = createInitialState();
    expect(priceDemandHint(state, 'mouse')).toBe(
      'Demand 80% — at default price; reputation cuts 20%',
    );
    state.prices.mouse = 22.5; // 40% from price x 80% from reputation
    expect(priceDemandHint(state, 'mouse')).toBe('Demand 32% — above default; reputation cuts 20%');
  });

  it('explains the pricing rule', () => {
    expect(PRICE_DEMAND_EXPLANATION).toMatch(/below the default/i);
    expect(PRICE_DEMAND_EXPLANATION).toMatch(/above/i);
    // Worked example: +10% price = ratio 1.1 → factor 1 - 0.1 * 1.2 = 0.88.
    expect(PRICE_DEMAND_EXPLANATION).toContain('cuts the chance a customer buys by 12%');
    expect(PRICE_DEMAND_EXPLANATION).toContain('5% floor');
    expect(PRICE_DEMAND_EXPLANATION).toContain(
      'at reputation 0 customers buy 50% as often as at 5',
    );
  });
});

describe('itemCount', () => {
  it('pluralises item counts', () => {
    expect(itemCount(1)).toBe('1 item');
    expect(itemCount(0)).toBe('0 items');
    expect(itemCount(3)).toBe('3 items');
  });
});

describe('outOfStockMissMessage', () => {
  it('names the product a queueing customer could not find', () => {
    expect(outOfStockMissMessage('headset')).toBe(
      "A customer couldn't find Stereo Headset — out of stock",
    );
  });
});
