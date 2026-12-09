import { describe, expect, it } from 'vitest';
import {
  Match,
  Rng,
  lossesToChance,
  roundConfig,
  type Action,
  type CardCategory,
  type CardName,
  type GameEvent,
  type PlayerId,
  type Result,
} from './index';

// ----------------------------------------------------------------- helpers

function setup(seed = 1): Match {
  const m = new Match({ seed });
  m.state.active = 0;
  for (const p of m.state.players) {
    p.hand = [];
    p.visibleDie = 0;
  }
  return m;
}

function give(m: Match, p: PlayerId, name: CardName): number {
  const id = m.state.nextCardId++;
  m.state.players[p].hand.push({ id, name });
  return id;
}

function setDice(m: Match, p: PlayerId, values: number[]) {
  m.state.players[p].dice = values;
}

function must(r: Result): GameEvent[] {
  if (!r.ok) throw new Error(`Expected ok, got error: ${r.error}`);
  return r.events;
}

function mustFail(r: Result): string {
  if (r.ok) throw new Error('Expected an error');
  return r.error;
}

const hasEvent = (events: GameEvent[], type: GameEvent['type']) => events.some((e) => e.type === type);

// ------------------------------------------------------------------ config

describe('config', () => {
  it('scales dice, targets and cards by round', () => {
    expect(roundConfig(1)).toEqual({ dice: 3, targetMin: 7, targetMax: 14, cards: 4 });
    expect(roundConfig(2).cards).toBe(4);
    expect(roundConfig(3)).toEqual({ dice: 4, targetMin: 10, targetMax: 18, cards: 5 });
    expect(roundConfig(5)).toEqual({ dice: 5, targetMin: 13, targetMax: 22, cards: 6 });
    expect(roundConfig(12).cards).toBe(6);
  });

  it('follows the Fate Roulette table', () => {
    expect([1, 2, 3, 4, 5, 6].map(lossesToChance)).toEqual([1 / 6, 1 / 5, 1 / 4, 1 / 3, 1 / 2, 1]);
    expect(lossesToChance(8)).toBe(1);
  });
});

// ------------------------------------------------------------------- setup

describe('round setup', () => {
  it('deals dice, a visible die, cards and a target in range', () => {
    const m = new Match({ seed: 42 });
    const s = m.state;
    expect(s.round).toBe(1);
    expect(s.target).toBeGreaterThanOrEqual(7);
    expect(s.target).toBeLessThanOrEqual(14);
    for (const p of s.players) {
      expect(p.dice).toHaveLength(3);
      expect(p.hand).toHaveLength(4);
      expect(p.visibleDie).toBeGreaterThanOrEqual(0);
      expect(p.visibleDie).toBeLessThan(3);
      expect(p.dice.every((d) => d >= 1 && d <= 6)).toBe(true);
    }
  });

  it('alternates the first player and grows the round', () => {
    const m = setup(7);
    const first = m.state.firstPlayer;
    setDice(m, 0, [1, 1, 1]);
    setDice(m, 1, [1, 1, 1]);
    must(m.dispatch({ type: 'pass', player: m.state.active }));
    must(m.dispatch({ type: 'pass', player: m.state.active }));
    expect(m.state.phase).toBe('betweenRounds');
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.state.round).toBe(2);
    expect(m.state.firstPlayer).toBe(first === 0 ? 1 : 0);

    setDice(m, 0, [1, 1, 1]);
    setDice(m, 1, [1, 1, 1]);
    must(m.dispatch({ type: 'pass', player: m.state.active }));
    must(m.dispatch({ type: 'pass', player: m.state.active }));
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.state.round).toBe(3);
    expect(m.state.players[0].dice).toHaveLength(4);
    expect(m.state.players[0].hand).toHaveLength(5);
  });
});

// ------------------------------------------------------------ turns, scoring

