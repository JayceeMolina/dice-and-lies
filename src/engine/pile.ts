import { CARD_DEFS, CARD_NAMES } from './cards';
import type { Rng } from './rng';
import type { CardName } from './types';

/** A fair shuffle (Fisher-Yates). Returns a new array. */
export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Every card a player owns at the start of a match, in a fixed order: each card as many times as it has copies. */
export function fullPile(): CardName[] {
  return CARD_NAMES.flatMap((name) => Array<CardName>(CARD_DEFS[name].copies).fill(name));
}

/** One player's pile, freshly shuffled. Both players have the same cards, each shuffled on their own. */
export function newPile(rng: Rng): CardName[] {
  return shuffle(fullPile(), rng);
}
