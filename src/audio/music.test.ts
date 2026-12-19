import { describe, expect, it } from 'vitest';
import { BARS, BAR_SECONDS, BEAT_SECONDS, barNotes, hz, swing, tensionFor, type Voice } from './music';

describe('the lounge loop', () => {
  it('is eight bars and wraps round', () => {
    expect(BARS).toBe(8);
    expect(barNotes(0)).toEqual(barNotes(8));
    expect(barNotes(3)).toEqual(barNotes(3 + 8 * 5));
    expect(barNotes(-1)).toEqual(barNotes(7));
  });

  it('puts every note inside its bar, in order, with sensible loudness and range', () => {
    for (let bar = 0; bar < BARS; bar++) {
      const notes = barNotes(bar);
      let last = -1;
      for (const n of notes) {
        expect(n.at).toBeGreaterThanOrEqual(0);
        expect(n.at).toBeLessThan(BAR_SECONDS);
        expect(n.at).toBeGreaterThanOrEqual(last);
        last = n.at;
        expect(n.length).toBeGreaterThan(0);
        expect(n.vel).toBeGreaterThan(0);
        expect(n.vel).toBeLessThanOrEqual(1);
        if (n.voice === 'bass') expect(n.midi).toBeGreaterThanOrEqual(36);
        if (n.voice === 'bass') expect(n.midi).toBeLessThan(60);
        if (n.voice === 'keys') expect(n.midi).toBeGreaterThanOrEqual(48);
        if (n.voice === 'keys') expect(n.midi).toBeLessThan(72);
        if (n.voice === 'vibes') expect(n.midi).toBeGreaterThanOrEqual(69);
        if (n.voice === 'vibes') expect(n.midi).toBeLessThanOrEqual(84);
      }
    }
  });

  it('has every voice, a walking bass of four notes, and a chord every bar', () => {
    const seen = new Set<Voice>();
    for (let bar = 0; bar < BARS; bar++) {
      const notes = barNotes(bar);
      for (const n of notes) seen.add(n.voice);
      expect(notes.filter((n) => n.voice === 'bass')).toHaveLength(4);
      expect(notes.filter((n) => n.voice === 'keys').length).toBeGreaterThanOrEqual(3);
    }
    for (const v of ['bass', 'keys', 'vibes', 'ride', 'hat', 'kick', 'brush'] as Voice[]) expect(seen.has(v)).toBe(true);
  });

  it('swings: the "and" of a beat comes two thirds of the way through it', () => {
    expect(swing(0)).toBe(0);
    expect(swing(1)).toBe(1);
    expect(swing(1.5)).toBeCloseTo(1 + 2 / 3, 9);
    expect(swing(2.5)).toBeCloseTo(2 + 2 / 3, 9);
    expect(BEAT_SECONDS).toBeGreaterThan(0.6);
  });

  it('knows the pitch of a note', () => {
    expect(hz(69)).toBeCloseTo(440, 6);
    expect(hz(57)).toBeCloseTo(220, 6);
    expect(hz(81)).toBeCloseTo(880, 6);
  });

  it('builds tension from the third loss on, and never beyond 1', () => {
    expect(tensionFor(0)).toBe(0);
    expect(tensionFor(2)).toBe(0);
    expect(tensionFor(3)).toBeGreaterThan(0);
    expect(tensionFor(4)).toBeGreaterThan(tensionFor(3));
    expect(tensionFor(6)).toBe(1);
    expect(tensionFor(9)).toBe(1);
  });
});
