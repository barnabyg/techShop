import { describe, expect, it } from 'vitest';
import { expansion, rentReserve, simulateDays, wentBankrupt } from '../support/balanceSim.js';

/**
 * Rapid-expansion risk (#27): spending every pound on the dearest stock
 * before rent is what bankrupts a shop, not the prices themselves. Both
 * strategies below charge the same prices and buy the same way; the only
 * difference is whether rent is held back once it falls due.
 *
 * The assertion is a comparison summed over several markups and a fixed
 * seed set, not a rate at one markup: a single-markup rate sat on a
 * knife-edge (one seed of headroom, and whole-pound price rounding made it
 * jump about). At this tuning all-in bankrupts about 9 of 24 runs and the
 * reserve none; requiring a gap of 5 leaves room for retunes without
 * hiding a lost risk. Six days covers the first rent charge (rollover
 * into day 6), where every bankruptcy in a ten-day sweep already showed.
 */
const MARKUPS = [1, 1.3, 1.65];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const DAYS = 6;
const MIN_BANKRUPTCY_GAP = 5;

function bankruptcies(reserve: Parameters<typeof expansion>[1]): number {
  let count = 0;
  for (const markup of MARKUPS) {
    for (const seed of SEEDS) {
      if (wentBankrupt(simulateDays(seed, DAYS, expansion(markup, reserve)))) count += 1;
    }
  }
  return count;
}

describe('rapid expansion before rent (#27)', () => {
  it('goes bankrupt clearly more often all-in than when holding back the rent', () => {
    const allIn = bankruptcies(() => 0);
    const withReserve = bankruptcies(rentReserve);
    expect(allIn - withReserve).toBeGreaterThanOrEqual(MIN_BANKRUPTCY_GAP);
  });
});
