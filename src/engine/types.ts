export type PlayerId = 0 | 1;

export type CardCategory =
  | 'manipulation'
  | 'defense'
  | 'prediction'
  | 'sabotage'
  | 'tempo'
  | 'highrisk';

export type CardName =
  | 'Loaded Dice'
  | 'Rethrow'
  | 'Swap'
  | 'Dice Shield'
  | 'Lockdown'
  | 'Redirect'
  | 'Nullify'
  | 'Read'
  | 'Peek'
  | 'Double Agent'
  | 'Fortune'
  | 'Curse'
  | 'Distortion'
  | 'Corruption'
  | 'Jam'
  | 'Overtime'
  | 'Stall'
  | 'All In'
  | 'Fate Swap'
  | 'Desperation'
  | 'Chaos';

export interface Card {
  id: number;
  name: CardName;
}

/** What a Fortune calls: the opponent's final total lands above the target, below it, or exactly on it. */
export type FortuneCall = 'above' | 'below' | 'exact';

export interface FaceDownCard {
  card: Card;
  /** Secret die link for die-specific defenses. Null for every other card. */
  linkedDie: number | null;
  /** A Fortune set face down carries the call chosen when it was set down. Null for every other card. */
  call: FortuneCall | null;
}

export interface DieRef {
  player: PlayerId;
  die: number;
}

/** Extra choices a player makes when using a card. */
export interface CardParams {
  /** Your own die index. */
  die?: number;
  /** Opponent die index. */
  target?: number;
  /** Loaded Dice: the value to set (1-6). */
  value?: number;
  /** Read: the value you guess (1-6). */
  guess?: number;
  /** Double Agent: the category you predict. */
  category?: CardCategory;
  /** Fortune: where you think the opponent's final total lands. */
  call?: FortuneCall;
}

export interface PlayerState {
  dice: number[];
  /** Index of the one die the opponent can see. */
  visibleDie: number;
  hand: Card[];
  faceDown: FaceDownCard[];
  losses: number;
  /** Lockdown or Desperation: nobody can change this die for the rest of the round. */
  lockedAll: boolean[];
  /** Which of the locked dice were locked by Desperation (not Lockdown). A second Desperation may change these. */
  lockedByDesperation: boolean[];
  /** The player has already played Desperation this round. */
  desperate: boolean;
  /** Distortion: the owner cannot see this die's value until the reveal. */
  blind: boolean[];
  /** Peek: the opponent has looked at this die and keeps seeing its value for the rest of the round, even if it changes. Never shown to the owner. */
  exposed: boolean[];
  readBonus: number;
  fortunes: FortuneCall[];
  /** Read, Double Agent and Fortune played this round and how each turned out. Private until the round ends. */
  calls: Call[];
  jammed: boolean;
  /** Stall: this player has one fewer action on their next turn. */
  stalled: boolean;
  /** The free reroll (once per round) has been used. */
  rerolled: boolean;
  /** Lost the last round: draws 1 extra card when the next round starts. */
  comeback: boolean;
  /** Ids of the cards that were not played last round and stayed in this player's hand, so a screen can mark them. */
  kept: number[];
}

export interface Plan {
  rerolls: DieRef[];
  sets: Array<{ ref: DieRef; value: number }>;
  swap: { a: DieRef; b: DieRef } | null;
}

export interface ResolvedCard {
  card: Card;
  actor: PlayerId;
  params: CardParams;
  plan: Plan;
}

export interface PendingResponse {
  resolved: ResolvedCard;
  /** Card ids of the defender's face-down cards that can respond. May be empty. */
  options: number[];
}

export interface Prediction {
  owner: PlayerId;
  category: CardCategory;
  /** Which of the owner's `calls` this settles. */
  call: number;
}

/**
 * A guess a player has made with Read, Double Agent or Fortune, and how it turned out. Only its owner sees it
 * during the round, since a Read result says something about a hidden die. Both players see every call once
 * the round is scored. Fields hold what the owner chose and what they were shown, nothing else.
 */
