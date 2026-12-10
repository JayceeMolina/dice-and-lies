import type { DieRef, GameEvent, PlayerId } from '../engine/types';

/** "1 in 5", or "certain" when elimination is guaranteed. */
export function odds(chance: number): string {
  return chance >= 1 ? 'certain' : `1 in ${Math.round(1 / chance)}`;
}

/** Plain-language line for the "What happened" list, or null for events the screen already shows. */
export function describeEvent(e: GameEvent, you: PlayerId): string | null {
  const who = (p: PlayerId) => (p === you ? 'You' : 'Opponent');
  const dice = (refs: DieRef[]) =>
    refs.map((r) => `${r.player === you ? 'your' : 'their'} die ${r.die + 1}`).join(', ');

  switch (e.type) {
    case 'roundStarted':
      return `Round ${e.round} begins. Target ${e.target}. ${e.first === you ? 'You go' : 'Opponent goes'} first.`;
    case 'turnCapReached':
      return 'Turn limit reached. The round ends.';
    case 'cardPlayed':
      return `${who(e.player)} ${e.flipped ? 'flipped' : 'played'} ${e.card.name}.`;
    case 'cardSetFaceDown':
      return `${who(e.player)} set a card face down.`;
    case 'passed':
      return `${who(e.player)} passed.`;
    case 'defenseUsed':
      return `${who(e.player)} revealed ${e.card.name}.`;
    case 'defenseHeld':
      return `${who(e.player)} let it through.`;
    case 'cardCancelled':
      return `${e.card.name} was cancelled.`;
    case 'diceChanged':
      return `Changed: ${dice(e.refs)}.`;
    case 'effectBlocked':
      return `Blocked: ${dice(e.refs)}.`;
    case 'readResult':
      return `${who(e.player)} guessed a hidden die: ${e.correct ? 'right' : 'wrong'}.`;
    case 'predictionHit':
      return `${who(e.player)} predicted right and drew a card.`;
    case 'predictionMissed':
      return `${who(e.player)} predicted wrong.`;
    case 'roundEnded': {
      const r = e.result;
      const them: PlayerId = you === 0 ? 1 : 0;
      const outcome = r.winner === null ? 'Tie.' : `${who(r.winner)} won the round.`;
      return `Round over. You finished ${r.finalDistances[you]} away, opponent ${r.finalDistances[them]} away. ${outcome}`;
    }
    case 'rouletteSpun': {
      const fate = e.eliminated ? (e.player === you ? 'were eliminated' : 'was eliminated') : 'survived';
      return `Fate Roulette (${odds(e.chance)}): ${who(e.player)} ${fate}.`;
    }
    case 'matchOver':
      return `${who(e.winner)} won the match.`;
    default:
      return null;
  }
}
