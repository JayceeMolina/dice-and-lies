import { Bot } from '../bot/bot';
import { BOT_EMOTE_GAP_MS, answerEmote, holdFor, reactToRound, type BotEmote } from '../bot/emote';
import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { Action, GameEvent, MatchView, PlayerId, Result } from '../engine/types';
import { isHeld, type EmoteId, type EmoteSlot } from '../net/emotes';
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
  /** The gesture each seat is making right now, by seat. Only for show. */
  readonly emotes: [EmoteSlot | null, EmoteSlot | null];
  /** Make a gesture, or lower the one you are holding with `null`. */
  emote(id: EmoteId | null): void;
  /**
   * The screen is done showing a gesture: it ran its time, was lowered, or was put down because the hands were needed
   * for the game. Gestures held up are lowered for good when it was yours.
   */
  emoteEnded(seat: PlayerId, n: number): void;
}

const BOT_MOVE_MS = 1000;
/** The bot waits the same time whenever it has to answer, so the pause itself tells you nothing. */
const BOT_ANSWER_MS = 2500;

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
  readonly emotes: [EmoteSlot | null, EmoteSlot | null] = [null, null];
  private emoteCount = 0;
  private botNiceties!: Rng;
  private botEmoteAt = 0;
  private emoteTimers = new Set<ReturnType<typeof setTimeout>>();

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
    for (const t of this.emoteTimers) clearTimeout(t);
    this.emoteTimers.clear();
  }

  emote(id: EmoteId | null): void {
    this.setEmote(YOU, id);
    const reply = id === null ? null : answerEmote(id, this.botNiceties);
    if (reply) this.botEmote(reply);
  }

  emoteEnded(seat: PlayerId, n: number): void {
    if (this.emotes[seat]?.n !== n) return;
    this.emotes[seat] = null;
    this.onChange();
  }

  private setEmote(seat: PlayerId, id: EmoteId | null): void {
    this.emotes[seat] = id === null ? null : { id, n: ++this.emoteCount };
    this.onChange();
  }

  /** The bot makes a gesture a little later, if it has not made one lately, and lowers a held one after a few seconds. */
  private botEmote(plan: BotEmote): void {
    const timer = setTimeout(() => {
      this.emoteTimers.delete(timer);
      const now = Date.now();
      if (now - this.botEmoteAt < BOT_EMOTE_GAP_MS) return;
      this.botEmoteAt = now;
      this.setEmote(BOT, plan.id);
      const n = this.emotes[BOT]?.n;
      if (isHeld(plan.id) && n !== undefined) {
        const lower = setTimeout(() => {
          this.emoteTimers.delete(lower);
          if (this.emotes[BOT]?.n === n) this.setEmote(BOT, null);
        }, holdFor(this.botNiceties));
        this.emoteTimers.add(lower);
      }
    }, plan.afterMs);
    this.emoteTimers.add(timer);
  }

  /** Milliseconds left on the turn clock, or null when no clock runs. */
  msLeft(): number | null {
    return this.clock?.remainingMs() ?? null;
  }

  newMatch(): void {
    this.stop();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.match = new Match({ seed });
    this.bot = new Bot(BOT, new Rng(seed ^ 0x9e3779b9));
    this.botNiceties = new Rng(seed ^ 0x51ed270b);
    this.emotes[YOU] = null;
    this.emotes[BOT] = null;
    this.clock = new MatchTimer(this.match, (result) => this.onClockTimeout(result));
    const s = this.match.state;
    this.error = '';
    this.tracker = new FeedTracker();
    this.absorb([{ type: 'roundStarted', round: s.round, target: s.target, first: s.firstPlayer }]);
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
    for (const e of events) {
      if (e.type !== 'roundEnded') continue;
      const { winner, loser } = e.result;
      const botWon = winner === null || loser === null ? null : winner === BOT;
      const reaction = reactToRound(botWon, this.botNiceties);
      if (reaction) this.botEmote(reaction);
    }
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

    if (s.phase === 'playing' && s.active === BOT) {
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
      else if (m.state.phase === 'playing' && m.state.active === BOT) {
        result = m.dispatch({ type: 'pass', player: BOT });
      }
    }
    if (result.ok) this.absorb(result.events);
    this.schedule();
    this.onChange();
  }
}
