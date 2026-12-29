import { describe, expect, it } from 'vitest';
import { Bot } from '../bot/bot';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import type { PlayerId } from '../engine/types';
import type { ServerMessage, ServerState } from './protocol';
import { Rooms, type Sink } from './rooms';

function sink() {
  const s = {
    messages: [] as ServerMessage[],
    send(text: string) {
      s.messages.push(JSON.parse(text) as ServerMessage);
    },
    close() {},
    state(): ServerState | null {
      for (let i = s.messages.length - 1; i >= 0; i--) {
        const m = s.messages[i];
        if (m.type === 'state') return m.state;
      }
      return null;
    },
  };
  return s satisfies Sink & { state(): ServerState | null };
}

interface Seat {
  code: string;
  token: string;
  seat: PlayerId;
  sink: ReturnType<typeof sink>;
  bot: Bot;
}

describe('many games at once on one server', () => {
  it('plays 40 matches side by side to the end without any of them touching another', () => {
    let seed = 0;
    const rooms = new Rooms({ maxRooms: 40, newMatch: () => new Match({ seed: ++seed }) });
    const seats: Seat[] = [];
    for (let i = 0; i < 40; i++) {
      const a = rooms.create({ name: `A${i}`, avatar: 1 });
      if (!a.ok) throw new Error(a.error);
      const b = rooms.join(a.code, { name: `B${i}`, avatar: 2 });
      if (!b.ok) throw new Error(b.error);
      for (const [who, seat] of [[a, 0], [b, 1]] as const) {
        const s = sink();
        rooms.attach(who.code, who.token, s);
        seats.push({ code: who.code, token: who.token, seat, sink: s, bot: new Bot(seat, new Rng(i * 2 + seat + 1)) });
      }
    }
    expect(rooms.count).toBe(40);
    expect(new Set(seats.map((s) => s.code)).size).toBe(40);

    // Everyone moves in turn, round and round, the way 80 people would, until every match is over.
    for (let step = 0; step < 6000; step++) {
      let moved = false;
      for (const s of seats) {
        const state = s.sink.state();
        if (!state || state.view.phase === 'matchOver') continue;
        const v = state.view;
        if (v.phase === 'roulette') {
          if (v.roulette?.player === s.seat) moved = rooms.act(s.code, s.token, { type: 'spinRoulette' }).ok || moved;
        } else if (v.phase === 'betweenRounds') {
          if (!state.ready[s.seat]) moved = rooms.ready(s.code, s.token).ok || moved;
        } else {
          const action = s.bot.choose(v);
          if (action) moved = rooms.act(s.code, s.token, action).ok || moved;
        }
      }
      if (seats.every((s) => s.sink.state()?.view.phase === 'matchOver')) break;
      if (!moved) throw new Error(`Stuck at step ${step}`);
    }

    for (let i = 0; i < seats.length; i += 2) {
      const [a, b] = [seats[i], seats[i + 1]];
      const [sa, sb] = [a.sink.state()!, b.sink.state()!];
      // Both players of a room agree on how it ended, and it did end.
      expect(sa.view.phase).toBe('matchOver');
      expect(sa.view.winner).not.toBeNull();
      expect(sb.view.winner).toBe(sa.view.winner);
      expect(sa.peers[1].name).toBe(`B${i / 2}`);
    }
    // Nothing a player was sent ever came from another room, and nobody was told anything about a different match.
    for (const s of seats) {
      for (const m of s.sink.messages) {
        if (m.type === 'state') expect(m.state.room).toBe(s.code);
      }
    }
    rooms.closeAll();
    expect(rooms.count).toBe(0);
  });
});
