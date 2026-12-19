export type Tier = 1 | 2 | 3 | 4;

/** Recognisable product silhouette used when rendering a stocked shelf. */
export type ProductShape = 'mouse' | 'keyboard' | 'cable' | 'headset';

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
];

export function productById(id: string): Product {
  const product = CATALOGUE.find((entry) => entry.id === id);
  if (!product) throw new Error(`Unknown product: ${id}`);
  return product;
}
