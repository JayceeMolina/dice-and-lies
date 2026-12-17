import { describe, expect, it } from 'vitest';
import type { MatchView } from '../engine/types';
import { Match } from '../engine/match';
import {
  DIE_REST_Y,
  DRINK_MS,
  FACE_NORMALS,
  FACE_VALUES,
  GLASS,
  GLASS_COUNT,
  HOVER_IN_MS,
  HOVER_OUT_MS,
  HOVER_SCALE,
  KO_AT_MS,
  PLACE_MS,
  PLAY_MS,
  RIM_TOP,
  TABLE,
  THROW_MS,
  THROW_RELEASE_MS,
  TOSS_MS,
  cardSpots,
  carryHand,
  diceSpots,
  drinkPose,
  eventsOf,
  faintAmount,
  fallAngle,
  glassSpots,
  handRest,
  hiddenQuat,
  hoverSpot,
  inPalm,
  makeToss,
  mouthSpot,
  pileSpot,
  placePose,
  playPose,
  quatRotate,
  restQuat,
  seedOf,
  snapshotOf,
  throwFrom,
  throwHand,
  tossPose,
  type CardPose,
  type HandPose,
  type Vec3,
} from './layout';
import type { FeedEntry, Shot } from '../ui/text';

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

const SIDES = ['me', 'opp'] as const;
const finite = (v: number[]) => v.every((n) => Number.isFinite(n));
const poseFinite = (p: HandPose) => finite(p.pos) && finite([p.yaw, p.pitch, p.curl, p.roll ?? 0]);

describe('glasses', () => {
  it('stand clear of each other, and your opponent\'s stand on the far rim where their dice cannot hide them', () => {
    for (const side of SIDES) {
      const spots = glassSpots(side);
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][2] - spots[j][2])).toBeGreaterThan(GLASS.r * 2);
        }
      }
    }
    for (const g of glassSpots('opp')) {
      expect(g[1]).toBe(RIM_TOP);
      expect(g[2]).toBeLessThan(-TABLE.halfD);
    }
    for (const g of glassSpots('me')) {
      expect(g[1]).toBe(0);
      expect(g[2]).toBeGreaterThan(0);
    }
  });
});

describe('the drink', () => {
  for (const side of SIDES) {
    const spots = glassSpots(side);

    it(`${side}: starts full on its spot and ends empty, on its side, on the same spot`, () => {
      for (const spot of spots) {
        const a = drinkPose(side, spot, 0);
        close(a.glass, spot);
        expect(a.tilt).toBe(0);
        expect(a.roll).toBe(0);
        expect(a.liquid).toBe(1);
        const z = drinkPose(side, spot, DRINK_MS);
        expect(z.glass[0]).toBeCloseTo(spot[0], 6);
        expect(z.glass[2]).toBeCloseTo(spot[2], 6);
        // Lying on its side, its middle is as high as its radius above where it stood.
        expect(z.glass[1]).toBeCloseTo(spot[1] + GLASS.r, 6);
        expect(z.roll).toBeCloseTo(Math.PI / 2, 6);
        expect(z.liquid).toBe(0);
        expect(z.tilt).toBeCloseTo(0, 6);
      }
    });

    it(`${side}: goes to the face, tips right over, and never gets its liquid back`, () => {
      const spot = spots[2];
      const mouth = mouthSpot(side, spot);
      const there = drinkPose(side, spot, 1800).glass;
      close(there, mouth, 1e-6);
      let maxTilt = 0;
      let last = 1;
      for (let ms = 0; ms <= DRINK_MS; ms += 20) {
        const p = drinkPose(side, spot, ms);
        expect(poseFinite(p.hand)).toBe(true);
        expect(finite(p.glass)).toBe(true);
        expect(p.liquid).toBeLessThanOrEqual(last + 1e-9);
        last = p.liquid;
        maxTilt = Math.max(maxTilt, p.tilt);
        // Never through the cloth or the rim.
        expect(p.glass[1]).toBeGreaterThanOrEqual(spot[1] - 1e-9);
      }
      expect(maxTilt).toBeGreaterThan(1.9);
    });

    it(`${side}: the hand starts and ends at rest, and holds the glass while it is up`, () => {
      const spot = spots[0];
      const rest = handRest(side, 'main');
      close(drinkPose(side, spot, 0).hand.pos, rest.pos);
      close(drinkPose(side, spot, DRINK_MS).hand.pos, rest.pos, 1e-6);
      // While the glass is lifted the hand is within a hand's width of it, whichever side drinks.
      for (let ms = 800; ms <= 2200; ms += 100) {
        const p = drinkPose(side, spot, ms);
        expect(Math.hypot(p.hand.pos[0] - p.glass[0], p.hand.pos[1] - p.glass[1], p.hand.pos[2] - p.glass[2])).toBeLessThan(1.3);
      }
    });
  }

  it('is the same length as the 2D screen\'s shot, and the faint comes after the glass reaches the mouth', () => {
    expect(KO_AT_MS).toBeLessThan(DRINK_MS);
    expect(KO_AT_MS).toBeGreaterThan(1900);
  });
});