export type Call =
  | {
      card: 'Read';
      /** The opposing die guessed at, counted from 0. */
      target: number;
      guess: number;
      /** `blocked`: a Nullify cancelled the card, so nothing was learned. */
      outcome: 'hit' | 'miss' | 'blocked';
    }
  | {
      card: 'Double Agent';
      category: CardCategory;
      /** `expired`: no card was revealed by the opponent before the round ended. */
      outcome: 'pending' | 'hit' | 'miss' | 'expired';
      /** The card that settled it. It was shown to both players when it was revealed. */
      shown: CardName | null;
    }
  | {
      card: 'Fortune';
      call: FortuneCall;
      /** Settled when the round is scored. */
      outcome: 'pending' | 'hit' | 'miss';
      /** The opponent's total as scored (after Fate Swap), once the round is scored. */
      oppTotal: number | null;
    };

export interface RoundResult {
  dice: [number[], number[]];
  totals: [number, number];
  /** Totals after Fate Swap is applied. */
  scoredTotals: [number, number];
  distances: [number, number];
  rewards: [number, number];
  finalDistances: [number, number];
  winner: PlayerId | null;
  loser: PlayerId | null;
  revealedFaceDown: [Card[], Card[]];
  /** Every Read, Double Agent and Fortune each player made, in the order they were played. */
  calls: [Call[], Call[]];
}

export type Phase =
  | 'playing'
  | 'response'
  | 'roulette'
  | 'betweenRounds'
  | 'matchOver';

/**
 * One player's own pile of cards. Every player starts with the same cards (see `copies` on each card), shuffled on
 * their own, so one player's luck never takes a card away from the other. Cards come off the top of `draw`. A card
 * you play goes to `used` and is out of your pile for the next two rounds, then it is shuffled back in. Cards you
 * were dealt but did not play are not in the pile at all: they stay in your hand for the next round, and the new
 * round's cards are dealt on top of them.
 */
export interface PlayerPile {
  draw: CardName[];
  /** Cards this player has played, and the round each was played in. */
  used: Array<{ name: CardName; round: number }>;
}

export interface MatchState {
  round: number;
  phase: Phase;
  target: number;
  firstPlayer: PlayerId;
  active: PlayerId;
  /** Actions the active player can still take this turn. */
  actionsLeft: number;
  /** Actions the active player has spent this turn. */
  actionsUsed: number;
  /** Finished turns per player this round, used for the turn cap and the clock. */
  turnsTaken: [number, number];
  passes: number;
  players: [PlayerState, PlayerState];
  /** Never part of a view: what is left in each player's pile is not known to the other. */
  piles: [PlayerPile, PlayerPile];
  allIn: boolean;
  fateSwaps: number;
  predictions: Prediction[];
  pending: PendingResponse | null;
  lastResult: RoundResult | null;
  roulette: { player: PlayerId; chance: number; lossesAfter: number } | null;
  winner: PlayerId | null;
  nextCardId: number;
}

export type Action =
  | { type: 'play'; player: PlayerId; cardId: number; params?: CardParams }
  /** `linkedDie` is for the defenses that guard a die. `call` is for a Fortune, which takes effect on its own when the round is scored. */
  | { type: 'setFaceDown'; player: PlayerId; cardId: number; linkedDie?: number; call?: FortuneCall }
  /** Play a card you set face down earlier. Costs an action, like playing it from your hand. Defenses and Fortunes cannot be flipped this way. */
  | { type: 'flip'; player: PlayerId; cardId: number; params?: CardParams }
  /** Free reroll: once per round, on your turn, costs no action. */
  | { type: 'reroll'; player: PlayerId; dice: number[] }
  | { type: 'pass'; player: PlayerId }
  | { type: 'respond'; player: PlayerId; use?: number; redirectTo?: number }
  /** Sent by the clock when the turn time runs out. */
  | { type: 'timeout' }
  | { type: 'spinRoulette' }
  | { type: 'nextRound' };

/**
 * Events are safe to show both players: they never contain hidden dice values.
 * Clients read new values from their own view.
 */
