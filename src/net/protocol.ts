import { CATEGORIES } from '../engine/cards';
import type { Action, CardParams, MatchView, Picks, PlayerId } from '../engine/types';
import type { FeedEntry, Shot } from '../ui/text';

/**
 * What the browser and the server say to each other. Nothing here contains a secret: a player only
 * ever receives their own `MatchView`, the public feed, and the public profiles of both players.
 * Everything a client sends is checked again on the server, because a client can say anything.
 */

export const AVATAR_COUNT = 8;
export const NAME_MAX = 16;
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 4;
/**
 * When the player the match is waiting on loses their connection, the turn clock stands still for up to this long in
 * total per match, so a dropped signal or a phone that went to sleep does not cost them the turn. After that the clock
 * runs again even if they are still gone, so nobody can stall a game for ever.
 */
export const GRACE_MS = 120_000;

/** Between rounds, a player who has not chosen their cards after this long has a random hand dealt for them. */
export const DEAL_STALL_MS = 45_000;

export interface Profile {
  name: string;
  /** Which of the built-in avatars, from 0 to AVATAR_COUNT - 1. */
  avatar: number;
}

export interface PeerInfo extends Profile {
  connected: boolean;
}

export interface ServerState {
  room: string;
  you: PlayerId;
  view: MatchView;
  feed: FeedEntry[];
  shot: Shot | null;
  msLeft: number | null;
  span: number;
  /**
   * Set while the turn clock stands still for a player who lost their connection: who it is, and how much
   * reconnecting time they have left this match.
   */
  hold: { seat: PlayerId; msLeft: number } | null;
  /** Both players' public profiles, by seat. */
  peers: [PeerInfo, PeerInfo];
  /** Who has pressed "ready" for the next round (or rematch), by seat. */
  ready: [boolean, boolean];
}

export type ServerMessage =
  | { type: 'waiting'; room: string; you: PlayerId; me: PeerInfo }
  | { type: 'state'; state: ServerState }
  | { type: 'closed'; reason: string }
  /** The ticket was spent or too old. Fetch a new one and reconnect. */
  | { type: 'retry' }
  /** Sent every few seconds so the browser can tell a quiet game from a dead connection. */
  | { type: 'ping' };

// ------------------------------------------------------------------ cleaning input

/** A display name with no control, invisible or direction-changing characters, 1 to 16 characters. */
export function cleanName(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const text = raw
    .normalize('NFC')
    .replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '')
    .replace(/\p{Z}/gu, ' ')
    .replace(/ +/g, ' ')
    .trim();
  const letters = Array.from(text).slice(0, NAME_MAX).join('').trim();
  return letters.length > 0 ? letters : null;
}

export function cleanProfile(raw: unknown): Profile | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { name, avatar } = raw as Record<string, unknown>;
  const clean = cleanName(name);
  if (clean === null) return null;
  if (!Number.isInteger(avatar) || (avatar as number) < 0 || (avatar as number) >= AVATAR_COUNT) return null;
  return { name: clean, avatar: avatar as number };
}

export function cleanRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return new RegExp(`^[${ROOM_ALPHABET}]{${ROOM_CODE_LENGTH}}$`).test(code) ? code : null;
}

const int = (v: unknown, min = 0, max = 1000): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null;

function cleanParams(raw: unknown): CardParams | null {
  if (raw === undefined) return {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const out: CardParams = {};
  for (const key of ['die', 'target', 'value', 'guess'] as const) {
    if (input[key] === undefined) continue;
    const n = int(input[key], 0, 20);
    if (n === null) return null;
    out[key] = n;
  }
  if (input.category !== undefined) {
    if (!(CATEGORIES as readonly unknown[]).includes(input.category)) return null;
    out.category = input.category as CardParams['category'];
  }
  if (input.call !== undefined) {
    if (input.call !== 'above' && input.call !== 'below') return null;
    out.call = input.call;
  }
  return out;
}

/**
 * Rebuilds a player's action from scratch, keeping only the fields the engine knows, and stamps it
 * with the seat the server knows them by. A client cannot act for the other player, and cannot send
 * `timeout` or `nextRound`: the server owns the clock and the pace of the match. The server also deals for a player who
 * does not choose their hand in time.
 */
export function cleanAction(raw: unknown, seat: PlayerId): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case 'play':
    case 'flip': {
      const cardId = int(a.cardId);
      const params = cleanParams(a.params);
      if (cardId === null || params === null) return null;
      return { type: a.type, player: seat, cardId, params };
    }
    case 'setFaceDown': {
      const cardId = int(a.cardId);
      if (cardId === null) return null;
      if (a.linkedDie === undefined) return { type: 'setFaceDown', player: seat, cardId };
      const linkedDie = int(a.linkedDie, 0, 20);
      return linkedDie === null ? null : { type: 'setFaceDown', player: seat, cardId, linkedDie };
    }
    case 'reroll': {
      if (!Array.isArray(a.dice) || a.dice.length < 1 || a.dice.length > 10) return null;
      const dice = a.dice.map((d) => int(d, 0, 20));
      return dice.includes(null) ? null : { type: 'reroll', player: seat, dice: dice as number[] };
    }
    case 'pass':
      return { type: 'pass', player: seat };
    case 'respond': {
      const out: Extract<Action, { type: 'respond' }> = { type: 'respond', player: seat };
      if (a.use !== undefined) {
        const use = int(a.use);
        if (use === null) return null;
        out.use = use;
      }
      if (a.redirectTo !== undefined) {
        const to = int(a.redirectTo, 0, 20);
        if (to === null) return null;
        out.redirectTo = to;
      }
      return out;
    }
    case 'spinRoulette':
      return { type: 'spinRoulette' };
    case 'chooseHand': {
      // Rebuilt from the six known categories only, each a small whole number. The engine checks the limits.
      if (typeof a.picks !== 'object' || a.picks === null || Array.isArray(a.picks)) return null;
      const input = a.picks as Record<string, unknown>;
      const picks = {} as Picks;
      for (const c of CATEGORIES) {
        const n = int(input[c], 0, 20);
        if (n === null) return null;
        picks[c] = n;
      }
      return { type: 'chooseHand', player: seat, picks };
    }
    default:
      return null;
  }
}
