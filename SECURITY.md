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
- **Online play is server-authoritative.** Random outcomes (Drink Roulette, card draws, dice) use `SecureRng`, which draws from `crypto.getRandomValues`, so nobody can work out the next roll from the dice they can see. Clients only ever receive their own `viewFor(player)` plus the public feed, never the full match state. Your Read, Double Agent and Fortune results are part of your own view only; a test checks the opponent's view holds none of them until the round is scored. That includes the card piles: the order of a player's pile, what is left in it and what is waiting to come back are never part of any view (a test checks this), so the only thing anyone can count is what has been played on the table. The seeded `Rng` in the engine is for tests and the offline bot only.
- **Replays stay on the server.** A replay (seed plus actions) reveals every hidden die and card, so it is off by default and must never be sent to a player during a match. Only the public event log (no hidden values) may be shown to both players. Turn timers also run on the server in online play, so a stalling player cannot stall the game.

## 2. The game server (`scripts/server.mjs`)

Playing a friend needs a small server. It uses only Node's built-in `http` module (no extra packages) and these rules:

- **Local by default.** `npm run play` listens on `127.0.0.1`, so only your own computer can reach it. `npm run play:lan` (`--lan`) listens on all network interfaces so a phone on the same Wi-Fi can join. That means **anyone on that network can open the page and join an open room**, so use it only on a network you trust, and stop it when you are done.
- **Host header allowlist.** On your own computer, requests must name `localhost`, a `.local` name or a plain IP address. Anything else gets 421. This blocks DNS-rebinding attacks, where a website tries to talk to a server on your own computer. On a public host (`--public`) only the names in `ALLOWED_HOSTS` (Render's own name is added by itself) are answered.
- **Same-origin only.** API calls must come from the page the server itself served (`Sec-Fetch-Site` and `Origin` are checked, over http or https), must be JSON, and are limited to 4 KB (a bigger one gets a 413). Other websites cannot drive your game server from your browser.
- **Nothing is trusted from the client.** Every field of every message is rebuilt from known fields only. The seat a player acts as comes from their secret token, never from the message. Players cannot send `timeout` or `nextRound`, and only the round's loser can spin the roulette.
- **Tokens.** Each player gets a 128-bit random token when they create or join a room. It is compared in constant time and is kept only in that browser tab's session storage. Room codes are 4 letters (without I and O), so they are for finding a friend, not for security: the token is what protects a seat.
- **Limits.** Per visitor: 240 requests a minute, 12 room creates or joins a minute, 6 new rooms in 10 minutes, 6 wrong room codes a minute, 8 open connections. For the whole server: 9000 requests a minute, 60 wrong room codes a minute, 300 open connections, 100 rooms at once (these scale with `MAX_ROOMS`: 90 requests a minute and 3 connections for each room). An empty room lasts 10 minutes, an invitation nobody has accepted 20 minutes, and any room 3 hours at most. When the server is full, rooms nobody is using are cleared out before a new game is turned away. A stranger finding a room by guessing its code is therefore slow even from many addresses: with 24 letters there are about 330,000 codes, and the server answers the same way for "no such game" and "already full".
- **Names are text only.** Names are cleaned (control and invisible characters removed, 16 characters at most) and always drawn as plain text, never as HTML.
- **Static files.** Only files in `dist/` with known extensions are served, paths are checked against traversal, and the server's own code is never served. Responses carry a Content Security Policy (including `frame-ancestors 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer` and a Permissions-Policy that switches off camera, microphone, location and the rest. Files are compressed once, kept in memory and checked for changes (ETag), so a new version is never missed.
- **Storage.** The browser keeps your name and picture in local storage and the current room in session storage. Nothing is sent anywhere except to the game server you opened.

## 2b. On the internet (`npm run start:public`, see `DEPLOY.md`)

Putting the server on the internet changes who can reach it, so it runs in a stricter mode (`--public`) and the free host does the HTTPS.

- **Nothing runs on your computer.** The game runs on the host (Render's free plan). No port on your computer is opened, no tunnel or extra program is installed, and nothing needs your router.
- **Free and capped.** The host's plan is written into `render.yaml` as `plan: free`. Do not add a payment method: without one, the host pauses the game at its free limits rather than charging.
- **HTTPS.** The host terminates it. When a request arrived over https the game adds `Strict-Transport-Security`, so browsers refuse to talk to it over plain http afterwards.
- **Who is asking.** Behind a proxy every connection comes from the proxy, so the real visitor is read from a header the host's front door sets (`CLIENT_IP_HEADER`), or from the entry in `X-Forwarded-For` that many proxies from the end (`TRUST_PROXY_HOPS`), never from the start of that list, which a visitor can write. That address is used only as a key for counting requests (`src/net/clientip.ts`, tested). It is kept in memory for up to ten minutes, never written to disk or a log, and never shown. IPv6 visitors are counted per /64, because one connection comes with a whole block of addresses.
- **If the setting is wrong it fails safely.** The server-wide limits above still hold, so nobody can flood it by changing the header. The first request writes one log line that counts the entries it saw, without any address, so the setting can be checked against the host.
- **The seat token never appears in a web address.** Browsers cannot add a header to a live connection, so the page first trades its seat token for a one-use *ticket* with a POST (the token travels in the request body, which is not logged), and opens the connection with `?ticket=...`. A ticket works once, for 30 seconds, and only for the seat it was made for, so a copy found in a log (the host's, or anyone's) is worthless. The server refuses tokens in addresses outright. Because a ticket works once, the page reconnects by itself with a fresh ticket if the connection drops. The server sends a small ping every 10 seconds, and the page treats 35 seconds of silence as a dead connection and replaces it. Only a server that says the game no longer exists ends it on the page's side: being told to slow down, or not being able to connect, just means trying again. Requests give up after 10 seconds, so a connection that has gone dead cannot leave the page waiting.
- **Reconnecting cannot be used to stall.** While the player the game is waiting on has no connection, the turn clock stands still, but only for 2 minutes in total per match for each player (`GRACE_MS`). After that the clock runs even if they are still gone. The shot and next-round screens keep their own 30 and 45 second limits, and a room nobody is connected to closes after 10 minutes. Nothing in the pause reveals anything hidden: the page is only told whose clock is held, and for how long.
- **Coming back after the tab was closed.** The seat (room code and token, which only works for that one room) is also kept in this browser's `localStorage` under `dal-last`, with the time, so the lobby can offer **Rejoin**. It is offered only for three hours and only after the server confirms the room still exists, it is removed when the game ends or you choose **Forget it**, and a damaged or hand-edited value is ignored. It is never sent anywhere except back to the game it belongs to.
- **Invite links keep the code out of logs.** The link is `https://your-link/#join=ABCD`. Everything after the `#` stays in the browser and is never sent to the server, so the code does not appear in any log. The page reads it only if it is exactly four letters from the room alphabet, fills the code box (it does not join by itself), and removes it from the address bar.
- **A closed stream cannot stop the server.** Event streams listen for errors and are never written to once finished, because an unhandled error event would end the process and every game with it. The hostile-input pass (190 fuzzed and malformed requests, request-smuggling and traversal attempts, 100 KB headers, 1 MB chunked bodies, abruptly reset streams) left it running with its connection counters intact.
- **Server-wide caps** protect the free instance's small memory: 100 rooms, 300 open connections, 4 KB messages. A test with 100 matches (200 players) played by bots through the real server at human pace, and again at ten times human pace, saw every request answered in under 20 ms (99% under 2 ms) and the server stay under about 110 MB.
- **Open rooms.** Anyone who has the link and a room's code can join it, so the code is only shared with a friend. Wrong guesses are slowed down (see Limits). There is no chat, no free text beyond a 16-character name drawn as plain text, and no files or images can be sent.
- **Updates.** A push to `main` goes live by itself. Only people with push access to the repository can change what runs. Turn **Auto-Deploy** off on the host if you want to decide each time.
- **Checking it.** `npm run check:server -- https://your-link` tests a running game: headers, that private files and traversal paths are refused, that another website's requests are refused, that oversized and malformed requests are refused, and that a game can start and end.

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

- **No audio files, no libraries:** `src/audio/` uses the browser's own Web Audio API. Music and effects are generated from oscillators and noise, so nothing is downloaded, nothing is licensed and the Content Security Policy is unchanged (`default-src 'none'`, `script-src 'self'`).
- **Only what the screen shows:** which sound plays is worked out from the same public match view, feed and shot that the page draws (`cues.ts`). A hidden die or a face-down card makes no different sound, so the audio cannot give a hand away. The one exception is the short hit and miss sound for your own Read, Double Agent or Fortune, which comes from your own view only (`MatchView.me.calls`) and plays for nobody else.
- **Waits for you:** nothing plays until the first click or key press, and the audio is paused while the tab is hidden. Browsers require this, and it also means a page cannot start making noise by itself.
- **One small saved setting:** the sliders and mutes are kept in this browser's `localStorage` under `dal-sound`. It holds numbers and true/false values only. Each value is checked when it is read: anything that is not a number or true/false (a hand-edited or damaged value) is ignored and that setting keeps its default, and numbers are clamped to 0 to 1.
- **Volume is bounded:** every level is clamped to 0 to 1, there is one master gain, and all of it passes through a compressor before the speakers, so no setting can make it painfully loud.

## 3c. Phones and home-screen install

Making the game work well on a phone added no package, no permission prompt and no stored data.

- **Add to Home Screen** uses a plain `web/manifest.webmanifest` and three PNG icons, all ordinary files served from the game's own origin. The Content Security Policy allows the manifest only from itself (`manifest-src 'self'`), and `npm run check:server` checks that header and that the manifest and icons come back with the right types. The icons are drawn by `scripts/make-icons.mjs` from the project's own pixel art, with no image library.
- **No service worker, no offline cache.** The page does not register one, so nothing is stored on the phone to go stale or to be tampered with later, and a new version is always the one the server sends.
- **Screen Wake Lock** keeps the screen on during a game. It needs no permission prompt, sends and stores nothing, is released when the game ends and when the tab is hidden, and a browser without it is simply skipped.
- **Vibration** is a plain call that does nothing where it is not supported. The patterns are fixed and short (a few hundred milliseconds at most), and it stays off when sound effects are muted, so it cannot be used to annoy anyone.
- **Keyboard shortcuts** only select a card or open or close a panel. They are ignored while typing in a box and with Ctrl, Cmd or Alt held, and none of them plays or passes, so a stray key cannot make a move.
- **Nothing new is saved.** None of this adds a key to `localStorage` or `sessionStorage`; the keys the game already used are unchanged.

## 3d. Emotes

Emotes (the finger, thumbs, wave and the rest) add no package, no asset, no connection and no stored match data.

- **Cosmetic only.** An emote never reaches the engine. It cannot change a die, a card, a clock or a score, and it is not part of the match view. The server keeps it next to the seat, not inside the match, and `ServerState.emotes` carries only `{ id, n }` for each seat: a name from a fixed list of eleven and a counter.
- **Checked like every other message.** `POST /api/emote` has the same same-origin, JSON, 4 KB and per-address limits as the rest. The seat comes from the secret token, never from the message. The id is rebuilt from a fixed list (`src/net/emotes.ts`, a plain `Set` lookup, so names such as `__proto__` or `constructor` are not accepted), and anything else is rejected. Lowering one is `{ "id": null }`.
- **Limited per seat.** One emote every 500 ms and 8 every 20 seconds, with a plain error ("Easy on the emotes.") beyond that. Lowering is never limited, so nobody is stuck holding one up. An emote needs a started match with two players, is cleared when a new match starts, and is dropped when a player's last connection goes.
- **Nothing is shown that is not already known.** A speech bubble is one of a few fixed words ("HA HA HA", "GG"), taken from the same list, never from what a player typed. There is no free text, so an emote cannot be used to send a message, a link or a name.
- **The other player's emotes can be switched off** (the "Hide their emotes" switch). That one true/false value is kept in `localStorage` under `dal-hide-emotes`; anything other than the value the game wrote is ignored.
- **Art and motion are our own.** The ten icons are letter grids in `src/ui/emoteSprites.ts` and the hands are the game's own blocky shapes, so no image or model is downloaded and the Content Security Policy is unchanged. The hand poses are plain functions of time and honour "reduce motion".

### Cheers and Smoke

- **Smoke is just another emote**: one more name in the fixed list, so it has every limit and check above. The cigarette, lighter and smoke are shapes and soft sprites drawn in code (`src/table3d/hands.ts`, `puffs.ts`, `textures.ts`); nothing is downloaded.
- **Cheers is a small cosmetic state, never part of the match.** `POST /api/cheer` has the same same-origin, JSON, 4 KB and per-address limits as the rest. The seat comes from the secret token. The only field read is `move`, rebuilt from a fixed list (`offer`, `cancel`, `accept`, `decline`, again a plain `Set` lookup, so `__proto__` and the like are refused). `ServerState.cheer` carries only `{ from, n, phase }`: a seat number, a counter and one of three fixed words.
- **Only the right seat can do each thing.** Only the player who raised the glass can offer or cancel, and only the other seat can accept or decline. One toast at a time; none during Drink Roulette or after the match; one per seat every two seconds and six per minute, with a plain error beyond that.
- **It cannot hang around.** An unanswered glass expires after 15 seconds, a clink and a refusal after a few more, and the server sends the clearing update itself. A toast is cleared when a match starts or ends, when the room closes and when the offering player's last connection goes.
- **It touches nothing else.** A toast never reaches the engine: no die, card, clock, tolerance or shot changes because of it, and nothing a player typed is shown.

## 4. Checks you can run

```bash
npm run check:safe   # lockfile in sync, exact pins, official source, integrity hashes, allowed licenses, no unreviewed install scripts, no known vulnerabilities
npm test             # game rules
npm run typecheck    # code errors
npm run check:server # a running game, here or live: npm run check:server -- https://your-link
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
- **Online play:** collecting player accounts, chat or analytics brings privacy law (GDPR, COPPA for children). Collect the minimum. There are no accounts, no chat, no analytics and no cookies, and a room's name, picture and code are kept in memory only until it closes. The host keeps its own ordinary server logs, which can include addresses, under its policy, so name it in any privacy notice. Before sharing the link beyond friends, add a short privacy note and think about whether children may play: a game with simulated drinking and chance-based "passing out" can be rated older than 13 or 16 in some places.
- **Project license:** `package.json` says `UNLICENSED`, meaning nobody else may reuse the code. Change it deliberately if you open-source later.
