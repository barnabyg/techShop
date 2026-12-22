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

/** Whether current cash AND reputation meet the tier's threshold from TIERS. */
export function meetsTierThreshold(
  state: { readonly cash: number; readonly reputation: number },
  tier: Tier,
): boolean {
  const info = TIERS.find((entry) => entry.tier === tier);
  if (!info || info.unlock === null) return true;
  return state.cash >= info.unlock.cash && state.reputation >= info.unlock.reputation;
}

/** The persistent record of earned tiers (GameState.unlockedTiers). */
export interface TierUnlockState {
  readonly unlockedTiers: readonly Tier[];
}

/**
 * Tier 1 is always unlocked; a higher tier once it has been latched.
 * Unlocks are latched (#25): once a threshold is met the tier stays
 * unlocked even when spending or bad service later drops cash or
 * reputation below it.
 */
export function isTierUnlocked(state: TierUnlockState, tier: Tier): boolean {
  return tier === 1 || state.unlockedTiers.includes(tier);
}

export function unlockedTiers(state: TierUnlockState): Tier[] {
  return TIERS.filter((entry) => isTierUnlocked(state, entry.tier)).map((entry) => entry.tier);
}

/**
 * Record every tier whose threshold is met now, so it stays unlocked.
 * The single latch point is checkoutCustomer: a sale is the only way cash
 * or reputation ever rises, so a threshold can only be crossed there.
 * Returns the tiers newly latched by this call.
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
