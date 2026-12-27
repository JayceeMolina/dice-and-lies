/**
 * The toast. One player raises a glass; the other can raise theirs or say not now. It is the only emote that needs the
 * other person, so it is a small exchange of its own rather than a gesture. Like every emote it is only for show: it
 * never touches the dice, the cards, the shots or who wins, and the glass that is lifted goes back full and upright.
 * This file is the one list both the page and the server read, so the server can refuse anything that is not on it.
 */
import type { PlayerId } from '../engine/types';

/** What a player can ask for. Only the offering seat can offer or cancel, and only the other seat can accept or decline. */
export type CheerMove = 'offer' | 'cancel' | 'accept' | 'decline';

const MOVES: ReadonlySet<string> = new Set<CheerMove>(['offer', 'cancel', 'accept', 'decline']);
export const isCheerMove = (v: unknown): v is CheerMove => typeof v === 'string' && MOVES.has(v);

/** Where a toast has got to. `declined` is shown for a moment so the one who offered sees the answer. */
export type CheerPhase = 'offer' | 'clink' | 'declined';

/** A toast as both players share it. `n` is different every time, so one after another are told apart. */
export interface CheerState {
  from: PlayerId;
  n: number;
  phase: CheerPhase;
}

/** How long a raised glass waits for an answer before it is put down again. */
export const CHEER_OFFER_MS = 15_000;
/** How long an accepted toast stays on the table: the whole of the clink and putting the glasses back, with room to spare. */
export const CHEER_CLINK_MS = 6_500;
/** How long "not now" is shown. */
export const CHEER_DECLINED_MS = 2_600;
/** Fewest ms between one player's offers, and the most in a minute. They stop a thumb on the button from nagging. */
export const CHEER_GAP_MS = 2_000;
export const CHEER_BURST = 6;
export const CHEER_WINDOW_MS = 60_000;

/**
 * What a client asked for. Only the `move` is read: nothing else a client sends along is looked at, and anything that is
 * not one of the four moves is not understood (`undefined`).
 */
export function cleanCheer(raw: unknown): CheerMove | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const move = (raw as Record<string, unknown>).move;
  return isCheerMove(move) ? move : undefined;
}

/** True for a toast that a state still shows to the player who has to answer it. */
export const awaitsAnswer = (c: CheerState | null, you: PlayerId): c is CheerState => c !== null && c.phase === 'offer' && c.from !== you;

/** The sentence for screen readers, e.g. "Rook raises a glass." The name is the player's own or their opponent's. */
export function cheerSentence(who: string, phase: CheerPhase, yours: boolean): string {
  switch (phase) {
    case 'offer':
      return yours ? 'You raise a glass.' : `${who} raises a glass. Cheer?`;
    case 'clink':
      return 'Cheers! The glasses clink.';
    case 'declined':
      return yours ? `${who} says not now.` : 'You said not now.';
  }
}