describe('turns and scoring', () => {
  it('rejects actions out of turn', () => {
    const m = setup();
    expect(mustFail(m.dispatch({ type: 'pass', player: 1 }))).toMatch(/not your turn/i);
  });

  it('ends the round after two passes in a row', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.phase).toBe('playing');
    const events = must(m.dispatch({ type: 'pass', player: 1 }));
    expect(hasEvent(events, 'roundEnded')).toBe(true);
    expect(m.state.lastResult?.winner).toBe(0);
    expect(m.state.lastResult?.loser).toBe(1);
    expect(m.state.phase).toBe('roulette');
    expect(m.state.roulette).toEqual({ player: 1, chance: 1 / 6, lossesAfter: 1 });
  });

  it('a pass does not lock you out when the opponent acts', () => {
    const m = setup();
    give(m, 1, 'Rewind');
    const id = m.state.players[1].hand[0].id;
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'play', player: 1, cardId: id, params: { die: 0 } }));
    expect(m.state.phase).toBe('playing');
    expect(m.state.active).toBe(0);
    expect(m.state.passes).toBe(0);
  });

  it('a tie has no loser and no roulette', () => {
    const m = setup();
    setDice(m, 0, [2, 2, 2]);
    setDice(m, 1, [4, 4, 4]);
    m.state.target = 9; // distance 3 each
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.lastResult?.winner).toBeNull();
    expect(m.state.phase).toBe('betweenRounds');
    expect(m.state.roulette).toBeNull();
  });

  it('All In makes the loser count two losses', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    const id = give(m, 0, 'All In');
    must(m.dispatch({ type: 'play', player: 0, cardId: id }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.roulette).toEqual({ player: 1, chance: 1 / 5, lossesAfter: 2 });
  });

  it('Fate Swap exchanges totals at scoring', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    const id = give(m, 1, 'Fate Swap');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'play', player: 1, cardId: id }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.lastResult?.scoredTotals).toEqual([18, 9]);
    expect(m.state.lastResult?.winner).toBe(1);
  });
});

// --------------------------------------------------------------- roulette

describe('Fate Roulette', () => {
  it('eliminates a player who reaches six losses', () => {
    const m = setup();
    m.state.players[1].losses = 5;
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.roulette?.chance).toBe(1);
    const events = must(m.dispatch({ type: 'spinRoulette' }));
    expect(hasEvent(events, 'matchOver')).toBe(true);
    expect(m.state.phase).toBe('matchOver');
    expect(m.state.winner).toBe(0);
  });

  it('keeps each player count separate and ends in one of two states', () => {
    const m = setup(3);
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'spinRoulette' }));
    expect(m.state.players[1].losses).toBe(1);
    expect(m.state.players[0].losses).toBe(0);
    expect(['betweenRounds', 'matchOver']).toContain(m.state.phase);
  });
});

// ------------------------------------------------------------- face-down

describe('face-down cards', () => {
  it('allows only two and forbids playing defenses face up', () => {
    const m = setup();
    const a = give(m, 0, 'Rewind');
    const b = give(m, 0, 'Curse');
    const c = give(m, 0, 'Jam');
    const shield = give(m, 0, 'Dice Shield');

    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: shield }))).toMatch(/face down/i);

    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: a }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: b }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(mustFail(m.dispatch({ type: 'setFaceDown', player: 0, cardId: c }))).toMatch(/only have 2/i);
  });

  it('needs a linked die for die-specific defenses only', () => {
    const m = setup();
    const shield = give(m, 0, 'Dice Shield');
    const counter = give(m, 0, 'Counterspell');
    expect(mustFail(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield }))).toMatch(/link/i);
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 1 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: counter }));
    expect(m.state.players[0].faceDown.map((f) => f.linkedDie)).toEqual([1, null]);
  });

  it('shows the opponent only that a card was set', () => {
    const m = setup();
    const shield = give(m, 0, 'Dice Shield');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 2 }));
    const opponentView = m.viewFor(1);
    expect(opponentView.opponent.faceDownCount).toBe(1);
    expect(opponentView.opponent).not.toHaveProperty('faceDown');
    expect(JSON.stringify(opponentView)).not.toContain('Dice Shield');
    expect(m.viewFor(0).me.faceDown[0].linkedDie).toBe(2);
  });

  it('flips a non-defense card on a later turn', () => {
    const m = setup();
    const jam = give(m, 0, 'Jam');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: jam }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'flip', player: 0, cardId: jam }));
    expect(m.state.players[1].jammed).toBe(true);
    expect(m.state.players[0].faceDown).toHaveLength(0);
  });
});

// --------------------------------------------------------------- defenses

