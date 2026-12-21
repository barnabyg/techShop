import { DAY_LENGTH_SECONDS, RENT_AMOUNT, RENT_EVERY_DAYS, type GameState } from './state.js';

import { latchTierUnlocks } from './catalogue.js';

export { isTierUnlocked, latchTierUnlocks, unlockedTiers } from './catalogue.js';

export interface DailySummary {
  /** The day that just finished. */
  readonly day: number;
  readonly salesAmount: number;
  readonly salesUnits: number;
  readonly stock: { readonly stocked: number; readonly empty: number; readonly total: number };
  readonly reputationStart: number;
  readonly reputationEnd: number;
  readonly reputationChange: number;
  readonly rentCharged: number;
  readonly bankrupt: boolean;
}

export type DayEvent =
  | { readonly type: 'dayComplete'; readonly summary: DailySummary }
  | { readonly type: 'rentCharged'; readonly amount: number; readonly day: number };

/** Rent is charged on the rollover INTO days 6, 11, 16, ... (never day 1). */
export function isRentDay(newDay: number): boolean {
  return newDay > 1 && (newDay - 1) % RENT_EVERY_DAYS === 0;
}

/** The next day on which rent will be charged (strictly after state.day). */
export function nextRentDay(state: Pick<GameState, 'day'>): number {
  const offset = RENT_EVERY_DAYS - ((state.day - 1) % RENT_EVERY_DAYS);
  return state.day + offset;
}

/** Days remaining until the next rent rollover (1 = charged at the next rollover). */
export function rentDueInDays(state: Pick<GameState, 'day'>): number {
  return nextRentDay(state) - state.day;
}

/** Sets the bankrupt flag when cash is below zero. Returns the flag afterwards. */
export function checkBankruptcy(state: GameState): boolean {
  if (state.cash < 0) state.bankrupt = true;
  return state.bankrupt;
}

export function isBankrupt(state: GameState): boolean {
  return state.bankrupt;
}

/**
 * Advance the day clock by dt seconds. When dayTimeSeconds reaches
 * DAY_LENGTH_SECONDS the day rolls over: a summary of the finished day
 * is captured before any reset, rent is deducted if due, and the new
 * day starts with zeroed sales counters. Handles one or more rollovers
 * when dt spans them, carrying any remainder into the new day.
 */
export function tickDay(state: GameState, dt: number): DayEvent[] {
  const events: DayEvent[] = [];
  latchTierUnlocks(state);
  if (dt <= 0) return events;
  let remaining = dt;
  while (remaining > 0) {
    const untilRollover = DAY_LENGTH_SECONDS - state.dayTimeSeconds;
    if (remaining < untilRollover) {
      state.dayTimeSeconds += remaining;
      break;
    }
    remaining -= untilRollover;
    state.dayTimeSeconds = 0;
    const finishedDay = state.day;
    const newDay = finishedDay + 1;
    const rentCharged = isRentDay(newDay) ? RENT_AMOUNT : 0;
    const stocked = state.shelves.filter((slot) => slot.stock > 0).length;
    const summary: DailySummary = {
      day: finishedDay,
      salesAmount: state.salesTodayAmount,
      salesUnits: state.salesTodayUnits,
      stock: { stocked, empty: state.shelves.length - stocked, total: state.shelves.length },
      reputationStart: state.dayStartReputation,
      reputationEnd: state.reputation,
      reputationChange: state.reputation - state.dayStartReputation,
      rentCharged,
      bankrupt: state.bankrupt,
    };
    state.day = newDay;
    state.dayTimeSeconds = 0;
    state.salesTodayAmount = 0;
    state.salesTodayUnits = 0;
    state.dayStartReputation = state.reputation;
    if (rentCharged > 0) {
      state.cash -= rentCharged;
      checkBankruptcy(state);
    }
    // The summary's bankrupt flag reflects the post-rent state.
    const finalSummary: DailySummary = { ...summary, bankrupt: state.bankrupt };
    events.push({ type: 'dayComplete', summary: finalSummary });
    if (rentCharged > 0) {
      events.push({ type: 'rentCharged', amount: rentCharged, day: newDay });
    }
  }
  return events;
}
