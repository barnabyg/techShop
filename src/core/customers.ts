import { CATALOGUE, isTierUnlocked, productById } from './catalogue.js';
import { customerRoute, SHOPFRONT_DOOR_X } from './layout.js';
import { shelfFrontPosition, type GameState, type ShelfSlot } from './state.js';

export const MAX_CUSTOMERS = 4;
/** Balance tuning (#8): first customer arrives quickly, later spawns are
 * spaced out so a day holds roughly 40 arrivals instead of 50+. */
export const FIRST_SPAWN_SECONDS = 5;
export const SPAWN_INTERVAL_MIN_SECONDS = 10;
export const SPAWN_INTERVAL_MAX_SECONDS = 18;
/** Balance tuning (#27): pick chance scales from this fraction at
 * reputation 0 up to 1 at reputation 5, so a shop whose reputation
 * collapses (neglected shelves, walk-outs) also loses sales and can miss
 * rent, instead of reputation only gating tiers. */
export const REPUTATION_PICK_FLOOR = 0.25;
/**
 * Customers arrive and leave through the shopfront door in the north wall
 * (#26): they spawn on the street just outside it and step through to
 * DOORWAY. The back room (z > 3.5) is staff only.
 */
export const ENTRANCE = { x: SHOPFRONT_DOOR_X, z: -7.6 } as const;
export const DOORWAY = { x: SHOPFRONT_DOOR_X, z: -6.4 } as const;
export const QUEUE_SPOTS: readonly { readonly x: number; readonly z: number }[] = [
  { x: -7.6, z: 2.9 },
  { x: -6.5, z: 2.9 },
  { x: -5.4, z: 2.9 },
  { x: -4.3, z: 2.9 },
];

export type CustomerPhase = 'entering' | 'browsing' | 'toQueue' | 'queued' | 'leaving' | 'done';

export interface BasketItem {
  readonly productId: string;
  quantity: number;
}

export interface Waypoint {
  readonly x: number;
  readonly z: number;
  readonly shelfId?: string;
}

export interface Customer {
  readonly id: string;
  phase: CustomerPhase;
  readonly wantedProductId: string;
  readonly basket: BasketItem[];
  position: { x: number; z: number };
  facing: number;
  readonly speed: number;
  patience: number;
  readonly maxPatience: number;
  readonly waypoints: Waypoint[];
  waypointIndex: number;
  pickAttempted: boolean;
  queueIndex: number;
}

export type RandomSource = () => number;