describe('passing out', () => {
  it('stays upright until the drink hits, then falls and lies still', () => {
    expect(fallAngle(0)).toBe(0);
    expect(fallAngle(KO_AT_MS - 1)).toBe(0);
    expect(fallAngle(KO_AT_MS + 800)).toBeGreaterThan(1.3);
    expect(fallAngle(KO_AT_MS + 800)).toBeLessThan(1.6);
    expect(fallAngle(KO_AT_MS + 200)).toBeLessThan(fallAngle(KO_AT_MS + 500));
  });

  it('closes your eyes from open to shut', () => {
    expect(faintAmount(0)).toBe(0);
    expect(faintAmount(DRINK_MS)).toBe(1);
    expect(faintAmount(KO_AT_MS + 200)).toBeGreaterThan(0);
    expect(faintAmount(KO_AT_MS + 200)).toBeLessThan(1);
  });
});

describe('the throw', () => {
  for (const side of SIDES) {
    const row: [number, number] = [0.4, side === 'me' ? 1 : -1];

    it(`${side}: starts and ends with the hand at rest, and is open when the dice fly`, () => {
      const rest = handRest(side, 'main');
      close(throwHand(side, row, 0).pos, rest.pos);
      close(throwHand(side, row, THROW_MS).pos, rest.pos);
      expect(throwHand(side, row, THROW_RELEASE_MS).curl).toBeLessThan(0.2);
      for (let ms = 0; ms <= THROW_MS; ms += 25) expect(poseFinite(throwHand(side, row, ms))).toBe(true);
    });

    it(`${side}: the dice leave the hand above the cloth, on their own side of the middle or just past it`, () => {
      const from = throwFrom(side, row);
      expect(from[1]).toBeGreaterThanOrEqual(DIE_REST_Y);
      expect(Math.abs(from[2])).toBeLessThan(TABLE.halfD + 1.5);
    });

    it(`${side}: a die lies where it was, then rides in the palm`, () => {
      const at: Vec3 = [row[0], DIE_REST_Y, row[1]];
      close(inPalm(side, row, at, 0), at);
      const later = inPalm(side, row, at, 500);
      const hand = throwHand(side, row, 500);
      expect(Math.hypot(later[0] - hand.pos[0], later[1] - hand.pos[1], later[2] - hand.pos[2])).toBeLessThan(0.8);
    });
  }
});

describe('cards in flight', () => {
  const pile = pileSpot(2);

  it('a card set face down lands exactly on its spot, face down and flat', () => {
    const to = cardSpots(3, 'me')[1];
    const from: Vec3 = [1, 2, 4];
    close(placePose(from, 0, to, 0).pos, from);
    const end = placePose(from, 0, to, PLACE_MS);
    close(end.pos, [to.x, to.y, to.z]);
    expect(end.pitch).toBe(0);
    expect(end.yaw).toBeCloseTo(to.yaw, 9);
    // It flies in an arc, so it is higher in the middle than a straight line between the ends would be.
    expect(placePose(from, 0, to, PLACE_MS / 2).pos[1]).toBeGreaterThan((from[1] + to.y) / 2 + 0.5);
  });

  for (const side of SIDES) {
    it(`${side}: a played card rises to be read, then lands face up on the pile`, () => {
      const hover = hoverSpot(side);
      const from: CardPose = { pos: side === 'me' ? [0, 0.4, 3.5] : [0, 0.4, -2.6], yaw: side === 'me' ? 0 : Math.PI, pitch: -0.2 };
      close(playPose(from, side, pile, 0).pos, from.pos);
      const mid = playPose(from, side, pile, (HOVER_IN_MS + HOVER_OUT_MS) / 2);
      expect(mid.pos[0]).toBeCloseTo(hover[0], 1);
      expect(mid.pos[2]).toBeCloseTo(hover[2], 1);
      expect(mid.scale).toBe(HOVER_SCALE);
      const end = playPose(from, side, pile, PLAY_MS);
      close(end.pos, [pile.x, pile.y, pile.z]);
      expect(end.pitch).toBeCloseTo(-Math.PI, 9);
      expect(end.scale).toBe(1);
      // Whichever way it was facing, it ends the turn the shortest way round, so it never spins back.
      expect(Math.cos(end.yaw - pile.yaw)).toBeCloseTo(1, 9);
      expect(end.yaw).toBeGreaterThanOrEqual(0);
      for (let ms = 0; ms <= PLAY_MS; ms += 20) {
        const p = playPose(from, side, pile, ms);
        expect(finite(p.pos) && finite([p.yaw, p.pitch, p.scale ?? 1])).toBe(true);
      }
    });
  }

  it('the other hand reaches for a card, follows it, lets go and goes home', () => {
    for (const side of SIDES) {
      const card = (ms: number): Vec3 => [ms * 0.001, 0.5, side === 'me' ? 3 : -3];
      const rest = handRest(side, 'off');
      close(carryHand(side, card, 900, 0).pos, rest.pos);
      close(carryHand(side, card, 900, 900 + 450).pos, rest.pos, 1e-6);
      for (let ms = 0; ms <= 1500; ms += 30) expect(poseFinite(carryHand(side, card, 900, ms))).toBe(true);
    }
  });
});

