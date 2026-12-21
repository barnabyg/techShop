import { productById, sellPrice } from './catalogue.js';
import { basketTotal } from './checkout.js';
import {
  PRICE_DEMAND_FLOOR,
  PRICE_DEMAND_SLOPE,
  REPUTATION_PICK_FLOOR,
  priceDemandFactor,
  reputationDemandFactor,
  type Customer,
  type CustomerEvent,
} from './customers.js';
import type { GameState } from './state.js';

/**
 * Player-facing wording for game events (#28). Pure, so the exact text the
 * HUD, toasts and ordering screen show is covered by headless tests.
 */

type LeftEvent = Extract<CustomerEvent, { type: 'left' }>;

function productName(productId: string | undefined): string {
  return productId === undefined ? 'their item' : productById(productId).name;
}

/** Toast text for a customer walking out. */
export function departureMessage(event: LeftEvent): string {
  switch (event.reason) {
    case 'out-of-stock':
      return `A customer left — ${productName(event.productId)} out of stock`;
    case 'low-stock':
      return `A customer left — too few ${productName(event.productId)} on the shelf`;
    case 'price':
      return `A customer left — ${productName(event.productId)} too expensive`;
    case 'reputation':
      return "A customer left — not sold on the shop's reputation";
    case 'patience':
      return 'A customer left the queue — waited too long';
  }
}

/** "1 item" / "3 items". */
export function itemCount(units: number): string {
  return `${String(units)} ${units === 1 ? 'item' : 'items'}`;
}

/** Alert text for a customer who queues without the item they came for (#24). */
export function outOfStockMissMessage(productId: string): string {
  return `A customer couldn't find ${productName(productId)} — out of stock`;
}

/** One till-queue row: position, basket size and total, patience left. */
export function queueRowText(state: GameState, customer: Customer, index: number): string {
  const units = customer.basket.reduce((sum, item) => sum + item.quantity, 0);
  const total = basketTotal(state, customer);
  return `${String(index + 1)}. ${itemCount(units)}, £${total.toFixed(2)} — ${String(Math.ceil(customer.patience))}s`;
}

const percent = (fraction: number): string => `${String(Math.round(fraction * 100))}%`;

export const PRICE_DEMAND_EXPLANATION = `Pricing below the default does not attract more customers. Each 10% above the default cuts the chance a customer buys by ${percent(PRICE_DEMAND_SLOPE / 10)}, down to a ${percent(PRICE_DEMAND_FLOOR)} floor. Reputation scales demand too: at reputation 0 customers buy ${percent(REPUTATION_PICK_FLOOR)} as often as at 5.`;

/** Price and reputation multipliers on pick chance combined (stock aside). */
export function expectedDemandFactor(state: GameState, productId: string): number {
  return priceDemandFactor(state, productId) * reputationDemandFactor(state);
}

/**
 * Expected-demand indicator for a product at its current sell price and
 * the shop's current reputation (stock level aside).
 */
export function priceDemandHint(state: GameState, productId: string): string {
  const product = productById(productId);
  const price = sellPrice(state, productId);
  const note =
    price > product.defaultSellPrice
      ? 'above default'
      : price < product.defaultSellPrice
        ? 'below default adds no demand'
        : 'at default price';
  const reputation = reputationDemandFactor(state);
  const demand = percent(expectedDemandFactor(state, productId));
  const reputationNote = reputation < 1 ? `; reputation cuts ${percent(1 - reputation)}` : '';
  return `Demand ${demand} — ${note}${reputationNote}`;
}
