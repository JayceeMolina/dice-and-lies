/**
 * Emotes: little gestures one player makes at the other. They are only for show. They never touch the match, so they can
 * change nothing about the dice, the cards or who wins. This file is the one list both the page and the server read, so
 * the server can refuse anything that is not on it.
 */

export type EmoteMood = 'taunt' | 'friendly' | 'neutral';
export type HandName = 'main' | 'off';

export interface EmoteDef {
  /** The name in the wheel. */
  label: string;
  mood: EmoteMood;
  /** The hands it needs. Empty for a gesture of the whole body, which can be made while your hands are busy. */
  hands: readonly HandName[];
  /** How long it lasts in ms, or 0 when it stays until the player lowers it. */
  ms: number;
  /** What a body emote says in its speech bubble. Hand emotes have none. */
  bubble?: string;
  /** Finishes the sentence "<name> ..." for screen readers. */
  line: string;
}

/** The gestures you make by yourself. (The toast needs the other player, so it is not here: see `cheer.ts`.) */
export const EMOTES = {
  finger: { label: 'Finger', mood: 'taunt', hands: ['main'], ms: 0, line: 'shows you the finger' },
  thumbsDown: { label: 'Thumbs down', mood: 'taunt', hands: ['main'], ms: 0, line: 'gives you a thumbs down' },
  beckon: { label: 'Come on', mood: 'taunt', hands: ['main'], ms: 0, line: 'beckons you on' },
  laugh: { label: 'Laugh', mood: 'taunt', hands: [], ms: 2400, bubble: 'HA HA HA', line: 'laughs at you' },
  bored: { label: 'Bored', mood: 'taunt', hands: [], ms: 3400, bubble: 'Zzz...', line: 'is bored of waiting' },
  smoke: { label: 'Smoke', mood: 'neutral', hands: ['main', 'off'], ms: 6400, line: 'lights a cigarette and takes a long drag' },
  sweat: { label: 'Nervous', mood: 'neutral', hands: [], ms: 2600, bubble: 'Uh oh...', line: 'sweats' },
  gg: { label: 'Good game', mood: 'friendly', hands: [], ms: 2400, bubble: 'GG', line: 'says good game' },
  clap: { label: 'Clap', mood: 'friendly', hands: ['main', 'off'], ms: 2400, line: 'claps for you' },
  wave: { label: 'Wave', mood: 'friendly', hands: ['main'], ms: 2800, line: 'waves at you' },
  thumbsUp: { label: 'Thumbs up', mood: 'friendly', hands: ['main'], ms: 0, line: 'gives you a thumbs up' },
} as const satisfies Record<string, EmoteDef>;

export type EmoteId = keyof typeof EMOTES;
export const EMOTE_IDS = Object.keys(EMOTES) as EmoteId[];

/**
 * What the wheel shows: the gestures above and the toast, which is an offer to the other player rather than a gesture,
 * so it is its own thing and can never be sent as an emote.
 */
export type WheelId = EmoteId | 'cheer';

export const TOAST: EmoteDef = { label: 'Cheers', mood: 'friendly', hands: ['main'], ms: 0, line: 'raises a glass' };

/** Clockwise from the top, with the moods grouped: taunts, then the neutral ones, then the friendly ones. */
export const WHEEL: readonly WheelId[] = [
  'finger',
  'thumbsDown',
  'beckon',
  'laugh',
  'bored',
  'smoke',
  'sweat',
  'gg',
  'cheer',
  'clap',
  'wave',
  'thumbsUp',
];

export const wheelDef = (id: WheelId): EmoteDef => (id === 'cheer' ? TOAST : EMOTES[id]);

const KNOWN: ReadonlySet<string> = new Set(EMOTE_IDS);
export const isEmoteId = (v: unknown): v is EmoteId => typeof v === 'string' && KNOWN.has(v);

export const emoteDef = (id: EmoteId): EmoteDef => EMOTES[id];
/** What a body emote says in its bubble. Empty for one made with the hands. */
export const bubbleOf = (id: EmoteId): string => emoteDef(id).bubble ?? '';
export const needsHands = (id: EmoteId): boolean => emoteDef(id).hands.length > 0;
/** True for a gesture that stays until its owner lowers it. */
export const isHeld = (id: EmoteId): boolean => emoteDef(id).ms === 0;

/** An emote as the two players share it. `n` is different every time one is made, so the same gesture twice is seen twice. */
export interface EmoteSlot {
  id: EmoteId;
  n: number;
}

/** Fewest ms between one player's emotes. It stops a thumb on the button from flooding the other player's screen. */
export const EMOTE_GAP_MS = 500;
/** No more than this many in `EMOTE_WINDOW_MS`. */
export const EMOTE_BURST = 8;
export const EMOTE_WINDOW_MS = 20_000;

/**
 * What a client asked for. An emote name starts one, `null` lowers one that is being held, and anything else is not
 * understood (`undefined`). Only the name is read: nothing else a client sends along is looked at.
 */
export function cleanEmote(raw: unknown): EmoteId | null | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const id = (raw as Record<string, unknown>).id;
  if (id === null) return null;
  return isEmoteId(id) ? id : undefined;
}

/** The sentence for screen readers, e.g. "Rook shows you the finger." */
export const emoteSentence = (who: string, id: EmoteId): string => `${who} ${emoteDef(id).line}.`;

/** Which of the two states the wheel shows a gesture in. */
export type EmoteAvailability = 'ready' | 'busy';

/** The emotes can be made right now: gestures of the body always, gestures of the hands only when both hands are free. */
export function emoteAvailable(id: EmoteId, handsFree: boolean): EmoteAvailability {
  return needsHands(id) && !handsFree ? 'busy' : 'ready';
}
