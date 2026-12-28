import { describe, expect, it } from 'vitest';
import {
  CARD_DEFS,
  CARD_NAMES,
  FORTUNE_REWARD,
  Match,
  PILE_SIZE,
  roundConfig,
  type CardName,
  type FortuneCall,
  type GameEvent,
  type PlayerId,
  type Result,
} from './index';

function must(r: Result): GameEvent[] {
  if (!r.ok) throw new Error(`Expected ok, got error: ${r.error}`);
  return r.events;
}
function mustFail(r: Result): string {
  if (r.ok) throw new Error('Expected an error');
  return r.error;
}

/** A match in round 1 with the hands emptied, so the test decides every card. */
function setup(seed = 1): Match {
  const m = new Match({ seed });
  m.state.active = 0;
  m.state.firstPlayer = 0;
  for (const p of [0, 1] as PlayerId[]) {
    // The dealt cards go back into the pile, so the player still owns exactly the cards the rules give them.
    m.state.piles[p].draw.push(...m.state.players[p].hand.map((c) => c.name));
    m.state.players[p].hand = [];
    m.state.players[p].visibleDie = 0;
  }
  return m;
}

/** Puts a card of this name in a hand, taking it out of the pile so the player never holds more copies than exist. */
function give(m: Match, p: PlayerId, name: CardName): number {
  const pile = m.state.piles[p].draw;
  const at = pile.indexOf(name);
  if (at >= 0) pile.splice(at, 1);
  const id = m.state.nextCardId++;
  m.state.players[p].hand.push({ id, name });
  return id;
}

const everything = (m: Match, p: PlayerId): CardName[] => [
  ...m.state.piles[p].draw,
  ...m.state.piles[p].used.map((u) => u.name),
  ...m.state.players[p].hand.map((c) => c.name),
  ...m.state.players[p].faceDown.map((f) => f.card.name),
];

function expectWhole(m: Match) {
  for (const p of [0, 1] as PlayerId[]) {
    const all = everything(m, p);
    expect(all).toHaveLength(PILE_SIZE);
    for (const name of CARD_NAMES) expect(all.filter((n) => n === name)).toHaveLength(CARD_DEFS[name].copies);
  }
}

/** Both pass until the round is scored, with these dice and target. */
function endRound(m: Match, dice: [number[], number[]], target = 10) {
  m.state.players[0].dice = dice[0];
  m.state.players[1].dice = dice[1];
  m.state.target = target;
  for (let i = 0; i < 30 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
  expect(['roulette', 'betweenRounds']).toContain(m.state.phase);
}

function nextRound(m: Match) {
  if (m.state.phase === 'roulette') {
    m.state.roulette!.chance = 0; // the loser always survives
    must(m.dispatch({ type: 'spinRoulette' }));
  }
  must(m.dispatch({ type: 'nextRound' }));
}

describe('cards you did not use stay in your hand', () => {
  it('keeps every unplayed card, then deals the new round on top of them', () => {
    const m = setup();
    const a = give(m, 0, 'Rethrow');
    const b = give(m, 0, 'Peek');
    const c = give(m, 1, 'Curse');
    endRound(m, [[4, 3, 3], [3, 3, 3]]); // player 0 wins, so nobody gets a comeback card
    nextRound(m);

    expect(m.state.round).toBe(2);
    const mine = m.state.players[0].hand;
    // Two cards kept, four dealt (round 2 deals four).
    expect(mine).toHaveLength(2 + 4);
    expect(mine.slice(0, 2).map((x) => x.id)).toEqual([a, b]);
    expect(m.state.players[1].hand.map((x) => x.id)).toContain(c);
    // The kept ones are marked so a screen can say so, and the new ones are not.
    expect(m.viewFor(0).me.kept).toEqual([a, b]);
    expect(m.state.piles[0].used).toEqual([]);
    expectWhole(m);
  });

  it('keeps unplayed face-down cards too, and plays nothing out of them', () => {
    const m = setup();
    const lock = give(m, 0, 'Lockdown');
    const rethrow = give(m, 0, 'Rethrow');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: lock, linkedDie: 1 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: rethrow }));
    endRound(m, [[3, 3, 3], [4, 3, 3]]);
    expect(m.state.lastResult!.revealedFaceDown[0].map((x) => x.name).sort()).toEqual(['Lockdown', 'Rethrow']);
    nextRound(m);

    const ids = m.state.players[0].hand.map((x) => x.id);
    expect(ids).toContain(lock);
    expect(ids).toContain(rethrow);
    expect(m.state.players[0].faceDown).toEqual([]);
    expect(m.state.piles[0].used).toEqual([]);
    expectWhole(m);
  });

  it('does not bring back a card that was played, and never holds more copies than exist', () => {
    const m = setup();
    const played = give(m, 0, 'Rethrow');
    const kept = give(m, 0, 'Loaded Dice');
    m.state.players[0].dice = [3, 3, 3];
    must(m.dispatch({ type: 'play', player: 0, cardId: played, params: { die: 0 } }));
    endRound(m, [[3, 3, 3], [4, 3, 3]]);
    nextRound(m);

    const names = m.state.players[0].hand.map((x) => x.name);
    expect(m.state.players[0].hand.some((x) => x.id === played)).toBe(false);
    expect(m.state.players[0].hand.some((x) => x.id === kept)).toBe(true);
    expect(m.state.piles[0].used).toEqual([{ name: 'Rethrow', round: 1 }]);
    for (const name of CARD_NAMES) expect(names.filter((n) => n === name).length).toBeLessThanOrEqual(CARD_DEFS[name].copies);
    expectWhole(m);
  });

  it('adds the loser\'s extra card on top of the kept ones', () => {
    const m = setup();
    give(m, 1, 'Rethrow');
    endRound(m, [[3, 3, 3], [6, 6, 6]]); // player 1 loses
    nextRound(m);
    expect(m.state.players[1].hand).toHaveLength(1 + 4 + 1);
    expect(m.state.players[0].hand).toHaveLength(4);
  });

  it('grows a hand that is never played by exactly what each round deals, and keeps the pile whole', () => {
    const m = setup(9);
    let expected = 0;
    for (let round = 1; round <= 6; round++) {
      const n = m.state.players[0].dice.length;
      // Player 0 sits exactly on the target and player 1 is over it, so player 0 never loses and gets no comeback card.
      endRound(m, [Array(n).fill(2), Array(n).fill(3)], 2 * n);
      expectWhole(m);
      nextRound(m);
      expected += roundConfig(round + 1).cards;
      expect(m.state.players[0].hand).toHaveLength(expected);
      expectWhole(m);
    }
  });
});

