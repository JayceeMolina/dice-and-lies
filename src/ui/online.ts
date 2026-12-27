import { type Action, type MatchView, type PlayerId, type Result } from '../engine/types';
import type { CheerMove, CheerState } from '../net/cheer';
import { isHeld, type EmoteId, type EmoteSlot } from '../net/emotes';
import type { PeerInfo, ServerMessage, ServerState } from '../net/protocol';
import { post, type Session } from './api';
import type { GameApi, OnlineInfo } from './game';
import type { FeedEntry, Shot } from './text';
import { shotNotice } from './text';

/**
 * A game against another person. The match lives on the server: this class only listens for updates
 * and sends moves. It offers the same surface as the game against the bot, so the screen does not
 * care which one it is drawing.
 */
/** The server pings every 10 seconds. After this long without a word the connection is treated as dead. */
const SILENT_MS = 35_000;
/** When the page comes back to the front, a connection that has been quiet this long is replaced to be safe. */
const QUIET_MS = 15_000;

export class OnlineGame implements GameApi {
  error = '';
  readonly span: number = 90_000;
  private state: ServerState | null = null;
  private waitingFor: { me: PeerInfo; you: PlayerId } | null = null;
  private deadline: number | null = null;
  private source: EventSource | undefined;
  private offline = false;
  private ended = false;
  private awake: ReturnType<typeof setInterval> | undefined;
  private watch: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private delay = 1000;
  /** When anything last arrived on the live connection. The server sends a ping every ten seconds. */
  private heard = 0;
  /** What the clock showed when the server froze it, or null while it runs. */
  private frozen: number | null = null;
  /** What the clock showed when the connection dropped. While offline the bar waits there, as the server's clock does. */
  private offlineLeft: number | null = null;
  /** The connection being replaced. It stays open until its replacement is, so the opponent never sees a gap. */
  private old: EventSource | undefined;
  private opening = false;
  private readonly wake = (): void => this.nudge();
  private readonly wakeIfShown = (): void => {
    if (document.visibilityState === 'visible') this.nudge();
  };

  constructor(
    private readonly session: Session,
    private readonly onChange: () => void,
    /** Called when the game is over for good: the room closed, or you left. The reason may be empty. */
    private readonly onEnded: (reason: string) => void,
  ) {}

  connect(): void {
    // A free host puts a game to sleep after fifteen quiet minutes. While a room is open, one tiny request every
    // four minutes tells it people are still here. It carries nothing and stops when the room does.
    this.awake = setInterval(() => void fetch('/healthz', { cache: 'no-store' }).catch(() => undefined), 4 * 60_000);
    // A phone that went to sleep, a laptop that closed, Wi-Fi that came back: the browser does not always say the
    // connection died, so check when the page comes back, when the network does, and every few seconds in between.
    this.watch = setInterval(() => {
      if (this.source && Date.now() - this.heard > SILENT_MS) this.nudge();
    }, 5000);
    window.addEventListener('online', this.wake);
    window.addEventListener('pageshow', this.wake);
    document.addEventListener('visibilitychange', this.wakeIfShown);
    void this.open();
  }

  /**
   * Reconnects right now if the connection is down or has gone quiet, instead of waiting for the next retry.
   * A healthy connection is left alone.
   */
  private nudge(): void {
    if (this.ended || this.opening) return;
    const healthy = this.source !== undefined && !this.offline && Date.now() - this.heard < QUIET_MS;
    if (healthy) return;
    clearTimeout(this.retry);
    this.delay = 1000;
    void this.open();
  }

  private goOffline(): void {
    if (!this.offline) this.offlineLeft = this.countdown();
    this.offline = true;
  }

  /** The "Retry now" button. */
  retryNow(): void {
    if (this.ended) return;
    clearTimeout(this.retry);
    this.delay = 1000;
    if (!this.opening) void this.open();
  }

  /**
   * Opens the live connection. It is opened with a one-use ticket rather than the seat token, so the token never
   * appears in a web address (and so never in anyone's logs). Because a ticket works once, the browser's own
   * automatic reconnect cannot be used: this asks for a fresh ticket each time instead.
   */
  private async open(): Promise<void> {
    if (this.ended || this.opening) return;
    this.opening = true;
    const result = await post('/api/ticket', { room: this.session.room, token: this.session.token });
    this.opening = false;
    if (this.ended) return;
    if (!result.ok) {
      // Only a server that says the game is gone ends it. Not being able to reach the server, or being told to slow
      // down or wait, is worth another try.
      if (result.gone === true) return this.finish(result.error ?? 'This game is no longer available.');
      this.goOffline();
      this.onChange();
      return this.retryLater();
    }
    // Keep the connection being replaced until the new one is up: the server only sees you leave when the last
    // one closes, so your opponent is not told you dropped for the moment in between.
    if (this.source) {
      this.old?.close();
      this.old = this.source;
    }
    const source = new EventSource(`/api/events?ticket=${encodeURIComponent(String(result.ticket))}`);
    this.source = source;
    this.heard = Date.now();
    source.onopen = () => {
      if (this.source !== source) return;
      this.old?.close();
      this.old = undefined;
      this.heard = Date.now();
      this.offline = false;
      this.offlineLeft = null;
      this.delay = 1000;
      this.onChange();
    };
    source.onerror = () => {
      source.close();
      if (this.source !== source || this.ended) return;
      this.source = undefined;
      this.old?.close();
      this.old = undefined;
      this.goOffline();
      this.onChange();
      this.retryLater();
    };
    source.onmessage = (event: MessageEvent<string>) => {
      if (this.source !== source) return;
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      this.heard = Date.now();
      if (message.type === 'retry') {
        source.close();
        this.source = undefined;
        this.retryLater();
        return;
      }
      this.receive(message);
    };
  }

