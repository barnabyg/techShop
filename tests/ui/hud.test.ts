import { describe, expect, it } from 'vitest';
import { createInitialState } from '../../src/core/state.js';
import { createChangeGate, hudEntries, queueRows } from '../../src/ui/hud.js';
import { makeCustomer } from '../support/fixtures.js';

/**
 * HUD and till-queue overlays are rebuilt only when what they show has
 * changed (#30): the game loop asks every frame, so an always-true answer
 * would rebuild the DOM ~60 times a second.
 */

function queuedState() {
  const state = createInitialState();
  state.customers.push(
    makeCustomer({
      id: 'queued-1',
      phase: 'queued',
      basket: [{ productId: 'mouse', quantity: 1 }],
      patience: 29.6,
      pickAttempted: true,
    }),
  );
  return state;
}

describe('HUD and queue content', () => {
  it('shows cash, day, reputation and rent, plus what is being carried', () => {
    const state = createInitialState();
    expect(hudEntries(state)).toEqual([
      ['Cash', '£250.00'],
      ['Day', '1'],
      ['Reputation', '3.0 / 5'],
      ['Rent', 'Due Day 6'],
    ]);
  });

  it('shows queued customers by basket and patience, never by id', () => {
    expect(queueRows(queuedState())).toEqual([{ low: false, text: '1. 1 item, £15.00 — 30s' }]);
  });
});

describe('createChangeGate', () => {
  it('reports the first content as a change and identical content as unchanged', () => {
    const state = queuedState();
    const hud = createChangeGate();
    const queue = createChangeGate();
    expect(hud(hudEntries(state))).toBe(true);
    expect(queue(queueRows(state))).toBe(true);
    expect(hud(hudEntries(state))).toBe(false);
    expect(queue(queueRows(state))).toBe(false);
  });

  it('patience ticking within the displayed second is not a change', () => {
    const state = queuedState();
    const queue = createChangeGate();
    queue(queueRows(state));
    const customer = state.customers[0];
    if (customer) customer.patience = 29.1;
    expect(queue(queueRows(state))).toBe(false);
  });

  it('a new displayed value is a change', () => {
    const state = queuedState();
    const hud = createChangeGate();
    const queue = createChangeGate();
    hud(hudEntries(state));
    queue(queueRows(state));
    state.cash = 300;
    const customer = state.customers[0];
    if (customer) customer.patience = 12;
    expect(hud(hudEntries(state))).toBe(true);
    expect(queue(queueRows(state))).toBe(true);
  });
});
