import type { Rng } from '../engine/rng';
import { EMOTES, type EmoteId, type EmoteMood } from '../net/emotes';

/**
 * The bot's manners. It only ever answers, now and then, and never faster than a person could, so a gesture is not
 * answered by the same gesture at once. It is only for show: nothing here can touch the match.
 */

const ANSWERS: Record<EmoteMood, readonly EmoteId[]> = {
  taunt: ['finger', 'laugh', 'thumbsDown', 'beckon', 'bored'],
  friendly: ['wave', 'thumbsUp', 'gg', 'clap'],
  neutral: [],
};
const CHANCE: Record<EmoteMood, number> = { taunt: 0.4, friendly: 0.55, neutral: 0 };

/** Fewest ms between two of the bot's emotes. */
export const BOT_EMOTE_GAP_MS = 7000;

export interface BotEmote {
  id: EmoteId;
  /** How long to wait before doing it. */
  afterMs: number;
}

/** What the bot does when the player makes `id`: usually nothing. */
export function answerEmote(id: EmoteId, rng: Rng): BotEmote | null {
  const mood = EMOTES[id].mood;
  if (rng.next() >= CHANCE[mood]) return null;
  return { id: rng.pick(ANSWERS[mood]), afterMs: rng.int(1200, 2400) };
}

/** What the bot does after a round: it gloats a little when it won, and winces when it lost. A draw gets nothing. */
export function reactToRound(botWon: boolean | null, rng: Rng): BotEmote | null {
  if (botWon === null || rng.next() >= 0.28) return null;
  const pick = botWon ? rng.pick(['laugh', 'thumbsUp', 'gg'] as const) : rng.pick(['sweat', 'sweat', 'wave'] as const);
  return { id: pick, afterMs: rng.int(1600, 2600) };
}

/** How long the bot holds up a gesture that stays up until it is lowered. */
export const holdFor = (rng: Rng): number => rng.int(2200, 4200);

/** How often the bot says yes to a raised glass. */
export const CHEER_YES_CHANCE = 0.7;
/** The bot never answers a toast sooner than this, so the glass has time to come up first. */
export const CHEER_ANSWER_MIN_MS = 1900;

/** What the bot says to a raised glass, and how long it takes to make up its mind. */
export function answerCheer(rng: Rng, yes: number = CHEER_YES_CHANCE): { accept: boolean; afterMs: number } {
  return { accept: rng.next() < yes, afterMs: rng.int(CHEER_ANSWER_MIN_MS, 3300) };
}

/** After a friendly gesture from you, the bot now and then raises a glass of its own. `afterMs` is the wait before it does. */
export function offerCheer(mood: EmoteMood, rng: Rng): { afterMs: number } | null {
  if (mood !== 'friendly' || rng.next() >= 0.16) return null;
  return { afterMs: rng.int(2000, 3600) };
}
