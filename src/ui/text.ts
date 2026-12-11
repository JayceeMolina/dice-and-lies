import type { CardName, GameEvent, PlayerId } from '../engine/types';

/** "1 in 5", or "certain" when elimination is guaranteed. */
export function odds(chance: number): string {
  return chance >= 1 ? 'certain' : `1 in ${Math.round(1 / chance)}`;
}

/**
 * The only event the screen turns into words. Drink Roulette is public by design. Everything else a
 * player does stays unreported, because a running log would give away hidden cards, dice and defenses.
 */
export function rouletteNotice(e: GameEvent, you: PlayerId): string | null {
  if (e.type !== 'rouletteSpun') return null;
  const who = e.player === you ? 'You' : 'Opponent';
  const fate = e.eliminated
    ? e.player === you ? 'drank the spiked glass and were knocked out' : 'drank the spiked glass and was knocked out'
    : e.player === you ? 'took the shot and survived' : 'took the shot and survived';
  return `Drink Roulette (${odds(e.chance)}): ${who} ${fate}.`;
}

/** One line of "On the table": something both players are allowed to see. */
export interface FeedEntry {
  id: number;
  player: PlayerId;
  kind: 'card' | 'faceDown' | 'pass' | 'reroll' | 'draw';
  /** The card that took effect (kind 'card'). */
  card?: CardName;
  /** The defense that answered it, if one was flipped. */
  answeredBy?: CardName | null;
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
    default:
      return null;
  }
}
