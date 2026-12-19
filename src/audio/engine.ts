/**
 * The sound system: one Web Audio context with three buses (music, effects, ambience) under a master
 * volume. Nothing plays until the person clicks or presses a key, because browsers do not allow it sooner, and
 * the whole thing sleeps while the tab is hidden. Choices are kept in this browser only.
 */
import type { Cue, ScheduledCue } from './cues';
import { BAR_SECONDS, BEAT_SECONDS, barNotes } from './music';
import {
  CHANNELS,
  channelGain,
  clamp01,
  masterGain,
  parseSettings,
  serializeSettings,
  silent,
  type Channel,
  type MuteKey,
  type Slider,
  type SoundSettings,
} from './settings';
import { crackle, farClink, heartbeat, makeNoise, murmur, musicNote, playRecipe, type Out } from './synth';

const KEY = 'dal-sound';
/** How far a sound sits to one side when it happens on that side of the table. */
const PAN = 0.35;
/** How far the music is held back from the other channels at the same slider position. */
const MUSIC_TRIM = 0.6;
/** Cues further ahead than this are dropped, so a stuck page cannot pile up sound. */
const MAX_AHEAD = 8;

type Listener = () => void;

class SoundSystem {
  private s: SoundSettings;
  private ac: AudioContext | null = null;
  private master!: GainNode;
  private bus = {} as Record<Channel, GainNode>;
  private noise!: AudioBuffer;
  private vibes!: GainNode;
  private listeners = new Set<Listener>();

  private musicTimer: ReturnType<typeof setInterval> | undefined;
  private nextBar = 0;
  private barIndex = 0;
  private tension = 0;

  private ambient: { stop(): void } | null = null;
  private roomTimers: Array<ReturnType<typeof setTimeout>> = [];

  constructor() {
    this.s = parseSettings(read(), prefersCalm());
  }

  get settings(): SoundSettings {
    return this.s;
  }

  /** True once the browser has let us make noise. */
  get ready(): boolean {
    return this.ac !== null && this.ac.state !== 'closed';
  }

  /** Call from a click or key press. The first call builds the audio graph, later ones wake it if it fell asleep. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ac) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.build(new Ctor({ latencyHint: 'interactive' }));
      } catch {
        this.ac = null;
        return;
      }
    }
    void this.ac?.resume().then(() => this.sync()).catch(() => undefined);
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setVolume(k: Slider, v: number): void {
    this.s.volume[k] = clamp01(v);
    this.changed();
  }

  setMuted(k: MuteKey, on: boolean): void {
    this.s.muted[k] = on;
    this.changed();
  }

  /** 0 to 1: how close someone is to passing out. A slow heartbeat comes in under the music. */
  setTension(t: number): void {
    this.tension = clamp01(t);
  }

  /** Plays what the table asked for, each after its own delay. */
  playAll(cues: ScheduledCue[]): void {
    for (const c of cues) this.play(c.cue, c.delay, c.side);
  }

  play(cue: Cue, delay = 0, side?: 'me' | 'opp'): void {
    const ac = this.ac;
    if (!ac || ac.state !== 'running' || delay > MAX_AHEAD) return;
    if (channelGain(this.s, 'effects') === 0 || masterGain(this.s) === 0) return;
    let dest: AudioNode = this.bus.effects;
    if (side) {
      const pan = ac.createStereoPanner();
      pan.pan.value = side === 'me' ? PAN : -PAN;
      pan.connect(this.bus.effects);
      dest = pan;
    }
    playRecipe(cue, { ac, dest, noise: this.noise }, ac.currentTime + Math.max(0, delay) + 0.01);
  }

  // ---------------------------------------------------------------- inside

  private build(ac: AudioContext): void {
    this.ac = ac;
    this.noise = makeNoise(ac);
    const compressor = ac.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 20;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.2;
    this.master = ac.createGain();
    this.master.gain.value = 0;
    this.master.connect(compressor).connect(ac.destination);
    for (const c of CHANNELS) {
      this.bus[c] = ac.createGain();
      this.bus[c].gain.value = 0;
      this.bus[c].connect(this.master);
    }
    // The vibraphone has a gentle tremolo, as the real one does with its motor.
    this.vibes = ac.createGain();
    this.vibes.gain.value = 0.8;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 4.6;
    const depth = ac.createGain();
    depth.gain.value = 0.22;
    lfo.connect(depth).connect(this.vibes.gain);
    lfo.start();
    this.vibes.connect(this.bus.music);
    this.applyGains(true);
    this.sync();
  }

