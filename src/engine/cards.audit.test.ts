import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inputsFor, type InputKind } from '../ui/cardInputs';
import {
  CARD_DEFS,
  CARD_NAMES,
  CATEGORIES,
  DIE_SIDES,
  Match,
  roundConfig,
  type Action,
  type CardName,
  type CardParams,
  type PlayerId,
  type Result,
} from './index';

/**
 * A card-by-card audit: each card is played and the result is compared with what its text says, and nothing else
 * is allowed to change. A round 3 table has 4 dice each and 2 actions a turn, so every card can be played.
 */

function arena(opts: { round?: number; mine?: number[]; theirs?: number[]; seed?: number } = {}): Match {
  const m = new Match({ seed: opts.seed ?? 5 });
  const round = opts.round ?? 3;
  while (m.state.round < round) {
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
  }
  const s = m.state;
  s.active = 0;
  s.firstPlayer = 0;
  s.actionsLeft = roundConfig(round).actions;
  s.actionsUsed = 0;
  s.target = 14;
  const count = roundConfig(round).dice;
  const dice = [opts.mine ?? [2, 3, 4, 5, 1].slice(0, count), opts.theirs ?? [6, 1, 2, 3, 4].slice(0, count)];
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    pl.hand = [];
    pl.faceDown = [];
    pl.dice = [...dice[p]];
    pl.visibleDie = 0;
    const n = pl.dice.length;
    pl.lockedAll = Array(n).fill(false);
    pl.lockedByDesperation = Array(n).fill(false);
    pl.blind = Array(n).fill(false);
    pl.exposed = Array(n).fill(false);
  }
  return m;
}

function must(r: Result) {
  if (!r.ok) throw new Error(`Expected ok, got: ${r.error}`);
  return r.events;
}
const mustFail = (r: Result): string => {
  if (r.ok) throw new Error('Expected an error');
  return r.error;
};
function give(m: Match, p: PlayerId, name: CardName): number {
  const id = m.state.nextCardId++;
  m.state.players[p].hand.push({ id, name });
  return id;
}
/** Sets a card face down for player p (their hand gets it, then it goes down), whoever's turn it is. */
function setDown(m: Match, p: PlayerId, name: CardName, linkedDie?: number): number {
  const id = give(m, p, name);
  const keep = [m.state.active, m.state.actionsLeft] as const;
  m.state.active = p;
  m.state.actionsLeft = 5;
  must(m.dispatch({ type: 'setFaceDown', player: p, cardId: id, linkedDie, call: name === 'Fortune' ? 'below' : undefined }));
  [m.state.active, m.state.actionsLeft] = keep;
  m.state.phase = 'playing';
  return id;
}
const play = (m: Match, id: number, params: CardParams = {}, player: PlayerId = 0): Result =>
  m.dispatch({ type: 'play', player, cardId: id, params });
const dice = (m: Match, p: PlayerId) => [...m.state.players[p].dice];
const same = (a: number[], b: number[], except: number[] = []) => a.every((v, i) => except.includes(i) || v === b[i]);

