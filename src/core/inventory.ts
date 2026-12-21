import { latchTierUnlocks, productById } from './catalogue.js';
import type { GameState, StorageCrate } from './state.js';

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: string };

export interface SetPriceValue {
  readonly productId: string;
  readonly price: number;
}
export interface OrderLine {
  readonly productId: string;
  readonly quantity: number;
}
export interface PlaceOrderValue {
  readonly total: number;
  readonly crates: readonly StorageCrate[];
}
export interface PickUpValue {
  readonly crateId: string;
}
export interface PlaceCrateValue {
  readonly moved: number;
  readonly remainingInCrate: number;
  readonly shelfStock: number;
}
export interface PutDownValue {
  readonly crateId: string;
  readonly productId: string;
  readonly quantity: number;
}

export type StockLevel = 'empty' | 'low' | 'partial' | 'full';

export function stockLevel(stock: number, capacity: number): StockLevel {
  if (stock <= 0) return 'empty';
  if (stock >= capacity) return 'full';
  if (stock <= Math.ceil(capacity / 4)) return 'low';
  return 'partial';
}

function nextCrateId(state: GameState): string {
  let max = 0;
  for (const crate of state.storage) {
    const match = /(\d+)$/.exec(crate.id);
    if (match?.[1] !== undefined) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `crate-${String(max + 1)}`;
}

export function setSellPrice(
  state: GameState,
  productId: string,
  price: number,
): Result<SetPriceValue> {
  let product;
  try {
    product = productById(productId);
  } catch {
    return { ok: false, reason: `Unknown product: ${productId}` };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, reason: 'Sell price must be a positive number.' };
  }
  state.prices[product.id] = price;
  return { ok: true, value: { productId: product.id, price } };
}

export function placeOrder(state: GameState, lines: readonly OrderLine[]): Result<PlaceOrderValue> {
  if (lines.length === 0) {
    return { ok: false, reason: 'Order is empty.' };
  }
  const merged = new Map<string, number>();
  for (const line of lines) {
    let product;
    try {
      product = productById(line.productId);
    } catch {
      return { ok: false, reason: `Unknown product: ${line.productId}` };
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return { ok: false, reason: `Quantity for ${product.name} must be a positive whole number.` };
    }
    merged.set(product.id, (merged.get(product.id) ?? 0) + line.quantity);
  }
  let total = 0;
  for (const [productId, quantity] of merged) {
    total += productById(productId).wholesaleCost * quantity;
  }
  // Latch before spending: an order must not re-lock a tier whose
  // threshold the current cash meets.
  latchTierUnlocks(state);
  if (total > state.cash) {
    return {
      ok: false,
      reason: `Order total £${total.toFixed(2)} exceeds available cash £${state.cash.toFixed(2)}.`,
    };
  }
  state.cash -= total;
  const crates: StorageCrate[] = [];
  for (const [productId, quantity] of merged) {
    const crate: StorageCrate = { id: nextCrateId(state), productId, quantity };
    state.storage.push(crate);
    crates.push(crate);
  }
  return { ok: true, value: { total, crates } };
}

export function pickUpCrate(state: GameState, crateId: string): Result<PickUpValue> {
  if (state.carriedCrateId !== null) {
    return { ok: false, reason: 'You are already carrying a crate. Place it first.' };
  }
  const crate = state.storage.find((entry) => entry.id === crateId);
  if (!crate) return { ok: false, reason: `Crate not found: ${crateId}` };
  if (crate.quantity <= 0) return { ok: false, reason: 'That crate is empty.' };
  state.carriedCrateId = crate.id;
  return { ok: true, value: { crateId: crate.id } };
}

export function placeCrateAtShelf(state: GameState, shelfId: string): Result<PlaceCrateValue> {
  if (state.carriedCrateId === null) {
    return { ok: false, reason: 'You are not carrying a crate.' };
  }
  const crate = state.storage.find((entry) => entry.id === state.carriedCrateId);
  if (!crate) {
    state.carriedCrateId = null;
    return { ok: false, reason: 'Carried crate is no longer in storage.' };
  }
  const shelf = state.shelves.find((entry) => entry.id === shelfId);
  if (!shelf) return { ok: false, reason: `Shelf not found: ${shelfId}` };
  if (crate.productId !== shelf.productId) {
    return {
      ok: false,
      reason: `${productById(crate.productId).name} does not belong on the ${productById(shelf.productId).name} shelf.`,
    };
  }
  const space = shelf.capacity - shelf.stock;
  if (space <= 0) return { ok: false, reason: 'That shelf is full.' };
  const moved = Math.min(crate.quantity, space);
  shelf.stock += moved;
  crate.quantity -= moved;
  const remainingInCrate = crate.quantity;
  if (remainingInCrate <= 0) {
    state.storage = state.storage.filter((entry) => entry.id !== crate.id);
    state.carriedCrateId = null;
  }
  return {
    ok: true,
    value: { moved, remainingInCrate, shelfStock: shelf.stock },
  };
}

/**
 * Set a carried crate back down in storage without shelving any of it.
 * The crate (including any remainder left after a partial restock) stays
 * in `storage`, so it can be picked up again later. Without this there
 * is no way to stop carrying a crate that cannot go on the shelf in
 * front of the player — e.g. a full or wrong-product shelf.
 */
export function putDownCrate(state: GameState): Result<PutDownValue> {
  if (state.carriedCrateId === null) {
    return { ok: false, reason: 'You are not carrying a crate.' };
  }
  const crate = state.storage.find((entry) => entry.id === state.carriedCrateId);
  if (!crate) {
    state.carriedCrateId = null;
    return { ok: false, reason: 'Carried crate is no longer in storage.' };
  }
  state.carriedCrateId = null;
  return {
    ok: true,
    value: { crateId: crate.id, productId: crate.productId, quantity: crate.quantity },
  };
}

export function carriedCrate(state: GameState): StorageCrate | null {
  if (state.carriedCrateId === null) return null;
  return state.storage.find((entry) => entry.id === state.carriedCrateId) ?? null;
}
