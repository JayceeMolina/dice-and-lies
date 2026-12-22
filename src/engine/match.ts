import { CARD_DEFS, CATEGORIES } from './cards';
import { DIE_SIDES, lossesToChance, roundConfig } from './config';
import { Rng } from './rng';
import {
  blankPicks,
  bump,
  checkPicks,
  newStacks,
  pickLimits,
  refillIfLow,
  remainingInStacks,
  shapeOf,
  shuffle,
  suggestPicks,
  type Tally,
} from './stacks';
import type {
  Action,
  Card,
  CardCategory,
  CardCount,
  CardParams,
  DealState,
  DealView,
  DieRef,
  GameEvent,
  MatchState,
  MatchView,
  PlayerId,
  PlayerState,
  Picks,
  Plan,
  Replay,
  ResolvedCard,
  Result,
  RoundResult,
} from './types';

const other = (p: PlayerId): PlayerId => (p === 0 ? 1 : 0);
const fail = (error: string): Result => ({ ok: false, error });
const emptyPlan = (): Plan => ({ rerolls: [], sets: [], swap: null });

function blankPlayer(): PlayerState {
  return {
    dice: [],
    visibleDie: 0,
    hand: [],
    faceDown: [],
    losses: 0,
    lockedAll: [],
    lockedByDesperation: [],
    desperate: false,
    blind: [],
    exposed: [],
    readBonus: 0,
    fortunes: [],
    jammed: false,
    stalled: false,
    rerolled: false,
    comeback: false,
  };
}

type Built = { ok: true; resolved: ResolvedCard } | { ok: false; error: string };

export interface MatchOptions {
  seed?: number;
  /**
   * Keep seed + accepted actions so the match can be replayed with `exportReplay()`.
   * Off by default. A replay reveals every hidden die and card, so it must stay on the server
   * (or in your own debug tools) and never be shown to a player during a match.
   */
  recordReplay?: boolean;
  /**
   * Where randomness comes from. Online servers pass a `SecureRng`. A match with a custom generator
   * cannot be replayed from its seed.
   */
  rng?: Rng;
  /**
   * Players choose how many cards to take from each stack before every round (the real game). Off by default: the
   * match then deals each player a random hand by itself, and `nextRound` starts the next round.
   */
  chooseHands?: boolean;
}

const JAMMED = 'You are jammed: you cannot play or set down cards this turn. Cards already face down still work.';

export class Match {
  readonly state: MatchState;
  /**
   * Every event so far, in order. Events never contain hidden dice values, so this is the
   * "public turn log": safe to show both players, and enough to animate a table.
   */
  readonly publicLog: GameEvent[] = [];
  private rng: Rng;
  private readonly chooseHands: boolean;
  /**
   * Randomness for suggested hands only. It is separate so that asking for a suggestion never changes the dice or the
   * shuffles, and a replay (which holds the hands that were actually chosen) comes out the same.
   */
  private readonly aux: Rng;
  private readonly seed: number;
  private readonly replay: Action[] | null;

  constructor(opts: MatchOptions = {}) {
    this.seed = opts.seed ?? Date.now();
    this.rng = opts.rng ?? new Rng(this.seed);
    this.replay = opts.recordReplay ? [] : null;
    this.chooseHands = opts.chooseHands ?? false;
    this.aux = opts.rng ?? new Rng(this.seed ^ 0x5bd1e995);
    this.state = {
      round: 0,
      phase: 'playing',
      target: 0,
      firstPlayer: 0,
      active: 0,
      actionsLeft: 0,
      actionsUsed: 0,
      turnsTaken: [0, 0],
      passes: 0,
      players: [blankPlayer(), blankPlayer()],
      allIn: false,
      fateSwaps: 0,
      predictions: [],
      pending: null,
      lastResult: null,
      roulette: null,
      winner: null,
      nextCardId: 1,
      stacks: newStacks(this.rng),
      burned: [],
      table: [],
      deal: null,
    };
    if (this.chooseHands) this.enterBetween(this.publicLog);
    else this.startRoundWithRandomHands(this.publicLog);
  }

  // ---------------------------------------------------------------- dispatch

  dispatch(action: Action): Result {
    const result = this.apply(action);
    if (result.ok) {
      this.publicLog.push(...result.events);
      this.replay?.push(structuredClone(action));
    }
    return result;
  }

  /** Seed and accepted actions. Server-side only: it reveals all hidden information. */
  exportReplay(): Replay {
    if (!this.replay) throw new Error('Replay recording is off. Create the Match with { recordReplay: true }.');
    return { seed: this.seed, chooseHands: this.chooseHands, actions: structuredClone(this.replay) };
  }

