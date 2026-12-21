import { applyEmptyShelfDrag, applyOutOfStockPenalty, applyPatienceDeparture } from './checkout.js';
import {
  FIRST_SPAWN_SECONDS,
  MAX_CUSTOMERS,
  SPAWN_INTERVAL_MAX_SECONDS,
  SPAWN_INTERVAL_MIN_SECONDS,
  spawnCustomer,
  tickCustomers,
  type CustomerEvent,
  type RandomSource,
} from './customers.js';
import { tickDay, type DayEvent } from './day.js';
import type { GameState } from './state.js';

/**
 * One frame of the shop's rules, headless (#24): the day clock and rent,
 * customer arrivals, customer movement and picks, every reputation rule
 * tied to them, and empty-shelf drag. The browser shell calls this each
 * unpaused frame and only turns the returned events into UI and sound.
 */

/** When the next customer arrives. Not saved: a reload restarts arrivals. */
export interface SpawnClock {
  sinceLastSpawn: number;
  nextSpawnIn: number;
}

export function createSpawnClock(): SpawnClock {
  return { sinceLastSpawn: 0, nextSpawnIn: FIRST_SPAWN_SECONDS };
}

export type SimulationEvent = DayEvent | CustomerEvent;

export function stepSimulation(
  state: GameState,
  clock: SpawnClock,
  dt: number,
  rng: RandomSource,
): SimulationEvent[] {
  const events: SimulationEvent[] = [...tickDay(state, dt)];
  clock.sinceLastSpawn += dt;
  if (clock.sinceLastSpawn >= clock.nextSpawnIn) {
    clock.sinceLastSpawn = 0;
    clock.nextSpawnIn =
      SPAWN_INTERVAL_MIN_SECONDS +
      rng() * (SPAWN_INTERVAL_MAX_SECONDS - SPAWN_INTERVAL_MIN_SECONDS);
    if (!state.bankrupt && state.customers.length < MAX_CUSTOMERS) spawnCustomer(state, rng);
  }
  for (const event of tickCustomers(state, dt, rng)) {
    events.push(event);
    if (event.type === 'left' && event.reason === 'patience') {
      applyPatienceDeparture(state, event.customerId);
    } else if (
      (event.type === 'left' || event.type === 'missed') &&
      event.reason === 'out-of-stock'
    ) {
      applyOutOfStockPenalty(state);
    }
  }
  applyEmptyShelfDrag(state, dt);
  return events;
}
