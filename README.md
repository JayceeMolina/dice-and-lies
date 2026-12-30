# Dice & Lies

A 1v1 browser dice strategy game of luck, hidden cards, bluffing and elimination.

Each round, both players roll dice and try to land closest to a random target number. Cards let you change your dice, sabotage your opponent, predict outcomes and set face-down traps. The round's loser takes a shot of **Drink Roulette**, and the odds of passing out climb with every loss, because each shot lowers your tolerance.

## Status

The rules engine is done and tested. You can play a full match against one of three bots (Regular, Drunkard or Bartender), or play a friend over the internet or on the same Wi-Fi, in a pixel-art style, across a 3D bar table, with animated hands, cards and Drink Roulette.

| Step | What | State |
| --- | --- | --- |
| 1 | Rules engine in plain TypeScript, with tests | Done |
| 2 | Playable 2D version against a simple bot | Done |
| 3 | 2D art pass and Drink Roulette animation | Done |
| 4 | 1v1 with a friend on the same Wi-Fi (no accounts) | Done |
| 5 | A simple 3D table (three.js, vetted like any package) | Done |
| 5b | The 3D bar: first-person hands, card and drinking animation, bar room | Done |
| 6 | Internet play from a free host (`DEPLOY.md`) | Ready to deploy |

Later: a balance simulator (bot vs bot over thousands of matches).

## Run it

Needs Node 22.12 or newer.

```bash
npm ci              # installs exactly what package-lock.json says (no install scripts run)
npm run play        # builds the game and serves it at http://localhost:5173 (this computer only)
npm run play:lan    # same, but a phone on your Wi-Fi can join too (see below)
npm test            # run the engine, bot, network and UI tests
npm run typecheck
npm run check:safe
```

Press Ctrl+C to stop the server.

### The 3D bar

The screen runs top to bottom like the table: your opponent's seat on top, the **3D bar table** in the middle, then the target and whose turn it is, then your seat with your hand of cards.

The table is a small bar, seen from your stool. Wood panelling, a back-bar of bottles, a neon sign, a candle and dust floating in the light. You see your own two hands resting side by side at the bottom of the screen, a shoulder's width apart, with their sleeves running straight back to your shoulders. Your opponent's arms join the shoulders of their cut-out, and it leans over to reach a glass on its side of the table. They scoop up your dice, shake them and throw them; they carry a card to the table when you set one face down; they hold a card up for both of you to read when you play it; and they pick up a glass and drink it. Your opponent does the same from across the table.

- **Face-down cards** fly from your hand to the table, and flip over when they are used.
- **Played cards** rise up and show their picture, then settle in a loose heap in the near left corner, next to the target chip, where they stay for the rest of the round. A short note says who played what. When the next round starts, each card is taken home: it lifts off the heap, top card first, and flies back to whoever played it (towards you for yours, behind the figure for theirs). Nothing shrinks away or pops out of existence, and with reduced motion the cards make a short straight slide instead.
- **Drink Roulette** is each player's tolerance: six glasses, **all the same drink**, standing in a column down the edge of the table at each player's right hand (the right of the picture for you, the left of the picture for your opponent), so they stay out of the way of the dice and your hands. The first shot is the glass furthest from its drinker, and the column works towards their corner. After a loss the hand takes the next glass, drinks it and puts it down on its side, with its top pointing at the middle of the table. If it was one too many, you see your eyes close and the camera sink, or your opponent's cut-out topple backwards.
- **Emotes.** Press **E** (or the Emote button) for a wheel of twelve: a raised finger, thumbs up and down, "come on", a wave, a clap, a laugh, lighting a cigarette and blowing the smoke out, and more. Your own 3D hands act them out, and the opponent's cut-out acts out the rest. A finger or a thumb stays up until you lower it; and if the game needs your hands (a throw, a card, a drink) the hand emotes wait. Cosmetic only.
- **Cheers.** Raise a glass from the wheel; if the other player says yes (a button, or **Y**), both of you lift your next glass, clink, and set it back down (nobody drinks). Cosmetic only: it costs nothing and changes nothing in the match.
- **Dice** can be clicked right on the table when a card asks you to choose one. The buttons below still work, and so does the keyboard.

