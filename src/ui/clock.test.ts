import { describe, expect, it } from 'vitest';
import { LOW_TIME_MS, clockLook } from './clock';

describe('clockLook', () => {
  it('is full at the start and empty at the end', () => {
    expect(clockLook(90_000, 90_000).pct).toBe(100);
    expect(clockLook(0, 90_000).pct).toBe(0);
  });

  it('is proportional in between', () => {
    expect(clockLook(45_000, 90_000).pct).toBe(50);
  });

  it('never leaves the 0 to 100 range, whatever it is given', () => {
    expect(clockLook(-5, 90_000).pct).toBe(0);
    expect(clockLook(200_000, 90_000).pct).toBe(100);
    expect(clockLook(1000, 0).pct).toBe(100);
  });

  it('goes red and counts whole seconds up with 15 s left', () => {
    expect(clockLook(LOW_TIME_MS + 1, 90_000)).toMatchObject({ low: false, secs: '' });
    expect(clockLook(LOW_TIME_MS, 90_000)).toMatchObject({ low: true, secs: '15s' });
    expect(clockLook(9_001, 90_000).secs).toBe('10s');
    expect(clockLook(1, 90_000).secs).toBe('1s');
    expect(clockLook(-3, 90_000).secs).toBe('0s');
  });
});
