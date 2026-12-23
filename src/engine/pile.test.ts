import { describe, expect, it } from 'vitest';
import { CARD_DEFS, CARD_NAMES, Match, PILE_SIZE, Rng, fullPile, newPile, type CardName, type GameEvent, type PlayerId } from './index';

const count = (names: readonly CardName[], name: CardName) => names.filter((n) => n === name).length;

/** Every card a player owns, wherever it is: pile, used, hand or face down. */
function everything(m: Match, p: PlayerId): CardName[] {
  const pl = m.state.players[p];
  const pile = m.state.piles[p];
  return [...pile.draw, ...pile.used.map((u) => u.name), ...pl.hand.map((c) => c.name), ...pl.faceDown.map((f) => f.card.name)];
}

function expectWhole(m: Match) {
  for (const p of [0, 1] as PlayerId[]) {
    const all = everything(m, p);
    expect(all.length).toBe(PILE_SIZE);
    for (const name of CARD_NAMES) expect(count(all, name)).toBe(CARD_DEFS[name].copies);
  }
}

/** Both players pass until the round is over. */
function passRound(m: Match): GameEvent[] {
  const events: GameEvent[] = [];
  for (let i = 0; i < 50 && m.state.phase === 'playing'; i++) {
    const r = m.dispatch({ type: 'pass', player: m.state.active });
    if (r.ok) events.push(...r.events);
  }
  return events;
}

function nextRound(m: Match): GameEvent[] {
  if (m.state.phase === 'roulette') m.dispatch({ type: 'spinRoulette' });
  const r = m.dispatch({ type: 'nextRound' });
  if (!r.ok) throw new Error(r.error);
  return r.events;
}

