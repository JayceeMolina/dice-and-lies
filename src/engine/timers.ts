import { TURN_TIME_MS } from './config';
import type { Match } from './match';
import type { Result } from './types';

/**
 * One simple clock: every turn gets 90 seconds (TURN_TIME_MS) and the clock starts fresh
 * on every new turn. When it runs out the turn passes to the other player (a `timeout` action).
 * If it runs out while the defender is still deciding on an attack, the attack goes through
 * and the turn passes.
 *
 * The only other control is `setPaused()`: the server freezes the clock while the player it is waiting on is
 * reconnecting, and releases it again afterwards.
 *
 * Call `sync()` once at the start and again after every dispatch.
 */
export class MatchTimer {
  private handle: ReturnType<typeof setTimeout> | null = null;
  private turnKey = '';
  /** Whether a turn is being timed right now (false during the shot, between rounds and after the match). */
  private timing = false;
  /** Milliseconds that were left at `since`. While paused this is simply what is left. */
  private left = 0;
  private since = 0;
  private paused = false;

  constructor(
    private readonly match: Match,
    private readonly onTimeout: (result: Result) => void = () => {},
  ) {}

  sync(): void {
    this.clear();
    this.timing = false;
    const s = this.match.state;
    if (s.phase === 'matchOver' || s.phase === 'roulette' || s.phase === 'betweenRounds') return;

    // A new turn (or a new round) gets a fresh 90 seconds. Actions inside a turn do not reset it.
    const key = `${s.round}:${s.active}:${s.turnsTaken[0]}:${s.turnsTaken[1]}`;
    if (key !== this.turnKey) {
      this.turnKey = key;
      this.left = TURN_TIME_MS;
      this.since = Date.now();
    }
    this.timing = true;
    this.arm();
  }

  /** Freezes the turn clock, or lets it run again from where it stopped. Pausing twice does nothing. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    if (paused) {
      this.left = this.remainingMs() ?? this.left;
      this.paused = true;
      this.clear();
    } else {
      this.paused = false;
      this.since = Date.now();
      this.arm();
    }
  }

  get isPaused(): boolean {
    return this.paused;
  }

  /** Milliseconds left on the turn clock, for a countdown display. */
  remainingMs(): number | null {
    if (!this.timing) return null;
    return this.paused ? this.left : Math.max(0, this.left - (Date.now() - this.since));
  }

  stop(): void {
    this.clear();
    this.timing = false;
  }

  private arm(): void {
    this.clear();
    if (!this.timing || this.paused) return;
    this.handle = setTimeout(() => {
      this.handle = null;
      const result = this.match.dispatch({ type: 'timeout' });
      this.onTimeout(result);
      this.sync();
    }, this.remainingMs() ?? 0);
  }

  private clear(): void {
    if (this.handle !== null) clearTimeout(this.handle);
    this.handle = null;
  }
}
