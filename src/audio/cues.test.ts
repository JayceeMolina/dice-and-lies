import { describe, expect, it } from 'vitest';
import { DRINK_MS, DRINK_GAP_MS, KO_AT_MS, shotMs } from '../table3d/layout';
import { cuesFor, shotCues, type Heard, type SoundFrame } from './cues';

const frame = (over: Partial<SoundFrame> = {}): SoundFrame => ({ round: 1, you: 0, myTurn: false, feed: [], shot: null, shotElapsed: null, maxLosses: 0, ...over });
const names = (c: { cue: string }[]) => c.map((x) => x.cue);

describe('which sounds the table makes', () => {
  it('says nothing the first time it sees a game that is already under way', () => {
    expect(cuesFor(null, frame({ round: 3 })).cues).toEqual([]);
    expect(cuesFor(null, frame({ round: 1, feed: [{ id: 4, player: 0, kind: 'pass' }] })).cues).toEqual([]);
  });

  it('starts a brand new match with the chip and the throw', () => {
    const { cues } = cuesFor(null, frame());
    expect(names(cues)).toContain('chip');
    expect(names(cues)).toContain('diceRattle');
    expect(names(cues).filter((c) => c === 'diceLand')).toHaveLength(5);
  });

  it('treats a rematch as a fresh game, even though the numbers start again', () => {
    const late: Heard = { round: 5, feedId: 30, shotId: 4, myTurn: false };
    const { cues } = cuesFor(late, frame({ round: 1 }));
    expect(names(cues)).toContain('diceRattle');
    // Events in the new match are heard even though their ids are small.
    const next = cuesFor(cuesFor(late, frame({ round: 1 })).heard, frame({ round: 1, feed: [{ id: 1, player: 0, kind: 'pass' }] }));
    expect(names(next.cues)).toEqual(['pass']);
  });

  it('throws the dice again, once, when a new round starts', () => {
    const a = cuesFor(null, frame({ round: 2, feed: [{ id: 1, player: 0, kind: 'pass' }] }));
    const b = cuesFor(a.heard, frame({ round: 3 }));
    expect(names(b.cues)).toContain('diceRattle');
    // Drawing the same frame again is silent.
    expect(cuesFor(b.heard, frame({ round: 3 })).cues).toEqual([]);
  });

  it('plays each new public event once, by the kind of card, and never repeats an old one', () => {
    const start: Heard = { round: 1, feedId: 0, shotId: 0, myTurn: false };
    const feed = [
      { id: 1, player: 1 as const, kind: 'card' as const, card: 'Dice Shield' as const },
      { id: 2, player: 0 as const, kind: 'faceDown' as const },
    ];
    const first = cuesFor(start, frame({ feed }));
    expect(names(first.cues)).toEqual(expect.arrayContaining(['cardFlip', 'defense', 'cardPlace']));
    expect(cuesFor(first.heard, frame({ feed })).cues).toEqual([]);
    const more = cuesFor(first.heard, frame({ feed: [...feed, { id: 3, player: 1, kind: 'card', card: 'Curse' }] }));
    expect(names(more.cues)).toContain('sabotage');
    expect(names(more.cues)).not.toContain('defense');
  });

  it('plays a card sound for an attack that was blocked, from the defender\'s side', () => {
    const start: Heard = { round: 1, feedId: 0, shotId: 0, myTurn: false };
    const { cues } = cuesFor(start, frame({ feed: [{ id: 1, player: 0, kind: 'card', card: 'Curse', answeredBy: 'Nullify' }] }));
    const shield = cues.find((c) => c.cue === 'defense');
    expect(shield?.side).toBe('opp');
    expect(cues.find((c) => c.cue === 'sabotage')?.side).toBe('me');
  });

  it('staggers events that arrive in the same moment', () => {
    const start: Heard = { round: 1, feedId: 0, shotId: 0, myTurn: false };
    const { cues } = cuesFor(start, frame({ feed: [{ id: 1, player: 1, kind: 'pass' }, { id: 2, player: 0, kind: 'pass' }] }));
    expect(cues).toHaveLength(2);
    expect(cues[1].delay).toBeGreaterThan(cues[0].delay);
  });

  it('chimes when it becomes your turn, but not for the first look or a new round', () => {
    const start: Heard = { round: 1, feedId: 0, shotId: 0, myTurn: false };
    expect(names(cuesFor(start, frame({ myTurn: true })).cues)).toEqual(['turn']);
    expect(cuesFor(null, frame({ myTurn: true, round: 4 })).cues).toEqual([]);
    expect(names(cuesFor({ ...start, myTurn: true }, frame({ myTurn: true })).cues)).toEqual([]);
    expect(names(cuesFor(start, frame({ round: 2, myTurn: true })).cues)).not.toContain('turn');
  });

  it('plays a new shot once, from the right side, and not one that has already finished', () => {
    const start: Heard = { round: 1, feedId: 0, shotId: 0, myTurn: false };
    const shot = { id: 1, player: 1 as const, eliminated: false, drinks: 1 };
    const a = cuesFor(start, frame({ shot, shotElapsed: 0 }));
    expect(names(a.cues)).toEqual(expect.arrayContaining(['clink', 'gulp', 'tipOver', 'win']));
    for (const c of a.cues.filter((c) => c.cue === 'clink')) expect(c.side).toBe('opp');
    expect(cuesFor(a.heard, frame({ shot, shotElapsed: 400 })).cues).toEqual([]);
    expect(cuesFor(start, frame({ shot, shotElapsed: null })).cues).toEqual([]);
  });
});