describe('defenses', () => {
  /** Player 0 sets a defense, then player 1 attacks with an offensive card. */
  function armed(defense: CardName, link: number | undefined, attack: CardName) {
    const m = setup();
    setDice(m, 0, [2, 3, 4]);
    setDice(m, 1, [5, 5, 5]);
    const d = give(m, 0, defense);
    const a = give(m, 1, attack);
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: d, linkedDie: link }));
    return { m, d, a };
  }

  it('Dice Shield blocks a card aimed at the linked die', () => {
    const { m, d, a } = armed('Dice Shield', 1, 'Curse');
    const first = must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 1 } }));
    expect(hasEvent(first, 'responseRequired')).toBe(true);
    expect(m.state.phase).toBe('response');
    expect(m.viewFor(1).waitingOnResponse).toBe(true);
    expect(m.viewFor(1).respond).toBeNull();
    expect(m.viewFor(0).respond?.options.map((o) => o.cardId)).toEqual([d]);

    const second = must(m.dispatch({ type: 'respond', player: 0, use: d }));
    expect(hasEvent(second, 'effectBlocked')).toBe(true);
    expect(m.state.players[0].dice).toEqual([2, 3, 4]);
    expect(m.state.players[0].faceDown).toHaveLength(0);
    expect(m.state.active).toBe(0);
  });

  it('holding a defense lets the card through and keeps the defense', () => {
    const { m, a } = armed('Dice Shield', 1, 'Curse');
    must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 1 } }));
    const events = must(m.dispatch({ type: 'respond', player: 0 }));
    expect(hasEvent(events, 'diceChanged')).toBe(true);
    expect(m.state.players[0].faceDown).toHaveLength(1);
  });

  it('asks for no response when the shield covers a different die', () => {
    const { m, a } = armed('Dice Shield', 1, 'Curse');
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 0 } }));
    expect(hasEvent(events, 'responseRequired')).toBe(false);
    expect(m.state.phase).toBe('playing');
    expect(hasEvent(events, 'diceChanged')).toBe(true);
  });

  it('Counterspell cancels any card', () => {
    const { m, d, a } = armed('Counterspell', undefined, 'All In');
    must(m.dispatch({ type: 'play', player: 1, cardId: a }));
    expect(m.state.phase).toBe('response');
    const events = must(m.dispatch({ type: 'respond', player: 0, use: d }));
    expect(hasEvent(events, 'cardCancelled')).toBe(true);
    expect(m.state.allIn).toBe(false);
  });

  it('Lockdown blocks the card and locks the die for the round', () => {
    const { m, d, a } = armed('Lockdown', 2, 'Curse');
    must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 2 } }));
    must(m.dispatch({ type: 'respond', player: 0, use: d }));
    expect(m.state.players[0].dice[2]).toBe(4);
    expect(m.state.players[0].lockedAll[2]).toBe(true);

    const curse2 = give(m, 1, 'Curse');
    const rewind = give(m, 0, 'Rewind');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: rewind, params: { die: 2 } }))).toMatch(/locked/i);
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(mustFail(m.dispatch({ type: 'play', player: 1, cardId: curse2, params: { target: 2 } }))).toMatch(/locked/i);
  });

  it('Redirect moves the effect to another of your dice', () => {
    const { m, d, a } = armed('Redirect', 0, 'Curse');
    must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 0 } }));
    expect(mustFail(m.dispatch({ type: 'respond', player: 0, use: d, redirectTo: 0 }))).toMatch(/different/i);
    expect(m.state.phase).toBe('response');
    const events = must(m.dispatch({ type: 'respond', player: 0, use: d, redirectTo: 2 }));
    expect(m.state.players[0].dice[0]).toBe(2);
    const changed = events.find((e) => e.type === 'diceChanged');
    expect(changed && changed.type === 'diceChanged' && changed.refs).toEqual([{ player: 0, die: 2 }]);
  });

  it('a shield only blocks its own die when a card hits several', () => {
    // Corruption picks 2 of 3 dice at random, so try seeds until it hits the shielded die.
    let tested = false;
    for (let seed = 1; seed <= 40 && !tested; seed++) {
      const m = setup(seed);
      setDice(m, 0, [1, 1, 1]);
      const shield = give(m, 0, 'Dice Shield');
      const corrupt = give(m, 1, 'Corruption');
      must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 0 }));
      must(m.dispatch({ type: 'play', player: 1, cardId: corrupt }));
      if (m.state.phase !== 'response') continue;

      tested = true;
      expect(m.viewFor(0).respond?.targets).toHaveLength(2);
      const events = must(m.dispatch({ type: 'respond', player: 0, use: shield }));
      expect(m.state.players[0].dice[0]).toBe(1);
      const changed = events.find((e) => e.type === 'diceChanged');
      expect(changed && changed.type === 'diceChanged' && changed.refs).toHaveLength(1);
    }
    expect(tested).toBe(true);
  });
});

