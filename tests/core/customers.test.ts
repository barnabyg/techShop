import { describe, expect, it } from 'vitest';
import {
  ENTRANCE,
  MAX_CUSTOMERS,
  createSeededRandom,
  pickOutcome,
  queuePosition,
  queuedCustomers,
  spawnCustomer,
  tickCustomers,
  type Customer,
  type CustomerEvent,
  type RandomSource,
} from '../../src/core/customers.js';
import {
  DAY_LENGTH_SECONDS,
  createInitialState,
  shelfFrontPosition,
  type GameState,
} from '../../src/core/state.js';
import { createSpawnClock, stepSimulation } from '../../src/core/simulation.js';
import { CATALOGUE } from '../../src/core/catalogue.js';
import { checkoutCustomer } from '../../src/core/checkout.js';
import {
  COMPUTER_FOOTPRINT,
  SHELF_FOOTPRINTS,
  SHOPFRONT_DOOR_HALF_WIDTH,
  SHOPFRONT_DOOR_X,
  TILL_FOOTPRINT,
  customerRoute,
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

describe('pickOutcome', () => {
  it('picks at the default price when fully stocked and reputation is top', () => {
    const state = createInitialState();
    state.reputation = 5;
    setStock(state, 'mouse', 8);
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(pickOutcome(state, slot, () => 0.99)).toBe('pick');
  });

  it('is unlikely at a doubled price with a single unit left', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 1);
    state.prices.mouse = 30; // double the £15 default
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(pickOutcome(state, slot, () => 0.5)).not.toBe('pick');
  });

  it('picks less often as reputation falls (#27)', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 8);
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    state.reputation = 5;
    expect(pickOutcome(state, slot, () => 0.6)).toBe('pick');
    state.reputation = 3;
    // A neutral starting shop converts 80% of otherwise-willing buyers.
    expect(pickOutcome(state, slot, () => 0.79)).toBe('pick');
    expect(pickOutcome(state, slot, () => 0.81)).not.toBe('pick');
    state.reputation = 0;
    // At reputation 0 only half of customers who would buy still do.
    expect(pickOutcome(state, slot, () => 0.49)).toBe('pick');
    expect(pickOutcome(state, slot, () => 0.51)).not.toBe('pick');
  });

  it('never picks when out of stock', () => {
    const state = createInitialState();
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(pickOutcome(state, slot, () => 0)).not.toBe('pick');
  });

  it('blames reputation, not a slightly raised price, when reputation is the bigger drag', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 8);
    state.reputation = 0;
    state.prices.mouse = 16.5; // 10% above default: price keeps 88% of demand
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(pickOutcome(state, slot, () => 0.95)).toBe('reputation');
  });

  it('blames price when a steep price is the bigger drag', () => {
    const state = createInitialState();
    setStock(state, 'mouse', 8);
    state.reputation = 5;
    state.prices.mouse = 24; // 60% above default
    const slot = state.shelves[0];
    if (!slot) throw new Error('expected shelf');
    expect(pickOutcome(state, slot, () => 0.95)).toBe('price');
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
      productId: 'headset',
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

describe('customer movement', () => {
  it('keeps walking past route corners within one tick instead of stopping on them', () => {
    const state = createInitialState();
    const customer = spawnCustomer(state, createSeededRandom(3), 'mouse');
    // From the front of the first shelf row to the front of the second:
    // the second row is in the way, so the route turns corners.
    const from = shelfFrontPosition(0);
    const to = shelfFrontPosition(6);
    const route = customerRoute(from, to);
    expect(route.length).toBeGreaterThan(1);
    let length = 0;
    let previous: Point = from;
    for (const point of route) {
      length += Math.hypot(point.x - previous.x, point.z - previous.z);
      previous = point;
    }
    customer.position = { ...from };
    customer.phase = 'browsing';
    customer.waypoints.splice(0, customer.waypoints.length, { ...to });
    customer.waypointIndex = 0;
    customer.pickAttempted = true;
    // Exactly enough time to walk the whole route (plus a hair).
    tickCustomers(state, (length + 0.01) / customer.speed, createSeededRandom(4));
    expect(customer.phase).toBe('toQueue');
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
   * One 600 s day at 20 ticks/s through the game's own frame step
   * (stepSimulation: spawns, movement and reputation rules), serving the
   * queue at random moments so some customers leave on patience. Records
   * every customer's position after each tick.
   */
  function simulateDay(seed: number): Visit[] {
    const state = createInitialState();
    for (const slot of state.shelves) slot.stock = 8;
    state.cash = 5000;
    state.reputation = 5;
    const rng = createSeededRandom(seed);
    const serveRng = createSeededRandom(seed + 1000);
    const clock = createSpawnClock();
    const visits = new Map<Customer, Visit>();
    const dt = 0.05;
    for (let t = 0; t < DAY_LENGTH_SECONDS - dt; t += dt) {
      stepSimulation(state, clock, dt, rng);
      const front = queuedCustomers(state)[0];
      if (front && serveRng() < 0.004 && checkoutCustomer(state).ok) {
        const visit = visits.get(front);
        if (visit) visit.served = true;
      }
      for (const customer of state.customers) {
        const visit = visits.get(customer);
        if (visit) visit.track.push({ ...customer.position });
        else visits.set(customer, { track: [{ ...customer.position }], served: false });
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
    // Collect violations and assert once: an expect per point dominated
    // this file's runtime.
    const violations = tracks
      .flat()
      .filter((p) => solids.some((box) => inside(p, box)))
      .map((p) => `(${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
    expect(violations).toEqual([]);
  });

  it('keeps customers out of the staff-only back room and the partition', () => {
    const violations = tracks.flat().filter((p) => p.z >= 3.2);
    expect(violations).toEqual([]);
  });

  it('only crosses the shopfront wall through the door', () => {
    const crossings: number[] = [];
    for (const track of tracks) {
      for (let i = 1; i < track.length; i++) {
        const a = track[i - 1];
        const b = track[i];
        if (a && b && (a.z + 7) * (b.z + 7) < 0) crossings.push((a.x + b.x) / 2);
      }
    }
    expect(crossings.length).toBeGreaterThan(0);
    const outsideDoor = crossings.filter(
      (x) => Math.abs(x - SHOPFRONT_DOOR_X) >= SHOPFRONT_DOOR_HALF_WIDTH,
    );
    expect(outsideDoor).toEqual([]);
  });

  it('enters and leaves through the shopfront', () => {
    expect(ENTRANCE.z).toBeLessThan(-7);
    // First seen after the spawn frame's step: at most one tick's walk in.
    const farFromEntrance = tracks.filter(
      ([first]) => !first || Math.hypot(first.x - ENTRANCE.x, first.z - ENTRANCE.z) > 0.2,
    );
    expect(farFromEntrance).toEqual([]);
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

describe('multi-item baskets (#28)', () => {
  it('a customer can pick from browsed shelves and leave with several items', () => {
    const state = createInitialState();
    for (const slot of state.shelves) slot.stock = 8;
    // Always-low rolls: every browse shelf passes the impulse and pick checks.
    const rng: RandomSource = () => 0.01;
    const customer = spawnCustomer(state, rng, 'cable');
    const browsed = customer.waypoints
      .map((waypoint) => waypoint.shelfId)
      .filter((id): id is string => id !== undefined && id !== 'shelf-3');
    expect(browsed.length).toBeGreaterThanOrEqual(1);
    const events = tickUntil(state, () => customer.phase === 'queued', rng);
    const units = customer.basket.reduce((sum, item) => sum + item.quantity, 0);
    expect(units).toBeGreaterThan(1);
    expect(units).toBe(1 + browsed.length);
    expect(events.filter((event) => event.type === 'picked')).toHaveLength(units);
    for (const item of customer.basket) {
      expect(stockOf(state, item.productId)).toBe(8 - item.quantity);
    }
    const sale = checkoutCustomer(state);
    expect(sale.ok && sale.value.units).toBe(units);
  });

  it('browsed shelves obey stock: an empty browse shelf is never picked', () => {
    const state = createInitialState();
    setStock(state, 'cable', 8);
    const rng: RandomSource = () => 0.01;
    const customer = spawnCustomer(state, rng, 'cable');
    tickUntil(state, () => customer.phase === 'queued', rng);
    expect(customer.basket).toEqual([{ productId: 'cable', quantity: 1 }]);
  });

  it('a customer with impulse items still queues when the wanted item is out of stock', () => {
    const state = createInitialState();
    for (const slot of state.shelves) slot.stock = 8;
    setStock(state, 'cable', 0);
    const rng: RandomSource = () => 0.01;
    const customer = spawnCustomer(state, rng, 'cable');
    const events = tickUntil(state, () => customer.phase === 'queued', rng);
    expect(customer.phase).toBe('queued');
    expect(customer.basket.length).toBeGreaterThan(0);
    expect(events.some((event) => event.type === 'left')).toBe(false);
  });
});

describe('departure reasons (#28)', () => {
  function departWith(
    stock: number,
    priceMultiplier: number,
    roll: number,
    reputation = 5,
  ): CustomerEvent[] {
    const state = createInitialState();
    state.reputation = reputation;
    setStock(state, 'cable', stock);
    const cable = CATALOGUE.find((product) => product.id === 'cable');
    if (!cable) throw new Error('missing cable');
    state.prices.cable = cable.defaultSellPrice * priceMultiplier;
    // Browse shelves are empty, so the only meaningful roll is the wanted pick.
    const customer = spawnCustomer(state, createSeededRandom(1), 'cable');
    return tickUntil(
      state,
      () => customer.phase === 'leaving',
      () => roll,
    );
  }

  it('reports out-of-stock with the product when the shelf is empty', () => {
    expect(departWith(0, 1, 0.01)).toContainEqual(
      expect.objectContaining({ type: 'left', reason: 'out-of-stock', productId: 'cable' }),
    );
  });

  it('reports low-stock when the price is fair but the shelf is nearly empty', () => {
    // Default price: price factor 1, 1/8 stock gives pick chance 0.475.
    expect(departWith(1, 1, 0.9)).toContainEqual(
      expect.objectContaining({ type: 'left', reason: 'low-stock', productId: 'cable' }),
    );
  });

  it('reports reputation when a full, fairly priced shelf still fails', () => {
    // Reputation 1: factor 0.5 + 0.5 * 0.2 = 0.6.
    expect(departWith(8, 1, 0.9, 1)).toContainEqual(
      expect.objectContaining({ type: 'left', reason: 'reputation', productId: 'cable' }),
    );
  });

  it('reports price when a full shelf is overpriced', () => {
    // 1.5x default: price factor 0.4 at full stock.
    expect(departWith(8, 1.5, 0.9)).toContainEqual(
      expect.objectContaining({ type: 'left', reason: 'price', productId: 'cable' }),
    );
  });
});
