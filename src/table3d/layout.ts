/**
 * Everything the 3D table needs to decide, as plain numbers: where things sit, how a die ends up
 * showing a number, how a toss moves. No graphics library in here, so it is easy to test.
 *
 * The table lies in the x/z plane with y up. You sit at +z, your opponent at -z.
 */
import { CARD_DEFS } from '../engine/cards';
import type { CardCategory, CardName, MatchView, PlayerId } from '../engine/types';
import { Rng } from '../engine/rng';
import type { FeedEntry, Shot } from '../ui/text';

export type Vec3 = [number, number, number];
/** x, y, z, w */
export type Quat = [number, number, number, number];

// ------------------------------------------------------------------ what the table may show

/** What the screen already tells you about one die. Drawn as rings under it. */
export interface DieMarks {
  /** The die the other side can see (yours) or the one you can see (theirs). */
  seen: boolean;
  /** A hidden die of theirs that you looked at with Peek. */
  peeked: boolean;
  locked: boolean;
  /** A die of yours that a Distortion hides from you. */
  blind: boolean;
}

export const marksMask = (m: DieMarks): number => (m.seen ? 1 : 0) | (m.peeked ? 2 : 0) | (m.locked ? 4 : 0) | (m.blind ? 8 : 0);

/** One side of the table. Only things that player is allowed to see on screen. */
export interface SideSnapshot {
  /** A number you may see, or null for a die you may not. */
  dice: Array<number | null>;
  marks: DieMarks[];
  /** Face-down cards on the table. Their count is public, what they are is not. */
  faceDown: number;
  /** Cards in hand. Public for your opponent, and yours you know anyway. */
  hand: number;
  losses: number;
  /** Fewer dice means nothing is blocked. */
  jammed: boolean;
}

export interface TableSnapshot {
  round: number;
  target: number;
  me: SideSnapshot;
  opp: SideSnapshot;
}

/**
 * The table is drawn from the same `MatchView` as the rest of the screen and nothing else, so it
 * cannot show what the screen does not: a hidden die is a plain "?" and its pose says nothing.
 */
export function snapshotOf(v: MatchView): TableSnapshot {
  const me = v.me;
  const o = v.opponent;
  return {
    round: v.round,
    target: v.target,
    me: {
      dice: [...me.dice],
      marks: me.dice.map((d, i) => ({ seen: i === me.visibleDie, peeked: false, locked: !!me.lockedAll[i], blind: d === null })),
      faceDown: me.faceDown.length,
      hand: me.hand.length,
      losses: me.losses,
      jammed: me.jammed,
    },
    opp: {
      dice: [...o.dice],
      marks: o.dice.map((d, i) => ({ seen: i === o.visibleDie, peeked: d !== null && i !== o.visibleDie, locked: !!o.lockedAll[i], blind: false })),
      faceDown: o.faceDownCount,
      hand: o.handSize,
      losses: o.losses,
      jammed: o.jammed,
    },
  };
}

// ------------------------------------------------------------------ what just happened

/** Something one side did that both may see: it plays a card, sets one face down, passes. */
export interface PlayEvent {
  id: number;
  side: 'me' | 'opp';
  kind: FeedEntry['kind'];
  card?: CardName;
  category?: CardCategory;
  /** The face-down defense that answered it, if one was flipped. */
  answer?: { card: CardName; category: CardCategory };
}

export interface ShotEvent {
  id: number;
  side: 'me' | 'opp';
  eliminated: boolean;
  /** Milliseconds since the shot began, or null once it is over. */
  elapsed: number | null;
}

export interface TableEvents {
  plays: PlayEvent[];
  shot: ShotEvent | null;
}

