import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../../src/core/catalogue.js';
import { SHELF_CAPACITY, createInitialState } from '../../src/core/state.js';

describe('createInitialState', () => {
  it('starts with £250, Day 1 and neutral reputation', () => {
    const state = createInitialState();
    expect(state.cash).toBe(250);
    expect(state.day).toBe(1);
    expect(state.reputation).toBe(3);
  });

  it('starts with empty shelves and no storage crates', () => {
    const state = createInitialState();
    expect(state.storage).toEqual([]);
    expect(state.carriedCrateId).toBeNull();
    expect(state.shelves).toHaveLength(CATALOGUE.length);
    for (const slot of state.shelves) {
      expect(slot.stock).toBe(0);
      expect(slot.capacity).toBe(SHELF_CAPACITY);
    }
  });

  it('seeds sell prices from catalogue defaults', () => {
    const state = createInitialState();
    for (const product of CATALOGUE) {
      expect(state.prices[product.id]).toBe(product.defaultSellPrice);
    }
  });

  it('returns independent state on each call', () => {
    const first = createInitialState();
    first.cash = 0;
    const firstSlot = first.shelves[0];
    if (!firstSlot) throw new Error('expected a shelf slot');
    firstSlot.stock = 99;
    const second = createInitialState();
    const secondSlot = second.shelves[0];
    expect(second.cash).toBe(250);
    expect(secondSlot?.stock).toBe(0);
  });
});
