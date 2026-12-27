import { describe, expect, it } from 'vitest';
import { Rng } from '../engine/rng';
import { EMOTES, EMOTE_IDS, isHeld } from '../net/emotes';
import { CHEER_ANSWER_MIN_MS, CHEER_YES_CHANCE, answerCheer, answerEmote, holdFor, offerCheer, reactToRound } from './emote';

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

describe('the bot and a raised glass', () => {
  it('says yes to most toasts, after a pause long enough for the glass to come up', () => {
    const rng = new Rng(21);
    let yes = 0;
    for (let i = 0; i < 500; i++) {
      const a = answerCheer(rng);
      if (a.accept) yes++;
      expect(a.afterMs).toBeGreaterThanOrEqual(CHEER_ANSWER_MIN_MS);
      expect(a.afterMs).toBeLessThanOrEqual(3300);
    }
    expect(yes / 500).toBeGreaterThan(CHEER_YES_CHANCE - 0.1);
    expect(yes / 500).toBeLessThan(CHEER_YES_CHANCE + 0.1);
    // It says no sometimes: a yes-man would feel like a script.
    expect(yes).toBeLessThan(500);
  });

  it('only raises a glass of its own after something kind, and not every time', () => {
    const rng = new Rng(8);
    let raised = 0;
    for (let i = 0; i < 500; i++) {
      expect(offerCheer('taunt', rng)).toBeNull();
      expect(offerCheer('neutral', rng)).toBeNull();
      const t = offerCheer('friendly', rng);
      if (t) {
        raised++;
        expect(t.afterMs).toBeGreaterThanOrEqual(2000);
        expect(t.afterMs).toBeLessThanOrEqual(3600);
      }
    }
    expect(raised).toBeGreaterThan(30);
    expect(raised).toBeLessThan(140);
  });
});