describe('Fortune', () => {
  const play = (m: Match, call: FortuneCall) => {
    const id = give(m, 0, 'Fortune');
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { call } }));
  };

  it('now has three calls and turns away any other', () => {
    const m = setup();
    const id = give(m, 0, 'Fortune');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: {} }))).toMatch(/call/i);
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: { call: 'sideways' as FortuneCall } }))).toMatch(/call/i);
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { call: 'exact' } }));
  });

  it('pays 3 when the opponent lands exactly on the target', () => {
    const m = setup();
    play(m, 'exact');
    endRound(m, [[2, 2, 2], [4, 3, 3]], 10); // player 0 is 4 away, player 1 is exactly on it
    const r = m.state.lastResult!;
    expect(r.rewards[0]).toBe(FORTUNE_REWARD.exact);
    expect(FORTUNE_REWARD.exact).toBe(3);
    expect(r.finalDistances).toEqual([1, 0]);
    expect(r.calls[0][0]).toMatchObject({ card: 'Fortune', call: 'exact', outcome: 'hit', oppTotal: 10 });
  });

  it('pays nothing for exact when the opponent is not on the target, and nothing for above or below when they are', () => {
    const miss = setup();
    play(miss, 'exact');
    endRound(miss, [[2, 2, 2], [4, 4, 3]], 10); // 11
    expect(miss.state.lastResult!.rewards[0]).toBe(0);
    expect(miss.state.lastResult!.calls[0][0]).toMatchObject({ outcome: 'miss', oppTotal: 11 });

    for (const call of ['above', 'below'] as FortuneCall[]) {
      const m = setup();
      play(m, call);
      endRound(m, [[2, 2, 2], [4, 3, 3]], 10); // exactly on
      expect(m.state.lastResult!.rewards[0]).toBe(0);
      expect(m.state.lastResult!.calls[0][0]).toMatchObject({ outcome: 'miss' });
    }
  });

  it('still pays 1 for a right above or below', () => {
    const up = setup();
    play(up, 'above');
    endRound(up, [[2, 2, 2], [4, 4, 4]], 10);
    expect(up.state.lastResult!.rewards[0]).toBe(1);
    const down = setup();
    play(down, 'below');
    endRound(down, [[2, 2, 2], [2, 3, 3]], 10);
    expect(down.state.lastResult!.rewards[0]).toBe(1);
  });

  it('can turn a certain loss into a tie when the opponent hits the target exactly', () => {
    const m = setup();
    play(m, 'exact');
    endRound(m, [[3, 3, 3], [4, 3, 3]], 10); // 9 against exactly 10, but the exact call takes 3 off
    const r = m.state.lastResult!;
    expect(r.finalDistances).toEqual([0, 0]);
    expect(r.winner).toBeNull();
  });
});