/** Turns the public feed and the last Drink Roulette shot into what the table animates. Nothing here is secret. */
export function eventsOf(feed: FeedEntry[], you: PlayerId, shot: Shot | null, elapsed: number | null): TableEvents {
  const plays = feed.slice(-8).map<PlayEvent>((e) => ({
    id: e.id,
    side: e.player === you ? 'me' : 'opp',
    kind: e.kind,
    card: e.card,
    category: e.card ? CARD_DEFS[e.card].category : undefined,
    answer: e.answeredBy ? { card: e.answeredBy, category: CARD_DEFS[e.answeredBy].category } : undefined,
  }));
  return {
    plays,
    shot: shot ? { id: shot.id, side: shot.player === you ? 'me' : 'opp', eliminated: shot.eliminated, elapsed } : null,
  };
}

// ------------------------------------------------------------------ the room

export const TABLE = {
  /** Half the size of the green cloth. */
  halfW: 4.4,
  halfD: 2.3,
  /** Top of the cloth. */
  y: 0,
  /** Width of the wooden rim. */
  rim: 0.55,
} as const;

/** Glass per player: six, because tolerance runs out after six losses. */
export const GLASS_COUNT = 6;

/** Your seat is the camera: a bit above the table, looking across it at your opponent. */
export const CAMERA = {
  pos: [0, 4.3, 6.9] as Vec3,
  look: [0, 0.6, -1.3] as Vec3,
  /** Vertical field of view at a wide screen. Narrower screens get more, so the whole table fits. */
  fov: 44,
  /** The width of the view we always want to see, in degrees. */
  minHFov: 66,
  maxFov: 72,
};

/** A shot glass, a little bigger than life so it reads on a small picture. */
export const GLASS = { r: 0.29, h: 0.66, scale: 1 } as const;

/** Row of dice, glasses and face-down cards for each side. */
const DICE_Z = 1.0;
const CARD_Z = 1.4;
const GLASS_PITCH = 0.6;
/** The outermost glass, measured from the middle. Further out would fall off the edge of a phone's picture. */
const GLASS_X0 = 3.5;

export interface Spot {
  x: number;
  z: number;
  /** Turn around the vertical axis, in radians. */
  yaw: number;
}

const unit = (seed: number) => new Rng(seed >>> 0).next();

