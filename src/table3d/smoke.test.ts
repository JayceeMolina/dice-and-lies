import { describe, expect, it } from 'vitest';
import { EMOTES } from '../net/emotes';
import { emoteFrame, emotePose, lowerAt, reached, type EmoteRun } from './emotes';
import { TABLE, across, handPoint, type HandPose, type Vec3 } from './layout';
import { CIG_EMBER, CIG_FILTER, FLAME_AT, FLICK_AT, LIGHTER, LIGHT_UP_AT, MOUTH, SMOKE_MS, smokeLook, smokePose } from './smoke';

const SIDES = ['me', 'opp'] as const;
const near = (a: Vec3, b: Vec3, d: number) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= d;
const finite = (p: HandPose) => [...p.pos, p.yaw, p.pitch, p.curl, p.roll ?? 0, ...(p.fingers ?? [])].every(Number.isFinite);

describe('the smoking emote', () => {
  it('fits inside the emote and ends just before the hands are lowered', () => {
    expect(EMOTES.smoke.ms).toBeGreaterThanOrEqual(SMOKE_MS);
    const run: EmoteRun = { id: 'smoke', n: 1, start: 0, stop: null };
    expect(lowerAt(run)).toBeGreaterThanOrEqual(SMOKE_MS - 1);
  });

  it('gives both hands a pose all the way through, for both seats', () => {
    for (const side of SIDES) {
      for (let ms = 0; ms <= EMOTES.smoke.ms; ms += 40) {
        for (const hand of ['main', 'off'] as const) {
          const p = emotePose('smoke', hand, ms, true, side)!;
          expect(p, `${side} ${hand} ${ms}`).not.toBeNull();
          expect(finite(p)).toBe(true);
        }
      }
    }
  });

  it('holds the cigarette between the first two fingers, which curl round it, with the other two curled tight', () => {
    const p = smokePose('me', 'main', 1000, true);
    expect(p.fingers![0]).toBeGreaterThan(0.3);
    expect(p.fingers![0]).toBeLessThan(0.8);
    expect(p.fingers![1]).toBe(p.fingers![0]);
    expect(p.fingers![2]).toBeGreaterThan(0.8);
    expect(p.fingers![3]).toBeGreaterThan(0.8);
    // The cigarette passes through the gap between those two fingers, not over the back of them.
    expect(Math.abs(CIG_FILTER[0] - (-0.215 + 0.143 / 2))).toBeLessThan(0.02);
  });

  it('holds the lighter in a closed fist, with its cap out on the thumb side', () => {
    const p = smokePose('me', 'off', 1000, true);
    for (const f of p.fingers!) expect(f).toBeGreaterThan(0.8);
    expect(LIGHTER.at[1]).toBeLessThan(0);
    expect(FLAME_AT[0]).toBeGreaterThan(LIGHTER.at[0] + LIGHTER.size[0] / 2);
  });

  it('points the cigarette away from the face when it is at the mouth, slightly up and to the side so it can be seen', () => {
    for (const side of SIDES) {
      const pose = smokePose(side, 'main', 3050, true);
      const filter = handPoint(pose, CIG_FILTER);
      const ember = handPoint(pose, CIG_EMBER);
      // In the seat's own terms: away from the face is forward. For the far seat that is towards you in the picture, never into the cut-out.
      const out = [ember[0] - filter[0], ember[1] - filter[1], ember[2] - filter[2]];
      expect(out[2], side).toBeLessThan(-0.3);
      expect(out[1], side).toBeGreaterThan(-0.05);
    }
  });

  it('puts the flame exactly on the end of the cigarette when it is lit', () => {
    for (const side of SIDES) {
      const ember = handPoint(smokePose(side, 'main', 1250, true), CIG_EMBER);
      const flame = handPoint(smokePose(side, 'off', 1250, true), FLAME_AT);
      expect(near(ember, flame, 0.03), `${side}: ${ember} vs ${flame}`).toBe(true);
    }
  });

  it('brings the cigarette to the mouth for each drag, and not in between', () => {
    for (const side of SIDES) {
      const mouth = across(side, MOUTH[side]);
      for (const ms of [2350, 2700, 3050, 5000, 5350]) {
        expect(near(handPoint(smokePose(side, 'main', ms, true), CIG_FILTER), mouth, 0.03), `${side} ${ms}`).toBe(true);
      }
      // Between the drags it is down at the side, well away from the face.
      expect(near(handPoint(smokePose(side, 'main', 4000, true), CIG_FILTER), mouth, 0.2)).toBe(false);
    }
  });

  it('lights the lighter before the cigarette, and the cigarette only once the flame is on it', () => {
    expect(smokeLook(FLICK_AT - 10, true).flame).toBe(0);
    expect(smokeLook(1250, true).flame).toBeGreaterThan(0.5);
    expect(smokeLook(LIGHT_UP_AT - 20, true).ember).toBe(0);
    expect(smokeLook(1700, true).ember).toBe(1);
    expect(smokeLook(1900, true).flame).toBe(0);
    expect(FLICK_AT).toBeLessThan(LIGHT_UP_AT);
  });

  it('glows brighter while drawing on it, and breathes smoke out after the draw and not before', () => {
    const rest = smokeLook(1900, true).glow;
    expect(smokeLook(2800, true).glow).toBeGreaterThan(rest + 0.8);
    expect(smokeLook(2800, true).exhale).toBe(0);
    expect(smokeLook(3500, true).exhale).toBeGreaterThan(20);
    expect(smokeLook(1000, true).exhale).toBe(0);
    // A second, smaller one.
    expect(smokeLook(5600, true).exhale).toBeGreaterThan(10);
    expect(smokeLook(SMOKE_MS + 100, true).exhale).toBe(0);
  });

  it('is out by the time the hands come down', () => {
    expect(smokeLook(SMOKE_MS, true).ember).toBe(0);
  });

  it('stands still with movement off: lit, no flame and no smoke', () => {
    expect(smokeLook(0, false)).toEqual(smokeLook(4000, false));
    expect(smokeLook(0, false).flame).toBe(0);
    expect(smokeLook(0, false).exhale).toBe(0);
    for (const side of SIDES) expect(smokePose(side, 'main', 100, false)).toEqual(smokePose(side, 'main', 4100, false));
  });

  it('keeps every hand above the table cloth, where the picture would otherwise move it off its mark', () => {
    for (const side of SIDES) {
      for (let ms = 0; ms <= SMOKE_MS; ms += 20) {
        for (const hand of ['main', 'off'] as const) {
          const p = smokePose(side, hand, ms, true);
          const w = across(side, p.pos);
          const overTable = Math.abs(w[0]) < TABLE.halfW + TABLE.rim && Math.abs(w[2]) < TABLE.halfD + TABLE.rim;
          if (overTable) expect(w[1], `${side} ${hand} ${ms}`).toBeGreaterThanOrEqual(0.3);
        }
      }
    }
  });

  it('keeps the far player\'s cigarette and hands in front of the cut-out, not behind it', () => {
    for (let ms = 0; ms <= SMOKE_MS; ms += 20) {
      const main = smokePose('opp', 'main', ms, true);
      for (const local of [CIG_FILTER, CIG_EMBER]) expect(across('opp', handPoint(main, local))[2], `${ms}`).toBeGreaterThan(-3.23);
      expect(across('opp', smokePose('opp', 'off', ms, true).pos)[2]).toBeGreaterThan(-3.23);
    }
  });

  it('moves smoothly: no hand jumps more than a short way between two frames', () => {
    for (const side of SIDES) {
      for (const hand of ['main', 'off'] as const) {
        let last = smokePose(side, hand, 0, true).pos;
        for (let ms = 16; ms <= SMOKE_MS; ms += 16) {
          const p = smokePose(side, hand, ms, true).pos;
          expect(Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]), `${side} ${hand} ${ms}`).toBeLessThan(0.12);
          last = p;
        }
      }
    }
  });

  it('brings the far player\'s hands to their own face and does not push them forward like the other gestures', () => {
    const pose = emotePose('smoke', 'main', 2700, true, 'opp')!;
    expect(reached('opp', pose, 'smoke')).toEqual(pose);
    expect(reached('opp', pose)).not.toEqual(pose);
  });

  it('rises from the hand that was there and goes back to rest afterwards', () => {
    const run: EmoteRun = { id: 'smoke', n: 1, start: 0, stop: null, side: 'me' };
    const first = emoteFrame(run, 'main', 0, true)!;
    expect(first.over).toBe(false);
    const stopped = emoteFrame({ ...run, stop: 6020 }, 'main', 6020 + 600, true)!;
    expect(stopped.over).toBe(true);
  });
});
