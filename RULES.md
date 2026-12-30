# Dice & Lies: Gameplay Rules

This file is the single source of truth for the rules as the engine implements them. It replaces the old design doc that was titled "LUCKBOUND Gameplay Rules v1". The game is called **Dice & Lies**; the name LUCKBOUND is retired.

## Goal

Two players. Each round both roll dice and try to land closest to a random target number. The round's loser takes a shot of **Drink Roulette**. The last player standing wins.

## Round setup

| Rounds | Dice each | Target | Cards dealt | Actions per turn | Turn cap per player |
| --- | --- | --- | --- | --- | --- |
| 1-2 | 3 | 7-14 | 4 | 1 | 5 |
| 3-4 | 4 | 10-18 | 6 | 2 | 6 |
| 5+ | 5 | 13-22 | 8 | 3 | 7 |

- You see all of your dice and **one** of your opponent's (a random one, chosen at round start).
- The first player alternates every round (random in round 1).
- The loser of the previous round is dealt **1 extra card** (comeback bonus, one time only).
- Cards come from your own pile (see below), not from a shared deck.
- **Cards you did not use stay in your hand.** Whatever you were dealt and never played (in your hand or face down) is still yours next round, and the new round's cards are dealt on top of it. So a round-3 hand is the cards you kept plus 6 new ones (plus 1 if you lost the round before). Your hand is shown with the kept cards marked, and your opponent can see how many cards you hold, never which.

## Your pile, and counting cards

Every player has **their own pile of cards**, and both piles hold exactly the same cards. Each card has a fixed number of **copies**, and the stronger the card, the fewer copies there are: only Peek and Fate Swap have a single copy, the everyday cards have up to four. There are 66 cards in a pile (the Guide lists every card with its copies, and the table below does too).

- **You are dealt at random from your own pile.** Your opponent is dealt from theirs. One player getting lucky never takes a card away from the other: both players can hold a Peek in the same round, and nobody can ever hold more copies of a card than it has.
- **A card you play is used up for a while.** It is out of your pile for the rest of that round and the next two, and it is shuffled back in when the third round after it begins. A card played in round 2 is back in your pile for round 5.
- **A card you were dealt but never played is not used up.** It leaves your pile when it is dealt and stays in your hand until you play it, so it is never dealt to you twice. (A face-down card that was never played is shown when the round ends, and then it is back in your hand.)
- **Counting.** There is nothing on screen that does the sums for you: the table names each card as it is played, and the Guide says how many copies each card has. So if your opponent has played their only Peek, you know they cannot be holding another until it comes back, and you can plan around that. When used cards come back, a line on the table says so.
- If a pile ever runs completely dry in the middle of a round (Double Agent draws one card for you), everything you have used comes back at once.

## Turns

On your turn you have a number of **actions** (see the table). An action is one of:

- **Play** a card face up.
- **Set a card face down** (no limit on how many; die-specific defenses must be linked to one of your dice). A face-down card that is not a defense can be played on a later turn (see below).
- **Play a face-down card** that is not a defense. It costs an action, like playing it from your hand.

You may also **pass** at any time to end your turn early.

### Free reroll

Once per round, on your own turn, you may reroll any of your unlocked dice and keep the others. It costs **no action** and does not end your turn.

- Rerolling the die your opponent can see is public: they see the new value.
- Rerolling only hidden dice is invisible: no event, no sign, nothing changes in what the opponent sees.
- Locked dice (Lockdown, Desperation) cannot be rerolled. The one exception is a second Desperation, which can change the dice the first one locked (never dice locked by a Lockdown). A die hidden by Distortion stays hidden after a reroll.

### How rounds end

- **Two real passes in a row.** A pass only counts if you spent no action that turn, so playing a card and then passing never ends the round by itself. Playing a card, setting one face down, or rerolling the visible die resets the count.
- **Turn cap.** Once both players have finished the turn cap for the round, the round ends automatically (5 / 6 / 7 turns each). This stops stalling.

### Clock

Every turn has **90 seconds** (all of its actions together) and the clock refreshes at the start of every turn. If time runs out the turn passes to the other player. If it runs out while the defender is still deciding on an attack, the attack goes through and the turn passes. There are no other timers during a round. (Online play adds two short waits after a round, below.)

## Responses

When you play an **offensive card** and your opponent has **any** face-down card, play pauses so they can answer. The pause happens even if none of their face-down cards can answer, so the pause never tells you anything. Cards that are not offensive resolve at once: no pause, nothing for the opponent to react to.

