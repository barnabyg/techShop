import { SHELF_POSITIONS } from './state.js';

/**
 * Static shop floor plan shared by rendering, player collision and
 * customer routing (#26). Shop floor x: -10..10, z: -7..7. The shopfront
 * (window, fascia, customer door) is the north wall at z = -7; the back
 * room (staff only) is z > 3.5 behind a partition with a doorway |x| < 1.
 */

export interface Point {
  readonly x: number;
  readonly z: number;
}

/** Axis-aligned footprint on the floor plane. */
export interface Rect {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** Half-extents of a shelf unit's footprint around its SHELF_POSITIONS centre. */
export const SHELF_HALF_WIDTH = 1.2;
export const SHELF_HALF_DEPTH = 0.35;

export const PARTITION_Z = 3.5;
export const DOORWAY_HALF_WIDTH = 1;

/** Customer door in the north (shopfront) wall, beside the window. */
export const SHOPFRONT_DOOR_X = 6.8;
export const SHOPFRONT_DOOR_HALF_WIDTH = 0.6;
/** Just inside the shopfront door: where customers enter and leave the floor. */
export const SHOPFRONT_DOORWAY: Point = { x: SHOPFRONT_DOOR_X, z: -6.4 };

/** Back-room door: hinged at the doorway's west post, ajar into the back room. */
export const BACK_ROOM_DOOR_HINGE: Point = { x: -0.93, z: PARTITION_Z };
export const BACK_ROOM_DOOR_LENGTH = 1.86;
export const BACK_ROOM_DOOR_OPEN_RADIANS = (35 * Math.PI) / 180;
export const BACK_ROOM_DOOR_PANEL: { readonly hinge: Point; readonly end: Point } = {
  hinge: BACK_ROOM_DOOR_HINGE,
  end: {
    x: BACK_ROOM_DOOR_HINGE.x + BACK_ROOM_DOOR_LENGTH * Math.cos(BACK_ROOM_DOOR_OPEN_RADIANS),
    z: BACK_ROOM_DOOR_HINGE.z + BACK_ROOM_DOOR_LENGTH * Math.sin(BACK_ROOM_DOOR_OPEN_RADIANS),
  },
};
const DOOR_HALF_THICKNESS = 0.025;

export const TILL_FOOTPRINT: Rect = { minX: -9.5, maxX: -6.9, minZ: 1.3, maxZ: 2.3 };
export const COMPUTER_FOOTPRINT: Rect = { minX: 6.9, maxX: 9.5, minZ: 1.3, maxZ: 2.3 };

export function shelfFootprint(position: Point): Rect {
  return {
    minX: position.x - SHELF_HALF_WIDTH,
    maxX: position.x + SHELF_HALF_WIDTH,
    minZ: position.z - SHELF_HALF_DEPTH,
    maxZ: position.z + SHELF_HALF_DEPTH,
  };
}

export const SHELF_FOOTPRINTS: readonly Rect[] = SHELF_POSITIONS.map(shelfFootprint);

const doorMinX = SHOPFRONT_DOOR_X - SHOPFRONT_DOOR_HALF_WIDTH;
const doorMaxX = SHOPFRONT_DOOR_X + SHOPFRONT_DOOR_HALF_WIDTH;

/** Walls (with the shopfront door and partition doorway left open). */
export const WALL_COLLIDERS: readonly Rect[] = [
  { minX: -10.1, maxX: -9.9, minZ: -7.1, maxZ: 7.1 },
  { minX: 9.9, maxX: 10.1, minZ: -7.1, maxZ: 7.1 },
  { minX: -9.9, maxX: doorMinX, minZ: -7.1, maxZ: -6.9 },
  { minX: doorMaxX, maxX: 9.9, minZ: -7.1, maxZ: -6.9 },
  { minX: -9.9, maxX: 9.9, minZ: 6.9, maxZ: 7.1 },
  { minX: -10, maxX: -DOORWAY_HALF_WIDTH, minZ: PARTITION_Z - 0.15, maxZ: PARTITION_Z + 0.15 },
  { minX: DOORWAY_HALF_WIDTH, maxX: 10, minZ: PARTITION_Z - 0.15, maxZ: PARTITION_Z + 0.15 },
];

/** Every solid axis-aligned footprint in the shop. */
export const STATIC_COLLIDERS: readonly Rect[] = [
  ...WALL_COLLIDERS,
  ...SHELF_FOOTPRINTS,
  TILL_FOOTPRINT,
  COMPUTER_FOOTPRINT,
];

export const PLAYER_RADIUS = 0.35;

/**
 * Fresh-game pose: just south of the central aisle, looking north (-z)
 * up the gap between the shelf bays to the shopfront window. Camera
 * forward is (-sin yaw, -cos yaw), so yaw 0 faces -z.
 */
export const PLAYER_START: Point & { readonly yaw: number } = {
  x: 0,
  z: 2.5,
  yaw: 0,
};

/** The player may not leave the building, even through the shopfront door. */
const PLAYER_BOUNDS: Rect = { minX: -9.6, maxX: 9.6, minZ: -6.6, maxZ: 6.6 };

function pushOutOfRect(p: { x: number; z: number }, box: Rect, radius: number): void {
  const left = p.x - (box.minX - radius);
  const right = box.maxX + radius - p.x;
  const front = p.z - (box.minZ - radius);
  const back = box.maxZ + radius - p.z;
  if (left <= 0 || right <= 0 || front <= 0 || back <= 0) return;
  // Push out along the smallest penetration.
  const push = Math.min(left, right, front, back);
  if (push === left) p.x = box.minX - radius;
  else if (push === right) p.x = box.maxX + radius;
  else if (push === front) p.z = box.minZ - radius;
  else p.z = box.maxZ + radius;
}

function pushOutOfSegment(
  p: { x: number; z: number },
  a: Point,
  b: Point,
  clearance: number,
): void {
  const abx = b.x - a.x;
  const abz = b.z - a.z;
  const lengthSq = abx * abx + abz * abz;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / lengthSq));
  const cx = a.x + abx * t;
  const cz = a.z + abz * t;
  const dx = p.x - cx;
  const dz = p.z - cz;
  const distance = Math.hypot(dx, dz);
  if (distance >= clearance) return;
  if (distance < 1e-9) {
    // Exactly on the panel: push along its normal towards the doorway side.
    const length = Math.sqrt(lengthSq);
    p.x = cx + (abz / length) * clearance;
    p.z = cz - (abx / length) * clearance;
    return;
  }
  p.x = cx + (dx / distance) * clearance;
  p.z = cz + (dz / distance) * clearance;
}