It is a picture of the same game: it is drawn only from what the page already shows you, so hidden dice stay as "?" and it never decides anything. The **3D table** button in the header turns it off. The flat table, which has everything the 3D one shows, appears instead if your browser cannot do 3D or you turn it off, and it is also what a screen reader reads. At the end of a round the table turns over the other side's hidden dice and face-down cards (the result panel lists the same things), then the winner's dice hop and the loser's flinch. Dice land with a small thump, and picked dice rise smoothly. The page around it moves too: cards are dealt into your hand and slide together when one leaves, the target number spins to its new value, the glass you drink tips over, the result rows arrive one by one, and a match win throws confetti. With "reduce motion" set in your system, all of it is switched off: the table and the page show each result without the movement.

Everything is built in code (boxes, cylinders and pixel textures drawn on a canvas) with three.js, which is bundled with the game. No models, images or sounds are downloaded.

### Sound

There is a **Sound** button in the header (and at the top of the first screen). It opens three sliders, each with its own mute button:

- **Master** moves everything.
- **Music** is a calm lounge-jazz loop: a walking bass, a soft electric piano, a vibraphone and brushed drums, eight bars that repeat. It gets a little tenser, with a faint heartbeat under it, as a player's tolerance runs low.
- **Sound effects** are the dice rattling and landing, the chip, cards flipping and settling, the glass clinking, the gulps, a glass tipping over, and a short sting when a round is won or lost. They come from what is on the table, so you hear your opponent's moves too, panned a little to their side, in bot games and online.

Nothing plays until your first click or key press, because browsers do not allow it sooner. Sound stops while the tab is hidden. Your settings are saved in this browser only. If your system is set to "reduce motion", the music starts muted (you can turn it on). The sounds also tell you nothing the screen does not: they are made from the same public information, so hidden dice and face-down cards stay silent about what they are.

Every sound is **made by the page itself** (Web Audio oscillators and filtered noise, in `src/audio/`). There are no sound files, samples or downloads, so there is nothing to license, and the tune and the drum pattern were written for this project.

### On a phone or tablet

The game is built to be played on a phone, upright or on its side, with no app and nothing to install.

- **The move bar stays in reach.** While it is your move, the bar with the target, whose turn it is, the clock and **Pass** (or the answer buttons) is pinned to the bottom of the screen in portrait, and to the top of the right-hand column in landscape. It is never scrolled out of sight.
- **Your hand is a strip you swipe sideways.** Tap a card to pick it; the screen scrolls so its Play and Set buttons are in view. The strip keeps its place when the table redraws.
- **Landscape puts the 3D table on the left and your seat on the right,** all on one screen with no page scroll.
- **Big, spaced-out buttons** (at least 40 px), 16 px text boxes so iOS does not zoom in, and short header labels. The page respects the notch and the home bar.
- **Pass asks twice.** While you still have cards to use, the first tap on Pass turns the button into **Tap again to pass** for three seconds, because a pass cannot be taken back and thumbs slip. With nothing left to play it passes at once.
- **Your calls report back.** Read, Double Agent and Fortune each show a line in your seat: waiting, hit, missed or blocked, in words as well as colour. When one settles, a caption pops up on the 3D table, a short sound plays and a screen reader says it. Only you see this during the round; the round-end panel lists every call from both players.
- **A low-time warning.** In the last 15 seconds the clock turns red and shows the seconds left. At 10 seconds, phones that support it give one short buzz.
- **The screen stays on** during a game (where the browser allows it), so it does not dim while you think or wait for your friend.
- **Vibration** gives a small tap for your turn and stronger ones for a knockout or a lost round. It follows the sound settings: if sound effects are muted or at zero, it stays still. Phones that cannot vibrate (iPhones in Safari, most desktops) simply do not.
- **Add to Home Screen** (Share menu on iPhone, the browser menu on Android) puts a Dice & Lies icon on your phone that opens the game full screen, without the address bar.

On a computer: **1** to **9** pick a card in your hand, **G** opens or closes the guide, and **Escape** closes a card's panel (or the guide). Nothing plays or passes from the keyboard alone, so a stray key cannot cost you a turn.

### Play a friend over the internet

