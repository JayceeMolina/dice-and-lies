/**
 * The player's sound choices: four volumes and four mutes. Pure data and arithmetic, so it can be tested
 * without a browser. The choices are kept in this browser only (localStorage), and anything read back from there
 * is checked before it is used.
 */

export const CHANNELS = ['music', 'effects', 'ambience'] as const;
export type Channel = (typeof CHANNELS)[number];
/** The master volume sits above the three channels. */
export type Slider = 'master' | Channel;
export type MuteKey = 'all' | Channel;

export interface SoundSettings {
  /** 0 to 1 for each of the master volume and the three channels. */
  volume: Record<Slider, number>;
  muted: Record<MuteKey, boolean>;
}

export const SOUND_LABELS: Record<Slider, string> = {
  master: 'Master',
  music: 'Music',
  effects: 'Sound effects',
  ambience: 'Bar ambience',
};

/** Whether this person asked their system for less motion. They start with the music off. */
export function defaultSettings(calm = false): SoundSettings {
  return {
    volume: { master: 0.7, music: 0.5, effects: 0.8, ambience: 0.4 },
    muted: { all: false, music: calm, effects: false, ambience: false },
  };
}

export const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

/** The loudness one channel should have: zero when it, or everything, is muted. The master volume is applied separately. */
export function channelGain(s: SoundSettings, c: Channel): number {
  return s.muted.all || s.muted[c] ? 0 : clamp01(s.volume[c]);
}

/** The master loudness: zero when everything is muted. */
export function masterGain(s: SoundSettings): number {
  return s.muted.all ? 0 : clamp01(s.volume.master);
}

/** True when nothing can be heard, so there is no point running the synthesiser. */
export function silent(s: SoundSettings): boolean {
  return masterGain(s) === 0 || CHANNELS.every((c) => channelGain(s, c) === 0);
}

/** Reads what was saved. Anything missing or odd falls back to the defaults, one value at a time. */
export function parseSettings(raw: string | null, calm = false): SoundSettings {
  const out = defaultSettings(calm);
  if (!raw) return out;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return out;
  }
  if (typeof data !== 'object' || data === null) return out;
  const { volume, muted } = data as { volume?: unknown; muted?: unknown };
  if (typeof volume === 'object' && volume !== null) {
    for (const k of ['master', ...CHANNELS] as Slider[]) {
      const n = (volume as Record<string, unknown>)[k];
      if (typeof n === 'number' && Number.isFinite(n)) out.volume[k] = clamp01(n);
    }
  }
  if (typeof muted === 'object' && muted !== null) {
    for (const k of ['all', ...CHANNELS] as MuteKey[]) {
      const b = (muted as Record<string, unknown>)[k];
      if (typeof b === 'boolean') out.muted[k] = b;
    }
  }
  return out;
}

export const serializeSettings = (s: SoundSettings): string => JSON.stringify({ volume: s.volume, muted: s.muted });