// ------------------------------------------------------------ manipulation

describe('manipulation cards', () => {
  it('Loaded Dice sets a die and checks the value', () => {
    const m = setup();
    setDice(m, 0, [1, 1, 1]);
    const id = give(m, 0, 'Loaded Dice');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: { die: 0, value: 7 } }))).toMatch(/1 to 6/);
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { die: 0, value: 6 } }));
    expect(m.state.players[0].dice).toEqual([6, 1, 1]);
  });

  it('Swap exchanges one of your dice with one of theirs', () => {
    const m = setup();
    setDice(m, 0, [1, 2, 3]);
    setDice(m, 1, [4, 5, 6]);
    const id = give(m, 0, 'Swap');
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { die: 0, target: 2 } }));
    expect(m.state.players[0].dice).toEqual([6, 2, 3]);
    expect(m.state.players[1].dice).toEqual([4, 5, 1]);
  });

  it('Jam blocks Manipulation for one turn only', () => {
    const m = setup();
    const jam = give(m, 0, 'Jam');
    const rewind = give(m, 1, 'Rewind');
    const filler = give(m, 0, 'Curse');
    must(m.dispatch({ type: 'play', player: 0, cardId: jam }));
    expect(mustFail(m.dispatch({ type: 'play', player: 1, cardId: rewind, params: { die: 0 } }))).toMatch(/jammed/i);
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: filler }));
    must(m.dispatch({ type: 'play', player: 1, cardId: rewind, params: { die: 0 } }));
  });

  it('Desperation rerolls hidden dice and locks them for the owner only', () => {
    const m = setup();
    const des = give(m, 0, 'Desperation');
    const rewind = give(m, 0, 'Rewind');
    const filler = give(m, 0, 'Jam');
    const curse = give(m, 1, 'Curse');
    must(m.dispatch({ type: 'play', player: 0, cardId: des }));
    expect(m.state.players[0].lockedOwner).toEqual([false, true, true]);
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: rewind, params: { die: 1 } }))).toMatch(/locked/i);
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: filler }));
    // The opponent's cards can still change those dice.
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: curse, params: { target: 1 } }));
    expect(hasEvent(events, 'diceChanged')).toBe(true);
  });
});

// -------------------------------------------------------------- sabotage

describe('sabotage cards', () => {
  it('Distortion hides the new value from its owner and needs a hidden die', () => {
    const m = setup();
    const id = give(m, 0, 'Distortion');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 0 } }))).toMatch(/hidden/i);
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 2 } }));
    expect(m.viewFor(1).me.dice[2]).toBeNull();
    expect(m.viewFor(1).me.dice[1]).not.toBeNull();
  });
});

// ------------------------------------------------------------ predictions

describe('prediction cards', () => {
  it('Read rewards a correct guess with a 2 point bonus', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const id = give(m, 0, 'Read');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 0, guess: 6 } }))).toMatch(/hidden/i);
    const events = must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 1, guess: 4 } }));
    expect(events.find((e) => e.type === 'readResult')).toMatchObject({ correct: true });
    expect(m.state.players[0].readBonus).toBe(2);
  });

  it('Read gives nothing for a wrong guess', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const id = give(m, 0, 'Read');
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 1, guess: 3 } }));
    expect(m.state.players[0].readBonus).toBe(0);
  });

  it('Double Agent draws a card on a correct category and only works once', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const curse = give(m, 1, 'Curse');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'sabotage' as CardCategory } }));
    const before = m.state.players[0].hand.length;
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: curse, params: { target: 0 } }));
    expect(hasEvent(events, 'predictionHit')).toBe(true);
    expect(m.state.players[0].hand.length).toBe(before + 1);
    expect(m.state.predictions).toHaveLength(0);
  });

  it('Double Agent misses when the category is wrong', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const all = give(m, 1, 'All In');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'sabotage' } }));
    const before = m.state.players[0].hand.length;
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: all }));
    expect(hasEvent(events, 'predictionMissed')).toBe(true);
    expect(m.state.players[0].hand.length).toBe(before);
  });

  it('Fortune reduces distance by 1 when the call is right', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    const id = give(m, 1, 'Fortune');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'play', player: 1, cardId: id, params: { call: 'below' } }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.lastResult?.rewards).toEqual([0, 1]);
    expect(m.state.lastResult?.finalDistances).toEqual([1, 7]);
  });
});

