import { describe, expect, it } from 'vitest';
import { CARD_DEFS, CARD_NAMES, Match, Rng, type CardName, type PlayerId } from '../engine';
import { Bot } from './bot';

describe('Bot', () => {
  it('finishes 60 matches against itself without making an illegal move', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = new Match({ seed });
      const bots = [new Bot(0, new Rng(seed * 31)), new Bot(1, new Rng(seed * 57))];
      let steps = 0;
      while (m.state.phase !== 'matchOver') {
        if (++steps > 5000) throw new Error(`Seed ${seed} did not finish`);
        if (m.state.phase === 'roulette') {
          m.dispatch({ type: 'spinRoulette' });
          continue;
        }
        if (m.state.phase === 'betweenRounds') {
          m.dispatch({ type: 'nextRound' });
          continue;
        }
        const action = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null);
        if (!action) throw new Error(`Seed ${seed}: nobody could move in phase ${m.state.phase}`);
        const result = m.dispatch(action);
        if (!result.ok) throw new Error(`Seed ${seed}: ${result.error} after ${JSON.stringify(action)}`);
      }
      expect(m.state.winner).not.toBeNull();
    }
  });

  it('does not give away a defense by setting it face down', () => {
    // A card going down must tell you nothing: the bot sets cards down just as often whether or not it holds a defense,
    // and what it sets down is a defense no more than about half the time.
    let down = 0;
    let defenses = 0;
    const turns = { withDefense: 0, withoutDefense: 0 };
    const sets = { withDefense: 0, withoutDefense: 0 };
    for (let seed = 1; seed <= 60; seed++) {
      const m = new Match({ seed });
      const bots = [new Bot(0, new Rng(seed * 31)), new Bot(1, new Rng(seed * 57))];
      for (let steps = 0; m.state.phase !== 'matchOver' && steps < 5000; steps++) {
        if (m.state.phase === 'roulette') { m.dispatch({ type: 'spinRoulette' }); continue; }
        if (m.state.phase === 'betweenRounds') { m.dispatch({ type: 'nextRound' }); continue; }
        const action = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null);
        if (!action) break;
        if ('player' in action && action.type !== 'respond') {
          const hand = m.state.players[action.player].hand;
          const key = hand.some((c) => CARD_DEFS[c.name].category === 'defense') ? 'withDefense' : 'withoutDefense';
          turns[key]++;
          if (action.type === 'setFaceDown') {
            sets[key]++;
            down++;
            if (CARD_DEFS[hand.find((c) => c.id === action.cardId)!.name].category === 'defense') defenses++;
          }
        }
        m.dispatch(action);
      }
    }
    expect(down).toBeGreaterThan(300);
    expect(defenses / down).toBeLessThan(0.6);
    expect(Math.abs(sets.withDefense / turns.withDefense - sets.withoutDefense / turns.withoutDefense)).toBeLessThan(0.05);
  });

  it('does nothing when it is not its move', () => {
    const m = new Match({ seed: 5 });
    const waiting = m.state.active === 0 ? 1 : 0;
    const bot = new Bot(waiting, new Rng(1));
    expect(bot.choose(m.viewFor(waiting))).toBeNull();
  });

  it('keeps every card of both piles accounted for through whole matches', () => {
    let refreshes = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const m = new Match({ seed });
      const bots = [new Bot(0, new Rng(seed * 31)), new Bot(1, new Rng(seed * 57))];
      const check = () => {
        for (const p of [0, 1] as PlayerId[]) {
          const pl = m.state.players[p];
          const pile = m.state.piles[p];
          const all: CardName[] = [...pile.draw, ...pile.used.map((u) => u.name), ...pl.hand.map((c) => c.name), ...pl.faceDown.map((f) => f.card.name)];
          // A card played is in `used` the moment it is played, so nothing is ever in two places or in none.
          for (const name of CARD_NAMES) expect(all.filter((n) => n === name).length).toBe(CARD_DEFS[name].copies);
        }
      };
      let steps = 0;
      while (m.state.phase !== 'matchOver') {
        if (++steps > 5000) throw new Error(`Seed ${seed} did not finish`);
        let result;
        if (m.state.phase === 'roulette') result = m.dispatch({ type: 'spinRoulette' });
        else if (m.state.phase === 'betweenRounds') result = m.dispatch({ type: 'nextRound' });
        else {
          const action = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null);
          if (!action) throw new Error(`Seed ${seed}: nobody could move`);
          result = m.dispatch(action);
        }
        if (!result.ok) throw new Error(result.error);
        refreshes += result.events.filter((e) => e.type === 'pileRefreshed').length;
        check();
      }
    }
    expect(refreshes).toBeGreaterThan(0);
  });
});
