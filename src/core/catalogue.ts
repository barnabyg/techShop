export type Tier = 1 | 2 | 3 | 4;

/** Recognisable product silhouette used when rendering a stocked shelf. */
export type ProductShape =
  | 'mouse'
  | 'keyboard'
  | 'cable'
  | 'headset'
  | 'gpu'
  | 'cpu'
  | 'ram'
  | 'laptop'
  | 'phone'
  | 'console'
  | 'monitor';

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly tier: Tier;
  readonly wholesaleCost: number;
  readonly defaultSellPrice: number;
  readonly shape: ProductShape;
}

export interface TierInfo {
  readonly tier: Tier;
  readonly label: string;
  /** Cash and reputation both required to unlock; null for the starting tier. */
  readonly unlock: { readonly cash: number; readonly reputation: number } | null;
}

export const TIERS: readonly TierInfo[] = [
  { tier: 1, label: 'Peripherals', unlock: null },
  { tier: 2, label: 'Components', unlock: { cash: 500, reputation: 2.5 } },
  { tier: 3, label: 'Laptops & phones', unlock: { cash: 1500, reputation: 3.5 } },
  { tier: 4, label: 'Consoles & high-end', unlock: { cash: 4000, reputation: 4.5 } },
];

export const CATALOGUE: readonly Product[] = [
  {
    id: 'mouse',
    name: 'Wireless Mouse',
    tier: 1,
    wholesaleCost: 8,
    defaultSellPrice: 15,
    shape: 'mouse',
  },
  {
    id: 'keyboard',
    name: 'Mechanical Keyboard',
    tier: 1,
    wholesaleCost: 18,
    defaultSellPrice: 32,
    shape: 'keyboard',
  },
  {
    id: 'cable',
    name: 'USB-C Cable',
    tier: 1,
    wholesaleCost: 3,
    defaultSellPrice: 7,
    shape: 'cable',
  },
  {
    id: 'headset',
    name: 'Stereo Headset',
    tier: 1,
    wholesaleCost: 25,
    defaultSellPrice: 48,
    shape: 'headset',
  },
  {
    id: 'gpu',
    name: 'Graphics Card',
    tier: 2,
    wholesaleCost: 180,
    defaultSellPrice: 340,
    shape: 'gpu',
  },
  {
    id: 'cpu',
    name: 'Desktop CPU',
    tier: 2,
    wholesaleCost: 120,
    defaultSellPrice: 220,
    shape: 'cpu',
  },
  {
    id: 'ram',
    name: 'Memory Kit',
    tier: 2,
    wholesaleCost: 45,
    defaultSellPrice: 85,
    shape: 'ram',
  },
  {
    id: 'laptop',
    name: 'Laptop',
    tier: 3,
    wholesaleCost: 900,
    defaultSellPrice: 1650,
    shape: 'laptop',
  },
  {
    id: 'phone',
    name: 'Smartphone',
    tier: 3,
    wholesaleCost: 450,
    defaultSellPrice: 830,
    shape: 'phone',
  },
  {
    id: 'console',
    name: 'Games Console',
    tier: 4,
    wholesaleCost: 500,
    defaultSellPrice: 1400,
    shape: 'console',
  },
  {
    id: 'monitor',
    name: 'High-End Monitor',
    tier: 4,
    wholesaleCost: 550,
    defaultSellPrice: 1450,
    shape: 'monitor',
  },
];

/**
 * What tier unlocks are judged on: live cash/reputation, plus the tiers
 * already earned. Unlocks are latched (#25) — once a threshold is met the
 * tier stays unlocked even when spending or bad service later drops cash
 * or reputation below it — so `unlocked` is the persistent record.
 */
export interface TierUnlockState {
  readonly cash: number;
  readonly reputation: number;
  readonly unlockedTiers?: readonly Tier[];
}

/** Whether current cash AND reputation meet the tier's threshold from TIERS. */
export function meetsTierThreshold(
  state: Pick<TierUnlockState, 'cash' | 'reputation'>,
  tier: Tier,
): boolean {
  const info = TIERS.find((entry) => entry.tier === tier);
  if (!info || info.unlock === null) return true;
  return state.cash >= info.unlock.cash && state.reputation >= info.unlock.reputation;
}

/**
 * Tier 1 is always unlocked. A higher tier is unlocked once it has been
 * latched, or while its threshold is met right now (so a threshold reached
 * between latch points still counts). Lives here (not in day.ts) so
 * customers.ts and day.ts can both import it without a cycle.
 */
export function isTierUnlocked(state: TierUnlockState, tier: Tier): boolean {
  if (state.unlockedTiers?.includes(tier)) return true;
  return meetsTierThreshold(state, tier);
}

export function unlockedTiers(state: TierUnlockState): Tier[] {
  return TIERS.filter((entry) => isTierUnlocked(state, entry.tier)).map((entry) => entry.tier);
}

/**
 * Record every tier whose threshold is met now, so it stays unlocked.
 * Call wherever cash or reputation may have crossed a threshold before it
 * can fall again: each day tick, after checkout and before an order spends
 * cash. Returns the tiers newly latched by this call.
 */
export function latchTierUnlocks(state: {
  cash: number;
  reputation: number;
  unlockedTiers: Tier[];
}): Tier[] {
  const latched: Tier[] = [];
  for (const entry of TIERS) {
    if (state.unlockedTiers.includes(entry.tier)) continue;
    if (!meetsTierThreshold(state, entry.tier)) continue;
    state.unlockedTiers.push(entry.tier);
    latched.push(entry.tier);
  }
  if (latched.length > 0) state.unlockedTiers.sort((a, b) => a - b);
  return latched;
}

/** The player's sell price for a product, or its default when unset. */
export function sellPrice(
  state: { readonly prices: Readonly<Record<string, number>> },
  productId: string,
): number {
  return state.prices[productId] ?? productById(productId).defaultSellPrice;
}

export function productById(id: string): Product {
  const product = CATALOGUE.find((entry) => entry.id === id);
  if (!product) throw new Error(`Unknown product: ${id}`);
  return product;
}
