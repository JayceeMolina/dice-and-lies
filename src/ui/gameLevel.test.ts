import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOT_CHARACTERS, BOT_LEVELS, DEFAULT_LEVEL, type BotLevel } from '../bot/levels';
import { answerCheer } from '../bot/emote';
import { Rng } from '../engine/rng';
import { Game, YOU } from './game';

let open: Game | null = null;
afterEach(() => {
  open?.stop();
  open = null;
  vi.useRealTimers();
});

describe('a game against each bot', () => {
  it('shows the bot you picked, by its name and picture, and plays that bot after a rematch too', () => {
    vi.useFakeTimers();
    for (const level of BOT_LEVELS) {
      const game = (open = new Game(() => {}, level));
      expect(game.level).toBe(level);
      expect(game.rival).toEqual({ name: BOT_CHARACTERS[level].name, avatar: BOT_CHARACTERS[level].avatar });
      game.newMatch();
      expect(game.level).toBe(level);
      expect(game.rival.name).toBe(BOT_CHARACTERS[level].name);
      game.stop();
    }
  });

  it('plays the default bot when none is picked', () => {
    vi.useFakeTimers();
    const game = (open = new Game(() => {}));
    expect(game.level).toBe(DEFAULT_LEVEL);
  });

  for (const level of BOT_LEVELS as readonly BotLevel[]) {
    it(`${level}: a whole match to the end never gets stuck on the bot's move`, () => {
      vi.useFakeTimers();
      const game = (open = new Game(() => {}, level));
      // You pass every turn and let every attack through. The bot has to keep the game moving by itself.
      for (let step = 0; step < 4000 && game.view.phase !== 'matchOver'; step++) {
        const v = game.view;
        if (v.phase === 'roulette') game.act({ type: 'spinRoulette' });
        else if (v.phase === 'betweenRounds') game.act({ type: 'nextRound' });
        else if (v.phase === 'response' && v.respond) game.act({ type: 'respond', player: YOU });
        else if (v.phase === 'playing' && v.active === YOU) game.act({ type: 'pass', player: YOU });
        else vi.advanceTimersByTime(1000);
      }
      expect(game.view.phase).toBe('matchOver');
      expect(game.error).toBe('');
    });
  }
});

describe('raising a glass with each bot', () => {
  it('the Drunkard nearly always joins in, and the Bartender only about half the time', () => {
    const rate = (level: BotLevel): number => {
      const rng = new Rng(7);
      let yes = 0;
      for (let i = 0; i < 4000; i++) if (answerCheer(rng, BOT_CHARACTERS[level].cheerYes).accept) yes++;
      return yes / 4000;
    };
    expect(rate('drunkard')).toBeGreaterThan(0.92);
    expect(rate('regular')).toBeGreaterThan(0.64);
    expect(rate('regular')).toBeLessThan(0.76);
    expect(rate('bartender')).toBeGreaterThan(0.44);
    expect(rate('bartender')).toBeLessThan(0.56);
  });
});
