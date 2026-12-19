import { CATALOGUE } from './catalogue.js';
import type { Customer } from './customers.js';

export const STARTING_CASH = 250;
export const STARTING_DAY = 1;
export const STARTING_REPUTATION = 3;
export const SHELF_CAPACITY = 8;
export const DAY_LENGTH_SECONDS = 600;
/** Balance tuning (#8): £25/day, up from £20, so an empty shop bleeds
 * visibly and rent is a real constraint on rapid expansion. */
export const RENT_AMOUNT = 125;
export const RENT_EVERY_DAYS = 5;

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
  };
}
