import { CARD_DEFS } from '../engine/cards';
import { DIE_SIDES } from '../engine/config';
import type { Rng } from '../engine/rng';
import type { Action, Card, CardCategory, CardName, CardParams, FortuneCall, MatchView, PlayerId } from '../engine/types';

/** A bot habit, not a rule: players may set any number of cards face down. */
const BOT_MAX_FACE_DOWN = 2;
const AVG = (DIE_SIDES + 1) / 2;
/** Guesses for Double Agent, weighted toward the categories that show up most. */
const CATEGORY_GUESSES: CardCategory[] = [
  'manipulation', 'manipulation', 'sabotage', 'sabotage', 'defense', 'prediction', 'tempo', 'highrisk',
];

const indices = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const sum = (xs: number[]): number => xs.reduce((a, b) => a + b, 0);

interface Option {
  card: Card;
  /** True when the card is already face down, so using it is a flip. */
  down: boolean;
}

export interface BotOptions {
  /**
   * Chance (0 to 1), each time it acts, that it sets a card face down. It is the same whatever the bot holds, so the
   * other player cannot tell from a card going down that it was a defense.
   */
  setDown?: number;
  /** When it sets a card down and holds a defense, the chance (0 to 1) that the card is a defense. Below 0.6, so it is a poor guess for the other player. */
  defenseDown?: number;
  /** Chance (0 to 1) each turn that it works on getting its own total closer to the target at all. */
  aim?: number;
  /** How far from the target its total has to be before it spends a card to fix it. */
  fixAt?: number;
  /** The least a Loaded Dice or Swap has to improve its distance to be worth playing. Rethrow needs 1. */
  fixGain?: number;
  /** True: it takes the card that moves its total closest. False: any card that helps will do. */
  sharp?: boolean;
  /** Chance (0 to 1) each turn that it does something pointless (passes, or rerolls a die at random) instead of thinking. */
  slip?: number;
  /** It reads its own and the opponent's total up to this many pips wrong, so it sometimes fixes a total that was fine. */
  misread?: number;
  /** Scales how often it plays cards that are not fixes: sabotage, predictions and the risky ones. 1 is the normal rate. */
  cunning?: number;
  /** Chance (0 to 1) that a defense it sets down guards the die the opponent can see, the die attacks aim at most. Otherwise the die is any of its dice. */
  linkVisible?: number;
  /** Chance (0 to 1) that it answers an attack with a defense it holds, before anything else is considered. */
  defend?: number;
  /** True: it saves its defenses when its own total is far from the target (nothing there is worth protecting), and uses them when it is close. */
  guarded?: boolean;
}

/**
 * A simple opponent. It only ever sees a MatchView, the same information a
 * human player gets, so it cannot cheat. It estimates both totals, fixes its
 * own dice when it is far from the target (Loaded Dice when it gets it close),
 * sets cards face down without letting on which ones are defenses, and mixes in some sabotage and predictions.
 * The engine's turn cap guarantees rounds end, so the bot needs no limit of its own.
 */
export class Bot {
  private allInRound = 0;
  private readonly style: Required<BotOptions>;

  constructor(
    readonly player: PlayerId,
    private readonly rng: Rng,
    options: BotOptions = {},
  ) {
    this.style = {
      setDown: 0.22,
      defenseDown: 0.4,
      aim: 1,
      fixAt: 2,
      fixGain: 2,
      sharp: true,
      slip: 0,
      misread: 0,
      cunning: 1,
      linkVisible: 0.6,
      defend: 1,
      guarded: false,
      ...options,
    };
  }

  /** The action this bot wants to take right now, or null when it is not its move. */
  choose(v: MatchView): Action | null {
    if (v.phase === 'response') return v.respond ? this.answer(v) : null;
    if (v.phase !== 'playing' || v.active !== this.player) return null;
    return this.turn(v) ?? { type: 'pass', player: this.player };
  }

