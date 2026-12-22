import { productById } from '../core/catalogue.js';
import { queuedCustomers } from '../core/customers.js';
import { nextRentDay, rentDueInDays } from '../core/day.js';
import { queueRowText } from '../core/feedback.js';
import { carriedCrate } from '../core/inventory.js';
import type { GameState } from '../core/state.js';

/** What the HUD shows, as label/value pairs in display order. */
export type HudEntry = [label: string, value: string];

export function hudEntries(state: GameState): HudEntry[] {
  const rentText =
    rentDueInDays(state) === 1 ? 'Due tomorrow' : `Due Day ${String(nextRentDay(state))}`;
  const entries: HudEntry[] = [
    ['Cash', `£${state.cash.toFixed(2)}`],
    ['Day', String(state.day)],
    ['Reputation', `${state.reputation.toFixed(1)} / 5`],
    ['Rent', rentText],
  ];
  const carried = carriedCrate(state);
  if (carried) {
    entries.push([
      'Carrying',
      `${productById(carried.productId).name} x${String(carried.quantity)}`,
    ]);
  }
  return entries;
}

/** One till-queue row: player-facing text, flagged when patience runs low. */
export interface QueueRow {
  readonly low: boolean;
  readonly text: string;
}

export function queueRows(state: GameState): QueueRow[] {
  return queuedCustomers(state).map((customer, index) => ({
    low: customer.patience < 10,
    text: queueRowText(state, customer, index),
  }));
}

/**
 * Change detection for overlays rebuilt from content each frame (#30):
 * returns true when `content` differs from the previous call's, so the
 * DOM is only touched when what it shows has changed.
 */
export function createChangeGate(): (content: unknown) => boolean {
  let last: string | undefined;
  return (content) => {
    const key = JSON.stringify(content);
    if (key === last) return false;
    last = key;
    return true;
  };
}