  private apply(action: Action): Result {
    const s = this.state;
    if (s.phase === 'matchOver') return fail('The match is over.');

    switch (action.type) {
      case 'play':
      case 'flip':
      case 'setFaceDown':
      case 'reroll':
      case 'pass': {
        if (s.phase !== 'playing') return fail('You cannot take a turn action right now.');
        if (action.player !== s.active) return fail('It is not your turn.');
        if (action.type === 'play') return this.doPlay(action.player, action.cardId, action.params ?? {});
        if (action.type === 'flip') return this.doFlip(action.player, action.cardId, action.params ?? {});
        if (action.type === 'setFaceDown') return this.doSetFaceDown(action.player, action.cardId, action.linkedDie);
        if (action.type === 'reroll') return this.doReroll(action.player, action.dice);
        return this.doPass(action.player);
      }
      case 'respond': {
        if (s.phase !== 'response' || !s.pending) return fail('Nothing to respond to.');
        if (action.player !== other(s.pending.resolved.actor)) return fail('You are not the defender.');
        return this.doRespond(action.use, action.redirectTo, false);
      }
      case 'timeout':
        return this.doTimeout();
      case 'spinRoulette': {
        if (s.phase !== 'roulette' || !s.roulette) return fail('There is no roulette to spin.');
        return this.doSpin();
      }
      case 'chooseHand':
        return this.doChooseHand(action.player, action.picks);
      case 'nextRound': {
        if (s.phase !== 'betweenRounds') return fail('The round is not over yet.');
        if (this.chooseHands) return fail('Choose your hand to start the next round.');
        const events: GameEvent[] = [];
        this.startRoundWithRandomHands(events);
        return { ok: true, events };
      }
    }
  }

  // ------------------------------------------------------------------- round

  /**
   * Low stacks are shuffled together with their discards, and the number of cards each player will be dealt is worked
   * out (the loser of the last round gets one more).
   */
  private prepareDeal(events: GameEvent[]): DealState {
    const s = this.state;
    const reshuffled: CardCategory[] = [];
    for (const c of CATEGORIES) {
      if (refillIfLow(s.stacks[c], this.rng)) {
        reshuffled.push(c);
        events.push({ type: 'stackReshuffled', category: c });
      }
    }
    const size = roundConfig(s.round + 1).cards;
    return {
      picks: [null, null],
      handSizes: [size + (s.players[0].comeback ? 1 : 0), size + (s.players[1].comeback ? 1 : 0)],
      reshuffled,
    };
  }

  /** Between rounds. When players choose their hands the match waits here for both of them. */
  private enterBetween(events: GameEvent[]): void {
    const s = this.state;
    s.phase = 'betweenRounds';
    s.deal = this.chooseHands ? this.prepareDeal(events) : null;
  }

  /** Deals each player a fair random hand and starts the round. This is how a match runs when nobody chooses. */
  private startRoundWithRandomHands(events: GameEvent[]): void {
    const deal = this.prepareDeal(events);
    const sizes = this.stackSizes();
    const picks: [Picks, Picks] = [
      suggestPicks(sizes, pickLimits(sizes, deal.handSizes[0]), deal.handSizes[0], this.rng),
      suggestPicks(sizes, pickLimits(sizes, deal.handSizes[1]), deal.handSizes[1], this.rng),
    ];
    this.startRound(events, picks);
  }

  private stackSizes(): Record<CardCategory, number> {
    const sizes = {} as Record<CardCategory, number>;
    for (const c of CATEGORIES) sizes[c] = this.state.stacks[c].cards.length;
    return sizes;
  }

  /** A fair random hand for a player who has not chosen (used when their time runs out). Null when there is nothing to choose. */
  suggestHand(player: PlayerId): Picks | null {
    const deal = this.state.deal;
    if (!deal || this.state.phase !== 'betweenRounds') return null;
    const sizes = this.stackSizes();
    return suggestPicks(sizes, pickLimits(sizes, deal.handSizes[player]), deal.handSizes[player], this.aux);
  }

  private doChooseHand(player: PlayerId, picks: Picks): Result {
    const s = this.state;
    const deal = s.deal;
    if (s.phase !== 'betweenRounds' || !deal) return fail('You cannot choose a hand right now.');
    if (deal.picks[player]) return fail('You have already chosen your hand.');
    const sizes = this.stackSizes();
    const bad = checkPicks(picks, pickLimits(sizes, deal.handSizes[player]), deal.handSizes[player]);
    if (bad) return fail(bad);
    const clean = blankPicks();
    for (const c of CATEGORIES) clean[c] = picks[c];
    deal.picks[player] = clean;
    const events: GameEvent[] = [];
    if (deal.picks[0] && deal.picks[1]) {
      s.deal = null;
      this.startRound(events, [deal.picks[0], deal.picks[1]]);
    }
    return { ok: true, events };
  }

