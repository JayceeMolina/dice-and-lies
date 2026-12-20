import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchTimer, Match, TURN_TIME_MS, type Result } from './index';

function must(r: Result) {
  if (!r.ok) throw new Error(r.error);
  return r.events;
}

function fresh(seed = 1) {
  const m = new Match({ seed });
  for (const p of m.state.players) {
    p.hand = [];
    p.visibleDie = 0;
  }
  const t = new MatchTimer(m);
  t.sync();
  return { m, t };
}

describe('MatchTimer (90 seconds per turn)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gives each turn 90 seconds, then the other player gets their turn', () => {
    expect(TURN_TIME_MS).toBe(90_000);
    const { m, t } = fresh();
    const first = m.state.active;
    vi.advanceTimersByTime(TURN_TIME_MS - 1);
    expect(m.state.active).toBe(first);
    vi.advanceTimersByTime(1);
    expect(m.state.active).not.toBe(first);
    t.stop();
  });

  it('refreshes to a full 90 seconds on every new turn', () => {
    const { m, t } = fresh();
    const first = m.state.active;
    vi.advanceTimersByTime(60_000);
    must(m.dispatch({ type: 'pass', player: first }));
    t.sync();
    expect(t.remainingMs()).toBe(TURN_TIME_MS);
    vi.advanceTimersByTime(89_000);
    expect(m.state.active).toBe(first === 0 ? 1 : 0);
    t.stop();
  });

  it('keeps one clock for the whole turn, even across several actions', () => {
    const { m, t } = fresh();
    const p = m.state.active;
    vi.advanceTimersByTime(10_000);
    must(m.dispatch({ type: 'reroll', player: p, dice: [1] }));
    t.sync();
    expect(t.remainingMs()).toBe(TURN_TIME_MS - 10_000);
    vi.advanceTimersByTime(TURN_TIME_MS - 10_000);
    expect(m.state.active).not.toBe(p);
    t.stop();
  });

  it('two timeouts in a row end the round', () => {
    const { m, t } = fresh();
    vi.advanceTimersByTime(TURN_TIME_MS * 2);
    expect(['roulette', 'betweenRounds']).toContain(m.state.phase);
    t.stop();
  });

  it('if time runs out during a response, the attack goes through and the turn passes', () => {
    const m = new Match({ seed: 4 });
    for (const p of m.state.players) {
      p.hand = [];
      p.visibleDie = 0;
    }
    m.state.active = 0;
    const timer = new MatchTimer(m);
    const shield = m.state.nextCardId++;
    m.state.players[0].hand.push({ id: shield, name: 'Dice Shield' });
    const curse = m.state.nextCardId++;
    m.state.players[1].hand.push({ id: curse, name: 'Curse' });
    must(m.dispatch({ type: 'setFaceDown', player: 0, cardId: shield, linkedDie: 1 }));
    timer.sync();
    vi.advanceTimersByTime(30_000);
    must(m.dispatch({ type: 'play', player: 1, cardId: curse, params: { target: 1 } }));
    timer.sync();
    expect(m.state.phase).toBe('response');
    vi.advanceTimersByTime(TURN_TIME_MS - 30_000);
    expect(m.state.phase).toBe('playing');
    expect(m.state.active).toBe(0);
    expect(m.publicLog.some((e) => e.type === 'defenseHeld')).toBe(true);
    timer.stop();
  });

  it('has no clock on the roulette, the next-round screen or after the match', () => {
    const { m, t } = fresh();
    m.state.phase = 'roulette';
    t.sync();
    expect(t.remainingMs()).toBeNull();
    m.state.phase = 'matchOver';
    t.sync();
    expect(t.remainingMs()).toBeNull();
    t.stop();
  });

  it('can be frozen and set going again, keeping what was left', () => {
    const { m, t } = fresh();
    const first = m.state.active;
    vi.advanceTimersByTime(30_000);
    t.setPaused(true);
    expect(t.isPaused).toBe(true);
    expect(t.remainingMs()).toBe(TURN_TIME_MS - 30_000);
    vi.advanceTimersByTime(10 * TURN_TIME_MS);
    expect(m.state.active).toBe(first);
    expect(t.remainingMs()).toBe(TURN_TIME_MS - 30_000);
    t.setPaused(true);
    t.setPaused(false);
    vi.advanceTimersByTime(TURN_TIME_MS - 30_000 - 1);
    expect(m.state.active).toBe(first);
    vi.advanceTimersByTime(1);
    expect(m.state.active).not.toBe(first);
    t.stop();
  });

  it('gives a new turn its full time while frozen, and starts it when released', () => {
    const { m, t } = fresh();
    const first = m.state.active;
    vi.advanceTimersByTime(20_000);
    t.setPaused(true);
    must(m.dispatch({ type: 'pass', player: first }));
    t.sync();
    expect(t.remainingMs()).toBe(TURN_TIME_MS);
    vi.advanceTimersByTime(5 * TURN_TIME_MS);
    expect(m.state.active).not.toBe(first);
    expect(m.state.phase).toBe('playing');
    t.setPaused(false);
    vi.advanceTimersByTime(TURN_TIME_MS - 1);
    expect(m.state.phase).toBe('playing');
    // Two passes in a row end the round, so a timeout here moves the game on to the shot.
    vi.advanceTimersByTime(1);
    expect(m.state.phase).not.toBe('playing');
    t.stop();
  });

  it('shows no time while frozen on a screen that has no clock', () => {
    const { m, t } = fresh();
    t.setPaused(true);
    m.state.phase = 'roulette';
    t.sync();
    expect(t.remainingMs()).toBeNull();
    t.stop();
  });
});
