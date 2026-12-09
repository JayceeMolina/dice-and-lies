import { CARD_DEFS } from '../engine/cards';
import { DIE_SIDES, MAX_FACE_DOWN } from '../engine/config';
import type { Rng } from '../engine/rng';
import type { Action, Card, CardCategory, CardName, CardParams, MatchView, PlayerId } from '../engine/types';

const AVG = (DIE_SIDES + 1) / 2;
/** After this many turns in one round the bot just passes, so rounds always end. */
const MAX_TURNS_PER_ROUND = 6;
/** Guesses for Double Agent, weighted toward the categories that show up most. */
const CATEGORY_GUESSES: CardCategory[] = [
  'manipulation', 'manipulation', 'sabotage', 'sabotage', 'defense', 'prediction', 'highrisk',
];

const indices = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

interface Option {
  card: Card;
  /** True when the card is already face down, so using it is a flip. */
  down: boolean;
}

/**
 * A simple opponent. It only ever sees a MatchView, the same information a
 * human player gets, so it cannot cheat. It estimates both totals, fixes its
 * own dice when it is far from the target, sets defenses, and mixes in some
 * sabotage, predictions and bluffs.
 */
export class Bot {
  private round = 0;
  private turns = 0;
  private allInRound = 0;

  constructor(
    readonly player: PlayerId,
    private readonly rng: Rng,
  ) {}

  /** The action this bot wants to take right now, or null when it is not its move. */
  choose(v: MatchView): Action | null {
    if (v.phase === 'response') return v.respond ? this.answer(v) : null;
    if (v.phase !== 'playing' || v.active !== this.player) return null;

    if (v.round !== this.round) {
      this.round = v.round;
      this.turns = 0;
    }
    this.turns += 1;
    const pass: Action = { type: 'pass', player: this.player };
    if (this.turns > MAX_TURNS_PER_ROUND) return pass;
    return this.turn(v) ?? pass;
  }

