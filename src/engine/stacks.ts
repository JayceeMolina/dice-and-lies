import { CARD_DEFS, CARD_NAMES, CATEGORIES, stackContents } from './cards';
import type { Rng } from './rng';
import type { Card, CardCategory, CardName, Picks, StackState } from './types';

/** A stack with fewer cards than this is shuffled together with its discards before the next deal. */
export const REFILL_BELOW = 4;

export const blankPicks = (): Picks => ({ manipulation: 0, defense: 0, prediction: 0, sabotage: 0, tempo: 0, highrisk: 0 });

export const picksTotal = (p: Picks): number => CATEGORIES.reduce((n, c) => n + p[c], 0);

/** The shape of a set of cards: how many belong to each category. */
export function shapeOf(cards: readonly Card[]): Picks {
  const shape = blankPicks();
  for (const c of cards) shape[CARD_DEFS[c.name].category] += 1;
  return shape;
}

/** Fisher-Yates shuffle, in place. */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** Six full, shuffled stacks, one per category. */
export function newStacks(rng: Rng): Record<CardCategory, StackState> {
  const stacks = {} as Record<CardCategory, StackState>;
  for (const c of CATEGORIES) stacks[c] = { cards: shuffle(stackContents(c), rng), discard: [] };
  return stacks;
}

/** Shuffles a stack's discards back into it when it is running low. Returns true when it did. */
export function refillIfLow(stack: StackState, rng: Rng): boolean {
  if (stack.cards.length >= REFILL_BELOW || stack.discard.length === 0) return false;
  stack.cards = shuffle([...stack.cards, ...stack.discard], rng);
  stack.discard = [];
  return true;
}

/**
 * The most a player may take from each stack: a third of what is in it (rounded down), and never more than half of
 * their hand, so nobody can build a hand out of one kind of card. When the thirds do not add up to a full hand the
 * fullest stacks open up one card at a time, never past half of the stack, so both players can always get what they
 * asked for and always have enough room.
 */
export function pickLimits(sizes: Record<CardCategory, number>, handSize: number): Picks {
  const half = Math.ceil(handSize / 2);
  const limits = blankPicks();
  let total = 0;
  for (const c of CATEGORIES) {
    limits[c] = Math.min(Math.floor(sizes[c] / 3), half);
    total += limits[c];
  }
  while (total < handSize) {
    let best: CardCategory | null = null;
    let room = 0;
    for (const c of CATEGORIES) {
      const spare = Math.min(Math.floor(sizes[c] / 2), half) - limits[c];
      if (spare > room) {
        best = c;
        room = spare;
      }
    }
    if (best === null) break;
    limits[best] += 1;
    total += 1;
  }
  return limits;
}

/** Null when the choice is allowed, otherwise a sentence saying why not. */
export function checkPicks(picks: unknown, limits: Picks, handSize: number): string | null {
  if (typeof picks !== 'object' || picks === null) return 'Choose how many cards to take from each stack.';
  const p = picks as Record<string, unknown>;
  let total = 0;
  for (const c of CATEGORIES) {
    const n = p[c];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) return 'Each stack needs a whole number of cards, 0 or more.';
    if (n > limits[c]) return `You can take at most ${limits[c]} from that stack.`;
    total += n;
  }
  if (total !== handSize) return `Take exactly ${handSize} cards in all (you have ${total}).`;
  return null;
}

/**
 * A fair random hand: each card comes from a stack with a chance in proportion to what is left in it, within the
 * limits. This is what a player gets for pressing "Surprise me", and for not choosing in time.
 */
export function suggestPicks(sizes: Record<CardCategory, number>, limits: Picks, handSize: number, rng: Rng): Picks {
  const picks = blankPicks();
  for (let i = 0; i < handSize; i++) {
    const open = CATEGORIES.filter((c) => picks[c] < limits[c]);
    if (open.length === 0) break;
    const total = open.reduce((n, c) => n + sizes[c], 0);
    let roll = rng.next() * total;
    let chosen = open[open.length - 1];
    for (const c of open) {
      roll -= sizes[c];
      if (roll < 0) {
        chosen = c;
        break;
      }
    }
    picks[chosen] += 1;
  }
  return picks;
}

/**
 * Last round's mix, made legal for this round: kept within the limits, then trimmed from the biggest pile or topped up
 * (the piles you used most first) until it is exactly a full hand. No luck involved, so a button can offer it.
 */
export function fitPicks(last: Picks, limits: Picks, handSize: number): Picks {
  const picks = blankPicks();
  for (const c of CATEGORIES) picks[c] = Math.max(0, Math.min(Math.floor(last[c]), limits[c]));
  let total = picksTotal(picks);
  while (total > handSize) {
    const biggest = CATEGORIES.reduce((a, c) => (picks[c] > picks[a] ? c : a));
    picks[biggest] -= 1;
    total -= 1;
  }
  const byUse = [...CATEGORIES].sort((a, b) => last[b] - last[a]);
  while (total < handSize) {
    const next = byUse.find((c) => picks[c] < limits[c]);
    if (!next) break;
    picks[next] += 1;
    total += 1;
  }
  return picks;
}

export type Tally = Partial<Record<CardName, number>>;

export const bump = (t: Tally, name: CardName, by = 1): void => {
  t[name] = (t[name] ?? 0) + by;
};

/** Copies of a card that you cannot place: in a stack, or in your opponent's unplayed cards. */
export function unseen(name: CardName, count: { open: Tally; gone: Tally; mine: Tally }): number {
  return Math.max(0, CARD_DEFS[name].copies - (count.gone[name] ?? 0) - (count.open[name] ?? 0) - (count.mine[name] ?? 0));
}

/** What is still in each stack, worked out only from what is public (the copies, the discards and what vanished). */
export function remainingInStacks(count: { open: Tally; gone: Tally; mine: Tally }): Record<CardCategory, Tally> {
  const out = {} as Record<CardCategory, Tally>;
  for (const c of CATEGORIES) out[c] = {};
  for (const name of CARD_NAMES) {
    const n = unseen(name, count);
    if (n > 0) out[CARD_DEFS[name].category][name] = n;
  }
  return out;
}
