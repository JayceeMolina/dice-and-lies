import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHEER_CLINK_MS, CHEER_DECLINED_MS, CHEER_OFFER_MS } from '../net/cheer';
import { BOT, Game, YOU } from './game';

describe('a toast against the bot', () => {
  let game: Game;
  let changes: number;

  beforeEach(() => {
    vi.useFakeTimers();
    changes = 0;
    game = new Game(() => changes++);
  });

  afterEach(() => {
    game.stop();
    vi.useRealTimers();
  });

  it('raises your glass at once, and the bot answers after a pause, never sooner than 1.9 s', () => {
    expect(game.cheer).toBeNull();
    game.cheerMove('offer');
    expect(game.cheer).toMatchObject({ from: YOU, phase: 'offer' });
    vi.advanceTimersByTime(1800);
    expect(game.cheer?.phase).toBe('offer');
    vi.advanceTimersByTime(1600);
    expect(['clink', 'declined']).toContain(game.cheer?.phase);
    expect(changes).toBeGreaterThan(0);
  });

  it('lets a toast run out by itself: a clink after its time, a turned-down glass sooner', () => {
    game.cheerMove('offer');
    vi.advanceTimersByTime(3400);
    const phase = game.cheer?.phase;
    expect(phase === 'clink' || phase === 'declined').toBe(true);
    vi.advanceTimersByTime(phase === 'clink' ? CHEER_CLINK_MS : CHEER_DECLINED_MS);
    expect(game.cheer).toBeNull();
  });

  it('puts your glass down when you cancel, and the bot then has nothing to answer', () => {
    game.cheerMove('offer');
    game.cheerMove('cancel');
    expect(game.cheer).toBeNull();
    vi.advanceTimersByTime(CHEER_OFFER_MS);
    expect(game.cheer).toBeNull();
  });

  it('allows one toast at a time and ignores answers when nobody asked', () => {
    game.cheerMove('accept');
    game.cheerMove('decline');
    game.cheerMove('cancel');
    expect(game.cheer).toBeNull();
    game.cheerMove('offer');
    const first = game.cheer;
    game.cheerMove('offer');
    expect(game.cheer).toBe(first);
    // You cannot answer your own glass.
    game.cheerMove('accept');
    game.cheerMove('decline');
    expect(game.cheer).toBe(first);
  });

  /** The bot raises a glass now and then after a kind gesture: keep waving until it does. */
  function botRaisesAGlass(): void {
    for (let i = 0; i < 300 && game.cheer?.from !== BOT; i++) {
      game.emote('wave');
      vi.advanceTimersByTime(4000);
      if (game.cheer?.from !== BOT) {
        game.emote(null);
        vi.advanceTimersByTime(7000);
      }
    }
    expect(game.cheer).toMatchObject({ from: BOT, phase: 'offer' });
  }

  it('turns a bot toast into a clink when you accept it', () => {
    botRaisesAGlass();
    const n = game.cheer?.n;
    game.cheerMove('accept');
    expect(game.cheer).toMatchObject({ from: BOT, n, phase: 'clink' });
    vi.advanceTimersByTime(CHEER_CLINK_MS);
    expect(game.cheer).toBeNull();
  });

  it('turns a bot toast down when you decline it, and lets it go after a moment', () => {
    botRaisesAGlass();
    game.cheerMove('decline');
    expect(game.cheer).toMatchObject({ from: BOT, phase: 'declined' });
    vi.advanceTimersByTime(CHEER_DECLINED_MS);
    expect(game.cheer).toBeNull();
  });

  it('takes the bot glass down by itself if you never answer', () => {
    botRaisesAGlass();
    vi.advanceTimersByTime(CHEER_OFFER_MS + 100);
    expect(game.cheer).toBeNull();
  });

  it('never starts or keeps a toast once the match has been left', () => {
    game.cheerMove('offer');
    game.stop();
    expect(game.cheer).toBeNull();
    vi.advanceTimersByTime(CHEER_OFFER_MS + 5000);
    expect(game.cheer).toBeNull();
  });

  it('clears a toast when a new match begins', () => {
    game.cheerMove('offer');
    game.newMatch();
    expect(game.cheer).toBeNull();
  });
});
