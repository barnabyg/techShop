import { CATALOGUE, isTierUnlocked, productById, sellPrice } from './catalogue.js';
import {
  customerCanWalkStraight,
  customerRoute,
  SHOPFRONT_DOOR_X,
  SHOPFRONT_DOORWAY,
  type Point,
} from './layout.js';
import { shelfFrontPosition, type GameState, type ShelfSlot } from './state.js';

export const MAX_CUSTOMERS = 4;
/** Balance tuning (#8): first customer arrives quickly, later spawns are
 * spaced out so a day holds roughly 40 arrivals instead of 50+. */
export const FIRST_SPAWN_SECONDS = 5;
export const SPAWN_INTERVAL_MIN_SECONDS = 10;
export const SPAWN_INTERVAL_MAX_SECONDS = 18;
/** Balance tuning (#27, softened in #24): pick chance scales from this
 * fraction at reputation 0 up to 1 at reputation 5, so a shop whose
 * reputation collapses (neglected shelves, walk-outs) also loses sales,
 * instead of reputation only gating tiers. A neutral starting shop (3)
 * converts 80% of otherwise-willing buyers. */
export const REPUTATION_PICK_FLOOR = 0.5;
/**
 * Customers arrive and leave through the shopfront door in the north wall
 * (#26): they spawn on the street just outside it and step through to
 * DOORWAY. The back room (z > 3.5) is staff only.
 */