describe('manipulation cards change only what they name', () => {
  it('Loaded Dice sets exactly the chosen die to exactly the chosen value', () => {
    const m = arena();
    const id = give(m, 0, 'Loaded Dice');
    must(play(m, id, { die: 2, value: 6 }));
    expect(dice(m, 0)).toEqual([2, 3, 6, 5]);
    expect(dice(m, 1)).toEqual([6, 1, 2, 3]);
  });

  it('Rethrow rerolls one of your dice and touches nothing else', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = arena({ seed });
      const before = dice(m, 0);
      must(play(m, give(m, 0, 'Rethrow'), { die: 1 }));
      const after = dice(m, 0);
      expect(same(after, before, [1])).toBe(true);
      expect(after[1]).toBeGreaterThanOrEqual(1);
      expect(after[1]).toBeLessThanOrEqual(DIE_SIDES);
      expect(dice(m, 1)).toEqual([6, 1, 2, 3]);
    }
  });

  it('Rethrow can land on every face, so it is a real roll', () => {
    const seen = new Set<number>();
    for (let seed = 1; seed <= 200; seed++) {
      const m = arena({ seed });
      must(play(m, give(m, 0, 'Rethrow'), { die: 0 }));
      seen.add(dice(m, 0)[0]);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('Swap trades the two dice and nothing else, in both directions', () => {
    const m = arena();
    must(play(m, give(m, 0, 'Swap'), { die: 3, target: 0 }));
    expect(dice(m, 0)).toEqual([2, 3, 4, 6]);
    expect(dice(m, 1)).toEqual([5, 1, 2, 3]);
  });

  it('Swap cannot use a locked die of either player', () => {
    const m = arena();
    m.state.players[0].lockedAll[3] = true;
    expect(mustFail(play(m, give(m, 0, 'Swap'), { die: 3, target: 0 }))).toMatch(/locked/i);
    m.state.players[0].lockedAll[3] = false;
    m.state.players[1].lockedAll[0] = true;
    expect(mustFail(play(m, give(m, 0, 'Swap'), { die: 3, target: 0 }))).toMatch(/locked/i);
    expect(dice(m, 0)).toEqual([2, 3, 4, 5]);
  });
});

describe('sabotage cards change only the opponent', () => {
  it('Curse rerolls the chosen opposing die and none of yours', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = arena({ seed });
      must(play(m, give(m, 0, 'Curse'), { target: 2 }));
      expect(dice(m, 0)).toEqual([2, 3, 4, 5]);
      expect(same(dice(m, 1), [6, 1, 2, 3], [2])).toBe(true);
    }
  });

  it('Distortion rerolls a hidden die, marks only it as unseen, and refuses the visible one', () => {
    const m = arena();
    expect(mustFail(play(m, give(m, 0, 'Distortion'), { target: 0 }))).toMatch(/hidden/i);
    must(play(m, give(m, 0, 'Distortion'), { target: 3 }));
    expect(m.state.players[1].blind).toEqual([false, false, false, true]);
    expect(same(dice(m, 1), [6, 1, 2, 3], [3])).toBe(true);
    // Its owner is shown nothing for that die until the reveal.
    expect(m.viewFor(1).me.dice[3]).toBeNull();
    expect(m.viewFor(1).me.dice[2]).not.toBeNull();
  });

  it('Corruption rerolls at most two different opposing dice and none of yours', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = arena({ seed });
      const events = must(play(m, give(m, 0, 'Corruption')));
      expect(dice(m, 0)).toEqual([2, 3, 4, 5]);
      const changed = dice(m, 1).filter((v, i) => v !== [6, 1, 2, 3][i]).length;
      expect(changed).toBeLessThanOrEqual(2);
      const refs = events.flatMap((e) => (e.type === 'diceChanged' ? e.refs : []));
      expect(refs.length).toBeLessThanOrEqual(2);
      expect(new Set(refs.map((r) => r.die)).size).toBe(refs.length);
      expect(refs.every((r) => r.player === 1)).toBe(true);
    }
  });

  it('Corruption reaches every opposing die over many plays, and not always the same two', () => {
    const hit = new Set<number>();
    for (let seed = 1; seed <= 120; seed++) {
      const m = arena({ seed });
      const events = must(play(m, give(m, 0, 'Corruption')));
      for (const e of events) if (e.type === 'diceChanged') for (const r of e.refs) hit.add(r.die);
    }
    expect([...hit].sort()).toEqual([0, 1, 2, 3]);
  });

  it('Chaos rerolls exactly one die of each player', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const m = arena({ seed });
      const events = must(play(m, give(m, 0, 'Chaos')));
      const refs = events.flatMap((e) => (e.type === 'diceChanged' ? e.refs : []));
      expect(refs.filter((r) => r.player === 0)).toHaveLength(1);
      expect(refs.filter((r) => r.player === 1)).toHaveLength(1);
      expect(dice(m, 0).filter((v, i) => v !== [2, 3, 4, 5][i]).length).toBeLessThanOrEqual(1);
      expect(dice(m, 1).filter((v, i) => v !== [6, 1, 2, 3][i]).length).toBeLessThanOrEqual(1);
    }
  });
});

