import { describe, expect, it } from 'vitest';
import { shelfFacings } from '../../src/render/shelfFacings.js';

function countOn(facings: ReturnType<typeof shelfFacings>, board: 'upper' | 'lower'): number {
  return facings.filter((facing) => facing.board === board).length;
}

describe('shelfFacings', () => {
  it('shows a full shelf of 8 as four facings on each board', () => {
    const facings = shelfFacings(8, 8);
    expect(countOn(facings, 'upper')).toBe(4);
    expect(countOn(facings, 'lower')).toBe(4);
    expect(facings.filter((f) => f.board === 'upper').map((f) => f.column)).toEqual([0, 1, 2, 3]);
  });

  it('shows one facing per unit in stock, upper board first', () => {
    const facings = shelfFacings(5, 8);
    expect(facings).toHaveLength(5);
    expect(countOn(facings, 'upper')).toBe(3);
    expect(countOn(facings, 'lower')).toBe(2);
  });

  it('empties from the right-hand end so gaps read at a glance', () => {
    const lower = shelfFacings(6, 8).filter((f) => f.board === 'lower');
    expect(lower.map((f) => f.column)).toEqual([0, 1, 2]);
  });

  it('shows nothing for an empty shelf', () => {
    expect(shelfFacings(0, 8)).toEqual([]);
    expect(shelfFacings(-3, 8)).toEqual([]);
  });

  it('never shows more facings than the shelf holds', () => {
    expect(shelfFacings(20, 8)).toHaveLength(8);
  });

  it('places every facing inside the 2.2 m usable board width', () => {
    for (const facing of shelfFacings(8, 8)) {
      expect(Math.abs(facing.x)).toBeLessThanOrEqual(1.1);
    }
    const xs = shelfFacings(8, 8)
      .filter((f) => f.board === 'upper')
      .map((f) => f.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
});
