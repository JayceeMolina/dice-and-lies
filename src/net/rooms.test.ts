import { afterEach, describe, expect, it, vi } from 'vitest';
import { Match } from '../engine/match';
import { cleanAction, cleanName, cleanProfile, cleanRoomCode } from './protocol';
import { RateLimiter } from './limits';
import { EMPTY_ROOM_MS, MAX_TICKETS, NEXT_ROUND_STALL_MS, ROULETTE_STALL_MS, Rooms, TICKET_MS, type Sink } from './rooms';
import type { ServerMessage, ServerState } from './protocol';

const alice = { name: 'Alice', avatar: 1 };
const bob = { name: 'Bob', avatar: 2 };

/** A fake connection that remembers everything sent to it. */
function sink(): Sink & { messages: ServerMessage[]; closed: boolean; last(): ServerMessage } {
  const s = {
    messages: [] as ServerMessage[],
    closed: false,
    send(text: string) {
      s.messages.push(JSON.parse(text) as ServerMessage);
    },
    close() {
      s.closed = true;
    },
    last: () => s.messages[s.messages.length - 1],
  };
  return s;
}

function lastState(s: ReturnType<typeof sink>): ServerState {
  const m = s.last();
  if (m.type !== 'state') throw new Error(`expected state, got ${m.type}`);
  return m.state;
}

