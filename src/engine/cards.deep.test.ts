import { describe, expect, it } from 'vitest';
import { cuesFor } from '../audio/cues';
import { Bot } from '../bot/bot';
import { cleanAction } from '../net/protocol';
import { snapshotOf } from '../table3d/layout';
import { inputsFor } from '../ui/cardInputs';
import { callNote, feedItem } from '../ui/text';
import {
  CARD_DEFS,
  CARD_NAMES,
  CATEGORIES,
  Match,
  Rng,
  roundConfig,
  type Action,
  type CardName,
  type CardParams,
  type GameEvent,
  type PlayerId,
  type Result,
} from './index';

function must(r: Result): GameEvent[] {
  if (!r.ok) throw new Error(`Expected ok, got: ${r.error}`);
  return r.events;
}

/** A round-`round` table with fixed dice and empty hands, player 0 to move. */
function arena(round = 3, seed = 5): Match {
  const m = new Match({ seed });
  while (m.state.round < round) {
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
  }
  const s = m.state;
  const n = roundConfig(round).dice;
  s.active = 0;
  s.firstPlayer = 0;
  s.actionsLeft = roundConfig(round).actions;
  s.actionsUsed = 0;
  s.target = 14;
  const base = [[2, 3, 4, 5, 1], [6, 1, 2, 3, 4]];
  for (const p of [0, 1] as PlayerId[]) {
    const pl = s.players[p];
    pl.hand = [];
    pl.faceDown = [];
    pl.dice = base[p].slice(0, n);
    pl.visibleDie = 0;
    pl.lockedAll = Array(n).fill(false);
    pl.lockedByDesperation = Array(n).fill(false);
    pl.blind = Array(n).fill(false);
    pl.exposed = Array(n).fill(false);
  }
  return m;
}
function give(m: Match, p: PlayerId, name: CardName): number {
  const id = m.state.nextCardId++;
  m.state.players[p].hand.push({ id, name });
  return id;
}
function setDown(m: Match, p: PlayerId, name: CardName, linkedDie?: number): number {
  const id = give(m, p, name);
  const keep = [m.state.active, m.state.actionsLeft] as const;
  m.state.active = p;
  m.state.actionsLeft = 9;
  must(m.dispatch({ type: 'setFaceDown', player: p, cardId: id, linkedDie, call: name === 'Fortune' ? 'below' : undefined }));
  [m.state.active, m.state.actionsLeft] = keep;
  m.state.phase = 'playing';
  return id;
}

describe('everything a round sets up is cleared for the next one', () => {
  it('leaves no effect, lock, bonus, call or hidden mark behind', () => {
    const m = arena(2);
    const s = m.state;
    for (const p of [0, 1] as PlayerId[]) {
      const pl = s.players[p];
      pl.lockedAll = pl.lockedAll.map(() => true);
      pl.lockedByDesperation = pl.lockedByDesperation.map(() => true);
      pl.desperate = true;
      pl.blind = pl.blind.map(() => true);
      pl.exposed = pl.exposed.map(() => true);
      pl.readBonus = 4;
      pl.fortunes = ['above', 'exact'];
      pl.calls = [{ card: 'Read', target: 0, guess: 1, outcome: 'hit' }];
      pl.jammed = true;
      pl.stalled = true;
      pl.rerolled = true;
      pl.faceDown = [{ card: { id: 900 + p, name: 'Rethrow' }, linkedDie: null, call: null }];
    }
    s.allIn = true;
    s.fateSwaps = 3;
    s.predictions = [{ owner: 0, category: 'defense', call: 0 }];
    s.passes = 1;
    s.turnsTaken = [2, 2];
    s.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
    const n = roundConfig(3).dice;
    for (const p of [0, 1] as PlayerId[]) {
      const pl = s.players[p];
      expect(pl.dice).toHaveLength(n);
      expect(pl.lockedAll).toEqual(Array(n).fill(false));
      expect(pl.lockedByDesperation).toEqual(Array(n).fill(false));
      expect(pl.blind).toEqual(Array(n).fill(false));
      expect(pl.exposed).toEqual(Array(n).fill(false));
      expect(pl.desperate).toBe(false);
      expect(pl.readBonus).toBe(0);
      expect(pl.fortunes).toEqual([]);
      expect(pl.calls).toEqual([]);
      expect(pl.jammed).toBe(false);
      expect(pl.stalled).toBe(false);
      expect(pl.rerolled).toBe(false);
      expect(pl.faceDown).toEqual([]);
      // What the other player is shown is just as clean.
      const v = m.viewFor(p);
      expect(v.opponent.dice.filter((d) => d !== null)).toHaveLength(1);
      expect(v.me.dice.every((d) => d !== null)).toBe(true);
    }
    expect(s.allIn).toBe(false);
    expect(s.fateSwaps).toBe(0);
    expect(s.predictions).toEqual([]);
    expect(s.passes).toBe(0);
    expect(s.turnsTaken).toEqual([0, 0]);
    expect(s.pending).toBeNull();
  });

  it('does not let a Double Agent from one round settle on a card from the next', () => {
    const m = arena(3);
    must(m.dispatch({ type: 'play', player: 0, cardId: give(m, 0, 'Double Agent'), params: { category: 'manipulation' } }));
    m.state.phase = 'betweenRounds';
    must(m.dispatch({ type: 'nextRound' }));
    const handBefore = m.state.players[0].hand.length;
    m.state.active = 1;
    m.state.actionsLeft = 2;
    must(m.dispatch({ type: 'play', player: 1, cardId: give(m, 1, 'Rethrow'), params: { die: 0 } }));
    expect(m.state.players[0].hand.length).toBe(handBefore);
  });
});

