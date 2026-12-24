import { describe, expect, it } from 'vitest';
import { FLIP_MAX_PX, FLIP_MIN_PX, flipDelta, reducedMotion, staggerMs, tumbleValues } from './motion';

describe('page movement', () => {
  it('a counter ends on the real number and never shows it before then', () => {
    for (const final of [7, 12, 15, 22]) {
      for (let seed = 1; seed < 40; seed++) {
        const v = tumbleValues(final, 9, seed);
        expect(v.length).toBe(9);
        expect(v[v.length - 1]).toBe(final);
        expect(v.slice(0, -1).includes(final)).toBe(false);
        expect(v.every((n) => n >= 1)).toBe(true);
      }
    }
  });

  it('the same seed spins the same way', () => {
    expect(tumbleValues(14, 9, 5)).toEqual(tumbleValues(14, 9, 5));
    expect(tumbleValues(14, 9, 5)).not.toEqual(tumbleValues(14, 9, 6));
  });

  it('slides a thing from where it was, and leaves alone what did not move or jumped across the page', () => {
    expect(flipDelta({ x: 100, y: 50 }, { x: 60, y: 50 })).toEqual({ dx: 40, dy: 0 });
    expect(flipDelta({ x: 10, y: 10 }, { x: 10 + FLIP_MIN_PX - 1, y: 10 })).toBeNull();
    expect(flipDelta({ x: 0, y: 0 }, { x: FLIP_MAX_PX + 1, y: 0 })).toBeNull();
    expect(flipDelta({ x: 0, y: 0 }, { x: 0, y: -(FLIP_MAX_PX + 1) })).toBeNull();
  });

  it('staggers arrivals but never waits long', () => {
    expect(staggerMs(0)).toBe(0);
    expect(staggerMs(3)).toBe(210);
    expect(staggerMs(100)).toBe(900);
    expect(staggerMs(-4)).toBe(0);
  });

  it('does not touch the page where there is no browser', () => {
    expect(reducedMotion()).toBe(false);
  });
});
