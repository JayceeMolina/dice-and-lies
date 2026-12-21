import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUZZES, LOW_TIME_BUZZ, buzz, buzzFor } from './device';

describe('buzzing', () => {
  const vibrate = vi.fn();
  beforeEach(() => {
    vibrate.mockReset();
    vi.stubGlobal('navigator', { vibrate });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('buzzes only for the cues that have a pattern', () => {
    expect(buzzFor('turn')).toEqual([45]);
    expect(buzzFor('knockout')).not.toBeNull();
    expect(buzzFor('click')).toBeNull();
    expect(buzzFor('diceLand')).toBeNull();
  });

  it('keeps every pattern short, so no setting can make the phone shake for long', () => {
    for (const pattern of [...Object.values(BUZZES), LOW_TIME_BUZZ]) {
      expect(pattern!.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(600);
      expect(pattern!.every((n) => Number.isInteger(n) && n > 0)).toBe(true);
    }
  });

  it('vibrates when allowed and stays still when sound effects are off', () => {
    buzz([45], true);
    expect(vibrate).toHaveBeenCalledWith([45]);
    vibrate.mockReset();
    buzz([45], false);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('does nothing where the phone cannot vibrate, and survives a refusal', () => {
    vi.stubGlobal('navigator', {});
    expect(() => buzz([45], true)).not.toThrow();
    vi.stubGlobal('navigator', {
      vibrate: () => {
        throw new Error('not allowed');
      },
    });
    expect(() => buzz([45], true)).not.toThrow();
  });
});