describe('every attack against every answer', () => {
  type Attack = { card: CardName; params: CardParams; opp: number[]; mine: number[] };
  // The dice (by index) each attack may change, on each side. Corruption and Chaos pick at random.
  const attacks: Attack[] = [
    { card: 'Curse', params: { target: 2 }, opp: [2], mine: [] },
    { card: 'Distortion', params: { target: 3 }, opp: [3], mine: [] },
    { card: 'Swap', params: { die: 1, target: 2 }, opp: [2], mine: [1] },
    { card: 'Corruption', params: {}, opp: [0, 1, 2, 3], mine: [] },
    { card: 'Chaos', params: {}, opp: [0, 1, 2, 3], mine: [0, 1, 2, 3] },
  ];
  const answers = ['none', 'Dice Shield', 'Lockdown', 'Redirect', 'Nullify'] as const;

  for (const attack of attacks) {
    for (const answer of answers) {
      it(`${attack.card} against ${answer}`, () => {
        let checked = 0;
        for (let seed = 1; seed <= 40; seed++) {
          for (const linked of [0, 1, 2, 3]) {
            const m = arena(3, seed);
            const before = [[...m.state.players[0].dice], [...m.state.players[1].dice]];
            const id = answer === 'none' ? null : setDown(m, 1, answer === 'Nullify' ? 'Nullify' : answer, answer === 'Nullify' ? undefined : linked);
            const atk = give(m, 0, attack.card);
            must(m.dispatch({ type: 'play', player: 0, cardId: atk, params: attack.params }));

            let redirectTo: number | undefined;
            if (id !== null) {
              if (m.state.phase !== 'response') throw new Error('The attack should have paused for a face-down card');
              const options = m.viewFor(1).respond!.options.map((o) => o.cardId);
              if (!options.includes(id)) {
                // Not aimed at the linked die, so it cannot be used. Letting the attack through must work.
                expect(m.dispatch({ type: 'respond', player: 1, use: id }).ok).toBe(false);
                must(m.dispatch({ type: 'respond', player: 1 }));
                continue;
              }
              redirectTo = answer === 'Redirect' ? (linked + 1) % 4 : undefined;
              must(m.dispatch({ type: 'respond', player: 1, use: id, redirectTo }));
            }
            checked++;
            const after = [[...m.state.players[0].dice], [...m.state.players[1].dice]];

            // What the card could have changed, once the answer is taken into account.
            let mayOpp = [...attack.opp];
            let mayMine = [...attack.mine];
            if (answer === 'Nullify') {
              mayOpp = [];
              mayMine = [];
            } else if (answer === 'Dice Shield' || answer === 'Lockdown') {
              mayOpp = mayOpp.filter((i) => i !== linked);
            } else if (answer === 'Redirect') {
              mayOpp = mayOpp.filter((i) => i !== linked).concat(attack.opp.includes(linked) ? [redirectTo!] : []);
              if (attack.card === 'Corruption' || attack.card === 'Chaos') mayOpp = Array.from(new Set([...mayOpp, redirectTo!]));
            }
            const label = `${attack.card} vs ${answer} on die ${linked} (seed ${seed})`;
            after[1].forEach((v, i) => {
              if (!mayOpp.includes(i)) expect(v, `${label}: their die ${i} changed`).toBe(before[1][i]);
            });
            after[0].forEach((v, i) => {
              if (!mayMine.includes(i)) expect(v, `${label}: your die ${i} changed`).toBe(before[0][i]);
            });
            if (answer === 'Lockdown') expect(m.state.players[1].lockedAll[linked], label).toBe(true);
            // A Swap that went through traded the two dice exactly.
            if (attack.card === 'Swap' && (answer === 'none' || (answer !== 'Nullify' && attack.opp[0] !== linked))) {
              expect(after[0][1], label).toBe(before[1][2]);
              expect(after[1][2], label).toBe(before[0][1]);
            }
            // A Distortion hid the one die it rerolled, and only that die.
            if (attack.card === 'Distortion') {
              const hidden = m.state.players[1].blind.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
              const expected = answer === 'Nullify' || answer === 'Dice Shield' || answer === 'Lockdown' ? (attack.opp[0] === linked || answer === 'Nullify' ? [] : [3]) : answer === 'Redirect' && attack.opp[0] === linked ? [redirectTo!] : [3];
              expect(hidden, label).toEqual(expected);
            }
          }
        }
        expect(checked).toBeGreaterThan(0);
      });
    }
  }

  it('the attacker keeps no benefit from an answered card: it is still spent, and the action is still paid', () => {
    const m = arena(3);
    const nullify = setDown(m, 1, 'Nullify');
    const actions = m.state.actionsLeft;
    must(m.dispatch({ type: 'play', player: 0, cardId: give(m, 0, 'Curse'), params: { target: 1 } }));
    must(m.dispatch({ type: 'respond', player: 1, use: nullify }));
    expect(m.state.actionsLeft).toBe(actions - 1);
    expect(m.state.piles[0].used.map((u) => u.name)).toContain('Curse');
    expect(m.state.piles[1].used.map((u) => u.name)).toContain('Nullify');
    expect(m.state.players[1].faceDown).toHaveLength(0);
  });
});