describe('a toss from the hand', () => {
  it('leaves at the height of the hand and still lands exactly at rest', () => {
    const rest = restQuat(2, 0.1);
    const toss = makeToss([0, 3], [1, 1], rest, 9, 1.4);
    expect(tossPose(toss, 0).pos[1]).toBeCloseTo(DIE_REST_Y + 1.4, 6);
    close(tossPose(toss, TOSS_MS).pos, [1, DIE_REST_Y, 1]);
    for (let ms = 0; ms <= TOSS_MS; ms += 25) expect(tossPose(toss, ms).pos[1]).toBeGreaterThanOrEqual(DIE_REST_Y - 1e-9);
  });
});

describe('what happened, as the table sees it', () => {
  const feed: FeedEntry[] = [
    { id: 1, player: 0, kind: 'faceDown' },
    { id: 2, player: 1, kind: 'card', card: 'Curse' },
    { id: 3, player: 0, kind: 'card', card: 'Fortune', answeredBy: 'Nullify' },
    { id: 4, player: 1, kind: 'pass' },
  ];
  const shot: Shot = { id: 3, player: 1, chance: 0.2, eliminated: true, round: 2 };

  it('says which side did it from where you sit', () => {
    const e = eventsOf(feed, 0, shot, 120);
    expect(e.plays.map((p) => p.side)).toEqual(['me', 'opp', 'me', 'opp']);
    expect(eventsOf(feed, 1, shot, 120).plays.map((p) => p.side)).toEqual(['opp', 'me', 'opp', 'me']);
    expect(e.shot).toEqual({ id: 3, side: 'opp', eliminated: true, elapsed: 120 });
  });

  it('names the card and its category only for a card that was played, and the defense only if it answered', () => {
    const e = eventsOf(feed, 0, null, null);
    expect(e.shot).toBeNull();
    expect(e.plays[0].card).toBeUndefined();
    expect(e.plays[0].category).toBeUndefined();
    expect(e.plays[1]).toMatchObject({ card: 'Curse', category: 'sabotage' });
    expect(e.plays[2].answer).toEqual({ card: 'Nullify', category: 'defense' });
    expect(e.plays[3].answer).toBeUndefined();
  });

  it('only looks at the latest few entries', () => {
    const long: FeedEntry[] = Array.from({ length: 20 }, (_, i) => ({ id: i, player: 0, kind: 'pass' }));
    expect(eventsOf(long, 0, null, null).plays).toHaveLength(8);
  });
});

describe('rings under the dice', () => {
  it('mark the one die each side may see, and show nothing about the rest', () => {
    const view = new Match({ seed: 11 }).viewFor(0);
    const snap = snapshotOf(view);
    expect(snap.me.marks.filter((m) => m.seen)).toHaveLength(1);
    expect(snap.opp.marks.filter((m) => m.seen)).toHaveLength(1);
    expect(snap.opp.marks.some((m) => m.peeked)).toBe(false);
    expect(snap.me.marks.some((m) => m.blind)).toBe(false);
    expect(snap.opp.dice.filter((d) => d !== null)).toHaveLength(1);
    expect(snap.opp.faceDown).toBe(view.opponent.faceDownCount);
    expect(snap.opp.hand).toBe(view.opponent.handSize);
  });
});
