import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SHOULDER_ME, SHOULDER_OPP, seatPose, type Vec3 } from './layout';
import { SMOKE_MS, smokeLook, smokePose } from './smoke';

// The hands paint a few small textures on a canvas. Nothing here is drawn, so a canvas that accepts every call will do.
const anyCall: unknown = new Proxy(function noop() {}, { get: () => anyCall, apply: () => anyCall, set: () => true });
(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => anyCall }) };
const { createHand } = await import('./hands');

/**
 * The two hands are boxes, so "do they pass through each other" can be measured outright: build the real hands,
 * put them where the emote puts them, and look for any box of one that overlaps a box of the other.
 */

interface Box {
  c: THREE.Vector3;
  axes: THREE.Vector3[];
  half: [number, number, number];
  radius: number;
}

function boxesOf(group: THREE.Group): Box[] {
  group.updateMatrixWorld(true);
  const out: Box[] = [];
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (let v: THREE.Object3D | null = mesh; v; v = v.parent) if (!v.visible) return;
    const g = mesh.geometry as THREE.BoxGeometry;
    const p = g.parameters;
    if (!p || !Number.isFinite(p.width) || !Number.isFinite(p.height) || !Number.isFinite(p.depth)) return;
    const m = mesh.matrixWorld.elements;
    const axes = [0, 1, 2].map((i) => new THREE.Vector3(m[i * 4], m[i * 4 + 1], m[i * 4 + 2]));
    const scale = axes.map((a) => a.length());
    const half: [number, number, number] = [(p.width * scale[0]) / 2, (p.height * scale[1]) / 2, (p.depth * scale[2]) / 2];
    out.push({
      c: new THREE.Vector3(m[12], m[13], m[14]),
      axes: axes.map((a, i) => a.divideScalar(scale[i])),
      half,
      radius: Math.hypot(...half),
    });
  });
  return out;
}

/** How deep two boxes overlap along their shallowest separating axis; 0 if they are apart. */
function overlap(a: Box, b: Box): number {
  const t = b.c.clone().sub(a.c);
  if (t.length() > a.radius + b.radius) return 0;
  const tests = [...a.axes, ...b.axes];
  for (const x of a.axes) {
    for (const y of b.axes) {
      const c = new THREE.Vector3().crossVectors(x, y);
      if (c.lengthSq() > 1e-6) tests.push(c.normalize());
    }
  }
  let best = Infinity;
  for (const l of tests) {
    const ra = a.half[0] * Math.abs(a.axes[0]!.dot(l)) + a.half[1] * Math.abs(a.axes[1]!.dot(l)) + a.half[2] * Math.abs(a.axes[2]!.dot(l));
    const rb = b.half[0] * Math.abs(b.axes[0]!.dot(l)) + b.half[1] * Math.abs(b.axes[1]!.dot(l)) + b.half[2] * Math.abs(b.axes[2]!.dot(l));
    const depth = ra + rb - Math.abs(t.dot(l));
    if (depth <= 0) return 0;
    best = Math.min(best, depth);
  }
  return best;
}

/** Where the arms join the body, in world space. The far player's are on the cut-out, which stands a little back and up. */
function shoulders(side: 'me' | 'opp'): Record<'main' | 'off', Vec3> {
  if (side === 'me') return SHOULDER_ME;
  const at = (v: Vec3): Vec3 => [v[0], v[1] + 0.22, v[2] - 3.25];
  return { main: at(SHOULDER_OPP.main), off: at(SHOULDER_OPP.off) };
}

describe('the smoking emote hands', () => {
  for (const side of ['me', 'opp'] as const) {
    it(`never pass through each other, ${side === 'me' ? 'near' : 'far'} seat`, () => {
      const keep = <T extends { dispose(): void }>(x: T) => x;
      const main = createHand('main', keep);
      const off = createHand('off', keep);
      const sh = shoulders(side);
      let worst = 0;
      let worstAt = 0;
      for (let ms = 0; ms <= SMOKE_MS; ms += 20) {
        const look = smokeLook(ms, true);
        main.apply(seatPose(side, smokePose(side, 'main', ms, true)), sh.main);
        off.apply(seatPose(side, smokePose(side, 'off', ms, true)), sh.off);
        main.props.cigarette(true, look.ember, look.glow);
        off.props.lighter(true, look.flame);
        const a = boxesOf(main.group);
        const b = boxesOf(off.group);
        for (const x of a) {
          for (const y of b) {
            const d = overlap(x, y);
            if (d > worst) {
              worst = d;
              worstAt = ms;
            }
          }
        }
      }
      expect(worst, `deepest overlap ${worst.toFixed(3)} at ${worstAt} ms`).toBeLessThan(0.02);
    });
  }
});
