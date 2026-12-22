import { CARD_DEFS, CATEGORIES } from '../engine/cards';
import { DIE_SIDES } from '../engine/config';
import type { Rng } from '../engine/rng';
import { blankPicks, suggestPicks } from '../engine/stacks';
import type { Action, Card, CardCategory, CardName, CardParams, MatchView, Picks, PlayerId } from '../engine/types';

/** A bot habit, not a rule: players may set any number of cards face down. */
const BOT_MAX_FACE_DOWN = 2;
const AVG = (DIE_SIDES + 1) / 2;
/** Guesses for Double Agent, weighted toward the categories that show up most. */
const CATEGORY_GUESSES: CardCategory[] = [
  'manipulation', 'manipulation', 'sabotage', 'sabotage', 'defense', 'prediction', 'tempo', 'highrisk',
];

/** How much the bot likes each card, roughly: it uses these to choose which stacks to take cards from. */
const LIKES: Record<CardName, number> = {
  'Loaded Dice': 3, Rethrow: 2, Swap: 2, 'Dice Shield': 1.6, Lockdown: 1.8, Redirect: 1.5, Nullify: 2.2,
  Read: 1, Peek: 1.6, 'Double Agent': 0.8, Fortune: 1.1, Curse: 1.8, Distortion: 1.3, Corruption: 1.4, Jam: 1.2,
  Overtime: 1.6, Stall: 1, 'All In': 1.2, 'Fate Swap': 1.8, Desperation: 1.3, Chaos: 1.2,
};

const indices = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

interface Option {
  card: Card;
  /** True when the card is already face down, so using it is a flip. */
  down: boolean;
}

export interface BotOptions {
  /** Chance (0 to 1) of setting a random card face down as a bluff when it has nothing better to do. */
  bluff?: number;
  /**
   * Keep count: choose stacks by what is left in them and name the category you most likely hold. Off, it takes a
   * random hand and guesses by habit.
   */
  counts?: boolean;
  /** Finer switches for measuring each part of counting by itself. `countPick` and `countGuess` default to `counts`. */
  countPick?: boolean;
  /**
   * Holding attacks back when a defense is likely to answer them. Off unless asked for: in simulation it lost more
   * often than it won, because a blocked attack costs the blocker a card as well.
   */
  countOdds?: boolean;
  countGuess?: boolean;
  /** For experiments: always take as many cards as allowed from this stack first. */
  favour?: CardCategory;
}

/**
 * A simple opponent. It only ever sees a MatchView, the same information a
 * human player gets, so it cannot cheat. It estimates both totals, fixes its
 * own dice when it is far from the target (Loaded Dice when it gets it close),
 * sets defenses, and mixes in some sabotage, predictions and random bluffs.
 * The engine's turn cap guarantees rounds end, so the bot needs no limit of its own.
 */
export class Bot {
  private allInRound = 0;
  private readonly bluff: number;
  private readonly countPick: boolean;
  private readonly countOdds: boolean;
  private readonly countGuess: boolean;
  private readonly favour: CardCategory | undefined;

  constructor(
    readonly player: PlayerId,
    private readonly rng: Rng,
    options: BotOptions = {},
  ) {
    this.bluff = options.bluff ?? 0.2;
    const counts = options.counts ?? true;
    this.countPick = options.countPick ?? counts;
    this.countOdds = options.countOdds ?? false;
    this.countGuess = options.countGuess ?? counts;
    this.favour = options.favour;
  }

  /** The action this bot wants to take right now, or null when it is not its move. */
  choose(v: MatchView): Action | null {
    if (v.phase === 'betweenRounds') return v.deal && !v.deal.chosen ? this.chooseHand(v) : null;
    if (v.phase === 'response') return v.respond ? this.answer(v) : null;
    if (v.phase !== 'playing' || v.active !== this.player) return null;
    return this.turn(v) ?? { type: 'pass', player: this.player };
  }

