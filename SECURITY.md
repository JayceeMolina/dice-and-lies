# Safety, cost and legal rules for Dice & Lies

These rules keep the project safe to run on your computer, free to build and legal to release.

## 1. What runs on your computer

- **Packages come only from the official npm registry** (`registry.npmjs.org`). Nothing is installed from random GitHub links, downloaded files or other websites.
- **Install scripts never run.** `.npmrc` sets `ignore-scripts=true`, so a package cannot execute code on your computer just by being installed.
- **Versions are pinned exactly**, and `package-lock.json` is committed, so everyone installs identical files.
- **Every new package is checked before it is added:** who publishes it, how widely it is used, its license, whether it has install scripts, and what it depends on. Fewer packages is better.
- **The game makes no outside connections.** No analytics, no tracking, no ads, no remote scripts, no third-party fonts loaded from the web. Everything is bundled.
- **No secrets in the repo.** `.env` files are ignored by git.

## 2. Checks you can run

```bash
npm run check:safe   # packages: official source, allowed licenses, no unreviewed install scripts, no known vulnerabilities
npm test             # game rules
npm run typecheck    # code errors
```

Run `npm run check:safe` after any `npm install`. If it fails, do not ignore it: tell Claude what it printed.

## 3. Habits that keep you safe

- Do not run `npm audit fix --force`. It can pull in big unreviewed upgrades. Ask first.
- Do not paste terminal commands from websites, chats or videos into your computer unless you know what they do. Ask first.
- Do not install a package or download an asset because a tutorial says so. Ask first.
- Dependabot opens pull requests on GitHub when a package needs a security update. Nothing changes until you merge one.
- Keep the repo private until you decide to release.

## 4. Free

- Every tool and library used is free and open source.
- Art, 3D models, textures, fonts and sounds must be **CC0 / public domain** (for example Kenney, Poly Haven, ambientCG, Quaternius) or **SIL Open Font License** fonts. No paid assets and no trials.
- Online play, when we get there, will use a free tier only, and nothing is added that needs a credit card.

## 5. Legal

- **Code licenses:** dependencies must be MIT, ISC, Apache-2.0, BSD or similar. `check:safe` enforces this. MPL-2.0 is allowed only for development tools that never ship in the game.
- **Assets:** keep a note of where each asset came from and its license, in a file named `ASSETS.md`.
- **No copied material:** no art, card designs, names, logos or sounds from other games. The game is inspired by ideas only (dice, bluffing, roulette-style odds).
- **No real gambling:** Fate Roulette is fictional. There is no real money, no prizes, no purchases of random items.
- **The name:** "Dice & Lies" needs a proper trademark search before any public release. Similar names exist.
- **Project license:** none is chosen yet, so by default nobody else may reuse the code. Pick one (for example MIT) when you decide what to do with the project.
