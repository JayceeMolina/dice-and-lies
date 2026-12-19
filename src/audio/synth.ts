/**
 * Every sound in the game, made from nothing but oscillators and filtered noise. There are no sound files, no
 * samples and no downloads, so there is nothing to license and nothing to fetch. Each recipe schedules its own
 * little burst of audio nodes at a given time and lets them be thrown away when they finish.
 */
import { hz, type Note } from './music';
import type { Cue } from './cues';

export interface Out {
  ac: BaseAudioContext;
  /** Where the sound goes: a bus, or a panner in front of one. */
  dest: AudioNode;
  /** A couple of seconds of white noise to cut bursts from. */
  noise: AudioBuffer;
}

const FLOOR = 0.0001;

export function makeNoise(ac: BaseAudioContext, seconds = 2): AudioBuffer {
  const buf = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * seconds)), ac.sampleRate);
  const data = buf.getChannelData(0);
  // A small deterministic generator, so every load of the page makes the same noise.
  let s = 0x2545f491;
  for (let i = 0; i < data.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    data[i] = ((s >>> 0) / 0xffffffff) * 2 - 1;
  }
  return buf;
}

interface ToneOpts {
  type?: OscillatorType;
  /** Frequency at the end, for a slide. */
  to?: number;
  attack?: number;
  /** Lowpass cutoff, if any. */
  lowpass?: number;
}

/** One pitched note: starts at `t`, rises to `peak` and dies away over `decay` seconds. */
export function tone(o: Out, t: number, freq: number, decay: number, peak: number, opts: ToneOpts = {}): void {
  const { ac, dest } = o;
  const attack = opts.attack ?? 0.004;
  const osc = ac.createOscillator();
  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(freq, t);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.to), t + attack + decay);
  const g = ac.createGain();
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + decay);
  let node: AudioNode = osc;
  if (opts.lowpass) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = opts.lowpass;
    osc.connect(f);
    node = f;
  }
  node.connect(g).connect(dest);
  osc.start(t);
  osc.stop(t + attack + decay + 0.05);
}

interface BurstOpts {
  type?: BiquadFilterType;
  q?: number;
  /** Filter frequency at the end, for a sweep. */
  to?: number;
  attack?: number;
}

/** A burst of filtered noise. */
export function burst(o: Out, t: number, freq: number, decay: number, peak: number, opts: BurstOpts = {}): void {
  const { ac, dest, noise } = o;
  const attack = opts.attack ?? 0.002;
  const src = ac.createBufferSource();
  src.buffer = noise;
  // Start somewhere different each time, so two bursts never sound identical.
  const offset = (Math.abs(Math.sin(t * 12.9898 + freq)) * (noise.duration - decay - 0.2)) % Math.max(0.01, noise.duration - decay - 0.2);
  const f = ac.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.Q.value = opts.q ?? 1;
  f.frequency.setValueAtTime(freq, t);
  if (opts.to) f.frequency.exponentialRampToValueAtTime(Math.max(20, opts.to), t + attack + decay);
  const g = ac.createGain();
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + decay);
  src.connect(f).connect(g).connect(dest);
  src.start(t, offset, attack + decay + 0.05);
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Bell-like: a few partials, the higher ones dying faster. */
function bell(o: Out, t: number, freq: number, decay: number, peak: number, partials: Array<[number, number]> = [[1, 1], [2.76, 0.4], [5.4, 0.2]]): void {
  for (const [ratio, amount] of partials) tone(o, t, freq * ratio, decay / (1 + ratio * 0.3), peak * amount);
}

type Recipe = (o: Out, t: number) => void;