  private startRound(events: GameEvent[], picks: [Picks, Picks]): void {
    const s = this.state;
    s.round += 1;
    const cfg = roundConfig(s.round);

    s.target = this.rng.int(cfg.targetMin, cfg.targetMax);
    s.firstPlayer = s.round === 1 ? (this.rng.int(0, 1) as PlayerId) : other(s.firstPlayer);
    s.passes = 0;
    s.turnsTaken = [0, 0];
    s.allIn = false;
    s.fateSwaps = 0;
    s.predictions = [];
    s.pending = null;
    s.roulette = null;
    s.lastResult = null;
    s.table = [];
    s.phase = 'playing';

    for (const p of [0, 1] as PlayerId[]) {
      const pl = s.players[p];
      pl.dice = Array.from({ length: cfg.dice }, () => this.rng.int(1, DIE_SIDES));
      pl.visibleDie = this.rng.int(0, cfg.dice - 1);
      pl.hand = [];
      pl.faceDown = [];
      pl.lockedAll = Array(cfg.dice).fill(false);
      pl.lockedByDesperation = Array(cfg.dice).fill(false);
      pl.desperate = false;
      pl.blind = Array(cfg.dice).fill(false);
      pl.exposed = Array(cfg.dice).fill(false);
      pl.readBonus = 0;
      pl.fortunes = [];
      pl.jammed = false;
      pl.stalled = false;
      pl.rerolled = false;
      // Comeback: last round's loser took one extra card (already counted in the hand size).
      pl.comeback = false;
      for (const c of CATEGORIES) {
        for (let i = 0; i < picks[p][c]; i++) this.dealFrom(p, c);
      }
    }

    events.push({ type: 'roundStarted', round: s.round, target: s.target, first: s.firstPlayer });
    events.push({ type: 'handsDealt', shapes: [{ ...picks[0] }, { ...picks[1] }] });
    this.beginTurn(s.firstPlayer, events);
  }

  /** Moves the top card of a stack into a player's hand. Returns false when the stack has nothing to give. */
  private dealFrom(player: PlayerId, category: CardCategory, events?: GameEvent[]): boolean {
    const stack = this.state.stacks[category];
    if (stack.cards.length === 0 && stack.discard.length > 0) {
      stack.cards = shuffle([...stack.discard], this.rng);
      stack.discard = [];
      events?.push({ type: 'stackReshuffled', category });
    }
    const name = stack.cards.pop();
    if (name === undefined) return false;
    this.state.players[player].hand.push({ id: this.state.nextCardId++, name });
    return true;
  }

  /** The round is over: every card goes to the public discard, except vanishing cards that were played. */
  private sweepCards(): void {
    const s = this.state;
    const put = (card: Card, played: boolean) => {
      const def = CARD_DEFS[card.name];
      if (played && def.vanishes) s.burned.push(card.name);
      else s.stacks[def.category].discard.push(card.name);
    };
    if (s.pending) s.table.push(s.pending.resolved.card);
    for (const pl of s.players) {
      for (const c of pl.hand) put(c, false);
      for (const f of pl.faceDown) put(f.card, false);
      pl.hand = [];
      pl.faceDown = [];
    }
    for (const c of s.table) put(c, true);
    s.table = [];
  }

  private beginTurn(player: PlayerId, events: GameEvent[]): void {
    const s = this.state;
    const pl = s.players[player];
    let actions = roundConfig(s.round).actions;
    if (pl.stalled) {
      actions = Math.max(1, actions - 1);
      pl.stalled = false;
    }
    s.active = player;
    s.actionsLeft = actions;
    s.actionsUsed = 0;
    s.phase = 'playing';
    events.push({ type: 'turnChanged', player, actionsLeft: actions });
  }

  /** Finish the actor's turn. Ends the round after two real passes or when both players hit the turn cap. */
  private endTurn(actor: PlayerId, events: GameEvent[]): void {
    const s = this.state;
    s.players[actor].jammed = false;
    s.turnsTaken[actor] += 1;
    s.phase = 'playing';
    const cap = roundConfig(s.round).turnCap;
    const capped = s.turnsTaken[0] >= cap && s.turnsTaken[1] >= cap;
    if (s.passes >= 2 || capped) {
      if (capped && s.passes < 2) events.push({ type: 'turnCapReached' });
      this.endRound(events);
      return;
    }
    this.beginTurn(other(actor), events);
  }

  private spendAction(): void {
    const s = this.state;
    s.actionsLeft -= 1;
    s.actionsUsed += 1;
    s.passes = 0;
  }

