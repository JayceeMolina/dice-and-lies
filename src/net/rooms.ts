import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { SecureRng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { PlayerId, Result } from '../engine/types';
import {
  CHEER_BURST,
  CHEER_CLINK_MS,
  CHEER_DECLINED_MS,
  CHEER_GAP_MS,
  CHEER_OFFER_MS,
  CHEER_WINDOW_MS,
  cleanCheer,
  type CheerState,
} from './cheer';
import { EMOTES, EMOTE_BURST, EMOTE_GAP_MS, EMOTE_WINDOW_MS, cleanEmote, type EmoteSlot } from './emotes';
import { FeedTracker } from './feed';
import {
  ROOM_ALPHABET,
  ROOM_CODE_LENGTH,
  GRACE_MS,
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

/** `gone` is set when the room or the seat does not exist (any more), as opposed to a failure worth trying again. */
export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; error: string; gone?: true };

/** Nobody has to wait forever on a player who walked away. */
export const ROULETTE_STALL_MS = 30_000;
export const NEXT_ROUND_STALL_MS = 45_000;
/** A room nobody is connected to goes away after this long. */
export const EMPTY_ROOM_MS = 10 * 60_000;
export const MAX_ROOM_AGE_MS = 3 * 60 * 60_000;
/** A room still waiting for its second player is closed after this long, so abandoned invitations cannot fill the server. */
export const WAITING_ROOM_MS = 20 * 60_000;
export const DEFAULT_MAX_ROOMS = 100;
export { GRACE_MS };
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
  /** The gesture this player is making, and when it runs out (never, for one they hold up). */
  emote: { slot: EmoteSlot; until: number } | null;
  /** When this player recently started an emote, for the limit on how often they may. */
  emoteTimes: number[];
  /** When this player recently raised a glass, for the limit on how often they may. */
  cheerTimes: number[];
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
  /** How much reconnecting time each seat has left this match. */
  grace: [number, number];
  /** The seat whose clock is standing still, since when, and the timer that gives the time back. */
  hold: { seat: PlayerId; since: number; timer: ReturnType<typeof setTimeout> } | null;
  createdAt: number;
  /** When someone was last connected or did something. */
  lastActive: number;
  /** Counts the emotes made in this room, so each one has a number of its own. */
  emoteCount: number;
  /** The toast going on now, if any, and when it runs out. */
  cheer: { state: CheerState; until: number } | null;
  cheerTimer: ReturnType<typeof setTimeout> | undefined;
  cheerCount: number;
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
    // Rooms nobody is using are cleared out before anyone is turned away.
    if (this.rooms.size >= this.maxRooms) this.sweep();
    if (this.rooms.size >= this.maxRooms) return { ok: false, error: 'The server is full. Try again in a few minutes.' };
    let code = '';
    do code = randomChars(ROOM_CODE_LENGTH, ROOM_ALPHABET);
    while (this.rooms.has(code));
    const token = newToken();
    const now = this.now();
    this.rooms.set(code, {
      code,
      seats: [{ token, profile, sinks: new Set(), emote: null, emoteTimes: [], cheerTimes: [] }, null],
      match: null,
      clock: null,
      tracker: new FeedTracker(),
      ready: [false, false],
      stall: undefined,
      stallKey: '',
      grace: [GRACE_MS, GRACE_MS],
      hold: null,
      createdAt: now,
      lastActive: now,
      emoteCount: 0,
      cheer: null,
      cheerTimer: undefined,
      cheerCount: 0,
    });
    return { ok: true, code, token, seat: 0 };
  }

  join(rawCode: unknown, profile: Profile): Outcome<{ code: string; token: string; seat: PlayerId }> {
    const code = cleanRoomCode(rawCode);
    const room = code ? this.rooms.get(code) : undefined;
    // The same answer for "no such room" and "full", so codes cannot be probed.
    if (!room || room.seats[1]) return { ok: false, error: 'No open game with that code.' };
    const token = newToken();
    room.seats[1] = { token, profile, sinks: new Set(), emote: null, emoteTimes: [], cheerTimes: [] };
    room.lastActive = this.now();
    this.startMatch(room);
    this.broadcast(room);
    return { ok: true, code: room.code, token, seat: 1 };
  }

  // ------------------------------------------------------ connections

  /** Trades a seat token for a one-use ticket to open the live connection with. */
  ticket(rawCode: unknown, token: unknown): Outcome<{ ticket: string }> {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.', gone: true };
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
    this.reviewClock(room);
    this.sendTo(room, seat, sink);
    this.broadcast(room);
    return () => {
      const gone = room.seats[seat];
      gone?.sinks.delete(sink);
      // A gesture held up by someone whose connection dropped is lowered, so it cannot stay up for ever.
      if (gone && gone.sinks.size === 0) {
        gone.emote = null;
        // A glass raised by someone who dropped is put down, so it cannot hang there for ever.
        if (room.cheer?.state.phase === 'offer' && room.cheer.state.from === seat) this.dropCheer(room);
      }
      room.lastActive = this.now();
      if (this.rooms.get(room.code) !== room) return;
      this.reviewClock(room);
      this.broadcast(room);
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

  /**
   * Makes a gesture for this seat, or lowers the one being held (`{ id: null }`). It only ever changes what the other
   * screen shows. Only the name is read from what the client sent, and it has to be on the list.
   */
  emote(rawCode: unknown, token: unknown, raw: unknown): Outcome {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.' };
    const { room, seat } = found;
    if (!room.match || !room.seats[1]) return { ok: false, error: 'Waiting for an opponent to join.' };
    const id = cleanEmote(raw);
    if (id === undefined) return { ok: false, error: 'That emote was not understood.' };
    const mine = room.seats[seat]!;
    const now = this.now();
    if (id === null) {
      if (mine.emote) {
        mine.emote = null;
        this.broadcast(room);
      }
      return { ok: true };
    }
    // Lowering is never limited. Starting one is, so a button held down cannot flood the other screen.
    const recent = mine.emoteTimes.filter((t) => now - t < EMOTE_WINDOW_MS);
    const last = recent[recent.length - 1];
    if (recent.length >= EMOTE_BURST || (last !== undefined && now - last < EMOTE_GAP_MS)) {
      mine.emoteTimes = recent;
      return { ok: false, error: 'Easy on the emotes.' };
    }
    recent.push(now);
    mine.emoteTimes = recent;
    const ms = EMOTES[id].ms;
    mine.emote = { slot: { id, n: ++room.emoteCount }, until: ms === 0 ? Infinity : now + ms };
    room.lastActive = now;
    this.broadcast(room);
    return { ok: true };
  }

  /**
   * The toast: raise a glass (`offer`) and take it down again (`cancel`), or answer someone else's (`accept`, `decline`).
   * Like an emote it only changes what the two screens show. Only the seat that offered can cancel, only the other seat
   * can answer, and only the move name is read from what the client sent.
   */
  cheer(rawCode: unknown, token: unknown, raw: unknown): Outcome {
    const found = this.find(rawCode, token);
    if (!found) return { ok: false, error: 'This game is no longer available.' };
    const { room, seat } = found;
    if (!room.match || !room.seats[1]) return { ok: false, error: 'Waiting for an opponent to join.' };
    const move = cleanCheer(raw);
    if (move === undefined) return { ok: false, error: 'That toast was not understood.' };
    const now = this.now();
    const live = this.cheerOf(room);

    if (move === 'offer') {
      const phase = room.match.state.phase;
      if (phase === 'roulette' || phase === 'matchOver') return { ok: false, error: 'Not while a shot is being poured.' };
      if (live) return { ok: false, error: 'A toast is already going.' };
      const mine = room.seats[seat]!;
      const recent = mine.cheerTimes.filter((t) => now - t < CHEER_WINDOW_MS);
      const last = recent[recent.length - 1];
      if (recent.length >= CHEER_BURST || (last !== undefined && now - last < CHEER_GAP_MS)) {
        mine.cheerTimes = recent;
        return { ok: false, error: 'Easy on the toasts.' };
      }
      recent.push(now);
      mine.cheerTimes = recent;
      this.setCheer(room, { from: seat, n: ++room.cheerCount, phase: 'offer' }, CHEER_OFFER_MS);
      room.lastActive = now;
      this.broadcast(room);
      return { ok: true };
    }

    if (!live || live.phase !== 'offer') return { ok: false, error: 'That toast is over.' };
    if (move === 'cancel') {
      if (live.from !== seat) return { ok: false, error: 'Only the one who raised the glass can put it down.' };
      this.dropCheer(room);
    } else {
      if (live.from === seat) return { ok: false, error: 'Wait for your opponent to answer.' };
      if (move === 'accept') this.setCheer(room, { ...live, phase: 'clink' }, CHEER_CLINK_MS);
      else this.setCheer(room, { ...live, phase: 'declined' }, CHEER_DECLINED_MS);
    }
    room.lastActive = now;
    this.broadcast(room);
    return { ok: true };
  }

  /** The toast that is going on now. One that ran its time is not shown to anyone, whoever joins or reconnects. */
  private cheerOf(room: Room): CheerState | null {
    const c = room.cheer;
    return c && c.until > this.now() ? c.state : null;
  }

  /** Starts (or moves on) the toast, and arranges for everyone to be told when it runs out. */
  private setCheer(room: Room, state: CheerState, ms: number): void {
    clearTimeout(room.cheerTimer);
    room.cheer = { state, until: this.now() + ms };
    const timer = setTimeout(() => {
      if (this.rooms.get(room.code) !== room || !room.cheer || room.cheer.state !== state) return;
      room.cheer = null;
      this.broadcast(room);
    }, ms + 25);
    (timer as { unref?: () => void }).unref?.();
    room.cheerTimer = timer;
  }

  /** Ends the toast with no word to anyone. The caller broadcasts. */
  private dropCheer(room: Room): void {
    clearTimeout(room.cheerTimer);
    room.cheerTimer = undefined;
    room.cheer = null;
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
      } else if (!room.seats[1] && now - room.createdAt > WAITING_ROOM_MS) {
        this.close(room, 'Nobody joined this game in time. Start a new one and share the code again.');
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
    this.releaseHold(room, false);
    room.grace = [GRACE_MS, GRACE_MS];
    room.stallKey = '';
    room.ready = [false, false];
    for (const s of room.seats) if (s) s.emote = null;
    this.dropCheer(room);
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
    this.reviewClock(room);
  }

  private afterChange(room: Room, result: Result | null): void {
    const match = room.match;
    if (!match) return;
    if (result?.ok) room.tracker.absorb(result.events, match.state.round);
    if (match.state.phase === 'matchOver') this.dropCheer(room);
    room.lastActive = this.now();
    room.clock?.sync();
    this.reviewClock(room);
    this.armStall(room);
    this.broadcast(room);
  }

  /** The seat the turn clock is waiting on: whoever must act now, or the defender while an attack waits for an answer. */
  private waitingOn(room: Room): PlayerId | null {
    const s = room.match?.state;
    if (!s || !room.clock || room.clock.remainingMs() === null) return null;
    if (s.phase === 'response' && s.pending) return s.pending.resolved.actor === 0 ? 1 : 0;
    return s.active;
  }

  /**
   * Freezes the turn clock while the player it is waiting on has no connection, and gives it back when they return or
   * their reconnecting time for this match is used up. Call after anything that can change who is connected or whose
   * turn it is.
   */
  private reviewClock(room: Room): void {
    const clock = room.clock;
    if (!clock || !room.seats[1]) return;
    const seat = this.waitingOn(room);
    const away = seat !== null && room.seats[seat]!.sinks.size === 0 && room.grace[seat] > 0;
    if (room.hold && (!away || room.hold.seat !== seat)) this.releaseHold(room, true);
    if (away && !room.hold && seat !== null) {
      clock.setPaused(true);
      const timer = setTimeout(() => {
        // Their reconnecting time ran out: the clock starts again from where it stopped.
        this.releaseHold(room, true);
        room.grace[seat] = 0;
        if (this.rooms.get(room.code) === room) this.broadcast(room);
      }, room.grace[seat]);
      (timer as { unref?: () => void }).unref?.();
      room.hold = { seat, since: this.now(), timer };
    }
  }

  /** Ends a hold on the clock. When `resume` is set the clock runs again; the time used is taken off that seat. */
  private releaseHold(room: Room, resume: boolean): void {
    const hold = room.hold;
    if (!hold) return;
    clearTimeout(hold.timer);
    room.hold = null;
    room.grace[hold.seat] = Math.max(0, room.grace[hold.seat] - (this.now() - hold.since));
    if (resume) room.clock?.setPaused(false);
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
      hold: room.hold ? { seat: room.hold.seat, msLeft: Math.max(0, room.grace[room.hold.seat] - (this.now() - room.hold.since)) } : null,
      peers: [this.peer(room, 0), this.peer(room, 1)],
      ready: [...room.ready],
      emotes: [this.emoteOf(room, 0), this.emoteOf(room, 1)],
      cheer: this.cheerOf(room),
    };
    return { type: 'state', state };
  }

  /** What a seat is gesturing now. A gesture that ran its time is no longer shown to anyone who joins or reconnects. */
  private emoteOf(room: Room, seat: PlayerId): EmoteSlot | null {
    const e = room.seats[seat]?.emote;
    return e && e.until > this.now() ? e.slot : null;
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
    this.dropCheer(room);
    this.releaseHold(room, false);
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
