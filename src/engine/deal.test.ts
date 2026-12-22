import { describe, expect, it } from 'vitest';
import { Bot } from '../bot/bot';
import {
  CARD_DEFS,
  CARD_NAMES,
  CATEGORIES,
  Match,
  REFILL_BELOW,
  Rng,
  blankPicks,
  checkPicks,
  fitPicks,
  newStacks,
  pickLimits,
  picksTotal,
  refillIfLow,
  remainingInStacks,
  roundConfig,
  stackContents,
  suggestPicks,
  unseen,
  type CardCategory,
  type CardName,
  type GameEvent,
  type PlayerId,
  type Result,
} from './index';

function must(r: Result): GameEvent[] {
  if (!r.ok) throw new Error(`Expected ok, got error: ${r.error}`);
  return r.events;
}
const mustFail = (r: Result): string => {
  if (r.ok) throw new Error('Expected an error');
  return r.error;
};

const FULL = CARD_NAMES.reduce((n, name) => n + CARD_DEFS[name].copies, 0);

/** Both players lock in a fair random hand. */
function dealBoth(m: Match): GameEvent[] {
  const events: GameEvent[] = [];
  for (const p of [0, 1] as PlayerId[]) {
    const picks = m.suggestHand(p);
    if (picks) events.push(...must(m.dispatch({ type: 'chooseHand', player: p, picks })));
  }
  return events;
}

/** Where every copy of every card is, from the engine's own state. Used to check that none is ever lost or made up. */
function everyCard(m: Match): Record<string, number> {
  const s = m.state;
  const all: Record<string, number> = {};
  const add = (n: CardName) => (all[n] = (all[n] ?? 0) + 1);
  for (const c of CATEGORIES) {
    s.stacks[c].cards.forEach(add);
    s.stacks[c].discard.forEach(add);
  }
  s.burned.forEach(add);
  s.table.forEach((c) => add(c.name));
  for (const p of s.players) {
    p.hand.forEach((c) => add(c.name));
    p.faceDown.forEach((f) => add(f.card.name));
  }
  if (s.pending) add(s.pending.resolved.card.name);
  return all;
}

/** Plays whole matches with two bots, calling `check` after every accepted action. */
function playMatches(seeds: number[], check: (m: Match, step: number) => void, maxSteps = 700): void {
  for (const seed of seeds) {
    const m = new Match({ seed, chooseHands: true });
    const bots = [new Bot(0, new Rng(seed * 7 + 1)), new Bot(1, new Rng(seed * 13 + 2))];
    check(m, 0);
    for (let step = 1; step <= maxSteps && m.state.phase !== 'matchOver'; step++) {
      const s = m.state;
      if (s.phase === 'betweenRounds') dealBoth(m);
      else if (s.phase === 'roulette') must(m.dispatch({ type: 'spinRoulette' }));
      else {
        const who: PlayerId = s.phase === 'response' ? (s.pending!.resolved.actor === 0 ? 1 : 0) : s.active;
        let action = bots[who].choose(m.viewFor(who));
        if (!action) action = s.phase === 'response' ? { type: 'respond', player: who } : { type: 'pass', player: who };
        const r = m.dispatch(action);
        if (!r.ok) m.dispatch(s.phase === 'response' ? { type: 'respond', player: who } : { type: 'pass', player: who });
      }
      check(m, step);
    }
  }
}