While they decide, the defender is told only that an offensive card was played. They are not told which card it was or which dice it is aimed at. That stays hidden until the card has taken effect (see On the table). Their defenses:

- **Dice Shield:** linked die: block one opposing card from changing it.
- **Lockdown:** linked die: block the card, then nobody can change that die this round.
- **Redirect:** linked die: move an effect aimed at it to another of your dice.
- **Nullify:** cancel one offensive card your opponent plays.

A defender sees only their own dice as targets of an attack, never which of the attacker's dice are involved.

## Cards (21 kinds)

| Category | Card | Copies | Effect |
| --- | --- | --- | --- |
| Manipulation | Loaded Dice | 3 | Set one of your dice to any number. |
| Manipulation | Rethrow | 4 | Reroll one of your dice. |
| Manipulation | Swap | 3 | Exchange one of your dice with one of your opponent's. |
| Defense | Dice Shield | 4 | See Responses. Linked to one of your dice. |
| Defense | Lockdown | 3 | See Responses. Linked to one of your dice. |
| Defense | Redirect | 4 | See Responses. Linked to one of your dice. |
| Defense | Nullify | 3 | See Responses. |
| Prediction | Read | 4 | Guess a hidden opposing die. If correct, reduce your distance by 2. |
| Prediction | Peek | 1 | Pick one of your opponent's hidden dice and see it for the rest of the round, even if it changes. |
| Prediction | Double Agent | 3 | Name the category of your opponent's next revealed card. If correct, draw 1 card. |
| Prediction | Fortune | 4 | Call where your opponent's final total lands: **above** the target, **below** it, or **exactly on** it. Above or below: if correct, reduce your distance by 1. Exactly on it: reduce it by 3. Set face down, you choose the call when you set it down and it takes effect on its own when the round is scored. |
| Sabotage | Curse | 4 | Choose an opposing die. It is rerolled. |
| Sabotage | Distortion | 3 | Reroll a hidden opposing die. Its owner cannot see the result until the reveal. |
| Sabotage | Corruption | 3 | Reroll 2 random opposing dice. |
| Sabotage | Jam | 3 | Your opponent cannot play or set down any cards on their next turn. Cards they already have face down still work. |
| Tempo | Overtime | 3 | Gain 1 extra action this turn. Playing Overtime itself costs no action, so 1 action left becomes 2. |
| Tempo | Stall | 4 | Your opponent has 1 fewer action on their next turn (minimum 1). Only playable when turns have 2+ actions. |
| High risk | All In | 3 | This round's loser counts 2 losses instead of 1, and drinks two shots, one after the other. Does not stack. |
| High risk | Fate Swap | 1 | When the round is scored, you and your opponent trade totals: you are judged on theirs, and they on yours. Two Fate Swaps cancel out. |
| High risk | Desperation | 3 | Reroll all your hidden dice. These dice cannot be changed by any effect at the end of the round. If you play a second Desperation, it rerolls all of your dice, including the one your opponent sees, and locks them again. |
| High risk | Chaos | 3 | Reroll 1 random die from each player. |

**Peek** is not offensive, so it cannot be answered. Its name appears on the table like any card, so your opponent learns that you looked, but never which die. Once you have peeked at a die you keep seeing its value for the rest of the round, even if it changes.

**Offensive cards** (they act on the opponent): Swap, Read, Curse, Distortion, Corruption, Jam, Stall, All In, Fate Swap and Chaos. These are the only cards that can be answered.

**Face-down cards can be defenses, plays or bluffs.** Defenses can only be played face down and flip only to answer an offensive card. Any other card can be set face down and played on a later turn: that costs an action, exactly like playing it from your hand, and it takes effect (and opens an answer window if it is offensive) as normal. A face-down card that is never played is a bluff, and is shown when the round ends. Cards a player plays face up from their hand take effect at once.

**A Fortune set face down** is chosen the same way as one played: you pick above, below or exactly on the target when you set it down, nobody sees the call, and it takes effect **on its own when the round is scored**, whether or not you ever flip it. So there is nothing to flip, and it cannot be flipped. It counts as played (it is used up like any played card) and it works even when you are Jammed, since it is already down. To the other player it is one more face-down card: it looks the same as a defense or a bluff.

