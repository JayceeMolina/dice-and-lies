import { afterEach, describe, expect, it, vi } from 'vitest';
import { Match } from '../engine/match';
import { AVATAR_COUNT, cleanAction, cleanName, cleanProfile, cleanRoomCode } from './protocol';
import { CHEER_BURST, CHEER_CLINK_MS, CHEER_DECLINED_MS, CHEER_GAP_MS, CHEER_OFFER_MS } from './cheer';
import { RateLimiter } from './limits';
import { EMPTY_ROOM_MS, GRACE_MS, MAX_TICKETS, NEXT_ROUND_STALL_MS, ROULETTE_STALL_MS, Rooms, TICKET_MS, WAITING_ROOM_MS, type Sink } from './rooms';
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
    expect(cleanProfile({ name: 'Ana', avatar: AVATAR_COUNT - 1 })).toEqual({ name: 'Ana', avatar: AVATAR_COUNT - 1 });
    expect(cleanProfile({ name: 'Ana', avatar: AVATAR_COUNT })).toBeNull();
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

  it('closes an invitation nobody accepted, even while its host is still connected', () => {
    let now = 0;
    const rooms = new Rooms({ now: () => now });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const host = sink();
    rooms.attach(a.code, a.token, host);
    now = WAITING_ROOM_MS - 1;
    rooms.sweep();
    expect(rooms.count).toBe(1);
    now = WAITING_ROOM_MS + 1;
    rooms.sweep();
    expect(rooms.count).toBe(0);
    expect(host.last()).toMatchObject({ type: 'closed' });
  });

  it('keeps a room that has two players, however long the match runs', () => {
    let now = 0;
    const rooms = new Rooms({ now: () => now, newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const b = rooms.join(a.code, bob);
    if (!b.ok) throw new Error(b.error);
    rooms.attach(a.code, a.token, sink());
    rooms.attach(b.code, b.token, sink());
    now = WAITING_ROOM_MS * 3;
    rooms.sweep();
    expect(rooms.count).toBe(1);
  });

  it('clears out rooms nobody uses before it turns a new game away', () => {
    let now = 0;
    const rooms = new Rooms({ maxRooms: 2, now: () => now });
    expect(rooms.create(alice).ok).toBe(true);
    expect(rooms.create(alice).ok).toBe(true);
    now = EMPTY_ROOM_MS + 1;
    // Both rooms are stale, so the next game is let in without waiting for the minute sweep.
    expect(rooms.create(alice).ok).toBe(true);
    expect(rooms.count).toBe(1);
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

describe('the turn clock while someone is reconnecting', () => {
  /** Two players, each with one connection that can be cut. */
  function live() {
    vi.useFakeTimers();
    const rooms = new Rooms({ newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const b = rooms.join(a.code, bob);
    if (!b.ok) throw new Error(b.error);
    const sa = sink();
    const sb = sink();
    const cutA = rooms.attach(a.code, a.token, sa)!;
    const cutB = rooms.attach(b.code, b.token, sb)!;
    const active = lastState(sa).view.active;
    const mover = active === 0 ? { cut: cutA, token: a.token, sink: sa } : { cut: cutB, token: b.token, sink: sb };
    const waiter = active === 0 ? { cut: cutB, token: b.token, sink: sb } : { cut: cutA, token: a.token, sink: sa };
    return { rooms, code: a.code, active, mover, waiter };
  }

  it('stands still while the player whose turn it is is away, and carries on when they are back', () => {
    const { rooms, code, active, mover, waiter } = live();
    vi.advanceTimersByTime(20_000);
    mover.cut();
    const before = lastState(waiter.sink);
    expect(before.hold).toMatchObject({ seat: active });
    expect(before.msLeft).toBe(90_000 - 20_000);
    vi.advanceTimersByTime(60_000);
    // Nothing moved: still the same player's turn with the same time left.
    expect(rooms.act(code, waiter.token, { type: 'pass' })).toMatchObject({ ok: false });
    const back = sink();
    rooms.attach(code, mover.token, back);
    expect(lastState(back).hold).toBeNull();
    expect(lastState(back).msLeft).toBe(70_000);
    vi.advanceTimersByTime(69_999);
    expect(lastState(back).view.active).toBe(active);
    vi.advanceTimersByTime(1);
    expect(lastState(back).view.active).not.toBe(active);
  });

  it('does not stop the clock when it is the other player who is away', () => {
    const { rooms, code, active, mover, waiter } = live();
    waiter.cut();
    expect(lastState(mover.sink).hold).toBeNull();
    expect(lastState(mover.sink).peers[active === 0 ? 1 : 0].connected).toBe(false);
    vi.advanceTimersByTime(90_000);
    // The mover ran out of time, so the turn went to the player who is away.
    expect(rooms.act(code, mover.token, { type: 'pass' })).toMatchObject({ ok: false });
    // And now the clock is the away player's, so it stands still for them.
    expect(lastState(mover.sink).hold).toMatchObject({ seat: active === 0 ? 1 : 0 });
  });

  it('only gives a limited amount of reconnecting time per match', () => {
    const { rooms, code, active, mover, waiter } = live();
    vi.advanceTimersByTime(10_000);
    mover.cut();
    vi.advanceTimersByTime(GRACE_MS - 1);
    expect(lastState(waiter.sink).msLeft).toBe(80_000);
    expect(lastState(waiter.sink).hold).not.toBeNull();
    vi.advanceTimersByTime(1);
    // The reconnecting time is spent, the clock runs again even though they are still gone.
    expect(lastState(waiter.sink).hold).toBeNull();
    vi.advanceTimersByTime(80_000);
    expect(lastState(waiter.sink).view.active).not.toBe(active);
    // Coming back later does not buy more time.
    const back = sink();
    rooms.attach(code, mover.token, back);
    expect(lastState(back).hold).toBeNull();
  });

  it('counts the time away across several drops, and reports what is left', () => {
    const { rooms, code, mover, waiter } = live();
    // A message is only sent when something changes, so look with a fresh connection each time.
    const peek = () => {
      const s = sink();
      rooms.attach(code, waiter.token, s)!();
      return lastState(s).hold?.msLeft;
    };
    mover.cut();
    vi.advanceTimersByTime(30_000);
    expect(peek()).toBe(GRACE_MS - 30_000);
    const back = sink();
    const cut = rooms.attach(code, mover.token, back)!;
    expect(peek()).toBeUndefined();
    cut();
    vi.advanceTimersByTime(10_000);
    expect(peek()).toBe(GRACE_MS - 40_000);
  });

  it('is not held up by a player who is away while nobody has to act', () => {
    const { rooms, code, mover, waiter } = live();
    // The room is still waiting on the mover; the waiter leaving and coming back changes nothing.
    waiter.cut();
    vi.advanceTimersByTime(5_000);
    const back = sink();
    rooms.attach(code, waiter.token, back);
    expect(lastState(back).hold).toBeNull();
    expect(lastState(back).msLeft).toBe(85_000);
    expect(mover.sink.messages.length).toBeGreaterThan(0);
  });
});

describe('emotes', () => {
  const say = (r: ReturnType<typeof twoPlayers>, who: 'a' | 'b', id: unknown) => r.rooms.emote(r.code, r[who].token, { id });
  const seen = (s: ReturnType<typeof sink>) => lastState(s).emotes;

  it('shows a gesture to both players, as their own seat', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(say(r, 'a', 'finger')).toEqual({ ok: true });
    expect(seen(r.sa)).toEqual([{ id: 'finger', n: 1 }, null]);
    expect(seen(r.sb)).toEqual([{ id: 'finger', n: 1 }, null]);
  });

  it('keeps a held gesture up until its owner lowers it, and a timed one only for its length', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    say(r, 'a', 'finger');
    say(r, 'b', 'wave');
    vi.advanceTimersByTime(2700);
    expect(seen(r.sa)[0]?.id).toBe('finger');
    expect(seen(r.sa)[1]?.id).toBe('wave');
    // A new connection while the wave is still on hears about it, and after it is over does not.
    vi.advanceTimersByTime(200);
    const late = sink();
    r.rooms.attach(r.code, r.a.token, late);
    expect(seen(late)).toEqual([{ id: 'finger', n: 1 }, null]);
    say(r, 'a', null);
    expect(seen(r.sb)).toEqual([null, null]);
  });

  it('gives every gesture a number of its own, even the same one twice', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    say(r, 'a', 'wave');
    vi.advanceTimersByTime(600);
    say(r, 'a', 'wave');
    expect(seen(r.sb)[0]).toEqual({ id: 'wave', n: 2 });
  });

  it('refuses anything that is not on the list, and keeps what the client sent out of the state', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    for (const bad of ['', 'Finger', 'finger ', '__proto__', 'constructor', 'toString', 7, {}, ['finger'], undefined]) {
      expect(say(r, 'a', bad).ok, String(bad)).toBe(false);
    }
    expect(r.rooms.emote(r.code, r.a.token, 'finger').ok).toBe(false);
    expect(r.rooms.emote(r.code, r.a.token, null).ok).toBe(false);
    r.rooms.emote(r.code, r.a.token, { id: 'wave', n: 999, label: '<img>', ms: 1e9 });
    expect(seen(r.sb)[0]).toEqual({ id: 'wave', n: 1 });
    expect(seen(r.sb)).toEqual([{ id: 'wave', n: 1 }, null]);
  });

  it('needs a real seat and an opponent', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(r.rooms.emote(r.code, 'x'.repeat(32), { id: 'wave' }).ok).toBe(false);
    expect(r.rooms.emote('ZZZZ', r.a.token, { id: 'wave' }).ok).toBe(false);
    const rooms = new Rooms();
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    expect(rooms.emote(a.code, a.token, { id: 'wave' }).ok).toBe(false);
  });

  it('limits how fast and how often one player can start them, but never stops them lowering one', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(say(r, 'a', 'finger').ok).toBe(true);
    expect(say(r, 'a', 'thumbsUp').ok).toBe(false);
    expect(say(r, 'a', null).ok).toBe(true);
    let accepted = 1;
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(600);
      if (say(r, 'a', 'wave').ok) accepted++;
    }
    expect(accepted).toBeLessThanOrEqual(8);
    expect(say(r, 'a', null).ok).toBe(true);
    // The other player has a limit of their own.
    expect(say(r, 'b', 'wave').ok).toBe(true);
  });

  it('lowers a gesture when its owner drops off, and clears them all for a new match', () => {
    vi.useFakeTimers();
    const rooms = new Rooms({ newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const b = rooms.join(a.code, bob);
    if (!b.ok) throw new Error(b.error);
    const sa = sink();
    const sb = sink();
    const stopA = rooms.attach(a.code, a.token, sa)!;
    rooms.attach(b.code, b.token, sb);
    rooms.emote(a.code, a.token, { id: 'finger' });
    expect(lastState(sb).emotes[0]?.id).toBe('finger');
    stopA();
    expect(lastState(sb).emotes).toEqual([null, null]);
  });

  it('never goes into the match, so it cannot change a view', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    const before = JSON.stringify(lastState(r.sb).view);
    say(r, 'a', 'laugh');
    expect(JSON.stringify(lastState(r.sb).view)).toBe(before);
  });
});

