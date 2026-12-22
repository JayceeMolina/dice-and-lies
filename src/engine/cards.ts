import type { CardCategory, CardName } from './types';

export const CATEGORIES: CardCategory[] = ['manipulation', 'defense', 'prediction', 'sabotage', 'tempo', 'highrisk'];

export interface CardDef {
  name: CardName;
  category: CardCategory;
  /**
   * How many copies of this card exist in the match. Every copy sits in its category's stack, so a player who
   * keeps count knows how many can still turn up.
   */
  copies: number;
  /** Die-specific defenses must be linked to one of your dice when set. */
  needsLink: boolean;
  /**
   * Offensive cards act on the opponent. They are the only cards the opponent can answer with a
   * face-down defense. Every other card resolves at once and tells the opponent nothing.
   */
  offensive: boolean;
  /** Once played, a card that vanishes is gone for the rest of the match instead of returning to its stack. */
  vanishes: boolean;
  text: string;
}

const def = (
  name: CardName,
  category: CardCategory,
  text: string,
  opts: { copies?: number; needsLink?: boolean; offensive?: boolean; vanishes?: boolean } = {},
): CardDef => ({
  name,
  category,
  text,
  copies: opts.copies ?? 2,
  needsLink: opts.needsLink ?? false,
  offensive: opts.offensive ?? false,
  vanishes: opts.vanishes ?? false,
});

export const CARD_DEFS: Record<CardName, CardDef> = {
  'Loaded Dice': def('Loaded Dice', 'manipulation', 'Set one of your dice to any number.', { copies: 1 }),
  Rethrow: def('Rethrow', 'manipulation', 'Reroll one of your dice.'),
  Swap: def('Swap', 'manipulation', "Exchange one of your dice with one of your opponent's.", { offensive: true }),
  'Dice Shield': def('Dice Shield', 'defense', 'Linked die: block one opposing card from changing it.', { needsLink: true }),
  Lockdown: def('Lockdown', 'defense', 'Linked die: block the card, then nobody can change that die this round.', { needsLink: true }),
  Redirect: def('Redirect', 'defense', 'Linked die: move an effect aimed at it to another of your dice.', { needsLink: true }),
  Nullify: def('Nullify', 'defense', 'Cancel one offensive card your opponent plays.', { copies: 1 }),
  Read: def('Read', 'prediction', 'Guess a hidden opposing die. If correct, reduce your distance by 2.', { offensive: true }),
  Peek: def('Peek', 'prediction', "Pick one of your opponent's hidden dice and see it for the rest of the round, even if it changes.", { vanishes: true }),
  'Double Agent': def('Double Agent', 'prediction', "Name the category of your opponent's next revealed card. If correct, draw 1 card from that category's stack."),
  Fortune: def('Fortune', 'prediction', "Call whether your opponent's final total is above or below the target. If correct, reduce your distance by 1."),
  Curse: def('Curse', 'sabotage', 'Choose an opposing die. It is rerolled.', { offensive: true }),
  Distortion: def('Distortion', 'sabotage', 'Reroll a hidden opposing die. Its owner cannot see the result until the reveal.', { offensive: true }),
  Corruption: def('Corruption', 'sabotage', 'Reroll 2 random opposing dice.', { offensive: true }),
  Jam: def('Jam', 'sabotage', 'Your opponent cannot play or set down any cards on their next turn. Cards they already have face down still work.', { offensive: true, vanishes: true }),
  Overtime: def('Overtime', 'tempo', 'Gain 1 extra action this turn. Playing Overtime itself costs no action.', { copies: 1 }),
  Stall: def('Stall', 'tempo', 'Your opponent has 1 fewer action on their next turn (minimum 1). Only works when turns have 2 or more actions.', { offensive: true }),
  'All In': def('All In', 'highrisk', "This round's loser counts 2 losses instead of 1. It does not stack.", { offensive: true }),
  'Fate Swap': def('Fate Swap', 'highrisk', 'When the round is scored, you and your opponent trade totals: you are judged on theirs, and they on yours. Two Fate Swaps cancel out.', { offensive: true, vanishes: true }),
  Desperation: def('Desperation', 'highrisk', 'Reroll all your hidden dice. These dice cannot be changed by any effect at the end of the round. If you play a second Desperation, it rerolls all of your dice, including the one your opponent sees, and locks them again.'),
  Chaos: def('Chaos', 'highrisk', 'Reroll 1 random die from each player.', { copies: 1, offensive: true }),
};

export const CARD_NAMES = Object.keys(CARD_DEFS) as CardName[];

/** Every card of one category as it sits in a full stack: each name repeated for its copies. */
export function stackContents(category: CardCategory): CardName[] {
  return CARD_NAMES.filter((n) => CARD_DEFS[n].category === category).flatMap((n) => Array<CardName>(CARD_DEFS[n].copies).fill(n));
}
