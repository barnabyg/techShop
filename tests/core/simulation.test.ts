import { describe, expect, it } from 'vitest';
import {
  EMPTY_SHELF_DRAG_PER_SECOND,
  OUT_OF_STOCK_REP_PENALTY,
  PATIENCE_TIMEOUT_REP_PENALTY,
} from '../../src/core/checkout.js';
import {
  FIRST_SPAWN_SECONDS,
  createSeededRandom,
  type Customer,
} from '../../src/core/customers.js';
import { createSpawnClock, stepSimulation } from '../../src/core/simulation.js';
import {
  DAY_LENGTH_SECONDS,
  createInitialState,
  shelfFrontPosition,
  type GameState,
} from '../../src/core/state.js';

/** A fully stocked shop, so empty-shelf drag stays out of the way. */
function stockedState(): GameState {
  const state = createInitialState();
  for (const slot of state.shelves) slot.stock = slot.capacity;
  return state;
}

function setStock(state: GameState, productId: string, stock: number): void {
  const slot = state.shelves.find((entry) => entry.productId === productId);
  if (!slot) throw new Error(`missing shelf ${productId}`);
  slot.stock = stock;
}

/** A customer standing at the headset shelf front, about to try to pick. */
function customerAtHeadsetShelf(basket: Customer['basket'] = []): Customer {
  const index = 3;
  const front = shelfFrontPosition(index);
  return {
    id: 'customer-1',
    phase: 'browsing',
    wantedProductId: 'headset',
    basket,
    position: { ...front },
    facing: 0,
    speed: 1.2,
    patience: 30,
    maxPatience: 30,
    waypoints: [{ ...front, shelfId: `shelf-${String(index + 1)}` }],
    waypointIndex: 0,
    pickAttempted: false,
    queueIndex: 0,
  };
}

describe('stepSimulation', () => {
  it('charges the out-of-stock penalty when a customer walks out on an empty shelf', () => {
    const state = stockedState();
    setStock(state, 'headset', 0);
    state.customers.push(customerAtHeadsetShelf());
    const before = state.reputation;
    const events = stepSimulation(state, createSpawnClock(), 0.1, createSeededRandom(1));
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'left', reason: 'out-of-stock', productId: 'headset' }),
    );
    // Only the penalty: drag is the only other reputation rule and the
    // headset shelf being empty triggers it for this 0.1 s too.
    expect(state.reputation).toBeCloseTo(
      before + OUT_OF_STOCK_REP_PENALTY - EMPTY_SHELF_DRAG_PER_SECOND * 0.1,
      9,
    );
  });

  it('charges the penalty and reports a miss when a customer with impulse items finds the shelf empty', () => {
    const state = stockedState();
    setStock(state, 'headset', 0);
    state.customers.push(customerAtHeadsetShelf([{ productId: 'mouse', quantity: 1 }]));
    const before = state.reputation;
    const events = stepSimulation(state, createSpawnClock(), 0.1, createSeededRandom(1));
    expect(events).toContainEqual({
      type: 'missed',
      customerId: 'customer-1',
      reason: 'out-of-stock',
      productId: 'headset',
    });
    expect(events.some((event) => event.type === 'left')).toBe(false);
    expect(state.customers[0]?.phase).toBe('toQueue');
    expect(state.reputation).toBeCloseTo(
      before + OUT_OF_STOCK_REP_PENALTY - EMPTY_SHELF_DRAG_PER_SECOND * 0.1,
      9,
    );
  });

  it('charges the patience penalty when a queued customer gives up', () => {
    const state = stockedState();
    const customer = customerAtHeadsetShelf([{ productId: 'mouse', quantity: 1 }]);
    customer.phase = 'queued';
    customer.patience = 0.05;
    state.customers.push(customer);
    const before = state.reputation;
    const events = stepSimulation(state, createSpawnClock(), 0.1, createSeededRandom(1));
    expect(events).toContainEqual({ type: 'left', customerId: 'customer-1', reason: 'patience' });
    expect(state.reputation).toBeCloseTo(before + PATIENCE_TIMEOUT_REP_PENALTY, 9);
  });

  it('spawns the first customer after FIRST_SPAWN_SECONDS', () => {
    const state = stockedState();
    const clock = createSpawnClock();
    const rng = createSeededRandom(5);
    stepSimulation(state, clock, FIRST_SPAWN_SECONDS - 0.5, rng);
    expect(state.customers).toHaveLength(0);
    stepSimulation(state, clock, 0.5, rng);
    expect(state.customers).toHaveLength(1);
  });

  it('spawns nobody once the shop is bankrupt', () => {
    const state = stockedState();
    state.bankrupt = true;
    const clock = createSpawnClock();
    const rng = createSeededRandom(5);
    for (let i = 0; i < 100; i++) stepSimulation(state, clock, 1, rng);
    expect(state.customers).toHaveLength(0);
  });

  it('reports the day rollover', () => {
    const state = stockedState();
    state.dayTimeSeconds = DAY_LENGTH_SECONDS - 0.05;
    const events = stepSimulation(state, createSpawnClock(), 0.1, createSeededRandom(1));
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'dayComplete',
        summary: expect.objectContaining({ day: 1 }),
      }),
    );
    expect(state.day).toBe(2);
  });

  it('drags reputation while a stockable shelf is empty', () => {
    const state = stockedState();
    setStock(state, 'mouse', 0);
    const before = state.reputation;
    stepSimulation(state, createSpawnClock(), 2, createSeededRandom(1));
    expect(state.reputation).toBeCloseTo(before - EMPTY_SHELF_DRAG_PER_SECOND * 2, 9);
  });
});