  private retryLater(): void {
    if (this.ended) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => void this.open(), this.delay);
    this.delay = Math.min(this.delay * 2, 10_000);
  }

  private receive(message: ServerMessage): void {
    switch (message.type) {
      case 'waiting':
        this.waitingFor = { me: message.me, you: message.you };
        this.state = null;
        break;
      case 'state':
        this.state = message.state;
        this.waitingFor = null;
        this.deadline = message.state.msLeft === null ? null : Date.now() + message.state.msLeft;
        // While the server holds the clock for a player who dropped, the bar stands still too.
        this.frozen = message.state.hold !== null ? message.state.msLeft : null;
        break;
      case 'ping':
        // Only proof the line is alive. Nothing changed, so nothing is redrawn.
        return;
      case 'closed':
        this.finish(message.reason);
        return;
    }
    this.onChange();
  }

  private finish(reason: string): void {
    if (this.ended) return;
    this.ended = true;
    this.shutdown();
    this.onEnded(reason);
  }

  private shutdown(): void {
    this.source?.close();
    this.old?.close();
    clearInterval(this.awake);
    clearInterval(this.watch);
    clearTimeout(this.retry);
    window.removeEventListener('online', this.wake);
    window.removeEventListener('pageshow', this.wake);
    document.removeEventListener('visibilitychange', this.wakeIfShown);
  }

  /** True until the second player has joined. */
  get waiting(): boolean {
    return this.state === null;
  }

  get you(): PlayerId {
    return this.state?.you ?? this.waitingFor?.you ?? 0;
  }

  get view(): MatchView {
    if (!this.state) throw new Error('The match has not started yet.');
    return this.state.view;
  }

  get feed(): FeedEntry[] {
    return this.state?.feed ?? [];
  }

  get lastShot(): Shot | null {
    return this.state?.shot ?? null;
  }

  get notice(): string {
    return this.state?.shot ? shotNotice(this.state.shot, this.you) : '';
  }

  get online(): OnlineInfo {
    const st = this.state;
    const me = st ? st.peers[st.you] : (this.waitingFor?.me ?? { name: '', avatar: 0, connected: true });
    return {
      room: this.session.room,
      me,
      opponent: st ? st.peers[st.you === 0 ? 1 : 0] : null,
      ready: st?.ready ?? [false, false],
      waiting: st === null,
      offline: this.offline,
      hold: st?.hold ? { opponent: st.hold.seat !== st.you, msLeft: st.hold.msLeft } : null,
      retryNow: () => this.retryNow(),
      sendReady: () => void this.send('/api/ready', {}),
      leave: () => void this.leave(),
    };
  }

  msLeft(): number | null {
    return this.offline && this.offlineLeft !== null ? this.offlineLeft : this.countdown();
  }

  private countdown(): number | null {
    if (this.frozen !== null) return this.frozen;
    return this.deadline === null ? null : Math.max(0, this.deadline - Date.now());
  }

  get emotes(): [EmoteSlot | null, EmoteSlot | null] {
    return this.state?.emotes ?? [null, null];
  }

  /** Gestures are only for show, so a refusal (the limit on how often, a dropped connection) is not worth a message. */
  emote(id: EmoteId | null): void {
    void post('/api/emote', { room: this.session.room, token: this.session.token, emote: { id } });
  }

  get cheer(): CheerState | null {
    return this.state?.cheer ?? null;
  }

  /** Like gestures, a toast is only for show: a refusal (too often, the other one already answered) is not worth a message. */
  cheerMove(move: CheerMove): void {
    void post('/api/cheer', { room: this.session.room, token: this.session.token, cheer: { move } });
  }

  emoteEnded(seat: PlayerId, n: number): void {
    // Only the player who made a gesture can put it down, and only one held up needs saying: the server lets the rest run out.
    const mine = this.state?.emotes[seat];
    if (seat === this.you && mine?.n === n && isHeld(mine.id)) this.emote(null);
  }

  act(action: Action): Result {
    void this.send('/api/act', { action });
    // The server decides. If it says no, the reason shows up in `error` a moment later.
    return { ok: true, events: [] };
  }

  newMatch(): void {
    void this.send('/api/ready', {});
  }

  async leave(): Promise<void> {
    await post('/api/leave', { room: this.session.room, token: this.session.token });
    this.finish('');
  }

  /** Stops listening without telling the server (for example when the page closes). */
  stop(): void {
    this.ended = true;
    this.shutdown();
  }

  private async send(path: string, body: Record<string, unknown>): Promise<void> {
    const result = await post(path, { room: this.session.room, token: this.session.token, ...body });
    const error = result.ok ? '' : (result.error ?? 'The server said no.');
    if (error !== this.error) {
      this.error = error;
      this.onChange();
    }
  }
}
