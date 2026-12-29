import { describe, expect, it } from 'vitest';
import { CATEGORIES, Match, Rng, roundConfig, type Action, type PlayerId } from './index';

/**
 * Random matches with every card in play, checked after every single accepted action against rules that no card
 * may ever break, whatever is played with whatever else. These are the rules a card's text promises on its own:
 * a locked die stays put, nothing is shown that should be hidden, a jammed player plays nothing.
 */
function randomAction(m: Match, rng: Rng): Action {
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
      const use = opts.length && rng.next() < 0.7 ? rng.pick(opts) : undefined;
      return { type: 'respond', player: defender, use, redirectTo: rng.int(0, dieCount - 1) };
    }
    default: {
      const p = s.active;
      const me = s.players[p];
      const params = {
        die: rng.int(0, dieCount - 1),
        target: rng.int(0, dieCount - 1),
        value: rng.int(1, 6),
        guess: rng.int(1, 6),
        category: rng.pick(CATEGORIES),
        call: rng.pick(['above', 'below', 'exact'] as const),
      };
      const roll = rng.next();
      if (roll < 0.12 || (me.hand.length === 0 && me.faceDown.length === 0)) return { type: 'pass', player: p };
      if (roll < 0.18) return { type: 'reroll', player: p, dice: [rng.int(0, dieCount - 1)] };
      if (roll < 0.4 && me.hand.length) {
        return { type: 'setFaceDown', player: p, cardId: rng.pick(me.hand).id, linkedDie: rng.int(0, dieCount - 1), call: params.call };
      }
      if (roll < 0.5 && me.faceDown.length) return { type: 'flip', player: p, cardId: rng.pick(me.faceDown).card.id, params };
      if (me.hand.length) return { type: 'play', player: p, cardId: rng.pick(me.hand).id, params };
      return { type: 'pass', player: p };
    }
  }
}

const snap = (m: Match) => ({
  round: m.state.round,
  dice: m.state.players.map((p) => [...p.dice]),
  locked: m.state.players.map((p) => [...p.lockedAll]),
  byDesperation: m.state.players.map((p) => [...p.lockedByDesperation]),
  readBonus: m.state.players.map((p) => p.readBonus),
  jammed: m.state.players.map((p) => p.jammed),
  hand: m.state.players.map((p) => p.hand.map((c) => c.name)),
});

describe('rules no card may break', () => {
  it('holds after every action of 150 random matches', () => {
    let actions = 0;
    let lockedChecks = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const m = new Match({ seed });
      const rng = new Rng(seed * 104729);
      // Dice a Lockdown holds this round, as "player:die". Nothing may ever change one of these, whatever is played.
      let held = new Set<string>();
      for (let steps = 0; m.state.phase !== 'matchOver'; steps++) {
        if (steps > 20000) throw new Error(`Seed ${seed} did not finish`);
        const before = snap(m);
        const action = randomAction(m, rng);
        const result = m.dispatch(action);
        if (!result.ok) {
          // A refused action changes nothing at all.
          const after = snap(m);
          expect(after, `seed ${seed}: ${JSON.stringify(action)} refused but changed the table`).toEqual(before);
          if (action.type === 'respond') m.dispatch({ ...action, use: undefined });
          else if (m.state.phase === 'playing') m.dispatch({ type: 'pass', player: m.state.active });
          continue;
        }
        actions++;
        const after = snap(m);
        const label = `seed ${seed}, ${JSON.stringify(action)}`;
        if (after.round !== before.round) {
          held = new Set(); // a new round resets the locks
          continue;
        }

        // A jammed player played and set down nothing from their hand.
        if ((action.type === 'play' || action.type === 'setFaceDown') && before.jammed[action.player]) {
          throw new Error(`${label}: a jammed player was allowed to ${action.type}`);
        }

        const own = 'player' in action ? action.player : null;
        const playedDesperation = result.events.some((e) => e.type === 'cardPlayed' && e.card.name === 'Desperation');
        for (const p of [0, 1] as PlayerId[]) {
          for (let i = 0; i < before.dice[p].length; i++) {
            if (!before.locked[p][i]) continue;
            lockedChecks++;
            // The one way a lock goes: its owner plays a second Desperation, which frees the dice the first one locked,
            // rerolls them and locks them again. A die held by Lockdown is never freed.
            const rewrittenByDesperation = playedDesperation && own === p && before.byDesperation[p][i] && !held.has(`${p}:${i}`);
            if (!rewrittenByDesperation) {
              expect(after.dice[p][i], `${label}: locked die ${i} of player ${p} changed`).toBe(before.dice[p][i]);
            }
            expect(after.locked[p][i], `${label}: die ${i} of player ${p} was unlocked`).toBe(true);
          }
        }

        for (const e of result.events) {
          if (e.type === 'defenseUsed' && e.card.name === 'Lockdown' && e.linkedDie !== null) held.add(`${e.player}:${e.linkedDie}`);
        }

        // Read pays 0 or 2, never anything else.
        for (const p of [0, 1] as PlayerId[]) {
          const gain = after.readBonus[p] - before.readBonus[p];
          expect([0, 2], `${label}: Read bonus rose by ${gain}`).toContain(gain);
        }

        // Nothing hidden is shown, to either player.
        for (const p of [0, 1] as PlayerId[]) {
          const v = m.viewFor(p);
          const mine = m.state.players[p];
          const theirs = m.state.players[p === 0 ? 1 : 0];
          theirs.dice.forEach((_, i) => {
            const shown = v.opponent.dice[i] !== null;
            expect(shown, `${label}: opponent die ${i} shown wrongly`).toBe(i === theirs.visibleDie || theirs.exposed[i]);
          });
          mine.dice.forEach((_, i) => expect(v.me.dice[i] === null, `${label}: own die ${i} blind flag`).toBe(mine.blind[i]));
        }

        expect(m.state.actionsLeft).toBeGreaterThanOrEqual(0);
        expect(m.state.turnsTaken[0]).toBeLessThanOrEqual(roundConfig(m.state.round).turnCap);
      }
      expect(m.state.winner).not.toBeNull();
    }
    expect(actions).toBeGreaterThan(5000);
    expect(lockedChecks).toBeGreaterThan(100);
  });
});
