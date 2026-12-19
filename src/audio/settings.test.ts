import { describe, expect, it } from 'vitest';
import { CHANNELS, channelGain, clamp01, defaultSettings, masterGain, parseSettings, serializeSettings, silent } from './settings';

describe('sound settings', () => {
  it('start with everything audible, and the music off for people who asked for calm', () => {
    const s = defaultSettings();
    for (const c of CHANNELS) expect(channelGain(s, c)).toBeGreaterThan(0);
    expect(masterGain(s)).toBeGreaterThan(0);
    expect(silent(s)).toBe(false);
    const calm = defaultSettings(true);
    expect(channelGain(calm, 'music')).toBe(0);
    expect(channelGain(calm, 'effects')).toBeGreaterThan(0);
  });

  it('a mute silences its own channel and "all" silences everything', () => {
    const s = defaultSettings();
    s.muted.effects = true;
    expect(channelGain(s, 'effects')).toBe(0);
    expect(channelGain(s, 'music')).toBeGreaterThan(0);
    s.muted.all = true;
    for (const c of CHANNELS) expect(channelGain(s, c)).toBe(0);
    expect(masterGain(s)).toBe(0);
    expect(silent(s)).toBe(true);
  });

  it('is silent when the master is down or every channel is down', () => {
    const a = defaultSettings();
    a.volume.master = 0;
    expect(silent(a)).toBe(true);
    const b = defaultSettings();
    for (const c of CHANNELS) b.volume[c] = 0;
    expect(silent(b)).toBe(true);
  });

  it('keeps volumes between 0 and 1', () => {
    expect(clamp01(-3)).toBe(0);
    expect(clamp01(7)).toBe(1);
    expect(clamp01(0.4)).toBe(0.4);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(clamp01(Infinity)).toBe(0);
  });

  it('survives a round trip through storage', () => {
    const s = defaultSettings();
    s.volume.music = 0.2;
    s.muted.effects = true;
    expect(parseSettings(serializeSettings(s))).toEqual(s);
  });

  it('ignores anything saved that is missing, broken or the wrong type, one value at a time', () => {
    const d = defaultSettings();
    expect(parseSettings(null)).toEqual(d);
    expect(parseSettings('not json')).toEqual(d);
    expect(parseSettings('42')).toEqual(d);
    expect(parseSettings('null')).toEqual(d);
    const odd = parseSettings(JSON.stringify({ volume: { master: 5, music: 'loud', effects: -1 }, muted: { all: 'yes', music: true } }));
    expect(odd.volume.master).toBe(1);
    expect(odd.volume.music).toBe(d.volume.music);
    expect(odd.volume.effects).toBe(0);
    expect(odd.muted.all).toBe(false);
    expect(odd.muted.music).toBe(true);
  });

  it('ignores the bar ambience a version of the game that had it may have saved', () => {
    const old = JSON.stringify({ volume: { master: 0.5, music: 0.3, effects: 0.6, ambience: 0.9 }, muted: { all: false, music: false, effects: true, ambience: true } });
    const s = parseSettings(old);
    expect(s.volume).toEqual({ master: 0.5, music: 0.3, effects: 0.6 });
    expect(s.muted).toEqual({ all: false, music: false, effects: true });
  });
});
