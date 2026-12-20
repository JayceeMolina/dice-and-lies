import { type Action, type MatchView, type PlayerId, type Result } from '../engine/types';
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
  private retry: ReturnType<typeof setTimeout> | undefined;
  private delay = 1000;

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
    void this.open();
  }

  /**
   * Opens the live connection. It is opened with a one-use ticket rather than the seat token, so the token never
   * appears in a web address (and so never in anyone's logs). Because a ticket works once, the browser's own
   * automatic reconnect cannot be used: this asks for a fresh ticket each time instead.
   */
  private async open(): Promise<void> {
    if (this.ended) return;
    const result = await post('/api/ticket', { room: this.session.room, token: this.session.token });
    if (this.ended) return;
    if (!result.ok) {
      // The server answered and the game is gone, or it could not be reached: only the second is worth another try.
      if (result.unreachable === true) {
        this.offline = true;
        this.onChange();
        return this.retryLater();
      }
      return this.finish(result.error ?? 'This game is no longer available.');
    }
    const source = new EventSource(`/api/events?ticket=${encodeURIComponent(String(result.ticket))}`);
    this.source = source;
    source.onopen = () => {
      this.offline = false;
      this.delay = 1000;
      this.onChange();
    };
    source.onerror = () => {
      source.close();
      if (this.source === source) this.source = undefined;
      if (this.ended) return;
      this.offline = true;
      this.onChange();
      this.retryLater();
    };
    source.onmessage = (event: MessageEvent<string>) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === 'retry') {
        source.close();
        if (this.source === source) this.source = undefined;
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
        break;
      case 'closed':
        this.finish(message.reason);
        return;
    }
    this.onChange();
  }

  private finish(reason: string): void {
    if (this.ended) return;
    this.ended = true;
    this.source?.close();
    clearInterval(this.awake);
    clearTimeout(this.retry);
    this.onEnded(reason);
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
      sendReady: () => void this.send('/api/ready', {}),
      leave: () => void this.leave(),
    };
  }

  msLeft(): number | null {
    return this.deadline === null ? null : Math.max(0, this.deadline - Date.now());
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
    this.source?.close();
    clearInterval(this.awake);
    clearTimeout(this.retry);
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
