/**
 * The smoking emote: the main hand holds a cigarette between two fingers, the off hand a lighter. It lights the cigarette,
 * takes a drag, breathes out the smoke, takes a smaller one and breathes out again. Everything here is a plain function of
 * time, worked out for your own seat; the opponent's is the same turned round. The cigarette and the flame are fixed to the
 * hands, so the hands are placed by the point they have to bring together (the flame on the glowing end, the other end at
 * the mouth) and the picture cannot come apart.
 */
import { handAt, handPoint, sampleKeys, type HandPose, type Key, type Vec3 } from './layout';

/** Where things are fixed to the hand, in the hand's own units. */
export const CIG_FILTER: Vec3 = [-0.143, 0.05, -0.62];
export const CIG_EMBER: Vec3 = [-0.143, 0.05, -1.22];
export const FLAME_AT: Vec3 = [0, 0.1, -1.04];

/** The whole thing, from raising the hands to lowering them, in ms. The emote lasts a little longer than this. */
export const SMOKE_MS = 6020;

/** What the smoking looks like at one moment, besides where the hands are. */
export interface SmokeLook {
  /** The lighter's flame, 0 to 1. */
  flame: number;
  /** How far the end of the cigarette has caught, 0 to 1. */
  ember: number;
  /** How bright the end glows, 1 normally and up to 2.2 while drawing on it. */
  glow: number;
  /** Puffs a second coming out of the mouth. */
  exhale: number;
  /** Puffs a second curling up from the glowing end. */
  wisp: number;
}

const ramp = (t: number, a: number, b: number): number => Math.min(1, Math.max(0, (t - a) / (b - a)));
/** 1 between `a` and `b`, easing in over `inMs` and out over `outMs`. */
const pulse = (t: number, a: number, b: number, inMs: number, outMs: number): number => Math.min(ramp(t, a, a + inMs), 1 - ramp(t, b - outMs, b));

/** When the flame is lit and the cigarette catches: used by the sound as well as the picture. */
export const FLICK_AT = 940;
export const LIGHT_UP_AT = 1330;

export function smokeLook(ms: number, motion: boolean): SmokeLook {
  // With no movement the cigarette just burns: lit, with nothing coming out of it.
  if (!motion) return { flame: 0, ember: 1, glow: 1, exhale: 0, wisp: 0 };
  const flame = ms >= FLICK_AT && ms < 1760 ? Math.min(1, (ms - FLICK_AT) / 90) * (1 - ramp(ms, 1660, 1760)) * (0.92 + 0.08 * Math.sin(ms * 0.05)) : 0;
  const ember = ramp(ms, LIGHT_UP_AT, 1650) * (1 - ramp(ms, 5900, SMOKE_MS));
  const drag = pulse(ms, 2250, 3150, 450, 300) + pulse(ms, 4650, 5350, 350, 250);
  const exhale = 62 * pulse(ms, 3250, 4500, 60, 1100) + 40 * pulse(ms, 5300, 5950, 60, 560);
  const wisp = ms > 1500 && ms < 5900 ? 3.5 : 0;
  return { flame, ember, glow: 1 + Math.min(1, drag) * 1.2, exhale, wisp };
}

/** Where the face is, for each seat, in the table's own terms. The smoke comes out here and the cigarette is brought here. */
export const MOUTH: Record<'me' | 'opp', Vec3> = { me: [0.55, 2.75, 4.2], opp: [0, 1.3, -2.85] };

/** Where it is lit: out in front of the face. */
const LIGHT_SPOT: Record<'me' | 'opp', Vec3> = { me: [0.4, 2.2, 3.1], opp: [-0.3, 1.75, -2.4] };

const seatTerms = (side: 'me' | 'opp', v: Vec3): Vec3 => (side === 'me' ? v : [-v[0], v[1], -v[2]]);

/** The turn of the hands: the cigarette hand up and forward when it is lit, and tipped back to the face for a drag. */
const LIT = { yaw: 0.32, pitch: 0.7, roll: -0.85, curl: 0.5 };
const DRAG = { yaw: 0.05, pitch: 1.0, roll: -0.7, curl: 0.5 };
const FLICK = { yaw: -0.5, pitch: 1.15, roll: 0.5, curl: 0.82 };