describe('piles', () => {
  it('give every card a fixed number of copies, and fewer to the stronger ones', () => {
    const pile = fullPile();
    expect(pile.length).toBe(PILE_SIZE);
    for (const name of CARD_NAMES) expect(count(pile, name)).toBe(CARD_DEFS[name].copies);
    expect(CARD_DEFS['Loaded Dice'].copies).toBeLessThan(CARD_DEFS.Rethrow.copies);
    expect(CARD_DEFS.Nullify.copies).toBeLessThan(CARD_DEFS['Dice Shield'].copies);
  });

  it('give a single copy to Peek and Fate Swap only', () => {
    const single = CARD_NAMES.filter((n) => CARD_DEFS[n].copies === 1);
    expect(single.sort()).toEqual(['Fate Swap', 'Peek']);
    for (const name of CARD_NAMES) expect(CARD_DEFS[name].copies).toBeLessThanOrEqual(4);
  });

  it('shuffle the same cards differently for each player, and the same way for the same seed', () => {
    const a = newPile(new Rng(1));
    expect([...a].sort()).toEqual([...fullPile()].sort());
    expect(newPile(new Rng(1))).toEqual(a);
    expect(newPile(new Rng(2))).not.toEqual(a);
    const m = new Match({ seed: 7 });
    expect([...m.state.piles[0].draw, ...m.state.players[0].hand.map((c) => c.name)].sort()).toEqual(
      [...m.state.piles[1].draw, ...m.state.players[1].hand.map((c) => c.name)].sort(),
    );
  });

  it('deal each player from their own pile, so both can hold a single-copy card at once', () => {
    let both = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const m = new Match({ seed });
      expectWhole(m);
      const has = (p: PlayerId, n: CardName) => m.state.players[p].hand.some((c) => c.name === n);
      if (has(0, 'Peek') && has(1, 'Peek')) both++;
      // One player's hand never changes what is left in the other's pile.
      for (const name of CARD_NAMES) {
        expect(count(everything(m, 0), name)).toBe(count(everything(m, 1), name));
      }
    }
    expect(both).toBeGreaterThan(0);
  });

  it('take every unplayed card back into the pile when the round ends', () => {
    let checked = 0;
    // Some seeds end the match after one round (the loser's shot), so try a few and check the ones that go on.
    for (let seed = 3; seed < 30 && checked < 3; seed++) {
      const m = new Match({ seed });
      const dealt = m.state.players[0].hand.map((c) => c.name);
      expect(dealt.length).toBe(4);
      passRound(m);
      if (m.state.phase === 'roulette') m.dispatch({ type: 'spinRoulette' });
      if (m.state.phase === 'matchOver') continue;
      nextRound(m);
      // Nothing was played, so nothing is used, and every card is still somewhere in the player's pile or hand.
      expect(m.state.piles[0].used).toEqual([]);
      expect(m.state.piles[1].used).toEqual([]);
      expectWhole(m);
      checked++;
    }
    expect(checked).toBe(3);
  });

  it('keep a played card out of the pile for two more rounds, then shuffle it back in', () => {
    const m = new Match({ seed: 11 });
    m.state.active = 0;
    const me = m.state.players[0];
    // Put a known card in the hand by trading it with whatever was on top.
    const pile = m.state.piles[0];
    pile.draw.splice(pile.draw.indexOf('Rethrow'), 1);
    const old = me.hand.pop()!;
    pile.draw.push(old.name);
    const rethrow = { id: m.state.nextCardId++, name: 'Rethrow' as const };
    me.hand.push(rethrow);
    expectWhole(m);

    expect(m.dispatch({ type: 'play', player: 0, cardId: rethrow.id, params: { die: 0 } }).ok).toBe(true);
    expect(m.state.piles[0].used).toEqual([{ name: 'Rethrow', round: 1 }]);
    expect(me.hand.some((c) => c.id === rethrow.id)).toBe(false);
    expectWhole(m);

    // Rounds 2 and 3: one Rethrow is out, so one fewer than its copies is anywhere in the pile or hand.
    for (const round of [2, 3]) {
      m.state.phase = 'betweenRounds';
      const events = nextRound(m);
      expect(m.state.round).toBe(round);
      expect(events.some((e) => e.type === 'pileRefreshed')).toBe(false);
      expect(m.state.piles[0].used).toEqual([{ name: 'Rethrow', round: 1 }]);
      const elsewhere = [...m.state.piles[0].draw, ...m.state.players[0].hand.map((c) => c.name)];
      expect(count(elsewhere, 'Rethrow')).toBe(CARD_DEFS.Rethrow.copies - 1);
      expectWhole(m);
    }

    // Round 4: it is back, and everyone can see that it is.
    m.state.phase = 'betweenRounds';
    const events = nextRound(m);
    expect(m.state.round).toBe(4);
    const back = events.filter((e) => e.type === 'pileRefreshed');
    expect(back).toEqual([{ type: 'pileRefreshed', player: 0, cards: ['Rethrow'] }]);
    expect(events.indexOf(back[0])).toBeGreaterThan(events.findIndex((e) => e.type === 'roundStarted'));
    expect(m.state.piles[0].used).toEqual([]);
    expectWhole(m);
  });

  it('let one used card come back while another from the same pile is still out', () => {
    const m = new Match({ seed: 5 });
    m.state.round = 3;
    m.state.piles[0].used = [
      { name: 'Peek', round: 1 },
      { name: 'Nullify', round: 3 },
    ];
    // Take the two cards out of the hand and pile, so the pile is still whole.
    for (const name of ['Peek', 'Nullify'] as const) {
      const inHand = m.state.players[0].hand.findIndex((c) => c.name === name);
      if (inHand >= 0) m.state.players[0].hand.splice(inHand, 1);
      const inPile = m.state.piles[0].draw.indexOf(name);
      if (inPile >= 0) m.state.piles[0].draw.splice(inPile, 1);
    }
    m.state.phase = 'betweenRounds';
    const events = nextRound(m);
    expect(m.state.round).toBe(4);
    expect(events.filter((e) => e.type === 'pileRefreshed')).toEqual([{ type: 'pileRefreshed', player: 0, cards: ['Peek'] }]);
    expect(m.state.piles[0].used).toEqual([{ name: 'Nullify', round: 3 }]);
  });

  it('refresh in the middle of a round when Double Agent draws from an empty pile', () => {
    const m = new Match({ seed: 4 });
    m.state.active = 0;
    const pile = m.state.piles[0];
    pile.used = pile.draw.map((name) => ({ name, round: 1 }));
    pile.draw = [];
    const agent = { id: m.state.nextCardId++, name: 'Double Agent' as const };
    m.state.players[0].hand.push(agent);
    m.state.players[1].hand.push({ id: m.state.nextCardId++, name: 'Rethrow' });
    const r1 = m.dispatch({ type: 'play', player: 0, cardId: agent.id, params: { category: 'manipulation' } });
    expect(r1.ok).toBe(true);
    m.state.active = 1;
    m.state.actionsLeft = 1;
    const rethrow = m.state.players[1].hand.find((c) => c.name === 'Rethrow')!;
    const before = m.state.players[0].hand.length;
    const r2 = m.dispatch({ type: 'play', player: 1, cardId: rethrow.id, params: { die: 0 } });
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    expect(r2.events.some((e) => e.type === 'predictionHit')).toBe(true);
    expect(r2.events.some((e) => e.type === 'pileRefreshed' && e.player === 0)).toBe(true);
    expect(m.state.piles[0].used).toEqual([]);
    expect(m.state.players[0].hand.length).toBe(before + 1);
  });

  it('never put the pile in what a player is sent', () => {
    const m = new Match({ seed: 2 });
    for (const p of [0, 1] as PlayerId[]) {
      const json = JSON.stringify(m.viewFor(p));
      expect(json).not.toContain('piles');
      expect(json).not.toContain('"used"');
    }
  });
});
