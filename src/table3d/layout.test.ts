import { describe, expect, it } from 'vitest';
import type { MatchView } from '../engine/types';
import { Match } from '../engine/match';
import {
  DIE_REST_Y,
  DRINK_MS,
  FACE_NORMALS,
  FLINCH_MS,
  FACE_VALUES,
  GLASS,
  GLASS_COUNT,
  HAND_FLOOR,
  HOP_MS,
  HOVER_IN_MS,
  HOVER_OUT_MS,
  HOVER_SCALE,
  KO_AT_MS,
  PLACE_MS,
  PLAY_MS,
  RIM_TOP,
  SHOULDER_ME,
  SHOULDER_OPP,
  TABLE,
  THROW_MS,
  THROW_RELEASE_MS,
  TOSS_MS,
  across,
  cardSpots,
  carryHand,
  diceSpots,
  drinkPose,
  eventsOf,
  faintAmount,
  fallAngle,
  glassSpots,
  flinchX,
  handRest,
  hiddenQuat,
  hopLift,
  impactLive,
  impactOffset,
  landsAt,
  makeFlip,
  tossMs,
  hoverSpot,
  inPalm,
  leanAt,
  makeToss,
  mouthSpot,
  pileSpot,
  placePose,
  playPose,
  returnPose,
  returnSpot,
  RETURN_GAP_MS,
  RETURN_MS,
  RETURN_REDUCED_MS,
  PILE_MAX,
  quatRotate,
  restQuat,
  seedOf,
  snapshotOf,
  throwFrom,
  throwHand,
  tossPose,
  type CardPose,
  type HandPose,
  type Quat,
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
  it('stand clear of each other, in a column down the edge of the cloth, clear of the dice', () => {
    // The furthest a die can reach from the middle: the row of five, a little untidy, and a die that has turned.
    let diceReach = 0;
    for (let round = 1; round <= 60; round++) for (const d of diceSpots(5, 'me', round)) diceReach = Math.max(diceReach, Math.abs(d.x));
    diceReach += 0.43 * Math.SQRT2;
    for (const side of SIDES) {
      const spots = glassSpots(side);
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          // The bases are narrower than the rims, so glasses may stand a little closer than their width.
          expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][2] - spots[j][2])).toBeGreaterThan(GLASS.r * 0.76 * 2);
        }
      }
      for (const g of spots) {
        expect(g[1]).toBe(TABLE.y);
        expect(Math.abs(g[2]) + GLASS.r).toBeLessThan(TABLE.halfD + 0.1);
        expect(Math.abs(g[0]) + GLASS.r).toBeLessThan(TABLE.halfW);
        expect(Math.abs(g[0]) - GLASS.r).toBeGreaterThan(diceReach);
      }
    }
    // Yours are on the right of the picture, the same spots turned half way round are theirs.
    for (const g of glassSpots('me')) expect(g[0]).toBeGreaterThan(0);
    glassSpots('opp').forEach((g, i) => close(g, across('opp', glassSpots('me')[i])));
    for (const g of glassSpots('opp')) expect(g[0]).toBeLessThan(0);
  });

  it('the first shot is the glass furthest from its drinker and the column works its way towards them', () => {
    const mine = glassSpots('me').map((g) => g[2]);
    for (let i = 1; i < mine.length; i++) expect(mine[i]).toBeGreaterThan(mine[i - 1]);
    const theirs = glassSpots('opp').map((g) => g[2]);
    for (let i = 1; i < theirs.length; i++) expect(theirs[i]).toBeLessThan(theirs[i - 1]);
  });
});

