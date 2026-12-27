/**
 * How an emote looks on the table. Hand emotes are hand poses, worked out for your own seat (the opponent's are the same
 * turned round with `seatPose`). Body emotes move the cut-out of the opponent a little. Everything here is a plain function
 * of time, so it can be tested without a screen, and none of it can show anything the match did not already show.
 */
import { EMOTES, type EmoteId, type HandName } from '../net/emotes';
import { handRest, mixPose, type HandPose, type Vec3 } from './layout';
import { smokePose } from './smoke';

/** How long the hand takes to come up into the gesture, and to go back down when it is lowered. */
export const EMOTE_IN_MS = 420;
export const EMOTE_OUT_MS = 380;

const smooth = (u: number) => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};

/**
 * The pose of one hand `ms` into a gesture, in your seat's terms, or null when the gesture does not use that hand.
 * With `motion` off (reduced motion) the pose holds still: the hand is raised and that is all.
 */
export function emotePose(id: EmoteId, hand: HandName, ms: number, motion: boolean, side: 'me' | 'opp' = 'me'): HandPose | null {
  if (!(EMOTES[id].hands as readonly HandName[]).includes(hand)) return null;
  const t = motion ? Math.max(0, ms) / 1000 : 0;
  switch (id) {
    case 'smoke':
      // The cigarette is brought to the face of whoever smokes it, so it knows whose face that is.
      return smokePose(side, hand, ms, motion);
    case 'finger': {
      // Fist with the middle finger straight up, the back of the hand to the other player. A short jab now and then.
      const jab = motion ? Math.max(0, Math.sin(t * 4.6)) ** 4 : 0;
      return { pos: [1.3, 0.9, 3.5 - jab * 0.3], yaw: 0.04, pitch: 1.36 + jab * 0.12, curl: 1, roll: Math.PI, fingers: [1, 0, 1, 1], thumb: 0.85 };
    }
    case 'thumbsDown': {
      const nod = motion ? Math.sin(t * 3.4) * 0.5 + 0.5 : 0;
      return { pos: [1.2, 1.75 - nod * 0.18, 3.1], yaw: -0.1, pitch: 0.3 - nod * 0.2, curl: 1, roll: Math.PI / 2, thumb: 0, thumbOut: 1.45 };
    }
    case 'thumbsUp': {
      const bob = motion ? Math.sin(t * 4) * 0.5 + 0.5 : 0;
      return { pos: [1.25, 1.15 + bob * 0.14, 3.4], yaw: -0.05, pitch: 0.2 + bob * 0.12, curl: 1, roll: -Math.PI / 2, thumb: 0, thumbOut: 1.45 };
    }
    case 'beckon': {
      // Palm up, the fingers scooping towards you: "come on then".
      const wave = (i: number) => (motion ? Math.sin(t * 7.5 - i * 0.55) * 0.5 + 0.5 : 0.5);
      const f = (i: number) => 0.1 + wave(i) * 0.8;
      return { pos: [1.0, 1.05, 3.25], yaw: -0.1, pitch: 0.32, curl: 0.5, roll: Math.PI, fingers: [f(0), f(1), f(2), f(3)], thumb: 0.2, thumbOut: 0.5 };
    }
    case 'wave': {
      // Open hand up, palm to the other player, swinging from side to side.
      const swing = motion ? Math.sin(t * 7.2) : 0;
      return { pos: [1.3 + swing * 0.3, 0.9, 3.5], yaw: swing * 0.4, pitch: 1.3, curl: 0.05, roll: 0, thumb: 0, thumbOut: 0.55 };
    }
    case 'clap': {
      // Both hands up in front, palms facing, meeting again and again.
      const apart = motion ? Math.cos(t * 8.4) * 0.5 + 0.5 : 0.2;
      const x = 0.16 + apart * 0.38;
      const side = hand === 'main' ? 1 : -1;
      const pos: Vec3 = [side * x, 1.0, 3.3];
      return { pos, yaw: side * -0.05, pitch: 0.6, curl: 0.08, roll: (hand === 'main' ? -1 : 1) * (Math.PI / 2), thumb: 0.1, thumbOut: 0.3 };
    }
    default:
      return null;
  }
}