// ------------------------------------------------------------ hidden info

describe('hidden information', () => {
  it('shows only the visible opposing die and never the opponent hand', () => {
    const m = new Match({ seed: 99 });
    const view = m.viewFor(0);
    const known = view.opponent.dice.filter((d) => d !== null);
    expect(known).toHaveLength(1);
    expect(view.opponent.dice[view.opponent.visibleDie]).toBe(m.state.players[1].dice[view.opponent.visibleDie]);
    expect(view.opponent).not.toHaveProperty('hand');
    expect(view.opponent.handSize).toBe(4);
  });
});

// -------------------------------------------------------------------- fuzz

describe('random play', () => {
  const categories: CardCategory[] = ['manipulation', 'defense', 'prediction', 'sabotage', 'highrisk'];

  function randomAction(m: Match, rng: Rng): Action | null {
    const s = m.state;
    const dieCount = s.players[0].dice.length;
    switch (s.phase) {
      case 'roulette':
        return { type: 'spinRoulette' };
      case 'betweenRounds':
        return { type: 'nextRound' };
      case 'response': {
        const defender = (s.pending!.resolved.actor === 0 ? 1 : 0) as PlayerId;
        const opts = s.pending!.options;
        const use = rng.next() < 0.6 ? rng.pick(opts) : undefined;
        return { type: 'respond', player: defender, use, redirectTo: rng.int(0, dieCount - 1) };
      }
      case 'playing': {
        const p = s.active;
        const me = s.players[p];
        const params = {
          die: rng.int(0, dieCount - 1),
          target: rng.int(0, dieCount - 1),
          value: rng.int(1, 6),
          guess: rng.int(1, 6),
          category: rng.pick(categories),
          call: rng.pick(['above', 'below'] as const),
        };
        const roll = rng.next();
        if (roll < 0.25 || (me.hand.length === 0 && me.faceDown.length === 0)) return { type: 'pass', player: p };
        if (roll < 0.5 && me.hand.length) {
          return { type: 'setFaceDown', player: p, cardId: rng.pick(me.hand).id, linkedDie: rng.int(0, dieCount - 1) };
        }
        if (roll < 0.65 && me.faceDown.length) {
          return { type: 'flip', player: p, cardId: rng.pick(me.faceDown).card.id, params };
        }
        if (me.hand.length) return { type: 'play', player: p, cardId: rng.pick(me.hand).id, params };
        return { type: 'pass', player: p };
      }
      default:
        return null;
    }
  }

  it('finishes 300 random matches without breaking any rule', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const m = new Match({ seed });
      const rng = new Rng(seed * 7919);
      let steps = 0;
      while (m.state.phase !== 'matchOver') {
        if (++steps > 20000) throw new Error(`Seed ${seed} did not finish`);
        const action = randomAction(m, rng)!;
        let result = m.dispatch(action);
        if (!result.ok && action.type === 'respond') result = m.dispatch({ ...action, use: undefined });
        if (!result.ok && m.state.phase === 'playing') {
          result = m.dispatch({ type: 'pass', player: m.state.active });
        }
        if (!result.ok) throw new Error(`Seed ${seed}: ${result.error} after ${JSON.stringify(action)}`);

        for (const p of m.state.players) {
          expect(p.faceDown.length).toBeLessThanOrEqual(2);
          expect(p.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)).toBe(true);
        }
      }
      expect(m.state.winner).not.toBeNull();
    }
  });
});