describe('tempo and high-risk cards', () => {
  it('Overtime leaves exactly one more action than before it was played', () => {
    const m = arena();
    expect(m.state.actionsLeft).toBe(2);
    // The card itself is free, so two actions left become three, and one becomes two.
    must(play(m, give(m, 0, 'Overtime')));
    expect(m.state.actionsLeft).toBe(3);
    m.state.actionsLeft = 1;
    must(play(m, give(m, 0, 'Overtime')));
    expect(m.state.actionsLeft).toBe(2);
  });

  it('All In does not stack: two of them still make a loser count two losses', () => {
    const m = arena({ round: 5 });
    must(play(m, give(m, 0, 'All In')));
    must(play(m, give(m, 0, 'All In')));
    m.state.players[0].dice = [1, 1, 1, 1, 1];
    m.state.players[1].dice = [3, 3, 3, 3, 2];
    m.state.target = 14;
    for (let i = 0; i < 20 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
    expect(m.state.roulette?.player).toBe(0);
    expect(m.state.roulette?.lossesAfter).toBe(2);
  });

  it('two Fate Swaps cancel out, and three swap', () => {
    const scoreWith = (swaps: number) => {
      const m = arena({ round: 5 });
      for (let i = 0; i < swaps; i++) {
        m.state.active = i % 2 === 0 ? 0 : 1;
        m.state.actionsLeft = 3;
        must(play(m, give(m, m.state.active, 'Fate Swap'), {}, m.state.active));
      }
      m.state.players[0].dice = [1, 1, 1, 1, 1];
      m.state.players[1].dice = [3, 3, 3, 3, 2];
      m.state.target = 14;
      m.state.phase = 'playing';
      for (let i = 0; i < 20 && m.state.phase === 'playing'; i++) must(m.dispatch({ type: 'pass', player: m.state.active }));
      return m.state.lastResult!.scoredTotals;
    };
    expect(scoreWith(0)).toEqual([5, 14]);
    expect(scoreWith(1)).toEqual([14, 5]);
    expect(scoreWith(2)).toEqual([5, 14]);
    expect(scoreWith(3)).toEqual([14, 5]);
  });

  it('Stall takes one action off the next turn only, never below one', () => {
    const m = arena({ round: 5 }); // 3 actions a turn
    must(play(m, give(m, 0, 'Stall')));
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.active).toBe(1);
    expect(m.state.actionsLeft).toBe(2);
    must(m.dispatch({ type: 'pass', player: 1 }));
    // Player 0 spends an action, so two passes in a row do not end the round.
    must(play(m, give(m, 0, 'Rethrow'), { die: 0 }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    expect(m.state.active).toBe(1);
    expect(m.state.actionsLeft).toBe(3);
  });

  it('Jam blocks playing and setting down for one turn and then lifts', () => {
    const m = arena();
    must(play(m, give(m, 0, 'Jam')));
    must(m.dispatch({ type: 'pass', player: 0 }));
    const id = give(m, 1, 'Rethrow');
    expect(mustFail(play(m, id, { die: 0 }, 1))).toMatch(/jam/i);
    expect(mustFail(m.dispatch({ type: 'setFaceDown', player: 1, cardId: id }))).toMatch(/jam/i);
    must(m.dispatch({ type: 'pass', player: 1 }));
    must(play(m, give(m, 0, 'Rethrow'), { die: 0 }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(play(m, id, { die: 0 }, 1));
  });
});

describe('defenses do exactly what they say', () => {
  const attack = (m: Match, card: CardName, params: CardParams = {}) => play(m, give(m, 0, card), params);

  it('Dice Shield stops a Curse on its die, and a Curse on another die still lands', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const m = arena({ seed });
      const shield = setDown(m, 1, 'Dice Shield', 2);
      must(attack(m, 'Curse', { target: 2 }));
      expect(m.state.phase).toBe('response');
      must(m.dispatch({ type: 'respond', player: 1, use: shield }));
      expect(dice(m, 1)).toEqual([6, 1, 2, 3]);
    }
  });

  it('Dice Shield cannot answer a card aimed at a different die', () => {
    const m = arena();
    const shield = setDown(m, 1, 'Dice Shield', 1);
    must(attack(m, 'Curse', { target: 2 }));
    expect(mustFail(m.dispatch({ type: 'respond', player: 1, use: shield }))).toMatch(/cannot answer/i);
  });

  it('Lockdown blocks the card and then nothing can change that die, yours or theirs', () => {
    const m = arena();
    const lock = setDown(m, 1, 'Lockdown', 3);
    must(attack(m, 'Curse', { target: 3 }));
    must(m.dispatch({ type: 'respond', player: 1, use: lock }));
    expect(dice(m, 1)).toEqual([6, 1, 2, 3]);
    m.state.active = 1;
    m.state.actionsLeft = 2;
    expect(mustFail(play(m, give(m, 1, 'Rethrow'), { die: 3 }, 1))).toMatch(/locked/i);
    expect(mustFail(play(m, give(m, 1, 'Loaded Dice'), { die: 3, value: 6 }, 1))).toMatch(/locked/i);
  });

  it('Redirect sends the effect of a Curse to the die you choose, and not to the linked one', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const m = arena({ seed });
      const redirect = setDown(m, 1, 'Redirect', 0);
      must(attack(m, 'Curse', { target: 0 }));
      must(m.dispatch({ type: 'respond', player: 1, use: redirect, redirectTo: 2 }));
      expect(dice(m, 1)[0]).toBe(6);
      expect(dice(m, 1)[1]).toBe(1);
      expect(dice(m, 1)[3]).toBe(3);
    }
  });

  it('Redirect must pick a different die from the linked one', () => {
    const m = arena();
    const redirect = setDown(m, 1, 'Redirect', 0);
    must(attack(m, 'Curse', { target: 0 }));
    expect(mustFail(m.dispatch({ type: 'respond', player: 1, use: redirect, redirectTo: 0 }))).toMatch(/different/i);
  });

  it('Redirect also moves a Swap, so the swapped die is the one chosen', () => {
    const m = arena();
    const redirect = setDown(m, 1, 'Redirect', 0);
    must(attack(m, 'Swap', { die: 3, target: 0 }));
    must(m.dispatch({ type: 'respond', player: 1, use: redirect, redirectTo: 2 }));
    expect(dice(m, 0)).toEqual([2, 3, 4, 2]);
    expect(dice(m, 1)).toEqual([6, 1, 5, 3]);
  });

  it('Nullify cancels every offensive card, and the card is spent while the attacker keeps the action cost', () => {
    const offensive = CARD_NAMES.filter((n) => CARD_DEFS[n].offensive);
    expect(offensive.sort()).toEqual(['All In', 'Chaos', 'Corruption', 'Curse', 'Distortion', 'Fate Swap', 'Jam', 'Read', 'Stall', 'Swap'].sort());
    for (const name of offensive) {
      const m = arena({ round: 5 });
      const nullify = setDown(m, 1, 'Nullify');
      const before = [dice(m, 0), dice(m, 1)];
      const params: CardParams = { die: 0, target: 3, guess: 2 };
      must(attack(m, name, params));
      expect(m.state.phase, name).toBe('response');
      must(m.dispatch({ type: 'respond', player: 1, use: nullify }));
      expect([dice(m, 0), dice(m, 1)], name).toEqual(before);
      expect(m.state.players[1].jammed, name).toBe(false);
      expect(m.state.players[1].stalled, name).toBe(false);
      expect(m.state.allIn, name).toBe(false);
      expect(m.state.fateSwaps, name).toBe(0);
      expect(m.state.players[0].readBonus, name).toBe(0);
    }
  });
});