/** One gesture in progress. `stop` is when it was told to end (lowered by its owner, or it ran its time), or null. */
export interface EmoteRun {
  id: EmoteId;
  n: number;
  /** performance.now() when it began. */
  start: number;
  stop: number | null;
  /** Where each hand was when it began, so a gesture that follows another rises from there and not from the table. */
  from?: Partial<Record<HandName, HandPose>>;
  /** Whose gesture it is. The opponent's is brought out over their edge of the table, because they sit a long way off. */
  side?: 'me' | 'opp';
}

/** The opponent's gesture, still in your seat's terms: forward and up from where their body is, so that it can be read. */
export function reached(side: 'me' | 'opp' | undefined, pose: HandPose, id?: EmoteId): HandPose {
  // The smoke is worked out for the opponent's own face, so it is not moved.
  if (side !== 'opp' || id === 'smoke') return pose;
  return { ...pose, pos: [pose.pos[0] * 0.9, pose.pos[1] + 0.25, pose.pos[2] - 1.7] };
}

/**
 * The pose of one hand for a gesture at time `now`, blended up from the resting hand at the start and back down at the
 * end, or null if the gesture leaves that hand alone. `over` is true once the hand is back at rest and the gesture can
 * be forgotten. Still in your seat's terms.
 */
export function emoteFrame(run: EmoteRun, hand: HandName, now: number, motion: boolean): { pose: HandPose; over: boolean } | null {
  if (!(EMOTES[run.id].hands as readonly HandName[]).includes(hand)) return null;
  const rest = handRest('me', hand);
  const begin = run.from?.[hand] ?? rest;
  const raised = (at: number): HandPose => mixPose(begin, reached(run.side, emotePose(run.id, hand, at - run.start, motion, run.side)!, run.id), motion ? smooth((at - run.start) / EMOTE_IN_MS) : 1);
  if (run.stop === null) return { pose: raised(now), over: false };
  // With no movement the hand simply goes back down.
  if (!motion) return { pose: rest, over: true };
  const down = smooth((now - run.stop) / EMOTE_OUT_MS);
  return { pose: mixPose(raised(run.stop), rest, down), over: down >= 1 };
}

/** When a gesture that lasts a set time should be lowered: the time it was started plus its length, or null if it is held. */
export const lowerAt = (run: EmoteRun): number | null => (EMOTES[run.id].ms === 0 ? null : run.start + EMOTES[run.id].ms - EMOTE_OUT_MS);

/** How a body emote moves the opponent's cut-out: up (hop), turned about its feet (tilt), side to side (shake), bent forward (bow). */
export interface BodyMove {
  hop: number;
  tilt: number;
  shake: number;
  bow: number;
}

export const NO_MOVE: BodyMove = { hop: 0, tilt: 0, shake: 0, bow: 0 };

/** The cut-out's movement `ms` into a body emote that lasts `total` ms. It eases in and out so it never jumps. */
export function bodyMove(id: EmoteId, ms: number, total: number): BodyMove {
  if (ms < 0 || ms > total) return NO_MOVE;
  const fade = Math.min(smooth(ms / 220), smooth((total - ms) / 260));
  const t = ms / 1000;
  switch (id) {
    case 'laugh':
      return { hop: Math.abs(Math.sin(t * 13)) * 0.17 * fade, tilt: Math.sin(t * 9) * 0.06 * fade, shake: 0, bow: 0 };
    case 'bored':
      return { hop: 0, tilt: Math.sin(t * 1.7) * 0.08 * fade, shake: 0, bow: (Math.sin(t * 1.7 - 0.6) * 0.5 + 0.5) * 0.1 * fade };
    case 'sweat':
      return { hop: 0, tilt: 0, shake: Math.sin(t * 46) * 0.03 * fade, bow: 0 };
    case 'gg':
      return { hop: 0, tilt: 0, shake: 0, bow: Math.sin(Math.min(1, ms / 1500) * Math.PI) * 0.26 };
    default:
      return NO_MOVE;
  }
}
