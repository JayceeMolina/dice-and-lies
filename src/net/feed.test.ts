import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine/types';
import { FeedTracker } from './feed';

const spin = (drinks = 1): GameEvent => ({ type: 'rouletteSpun', player: 0, chance: 1 / 6, eliminated: false, drinks }) as GameEvent;

describe('FeedTracker shot ids', () => {
  it('numbers shots one after another', () => {
    const t = new FeedTracker();
    t.absorb([spin()], 1);
    expect(t.lastShot?.id).toBe(1);
    t.absorb([spin()], 2);
    expect(t.lastShot?.id).toBe(2);
    expect(t.lastShotId).toBe(2);
  });

  it('passes on how many glasses the shot is', () => {
    const t = new FeedTracker();
    t.absorb([spin()], 1);
    expect(t.lastShot?.drinks).toBe(1);
    t.absorb([spin(2)], 2);
    expect(t.lastShot?.drinks).toBe(2);
  });

  it('keeps counting when a new tracker takes over for a rematch', () => {
    const first = new FeedTracker();
    first.absorb([spin(), spin()], 3);
    const next = new FeedTracker(first.lastShotId);
    next.absorb([spin()], 1);
    expect(next.lastShot?.id).toBe(3);
  });
});
