import { CATALOGUE, type Tier } from './catalogue.js';
import type { Customer } from './customers.js';
import type { Point } from './layout.js';

export const STARTING_CASH = 250;
export const STARTING_DAY = 1;
/** Neutral start (#1), which already meets Tier 2's 2.5, so cash gates
 * Tier 2. Progression stays slow through the checkout gains instead (#24):
 * prompt service earns Tier 3's 3.5 around day 4 and Tier 4's 4.5 around
 * day 8-10 (see tests/core/balance.test.ts). */
export const STARTING_REPUTATION = 3;
export const SHELF_CAPACITY = 8;
export const DAY_LENGTH_SECONDS = 600;
/** Balance tuning (#27): £300 every 5 days (a £60/day average, up from
 * #8's £125), charged as a lump sum on rollover into days 6, 11, … At
 * £125 rent never approached daily sales of £500+; now a shop that sinks
 * all its cash into stock the morning rent falls due can miss it, while
 * one that holds back a reserve stays comfortably solvent. */
export const RENT_AMOUNT = 300;
export const RENT_EVERY_DAYS = 5;

/**
 * One distinct floor position per catalogue product, in catalogue order
 * (shelves are created in that order, and `createInitialState` indexes
 * this list by shelf index). Two rows facing south: six along the north
 * wall, five in a second row with an aisle between them. Every product
 * must have its own bay — reusing a position makes several shelves
 * share one interactable spot, so only the first one is ever reachable.
 * Adding a product requires adding a position here.
 */
export const SHELF_POSITIONS: readonly Point[] = [
  { x: -8.5, z: -4.5 },
  { x: -5.1, z: -4.5 },
  { x: -1.7, z: -4.5 },
  { x: 1.7, z: -4.5 },
  { x: 5.1, z: -4.5 },
  { x: 8.5, z: -4.5 },
  { x: -8.5, z: -1.2 },
  { x: -5.1, z: -1.2 },
  { x: -1.7, z: -1.2 },
  { x: 1.7, z: -1.2 },
  { x: 5.1, z: -1.2 },
];

/** Distance south of a shelf's centre where a customer (or player) stands. */
export const SHELF_FRONT_OFFSET = 0.9;

export function shelfPosition(index: number): Point {
  const position = SHELF_POSITIONS[index];
  if (!position) throw new Error(`No shelf position for index ${String(index)}`);
  return position;
}

/** The standing spot in front of the shelf at `index`. */
export function shelfFrontPosition(index: number): Point {
  const position = shelfPosition(index);
  return { x: position.x, z: position.z + SHELF_FRONT_OFFSET };
}

/**
 * One product slot on one shelf. Stock starts at zero; later tickets fill
 * these from crates and deplete them via customer picks.
 */
export interface ShelfSlot {
  readonly id: string;
  readonly shelfId: string;
  readonly productId: string;
  readonly capacity: number;
  stock: number;
}

export interface StorageCrate {
  readonly id: string;
  readonly productId: string;
  quantity: number;
}

export interface GameState {
  cash: number;
  day: number;
  reputation: number;
  /** Player-set sell price per product id, seeded from catalogue defaults. */
  prices: Record<string, number>;
  shelves: ShelfSlot[];
  storage: StorageCrate[];
  carriedCrateId: string | null;
  customers: Customer[];
  /** Sales accumulated on the current day; reset on day rollover (#6). */
  salesTodayAmount: number;
  salesTodayUnits: number;
  /** Seconds elapsed in the current day, from 0 at day start. */
  dayTimeSeconds: number;
  /** Reputation captured when the current day began. */
  dayStartReputation: number;
  /** Set by the rent logic in tickDay when cash falls below zero. */
  bankrupt: boolean;
  /**
   * Tiers earned so far, ascending. Latched (#25): a tier is added the
   * first time its cash+reputation threshold is met and is never removed.
   */
  unlockedTiers: Tier[];
}

export function createInitialState(): GameState {
  const shelves: ShelfSlot[] = [];
  CATALOGUE.forEach((product, index) => {
    shelves.push({
      id: `shelf-${String(index + 1)}`,
      shelfId: `shelf-${String(index + 1)}`,
      productId: product.id,
      capacity: SHELF_CAPACITY,
      stock: 0,
    });
  });
  const prices: Record<string, number> = {};
  for (const product of CATALOGUE) prices[product.id] = product.defaultSellPrice;
  return {
    cash: STARTING_CASH,
    day: STARTING_DAY,
    reputation: STARTING_REPUTATION,
    prices,
    shelves,
    storage: [],
    carriedCrateId: null,
    customers: [],
    salesTodayAmount: 0,
    salesTodayUnits: 0,
    dayTimeSeconds: 0,
    dayStartReputation: STARTING_REPUTATION,
    bankrupt: false,
    unlockedTiers: [1],
  };
}