/**
 * Resolve a proposed player position against the building bounds, every
 * static collider and the angled back-room door panel.
 */
export function resolvePlayerPosition(proposed: Point): Point {
  const p = {
    x: Math.max(PLAYER_BOUNDS.minX, Math.min(PLAYER_BOUNDS.maxX, proposed.x)),
    z: Math.max(PLAYER_BOUNDS.minZ, Math.min(PLAYER_BOUNDS.maxZ, proposed.z)),
  };
  for (const box of STATIC_COLLIDERS) pushOutOfRect(p, box, PLAYER_RADIUS);
  pushOutOfSegment(
    p,
    BACK_ROOM_DOOR_PANEL.hinge,
    BACK_ROOM_DOOR_PANEL.end,
    PLAYER_RADIUS + DOOR_HALF_THICKNESS,
  );
  return p;
}

/** Customers are routed with this much clearance around every solid. */
export const CUSTOMER_RADIUS = 0.25;

function expand(box: Rect, by: number): Rect {
  return { minX: box.minX - by, maxX: box.maxX + by, minZ: box.minZ - by, maxZ: box.maxZ + by };
}

const CUSTOMER_OBSTACLES: readonly Rect[] = STATIC_COLLIDERS.map((box) =>
  expand(box, CUSTOMER_RADIUS),
);

/**
 * Whether the straight segment a→b stays out of the interior of `box`
 * (Liang–Barsky clip). Touching the boundary counts as clear, so points
 * placed exactly at the clearance distance remain usable.
 */
function segmentClearOf(a: Point, b: Point, box: Rect): boolean {
  const eps = 1e-6;
  const minX = box.minX + eps;
  const maxX = box.maxX - eps;
  const minZ = box.minZ + eps;
  const maxZ = box.maxZ - eps;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, a.x - minX],
    [dx, maxX - a.x],
    [-dz, a.z - minZ],
    [dz, maxZ - a.z],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q <= 0) return true;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 >= t1) return true;
  }
  return false;
}

/** Whether a customer standing at `p` is clear of every obstacle's interior. */
export function customerPointClear(p: Point): boolean {
  return customerCanWalkStraight(p, p);
}

