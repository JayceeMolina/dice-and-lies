import { CARD_DEFS } from '../engine/cards';
import { FORTUNE_REWARD } from '../engine/config';
import type { Call, Card, CardName, GameEvent, PlayerId } from '../engine/types';
import { CATEGORY_LABELS } from './cardInputs';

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
  /** How many glasses the loser drinks, one after the other: 2 after All In, otherwise 1. */
  drinks: number;
  round: number;
}

/** The number of drinks in a shot, always 1 or 2, whatever a screen was sent. */
export function drinksOf(shot: { drinks?: number }): number {
  return shot.drinks === 2 ? 2 : 1;
}

/**
 * The only game result the screen turns into a sentence. Everything else a player does stays
 * unreported, because a running log would give away hidden cards, dice and defenses.
 */
export function shotNotice(shot: Shot, you: PlayerId): string {
  const who = shot.player === you ? 'You' : 'Opponent';
  const two = drinksOf(shot) === 2;
  const fate = shot.eliminated
    ? two ? 'took two shots and passed out on the second' : 'took the shot and passed out'
    : two ? 'took two shots and held them' : 'took the shot and held it';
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
 * never reach the table. Those are for the player who made the call, who gets them through their own
 * view (`callNote` below), and for both players once the round is scored.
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

/** How a call looks on screen: `wait` is still undecided, `blocked` and `none` changed nothing. */
export type CallTone = 'wait' | 'hit' | 'miss' | 'blocked';

export interface CallNote {
  tone: CallTone;
  /** A few words: what the call was and how it went. */
  title: string;
  /** What exactly happened, in a sentence. */
  detail: string;
  /** The same in a few words, for the caption over the 3D table. */
  short: string;
}

const lower = (s: string) => s.toLowerCase();

/**
 * Says in words how a Read, Double Agent or Fortune call stands. Dice are counted from 1 here, the same as everywhere
 * on screen. `target` is the round's target number. `whose` is `them` only for the opponent's calls in the round-end
 * panel, where both players see every call; during the round you only ever get your own.
 */
export function callNote(call: Call, target: number, whose: 'you' | 'them' = 'you'): CallNote {
  const mine = whose === 'you';
  switch (call.card) {
    case 'Read': {
      const die = mine ? `Their die ${call.target + 1}` : `Your die ${call.target + 1}`;
      if (call.outcome === 'hit') {
        return mine
          ? { tone: 'hit', title: 'Read hit', detail: `${die} is ${call.guess}. Your distance drops by 2.`, short: `Read hit: die ${call.target + 1} is ${call.guess}` }
          : { tone: 'hit', title: 'Read hit', detail: `${die} was ${call.guess}. Their distance dropped by 2.`, short: `Read hit: die ${call.target + 1} was ${call.guess}` };
      }
      if (call.outcome === 'miss') {
        return { tone: 'miss', title: 'Read missed', detail: `${die} ${mine ? 'is' : 'was'} not ${call.guess}.`, short: `Read missed: die ${call.target + 1} is not ${call.guess}` };
      }
      return { tone: 'blocked', title: 'Read blocked', detail: mine ? 'They cancelled it, so you learned nothing.' : 'You cancelled it.', short: 'Read blocked' };
    }
    case 'Double Agent': {
      const wanted = lower(CATEGORY_LABELS[call.category]);
      if (call.outcome === 'pending') {
        return { tone: 'wait', title: 'Double Agent waiting', detail: `Looking for a ${wanted} card. Their next card settles it.`, short: 'Double Agent waiting' };
      }
      if (call.outcome === 'expired' || call.shown === null) {
        return {
          tone: 'blocked',
          title: 'Double Agent unused',
          detail: mine ? 'They showed no card afterwards, so it never settled.' : 'You showed no card afterwards, so it never settled.',
          short: 'Double Agent unused',
        };
      }
      const got = lower(CATEGORY_LABELS[CARD_DEFS[call.shown].category]);
      const who = mine ? 'They' : 'You';
      if (call.outcome === 'hit') {
        return { tone: 'hit', title: 'Double Agent hit', detail: `${who} showed ${call.shown}, a ${got} card. ${mine ? 'You' : 'They'} drew a card.`, short: 'Double Agent hit: draw a card' };
      }
      return { tone: 'miss', title: 'Double Agent missed', detail: `${who} showed ${call.shown}, a ${got} card, not ${wanted}.`, short: `Double Agent missed: ${call.shown} is ${got}` };
    }
    case 'Fortune': {
      const wanted = call.call === 'exact' ? 'exactly on the target' : `${call.call} the target`;
      if (call.outcome === 'pending') {
        return { tone: 'wait', title: 'Fortune waiting', detail: `You called ${wanted}. It is settled when the round is scored.`, short: 'Fortune waiting' };
      }
      const total = call.oppTotal ?? 0;
      const where = total > target ? 'above' : total < target ? 'below' : 'on';
      const counted = `${mine ? 'Their' : 'Your'} total counted as ${total}, ${where === 'on' ? 'on the target' : `${where} the target`}.`;
      const drop = FORTUNE_REWARD[call.call];
      return call.outcome === 'hit'
        ? { tone: 'hit', title: 'Fortune hit', detail: `${counted} ${mine ? 'Your' : 'Their'} distance ${mine ? 'drops' : 'dropped'} by ${drop}.`, short: `Fortune hit: their total is ${total}` }
        : { tone: 'miss', title: 'Fortune missed', detail: `${counted} ${mine ? 'You' : 'They'} called ${call.call === 'exact' ? wanted : call.call}.`, short: `Fortune missed: their total is ${total}` };
    }
  }
}

/** Which calls just changed since the last screen: new ones that were settled at once, and waiting ones that got settled. */
export function settledCalls(before: ReadonlyMap<string, string>, key: (i: number) => string, calls: readonly Call[]): number[] {
  const out: number[] = [];
  calls.forEach((c, i) => {
    const was = before.get(key(i));
    if (c.outcome !== 'pending' && was !== c.outcome) out.push(i);
  });
  return out;
}

/**
 * What the round-result panel says about the cards left face down when the round was scored. `revealed` is by seat, and
 * `you` is the seat reading it. Face-down cards that were never played go back to their owner's hand; a Fortune set face
 * down took effect when the round was scored, so it is used up instead.
 */
export function faceDownNote(revealed: readonly [Card[], Card[]], you: PlayerId): string {
  const names = (cards: Card[]) => (cards.length > 0 ? cards.map((c) => c.name).join(', ') : 'nothing');
  const mine = revealed[you];
  const theirs = revealed[you === 0 ? 1 : 0];
  if (mine.length === 0 && theirs.length === 0) return 'Nothing was left face down.';
  const spent = [...mine, ...theirs].some((c) => c.name === 'Fortune');
  return (
    `Left face down: you had ${names(mine)}; your opponent had ${names(theirs)}. ` +
    `Cards not played go back to their owner's hand for the next round${spent ? ', except a Fortune, which was used up when the round was scored' : ''}.`
  );
}
