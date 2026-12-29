/**
 * How the 3D picture is sized and eased, kept apart from the scene so it can be tested without a screen.
 *
 * The table is drawn small on purpose and stretched up with hard edges, so it matches the page's pixel art. For that to
 * look clean, one pixel of the small picture must cover a whole number of screen pixels. At a 125% or 150% display scale
 * (or any zoom level) the old size covered, say, 3.3 of them, so some pixels came out 3 wide and some 4, and the
 * edges of the avatar, the bottles and the dice crawled when anything moved.
 */

/** Roughly how many page (CSS) pixels one pixel of the 3D picture covers, so it matches the pixel art. */
export const CSS_PER_PIXEL = 2;

/** The length of a frame on a 60 Hz screen, which every per-frame easing rate in the scene was tuned at. */
export const FRAME_60_MS = 1000 / 60;

/**
 * How many screen pixels each pixel of the 3D picture covers: a whole number, as near as it can be to the size the
 * design asks for. Halves round down, so a 125% display gets the finer picture rather than the coarser one.
 */
export function pixelScale(dpr: number): number {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const css = Math.max(1, CSS_PER_PIXEL / Math.max(1, Math.min(ratio, 2) * 0.6));
  return Math.max(1, Math.ceil(css * ratio - 0.5 - 1e-9));
}

/** The size of the small picture for a box of `width` by `height` page pixels. */
export function bufferSize(width: number, height: number, dpr: number): { w: number; h: number } {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const n = pixelScale(ratio);
  return {
    w: Math.max(80, Math.round((Math.max(1, width) * ratio) / n)),
    h: Math.max(60, Math.round((Math.max(1, height) * ratio) / n)),
  };
}

/**
 * Easing that takes the same time on every screen. `rate` is the share of the remaining distance covered by each frame
 * of a 60 Hz screen; the result is the share to cover after `ms` have passed, whatever the frame rate. At 60 Hz it is
 * exactly `rate`, so nothing changes there. A very long gap (a tab that was in the background) counts as a few frames.
 */
export function easeShare(rate: number, ms: number): number {
  const frames = Math.min(4, Math.max(0.25, ms / FRAME_60_MS));
  return 1 - Math.pow(1 - rate, frames);
}

/** How many 60 Hz frames `ms` is, held to a sane range, for movement that adds a fixed step every frame. */
export function framesOf(ms: number): number {
  return Math.min(4, Math.max(0.25, ms / FRAME_60_MS));
}
