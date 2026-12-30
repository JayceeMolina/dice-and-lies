import type { CardCategory, CardName } from './types';

export const CATEGORIES: CardCategory[] = ['manipulation', 'defense', 'prediction', 'sabotage', 'tempo', 'highrisk'];

export interface CardDef {
  name: CardName;
  category: CardCategory;
  /**
   * How many copies of this card each player has in their own pile. The stronger the card, the fewer copies:
   * only Peek and Fate Swap have a single copy, up to four for the everyday ones.
   */
  copies: number;
  /** Die-specific defenses must be linked to one of your dice when set. */
  needsLink: boolean;
  /**
   * Offensive cards act on the opponent. They are the only cards the opponent can answer with a
   * face-down defense. Every other card resolves at once and tells the opponent nothing.
   */
  offensive: boolean;
  text: string;
}

const def = (
  name: CardName,
  category: CardCategory,
  text: string,
  opts: { copies?: number; needsLink?: boolean; offensive?: boolean } = {},
): CardDef => ({
  name,
  category,
  text,
  copies: opts.copies ?? 2,
  needsLink: opts.needsLink ?? false,
  offensive: opts.offensive ?? false,
});

export const CARD_DEFS: Record<CardName, CardDef> = {
  'Loaded Dice': def('Loaded Dice', 'manipulation', 'Set one of your dice to any number.', { copies: 3 }),
  Rethrow: def('Rethrow', 'manipulation', 'Reroll one of your dice.', { copies: 4 }),
  Swap: def('Swap', 'manipulation', "Exchange one of your dice with one of your opponent's.", { offensive: true, copies: 3 }),
  'Dice Shield': def('Dice Shield', 'defense', 'Linked die: block one opposing card from changing it.', { needsLink: true, copies: 4 }),
  Lockdown: def('Lockdown', 'defense', 'Linked die: block the card, then nobody can change that die this round.', { needsLink: true, copies: 3 }),
  Redirect: def('Redirect', 'defense', 'Linked die: move an effect aimed at it to another of your dice.', { needsLink: true, copies: 4 }),
  Nullify: def('Nullify', 'defense', 'Cancel one offensive card your opponent plays.', { copies: 3 }),
  Read: def('Read', 'prediction', 'Guess a hidden opposing die. If correct, reduce your distance by 2.', { offensive: true, copies: 4 }),
  Peek: def('Peek', 'prediction', 'Pick one of your opponent\'s hidden dice and see it for the rest of the round, even if it changes.', { copies: 1 }),
  'Double Agent': def('Double Agent', 'prediction', "Name the category of your opponent's next revealed card. If correct, draw 1 card.", { copies: 3 }),
  Fortune: def('Fortune', 'prediction', "Call your opponent's final total: above the target, below it, or exactly on it. Right on above or below: your distance drops by 1. Right on exactly: by 3.", { copies: 4 }),
  Curse: def('Curse', 'sabotage', 'Choose an opposing die. It is rerolled.', { offensive: true, copies: 4 }),
  Distortion: def('Distortion', 'sabotage', 'Reroll a hidden opposing die. Its owner cannot see the result until the reveal.', { offensive: true, copies: 3 }),
  Corruption: def('Corruption', 'sabotage', 'Reroll 2 random opposing dice.', { offensive: true, copies: 3 }),
  Jam: def('Jam', 'sabotage', 'Your opponent cannot play or set down any cards on their next turn. Cards they already have face down still work.', { offensive: true, copies: 3 }),
  Overtime: def('Overtime', 'tempo', 'Gain 1 extra action this turn. Playing Overtime itself costs no action.', { copies: 3 }),
  Stall: def('Stall', 'tempo', 'Your opponent has 1 fewer action on their next turn (minimum 1). Only works when turns have 2 or more actions.', { offensive: true, copies: 4 }),
  'All In': def('All In', 'highrisk', "This round's loser counts 2 losses instead of 1, and drinks two shots one after the other. It does not stack.", { offensive: true, copies: 3 }),
  'Fate Swap': def('Fate Swap', 'highrisk', 'When the round is scored, you and your opponent trade totals: you are judged on theirs, and they on yours. Two Fate Swaps cancel out.', { offensive: true, copies: 1 }),
  Desperation: def('Desperation', 'highrisk', 'Reroll all your hidden dice. These dice cannot be changed by any effect at the end of the round. If you play a second Desperation, it rerolls all of your dice, including the one your opponent sees, and locks them again.', { copies: 3 }),
  Chaos: def('Chaos', 'highrisk', 'Reroll 1 random die from each player.', { offensive: true, copies: 3 }),
};

export const CARD_NAMES = Object.keys(CARD_DEFS) as CardName[];

/** Cards in one player's pile at the start of a match. */
export const PILE_SIZE = CARD_NAMES.reduce((n, name) => n + CARD_DEFS[name].copies, 0);
