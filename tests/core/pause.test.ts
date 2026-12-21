import { describe, expect, it } from 'vitest';
import { isSimulationPaused, type OverlayState } from '../../src/core/pause.js';

const playing: OverlayState = {
  pointerLocked: true,
  orderScreenOpen: false,
  checkoutScreenOpen: false,
  daySummaryOpen: false,
};

describe('isSimulationPaused (#25)', () => {
  it('runs the simulation only while the player is in the shop with no menu open', () => {
    expect(isSimulationPaused(playing)).toBe(false);
  });

  it('pauses behind the click-to-capture start prompt', () => {
    expect(isSimulationPaused({ ...playing, pointerLocked: false })).toBe(true);
  });

  it('pauses while the ordering screen, checkout screen or day summary is open', () => {
    expect(isSimulationPaused({ ...playing, orderScreenOpen: true })).toBe(true);
    expect(isSimulationPaused({ ...playing, checkoutScreenOpen: true })).toBe(true);
    expect(isSimulationPaused({ ...playing, daySummaryOpen: true })).toBe(true);
  });
});
