import { describe, expect, it } from 'vitest';
import { bufferSize, easeShare, framesOf, pixelScale } from './pixels';

describe('the size of the small picture', () => {
  it('keeps the size it always had on a normal screen, a double-density screen and a phone', () => {
    expect(pixelScale(1)).toBe(2);
    expect(bufferSize(725, 404, 1)).toEqual({ w: 363, h: 202 });
    // 3.33 screen pixels asked for: three, not an uneven mix of three and four.
    expect(pixelScale(2)).toBe(3);
    // A phone at 3x asked for five, and gets five.
    expect(pixelScale(3)).toBe(5);
    expect(bufferSize(334, 248, 3)).toEqual({ w: 200, h: 149 });
  });

  it('always covers a whole number of screen pixels, at every display scale', () => {
    for (const dpr of [0.5, 0.75, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 4]) {
      const n = pixelScale(dpr);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      // Within one screen pixel of what the design asks for, so the look does not change with the screen.
      const asked = Math.max(1, 2 / Math.max(1, Math.min(dpr, 2) * 0.6)) * dpr;
      expect(Math.abs(n - asked)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it('rounds a half down, and survives nonsense', () => {
    expect(pixelScale(1.25)).toBe(2);
    expect(pixelScale(0)).toBe(2);
    expect(pixelScale(Number.NaN)).toBe(2);
    expect(bufferSize(0, 0, 1)).toEqual({ w: 80, h: 60 });
  });

  it('makes the picture fit its box to within a pixel of the screen', () => {
    for (const dpr of [1, 1.25, 1.5, 2, 2.5, 3]) {
      const { w } = bufferSize(725, 404, dpr);
      const n = pixelScale(dpr);
      expect(Math.abs(w * n - 725 * dpr)).toBeLessThanOrEqual(n / 2 + 1e-9);
    }
  });
});

describe('easing that does not depend on the frame rate', () => {
  it('is exactly the old per-frame rate on a 60 Hz screen', () => {
    expect(easeShare(0.3, 1000 / 60)).toBeCloseTo(0.3, 10);
    expect(easeShare(0.12, 1000 / 60)).toBeCloseTo(0.12, 10);
    expect(framesOf(1000 / 60)).toBeCloseTo(1, 10);
  });

  it('covers the same distance in the same time at 30, 60, 120 and 144 Hz', () => {
    for (const hz of [30, 60, 120, 144]) {
      let left = 1;
      const step = 1000 / hz;
      for (let t = 0; t < 200 - 1e-9; t += step) left *= 1 - easeShare(0.3, step);
      // About 200 ms in, the remaining distance is the same whatever the screen.
      expect(left).toBeCloseTo(Math.pow(0.7, 12), 2);
    }
  });

  it('counts a long gap as a few frames, not a jump across the whole move', () => {
    expect(framesOf(5000)).toBe(4);
    expect(framesOf(0)).toBe(0.25);
    expect(easeShare(0.3, 5000)).toBeLessThan(1);
  });
});