  private changed(): void {
    try {
      localStorage.setItem(KEY, serializeSettings(this.s));
    } catch {
      // Not saved: the choice lasts until the page is closed.
    }
    this.applyGains(false);
    this.sync();
    this.listeners.forEach((fn) => fn());
  }

  private applyGains(instant: boolean): void {
    const ac = this.ac;
    if (!ac) return;
    const t = ac.currentTime;
    const set = (g: GainNode, v: number) => (instant ? (g.gain.value = v) : g.gain.setTargetAtTime(v, t, 0.04));
    set(this.master, masterGain(this.s));
    // The music sits under the effects, so a card or a glass is never lost in it.
    for (const c of CHANNELS) set(this.bus[c], channelGain(this.s, c) * (c === 'music' ? MUSIC_TRIM : 1));
  }

  /** Starts or stops the music and the room to match what can be heard. */
  private sync(): void {
    const ac = this.ac;
    if (!ac || ac.state !== 'running') return;
    const quiet = silent(this.s);
    if (!quiet && channelGain(this.s, 'music') > 0) this.startMusic();
    else this.stopMusic();
    if (!quiet && channelGain(this.s, 'ambience') > 0) this.startRoom();
    else this.stopRoom();
  }

  private out(dest: AudioNode): Out {
    return { ac: this.ac as AudioContext, dest, noise: this.noise };
  }

  private startMusic(): void {
    const ac = this.ac;
    if (!ac || this.musicTimer) return;
    this.nextBar = ac.currentTime + 0.2;
    this.barIndex = 0;
    this.musicTimer = setInterval(() => this.scheduleMusic(), 150);
    this.scheduleMusic();
  }

  private scheduleMusic(): void {
    const ac = this.ac;
    if (!ac) return;
    while (this.nextBar < ac.currentTime + 0.7) {
      const o = this.out(this.bus.music);
      for (const n of barNotes(this.barIndex)) musicNote(o, n, this.nextBar, this.vibes);
      // The heartbeat, one "lub-dub" a beat, grows with the tension.
      if (this.tension > 0.01) for (let b = 0; b < 4; b++) heartbeat(o, this.nextBar + b * BEAT_SECONDS, this.tension * 0.8);
      this.nextBar += BAR_SECONDS;
      this.barIndex++;
    }
  }

  private stopMusic(): void {
    clearInterval(this.musicTimer);
    this.musicTimer = undefined;
  }

  private startRoom(): void {
    const ac = this.ac;
    if (!ac || this.ambient) return;
    this.ambient = murmur(ac, this.bus.ambience, this.noise);
    const again = (min: number, max: number, act: (t: number) => void): void => {
      const timer = setTimeout(() => {
        this.roomTimers = this.roomTimers.filter((x) => x !== timer);
        if (!this.ambient || !this.ac) return;
        act(this.ac.currentTime + 0.01);
        again(min, max, act);
      }, (min + Math.random() * (max - min)) * 1000);
      this.roomTimers.push(timer);
    };
    again(0.25, 1.3, (t) => crackle(this.out(this.bus.ambience), t));
    again(7, 16, (t) => farClink(this.out(this.bus.ambience), t));
  }

  private stopRoom(): void {
    this.ambient?.stop();
    this.ambient = null;
    this.roomTimers.forEach(clearTimeout);
    this.roomTimers = [];
  }

  /** Called when the tab is shown or hidden. A hidden tab makes no sound. */
  visibility(visible: boolean): void {
    const ac = this.ac;
    if (!ac) return;
    if (visible) void ac.resume().then(() => this.sync()).catch(() => undefined);
    else {
      this.stopMusic();
      this.stopRoom();
      void ac.suspend().catch(() => undefined);
    }
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function prefersCalm(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const sound = new SoundSystem();

/**
 * Wakes the sound on the first click or key press anywhere, ticks on every button, and sleeps with the tab.
 * Call once when the page starts.
 */
export function installSound(): void {
  const wake = () => sound.unlock();
  document.addEventListener('pointerdown', wake, { capture: true });
  document.addEventListener('keydown', wake, { capture: true });
  document.addEventListener(
    'click',
    (e) => {
      const t = e.target instanceof Element ? e.target.closest('button') : null;
      if (t && !t.disabled && !t.closest('[data-quiet]')) sound.play('click');
    },
    { capture: true },
  );
  document.addEventListener('visibilitychange', () => sound.visibility(!document.hidden));
}
