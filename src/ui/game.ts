import { Bot } from '../bot/bot';
import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { Action, GameEvent, MatchView, PlayerId, Result } from '../engine/types';
import { FeedTracker } from '../net/feed';
import type { PeerInfo } from '../net/protocol';
import { shotNotice, type FeedEntry, type Shot } from './text';

export const YOU: PlayerId = 0;
export const BOT: PlayerId = 1;

/** What the screen needs to know about a game against another person. */
export interface OnlineInfo {
  room: string;
  me: PeerInfo;
  /** Null until the second player has joined. */
  opponent: PeerInfo | null;
  /** Who has pressed "ready" for the next round (or rematch), by seat. */
  ready: [boolean, boolean];
  /** True when the match has not started because nobody has joined yet. */
  waiting: boolean;
  sendReady(): void;
  leave(): void;
  /** True while the connection to the server is down. */
  offline: boolean;
  /** Set while the turn clock stands still because a player lost their connection. */
  hold: { opponent: boolean; msLeft: number } | null;
  /** Try to reconnect right now instead of waiting for the next automatic try. */
  retryNow(): void;
}

/** The one thing the screen talks to, whether the opponent is the bot or another person. */
export interface GameApi {
  /** Your seat. Seat numbers matter only where the engine reports both players in a list. */
  readonly you: PlayerId;
  readonly view: MatchView;
  /** Outcome of the last Drink Roulette shot, shown until the next round starts. */
  readonly notice: string;
  readonly lastShot: Shot | null;
  /** Why your last action was refused, if it was. */
  readonly error: string;
  /** "On the table": what both players may know has happened this round, oldest first. */
  readonly feed: FeedEntry[];
  /** Length of the turn clock in ms (for the timer bar). */
  readonly span: number;
  readonly online: OnlineInfo | null;
  /** Milliseconds left on the turn clock, or null when no clock runs. */
  msLeft(): number | null;
  /** Send one of your actions. The caller redraws afterwards. */
  act(action: Action): Result;
  newMatch(): void;
}

const BOT_MOVE_MS = 1000;
/** The bot waits the same time whenever it has to answer, so the pause itself tells you nothing. */
const BOT_ANSWER_MS = 2500;
/** The bot takes a moment to choose its hand, so the deal never looks instant. Its choice stays hidden until you lock in yours. */
const BOT_DEAL_MS = 1400;

/**
 * Runs one match: you against the bot. The only clock is the engine's MatchTimer (90 seconds per
 * turn, refreshed every turn). The screen only reads and sends actions.
 * The match is never created with replay recording, so no seed or hidden data reaches the page.
 */
export class Game implements GameApi {
  readonly you: PlayerId = YOU;
  readonly online = null;
  match!: Match;
  error = '';
  private tracker = new FeedTracker();
  /** Length of the turn clock in ms (for the timer bar). */
  readonly span = TURN_TIME_MS;
  private bot!: Bot;
  private clock: MatchTimer | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onChange: () => void) {
    this.newMatch();
  }

  get view(): MatchView {
    return this.match.viewFor(YOU);
  }

  get feed(): FeedEntry[] {
    return this.tracker.feed;
  }

  get lastShot(): Shot | null {
    return this.tracker.lastShot;
  }

  get notice(): string {
    return this.tracker.lastShot ? shotNotice(this.tracker.lastShot, YOU) : '';
  }

  /** Stops the bot and the clock. Call when leaving the game. */
  stop(): void {
    clearTimeout(this.timer);
    this.clock?.stop();
  }

  /** Milliseconds left on the turn clock, or null when no clock runs. */
  msLeft(): number | null {
    return this.clock?.remainingMs() ?? null;
  }

  newMatch(): void {
    this.stop();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    // Both players choose their cards before round 1 too, so the match starts in the deal.
    this.match = new Match({ seed, chooseHands: true });
    this.bot = new Bot(BOT, new Rng(seed ^ 0x9e3779b9));
    this.clock = new MatchTimer(this.match, (result) => this.onClockTimeout(result));
    this.error = '';
    this.tracker = new FeedTracker();
    this.schedule();
  }

  act(action: Action): Result {
    const result = this.match.dispatch(action);
    if (!result.ok) {
      this.error = result.error;
      return result;
    }
    this.error = '';
    this.absorb(result.events);
    this.schedule();
    return result;
  }

  private absorb(events: GameEvent[]): void {
    this.tracker.absorb(events, this.match.state.round);
  }

  /** The turn clock ran out: the engine already passed the turn (or let the attack through). */
  private onClockTimeout(result: Result): void {
    if (result.ok) this.absorb(result.events);
    this.schedule();
    this.onChange();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.clock?.sync();
    const s = this.match.state;

    if (s.phase === 'betweenRounds' && s.deal && s.deal.picks[BOT] === null) {
      this.timer = setTimeout(() => this.botMove(), BOT_DEAL_MS);
    } else if (s.phase === 'playing' && s.active === BOT) {
      this.timer = setTimeout(() => this.botMove(), BOT_MOVE_MS);
    } else if (s.phase === 'response' && s.pending) {
      const defender: PlayerId = s.pending.resolved.actor === YOU ? BOT : YOU;
      if (defender === BOT) this.timer = setTimeout(() => this.botMove(), BOT_ANSWER_MS);
    }
  }

  private botMove(): void {
    const m = this.match;
    let result: Result = { ok: false, error: 'The bot had no move.' };
    const action = this.bot.choose(m.viewFor(BOT));
    if (action) result = m.dispatch(action);
    if (!result.ok) {
      // Safety net: a bad bot move must never freeze the game.
      if (m.state.phase === 'response') result = m.dispatch({ type: 'respond', player: BOT });
      else if (m.state.phase === 'betweenRounds') {
        const picks = m.suggestHand(BOT);
        if (picks) result = m.dispatch({ type: 'chooseHand', player: BOT, picks });
      } else if (m.state.phase === 'playing' && m.state.active === BOT) {
        result = m.dispatch({ type: 'pass', player: BOT });
      }
    }
    if (result.ok) this.absorb(result.events);
    this.schedule();
    this.onChange();
  }
}