  /** After a card finishes resolving: keep going if actions remain, otherwise the turn ends. */
  private finishAction(actor: PlayerId, events: GameEvent[], passTurn = false): void {
    if (passTurn || this.state.actionsLeft <= 0) this.endTurn(actor, events);
    else this.state.phase = 'playing';
  }

  // ----------------------------------------------------------------- actions

  private doPass(player: PlayerId): Result {
    const s = this.state;
    const events: GameEvent[] = [{ type: 'passed', player }];
    // A pass only counts toward ending the round if you spent no action this turn.
    if (s.actionsUsed === 0) s.passes += 1;
    this.endTurn(player, events);
    return { ok: true, events };
  }

  private doTimeout(): Result {
    const s = this.state;
    if (s.phase === 'playing') return this.doPass(s.active);
    if (s.phase === 'response' && s.pending) return this.doRespond(undefined, undefined, true);
    return fail('Nothing to time out.');
  }

  private doReroll(player: PlayerId, dice: number[]): Result {
    const s = this.state;
    const me = s.players[player];
    if (me.rerolled) return fail('You already used your free reroll this round.');
    if (!Array.isArray(dice) || dice.length === 0) return fail('Choose at least one die to reroll.');
    if (new Set(dice).size !== dice.length) return fail('Choose each die only once.');
    for (const d of dice) {
      if (!Number.isInteger(d) || d < 0 || d >= me.dice.length) return fail('That die does not exist.');
      if (me.lockedAll[d]) return fail('That die is locked.');
    }

    me.rerolled = true;
    for (const d of dice) me.dice[d] = this.rng.int(1, DIE_SIDES);

    // Rerolling hidden dice leaves no trace. Rerolling the die your opponent can see is public.
    const events: GameEvent[] = [];
    if (dice.includes(me.visibleDie)) {
      s.passes = 0;
      events.push({ type: 'diceChanged', refs: [{ player, die: me.visibleDie }] });
      events.push({ type: 'visibleRerolled', player });
    }
    return { ok: true, events };
  }

  private doSetFaceDown(player: PlayerId, cardId: number, linkedDie?: number): Result {
    if (this.state.players[player].jammed) return fail(JAMMED);
    const me = this.state.players[player];
    const idx = me.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return fail('That card is not in your hand.');

    const card = me.hand[idx];
    let link: number | null = null;
    if (CARD_DEFS[card.name].needsLink) {
      if (linkedDie === undefined || !Number.isInteger(linkedDie) || linkedDie < 0 || linkedDie >= me.dice.length) {
        return fail('Choose one of your dice to link this card to.');
      }
      link = linkedDie;
    }

    me.hand.splice(idx, 1);
    me.faceDown.push({ card, linkedDie: link });
    const events: GameEvent[] = [{ type: 'cardSetFaceDown', player }];
    this.spendAction();
    this.finishAction(player, events);
    return { ok: true, events };
  }

  private doPlay(player: PlayerId, cardId: number, params: CardParams): Result {
    const me = this.state.players[player];
    const idx = me.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return fail('That card is not in your hand.');
    const card = me.hand[idx];
    if (CARD_DEFS[card.name].category === 'defense') return fail('Defense cards must be set face down first.');

    if (me.jammed) return fail(JAMMED);
    const built = this.build(player, card, params);
    if (!built.ok) return fail(built.error);
    me.hand.splice(idx, 1);
    return this.commit(built.resolved);
  }

  /**
   * The card is committed: it costs an action and is revealed. If it is an offensive card and the
   * opponent has any face-down card, play pauses for them, even when none of their cards can
   * answer, so the pause itself tells the attacker nothing. Other cards resolve at once and
   * give the opponent nothing to react to.
   */
  private doFlip(player: PlayerId, cardId: number, params: CardParams): Result {
    const me = this.state.players[player];
    const idx = me.faceDown.findIndex((f) => f.card.id === cardId);
    if (idx < 0) return fail('That card is not face down.');
    const card = me.faceDown[idx].card;
    if (CARD_DEFS[card.name].category === 'defense') {
      return fail('A defense can only be flipped to answer an offensive card.');
    }

    const built = this.build(player, card, params);
    if (!built.ok) return fail(built.error);
    me.faceDown.splice(idx, 1);
    return this.commit(built.resolved);
  }

  private commit(resolved: ResolvedCard): Result {
    const s = this.state;
    const { actor, card } = resolved;
    const events: GameEvent[] = [{ type: 'cardPlayed', player: actor, card }];
    this.spendAction();
    this.onReveal(actor, card, events);

    if (CARD_DEFS[card.name].offensive && s.players[other(actor)].faceDown.length > 0) {
      s.pending = { resolved, options: this.applicableDefenses(resolved) };
      s.phase = 'response';
      events.push({ type: 'responseRequired', defender: other(actor) });
      return { ok: true, events };
    }

    this.resolve(resolved, events);
    events.push({ type: 'cardResolved', player: actor, card, answeredBy: null });
    s.table.push(card);
    this.finishAction(actor, events);
    return { ok: true, events };
  }

