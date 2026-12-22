import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createInitialState, type GameState } from '../../src/core/state.js';
import { installFakeDom } from '../support/fakeDom.js';
import { makeCustomer } from '../support/fixtures.js';
import { ResourceTracker, growthOver } from '../support/resources.js';

/**
 * Resource budgets (#30, ADR-0001): customer visuals and shelf refreshes
 * must not grow GPU memory over a session. Run headless against a plain
 * THREE.Scene, counting created-minus-disposed geometries and textures
 * (what renderer.info.memory reports) and asserting no growth after a
 * warm-up round rather than exact counts.
 */

type ShopModule = typeof import('../../src/render/shop.js');
type CustomersModule = typeof import('../../src/render/customers.js');
let shop: ShopModule;
let customers: CustomersModule;

beforeAll(async () => {
  // The render modules draw canvas textures at import time.
  installFakeDom();
  shop = await import('../../src/render/shop.js');
  customers = await import('../../src/render/customers.js');
});

afterAll(() => {
  vi.unstubAllGlobals();
});

/** A batch of queued customers whose patience runs out over the frames. */
function runCustomerBatch(
  state: GameState,
  renderer: InstanceType<CustomersModule['CustomerRenderer']>,
  scene: THREE.Scene,
  tracker: ResourceTracker,
  batch: number,
): void {
  for (let i = 0; i < 6; i += 1) {
    state.customers.push(
      makeCustomer({
        id: `batch-${String(batch)}-${String(i)}`,
        phase: 'queued',
        position: { x: -7.6 + (i % 3) * 0.8, z: 2.9 - Math.floor(i / 3) * 0.8 },
        patience: 2.4 + i * 0.3,
        pickAttempted: true,
        queueIndex: i,
      }),
    );
  }
  // A frame per half second: each queued customer's patience sprite is
  // redrawn several times, and some leave the queue (phase change) first.
  for (let frame = 0; frame < 10; frame += 1) {
    for (const customer of state.customers) {
      customer.patience -= 0.5;
      if (frame === 5 && customer.queueIndex % 2 === 0) customer.phase = 'leaving';
    }
    renderer.update(state);
    tracker.observe(scene);
  }
  state.customers = [];
  renderer.update(state);
  tracker.observe(scene);
}

describe('resource budgets (#30)', () => {
  it('customer visuals do not grow geometries or textures across batches', () => {
    const scene = new THREE.Scene();
    const renderer = new customers.CustomerRenderer(scene);
    const tracker = new ResourceTracker();
    const state = createInitialState();
    const rounds = [0, 1, 2, 3].map((batch) => {
      runCustomerBatch(state, renderer, scene, tracker, batch);
      return tracker.live;
    });
    expect(growthOver(rounds)).toEqual({ geometries: 0, textures: 0 });
    // Guard against a vacuous pass: the batches did draw patience sprites.
    expect(rounds[0]?.geometries).toBeGreaterThan(0);
  });

  it('shelf refreshes do not grow geometries or textures across stock and price changes', () => {
    const state = createInitialState();
    const built = shop.buildShop(state);
    const tracker = new ResourceTracker();
    const refreshTo = (stock: number, price: number): void => {
      for (const slot of state.shelves) slot.stock = stock;
      state.prices.mouse = price;
      built.refreshShelves(state);
      tracker.observe(built.scene);
    };
    tracker.observe(built.scene);
    const rounds = [0, 1, 2, 3].map((round) => {
      refreshTo(3, 12 + round);
      refreshTo(0, 13 + round);
      refreshTo(8, 14 + round);
      refreshTo(8, 12);
      return tracker.live;
    });
    expect(growthOver(rounds)).toEqual({ geometries: 0, textures: 0 });
    expect(rounds[0]?.textures).toBeGreaterThan(0);
  });
});
