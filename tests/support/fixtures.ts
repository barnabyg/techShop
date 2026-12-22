import type { Customer } from '../../src/core/customers.js';

/**
 * A typed customer fixture for Vitest and Playwright (#24). Defaults are a
 * patient, browsing customer at the shop centre with an empty basket;
 * override what the test is about. Type-only imports keep it usable from
 * the e2e specs, which pass the plain object into the page.
 */
export function makeCustomer(overrides: Partial<Customer> & Pick<Customer, 'id'>): Customer {
  return {
    phase: 'browsing',
    wantedProductId: 'mouse',
    basket: [],
    position: { x: 0, z: 0 },
    facing: 0,
    speed: 1.2,
    patience: 30,
    maxPatience: 30,
    waypoints: [],
    waypointIndex: 0,
    pickAttempted: false,
    queueIndex: 0,
    ...overrides,
  };
}
