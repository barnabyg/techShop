import { describe, expect, it } from 'vitest';
import {
  BACK_ROOM_DOOR_PANEL,
  PLAYER_START,
  ROUTE_NODES,
  customerCanWalkStraight,
  customerPointClear,
  customerRoute,
  resolvePlayerPosition,
  type Point,
} from '../../src/core/layout.js';
import { DOORWAY, ENTRANCE, QUEUE_SPOTS } from '../../src/core/customers.js';
import { shelfFrontPosition, SHELF_POSITIONS } from '../../src/core/state.js';

/**
 * Walk in 5 cm steps towards `target`, resolving collisions each step.
 * Returns every resolved position along the way (last = final).
 */
function walkPath(from: Point, target: Point, steps = 400): Point[] {
  let position = { ...from };
  const path: Point[] = [position];
  for (let i = 0; i < steps; i++) {
    const dx = target.x - position.x;
    const dz = target.z - position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.01) break;
    const step = Math.min(0.05, distance);
    position = resolvePlayerPosition({
      x: position.x + (dx / distance) * step,
      z: position.z + (dz / distance) * step,
    });
    path.push(position);
  }
  return path;
}

function walk(from: Point, target: Point, steps = 400): Point {
  const path = walkPath(from, target, steps);
  return path[path.length - 1] ?? from;
}

const CELL = 0.1;
const key = (ix: number, iz: number): string => `${String(ix)},${String(iz)}`;

/**
 * Every 10 cm grid cell the player can stand in and reach from the start
 * by 10 cm moves that never get pushed by a collider.
 */
function reachableCells(): Point[] {
  const free = (p: Point): boolean => {
    const resolved = resolvePlayerPosition(p);
    return Math.abs(resolved.x - p.x) < 1e-9 && Math.abs(resolved.z - p.z) < 1e-9;
  };
  const startX = Math.round(PLAYER_START.x / CELL);
  const startZ = Math.round(PLAYER_START.z / CELL);
  const seen = new Set<string>([key(startX, startZ)]);
  const queue: [number, number][] = [[startX, startZ]];
  const cells: Point[] = [];
  while (queue.length > 0) {
    const next = queue.shift();
    if (!next) break;
    const [ix, iz] = next;
    cells.push({ x: ix * CELL, z: iz * CELL });
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = ix + dx;
      const nz = iz + dz;
      if (seen.has(key(nx, nz))) continue;
      if (!free({ x: nx * CELL, z: nz * CELL })) continue;
      seen.add(key(nx, nz));
      queue.push([nx, nz]);
    }
  }
  return cells;
}

describe('player collision', () => {
  it('cannot walk through the partition wall either side of the doorway', () => {
    for (const x of [-5, -1.5, 1.5, 5]) {
      const end = walk({ x, z: 2.8 }, { x, z: 5.5 });
      expect(end.z).toBeLessThan(3.35);
    }
  });

  it('cannot walk through the back-room door panel', () => {
    // The door is hinged at the west post and swings ajar into the back
    // room. Walking south from the doorway's west half runs into it; the
    // player may slide along it but never ends up on its far side.
    const { hinge, end } = BACK_ROOM_DOOR_PANEL;
    const length = Math.hypot(end.x - hinge.x, end.z - hinge.z);
    const along = { x: (end.x - hinge.x) / length, z: (end.z - hinge.z) / length };
    for (const p of walkPath({ x: -0.4, z: 3.0 }, { x: -0.4, z: 5.5 })) {
      const rel = { x: p.x - hinge.x, z: p.z - hinge.z };
      const t = rel.x * along.x + rel.z * along.z;
      const side = rel.x * along.z - rel.z * along.x; // > 0: doorway/shop side
      if (t >= 0 && t <= length) expect(side).toBeGreaterThan(0.3);
    }
  });

  it('keeps the player inside the outer walls, including at the shopfront door', () => {
    expect(walk({ x: 6.8, z: -5 }, { x: 6.8, z: -9 }).z).toBeGreaterThan(-7);
    expect(walk({ x: 0, z: 0 }, { x: -12, z: 0 }).x).toBeGreaterThan(-10);
  });

  it('only crosses the partition through the doorway', () => {
    for (const cell of reachableCells()) {
      if (cell.z > 3.2 && cell.z < 3.8) expect(Math.abs(cell.x)).toBeLessThan(1);
    }
  });

  it('can reach every interactable from the start position', () => {
    const cells = reachableCells();
    const canReach = (target: Point, radius: number): boolean =>
      cells.some((cell) => Math.hypot(cell.x - target.x, cell.z - target.z) <= radius - 0.1);
    SHELF_POSITIONS.forEach((_, index) => {
      expect(canReach(shelfFrontPosition(index), 2.2), `shelf ${String(index)}`).toBe(true);
    });
    expect(canReach({ x: -8.2, z: 1.8 }, 2.4), 'till').toBe(true);
    expect(canReach({ x: 8.2, z: 1.8 }, 2.4), 'computer').toBe(true);
    // Back-room crate grid (render/shop.ts refreshStorage): 6 columns, 2 rows.
    for (let index = 0; index < 12; index++) {
      const crate = { x: -8 + (index % 6) * 1.6, z: 5.3 + Math.floor(index / 6) * 1.15 };
      expect(canReach(crate, 1.9), `crate ${String(index)}`).toBe(true);
    }
  });

  it('starts facing into the shop floor', () => {
    // Camera forward is (-sin yaw, -cos yaw): the shop floor is towards -z.
    expect(-Math.cos(PLAYER_START.yaw)).toBeLessThan(-0.9);
    expect(PLAYER_START.z).toBeLessThan(3.35);
  });
});

describe('customer routing', () => {
  const stops: Point[] = [
    ...ROUTE_NODES,
    ...QUEUE_SPOTS,
    ...SHELF_POSITIONS.map((_, index) => shelfFrontPosition(index)),
    DOORWAY,
    ENTRANCE,
  ];

  it('puts every waypoint, queue spot, shelf front and door stop outside all obstacles', () => {
    for (const stop of stops) {
      expect(customerPointClear(stop), `${String(stop.x)},${String(stop.z)}`).toBe(true);
    }
  });

  it('finds an obstacle-free route between every pair of customer stops', () => {
    for (const from of stops) {
      for (const to of stops) {
        let previous = from;
        for (const point of customerRoute(from, to)) {
          expect(
            customerCanWalkStraight(previous, point),
            `${String(from.x)},${String(from.z)} -> ${String(to.x)},${String(to.z)}`,
          ).toBe(true);
          previous = point;
        }
      }
    }
  });

  it('steps a customer stuck inside a shelf out via a route node, not through solids', () => {
    const inside = SHELF_POSITIONS[0];
    if (!inside) throw new Error('expected a shelf');
    const route = customerRoute(inside, DOORWAY);
    expect(route.length).toBeGreaterThan(1);
    expect(ROUTE_NODES).toContainEqual(route[0]);
    let previous = route[0] ?? inside;
    for (const point of route.slice(1)) {
      expect(customerCanWalkStraight(previous, point)).toBe(true);
      previous = point;
    }
  });
});
