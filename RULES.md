# Dice & Lies: Gameplay Rules

This file is the single source of truth for the rules as the engine implements them. It replaces the old design doc that was titled "LUCKBOUND Gameplay Rules v1". The game is called **Dice & Lies**; the name LUCKBOUND is retired.

## Goal

Two players. Each round both roll dice and try to land closest to a random target number. The round's loser takes a shot of **Drink Roulette**. The last player standing wins.

## Round setup

| Rounds | Dice each | Target | Cards you take | Actions per turn | Turn cap per player |
| --- | --- | --- | --- | --- | --- |
| 1-2 | 3 | 7-14 | 4 | 1 | 5 |
| 3-4 | 4 | 10-18 | 6 | 2 | 6 |
| 5+ | 5 | 13-22 | 8 | 3 | 7 |

- You see all of your dice and **one** of your opponent's (a random one, chosen at round start).
- The first player alternates every round (random in round 1).
- The loser of the previous round takes **1 extra card** (comeback bonus, one time only).
- Before every round, round 1 included, both players choose their cards from the stacks (see below).

## Choosing your cards, and counting them

Cards are not dealt at random from one pile. There are **38 cards in six stacks**, one for each kind of card, and every card has a fixed number of copies.

| Stack | Cards in it | Copies |
| --- | --- | --- |
| Manipulation (5) | Loaded Dice, Rethrow, Swap | 1, 2, 2 |
| Defense (7) | Dice Shield, Lockdown, Redirect, Nullify | 2, 2, 2, 1 |
| Prediction (8) | Read, Peek, Double Agent, Fortune | 2, 2, 2, 2 |
| Sabotage (8) | Curse, Distortion, Corruption, Jam | 2, 2, 2, 2 |
| Tempo (3) | Overtime, Stall | 1, 2 |
| High risk (7) | All In, Fate Swap, Desperation, Chaos | 2, 2, 2, 1 |

**The deal.** Before every round both players secretly choose **how many cards to take from each stack**, adding up to the number of cards they take that round. You choose the stack, the stack chooses the card: each card comes off the top of a shuffled stack. Both choices are locked in separately and only used once both players have locked in, so nobody gets the first pick. You see that the other player has locked in, never what they chose.

**Limits.** You can take at most **a third of a stack** (rounded down), and at most half your hand from one stack, so nobody builds a hand out of one kind of card. If the thirds cannot add up to a full hand, the fullest stacks open up one card at a time, never past half of the stack, until they can.

**What is known.** Everything a player does with a card is public once it takes effect, and the card leaves their hand:

- A card that is played or answered is named on the table.
- When a round ends, both players show every card they never used (in hand and face down). The whole table then goes to the **open pile**, which is public and sorted by stack.
- A stack with fewer than 4 cards left is shuffled together with its open pile before the next deal. (A stack that runs dry in the middle of a round, because of Double Agent, is shuffled with its open pile on the spot.)
- Three cards vanish when they are played: **Peek, Jam and Fate Swap**. That copy is gone for the rest of the match. One that was never played returns to its stack at the end of the round.

From that, the **count** of every card is always known to both players: how many copies are in the open, how many are gone for good, how many are in your own hand, and how many are **unseen**, meaning in a stack or in your opponent's hand. At the moment of the deal, hands are empty, so the exact contents of every stack are known. The Guide shows the count live, one square for each copy.

**Their hand has a shape.** During a round you see how many cards of **each kind** your opponent still holds (hand and face down together). You never see which cards they are. A card that has just been played at you and is still waiting for your answer counts as unplayed, so its kind stays hidden until it is named.

Putting these together is the skill: if both Nullify copies are in the open, nothing your opponent holds can cancel an attack outright. If their shape shows no Defense cards at all, nothing you play can be answered. And since you choose how many cards come from each stack, you decide what you are exposed to and what you can draw: you know what is left in a stack, not what you will get.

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

## Cards (21 kinds, 38 copies)

