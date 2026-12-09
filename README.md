# Dice & Lies

A 1v1 browser dice strategy game of luck, hidden cards, bluffing and elimination.

Each round, both players roll dice and try to land closest to a random target number. Cards let you change your dice, sabotage your opponent, predict outcomes and set face-down traps. The round's loser faces **Fate Roulette**, and the odds of elimination climb with every loss.

## Status

The game rules engine is done and tested. There is no interface yet.

| Step | What | State |
| --- | --- | --- |
| 1 | Rules engine in plain TypeScript, with tests | Done |
| 2 | Playable 2D version against a simple bot | Next |
| 3 | 3D table and art direction | Planned |
| 4 | Online 1v1 | Planned |

## Run it

Needs Node 22.12 or newer.

```bash
npm ci            # installs exactly what package-lock.json says (no install scripts run)
npm test          # run the engine tests
npm run typecheck
npm run check:safe
```

See `SECURITY.md` for the safety, cost and legal rules.

## Project layout

```
src/engine/
  types.ts      shared types: cards, state, actions, events, per-player views
  config.ts     dice counts, target ranges, cards per round, roulette odds, timers
  cards.ts      the 18 cards and the weighted random draw
  rng.ts        seeded random numbers (reproducible matches and tests)
  match.ts      the Match class: all game rules
  match.test.ts tests, including 300 random full matches
SECURITY.md     safety, cost and legal rules
ASSETS.md       log of every art/sound/font asset and its license
scripts/safety-check.mjs   dependency safety check
```

## How the engine is used

The engine has no graphics and no timers. A UI, a bot or a server drives it:

```ts
import { Match } from './src/engine';

const match = new Match({ seed: 123 });

match.dispatch({ type: 'pass', player: match.state.active });

// What one player is allowed to see (hides the opponent's dice, hand and face-down cards):
const view = match.viewFor(0);
```

- `dispatch(action)` returns `{ ok: true, events }` or `{ ok: false, error }`.
- Events never contain hidden dice values, so both players can receive them.
- When someone must answer an attack, `waitingOnResponse` is true for **both** players, so the UI can show the same pause whether or not a real defense exists.
- Turn timers (`TURN_TIME_MS`, 30 s) are left to the UI or server: dispatch a `pass` when time runs out.

## Rules in brief

- **Rounds:** rounds 1-2 use 3 dice and 4 cards each, rounds 3-4 use 4 dice and 5 cards, round 5 onwards uses 5 dice and 6 cards.
- **Dice:** you see all of yours and one of your opponent's.
- **Turns:** play a card, set a card face down, flip a face-down card, or pass. The round ends when both players pass in a row.
- **Face-down cards:** up to 2. Any card can be a bluff. Die-specific defenses are secretly linked to one of your dice.
- **Scoring:** the lowest distance to the target wins. A tie means no loser.
- **Fate Roulette:** the loser's elimination chance is 1/6, 1/5, 1/4, 1/3, 1/2, then certain.

The full rules live in the design doc (currently titled "LUCKBOUND Gameplay Rules v1", to be renamed to match the game).
