import { describe, expect, it } from 'vitest';
import { CARD_DEFS, Match, Rng, type Action, type PlayerId } from '../engine';
import { AVATAR_COUNT, PATRON_COUNT, cleanProfile } from '../net/protocol';
import { Bot } from './bot';
import { BOT_CHARACTERS, BOT_LEVELS, DEFAULT_LEVEL, botCharacter, isBotLevel, type BotLevel } from './levels';

interface Played {
  rounds: [number, number];
  winner: PlayerId;
  refused: string[];
  moves: number;
}

/** One whole match, seat 0 playing level `a` and seat 1 level `b`. */
function play(a: BotLevel, b: BotLevel, seed: number, watch?: (action: Action, m: Match) => void): Played {
  const m = new Match({ seed });
  const bots = [
    new Bot(0, new Rng(seed * 31 + 1), BOT_CHARACTERS[a].options),
    new Bot(1, new Rng(seed * 57 + 3), BOT_CHARACTERS[b].options),
  ];
  const out: Played = { rounds: [0, 0], winner: 0, refused: [], moves: 0 };
  for (let steps = 0; m.state.phase !== 'matchOver'; steps++) {
    if (steps > 6000) throw new Error(`${a} v ${b}, seed ${seed}: did not finish`);
    let result;
    if (m.state.phase === 'roulette') result = m.dispatch({ type: 'spinRoulette' });
    else if (m.state.phase === 'betweenRounds') result = m.dispatch({ type: 'nextRound' });
    else {
      const action = bots.map((x) => x.choose(m.viewFor(x.player))).find((x) => x !== null);
      if (!action) throw new Error(`${a} v ${b}, seed ${seed}: nobody could move in ${m.state.phase}`);
      watch?.(action, m);
      result = m.dispatch(action);
      out.moves++;
      if (!result.ok) out.refused.push(`${JSON.stringify(action)}: ${result.error}`);
    }
    if (result.ok) {
      for (const e of result.events) if (e.type === 'roundEnded' && e.result.winner !== null) out.rounds[e.result.winner]++;
    }
  }
  out.winner = m.state.winner as PlayerId;
  return out;
}

describe('the three bots', () => {
  it('are called Regular, Drunkard and Bartender, and rank Easy, Medium and Hard', () => {
    expect(BOT_LEVELS).toEqual(['regular', 'drunkard', 'bartender']);
    expect(BOT_LEVELS.map((l) => BOT_CHARACTERS[l].name)).toEqual(['Regular', 'Drunkard', 'Bartender']);
    expect(BOT_LEVELS.map((l) => BOT_CHARACTERS[l].difficulty)).toEqual(['Easy', 'Medium', 'Hard']);
    expect(BOT_LEVELS).toContain(DEFAULT_LEVEL);
    for (const l of BOT_LEVELS) expect(botCharacter(l)).toBe(BOT_CHARACTERS[l]);
  });

  it('each have a picture of their own that a profile may use, apart from the eight patrons', () => {
    const pics = BOT_LEVELS.map((l) => BOT_CHARACTERS[l].avatar);
    expect(new Set(pics).size).toBe(3);
    for (const a of pics) {
      expect(a).toBeGreaterThanOrEqual(PATRON_COUNT);
      expect(a).toBeLessThan(AVATAR_COUNT);
      expect(cleanProfile({ name: 'x', avatar: a })).not.toBeNull();
    }
  });

  it('only a real level name counts as a level', () => {
    expect(isBotLevel('drunkard')).toBe(true);
    for (const bad of ['Drunkard', 'hard', '', null, undefined, 3, {}, '__proto__', 'constructor']) expect(isBotLevel(bad)).toBe(false);
  });

  for (const level of BOT_LEVELS) {
    it(`${level}: finishes matches against every level and never has a move refused`, () => {
      let moves = 0;
      for (let seed = 1; seed <= 25; seed++) {
        for (const other of BOT_LEVELS) {
          const o = play(level, other, seed);
          expect(o.refused, `${level} v ${other}, seed ${seed}`).toEqual([]);
          moves += o.moves;
        }
      }
      // A match can end after one round when the first shot of Drink Roulette is the bad one, so only the total counts.
      expect(moves).toBeGreaterThan(500);
    });

    it(`${level}: a card set face down says nothing about whether it is a defense`, () => {
      let down = 0;
      let defenses = 0;
      const turns = { withDefense: 0, withoutDefense: 0 };
      const sets = { withDefense: 0, withoutDefense: 0 };
      for (let seed = 1; seed <= 100; seed++) {
        play(level, level, seed, (action, m) => {
          if (!('player' in action) || action.type === 'respond') return;
          const hand = m.state.players[action.player].hand;
          const key = hand.some((c) => CARD_DEFS[c.name].category === 'defense') ? 'withDefense' : 'withoutDefense';
          turns[key]++;
          if (action.type !== 'setFaceDown') return;
          sets[key]++;
          down++;
          if (CARD_DEFS[hand.find((c) => c.id === action.cardId)!.name].category === 'defense') defenses++;
        });
      }
      expect(down).toBeGreaterThan(100);
      expect(defenses / down).toBeLessThan(0.6);
      const gap = Math.abs(sets.withDefense / turns.withDefense - sets.withoutDefense / turns.withoutDefense);
      expect(gap).toBeLessThan(0.05);
    });
  }

  it('play harder the higher they are: Bartender beats Drunkard beats Regular, over the same matches', () => {
    // Each pair plays the same seeds twice with the seats swapped, so neither side has the first move more often.
    const share = (strong: BotLevel, weak: BotLevel, n: number): number => {
      let won = 0;
      let lost = 0;
      for (let seed = 1; seed <= n; seed++) {
        const first = play(strong, weak, seed);
        const second = play(weak, strong, seed);
        won += first.rounds[0] + second.rounds[1];
        lost += first.rounds[1] + second.rounds[0];
      }
      return won / (won + lost);
    };
    expect(share('drunkard', 'regular', 200)).toBeGreaterThan(0.55);
    expect(share('bartender', 'drunkard', 200)).toBeGreaterThan(0.53);
    expect(share('bartender', 'regular', 200)).toBeGreaterThan(0.62);
  }, 120_000);
});
