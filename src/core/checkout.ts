import { isTierUnlocked, latchTierUnlocks, productById } from './catalogue.js';
import { queuedCustomers, type BasketItem, type Customer } from './customers.js';
import type { GameState } from './state.js';
import type { Result } from './inventory.js';

export const MIN_REPUTATION = 0;
export const MAX_REPUTATION = 5;
/**
 * Balance tuning (#27). Reputation is earned over days, not minutes: the
 * old +0.2 per prompt checkout pinned it near 5 from day 1, so tier
 * reputation thresholds never bound. About 25-30 prompt checkouts a day
 * now earn roughly +0.25/day, so a cautious shop starting at 2 reaches
 * Tier 2 (2.5) around day 3 and Tier 3 (3.5) around day 6-8. Penalties
 * are scaled down with the gains but stay several checkouts' worth each,
 * so lost customers and empty shelves still cost reputation meaningfully.
 *
 * Serving with at least half the patience remaining earns the larger gain.
 */
export const CHECKOUT_REP_PROMPT = 0.01;
export const CHECKOUT_REP_STANDARD = 0.005;
/** A queued customer walking out costs ten prompt checkouts. */
export const PATIENCE_TIMEOUT_REP_PENALTY = -0.1;
/** A customer finding their wanted shelf empty costs five prompt checkouts. */
export const OUT_OF_STOCK_REP_PENALTY = -0.05;
/** Reputation lost per second while any shelf of an unlocked tier is
 * empty: 0.3 per full day, roughly a day's worth of prompt service. */
export const EMPTY_SHELF_DRAG_PER_SECOND = 0.0005;

export interface BasketLine {
  readonly productId: string;
  readonly name: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly lineTotal: number;
}

export interface CheckoutValue {
  readonly customerId: string;
  readonly total: number;
  readonly units: number;
  readonly reputationDelta: number;
  readonly reputation: number;
}

export function clampReputation(value: number): number {
  return Math.max(MIN_REPUTATION, Math.min(MAX_REPUTATION, value));
}

function unitPrice(state: GameState, productId: string): number {
  return state.prices[productId] ?? productById(productId).defaultSellPrice;
}

export function basketLines(state: GameState, customer: Customer): BasketLine[] {
  return customer.basket.map((item: BasketItem) => {
    const price = unitPrice(state, item.productId);
    return {
      productId: item.productId,
      name: productById(item.productId).name,
      quantity: item.quantity,
      unitPrice: price,
      lineTotal: price * item.quantity,
    };
  });
}

export function basketTotal(state: GameState, customer: Customer): number {
  return basketLines(state, customer).reduce((sum, line) => sum + line.lineTotal, 0);
}

export function frontCustomer(state: GameState): Customer | null {
  return queuedCustomers(state)[0] ?? null;
}

/**
 * One-click checkout for the front of the queue: adds the basket total
 * (at player-set sell prices) to cash and removes the customer.
 */
export function checkoutCustomer(state: GameState, customerId?: string): Result<CheckoutValue> {
  const front = frontCustomer(state);
  if (!front) return { ok: false, reason: 'No customer is at the front of the queue.' };
  if (customerId !== undefined && customerId !== front.id) {
    return { ok: false, reason: 'Only the customer at the front of the queue can be served.' };
  }
  const total = basketTotal(state, front);
  const units = front.basket.reduce((sum, item) => sum + item.quantity, 0);
  const prompt = front.maxPatience > 0 && front.patience >= front.maxPatience / 2;
  const reputationDelta = prompt ? CHECKOUT_REP_PROMPT : CHECKOUT_REP_STANDARD;
  state.cash += total;
  state.salesTodayAmount += total;
  state.salesTodayUnits += units;
  state.reputation = clampReputation(state.reputation + reputationDelta);
  state.customers = state.customers.filter((customer) => customer.id !== front.id);
  latchTierUnlocks(state);
  return {
    ok: true,
    value: {
      customerId: front.id,
      total,
      units,
      reputationDelta,
      reputation: state.reputation,
    },
  };
}

/**
 * Apply the reputation penalty when a queued customer's patience runs out.
 * Call once per `left`/`patience` event emitted by tickCustomers; the
 * customer must still be present (phase `leaving`) for the penalty to apply.
 */
export function applyPatienceDeparture(state: GameState, customerId: string): number {
  const customer = state.customers.find((entry) => entry.id === customerId);
  if (customer?.phase !== 'leaving') return 0;
  state.reputation = clampReputation(state.reputation + PATIENCE_TIMEOUT_REP_PENALTY);
  return PATIENCE_TIMEOUT_REP_PENALTY;
}

/**
 * Apply the reputation penalty when a customer reaches their wanted shelf,
 * finds it empty and walks out (#27): running out of stock is a service
 * failure, not just lost revenue. Call once per `left`/`out-of-stock`
 * event emitted by tickCustomers, while the customer is still `leaving`.
 */
export function applyOutOfStockDeparture(state: GameState, customerId: string): number {
  const customer = state.customers.find((entry) => entry.id === customerId);
  if (customer?.phase !== 'leaving') return 0;
  state.reputation = clampReputation(state.reputation + OUT_OF_STOCK_REP_PENALTY);
  return OUT_OF_STOCK_REP_PENALTY;
}

/**
 * Decay reputation while any shelf the player can stock is empty. Shelves
 * of locked tiers are ignored (#25): the player cannot fill them, so they
 * must not penalise a shop whose stockable shelves are all full.
 * Returns the delta applied.
 */
export function applyEmptyShelfDrag(state: GameState, dt: number): number {
  if (dt <= 0) return 0;
  const emptyStockable = state.shelves.some(
    (slot) => slot.stock <= 0 && isTierUnlocked(state, productById(slot.productId).tier),
  );
  if (!emptyStockable) return 0;
  const delta = -EMPTY_SHELF_DRAG_PER_SECOND * dt;
  state.reputation = clampReputation(state.reputation + delta);
  return delta;
}
