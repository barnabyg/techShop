import { describe, expect, it } from 'vitest';
import { productById } from '../../src/core/catalogue.js';
import {
  carriedCrate,
  pickUpCrate,
  placeCrateAtShelf,
  placeOrder,
  putDownCrate,
  setSellPrice,
  stockLevel,
} from '../../src/core/inventory.js';
import { createInitialState } from '../../src/core/state.js';

function shelfOf(state: ReturnType<typeof createInitialState>, productId: string) {
  const slot = state.shelves.find((entry) => entry.productId === productId);
  if (!slot) throw new Error(`missing shelf ${productId}`);
  return slot;
}

describe('setSellPrice', () => {
  it('persists a new sell price', () => {
    const state = createInitialState();
    const result = setSellPrice(state, 'mouse', 20);
    expect(result.ok).toBe(true);
    expect(state.prices.mouse).toBe(20);
  });

  it('rejects non-positive and unknown prices without changing state', () => {
    const state = createInitialState();
    expect(setSellPrice(state, 'mouse', 0).ok).toBe(false);
    expect(setSellPrice(state, 'mouse', Number.NaN).ok).toBe(false);
    expect(setSellPrice(state, 'nope', 10).ok).toBe(false);
    expect(state.prices.mouse).toBe(productById('mouse').defaultSellPrice);
  });
});

describe('placeOrder', () => {
  it('deducts cash immediately and creates one crate per product', () => {
    const state = createInitialState();
    const result = placeOrder(state, [
      { productId: 'mouse', quantity: 4 },
      { productId: 'cable', quantity: 10 },
    ]);
    expect(result.ok).toBe(true);
    expect(state.cash).toBe(250 - 4 * 8 - 10 * 3);
    expect(state.storage).toHaveLength(2);
    expect(state.storage[0]?.productId).toBe('mouse');
    expect(state.storage[0]?.quantity).toBe(4);
    expect(state.storage[1]?.productId).toBe('cable');
    expect(state.storage[1]?.quantity).toBe(10);
  });

  it('merges duplicate lines into a single crate', () => {
    const state = createInitialState();
    const result = placeOrder(state, [
      { productId: 'mouse', quantity: 2 },
      { productId: 'mouse', quantity: 3 },
    ]);
    expect(result.ok).toBe(true);
    expect(state.storage).toHaveLength(1);
    expect(state.storage[0]?.quantity).toBe(5);
    expect(state.cash).toBe(250 - 5 * 8);
  });

  it('rejects overspend with no cash or storage side effects', () => {
    const state = createInitialState();
    const result = placeOrder(state, [{ productId: 'headset', quantity: 11 }]); // 11 * 25 = 275
    expect(result.ok).toBe(false);
    expect(state.cash).toBe(250);
    expect(state.storage).toEqual([]);
  });

  it('rejects empty and invalid orders without side effects', () => {
    const state = createInitialState();
    expect(placeOrder(state, []).ok).toBe(false);
    expect(placeOrder(state, [{ productId: 'mouse', quantity: 0 }]).ok).toBe(false);
    expect(placeOrder(state, [{ productId: 'mouse', quantity: 1.5 }]).ok).toBe(false);
    expect(placeOrder(state, [{ productId: 'unknown', quantity: 1 }]).ok).toBe(false);
    expect(state.cash).toBe(250);
    expect(state.storage).toEqual([]);
  });

  it('allows an order costing exactly the available cash', () => {
    const state = createInitialState();
    state.cash = 16;
    expect(placeOrder(state, [{ productId: 'mouse', quantity: 2 }]).ok).toBe(true);
    expect(state.cash).toBe(0);
  });
});

