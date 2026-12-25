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