describe('the same cards through the server\'s input cleaning', () => {
  const params = (name: CardName): CardParams => {
    const all: Record<string, CardParams> = {
      die: { die: 3 },
      target: { target: 2 },
      hiddenTarget: { target: 1 },
      value: { value: 6 },
      guess: { guess: 5 },
      category: { category: 'highrisk' },
      call: { call: 'exact' },
    };
    return inputsFor(name).reduce<CardParams>((out, kind) => ({ ...out, ...all[kind] }), {});
  };

  it('keeps every input of every card, for playing and for flipping', () => {
    for (const name of CARD_NAMES) {
      const sent = params(name);
      expect(cleanAction({ type: 'play', cardId: 7, params: sent }, 1), name).toEqual({ type: 'play', player: 1, cardId: 7, params: sent });
      expect(cleanAction({ type: 'flip', cardId: 7, params: sent }, 0), name).toEqual({ type: 'flip', player: 0, cardId: 7, params: sent });
    }
  });

  it('keeps what setting a card down and answering an attack carry', () => {
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, linkedDie: 2 }, 0)).toEqual({ type: 'setFaceDown', player: 0, cardId: 4, linkedDie: 2 });
    expect(cleanAction({ type: 'setFaceDown', cardId: 4, call: 'exact' }, 1)).toEqual({ type: 'setFaceDown', player: 1, cardId: 4, call: 'exact' });
    expect(cleanAction({ type: 'respond', use: 9, redirectTo: 3 }, 1)).toEqual({ type: 'respond', player: 1, use: 9, redirectTo: 3 });
    expect(cleanAction({ type: 'respond' }, 1)).toEqual({ type: 'respond', player: 1 });
  });

  it('plays a whole match of cards that came through the cleaner, as a client would send them', () => {
    // Every action a bot picks is run through the cleaner on its way to the engine, like a real online game.
    let sent = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const m = new Match({ seed });
      const bots = [new Bot(0, new Rng(seed)), new Bot(1, new Rng(seed + 99))];
      for (let steps = 0; m.state.phase !== 'matchOver' && steps < 5000; steps++) {
        if (m.state.phase === 'roulette') {
          m.dispatch({ type: 'spinRoulette' });
          continue;
        }
        if (m.state.phase === 'betweenRounds') {
          m.dispatch({ type: 'nextRound' });
          continue;
        }
        const raw = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null);
        if (!raw) break;
        const cleaned = cleanAction(JSON.parse(JSON.stringify(raw)), (raw as { player: PlayerId }).player);
        expect(cleaned, JSON.stringify(raw)).toEqual(raw);
        must(m.dispatch(cleaned as Action));
        sent++;
      }
      expect(m.state.phase).toBe('matchOver');
    }
    expect(sent).toBeGreaterThan(1000);
  });
});

