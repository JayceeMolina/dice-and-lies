/**
 * Puffs of smoke, and sparks: a small pool of flat pictures that always face the camera, each drifting, growing and fading
 * out. They are only for show. A fixed number are made when the table is built and reused, so a long game never makes more.
 */
import * as THREE from 'three';
import { puffCanvas, starCanvas, texture } from './textures';
import type { Vec3 } from './layout';

type Keep = <T extends { dispose(): void }>(x: T) => T;

interface Puff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  from: number;
  to: number;
  peak: number;
  spin: number;
  /** A spark does not drift upwards and is lit, not grey. */
  spark: boolean;
}

export interface Puffs {
  /** A puff of smoke at `at` (world), starting with the velocity `vel` in units a second. */
  smoke(at: Vec3, vel: Vec3, opts?: { from?: number; to?: number; life?: number; peak?: number }): void;
  /** A four-pointed spark, for two glasses touching. */
  spark(at: Vec3, size?: number): void;
  /** Moves everything on by `ms`. Returns true while anything is still showing, so the picture keeps being drawn. */
  step(ms: number): boolean;
  /** Takes everything away at once. */
  clear(): void;
}

const POOL = 56;

export function createPuffs(scene: THREE.Scene, keep: Keep): Puffs {
  const smokeMap = keep(texture(puffCanvas(), { crisp: true }));
  const sparkMap = keep(texture(starCanvas(), { crisp: true }));
  const pool: Puff[] = [];
  const free: Puff[] = [];
  for (let i = 0; i < POOL; i++) {
    const mat = keep(new THREE.SpriteMaterial({ map: smokeMap, color: 0xd9d2e6, transparent: true, depthWrite: false, opacity: 0 }));
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    scene.add(sprite);
    const puff: Puff = { sprite, vel: new THREE.Vector3(), age: 0, life: 1, from: 0.3, to: 1, peak: 0.6, spin: 0, spark: false };
    pool.push(puff);
    free.push(puff);
  }
  const live = new Set<Puff>();

  function take(): Puff | null {
    // When the pool is empty the oldest puff is reused, which is never noticed: it is the most faded.
    const puff = free.pop();
    if (puff) return puff;
    let oldest: Puff | null = null;
    for (const p of live) if (!oldest || p.age / p.life > oldest.age / oldest.life) oldest = p;
    return oldest;
  }

  function start(puff: Puff, at: Vec3, spark: boolean): void {
    live.add(puff);
    puff.age = 0;
    puff.spark = spark;
    puff.sprite.position.set(at[0], at[1], at[2]);
    puff.sprite.visible = true;
    const m = puff.sprite.material;
    m.map = spark ? sparkMap : smokeMap;
    m.color.set(spark ? 0xffffff : 0xd9d2e6);
    m.blending = spark ? THREE.AdditiveBlending : THREE.NormalBlending;
    m.rotation = spark ? 0 : Math.random() * Math.PI * 2;
    m.needsUpdate = true;
  }

  return {
    smoke(at, vel, opts = {}) {
      const puff = take();
      if (!puff) return;
      start(puff, at, false);
      puff.vel.set(vel[0], vel[1], vel[2]);
      puff.life = opts.life ?? 2.2;
      puff.from = opts.from ?? 0.28;
      puff.to = opts.to ?? 1.15;
      puff.peak = opts.peak ?? 0.62;
      puff.spin = (Math.random() - 0.5) * 0.8;
    },
    spark(at, size = 0.55) {
      const puff = take();
      if (!puff) return;
      start(puff, at, true);
      puff.vel.set(0, 0, 0);
      puff.life = 0.34;
      puff.from = size * 0.5;
      puff.to = size * 1.25;
      puff.peak = 1;
      puff.spin = 0;
    },
    step(ms) {
      const dt = Math.min(0.1, Math.max(0, ms / 1000));
      for (const p of live) {
        p.age += dt;
        const u = p.age / p.life;
        if (u >= 1) {
          p.sprite.visible = false;
          p.sprite.material.opacity = 0;
          live.delete(p);
          free.push(p);
          continue;
        }
        if (!p.spark) {
          // Slows as it spreads and drifts upward, the way warm breath does.
          p.vel.multiplyScalar(1 - Math.min(1, 0.9 * dt));
          p.vel.y += 0.22 * dt;
          p.sprite.material.rotation += p.spin * dt;
        }
        p.sprite.position.addScaledVector(p.vel, dt);
        const size = p.from + (p.to - p.from) * (p.spark ? u : Math.sqrt(u));
        p.sprite.scale.set(size, size, 1);
        // Comes in quickly, then fades for the rest of its life.
        p.sprite.material.opacity = p.peak * Math.min(1, p.age / 0.12) * (1 - u) ** (p.spark ? 1 : 1.3);
      }
      return live.size > 0;
    },
    clear() {
      for (const p of live) {
        p.sprite.visible = false;
        p.sprite.material.opacity = 0;
        free.push(p);
      }
      live.clear();
    },
  };
}
