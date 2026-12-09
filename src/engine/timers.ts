import { TURN_TIME_MS } from './config';
import type { Match } from './match';
import type { Result } from './types';

/**
 * One simple clock: every turn gets 90 seconds (TURN_TIME_MS) and the clock starts fresh
 * on every new turn. When it runs out the turn passes to the other player (a `timeout` action).
 * If it runs out while the defender is still deciding on an attack, the attack goes through
 * and the turn passes.
 *
 * There are no other timers. Call `sync()` once at the start and again after every dispatch.
 */
export class MatchTimer {
  private handle: ReturnType<typeof setTimeout> | null = null;
  private deadline: number | null = null;
  private turnKey = '';

  constructor(
    private readonly match: Match,
    private readonly onTimeout: (result: Result) => void = () => {},
  ) {}

  sync(): void {
    this.clear();
    this.deadline = null;
    const s = this.match.state;
    if (s.phase === 'matchOver' || s.phase === 'roulette' || s.phase === 'betweenRounds') return;

    // A new turn (or a new round) gets a fresh 90 seconds. Actions inside a turn do not reset it.
    const key = `${s.round}:${s.active}:${s.turnsTaken[0]}:${s.turnsTaken[1]}`;
    if (key !== this.turnKey) {
      this.turnKey = key;
      this.deadline = Date.now() + TURN_TIME_MS;
    } else {
      this.deadline = this.keptDeadline;
    }
    this.keptDeadline = this.deadline;

    this.handle = setTimeout(() => {
      this.handle = null;
      const result = this.match.dispatch({ type: 'timeout' });
      this.onTimeout(result);
      this.sync();
    }, Math.max(0, this.deadline - Date.now()));
  }

  private keptDeadline = 0;

  /** Milliseconds left on the turn clock, for a countdown display. */
  remainingMs(): number | null {
    return this.deadline === null ? null : Math.max(0, this.deadline - Date.now());
  }

  stop(): void {
    this.clear();
    this.deadline = null;
  }

  private clear(): void {
    if (this.handle !== null) clearTimeout(this.handle);
    this.handle = null;
  }
}
