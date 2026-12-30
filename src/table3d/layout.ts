/**
 * Everything the 3D table needs to decide, as plain numbers: where things sit, how a die ends up
 * showing a number, how a toss moves. No graphics library in here, so it is easy to test.
 *
 * The table lies in the x/z plane with y up. You sit at +z, your opponent at -z.
 */
import { CARD_DEFS } from '../engine/cards';
import type { CardCategory, CardName, MatchView, PlayerId } from '../engine/types';
import { Rng } from '../engine/rng';
import { drinksOf, type FeedEntry, type Shot } from '../ui/text';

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
  /** Once the round has been scored, the kind of each card that was still face down. The result panel lists them by name. */
  faceDownShown: CardCategory[];
}

export interface TableSnapshot {
  round: number;
  target: number;
  /** Who won the round that was just scored, once it has been (both players see this on the result panel). */
  outcome: 'me' | 'opp' | 'tie' | null;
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
  const scored = v.lastResult !== null && (v.phase === 'roulette' || v.phase === 'betweenRounds' || v.phase === 'matchOver');
  // Once a round is scored, its result panel shows every die and every card that was face down to both players. The table
  // shows the same, so it can turn them over. Before that, it has only what the player is allowed to see.
  const result = scored ? v.lastResult : null;
  const mine: PlayerId = v.you;
  const theirs: PlayerId = v.you === 0 ? 1 : 0;
  const shownDice = (shown: Array<number | null>, p: PlayerId): Array<number | null> => (result && result.dice[p].length === shown.length ? [...result.dice[p]] : [...shown]);
  const shownCards = (p: PlayerId): CardCategory[] => (result ? result.revealedFaceDown[p].map((c) => CARD_DEFS[c.name].category) : []);
  return {
    round: v.round,
    target: v.target,
    outcome: !result ? null : result.winner === null ? 'tie' : result.winner === v.you ? 'me' : 'opp',
    me: {
      dice: shownDice(me.dice, mine),
      marks: me.dice.map((d, i) => ({ seen: i === me.visibleDie, peeked: false, locked: !!me.lockedAll[i], blind: d === null && !result })),
      faceDownShown: shownCards(mine),
      faceDown: me.faceDown.length,
      hand: me.hand.length,
      losses: me.losses,
      jammed: me.jammed,
    },
    opp: {
      dice: shownDice(o.dice, theirs),
      marks: o.dice.map((d, i) => ({ seen: i === o.visibleDie, peeked: !result && d !== null && i !== o.visibleDie, locked: !!o.lockedAll[i], blind: false })),
      faceDownShown: shownCards(theirs),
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
  /** How many glasses are drunk, one after the other: 2 after All In, otherwise 1. */
  drinks: number;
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
    shot: shot ? { id: shot.id, side: shot.player === you ? 'me' : 'opp', eliminated: shot.eliminated, drinks: drinksOf(shot), elapsed } : null,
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
/** Glasses stand in a column along the right edge of the cloth, a little closer together than their width at the rim. */
const GLASS_PITCH = 0.5;
/** The middle of that column, measured from the middle of the table. */
const GLASS_X = 3.7;
/** The first glass, the one furthest from its drinker. The rest follow towards the drinker's corner. */
const GLASS_Z0 = -0.45;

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
 * Where the six glasses of one side stand: in a column down the right edge of the cloth, at the right hand of
 * whoever is drinking. That is the right of the picture for you and the left of the picture for your opponent,
 * the same spot turned half way round, so each player's drinks are out of the way of their dice and hands.
 * The first shot is the glass furthest from its drinker, and the column works its way towards their corner.
 */
export function glassSpots(side: 'me' | 'opp'): Vec3[] {
  const mine = Array.from({ length: GLASS_COUNT }, (_, i): Vec3 => [GLASS_X, TABLE.y, GLASS_Z0 + i * GLASS_PITCH]);
  return side === 'me' ? mine : mine.map((g) => across('opp', g));
}

const CARDS_ME: [number, number] = [2.4, 1.96];
const CARDS_OPP: [number, number] = [3.55, -1.45];

/**
 * Where face-down cards lie, fanned out, for one side. Yours are in front of you, to the right of your hands,
 * turned sideways to fit between your dice and the edge (their backs look the same either way). Your
 * opponent's are at the far right corner, clear of the row of their dice, which would hide anything behind it.
 */
export function cardSpots(count: number, side: 'me' | 'opp'): Array<Spot & { y: number }> {
  const n = Math.min(count, 8);
  const pitch = n > 1 ? Math.min(0.34, 1.0 / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => {
    const off = (i - (n - 1) / 2) * pitch;
    const wobble = Math.sin(i * 1.7) * 0.03;
    const y = 0.012 + i * 0.012;
    if (side === 'me') return { x: CARDS_ME[0] + off, z: CARDS_ME[1] + wobble, y, yaw: Math.PI / 2 + (i % 2 ? 0.05 : -0.04) };
    return { x: CARDS_OPP[0] - off, z: CARDS_OPP[1] - wobble, y, yaw: Math.PI + (i % 2 ? 0.05 : -0.04) };
  });
}
/**
 * Played cards end up here, in the near left corner beside the target chip, face up, in a loose heap: each one is
 * a little off the one below and turned a little, so the heap reads as cards and every one can be seen.
 * At the start of the next round each goes back to the hand of whoever played it.
 */
export const PILE: Vec3 = [-3.55, 0, 1.45];
export const PILE_MAX = 10;
export const pileSpot = (n: number): Spot & { y: number } => ({
  x: PILE[0] + (((n * 37) % 7) - 3) * 0.028,
  z: PILE[2] + (((n * 53) % 5) - 2) * 0.05,
  y: 0.014 + n * 0.026,
  yaw: (((n * 29) % 9) - 4) * 0.055,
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
  /** A reveal: the die hops a little and turns over once on the spot, instead of being thrown. */
  flip?: boolean;
}

export function makeToss(from: [number, number], to: [number, number], rest: Quat, seed: number, fromY = 0): Toss {
  const r = new Rng(seed >>> 0);
  const axis: Vec3 = [r.next() - 0.5, r.next() * 0.6 + 0.2, r.next() - 0.5];
  return { from, fromY, to, rest, spinAxis: axis, spinAngle: (2 + Math.floor(r.next() * 2)) * Math.PI * 2 + r.next() * 1.2 };
}

/** How long a die takes to turn over when it is shown. */
export const FLIP_MS = 720;

/** A die that was hidden turns over where it lies. It is edge-on half way, which is when its face changes. */
export function makeFlip(at: [number, number], rest: Quat, seed: number): Toss {
  const r = new Rng(seed >>> 0);
  // Over an edge of the cube that is level with the cloth, so half a turn lands it square again, in the same direction.
  const level = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).map((v) => quatRotate(rest, v)).filter((v) => Math.abs(v[1]) < 0.05);
  const axis: Vec3 = level.length > 0 ? level[Math.floor(r.next() * level.length) % level.length] : [1, 0, 0];
  return { from: at, fromY: 0, to: at, rest, spinAxis: axis, spinAngle: Math.PI, flip: true };
}

/** How long this toss lasts. */
export const tossMs = (toss: Toss): number => (toss.flip ? FLIP_MS : TOSS_MS);

export const DIE_SIZE = 0.86;
/** Height of a die's centre when it rests on the cloth. */
export const DIE_REST_Y = DIE_SIZE / 2;

const easeOut = (u: number) => 1 - (1 - u) * (1 - u) * (1 - u);

/** Where a tossed die is, `ms` after it left the hand. After TOSS_MS it is exactly at rest. */
export function tossPose(toss: Toss, ms: number): { pos: Vec3; quat: Quat; lift: number } {
  if (toss.flip) {
    const f = clamp01(ms / FLIP_MS);
    // Up in an arc, over once, and down with a small settle.
    let lift = Math.sin(Math.PI * Math.min(1, f / 0.84)) * 0.55;
    if (f > 0.84) lift += Math.sin((Math.PI * (f - 0.84)) / 0.16) * 0.05;
    const quat = quatMul(quatAxisAngle(toss.spinAxis, toss.spinAngle * (1 - smooth(f))), toss.rest);
    return { pos: [toss.to[0], DIE_REST_Y + lift, toss.to[1]], quat, lift };
  }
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
  /** How curled each finger is, index to little, in place of `curl`. A gesture such as the middle finger needs them apart. */
  fingers?: [number, number, number, number];
  /** How curled the thumb is, in place of `curl`. */
  thumb?: number;
  /** How far the thumb sticks out sideways, away from the fingers: 0 lies along them, about 1.5 points straight out. */
  thumbOut?: number;
}

export type HandKind = 'main' | 'off';

/** The hand is drawn this much bigger than life, so the fingers read in a small picture. */
export const HAND_SCALE = 1.3;

/**
 * Where a point that is fixed to the hand (in the hand's own units, the hand pointing along -z) is in the world, for a
 * given pose. The hand is turned by yaw, then pitch, then roll, as the 3D hand is. This is how a cigarette's glowing end
 * can be put exactly on a flame, and a glass exactly under a hand.
 */
export function handPoint(pose: HandPose, local: Vec3): Vec3 {
  const [x0, y0, z0] = [local[0] * HAND_SCALE, local[1] * HAND_SCALE, local[2] * HAND_SCALE];
  const r = pose.roll ?? 0;
  const x1 = x0 * Math.cos(r) - y0 * Math.sin(r);
  const y1 = x0 * Math.sin(r) + y0 * Math.cos(r);
  const y2 = y1 * Math.cos(pose.pitch) - z0 * Math.sin(pose.pitch);
  const z2 = y1 * Math.sin(pose.pitch) + z0 * Math.cos(pose.pitch);
  const x3 = x1 * Math.cos(pose.yaw) + z2 * Math.sin(pose.yaw);
  const z3 = -x1 * Math.sin(pose.yaw) + z2 * Math.cos(pose.yaw);
  return [pose.pos[0] + x3, pose.pos[1] + y2, pose.pos[2] + z3];
}

/** The pose that puts the hand-fixed point `local` at `target`, keeping the way the hand is turned. */
export function handAt(target: Vec3, local: Vec3, turn: Omit<HandPose, 'pos'>): HandPose {
  const at = handPoint({ ...turn, pos: [0, 0, 0] }, local);
  return { ...turn, pos: [target[0] - at[0], target[1] - at[1], target[2] - at[2]] };
}

export const smooth = (u: number) => u * u * (3 - 2 * u);
export const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
export const mix = (a: number, b: number, u: number) => a + (b - a) * u;
export const mixV = (a: Vec3, b: Vec3, u: number): Vec3 => [mix(a[0], b[0], u), mix(a[1], b[1], u), mix(a[2], b[2], u)];

/** A point on your side of the table seen from the other side: turned half way round the middle. */
export const across = (side: 'me' | 'opp', v: Vec3): Vec3 => (side === 'me' ? v : [-v[0], v[1], -v[2]]);

/** A pose worked out for your seat, turned to the other seat. */
export function seatPose(side: 'me' | 'opp', p: HandPose): HandPose {
  return side === 'me' ? p : { ...p, pos: across('opp', p.pos), yaw: p.yaw + Math.PI };
}

/** A pose part of the way from `a` to `b`. A finger one of them does not set separately follows its `curl`. */
export function mixPose(a: HandPose, b: HandPose, u: number): HandPose {
  const finger = (p: HandPose, i: number) => p.fingers?.[i] ?? p.curl;
  const separate = a.fingers !== undefined || b.fingers !== undefined;
  const pose: HandPose = {
    pos: mixV(a.pos, b.pos, u),
    yaw: mix(a.yaw, b.yaw, u),
    pitch: mix(a.pitch, b.pitch, u),
    curl: mix(a.curl, b.curl, u),
    roll: mix(a.roll ?? 0, b.roll ?? 0, u),
  };
  if (separate) pose.fingers = [0, 1, 2, 3].map((i) => mix(finger(a, i), finger(b, i), u)) as [number, number, number, number];
  if (a.thumb !== undefined || b.thumb !== undefined) pose.thumb = mix(a.thumb ?? a.curl, b.thumb ?? b.curl, u);
  if (a.thumbOut !== undefined || b.thumbOut !== undefined) {
    // Without a setting the thumb sticks out as far as its own curl would let it.
    const out = (p: HandPose) => p.thumbOut ?? 0.6 - (p.thumb ?? p.curl) * 0.9;
    pose.thumbOut = mix(out(a), out(b), u);
  }
  return pose;
}

/**
 * Where a hand rests when it has nothing to do: on the near edge of the table, behind the dice, one hand each
 * side of the middle and about a shoulder's width apart, fingers pointing at the other player. That is how
 * anyone sits at a table. For `main` that is the right hand of whoever sits there.
 */
export function handRest(side: 'me' | 'opp', hand: HandKind): HandPose {
  const p: HandPose = hand === 'main'
    ? { pos: [1.3, 0.55, 2.8], yaw: 0, pitch: -0.08, curl: 0.25 }
    : { pos: [-1.3, 0.55, 2.8], yaw: 0, pitch: -0.08, curl: 0.25 };
  return seatPose(side, p);
}

/**
 * Where an arm joins its body. Yours come from behind your own chair, out of the picture, a little wider than
 * your hands so the arms run straight back. The opponent's are in the cut-out's own space (its feet at the
 * origin, x to the right, y up, z towards you), so they move with it when it falls over.
 */
export const SHOULDER_ME: Record<HandKind, Vec3> = { main: [1.6, 1.7, 8.8], off: [-1.6, 1.7, 8.8] };
export const SHOULDER_OPP: Record<HandKind, Vec3> = { main: [-0.95, 0.66, 0.1], off: [0.95, 0.66, 0.1] };

/** The lowest a hand goes over the table, so it never sinks into the cloth or the rim. */
export const HAND_FLOOR = 0.3;

export interface Key {
  t: number;
  pos: Vec3;
  yaw?: number;
  pitch: number;
  curl: number;
  roll?: number;
}

/** Walks through the keys with an ease between each pair. Before the first key and after the last it holds still. */
export function sampleKeys(keys: Key[], ms: number): HandPose {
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

/** How long a used card takes to go home, and how long one waits for the card above it to go first. */
export const RETURN_MS = { me: 820, opp: 1100 } as const;
export const RETURN_GAP_MS = 110;
/** A quick straight slide in place of the flight, for anyone who asked for less motion. */
export const RETURN_REDUCED_MS = 320;

/**
 * Where a used card goes when it is taken home: out past the near edge of the picture for you, and behind the cut-out
 * of your opponent (which stands at z -3.25) for them. Either way it is out of sight by the time it gets there, so it
 * is never seen to simply vanish.
 */
export const returnSpot = (side: 'me' | 'opp'): Vec3 => (side === 'me' ? [-0.9, 0.5, 4.3] : [0.1, 1.1, -4.1]);

/** A card on the pile goes back to its owner: it lifts, turns over in the air and flies home, in an arc. */
export function returnPose(from: CardPose, side: 'me' | 'opp', ms: number, reduced = false): CardPose {
  const dur = reduced ? RETURN_REDUCED_MS : RETURN_MS[side];
  const u = smooth(clamp01(ms / dur));
  const to = returnSpot(side);
  const pos = mixV(from.pos, to, u);
  if (!reduced) pos[1] += Math.sin(Math.PI * u) * (side === 'me' ? 0.8 : 1.6);
  const spin = reduced ? 0 : (side === 'me' ? 1 : -1) * 2.2 * u;
  return { pos, yaw: from.yaw + spin, pitch: mix(from.pitch, from.pitch * 0.72, u), scale: 1 };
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

/** One drink, start to finish: the glass is lifted, drunk and put down. The 2D screen's own animation is the same length. */
export const DRINK_MS = 3300;
/** The pause between two drinks in a row (All In), while the hand sets the empty glass down and reaches for the next. */
export const DRINK_GAP_MS = 500;
/** When the drink after `done` others begins, counted from the start of the shot: 0 for the first. */
export const drinkAt = (done: number): number => done * (DRINK_MS + DRINK_GAP_MS);
/** The whole shot, from the first glass being picked up to the last being put down. */
export const shotMs = (drinks: number): number => drinkAt(drinks - 1) + DRINK_MS;
/** When a drink that is one too many hits. */
export const KO_AT_MS = 2350;
/** How long the fall takes (see `fallAngle`). */
export const KO_FALL_MS = 700;
/**
 * When the screen may say how the shot went: who passed out, and so who won the match. It is after the fall has finished, and
 * the same moment the stylesheet reveals the verdict (`calc(3000ms - var(--el))`). Nothing on the page may say it sooner.
 */
export const VERDICT_AT_MS = 3000;
/** The same moment for a shot of more than one drink: the verdict belongs to the last glass, so it waits for it. */
export const verdictAtMs = (drinks: number): number => drinkAt(drinks - 1) + VERDICT_AT_MS;

/** How far the cut-out leans over its glass, sideways, at most. */
export const LEAN_X = 1.3;
/** Leaning tilts it too, in radians. */
export const LEAN_TILT = 0.1;

/**
 * How far the drinker leans towards their glass, 0 to 1: out to it, along with it while it is lifted, back
 * upright for the mouth, out again to set it down, and back. The far seat is a cut-out whose arms are short,
 * so it leans instead of stretching an arm across the whole table. Your own body is behind the camera.
 */
export function leanAt(ms: number): number {
  const ramp = (a: number, b: number) => smooth(clamp01((ms - a) / (b - a)));
  return ramp(0, 420) - ramp(1250, 1650) + ramp(2250, 2850) - ramp(2850, 3300);
}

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
export const mouthSpot = (side: 'me' | 'opp', glass: Vec3): Vec3 => (side === 'me' ? [glass[0] * 0.12 + 0.15, 2.3, 4.25] : [glass[0] * 0.08, 1.75, -2.95]);

/**
 * The right hand holds the glass from its right, palm to it, thumb on top, the way a right hand takes hold
 * without turning the wrist. The glasses stand in a column down the edge, so that side is always free.
 */
export const GRIP_ROLL = -Math.PI / 2;
export const gripAt = (g: Vec3, tilt: number): Vec3 => {
  const mid = GLASS.h * 0.6;
  return [g[0] + 0.55, g[1] + Math.cos(tilt) * mid - 0.05, g[2] + Math.sin(tilt) * mid + 0.55];
};
export const gripPitch = (tilt: number) => 0.12 + tilt * 0.7;

export function drinkPose(side: 'me' | 'opp', glassSpot: Vec3, ms: number): DrinkPose {
  const g = across(side, glassSpot);
  const mouth = across(side, mouthSpot(side, glassSpot));
  const lifted: Vec3 = [g[0] * 0.6 + 0.1, 1.45, g[2] + 1.0];
  const rest = handRest('me', 'main');
  const at = (t: number) => ms >= t;
  const sect = (a: number, b: number) => smooth(clamp01((ms - a) / (b - a)));

  // Where the glass is, in my seat's terms. It leaves the cloth, comes to the mouth, and goes back. It goes
  // straight up before it moves in, and comes straight down at the end, so it never knocks the glasses beside it.
  const above: Vec3 = [g[0], g[1] + 0.45, g[2]];
  let pos: Vec3 = g;
  let tilt = 0;
  if (at(650) && ms < 1250) {
    const u = sect(650, 1250);
    const slide = smooth(clamp01((u - 0.55) / 0.45));
    pos = [mix(g[0], lifted[0], slide), mix(g[1], lifted[1], u), mix(g[2], lifted[2], slide)];
  } else if (at(1250) && ms < 2250) pos = mixV(lifted, mouth, sect(1250, 1650));
  else if (at(2250) && ms < 2850) {
    const u = sect(2250, 2850);
    const slide = smooth(clamp01(u / 0.75));
    pos = [mix(mouth[0], above[0], slide), mix(mouth[1], above[1], u), mix(mouth[2], above[2], slide)];
  } else if (at(2850)) pos = mixV(above, g, sect(2850, 3050));
  if (ms >= 1400 && ms < 2250) tilt = 2.05 * sect(1400, 1950);
  else if (ms >= 2250 && ms < 2850) tilt = 2.05 * (1 - sect(2250, 2650));
  tilt += ms >= 1950 && ms < 2250 ? Math.sin((ms - 1950) * 0.06) * 0.05 : 0;

  const liquid = ms < 1500 ? 1 : 1 - sect(1500, 1900);
  const roll = ms < 2900 ? 0 : (Math.PI / 2) * smooth(clamp01((ms - 2900) / 380));
  // When it lands it lies on its side, so its middle is as high as its radius.
  const finalPos: Vec3 = ms >= 2900 ? [pos[0], pos[1] + (GLASS.r - 0.0) * smooth(clamp01((ms - 2900) / 380)), pos[2]] : pos;

  // The hand: reaches out, takes hold, goes along with the glass, lets go and goes home. It travels high along
  // the near edge, clear of the dice and the glasses in front, and only comes down beside the one it wants.
  const grip = gripAt(g, 0);
  const reachAt: Vec3 = [grip[0] + 0.3, grip[1] + 0.85, grip[2] + 0.3];
  const alongEdge: Vec3 = [3.0, 1.3, 2.6];
  let hand: HandPose;
  if (ms < 650) {
    hand = sampleKeys(
      [
        { t: 0, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
        { t: 200, pos: alongEdge, yaw: 0.08, pitch: 0.05, curl: 0.2, roll: -0.5 },
        { t: 420, pos: reachAt, yaw: 0.15, pitch: 0.1, curl: 0.12, roll: -1.0 },
        { t: 650, pos: grip, yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL },
      ],
      ms,
    );
  } else if (ms < 3050) {
    hand = { pos: gripAt(pos, tilt), yaw: 0.2, pitch: gripPitch(tilt), curl: 0.85, roll: GRIP_ROLL };
  } else {
    // Lets go, lifts away from the glass as it tips over, and goes home along the edge.
    hand = sampleKeys(
      [
        { t: 3050, pos: grip, yaw: 0.2, pitch: gripPitch(0), curl: 0.85, roll: GRIP_ROLL },
        { t: 3120, pos: [grip[0] + 0.2, 1.3, grip[2] - 0.1], yaw: 0.15, pitch: 0.1, curl: 0.3, roll: -0.9 },
        { t: 3210, pos: alongEdge, yaw: 0.05, pitch: 0, curl: 0.25, roll: -0.3 },
        { t: DRINK_MS, pos: rest.pos, yaw: rest.yaw, pitch: rest.pitch, curl: rest.curl, roll: 0 },
      ],
      ms,
    );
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
  const u = clamp01((ms - KO_AT_MS) / KO_FALL_MS);
  const bounce = u > 0.85 ? Math.sin((u - 0.85) * 20) * 0.04 * (1 - u) * 6 : 0;
  return 1.5 * u * u + bounce;
}

/** 0 when your eyes are open to 1 when you have passed out. */
export const faintAmount = (ms: number): number => smooth(clamp01((ms - KO_AT_MS + 50) / 800));

// ------------------------------------------------------------------ weight: landings and reactions

/** When a die touches the cloth for the first time, ms into its toss. The camera feels it. */
export const landsAt = (toss: Toss): number => (toss.flip ? FLIP_MS * 0.86 : TOSS_MS * 0.68);

/** A small shake of the camera that dies away: `amp` is how hard (a fraction of a unit), `ms` how long ago. */
export function impactOffset(amp: number, ms: number): number {
  if (ms < 0 || amp <= 0) return 0;
  return amp * Math.exp(-ms / 130) * Math.sin(ms * 0.075);
}

/** True while an impact is still big enough to see. */
export const impactLive = (amp: number, ms: number): boolean => amp * Math.exp(-ms / 130) > 0.0006;

/** How long a winning die's two hops last. */
export const HOP_MS = 820;
/** Height above the cloth of a winning die, `ms` into its hops: two hops, the second smaller. */
export function hopLift(ms: number): number {
  const u = clamp01(ms / HOP_MS);
  if (u >= 1) return 0;
  const first = u < 0.55 ? Math.sin((Math.PI * u) / 0.55) * 0.42 : 0;
  const second = u >= 0.55 ? Math.sin((Math.PI * (u - 0.55)) / 0.45) * 0.2 : 0;
  return first + second;
}

/** How long a losing die's flinch lasts. */
export const FLINCH_MS = 560;
/** Sideways shudder of a losing die, in units, `ms` into it. */
export function flinchX(ms: number): number {
  const u = clamp01(ms / FLINCH_MS);
  if (u >= 1) return 0;
  return Math.sin(u * 34) * 0.055 * (1 - u) * (1 - u);
}

