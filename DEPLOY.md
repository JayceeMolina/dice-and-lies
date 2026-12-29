# Put Dice & Lies online, free

This gets you a link such as `https://dice-and-lies-xxxx.onrender.com`. Anyone can open it from any network. One person chooses **Host a game**, sends the link and the 4-letter code, and the other person chooses **Join**. The game runs on Render's free plan, not on your computer.

## Before you start

- **It costs nothing and must stay that way.** Do not add a credit card or payment method to Render. With none on file, Render pauses a free service for the rest of the month if you ever pass a free limit. With a card on file it would charge you for the extra instead. That is the safe setup.
- **Check the plan before you press anything that creates the service.** The screen must say **Free** and **$0**. If it shows a price or asks for a card, stop and do not continue.
- **The repo can stay private.** You will let Render see this one repository only.

## Steps

1. Go to <https://dashboard.render.com> and sign up. **Sign up with GitHub** is the simplest.
2. Choose **New +**, then **Blueprint**.
3. When Render asks to connect GitHub, choose **Only select repositories** and pick `dice-and-lies`. Do not give it all your repositories.
4. Select the repo and the `main` branch. Render reads `render.yaml` and shows one service, **dice-and-lies**, on the **Free** plan. Check that, then press **Deploy Blueprint**.
5. Wait for the first build, three to six minutes. In the logs you will see `Dice & Lies is running for the internet`. The service then says **Live**. Its link is at the top of the page.
6. Open the link, play the bot once, and try **Host a game** in one window and **Join** in another.
7. Check it from your own computer (this only asks the live site ordinary questions and changes nothing):

   ```
   npm run check:server -- https://your-link.onrender.com
   ```

   Every line should say `ok`. A `warn` about the host name means the site answers to names it should refuse. Set `ALLOWED_HOSTS` as described below.

## What to expect

- **It goes to sleep.** After 15 minutes with nobody using it, Render pauses the free service. The next visitor waits about a minute while it wakes up. Open the link a minute before you want to play. While anyone has a room open, the game sends a tiny request every four minutes, which keeps it awake.
- **Games live in the server's memory.** If Render restarts the service (a new version going live, or its own maintenance), games in progress end and players see "This game is no longer available". Start a new one. Nothing is lost that matters: there are no accounts and no saved scores.
- **Updates go live by themselves.** Each push to `main` rebuilds and replaces the running game, about three minutes later. If you would rather decide when, set **Auto-Deploy** to **Off** under the service's **Settings**, and press **Manual Deploy** when you want a new version.
- **Free limits.** 750 free hours a month (one service running all month fits), plus an allowance of builds and bandwidth. The game is small: with compression a first visit is about half a megabyte, and the browser reuses it afterwards.
- **How many can play.** Up to 100 games at once (200 players) on the free plan. A new game past that is told the server is full and can try again in a few minutes. On a bigger host, set `MAX_ROOMS` (10 to 1000) and the connection and request limits follow it. A game nobody joins closes after 20 minutes.
- **Taking it offline.** Open the service, then **Settings**, then **Suspend Service** (it can be resumed) or **Delete Service**.

## What it keeps, and who can see what

- Players have no accounts. A name, a picture and a room code live in the server's memory while a room exists, and are gone when it closes (at most three hours later). Nothing is written to disk.
- The game counts requests per visitor to slow down abuse. It keeps those counts in memory for ten minutes at most and never writes an address down or shows one to anyone.
- Render keeps ordinary web server logs, which can include visitors' addresses, under its own policy. The game does not add to them.
- Anyone who has the link and a code can join that room, so share the code with the friend you mean, not publicly. Wrong guesses are slowed down: six wrong codes a minute per person, sixty for the whole server.

## If something is off

- **A white page that says "Misdirected request"** means the name in the address bar is not in `ALLOWED_HOSTS`. On Render the service's own name is allowed by itself. If you add a custom domain, add it too: open the service, **Environment**, add `ALLOWED_HOSTS` with the names separated by commas, such as `play.example.com,dice-and-lies-xxxx.onrender.com`.
- **"Slow down a little" or "Too many tries" for everyone.** The game works out each visitor's address from headers that Render's front door adds. Open the service's **Logs** and find the line `First request through the proxy`. It says how many entries it saw, and never an address. If it says `x-forwarded-for has 1 entries` and `cf-connecting-ip is missing`, set `TRUST_PROXY_HOPS` to `1`. If it says 3 entries, try `3`. If it still looks wrong, ask for help and include only that one line. Do not paste the whole log anywhere public: logs are not meant to be shared.
- **The build fails at `npm ci`.** Read the last lines of the log. The usual cause is a Node version: `NODE_VERSION` in `render.yaml` is `22`.
- **Players cannot connect from some networks.** Live updates use a plain long-lived web request (Server-Sent Events), which works through normal home and phone networks and most company ones. A very strict proxy can cut it. The page notices a dead connection within about 35 seconds and reconnects by itself, and the **Retry now** button does it straight away. Reloading the page also reconnects to the same game. If someone closes the tab, the lobby offers **Rejoin** for up to three hours (the free host also puts the whole game to sleep after 15 quiet minutes, which ends every open game).

## A different free host

Nothing here is tied to Render. Any host that runs Node 22 or newer will do: build with `npm ci --include=dev && npm run build`, start with `npm run start:public`, and give it `PORT`. Set `ALLOWED_HOSTS` to the host's name, and `TRUST_PROXY_HOPS` to the number of proxies in front of the game (it is 1 for a typical single proxy). Then run `npm run check:server -- https://your-link` and read the result.

## What protects the game, in short

HTTPS only (Render provides it and the game tells browsers to insist on it), a strict Content Security Policy that lets the page talk only to its own server, no packages beyond three.js, requests from other websites refused, 4 KB size limit on messages, limits per visitor and for the whole server, hard caps on rooms and open connections, and a server that never trusts the browser about which seat someone is in. `SECURITY.md` has the full list.
