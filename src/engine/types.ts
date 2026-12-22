export type PlayerId = 0 | 1;

export type CardCategory =
  | 'manipulation'
  | 'defense'
  | 'prediction'
  | 'sabotage'
  | 'tempo'
  | 'highrisk';

/** How many cards, per category. Used for a hand's shape and for the cards you choose to take from each stack. */
export type Picks = Record<CardCategory, number>;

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

export interface FaceDownCard {
  card: Card;
  /** Secret die link for die-specific defenses. Null for every other card. */
  linkedDie: number | null;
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
  call?: 'above' | 'below';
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
  fortunes: Array<'above' | 'below'>;
  jammed: boolean;
  /** Stall: this player has one fewer action on their next turn. */
  stalled: boolean;
  /** The free reroll (once per round) has been used. */
  rerolled: boolean;
  /** Lost the last round: draws 1 extra card when the next round starts. */
  comeback: boolean;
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
}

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
  /** The cards each player still held, not played and not set down. Shown to both when the round ends. */
  revealedHand: [Card[], Card[]];
}

export type Phase =
  | 'playing'
  | 'response'
  | 'roulette'
  | 'betweenRounds'
  | 'matchOver';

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
  allIn: boolean;
  fateSwaps: number;
  predictions: Prediction[];
  pending: PendingResponse | null;
  lastResult: RoundResult | null;
  roulette: { player: PlayerId; chance: number; lossesAfter: number } | null;
  winner: PlayerId | null;
  nextCardId: number;
  /** The six stacks the cards are dealt from. The order of `cards` is secret: the last one is drawn first. */
  stacks: Record<CardCategory, StackState>;
  /** Cards that left the match for good (a vanishing card that was played). */
  burned: CardName[];
  /** Cards named on the table this round: played face up, or a defense that answered. They leave play when the round ends. */
  table: Card[];
  /** Set while the players are choosing their hands for the next round (only when hands are chosen). */
  deal: DealState | null;
}

export interface StackState {
  cards: CardName[];
  /** Cards put aside after rounds. They are public, and are shuffled back in when the stack runs low. */
  discard: CardName[];
}

export interface DealState {
  /** What each player has taken from each stack. Null until they lock it in. Hidden from the other player until both have. */
  picks: [Picks | null, Picks | null];
  /** How many cards each player is dealt (the loser of the last round gets one more). */
  handSizes: [number, number];
  /** Stacks that were shuffled together with their discards just now. */
  reshuffled: CardCategory[];
}

export type Action =
  | { type: 'play'; player: PlayerId; cardId: number; params?: CardParams }
  | { type: 'setFaceDown'; player: PlayerId; cardId: number; linkedDie?: number }
  /** Play a card you set face down earlier. Costs an action, like playing it from your hand. Defenses cannot be flipped this way. */
  | { type: 'flip'; player: PlayerId; cardId: number; params?: CardParams }
  /** Free reroll: once per round, on your turn, costs no action. */
  | { type: 'reroll'; player: PlayerId; dice: number[] }
  | { type: 'pass'; player: PlayerId }
  | { type: 'respond'; player: PlayerId; use?: number; redirectTo?: number }
  /** Sent by the clock when the turn time runs out. */
  | { type: 'timeout' }
  | { type: 'spinRoulette' }
  /** Between rounds: lock in how many cards you take from each stack. The round starts when both players have. */
  | { type: 'chooseHand'; player: PlayerId; picks: Picks }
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
  /** A stack ran low and was shuffled together with its discards. */
  | { type: 'stackReshuffled'; category: CardCategory }
  /** The hands are dealt. How many cards each player took from each stack is public; which cards they are is not. */
  | { type: 'handsDealt'; shapes: [Picks, Picks] }
  | { type: 'roundEnded'; result: RoundResult }
  | { type: 'rouletteSpun'; player: PlayerId; chance: number; eliminated: boolean }
  | { type: 'matchOver'; winner: PlayerId };

export type Result = { ok: true; events: GameEvent[] } | { ok: false; error: string };

/**
 * Seed plus accepted actions rebuild a whole match, including every hidden die and card.
 * It is for servers, debugging and tests only. Never send it to a player during a match.
 */
export interface Replay {
  seed: number;
  /** True when the players chose their hands (`chooseHand` actions are part of `actions`). */
  chooseHands?: boolean;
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
    faceDown: FaceDownCard[];
    losses: number;
    lockedAll: boolean[];
    jammed: boolean;
    /** Your free reroll is still available this round. */
    canReroll: boolean;
  };
  opponent: {
    /** The visible die, plus any hidden die you looked at with Peek that has not changed since. */
    dice: Array<number | null>;
    visibleDie: number;
    handSize: number;
    faceDownCount: number;
    /**
     * What your opponent still holds, hand and face-down together, by category: the hand they took from the stacks,
     * less what they have played since. Public, because both are. The cards themselves are not.
     */
    unplayed: Picks;
    losses: number;
    lockedAll: boolean[];
    jammed: boolean;
  };
  /** Cards left in each stack. Public. */
  stackSizes: Record<CardCategory, number>;
  /** The count: where every copy of every card is, as far as you are allowed to know. */
  count: CardCount;
  /** Set between rounds while hands are being chosen. */
  deal: DealView | null;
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

/** Where the copies of each card are, as far as one player may know. Names that do not appear have a count of 0. */
export interface CardCount {
  /** Copies lying in the open: in the discard piles, or named on the table this round. */
  open: Partial<Record<CardName, number>>;
  /** Copies that left the match for good. */
  gone: Partial<Record<CardName, number>>;
  /** Copies you hold, face up or face down (including one you have just played and that is waiting to be answered). */
  mine: Partial<Record<CardName, number>>;
}

export interface DealView {
  /** How many cards you take. */
  handSize: number;
  opponentHandSize: number;
  /** The most you may take from each stack. */
  limits: Picks;
  /** You have locked in your choice. */
  chosen: boolean;
  /** Your opponent has locked in theirs (not what it is). */
  opponentChosen: boolean;
  /** Stacks that were just shuffled together with their discards. */
  reshuffled: CardCategory[];
  /** Exactly what is left in each stack. Everyone can work it out from the discards, so it is no secret. */
  stacks: Record<CardCategory, Partial<Record<CardName, number>>>;
}
