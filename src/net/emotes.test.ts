import { describe, expect, it } from 'vitest';
import { EMOTES, EMOTE_IDS, WHEEL, cleanEmote, emoteAvailable, emoteSentence, isEmoteId, isHeld, needsHands, wheelDef } from './emotes';

describe('the emote list', () => {
  it('has the finger, and every gesture is described', () => {
    expect(EMOTE_IDS).toContain('finger');
    expect(EMOTE_IDS.length).toBe(11);
    for (const id of EMOTE_IDS) {
      const e = EMOTES[id];
      expect(e.label.length).toBeGreaterThan(0);
      expect(e.line.length).toBeGreaterThan(0);
      expect(['taunt', 'friendly', 'neutral']).toContain(e.mood);
      // A body emote says something in its bubble, and a hand emote needs no words.
      expect(e.hands.length === 0).toBe('bubble' in e);
    }
  });

  it('holds the finger, the thumbs and the beckon until they are lowered, and times the rest', () => {
    for (const id of ['finger', 'thumbsDown', 'thumbsUp', 'beckon'] as const) expect(isHeld(id)).toBe(true);
    for (const id of ['wave', 'clap', 'laugh', 'bored', 'sweat', 'gg'] as const) expect(isHeld(id)).toBe(false);
  });

  it('knows which ones need hands', () => {
    expect(needsHands('finger')).toBe(true);
    expect(needsHands('clap')).toBe(true);
    expect(needsHands('laugh')).toBe(false);
    expect(emoteAvailable('finger', false)).toBe('busy');
    expect(emoteAvailable('finger', true)).toBe('ready');
    expect(emoteAvailable('laugh', false)).toBe('ready');
  });

  it('accepts only names on the list, and null to lower', () => {
    expect(cleanEmote({ id: 'finger' })).toBe('finger');
    expect(cleanEmote({ id: null })).toBeNull();
    for (const bad of [undefined, null, 'finger', 4, [], { id: 'Finger' }, { id: '__proto__' }, { id: 'toString' }, { id: {} }, {}]) {
      expect(cleanEmote(bad), JSON.stringify(bad)).toBeUndefined();
    }
    expect(isEmoteId('constructor')).toBe(false);
  });

  it('has a smoke that takes both hands and lasts a set time', () => {
    expect(EMOTES.smoke.hands).toEqual(['main', 'off']);
    expect(isHeld('smoke')).toBe(false);
    expect(EMOTES.smoke.ms).toBeGreaterThan(6000);
    expect(emoteAvailable('smoke', false)).toBe('busy');
    expect(emoteSentence('Rook', 'smoke')).toMatch(/^Rook lights a cigarette/);
  });

  it('puts every emote and the toast in the wheel once, twelve in all', () => {
    expect(WHEEL.length).toBe(12);
    expect(new Set(WHEEL).size).toBe(12);
    for (const id of EMOTE_IDS) expect(WHEEL, id).toContain(id);
    expect(WHEEL).toContain('cheer');
    for (const id of WHEEL) expect(wheelDef(id).label.length).toBeGreaterThan(0);
  });

  it('keeps the toast out of the emotes, so it can never be sent as one', () => {
    expect(isEmoteId('cheer')).toBe(false);
    expect(EMOTE_IDS).not.toContain('cheer');
    expect(cleanEmote({ id: 'cheer' })).toBeUndefined();
  });

  it('makes a sentence for screen readers', () => {
    expect(emoteSentence('Rook', 'finger')).toBe('Rook shows you the finger.');
  });
});
