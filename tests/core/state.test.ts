import { describe, expect, it } from 'vitest';
import { CATALOGUE } from '../../src/core/catalogue.js';
import {
  SHELF_CAPACITY,
  SHELF_POSITIONS,
  createInitialState,
  shelfFrontPosition,
  shelfPosition,
} from '../../src/core/state.js';

describe('createInitialState', () => {
  it('starts with £250, Day 1 and a reputation below the Tier 2 threshold (#27)', () => {
    const state = createInitialState();
    expect(state.cash).toBe(250);
    expect(state.day).toBe(1);
    expect(state.reputation).toBe(2);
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

  it('gives every product its own, separated shelf position', () => {
    // Regression: bays used to be indexed modulo 4, so 11 products shared
    // 4 positions and only the first product per bay could be restocked.
    expect(SHELF_POSITIONS.length).toBeGreaterThanOrEqual(CATALOGUE.length);
    const seen = new Set<string>();
    for (let index = 0; index < CATALOGUE.length; index++) {
      const position = shelfPosition(index);
      const key = `${String(position.x)},${String(position.z)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
      expect(position.x).toBeGreaterThanOrEqual(-9.7);
      expect(position.x).toBeLessThanOrEqual(9.7);
      expect(position.z).toBeGreaterThanOrEqual(-6.8);
      expect(position.z).toBeLessThanOrEqual(-0.5);
      for (let other = 0; other < index; other++) {
        const prev = shelfPosition(other);
        expect(Math.hypot(position.x - prev.x, position.z - prev.z)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('puts every shelf front on a distinct standing spot', () => {
    const fronts = CATALOGUE.map((_, index) => shelfFrontPosition(index));
    expect(
      new Set(fronts.map((front) => `${String(front.x)},${String(front.z)}`).values()).size,
    ).toBe(CATALOGUE.length);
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
