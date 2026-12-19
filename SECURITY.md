# Safety, cost and legal rules for Dice & Lies

These rules keep the project safe to run on your computer, free to build and legal to release.
This is a checklist, not legal advice. Get a lawyer's review before any commercial release.

## 1. What runs on your computer

- **Packages come only from the official npm registry** (`registry.npmjs.org`). Nothing is installed from random GitHub links, downloaded files or other websites.
- **Install scripts never run.** `.npmrc` sets `ignore-scripts=true`, so a package cannot execute code on your computer just by being installed.
- **Versions are pinned exactly**, and `package-lock.json` is committed, so everyone installs identical files. Every package in the lock has a sha512 integrity hash.
- **Install with `npm ci`, not `npm install`,** unless you are deliberately adding or upgrading a package. `npm ci` installs exactly what the lockfile says and fails if anything is out of sync.
- **Every new package is checked before it is added:** who publishes it, how widely it is used, its license, whether it has install scripts, and what it depends on. Fewer packages is better.
- **The game makes no outside connections.** No analytics, no tracking, no ads, no remote scripts, no third-party fonts loaded from the web. Everything is bundled. The page may only talk to the server it came from (`connect-src 'self'` in its Content Security Policy).
- **No secrets in the repo.** `.env` files, keys and certificates are ignored by git.
- **Online play is server-authoritative.** Random outcomes (Drink Roulette, card draws, dice) use `SecureRng`, which draws from `crypto.getRandomValues`, so nobody can work out the next roll from the dice they can see. Clients only ever receive their own `viewFor(player)` plus the public feed, never the full match state. The seeded `Rng` in the engine is for tests and the offline bot only.
- **Replays stay on the server.** A replay (seed plus actions) reveals every hidden die and card, so it is off by default and must never be sent to a player during a match. Only the public event log (no hidden values) may be shown to both players. Turn timers also run on the server in online play, so a stalling player cannot stall the game.

## 2. The game server (`scripts/server.mjs`)

Playing a friend needs a small server. It uses only Node's built-in `http` module (no extra packages) and these rules:

- **Local by default.** `npm run play` listens on `127.0.0.1`, so only your own computer can reach it. `npm run play:lan` (`--lan`) listens on all network interfaces so a phone on the same Wi-Fi can join. That means **anyone on that network can open the page and join an open room**, so use it only on a network you trust, and stop it when you are done.
- **Host header allowlist.** Requests must name `localhost`, a `.local` name or a plain IP address. Anything else gets 421. This blocks DNS-rebinding attacks, where a website tries to talk to a server on your own computer.
- **Same-origin only.** API calls must come from the page the server itself served (`Sec-Fetch-Site` and `Origin` are checked), must be JSON, and are limited to 4 KB. Other websites cannot drive your game server from your browser.
- **Nothing is trusted from the client.** Every field of every message is rebuilt from known fields only. The seat a player acts as comes from their secret token, never from the message. Players cannot send `timeout` or `nextRound`, and only the round's loser can spin the roulette.
- **Tokens.** Each player gets a 128-bit random token when they create or join a room. It is compared in constant time and is kept only in that browser tab's session storage. Room codes are 4 letters (without I and O), so they are for finding a friend, not for security: the token is what protects a seat.
- **Limits.** 240 requests per minute per address, 12 room creates or joins per minute, 8 open connections per address, 100 rooms at once, 10 minutes for an empty room, 3 hours at most for any room.
- **Names are text only.** Names are cleaned (control and invisible characters removed, 16 characters at most) and always drawn as plain text, never as HTML.
- **Static files.** Only files in `dist/` with known extensions are served, paths are checked against traversal, and the server's own code is never served. Responses carry a Content Security Policy (including `frame-ancestors 'none'`), `X-Frame-Options: DENY` and `nosniff`.
- **Storage.** The browser keeps your name and picture in local storage and the current room in session storage. Nothing is sent anywhere except to the game server you opened.

## 3. The 3D table (three.js)

three.js is the only library that ships in the game. It was vetted before it was added, and it is held to the same rules as everything else.

- **Who and what:** `three` 0.187.0, MIT license, published on npm by its author (mrdoob) and the core maintainer (mugen87), source at github.com/mrdoob/three.js. It had been out for six weeks when it was added, has **no dependencies** and **no install scripts**, and its build contains no `eval` or `new Function`.
- **Pinned and checked:** the exact version is in `package.json` and `package-lock.json` with its sha512 hash, and `npm run check:safe` fails on any change. Its matching types, `@types/three` 0.187.0 (MIT), are a development-only package that never ships and never runs. It brings six small development-only packages with it (all MIT or Apache-2.0, none with install scripts).
- **Served from our own server:** `npm run build` copies just `three.module.js`, `three.core.js` and its `LICENSE.txt` into `dist/vendor/three/`. Nothing is loaded from a CDN, so the Content Security Policy is unchanged (`script-src 'self'`) and still blocks every outside connection.
- **No files, no network from the 3D code:** the scene (`scene.ts`, `bar.ts`, `hands.ts`, `textures.ts`) is built from boxes and cylinders with small textures drawn on canvases in code. We do not use any of three.js's loaders, so there are no model or image files and nothing to download.
- **Only what the screen shows:** the 3D table is drawn from the same player view as the rest of the page. A hidden die is a plain "?" cube, and the way it lies on the table is chosen from its place and the round, never from its number.
- **If it fails:** a browser without WebGL, a lost graphics context, or the player's own switch simply leaves the flat table. The 3D code is only fetched when a game starts. It runs at a low internal resolution and only draws when something moves.
- **Updating it:** treat a three.js update like any other package. Let Dependabot propose it, wait the 7 days, read the changelog, run `npm ci` and `npm run check:safe`, and look at the table in a browser before merging.

