import type { CardName, GameEvent, PlayerId } from '../engine/types';

/** "1 in 5", or "certain" when elimination is guaranteed. */
export function odds(chance: number): string {
  return chance >= 1 ? 'certain' : `1 in ${Math.round(1 / chance)}`;
}

/** One Drink Roulette shot: a check of the player's tolerance. Public by design: both players see the glasses and the result. */
export interface Shot {
  /** Counts up, so the screen can tell a new shot from one it has already animated. */
  id: number;
  player: PlayerId;
  chance: number;
  eliminated: boolean;
  round: number;
}

/**
 * The only game result the screen turns into a sentence. Everything else a player does stays
 * unreported, because a running log would give away hidden cards, dice and defenses.
 */
export function shotNotice(shot: Shot, you: PlayerId): string {
  const who = shot.player === you ? 'You' : 'Opponent';
  const fate = shot.eliminated ? 'took the shot and passed out' : 'took the shot and held it';
  return `Drink Roulette (${odds(shot.chance)}): ${who} ${fate}.`;
}

/** One line of "On the table": something both players are allowed to see. */
export interface FeedEntry {
  id: number;
  player: PlayerId;
  kind: 'card' | 'faceDown' | 'pass' | 'reroll' | 'draw' | 'refresh';
  /** The card that took effect (kind 'card'). */
  card?: CardName;
  /** The defense that answered it, if one was flipped. */
  answeredBy?: CardName | null;
  /** The cards that came back into a pile (kind 'refresh'). */
  cards?: CardName[];
}

export type FeedItem = Omit<FeedEntry, 'id'>;

/**
 * Turns an engine event into something the table may show. Only events that are public by now
 * count. Notably `cardPlayed` is ignored: an attack stays unnamed while its target is still
 * deciding, and `cardResolved` names it afterwards. A missed Double Agent is not shown, since it
 * would rule out a category. Dice, values, guesses, calls and Read results
 * never reach the table.
 */
export function feedItem(e: GameEvent): FeedItem | null {
  switch (e.type) {
    case 'cardResolved':
      return { kind: 'card', player: e.player, card: e.card.name, answeredBy: e.answeredBy?.name ?? null };
    case 'cardSetFaceDown':
      return { kind: 'faceDown', player: e.player };
    case 'passed':
      return { kind: 'pass', player: e.player };
    case 'visibleRerolled':
      return { kind: 'reroll', player: e.player };
    case 'predictionHit':
      return { kind: 'draw', player: e.player };
    case 'pileRefreshed':
      return { kind: 'refresh', player: e.player, cards: e.cards };
    default:
      return null;
  }
}
