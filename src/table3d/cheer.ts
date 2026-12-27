/**
 * The toast, as the glasses and the hand holding each one move. One player's glass is lifted out of its place in the row,
 * held out, brought to touch the other's over the middle of the table, and then put back where it stood. Nobody drinks:
 * it is only the clink. It is a plain function of time, worked out for your own seat (the other seat is the same turned
 * round), so it can be tested without a screen. Only the player's next glass is used and it goes back exactly as it was,
 * so the row of glasses, which counts the shots, never changes.
 */
import {
  GLASS,
  GRIP_ROLL,
  across,
  clamp01,
  gripAt,
  gripPitch,
  handRest,
  mix,
  mixV,
  sampleKeys,
  seatPose,
  smooth,
  type HandPose,
  type Vec3,
} from './layout';

/** The hand has hold of the glass. */
export const REACH_MS = 650;
/** The glass is raised and held out: this is how a raised glass waits for an answer. */
export const HOLD_AT = 1550;
/** The glasses touch. */
export const CLINK_AT = 2000;
/** The glasses part again and each goes back. */
export const PART_AT = 2550;
/** The glass is down in its place and the hand lets go. */
export const DOWN_AT = 3600;
/** Everything is back where it was. */
export const TOAST_MS = 4250;

/** Where the glass is held out while it waits, and where the two meet, in your seat's terms. They meet in the middle, rim to rim. */
export const HELD_OUT: Vec3 = [0.95, 1.7, 0.95];
export const MEETING: Vec3 = [GLASS.r * 0.98, 1.55, 0];

export interface ToastPose {
  hand: HandPose;
  /** Where the bottom of the glass is (the world's terms). */
  glass: Vec3;
}

/** The toast `ms` in, for `side`, with the glass that stands at `spot` (in the world). The result is in the world too. */
export function toastPose(side: 'me' | 'opp', spot: Vec3, ms: number): ToastPose {
  const g = across(side, spot);
  const sect = (a: number, b: number) => smooth(clamp01((ms - a) / (b - a)));
  const above: Vec3 = [g[0], g[1] + 0.5, g[2]];

  let pos: Vec3 = g;
  if (ms >= REACH_MS && ms < HOLD_AT) {
    // Straight up first, so it clears the glasses beside it, then out to where it is held.
    const u = sect(REACH_MS, HOLD_AT);
    const slide = smooth(clamp01((u - 0.5) / 0.5));
    pos = [mix(g[0], HELD_OUT[0], slide), mix(g[1], HELD_OUT[1], u), mix(g[2], HELD_OUT[2], slide)];
  } else if (ms >= HOLD_AT && ms < CLINK_AT) pos = mixV(HELD_OUT, MEETING, sect(HOLD_AT, CLINK_AT));
  else if (ms >= CLINK_AT && ms < PART_AT) {
    // The touch: a small rebound away, then it settles against the other glass.
    const u = clamp01((ms - CLINK_AT) / 320);
    pos = [MEETING[0] + Math.sin(Math.PI * u) * 0.07 * (1 - u * 0.4), MEETING[1] + Math.sin(Math.PI * u) * 0.04, MEETING[2]];
  } else if (ms >= PART_AT && ms < 3350) {
    // Back over the table to its place: sideways first, then down, so it clears the other glasses in the row.
    const raw = clamp01((ms - PART_AT) / 800);
    const u = smooth(raw);
    const slide = smooth(clamp01(raw / 0.8));
    pos = [mix(MEETING[0], above[0], slide), mix(MEETING[1], above[1], u), mix(MEETING[2], above[2], slide)];
  } else if (ms >= 3350) pos = mixV(above, g, sect(3350, DOWN_AT));

  const rest = handRest('me', 'main');
  const grip = gripAt(g, 0);
  const reachAt: Vec3 = [grip[0] + 0.3, grip[1] + 0.85, grip[2] + 0.3];
  const alongEdge: Vec3 = [3.0, 1.3, 2.6];
  let hand: HandPose;
  if (ms < REACH_MS) {
    hand = sampleKeys(
      [
        { t: 0, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
        { t: 200, pos: alongEdge, yaw: 0.08, pitch: 0.05, curl: 0.2, roll: -0.5 },
        { t: 420, pos: reachAt, yaw: 0.15, pitch: 0.1, curl: 0.12, roll: -1.0 },
        { t: REACH_MS, pos: grip, yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL },
      ],
      ms,
    );
  } else if (ms < DOWN_AT) {
    hand = { pos: gripAt(pos, 0), yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL };
  } else {
    // Lets go, lifts away from the glass and goes home along the edge.
    hand = sampleKeys(
      [
        { t: DOWN_AT, pos: grip, yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL },
        { t: DOWN_AT + 220, pos: [grip[0] + 0.2, 1.3, grip[2] - 0.1], yaw: 0.15, pitch: 0.1, curl: 0.3, roll: -0.9 },
        { t: DOWN_AT + 420, pos: alongEdge, yaw: 0.05, pitch: 0, curl: 0.25, roll: -0.3 },
        { t: TOAST_MS, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
      ],
      ms,
    );
  }
  return { hand: seatPose(side, hand), glass: across(side, pos) };
}

/** Where the rims touch, in the world: used for the spark and the sound. The two glasses meet over the middle line. */
export const CLINK_POINT: Vec3 = [0, MEETING[1] + GLASS.h * 0.88, 0];
