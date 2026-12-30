import { describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  Match,
  Rng,
  lossesToChance,
  roundConfig,
  type Action,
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

/** Jump to a later round with fresh dice, so multi-action turns can be tested. */
function atRound(round: number, seed = 1): Match {
  const m = new Match({ seed });
  while (m.state.round < round) {
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
  }
  m.state.active = m.state.firstPlayer;
  for (const p of m.state.players) {
    p.hand = [];
    p.visibleDie = 0;
  }
  return m;
}

// ------------------------------------------------------------------ config

describe('config', () => {
  it('scales dice, targets, cards, actions and turn cap by round', () => {
    expect(roundConfig(1)).toEqual({ dice: 3, targetMin: 7, targetMax: 14, cards: 4, actions: 1, turnCap: 5 });
    expect(roundConfig(2).cards).toBe(4);
    expect(roundConfig(3)).toEqual({ dice: 4, targetMin: 10, targetMax: 18, cards: 6, actions: 2, turnCap: 6 });
    expect(roundConfig(5)).toEqual({ dice: 5, targetMin: 13, targetMax: 22, cards: 8, actions: 3, turnCap: 7 });
    expect(roundConfig(12).cards).toBe(8);
    expect(roundConfig(12).turnCap).toBe(7);
  });

  it('follows the Drink Roulette table', () => {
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
    expect(s.actionsLeft).toBe(1);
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
    // Nobody played anything, so round 2's four cards are still here, with round 3's six dealt on top of them.
    expect(m.state.players[0].hand).toHaveLength(4 + 6);
    expect(m.state.actionsLeft).toBe(2);
  });

  it('gives the round loser 1 extra card next round, one time only', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    m.state.roulette!.chance = 0; // make sure the loser survives
    must(m.dispatch({ type: 'spinRoulette' }));
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.state.players[1].hand).toHaveLength(5);
    expect(m.state.players[0].hand).toHaveLength(4);
    expect(m.state.players[1].comeback).toBe(false);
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
    give(m, 1, 'Rethrow');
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

  it('the shot after All In is two drinks, and after a normal loss one', () => {
    const spinned = (allIn: boolean, losses = 0) => {
      const m = setup();
      setDice(m, 0, [3, 3, 3]);
      setDice(m, 1, [6, 6, 6]);
      m.state.target = 10;
      m.state.players[1].losses = losses;
      if (allIn) must(m.dispatch({ type: 'play', player: 0, cardId: give(m, 0, 'All In') }));
      else must(m.dispatch({ type: 'pass', player: 0 }));
      must(m.dispatch({ type: 'pass', player: 1 }));
      if (allIn) must(m.dispatch({ type: 'pass', player: 0 }));
      expect(m.state.roulette?.player).toBe(1);
      const r = must(m.dispatch({ type: 'spinRoulette' }));
      return { events: r, m };
    };
    const shot = (o: { events: GameEvent[] }) => o.events.find((e) => e.type === 'rouletteSpun') as Extract<GameEvent, { type: 'rouletteSpun' }>;
    expect(shot(spinned(false)).drinks).toBe(1);
    const two = spinned(true);
    expect(shot(two).drinks).toBe(2);
    expect(two.m.state.players[1].losses === 2 || two.m.state.phase === 'matchOver').toBe(true);
    // With one glass left there is only one more to drink, however many losses it counts for.
    expect(shot(spinned(true, 5)).drinks).toBe(1);
    expect(shot(spinned(true, 4)).drinks).toBe(2);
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

// ------------------------------------------------------- actions and the cap

describe('actions per turn', () => {
  it('lets you act several times in later rounds and ends the turn when actions run out', () => {
    const m = atRound(3);
    const p = m.state.active;
    expect(m.state.actionsLeft).toBe(2);
    const a = give(m, p, 'Rethrow');
    const b = give(m, p, 'Rethrow');
    const c = give(m, p, 'Rethrow');
    must(m.dispatch({ type: 'play', player: p, cardId: a, params: { die: 0 } }));
    expect(m.state.active).toBe(p);
    expect(m.state.actionsLeft).toBe(1);
    must(m.dispatch({ type: 'play', player: p, cardId: b, params: { die: 1 } }));
    expect(m.state.active).not.toBe(p);
    expect(mustFail(m.dispatch({ type: 'play', player: p, cardId: c, params: { die: 0 } }))).toMatch(/not your turn/i);
  });

  it('a pass only counts if you spent no action, so play-then-pass never ends the round', () => {
    const m = atRound(3);
    const p = m.state.active;
    const q: PlayerId = p === 0 ? 1 : 0;
    const a = give(m, p, 'Rethrow');
    must(m.dispatch({ type: 'play', player: p, cardId: a, params: { die: 0 } }));
    must(m.dispatch({ type: 'pass', player: p }));
    expect(m.state.phase).toBe('playing');
    expect(m.state.passes).toBe(0);
    must(m.dispatch({ type: 'pass', player: q }));
    expect(m.state.phase).toBe('playing');
    must(m.dispatch({ type: 'pass', player: p }));
    expect(m.state.phase).not.toBe('playing');
  });

  it('Overtime costs no action and adds one: 1 action left becomes 2', () => {
    const m = atRound(3);
    const p = m.state.active;
    const start = roundConfig(3).actions;
    expect(m.state.actionsLeft).toBe(start);
    const ot = give(m, p, 'Overtime');
    must(m.dispatch({ type: 'play', player: p, cardId: ot }));
    expect(m.state.active).toBe(p);
    expect(m.state.actionsLeft).toBe(start + 1);
    // The player's own screen reads the same number.
    expect(m.viewFor(p).actionsLeft).toBe(start + 1);

    // Down to one action, then Overtime: the prompt goes from 1 to 2.
    const m1 = atRound(3);
    const p1 = m1.state.active;
    const filler = give(m1, p1, 'Curse');
    must(m1.dispatch({ type: 'setFaceDown', player: p1, cardId: filler }));
    expect(m1.viewFor(p1).actionsLeft).toBe(start - 1);
    expect(start - 1).toBe(1);
    const ot1 = give(m1, p1, 'Overtime');
    must(m1.dispatch({ type: 'play', player: p1, cardId: ot1 }));
    expect(m1.state.active).toBe(p1);
    expect(m1.viewFor(p1).actionsLeft).toBe(2);
    // Both actions can be spent before the turn passes.
    const a = give(m1, p1, 'Curse');
    must(m1.dispatch({ type: 'setFaceDown', player: p1, cardId: a }));
    expect(m1.state.active).toBe(p1);
    expect(m1.viewFor(p1).actionsLeft).toBe(1);
    const b = give(m1, p1, 'Curse');
    must(m1.dispatch({ type: 'setFaceDown', player: p1, cardId: b }));
    expect(m1.state.active).not.toBe(p1);
  });

  it('Overtime alone as the last action still leaves one to use, and Nullify cannot answer it', () => {
    const m2 = atRound(3);
    const p2 = m2.state.active;
    const q2: PlayerId = p2 === 0 ? 1 : 0;
    const ot2 = give(m2, p2, 'Overtime');
    const nul = give(m2, q2, 'Nullify');
    m2.state.players[q2].faceDown.push({ card: m2.state.players[q2].hand.pop()!, linkedDie: null, call: null });
    const events = must(m2.dispatch({ type: 'play', player: p2, cardId: ot2 }));
    // Overtime is not an offensive card, so the opponent never gets a window to answer it.
    expect(hasEvent(events, 'responseRequired')).toBe(false);
    expect(m2.state.phase).toBe('playing');
    expect(m2.state.actionsLeft).toBe(roundConfig(3).actions + 1);
    expect(mustFail(m2.dispatch({ type: 'respond', player: q2, use: nul }))).toMatch(/nothing to respond/i);
  });

  it('Stall costs the opponent 1 action next turn (minimum 1) and only works with 2+ actions', () => {
    const early = setup();
    const s1 = give(early, 0, 'Stall');
    expect(mustFail(early.dispatch({ type: 'play', player: 0, cardId: s1 }))).toMatch(/2 or more actions/i);

    const m = atRound(3);
    const p = m.state.active;
    const q: PlayerId = p === 0 ? 1 : 0;
    const st = give(m, p, 'Stall');
    must(m.dispatch({ type: 'play', player: p, cardId: st }));
    must(m.dispatch({ type: 'pass', player: p }));
    expect(m.state.active).toBe(q);
    expect(m.state.actionsLeft).toBe(1);
    must(m.dispatch({ type: 'pass', player: q }));
    must(m.dispatch({ type: 'pass', player: p }));
    expect(m.state.actionsLeft).toBe(2);
  });
});

describe('free reroll', () => {
  it('works once per round for free, and hidden dice leave no trace', () => {
    const m = setup();
    setDice(m, 0, [1, 1, 1]);
    const events = must(m.dispatch({ type: 'reroll', player: 0, dice: [1, 2] }));
    expect(events).toEqual([]);
    expect(m.state.active).toBe(0);
    expect(m.state.actionsLeft).toBe(1);
    expect(mustFail(m.dispatch({ type: 'reroll', player: 0, dice: [1] }))).toMatch(/already used/i);
  });

  it('rerolling the visible die is public and resets the pass count', () => {
    const m = setup();
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.passes).toBe(1);
    const events = must(m.dispatch({ type: 'reroll', player: 1, dice: [0] }));
    expect(events.find((e) => e.type === 'diceChanged')).toBeTruthy();
    expect(m.state.passes).toBe(0);
  });

  it('refuses locked or invalid dice and resets every round', () => {
    const m = setup();
    m.state.players[0].lockedAll[1] = true;
    expect(mustFail(m.dispatch({ type: 'reroll', player: 0, dice: [1] }))).toMatch(/locked/i);
    expect(mustFail(m.dispatch({ type: 'reroll', player: 0, dice: [9] }))).toMatch(/does not exist/i);
    expect(mustFail(m.dispatch({ type: 'reroll', player: 0, dice: [] }))).toMatch(/at least one/i);
    must(m.dispatch({ type: 'reroll', player: 0, dice: [0] }));
    expect(m.viewFor(0).me.canReroll).toBe(false);
  });
});

describe('turn cap', () => {
  it('ends the round on its own once both players used up the cap, even with nobody passing twice', () => {
    const m = setup(5);
    for (const p of m.state.players) p.hand = [];
    let turns = 0;
    while (m.state.phase === 'playing') {
      const p = m.state.active;
      // Set-face-down is not available with empty hands, so burn turns via cards that reset the pass count.
      const id = give(m, p, 'Jam');
      const r = m.dispatch({ type: 'play', player: p, cardId: id });
      if (!r.ok) m.dispatch({ type: 'pass', player: p });
      if (++turns > 50) throw new Error('round never ended');
    }
    expect(turns).toBe(roundConfig(1).turnCap * 2);
    expect(['roulette', 'betweenRounds']).toContain(m.state.phase);
    expect(m.publicLog.some((e) => e.type === 'turnCapReached')).toBe(true);
  });
});

// --------------------------------------------------------------- roulette

describe('Drink Roulette', () => {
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
  it('has no limit on face-down cards and forbids playing defenses face up', () => {
    const m = setup();
    const a = give(m, 0, 'Rethrow');
    const b = give(m, 0, 'Curse');
    const c = give(m, 0, 'Jam');
    const shield = give(m, 0, 'Dice Shield');

    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: shield }))).toMatch(/face down/i);

    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: a }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: b }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: c }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 0 }));
    expect(m.state.players[0].faceDown).toHaveLength(4);
    expect(m.viewFor(1).opponent.faceDownCount).toBe(4);
  });

  it('needs a linked die for die-specific defenses only', () => {
    const m = setup();
    const shield = give(m, 0, 'Dice Shield');
    const nullify = give(m, 0, 'Nullify');
    expect(mustFail(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield }))).toMatch(/link/i);
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 1 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: nullify }));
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

  it('plays a non-defense card from face down on a later turn, for one action', () => {
    const m = setup();
    const jam = give(m, 0, 'Jam');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: jam }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    // It left the hand, so playing it from the hand no longer works. Flipping it does.
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: jam }))).toMatch(/not in your hand/i);
    must(m.dispatch({ type: 'flip', player: 0, cardId: jam }));
    expect(m.state.players[1].jammed).toBe(true);
    expect(m.state.players[0].faceDown).toHaveLength(0);
    expect(m.state.active).toBe(1);
    expect(mustFail(m.dispatch({ type: 'flip', player: 1, cardId: jam }))).toMatch(/not face down/i);
  });

  it('cannot flip a defense on your own turn', () => {
    const m = setup();
    const shield = give(m, 0, 'Dice Shield');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(mustFail(m.dispatch({ type: 'flip', player: 0, cardId: shield }))).toMatch(/answer an offensive card/i);
    expect(m.state.players[0].faceDown).toHaveLength(1);
  });

  it('a flipped offensive card opens the answer window like any other attack', () => {
    const m = setup();
    setDice(m, 1, [3, 3, 3]);
    const curse = give(m, 0, 'Curse');
    const shield = give(m, 1, 'Dice Shield');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: curse }));
    must(m.dispatch({ type: 'setFaceDown', player: 1, cardId: shield, linkedDie: 1 }));
    const events = must(m.dispatch({ type: 'flip', player: 0, cardId: curse, params: { target: 1 } }));
    expect(hasEvent(events, 'responseRequired')).toBe(true);
    must(m.dispatch({ type: 'respond', player: 1, use: shield }));
    expect(m.state.players[1].dice).toEqual([3, 3, 3]);
  });

  it('a flipped card must still be a legal play', () => {
    const m = setup();
    const rethrow = give(m, 0, 'Rethrow');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: rethrow }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(mustFail(m.dispatch({ type: 'flip', player: 0, cardId: rethrow, params: {} }))).toMatch(/choose one of your dice/i);
    expect(m.state.players[0].faceDown).toHaveLength(1);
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

  it('pauses even when the shield covers a different die, so the pause tells nothing', () => {
    const { m, a } = armed('Dice Shield', 1, 'Curse');
    const first = must(m.dispatch({ type: 'play', player: 1, cardId: a, params: { target: 0 } }));
    expect(hasEvent(first, 'responseRequired')).toBe(true);
    expect(m.state.phase).toBe('response');
    expect(m.viewFor(0).respond?.options).toEqual([]);
    expect(mustFail(m.dispatch({ type: 'respond', player: 0, use: 999 }))).toMatch(/cannot answer/i);
    const events = must(m.dispatch({ type: 'respond', player: 0 }));
    expect(hasEvent(events, 'diceChanged')).toBe(true);
    expect(m.state.phase).toBe('playing');
  });

  it('does not pause when the defender has no face-down cards', () => {
    const m = setup();
    const a = give(m, 0, 'Curse');
    const events = must(m.dispatch({ type: 'play', player: 0, cardId: a, params: { target: 1 } }));
    expect(hasEvent(events, 'responseRequired')).toBe(false);
  });

  it('tells the defender only that an offensive card was played', () => {
    const m = setup();
    setDice(m, 0, [1, 2, 3]);
    setDice(m, 1, [4, 5, 6]);
    const d = give(m, 1, 'Dice Shield');
    const swap = give(m, 0, 'Swap');
    m.state.players[1].faceDown.push({ card: m.state.players[1].hand.pop()!, linkedDie: 2, call: null });
    expect(d).toBeGreaterThan(0);
    must(m.dispatch({ type: 'play', player: 0, cardId: swap, params: { die: 0, target: 2 } }));
    const respond = m.viewFor(1).respond;
    expect(respond).not.toBeNull();
    expect(Object.keys(respond!)).toEqual(['options']);
    // Neither the card nor the dice it is aimed at can be read from what the defender receives.
    expect(JSON.stringify(m.viewFor(1))).not.toContain('Swap');
    expect(JSON.stringify(m.viewFor(1).respond)).not.toMatch(/target|attack/i);
  });

  it('does not open an answer window for cards that are not offensive', () => {
    const m = setup();
    const shield = give(m, 1, 'Dice Shield');
    const nullify = give(m, 1, 'Nullify');
    const rethrow = give(m, 0, 'Rethrow');
    m.state.active = 1;
    m.state.actionsLeft = 2;
    must(m.dispatch({ type: 'setFaceDown', player: 1, cardId: shield, linkedDie: 0 }));
    must(m.dispatch({ type: 'setFaceDown', player: 1, cardId: nullify }));
    m.state.active = 0;
    m.state.actionsLeft = 1;
    const events = must(m.dispatch({ type: 'play', player: 0, cardId: rethrow, params: { die: 0 } }));
    expect(hasEvent(events, 'responseRequired')).toBe(false);
    expect(m.state.phase).not.toBe('response');
    expect(m.viewFor(0).waitingOnResponse).toBe(false);
  });

  it('Nullify cancels an offensive card', () => {
    const { m, d, a } = armed('Nullify', undefined, 'All In');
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
    const rethrow = give(m, 0, 'Rethrow');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: rethrow, params: { die: 2 } }))).toMatch(/locked/i);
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
      if (m.state.phase !== 'response' || !m.state.pending!.options.includes(shield)) continue;

      tested = true;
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

  it('Jam stops every card from the hand for one turn, but face-down cards still work', () => {
    const m = setup();
    const keep = give(m, 0, 'Curse');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: keep }));
    const jam = give(m, 1, 'Jam');
    const rethrow = give(m, 0, 'Rethrow');
    const overtime = give(m, 0, 'Overtime');
    const spare = give(m, 0, 'Nullify');
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: jam }));
    if (hasEvent(events, 'responseRequired')) must(m.dispatch({ type: 'respond', player: 0 }));
    expect(m.state.players[0].jammed).toBe(true);
    expect(m.state.active).toBe(0);
    // Nothing can be played from the hand, whatever its category, and nothing can be set down either.
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: rethrow, params: { die: 0 } }))).toMatch(/jammed/i);
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: overtime }))).toMatch(/jammed/i);
    expect(mustFail(m.dispatch({ type: 'setFaceDown', player: 0, cardId: spare }))).toMatch(/jammed/i);
    expect(m.state.players[0].hand.map((c) => c.id)).toEqual([rethrow, overtime, spare]);
    // The card that was already face down can still be played.
    must(m.dispatch({ type: 'flip', player: 0, cardId: keep, params: { target: 0 } }));
    expect(m.state.players[0].faceDown).toHaveLength(0);
    expect(m.state.players[0].jammed).toBe(false);
  });

  it('a jammed player can pass, and the jam is gone on the turn after', () => {
    const m = setup();
    const jam = give(m, 0, 'Jam');
    const rethrow = give(m, 1, 'Rethrow');
    must(m.dispatch({ type: 'play', player: 0, cardId: jam }));
    expect(mustFail(m.dispatch({ type: 'play', player: 1, cardId: rethrow, params: { die: 0 } }))).toMatch(/jammed/i);
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.players[1].jammed).toBe(false);
    const filler = give(m, 0, 'Curse');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: filler }));
    must(m.dispatch({ type: 'play', player: 1, cardId: rethrow, params: { die: 0 } }));
  });

  it('the opponent sees that you are jammed, and a Jam that is cancelled jams nobody', () => {
    const m = setup();
    const jam = give(m, 0, 'Jam');
    const nul = give(m, 1, 'Nullify');
    m.state.players[1].faceDown.push({ card: m.state.players[1].hand.pop()!, linkedDie: null, call: null });
    must(m.dispatch({ type: 'play', player: 0, cardId: jam }));
    must(m.dispatch({ type: 'respond', player: 1, use: nul }));
    expect(m.state.players[1].jammed).toBe(false);
    const m2 = setup();
    must(m2.dispatch({ type: 'play', player: 0, cardId: give(m2, 0, 'Jam') }));
    expect(m2.viewFor(1).me.jammed).toBe(true);
    expect(m2.viewFor(0).opponent.jammed).toBe(true);
  });

  it('Desperation rerolls hidden dice and locks them against every effect', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    const des = give(m, 0, 'Desperation');
    const rethrow = give(m, 0, 'Rethrow');
    const free = give(m, 0, 'Jam');
    const curse = give(m, 1, 'Curse');
    const swap = give(m, 1, 'Swap');
    must(m.dispatch({ type: 'play', player: 0, cardId: des }));
    expect(m.state.players[0].lockedAll).toEqual([false, true, true]);
    must(m.dispatch({ type: 'pass', player: 1 }));
    // Your own cards cannot change them, and neither can the free reroll.
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: rethrow, params: { die: 1 } }))).toMatch(/locked/i);
    expect(mustFail(m.dispatch({ type: 'reroll', player: 0, dice: [2] }))).toMatch(/locked/i);
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: free }));
    // The opponent's cards cannot change them either.
    expect(mustFail(m.dispatch({ type: 'play', player: 1, cardId: curse, params: { target: 1 } }))).toMatch(/locked/i);
    expect(mustFail(m.dispatch({ type: 'play', player: 1, cardId: swap, params: { die: 0, target: 2 } }))).toMatch(/locked/i);
    // The visible die is not locked.
    expect(m.state.players[0].lockedAll[0]).toBe(false);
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

  it('Peek shows you one hidden die, and only that die', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const id = give(m, 0, 'Peek');
    expect(m.viewFor(0).opponent.dice).toEqual([6, null, null]);
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 0 } }))).toMatch(/hidden/i);
    const events = must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 1 } }));
    // Nothing in the public events says what was seen.
    expect(JSON.stringify(events)).not.toMatch(/"value"|"guess"/);
    expect(m.viewFor(0).opponent.dice).toEqual([6, 4, null]);
    // The owner is not told, and the other die stays hidden.
    expect(m.viewFor(1).me.dice).toEqual([6, 4, 2]);
    expect(m.viewFor(1).opponent.dice).toEqual([null, null, null].map((_, i) => (i === m.state.players[0].visibleDie ? m.state.players[0].dice[i] : null)));
  });

  it('you keep seeing a peeked die after it changes', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const peek = give(m, 0, 'Peek');
    must(m.dispatch({ type: 'play', player: 0, cardId: peek, params: { target: 1 } }));
    expect(m.viewFor(0).opponent.dice[1]).toBe(4);
    m.state.active = 1;
    m.state.players[1].dice[1] = 5;
    expect(m.viewFor(0).opponent.dice[1]).toBe(5);
  });

  it('Peek is not an offensive card and cannot target a die you already know', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const id = give(m, 0, 'Peek');
    m.state.players[1].faceDown.push({ card: { id: m.state.nextCardId++, name: 'Nullify' }, linkedDie: null, call: null });
    must(m.dispatch({ type: 'play', player: 0, cardId: id, params: { target: 1 } }));
    expect(m.state.phase).not.toBe('response');
    m.state.active = 0;
    const again = give(m, 0, 'Peek');
    expect(mustFail(m.dispatch({ type: 'play', player: 0, cardId: again, params: { target: 1 } }))).toMatch(/already know/i);
  });

  it('a second Desperation still works: it rerolls every die, the visible one too, and locks them again', () => {
    const m = atRound(3);
    const p = m.state.active;
    const me = m.state.players[p];
    me.visibleDie = 0;
    const first = give(m, p, 'Desperation');
    const second = give(m, p, 'Desperation');
    const before = [...me.dice];
    must(m.dispatch({ type: 'play', player: p, cardId: first }));
    // The first one leaves the visible die alone and locks the hidden ones.
    expect(me.dice[0]).toBe(before[0]);
    expect(me.lockedAll).toEqual(me.dice.map((_, i) => i !== 0));
    const afterFirst = [...me.dice];

    const events = must(m.dispatch({ type: 'play', player: p, cardId: second }));
    const changed = events.find((e) => e.type === 'diceChanged');
    // Every die was rerolled, including the one the opponent sees, and the opponent is told it changed.
    expect(changed && changed.type === 'diceChanged' ? changed.refs.map((r) => r.die).sort() : []).toEqual(me.dice.map((_, i) => i));
    expect(me.lockedAll.every(Boolean)).toBe(true);
    expect(me.desperate).toBe(true);
    // Rerolled for real: across many seeds the dice do not stay put.
    let moved = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const t = atRound(3, seed);
      const q = t.state.active;
      t.state.players[q].visibleDie = 0;
      const a = give(t, q, 'Desperation');
      const b = give(t, q, 'Desperation');
      must(t.dispatch({ type: 'play', player: q, cardId: a }));
      const mid = [...t.state.players[q].dice];
      must(t.dispatch({ type: 'play', player: q, cardId: b }));
      const now = t.state.players[q].dice;
      if (now[0] !== mid[0]) moved++;
      expect(now.length).toBe(mid.length);
    }
    expect(moved).toBeGreaterThan(10);
    expect(afterFirst).toHaveLength(me.dice.length);
  });

  it('a second Desperation does not touch a die locked by Lockdown', () => {
    const m = atRound(3);
    const p = m.state.active;
    const q: PlayerId = p === 0 ? 1 : 0;
    const me = m.state.players[p];
    me.visibleDie = 0;
    setDice(m, p, [2, 3, 4, 5]);
    // Die 1 is protected by a Lockdown from earlier in the round.
    me.lockedAll[1] = true;
    const first = give(m, p, 'Desperation');
    const second = give(m, p, 'Desperation');
    must(m.dispatch({ type: 'play', player: p, cardId: first }));
    expect(me.dice[1]).toBe(3);
    expect(me.lockedByDesperation).toEqual([false, false, true, true]);
    must(m.dispatch({ type: 'play', player: p, cardId: second }));
    expect(me.dice[1]).toBe(3);
    expect(me.lockedAll.every(Boolean)).toBe(true);
    expect(me.lockedByDesperation).toEqual([true, false, true, true]);
    expect(m.state.players[q].desperate).toBe(false);
  });

  it('once locked by a second Desperation, dice resist effects, and everything resets next round', () => {
    const m = atRound(3);
    const p = m.state.active;
    const q: PlayerId = p === 0 ? 1 : 0;
    const a = give(m, p, 'Desperation');
    const b = give(m, p, 'Desperation');
    must(m.dispatch({ type: 'play', player: p, cardId: a }));
    must(m.dispatch({ type: 'play', player: p, cardId: b }));
    const curse = give(m, q, 'Curse');
    // It is now the other player's turn.
    expect(m.state.active).toBe(q);
    for (const die of m.state.players[p].dice.keys()) {
      expect(mustFail(m.dispatch({ type: 'play', player: q, cardId: curse, params: { target: die } }))).toMatch(/locked/i);
    }
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.state.players[p].desperate).toBe(false);
    expect(m.state.players[p].lockedAll.every((x) => !x)).toBe(true);
    expect(m.state.players[p].lockedByDesperation.every((x) => !x)).toBe(true);
  });

  it('Double Agent draws a card on a correct category and only works once', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const curse = give(m, 1, 'Curse');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'sabotage' } }));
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

  it('Double Agent can name the tempo category', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const ot = give(m, 1, 'Overtime');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'tempo' } }));
    const events = must(m.dispatch({ type: 'play', player: 1, cardId: ot }));
    expect(hasEvent(events, 'predictionHit')).toBe(true);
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

