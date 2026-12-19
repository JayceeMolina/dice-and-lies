/**
 * The lounge-jazz loop, written out as plain data: eight bars of ii-V-I-vi in C, a walking bass, a soft electric piano,
 * a few notes of vibraphone on top and brushed drums with a swung ride. Nothing here makes a sound. It only says
 * which note starts when, so the loop can be checked without a speaker, and the synthesiser plays it.
 */

export const BPM = 88;
export const BEATS_PER_BAR = 4;
export const BARS = 8;
export const BEAT_SECONDS = 60 / BPM;
export const BAR_SECONDS = BEAT_SECONDS * BEATS_PER_BAR;
export const LOOP_SECONDS = BAR_SECONDS * BARS;

export type Voice = 'bass' | 'keys' | 'vibes' | 'ride' | 'hat' | 'kick' | 'brush';

export interface Note {
  voice: Voice;
  /** Seconds after the start of the bar. */
  at: number;
  /** MIDI note number. Unused by the drums. */
  midi: number;
  /** Seconds. */
  length: number;
  /** 0 to 1. */
  vel: number;
}

/** One chord is a change of harmony starting at `beat` (0 to 3) of its bar. */
interface Chord {
  beat: number;
  /** The notes the piano plays, low to high. */
  keys: number[];
}

const CHORDS: Chord[][] = [
  [{ beat: 0, keys: [53, 57, 60, 64] }], // Dm9
  [{ beat: 0, keys: [53, 59, 64] }], // G13
  [{ beat: 0, keys: [52, 59, 62, 67] }], // Cmaj9
  [{ beat: 0, keys: [55, 61, 65] }], // A7 b13
  [{ beat: 0, keys: [53, 57, 60, 64] }], // Dm9
  [{ beat: 0, keys: [53, 59, 64] }], // G13
  [{ beat: 0, keys: [55, 59, 62] }, { beat: 2, keys: [55, 61, 64] }], // Em7, A7
  [{ beat: 0, keys: [53, 57, 60] }, { beat: 2, keys: [53, 59, 62] }], // Dm7, G7
];

/** Four quarter notes a bar. */
const BASS: number[][] = [
  [38, 41, 45, 48],
  [43, 47, 50, 49],
  [48, 52, 55, 57],
  [45, 49, 52, 55],
  [38, 41, 45, 48],
  [43, 47, 50, 49],
  [40, 43, 45, 49],
  [38, 41, 43, 47],
];

/** A short tune on the vibraphone, a few notes a bar, always resting on a note of the chord underneath. */
const TUNE: Array<Array<{ beat: number; midi: number; length: number }>> = [
  [{ beat: 1, midi: 74, length: 1.5 }, { beat: 2.5, midi: 77, length: 0.5 }, { beat: 3, midi: 76, length: 1 }],
  [{ beat: 0, midi: 72, length: 1 }, { beat: 2, midi: 71, length: 1.5 }],
  [{ beat: 0, midi: 76, length: 2 }, { beat: 2.5, midi: 74, length: 0.5 }, { beat: 3, midi: 72, length: 1 }],
  [{ beat: 1, midi: 73, length: 1 }, { beat: 2, midi: 76, length: 1 }, { beat: 3, midi: 79, length: 1 }],
  [{ beat: 0, midi: 77, length: 1.5 }, { beat: 2, midi: 74, length: 1 }, { beat: 3, midi: 72, length: 1 }],
  [{ beat: 1, midi: 71, length: 1 }, { beat: 2.5, midi: 74, length: 0.5 }, { beat: 3, midi: 72, length: 1 }],
  [{ beat: 0, midi: 71, length: 1 }, { beat: 2, midi: 73, length: 1 }, { beat: 3, midi: 76, length: 1 }],
  [{ beat: 0, midi: 74, length: 1.5 }, { beat: 2, midi: 72, length: 1 }, { beat: 3, midi: 71, length: 1 }],
];

/** Off-beat eighth notes land two thirds of the way through the beat, which is what makes it swing. */
export const swing = (beat: number): number => {
  const whole = Math.floor(beat);
  return Math.abs(beat - whole - 0.5) < 1e-9 ? whole + 2 / 3 : beat;
};

const sec = (beat: number): number => swing(beat) * BEAT_SECONDS;

/** Every note of one bar of the loop. `bar` counts up for ever and wraps round the eight bars. */
export function barNotes(bar: number): Note[] {
  const b = ((bar % BARS) + BARS) % BARS;
  const notes: Note[] = [];

  BASS[b].forEach((midi, i) => notes.push({ voice: 'bass', at: sec(i), midi, length: BEAT_SECONDS * 0.92, vel: i === 0 ? 0.9 : 0.75 }));

  const chords = CHORDS[b];
  chords.forEach((chord, ci) => {
    const end = ci + 1 < chords.length ? chords[ci + 1].beat : BEATS_PER_BAR;
    // The piano "comps": a chord on the first beat of the change and a short one on the "and" of two.
    for (const [offset, vel, len] of [[0, 0.7, 1.4], [ci === 0 && chords.length === 1 ? 2.5 : -1, 0.5, 0.7]] as const) {
      const beat = chord.beat + offset;
      if (offset < 0 || beat >= end) continue;
      chord.keys.forEach((midi, i) => notes.push({ voice: 'keys', at: sec(beat) + i * 0.012, midi, length: len * BEAT_SECONDS, vel: vel * (0.9 + i * 0.03) }));
    }
  });

  for (const n of TUNE[b]) notes.push({ voice: 'vibes', at: sec(n.beat), midi: n.midi, length: n.length * BEAT_SECONDS, vel: 0.6 });

  // Ride: "spang-a-lang", on the beat and the swung "and" of two and four.
  for (const beat of [0, 1, 1.5, 2, 3, 3.5]) notes.push({ voice: 'ride', at: sec(beat), midi: 0, length: 0.25, vel: beat % 1 ? 0.35 : 0.5 });
  // The foot hat closes on two and four, a feathered kick on one and three, a brush swish on two and four.
  for (const beat of [1, 3]) {
    notes.push({ voice: 'hat', at: sec(beat), midi: 0, length: 0.06, vel: 0.5 });
    notes.push({ voice: 'brush', at: sec(beat), midi: 0, length: 0.22, vel: 0.45 });
  }
  for (const beat of [0, 2]) notes.push({ voice: 'kick', at: sec(beat), midi: 0, length: 0.2, vel: 0.35 });

  return notes.sort((x, y) => x.at - y.at);
}

/** Frequency of a MIDI note, in hertz. */
export const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/**
 * How tense the music should be, 0 to 1, from the most losses either player has. Tolerance runs out after six, so
 * from the third loss a slow heartbeat creeps in under the jazz.
 */
export function tensionFor(maxLosses: number): number {
  return Math.min(1, Math.max(0, (maxLosses - 2) / 4));
}
