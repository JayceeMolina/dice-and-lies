import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../engine/types';
import { callNote, faceDownNote, feedItem, settledCalls } from './text';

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

describe('callNote', () => {
  it('says what a Read found, counting dice from 1', () => {
    expect(callNote({ card: 'Read', target: 1, guess: 4, outcome: 'hit' }, 10)).toEqual({
      tone: 'hit',
      title: 'Read hit',
      detail: 'Their die 2 is 4. Your distance drops by 2.',
      short: 'Read hit: die 2 is 4',
    });
    expect(callNote({ card: 'Read', target: 0, guess: 3, outcome: 'miss' }, 10)).toMatchObject({ tone: 'miss', detail: 'Their die 1 is not 3.' });
    expect(callNote({ card: 'Read', target: 0, guess: 3, outcome: 'blocked' }, 10).tone).toBe('blocked');
  });

  it('describes a Double Agent while it waits and once it is settled', () => {
    const wait = callNote({ card: 'Double Agent', category: 'sabotage', outcome: 'pending', shown: null }, 10);
    expect(wait).toMatchObject({ tone: 'wait', title: 'Double Agent waiting' });
    expect(wait.detail).toContain('sabotage');
    const hit = callNote({ card: 'Double Agent', category: 'sabotage', outcome: 'hit', shown: 'Curse' }, 10);
    expect(hit).toMatchObject({ tone: 'hit', detail: 'They showed Curse, a sabotage card. You drew a card.', short: 'Double Agent hit: draw a card' });
    const miss = callNote({ card: 'Double Agent', category: 'sabotage', outcome: 'miss', shown: 'All In' }, 10);
    expect(miss).toMatchObject({ tone: 'miss', detail: 'They showed All In, a high risk card, not sabotage.' });
    expect(callNote({ card: 'Double Agent', category: 'tempo', outcome: 'expired', shown: null }, 10).tone).toBe('blocked');
  });

  it('describes a Fortune against the target', () => {
    expect(callNote({ card: 'Fortune', call: 'below', outcome: 'pending', oppTotal: null }, 10).tone).toBe('wait');
    expect(callNote({ card: 'Fortune', call: 'below', outcome: 'hit', oppTotal: 9 }, 10)).toMatchObject({
      tone: 'hit',
      detail: 'Their total counted as 9, below the target. Your distance drops by 1.',
    });
    expect(callNote({ card: 'Fortune', call: 'above', outcome: 'miss', oppTotal: 10 }, 10).detail).toBe(
      'Their total counted as 10, on the target. You called above.',
    );
    expect(callNote({ card: 'Fortune', call: 'above', outcome: 'miss', oppTotal: 10 }, 10).short).toBe('Fortune missed: their total is 10');
  });

  it('describes an exact Fortune, which is worth 3', () => {
    expect(callNote({ card: 'Fortune', call: 'exact', outcome: 'pending', oppTotal: null }, 10).detail).toBe(
      'You called exactly on the target. It is settled when the round is scored.',
    );
    expect(callNote({ card: 'Fortune', call: 'exact', outcome: 'hit', oppTotal: 10 }, 10)).toMatchObject({
      tone: 'hit',
      detail: 'Their total counted as 10, on the target. Your distance drops by 3.',
    });
    expect(callNote({ card: 'Fortune', call: 'exact', outcome: 'miss', oppTotal: 11 }, 10).detail).toBe(
      'Their total counted as 11, above the target. You called exactly on the target.',
    );
    expect(callNote({ card: 'Fortune', call: 'exact', outcome: 'hit', oppTotal: 10 }, 10, 'them').detail).toBe(
      'Your total counted as 10, on the target. Their distance dropped by 3.',
    );
  });
});

describe('callNote for the opponent', () => {
  it('turns the same calls around for the round-end panel', () => {
    expect(callNote({ card: 'Read', target: 2, guess: 5, outcome: 'hit' }, 10, 'them').detail).toBe('Your die 3 was 5. Their distance dropped by 2.');
    expect(callNote({ card: 'Read', target: 2, guess: 5, outcome: 'miss' }, 10, 'them').detail).toBe('Your die 3 was not 5.');
    expect(callNote({ card: 'Double Agent', category: 'defense', outcome: 'hit', shown: 'Nullify' }, 10, 'them').detail).toBe(
      'You showed Nullify, a defense card. They drew a card.',
    );
    expect(callNote({ card: 'Fortune', call: 'above', outcome: 'miss', oppTotal: 8 }, 10, 'them').detail).toBe(
      'Your total counted as 8, below the target. They called above.',
    );
  });
});

describe('settledCalls', () => {
  const read = { card: 'Read', target: 0, guess: 1, outcome: 'hit' } as const;
  const agent = (outcome: 'pending' | 'hit') => ({ card: 'Double Agent', category: 'tempo', outcome, shown: null }) as const;
  const key = (i: number) => `k${i}`;

  it('reports a call that was settled at once and one that stopped waiting, but not one that is still waiting', () => {
    expect(settledCalls(new Map(), key, [read, agent('pending')])).toEqual([0]);
    expect(settledCalls(new Map([['k0', 'hit'], ['k1', 'pending']]), key, [read, agent('hit')])).toEqual([1]);
  });

  it('reports a call once only', () => {
    expect(settledCalls(new Map([['k0', 'hit'], ['k1', 'hit']]), key, [read, agent('hit')])).toEqual([]);
  });
});

describe('the note about cards left face down', () => {
  const card = (id: number, name: 'Curse' | 'Dice Shield' | 'Fortune') => ({ id, name });

  it('says unplayed cards go back to their owner, and puts each player on the right side', () => {
    const revealed: [ReturnType<typeof card>[], ReturnType<typeof card>[]] = [[card(1, 'Curse')], [card(2, 'Dice Shield')]];
    const asZero = faceDownNote(revealed, 0);
    expect(asZero).toContain('you had Curse; your opponent had Dice Shield');
    expect(asZero).toContain("go back to their owner's hand");
    expect(asZero).not.toContain('Fortune');
    // Seat 1 reads the same round from the other side.
    expect(faceDownNote(revealed, 1)).toContain('you had Dice Shield; your opponent had Curse');
  });

  it('says a face-down Fortune is used up instead of going back', () => {
    expect(faceDownNote([[card(1, 'Fortune'), card(3, 'Curse')], []], 0)).toContain('except a Fortune, which was used up');
  });

  it('says so when nothing was left face down', () => {
    expect(faceDownNote([[], []], 1)).toBe('Nothing was left face down.');
  });
});
