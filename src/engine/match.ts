import { CARD_DEFS, drawCardName } from './cards';
import { DIE_SIDES, MAX_FACE_DOWN, lossesToChance, roundConfig } from './config';
import { Rng } from './rng';
import type {
  Action,
  Card,
  CardCategory,
  CardParams,
  DieRef,
  GameEvent,
  MatchState,
  MatchView,
  PlayerId,
  PlayerState,
  Plan,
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
    lockedOwner: [],
    blind: [],
    readBonus: 0,
    fortunes: [],
    jammed: false,
  };
}

type Built = { ok: true; resolved: ResolvedCard } | { ok: false; error: string };

export class Match {
  readonly state: MatchState;
  private rng: Rng;

  constructor(opts: { seed?: number } = {}) {
    this.rng = new Rng(opts.seed);
    this.state = {
      round: 0,
      phase: 'playing',
      target: 0,
      firstPlayer: 0,
      active: 0,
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
    };
    this.startRound([]);
  }

  // ---------------------------------------------------------------- dispatch

  dispatch(action: Action): Result {
    const s = this.state;
    if (s.phase === 'matchOver') return fail('The match is over.');

    switch (action.type) {
      case 'play':
      case 'setFaceDown':
      case 'flip':
      case 'pass': {
        if (s.phase !== 'playing') return fail('You cannot take a turn action right now.');
        if (action.player !== s.active) return fail('It is not your turn.');
        if (action.type === 'play') return this.doPlay(action.player, action.cardId, action.params ?? {});
        if (action.type === 'flip') return this.doFlip(action.player, action.cardId, action.params ?? {});
        if (action.type === 'setFaceDown') return this.doSetFaceDown(action.player, action.cardId, action.linkedDie);
        return this.doPass(action.player);
      }
      case 'respond': {
        if (s.phase !== 'response' || !s.pending) return fail('Nothing to respond to.');
        if (action.player !== other(s.pending.resolved.actor)) return fail('You are not the defender.');
        return this.doRespond(action.use, action.redirectTo);
      }
      case 'spinRoulette': {
        if (s.phase !== 'roulette' || !s.roulette) return fail('There is no roulette to spin.');
        return this.doSpin();
      }
      case 'nextRound': {
        if (s.phase !== 'betweenRounds') return fail('The round is not over yet.');
        const events: GameEvent[] = [];
        this.startRound(events);
        return { ok: true, events };
      }
    }
  }

  // ------------------------------------------------------------------- round

  private startRound(events: GameEvent[]): void {
    const s = this.state;
    s.round += 1;
    const cfg = roundConfig(s.round);

    s.target = this.rng.int(cfg.targetMin, cfg.targetMax);
    s.firstPlayer = s.round === 1 ? (this.rng.int(0, 1) as PlayerId) : other(s.firstPlayer);
    s.active = s.firstPlayer;
    s.passes = 0;
    s.allIn = false;
    s.fateSwaps = 0;
    s.predictions = [];
    s.pending = null;
    s.roulette = null;
    s.lastResult = null;
    s.phase = 'playing';

    for (const p of [0, 1] as PlayerId[]) {
      const pl = s.players[p];
      pl.dice = Array.from({ length: cfg.dice }, () => this.rng.int(1, DIE_SIDES));
      pl.visibleDie = this.rng.int(0, cfg.dice - 1);
      pl.hand = [];
      pl.faceDown = [];
      pl.lockedAll = Array(cfg.dice).fill(false);
      pl.lockedOwner = Array(cfg.dice).fill(false);
      pl.blind = Array(cfg.dice).fill(false);
      pl.readBonus = 0;
      pl.fortunes = [];
      pl.jammed = false;
      this.draw(p, cfg.cards);
    }

    events.push({ type: 'roundStarted', round: s.round, target: s.target, first: s.firstPlayer });
  }

  private draw(player: PlayerId, count: number): void {
    for (let i = 0; i < count; i++) {
      this.state.players[player].hand.push({ id: this.state.nextCardId++, name: drawCardName(this.rng) });
    }
  }

  private endTurn(actor: PlayerId): void {
    const s = this.state;
    s.players[actor].jammed = false;
    s.active = other(actor);
    s.phase = 'playing';
  }

  // ----------------------------------------------------------------- actions

  private doPass(player: PlayerId): Result {
    const s = this.state;
    const events: GameEvent[] = [{ type: 'passed', player }];
    s.passes += 1;
    this.endTurn(player);
    if (s.passes >= 2) this.endRound(events);
    return { ok: true, events };
  }