  /** How many cards to take from each stack. Counting, it goes for the stacks with the most it likes left in them. */
  private chooseHand(v: MatchView): Action {
    const deal = v.deal!;
    const act = (picks: Picks): Action => ({ type: 'chooseHand', player: this.player, picks });
    if (this.favour) {
      const first = blankPicks();
      first[this.favour] = Math.min(deal.limits[this.favour], deal.handSize);
      const rest = suggestPicks(
        v.stackSizes,
        Object.fromEntries(CATEGORIES.map((c) => [c, c === this.favour ? 0 : deal.limits[c]])) as Picks,
        deal.handSize - first[this.favour],
        this.rng,
      );
      return act(Object.fromEntries(CATEGORIES.map((c) => [c, first[c] + rest[c]])) as Picks);
    }
    if (!this.countPick) return act(suggestPicks(v.stackSizes, deal.limits, deal.handSize, this.rng));
    const worth = {} as Record<CardCategory, number>;
    for (const c of CATEGORIES) {
      const left = Object.entries(deal.stacks[c]) as Array<[CardName, number]>;
      const n = left.reduce((a, [, k]) => a + k, 0);
      worth[c] = n === 0 ? 0 : left.reduce((a, [name, k]) => a + LIKES[name] * k, 0) / n;
    }
    const picks = blankPicks();
    for (let i = 0; i < deal.handSize; i++) {
      let best: CardCategory | null = null;
      let bestScore = -1;
      for (const c of CATEGORIES) {
        if (picks[c] >= deal.limits[c]) continue;
        // Each further card from one stack is worth less, and a little chance keeps the bot from being predictable.
        const score = worth[c] * Math.pow(0.78, picks[c]) * (0.85 + 0.3 * this.rng.next());
        if (score > bestScore) {
          best = c;
          bestScore = score;
        }
      }
      if (best === null) break;
      picks[best] += 1;
    }
    return act(picks);
  }

  /**
   * How likely it is that one of your face-down cards answers an attack, from 0 to 1. Counting, it knows from the
   * shape of your hand how many defenses you still hold: none means nothing can stop an attack, and the more you hold
   * against the cards you have set face down, the likelier one answers.
   */
  private answerRisk(v: MatchView): number {
    if (!this.countOdds) return 0;
    const opp = v.opponent;
    const f = opp.faceDownCount;
    const d = opp.unplayed.defense;
    if (f === 0 || d === 0) return 0;
    const u = CATEGORIES.reduce((n, c) => n + opp.unplayed[c], 0);
    // The chance that none of the f cards set down is a defense, if they were picked at random from what is unplayed.
    let none = 1;
    for (let i = 0; i < f; i++) none *= Math.max(0, u - d - i) / Math.max(1, u - i);
    return Math.min(1, (1 - none) * 1.25);
  }

  /** The category your next revealed card is most likely to be, from the shape of your hand. */
  private guessCategory(v: MatchView): CardCategory {
    if (!this.countGuess) return this.rng.pick(CATEGORY_GUESSES);
    const held = CATEGORIES.filter((c) => v.opponent.unplayed[c] > 0);
    if (held.length === 0) return this.rng.pick(CATEGORY_GUESSES);
    const most = Math.max(...held.map((c) => v.opponent.unplayed[c]));
    return this.rng.pick(held.filter((c) => v.opponent.unplayed[c] === most));
  }

