import { describe, expect, it } from 'vitest';
import { HOLD_AT, TOAST_MS } from '../table3d/cheer';
import { CHEER_CLINK_MS, CHEER_DECLINED_MS, CHEER_OFFER_MS, awaitsAnswer, cheerSentence, cleanCheer, isCheerMove } from './cheer';

describe('the toast', () => {
  it('knows exactly four moves', () => {
    for (const m of ['offer', 'cancel', 'accept', 'decline']) expect(isCheerMove(m)).toBe(true);
    for (const m of ['Offer', 'accept ', '', 'toString', '__proto__', 'constructor', 4, null, undefined, {}]) expect(isCheerMove(m), String(m)).toBe(false);
  });

  it('reads only the move from what a client sent', () => {
    expect(cleanCheer({ move: 'offer' })).toBe('offer');
    expect(cleanCheer({ move: 'accept', from: 1, n: 99, phase: 'clink' })).toBe('accept');
    for (const bad of [undefined, null, 'offer', 7, [], ['offer'], {}, { move: 'Offer' }, { move: '__proto__' }, { move: { toString: 'offer' } }]) {
      expect(cleanCheer(bad), JSON.stringify(bad)).toBeUndefined();
    }
  });

  it('asks the player who was not the one to raise the glass', () => {
    expect(awaitsAnswer({ from: 0, n: 1, phase: 'offer' }, 1)).toBe(true);
    expect(awaitsAnswer({ from: 0, n: 1, phase: 'offer' }, 0)).toBe(false);
    expect(awaitsAnswer({ from: 0, n: 1, phase: 'clink' }, 1)).toBe(false);
    expect(awaitsAnswer({ from: 0, n: 1, phase: 'declined' }, 1)).toBe(false);
    expect(awaitsAnswer(null, 1)).toBe(false);
  });

  it('says what happened in words, from either seat', () => {
    expect(cheerSentence('Rook', 'offer', false)).toBe('Rook raises a glass. Cheer?');
    expect(cheerSentence('Rook', 'offer', true)).toBe('You raise a glass.');
    expect(cheerSentence('Rook', 'clink', true)).toMatch(/Cheers/);
    expect(cheerSentence('Rook', 'declined', true)).toBe('Rook says not now.');
    expect(cheerSentence('Rook', 'declined', false)).toBe('You said not now.');
  });

  it('leaves the whole toast time to run before the server forgets it', () => {
    // The animation is about 4.25 s, and can start up to 1.55 s late while the raised glass finishes coming up.
    expect(CHEER_CLINK_MS).toBeGreaterThan(TOAST_MS + HOLD_AT);
    expect(CHEER_OFFER_MS).toBeGreaterThanOrEqual(10_000);
    expect(CHEER_DECLINED_MS).toBeGreaterThan(1500);
  });
});