/** Deterministic PRNG (mulberry32) for headless tests and reproducible runs. */
export function createSeededRandom(seed: number): RandomSource {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type CustomerEvent =
  | { readonly type: 'picked'; readonly customerId: string; readonly productId: string }
  | { readonly type: 'queued'; readonly customerId: string }
  | {
      readonly type: 'left';
      readonly customerId: string;
      readonly reason: 'out-of-stock' | 'price' | 'patience';
    };

function nextCustomerId(state: GameState): string {
  let max = 0;
  for (const customer of state.customers) {
    const match = /(\d+)$/.exec(customer.id);
    if (match?.[1] !== undefined) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return `customer-${String(max + 1)}`;
}

/**
 * Whether a customer picks from this shelf: out of stock never picks,
 * expensive items are less likely, plentiful stock is more likely.
 */
export function decidePick(state: GameState, slot: ShelfSlot, rng: RandomSource): boolean {
  if (slot.stock <= 0) return false;
  const product = productById(slot.productId);
  const current = state.prices[product.id] ?? product.defaultSellPrice;
  const ratio = current / product.defaultSellPrice;
  const priceFactor = Math.max(0.05, Math.min(1, 1 - (ratio - 1) * 1.2));
  const stockFactor = 0.4 + 0.6 * (slot.stock / slot.capacity);
  const reputationFactor =
    REPUTATION_PICK_FLOOR + (1 - REPUTATION_PICK_FLOOR) * (state.reputation / 5);
  return rng() < priceFactor * stockFactor * reputationFactor;
}

export function spawnCustomer(
  state: GameState,
  rng: RandomSource,
  wantedProductId?: string,
): Customer {
  let wanted: (typeof CATALOGUE)[number];
  if (wantedProductId !== undefined) {
    const explicit = CATALOGUE.find((product) => product.id === wantedProductId);
    if (!explicit) throw new Error(`Unknown product: ${wantedProductId}`);
    wanted = explicit;
  } else {
    // Random spawns only want products from unlocked tiers.
    const available = CATALOGUE.filter((product) => isTierUnlocked(state, product.tier));
    const picked = available[Math.floor(rng() * available.length)];
    if (!picked) throw new Error('Catalogue is empty');
    wanted = picked;
  }
  const wantedShelf = state.shelves.find((slot) => slot.productId === wanted.id);
  if (!wantedShelf) throw new Error(`No shelf for ${wanted.id}`);

  const otherIndices = state.shelves
    .map((slot, index) => ({ slot, index }))
    .filter((entry) => entry.slot.id !== wantedShelf.id)
    .map((entry) => entry.index);
  for (let i = otherIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const current = otherIndices[i];
    const swap = otherIndices[j];
    if (current !== undefined && swap !== undefined) {
      otherIndices[i] = swap;
      otherIndices[j] = current;
    }
  }
  const browseCount = 1 + Math.floor(rng() * 2); // 1-2 other shelves
  const waypoints: Waypoint[] = [{ ...DOORWAY }];
  for (const index of otherIndices.slice(0, browseCount)) {
    waypoints.push({ ...shelfFrontPosition(index) });
  }
  waypoints.push({
    ...shelfFrontPosition(state.shelves.indexOf(wantedShelf)),
    shelfId: wantedShelf.id,
  });

  // Balance tuning (#8): tighter patience window (25-50s) so a backed-up
  // queue genuinely risks walk-aways instead of being an idle buffer.
  const patience = 25 + rng() * 25;
  const customer: Customer = {
    id: nextCustomerId(state),
    phase: 'entering',
    wantedProductId: wanted.id,
    basket: [],
    position: { ...ENTRANCE },
    facing: 0, // walking in from the street, towards +z
    speed: 0.9 + rng() * 0.5,
    patience,
    maxPatience: patience,
    waypoints,
    waypointIndex: 0,
    pickAttempted: false,
    queueIndex: 0,
  };
  state.customers.push(customer);
  return customer;
}

export function queuedCustomers(state: GameState): Customer[] {
  return state.customers.filter((customer) => customer.phase === 'queued');
}

export function queuePosition(state: GameState, customerId: string): number | null {
  const index = queuedCustomers(state).findIndex((customer) => customer.id === customerId);
  return index === -1 ? null : index;
}

function queueSpotFor(customer: Customer): { x: number; z: number } {
  return (
    QUEUE_SPOTS[Math.min(customer.queueIndex, QUEUE_SPOTS.length - 1)] ??
    QUEUE_SPOTS[0] ?? { x: -7.6, z: 2.9 }
  );
}

function currentTarget(customer: Customer): { x: number; z: number } | null {
  switch (customer.phase) {
    case 'entering':
    case 'browsing': {
      const waypoint = customer.waypoints[customer.waypointIndex];
      return waypoint ? { x: waypoint.x, z: waypoint.z } : null;
    }
    case 'toQueue':
    case 'queued':
      return queueSpotFor(customer);
    case 'leaving':
      return { ...ENTRANCE };
    case 'done':
      return null;
  }
}

/**
 * Advance every customer by dt seconds. Patience decays only while queued.
 * The injected rng drives price/stock pick decisions.
 */
export function tickCustomers(state: GameState, dt: number, rng: RandomSource): CustomerEvent[] {
  const events: CustomerEvent[] = [];
  if (dt <= 0) return events;
  for (const customer of state.customers) {
    if (customer.phase === 'queued') {
      customer.patience -= dt;
      if (customer.patience <= 0) {
        customer.patience = 0;
        customer.phase = 'leaving';
        events.push({ type: 'left', customerId: customer.id, reason: 'patience' });
        continue;
      }
    }
    if (customer.phase === 'done') continue;
    const target = currentTarget(customer);
    if (!target) {
      customer.phase = 'done';
      continue;
    }
    const step = customer.speed * dt;
    // Walk around shelves, counters and walls via the aisle waypoints.
    const route = customerRoute(customer.position, target);
    const next = route[0] ?? target;
    if (route.length > 1) {
      moveTowards(customer, next, step);
      continue;
    }
    const dx = target.x - customer.position.x;
    const dz = target.z - customer.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= Math.max(step, 0.3)) {
      customer.position = { x: target.x, z: target.z };
      if (customer.phase === 'entering' || customer.phase === 'browsing') {
        const waypoint = customer.waypoints[customer.waypointIndex];
        const isWantedShelf =
          waypoint?.shelfId !== undefined &&
          state.shelves.find((slot) => slot.id === waypoint.shelfId)?.productId ===
            customer.wantedProductId;
        if (isWantedShelf && !customer.pickAttempted) {
          attemptPickWithRng(state, customer, rng, events);
        } else if (customer.waypointIndex < customer.waypoints.length - 1) {
          customer.waypointIndex += 1;
          if (customer.phase === 'entering') customer.phase = 'browsing';
        } else if (!customer.pickAttempted) {
          // Last waypoint without a matching shelf marker: still attempt once.
          attemptPickWithRng(state, customer, rng, events);
        } else {
          customer.phase = 'toQueue';
        }
      } else if (customer.phase === 'toQueue') {
        customer.phase = 'queued';
        events.push({ type: 'queued', customerId: customer.id });
      } else if (customer.phase === 'leaving') {
        customer.phase = 'done';
      }
    } else {
      customer.position = {
        x: customer.position.x + (dx / distance) * step,
        z: customer.position.z + (dz / distance) * step,
      };
      customer.facing = Math.atan2(dx, dz);
    }
  }
  // Keep the queue FIFO and compact: reassign slots in arrival order.
  queuedCustomers(state).forEach((customer, index) => {
    customer.queueIndex = index;
  });
  state.customers = state.customers.filter((customer) => customer.phase !== 'done');
  return events;
}

/** Step towards an intermediate route point, stopping on it rather than overshooting. */
function moveTowards(customer: Customer, point: { x: number; z: number }, step: number): void {
  const dx = point.x - customer.position.x;
  const dz = point.z - customer.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance <= step) {
    customer.position = { x: point.x, z: point.z };
  } else {
    customer.position = {
      x: customer.position.x + (dx / distance) * step,
      z: customer.position.z + (dz / distance) * step,
    };
  }
  if (distance > 0) customer.facing = Math.atan2(dx, dz);
}

function attemptPickWithRng(
  state: GameState,
  customer: Customer,
  rng: RandomSource,
  events: CustomerEvent[],
): void {
  customer.pickAttempted = true;
  const slot = state.shelves.find((entry) => entry.productId === customer.wantedProductId);
  if (!slot || slot.stock <= 0) {
    customer.phase = 'leaving';
    events.push({ type: 'left', customerId: customer.id, reason: 'out-of-stock' });
    return;
  }
  if (!decidePick(state, slot, rng)) {
    customer.phase = 'leaving';
    events.push({ type: 'left', customerId: customer.id, reason: 'price' });
    return;
  }
  slot.stock -= 1;
  customer.basket.push({ productId: slot.productId, quantity: 1 });
  customer.queueIndex = state.customers.filter(
    (entry) => entry.phase === 'queued' || entry.phase === 'toQueue',
  ).length;
  customer.phase = 'toQueue';
  events.push({ type: 'picked', customerId: customer.id, productId: slot.productId });
}
