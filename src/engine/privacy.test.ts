import { describe, expect, it } from 'vitest';
import { cuesFor } from '../audio/cues';
import { snapshotOf } from '../table3d/layout';
import { feedItem } from '../ui/text';
import { Match, type CardName, type FortuneCall, type GameEvent, type PlayerId, type Result } from './index';

/**
 * What a player may learn about the other's face-down cards: how many there are, and nothing else. A defense that
 * guards a die, a Fortune with a call, a card that is only a bluff: from across the table they must all look the same,
 * in the view, the table, the "On the table" tab, the sounds, and the timing of the pause when an attack is answered.
 */

const ok = (r: Result): GameEvent[] => {
  if (!r.ok) throw new Error(r.error);
  return r.events;
};

function setup(hand: CardName[], opp: CardName[] = []): { m: Match; ids: number[] } {
  const m = new Match({ seed: 5 });
  const s = m.state;
  s.active = 0;
  s.firstPlayer = 0;
  const ids: number[] = [];
  s.players[0].hand = hand.map((name) => {
    const id = s.nextCardId++;
    ids.push(id);
    return { id, name };
  });
  s.players[1].hand = opp.map((name) => ({ id: s.nextCardId++, name }));
  return { m, ids };
}

/// Everything the other player can observe, as one string.
function seenBy(p: PlayerId, m: Match, events: GameEvent[]): string {
  const view = m.viewFor(p);
  const feed = events.map(feedItem).filter((x) => x !== null);
  const frame = { round: 1, you: p, myTurn: false, feed: feed.map((e, i) => ({ ...e!, id: i + 1 })), shot: null, shotElapsed: null, maxLosses: 0 };
  return JSON.stringify({ view, table: snapshotOf(view), feed, heard: cuesFor(null, frame) });
}

describe('setting a card face down', () => {
  const sets: Array<{ name: string; card: CardName; link?: number; call?: FortuneCall }> = [
    { name: 'Lockdown on a die', card: 'Lockdown', link: 1 },
    { name: 'Dice Shield on a die', card: 'Dice Shield', link: 0 },
    { name: 'Redirect on a die', card: 'Redirect', link: 2 },
    { name: 'Nullify', card: 'Nullify' },
    { name: 'a Fortune calling above', card: 'Fortune', call: 'above' },
    { name: 'a Fortune calling exactly on the target', card: 'Fortune', call: 'exact' },
    { name: 'a bluff', card: 'Rethrow' },
    { name: 'a card that could be played later', card: 'Loaded Dice' },
  ];

  it('looks the same to the other player whatever the card is', () => {
    const seen = sets.map((x) => {
      const { m, ids } = setup([x.card, 'Rethrow']);
      const events = ok(m.dispatch({ type: 'setFaceDown', player: 0, cardId: ids[0], linkedDie: x.link, call: x.call }));
      return seenBy(1, m, events);
    });
    for (const one of seen) expect(one).toBe(seen[0]);
  });

  it('is told apart only for the player who set it down', () => {
    const { m, ids } = setup(['Lockdown']);
    ok(m.dispatch({ type: 'setFaceDown', player: 0, cardId: ids[0], linkedDie: 1 }));
    expect(m.viewFor(0).me.faceDown[0].linkedDie).toBe(1);
    expect(JSON.stringify(m.viewFor(1))).not.toMatch(/Lockdown|linkedDie/);
    expect(m.viewFor(1).opponent.faceDownCount).toBe(1);
  });
});

describe('an attack against a player with a card face down', () => {
  /** Player 0 plays an attack. Player 1 has this face down, linked to die 0 where it takes a link. */
  function attack(down: CardName, how: 'hold' | 'answer') {
    const { m } = setup(['Curse'], [down]);
    const s = m.state;
    const card = s.players[1].hand.pop()!;
    s.players[1].faceDown.push({ card, linkedDie: down === 'Nullify' || down === 'Rethrow' ? null : 0, call: null });
    s.players[0].dice = [3, 3, 3];
    s.players[1].dice = [3, 3, 3];
    const curse = s.players[0].hand[0];
    const paused = ok(m.dispatch({ type: 'play', player: 0, cardId: curse.id, params: { target: 0 } }));
    const during = seenBy(0, m, paused);
    const resolved = ok(how === 'hold' ? m.dispatch({ type: 'respond', player: 1 }) : m.dispatch({ type: 'respond', player: 1, use: card.id }));
    return { during, phase: m.state.phase, resolved, m };
  }

  it('pauses the same way whether or not the defender can answer it', () => {
    const can = attack('Dice Shield', 'hold'); // an answer that fits the die being attacked
    const cannot = attack('Rethrow', 'hold'); // a card that cannot answer anything
    expect(can.during).toBe(cannot.during);
    expect(can.phase).toBe(cannot.phase);
  });

  it('tells the attacker the same thing when the defender lets a fitting defense go', () => {
    const held = attack('Dice Shield', 'hold');
    const none = attack('Rethrow', 'hold');
    expect(JSON.stringify(held.resolved.map(feedItem))).toBe(JSON.stringify(none.resolved.map(feedItem)));
  });
});