describe('the stacks', () => {
  it('hold every card once per copy, six stacks, one per category', () => {
    const stacks = newStacks(new Rng(1));
    let total = 0;
    for (const c of CATEGORIES) {
      expect([...stacks[c].cards].sort()).toEqual([...stackContents(c)].sort());
      expect(stacks[c].cards.every((n) => CARD_DEFS[n].category === c)).toBe(true);
      total += stacks[c].cards.length;
    }
    expect(total).toBe(FULL);
    expect(FULL).toBe(38);
  });

  it('shuffle differently for different seeds but the same for the same seed', () => {
    const a = newStacks(new Rng(1)).sabotage.cards.join();
    expect(newStacks(new Rng(1)).sabotage.cards.join()).toBe(a);
    expect(newStacks(new Rng(2)).sabotage.cards.join()).not.toBe(a);
  });

  it('are shuffled back together with their discards only when they run low', () => {
    const stack = { cards: ['Curse', 'Jam', 'Curse', 'Jam'] as CardName[], discard: ['Corruption'] as CardName[] };
    expect(refillIfLow(stack, new Rng(1))).toBe(false);
    stack.cards.pop();
    expect(stack.cards.length).toBeLessThan(REFILL_BELOW);
    expect(refillIfLow(stack, new Rng(1))).toBe(true);
    expect(stack.cards).toHaveLength(4);
    expect(stack.discard).toHaveLength(0);
    // With nothing in the discard there is nothing to shuffle in.
    expect(refillIfLow({ cards: ['Stall'], discard: [] }, new Rng(1))).toBe(false);
  });
});

describe('choosing a hand', () => {
  const sizes = { manipulation: 5, defense: 7, prediction: 8, sabotage: 8, tempo: 3, highrisk: 7 };

  it('limits each stack to a third of what is in it and half of your hand', () => {
    expect(pickLimits(sizes, 4)).toEqual({ manipulation: 1, defense: 2, prediction: 2, sabotage: 2, tempo: 1, highrisk: 2 });
    expect(pickLimits(sizes, 8)).toEqual({ manipulation: 1, defense: 2, prediction: 2, sabotage: 2, tempo: 1, highrisk: 2 });
  });

  it('opens up the fullest stacks, never past half of them, when the thirds cannot fill a hand', () => {
    const thin = { manipulation: 5, defense: 5, prediction: 5, sabotage: 5, tempo: 3, highrisk: 5 };
    const limits = pickLimits(thin, 8);
    expect(limits).toEqual({ manipulation: 2, defense: 2, prediction: 1, sabotage: 1, tempo: 1, highrisk: 1 });
    for (const c of CATEGORIES) expect(limits[c] * 2).toBeLessThanOrEqual(thin[c]);
  });

  it("turns last round's mix into a legal hand for this round, with no luck", () => {
    const last = { ...blankPicks(), defense: 2, prediction: 2, sabotage: 2, tempo: 1 };
    const limits = pickLimits(sizes, 8);
    // One more card than last time: the piles you used most are topped up first.
    const more = fitPicks(last, limits, 8);
    expect(checkPicks(more, limits, 8)).toBeNull();
    expect(more.tempo).toBe(1);
    // Fewer cards: trimmed from the biggest pile.
    const fewer = fitPicks(last, limits, 4);
    expect(checkPicks(fewer, pickLimits(sizes, 4), 4)).toBeNull();
    // Something no longer allowed is cut back to the limit.
    const greedy = fitPicks({ ...blankPicks(), manipulation: 4, defense: 2, highrisk: 2 }, limits, 8);
    expect(greedy.manipulation).toBeLessThanOrEqual(limits.manipulation);
    expect(checkPicks(greedy, limits, 8)).toBeNull();
    // Always the same answer for the same input.
    expect(fitPicks(last, limits, 8)).toEqual(more);
  });

  it('refuses a choice that is the wrong size, over a limit, or not whole numbers', () => {
    const limits = pickLimits(sizes, 4);
    const ok = { ...blankPicks(), defense: 2, sabotage: 1, prediction: 1 };
    expect(checkPicks(ok, limits, 4)).toBeNull();
    expect(checkPicks({ ...ok, prediction: 0 }, limits, 4)).toMatch(/exactly 4/);
    expect(checkPicks({ ...blankPicks(), tempo: 2, defense: 2 }, limits, 4)).toMatch(/at most 1/);
    expect(checkPicks({ ...ok, defense: 1.5 }, limits, 4)).toMatch(/whole number/);
    expect(checkPicks({ ...ok, defense: -1, sabotage: 4 }, limits, 4)).toMatch(/whole number/);
    expect(checkPicks(null, limits, 4)).toMatch(/Choose/);
    expect(checkPicks({ defense: 4 }, limits, 4)).toMatch(/whole number/);
  });

  it('always has room for a full hand, for either player, at every deal of every match', () => {
    playMatches([1, 2, 3, 4, 5, 6], (m) => {
      const deal = m.viewFor(0).deal;
      if (!deal) return;
      for (const size of [deal.handSize, deal.opponentHandSize]) {
        expect(picksTotal(pickLimits(m.viewFor(0).stackSizes, size))).toBeGreaterThanOrEqual(size);
      }
    });
  });

  it('suggests a legal hand every time', () => {
    const rng = new Rng(9);
    for (let i = 0; i < 300; i++) {
      const size = rng.pick([4, 5, 6, 7, 8, 9]);
      const limits = pickLimits(sizes, size);
      expect(checkPicks(suggestPicks(sizes, limits, size, rng), limits, size)).toBeNull();
    }
  });
});

