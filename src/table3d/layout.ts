/**
 * Everything the 3D table needs to decide, as plain numbers: where things sit, how a die ends up
 * showing a number, how a toss moves. No graphics library in here, so it is easy to test.
 *
 * The table lies in the x/z plane with y up. You sit at +z, your opponent at -z.
 */
import type { MatchView } from '../engine/types';
import { Rng } from '../engine/rng';

export type Vec3 = [number, number, number];
/** x, y, z, w */
export type Quat = [number, number, number, number];

// ------------------------------------------------------------------ what the table may show

/** One side of the table. Only things that player is allowed to see on screen. */
export interface SideSnapshot {
  /** A number you may see, or null for a die you may not. */
  dice: Array<number | null>;
  /** Face-down cards on the table. Their count is public, what they are is not. */
  faceDown: number;
  losses: number;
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
  return {
    round: v.round,
    target: v.target,
    me: { dice: [...v.me.dice], faceDown: v.me.faceDown.length, losses: v.me.losses },
    opp: { dice: [...v.opponent.dice], faceDown: v.opponent.faceDownCount, losses: v.opponent.losses },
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
  const z = side === 'me' ? 1.3 : -1.3;
  return Array.from({ length: count }, (_, i) => {
    const s = seedOf(round, i, side === 'me' ? 1 : 2);
    return {
      x: (i - (count - 1) / 2) * pitch + (unit(s) - 0.5) * 0.28,
      z: z + (unit(s + 1) - 0.5) * 0.4,
      yaw: (unit(s + 2) - 0.5) * 1.4,
    };
  });
}

/** Where the six glasses of one side stand. */
export function glassSpots(side: 'me' | 'opp'): Vec3[] {
  const z = side === 'me' ? 2.05 : -2.05;
  const x0 = side === 'me' ? -3.9 : 3.9;
  const dir = side === 'me' ? 1 : -1;
  return Array.from({ length: GLASS_COUNT }, (_, i) => [x0 + dir * i * 0.62, 0, z]);
}

/** Where face-down cards lie, fanned out, for one side. */
export function cardSpots(count: number, side: 'me' | 'opp'): Array<Spot & { y: number }> {
  const z = side === 'me' ? 2.0 : -2.0;
  const x0 = side === 'me' ? 0.9 : -0.9;
  const dir = side === 'me' ? 1 : -1;
  return Array.from({ length: Math.min(count, 8) }, (_, i) => ({
    x: x0 + dir * i * 0.42,
    z: z + (side === 'me' ? 1 : -1) * Math.sin(i * 1.7) * 0.05,
    y: 0.012 + i * 0.012,
    yaw: (side === 'me' ? 0 : Math.PI) + (i % 2 ? 0.05 : -0.04),
  }));
}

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
  /** Where the die leaves the hand on the cloth: x and z. */
  from: [number, number];
  /** Where it comes to rest: x and z. */
  to: [number, number];
  /** The pose the die ends in. */
  rest: Quat;
  /** The pose axis the die tumbles around while it flies. */
  spinAxis: Vec3;
  /** Whole turns while in the air, as radians. */
  spinAngle: number;
}

export function makeToss(from: [number, number], to: [number, number], rest: Quat, seed: number): Toss {
  const r = new Rng(seed >>> 0);
  const axis: Vec3 = [r.next() - 0.5, r.next() * 0.6 + 0.2, r.next() - 0.5];
  return { from, to, rest, spinAxis: axis, spinAngle: (2 + Math.floor(r.next() * 2)) * Math.PI * 2 + r.next() * 1.2 };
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

  let lift = 0;
  if (u < 0.68) lift = 4 * fly * (1 - fly) * 1.5;
  else if (u < 0.86) {
    const b = (u - 0.68) / 0.18;
    lift = 4 * b * (1 - b) * 0.3;
  }

  const left = 1 - easeOut(Math.min(1, u / 0.86));
  const quat = quatMul(quatAxisAngle(toss.spinAxis, toss.spinAngle * left), toss.rest);
  return { pos: [x, DIE_REST_Y + lift, z], quat, lift };
}