## 3b. Sound

All sound is made by the page itself, so it adds no package, no file and no connection.

- **No audio files, no libraries:** `src/audio/` uses the browser's own Web Audio API. Music, effects and ambience are generated from oscillators and noise, so nothing is downloaded, nothing is licensed and the Content Security Policy is unchanged (`default-src 'none'`, `script-src 'self'`).
- **Only what the screen shows:** which sound plays is worked out from the same public match view, feed and shot that the page draws (`cues.ts`). A hidden die or a face-down card makes no different sound, so the audio cannot give a hand away.
- **Waits for you:** nothing plays until the first click or key press, and the audio is paused while the tab is hidden. Browsers require this, and it also means a page cannot start making noise by itself.
- **One small saved setting:** the sliders and mutes are kept in this browser's `localStorage` under `dal-sound`. It holds numbers and true/false values only. Each value is checked when it is read: anything that is not a number or true/false (a hand-edited or damaged value) is ignored and that setting keeps its default, and numbers are clamped to 0 to 1.
- **Volume is bounded:** every level is clamped to 0 to 1, there is one master gain, and all of it passes through a compressor before the speakers, so no setting can make it painfully loud.

## 4. Checks you can run

```bash
npm run check:safe   # lockfile in sync, exact pins, official source, integrity hashes, allowed licenses, no unreviewed install scripts, no known vulnerabilities
npm test             # game rules
npm run typecheck    # code errors
```

Run `npm run check:safe` after any package change. If it fails, do not ignore it: tell Claude what it printed.

## 5. Habits that keep you safe

- Do not run `npm audit fix --force`. It can pull in big unreviewed upgrades. Ask first.
- Do not paste terminal commands from websites, chats or videos into your computer unless you know what they do. Ask first.
- Do not install a package or download an asset because a tutorial says so. Ask first.
- Dependabot opens pull requests on GitHub when a package needs an update (new releases wait 7 days first). Nothing changes until you merge one. Read the PR, then run `npm ci` and `npm run check:safe` on it.
- Turn on two-factor authentication for your GitHub and npm accounts, and keep Dependabot alerts enabled in the repo settings.
- Keep the repo private until you decide to release.
- Never commit passwords, tokens or `.env` files. If one is committed by accident, treat it as leaked: revoke it, do not just delete it.

## 6. Free

- Every tool and library used is free and open source.
- Art, 3D models, textures, fonts and sounds must be **CC0 / public domain** (for example Kenney, Poly Haven, ambientCG, Quaternius) or **SIL Open Font License** fonts. No paid assets and no trials.
- Playing over the same Wi-Fi costs nothing. Internet play, when we get there, will use a free tier only, and nothing is added that needs a credit card.

## 7. Legal

- **Code licenses:** dependencies must be MIT, ISC, Apache-2.0, BSD or similar. `check:safe` enforces this. MPL-2.0 is allowed only for development tools that never ship in the game.
- **Shipping notices:** MIT, BSD and Apache code that gets bundled into the released game requires keeping its copyright and license text. The three.js license is copied next to it in `dist/vendor/three/LICENSE.txt` by the build. Generate a `THIRD_PARTY_NOTICES.txt` from the shipped packages before release.
- **Assets:** keep a note of where each asset came from, its license and its URL in `ASSETS.md`.
- **Art style references:** the look (chunky outlined panels, pixel font, swirling background, felt table) is a general style, which nobody owns. Specific characters, mascots, card designs, logos, layouts and palettes from other games are not copied, and screenshots of other games are never added to the repo. When art is added, make it from scratch or take it from CC0 sources.
- **No copied material:** no art, card designs, names, logos or sounds from other games. Rules and mechanics are ideas, but names and art are not. Avoid names that belong to well-known games. (The defense card was renamed from "Counterspell", a Magic: The Gathering card and a D&D spell, to "Nullify".)
- **No real gambling:** Drink Roulette is fictional. There is no real money, no prizes, no purchases of random items, and no way to cash out. Adding any of these changes the legal picture completely.
- **Age ratings:** the game shows cartoon shot glasses and a chance-based "passing out" mechanic. App stores may rate alcohol and simulated gambling themes higher, and some will not allow it in a game aimed at children. Keep the art cartoonish, never show real brands or real drinking, and check each store's rating questionnaire before publishing.
- **The name:** "Dice & Lies" needs a trademark search before any public release. Similar names exist. The old working name "LUCKBOUND" is retired and should not appear anywhere.
- **Online play:** collecting player accounts, chat or analytics brings privacy law (GDPR, COPPA for children). Collect the minimum. Today there are no accounts and nothing is stored on the server after a room closes. Decide this again before putting a server on the internet.
- **Project license:** `package.json` says `UNLICENSED`, meaning nobody else may reuse the code. Change it deliberately if you open-source later.