export type GameEvent =
  | { type: 'roundStarted'; round: number; target: number; first: PlayerId }
  | { type: 'turnChanged'; player: PlayerId; actionsLeft: number }
  | { type: 'turnCapReached' }
  | { type: 'cardPlayed'; player: PlayerId; card: Card }
  /**
   * A face-up card has taken effect. This is what the table shows both players: the card's name
   * and whether a flipped defense answered it, never its dice, values, guesses or calls.
   * Unlike `cardPlayed` it is only sent after any response, so an attack stays unnamed while the
   * defender is still deciding.
   */
  | { type: 'cardResolved'; player: PlayerId; card: Card; answeredBy: Card | null }
  /** The free reroll touched the die the opponent can see. Hidden rerolls send nothing. */
  | { type: 'visibleRerolled'; player: PlayerId }
  | { type: 'cardSetFaceDown'; player: PlayerId }
  | { type: 'passed'; player: PlayerId }
  | { type: 'responseRequired'; defender: PlayerId }
  | { type: 'defenseUsed'; player: PlayerId; card: Card; linkedDie: number | null }
  | { type: 'defenseHeld'; player: PlayerId }
  | { type: 'cardCancelled'; card: Card }
  | { type: 'diceChanged'; refs: DieRef[] }
  | { type: 'effectBlocked'; refs: DieRef[] }
  | { type: 'readResult'; player: PlayerId; correct: boolean }
  | { type: 'predictionHit'; player: PlayerId }
  | { type: 'predictionMissed'; player: PlayerId }
  | { type: 'cardsDrawn'; player: PlayerId; count: number }
  /** Some of a player's used cards were shuffled back into their pile. Public: both players can work out when it happens. */
  | { type: 'pileRefreshed'; player: PlayerId; cards: CardName[] }
  | { type: 'roundEnded'; result: RoundResult }
  /** `drinks` is how many glasses the loser drinks: 2 after All In, otherwise 1 (and never more than the glasses they have left). */
  | { type: 'rouletteSpun'; player: PlayerId; chance: number; eliminated: boolean; drinks: number }
  | { type: 'matchOver'; winner: PlayerId };

export type Result = { ok: true; events: GameEvent[] } | { ok: false; error: string };

/**
 * Seed plus accepted actions rebuild a whole match, including every hidden die and card.
 * It is for servers, debugging and tests only. Never send it to a player during a match.
 */
export interface Replay {
  seed: number;
  actions: Action[];
}

export interface MatchView {
  you: PlayerId;
  round: number;
  phase: Phase;
  target: number;
  active: PlayerId;
  firstPlayer: PlayerId;
  /** Actions the active player has left this turn. Public. */
  actionsLeft: number;
  /** Actions each player gets per turn this round. Public. */
  actionsPerTurn: number;
  /** Turns each player gets before the round ends by itself. Public. */
  turnCap: number;
  /** Finished turns per player, indexed by player id. Public. */
  turnsTaken: [number, number];
  me: {
    /** Null when a Distortion hides the value from you. */
    dice: Array<number | null>;
    visibleDie: number;
    hand: Card[];
    /** Ids of the cards in your hand that you kept from last round. */
    kept: number[];
    faceDown: FaceDownCard[];
    losses: number;
    lockedAll: boolean[];
    jammed: boolean;
    /** Your own Read, Double Agent and Fortune this round. The opponent's are never in your view. */
    calls: Call[];
    /** Your free reroll is still available this round. */
    canReroll: boolean;
  };
  opponent: {
    /** The visible die, plus any hidden die you looked at with Peek that has not changed since. */
    dice: Array<number | null>;
    visibleDie: number;
    handSize: number;
    faceDownCount: number;
    losses: number;
    lockedAll: boolean[];
    jammed: boolean;
  };
  /** True while someone has to answer an attack. Both players see the same pause. */
  waitingOnResponse: boolean;
  /**
   * Only filled in for the defender. All the defender learns is that an offensive card was played:
   * never which card it was or which dice it is aimed at. `options` may be empty.
   */
  respond: {
    options: Array<{ cardId: number; name: CardName; linkedDie: number | null }>;
  } | null;
  roulette: { player: PlayerId; chance: number; lossesAfter: number } | null;
  lastResult: RoundResult | null;
  winner: PlayerId | null;
}
