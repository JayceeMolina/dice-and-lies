/** One clock per turn. It refreshes at the start of every turn. */
export const TURN_TIME_MS = 90_000;
export const DIE_SIDES = 6;

/**
 * A card you play is out of your pile for the rest of that round and the next two, and comes back when the third
 * round after it starts. Played in round 2, it is back in your pile for round 5.
 */
export const REFRESH_AFTER_ROUNDS = 3;

export interface RoundConfig {
  dice: number;
  targetMin: number;
  targetMax: number;
  /** Cards dealt at the start of the round. */
  cards: number;
  /** Actions each player gets per turn. */
  actions: number;
  /** Hard cap: once both players have taken this many turns, the round ends by itself. */
  turnCap: number;
}

export function roundConfig(round: number): RoundConfig {
  if (round <= 2) return { dice: 3, targetMin: 7, targetMax: 14, cards: 4, actions: 1, turnCap: 5 };
  if (round <= 4) return { dice: 4, targetMin: 10, targetMax: 18, cards: 6, actions: 2, turnCap: 6 };
  return { dice: 5, targetMin: 13, targetMax: 22, cards: 8, actions: 3, turnCap: 7 };
}

/** How many shot glasses a player has. Six losses is one too many, and the sixth glass is certain. */
export const GLASS_COUNT = 6;

/** Elimination chance after the given number of losses: 1/6, 1/5, 1/4, 1/3, 1/2, then certain. */
export function lossesToChance(losses: number): number {
  if (losses >= GLASS_COUNT) return 1;
  return 1 / (7 - Math.max(1, losses));
}

/**
 * How much a correct Fortune takes off your distance. Above or below the target happens about as often as not, so it is
 * worth 1. Landing exactly on it happens about one time in ten, and it is the call that saves you when your opponent
 * could not be beaten, so it is worth 3.
 */
export const FORTUNE_REWARD = { above: 1, below: 1, exact: 3 } as const;