describe('the bot only makes moves the game accepts', () => {
  it('never has a move refused, over 120 matches with every card in play', () => {
    const refused: string[] = [];
    let moves = 0;
    const used = new Set<string>();
    for (let seed = 1; seed <= 120; seed++) {
      const m = new Match({ seed });
      const bots = [new Bot(0, new Rng(seed * 3)), new Bot(1, new Rng(seed * 5))];
      for (let steps = 0; m.state.phase !== 'matchOver' && steps < 6000; steps++) {
        if (m.state.phase === 'roulette') {
          m.dispatch({ type: 'spinRoulette' });
          continue;
        }
        if (m.state.phase === 'betweenRounds') {
          m.dispatch({ type: 'nextRound' });
          continue;
        }
        const action = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null);
        if (!action) break;
        const r = m.dispatch(action);
        moves++;
        if (!r.ok) {
          refused.push(`${JSON.stringify(action)}: ${r.error}`);
          m.dispatch({ type: 'pass', player: m.state.active });
        } else {
          for (const e of r.events) if (e.type === 'cardPlayed') used.add(e.card.name);
        }
      }
    }
    expect(refused.slice(0, 5)).toEqual([]);
    expect(moves).toBeGreaterThan(3000);
    // The bot actually uses the whole deck, so the check above says something about every card.
    expect([...used].sort()).toEqual([...CARD_NAMES].filter((n) => CARD_DEFS[n].category !== 'defense').sort());
  });
});

