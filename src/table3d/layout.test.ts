import { describe, expect, it } from 'vitest';
import type { MatchView } from '../engine/types';
import { Match } from '../engine/match';
import {
  DIE_REST_Y,
  FACE_NORMALS,
  FACE_VALUES,
  GLASS_COUNT,
  TABLE,
  TOSS_MS,
  cardSpots,
  diceSpots,
  glassSpots,
  hiddenQuat,
  makeToss,
  quatRotate,
  restQuat,
  seedOf,
  snapshotOf,
  tossPose,
} from './layout';

const close = (a: number[], b: number[], eps = 1e-6) => a.forEach((n, i) => expect(Math.abs(n - b[i])).toBeLessThan(eps));

describe('dice faces', () => {
  it('opposite faces add up to seven', () => {
    expect(FACE_VALUES[0] + FACE_VALUES[1]).toBe(7);
    expect(FACE_VALUES[2] + FACE_VALUES[3]).toBe(7);
    expect(FACE_VALUES[4] + FACE_VALUES[5]).toBe(7);
  });

  it('every value ends up on top, whatever the spin', () => {
    for (const yaw of [0, 0.3, -1.2, 3]) {
      for (let value = 1; value <= 6; value++) {
        const q = restQuat(value, yaw);
        const face = FACE_VALUES.indexOf(value as 1);
        close(quatRotate(q, FACE_NORMALS[face]), [0, 1, 0]);
      }
    }
  });
});

describe('hidden dice', () => {
  it('lie the same way whatever number they hold, because the pose never sees the number', () => {
    // hiddenQuat has no value parameter. The same place and round always give the same pose.
    expect(hiddenQuat(3, 1, 'opp', 0.2)).toEqual(hiddenQuat(3, 1, 'opp', 0.2));
    expect(hiddenQuat(3, 1, 'opp', 0.2)).not.toEqual(hiddenQuat(4, 1, 'opp', 0.2));
  });
});

describe('the toss', () => {
  const rest = restQuat(4, 0.4);
  const toss = makeToss([0, 3], [1, 1], rest, seedOf(1, 2, 3));

  it('starts at the hand and ends exactly at rest', () => {
    const first = tossPose(toss, 0);
    close(first.pos, [0, DIE_REST_Y, 3]);
    const end = tossPose(toss, TOSS_MS);
    close(end.pos, [1, DIE_REST_Y, 1]);
    close(end.quat, rest);
    expect(end.lift).toBe(0);
  });

  it('stays at rest afterwards and never goes under the cloth', () => {
    close(tossPose(toss, TOSS_MS * 3).pos, [1, DIE_REST_Y, 1]);
    for (let ms = 0; ms <= TOSS_MS; ms += 25) expect(tossPose(toss, ms).pos[1]).toBeGreaterThanOrEqual(DIE_REST_Y - 1e-9);
  });

  it('is the same every time for the same seed', () => {
    expect(makeToss([0, 3], [1, 1], rest, 5)).toEqual(makeToss([0, 3], [1, 1], rest, 5));
  });
});

describe('places on the table', () => {
  it('keeps dice, glasses and cards on the cloth, on the right side', () => {
    for (const side of ['me', 'opp'] as const) {
      const sign = side === 'me' ? 1 : -1;
      for (const count of [3, 4, 5]) {
        for (const s of diceSpots(count, side, 2)) {
          expect(Math.abs(s.x)).toBeLessThan(TABLE.halfW - 0.5);
          expect(Math.sign(s.z)).toBe(sign);
        }
      }
      expect(glassSpots(side)).toHaveLength(GLASS_COUNT);
      for (const g of glassSpots(side)) expect(Math.abs(g[0])).toBeLessThan(TABLE.halfW);
      for (const c of cardSpots(12, side)) expect(Math.abs(c.x)).toBeLessThan(TABLE.halfW);
      expect(cardSpots(12, side)).toHaveLength(8);
    }
  });

  it('puts the dice where they cannot overlap', () => {
    const spots = diceSpots(5, 'me', 7);
    for (let i = 1; i < spots.length; i++) expect(spots[i].x - spots[i - 1].x).toBeGreaterThan(0.85);
  });
});

describe('what the table is allowed to show', () => {
  it('is built from the player view, so the opponent only shows what the player may see', () => {
    const m = new Match({ seed: 4 });
    const view: MatchView = m.viewFor(0);
    const snap = snapshotOf(view);
    expect(snap.opp.dice.filter((d) => d !== null)).toHaveLength(1);
    expect(snap.me.dice.every((d) => typeof d === 'number')).toBe(true);
    expect(snap.target).toBe(view.target);
  });
});