describe('a match where players choose their hands', () => {
  it('waits for both hands before round 1, with nothing dealt yet', () => {
    const m = new Match({ seed: 4, chooseHands: true });
    expect(m.state.phase).toBe('betweenRounds');
    expect(m.state.round).toBe(0);
    const v = m.viewFor(0);
    expect(v.deal).toMatchObject({ handSize: 4, opponentHandSize: 4, chosen: false, opponentChosen: false });
    expect(m.state.players[0].hand).toHaveLength(0);
    expect(mustFail(m.dispatch({ type: 'nextRound' }))).toMatch(/choose your hand/i);
    expect(mustFail(m.dispatch({ type: 'pass', player: 0 }))).toMatch(/cannot take a turn/i);
  });

  it('keeps one player choice secret until both have chosen, then deals exactly what was chosen', () => {
    const m = new Match({ seed: 4, chooseHands: true });
    const mine = { ...blankPicks(), defense: 2, sabotage: 1, manipulation: 1 };
    const theirs = { ...blankPicks(), prediction: 2, highrisk: 1, tempo: 1 };
    const before = m.viewFor(1);
    must(m.dispatch({ type: 'chooseHand', player: 0, picks: mine }));
    expect(m.viewFor(0).deal?.chosen).toBe(true);
    expect(m.viewFor(1).deal).toMatchObject({ chosen: false, opponentChosen: true });
    // The only thing the other player learns is that they have chosen, not what.
    const after = structuredClone(m.viewFor(1));
    after.deal!.opponentChosen = false;
    expect(after).toEqual(before);
    expect(mustFail(m.dispatch({ type: 'chooseHand', player: 0, picks: mine }))).toMatch(/already/i);
    const events = must(m.dispatch({ type: 'chooseHand', player: 1, picks: theirs }));

    expect(m.state.phase).toBe('playing');
    expect(m.state.round).toBe(1);
    expect(events.find((e) => e.type === 'handsDealt')).toMatchObject({ shapes: [mine, theirs] });
    const shape = (p: PlayerId) => {
      const out = blankPicks();
      for (const c of m.state.players[p].hand) out[CARD_DEFS[c.name].category] += 1;
      return out;
    };
    expect(shape(0)).toEqual(mine);
    expect(shape(1)).toEqual(theirs);
    // Each player sees the other's shape, never the cards.
    expect(m.viewFor(0).opponent.unplayed).toEqual(theirs);
    expect(m.viewFor(1).opponent.unplayed).toEqual(mine);
    expect(m.viewFor(0).opponent).not.toHaveProperty('hand');
    // The stacks went down by what both took.
    expect(m.viewFor(0).stackSizes.defense).toBe(7 - 2);
    expect(m.viewFor(0).stackSizes.prediction).toBe(8 - 2);
  });

  it('refuses an illegal choice and a choice at the wrong time', () => {
    const m = new Match({ seed: 4, chooseHands: true });
    expect(mustFail(m.dispatch({ type: 'chooseHand', player: 0, picks: { ...blankPicks(), tempo: 4 } }))).toMatch(/at most 1/);
    expect(mustFail(m.dispatch({ type: 'chooseHand', player: 0, picks: { ...blankPicks(), defense: 1 } }))).toMatch(/exactly 4/);
    dealBoth(m);
    expect(mustFail(m.dispatch({ type: 'chooseHand', player: 0, picks: blankPicks() }))).toMatch(/cannot choose/i);
  });

  it('gives the round loser one more card to take next round, one time only', () => {
    const m = new Match({ seed: 6, chooseHands: true });
    dealBoth(m);
    m.state.players[0].dice = [6, 6, 6];
    m.state.players[1].dice = [1, 1, 1];
    m.state.target = 18;
    for (let i = 0; i < 12 && m.state.phase === 'playing'; i++) m.dispatch({ type: 'pass', player: m.state.active });
    expect(m.state.lastResult?.loser).toBe(1);
    if (m.state.phase === 'roulette') must(m.dispatch({ type: 'spinRoulette' }));
    if (m.state.phase === 'matchOver') return;
    expect(m.viewFor(1).deal?.handSize).toBe(roundConfig(2).cards + 1);
    expect(m.viewFor(0).deal?.handSize).toBe(roundConfig(2).cards);
    expect(m.viewFor(0).deal?.opponentHandSize).toBe(roundConfig(2).cards + 1);
    dealBoth(m);
    expect(m.state.players[1].hand).toHaveLength(roundConfig(2).cards + 1);
  });

  it('can be rebuilt from a replay, hands and all', () => {
    const a = new Match({ seed: 31, chooseHands: true, recordReplay: true });
    const bots = [new Bot(0, new Rng(1)), new Bot(1, new Rng(2))];
    for (let i = 0; i < 200 && a.state.phase !== 'matchOver'; i++) {
      const s = a.state;
      if (s.phase === 'betweenRounds') dealBoth(a);
      else if (s.phase === 'roulette') a.dispatch({ type: 'spinRoulette' });
      else {
        const who: PlayerId = s.phase === 'response' ? (s.pending!.resolved.actor === 0 ? 1 : 0) : s.active;
        const act = bots[who].choose(a.viewFor(who)) ?? { type: 'pass' as const, player: who };
        if (!a.dispatch(act).ok) a.dispatch(s.phase === 'response' ? { type: 'respond', player: who } : { type: 'pass', player: who });
      }
    }
    const replay = a.exportReplay();
    expect(replay.chooseHands).toBe(true);
    const b = new Match({ seed: replay.seed, chooseHands: replay.chooseHands });
    for (const action of replay.actions) must(b.dispatch(action));
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
  });
});

