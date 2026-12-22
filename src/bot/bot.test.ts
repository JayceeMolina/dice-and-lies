import { describe, expect, it } from 'vitest';
import { CATEGORIES, Match, Rng, checkPicks, pickLimits, picksTotal } from '../engine';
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

  it('does nothing when it is not its move', () => {
    const m = new Match({ seed: 5 });
    const waiting = m.state.active === 0 ? 1 : 0;
    const bot = new Bot(waiting, new Rng(1));
    expect(bot.choose(m.viewFor(waiting))).toBeNull();
  });

  it('chooses a legal hand every time, whether it counts or not', () => {
    for (let seed = 1; seed <= 40; seed++) {
      for (const counts of [true, false]) {
        const m = new Match({ seed, chooseHands: true });
        const bot = new Bot(0, new Rng(seed * 13), { counts });
        for (let round = 0; round < 4 && m.state.phase === 'betweenRounds'; round++) {
          const view = m.viewFor(0);
          const deal = view.deal!;
          const action = bot.choose(view);
          expect(action?.type).toBe('chooseHand');
          if (action?.type !== 'chooseHand') return;
          expect(checkPicks(action.picks, pickLimits(view.stackSizes, deal.handSize), deal.handSize)).toBeNull();
          expect(picksTotal(action.picks)).toBe(deal.handSize);
          for (const c of CATEGORIES) expect(action.picks[c]).toBeLessThanOrEqual(deal.limits[c]);
          // Once chosen, it waits for the other player.
          expect(m.dispatch(action).ok).toBe(true);
          expect(bot.choose(m.viewFor(0))).toBeNull();
          const other = new Bot(1, new Rng(seed * 7));
          const theirs = other.choose(m.viewFor(1));
          if (theirs) m.dispatch(theirs);
          // Play the round out so the next deal comes up.
          let steps = 0;
          while (m.state.phase !== 'betweenRounds' && m.state.phase !== 'matchOver' && steps++ < 400) {
            if (m.state.phase === 'roulette') m.dispatch({ type: 'spinRoulette' });
            else m.dispatch({ type: 'timeout' });
          }
        }
      }
    }
  });

  it('does not pile its hand into the small Tempo stack', () => {
    let tempo = 0;
    let total = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const m = new Match({ seed, chooseHands: true });
      const bot = new Bot(0, new Rng(seed), { counts: true });
      const action = bot.choose(m.viewFor(0));
      if (action?.type !== 'chooseHand') continue;
      tempo += action.picks.tempo;
      total += picksTotal(action.picks);
    }
    expect(total).toBeGreaterThan(0);
    expect(tempo / total).toBeLessThan(0.3);
  });
});