describe('a Fortune set face down', () => {
  const setDown = (m: Match, call: FortuneCall | undefined, p: PlayerId = 0) => {
    const id = give(m, p, 'Fortune');
    const r = m.dispatch({ type: 'setFaceDown', player: p, cardId: id, call });
    return { id, r };
  };

  it('needs its call chosen when it is set down', () => {
    const m = setup();
    const { r } = setDown(m, undefined);
    expect(mustFail(r)).toMatch(/call/i);
    expect(m.state.players[0].faceDown).toEqual([]);
    expect(m.state.players[0].hand).toHaveLength(1);
    expect(mustFail(setDown(m, 'sideways' as FortuneCall).r)).toMatch(/call/i);
  });

  it('keeps the call to its owner, and costs an action like any other card', () => {
    const m = setup();
    const { id } = setDown(m, 'below');
    expect(m.state.active).toBe(1);
    expect(m.viewFor(0).me.faceDown).toEqual([{ card: { id, name: 'Fortune' }, linkedDie: null, call: 'below' }]);
    expect(JSON.stringify(m.viewFor(1))).not.toMatch(/Fortune|below/);
    expect(m.viewFor(1).opponent.faceDownCount).toBe(1);
  });

  it('takes effect on its own when the round is scored, the same as one played', () => {
    for (const [call, dice, reward] of [
      ['above', [4, 4, 4], 1],
      ['below', [2, 3, 3], 1],
      ['exact', [4, 3, 3], 3],
    ] as Array<[FortuneCall, number[], number]>) {
      const m = setup();
      setDown(m, call);
      endRound(m, [[2, 2, 2], dice], 10);
      const r = m.state.lastResult!;
      expect(r.rewards[0], call).toBe(reward);
      expect(r.calls[0]).toEqual([{ card: 'Fortune', call, outcome: 'hit', oppTotal: dice.reduce((a, b) => a + b, 0) }]);
    }
  });

  it('is judged on the totals as scored, after a Fate Swap', () => {
    const m = setup();
    setDown(m, 'exact');
    const swap = give(m, 1, 'Fate Swap');
    // Player 1 plays Fate Swap on its turn, and player 0, who has a card face down, is asked whether to answer it.
    must(m.dispatch({ type: 'play', player: 1, cardId: swap }));
    expect(m.state.phase).toBe('response');
    must(m.dispatch({ type: 'respond', player: 0 }));
    endRound(m, [[2, 2, 2], [4, 3, 3]], 10);
    // After the swap player 0 is scored as 10 and player 1 as 6, so player 1's scored total is 6, not on the target.
    expect(m.state.lastResult!.scoredTotals).toEqual([10, 6]);
    expect(m.state.lastResult!.calls[0][0]).toMatchObject({ outcome: 'miss', oppTotal: 6 });
  });

  it('works while its owner is jammed, since it is already down', () => {
    const m = setup();
    setDown(m, 'above');
    m.state.players[0].jammed = true;
    endRound(m, [[2, 2, 2], [4, 4, 4]], 10);
    expect(m.state.lastResult!.rewards[0]).toBe(1);
  });

  it('is used up like a played card, not kept, and is still shown with the other face-down cards', () => {
    const m = setup();
    const { id } = setDown(m, 'above');
    endRound(m, [[2, 2, 2], [4, 4, 4]], 10);
    expect(m.state.lastResult!.revealedFaceDown[0].map((c) => c.name)).toEqual(['Fortune']);
    expectWhole(m); // still on the table, in one place only
    nextRound(m);
    expect(m.state.piles[0].used).toEqual([{ name: 'Fortune', round: 1 }]);
    expect(m.state.players[0].hand.some((c) => c.id === id)).toBe(false);
    expect(m.state.players[0].faceDown).toEqual([]);
    expectWhole(m);
  });

  it('cannot be flipped, because there is nothing left to play', () => {
    const m = setup();
    const { id } = setDown(m, 'above');
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.active).toBe(0);
    expect(mustFail(m.dispatch({ type: 'flip', player: 0, cardId: id, params: { call: 'below' } }))).toMatch(/own|scored/i);
  });

  it('does not count as a card the opponent revealed for their Double Agent', () => {
    const m = setup();
    const agent = give(m, 1, 'Double Agent');
    setDown(m, 'above');
    // Player 1 calls "prediction" with Double Agent. A Fortune that takes effect at the end is not a card shown during
    // the round, so the call never settles on it.
    must(m.dispatch({ type: 'play', player: 1, cardId: agent, params: { category: 'prediction' } }));
    endRound(m, [[2, 2, 2], [4, 4, 4]], 10);
    expect(m.state.lastResult!.calls[1][0]).toMatchObject({ card: 'Double Agent', outcome: 'expired' });
  });

  it('only counts a call the player can still make: other cards ignore a call they are sent', () => {
    const m = setup();
    const id = give(m, 0, 'Rethrow');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: id, call: 'above' }));
    expect(m.state.players[0].faceDown[0].call).toBeNull();
  });
});
