import { DEFAULT_LEVEL, isBotLevel, type BotLevel } from '../bot/levels';
import { cleanRoomCode, type Profile } from '../net/protocol';

/** The little web API the server offers. Every call goes to the page's own origin and nowhere else. */

export interface Session {
  room: string;
  token: string;
}

export interface ServerInfo {
  /** True when the server was started for other devices on the Wi-Fi to reach. */
  lan: boolean;
  /** Addresses other devices can open, in LAN mode. */
  addresses: string[];
  /** True when the game is running on a host on the internet, so a friend only needs the link and the code. */
  public: boolean;
}

/** A request that gets no answer for this long is given up on, so a dead connection cannot leave the page waiting. */
const REQUEST_TIMEOUT_MS = 10_000;

export async function post(path: string, body: unknown): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: stop.signal,
    });
    const data = (await response.json()) as { ok?: boolean; error?: string } & Record<string, unknown>;
    if (!response.ok && !data.error) return { ok: false, error: 'The server said no.' };
    return { ok: data.ok === true, ...data };
  } catch {
    return { ok: false, unreachable: true, error: 'Cannot reach the game server. Is it still running?' };
  } finally {
    clearTimeout(timer);
  }
}

export async function serverInfo(): Promise<ServerInfo | null> {
  try {
    const response = await fetch('/api/info');
    if (!response.ok) return null;
    const data = (await response.json()) as ServerInfo;
    return { lan: data.lan === true, public: data.public === true, addresses: Array.isArray(data.addresses) ? data.addresses.map(String) : [] };
  } catch {
    // Opened as a plain file, or the server is not there: the bot still works.
    return null;
  }
}

export async function createRoom(profile: Profile): Promise<{ session?: Session; error?: string }> {
  const r = await post('/api/create', { profile });
  return r.ok ? { session: { room: String(r.code), token: String(r.token) } } : { error: r.error ?? 'Could not start a game.' };
}

export async function joinRoom(code: string, profile: Profile): Promise<{ session?: Session; error?: string }> {
  const r = await post('/api/join', { code, profile });
  return r.ok ? { session: { room: String(r.code), token: String(r.token) } } : { error: r.error ?? 'Could not join that game.' };
}

const SESSION_KEY = 'dal-session';
const LAST_KEY = 'dal-last';
const PROFILE_KEY = 'dal-profile';
const LEVEL_KEY = 'dal-bot-level';
/** A room is closed by the server after three hours, so a remembered one is not worth offering for longer. */
const LAST_GAME_MS = 3 * 60 * 60_000;

/**
 * Browser storage can be missing or blocked, so every read and write is allowed to fail quietly.
 * The seat is kept in two places: in this tab (a refresh picks the game straight back up) and in the browser (so
 * closing the tab, or the phone shutting the browser down, still leaves a way back in from the lobby).
 */
export function saveSession(session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Not saved. The game still works, it just cannot resume after a refresh.
  }
  try {
    if (session) localStorage.setItem(LAST_KEY, JSON.stringify({ ...session, saved: Date.now() }));
  } catch {
    // Not saved. The lobby just will not offer to rejoin.
  }
}

/** Forgets the game everywhere: it ended, or the player chose to walk away from it. */
export function forgetGame(): void {
  saveSession(null);
  try {
    localStorage.removeItem(LAST_KEY);
  } catch {
    // Nothing to forget.
  }
}

/** The most recent game this browser was in, if it is recent enough to still exist. Not checked with the server. */
export function lastGame(now = Date.now()): Session | null {
  try {
    const raw = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null') as { room?: unknown; token?: unknown; saved?: unknown } | null;
    if (!raw || typeof raw.room !== 'string' || typeof raw.token !== 'string' || typeof raw.saved !== 'number') return null;
    if (raw.saved > now + 60_000 || now - raw.saved > LAST_GAME_MS) return null;
    return { room: raw.room, token: raw.token };
  } catch {
    return null;
  }
}

/** Asks the server whether a remembered game is still open. Null when it cannot tell (offline), so nothing is lost. */
export async function stillOpen(session: Session): Promise<boolean | null> {
  const r = await post('/api/ticket', { room: session.room, token: session.token });
  if (r.ok) return true;
  return r.gone === true ? false : null;
}

/** The room code from an invite link's `#join=ABCD`, which never leaves the browser. Null when there is none. */
export function inviteFromAddress(hash: string): string | null {
  const m = /^#join=([A-Za-z]{4})$/.exec(hash);
  return m ? cleanRoomCode(m[1]) : null;
}

/** The link to send a friend, or null when the address the host sees is not one a friend can open. */
export function inviteLink(info: ServerInfo | null, room: string, origin: string): string | null {
  if (!info) return null;
  if (info.public) return `${origin}/#join=${room}`;
  if (info.lan && info.addresses.length > 0) return `${info.addresses[0]}/#join=${room}`;
  return null;
}

export function loadSession(): Session | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? 'null') as Partial<Session> | null;
    return raw && typeof raw.room === 'string' && typeof raw.token === 'string' ? { room: raw.room, token: raw.token } : null;
  } catch {
    return null;
  }
}

const SHOT_KEY = 'dal-shot';

/** Remembers when a room's shot animation began, so a refresh in the middle carries on instead of replaying. */
export function rememberShot(room: string, id: number, start: number): void {
  try {
    sessionStorage.setItem(SHOT_KEY, JSON.stringify({ room, id, start }));
  } catch {
    // Not saved. A refresh will just play the animation again.
  }
}

export function recallShot(room: string, id: number): number | null {
  try {
    const raw = JSON.parse(sessionStorage.getItem(SHOT_KEY) ?? 'null') as { room?: unknown; id?: unknown; start?: unknown } | null;
    if (raw && raw.room === room && raw.id === id && typeof raw.start === 'number' && raw.start <= Date.now()) return raw.start;
  } catch {
    // Treated as not seen.
  }
  return null;
}

export function saveProfile(profile: Profile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Not saved.
  }
}

export function loadProfile(): Profile | null {
  try {
    const raw = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as Partial<Profile> | null;
    if (raw && typeof raw.name === 'string' && typeof raw.avatar === 'number') return { name: raw.name.slice(0, 16), avatar: raw.avatar };
  } catch {
    // Fall through to the default.
  }
  return null;
}

/** The bot you last chose to play, so the lobby opens with the same one picked. */
export function loadLevel(): BotLevel {
  try {
    const raw = localStorage.getItem(LEVEL_KEY);
    if (isBotLevel(raw)) return raw;
  } catch {
    // Fall through to the default.
  }
  return DEFAULT_LEVEL;
}

export function saveLevel(level: BotLevel): void {
  try {
    localStorage.setItem(LEVEL_KEY, level);
  } catch {
    // Not saved.
  }
}