  /** `passTurn` is true when the clock ran out: the attack goes through and the turn passes. */
  private doRespond(use: number | undefined, redirectTo: number | undefined, passTurn: boolean): Result {
    const s = this.state;
    const pending = s.pending!;
    const { resolved } = pending;
    const actor = resolved.actor;
    const defender = other(actor);
    const events: GameEvent[] = [];

    if (use === undefined) {
      events.push({ type: 'defenseHeld', player: defender });
      s.pending = null;
      this.resolve(resolved, events);
      events.push({ type: 'cardResolved', player: actor, card: resolved.card, answeredBy: null });
      s.table.push(resolved.card);
      this.finishAction(actor, events, passTurn);
      return { ok: true, events };
    }

    if (!pending.options.includes(use)) return fail('That defense cannot answer this card.');
    const dp = s.players[defender];
    const fdIdx = dp.faceDown.findIndex((f) => f.card.id === use);
    const fd = dp.faceDown[fdIdx];

    if (fd.card.name === 'Redirect') {
      const bad =
        redirectTo === undefined ||
        !Number.isInteger(redirectTo) ||
        redirectTo < 0 ||
        redirectTo >= dp.dice.length ||
        redirectTo === fd.linkedDie;
      if (bad) return fail('Choose a different one of your dice to redirect to.');
    }

    dp.faceDown.splice(fdIdx, 1);
    s.pending = null;
    events.push({ type: 'defenseUsed', player: defender, card: fd.card, linkedDie: fd.linkedDie });
    s.table.push(fd.card);
    this.onReveal(defender, fd.card, events);

    if (fd.card.name === 'Nullify') {
      events.push({ type: 'cardCancelled', card: resolved.card });
      events.push({ type: 'cardResolved', player: actor, card: resolved.card, answeredBy: fd.card });
      s.table.push(resolved.card);
      this.finishAction(actor, events, passTurn);
      return { ok: true, events };
    }

    const linked = fd.linkedDie as number;
    const plan = resolved.plan;
    const hits = (r: DieRef) => r.player === defender && r.die === linked;

    if (fd.card.name === 'Redirect') {
      const to = redirectTo as number;
      const move = (r: DieRef): DieRef => (hits(r) ? { player: defender, die: to } : r);
      plan.rerolls = plan.rerolls.map(move);
      plan.sets = plan.sets.map((x) => ({ ...x, ref: move(x.ref) }));
      if (plan.swap) plan.swap = { a: move(plan.swap.a), b: move(plan.swap.b) };
    } else {
      // Dice Shield and Lockdown both block the effect on the linked die.
      const blocked: DieRef[] = [];
      plan.rerolls = plan.rerolls.filter((r) => (hits(r) ? (blocked.push(r), false) : true));
      plan.sets = plan.sets.filter((x) => (hits(x.ref) ? (blocked.push(x.ref), false) : true));
      if (plan.swap && (hits(plan.swap.a) || hits(plan.swap.b))) {
        blocked.push({ player: defender, die: linked });
        plan.swap = null;
      }
      if (blocked.length) events.push({ type: 'effectBlocked', refs: blocked });
      if (fd.card.name === 'Lockdown') dp.lockedAll[linked] = true;
    }

    this.resolve(resolved, events);
    events.push({ type: 'cardResolved', player: actor, card: resolved.card, answeredBy: fd.card });
    s.table.push(resolved.card);
    this.finishAction(actor, events, passTurn);
    return { ok: true, events };
  }

  private doSpin(): Result {
    const s = this.state;
    const r = s.roulette!;
    const events: GameEvent[] = [];
    const eliminated = this.rng.next() < r.chance;
    s.players[r.player].losses = r.lossesAfter;
    events.push({ type: 'rouletteSpun', player: r.player, chance: r.chance, eliminated });
    s.roulette = null;
    if (eliminated) {
      s.winner = other(r.player);
      s.phase = 'matchOver';
      events.push({ type: 'matchOver', winner: s.winner });
    } else {
      this.enterBetween(events);
    }
    return { ok: true, events };
  }

  // ------------------------------------------------------------- card checks

