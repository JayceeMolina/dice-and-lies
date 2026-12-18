import type { CardCategory, CardName } from './types';
import type { Rng } from './rng';

export const CATEGORIES: CardCategory[] = ['manipulation', 'defense', 'prediction', 'sabotage', 'tempo', 'highrisk'];

export interface CardDef {
  name: CardName;
  category: CardCategory;
  /** Draw weight. Rare cards use 0.5, everything else 1. */
  weight: number;
  /** Die-specific defenses must be linked to one of your dice when set. */
  needsLink: boolean;
  /**
   * Offensive cards act on the opponent. They are the only cards the opponent can answer with a
   * face-down defense. Every other card resolves at once and tells the opponent nothing.
   */
  offensive: boolean;
  /** Each player can be dealt this card at most once per match. */
  oncePerMatch: boolean;
  text: string;
}

const def = (
  name: CardName,
  category: CardCategory,
  text: string,
  opts: { weight?: number; needsLink?: boolean; offensive?: boolean; oncePerMatch?: boolean } = {},
): CardDef => ({
  name,
  category,
  text,
  weight: opts.weight ?? 1,
  needsLink: opts.needsLink ?? false,
  offensive: opts.offensive ?? false,
  oncePerMatch: opts.oncePerMatch ?? false,
});

export const CARD_DEFS: Record<CardName, CardDef> = {
  'Loaded Dice': def('Loaded Dice', 'manipulation', 'Set one of your dice to any number.', { weight: 0.5 }),
  Rewind: def('Rewind', 'manipulation', 'Reroll one of your dice.'),
  Swap: def('Swap', 'manipulation', "Exchange one of your dice with one of your opponent's.", { offensive: true }),
  'Dice Shield': def('Dice Shield', 'defense', 'Linked die: block one opposing card from changing it.', { needsLink: true }),
  Lockdown: def('Lockdown', 'defense', 'Linked die: block the card, then nobody can change that die this round.', { needsLink: true }),
  Redirect: def('Redirect', 'defense', 'Linked die: move an effect aimed at it to another of your dice.', { needsLink: true }),
  Nullify: def('Nullify', 'defense', 'Cancel one offensive card your opponent plays.', { weight: 0.5 }),
  Read: def('Read', 'prediction', 'Guess a hidden opposing die. If correct, reduce your distance by 2.', { offensive: true }),
  Peek: def('Peek', 'prediction', 'Pick one of your opponent\'s hidden dice and see it for the rest of the round, even if it changes. You can only ever get one Peek per match.', { oncePerMatch: true }),
  'Double Agent': def('Double Agent', 'prediction', "Name the category of your opponent's next revealed card. If correct, draw 1 card."),
  Fortune: def('Fortune', 'prediction', "Call whether your opponent's final total is above or below the target. If correct, reduce your distance by 1."),
  Curse: def('Curse', 'sabotage', 'Choose an opposing die. It is rerolled.', { offensive: true }),
  Distortion: def('Distortion', 'sabotage', 'Reroll a hidden opposing die. Its owner cannot see the result until the reveal.', { offensive: true }),
  Corruption: def('Corruption', 'sabotage', 'Reroll 2 random opposing dice.', { offensive: true }),
  Jam: def('Jam', 'sabotage', 'Your opponent cannot play Manipulation cards on their next turn.', { offensive: true }),
  Overtime: def('Overtime', 'tempo', 'Gain 1 extra action this turn. The card itself costs no action in the end.', { weight: 0.5 }),
  Stall: def('Stall', 'tempo', 'Your opponent has 1 fewer action on their next turn (minimum 1). Only works when turns have 2 or more actions.', { offensive: true }),
  'All In': def('All In', 'highrisk', "This round's loser counts 2 losses instead of 1. It does not stack.", { offensive: true }),
  'Fate Swap': def('Fate Swap', 'highrisk', 'When the round is scored, you and your opponent trade totals: you are judged on theirs, and they on yours. Two Fate Swaps cancel out. You can only ever get one Fate Swap per match.', { weight: 0.5, offensive: true, oncePerMatch: true }),
  Desperation: def('Desperation', 'highrisk', 'Reroll all your hidden dice. These dice cannot be changed by any effect at the end of the round.'),
  Chaos: def('Chaos', 'highrisk', 'Reroll 1 random die from each player.', { weight: 0.5, offensive: true }),
};

export const CARD_NAMES = Object.keys(CARD_DEFS) as CardName[];

/** Weighted random card name. Duplicates are allowed, except for names in `exclude`. */
export function drawCardName(rng: Rng, exclude: ReadonlySet<CardName> = new Set()): CardName {
  const pool = CARD_NAMES.filter((n) => !exclude.has(n));
  const total = pool.reduce((sum, n) => sum + CARD_DEFS[n].weight, 0);
  let roll = rng.next() * total;
  for (const name of pool) {
    roll -= CARD_DEFS[name].weight;
    if (roll < 0) return name;
  }
  return pool[pool.length - 1];
}