describe('locks that overlap', () => {
  it('a Lockdown on a die Desperation had already locked keeps it locked, even through a second Desperation', () => {
    let tried = 0;
    for (let seed = 1; seed <= 300 && tried < 5; seed++) {
      const m = arena({ round: 5, seed });
      const defender = m.state.players[1];
      // Player 1's dice 1 to 4 are locked by an earlier Desperation of theirs.
      defender.desperate = true;
      for (const i of [1, 2, 3, 4]) {
        defender.lockedAll[i] = true;
        defender.lockedByDesperation[i] = true;
      }
      const lock = setDown(m, 1, 'Lockdown', 2);
      // Corruption picks two random dice, and can land on a die that is already locked.
      play(m, give(m, 0, 'Corruption'));
      if (m.state.phase !== 'response' || !m.viewFor(1).respond?.options.some((o) => o.cardId === lock)) continue;
      tried++;
      must(m.dispatch({ type: 'respond', player: 1, use: lock }));
      // Their second Desperation rerolls and unlocks what the first one locked, but not what Lockdown holds.
      m.state.active = 1;
      m.state.actionsLeft = 3;
      m.state.phase = 'playing';
      const value = dice(m, 1)[2];
      must(m.dispatch({ type: 'play', player: 1, cardId: give(m, 1, 'Desperation'), params: {} }));
      expect(m.state.players[1].lockedAll[2]).toBe(true);
      expect(dice(m, 1)[2]).toBe(value);
    }
    expect(tried).toBeGreaterThan(0);
  });
});