  private turn(v: MatchView): Action | null {
    const { me, opponent: opp } = v;
    const rng = this.rng;
    const st = this.style;
    const chance = (p: number): boolean => rng.next() < p;
    /** A chance for the cards that are not fixes, scaled by how cunning this bot is. */
    const bold = (p: number): boolean => chance(Math.min(1, p * st.cunning));
    const misread = (): number => (st.misread > 0 ? rng.int(-st.misread, st.misread) : 0);

    // Unknown dice count as an average roll. A bot that misreads gets the totals a little wrong.
    const total = sum(me.dice.map((d) => d ?? AVG)) + misread();
    const dist = Math.abs(total - v.target);
    const oppTotal = sum(opp.dice.map((d) => d ?? AVG)) + misread();
    const oppDist = Math.abs(oppTotal - v.target);

    // Cards it can play now: its hand (not while jammed), plus any card it set face down earlier that can still be played.
    // Defenses wait for an attack, and a Fortune takes effect by itself when the round is scored.
    const options: Option[] = [
      ...(me.jammed ? [] : me.hand).map((card) => ({ card, down: false })),
      ...me.faceDown
        .filter((f) => CARD_DEFS[f.card.name].category !== 'defense' && f.call === null)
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

    // A slip: it does something pointless instead of thinking.
    if (st.slip > 0 && chance(st.slip)) {
      const rethrow = find('Rethrow');
      const loaded = find('Loaded Dice');
      if (free.length > 0 && rethrow && chance(0.5)) return act(rethrow, { die: rng.pick(free) });
      if (free.length > 0 && loaded && chance(0.5)) return act(loaded, { die: rng.pick(free), value: rng.int(1, DIE_SIDES) });
      return { type: 'pass', player: this.player };
    }
    const aims = st.aim >= 1 || chance(st.aim);

    // 0. Overtime is free and adds an action, so use it when more cards are waiting.
    const overtime = find('Overtime');
    if (overtime && options.length >= 3 && bold(0.5)) return act(overtime);

    // 1. The free reroll costs no action: use it when it should help.
    if (aims && me.canReroll && dist >= 3) {
      let best: { gain: number; die: number } | null = null;
      for (const i of free) {
        const gain = dist - Math.abs(total - (me.dice[i] as number) + AVG - v.target);
        if (gain >= 1.5 && (best === null || gain > best.gain)) best = { gain, die: i };
      }
      if (best) return { type: 'reroll', player: this.player, dice: [best.die] };
    }

    // 2. Far from the target: use the card that moves the total closest.
    if (aims && dist >= st.fixAt) {
      const fixes: Array<{ gain: number; action: Action }> = [];
      const loaded = find('Loaded Dice');
      const rethrow = find('Rethrow');
      const swap = find('Swap');
      const seen = opp.dice[opp.visibleDie];
      for (const i of free) {
        const mine = me.dice[i] as number;
        if (loaded) {
          for (let value = 1; value <= DIE_SIDES; value++) {
            const gain = dist - Math.abs(total - mine + value - v.target);
            if (gain >= st.fixGain) fixes.push({ gain, action: act(loaded, { die: i, value }) });
          }
        }
        if (rethrow) {
          const gain = dist - Math.abs(total - mine + AVG - v.target);
          if (gain >= 1) fixes.push({ gain: gain - 0.5, action: act(rethrow, { die: i }) });
        }
        if (swap && seen !== null && !opp.lockedAll[opp.visibleDie]) {
          const gain = dist - Math.abs(total - mine + seen - v.target);
          if (gain >= st.fixGain) fixes.push({ gain, action: act(swap, { die: i, target: opp.visibleDie }) });
        }
      }
      fixes.sort((a, b) => b.gain - a.gain);
      if (fixes.length > 0) return st.sharp ? fixes[0].action : rng.pick(fixes).action;
    }

    // 3. Sometimes set a card face down. Whether it does never depends on what it is holding, and a defense is only about
    //    as likely to be the card as any other, so a card going down tells the other player nothing about what it is.
    if (!me.jammed && me.faceDown.length < BOT_MAX_FACE_DOWN && me.hand.length > 0 && chance(st.setDown)) {
      const card = this.cardToSetDown(me.hand, st.defenseDown);
      return this.setDown(card, v, this.fortuneCall(oppTotal, v.target));
    }

    // 4. High-risk cards, only when the odds look right.
    const fateSwap = find('Fate Swap');
    if (fateSwap && dist - oppDist >= 3 && bold(0.7)) return act(fateSwap);
    const allIn = find('All In');
    if (allIn && this.allInRound !== v.round && oppDist - dist >= 2 && bold(0.8)) {
      this.allInRound = v.round;
      return act(allIn);
    }
    const desperation = find('Desperation');
    if (desperation && me.dice.length > 1 && dist >= 5 && bold(0.5)) return act(desperation);
    const chaos = find('Chaos');
    if (chaos && dist >= 3 && bold(0.5)) return act(chaos);

    // 5. Predictions.
    const fortune = find('Fortune');
    if (fortune && bold(0.7)) return act(fortune, { call: this.fortuneCall(oppTotal, v.target) });
    const peek = find('Peek');
    const unknown = hidden.filter((i) => opp.dice[i] === null);
    if (peek && unknown.length > 0 && bold(0.85)) return act(peek, { target: rng.pick(unknown) });
    const read = find('Read');
    if (read && hidden.length > 0 && bold(0.8)) {
      // A die it already peeked at is a sure guess.
      const known = hidden.filter((i) => opp.dice[i] !== null);
      if (known.length > 0) return act(read, { target: known[0], guess: opp.dice[known[0]] as number });
      return act(read, { target: rng.pick(hidden), guess: rng.int(1, DIE_SIDES) });
    }
    const agent = find('Double Agent');
    if (agent && bold(0.8)) return act(agent, { category: rng.pick(CATEGORY_GUESSES) });

    // 6. Sabotage, mostly when the opponent looks close to the target.
    if (oppDist <= 3) {
      const curse = find('Curse');
      if (curse && !opp.lockedAll[opp.visibleDie] && bold(0.7)) return act(curse, { target: opp.visibleDie });
      const corruption = find('Corruption');
      if (corruption && bold(0.7)) return act(corruption);
      const distortion = find('Distortion');
      if (distortion && hiddenOpen.length > 0 && bold(0.6)) {
        return act(distortion, { target: rng.pick(hiddenOpen) });
      }
    }
    const jam = find('Jam');
    if (jam && bold(0.4)) return act(jam);
    const stall = find('Stall');
    if (stall && v.actionsPerTurn >= 2 && bold(0.4)) return act(stall);

    return null;
  }

  /** A defense a bit less than half the time when it holds one, and any other card otherwise, so a set-down card is a defense no more often than not. */
  private cardToSetDown(hand: Card[], defenseShare: number): Card {
    const defenses = hand.filter((c) => CARD_DEFS[c.name].category === 'defense');
    const others = hand.filter((c) => CARD_DEFS[c.name].category !== 'defense');
    if (defenses.length > 0 && (others.length === 0 || this.rng.next() < defenseShare)) return this.rng.pick(defenses);
    return this.rng.pick(others);
  }

  /** Above or below the target by its estimate of the opponent's total, or exactly on it when the estimate says so. */
  private fortuneCall(estimate: number, target: number): FortuneCall {
    if (Math.abs(estimate - target) <= 0.5 && this.rng.next() < 0.6) return 'exact';
    return estimate > target ? 'above' : 'below';
  }

  private setDown(card: Card, v: MatchView, call: FortuneCall = 'below'): Action {
    const dice = v.me.dice.length;
    const linkedDie = CARD_DEFS[card.name].needsLink
      ? this.rng.next() < this.style.linkVisible
        ? v.me.visibleDie
        : this.rng.int(0, dice - 1)
      : undefined;
    return { type: 'setFaceDown', player: this.player, cardId: card.id, linkedDie, ...(card.name === 'Fortune' ? { call } : {}) };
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

    if (this.style.defend < 1 && this.rng.next() >= this.style.defend) return hold;
    if (this.style.guarded) {
      // With its total far from the target there is little to protect, so the defense is kept for later.
      const own = sum(v.me.dice.map((d) => d ?? AVG));
      if (Math.abs(own - v.target) >= 5 && this.rng.next() < 0.6) return hold;
    }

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