export const ENTRANCE: Point = { x: SHOPFRONT_DOOR_X, z: -7.6 };
export const DOORWAY: Point = SHOPFRONT_DOORWAY;
export const QUEUE_SPOTS: readonly Point[] = [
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

export interface Waypoint extends Point {
  readonly shelfId?: string;
  /** A shelf the customer only browses: they may impulse-pick there (#28). */
  readonly browse?: boolean;
}

/**
 * Chance a customer considers buying from a shelf they are only browsing
 * (#28). The ordinary price and stock rules then still apply, so basket
 * sizes vary without bypassing pricing.
 */
export const IMPULSE_PICK_CHANCE = 0.3;

/** Why a pick attempt failed, or `pick` when it succeeded. */
export type PickOutcome = 'pick' | 'out-of-stock' | 'price' | 'low-stock' | 'reputation';
export type DepartureReason = Exclude<PickOutcome, 'pick'> | 'patience';

export interface Customer {
  readonly id: string;
  phase: CustomerPhase;
  readonly wantedProductId: string;
  readonly basket: BasketItem[];
  position: Point;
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
      readonly reason: DepartureReason;
      /** The wanted product, for stock and price walk-outs. */
      readonly productId?: string;
    }
  | {
      /** Missed the wanted product but queues anyway with impulse items (#24). */
      readonly type: 'missed';
      readonly customerId: string;
      readonly reason: Exclude<PickOutcome, 'pick'>;
      readonly productId: string;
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

/** Pick chance lost per unit of price ratio above the default sell price. */
export const PRICE_DEMAND_SLOPE = 1.2;
/** Pick-chance multiplier never falls below this, however high the price. */
export const PRICE_DEMAND_FLOOR = 0.05;

/**
 * Price multiplier on pick chance: 1 at or below the default sell price,
 * falling PRICE_DEMAND_SLOPE per unit of price ratio above it, floored at
 * PRICE_DEMAND_FLOOR.
 */
export function priceDemandFactor(state: GameState, productId: string): number {
  const ratio = sellPrice(state, productId) / productById(productId).defaultSellPrice;
  return Math.max(PRICE_DEMAND_FLOOR, Math.min(1, 1 - (ratio - 1) * PRICE_DEMAND_SLOPE));
}

/** Reputation multiplier on pick chance: REPUTATION_PICK_FLOOR at 0, 1 at 5. */
export function reputationDemandFactor(state: Pick<GameState, 'reputation'>): number {
  return REPUTATION_PICK_FLOOR + (1 - REPUTATION_PICK_FLOOR) * (state.reputation / 5);
}

/**
 * One pick roll, classified (#28). A failed roll that would have succeeded
 * on a full shelf is blamed on low stock; otherwise on the larger drag of
 * price and the shop's reputation (#27). Uses exactly one rng draw when in stock.
 */
export function pickOutcome(state: GameState, slot: ShelfSlot, rng: RandomSource): PickOutcome {
  if (slot.stock <= 0) return 'out-of-stock';
  const priceFactor = priceDemandFactor(state, slot.productId);
  const stockFactor = 0.4 + 0.6 * (slot.stock / slot.capacity);
  const reputationFactor = reputationDemandFactor(state);
  const roll = rng();
  if (roll < priceFactor * stockFactor * reputationFactor) return 'pick';
  // A full shelf would have sold: blame low stock. Otherwise blame whichever
  // of price and reputation cut demand the most.
  if (roll < priceFactor * reputationFactor) return 'low-stock';
  return priceFactor < reputationFactor ? 'price' : 'reputation';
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
    const slot = state.shelves[index];
    if (!slot) continue;
    waypoints.push({ ...shelfFrontPosition(index), shelfId: slot.id, browse: true });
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

function queueSpotFor(customer: Customer): Point {
  return (
    QUEUE_SPOTS[Math.min(customer.queueIndex, QUEUE_SPOTS.length - 1)] ??
    QUEUE_SPOTS[0] ?? { x: -7.6, z: 2.9 }
  );
}

function currentTarget(customer: Customer): Point | null {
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
    // Walk around shelves, counters and walls via the aisle waypoints.
    if (!walkRoute(customer, routeFor(customer, target), customer.speed * dt)) {
      continue;
    }
    if (customer.phase === 'entering' || customer.phase === 'browsing') {
      const waypoint = customer.waypoints[customer.waypointIndex];
      const isWantedShelf =
        waypoint?.shelfId !== undefined &&
        state.shelves.find((slot) => slot.id === waypoint.shelfId)?.productId ===
          customer.wantedProductId;
      if (isWantedShelf && !customer.pickAttempted) {
        attemptPickWithRng(state, customer, rng, events);
      } else if (customer.waypointIndex < customer.waypoints.length - 1) {
        if (waypoint?.browse === true) attemptImpulsePick(state, customer, waypoint, rng, events);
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
  }
  // Keep the queue FIFO and compact: reassign slots in arrival order.
  queuedCustomers(state).forEach((customer, index) => {
    customer.queueIndex = index;
  });
  state.customers = state.customers.filter((customer) => customer.phase !== 'done');
  return events;
}

/** The rest of each customer's current route, keyed by the target it leads to. */
const ROUTES = new WeakMap<Customer, { readonly target: Point; readonly points: Point[] }>();

/**
 * The remaining route to `target`, planned once per target instead of
 * every frame (planning costs hundreds of segment clips plus a Dijkstra).
 * Replanned when the target changes, or when the next point is no longer
 * in straight view (the customer was moved, e.g. by a test fixture).
 */
function routeFor(customer: Customer, target: Point): Point[] {
  const cached = ROUTES.get(customer);
  if (cached?.target.x === target.x && cached.target.z === target.z) {
    const next = cached.points[0];
    const stillValid = next
      ? customerCanWalkStraight(customer.position, next)
      : customer.position.x === target.x && customer.position.z === target.z;
    if (stillValid) return cached.points;
  }
  const points = customerRoute(customer.position, target);
  ROUTES.set(customer, { target: { x: target.x, z: target.z }, points });
  return points;
}

/** Customers snap onto their final target once this close to it. */
const ARRIVAL_RADIUS = 0.3;

/**
 * Walk up to `step` metres along `route` (ending at the target), carrying
 * what is left of the step past each corner so turns cost no time.
 * Reached points are removed from `route`. Returns true once the customer
 * stands on the target.
 */
function walkRoute(customer: Customer, route: Point[], step: number): boolean {
  let remaining = step;
  for (let point = route[0]; point; point = route[0]) {
    const dx = point.x - customer.position.x;
    const dz = point.z - customer.position.z;
    const distance = Math.hypot(dx, dz);
    const isTarget = route.length === 1;
    if (distance > 0) customer.facing = Math.atan2(dx, dz);
    if (distance > remaining && !(isTarget && distance <= ARRIVAL_RADIUS)) {
      customer.position = {
        x: customer.position.x + (dx / distance) * remaining,
        z: customer.position.z + (dz / distance) * remaining,
      };
      return false;
    }
    customer.position = { x: point.x, z: point.z };
    remaining -= distance;
    route.shift();
  }
  return true;
}

function attemptPickWithRng(
  state: GameState,
  customer: Customer,
  rng: RandomSource,
  events: CustomerEvent[],
): void {
  customer.pickAttempted = true;
  const slot = state.shelves.find((entry) => entry.productId === customer.wantedProductId);
  const outcome = slot ? pickOutcome(state, slot, rng) : 'out-of-stock';
  if (outcome === 'pick') {
    // pickOutcome only runs (and so only returns 'pick') when slot exists.
    if (slot) {
      takeUnit(customer, slot);
      events.push({ type: 'picked', customerId: customer.id, productId: slot.productId });
    }
  } else if (customer.basket.length === 0) {
    customer.phase = 'leaving';
    events.push({
      type: 'left',
      customerId: customer.id,
      reason: outcome,
      productId: customer.wantedProductId,
    });
    return;
  } else {
    events.push({
      type: 'missed',
      customerId: customer.id,
      reason: outcome,
      productId: customer.wantedProductId,
    });
  }
  // Missing the wanted item with impulse items in hand: still pay for those.
  customer.queueIndex = state.customers.filter(
    (entry) => entry.phase === 'queued' || entry.phase === 'toQueue',
  ).length;
  customer.phase = 'toQueue';
}

function takeUnit(customer: Customer, slot: ShelfSlot): void {
  slot.stock -= 1;
  const line = customer.basket.find((item) => item.productId === slot.productId);
  if (line) line.quantity += 1;
  else customer.basket.push({ productId: slot.productId, quantity: 1 });
}

/** Optional pick at a browsed shelf; failure is silent (they keep browsing). */
function attemptImpulsePick(
  state: GameState,
  customer: Customer,
  waypoint: Waypoint,
  rng: RandomSource,
  events: CustomerEvent[],
): void {
  const slot = state.shelves.find((entry) => entry.id === waypoint.shelfId);
  if (!slot || slot.stock <= 0) return;
  if (rng() >= IMPULSE_PICK_CHANCE) return;
  if (pickOutcome(state, slot, rng) !== 'pick') return;
  takeUnit(customer, slot);
  events.push({ type: 'picked', customerId: customer.id, productId: slot.productId });
}
