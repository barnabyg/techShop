import { CATALOGUE, TIERS, meetsTierThreshold, type Tier } from './catalogue.js';
import {
  SHELF_CAPACITY,
  createInitialState,
  type GameState,
  type ShelfSlot,
  type StorageCrate,
} from './state.js';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'techshop-save';

/**
 * Minimal storage surface so save/load stay headless and testable.
 * The browser's localStorage satisfies this interface.
 */
export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SerializedShelf {
  readonly id: string;
  readonly shelfId: string;
  readonly productId: string;
  readonly capacity: number;
  readonly stock: number;
}

export interface SerializedCrate {
  readonly id: string;
  readonly productId: string;
  readonly quantity: number;
}

export interface SavePayload {
  readonly version: number;
  readonly savedAt: string;
  readonly cash: number;
  readonly day: number;
  readonly reputation: number;
  readonly prices: Record<string, number>;
  readonly shelves: SerializedShelf[];
  readonly storage: SerializedCrate[];
  readonly unlockedTiers: Tier[];
  readonly dayTimeSeconds: number;
  readonly dayStartReputation: number;
  readonly bankrupt: boolean;
  readonly salesTodayAmount: number;
  readonly salesTodayUnits: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampReputation(value: number): number {
  return Math.max(0, Math.min(5, value));
}

function isKnownProduct(id: unknown): id is string {
  return typeof id === 'string' && CATALOGUE.some((product) => product.id === id);
}

/**
 * Serialise the game state. `carriedCrateId` and live `customers` are
 * intentionally not saved: the crate returns to storage and customers
 * respawn on load.
 */
export function serializeSave(state: GameState): string {
  const payload: SavePayload = {
    version: SAVE_VERSION,
    savedAt: new Date(Date.now()).toISOString(),
    cash: state.cash,
    day: state.day,
    reputation: state.reputation,
    prices: { ...state.prices },
    shelves: state.shelves.map((slot) => ({
      id: slot.id,
      shelfId: slot.shelfId,
      productId: slot.productId,
      capacity: slot.capacity,
      stock: slot.stock,
    })),
    storage: state.storage.map((crate) => ({
      id: crate.id,
      productId: crate.productId,
      quantity: crate.quantity,
    })),
    unlockedTiers: [...state.unlockedTiers],
    dayTimeSeconds: state.dayTimeSeconds,
    dayStartReputation: state.dayStartReputation,
    bankrupt: state.bankrupt,
    salesTodayAmount: state.salesTodayAmount,
    salesTodayUnits: state.salesTodayUnits,
  };
  return JSON.stringify(payload);
}

/**
 * Rebuild a GameState from a saved string, or return null when the
 * payload is missing, corrupt, the wrong version, or fails validation.
 * Latched unlocks (#25) come from the stored unlockedTiers (unknown
 * values ignored). Version-1 saves from before the latch either lack the
 * field or stored live unlocks, so as a load-time migration any tier the
 * restored cash/reputation meets is also treated as earned.
 */
export function deserializeSave(raw: string | null): GameState | null {
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== SAVE_VERSION) return null;
  if (typeof parsed.savedAt !== 'string') return null;
  if (!isFiniteNumber(parsed.cash)) return null;
  if (!isFiniteNumber(parsed.day) || !Number.isInteger(parsed.day) || parsed.day < 1) return null;
  if (!isFiniteNumber(parsed.reputation)) return null;
  if (!isFiniteNumber(parsed.dayTimeSeconds) || parsed.dayTimeSeconds < 0) return null;
  if (!isFiniteNumber(parsed.dayStartReputation)) return null;
  if (typeof parsed.bankrupt !== 'boolean') return null;
  if (!isFiniteNumber(parsed.salesTodayAmount) || parsed.salesTodayAmount < 0) return null;
  if (!isFiniteNumber(parsed.salesTodayUnits) || parsed.salesTodayUnits < 0) return null;
  if (!isRecord(parsed.prices)) return null;
  if (!Array.isArray(parsed.shelves)) return null;
  if (!Array.isArray(parsed.storage)) return null;
  if (parsed.unlockedTiers !== undefined && !Array.isArray(parsed.unlockedTiers)) return null;

