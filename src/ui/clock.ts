/**
 * How the turn-clock bar looks with a given time left. The page is rebuilt on every redraw, so the bar is made
 * again each time; it has to start out looking right, or it would show full for a moment after every click
 * and then slide back to where it really is. The page build and the 100 ms ticker both use this.
 */

/** The bar turns red, and counts the seconds, with this long left. */
export const LOW_TIME_MS = 15_000;

export interface ClockLook {
  /** How full the bar is, 0 to 100. */
  pct: number;
  /** In the red. */
  low: boolean;
  /** The seconds shown while it is in the red, else nothing. */
  secs: string;
}

export function clockLook(leftMs: number, spanMs: number): ClockLook {
  const low = leftMs <= LOW_TIME_MS;
  const pct = spanMs > 0 ? Math.max(0, Math.min(100, (leftMs / spanMs) * 100)) : 100;
  return { pct, low, secs: low ? `${Math.ceil(Math.max(0, leftMs) / 1000)}s` : '' };
}