| Category | Card | Copies | Effect |
| --- | --- | --- | --- |
| Manipulation | Loaded Dice | 1 | Set one of your dice to any number. |
| Manipulation | Rethrow | 2 | Reroll one of your dice. |
| Manipulation | Swap | 2 | Exchange one of your dice with one of your opponent's. |
| Defense | Dice Shield, Lockdown, Redirect | 2 each | See Responses. Linked to one of your dice. |
| Defense | Nullify | 1 | See Responses. |
| Prediction | Read | 2 | Guess a hidden opposing die. If correct, reduce your distance by 2. |
| Prediction | Peek (vanishes) | 2 | Pick one of your opponent's hidden dice and see it for the rest of the round, even if it changes. |
| Prediction | Double Agent | 2 | Name the category of your opponent's next revealed card. If correct, draw 1 card from that category's stack. |
| Prediction | Fortune | 2 | Call whether your opponent's final total is above or below the target. If correct, reduce your distance by 1. |
| Sabotage | Curse | 2 | Choose an opposing die. It is rerolled. |
| Sabotage | Distortion | 2 | Reroll a hidden opposing die. Its owner cannot see the result until the reveal. |
| Sabotage | Corruption | 2 | Reroll 2 random opposing dice. |
| Sabotage | Jam (vanishes) | 2 | Your opponent cannot play or set down any cards on their next turn. Cards they already have face down still work. |
| Tempo | Overtime | 1 | Gain 1 extra action this turn. Playing Overtime itself costs no action, so 1 action left becomes 2. |
| Tempo | Stall | 2 | Your opponent has 1 fewer action on their next turn (minimum 1). Only playable when turns have 2+ actions. |
| High risk | All In | 2 | This round's loser counts 2 losses instead of 1. Does not stack. |
| High risk | Fate Swap (vanishes) | 2 | When the round is scored, you and your opponent trade totals: you are judged on theirs, and they on yours. Two Fate Swaps cancel out. |
| High risk | Desperation | 2 | Reroll all your hidden dice. These dice cannot be changed by any effect at the end of the round. If you play a second Desperation, it rerolls all of your dice, including the one your opponent sees, and locks them again. |
| High risk | Chaos | 1 | Reroll 1 random die from each player. |

**Peek** is not offensive, so it cannot be answered. Its name appears on the table like any card, so your opponent learns that you looked, but never which die. Once you have peeked at a die you keep seeing its value for the rest of the round, even if it changes.

**Vanishing cards.** Peek, Jam and Fate Swap are used up when played, so the count in the Guide shows them as gone for good. There are two copies of each, and an unplayed copy goes back to its stack. Nothing is kept from one round to the next: every round starts with an empty hand.

**Offensive cards** (they act on the opponent): Swap, Read, Curse, Distortion, Corruption, Jam, Stall, All In, Fate Swap and Chaos. These are the only cards that can be answered.

**Face-down cards can be defenses, plays or bluffs.** Defenses can only be played face down and flip only to answer an offensive card. Any other card can be set face down and played on a later turn: that costs an action, exactly like playing it from your hand, and it takes effect (and opens an answer window if it is offensive) as normal. A face-down card that is never played is a bluff, and is shown when the round ends. Cards a player plays face up from their hand take effect at once.

## On the table

So nobody loses track of what just happened, a rail on the left of the board lists recent events for both players, newest first (on narrow screens it becomes a strip above the board). Each card is named **after it has taken effect**, so an attack stays unnamed while its target is still deciding. If a flipped defense answered it, that defense is named too. The list never shows dice, values, guesses, calls, targets, Read results or what is still face down. It also shows passes, face-down sets, a free reroll of the visible die, and a Double Agent that guessed right.

## Scoring and Drink Roulette

- Your distance is |dice total - target|, reduced by Read and Fortune rewards (never below 0).
- Lowest distance wins the round. A **tie has no loser**: no roulette, straight to the next round.
- The loser's count of losses goes up by 1 (2 with All In) and they take a shot. This is a check of their **tolerance**: one glass on the tray is the one too many, and every loss lowers tolerance by one glass, so the chance of passing out is **1/6, 1/5, 1/4, 1/3, 1/2, then certain**. Nobody tampers with a drink. It is only how much you can take.
- The loser then takes 1 extra card next round.

## Playing online (two people)

The rules are the same. What changes is who presses what, and the server keeps the clock.

- **The loser takes the shot.** Only the player who lost the round can press "Take the shot". The other player sees "Waiting for ... to take the shot" and then watches the same result. If the loser does not press it within **30 seconds** the server spins it for them.
- **Both players choose their cards.** The next round starts once both have locked in their choice from the stacks, so nobody is rushed past the result. The server never tells you what the other player chose. If one player has not locked in within **45 seconds**, a random hand (weighted by what is left in each stack) is dealt for them. A rematch after the match ends begins once both players press the button.
- **The 90 second turn clock runs on the server.** A player who leaves, loses their connection or stalls cannot freeze the game, and nobody can change their own clock.
- **Each player only ever receives their own view.** The opponent's dice, hand and face-down cards are never sent to your browser, only what the rules allow you to see. That includes the order of the stacks: you get the counts and what is left, never the order, and what the other player picked from each stack stays secret until the cards are in play.
- **Names and pictures** are chosen in the lobby, kept only in that browser, and shown to the other player as plain text. There are no accounts.
- If either player leaves, the room closes and the other player is told. A room with nobody connected closes after 10 minutes, and no room lives longer than 3 hours.

## Logs and replays

- The engine keeps a **public log** of events (`match.publicLog`). Events never contain hidden dice values, so both players may see it. Each turn start is logged as `turnChanged` with the actions available.
- A **replay** (seed plus every accepted action) rebuilds the whole match, including all hidden dice and cards. That would be cheating if a player could read it during a match, so it is **off by default** (`new Match({ recordReplay: true })`) and never part of what a player receives. It is meant for servers, debugging and your own tools.
