import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetGame, inviteFromAddress, inviteLink, lastGame, loadSession, saveSession, type ServerInfo } from './api';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  };
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', fakeStorage());
  vi.stubGlobal('localStorage', fakeStorage());
});
afterEach(() => vi.unstubAllGlobals());

describe('remembering the game', () => {
  const session = { room: 'ABCD', token: 'a'.repeat(32) };

  it('keeps the seat for this tab and for the browser', () => {
    saveSession(session);
    expect(loadSession()).toEqual(session);
    expect(lastGame()).toEqual(session);
  });

  it('lets go of both when the game is over', () => {
    saveSession(session);
    forgetGame();
    expect(loadSession()).toBeNull();
    expect(lastGame()).toBeNull();
  });

  it('closing the tab (a fresh tab storage) still leaves the way back', () => {
    saveSession(session);
    vi.stubGlobal('sessionStorage', fakeStorage());
    expect(loadSession()).toBeNull();
    expect(lastGame()).toEqual(session);
  });

  it('stops offering a game after three hours, and ignores nonsense or a clock set in the future', () => {
    saveSession(session);
    const now = Date.now();
    expect(lastGame(now + 3 * 60 * 60_000 - 1000)).toEqual(session);
    expect(lastGame(now + 3 * 60 * 60_000 + 1000)).toBeNull();
    expect(lastGame(now - 10 * 60_000)).toBeNull();
    localStorage.setItem('dal-last', '{"room":4,"token":"x","saved":1}');
    expect(lastGame()).toBeNull();
    localStorage.setItem('dal-last', 'not json');
    expect(lastGame()).toBeNull();
  });

  it('copes with storage that refuses to work', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    vi.stubGlobal('sessionStorage', broken);
    vi.stubGlobal('localStorage', broken);
    expect(() => saveSession(session)).not.toThrow();
    expect(() => forgetGame()).not.toThrow();
    expect(loadSession()).toBeNull();
    expect(lastGame()).toBeNull();
  });
});

describe('invite links', () => {
  const info = (over: Partial<ServerInfo>): ServerInfo => ({ lan: false, public: false, addresses: [], ...over });

  it('reads only a clean four-letter code after #join=', () => {
    expect(inviteFromAddress('#join=abcd')).toBe('ABCD');
    expect(inviteFromAddress('#join=WXYZ')).toBe('WXYZ');
    expect(inviteFromAddress('')).toBeNull();
    expect(inviteFromAddress('#join=ABC')).toBeNull();
    expect(inviteFromAddress('#join=ABCDE')).toBeNull();
    expect(inviteFromAddress('#join=AB1D')).toBeNull();
    expect(inviteFromAddress('#join=ABCD&x=1')).toBeNull();
    expect(inviteFromAddress('#join=<img>')).toBeNull();
    // The room alphabet leaves out letters that look like digits.
    expect(inviteFromAddress('#join=AAAI')).toBeNull();
  });

  it('puts the code after the # so it never reaches a server log', () => {
    expect(inviteLink(info({ public: true }), 'ABCD', 'https://dice.example')).toBe('https://dice.example/#join=ABCD');
    expect(inviteLink(info({ lan: true, addresses: ['http://192.168.1.5:5173'] }), 'ABCD', 'http://localhost:5173')).toBe('http://192.168.1.5:5173/#join=ABCD');
  });

  it('offers no link when a friend could not open it', () => {
    expect(inviteLink(info({}), 'ABCD', 'http://localhost:5173')).toBeNull();
    expect(inviteLink(info({ lan: true }), 'ABCD', 'http://localhost:5173')).toBeNull();
    expect(inviteLink(null, 'ABCD', 'http://localhost:5173')).toBeNull();
  });
});