describe('counting', () => {
  it('never loses or makes up a card: every copy is somewhere, in every state of every match', () => {
    playMatches([11, 12, 13, 14, 15, 16, 17, 18], (m, step) => {
      const found = everyCard(m);
      for (const name of CARD_NAMES) {
        expect(found[name] ?? 0, `${name} at step ${step}`).toBe(CARD_DEFS[name].copies);
      }
    });
  });

  it('adds up for both players: stack + their unplayed cards = copies you cannot place, category by category', () => {
    let checked = 0;
    playMatches([21, 22, 23, 24, 25, 26], (m) => {
      for (const p of [0, 1] as PlayerId[]) {
        const v = m.viewFor(p);
        for (const c of CATEGORIES) {
          const unplaced = CARD_NAMES.filter((n) => CARD_DEFS[n].category === c).reduce((n, name) => n + unseen(name, v.count), 0);
          expect(v.stackSizes[c] + v.opponent.unplayed[c], `${c} for player ${p}`).toBe(unplaced);
        }
        checked += 1;
      }
    });
    expect(checked).toBeGreaterThan(500);
  });

  it('shows exactly what is left in each stack between rounds, worked out only from public facts', () => {
    let deals = 0;
    playMatches([31, 32, 33, 34, 35], (m) => {
      const deal = m.viewFor(0).deal;
      if (!deal) return;
      deals += 1;
      for (const c of CATEGORIES) {
        const actual: Partial<Record<CardName, number>> = {};
        for (const n of m.state.stacks[c].cards) actual[n] = (actual[n] ?? 0) + 1;
        expect(deal.stacks[c], c).toEqual(actual);
      }
      // Both players are told the same.
      expect(m.viewFor(1).deal?.stacks).toEqual(deal.stacks);
    });
    expect(deals).toBeGreaterThan(10);
  });

  it('tracks the opponent shape as they play, but keeps an unanswered attack unnamed', () => {
    const m = new Match({ seed: 8, chooseHands: true });
    must(m.dispatch({ type: 'chooseHand', player: 0, picks: { ...blankPicks(), sabotage: 2, defense: 1, manipulation: 1 } }));
    must(m.dispatch({ type: 'chooseHand', player: 1, picks: { ...blankPicks(), sabotage: 1, defense: 2, prediction: 1 } }));
    const a = m.state.active;
    const d: PlayerId = a === 0 ? 1 : 0;
    const me = m.state.players[a];
    const opp = m.state.players[d];
    // Make the opponent able to answer, so the attack waits.
    const down = opp.hand.find((c) => CARD_DEFS[c.name].category === 'defense')!;
    opp.hand = opp.hand.filter((c) => c.id !== down.id);
    opp.faceDown.push({ card: down, linkedDie: 0 });
    const curse = me.hand.find((c) => c.name === 'Curse') ?? { id: m.state.nextCardId++, name: 'Curse' as CardName };
    if (!me.hand.some((c) => c.id === curse.id)) me.hand.push(curse);
    const before = m.viewFor(d).opponent.unplayed;
    must(m.dispatch({ type: 'play', player: a, cardId: curse.id, params: { target: 0 } }));
    expect(m.state.phase).toBe('response');
    // The defender sees the same shape as before: the attack still counts as unplayed, so its category is not given away.
    expect(m.viewFor(d).opponent.unplayed).toEqual(before);
    must(m.dispatch({ type: 'respond', player: d }));
    // Now it is named, and the shape drops by one sabotage card.
    expect(m.viewFor(d).opponent.unplayed.sabotage).toBe(before.sabotage - 1);
    expect(m.viewFor(d).count.open.Curse).toBe(1);
  });

  it('sends every card to the public discard when the round ends, and shows the hands first', () => {
    const m = new Match({ seed: 9, chooseHands: true });
    dealBoth(m);
    const held = m.state.players.map((p) => p.hand.map((c) => c.name));
    for (let i = 0; i < 12 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
    const result = m.state.lastResult!;
    expect(result.revealedHand.map((h) => h.map((c) => c.name))).toEqual(held);
    for (const p of m.state.players) {
      expect(p.hand).toHaveLength(0);
      expect(p.faceDown).toHaveLength(0);
    }
    const inDiscard = CATEGORIES.reduce((n, c) => n + m.state.stacks[c].discard.length, 0);
    expect(inDiscard).toBe(held[0].length + held[1].length);
    // Both players can see the discard in their count.
    const open = Object.values(m.viewFor(0).count.open).reduce((a, b) => a + (b ?? 0), 0);
    expect(open).toBe(inDiscard);
  });

  it('burns a played Peek, Jam or Fate Swap for good, and returns an unplayed one to its stack', () => {
    const m = new Match({ seed: 12, chooseHands: true });
    // Neither player takes sabotage or prediction, so every Jam and Peek is still in its stack.
    const hand = { ...blankPicks(), manipulation: 1, defense: 2, tempo: 1 };
    must(m.dispatch({ type: 'chooseHand', player: 0, picks: hand }));
    must(m.dispatch({ type: 'chooseHand', player: 1, picks: hand }));
    const a = m.state.active;
    const b: PlayerId = a === 0 ? 1 : 0;
    const take = (c: CardCategory, name: CardName) => {
      m.state.stacks[c].cards.splice(m.state.stacks[c].cards.indexOf(name), 1);
      return { id: m.state.nextCardId++, name };
    };
    const jam = take('sabotage', 'Jam');
    const peek = take('prediction', 'Peek');
    m.state.players[a].hand.push(jam);
    m.state.players[b].hand.push(peek);
    must(m.dispatch({ type: 'play', player: a, cardId: jam.id }));
    for (let i = 0; i < 12 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
    expect(m.state.burned).toEqual(['Jam']);
    expect(m.state.stacks.prediction.discard).toContain('Peek');
    expect(m.state.stacks.sabotage.discard).not.toContain('Jam');
    expect(m.viewFor(0).count.gone.Jam).toBe(1);
    expect(m.viewFor(1).count.gone.Jam).toBe(1);
    // One Jam is gone, so only one is left to find.
    expect(unseen('Jam', m.viewFor(0).count)).toBe(1);
  });

  it('shuffles a low stack together with its discards before the deal, and says so', () => {
    const m = new Match({ seed: 14, chooseHands: true });
    dealBoth(m);
    for (let i = 0; i < 12 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
    if (m.state.phase === 'roulette') must(m.dispatch({ type: 'spinRoulette' }));
    const deal = m.viewFor(0).deal!;
    for (const c of CATEGORIES) {
      const size = m.state.stacks[c].cards.length;
      const left = m.state.stacks[c].discard.length;
      if (deal.reshuffled.includes(c)) {
        expect(left, c).toBe(0);
        const burnedHere = m.state.burned.filter((n) => CARD_DEFS[n].category === c).length;
        expect(size, c).toBe(stackContents(c).length - burnedHere);
      } else {
        expect(size >= REFILL_BELOW || left === 0, c).toBe(true);
      }
    }
    // Every stack that was low has been refilled, so the full list of what is in it is public again.
    expect(remainingInStacks(m.viewFor(0).count)).toEqual(deal.stacks);
  });

  it('Double Agent draws from the stack of the category it named', () => {
    const m = new Match({ seed: 16, chooseHands: true });
    dealBoth(m);
    const a = m.state.active;
    const b: PlayerId = a === 0 ? 1 : 0;
    m.state.players[a].hand = [{ id: m.state.nextCardId++, name: 'Double Agent' }];
    m.state.players[b].hand = [{ id: m.state.nextCardId++, name: 'Overtime' }];
    const agent = m.state.players[a].hand[0].id;
    const before = m.state.stacks.tempo.cards.length;
    const beforeOther = CATEGORIES.filter((c) => c !== 'tempo').map((c) => m.state.stacks[c].cards.length);
    must(m.dispatch({ type: 'play', player: a, cardId: agent, params: { category: 'tempo' } }));
    const events = must(m.dispatch({ type: 'play', player: b, cardId: m.state.players[b].hand[0].id }));
    expect(events.some((e) => e.type === 'predictionHit')).toBe(true);
    expect(m.state.players[a].hand).toHaveLength(1);
    expect(CARD_DEFS[m.state.players[a].hand[0].name].category).toBe('tempo');
    expect(m.state.stacks.tempo.cards.length).toBe(before - 1);
    expect(CATEGORIES.filter((c) => c !== 'tempo').map((c) => m.state.stacks[c].cards.length)).toEqual(beforeOther);
  });

  it('deals a random hand by itself when nobody chooses, and waits for nextRound as before', () => {
    const m = new Match({ seed: 3 });
    expect(m.state.players[0].hand).toHaveLength(4);
    expect(m.state.players[1].hand).toHaveLength(4);
    expect(m.viewFor(0).deal).toBeNull();
    for (let i = 0; i < 12 && m.state.phase === 'playing'; i++) m.dispatch({ type: 'pass', player: m.state.active });
    if (m.state.phase === 'roulette') must(m.dispatch({ type: 'spinRoulette' }));
    expect(m.state.phase).toBe('betweenRounds');
    const loser = m.state.lastResult?.loser ?? null;
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.state.round).toBe(2);
    expect(m.state.players[0].hand).toHaveLength(4 + (loser === 0 ? 1 : 0));
    expect(m.state.players[1].hand).toHaveLength(4 + (loser === 1 ? 1 : 0));
  });
});
