import { Bot } from '../bot/bot';
import { TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import { MatchTimer } from '../engine/timers';
import type { Action, GameEvent, MatchView, PlayerId, Result } from '../engine/types';

/** The last Drink Roulette shot, kept so the screen can show the glasses. */
export interface Shot {
  player: PlayerId;
  chance: number;
  eliminated: boolean;
  round: number;
}
import { feedItem, rouletteNotice, type FeedEntry, type FeedItem } from './text';

export const YOU: PlayerId = 0;
export const BOT: PlayerId = 1;

const BOT_MOVE_MS = 1000;
/** The bot waits the same time whenever it has to answer, so the pause itself tells you nothing. */
const BOT_ANSWER_MS = 2500;

/**
 * Runs one match: you against the bot. The only clock is the engine's MatchTimer (90 seconds per
 * turn, refreshed every turn). The screen only reads and sends actions.
 * The match is never created with replay recording, so no seed or hidden data reaches the page.
 */
export class Game {
  match!: Match;
  /** Outcome of the last Drink Roulette shot, shown until the next round starts. */
  notice = '';
  lastShot: Shot | null = null;
  /** Why your last action was refused, if it was. */
  error = '';
  /** "On the table": what both players may know has happened this round, oldest first. */
  feed: FeedEntry[] = [];
  private feedId = 0;
  /** Double Agent draws wait here until the card that triggered them has taken effect. */
  private heldDraws: FeedItem[] = [];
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

  /** Milliseconds left on the turn clock, or null when no clock runs. */
  msLeft(): number | null {
    return this.clock?.remainingMs() ?? null;
  }

  newMatch(): void {
    clearTimeout(this.timer);
    this.clock?.stop();
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.match = new Match({ seed });
    this.bot = new Bot(BOT, new Rng(seed ^ 0x9e3779b9));
    this.clock = new MatchTimer(this.match, (result) => this.onClockTimeout(result));
    const s = this.match.state;
    this.notice = '';
    this.lastShot = null;
    this.error = '';
    this.feed = [];
    this.feedId = 0;
    this.heldDraws = [];
    this.absorb([{ type: 'roundStarted', round: s.round, target: s.target, first: s.firstPlayer }]);
    this.schedule();
  }

  /** Send one of your actions. The caller redraws afterwards. */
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
    for (const e of events) {
      if (e.type === 'rouletteSpun') {
        this.lastShot = { player: e.player, chance: e.chance, eliminated: e.eliminated, round: this.match.state.round };
      }
      if (e.type === 'roundStarted') {
        this.notice = '';
        this.lastShot = null;
        this.feed = [];
        this.heldDraws = [];
      }
      const text = rouletteNotice(e, YOU);
      if (text) this.notice = text;

      const item = feedItem(e);
      if (!item) continue;
      if (item.kind === 'draw') {
        // Saying so now could name an attack that its target has not answered yet.
        this.heldDraws.push(item);
        continue;
      }
      this.addToFeed(item);
      if (item.kind === 'card') {
        for (const draw of this.heldDraws) this.addToFeed(draw);
        this.heldDraws = [];
      }
    }
  }

  private addToFeed(item: FeedItem): void {
    this.feed.push({ ...item, id: ++this.feedId });
    if (this.feed.length > 40) this.feed.shift();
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
