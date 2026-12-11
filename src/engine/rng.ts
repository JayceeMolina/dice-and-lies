/** Small seeded generator (mulberry32) so matches and tests are reproducible. */
export class Rng {
  private s: number;

  constructor(seed: number = Date.now()) {
    this.s = seed >>> 0;
  }

  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Whole number from min to max, both included. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(0, items.length - 1)];
  }
}

/**
 * An unpredictable generator for online matches. The seeded Rng above is for tests and offline play:
 * with only 32 bits of seed, a cheating player could work the seed out from the dice they see.
 * This one draws from the platform's secure random source instead, so nothing can be predicted.
 */
export class SecureRng extends Rng {
  constructor() {
    super(0);
  }

  override next(): number {
    const [a, b] = crypto.getRandomValues(new Uint32Array(2));
    // 53 random bits, as a number from 0 up to (not including) 1.
    return ((a >>> 5) * 67108864 + (b >>> 6)) / 9007199254740992;
  }
}