To play with someone on another network, put the game on a free host. **`DEPLOY.md` is a step-by-step guide** (about ten minutes, on Render's free plan, no card, nothing running on your computer). You get a link. One of you chooses **Host a game** and sends the invite link (the waiting screen has a **Copy link** button; the link fills in the code for your friend) or the 4-letter code, and the other chooses **Join**.

If a connection drops, the game reconnects by itself, shows **Retry now**, and holds the turn clock for the player who dropped (up to 2 minutes in total per match). Closing the tab does not lose the game: the lobby offers **Rejoin**. When it is your turn while the tab is in the background, the tab title says so.

`npm run check:server -- https://your-link` checks a live game: the protective headers, that private files stay private, that other websites cannot drive it, and that a game can start. Without a link it checks the copy on your own computer.

The free plan puts the game to sleep after 15 quiet minutes. The first visit afterwards takes about a minute. While anyone has a room open, the page keeps it awake.

### Play a friend on the same Wi-Fi

1. On the computer, run `npm run play:lan`. It prints one or more addresses, such as `http://192.168.1.20:5173`.
2. Open `http://localhost:5173` on the computer and choose a name and a picture. Press **Host a game**. A 4-letter room code appears.
3. On the phone (same Wi-Fi), open the address that was printed. Choose a name and picture, type the room code and press **Join**.
4. The loser of each round presses **Take the shot**. Both players press the button to start the next round.

You can also open two browser windows on the computer to try it alone. If the phone cannot connect, check that both are on the same Wi-Fi (not a guest network that isolates devices) and that the computer's firewall allows Node. `play:lan` lets anyone on the network open the page, so use it on a network you trust and stop it when you are done. The page's Content Security Policy only allows connections back to the server it came from.

See `SECURITY.md` for the safety, cost and legal rules and `RULES.md` for the full rules.

See `SECURITY.md` for the safety, cost and legal rules and `RULES.md` for the full rules.

## Project layout

```
src/engine/
  types.ts      shared types: cards, state, actions, events, per-player views
  config.ts     per-round dice, targets, cards, actions and turn cap; roulette odds; the 90 s turn clock
  cards.ts      the 21 cards, with how many copies of each a player's pile holds
  pile.ts       a player's pile: the shuffled cards, built from the copies
  rng.ts        seeded random numbers (tests, the bot) and SecureRng (online matches)
  match.ts      the Match class: all game rules, public log, optional replay
  timers.ts     MatchTimer: the one 90 second clock per turn
  match.test.ts tests, including 300 random full matches
  timers.test.ts tests for the clock
src/bot/
  bot.ts        the computer opponent; it only sees a MatchView, like a human. Its skill is a handful of settings
  levels.ts     the three bots: Regular (easy), Drunkard (medium), Bartender (hard), with their names, pictures and settings
  emote.ts      how the bot answers an emote or a raised glass and reacts to a round (cosmetic, tested)
  bot.test.ts   plays 60 bot-vs-bot matches and fails on any illegal move
  levels.test.ts  every level plays legal matches, gives nothing away with a face-down card, and the harder ones win more
src/net/
  protocol.ts   what the browser and server send each other, plus the cleaners for every incoming field
  rooms.ts      rooms, seats, tokens, the server-side clock and the shot and next-round flow
  feed.ts       turns engine events into the public feed and the latest shot
  emotes.ts     the eleven emotes and the twelve-item wheel: names, moods, hold or timed, and the cleaner for an incoming one (tested)
  cheer.ts      the raised-glass toast: the moves, the states, the timings and the cleaner for an incoming move (tested)
  limits.ts     simple per-address rate limiter
  clientip.ts   who a request is from behind a host's proxy, for the limits only (tested)
  *.test.ts     tests for all of the above (privacy, spoofing, limits, timers)
src/table3d/
  layout.ts     the table as plain numbers: where things sit, how dice, hands, cards and glasses move (tested)
  scene.ts      the three.js scene: cloth, rim, dice, chip, cards, glasses, cut-out, camera (loaded only when needed)
  bar.ts        the bar room: panelling, bottles, neon sign, lamps, candle, dust
  hands.ts      the two blocky hands and their arms (each finger and the thumb can bend on its own)
  emotes.ts     the hand and body poses of every emote as plain functions of time (tested)
  smoke.ts      the cigarette emote: lighter, drag and exhale as plain functions of time (tested)
  cheer.ts      the toast: where each hand and glass is at each moment of the clink (tested)
  puffs.ts      the small pool of smoke and spark sprites
  textures.ts   every texture, drawn on a canvas in code
  stage.ts      puts the canvas on the page, loads the scene late, falls back to the flat table
src/audio/
  settings.ts   the sliders and mute switches: defaults, checking what was saved, gain maths (tested)
  music.ts      the lounge-jazz loop as plain data: chords, bass line, tune, drums (tested)
  cues.ts       which sound goes with which public event, and when (tested, no speaker needed)
  synth.ts      the sounds themselves, built from oscillators and noise
  engine.ts     the Web Audio graph, the music scheduler, unlocking on the first click
  panel.ts      the Sound button and its box of sliders
src/ui/
  main.ts       starts the page: lobby, bot game or online game
  lobby.ts      name, picture, host or join by code, the waiting screen
  api.ts        calls to the game server and the little bit of browser storage used
  online.ts     an online match as seen from one browser (same shape as the bot game)
  game.ts       runs one match: you vs the bot, bot delays, the turn clock
  view.ts       draws the table, cards, dice, the Drink Roulette tray and its animation
  motion.ts     the page's movement: deals, slides, counters, confetti. The page is rebuilt on every redraw, so it remembers what was there and plays only what is new
  sprites.ts    all pixel art, drawn as letter grids (glasses, card icons, player pictures)
  emoteSprites.ts  the twelve wheel icons, drawn as letter grids
  emotes.ts     the Emote button and wheel, the E key, and the spoken line for a screen reader
  text.ts       the Drink Roulette result line, the odds wording, what "On the table" may show and how a call is worded
  guide.ts      the Guide panel docked on the right (how drawing works, plus every card with its copies), built from the engine's card list
  cardInputs.ts which choices each card needs (die, target, value, ...)
  device.ts     screen stays awake and vibration: small, guarded calls to what the browser offers
  dom.ts        tiny element builder
web/            index.html, styles.css, the bundled font, the home-screen manifest and icons, copied into dist/ by the build
scripts/
  build.mjs     compiles src/ to dist/ with TypeScript, and copies the two three.js files and its license into dist/vendor
  server.mjs    the game server: serves dist/ and runs rooms for two players (Node's own http, no packages)
  make-icons.mjs  draws web/icons/*.png from the project's own pixel shot glass (only needed if the icon changes)
  smoke.mjs     checks a running game, local or live: headers, private files, other websites refused, a game can start
  safety-check.mjs   dependency safety check
render.yaml     the free Render setup used by DEPLOY.md
DEPLOY.md       how to put the game online for free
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
- A player's own Read, Double Agent and Fortune results are in `MatchView.me.calls`, never in an event and never in the opponent's view. `RoundResult.calls` holds both players' calls once the round is scored.
- The screen shows an "On the table" list built only from `cardResolved`, `cardSetFaceDown`, `passed`, `visibleRerolled` and `predictionHit`. `cardResolved` is sent after any response, so an attack is never named while its target is deciding, and it carries no dice, values or guesses. The Guide panel on the right lists every card, its copies and its effect. The feed sits in a rail on the left of the board.
- Replays (seed plus accepted actions) are **off by default** because they reveal every hidden die and card. Use `new Match({ seed, recordReplay: true })` and `match.exportReplay()` on a server or in your own tools, never in what a player receives.

## Rules in brief

- **Rounds:** rounds 1-2 use 3 dice, 4 cards and 1 action per turn; rounds 3-4 use 4 dice, 6 cards and 2 actions; round 5 onwards uses 5 dice, 8 cards and 3 actions.
- **Dice:** you see all of yours and one of your opponent's.
- **Cards:** every player has their own pile, and both piles hold the same cards. Each card has a fixed number of copies (only Peek and Fate Swap have 1, the everyday cards up to 4), and you are dealt at random from your own pile, so you can never run out of luck because the other player drew first. A card you play is out of your pile for the rest of that round and the next two, then it is shuffled back in. Cards you were dealt but did not play stay in your hand for the next round, and the new cards are dealt on top. The Guide lists every card with its copies, and the table says when cards come back. There are no other hints about the other player's hand.
- **Turns:** spend your actions to play a card, set a card face down, or play a card you set face down earlier. Pass any time. Once per round you also get a free reroll of any of your dice.
- **Round end:** two real passes in a row, or both players reaching the turn cap (5 / 6 / 7 turns each).
- **Clock:** 90 seconds per turn, refreshed every turn. On timeout the turn passes.
- **Face-down cards:** as many as you like. A defense flips only to answer an offensive card. Any other card can be played from face down later for one action, or left as a bluff. Die-specific defenses are secretly linked to one of your dice.
- **Scoring:** the lowest distance to the target wins. A tie means no loser and the next round starts.
- **Drink Roulette:** a check of your tolerance. The loser takes a shot, and one glass on the tray is the one too many. Each loss lowers your tolerance by a glass, so the chance of passing out is 1/6, 1/5, 1/4, 1/3, 1/2, then certain. The loser is dealt 1 extra card next round.
