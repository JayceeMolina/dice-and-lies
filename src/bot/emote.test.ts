import { describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { EMOTES, EMOTE_IDS, isHeld } from '../net/emotes';
import { answerEmote, holdFor, reactToRound } from './emote';

describe('the bot at the table', () => {
  it('answers a taunt or a kindness now and then, with a gesture of the same mood, and never a neutral one', () => {
    const rng = new Rng(11);
    let taunts = 0;
    let kind = 0;
    for (let i = 0; i < 400; i++) {
      const t = answerEmote('finger', rng);
      if (t) {
        taunts++;
        expect(EMOTES[t.id].mood).toBe('taunt');
        expect(t.afterMs).toBeGreaterThanOrEqual(1200);
      }
      const k = answerEmote('wave', rng);
      if (k) {
        kind++;
        expect(EMOTES[k.id].mood).toBe('friendly');
      }
      expect(answerEmote('sweat', rng)).toBeNull();
    }
    expect(taunts).toBeGreaterThan(100);
    expect(taunts).toBeLessThan(250);
    expect(kind).toBeGreaterThan(150);
    expect(kind).toBeLessThan(300);
  });

  it('is quiet after a draw and only sometimes reacts to a round', () => {
    const rng = new Rng(5);
    let reacted = 0;
    for (let i = 0; i < 400; i++) {
      expect(reactToRound(null, rng)).toBeNull();
      const r = reactToRound(i % 2 === 0, rng);
      if (r) {
        reacted++;
        expect(EMOTE_IDS).toContain(r.id);
      }
    }
    expect(reacted).toBeGreaterThan(40);
    expect(reacted).toBeLessThan(160);
  });

  it('only ever holds a gesture for a few seconds', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 50; i++) expect(holdFor(rng)).toBeLessThanOrEqual(4200);
    expect(isHeld('finger')).toBe(true);
  });
});