  private build(player: PlayerId, card: Card, params: CardParams): Built {
    const s = this.state;
    const me = s.players[player];
    const opp = s.players[other(player)];
    const plan = emptyPlan();
    const ok = (): Built => ({ ok: true, resolved: { card, actor: player, params, plan } });
    const bad = (error: string): Built => ({ ok: false, error });

    const validDie = (d: number | undefined, count: number) =>
      d !== undefined && Number.isInteger(d) && d >= 0 && d < count;
    const myDie = params.die;
    const target = params.target;
    const canChangeOwn = (d: number) => !me.lockedAll[d];

    switch (card.name) {
      case 'Loaded Dice': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!canChangeOwn(myDie!)) return bad('That die is locked.');
        const v = params.value;
        if (v === undefined || !Number.isInteger(v) || v < 1 || v > DIE_SIDES) return bad('Choose a value from 1 to 6.');
        plan.sets.push({ ref: { player, die: myDie! }, value: v });
        return ok();
      }
      case 'Rethrow': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!canChangeOwn(myDie!)) return bad('That die is locked.');
        plan.rerolls.push({ player, die: myDie! });
        return ok();
      }
      case 'Swap': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (!canChangeOwn(myDie!)) return bad('Your die is locked.');
        if (opp.lockedAll[target!]) return bad('That opposing die is locked.');
        plan.swap = { a: { player, die: myDie! }, b: { player: other(player), die: target! } };
        return ok();
      }
      case 'Curse': {
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (opp.lockedAll[target!]) return bad('That opposing die is locked.');
        plan.rerolls.push({ player: other(player), die: target! });
        return ok();
      }
      case 'Distortion': {
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (target === opp.visibleDie) return bad('Distortion needs a hidden die.');
        if (opp.lockedAll[target!]) return bad('That opposing die is locked.');
        plan.rerolls.push({ player: other(player), die: target! });
        return ok();
      }
      case 'Corruption': {
        const pool = opp.dice.map((_, i) => i);
        const picks: number[] = [];
        for (let i = 0; i < 2 && pool.length; i++) {
          picks.push(pool.splice(this.rng.int(0, pool.length - 1), 1)[0]);
        }
        for (const d of picks) plan.rerolls.push({ player: other(player), die: d });
        return ok();
      }
      case 'Chaos': {
        plan.rerolls.push({ player, die: this.rng.int(0, me.dice.length - 1) });
        plan.rerolls.push({ player: other(player), die: this.rng.int(0, opp.dice.length - 1) });
        return ok();
      }
      case 'Desperation': {
        // The first one rerolls the hidden dice. A later one rerolls every die, the visible one too.
        me.dice.forEach((_, i) => {
          if (me.desperate || i !== me.visibleDie) plan.rerolls.push({ player, die: i });
        });
        return ok();
      }
      case 'Read': {
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (target === opp.visibleDie) return bad('Read needs a hidden die.');
        const g = params.guess;
        if (g === undefined || !Number.isInteger(g) || g < 1 || g > DIE_SIDES) return bad('Guess a value from 1 to 6.');
        return ok();
      }
      case 'Peek': {
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (target === opp.visibleDie || opp.exposed[target!]) return bad('You already know that die. Choose a hidden one.');
        return ok();
      }
      case 'Double Agent': {
        if (!params.category || !CATEGORIES.includes(params.category)) return bad('Name a card category.');
        return ok();
      }
      case 'Fortune': {
        if (params.call !== 'above' && params.call !== 'below') return bad('Call above or below.');
        return ok();
      }
      case 'Stall': {
        if (roundConfig(s.round).actions < 2) return bad('Stall only works when turns have 2 or more actions.');
        return ok();
      }
      case 'Jam':
      case 'Overtime':
      case 'All In':
      case 'Fate Swap':
        return ok();
      default:
        return bad('This card cannot be played that way.');
    }
  }

  private planRefs(plan: Plan): DieRef[] {
    const refs: DieRef[] = [...plan.rerolls, ...plan.sets.map((x) => x.ref)];
    if (plan.swap) refs.push(plan.swap.a, plan.swap.b);
    return refs;
  }

  /** Face-down cards of the defender that could answer this card. */
  private applicableDefenses(resolved: ResolvedCard): number[] {
    const defender = other(resolved.actor);
    const refs = this.planRefs(resolved.plan).filter((r) => r.player === defender);
    return this.state.players[defender].faceDown
      .filter((f) => {
        if (f.card.name === 'Nullify') return true;
        return CARD_DEFS[f.card.name].needsLink && refs.some((r) => r.die === f.linkedDie);
      })
      .map((f) => f.card.id);
  }

  // ------------------------------------------------------------ card effects

  private canChange(ref: DieRef): boolean {
    return !this.state.players[ref.player].lockedAll[ref.die];
  }

  private resolve(resolved: ResolvedCard, events: GameEvent[]): void {
    const s = this.state;
    const { card, actor, params, plan } = resolved;
    const me = s.players[actor];
    const opp = s.players[other(actor)];

    // A second Desperation may change what the first one locked. Dice locked by Lockdown stay locked.
    const again = card.name === 'Desperation' && me.desperate;
    if (again) {
      me.dice.forEach((_, i) => {
        if (me.lockedByDesperation[i]) {
          me.lockedAll[i] = false;
          me.lockedByDesperation[i] = false;
        }
      });
    }

    const changed: DieRef[] = [];
    for (const ref of plan.rerolls) {
      if (!this.canChange(ref)) continue;
      s.players[ref.player].dice[ref.die] = this.rng.int(1, DIE_SIDES);
      if (card.name === 'Distortion') s.players[ref.player].blind[ref.die] = true;
      changed.push(ref);
    }
    for (const { ref, value } of plan.sets) {
      if (!this.canChange(ref)) continue;
      s.players[ref.player].dice[ref.die] = value;
      changed.push(ref);
    }
    if (plan.swap && this.canChange(plan.swap.a) && this.canChange(plan.swap.b)) {
      const { a, b } = plan.swap;
      const da = s.players[a.player].dice;
      const db = s.players[b.player].dice;
      [da[a.die], db[b.die]] = [db[b.die], da[a.die]];
      changed.push(a, b);
    }
    if (changed.length) events.push({ type: 'diceChanged', refs: changed });

    switch (card.name) {
      case 'Desperation':
        me.dice.forEach((_, i) => {
          if ((again || i !== me.visibleDie) && !me.lockedAll[i]) {
            me.lockedAll[i] = true;
            me.lockedByDesperation[i] = true;
          }
        });
        me.desperate = true;
        break;
      case 'Read': {
        const correct = opp.dice[params.target!] === params.guess;
        if (correct) me.readBonus += 2;
        events.push({ type: 'readResult', player: actor, correct });
        break;
      }
      case 'Peek':
        opp.exposed[params.target!] = true;
        break;
      case 'Double Agent':
        s.predictions.push({ owner: actor, category: params.category! });
        break;
      case 'Fortune':
        me.fortunes.push(params.call!);
        break;
      case 'Jam':
        opp.jammed = true;
        break;
      case 'Overtime':
        // The card itself already cost an action, so give that back and add the extra one.
        s.actionsLeft += 2;
        break;
      case 'Stall':
        opp.stalled = true;
        break;
      case 'All In':
        s.allIn = true;
        break;
      case 'Fate Swap':
        s.fateSwaps += 1;
        break;
      default:
        break;
    }
  }

  /** Double Agent: the next card a player reveals settles any prediction made about them. */
  private onReveal(player: PlayerId, card: Card, events: GameEvent[]): void {
    const s = this.state;
    const category = CARD_DEFS[card.name].category;
    const keep = [];
    for (const pr of s.predictions) {
      if (pr.owner === player) {
        keep.push(pr);
      } else if (pr.category === category) {
        events.push({ type: 'predictionHit', player: pr.owner });
        // The reward comes from the stack of the category they named.
        if (this.dealFrom(pr.owner, pr.category, events)) events.push({ type: 'cardsDrawn', player: pr.owner, count: 1 });
      } else {
        events.push({ type: 'predictionMissed', player: pr.owner });
      }
    }
    s.predictions = keep;
  }

  // ------------------------------------------------------------------ scoring

  private endRound(events: GameEvent[]): void {
    const s = this.state;
    const [p0, p1] = s.players;
    const sum = (d: number[]) => d.reduce((a, b) => a + b, 0);
    const totals: [number, number] = [sum(p0.dice), sum(p1.dice)];
    const scored: [number, number] = s.fateSwaps % 2 === 1 ? [totals[1], totals[0]] : [totals[0], totals[1]];
    const distances: [number, number] = [Math.abs(scored[0] - s.target), Math.abs(scored[1] - s.target)];

    const rewards: [number, number] = [0, 0];
    for (const p of [0, 1] as PlayerId[]) {
      rewards[p] += s.players[p].readBonus;
      const oppTotal = scored[other(p)];
      for (const call of s.players[p].fortunes) {
        const correct = call === 'above' ? oppTotal > s.target : oppTotal < s.target;
        if (correct) rewards[p] += 1;
      }
    }

    const finalDistances: [number, number] = [
      Math.max(0, distances[0] - rewards[0]),
      Math.max(0, distances[1] - rewards[1]),
    ];

    let winner: PlayerId | null = null;
    if (finalDistances[0] < finalDistances[1]) winner = 0;
    else if (finalDistances[1] < finalDistances[0]) winner = 1;
    const loser = winner === null ? null : other(winner);

    const result: RoundResult = {
      dice: [[...p0.dice], [...p1.dice]],
      totals,
      scoredTotals: scored,
      distances,
      rewards,
      finalDistances,
      winner,
      loser,
      revealedFaceDown: [p0.faceDown.map((f) => f.card), p1.faceDown.map((f) => f.card)],
      revealedHand: [[...p0.hand], [...p1.hand]],
    };
    s.lastResult = result;
    events.push({ type: 'roundEnded', result });
    // Everything was just shown, so it can all go to the public discard.
    this.sweepCards();
    s.pending = null;

    if (loser === null) {
      // A tie has no loser: no roulette, straight to the next round.
      this.enterBetween(events);
      return;
    }
    s.players[loser].comeback = true;
    const lossesAfter = s.players[loser].losses + (s.allIn ? 2 : 1);
    s.roulette = { player: loser, chance: lossesToChance(lossesAfter), lossesAfter };
    s.phase = 'roulette';
  }

  // --------------------------------------------------------------------- view

  /**
   * The count, from one player's side: what is lying in the open, what is gone for good, and what they hold.
   * Everything else (stacks and the opponent's unplayed cards) is where the rest of the copies are.
   */
  private countFor(player: PlayerId): CardCount {
    const s = this.state;
    const open: Tally = {};
    const gone: Tally = {};
    const mine: Tally = {};
    for (const c of CATEGORIES) for (const n of s.stacks[c].discard) bump(open, n);
    for (const card of s.table) bump(open, card.name);
    for (const n of s.burned) bump(gone, n);
    const me = s.players[player];
    for (const c of me.hand) bump(mine, c.name);
    for (const f of me.faceDown) bump(mine, f.card.name);
    // A card of yours that is waiting to be answered is still yours; to the other player it is not yet named.
    if (s.pending && s.pending.resolved.actor === player) bump(mine, s.pending.resolved.card.name);
    return { open, gone, mine };
  }

  /** What one player is allowed to see. */
  viewFor(player: PlayerId): MatchView {
    const s = this.state;
    const me = s.players[player];
    const opp = s.players[other(player)];
    const pending = s.pending;
    const cfg = roundConfig(s.round);
    const count = this.countFor(player);
    const sizes = this.stackSizes();
    // Their unplayed cards. An attack waiting for an answer is still theirs and still unnamed, so its category stays hidden.
    const oppCards: Card[] = [...opp.hand, ...opp.faceDown.map((f) => f.card)];
    if (pending && pending.resolved.actor === other(player)) oppCards.push(pending.resolved.card);
    const deal: DealView | null =
      s.deal && s.phase === 'betweenRounds'
        ? {
            handSize: s.deal.handSizes[player],
            opponentHandSize: s.deal.handSizes[other(player)],
            limits: pickLimits(sizes, s.deal.handSizes[player]),
            chosen: s.deal.picks[player] !== null,
            opponentChosen: s.deal.picks[other(player)] !== null,
            reshuffled: [...s.deal.reshuffled],
            stacks: remainingInStacks(count),
          }
        : null;

    return {
      you: player,
      round: s.round,
      phase: s.phase,
      target: s.target,
      active: s.active,
      firstPlayer: s.firstPlayer,
      actionsLeft: s.phase === 'playing' || s.phase === 'response' ? s.actionsLeft : 0,
      actionsPerTurn: cfg.actions,
      turnCap: cfg.turnCap,
      turnsTaken: [s.turnsTaken[0], s.turnsTaken[1]],
      me: {
        dice: me.dice.map((v, i) => (me.blind[i] ? null : v)),
        visibleDie: me.visibleDie,
        hand: [...me.hand],
        faceDown: me.faceDown.map((f) => ({ ...f })),
        losses: me.losses,
        lockedAll: [...me.lockedAll],
        jammed: me.jammed,
        canReroll: !me.rerolled,
      },
      opponent: {
        dice: opp.dice.map((v, i) => (i === opp.visibleDie || opp.exposed[i] ? v : null)),
        visibleDie: opp.visibleDie,
        handSize: opp.hand.length,
        faceDownCount: opp.faceDown.length,
        unplayed: shapeOf(oppCards),
        losses: opp.losses,
        lockedAll: [...opp.lockedAll],
        jammed: opp.jammed,
      },
      stackSizes: sizes,
      count,
      deal,
      waitingOnResponse: pending !== null,
      respond:
        pending && other(pending.resolved.actor) === player
          ? {
              // Nothing about the attack itself: not the card, not the dice it is aimed at.
              options: pending.options.map((id) => {
                const f = me.faceDown.find((x) => x.card.id === id)!;
                return { cardId: id, name: f.card.name, linkedDie: f.linkedDie };
              }),
            }
          : null,
      roulette: s.roulette ? { ...s.roulette } : null,
      lastResult: s.lastResult,
      winner: s.winner,
    };
  }
}