const RECIPES: Record<Cue, Recipe> = {
  click(o, t) {
    tone(o, t, 1800, 0.03, 0.22, { to: 900 });
    burst(o, t, 4000, 0.012, 0.08, { type: 'highpass' });
  },
  turn(o, t) {
    tone(o, t, 659, 0.35, 0.2, { type: 'triangle' });
    tone(o, t + 0.12, 880, 0.45, 0.2, { type: 'triangle' });
  },
  diceRattle(o, t) {
    const hits = 16;
    for (let i = 0; i < hits; i++) {
      const at = t + (i / hits) * 0.62 + rand(0, 0.02);
      const fade = 1 - i / (hits + 4);
      burst(o, at, rand(1800, 4200), 0.035, 0.2 * fade, { q: 3 });
      tone(o, at, rand(420, 900), 0.04, 0.09 * fade, { type: 'triangle' });
    }
  },
  diceLand(o, t) {
    tone(o, t, 260, 0.08, 0.34, { type: 'triangle', to: 140 });
    burst(o, t, 1500, 0.06, 0.28);
    tone(o, t, 90, 0.12, 0.22, { to: 60 });
  },
  chip(o, t) {
    tone(o, t, 1320, 0.2, 0.2);
    tone(o, t + 0.01, 1980, 0.14, 0.12);
    burst(o, t, 3000, 0.03, 0.12);
  },
  cardFlip(o, t) {
    burst(o, t, 1500, 0.14, 0.22, { to: 5000, q: 1.2, attack: 0.03 });
    burst(o, t + 0.13, 3500, 0.015, 0.1, { type: 'highpass' });
  },
  cardPlace(o, t) {
    burst(o, t, 1200, 0.06, 0.34, { type: 'lowpass' });
    tone(o, t, 160, 0.09, 0.28, { to: 100 });
  },
  pass(o, t) {
    tone(o, t, 330, 0.12, 0.12, { to: 250 });
    burst(o, t, 900, 0.05, 0.06, { type: 'lowpass' });
  },
  draw(o, t) {
    [784, 988, 1318].forEach((f, i) => tone(o, t + i * 0.07, f, 0.3, 0.17));
  },
  manipulation(o, t) {
    [523, 659, 784, 1047].forEach((f, i) => {
      tone(o, t + i * 0.05, f, 0.35, 0.15, { type: 'triangle' });
      tone(o, t + i * 0.05, f * 2, 0.2, 0.05);
    });
  },
  defense(o, t) {
    bell(o, t, 880, 0.55, 0.2, [[1, 1], [1.5, 0.7], [3, 0.25]]);
    burst(o, t, 5000, 0.05, 0.08, { type: 'highpass' });
  },
  prediction(o, t) {
    bell(o, t, 660, 1.0, 0.14);
    bell(o, t + 0.2, 495, 1.2, 0.12);
  },
  sabotage(o, t) {
    tone(o, t, 220, 0.34, 0.2, { type: 'sawtooth', to: 70, lowpass: 900 });
    burst(o, t, 400, 0.25, 0.14, { q: 0.7 });
  },
  tempo(o, t) {
    for (const at of [0, 0.22]) {
      tone(o, t + at, 1000, 0.05, 0.2, { to: 700 });
      burst(o, t + at, 2500, 0.02, 0.1);
    }
  },
  highrisk(o, t) {
    tone(o, t, 90, 0.5, 0.42, { to: 35 });
    burst(o, t, 600, 0.5, 0.22, { type: 'lowpass' });
    burst(o, t + 0.02, 6000, 0.8, 0.09, { type: 'highpass' });
  },
  clink(o, t) {
    [[2400, 0.45], [3150, 0.3], [4600, 0.2]].forEach(([f, d]) => tone(o, t, f, d, 0.1));
    burst(o, t, 5000, 0.01, 0.1, { type: 'highpass' });
  },
  gulp(o, t) {
    tone(o, t, 220, 0.09, 0.28, { to: 110 });
    burst(o, t, 500, 0.08, 0.1, { type: 'lowpass' });
  },
  tipOver(o, t) {
    tone(o, t, 300, 0.1, 0.3, { to: 120 });
    burst(o, t + 0.02, 900, 0.35, 0.1, { to: 400, q: 0.8, attack: 0.05 });
    tone(o, t + 0.3, 3000, 0.2, 0.05);
  },
  knockout(o, t) {
    tone(o, t, 110, 0.5, 0.5, { to: 28 });
    tone(o, t, 280, 0.8, 0.2, { type: 'sawtooth', to: 50, lowpass: 500 });
    burst(o, t, 400, 0.4, 0.16, { type: 'lowpass' });
  },
  win(o, t) {
    [523, 659, 784, 1047].forEach((f, i) => tone(o, t + i * 0.09, f, 0.45, 0.2, { type: 'triangle' }));
  },
  lose(o, t) {
    [330, 311, 294].forEach((f, i) => tone(o, t + i * 0.22, f, 0.5, 0.12, { type: 'sawtooth', lowpass: 800 }));
  },
  victory(o, t) {
    [523, 659, 784].forEach((f, i) => tone(o, t + i * 0.12, f, 0.6, 0.2, { type: 'triangle' }));
    tone(o, t + 0.4, 1047, 1.1, 0.22, { type: 'triangle' });
    tone(o, t + 0.4, 523, 1.1, 0.14, { type: 'triangle' });
  },
  defeat(o, t) {
    [220, 196, 175, 165].forEach((f, i) => tone(o, t + i * 0.35, f, 0.75, 0.14, { type: 'sawtooth', lowpass: 600 }));
    tone(o, t, 55, 1.6, 0.2, { to: 45 });
  },
};

