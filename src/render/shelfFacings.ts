/**
 * Stock level → product facings on a shelf bay (#29). Pure (no Three.js)
 * so the mapping is unit-tested. One facing per unit in stock: the upper
 * board takes the ceiling half, and each board fills left to right, so a
 * depleting shelf opens a gap at its right-hand end that reads at a glance.
 */

export type ShelfBoard = 'upper' | 'lower';

export interface ShelfFacing {
  readonly board: ShelfBoard;
  /** Column on its board, 0 = left (west). */
  readonly column: number;
  /** Centre x relative to the bay centre, in metres. */
  readonly x: number;
}

/** Usable board width between the gondola uprights. */
export const SHELF_USABLE_WIDTH = 2.2;

export function shelfFacings(stock: number, capacity: number): ShelfFacing[] {
  const shown = Math.max(0, Math.min(Math.floor(stock), capacity));
  const columns = Math.max(1, Math.ceil(capacity / 2));
  const pitch = SHELF_USABLE_WIDTH / columns;
  const upper = Math.ceil(shown / 2);
  const facings: ShelfFacing[] = [];
  const place = (board: ShelfBoard, count: number): void => {
    for (let column = 0; column < count; column++) {
      facings.push({ board, column, x: -SHELF_USABLE_WIDTH / 2 + pitch * (column + 0.5) });
    }
  };
  place('upper', upper);
  place('lower', shown - upper);
  return facings;
}

/** Column pitch for a bay of this capacity: the width one facing may fill. */
export function facingPitch(capacity: number): number {
  return SHELF_USABLE_WIDTH / Math.max(1, Math.ceil(capacity / 2));
}