describe('a shot', () => {
  it('runs in time with the animation: clink, three gulps, the glass down, then the result', () => {
    const c = shotCues(0, false, 0, 0);
    expect(names(c)).toEqual(['clink', 'gulp', 'gulp', 'gulp', 'tipOver', 'lose']);
    for (let i = 1; i < c.length; i++) expect(c[i].delay).toBeGreaterThanOrEqual(c[i - 1].delay);
    expect(c[c.length - 1].delay).toBeGreaterThan(DRINK_MS / 1000 - 0.01);
    expect(c.find((x) => x.cue === 'lose')?.side).toBeUndefined();
  });

  it('after All In it is drunk twice, one after the other, and only the second can knock them out', () => {
    const c = shotCues(0, false, 0, 0, 2);
    expect(names(c)).toEqual(['clink', 'gulp', 'gulp', 'gulp', 'tipOver', 'clink', 'gulp', 'gulp', 'gulp', 'tipOver', 'lose']);
    for (let i = 1; i < c.length; i++) expect(c[i].delay).toBeGreaterThanOrEqual(c[i - 1].delay);
    // The second drink starts a whole drink and a pause after the first, and the result waits for it to finish.
    const clinks = c.filter((x) => x.cue === 'clink');
    expect(clinks[1].delay - clinks[0].delay).toBeCloseTo((DRINK_MS + DRINK_GAP_MS) / 1000, 5);
    expect(c.at(-1)!.delay).toBeGreaterThan(shotMs(2) / 1000 - 0.01);

    const ko = shotCues(1, true, 0, 0, 2);
    expect(names(ko).filter((n) => n === 'knockout')).toHaveLength(1);
    expect(ko.find((x) => x.cue === 'knockout')!.delay).toBeCloseTo((DRINK_MS + DRINK_GAP_MS + KO_AT_MS) / 1000, 5);
    expect(names(ko).at(-1)).toBe('victory');
  });

  it('joins in half way through: the first drink is already over', () => {
    const late = shotCues(0, false, 0, DRINK_MS + DRINK_GAP_MS + 100, 2);
    expect(names(late)).toEqual(['clink', 'gulp', 'gulp', 'gulp', 'tipOver', 'lose']);
  });

  it('passes out on the knockout, and the other player wins the match', () => {
    expect(names(shotCues(0, true, 0, 0))).toContain('knockout');
    expect(names(shotCues(0, true, 0, 0)).at(-1)).toBe('defeat');
    expect(names(shotCues(1, true, 0, 0)).at(-1)).toBe('victory');
    expect(names(shotCues(1, false, 0, 0)).at(-1)).toBe('win');
  });

  it('joins in the middle: only what has not happened yet, with the delay shortened', () => {
    const c = shotCues(1, false, 0, 2000);
    expect(names(c)).not.toContain('clink');
    expect(names(c)).toContain('tipOver');
    for (const x of c) expect(x.delay).toBeGreaterThanOrEqual(0);
    expect(c.find((x) => x.cue === 'tipOver')?.delay).toBeCloseTo(0.9, 6);
  });
});