  const prices: Record<string, number> = {};
  for (const product of CATALOGUE) prices[product.id] = product.defaultSellPrice;
  for (const [id, value] of Object.entries(parsed.prices)) {
    if (!isKnownProduct(id)) continue;
    if (!isFiniteNumber(value) || value <= 0) return null;
    prices[id] = value;
  }

  const shelves: ShelfSlot[] = [];
  const seenShelfIds = new Set<string>();
  for (const entry of parsed.shelves) {
    if (!isRecord(entry)) return null;
    if (typeof entry.id !== 'string' || typeof entry.shelfId !== 'string') return null;
    if (!isKnownProduct(entry.productId)) return null;
    if (
      !isFiniteNumber(entry.capacity) ||
      !Number.isInteger(entry.capacity) ||
      entry.capacity <= 0
    ) {
      return null;
    }
    if (!isFiniteNumber(entry.stock) || !Number.isInteger(entry.stock) || entry.stock < 0)
      return null;
    if (seenShelfIds.has(entry.id)) return null;
    seenShelfIds.add(entry.id);
    shelves.push({
      id: entry.id,
      shelfId: entry.shelfId,
      productId: entry.productId,
      capacity: entry.capacity,
      stock: entry.stock,
    });
  }
  // Products added after the save was written still need a shelf.
  for (const product of CATALOGUE) {
    if (shelves.some((slot) => slot.productId === product.id)) continue;
    const id = `shelf-${String(shelves.length + 1)}`;
    shelves.push({
      id,
      shelfId: id,
      productId: product.id,
      capacity: SHELF_CAPACITY,
      stock: 0,
    });
  }

  const storage: StorageCrate[] = [];
  for (const entry of parsed.storage) {
    if (!isRecord(entry)) return null;
    if (typeof entry.id !== 'string' || !isKnownProduct(entry.productId)) return null;
    if (
      !isFiniteNumber(entry.quantity) ||
      !Number.isInteger(entry.quantity) ||
      entry.quantity < 0
    ) {
      return null;
    }
    storage.push({ id: entry.id, productId: entry.productId, quantity: entry.quantity });
  }

  const savedTiers: Tier[] = [];
  if (Array.isArray(parsed.unlockedTiers)) {
    for (const value of parsed.unlockedTiers) {
      const known = TIERS.find((entry) => entry.tier === value);
      if (known && !savedTiers.includes(known.tier)) savedTiers.push(known.tier);
    }
  }

  const restored: GameState = {
    cash: parsed.cash,
    day: parsed.day,
    reputation: clampReputation(parsed.reputation),
    prices,
    shelves,
    storage,
    carriedCrateId: null,
    customers: [],
    salesTodayAmount: parsed.salesTodayAmount,
    salesTodayUnits: parsed.salesTodayUnits,
    dayTimeSeconds: parsed.dayTimeSeconds,
    dayStartReputation: parsed.dayStartReputation,
    bankrupt: parsed.bankrupt,
    unlockedTiers: [],
  };
  restored.unlockedTiers = TIERS.filter(
    (entry) =>
      entry.tier === 1 ||
      savedTiers.includes(entry.tier) ||
      meetsTierThreshold(restored, entry.tier),
  ).map((entry) => entry.tier);
  return restored;
}

export function saveGame(state: GameState, storage: SaveStorage): void {
  storage.setItem(SAVE_KEY, serializeSave(state));
}

/** Load the saved state, falling back to a fresh game on any bad save. */
export function loadGame(storage: SaveStorage): GameState {
  let raw: string | null;
  try {
    raw = storage.getItem(SAVE_KEY);
  } catch {
    return createInitialState();
  }
  return deserializeSave(raw) ?? createInitialState();
}