/** The far seat is turned round, so its hands point back at its own face: that keeps them in front of the cut-out and not behind it. */
const facing = <T extends { yaw: number }>(side: 'me' | 'opp', turn: T): T => (side === 'me' ? turn : { ...turn, yaw: turn.yaw + Math.PI });

const CIG_FINGERS: [number, number, number, number] = [0.06, 0.06, 1, 1];

/** Where each hand waits before it is needed and after it is done, in the table's own terms. Low and to the side, over the table. */
const READY: Record<'me' | 'opp', Record<'main' | 'off', Vec3>> = {
  me: { main: [1.1, 1.0, 3.7], off: [-0.9, 0.95, 3.7] },
  opp: { main: [-0.8, 0.8, -2.2], off: [0.8, 0.7, -2.3] },
};

function keysFor(side: 'me' | 'opp', hand: 'main' | 'off'): Key[] {
  const L = seatTerms(side, LIGHT_SPOT[side]);
  const M = seatTerms(side, MOUTH[side]);
  const ready = seatTerms(side, READY[side][hand]);
  const near = (dx: number, dy: number, dz: number): Vec3 => [L[0] + dx, L[1] + dy, L[2] + dz];
  // Lowered after a drag: the hand drops away from the face, but not so far that it would go under the cloth.
  const aside: Vec3 = [M[0] + 0.5, M[1] - (side === 'me' ? 0.65 : 0.1), M[2] - 0.15];
  const at = (t: number, pos: Vec3, turn: typeof LIT): Key => ({ t, ...turn, pos });
  const emberAt_ = (t: number, target: Vec3): Key => ({ t, ...handAt(target, CIG_EMBER, facing(side, LIT)) });
  // The far seat's hand has to stand more upright at the mouth, or the end of the cigarette would be behind the cut-out.
  const filterAt = (t: number, target: Vec3): Key => ({ t, ...handAt(target, CIG_FILTER, facing(side, side === 'me' ? DRAG : { ...DRAG, pitch: 1.4 })) });
  const flameAt = (t: number, target: Vec3): Key => ({ t, ...handAt(target, FLAME_AT, facing(side, FLICK)) });
  if (hand === 'main') {
    return [
      at(0, ready, facing(side, LIT)),
      emberAt_(900, L),
      emberAt_(1700, L),
      filterAt(2350, M),
      filterAt(3050, M),
      filterAt(3750, aside),
      filterAt(4450, aside),
      filterAt(5000, M),
      filterAt(5350, M),
      filterAt(SMOKE_MS, aside),
    ];
  }
  return [
    at(0, ready, facing(side, FLICK)),
    flameAt(800, near(-0.5, -0.1, 0.2)),
    flameAt(1250, L),
    flameAt(1550, near(-0.15, -0.05, 0.05)),
    at(2100, ready, facing(side, FLICK)),
    at(SMOKE_MS, ready, facing(side, FLICK)),
  ];
}

/**
 * The pose of one hand `ms` into the smoke, in your seat's terms, for the seat `side` (the opponent's hands are brought to
 * the opponent's face, not yours). With `motion` off the hand holds the cigarette up in front and that is all.
 */
export function smokePose(side: 'me' | 'opp', hand: 'main' | 'off', ms: number, motion: boolean): HandPose {
  const keys = keysFor(side, hand);
  const at = motion ? Math.min(Math.max(ms, 0), SMOKE_MS) : hand === 'main' ? 3050 : SMOKE_MS;
  const base = sampleKeys(keys, at);
  if (hand === 'main') return { ...base, fingers: CIG_FINGERS, thumb: 0.65, thumbOut: 0.2 };
  return { ...base, thumb: 0.2, thumbOut: 0.05 };
}

/** Where the glowing end is, `ms` in, in the table's own terms for that seat. The wisp comes out of here. */
export function emberAt(side: 'me' | 'opp', ms: number, motion: boolean): Vec3 {
  return handPoint(smokePose(side, 'main', ms, motion), CIG_EMBER);
}