/** Whether a customer can walk straight from a to b without clipping anything. */
export function customerCanWalkStraight(a: Point, b: Point): boolean {
  return CUSTOMER_OBSTACLES.every((box) => segmentClearOf(a, b, box));
}

/**
 * Hand-placed waypoints for customer routing: where the three east–west
 * aisles (north of the front shelf row, between the rows, south of the
 * back row) meet the five gaps between shelf bays, the lane in front of
 * the till queue, and just inside the shopfront door. Routes are the
 * shortest chain of mutually visible waypoints (a small visibility
 * graph), which keeps customers in the aisles without a pathfinding
 * library.
 */
const AISLE_LANES_Z = [-5.9, -2.85, 0.25] as const;
const GAP_X = [-6.8, -3.4, 0, 3.4, 6.8] as const;
export const ROUTE_NODES: readonly Point[] = [
  ...AISLE_LANES_Z.flatMap((z) => GAP_X.map((x) => ({ x, z }))),
  ...[-6.3, -3.4, 0, 3.4, 6.3].map((x) => ({ x, z: 2.85 })),
  SHOPFRONT_DOORWAY,
];

const NODE_VISIBLE: readonly (readonly boolean[])[] = ROUTE_NODES.map((a) =>
  ROUTE_NODES.map((b) => customerCanWalkStraight(a, b)),
);

/**
 * The points a customer at `from` should walk through to reach `to`,
 * ending with `to`. Straight when the way is clear; otherwise via
 * ROUTE_NODES. Every customer stop is outside the obstacles and mutually
 * reachable (tests/core/layout.test.ts), so a route only fails to exist
 * from a position already inside an obstacle; the customer then steps to
 * the nearest route node first instead of walking through solids.
 */
export function customerRoute(from: Point, to: Point): Point[] {
  if (customerCanWalkStraight(from, to)) return [to];
  const count = ROUTE_NODES.length;
  const fromVisible = ROUTE_NODES.map((node) => customerCanWalkStraight(from, node));
  const toVisible = ROUTE_NODES.map((node) => customerCanWalkStraight(node, to));
  // Dijkstra over the nodes; index `count` is the destination.
  const distance = new Array<number>(count + 1).fill(Infinity);
  const previous = new Array<number>(count + 1).fill(-1);
  const done = new Array<boolean>(count + 1).fill(false);
  ROUTE_NODES.forEach((node, i) => {
    if (fromVisible[i]) distance[i] = Math.hypot(node.x - from.x, node.z - from.z);
  });
  for (;;) {
    let current = -1;
    for (let i = 0; i <= count; i++) {
      if (!done[i] && (distance[i] ?? Infinity) < Infinity) {
        if (current === -1 || (distance[i] ?? Infinity) < (distance[current] ?? Infinity)) {
          current = i;
        }
      }
    }
    if (current === -1 || current === count) break;
    done[current] = true;
    const node = ROUTE_NODES[current];
    if (!node) break;
    const base = distance[current] ?? Infinity;
    const relax = (next: number, point: Point): void => {
      const candidate = base + Math.hypot(point.x - node.x, point.z - node.z);
      if (candidate < (distance[next] ?? Infinity)) {
        distance[next] = candidate;
        previous[next] = current;
      }
    };
    ROUTE_NODES.forEach((other, j) => {
      if (!done[j] && NODE_VISIBLE[current]?.[j]) relax(j, other);
    });
    if (toVisible[current]) relax(count, to);
  }
  if ((distance[count] ?? Infinity) === Infinity) return escapeRoute(from, to);
  const route: Point[] = [to];
  for (let i = previous[count] ?? -1; i !== -1; i = previous[i] ?? -1) {
    const node = ROUTE_NODES[i];
    if (node) route.unshift(node);
  }
  return route;
}

/** Route from a stuck position: via the nearest route node, then normally. */
function escapeRoute(from: Point, to: Point): Point[] {
  let nearest: Point | undefined;
  let best = Infinity;
  for (const node of ROUTE_NODES) {
    const d = Math.hypot(node.x - from.x, node.z - from.z);
    if (d < best && (node.x !== from.x || node.z !== from.z)) {
      best = d;
      nearest = node;
    }
  }
  // Only a stuck start is escaped; an unreachable target (never a real
  // customer stop) keeps the straight fallback rather than recursing.
  if (!nearest || customerPointClear(from)) return [to];
  const onward = customerRoute(nearest, to);
  return [nearest, ...onward];
}