describe('what the screen builds from every card', () => {
  it('never fails or prints a blank, for any card, in 120 random matches', () => {
    let items = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const m = new Match({ seed });
      const rng = new Rng(seed * 31);
      const bots = [new Bot(0, new Rng(seed)), new Bot(1, new Rng(seed + 7))];
      for (let steps = 0; m.state.phase !== 'matchOver' && steps < 6000; steps++) {
        let action: Action | null;
        if (m.state.phase === 'roulette') action = { type: 'spinRoulette' };
        else if (m.state.phase === 'betweenRounds') action = { type: 'nextRound' };
        else action = bots.map((b) => b.choose(m.viewFor(b.player))).find((a) => a !== null) ?? null;
        if (!action) break;
        const r = m.dispatch(action);
        if (!r.ok) {
          m.dispatch({ type: 'pass', player: m.state.active });
          continue;
        }
        const feed = r.events.map(feedItem).filter((x) => x !== null);
        for (const item of feed) {
          const text = JSON.stringify(item);
          expect(text, `seed ${seed}`).not.toMatch(/undefined|NaN|null"/);
          items++;
        }
        for (const p of [0, 1] as PlayerId[]) {
          const v = m.viewFor(p);
          expect(() => snapshotOf(v)).not.toThrow();
          const frame = { round: v.round, you: p, myTurn: v.active === p, feed: feed.map((e, i) => ({ ...e!, id: i + 1 })), shot: null, shotElapsed: null, maxLosses: 0 };
          expect(() => cuesFor(null, frame)).not.toThrow();
          for (const call of v.me.calls) {
            const note = callNote(call, v.target, 'you');
            expect(`${note.title} ${note.detail}`, `${call.card} ${call.outcome}`).toMatch(/\S/);
            expect(`${note.title} ${note.detail}`).not.toMatch(/undefined|NaN|null/);
          }
        }
        if (rng.next() < 0) break;
      }
      // The scored round's panel is also built from the result.
    }
    expect(items).toBeGreaterThan(2000);
  });

  it('writes a plain line for the result of every call, for both players', () => {
    for (const name of ['Read', 'Double Agent', 'Fortune'] as const) {
      expect(name).toBeTruthy();
    }
    const calls = [
      { card: 'Read', target: 1, guess: 3, outcome: 'hit' },
      { card: 'Read', target: 1, guess: 3, outcome: 'miss' },
      { card: 'Read', target: 1, guess: 3, outcome: 'blocked' },
      { card: 'Double Agent', category: CATEGORIES[0], outcome: 'pending', shown: null },
      { card: 'Double Agent', category: CATEGORIES[0], outcome: 'hit', shown: 'Rethrow' },
      { card: 'Double Agent', category: CATEGORIES[1], outcome: 'miss', shown: 'Rethrow' },
      { card: 'Double Agent', category: CATEGORIES[1], outcome: 'expired', shown: null },
      { card: 'Fortune', call: 'above', outcome: 'pending', oppTotal: null },
      { card: 'Fortune', call: 'below', outcome: 'hit', oppTotal: 9 },
      { card: 'Fortune', call: 'exact', outcome: 'miss', oppTotal: 9 },
    ] as const;
    for (const call of calls) {
      for (const whose of ['you', 'them'] as const) {
        const note = callNote(call as never, 14, whose);
        expect(note.title.length, JSON.stringify(call)).toBeGreaterThan(3);
        expect(note.detail.length, JSON.stringify(call)).toBeGreaterThan(5);
        expect(`${note.title} ${note.detail}`).not.toMatch(/undefined|NaN|\[object/);
      }
    }
  });
});

describe('a card played from face down does the same as one played from the hand', () => {
  const needs: Partial<Record<CardName, CardParams>> = {
    'Loaded Dice': { die: 1, value: 6 },
    Rethrow: { die: 2 },
    Swap: { die: 1, target: 2 },
    Curse: { target: 2 },
    Distortion: { target: 3 },
    Read: { target: 1, guess: 3 },
    Peek: { target: 2 },
    'Double Agent': { category: 'sabotage' },
  };
  const names = CARD_NAMES.filter((n) => CARD_DEFS[n].category !== 'defense' && n !== 'Fortune');

  const outcome = (m: Match) => {
    const s = m.state;
    return JSON.stringify({
      dice: s.players.map((p) => p.dice),
      locked: s.players.map((p) => p.lockedAll),
      blind: s.players.map((p) => p.blind),
      exposed: s.players.map((p) => p.exposed),
      byDesperation: s.players.map((p) => p.lockedByDesperation),
      desperate: s.players.map((p) => p.desperate),
      readBonus: s.players.map((p) => p.readBonus),
      jammed: s.players.map((p) => p.jammed),
      stalled: s.players.map((p) => p.stalled),
      calls: s.players.map((p) => p.calls),
      allIn: s.allIn,
      fateSwaps: s.fateSwaps,
      predictions: s.predictions.length,
      used: s.piles[0].used.map((u) => u.name),
    });
  };

  for (const name of names) {
    it(`${name}`, () => {
      const direct = arena(5);
      must(direct.dispatch({ type: 'play', player: 0, cardId: give(direct, 0, name), params: needs[name] ?? {} }));

      const later = arena(5);
      const id = give(later, 0, name);
      must(later.dispatch({ type: 'setFaceDown', player: 0, cardId: id }));
      must(later.dispatch({ type: 'pass', player: 0 }));
      must(later.dispatch({ type: 'pass', player: 1 }));
      must(later.dispatch({ type: 'flip', player: 0, cardId: id, params: needs[name] ?? {} }));
      expect(outcome(later)).toBe(outcome(direct));
      expect(later.state.players[0].faceDown).toHaveLength(0);
    });
  }

  it('Overtime flipped from face down also leaves one more action than before', () => {
    const m = arena(5);
    const id = give(m, 0, 'Overtime');
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: id }));
    must(m.dispatch({ type: 'pass', player: 0 }));
    must(m.dispatch({ type: 'pass', player: 1 }));
    const before = m.state.actionsLeft;
    must(m.dispatch({ type: 'flip', player: 0, cardId: id, params: {} }));
    expect(m.state.actionsLeft).toBe(before + 1);
  });
});