describe('face-down cards, the pile and the chip', () => {
  it('lie on the cloth, clear of the dice, the glasses and each other\'s places', () => {
    for (const side of SIDES) {
      // At most two cards can be face down at once.
      for (const n of [1, 2]) {
        for (const c of cardSpots(n, side)) {
          expect(Math.abs(c.z)).toBeLessThan(TABLE.halfD);
          // The dice rows end at 1.65 from the middle, and the picture hides whatever is behind a row of dice.
          const sideways = Math.abs(Math.cos(c.yaw)) < 0.5;
          const reachX = sideways ? 0.44 : 0.31;
          const reachZ = sideways ? 0.31 : 0.44;
          if (side === 'me') expect(c.z - reachZ).toBeGreaterThanOrEqual(1.58);
          else expect(c.x - reachX).toBeGreaterThanOrEqual(2.95);
          expect(c.x + reachX).toBeLessThan(TABLE.halfW);
          expect(Math.abs(c.z) + reachZ).toBeLessThan(TABLE.halfD + 0.05);
          for (const g of glassSpots(side)) expect(Math.hypot(c.x - g[0], c.z - g[2])).toBeGreaterThan(GLASS.r + 0.5);
          for (const g of glassSpots(side === 'me' ? 'opp' : 'me')) expect(Math.hypot(c.x - g[0], c.z - g[2])).toBeGreaterThan(GLASS.r + 0.5);
        }
      }
    }
    // Yours are to the right of your hands, not under them.
    const rest = handRest('me', 'main');
    for (const c of cardSpots(2, 'me')) expect(c.x - 0.44).toBeGreaterThan(rest.pos[0] + 0.4);
  });

  it('the pile sits in the near left corner, clear of the dice and of their glasses, however its cards are turned', () => {
    for (let n = 0; n < PILE_MAX + 2; n++) {
      const p = pileSpot(n);
      // A card turned by `yaw` reaches this far either side of its middle.
      const reachX = 0.31 * Math.abs(Math.cos(p.yaw)) + 0.44 * Math.abs(Math.sin(p.yaw));
      expect(p.x - reachX).toBeGreaterThan(-TABLE.halfW);
      expect(p.x + reachX).toBeLessThan(-3.0);
      for (const g of glassSpots('opp')) expect(Math.hypot(p.x - g[0], p.z - g[2])).toBeGreaterThan(GLASS.r + 0.5);
    }
  });

  it('every card of the heap can be told from the one under it, and they stack upwards', () => {
    const seen = new Set<string>();
    for (let n = 0; n < PILE_MAX; n++) {
      const p = pileSpot(n);
      seen.add(`${p.x.toFixed(3)} ${p.z.toFixed(3)} ${p.yaw.toFixed(3)}`);
      if (n > 0) expect(p.y).toBeGreaterThan(pileSpot(n - 1).y);
    }
    expect(seen.size).toBe(PILE_MAX);
  });
});