/** Plays one cue at time `t`. */
export function playRecipe(cue: Cue, o: Out, t: number): void {
  RECIPES[cue](o, t);
}

export const CUES = Object.keys(RECIPES) as Cue[];

// ------------------------------------------------------------------ music

/** Plays one note of the lounge loop. `bus` is the music bus. */
export function musicNote(o: Out, n: Note, t: number, vibesTremolo: AudioNode): void {
  const at = t + n.at;
  switch (n.voice) {
    case 'bass':
      tone(o, at, hz(n.midi), n.length, 0.2 * n.vel, { type: 'triangle', lowpass: 700, attack: 0.012 });
      break;
    case 'keys': {
      const f = hz(n.midi);
      // A soft electric piano: the note, a bright octave that dies quickly, and a little bell on top.
      tone(o, at, f, n.length, 0.09 * n.vel, { lowpass: 2600, attack: 0.008 });
      tone(o, at, f * 2, n.length * 0.45, 0.032 * n.vel, { attack: 0.008 });
      tone(o, at, f * 4, 0.12, 0.008 * n.vel);
      break;
    }
    case 'vibes': {
      const f = hz(n.midi);
      const sub: Out = { ...o, dest: vibesTremolo };
      tone(sub, at, f, n.length * 1.3, 0.13 * n.vel, { attack: 0.006 });
      tone(sub, at, f * 4, 0.25, 0.025 * n.vel);
      break;
    }
    case 'ride':
      burst(o, at, 7200, 0.22, 0.11 * n.vel, { q: 1.4 });
      tone(o, at, 5200, 0.09, 0.01 * n.vel);
      break;
    case 'hat':
      burst(o, at, 8500, 0.04, 0.085 * n.vel, { type: 'highpass' });
      break;
    case 'brush':
      burst(o, at, 3200, 0.2, 0.075 * n.vel, { q: 0.5, attack: 0.04 });
      break;
    case 'kick':
      tone(o, at, 95, 0.14, 0.26 * n.vel, { to: 45 });
      break;
  }
}

/** One heartbeat, "lub-dub", for when someone is close to passing out. */
export function heartbeat(o: Out, t: number, strength: number): void {
  tone(o, t, 62, 0.14, 0.34 * strength, { to: 38 });
  tone(o, t + 0.22, 55, 0.12, 0.24 * strength, { to: 35 });
}

// ------------------------------------------------------------------ the room

/** A tiny crackle from the candle. */
export function crackle(o: Out, t: number): void {
  burst(o, t, rand(3000, 6000), rand(0.006, 0.02), rand(0.05, 0.14), { type: 'highpass' });
}

/** A glass being put down somewhere across the bar. */
export function farClink(o: Out, t: number): void {
  const f = rand(2300, 3200);
  tone(o, t, f, 0.35, 0.05);
  tone(o, t, f * 1.5, 0.2, 0.03);
}

/**
 * The murmur of people talking: three bands of noise that swell and fade at their own slow pace. Returns the
 * nodes to stop when the ambience goes quiet.
 */
export function murmur(ac: BaseAudioContext, dest: AudioNode, noise: AudioBuffer): { stop(): void } {
  const stoppers: Array<() => void> = [];
  for (const [freq, q, level, rate] of [[320, 0.7, 0.55, 0.11], [760, 0.8, 0.4, 0.17], [1500, 1, 0.22, 0.07]] as const) {
    const src = ac.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ac.createGain();
    g.gain.value = level * 0.5;
    const lfo = ac.createOscillator();
    lfo.frequency.value = rate;
    const depth = ac.createGain();
    depth.gain.value = level * 0.4;
    lfo.connect(depth).connect(g.gain);
    src.connect(f).connect(g).connect(dest);
    src.start();
    lfo.start();
    stoppers.push(() => {
      src.stop();
      lfo.stop();
    });
  }
  return { stop: () => stoppers.forEach((s) => s()) };
}