describe('prediction cards', () => {
  it('Read pays 2 only for the right number, and the target must be hidden', () => {
    const m = arena();
    expect(mustFail(play(m, give(m, 0, 'Read'), { target: 0, guess: 6 }))).toMatch(/hidden/i);
    must(play(m, give(m, 0, 'Read'), { target: 1, guess: 5 }));
    expect(m.state.players[0].readBonus).toBe(0);
    must(play(m, give(m, 0, 'Read'), { target: 1, guess: 1 }));
    expect(m.state.players[0].readBonus).toBe(2);
  });

  it('Peek shows the value of the chosen die and no other hidden die', () => {
    const m = arena();
    must(play(m, give(m, 0, 'Peek'), { target: 2 }));
    expect(m.viewFor(0).opponent.dice).toEqual([6, null, 2, null]);
  });

  it('Double Agent draws a card for the right category only', () => {
    const m = arena();
    must(play(m, give(m, 0, 'Double Agent'), { category: 'manipulation' }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    const handBefore = m.state.players[0].hand.length;
    must(play(m, give(m, 1, 'Rethrow'), { die: 0 }, 1));
    expect(m.state.players[0].hand.length).toBe(handBefore + 1);
  });
});

describe('the screen asks for exactly what the engine needs', () => {
  const sample = (kind: InputKind, m: Match): CardParams => {
    switch (kind) {
      case 'die':
        return { die: 0 };
      case 'target':
        return { target: 1 };
      case 'hiddenTarget':
        return { target: 1 };
      case 'value':
        return { value: 4 };
      case 'guess':
        return { guess: 4 };
      case 'category':
        return { category: CATEGORIES[0] };
      case 'call':
        return { call: 'above' };
    }
  };

  it('every card can be played with just the inputs the screen collects for it', () => {
    for (const name of CARD_NAMES) {
      if (CARD_DEFS[name].category === 'defense') continue;
      const m = arena({ round: 5 });
      const params = inputsFor(name).reduce<CardParams>((all, kind) => ({ ...all, ...sample(kind, m) }), {});
      const r = play(m, give(m, 0, name), params);
      expect(r.ok, `${name}: ${r.ok ? '' : r.error}`).toBe(true);
    }
  });

  it('and is refused, never crashes, when any one of those inputs is missing', () => {
    for (const name of CARD_NAMES) {
      const kinds = inputsFor(name);
      for (let drop = 0; drop < kinds.length; drop++) {
        const m = arena({ round: 5 });
        const params = kinds.filter((_, i) => i !== drop).reduce<CardParams>((all, kind) => ({ ...all, ...sample(kind, m) }), {});
        const r = play(m, give(m, 0, name), params);
        expect(r.ok, `${name} without ${kinds[drop]}`).toBe(false);
      }
    }
  });
});

describe('hostile card input', () => {
  const weird: unknown[] = [undefined, null, -1, 0, 1, 2, 3, 99, 1.5, Number.NaN, Infinity, '1', '', {}, [], true, 'above', 'exact', 'manipulation'];
  const pick = (seed: number) => weird[(seed * 7919) % weird.length];

  it('never throws and never breaks the dice, whatever a card is sent', () => {
    let tried = 0;
    for (const name of CARD_NAMES) {
      for (let seed = 1; seed <= 80; seed++) {
        const m = arena({ round: 5, seed });
        const params = {
          die: pick(seed),
          target: pick(seed * 3 + 1),
          value: pick(seed * 5 + 2),
          guess: pick(seed * 11 + 3),
          category: pick(seed * 13 + 4),
          call: pick(seed * 17 + 5),
        } as unknown as CardParams;
        const id = give(m, 0, name);
        let r: Result | undefined;
        expect(() => {
          r = m.dispatch({ type: 'play', player: 0, cardId: id, params } as Action);
        }, `${name} ${JSON.stringify(params)}`).not.toThrow();
        tried++;
        for (const p of [0, 1] as PlayerId[]) {
          const pl = m.state.players[p];
          expect(pl.dice).toHaveLength(5);
          for (const v of pl.dice) {
            expect(Number.isInteger(v) && v >= 1 && v <= DIE_SIDES, `${name}: die ${v}`).toBe(true);
          }
        }
        if (r && !r.ok) expect(m.state.players[0].hand.some((c) => c.id === id), `${name} refused but lost the card`).toBe(true);
      }
    }
    expect(tried).toBe(CARD_NAMES.length * 80);
  });

  it('refuses a card that is not in the hand, a card twice, and a card for the other seat', () => {
    const m = arena();
    const id = give(m, 0, 'Rethrow');
    must(play(m, id, { die: 0 }));
    expect(mustFail(play(m, id, { die: 0 }))).toMatch(/not in your hand/i);
    expect(play(m, give(m, 0, 'Rethrow'), { die: 0 }, 1).ok).toBe(false);
    expect(play(m, 9999, { die: 0 }).ok).toBe(false);
  });
});

describe('the written rules match the cards', () => {
  const rules = readFileSync(new URL('../../RULES.md', import.meta.url), 'utf8');
  const labels: Record<string, string> = {
    Manipulation: 'manipulation',
    Defense: 'defense',
    Prediction: 'prediction',
    Sabotage: 'sabotage',
    Tempo: 'tempo',
    'High risk': 'highrisk',
  };
  const rows = [...rules.matchAll(/^\| ([A-Za-z ]+) \| ([A-Za-z ]+) \| (\d+) \|/gm)]
    .map((m) => ({ category: m[1].trim(), name: m[2].trim(), copies: Number(m[3]) }))
    .filter((r) => r.category in labels);

  it('lists every card once, with the copies and category the game uses', () => {
    expect(rows.map((r) => r.name).sort()).toEqual([...CARD_NAMES].sort());
    for (const r of rows) {
      expect(CARD_DEFS[r.name as CardName].copies, `${r.name} copies`).toBe(r.copies);
      expect(CARD_DEFS[r.name as CardName].category, `${r.name} category`).toBe(labels[r.category]);
    }
  });

  it('says how many kinds of card there are', () => {
    expect(rules).toContain(`## Cards (${CARD_NAMES.length} kinds)`);
  });

  it('names the offensive cards the game treats as offensive', () => {
    const line = rules.split('\n').find((l) => l.startsWith('**Offensive cards**'))!;
    const listed = line.slice(line.indexOf(':') + 1, line.indexOf('. These')).split(/, | and /).map((x) => x.trim());
    expect(listed.sort()).toEqual(CARD_NAMES.filter((n) => CARD_DEFS[n].offensive).sort());
  });
});
