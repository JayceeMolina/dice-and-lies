import { Bot } from '../bot/bot';
import { DEFAULT_LEVEL, botCharacter, type BotLevel } from '../bot/levels';
import { BOT_EMOTE_GAP_MS, answerCheer, answerEmote, holdFor, offerCheer, reactToRound, type BotEmote } from '../bot/emote';
import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { Action, GameEvent, MatchView, PlayerId, Result } from '../engine/types';
import { CHEER_CLINK_MS, CHEER_DECLINED_MS, CHEER_OFFER_MS, type CheerMove, type CheerState } from '../net/cheer';
import { EMOTES, isHeld, type EmoteId, type EmoteSlot } from '../net/emotes';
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
  /** Who you are playing when it is the bot: its name and picture. Absent in a game against a person, where `online` says. */
  readonly rival?: { name: string; avatar: number };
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
  /** The toast going on now, if any: who raised a glass, and whether it waits for an answer, is clinking or was turned down. */
  readonly cheer: CheerState | null;
  /** Raise a glass or put it down again, or answer the other player's. Only for show: nothing in the match changes. */
  cheerMove(move: CheerMove): void;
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
  cheer: CheerState | null = null;
  private cheerCount = 0;
  private cheerTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly onChange: () => void,
    /** How hard the bot plays. It keeps this level through rematches. */
    readonly level: BotLevel = DEFAULT_LEVEL,
  ) {
    this.newMatch();
  }

  get rival(): { name: string; avatar: number } {
    const who = botCharacter(this.level);
    return { name: who.name, avatar: who.avatar };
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
    this.dropCheer();
  }

  emote(id: EmoteId | null): void {
    this.setEmote(YOU, id);
    const reply = id === null ? null : answerEmote(id, this.botNiceties);
    if (reply) this.botEmote(reply);
    // A kind gesture now and then gets a raised glass back.
    const toast = id === null ? null : offerCheer(EMOTES[id].mood, this.botNiceties);
    if (toast) this.botToast(toast.afterMs);
  }

  /** True while the bot may not take its move: a toast is being drunk and the bot's hand is in it. */
  private toasting(): boolean {
    return this.cheer?.phase === 'clink';
  }

  /** Clears the toast, and the timer that would have ended it. */
  private dropCheer(): void {
    clearTimeout(this.cheerTimer);
    this.cheerTimer = undefined;
    this.cheer = null;
  }

  private setCheer(state: CheerState, ms: number): void {
    clearTimeout(this.cheerTimer);
    this.cheer = state;
    this.cheerTimer = setTimeout(() => {
      if (this.cheer !== state) return;
      this.cheer = null;
      this.onChange();
    }, ms);
  }

  cheerMove(move: CheerMove): void {
    const c = this.cheer;
    const phase = this.match.state.phase;
    if (move === 'offer') {
      if (c || phase === 'roulette' || phase === 'matchOver') return;
      this.setCheer({ from: YOU, n: ++this.cheerCount, phase: 'offer' }, CHEER_OFFER_MS);
      const { accept, afterMs } = answerCheer(this.botNiceties, botCharacter(this.level).cheerYes);
      const n = this.cheerCount;
      const timer = setTimeout(() => {
        this.emoteTimers.delete(timer);
        if (this.cheer?.n !== n || this.cheer.phase !== 'offer') return;
        if (accept) this.setCheer({ ...this.cheer, phase: 'clink' }, CHEER_CLINK_MS);
        else this.setCheer({ ...this.cheer, phase: 'declined' }, CHEER_DECLINED_MS);
        this.onChange();
      }, afterMs);
      this.emoteTimers.add(timer);
    } else if (c?.phase === 'offer') {
      if (move === 'cancel' && c.from === YOU) this.dropCheer();
      else if (move === 'accept' && c.from === BOT) this.setCheer({ ...c, phase: 'clink' }, CHEER_CLINK_MS);
      else if (move === 'decline' && c.from === BOT) this.setCheer({ ...c, phase: 'declined' }, CHEER_DECLINED_MS);
      else return;
    } else return;
    this.onChange();
  }

  /** The bot raises a glass a little later, if nothing else is going on. It takes it down again if you do not answer. */
  private botToast(afterMs: number): void {
    const timer = setTimeout(() => {
      this.emoteTimers.delete(timer);
      const phase = this.match.state.phase;
      if (this.cheer || phase === 'roulette' || phase === 'matchOver') return;
      this.setCheer({ from: BOT, n: ++this.cheerCount, phase: 'offer' }, CHEER_OFFER_MS);
      this.onChange();
    }, afterMs);
    this.emoteTimers.add(timer);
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
    this.bot = new Bot(BOT, new Rng(seed ^ 0x9e3779b9), botCharacter(this.level).options);
    this.botNiceties = new Rng(seed ^ 0x51ed270b);
    this.emotes[YOU] = null;
    this.emotes[BOT] = null;
    this.dropCheer();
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
    // The bot's hand is in the toast: it moves when the glasses are down.
    if (this.toasting()) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.botMove(), 600);
      return;
    }
    // Its raised glass goes down when it has a move to make: the game has the hand first.
    if (this.cheer?.phase === 'offer' && this.cheer.from === BOT) this.dropCheer();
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