// ------------------------------------------------------------ call outcomes

describe('call outcomes', () => {
  it('Read records a hit or a miss for its owner straight away', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const a = give(m, 0, 'Read');
    must(m.dispatch({ type: 'play', player: 0, cardId: a, params: { target: 1, guess: 4 } }));
    expect(m.viewFor(0).me.calls).toEqual([{ card: 'Read', target: 1, guess: 4, outcome: 'hit' }]);
    m.state.active = 0;
    m.state.actionsLeft = 1;
    const b = give(m, 0, 'Read');
    must(m.dispatch({ type: 'play', player: 0, cardId: b, params: { target: 2, guess: 5 } }));
    expect(m.viewFor(0).me.calls.map((c) => c.outcome)).toEqual(['hit', 'miss']);
  });

  it('a Nullify leaves the Read blocked, with no hit and no bonus', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const read = give(m, 0, 'Read');
    const nul = m.state.nextCardId++;
    m.state.players[1].faceDown.push({ card: { id: nul, name: 'Nullify' }, linkedDie: null, call: null });
    must(m.dispatch({ type: 'play', player: 0, cardId: read, params: { target: 1, guess: 4 } }));
    must(m.dispatch({ type: 'respond', player: 1, use: nul }));
    expect(m.viewFor(0).me.calls).toEqual([{ card: 'Read', target: 1, guess: 4, outcome: 'blocked' }]);
    expect(m.state.players[0].readBonus).toBe(0);
  });

  it('Double Agent waits, then settles on the opponent\'s next revealed card', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const curse = give(m, 1, 'Curse');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'sabotage' } }));
    expect(m.viewFor(0).me.calls).toEqual([
      { card: 'Double Agent', category: 'sabotage', outcome: 'pending', shown: null },
    ]);
    must(m.dispatch({ type: 'play', player: 1, cardId: curse, params: { target: 0 } }));
    expect(m.viewFor(0).me.calls[0]).toMatchObject({ outcome: 'hit', shown: 'Curse' });
  });

  it('Double Agent records a miss with the card that was shown', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    const all = give(m, 1, 'All In');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'sabotage' } }));
    must(m.dispatch({ type: 'play', player: 1, cardId: all }));
    expect(m.viewFor(0).me.calls[0]).toMatchObject({ outcome: 'miss', shown: 'All In' });
  });

  it('your own cards do not settle your Double Agent, and an unsettled one expires at the round end', () => {
    const m = setup();
    const agent = give(m, 0, 'Double Agent');
    must(m.dispatch({ type: 'play', player: 0, cardId: agent, params: { category: 'tempo' } }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    m.state.active = 0;
    m.state.actionsLeft = 1;
    const ot = give(m, 0, 'Overtime');
    must(m.dispatch({ type: 'play', player: 0, cardId: ot }));
    expect(m.viewFor(0).me.calls[0].outcome).toBe('pending');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.lastResult?.calls[0][0]).toMatchObject({ card: 'Double Agent', outcome: 'expired', shown: null });
  });

  it('Fortune is pending until the round is scored, then records the total it was judged on', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    const id = give(m, 1, 'Fortune');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'play', player: 1, cardId: id, params: { call: 'below' } }));
    expect(m.viewFor(1).me.calls).toEqual([{ card: 'Fortune', call: 'below', outcome: 'pending', oppTotal: null }]);
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.lastResult?.calls[1]).toEqual([{ card: 'Fortune', call: 'below', outcome: 'hit', oppTotal: 9 }]);
    expect(m.state.lastResult?.rewards[1]).toBe(1);
  });

  it('Fortune is judged on the total after a Fate Swap, and a wrong call is a miss', () => {
    const m = setup();
    setDice(m, 0, [3, 3, 3]);
    setDice(m, 1, [6, 6, 6]);
    m.state.target = 10;
    m.state.fateSwaps = 1;
    const id = give(m, 1, 'Fortune');
    must(m.dispatch({ type: 'pass', player: 0 }));
    // Scored totals are swapped, so the opponent of player 1 counts as 18 and "below" is wrong.
    must(m.dispatch({ type: 'play', player: 1, cardId: id, params: { call: 'below' } }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    expect(m.state.lastResult?.calls[1]).toEqual([{ card: 'Fortune', call: 'below', outcome: 'miss', oppTotal: 18 }]);
    expect(m.state.lastResult?.rewards[1]).toBe(0);
  });

  it('your view holds only your own calls, and calls start empty every round', () => {
    const m = setup();
    setDice(m, 1, [6, 4, 2]);
    const read = give(m, 0, 'Read');
    must(m.dispatch({ type: 'play', player: 0, cardId: read, params: { target: 1, guess: 4 } }));
    expect(m.viewFor(1).me.calls).toEqual([]);
    expect(JSON.stringify(m.viewFor(1))).not.toMatch(/"guess"|"Read"/);
    expect(m.viewFor(0).opponent).not.toHaveProperty('calls');
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
    expect(m.viewFor(0).me.calls).toEqual([]);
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

  it('never puts the seed, the replay or the opponent free-reroll state in a view', () => {
    const m = new Match({ seed: 12345, recordReplay: true });
    const json = JSON.stringify(m.viewFor(0));
    expect(json).not.toContain('12345');
    expect(json).not.toMatch(/seed|replay|rerolled/i);
  });
});

// ------------------------------------------------- public log and timeouts

describe('public log, replays and timeouts', () => {
  it('records turn changes with the actions available', () => {
    const m = new Match({ seed: 2 });
    expect(m.publicLog[0]).toMatchObject({ type: 'roundStarted' });
    expect(m.publicLog[1]).toMatchObject({ type: 'turnChanged', actionsLeft: 1 });
    must(m.dispatch({ type: 'pass', player: m.state.active }));
    expect(m.publicLog.filter((e) => e.type === 'turnChanged')).toHaveLength(2);
  });

  it('keeps no replay unless asked, and rebuilds the same match when asked', () => {
    expect(() => new Match({ seed: 1 }).exportReplay()).toThrow(/recording is off/i);

    const run = (m: Match, rng: Rng) => {
      for (let i = 0; i < 60 && m.state.phase !== 'matchOver'; i++) {
        const s = m.state;
        if (s.phase === 'roulette') m.dispatch({ type: 'spinRoulette' });
        else if (s.phase === 'betweenRounds') m.dispatch({ type: 'nextRound' });
        else if (s.phase === 'response') m.dispatch({ type: 'respond', player: s.pending!.resolved.actor === 0 ? 1 : 0 });
        else if (rng.next() < 0.5 && s.players[s.active].hand.length) {
          m.dispatch({ type: 'setFaceDown', player: s.active, cardId: s.players[s.active].hand[0].id, linkedDie: 0 });
        } else m.dispatch({ type: 'pass', player: s.active });
      }
    };
    const a = new Match({ seed: 77, recordReplay: true });
    run(a, new Rng(5));
    const replay = a.exportReplay();
    expect(replay.actions.length).toBeGreaterThan(0);

    const b = new Match({ seed: replay.seed });
    for (const action of replay.actions) must(b.dispatch(action));
    expect(JSON.stringify(b.state)).toBe(JSON.stringify(a.state));
  });

  it('a timeout passes the turn like a pass', () => {
    const m = setup();
    const events = must(m.dispatch({ type: 'timeout' }));
    expect(hasEvent(events, 'passed')).toBe(true);
    expect(m.state.active).toBe(1);
    expect(mustFail(setup().dispatch({ type: 'spinRoulette' }))).toMatch(/no roulette/i);
  });

  it('a timeout during a response lets the attack through and passes the turn, even with actions left', () => {
    const m = atRound(3);
    const p = m.state.active;
    const q: PlayerId = p === 0 ? 1 : 0;
    const jam = give(m, q, 'Jam');
    m.state.players[q].faceDown.push({ card: m.state.players[q].hand.pop()!, linkedDie: null, call: null });
    const curse = give(m, p, 'Curse');
    must(m.dispatch({ type: 'play', player: p, cardId: curse, params: { target: 1 } }));
    expect(m.state.phase).toBe('response');
    expect(jam).toBeGreaterThan(0);
    const events = must(m.dispatch({ type: 'timeout' }));
    expect(hasEvent(events, 'defenseHeld')).toBe(true);
    expect(hasEvent(events, 'diceChanged')).toBe(true);
    expect(m.state.phase).toBe('playing');
    expect(m.state.active).toBe(q);
  });
});

// -------------------------------------------------------------------- fuzz

describe('random play', () => {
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
        const use = opts.length && rng.next() < 0.6 ? rng.pick(opts) : undefined;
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
          category: rng.pick(CATEGORIES),
          call: rng.pick(['above', 'below'] as const),
        };
        const roll = rng.next();
        if (roll < 0.05) return { type: 'timeout' };
        if (roll < 0.12) return { type: 'reroll', player: p, dice: [rng.int(0, dieCount - 1)] };
        if (roll < 0.3 || (me.hand.length === 0 && me.faceDown.length === 0)) return { type: 'pass', player: p };
        if (roll < 0.5 && me.hand.length) {
          return { type: 'setFaceDown', player: p, cardId: rng.pick(me.hand).id, linkedDie: rng.int(0, dieCount - 1) };
        }
        if (roll < 0.62 && me.faceDown.length) {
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
          expect(p.dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6)).toBe(true);
        }
        expect(m.state.turnsTaken[0]).toBeLessThanOrEqual(roundConfig(m.state.round).turnCap);
        expect(m.state.turnsTaken[1]).toBeLessThanOrEqual(roundConfig(m.state.round).turnCap);
      }
      expect(m.state.winner).not.toBeNull();
    }
  });
});