  private doSetFaceDown(player: PlayerId, cardId: number, linkedDie?: number): Result {
    const s = this.state;
    const me = s.players[player];
    const idx = me.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return fail('That card is not in your hand.');
    if (me.faceDown.length >= MAX_FACE_DOWN) return fail(`You can only have ${MAX_FACE_DOWN} face-down cards.`);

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
    s.passes = 0;
    this.endTurn(player);
    return { ok: true, events: [{ type: 'cardSetFaceDown', player }] };
  }

  private doPlay(player: PlayerId, cardId: number, params: CardParams): Result {
    const me = this.state.players[player];
    const idx = me.hand.findIndex((c) => c.id === cardId);
    if (idx < 0) return fail('That card is not in your hand.');
    const card = me.hand[idx];
    if (CARD_DEFS[card.name].category === 'defense') return fail('Defense cards must be set face down first.');

    const built = this.build(player, card, params);
    if (!built.ok) return fail(built.error);
    me.hand.splice(idx, 1);
    return this.commit(built.resolved, false);
  }

  private doFlip(player: PlayerId, cardId: number, params: CardParams): Result {
    const me = this.state.players[player];
    const idx = me.faceDown.findIndex((f) => f.card.id === cardId);
    if (idx < 0) return fail('That card is not face down.');
    const card = me.faceDown[idx].card;
    if (CARD_DEFS[card.name].category === 'defense') return fail('Defenses can only be flipped in response to an attack.');

    const built = this.build(player, card, params);
    if (!built.ok) return fail(built.error);
    me.faceDown.splice(idx, 1);
    return this.commit(built.resolved, true);
  }

  /** The card is committed: reveal it, then either wait for a response or resolve it. */
  private commit(resolved: ResolvedCard, flipped: boolean): Result {
    const s = this.state;
    const { actor, card } = resolved;
    const events: GameEvent[] = [{ type: 'cardPlayed', player: actor, card, flipped }];
    s.passes = 0;
    this.onReveal(actor, card, events);

    const options = this.applicableDefenses(resolved);
    if (options.length > 0) {
      s.pending = { resolved, options };
      s.phase = 'response';
      events.push({ type: 'responseRequired', defender: other(actor) });
      return { ok: true, events };
    }

    this.resolve(resolved, events);
    this.endTurn(actor);
    return { ok: true, events };
  }

  private doRespond(use: number | undefined, redirectTo: number | undefined): Result {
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
      this.endTurn(actor);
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
    this.onReveal(defender, fd.card, events);

    if (fd.card.name === 'Counterspell') {
      events.push({ type: 'cardCancelled', card: resolved.card });
      this.endTurn(actor);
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
    this.endTurn(actor);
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
      s.phase = 'betweenRounds';
    }
    return { ok: true, events };
  }

  // ------------------------------------------------------------- card checks

