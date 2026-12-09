import { Bot } from '../bot/bot';
import { RESPONSE_PAUSE_MS, TURN_TIME_MS } from '../engine/config';
import { Match } from '../engine/match';
import { Rng } from '../engine/rng';
import type { Action, GameEvent, MatchView, PlayerId, Result } from '../engine/types';
import { describeEvent } from './text';

export const YOU: PlayerId = 0;
export const BOT: PlayerId = 1;

const BOT_MOVE_MS = 1000;
/** The bot waits the same time whenever it has to answer, so the pause itself tells you nothing. */
const BOT_ANSWER_MS = 2500;
const LOG_LIMIT = 100;

/** Runs one match: you against the bot. It owns the timers; the screen only reads and sends actions. */
export class Game {
  match!: Match;
  log: string[] = [];
  /** Outcome of the last Fate Roulette spin, shown until the next round starts. */
  notice = '';
  /** Why your last action was refused, if it was. */
  error = '';
  /** Length of the running countdown in ms (for the timer bar). */
  span = 0;
  private bot!: Bot;
  private deadline: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly onChange: () => void) {
    this.newMatch();
  }

  get view(): MatchView {
    return this.match.viewFor(YOU);
  }

  /** Milliseconds left on your turn or response timer, or null when no timer runs. */
  msLeft(): number | null {
    return this.deadline === null ? null : Math.max(0, this.deadline - Date.now());
  }

  newMatch(): void {
    clearTimeout(this.timer);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.match = new Match({ seed });
    this.bot = new Bot(BOT, new Rng(seed ^ 0x9e3779b9));
    const s = this.match.state;
    this.log = [];
    this.notice = '';
    this.error = '';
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
      const text = describeEvent(e, YOU);
      if (text) this.log.push(text);
      if (e.type === 'roundStarted') this.notice = '';
      if (e.type === 'rouletteSpun' && text) this.notice = text;
    }
    if (this.log.length > LOG_LIMIT) this.log.splice(0, this.log.length - LOG_LIMIT);
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.deadline = null;
    const s = this.match.state;

    if (s.phase === 'playing') {
      if (s.active === BOT) this.timer = setTimeout(() => this.botMove(), BOT_MOVE_MS);
      else this.countdown(TURN_TIME_MS, { type: 'pass', player: YOU });
    } else if (s.phase === 'response' && s.pending) {
      const defender: PlayerId = s.pending.resolved.actor === YOU ? BOT : YOU;
      if (defender === BOT) this.timer = setTimeout(() => this.botMove(), BOT_ANSWER_MS);
      else this.countdown(RESPONSE_PAUSE_MS, { type: 'respond', player: YOU });
    }
  }

  /** Start a timer that sends `onExpire` for you if you do nothing in time. */
  private countdown(ms: number, onExpire: Action): void {
    this.deadline = Date.now() + ms;
    this.span = ms;
    this.timer = setTimeout(() => {
      this.act(onExpire);
      this.onChange();
    }, ms);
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