  private turn(v: MatchView): Action | null {
    const { me, opponent: opp } = v;
    const rng = this.rng;
    const chance = (p: number): boolean => rng.next() < p;
    // Attacks are the cards you can answer. When an answer is likely it leads with the cheap ones to draw the defense
    // out, and keeps the cards that matter until the defenses are spent (or the round is nearly over).
    const risk = this.answerRisk(v);
    const baiting = risk >= 0.5 && v.turnsTaken[this.player] < v.turnCap - 2;
    const cheap = (p: number): boolean => chance(baiting ? Math.min(1, p * 1.5) : p);
    const big = (p: number): boolean => chance(baiting ? p * 0.3 : p);

    // Unknown dice count as an average roll.
    const total = sum(me.dice.map((d) => d ?? AVG));
    const dist = Math.abs(total - v.target);
    const oppTotal = sum(opp.dice.map((d) => d ?? AVG));
    const oppDist = Math.abs(oppTotal - v.target);

    // Cards it can play now: its hand (not while jammed), plus any non-defense card it set face down earlier.
    const options: Option[] = [
      ...(me.jammed ? [] : me.hand).map((card) => ({ card, down: false })),
      ...me.faceDown
        .filter((f) => CARD_DEFS[f.card.name].category !== 'defense')
        .map((f) => ({ card: f.card, down: true })),
    ];
    const find = (name: CardName): Option | undefined => options.find((o) => o.card.name === name);
    const act = (o: Option, params: CardParams = {}): Action => ({
      type: o.down ? 'flip' : 'play',
      player: this.player,
      cardId: o.card.id,
      params,
    });

    const free = indices(me.dice.length).filter(
      (i) => me.dice[i] !== null && !me.lockedAll[i],
    );
    const hidden = indices(opp.dice.length).filter((i) => i !== opp.visibleDie);
    const hiddenOpen = hidden.filter((i) => !opp.lockedAll[i]);

    // 0. Overtime is free and adds an action, so use it when more cards are waiting.
    const overtime = find('Overtime');
    if (overtime && options.length >= 3 && chance(0.5)) return act(overtime);

    // 1. The free reroll costs no action: use it when it should help.
    if (me.canReroll && dist >= 3) {
      let best: { gain: number; die: number } | null = null;
      for (const i of free) {
        const gain = dist - Math.abs(total - (me.dice[i] as number) + AVG - v.target);
        if (gain >= 1.5 && (best === null || gain > best.gain)) best = { gain, die: i };
      }
      if (best) return { type: 'reroll', player: this.player, dice: [best.die] };
    }

    // 2. Far from the target: use the card that moves the total closest.
    if (dist >= 2) {
      const fixes: Array<{ gain: number; action: Action }> = [];
      const loaded = find('Loaded Dice');
      const rethrow = find('Rethrow');
      const swap = baiting && !chance(0.3) ? undefined : find('Swap');
      const seen = opp.dice[opp.visibleDie];
      for (const i of free) {
        const mine = me.dice[i] as number;
        if (loaded) {
          for (let value = 1; value <= DIE_SIDES; value++) {
            const gain = dist - Math.abs(total - mine + value - v.target);
            if (gain >= 2) fixes.push({ gain, action: act(loaded, { die: i, value }) });
          }
        }
        if (rethrow) {
          const gain = dist - Math.abs(total - mine + AVG - v.target);
          if (gain >= 1) fixes.push({ gain: gain - 0.5, action: act(rethrow, { die: i }) });
        }
        if (swap && seen !== null && !opp.lockedAll[opp.visibleDie]) {
          const gain = dist - Math.abs(total - mine + seen - v.target);
          if (gain >= 2) fixes.push({ gain, action: act(swap, { die: i, target: opp.visibleDie }) });
        }
      }
      fixes.sort((a, b) => b.gain - a.gain);
      if (fixes.length > 0) return fixes[0].action;
    }

    // 3. Set a defense face down.
    const defense = me.hand.find((c) => CARD_DEFS[c.name].category === 'defense');
    if (defense && !me.jammed && me.faceDown.length < BOT_MAX_FACE_DOWN && chance(0.75)) return this.setDown(defense, v);

    // 4. High-risk cards, only when the odds look right.
    const fateSwap = find('Fate Swap');
    if (fateSwap && dist - oppDist >= 3 && big(0.7)) return act(fateSwap);
    const allIn = find('All In');
    if (allIn && this.allInRound !== v.round && oppDist - dist >= 2 && big(0.8)) {
      this.allInRound = v.round;
      return act(allIn);
    }
    const desperation = find('Desperation');
    if (desperation && me.dice.length > 1 && dist >= 5 && chance(0.5)) return act(desperation);
    const chaos = find('Chaos');
    if (chaos && dist >= 3 && cheap(0.5)) return act(chaos);

    // 5. Predictions.
    const fortune = find('Fortune');
    if (fortune && chance(0.7)) return act(fortune, { call: oppTotal > v.target ? 'above' : 'below' });
    const peek = find('Peek');
    const unknown = hidden.filter((i) => opp.dice[i] === null);
    if (peek && unknown.length > 0 && chance(0.85)) return act(peek, { target: rng.pick(unknown) });
    const read = find('Read');
    if (read && hidden.length > 0 && cheap(0.8)) {
      // A die it already peeked at is a sure guess.
      const known = hidden.filter((i) => opp.dice[i] !== null);
      if (known.length > 0) return act(read, { target: known[0], guess: opp.dice[known[0]] as number });
      return act(read, { target: rng.pick(hidden), guess: rng.int(1, DIE_SIDES) });
    }
    const agent = find('Double Agent');
    if (agent && chance(0.8)) return act(agent, { category: this.guessCategory(v) });

    // 6. Sabotage, mostly when the opponent looks close to the target.
    if (oppDist <= 3) {
      const curse = find('Curse');
      if (curse && !opp.lockedAll[opp.visibleDie] && big(0.7)) return act(curse, { target: opp.visibleDie });
      const corruption = find('Corruption');
      if (corruption && cheap(0.7)) return act(corruption);
      const distortion = find('Distortion');
      if (distortion && hiddenOpen.length > 0 && big(0.6)) {
        return act(distortion, { target: rng.pick(hiddenOpen) });
      }
    }
    const jam = find('Jam');
    if (jam && cheap(0.4)) return act(jam);
    const stall = find('Stall');
    if (stall && v.actionsPerTurn >= 2 && cheap(0.4)) return act(stall);

    // 7. Sometimes set a random card face down as a bluff.
    if (!me.jammed && me.faceDown.length < BOT_MAX_FACE_DOWN && me.hand.length > 0 && chance(this.bluff)) {
      return this.setDown(rng.pick(me.hand), v);
    }

    return null;
  }

