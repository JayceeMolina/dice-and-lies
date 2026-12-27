import { describe, expect, it } from 'vitest';
import { CLINK_AT, CLINK_POINT, HELD_OUT, HOLD_AT, MEETING, REACH_MS, SIP_AT, TOAST_MS, toastPose } from './cheer';
import { GLASS, GLASS_COUNT, across, glassSpots, handRest, type Vec3 } from './layout';

const SIDES = ['me', 'opp'] as const;
const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the toast', () => {
  it('starts with the glass in its place and the hand at rest, and ends the same way, full', () => {
    for (const side of SIDES) {
      for (let i = 0; i < GLASS_COUNT; i++) {
        const spot = glassSpots(side)[i];
        const a = toastPose(side, spot, 0);
        expect(dist(a.glass, spot)).toBeLessThan(1e-6);
        expect(a.tilt).toBe(0);
        expect(a.liquid).toBe(1);
        const rest = handRest(side, 'main');
        expect(dist(a.hand.pos, rest.pos)).toBeLessThan(1e-6);
        const z = toastPose(side, spot, TOAST_MS);
        expect(dist(z.glass, spot), `${side} ${i}`).toBeLessThan(1e-6);
        expect(z.tilt).toBeCloseTo(0, 9);
        expect(z.liquid).toBe(1);
        expect(dist(z.hand.pos, rest.pos)).toBeLessThan(1e-6);
      }
    }
  });

  it('holds the glass out, in the same place on both sides turned round, once it is up', () => {
    const me = toastPose('me', glassSpots('me')[0], HOLD_AT);
    const opp = toastPose('opp', glassSpots('opp')[0], HOLD_AT);
    expect(dist(me.glass, HELD_OUT)).toBeLessThan(1e-6);
    expect(dist(opp.glass, across('opp', HELD_OUT))).toBeLessThan(1e-6);
  });

  it('touches the two glasses rim to rim over the middle, on the same height and line', () => {
    const me = toastPose('me', glassSpots('me')[2], CLINK_AT);
    const opp = toastPose('opp', glassSpots('opp')[4], CLINK_AT);
    expect(me.glass[1]).toBeCloseTo(opp.glass[1], 6);
    expect(me.glass[2]).toBeCloseTo(opp.glass[2], 6);
    // The two are one rim width apart at their tops, which is as close as glasses can be without overlapping.
    const gap = me.glass[0] - opp.glass[0];
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeGreaterThanOrEqual(GLASS.r * 1.9);
    expect(gap).toBeLessThanOrEqual(GLASS.r * 2.0);
    expect(me.glass[0]).toBeCloseTo(MEETING[0], 6);
    expect(CLINK_POINT[0]).toBe(0);
  });

  it('never lets the glasses pass through each other, even in the rebound', () => {
    for (let ms = 0; ms <= TOAST_MS; ms += 10) {
      const me = toastPose('me', glassSpots('me')[1], ms);
      const opp = toastPose('opp', glassSpots('opp')[1], ms);
      if (ms >= HOLD_AT && ms <= 2650) expect(me.glass[0] - opp.glass[0], `${ms}`).toBeGreaterThanOrEqual(GLASS.r * 1.9);
    }
  });

  it('takes a sip: tips the glass towards the drinker and leaves some in it, then fills it up when it is down', () => {
    const spot = glassSpots('me')[0];
    const sip = toastPose('me', spot, SIP_AT);
    expect(sip.tilt).toBeGreaterThan(0.8);
    expect(sip.tilt).toBeLessThan(1.3);
    const after = toastPose('me', spot, 3800);
    expect(after.liquid).toBeLessThan(0.7);
    expect(after.liquid).toBeGreaterThan(0.5);
    expect(toastPose('me', spot, 4800).liquid).toBe(1);
    // Never emptied: it is a sip, not a shot.
    for (let ms = 0; ms <= TOAST_MS; ms += 20) expect(toastPose('me', spot, ms).liquid).toBeGreaterThan(0.5);
  });

  it('tips towards whoever is drinking, on both sides', () => {
    for (const side of SIDES) {
      const spot = glassSpots(side)[0];
      const a = toastPose(side, spot, 2400);
      const b = toastPose(side, spot, SIP_AT);
      expect(b.tilt).toBeGreaterThan(a.tilt);
    }
  });

  it('keeps the hand with the glass the whole time it is lifted', () => {
    for (const side of SIDES) {
      const spot = glassSpots(side)[3];
      for (let ms = REACH_MS + 20; ms < 4390; ms += 20) {
        const p = toastPose(side, spot, ms);
        // The hand grips from the right and behind, about the same way each time.
        expect(dist(p.hand.pos, p.glass), `${side} ${ms}`).toBeLessThan(2);
        expect(dist(p.hand.pos, p.glass), `${side} ${ms}`).toBeGreaterThan(0.4);
      }
    }
  });

  it('is smooth: neither a glass nor a hand jumps between frames', () => {
    for (const side of SIDES) {
      const spot = glassSpots(side)[0];
      let last = toastPose(side, spot, 0);
      for (let ms = 10; ms <= TOAST_MS; ms += 10) {
        const p = toastPose(side, spot, ms);
                expect(dist(p.glass, last.glass), `glass ${side} ${ms}`).toBeLessThan(0.16);
        expect(dist(p.hand.pos, last.hand.pos), `hand ${side} ${ms}`).toBeLessThan(0.3);
        expect(Math.abs(p.tilt - last.tilt), `tilt ${side} ${ms}`).toBeLessThan(0.1);
        last = p;
      }
    }
  });

  it('keeps the glass above the table the whole time, and the lifted one clear of the glasses beside it', () => {
    for (const side of SIDES) {
      const spots = glassSpots(side);
      const spot = spots[2];
      for (let ms = 0; ms <= TOAST_MS; ms += 10) {
        const p = toastPose(side, spot, ms);
        expect(p.glass[1]).toBeGreaterThanOrEqual(spot[1] - 1e-6);
        // Once it moves sideways it is already high enough to pass over the others in the row.
        const aside = Math.hypot(p.glass[0] - spot[0], p.glass[2] - spot[2]);
        if (aside > 0.05) expect(p.glass[1], `${side} ${ms}`).toBeGreaterThan(spot[1] + GLASS.h);
      }
    }
  });
});