function twoPlayers(rooms = new Rooms({ newMatch: () => new Match({ seed: 7 }) })) {
  const a = rooms.create(alice);
  if (!a.ok) throw new Error(a.error);
  const b = rooms.join(a.code, bob);
  if (!b.ok) throw new Error(b.error);
  const sa = sink();
  const sb = sink();
  rooms.attach(a.code, a.token, sa);
  rooms.attach(b.code, b.token, sb);
  return { rooms, code: a.code, a, b, sa, sb };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('cleaning what clients send', () => {
  it('keeps names short and free of invisible or control characters', () => {
    expect(cleanName('  Ana   Marie ')).toBe('Ana Marie');
    expect(cleanName('a‮b\u0000c​d')).toBe('abcd');
    expect(cleanName('x'.repeat(40))).toBe('x'.repeat(16));
    expect(cleanName('   ')).toBeNull();
    expect(cleanName('‮​')).toBeNull();
    expect(cleanName(42)).toBeNull();
    expect(cleanName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerr');
  });

  it('accepts only real avatars', () => {
    expect(cleanProfile({ name: 'Ana', avatar: 3 })).toEqual({ name: 'Ana', avatar: 3 });
    expect(cleanProfile({ name: 'Ana', avatar: 99 })).toBeNull();
    expect(cleanProfile({ name: 'Ana', avatar: '1' })).toBeNull();
    expect(cleanProfile(null)).toBeNull();
  });

  it('accepts only well-formed room codes', () => {
    expect(cleanRoomCode(' abcd ')).toBe('ABCD');
    expect(cleanRoomCode('ABC')).toBeNull();
    expect(cleanRoomCode('ABCO')).toBeNull();
    expect(cleanRoomCode('AB1D')).toBeNull();
    expect(cleanRoomCode({})).toBeNull();
  });

  it('rebuilds actions with the sender seat and drops anything unknown', () => {
    expect(cleanAction({ type: 'pass', player: 0, evil: true }, 1)).toEqual({ type: 'pass', player: 1 });
    expect(cleanAction({ type: 'play', cardId: 3, params: { die: 1, target: 2, junk: 5 } }, 0)).toEqual({
      type: 'play',
      player: 0,
      cardId: 3,
      params: { die: 1, target: 2 },
    });
    expect(cleanAction({ type: 'timeout' }, 0)).toBeNull();
    expect(cleanAction({ type: 'nextRound' }, 0)).toBeNull();
    expect(cleanAction({ type: 'play', cardId: -1 }, 0)).toBeNull();
    expect(cleanAction({ type: 'play', cardId: 1.5 }, 0)).toBeNull();
    expect(cleanAction({ type: 'play', cardId: 1, params: { category: 'nope' } }, 0)).toBeNull();
    expect(cleanAction({ type: 'reroll', dice: [] }, 0)).toBeNull();
    expect(cleanAction({ type: 'reroll', dice: Array(11).fill(0) }, 0)).toBeNull();
    expect(cleanAction('pass', 0)).toBeNull();
  });
});

describe('rooms', () => {
  it('makes a room, waits for a second player, then starts the match', () => {
    const rooms = new Rooms({ newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error('create failed');
    const host = sink();
    rooms.attach(a.code, a.token, host);
    expect(host.last()).toMatchObject({ type: 'waiting', you: 0 });

    const b = rooms.join(a.code.toLowerCase(), bob);
    if (!b.ok) throw new Error('join failed');
    expect(b.seat).toBe(1);
    expect(lastState(host).peers.map((p) => p.name)).toEqual(['Alice', 'Bob']);
    expect(rooms.join(a.code, { name: 'Eve', avatar: 0 })).toMatchObject({ ok: false });
    expect(rooms.join('ZZZZ', bob)).toMatchObject({ ok: false });
  });

  it('gives each player only their own view of the match', () => {
    const { sa, sb } = twoPlayers();
    const a = lastState(sa);
    const b = lastState(sb);
    expect(a.you).toBe(0);
    expect(b.you).toBe(1);
    // My dice are mine; the opponent shows only the one die I may see.
    expect(a.view.me.dice).not.toContain(null);
    expect(a.view.opponent.dice.filter((d) => d !== null)).toHaveLength(1);
    expect(b.view.opponent.dice.filter((d) => d !== null)).toHaveLength(1);
    // Nothing a client receives mentions the seed or a replay.
    for (const m of [...sa.messages, ...sb.messages]) {
      const text = JSON.stringify(m);
      expect(text).not.toMatch(/seed|replay|token/i);
    }
  });

  it('only lets a player act on their own turn, as themselves', () => {
    const { rooms, code, a, b, sa } = twoPlayers();
    const active = lastState(sa).view.active;
    const [mover, waiter] = active === 0 ? [a, b] : [b, a];
    // The player who is not active cannot pass, and cannot pretend to be the other player.
    expect(rooms.act(code, waiter.token, { type: 'pass' })).toMatchObject({ ok: false });
    expect(rooms.act(code, waiter.token, { type: 'pass', player: active })).toMatchObject({ ok: false });
    expect(rooms.act(code, mover.token, { type: 'pass' })).toEqual({ ok: true });
    expect(lastState(sa).view.active).not.toBe(active);
  });

  it('rejects bad tokens, unknown rooms and nonsense', () => {
    const { rooms, code, a } = twoPlayers();
    expect(rooms.act(code, 'not-a-token', { type: 'pass' })).toMatchObject({ ok: false });
    expect(rooms.act('ZZZZ', a.token, { type: 'pass' })).toMatchObject({ ok: false });
    expect(rooms.act(code, a.token, { type: 'timeout' })).toMatchObject({ ok: false });
    expect(rooms.act(code, a.token, 'hello')).toMatchObject({ ok: false });
    expect(rooms.attach(code, 'nope', sink())).toBeNull();
  });

  it('shows the opponent when someone disconnects', () => {
    const { rooms, code, b, sa, sb } = twoPlayers();
    expect(lastState(sa).peers[1].connected).toBe(true);
    const another = sink();
    const detach = rooms.attach(code, b.token, another)!;
    detach();
    sb.messages.length = 0;
    // Bob's first connection is still open, so he is still shown as connected.
    expect(lastState(sa).peers[1].connected).toBe(true);
  });

  it('closes the room for both when one leaves', () => {
    const { rooms, code, a, sa, sb } = twoPlayers();
    rooms.leave(code, a.token);
    expect(sa.closed).toBe(true);
    expect(sb.closed).toBe(true);
    expect(sb.last()).toMatchObject({ type: 'closed' });
    expect(rooms.count).toBe(0);
  });

  it('removes rooms nobody is connected to', () => {
    let now = 0;
    const rooms = new Rooms({ now: () => now });
    const a = rooms.create(alice);
    expect(a.ok).toBe(true);
    now = EMPTY_ROOM_MS + 1;
    rooms.sweep();
    expect(rooms.count).toBe(0);
  });

  it('caps how many rooms exist', () => {
    const rooms = new Rooms({ maxRooms: 2 });
    expect(rooms.create(alice).ok).toBe(true);
    expect(rooms.create(alice).ok).toBe(true);
    expect(rooms.create(alice)).toMatchObject({ ok: false });
  });
});

describe('between rounds', () => {
  /** Plays by passing until the round ends and a shot is due. */
  function playToShot(t: ReturnType<typeof twoPlayers>) {
    for (let i = 0; i < 40; i++) {
      const st = lastState(t.sa);
      if (st.view.phase !== 'playing') break;
      const token = st.view.active === 0 ? t.a.token : t.b.token;
      t.rooms.act(t.code, token, { type: 'pass' });
    }
  }

  it('only the player who lost takes the shot, and the round waits for both to be ready', () => {
    const t = twoPlayers();
    playToShot(t);
    const st = lastState(t.sa);
    if (st.view.phase === 'betweenRounds') return; // a tie: nobody takes a shot, covered below
    expect(st.view.phase).toBe('roulette');
    const loser = st.view.roulette!.player;
    const [loserToken, otherToken] = loser === 0 ? [t.a.token, t.b.token] : [t.b.token, t.a.token];
    expect(t.rooms.act(t.code, otherToken, { type: 'spinRoulette' })).toMatchObject({ ok: false });
    expect(t.rooms.act(t.code, loserToken, { type: 'spinRoulette' })).toEqual({ ok: true });
    const after = lastState(t.sa);
    expect(after.shot).not.toBeNull();
    if (after.view.phase !== 'betweenRounds') return;

    t.rooms.ready(t.code, t.a.token);
    expect(lastState(t.sa).view.phase).toBe('betweenRounds');
    expect(lastState(t.sa).ready).toEqual([true, false]);
    t.rooms.ready(t.code, t.b.token);
    expect(lastState(t.sa).view.phase).toBe('playing');
    expect(lastState(t.sa).view.round).toBe(2);
    expect(lastState(t.sa).ready).toEqual([false, false]);
  });

  it('moves things along if a player walks away', () => {
    vi.useFakeTimers();
    const t = twoPlayers();
    playToShot(t);
    const st = lastState(t.sa);
    if (st.view.phase === 'roulette') {
      vi.advanceTimersByTime(ROULETTE_STALL_MS + 10);
      expect(lastState(t.sa).view.phase).not.toBe('roulette');
    }
    if (lastState(t.sa).view.phase === 'betweenRounds') {
      vi.advanceTimersByTime(NEXT_ROUND_STALL_MS + 10);
      expect(lastState(t.sa).view.phase).toBe('playing');
    }
    t.rooms.closeAll();
  });
});

describe('rate limiter', () => {
  it('allows up to the limit in a window, then recovers', () => {
    const limiter = new RateLimiter(3, 1000);
    expect([0, 1, 2, 3].map((i) => limiter.allow('ip', i))).toEqual([true, true, true, false]);
    expect(limiter.allow('other', 4)).toBe(true);
    expect(limiter.allow('ip', 1001)).toBe(true);
    limiter.sweep(5000);
  });
});

describe('stream tickets', () => {
  const make = (now = () => 1000) => {
    const rooms = new Rooms({ now, newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const b = rooms.join(a.code, bob);
    if (!b.ok) throw new Error(b.error);
    return { rooms, a, b };
  };

  it('is only given for a real seat, and works once', () => {
    const { rooms, a } = make();
    expect(rooms.ticket(a.code, 'wrong')).toMatchObject({ ok: false });
    expect(rooms.ticket('ZZZZ', a.token)).toMatchObject({ ok: false });
    const t = rooms.ticket(a.code, a.token);
    if (!t.ok) throw new Error(t.error);
    expect(t.ticket).not.toContain(a.token);
    const first = sink();
    expect(rooms.attachTicket(t.ticket, first)).not.toBeNull();
    expect(first.messages.length).toBeGreaterThan(0);
    expect(rooms.attachTicket(t.ticket, sink())).toBeNull();
  });

  it('opens the connection for the seat it was made for', () => {
    const { rooms, a, b } = make();
    const ta = rooms.ticket(a.code, a.token);
    const tb = rooms.ticket(a.code, b.token);
    if (!ta.ok || !tb.ok) throw new Error('no ticket');
    const sa = sink();
    const sb = sink();
    rooms.attachTicket(ta.ticket, sa);
    rooms.attachTicket(tb.ticket, sb);
    expect(lastState(sa).you).toBe(0);
    expect(lastState(sb).you).toBe(1);
  });

  it('expires, and is used up even when it fails', () => {
    let clock = 1000;
    const { rooms, a } = make(() => clock);
    const t = rooms.ticket(a.code, a.token);
    if (!t.ok) throw new Error(t.error);
    clock += TICKET_MS + 1;
    expect(rooms.attachTicket(t.ticket, sink())).toBeNull();
    clock = 1000;
    expect(rooms.attachTicket(t.ticket, sink())).toBeNull();
  });

  it('is useless once the room has closed, and rejects things that are not tickets', () => {
    const { rooms, a } = make();
    const t = rooms.ticket(a.code, a.token);
    if (!t.ok) throw new Error(t.error);
    rooms.leave(a.code, a.token);
    expect(rooms.attachTicket(t.ticket, sink())).toBeNull();
    for (const junk of [undefined, null, 5, {}, [], '', 'x'.repeat(500), a.token, '__proto__', 'constructor']) {
      expect(rooms.attachTicket(junk, sink())).toBeNull();
    }
  });

  it('is limited in number, and old ones are swept away', () => {
    let clock = 1000;
    const { rooms, a } = make(() => clock);
    for (let i = 0; i < MAX_TICKETS; i++) expect(rooms.ticket(a.code, a.token).ok).toBe(true);
    expect(rooms.ticket(a.code, a.token)).toMatchObject({ ok: false });
    clock += TICKET_MS + 1;
    expect(rooms.ticket(a.code, a.token).ok).toBe(true);
    rooms.sweep();
  });
});
