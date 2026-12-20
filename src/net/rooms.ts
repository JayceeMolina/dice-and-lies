import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { SecureRng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { PlayerId, Result } from '../engine/types';
import { FeedTracker } from './feed';
import {
  ROOM_ALPHABET,
  ROOM_CODE_LENGTH,
  cleanAction,
  cleanRoomCode,
  type PeerInfo,
  type Profile,
  type ServerMessage,
  type ServerState,
} from './protocol';

/**
 * Two-player rooms. The server is the only place a match lives: players send actions, the server
 * checks them against the rules, and each player only ever receives their own `MatchView`.
 * Nothing here touches the network, so it can be tested without one: the web layer hands in a
 * `Sink` for each open connection.
 */

/** One open connection (a browser listening for updates). */
export interface Sink {
  send(message: string): void;
  close(): void;
}

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Nobody has to wait forever on a player who walked away. */
export const ROULETTE_STALL_MS = 30_000;
export const NEXT_ROUND_STALL_MS = 45_000;
/** A room nobody is connected to goes away after this long. */
export const EMPTY_ROOM_MS = 10 * 60_000;
export const MAX_ROOM_AGE_MS = 3 * 60 * 60_000;
export const DEFAULT_MAX_ROOMS = 100;
/**
 * A browser cannot put a header on a live connection, so the connection is opened with a ticket instead of the seat
 * token. A ticket works once, for a few seconds, and only for the seat it was made for, so a copy of one that ends
 * up in a log is worthless.
 */
export const TICKET_MS = 30_000;
export const MAX_TICKETS = 2000;

interface Seat {
  token: string;
  profile: Profile;
  sinks: Set<Sink>;
}

interface Room {
  code: string;
  seats: [Seat, Seat | null];
  match: Match | null;
  clock: MatchTimer | null;
  tracker: FeedTracker;
  ready: [boolean, boolean];
  stall: ReturnType<typeof setTimeout> | undefined;
  stallKey: string;
  createdAt: number;
  /** When someone was last connected or did something. */
  lastActive: number;
}

export interface RoomsOptions {
  maxRooms?: number;
  now?: () => number;
  /** Makes the match for a room. Online matches use secure randomness; tests can pass a seeded one. */
  newMatch?: () => Match;
}

function randomChars(count: number, alphabet: string): string {
  // Rejection sampling keeps every letter equally likely.
  const limit = 256 - (256 % alphabet.length);
  let out = '';
  while (out.length < count) {
    for (const byte of crypto.getRandomValues(new Uint8Array(count * 2))) {
      if (byte < limit && out.length < count) out += alphabet[byte % alphabet.length];
    }
  }
  return out;
}

const newToken = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Compares two strings in time that does not depend on where they first differ. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export class Rooms {
  private readonly rooms = new Map<string, Room>();
  private readonly tickets = new Map<string, { code: string; seat: PlayerId; expires: number }>();
  private readonly maxRooms: number;
  private readonly now: () => number;
  private readonly makeMatch: () => Match;

  constructor(options: RoomsOptions = {}) {
    this.maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
    this.now = options.now ?? Date.now;
    this.makeMatch = options.newMatch ?? (() => new Match({ rng: new SecureRng() }));
  }

  get count(): number {
    return this.rooms.size;
  }

  // ----------------------------------------------------------- lobby

  create(profile: Profile): Outcome<{ code: string; token: string; seat: PlayerId }> {
    if (this.rooms.size >= this.maxRooms) return { ok: false, error: 'The server is full. Try again in a few minutes.' };
    let code = '';
    do code = randomChars(ROOM_CODE_LENGTH, ROOM_ALPHABET);
    while (this.rooms.has(code));
    const token = newToken();
    const now = this.now();
    this.rooms.set(code, {
      code,
      seats: [{ token, profile, sinks: new Set() }, null],
      match: null,
      clock: null,
      tracker: new FeedTracker(),
      ready: [false, false],
      stall: undefined,
      stallKey: '',
      createdAt: now,
      lastActive: now,
    });
    return { ok: true, code, token, seat: 0 };
  }

  join(rawCode: unknown, profile: Profile): Outcome<{ code: string; token: string; seat: PlayerId }> {
    const code = cleanRoomCode(rawCode);
    const room = code ? this.rooms.get(code) : undefined;
    // The same answer for "no such room" and "full", so codes cannot be probed.
    if (!room || room.seats[1]) return { ok: false, error: 'No open game with that code.' };
    const token = newToken();
    room.seats[1] = { token, profile, sinks: new Set() };
    room.lastActive = this.now();
    this.startMatch(room);
    this.broadcast(room);
    return { ok: true, code: room.code, token, seat: 1 };
  }

  // ------------------------------------------------------ connections

  /** Trades a seat token for a one-use ticket to open the live connection with. */
  ticket(rawCode: unknown, token: unknown): Outcome<{ ticket: string }> {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.' };
    const now = this.now();
    if (this.tickets.size >= MAX_TICKETS) this.dropOldTickets(now);
    if (this.tickets.size >= MAX_TICKETS) return { ok: false, error: 'The server is busy. Try again in a moment.' };
    const ticket = newToken();
    this.tickets.set(ticket, { code: found.room.code, seat: found.seat, expires: now + TICKET_MS });
    return { ok: true, ticket };
  }

  /** Starts listening for the seat a ticket was made for. The ticket is used up whether or not it works. */
  attachTicket(rawTicket: unknown, sink: Sink): (() => void) | null {
    if (typeof rawTicket !== 'string' || rawTicket.length > 64) return null;
    const made = this.tickets.get(rawTicket);
    this.tickets.delete(rawTicket);
    if (!made || made.expires < this.now()) return null;
    const room = this.rooms.get(made.code);
    if (!room?.seats[made.seat]) return null;
    return this.listen(room, made.seat, sink);
  }

  /** Starts listening for a player. Returns a function that stops listening, or null for a bad token. */
  attach(rawCode: unknown, token: unknown, sink: Sink): (() => void) | null {
    const found = this.find(rawCode, token);
    return found ? this.listen(found.room, found.seat, sink) : null;
  }

  private listen(room: Room, seat: PlayerId, sink: Sink): () => void {
    room.seats[seat]!.sinks.add(sink);
    room.lastActive = this.now();
    this.sendTo(room, seat, sink);
    this.broadcast(room);
    return () => {
      room.seats[seat]?.sinks.delete(sink);
      room.lastActive = this.now();
      if (this.rooms.get(room.code) === room) this.broadcast(room);
    };
  }

  // ----------------------------------------------------------- play

  act(rawCode: unknown, token: unknown, rawAction: unknown): Outcome {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.' };
    const { room, seat } = found;
    const match = room.match;
    if (!match) return { ok: false, error: 'Waiting for an opponent to join.' };

    const action = cleanAction(rawAction, seat);
    if (!action) return { ok: false, error: 'That move was not understood.' };

    // Only the player who lost the round takes the shot.
    if (action.type === 'spinRoulette' && match.state.roulette?.player !== seat) {
      return { ok: false, error: 'Only the player who lost the round takes the shot.' };
    }
    const result = match.dispatch(action);
    if (!result.ok) return { ok: false, error: result.error };
    this.afterChange(room, result);
    return { ok: true };
  }

  /** "I am ready for the next round" (or the rematch). The match moves on when both are. */
  ready(rawCode: unknown, token: unknown): Outcome {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.' };
    const { room, seat } = found;
    const phase = room.match?.state.phase;
    if (phase !== 'betweenRounds' && phase !== 'matchOver') return { ok: true };
    room.ready[seat] = true;
    room.lastActive = this.now();
    if (room.ready[0] && room.ready[1]) this.advance(room);
    else this.broadcast(room);
    return { ok: true };
  }

  /** Closes the room for both players. */
  leave(rawCode: unknown, token: unknown): Outcome {
    const found = this.find(rawCode, token);
    if (!found) return { ok: true };
    this.close(found.room, 'Your opponent left the game.');
    return { ok: true };
  }

  /** Removes rooms that nobody is using. Call every so often. */
  sweep(): void {
    const now = this.now();
    this.dropOldTickets(now);
    for (const room of this.rooms.values()) {
      const connected = room.seats.some((s) => s && s.sinks.size > 0);
      if (now - room.createdAt > MAX_ROOM_AGE_MS || (!connected && now - room.lastActive > EMPTY_ROOM_MS)) {
        this.close(room, 'This game has expired.');
      }
    }
  }

  /** Closes everything, for a clean shutdown and for tests. */
  closeAll(): void {
    for (const room of [...this.rooms.values()]) this.close(room, 'The server is stopping.');
  }

  // --------------------------------------------------------- internals

  private dropOldTickets(now: number): void {
    for (const [ticket, made] of this.tickets) if (made.expires < now) this.tickets.delete(ticket);
  }

  private find(rawCode: unknown, token: unknown): { room: Room; seat: PlayerId } | null {
    const code = cleanRoomCode(rawCode);
    const room = code ? this.rooms.get(code) : undefined;
    if (!room || typeof token !== 'string') return null;
    for (const seat of [0, 1] as const) {
      const s = room.seats[seat];
      if (s && sameToken(s.token, token)) return { room, seat };
    }
    return null;
  }

  private startMatch(room: Room): void {
    room.clock?.stop();
    clearTimeout(room.stall);
    room.stallKey = '';
    room.ready = [false, false];
    const match = this.makeMatch();
    room.match = match;
    room.tracker = new FeedTracker(room.tracker.lastShotId);
    room.clock = new MatchTimer(match, (result) => {
      if (result.ok) room.tracker.absorb(result.events, match.state.round);
      this.afterChange(room, null);
    });
    const s = match.state;
    room.tracker.absorb([{ type: 'roundStarted', round: s.round, target: s.target, first: s.firstPlayer }], s.round);
    room.clock.sync();
  }

  private afterChange(room: Room, result: Result | null): void {
    const match = room.match;
    if (!match) return;
    if (result?.ok) room.tracker.absorb(result.events, match.state.round);
    room.lastActive = this.now();
    room.clock?.sync();
    this.armStall(room);
    this.broadcast(room);
  }

  /** Both players are ready: start the next round, or a fresh match after the last one. */
  private advance(room: Room): void {
    const match = room.match;
    if (!match) return;
    room.ready = [false, false];
    if (match.state.phase === 'matchOver') {
      this.startMatch(room);
      this.broadcast(room);
      return;
    }
    const result = match.dispatch({ type: 'nextRound' });
    this.afterChange(room, result);
  }

  /** If a player stops responding on the shot or the next-round screen, the server moves things along. */
  private armStall(room: Room): void {
    const s = room.match?.state;
    const waiting = s && (s.phase === 'roulette' || s.phase === 'betweenRounds');
    const key = waiting ? `${s.round}:${s.phase}` : '';
    if (key === room.stallKey) return;
    clearTimeout(room.stall);
    room.stallKey = key;
    if (!key || !s) return;
    const handle = setTimeout(
      () => {
        room.stall = undefined;
        const match = room.match;
        if (!match) return;
        if (match.state.phase === 'roulette') this.afterChange(room, match.dispatch({ type: 'spinRoulette' }));
        else if (match.state.phase === 'betweenRounds') this.advance(room);
      },
      s.phase === 'roulette' ? ROULETTE_STALL_MS : NEXT_ROUND_STALL_MS,
    );
    (handle as { unref?: () => void }).unref?.();
    room.stall = handle;
  }

  private peer(room: Room, seat: PlayerId): PeerInfo {
    const s = room.seats[seat]!;
    return { ...s.profile, connected: s.sinks.size > 0 };
  }

  private message(room: Room, seat: PlayerId): ServerMessage {
    const match = room.match;
    if (!match || !room.seats[1]) {
      return { type: 'waiting', room: room.code, you: seat, me: this.peer(room, seat) };
    }
    const state: ServerState = {
      room: room.code,
      you: seat,
      view: match.viewFor(seat),
      feed: room.tracker.feed,
      shot: room.tracker.lastShot,
      msLeft: room.clock?.remainingMs() ?? null,
      span: TURN_TIME_MS,
      peers: [this.peer(room, 0), this.peer(room, 1)],
      ready: [...room.ready],
    };
    return { type: 'state', state };
  }

  private sendTo(room: Room, seat: PlayerId, sink: Sink): void {
    try {
      sink.send(JSON.stringify(this.message(room, seat)));
    } catch {
      room.seats[seat]?.sinks.delete(sink);
    }
  }

  private broadcast(room: Room): void {
    for (const seat of [0, 1] as const) {
      const s = room.seats[seat];
      if (!s || s.sinks.size === 0) continue;
      const text = JSON.stringify(this.message(room, seat));
      for (const sink of [...s.sinks]) {
        try {
          sink.send(text);
        } catch {
          s.sinks.delete(sink);
        }
      }
    }
  }

  private close(room: Room, reason: string): void {
    room.clock?.stop();
    clearTimeout(room.stall);
    this.rooms.delete(room.code);
    const text = JSON.stringify({ type: 'closed', reason } satisfies ServerMessage);
    for (const s of room.seats) {
      for (const sink of s?.sinks ?? []) {
        try {
          sink.send(text);
          sink.close();
        } catch {
          // The connection is already gone.
        }
      }
      s?.sinks.clear();
    }
  }
}
