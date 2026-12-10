import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine/types';
import { feedItem } from './text';

const curse = { id: 7, name: 'Curse' } as const;

describe('feedItem', () => {
  it('does not name an attack while it is still waiting for an answer', () => {
    expect(feedItem({ type: 'cardPlayed', player: 0, card: curse })).toBeNull();
    expect(feedItem({ type: 'responseRequired', defender: 1 })).toBeNull();
  });

  it('names a card once it has taken effect, and which defense answered it', () => {
    expect(feedItem({ type: 'cardResolved', player: 0, card: curse, answeredBy: null })).toEqual({
      kind: 'card',
      player: 0,
      card: 'Curse',
      answeredBy: null,
    });
    expect(
      feedItem({ type: 'cardResolved', player: 0, card: curse, answeredBy: { id: 9, name: 'Nullify' } }),
    ).toMatchObject({ answeredBy: 'Nullify' });
  });

  it('never shows Read results, held defenses, missed predictions or dice changes', () => {
    const quiet: GameEvent[] = [
      { type: 'readResult', player: 0, correct: true },
      { type: 'defenseHeld', player: 1 },
      { type: 'predictionMissed', player: 0 },
      { type: 'diceChanged', refs: [{ player: 1, die: 0 }] },
      { type: 'defenseUsed', player: 1, card: curse, linkedDie: 2 },
    ];
    for (const e of quiet) expect(feedItem(e)).toBeNull();
  });
});
