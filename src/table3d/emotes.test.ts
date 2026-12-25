import { describe, expect, it } from 'vitest';
import { EMOTE_IDS, EMOTES, type HandName } from '../net/emotes';
import { EMOTE_IN_MS, EMOTE_OUT_MS, bodyMove, emoteFrame, emotePose, lowerAt, type EmoteRun } from './emotes';
import { handRest, mixPose, seatPose, type HandPose } from './layout';

const finite = (p: HandPose) => {
  expect([...p.pos, p.yaw, p.pitch, p.curl, p.roll ?? 0, ...(p.fingers ?? []), p.thumb ?? 0, p.thumbOut ?? 0].every(Number.isFinite)).toBe(true);
};
const HANDS: HandName[] = ['main', 'off'];

describe('emote poses', () => {
  it('gives a pose to exactly the hands a gesture needs, and none to a body emote', () => {
    for (const id of EMOTE_IDS) {
      for (const hand of HANDS) {
        const pose = emotePose(id, hand, 700, true);
        const needs = (EMOTES[id].hands as readonly HandName[]).includes(hand);
        expect(pose !== null, `${id} ${hand}`).toBe(needs);
        if (pose) finite(pose);
      }
    }
  });

  it('raises the middle finger alone, with the others curled and the hand held up', () => {
    const p = emotePose('finger', 'main', 0, true)!;
    expect(p.fingers).toEqual([1, 0, 1, 1]);
    expect(p.pitch).toBeGreaterThan(1.2);
    expect(p.pos[1]).toBeGreaterThan(0.7);
  });

  it('points the thumb up for a thumbs up and down for a thumbs down', () => {
    const up = emotePose('thumbsUp', 'main', 0, false)!;
    const down = emotePose('thumbsDown', 'main', 0, false)!;
    expect(up.roll).toBeLessThan(0);
    expect(down.roll).toBeGreaterThan(0);
    expect(up.thumb).toBe(0);
    expect(down.thumb).toBe(0);
  });

  it('stands still when movement is off', () => {
    for (const id of EMOTE_IDS) {
      const a = emotePose(id, 'main', 100, false);
      const b = emotePose(id, 'main', 1900, false);
      expect(b).toEqual(a);
    }
  });

  it('moves when movement is on', () => {
    for (const id of ['finger', 'thumbsUp', 'thumbsDown', 'beckon', 'wave', 'clap'] as const) {
      expect(emotePose(id, 'main', 130, true)).not.toEqual(emotePose(id, 'main', 400, true));
    }
  });

  it('keeps the two clapping hands apart, mirrored and meeting in the middle', () => {
    for (let ms = 0; ms < 2400; ms += 37) {
      const m = emotePose('clap', 'main', ms, true)!;
      const o = emotePose('clap', 'off', ms, true)!;
      expect(m.pos[0]).toBeCloseTo(-o.pos[0], 6);
      expect(m.pos[0]).toBeGreaterThan(0.1);
      expect(m.roll).toBeCloseTo(-(o.roll ?? 0), 6);
    }
  });
});

describe('emote blending', () => {
  const run = (id: EmoteRun['id'], stop: number | null = null): EmoteRun => ({ id, n: 1, start: 1000, stop });

  it('starts at the resting hand and arrives at the gesture', () => {
    const rest = handRest('me', 'main');
    expect(emoteFrame(run('finger'), 'main', 1000, true)!.pose.pos).toEqual(rest.pos);
    const full = emoteFrame(run('finger'), 'main', 1000 + EMOTE_IN_MS + 5, true)!.pose;
    expect(full.fingers).toEqual([1, 0, 1, 1]);
  });

  it('leaves a hand alone that the gesture does not use', () => {
    expect(emoteFrame(run('finger'), 'off', 1500, true)).toBeNull();
    expect(emoteFrame(run('laugh'), 'main', 1500, true)).toBeNull();
  });

  it('goes back down to rest and then reports it is over', () => {
    const r = run('thumbsUp', 2000);
    expect(emoteFrame(r, 'main', 2000 + EMOTE_OUT_MS / 2, true)!.over).toBe(false);
    const end = emoteFrame(r, 'main', 2000 + EMOTE_OUT_MS + 1, true)!;
    expect(end.over).toBe(true);
    expect(end.pose.pos).toEqual(handRest('me', 'main').pos);
  });

  it('drops straight to rest, with no movement, when told to stop', () => {
    const end = emoteFrame(run('wave', 2000), 'main', 2001, false)!;
    expect(end.over).toBe(true);
  });

  it('lowers a timed gesture just before its time is up, and never a held one', () => {
    expect(lowerAt(run('finger'))).toBeNull();
    expect(lowerAt(run('wave'))).toBe(1000 + EMOTES.wave.ms - EMOTE_OUT_MS);
  });
});

describe('mixPose and seatPose with separate fingers', () => {
  const a: HandPose = { pos: [0, 0, 0], yaw: 0, pitch: 0, curl: 0 };
  const b: HandPose = { pos: [2, 0, 0], yaw: 0, pitch: 0, curl: 1, fingers: [1, 0, 1, 1], thumb: 0.5, thumbOut: 1 };

  it('lets an unset finger follow the curl while mixing', () => {
    expect(mixPose(a, b, 0.5).fingers).toEqual([0.5, 0, 0.5, 0.5]);
    expect(mixPose(a, b, 1).fingers).toEqual([1, 0, 1, 1]);
    expect(mixPose(a, b, 0).fingers).toEqual([0, 0, 0, 0]);
  });

  it('keeps the finger settings when the pose is turned to the other seat', () => {
    const turned = seatPose('opp', b);
    expect(turned.fingers).toEqual([1, 0, 1, 1]);
    expect(turned.thumbOut).toBe(1);
    expect(turned.pos[0]).toBe(-2);
  });
});

describe('body moves', () => {
  it('stay still outside the gesture and are bounded inside it', () => {
    for (const id of ['laugh', 'bored', 'sweat', 'gg'] as const) {
      const total = EMOTES[id].ms;
      expect(bodyMove(id, -1, total)).toEqual({ hop: 0, tilt: 0, shake: 0, bow: 0 });
      expect(bodyMove(id, total + 1, total)).toEqual({ hop: 0, tilt: 0, shake: 0, bow: 0 });
      for (let ms = 0; ms <= total; ms += 53) {
        const m = bodyMove(id, ms, total);
        expect(Math.abs(m.hop)).toBeLessThan(0.3);
        expect(Math.abs(m.tilt)).toBeLessThan(0.15);
        expect(Math.abs(m.shake)).toBeLessThan(0.06);
        expect(m.bow).toBeLessThan(0.3);
        expect(m.bow).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('does nothing for a hand emote', () => {
    expect(bodyMove('finger', 500, 0)).toEqual({ hop: 0, tilt: 0, shake: 0, bow: 0 });
  });
});
