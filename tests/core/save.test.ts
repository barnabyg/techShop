import { describe, expect, it } from 'vitest';
import { CATALOGUE, isTierUnlocked, productById } from '../../src/core/catalogue.js';
import {
  deserializeSave,
  loadGame,
  saveGame,
  SAVE_KEY,
  serializeSave,
  type SaveStorage,
} from '../../src/core/save.js';
import { createInitialState, type GameState } from '../../src/core/state.js';

class FakeStorage implements SaveStorage {
  private readonly data = new Map<string, string>();

  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

function mutatedState(): GameState {
  const state = createInitialState();
  state.cash = -10;
  state.day = 3;
  state.reputation = 4.2;
  state.prices.mouse = 20;
  state.prices.headset = 55;
  state.dayTimeSeconds = 123;
  state.dayStartReputation = 3.9;
  state.salesTodayAmount = 45;
  state.salesTodayUnits = 3;
  state.bankrupt = true;
  const mouse = state.shelves[0];
  const cable = state.shelves[2];
  if (!mouse || !cable) throw new Error('expected shelves');
  mouse.stock = 5;
  cable.stock = 2;
  state.storage.push({ id: 'crate-1', productId: 'mouse', quantity: 4 });
  return state;
}

describe('serializeSave / deserializeSave round-trip', () => {
  it('preserves cash, day, reputation, prices, stock, storage and day fields', () => {
    const state = mutatedState();
    const restored = deserializeSave(serializeSave(state));
    expect(restored).not.toBeNull();
    if (!restored) return;
    expect(restored.cash).toBe(-10);
    expect(restored.day).toBe(3);
    expect(restored.reputation).toBe(4.2);
    expect(restored.prices.mouse).toBe(20);
    expect(restored.prices.headset).toBe(55);
    expect(restored.dayTimeSeconds).toBe(123);
    expect(restored.dayStartReputation).toBe(3.9);
    expect(restored.salesTodayAmount).toBe(45);
    expect(restored.salesTodayUnits).toBe(3);
    expect(restored.bankrupt).toBe(true);
    expect(restored.shelves.find((slot) => slot.productId === 'mouse')?.stock).toBe(5);
    expect(restored.shelves.find((slot) => slot.productId === 'cable')?.stock).toBe(2);
    expect(restored.storage).toEqual([{ id: 'crate-1', productId: 'mouse', quantity: 4 }]);
    // Transient state is not saved.
    expect(restored.customers).toEqual([]);
    expect(restored.carriedCrateId).toBeNull();
  });

  it('writes a versioned payload whose unlockedTiers reflect the thresholds', () => {
    const state = createInitialState();
    state.cash = 2000;
    state.reputation = 4;
    const payload = JSON.parse(serializeSave(state)) as Record<string, unknown>;
    expect(payload.version).toBe(1);
    expect(typeof payload.savedAt).toBe('string');
    expect(payload.unlockedTiers).toEqual([1, 2, 3]);
  });

  it('backfills prices for products missing from the save from catalogue defaults', () => {
    const payload = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    const prices = payload.prices as Record<string, number>;
    delete prices.laptop;
    delete prices.gpu;
    const restored = deserializeSave(JSON.stringify(payload));
    expect(restored?.prices.laptop).toBe(productById('laptop').defaultSellPrice);
    expect(restored?.prices.gpu).toBe(productById('gpu').defaultSellPrice);
  });

  it('adds shelves for catalogue products missing from the save', () => {
    const payload = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    const shelves = payload.shelves as Record<string, unknown>[];
    payload.shelves = shelves.filter((shelf) => shelf.productId === 'mouse');
    const restored = deserializeSave(JSON.stringify(payload));
    expect(restored?.shelves).toHaveLength(CATALOGUE.length);
    expect(restored?.shelves.some((slot) => slot.productId === 'laptop')).toBe(true);
  });
});

describe('latched tier unlocks in saves (#25)', () => {
  it('restores latched tiers even when saved cash and reputation are below the thresholds', () => {
    const state = createInitialState();
    state.unlockedTiers = [1, 2, 3];
    state.cash = 40;
    state.reputation = 1;
    const payload = JSON.parse(serializeSave(state)) as Record<string, unknown>;
    expect(payload.unlockedTiers).toEqual([1, 2, 3]);
    const restored = deserializeSave(JSON.stringify(payload));
    expect(restored?.unlockedTiers).toEqual([1, 2, 3]);
    expect(restored && isTierUnlocked(restored, 3)).toBe(true);
  });

  it('loads a version-1 save that predates the field, deriving tiers from cash and reputation', () => {
    const state = createInitialState();
    state.cash = 2000;
    state.reputation = 4;
    const payload = JSON.parse(serializeSave(state)) as Record<string, unknown>;
    delete payload.unlockedTiers;
    expect(payload.version).toBe(1);
    const restored = deserializeSave(JSON.stringify(payload));
    expect(restored?.unlockedTiers).toEqual([1, 2, 3]);
  });

  it('keeps tiers from an older version-1 save that wrote live unlocks alongside the latch', () => {
    // Saves written before #25 stored the live unlocks; they are honoured
    // as earned and merged with whatever the restored cash/rep now meets.
    const state = createInitialState();
    state.cash = 600;
    state.reputation = 3;
    const payload = JSON.parse(serializeSave(state)) as Record<string, unknown>;
    payload.unlockedTiers = [1, 3];
    expect(deserializeSave(JSON.stringify(payload))?.unlockedTiers).toEqual([1, 2, 3]);
  });

  it('ignores unknown tier values and always includes Tier 1', () => {
    const payload = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    payload.unlockedTiers = [7, 'x', 2];
    expect(deserializeSave(JSON.stringify(payload))?.unlockedTiers).toEqual([1, 2]);
  });
});

describe('deserializeSave rejection', () => {
  it('returns null for null input and corrupt JSON', () => {
    expect(deserializeSave(null)).toBeNull();
    expect(deserializeSave('{not json')).toBeNull();
  });

  it('returns null for a wrong version', () => {
    const payload = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    payload.version = 2;
    expect(deserializeSave(JSON.stringify(payload))).toBeNull();
  });

  it('returns null for missing or wrong-typed fields', () => {
    const base = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    const withoutCash = { ...base };
    delete withoutCash.cash;
    expect(deserializeSave(JSON.stringify(withoutCash))).toBeNull();
    const withoutShelves = { ...base };
    delete withoutShelves.shelves;
    expect(deserializeSave(JSON.stringify(withoutShelves))).toBeNull();
    expect(deserializeSave(JSON.stringify({ ...base, cash: '250' }))).toBeNull();
    expect(deserializeSave(JSON.stringify({ ...base, bankrupt: 'no' }))).toBeNull();
  });

  it('returns null for shelves referencing unknown products or with negative stock', () => {
    const base = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    const shelves = base.shelves as Record<string, unknown>[];
    expect(
      deserializeSave(JSON.stringify({ ...base, shelves: [{ ...shelves[0], productId: 'nope' }] })),
    ).toBeNull();
    expect(
      deserializeSave(JSON.stringify({ ...base, shelves: [{ ...shelves[0], stock: -1 }] })),
    ).toBeNull();
  });

  it('returns null for negative storage quantities', () => {
    const payload = JSON.parse(serializeSave(mutatedState())) as Record<string, unknown>;
    const storage = payload.storage as Record<string, unknown>[];
    storage[0] = { ...storage[0], quantity: -2 };
    expect(deserializeSave(JSON.stringify(payload))).toBeNull();
  });
});

describe('saveGame / loadGame', () => {
  it('round-trips through storage', () => {
    const storage = new FakeStorage();
    saveGame(mutatedState(), storage);
    expect(storage.getItem(SAVE_KEY)).not.toBeNull();
    const loaded = loadGame(storage);
    expect(loaded.day).toBe(3);
    expect(loaded.cash).toBe(-10);
    expect(loaded.bankrupt).toBe(true);
  });

  it('falls back to a fresh game when there is no save', () => {
    const loaded = loadGame(new FakeStorage());
    expect(loaded.cash).toBe(250);
    expect(loaded.day).toBe(1);
    expect(loaded.reputation).toBe(3);
    expect(loaded.shelves.every((slot) => slot.stock === 0)).toBe(true);
  });

  it('falls back to a fresh game on corrupt or wrong-version saves', () => {
    const corrupt = new FakeStorage();
    corrupt.setItem(SAVE_KEY, '{broken');
    expect(loadGame(corrupt).cash).toBe(250);

    const wrongVersion = new FakeStorage();
    const payload = JSON.parse(serializeSave(createInitialState())) as Record<string, unknown>;
    payload.version = 99;
    wrongVersion.setItem(SAVE_KEY, JSON.stringify(payload));
    const loaded = loadGame(wrongVersion);
    expect(loaded.cash).toBe(250);
    expect(loaded.day).toBe(1);
  });
});
