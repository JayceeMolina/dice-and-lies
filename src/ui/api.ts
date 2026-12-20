import type { Profile } from '../net/protocol';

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

export async function post(path: string, body: unknown): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await response.json()) as { ok?: boolean; error?: string } & Record<string, unknown>;
    if (!response.ok && !data.error) return { ok: false, error: 'The server said no.' };
    return { ok: data.ok === true, ...data };
  } catch {
    return { ok: false, unreachable: true, error: 'Cannot reach the game server. Is it still running?' };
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
const PROFILE_KEY = 'dal-profile';

/** Browser storage can be missing or blocked, so every read and write is allowed to fail quietly. */
export function saveSession(session: Session | null): void {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // Not saved. The game still works, it just cannot resume after a refresh.
  }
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
