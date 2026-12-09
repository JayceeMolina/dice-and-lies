import { describe, expect, it } from 'vitest';
import { Match, Rng } from '../engine';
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
});