**What the other player can see of your face-down cards is how many there are, and nothing else.** Not which die a defense guards, not whether it is a defense, a Fortune or a bluff: setting one down looks, sounds and reads the same whatever it is, and the pause when you play an attack is the same whether or not they could answer it. A test checks this.

## On the table

So nobody loses track of what just happened, a strip of tab paper on the left of the board lists recent events for both players, newest first (on narrow screens it becomes a tape above the board). Your lines and your opponent's are in different ink, always with the name as well, a card's category is marked under its name, and a card that was blocked is struck off and stamped with what stopped it. Each card is named **after it has taken effect**, so an attack stays unnamed while its target is still deciding. If a flipped defense answered it, that defense is named too. The list never shows dice, values, guesses, calls, targets, Read results or what is still face down (your own calls are told to you alone, see below). It also shows passes, face-down sets, a free reroll of the visible die, a Double Agent that guessed right, and which cards came back into each player's pile at the start of a round (by name, since they were already shown when played).

## Your calls

Read, Double Agent and Fortune are calls, and the game tells you how each one went. Only you are told while the round is on:

- **Read** is settled the moment it takes effect. A hit means that opposing die really is the number you named, a miss means it is not, so a Read also tells you something about that die. If a Nullify cancels it, you are told it was blocked and you learn nothing.
- **Double Agent** waits. It is settled when your opponent next reveals a card, face up or by flipping a defense. You see which card it was and whether its category matched. A hit draws you a card. If they show no card before the round ends, it expires.
- **Fortune** waits until the round is scored. Then it shows the opponent's total as it counted (after any Fate Swap) and whether your call was right. "Exactly on the target" is right only when that total equals the target. Exactly on is the hardest call to land, which is why it pays 3 instead of 1.

Each call is listed in your seat, waiting or settled, and when one settles a caption appears on the table and a short sound plays, for you only. Your opponent never sees your calls during the round. The only public trace is the existing "draw" entry when a Double Agent hits. When the round is scored, the result panel lists every call from both players and how it went.

## Emotes

Emotes are a way to talk at the table without words. They are **cosmetic only**: they never change the match, the clock, the cards or anything that is hidden, and the engine does not know they exist.

- **Choose from the wheel.** The **Emote** button at the bottom left of the screen (or the **E** key) opens a wheel of twelve: Finger, Thumbs down and Come on (taunts), Laugh and Bored (taunts), Nervous and Smoke (neutral), GG, Clap, Wave and Thumbs up (friendly), and **Cheers**, which needs the other player's yes (see below). Pick one with a click or tap, or with the arrow keys and Enter. **Esc** closes the wheel.
- **Hand emotes** (Finger, Thumbs down, Come on, Clap, Wave, Thumbs up) are shown by your own 3D hands, and your opponent sees the same on theirs. **Body emotes** (Laugh, Bored, Nervous, GG) show a speech bubble and make the sender's cut-out hop, slump, shake or bow on the other player's screen. They need no hands.
- **Held or timed.** Finger, Thumbs down, Come on and Thumbs up **stay up until you lower them**: press the button (it now says **Lower**) or **E** again. Clap, Wave and the body emotes play for a couple of seconds and end by themselves.
- **The game has the hands first.** While your hands are busy with the game (a throw, a card, a drink, a reveal) the hand emotes in the wheel are dimmed and cannot be started, and a hand emote that is up is put down the moment the game needs your hands. Body emotes can be used at any time.
- **Not spammable.** One emote every half second, and at most 8 every 20 seconds. Lowering one is never limited. In an online game the server enforces this, so a modified page cannot get round it.
- **Smoke.** Your hands light a cigarette (a flick of a lighter, a flame at the tip, the end glowing), take a long drag and breathe the smoke out in a slow cloud, then a second, shorter drag. It plays by itself for about six seconds. The cigarette is held between the curled index and middle fingers and the lighter is gripped in the other fist, thumb on top, the way people really hold them, and the two hands never pass through each other (a test builds the real hands and checks every frame). The cigarette is a plain, unbranded pixel prop and the smoke is a few soft sprites; it is all drawn in code. It needs your hands, so it waits like the other hand emotes while the game has them.
- **Cheers.** Pick **Cheers** and your hand raises your next glass of Drink Roulette over the table. Your opponent sees "raises a glass" with **Cheers** and **Not now** (or **Y** and **N**). If they accept, both of you lift your next glass, the glasses touch with a clink and each of you sets yours back down in its place. Nobody drinks: it is only the clink. If they decline, or do not answer within 15 seconds, your glass goes back and nothing else happens. You can put it down yourself at any time. One toast at a time, never during Drink Roulette or after the match, and no more than one every two seconds. **A toast is cosmetic only:** it does not use up a glass, change anyone's tolerance, or touch the match in any way. (Against the bot it says yes most of the time, and now and then raises a glass of its own after a friendly emote.)
- **Hide their emotes.** A switch in the wheel stops you seeing your opponent's emotes. It is kept in your browser only.
- **The bot** answers some taunts and friendly emotes, and sometimes reacts when a round ends. Its replies are cosmetic too. The Drunkard almost always says yes to a toast, and the Bartender only about half the time.
- **Screen readers** are told what the other player did ("Lucky shows you the finger.") and how a toast went ("Lucky raises a glass.", "Lucky says not now."). With "reduce motion" set, a hand emote is a still pose and a body emote is only its bubble.

