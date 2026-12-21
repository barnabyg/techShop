/** Which blocking overlays the browser shell currently shows. */
export interface OverlayState {
  /** False while the click-to-capture start prompt is showing. */
  readonly pointerLocked: boolean;
  readonly orderScreenOpen: boolean;
  readonly checkoutScreenOpen: boolean;
  readonly daySummaryOpen: boolean;
}

/**
 * The simulation (day clock, customers, patience, reputation drag) only
 * advances while the player is actually in the shop (#25): behind the
 * start prompt or any menu the clock stops, so reputation cannot decay
 * before the player first clicks in or while they read a screen.
 * Rendering continues regardless.
 */
export function isSimulationPaused(overlays: OverlayState): boolean {
  return (
    !overlays.pointerLocked ||
    overlays.orderScreenOpen ||
    overlays.checkoutScreenOpen ||
    overlays.daySummaryOpen
  );
}
