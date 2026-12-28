import { describe, expect, it } from 'vitest';
import { cleanAction } from './protocol';

describe('cleaning an action from the network', () => {
  it('accepts the three Fortune calls when a Fortune is played', () => {
    for (const call of ['above', 'below', 'exact']) {
      expect(cleanAction({ type: 'play', cardId: 4, params: { call } }, 0)).toEqual({ type: 'play', player: 0, cardId: 4, params: { call } });
    }
    expect(cleanAction({ type: 'play', cardId: 4, params: { call: 'sideways' } }, 0)).toBeNull();
  });

  it('carries a call when a card is set face down, and only a real one', () => {
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, call: 'exact' }, 1)).toEqual({ type: 'setFaceDown', player: 1, cardId: 4, call: 'exact' });
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, linkedDie: 2, call: 'below' }, 1)).toEqual({
      type: 'setFaceDown',
      player: 1,
      cardId: 4,
      linkedDie: 2,
      call: 'below',
    });
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, call: 'maybe' }, 1)).toBeNull();
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, linkedDie: 'x' }, 1)).toBeNull();
  });

  it('still sets a card down with nothing extra, and drops fields it does not know', () => {
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, player: 0, extra: true }, 1)).toEqual({ type: 'setFaceDown', player: 1, cardId: 4 });
  });
});