  private build(player: PlayerId, card: Card, params: CardParams): Built {
    const s = this.state;
    const me = s.players[player];
    const opp = s.players[other(player)];
    const def = CARD_DEFS[card.name];
    const plan = emptyPlan();
    const ok = (): Built => ({ ok: true, resolved: { card, actor: player, params, plan } });
    const bad = (error: string): Built => ({ ok: false, error });

    if (me.jammed && def.category === 'manipulation') return bad('You are jammed: no Manipulation cards this turn.');

    const validDie = (d: number | undefined, count: number) =>
      d !== undefined && Number.isInteger(d) && d >= 0 && d < count;
    const myDie = params.die;
    const target = params.target;
    const canChangeOwn = (d: number) => !me.lockedAll[d] && !me.lockedOwner[d];

    switch (card.name) {
      case 'Loaded Dice': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!canChangeOwn(myDie!)) return bad('That die is locked.');
        const v = params.value;
        if (v === undefined || !Number.isInteger(v) || v < 1 || v > DIE_SIDES) return bad('Choose a value from 1 to 6.');
        plan.sets.push({ ref: { player, die: myDie! }, value: v });
        return ok();
      }
      case 'Rewind': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!canChangeOwn(myDie!)) return bad('That die is locked.');
        plan.rerolls.push({ player, die: myDie! });
        return ok();
      }
      case 'Swap': {
        if (!validDie(myDie, me.dice.length)) return bad('Choose one of your dice.');
        if (!validDie(target, opp.dice.length)) return bad("Choose one of your opponent's dice.");
        if (!canChangeOwn(myDie!)) return bad('Your die is locked.');
        if (opp.lockedAll[target!]) return bad("That opposing die is locked.");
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
        me.dice.forEach((_, i) => {
          if (i !== me.visibleDie) plan.rerolls.push({ player, die: i });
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
      case 'Double Agent': {
        const cats: CardCategory[] = ['manipulation', 'defense', 'prediction', 'sabotage', 'highrisk'];
        if (!params.category || !cats.includes(params.category)) return bad('Name a card category.');
        return ok();
      }
      case 'Fortune': {
        if (params.call !== 'above' && params.call !== 'below') return bad('Call above or below.');
        return ok();
      }
      case 'Jam':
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

  private applicableDefenses(resolved: ResolvedCard): number[] {
    const defender = other(resolved.actor);
    const refs = this.planRefs(resolved.plan).filter((r) => r.player === defender);
    return this.state.players[defender].faceDown
      .filter((f) => {
        if (f.card.name === 'Counterspell') return true;
        return CARD_DEFS[f.card.name].needsLink && refs.some((r) => r.die === f.linkedDie);
      })
      .map((f) => f.card.id);
  }

  // ------------------------------------------------------------ card effects

  private canChange(actor: PlayerId, ref: DieRef): boolean {
    const t = this.state.players[ref.player];
    if (t.lockedAll[ref.die]) return false;
    if (ref.player === actor && t.lockedOwner[ref.die]) return false;
    return true;
  }

  private resolve(resolved: ResolvedCard, events: GameEvent[]): void {
    const s = this.state;
    const { card, actor, params, plan } = resolved;
    const me = s.players[actor];
    const opp = s.players[other(actor)];

    const changed: DieRef[] = [];
    for (const ref of plan.rerolls) {
      if (!this.canChange(actor, ref)) continue;
      s.players[ref.player].dice[ref.die] = this.rng.int(1, DIE_SIDES);
      if (card.name === 'Distortion') s.players[ref.player].blind[ref.die] = true;
      changed.push(ref);
    }
    for (const { ref, value } of plan.sets) {
      if (!this.canChange(actor, ref)) continue;
      s.players[ref.player].dice[ref.die] = value;
      changed.push(ref);
    }
    if (plan.swap && this.canChange(actor, plan.swap.a) && this.canChange(actor, plan.swap.b)) {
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
          if (i !== me.visibleDie) me.lockedOwner[i] = true;
        });
        break;
      case 'Read': {
        const correct = opp.dice[params.target!] === params.guess;
        if (correct) me.readBonus += 2;
        events.push({ type: 'readResult', player: actor, correct });
        break;
      }
      case 'Double Agent':
        s.predictions.push({ owner: actor, category: params.category! });
        break;
      case 'Fortune':
        me.fortunes.push(params.call!);
        break;
      case 'Jam':
        opp.jammed = true;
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
        this.draw(pr.owner, 1);
        events.push({ type: 'predictionHit', player: pr.owner });
        events.push({ type: 'cardsDrawn', player: pr.owner, count: 1 });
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
    };
    s.lastResult = result;
    events.push({ type: 'roundEnded', result });

    if (loser === null) {
      s.phase = 'betweenRounds';
      return;
    }
    const lossesAfter = s.players[loser].losses + (s.allIn ? 2 : 1);
    s.roulette = { player: loser, chance: lossesToChance(lossesAfter), lossesAfter };
    s.phase = 'roulette';
  }

  // --------------------------------------------------------------------- view

  /** What one player is allowed to see. */
  viewFor(player: PlayerId): MatchView {
    const s = this.state;
    const me = s.players[player];
    const opp = s.players[other(player)];
    const pending = s.pending;

    return {
      you: player,
      round: s.round,
      phase: s.phase,
      target: s.target,
      active: s.active,
      firstPlayer: s.firstPlayer,
      me: {
        dice: me.dice.map((v, i) => (me.blind[i] ? null : v)),
        visibleDie: me.visibleDie,
        hand: [...me.hand],
        faceDown: me.faceDown.map((f) => ({ ...f })),
        losses: me.losses,
        lockedAll: [...me.lockedAll],
        lockedOwner: [...me.lockedOwner],
        jammed: me.jammed,
      },
      opponent: {
        dice: opp.dice.map((v, i) => (i === opp.visibleDie ? v : null)),
        visibleDie: opp.visibleDie,
        handSize: opp.hand.length,
        faceDownCount: opp.faceDown.length,
        losses: opp.losses,
        lockedAll: [...opp.lockedAll],
        lockedOwner: [...opp.lockedOwner],
        jammed: opp.jammed,
      },
      waitingOnResponse: pending !== null,
      respond:
        pending && other(pending.resolved.actor) === player
          ? {
              attackingCard: pending.resolved.card,
              targets: this.planRefs(pending.resolved.plan),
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