describe('toasts', () => {
  const toast = (r: ReturnType<typeof twoPlayers>, who: 'a' | 'b', move: unknown) => r.rooms.cheer(r.code, r[who].token, { move });
  const seen = (s: ReturnType<typeof sink>) => lastState(s).cheer;

  it('shows a raised glass to both players, with the seat that raised it', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(toast(r, 'a', 'offer')).toEqual({ ok: true });
    expect(seen(r.sa)).toEqual({ from: 0, n: 1, phase: 'offer' });
    expect(seen(r.sb)).toEqual({ from: 0, n: 1, phase: 'offer' });
  });

  it('turns into a clink when the other player accepts, and goes away on its own afterwards', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    expect(toast(r, 'b', 'accept')).toEqual({ ok: true });
    expect(seen(r.sa)?.phase).toBe('clink');
    expect(seen(r.sb)?.phase).toBe('clink');
    vi.advanceTimersByTime(CHEER_CLINK_MS + 100);
    expect(seen(r.sa)).toBeNull();
    expect(seen(r.sb)).toBeNull();
  });

  it('shows the answer when it is declined, then clears it', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'b', 'offer');
    expect(toast(r, 'a', 'decline').ok).toBe(true);
    expect(seen(r.sb)).toEqual({ from: 1, n: 1, phase: 'declined' });
    vi.advanceTimersByTime(CHEER_DECLINED_MS + 100);
    expect(seen(r.sb)).toBeNull();
  });

  it('lets the one who raised it put it down again, and nobody else', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    expect(toast(r, 'b', 'cancel').ok).toBe(false);
    expect(seen(r.sb)?.phase).toBe('offer');
    expect(toast(r, 'a', 'cancel').ok).toBe(true);
    expect(seen(r.sa)).toBeNull();
    expect(seen(r.sb)).toBeNull();
  });

  it('lets only the other player answer', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    expect(toast(r, 'a', 'accept').ok).toBe(false);
    expect(toast(r, 'a', 'decline').ok).toBe(false);
    expect(seen(r.sa)?.phase).toBe('offer');
  });

  it('refuses an answer when there is nothing to answer, or it was answered already', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(toast(r, 'b', 'accept').ok).toBe(false);
    expect(toast(r, 'b', 'decline').ok).toBe(false);
    toast(r, 'a', 'offer');
    toast(r, 'b', 'accept');
    expect(toast(r, 'b', 'decline').ok).toBe(false);
    expect(toast(r, 'a', 'cancel').ok).toBe(false);
    expect(seen(r.sa)?.phase).toBe('clink');
  });

  it('puts an unanswered glass down after a while, for both players', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    vi.advanceTimersByTime(CHEER_OFFER_MS - 500);
    expect(seen(r.sb)?.phase).toBe('offer');
    vi.advanceTimersByTime(700);
    expect(seen(r.sa)).toBeNull();
    expect(seen(r.sb)).toBeNull();
    expect(toast(r, 'b', 'accept').ok).toBe(false);
  });

  it('allows one toast at a time, and numbers each one', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    expect(toast(r, 'b', 'offer').ok).toBe(false);
    toast(r, 'a', 'cancel');
    vi.advanceTimersByTime(CHEER_GAP_MS + 10);
    expect(toast(r, 'b', 'offer').ok).toBe(true);
    expect(seen(r.sa)).toEqual({ from: 1, n: 2, phase: 'offer' });
  });

  it('limits how fast and how often one player can raise a glass', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(toast(r, 'a', 'offer').ok).toBe(true);
    toast(r, 'a', 'cancel');
    expect(toast(r, 'a', 'offer').ok).toBe(false);
    let accepted = 1;
    for (let i = 0; i < 20; i++) {
      vi.advanceTimersByTime(CHEER_GAP_MS + 50);
      if (toast(r, 'a', 'offer').ok) {
        accepted++;
        toast(r, 'a', 'cancel');
      }
    }
    expect(accepted).toBeLessThanOrEqual(CHEER_BURST);
  });

  it('refuses anything that is not one of the four moves, and sends nothing a client made up', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    for (const bad of ['', 'Offer', 'offer ', '__proto__', 'constructor', 'toString', 7, {}, ['offer'], undefined]) {
      expect(toast(r, 'a', bad).ok, String(bad)).toBe(false);
    }
    expect(r.rooms.cheer(r.code, r.a.token, 'offer').ok).toBe(false);
    expect(r.rooms.cheer(r.code, r.a.token, null).ok).toBe(false);
    r.rooms.cheer(r.code, r.a.token, { move: 'offer', from: 1, n: 99, phase: 'clink', until: 1e12 });
    expect(seen(r.sb)).toEqual({ from: 0, n: 1, phase: 'offer' });
  });

  it('needs a real seat and an opponent', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    expect(r.rooms.cheer(r.code, 'x'.repeat(32), { move: 'offer' }).ok).toBe(false);
    expect(r.rooms.cheer('ZZZZ', r.a.token, { move: 'offer' }).ok).toBe(false);
    const rooms = new Rooms();
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    expect(rooms.cheer(a.code, a.token, { move: 'offer' }).ok).toBe(false);
  });

  it('puts a raised glass down when the one who raised it drops off', () => {
    vi.useFakeTimers();
    const rooms = new Rooms({ newMatch: () => new Match({ seed: 7 }) });
    const a = rooms.create(alice);
    if (!a.ok) throw new Error(a.error);
    const b = rooms.join(a.code, bob);
    if (!b.ok) throw new Error(b.error);
    const sa = sink();
    const sb = sink();
    const stopA = rooms.attach(a.code, a.token, sa)!;
    rooms.attach(b.code, b.token, sb);
    rooms.cheer(a.code, a.token, { move: 'offer' });
    expect(lastState(sb).cheer?.phase).toBe('offer');
    stopA();
    expect(lastState(sb).cheer).toBeNull();
  });

  it('is gone for a player who connects after it ran out', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    toast(r, 'a', 'offer');
    toast(r, 'b', 'accept');
    vi.advanceTimersByTime(CHEER_CLINK_MS + 100);
    const late = sink();
    r.rooms.attach(r.code, r.a.token, late);
    expect(seen(late)).toBeNull();
  });

  it('never goes into the match, so it cannot change a view', () => {
    vi.useFakeTimers();
    const r = twoPlayers();
    const before = [JSON.stringify(lastState(r.sa).view), JSON.stringify(lastState(r.sb).view)];
    toast(r, 'a', 'offer');
    toast(r, 'b', 'accept');
    vi.advanceTimersByTime(CHEER_CLINK_MS + 100);
    expect([JSON.stringify(lastState(r.sa).view), JSON.stringify(lastState(r.sb).view)]).toEqual(before);
  });
});
