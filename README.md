# Dice & Lies

A 1v1 browser dice strategy game of luck, hidden cards, bluffing and elimination.

Each round, both players roll dice and try to land closest to a random target number. Cards let you change your dice, sabotage your opponent, predict outcomes and set face-down traps. The round's loser faces **Fate Roulette**, and the odds of elimination climb with every loss.

## Status

The rules engine is done and tested, and you can play a full match against a simple bot in your browser (2D, no art yet).

| Step | What | State |
| --- | --- | --- |
| 1 | Rules engine in plain TypeScript, with tests | Done |
| 2 | Playable 2D version against a simple bot | Done |
| 3 | 3D table and art direction | Next |
| 4 | Online 1v1 | Planned |

Later: a balance simulator (bot vs bot over thousands of matches).

## Run it

Needs Node 22.12 or newer.

```bash
npm ci            # installs exactly what package-lock.json says (no install scripts run)
npm run play      # builds the game and serves it at http://localhost:5173
npm test          # run the engine, timer and bot tests
npm run typecheck
npm run check:safe
```

`npm run play` only serves the game on your own computer (127.0.0.1), and the page's Content Security Policy blocks every outside connection. Press Ctrl+C to stop it.

See `SECURITY.md` for the safety, cost and legal rules and `RULES.md` for the full rules.

## Project layout

```
src/engine/
  types.ts      shared types: cards, state, actions, events, per-player views
  config.ts     per-round dice, targets, cards, actions and turn cap; roulette odds; the 90 s turn clock
  cards.ts      the 21 cards and the weighted random draw
  rng.ts        seeded random numbers (reproducible matches and tests)
  match.ts      the Match class: all game rules, public log, optional replay
  timers.ts     MatchTimer: the one 90 second clock per turn
  match.test.ts tests, including 300 random full matches
  timers.test.ts tests for the clock
src/bot/
  bot.ts        the computer opponent; it only sees a MatchView, like a human
  bot.test.ts   plays 60 bot-vs-bot matches and fails on any illegal move
src/ui/
  main.ts       starts the game in the page
  game.ts       runs one match: you vs the bot, bot delays, the turn clock
  view.ts       draws the table, cards, dice and panels
  text.ts       the Drink Roulette result line, the odds wording and what "On the table" may show
  guide.ts      the Card guide panel docked on the right, built from the engine's card list
  cardInputs.ts which choices each card needs (die, target, value, ...)
  dom.ts        tiny element builder
web/            index.html and styles.css, copied into dist/ by the build
scripts/
  build.mjs     compiles src/ to dist/ with TypeScript (no extra packages)
  serve.mjs     local-only static server for dist/
  safety-check.mjs   dependency safety check
RULES.md        the rules as the engine implements them
SECURITY.md     safety, cost and legal rules
ASSETS.md       log of every art/sound/font asset and its license
```

## How the engine is used

The engine has no graphics. A UI, a bot or a server drives it:

```ts
import { Match, MatchTimer } from './src/engine';

const match = new Match({ seed: 123 });

match.dispatch({ type: 'pass', player: match.state.active });

// What one player is allowed to see (hides the opponent's dice, hand and face-down cards):
const view = match.viewFor(0);

// The one clock (90 s per turn). Call sync() after every dispatch.
const timer = new MatchTimer(match);
timer.sync();
```

- `dispatch(action)` returns `{ ok: true, events }` or `{ ok: false, error }`.
- Events never contain hidden dice values, so both players can receive them. `match.publicLog` keeps all of them, including `turnChanged` with the actions available.
- When someone plays an **offensive** card against a defender with any face-down card, `waitingOnResponse` is true for **both** players, so the pause tells you nothing. The defender's `respond` view holds only their own answer options: it never says which card was played or which dice it is aimed at. Cards that are not offensive resolve at once, with no pause.
- The screen shows an "On the table" list built only from `cardResolved`, `cardSetFaceDown`, `passed`, `visibleRerolled` and `predictionHit`. `cardResolved` is sent after any response, so an attack is never named while its target is deciding, and it carries no dice, values or guesses. The Card guide panel on the right lists every card and its effect. The feed sits in a rail on the left of the board.
- Replays (seed plus accepted actions) are **off by default** because they reveal every hidden die and card. Use `new Match({ seed, recordReplay: true })` and `match.exportReplay()` on a server or in your own tools, never in what a player receives.

## Rules in brief

- **Rounds:** rounds 1-2 use 3 dice, 4 cards and 1 action per turn; rounds 3-4 use 4 dice, 6 cards and 2 actions; round 5 onwards uses 5 dice, 8 cards and 3 actions.
- **Dice:** you see all of yours and one of your opponent's.
- **Turns:** spend your actions to play a card, set a card face down, or play a card you set face down earlier. Pass any time. Once per round you also get a free reroll of any of your dice.
- **Round end:** two real passes in a row, or both players reaching the turn cap (5 / 6 / 7 turns each).
- **Clock:** 90 seconds per turn, refreshed every turn. On timeout the turn passes.
- **Face-down cards:** as many as you like. A defense flips only to answer an offensive card. Any other card can be played from face down later for one action, or left as a bluff. Die-specific defenses are secretly linked to one of your dice.
- **Scoring:** the lowest distance to the target wins. A tie means no loser and the next round starts.
- **Drink Roulette:** the loser takes a shot from a tray of glasses and one glass is spiked. The tray starts with 6 glasses and loses one for each loss, so the chance of being knocked out is 1/6, 1/5, 1/4, 1/3, 1/2, then certain. The loser draws 1 extra card next round.
