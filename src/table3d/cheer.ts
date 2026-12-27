/**
 * The toast, as the glasses and the hand holding each one move. One player's glass is lifted out of its place in the row,
 * held out, brought to touch the other's over the middle of the table, taken to the mouth for a sip, and put back where it
 * stood, full again. It is a plain function of time, worked out for your own seat (the other seat is the same turned
 * round), so it can be tested without a screen. Only the player's next glass is used and it is put back as it was, so
 * the row of glasses, which counts the shots, never changes.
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
  mouthSpot,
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
/** The sip is taken. */
export const SIP_AT = 3050;
/** Everything is back where it was. */
export const TOAST_MS = 5050;

/** Where the glass is held out while it waits, and where the two meet, in your seat's terms. They meet in the middle, rim to rim. */
export const HELD_OUT: Vec3 = [0.95, 1.7, 0.95];
export const MEETING: Vec3 = [GLASS.r * 0.98, 1.55, 0];

export interface ToastPose {
  hand: HandPose;
  /** Where the bottom of the glass is (the world's terms). */
  glass: Vec3;
  /** Tipped towards the drinker, in radians. */
  tilt: number;
  /** How much is left in it, 0 to 1. */
  liquid: number;
}

/** The toast `ms` in, for `side`, with the glass that stands at `spot` (in the world). The result is in the world too. */
export function toastPose(side: 'me' | 'opp', spot: Vec3, ms: number): ToastPose {
  const g = across(side, spot);
  const mouth = across(side, mouthSpot(side, spot));
  const sect = (a: number, b: number) => smooth(clamp01((ms - a) / (b - a)));
  const above: Vec3 = [g[0], g[1] + 0.5, g[2]];

  let pos: Vec3 = g;
  let tilt = 0;
  if (ms >= REACH_MS && ms < HOLD_AT) {
    // Straight up first, so it clears the glasses beside it, then out to where it is held.
    const u = sect(REACH_MS, HOLD_AT);
    const slide = smooth(clamp01((u - 0.5) / 0.5));
    pos = [mix(g[0], HELD_OUT[0], slide), mix(g[1], HELD_OUT[1], u), mix(g[2], HELD_OUT[2], slide)];
  } else if (ms >= HOLD_AT && ms < CLINK_AT) pos = mixV(HELD_OUT, MEETING, sect(HOLD_AT, CLINK_AT));
  else if (ms >= CLINK_AT && ms < 2650) {
    // The touch: a small rebound away, then it settles against the other glass.
    const u = clamp01((ms - CLINK_AT) / 320);
    pos = [MEETING[0] + Math.sin(Math.PI * u) * 0.07 * (1 - u * 0.4), MEETING[1] + Math.sin(Math.PI * u) * 0.04, MEETING[2]];
  } else if (ms >= 2650 && ms < 3350) {
    pos = mixV(MEETING, mouth, sect(2650, 3100));
    tilt = 1.0 * sect(2700, SIP_AT);
  } else if (ms >= 3350 && ms < 4150) {
    const raw = clamp01((ms - 3350) / 800);
    const u = smooth(raw);
    const slide = smooth(clamp01(raw / 0.8));
    pos = [mix(mouth[0], above[0], slide), mix(mouth[1], above[1], u), mix(mouth[2], above[2], slide)];
    tilt = 1.0 * (1 - sect(3350, 3750));
  } else if (ms >= 4150) pos = mixV(above, g, sect(4150, 4400));
  if (ms >= SIP_AT && ms < 3350) tilt += Math.sin((ms - SIP_AT) * 0.05) * 0.04;

  // A sip, not a shot: some of it goes, and the glass is topped up once it is down, so it stands full as it did before.
  const liquid = ms < SIP_AT ? 1 : ms < 4400 ? mix(1, 0.62, sect(SIP_AT, 3350)) : mix(0.62, 1, sect(4400, 4750));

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
  } else if (ms < 4400) {
    hand = { pos: gripAt(pos, tilt), yaw: 0.2, pitch: gripPitch(tilt), curl: 0.85, roll: GRIP_ROLL };
  } else {
    // Lets go, lifts away from the glass and goes home along the edge.
    hand = sampleKeys(
      [
        { t: 4400, pos: grip, yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL },
        { t: 4620, pos: [grip[0] + 0.2, 1.3, grip[2] - 0.1], yaw: 0.15, pitch: 0.1, curl: 0.3, roll: -0.9 },
        { t: 4820, pos: alongEdge, yaw: 0.05, pitch: 0, curl: 0.25, roll: -0.3 },
        { t: TOAST_MS, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
      ],
      ms,
    );
  }
  return { hand: seatPose(side, hand), glass: across(side, pos), tilt, liquid };
}

/** Where the rims touch, in the world: used for the spark and the sound. The two glasses meet over the middle line. */
export const CLINK_POINT: Vec3 = [0, MEETING[1] + GLASS.h * 0.88, 0];