  private setDown(card: Card, v: MatchView): Action {
    const dice = v.me.dice.length;
    const linkedDie = CARD_DEFS[card.name].needsLink
      ? this.rng.next() < 0.6
        ? v.me.visibleDie
        : this.rng.int(0, dice - 1)
      : undefined;
    return { type: 'setFaceDown', player: this.player, cardId: card.id, linkedDie };
  }

  /**
   * Decide whether to flip a defense. Like a human, the bot only knows that an offensive card was
   * played: not which card, not which dice. It also sees the same options a human would.
   */
  private answer(v: MatchView): Action {
    const r = v.respond!;
    const hold = { type: 'respond' as const, player: this.player };
    const nullify = r.options.find((o) => o.name === 'Nullify');
    const onDie = r.options.filter((o) => o.name !== 'Nullify');

    if (nullify && this.rng.next() < 0.6) return { ...hold, use: nullify.cardId };

    if (onDie.length > 0 && this.rng.next() < 0.85) {
      const pick = this.rng.pick(onDie);
      if (pick.name !== 'Redirect') return { ...hold, use: pick.cardId };
      const spots = indices(v.me.dice.length).filter((i) => i !== pick.linkedDie);
      const open = spots.filter((i) => !v.me.lockedAll[i]);
      return { ...hold, use: pick.cardId, redirectTo: this.rng.pick(open.length > 0 ? open : spots) };
    }

    if (nullify && this.rng.next() < 0.3) return { ...hold, use: nullify.cardId };
    return hold;
  }
}
