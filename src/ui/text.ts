import type { GameEvent, PlayerId } from '../engine/types';

/** "1 in 5", or "certain" when elimination is guaranteed. */
export function odds(chance: number): string {
  return chance >= 1 ? 'certain' : `1 in ${Math.round(1 / chance)}`;
}

/**
 * The only event the screen turns into words. Fate Roulette is public by design. Everything else a
 * player does stays unreported, because a running log would give away hidden cards, dice and defenses.
 */
export function rouletteNotice(e: GameEvent, you: PlayerId): string | null {
  if (e.type !== 'rouletteSpun') return null;
  const who = e.player === you ? 'You' : 'Opponent';
  const fate = e.eliminated ? (e.player === you ? 'were eliminated' : 'was eliminated') : 'survived';
  return `Fate Roulette (${odds(e.chance)}): ${who} ${fate}.`;
}
