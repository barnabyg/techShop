import { describe, expect, it } from 'vitest';
import {
  ENTRANCE,
  MAX_CUSTOMERS,
  createSeededRandom,
  decidePick,
  queuePosition,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
  type Customer,
  type CustomerEvent,
  type RandomSource,
} from '../../src/core/customers.js';
import { createInitialState, type GameState } from '../../src/core/state.js';
import { CATALOGUE } from '../../src/core/catalogue.js';
import { checkoutCustomer } from '../../src/core/checkout.js';
import {
  COMPUTER_FOOTPRINT,
  SHELF_FOOTPRINTS,
  SHOPFRONT_DOOR_HALF_WIDTH,
  SHOPFRONT_DOOR_X,
  TILL_FOOTPRINT,
  type Point,
  type Rect,
} from '../../src/core/layout.js';

function setStock(state: GameState, productId: string, stock: number): void {
  const slot = state.shelves.find((entry) => entry.productId === productId);
  if (!slot) throw new Error(`missing shelf ${productId}`);
  slot.stock = stock;
}

function tickUntil(
  state: GameState,
  predicate: () => boolean,
  rng: RandomSource = createSeededRandom(42),
  maxTicks = 600,
): CustomerEvent[] {
  const events: CustomerEvent[] = [];
  for (let i = 0; i < maxTicks && !predicate(); i++) {
    events.push(...tickCustomers(state, 0.5, rng));
  }
  return events;
}

function stockOf(state: GameState, productId: string): number {
  const slot = state.shelves.find((entry) => entry.productId === productId);
  if (!slot) throw new Error(`missing shelf ${productId}`);
  return slot.stock;
}

describe('decidePick', () => {
  it('picks at the default price when fully stocked and reputation is top', () => {
    const state = createInitialState();
    state.reputation = 5;
    setStock(state, 'mouse', 8);
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(decidePick(state, slot, () => 0.99)).toBe(true);
  });

  it('is unlikely at a doubled price with a single unit left', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 1);
    state.prices.mouse = 30; // double the £15 default
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(decidePick(state, slot, () => 0.5)).toBe(false);
  });

  it('picks less often as reputation falls (#27)', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 8);
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    state.reputation = 5;
    expect(decidePick(state, slot, () => 0.6)).toBe(true);
    state.reputation = 0;
    // At reputation 0 only a quarter of customers who would buy still do.
    expect(decidePick(state, slot, () => 0.24)).toBe(true);
    expect(decidePick(state, slot, () => 0.26)).toBe(false);
  });

  it('never picks when out of stock', () => {
    const state = createInitialState();
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(decidePick(state, slot, () => 0)).toBe(false);
  });
});