describe('hands and arms', () => {
  it('rest at the edge of their own side, behind the dice and clear of the glasses', () => {
    for (const side of SIDES) {
      const sign = side === 'me' ? 1 : -1;
      for (const kind of ['main', 'off'] as const) {
        const r = handRest(side, kind);
        expect(Math.sign(r.pos[2])).toBe(sign);
        expect(Math.abs(r.pos[2])).toBeGreaterThan(TABLE.halfD + TABLE.rim - 0.1);
        expect(r.pos[1]).toBeGreaterThanOrEqual(HAND_FLOOR);
        for (const g of glassSpots(side)) expect(Math.hypot(r.pos[0] - g[0], r.pos[2] - g[2])).toBeGreaterThan(GLASS.r + 0.3);
      }
    }
    // The main hand is the right hand, so it is to the right of the left hand as its owner sees it.
    expect(handRest('me', 'main').pos[0]).toBeGreaterThan(handRest('me', 'off').pos[0]);
    expect(handRest('opp', 'main').pos[0]).toBeLessThan(handRest('opp', 'off').pos[0]);
  });

  it('rest one each side of the middle, about a shoulder apart, with the arms running straight back', () => {
    for (const side of SIDES) {
      const main = handRest(side, 'main').pos;
      const off = handRest(side, 'off').pos;
      // Level and evenly spaced about the middle, with room for a hand between them.
      expect(main[2]).toBeCloseTo(off[2], 6);
      expect(main[0]).toBeCloseTo(-off[0], 6);
      expect(Math.abs(main[0] - off[0])).toBeGreaterThan(2);
      expect(Math.abs(main[0] - off[0])).toBeLessThan(3.4);
    }
    // The sleeve is nearly in line with the way the hand points, so the wrist is not bent.
    for (const kind of ['main', 'off'] as const) {
      expect(Math.abs(SHOULDER_ME[kind][0] - handRest('me', kind).pos[0])).toBeLessThan(0.5);
      expect(Math.abs(SHOULDER_OPP[kind][0] - handRest('opp', kind).pos[0])).toBeLessThan(0.5);
      // Both hands sit level with each other, not one pointing across and one pointing up.
      expect(handRest('me', kind).yaw).toBeCloseTo(0, 1);
    }
  });

  it('every arm can reach its hand over the rim without going through the table', () => {
    // A straight sleeve from the wrist to the shoulder must stay above the rim wherever the hand is.
    const clearOfRim = (wrist: Vec3, shoulder: Vec3) => {
      for (let t = 0; t <= 1; t += 0.02) {
        const x = wrist[0] + (shoulder[0] - wrist[0]) * t;
        const y = wrist[1] + (shoulder[1] - wrist[1]) * t;
        const z = wrist[2] + (shoulder[2] - wrist[2]) * t;
        const onRim = Math.abs(x) < TABLE.halfW + TABLE.rim && Math.abs(z) > TABLE.halfD - 0.2 && Math.abs(z) < TABLE.halfD + TABLE.rim + 0.1;
        // The sleeve is about 0.4 thick, so its underside is 0.2 below its middle.
        if (onRim) expect(y - 0.2).toBeGreaterThan(RIM_TOP - 0.02);
      }
    };
    for (const kind of ['main', 'off'] as const) {
      clearOfRim(handRest('me', kind).pos, SHOULDER_ME[kind]);
      // The cut-out stands at z -3.25 with its feet at y 0.22.
      const s = SHOULDER_OPP[kind];
      clearOfRim(handRest('opp', kind).pos, [s[0], s[1] + 0.22, s[2] - 3.25]);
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

  it('the hand takes hold from the outside of the column and never goes through another glass', () => {
    for (const side of SIDES) {
      const spots = glassSpots(side).map((g) => across(side, g));
      spots.forEach((spot, i) => {
        for (let ms = 650; ms <= 2850; ms += 50) {
          const hand = across(side, drinkPose(side, glassSpots(side)[i], ms).hand.pos);
          // Low down, the hand is beside the glass on the outer side, so no other glass is in the way.
          if (hand[1] < GLASS.h + 0.3) for (const other of spots) expect(hand[0]).toBeGreaterThan(other[0] + GLASS.r);
        }
      });
    }
  });

  it('a glass that has been drunk lies with its top towards the middle, and the cut-out leans over to reach it', () => {
    expect(leanAt(0)).toBe(0);
    expect(leanAt(DRINK_MS)).toBeCloseTo(0, 6);
    expect(leanAt(800)).toBeCloseTo(1, 6);
    // Upright for the moment the glass is at the mouth, over to the glass again to set it down.
    expect(leanAt(1900)).toBeCloseTo(0, 6);
    expect(leanAt(2850)).toBeCloseTo(1, 6);
    for (let ms = 0; ms <= DRINK_MS; ms += 25) {
      expect(leanAt(ms)).toBeGreaterThanOrEqual(-1e-9);
      expect(leanAt(ms)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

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

  for (const side of SIDES) {
    it(`${side}: a used card is taken home to its owner in a smooth arc, and is out of sight when it gets there`, () => {
      const from: CardPose = { pos: [pile.x, pile.y, pile.z], yaw: pile.yaw, pitch: -Math.PI };
      close(returnPose(from, side, 0).pos, from.pos);
      const end = returnPose(from, side, RETURN_MS[side]);
      close(end.pos, returnSpot(side));
      // It is higher in the middle than a straight line would be, so it is seen to be carried, not slid.
      const mid = returnPose(from, side, RETURN_MS[side] / 2);
      expect(mid.pos[1]).toBeGreaterThan((from.pos[1] + returnSpot(side)[1]) / 2 + 0.4);
      // It never changes size on the way, so it does not shrink into nothing.
      for (let ms = 0; ms <= RETURN_MS[side] + 200; ms += 20) {
        const p = returnPose(from, side, ms);
        expect(finite(p.pos) && finite([p.yaw, p.pitch])).toBe(true);
        expect(p.scale).toBe(1);
      }
    });
  }

  it('home is off the near edge of the picture for you and behind your opponent for them', () => {
    // The cloth ends at z 2.3 and its rim at 2.85, and the bottom of the picture reaches the table at about 2.8.
    expect(returnSpot('me')[2]).toBeGreaterThan(TABLE.halfD + TABLE.rim + 1);
    // The opponent's cut-out stands at z -3.25.
    expect(returnSpot('opp')[2]).toBeLessThan(-3.25 - 0.5);
    expect(Math.abs(returnSpot('opp')[0])).toBeLessThan(1);
  });

  it('with less motion a card goes home in a short straight slide', () => {
    const from: CardPose = { pos: [pile.x, pile.y, pile.z], yaw: pile.yaw, pitch: -Math.PI };
    const mid = returnPose(from, 'me', RETURN_REDUCED_MS / 2, true);
    const to = returnSpot('me');
    close(mid.pos, [(from.pos[0] + to[0]) / 2, (from.pos[1] + to[1]) / 2, (from.pos[2] + to[2]) / 2], 1e-9);
    expect(mid.yaw).toBeCloseTo(from.yaw, 9);
    close(returnPose(from, 'me', RETURN_REDUCED_MS, true).pos, to);
    expect(RETURN_REDUCED_MS).toBeLessThan(RETURN_MS.me);
  });

  it('the cards of one pile leave one after another, not all in the same instant', () => {
    expect(RETURN_GAP_MS).toBeGreaterThan(40);
    // The last of a full pile is gone about as soon as the slowest flight, not many seconds after.
    expect((PILE_MAX - 1) * RETURN_GAP_MS + RETURN_MS.opp).toBeLessThan(2600);
  });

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
  const shot: Shot = { id: 3, player: 1, chance: 0.2, eliminated: true, drinks: 1, round: 2 };

  it('says which side did it from where you sit', () => {
    const e = eventsOf(feed, 0, shot, 120);
    expect(e.plays.map((p) => p.side)).toEqual(['me', 'opp', 'me', 'opp']);
    expect(eventsOf(feed, 1, shot, 120).plays.map((p) => p.side)).toEqual(['opp', 'me', 'opp', 'me']);
    expect(e.shot).toEqual({ id: 3, side: 'opp', eliminated: true, drinks: 1, elapsed: 120 });
    expect(eventsOf(feed, 0, { ...shot, drinks: 2 }, 0).shot?.drinks).toBe(2);
    // Anything else a screen was sent counts as a single drink.
    expect(eventsOf(feed, 0, { ...shot, drinks: 7 }, 0).shot?.drinks).toBe(1);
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

describe('turning a die over, and the weight of things', () => {
  const dotAbs = (a: Quat, b: Quat) => Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);

  it('a die that is shown turns over on the spot and ends exactly at rest', () => {
    for (let value = 1; value <= 6; value++) {
      for (const yaw of [0, 0.3, -0.5]) {
        const rest = restQuat(value, yaw);
        const toss = makeFlip([1.2, -0.4], rest, value * 13 + 1);
        const start = tossPose(toss, 0);
        const end = tossPose(toss, tossMs(toss));
        expect(dotAbs(end.quat, rest)).toBeCloseTo(1, 6);
        close(end.pos, [1.2, DIE_REST_Y, -0.4]);
        // It starts lying square on the cloth too, turned the same way, so nothing jumps when it begins.
        const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        expect(axes.some((l) => Math.abs(quatRotate(start.quat, l)[1]) > 0.999)).toBe(true);
        for (const l of axes) {
          const s = quatRotate(start.quat, l);
          const best = Math.max(...axes.map((m) => Math.abs(quatRotate(rest, m).reduce((n, c, k) => n + c * s[k], 0))));
          expect(best).toBeGreaterThan(0.999);
        }
        // It is lifted in between, never below the cloth, and edge-on half way.
        let high = 0;
        for (let ms = 0; ms <= tossMs(toss); ms += 20) {
          const p = tossPose(toss, ms);
          expect(p.pos[1]).toBeGreaterThanOrEqual(DIE_REST_Y - 1e-9);
          high = Math.max(high, p.lift);
        }
        expect(high).toBeGreaterThan(0.3);
        // Half way the face that was up is edge-on.
        const upAxis = axes.reduce((best, l) => (Math.abs(quatRotate(rest, l)[1]) > Math.abs(quatRotate(rest, best)[1]) ? l : best), axes[0]);
        expect(Math.abs(quatRotate(tossPose(toss, tossMs(toss) / 2).quat, upAxis)[1])).toBeLessThan(0.2);
      }
    }
  });

  it('a flip is shorter than a throw and lands before it ends', () => {
    const flip = makeFlip([0, 0], restQuat(3, 0), 5);
    const throwing = makeToss([0, 0], [1, 1], restQuat(3, 0), 5);
    expect(tossMs(flip)).toBeLessThan(tossMs(throwing));
    expect(landsAt(flip)).toBeLessThan(tossMs(flip));
    expect(landsAt(throwing)).toBeLessThan(tossMs(throwing));
  });

  it('a knock shakes the camera, fades away and is over', () => {
    expect(impactOffset(0.05, -5)).toBe(0);
    expect(impactOffset(0, 100)).toBe(0);
    expect(impactLive(0.05, 0)).toBe(true);
    expect(impactLive(0.05, 1500)).toBe(false);
    let peak = 0;
    for (let ms = 0; ms < 600; ms += 4) peak = Math.max(peak, Math.abs(impactOffset(0.05, ms)));
    expect(peak).toBeGreaterThan(0.01);
    expect(peak).toBeLessThanOrEqual(0.05);
    expect(Math.abs(impactOffset(0.05, 1500))).toBeLessThan(0.0007);
  });

  it('winning dice hop twice and come down, and a losing die shudders and settles', () => {
    expect(hopLift(0)).toBe(0);
    expect(hopLift(HOP_MS)).toBe(0);
    let high = 0;
    let lows = 0;
    let prev = 0;
    for (let ms = 0; ms < HOP_MS; ms += 8) {
      const y = hopLift(ms);
      expect(y).toBeGreaterThanOrEqual(0);
      high = Math.max(high, y);
      if (y < 0.015 && prev >= 0.015) lows++;
      prev = y;
    }
    expect(high).toBeGreaterThan(0.3);
    expect(lows).toBeGreaterThanOrEqual(1);
    expect(flinchX(FLINCH_MS)).toBe(0);
    let wide = 0;
    for (let ms = 0; ms < FLINCH_MS; ms += 4) wide = Math.max(wide, Math.abs(flinchX(ms)));
    expect(wide).toBeGreaterThan(0.02);
    expect(wide).toBeLessThan(0.1);
  });

  it('the table is told who won only once the round has been scored', () => {
    const m = new Match({ seed: 4 });
    expect(snapshotOf(m.viewFor(0)).outcome).toBeNull();
    for (let i = 0; i < 50 && m.state.phase === 'playing'; i++) m.dispatch({ type: 'pass', player: m.state.active });
    const seen = new Set<string | null>();
    for (const p of [0, 1] as const) seen.add(snapshotOf(m.viewFor(p)).outcome);
    expect(seen.has(null)).toBe(false);
    const a = snapshotOf(m.viewFor(0)).outcome;
    const b = snapshotOf(m.viewFor(1)).outcome;
    if (a === 'tie') expect(b).toBe('tie');
    else expect(a).toBe(b === 'me' ? 'opp' : 'me');
  });

  it('shows every die and the kind of every card that was face down only once the round is scored', () => {
    const m = new Match({ seed: 9 });
    const before = snapshotOf(m.viewFor(0));
    expect(before.opp.dice.filter((d) => d !== null)).toHaveLength(1);
    expect(before.opp.faceDownShown).toEqual([]);
    expect(before.me.faceDownShown).toEqual([]);
    for (let i = 0; i < 50 && m.state.phase === 'playing'; i++) m.dispatch({ type: 'pass', player: m.state.active });
    const result = m.state.lastResult;
    expect(result).not.toBeNull();
    for (const p of [0, 1] as const) {
      const snap = snapshotOf(m.viewFor(p));
      expect(snap.me.dice).toEqual(result!.dice[p]);
      expect(snap.opp.dice).toEqual(result!.dice[p === 0 ? 1 : 0]);
      expect(snap.opp.dice.every((d) => typeof d === 'number')).toBe(true);
      // The rings no longer claim a die was peeked or hidden: everything is shown.
      expect(snap.opp.marks.some((mk) => mk.peeked)).toBe(false);
      expect(snap.me.marks.some((mk) => mk.blind)).toBe(false);
      expect(snap.opp.faceDownShown).toHaveLength(result!.revealedFaceDown[p === 0 ? 1 : 0].length);
    }
  });
});