describe('pickUpCrate and placeCrateAtShelf', () => {
  it('picks up one crate and refuses a second while carrying', () => {
    const state = createInitialState();
    placeOrder(state, [
      { productId: 'mouse', quantity: 3 },
      { productId: 'cable', quantity: 2 },
    ]);
    const first = state.storage[0];
    const second = state.storage[1];
    if (!first || !second) throw new Error('expected crates');
    expect(pickUpCrate(state, first.id).ok).toBe(true);
    expect(state.carriedCrateId).toBe(first.id);
    expect(pickUpCrate(state, second.id).ok).toBe(false);
    expect(state.carriedCrateId).toBe(first.id);
  });

  it('rejects picking up an unknown crate', () => {
    const state = createInitialState();
    expect(pickUpCrate(state, 'crate-99').ok).toBe(false);
    expect(state.carriedCrateId).toBeNull();
  });

  it('fills a matching shelf up to capacity and leaves the remainder in the crate', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 10 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    const result = placeCrateAtShelf(state, shelfOf(state, 'mouse').id);
    expect(result).toMatchObject({ ok: true, value: { moved: 8, remainingInCrate: 2 } });
    expect(shelfOf(state, 'mouse').stock).toBe(8);
    expect(carriedCrate(state)?.quantity).toBe(2);
    expect(state.carriedCrateId).toBe(crate.id);
  });

  it('removes the crate and clears carrying when emptied', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 3 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    expect(placeCrateAtShelf(state, shelfOf(state, 'mouse').id).ok).toBe(true);
    expect(state.storage).toEqual([]);
    expect(state.carriedCrateId).toBeNull();
    expect(shelfOf(state, 'mouse').stock).toBe(3);
  });

  it('topping up respects remaining capacity', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'cable', quantity: 6 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    placeCrateAtShelf(state, shelfOf(state, 'cable').id); // stock 6, crate empty
    placeOrder(state, [{ productId: 'cable', quantity: 5 }]);
    const second = state.storage[0];
    if (!second) throw new Error('expected second crate');
    pickUpCrate(state, second.id);
    const result = placeCrateAtShelf(state, shelfOf(state, 'cable').id);
    expect(result).toMatchObject({ ok: true, value: { moved: 2, remainingInCrate: 3 } });
    expect(shelfOf(state, 'cable').stock).toBe(8);
  });

  it('refuses a non-matching shelf without changing stock or the crate', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 4 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    expect(placeCrateAtShelf(state, shelfOf(state, 'keyboard').id).ok).toBe(false);
    expect(shelfOf(state, 'keyboard').stock).toBe(0);
    expect(carriedCrate(state)?.quantity).toBe(4);
  });

  it('refuses to place when not carrying and when the shelf is full', () => {
    const state = createInitialState();
    expect(placeCrateAtShelf(state, shelfOf(state, 'mouse').id).ok).toBe(false);
    placeOrder(state, [{ productId: 'mouse', quantity: 8 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    placeCrateAtShelf(state, shelfOf(state, 'mouse').id);
    placeOrder(state, [{ productId: 'mouse', quantity: 2 }]);
    const second = state.storage[0];
    if (!second) throw new Error('expected second crate');
    pickUpCrate(state, second.id);
    expect(placeCrateAtShelf(state, shelfOf(state, 'mouse').id).ok).toBe(false);
    expect(carriedCrate(state)?.quantity).toBe(2);
  });
});

describe('putDownCrate', () => {
  it('returns a carried crate to storage untouched and clears carrying', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 4 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    const result = putDownCrate(state);
    expect(result).toMatchObject({
      ok: true,
      value: { crateId: crate.id, productId: 'mouse', quantity: 4 },
    });
    expect(state.carriedCrateId).toBeNull();
    expect(state.storage).toEqual([{ id: crate.id, productId: 'mouse', quantity: 4 }]);
    expect(shelfOf(state, 'mouse').stock).toBe(0);
  });

  it('keeps a partial restock remainder and can be picked up again', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 10 }]);
    const crate = state.storage[0];
    if (!crate) throw new Error('expected crate');
    pickUpCrate(state, crate.id);
    placeCrateAtShelf(state, shelfOf(state, 'mouse').id); // moves 8, leaves 2
    expect(putDownCrate(state).ok).toBe(true);
    expect(carriedCrate(state)).toBeNull();
    expect(state.storage).toHaveLength(1);
    expect(state.storage[0]?.quantity).toBe(2);
    expect(pickUpCrate(state, crate.id).ok).toBe(true);
    expect(carriedCrate(state)?.quantity).toBe(2);
  });

  it('refuses when not carrying, without changing storage', () => {
    const state = createInitialState();
    placeOrder(state, [{ productId: 'mouse', quantity: 4 }]);
    expect(putDownCrate(state).ok).toBe(false);
    expect(state.carriedCrateId).toBeNull();
    expect(state.storage).toHaveLength(1);
  });
});

describe('stockLevel', () => {
  it('classifies empty, low, partial and full', () => {
    expect(stockLevel(0, 8)).toBe('empty');
    expect(stockLevel(2, 8)).toBe('low');
    expect(stockLevel(5, 8)).toBe('partial');
    expect(stockLevel(8, 8)).toBe('full');
  });
});