  private turn(v: MatchView): Action | null {
    const { me, opponent: opp } = v;
    const rng = this.rng;
    const chance = (p: number): boolean => rng.next() < p;

    // Unknown dice count as an average roll.
    const total = sum(me.dice.map((d) => d ?? AVG));
    const dist = Math.abs(total - v.target);
    const oppTotal = sum(opp.dice.map((d) => d ?? AVG));
    const oppDist = Math.abs(oppTotal - v.target);

    const options: Option[] = [
      ...me.hand.map((card) => ({ card, down: false })),
      ...me.faceDown
        .filter((f) => CARD_DEFS[f.card.name].category !== 'defense')
        .map((f) => ({ card: f.card, down: true })),
    ];
    const find = (name: CardName): Option | undefined => options.find((o) => o.card.name === name);
    const act = (o: Option, params: CardParams = {}): Action =>
      o.down
        ? { type: 'flip', player: this.player, cardId: o.card.id, params }
        : { type: 'play', player: this.player, cardId: o.card.id, params };

    const free = indices(me.dice.length).filter(
      (i) => me.dice[i] !== null && !me.lockedAll[i] && !me.lockedOwner[i],
    );
    const hidden = indices(opp.dice.length).filter((i) => i !== opp.visibleDie);
    const hiddenOpen = hidden.filter((i) => !opp.lockedAll[i]);

    // 1. Far from the target: use the card that moves the total closest.
    if (!me.jammed && dist >= 2) {
      const fixes: Array<{ gain: number; action: Action }> = [];
      const loaded = find('Loaded Dice');
      const rewind = find('Rewind');
      const swap = find('Swap');
      const seen = opp.dice[opp.visibleDie];
      for (const i of free) {
        const mine = me.dice[i] as number;
        if (loaded) {
          for (let value = 1; value <= DIE_SIDES; value++) {
            const gain = dist - Math.abs(total - mine + value - v.target);
            if (gain >= 2) fixes.push({ gain, action: act(loaded, { die: i, value }) });
          }
        }
        if (rewind) {
          const gain = dist - Math.abs(total - mine + AVG - v.target);
          if (gain >= 1) fixes.push({ gain: gain - 0.5, action: act(rewind, { die: i }) });
        }
        if (swap && seen !== null && !opp.lockedAll[opp.visibleDie]) {
          const gain = dist - Math.abs(total - mine + seen - v.target);
          if (gain >= 2) fixes.push({ gain, action: act(swap, { die: i, target: opp.visibleDie }) });
        }
      }
      fixes.sort((a, b) => b.gain - a.gain);
      if (fixes.length > 0) return fixes[0].action;
    }

    // 2. Set a defense face down.
    const defense = me.hand.find((c) => CARD_DEFS[c.name].category === 'defense');
    if (defense && me.faceDown.length < MAX_FACE_DOWN && chance(0.75)) return this.setDown(defense, v);

    // 3. High-risk cards, only when the odds look right.
    const fateSwap = find('Fate Swap');
    if (fateSwap && dist - oppDist >= 3 && chance(0.7)) return act(fateSwap);
    const allIn = find('All In');
    if (allIn && this.allInRound !== v.round && oppDist - dist >= 2 && chance(0.8)) {
      this.allInRound = v.round;
      return act(allIn);
    }
    const desperation = find('Desperation');
    if (desperation && me.dice.length > 1 && dist >= 5 && chance(0.5)) return act(desperation);
    const chaos = find('Chaos');
    if (chaos && dist >= 3 && chance(0.5)) return act(chaos);

    // 4. Predictions.
    const fortune = find('Fortune');
    if (fortune && chance(0.7)) return act(fortune, { call: oppTotal > v.target ? 'above' : 'below' });
    const read = find('Read');
    if (read && hidden.length > 0 && chance(0.8)) {
      return act(read, { target: rng.pick(hidden), guess: rng.int(1, DIE_SIDES) });
    }
    const agent = find('Double Agent');
    if (agent && chance(0.8)) return act(agent, { category: rng.pick(CATEGORY_GUESSES) });

    // 5. Sabotage, mostly when the opponent looks close to the target.
    if (oppDist <= 3) {
      const curse = find('Curse');
      if (curse && !opp.lockedAll[opp.visibleDie] && chance(0.7)) return act(curse, { target: opp.visibleDie });
      const corruption = find('Corruption');
      if (corruption && chance(0.7)) return act(corruption);
      const distortion = find('Distortion');
      if (distortion && hiddenOpen.length > 0 && chance(0.6)) {
        return act(distortion, { target: rng.pick(hiddenOpen) });
      }
    }
    const jam = find('Jam');
    if (jam && chance(0.4)) return act(jam);

    // 6. Sometimes set a random card face down as a bluff.
    if (me.faceDown.length < MAX_FACE_DOWN && me.hand.length > 0 && chance(0.2)) {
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

  /** Decide whether to flip a defense against the attack. */
  private answer(v: MatchView): Action {
    const r = v.respond!;
    const hold = { type: 'respond' as const, player: this.player };
    const counter = r.options.find((o) => o.name === 'Counterspell');
    const onDie = r.options.filter((o) => o.name !== 'Counterspell');
    const heavy = r.attackingCard.name === 'All In' || r.attackingCard.name === 'Fate Swap';

    if (counter && (heavy || this.rng.next() < 0.5)) return { ...hold, use: counter.cardId };

    if (onDie.length > 0 && this.rng.next() < 0.85) {
      const pick = this.rng.pick(onDie);
      if (pick.name !== 'Redirect') return { ...hold, use: pick.cardId };
      const aimed = new Set(r.targets.filter((t) => t.player === this.player).map((t) => t.die));
      const spots = indices(v.me.dice.length).filter((i) => i !== pick.linkedDie);
      const calm = spots.filter((i) => !aimed.has(i) && !v.me.lockedAll[i]);
      return { ...hold, use: pick.cardId, redirectTo: this.rng.pick(calm.length > 0 ? calm : spots) };
    }

    if (counter && this.rng.next() < 0.3) return { ...hold, use: counter.cardId };
    return hold;
  }
}