/** A seed from a few small numbers, so the same die always lands the same way. */
export function seedOf(...parts: number[]): number {
  let h = 2166136261;
  for (const p of parts) {
    h = Math.imul(h ^ (p | 0), 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

/** Where each die of one side comes to rest: a loose row, a little untidy like a real throw. */
export function diceSpots(count: number, side: 'me' | 'opp', round: number): Spot[] {
  const pitch = 1.2;
  const z = side === 'me' ? DICE_Z : -DICE_Z;
  return Array.from({ length: count }, (_, i) => {
    const s = seedOf(round, i, side === 'me' ? 1 : 2);
    return {
      x: (i - (count - 1) / 2) * pitch + (unit(s) - 0.5) * 0.28,
      z: z + (unit(s + 1) - 0.5) * 0.4,
      yaw: (unit(s + 2) - 0.5) * 1.4,
    };
  });
}

/** Top of the wooden rim, where the far glasses stand. Kept in step with the rim drawn in scene.ts. */
export const RIM_TOP = 0.26;

/**
 * Where the six glasses of one side stand: on the rim of the table, at the right hand of whoever is
 * drinking. That is the right of the picture for you and the left of the picture for your opponent, the
 * same spot turned half way round, so each player's drinks are out of the way of their dice and hands.
 * The first shot is the glass nearest the middle, and the row works its way out to the edge.
 */
export function glassSpots(side: 'me' | 'opp'): Vec3[] {
  const z = TABLE.halfD + TABLE.rim / 2;
  const mine = Array.from({ length: GLASS_COUNT }, (_, i): Vec3 => [GLASS_X0 - (GLASS_COUNT - 1 - i) * GLASS_PITCH, RIM_TOP, z]);
  return side === 'me' ? mine : mine.map((g) => across('opp', g));
}

/** Where face-down cards lie, fanned out, for one side. Both sides keep them on the left of the picture. */
export function cardSpots(count: number, side: 'me' | 'opp'): Array<Spot & { y: number }> {
  const z = side === 'me' ? CARD_Z : -CARD_Z;
  const n = Math.min(count, 8);
  const pitch = n > 1 ? Math.min(0.42, 2.0 / (n - 1)) : 0;
  const mid = -3.15;
  const dir = side === 'me' ? 1 : -1;
  return Array.from({ length: n }, (_, i) => ({
    x: mid + dir * (i - (n - 1) / 2) * pitch,
    z: z + (side === 'me' ? 1 : -1) * Math.sin(i * 1.7) * 0.05,
    y: 0.012 + i * 0.012,
    yaw: (side === 'me' ? 0 : Math.PI) + (i % 2 ? 0.05 : -0.04),
  }));
}

/** Played cards end up here, face up, one on top of the other. Cleared when a round starts. */
export const PILE: Vec3 = [-3.1, 0, 0];
export const PILE_MAX = 10;
export const pileSpot = (n: number): Spot & { y: number } => ({
  x: PILE[0] + (((n * 37) % 7) - 3) * 0.02,
  z: PILE[2] + (((n * 53) % 5) - 2) * 0.02,
  y: 0.014 + n * 0.026,
  yaw: (((n * 29) % 9) - 4) * 0.045,
});

// ------------------------------------------------------------------ dice faces

/**
 * Which number is printed on each face of a cube, in the order three.js builds a box:
 * +x, -x, +y, -y, +z, -z. Opposite faces add to seven, as on a real die.
 */
export const FACE_VALUES = [2, 5, 1, 6, 3, 4] as const;

const S = Math.SQRT1_2;

/** The turn that brings face `value` to the top, before any spin about the vertical axis. */
const ALIGN: Record<number, Quat> = {
  1: [0, 0, 0, 1],
  6: [1, 0, 0, 0],
  2: [0, 0, S, S],
  5: [0, 0, -S, S],
  3: [-S, 0, 0, S],
  4: [S, 0, 0, S],
};

export function quatMul(a: Quat, b: Quat): Quat {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

export function quatAxisAngle(axis: Vec3, angle: number): Quat {
  const len = Math.hypot(...axis) || 1;
  const s = Math.sin(angle / 2) / len;
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

export function quatRotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  // v + 2w(q x v) + 2 q x (q x v)
  const tx = 2 * (y * vz - z * vy);
  const ty = 2 * (z * vx - x * vz);
  const tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
}

/** The outward direction of each face, in the order of FACE_VALUES. */
export const FACE_NORMALS: Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/** How a die lies when it shows `value` on top, turned by `yaw` around the vertical axis. */
export function restQuat(value: number, yaw: number): Quat {
  const align = ALIGN[value] ?? ALIGN[1];
  return quatMul(quatAxisAngle([0, 1, 0], yaw), align);
}

/**
 * How a die lies when we do not know its number. The pose is picked from the die's place and
 * round only, never from its value, so how it lies tells nobody anything.
 */
export function hiddenQuat(round: number, index: number, side: 'me' | 'opp', yaw: number): Quat {
  const s = seedOf(round, index, side === 'me' ? 11 : 12, 99);
  const face = 1 + Math.floor(unit(s) * 6);
  return restQuat(face, yaw);
}

// ------------------------------------------------------------------ tossing

/** How long a toss lasts. */
export const TOSS_MS = 950;

export interface Toss {
  /** Where the die leaves the hand: x and z. */
  from: [number, number];
  /** How high above the cloth it leaves the hand. */
  fromY: number;
  /** Where it comes to rest: x and z. */
  to: [number, number];
  /** The pose the die ends in. */
  rest: Quat;
  /** The pose axis the die tumbles around while it flies. */
  spinAxis: Vec3;
  /** Whole turns while in the air, as radians. */
  spinAngle: number;
}

export function makeToss(from: [number, number], to: [number, number], rest: Quat, seed: number, fromY = 0): Toss {
  const r = new Rng(seed >>> 0);
  const axis: Vec3 = [r.next() - 0.5, r.next() * 0.6 + 0.2, r.next() - 0.5];
  return { from, fromY, to, rest, spinAxis: axis, spinAngle: (2 + Math.floor(r.next() * 2)) * Math.PI * 2 + r.next() * 1.2 };
}

export const DIE_SIZE = 0.86;
/** Height of a die's centre when it rests on the cloth. */
export const DIE_REST_Y = DIE_SIZE / 2;

const easeOut = (u: number) => 1 - (1 - u) * (1 - u) * (1 - u);

/** Where a tossed die is, `ms` after it left the hand. After TOSS_MS it is exactly at rest. */
export function tossPose(toss: Toss, ms: number): { pos: Vec3; quat: Quat; lift: number } {
  const u = Math.min(1, Math.max(0, ms / TOSS_MS));
  const fly = Math.min(1, u / 0.68);
  const move = easeOut(fly);
  const x = toss.from[0] + (toss.to[0] - toss.from[0]) * move;
  const z = toss.from[1] + (toss.to[1] - toss.from[1]) * move;

  // Leaves the hand at its height, falls to the cloth in a low arc, then bounces once.
  let lift = toss.fromY * Math.pow(1 - fly, 1.6);
  if (u < 0.68) lift += 4 * fly * (1 - fly) * 1.1;
  else if (u < 0.86) {
    const b = (u - 0.68) / 0.18;
    lift += 4 * b * (1 - b) * 0.3;
  }

  const left = 1 - easeOut(Math.min(1, u / 0.86));
  const quat = quatMul(quatAxisAngle(toss.spinAxis, toss.spinAngle * left), toss.rest);
  return { pos: [x, DIE_REST_Y + lift, z], quat, lift };
}


// ------------------------------------------------------------------ hands

/**
 * Where a hand is and how it is held. The hand points along -z when yaw is 0. Pitch tips the fingers down
 * when it is negative. Curl is 0 for an open hand and 1 for a fist.
 */
export interface HandPose {
  pos: Vec3;
  yaw: number;
  pitch: number;
  curl: number;
  /** Turn about the arm: 0 is palm down, -PI/2 is palm turned to the left (a handshake, thumb up). */
  roll?: number;
}

export type HandKind = 'main' | 'off';

const smooth = (u: number) => u * u * (3 - 2 * u);
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
const mix = (a: number, b: number, u: number) => a + (b - a) * u;
const mixV = (a: Vec3, b: Vec3, u: number): Vec3 => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)];

/** A point on your side of the table seen from the other side: turned half way round the middle. */
export const across = (side: 'me' | 'opp', v: Vec3): Vec3 => (side === 'me' ? v : [-v[0], v[1], -v[2]]);

/** A pose worked out for your seat, turned to the other seat. */
export function seatPose(side: 'me' | 'opp', p: HandPose): HandPose {
  return side === 'me' ? p : { pos: across('opp', p.pos), yaw: p.yaw + Math.PI, pitch: p.pitch, curl: p.curl, roll: p.roll };
}

/**
 * Where a hand rests when it has nothing to do: at the edge of the table, behind the dice, with the wrist on
 * the rim. Both sit on the left half, so the right is free for the drinks. For `main` that is the right hand of whoever sits there, beside their drinks.
 */
export function handRest(side: 'me' | 'opp', hand: HandKind): HandPose {
  const p: HandPose = hand === 'main'
    ? { pos: [-0.7, 0.55, 2.8], yaw: 0.12, pitch: -0.08, curl: 0.25 }
    : { pos: [-2.5, 0.55, 2.8], yaw: -0.12, pitch: -0.08, curl: 0.25 };
  return seatPose(side, p);
}

/**
 * Where an arm joins its body. Yours come from behind your own chair, out of the picture. The opponent's are
 * in the cut-out's own space (its feet at the origin, x to the right, y up, z towards you), so they move with
 * it when it falls over.
 */
export const SHOULDER_ME: Record<HandKind, Vec3> = { main: [1.1, 1.7, 8.8], off: [-2.0, 1.7, 8.8] };
export const SHOULDER_OPP: Record<HandKind, Vec3> = { main: [-0.95, 0.66, 0.1], off: [0.95, 0.66, 0.1] };

/** The lowest a hand goes over the table, so it never sinks into the cloth or the rim. */
export const HAND_FLOOR = 0.3;

interface Key {
  t: number;
  pos: Vec3;
  yaw?: number;
  pitch: number;
  curl: number;
  roll?: number;
}

/** Walks through the keys with an ease between each pair. Before the first key and after the last it holds still. */
function sampleKeys(keys: Key[], ms: number): HandPose {
  const first = keys[0];
  if (ms <= first.t) return { pos: first.pos, yaw: first.yaw ?? 0, pitch: first.pitch, curl: first.curl, roll: first.roll ?? 0 };
  for (let i = 1; i < keys.length; i++) {
    const a = keys[i - 1];
    const b = keys[i];
    if (ms <= b.t) {
      const u = smooth(clamp01((ms - a.t) / (b.t - a.t)));
      return { pos: mixV(a.pos, b.pos, u), yaw: mix(a.yaw ?? 0, b.yaw ?? 0, u), pitch: mix(a.pitch, b.pitch, u), curl: mix(a.curl, b.curl, u), roll: mix(a.roll ?? 0, b.roll ?? 0, u) };
    }
  }
  const last = keys[keys.length - 1];
  return { pos: last.pos, yaw: last.yaw ?? 0, pitch: last.pitch, curl: last.curl, roll: last.roll ?? 0 };
}

/** When the hand opens and the dice fly, and when the whole throw is over. */
export const THROW_RELEASE_MS = 650;
export const THROW_MS = 1150;

/**
 * The right hand of `side` scoops up the dice lying in a row at `row` (x, z in the table's x/z plane), shakes
 * them and throws them back. Dice leave at `throwAt(side, row)` at THROW_RELEASE_MS.
 */
export function throwHand(side: 'me' | 'opp', row: [number, number], ms: number): HandPose {
  const rest = handRest('me', 'main');
  // Worked out as if you were the one sitting at +z, then turned to the other seat if needed.
  const [cx, rz] = [side === 'me' ? row[0] : -row[0], Math.abs(row[1])];
  const keys: Key[] = [
    { t: 0, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl },
    { t: 320, pos: [cx, 0.62, rz + 0.25], yaw: 0, pitch: -0.55, curl: 0.95 },
    { t: 500, pos: [cx * 0.6, 1.55, rz + 1.0], yaw: 0.1, pitch: 0.3, curl: 0.95 },
    { t: 575, pos: [cx * 0.55, 1.35, rz + 0.75], yaw: 0.05, pitch: 0.15, curl: 0.95 },
    { t: THROW_RELEASE_MS, pos: [cx * 0.4, 1.2, rz - 0.1], yaw: 0, pitch: -0.4, curl: 0.1 },
    { t: 800, pos: [cx * 0.4, 1.05, rz - 0.3], yaw: 0, pitch: -0.45, curl: 0.05 },
    { t: THROW_MS, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl },
  ];
  return seatPose(side, sampleKeys(keys, ms));
}

/** Where a die leaves the throwing hand: x, y, z. */
export function throwFrom(side: 'me' | 'opp', row: [number, number]): Vec3 {
  const hand = throwHand(side, row, THROW_RELEASE_MS);
  // The dice sit in the cupped palm, a little ahead of the wrist.
  const ahead: Vec3 = [Math.sin(hand.yaw) * -0.5, -0.3, Math.cos(hand.yaw) * -0.5];
  return [hand.pos[0] + ahead[0], Math.max(DIE_REST_Y, hand.pos[1] + ahead[1]), hand.pos[2] + ahead[2]];
}

/** Where a die that was lying at `at` is while the hand picks it up: it rides in the palm. */
export function inPalm(side: 'me' | 'opp', row: [number, number], at: Vec3, ms: number): Vec3 {
  const hand = throwHand(side, row, ms);
  const palm: Vec3 = [hand.pos[0] + Math.sin(hand.yaw) * -0.35, hand.pos[1] - 0.22, hand.pos[2] + Math.cos(hand.yaw) * -0.35];
  const u = smooth(clamp01((ms - 200) / 150));
  return mixV(at, palm, u);
}

// ------------------------------------------------------------------ cards in flight

export const CARD_W = 0.62;
export const CARD_H = 0.88;
export const HOVER_PITCH = -(Math.PI / 2 + 0.38);
export const HOVER_SCALE = 1.7;
export const PLACE_MS = 700;
/** A played card: flies up (0 to 600), shows its face (to 1900), then settles on the pile (to 2500). */
export const HOVER_IN_MS = 600;
export const HOVER_OUT_MS = 1900;
export const PLAY_MS = 2500;

export interface CardPose {
  pos: Vec3;
  yaw: number;
  /** Turn about the card's own width axis: 0 lies back up, HOVER_PITCH stands facing you, -PI lies face up. */
  pitch: number;
  /** Bigger while it is held up to be read. */
  scale?: number;
}

/** Where a card that is played hovers, so its face can be read. Your cards show on the left, theirs on the right. */
export const hoverSpot = (side: 'me' | 'opp'): Vec3 => (side === 'me' ? [-1.0, 1.75, 0.5] : [1.05, 1.95, -0.6]);

/** A card set face down: it flies from `from` and lands back up on `to`. */
export function placePose(from: Vec3, fromYaw: number, to: Spot & { y: number }, ms: number): CardPose {
  const u = smooth(clamp01(ms / PLACE_MS));
  const arc = Math.sin(Math.PI * u) * 0.8;
  const pos = mixV(from, [to.x, to.y, to.z], u);
  pos[1] += arc;
  return { pos, yaw: mix(fromYaw, to.yaw, u), pitch: mix(-0.7, 0, u) };
}

/** A card shown to everyone: up from where it was, held face to the camera, then laid on the pile face up. */
export function playPose(from: CardPose, side: 'me' | 'opp', pile: Spot & { y: number }, ms: number): CardPose {
  const hover = hoverSpot(side);
  // A card that was turned half way round (the other side's) finishes the turn, so it never spins back.
  const toYaw = from.yaw > Math.PI / 2 ? Math.PI * 2 : 0;
  if (ms < HOVER_IN_MS) {
    const u = smooth(clamp01(ms / HOVER_IN_MS));
    const pos = mixV(from.pos, hover, u);
    pos[1] += Math.sin(Math.PI * u) * 0.5;
    return { pos, yaw: mix(from.yaw, toYaw, u), pitch: mix(from.pitch, HOVER_PITCH, u), scale: mix(1, HOVER_SCALE, u) };
  }
  if (ms < HOVER_OUT_MS) {
    const t = (ms - HOVER_IN_MS) / 1000;
    return { pos: [hover[0], hover[1] + Math.sin(t * 5) * 0.03, hover[2]], yaw: toYaw, pitch: HOVER_PITCH + Math.sin(t * 3) * 0.02, scale: HOVER_SCALE };
  }
  const u = smooth(clamp01((ms - HOVER_OUT_MS) / (PLAY_MS - HOVER_OUT_MS)));
  const pos = mixV(hover, [pile.x, pile.y, pile.z], u);
  pos[1] += Math.sin(Math.PI * u) * 0.35;
  return { pos, yaw: mix(toYaw, toYaw === 0 ? pile.yaw : Math.PI * 2 + pile.yaw, u), pitch: mix(HOVER_PITCH, -Math.PI, u), scale: mix(HOVER_SCALE, 1, u) };
}

/**
 * The off hand carries a card: it reaches for it, follows it until `letGoAt`, then opens and goes back.
 * `cardAt(ms)` is where the card is at that time.
 */
export function carryHand(side: 'me' | 'opp', cardAt: (ms: number) => Vec3, letGoAt: number, ms: number): HandPose {
  const rest = handRest(side, 'off');
  if (ms >= letGoAt) {
    const base = holdPose(side, cardAt(letGoAt));
    const u = smooth(clamp01((ms - letGoAt) / 450));
    return { pos: mixV(base.pos, rest.pos, u), yaw: mix(base.yaw, rest.yaw, u), pitch: mix(base.pitch, rest.pitch, u), curl: mix(0.15, rest.curl, u) };
  }
  const base = holdPose(side, cardAt(ms));
  const reach = smooth(clamp01(ms / 220));
  return { pos: mixV(rest.pos, base.pos, reach), yaw: mix(rest.yaw, base.yaw, reach), pitch: mix(rest.pitch, base.pitch, reach), curl: mix(rest.curl, 0.55, reach) };
}

/** The hand that holds a card by its near edge: behind it, a little above, fingers pointing at it. */
function holdPose(side: 'me' | 'opp', card: Vec3): HandPose {
  const z = side === 'me' ? 1 : -1;
  return {
    pos: [card[0] + (side === 'me' ? -0.15 : 0.15), card[1] + 0.3, card[2] + z * 0.95],
    yaw: side === 'me' ? 0 : Math.PI,
    pitch: -0.5,
    curl: 0.55,
  };
}

// ------------------------------------------------------------------ the shot

/** One Drink Roulette shot, start to finish. The 2D screen's own shot animation is the same length. */
export const DRINK_MS = 3300;
/** When a drink that is one too many hits. */
export const KO_AT_MS = 2350;

export interface DrinkPose {
  hand: HandPose;
  /** Where the bottom of the glass is. */
  glass: Vec3;
  /** Tipped towards the drinker, in radians. */
  tilt: number;
  /** Fallen on its side, 0 to PI/2. */
  roll: number;
  /** How much is left in it, 0 to 1. */
  liquid: number;
}

/** Where the glass goes to be drunk from: in front of the face of whoever drinks. */
export const mouthSpot = (side: 'me' | 'opp', glass: Vec3): Vec3 => (side === 'me' ? [glass[0] * 0.3 + 0.2, 2.3, 4.25] : [glass[0] * 0.08, 1.75, -2.95]);

/** The hand holds the glass from the side, palm to it, thumb on top, with the arm coming up from below. */
const GRIP_ROLL = -Math.PI / 2;
const gripAt = (g: Vec3, tilt: number): Vec3 => {
  const mid = GLASS.h * 0.6;
  return [g[0] + 0.62, g[1] + Math.cos(tilt) * mid - 0.05, g[2] + Math.sin(tilt) * mid + 0.55];
};
const gripPitch = (tilt: number) => 0.12 + tilt * 0.7;

export function drinkPose(side: 'me' | 'opp', glassSpot: Vec3, ms: number): DrinkPose {
  const g = across(side, glassSpot);
  const mouth = across(side, mouthSpot(side, glassSpot));
  const lifted: Vec3 = [g[0] * 0.6 + 0.1, 1.45, g[2] + 1.0];
  const rest = handRest('me', 'main');
  const at = (t: number) => ms >= t;
  const sect = (a: number, b: number) => smooth(clamp01((ms - a) / (b - a)));

  // Where the glass is, in my seat's terms. It leaves the cloth, comes to the mouth, and goes back.
  let pos: Vec3 = g;
  let tilt = 0;
  if (at(650) && ms < 1250) pos = mixV(g, lifted, sect(650, 1250));
  else if (at(1250) && ms < 2250) pos = mixV(lifted, mouth, sect(1250, 1650));
  else if (at(2250) && ms < 2850) pos = mixV(mouth, [g[0], g[1] + 0.45, g[2]], sect(2250, 2850));
  else if (at(2850)) pos = mixV([g[0], g[1] + 0.45, g[2]], [g[0], g[1], g[2]], sect(2850, 3050));
  if (ms >= 1400 && ms < 2250) tilt = 2.05 * sect(1400, 1950);
  else if (ms >= 2250 && ms < 2850) tilt = 2.05 * (1 - sect(2250, 2650));
  tilt += ms >= 1950 && ms < 2250 ? Math.sin((ms - 1950) * 0.06) * 0.05 : 0;

  const liquid = ms < 1500 ? 1 : 1 - sect(1500, 1900);
  const roll = ms < 2900 ? 0 : (Math.PI / 2) * smooth(clamp01((ms - 2900) / 380));
  // When it lands it lies on its side, so its middle is as high as its radius.
  const finalPos: Vec3 = ms >= 2900 ? [pos[0], pos[1] + (GLASS.r - 0.0) * smooth(clamp01((ms - 2900) / 380)), pos[2]] : pos;

  // The hand: reaches out, takes hold, goes along with the glass, lets go and goes home.
  const reachAt: Vec3 = [gripAt(g, 0)[0] + 0.55, gripAt(g, 0)[1] + 0.3, gripAt(g, 0)[2] + 0.35];
  let hand: HandPose;
  if (ms < 420) {
    hand = sampleKeys(
      [
        { t: 0, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
        { t: 420, pos: reachAt, yaw: 0.15, pitch: 0.1, curl: 0.12, roll: -1.0 },
      ],
      ms,
    );
  } else if (ms < 650) {
    const u = smooth(clamp01((ms - 420) / 230));
    hand = { pos: mixV(reachAt, gripAt(g, 0), u), yaw: mix(0.15, 0.2, u), pitch: mix(0.1, gripPitch(0), u), curl: mix(0.12, 0.85, u), roll: mix(-1.0, GRIP_ROLL, u) };
  } else if (ms < 2850) {
    hand = { pos: gripAt(pos, tilt), yaw: 0.2, pitch: gripPitch(tilt), curl: 0.85, roll: GRIP_ROLL };
  } else {
    const u = smooth(clamp01((ms - 2850) / 450));
    hand = {
      pos: mixV(gripAt([g[0], g[1] + 0.45 * (1 - u), g[2]], 0), rest.pos, u),
      yaw: mix(0.2, rest.yaw, u),
      pitch: mix(gripPitch(0), rest.pitch, u),
      curl: mix(0.3, rest.curl, u),
      roll: mix(GRIP_ROLL, 0, u),
    };
  }

  return {
    hand: seatPose(side, hand),
    glass: across(side, finalPos),
    tilt,
    roll,
    liquid,
  };
}

/** The tilt of a glass, turned so a positive angle tips it towards whoever drinks it. */
export const tiltFor = (side: 'me' | 'opp', tilt: number): number => (side === 'me' ? tilt : -tilt);

/** How far the cardboard opponent has fallen backwards (0 upright, 1.5 flat), `ms` into the shot. */
export function fallAngle(ms: number): number {
  const u = clamp01((ms - KO_AT_MS) / 700);
  const bounce = u > 0.85 ? Math.sin((u - 0.85) * 20) * 0.04 * (1 - u) * 6 : 0;
  return 1.5 * u * u + bounce;
}

/** 0 when your eyes are open to 1 when you have passed out. */
export const faintAmount = (ms: number): number => smooth(clamp01((ms - KO_AT_MS + 50) / 800));