describe('spawnCustomer', () => {
  it('starts entering with varied speed and patience by seed', () => {
    const first = spawnCustomer(createInitialState(), createSeededRandom(1));
    const second = spawnCustomer(createInitialState(), createSeededRandom(2));
    expect(first.phase).toBe('entering');
    expect(first.basket).toEqual([]);
    expect(first.patience).toBeGreaterThan(0);
    expect(first.waypoints.length).toBeGreaterThanOrEqual(2);
    expect([first.speed, first.patience, first.wantedProductId]).not.toEqual([
      second.speed,
      second.patience,
      second.wantedProductId,
    ]);
  });

  it('walks to a distinct front spot for each wanted product', () => {
    // Regression: browse targets used to be indexed modulo 4, so customers
    // for 7 of 11 products were sent to another product's shelf.
    const fronts = new Set<string>();
    for (const product of CATALOGUE) {
      const customer = spawnCustomer(createInitialState(), createSeededRandom(11), product.id);
      const wanted = customer.waypoints[customer.waypoints.length - 1];
      expect(wanted?.shelfId).toBe(`shelf-${String(CATALOGUE.indexOf(product) + 1)}`);
      fronts.add(`${String(wanted?.x)},${String(wanted?.z)}`);
    }
    expect(fronts.size).toBe(CATALOGUE.length);
  });

  it('seeded rng is deterministic', () => {
    const a = createSeededRandom(7);
    const b = createSeededRandom(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('tickCustomers', () => {
  it('picking depletes shelf stock and the customer queues', () => {
    const state = createInitialState();
    state.reputation = 5; // full pick chance, so the seeded picks succeed
    setStock(state, 'mouse', 5);
    const customer = spawnCustomer(state, createSeededRandom(3), 'mouse');
    const events = tickUntil(state, () => customer.phase === 'queued');
    expect(events.some((event) => event.type === 'picked')).toBe(true);
    expect(stockOf(state, 'mouse')).toBe(4);
    expect(customer.basket).toEqual([{ productId: 'mouse', quantity: 1 }]);
    expect(queuePosition(state, customer.id)).toBe(0);
  });

  it('an out-of-stock customer leaves without queueing or picking', () => {
    const state = createInitialState();
    const customer = spawnCustomer(state, createSeededRandom(4), 'headset');
    const events = tickUntil(state, () => state.customers.length === 0);
    expect(customer.phase).toBe('done');
    expect(events.some((event) => event.type === 'picked')).toBe(false);
    expect(events.some((event) => event.type === 'queued')).toBe(false);
    expect(events).toContainEqual({
      type: 'left',
      customerId: customer.id,
      reason: 'out-of-stock',
    });
    expect(customer.basket).toEqual([]);
  });

  it('queue is FIFO in arrival order', () => {
    const state = createInitialState();
    state.reputation = 5; // full pick chance, so the seeded picks succeed
    setStock(state, 'mouse', 8);
    setStock(state, 'cable', 8);
    const first = spawnCustomer(state, createSeededRandom(5), 'mouse');
    tickUntil(state, () => first.phase === 'queued');
    const second = spawnCustomer(state, createSeededRandom(6), 'cable');
    tickUntil(state, () => second.phase === 'queued');
    expect(queuedCustomers(state).map((entry: Customer) => entry.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(queuePosition(state, first.id)).toBe(0);
    expect(queuePosition(state, second.id)).toBe(1);
  });

  it('patience decays only while queued and expiry sends them away', () => {
    const state = createInitialState();
    state.reputation = 5; // full pick chance, so the seeded picks succeed
    setStock(state, 'mouse', 8);
    const customer = spawnCustomer(state, createSeededRandom(8), 'mouse');
    tickUntil(state, () => customer.phase === 'queued');
    const before = customer.patience;
    tickCustomers(state, 2.5, createSeededRandom(9));
    expect(customer.phase).toBe('queued');
    expect(customer.patience).toBeCloseTo(before - 2.5, 5);
    const events = tickUntil(state, () => state.customers.length === 0, createSeededRandom(10));
    expect(events).toContainEqual({
      type: 'left',
      customerId: customer.id,
      reason: 'patience',
    });
  });
});

describe('customer pathing over a simulated day', () => {
  const inside = (p: Point, box: Rect): boolean =>
    p.x > box.minX && p.x < box.maxX && p.z > box.minZ && p.z < box.maxZ;

  interface Visit {
    readonly track: Point[];
    served: boolean;
  }

  /**
   * One 600 s day at 20 ticks/s, spawning like the game loop and serving
   * the queue at random moments so some customers leave on patience.
   * Records every customer's position after each tick.
   */
  function simulateDay(seed: number): Visit[] {
    const state = createInitialState();
    for (const slot of state.shelves) slot.stock = 8;
    state.cash = 5000;
    state.reputation = 5;
    const rng = createSeededRandom(seed);
    const serveRng = createSeededRandom(seed + 1000);
    const visits = new Map<Customer, Visit>();
    let untilSpawn = 5;
    const dt = 0.05;
    for (let t = 0; t < 600; t += dt) {
      untilSpawn -= dt;
      if (untilSpawn <= 0 && state.customers.length < MAX_CUSTOMERS) {
        untilSpawn = 10 + rng() * 8;
        const customer = spawnCustomer(state, rng);
        visits.set(customer, { track: [{ ...customer.position }], served: false });
      }
      tickCustomers(state, dt, rng);
      const front = queuedCustomers(state)[0];
      if (front && serveRng() < 0.004 && checkoutCustomer(state).ok) {
        const visit = visits.get(front);
        if (visit) visit.served = true;
      }
      for (const customer of state.customers) {
        visits.get(customer)?.track.push({ ...customer.position });
      }
    }
    return [...visits.values()];
  }

  const visits = [1, 2, 3].flatMap((seed) => simulateDay(seed));
  const tracks = visits.map((visit) => visit.track);

  it('simulates plenty of customers', () => {
    expect(tracks.length).toBeGreaterThan(60);
  });

  it('never puts a customer inside a shelf or counter footprint', () => {
    const solids = [...SHELF_FOOTPRINTS, TILL_FOOTPRINT, COMPUTER_FOOTPRINT];
    for (const track of tracks) {
      for (const p of track) {
        expect(
          solids.some((box) => inside(p, box)),
          `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`,
        ).toBe(false);
      }
    }
  });

  it('keeps customers out of the staff-only back room and the partition', () => {
    for (const track of tracks) {
      for (const p of track) expect(p.z).toBeLessThan(3.2);
    }
  });

  it('only crosses the shopfront wall through the door', () => {
    for (const track of tracks) {
      for (let i = 1; i < track.length; i++) {
        const a = track[i - 1];
        const b = track[i];
        if (!a || !b) continue;
        if ((a.z + 7) * (b.z + 7) < 0) {
          expect(Math.abs((a.x + b.x) / 2 - SHOPFRONT_DOOR_X)).toBeLessThan(
            SHOPFRONT_DOOR_HALF_WIDTH,
          );
        }
      }
    }
  });

  it('enters and leaves through the shopfront', () => {
    expect(ENTRANCE.z).toBeLessThan(-7);
    for (const track of tracks) expect(track[0]).toEqual(ENTRANCE);
    // Served customers are removed at the till; everyone else walks out.
    const unserved = visits.filter((visit) => !visit.served);
    const walkedOut = unserved.filter(({ track }) => {
      const last = track[track.length - 1];
      return last !== undefined && Math.hypot(last.x - ENTRANCE.x, last.z - ENTRANCE.z) < 0.5;
    });
    expect(unserved.length).toBeGreaterThan(10);
    // Only those still mid-visit when each simulated day ends may remain.
    expect(walkedOut.length).toBeGreaterThanOrEqual(unserved.length - 3 * MAX_CUSTOMERS);
  });
});