## Scoring and Drink Roulette

- Your distance is |dice total - target|, reduced by Read and Fortune rewards (never below 0).
- Lowest distance wins the round. A **tie has no loser**: no roulette, straight to the next round.
- The loser's count of losses goes up by 1 (2 with All In) and they take a shot. With All In they drink two glasses, one after the other, each with the full drinking animation, and the tolerance check is for the second one. This is a check of their **tolerance**: one glass on the tray is the one too many, and every loss lowers tolerance by one glass, so the chance of passing out is **1/6, 1/5, 1/4, 1/3, 1/2, then certain**. Nobody tampers with a drink. It is only how much you can take.
- The loser is then dealt 1 extra card next round.
- **The result is a surprise.** Whoever passes out loses the match, so while the glass is being drunk nothing on the screen says how it went: not the "wins the match" line, not the verdict, and not the size of the panel. It all arrives together once the drink is down (about 3 seconds in), with the confetti or the red flash.

## Playing the bot

Pick who to play on the first screen. All three follow the same rules, only ever see what a human player sees (their own dice and cards, your visible die), and never have a move refused.

| Bot | Level | How it plays |
|---|---|---|
| **Regular** | Easy | Only works on its dice about half the time, waits until it is well off the target, takes any card that helps, and often forgets to use its other cards or defend. Now and then it passes or rerolls a die for no reason. |
| **Drunkard** | Medium | Fixes its dice and uses most of its cards, but misjudges a total by a pip now and then and sometimes wastes a turn. |
| **Bartender** | Hard | Always works its dice toward the target with the card that helps most, uses every kind of card, saves its defenses when its own total is far off, and answers nearly every attack when it is close. |

A card the bot sets face down never says whether it is a defense, at any level. Over many bot-against-bot matches (seats swapped) the Drunkard wins about 61% of the rounds against the Regular, the Bartender about 57% against the Drunkard and about 70% against the Regular. Dice are luck, so a stronger bot is a better bet and never a sure one.

Each bot has its own picture, and the same three pictures are also in the picture picker, so you can use one as yours when you play a friend.

## Playing online (two people)

The rules are the same. What changes is who presses what, and the server keeps the clock.

- **The loser takes the shot.** Only the player who lost the round can press "Take the shot". The other player sees "Waiting for ... to take the shot" and then watches the same result. If the loser does not press it within **30 seconds** the server spins it for them.
- **Both players start the next round.** The next round (or a rematch after the match ends) begins once both players press the button, so nobody is rushed past the result. If one player does not press it within **45 seconds** the round starts anyway.
- **The 90 second turn clock runs on the server.** A player who leaves, loses their connection or stalls cannot freeze the game, and nobody can change their own clock.
- **Each player only ever receives their own view.** The opponent's dice, hand and face-down cards are never sent to your browser, only what the rules allow you to see.
- **Names and pictures** are chosen in the lobby, kept only in that browser, and shown to the other player as plain text. There are no accounts.
- If either player leaves, the room closes and the other player is told. A room with nobody connected closes after 10 minutes, and no room lives longer than 3 hours.

## Logs and replays

- The engine keeps a **public log** of events (`match.publicLog`). Events never contain hidden dice values, so both players may see it. Each turn start is logged as `turnChanged` with the actions available.
- A **replay** (seed plus every accepted action) rebuilds the whole match, including all hidden dice and cards. That would be cheating if a player could read it during a match, so it is **off by default** (`new Match({ recordReplay: true })`) and never part of what a player receives. It is meant for servers, debugging and your own tools.