// ------------------------------------------------------- what the table shows

describe('cardResolved (the public "card used" event)', () => {
  it('names a card that resolves at once, with no params in it', () => {
    const m = setup();
    const rethrow = give(m, 0, 'Rethrow');
    const events = must(m.dispatch({ type: 'play', player: 0, cardId: rethrow, params: { die: 1 } }));
    const done = events.find((e) => e.type === 'cardResolved');
    expect(done).toEqual({ type: 'cardResolved', player: 0, card: { id: rethrow, name: 'Rethrow' }, answeredBy: null });
  });

  it('stays silent about an attack until its target has answered', () => {
    const m = setup();
    const curse = give(m, 0, 'Curse');
    const filler = give(m, 1, 'Jam');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'setFaceDown', player: 1, cardId: filler }));
    const played = must(m.dispatch({ type: 'play', player: 0, cardId: curse, params: { target: 1 } }));
    expect(hasEvent(played, 'cardResolved')).toBe(false);
    const answered = must(m.dispatch({ type: 'respond', player: 1 }));
    expect(answered.find((e) => e.type === 'cardResolved')).toMatchObject({ card: { name: 'Curse' }, answeredBy: null });
  });

  it('says which defense answered it', () => {
    const m = setup();
    const nullify = give(m, 1, 'Nullify');
    const curse = give(m, 0, 'Curse');
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'setFaceDown', player: 1, cardId: nullify }));
    must(m.dispatch({ type: 'play', player: 0, cardId: curse, params: { target: 1 } }));
    const events = must(m.dispatch({ type: 'respond', player: 1, use: nullify }));
    expect(events.find((e) => e.type === 'cardResolved')).toMatchObject({
      card: { name: 'Curse' },
      answeredBy: { name: 'Nullify' },
    });
  });

  it('does not report a free reroll of hidden dice, but reports the visible die', () => {
    const m = setup();
    expect(must(m.dispatch({ type: 'reroll', player: 0, dice: [1] }))).toEqual([]);
    const m2 = setup();
    expect(hasEvent(must(m2.dispatch({ type: 'reroll', player: 0, dice: [0] })), 'visibleRerolled')).toBe(true);
  });
});
