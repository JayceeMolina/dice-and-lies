import type { Cue } from '../audio/cues';

/**
 * Small things a phone can do for a game, each of which quietly does nothing where the browser does not support it:
 * keep the screen from going to sleep (a sleeping phone drops its connection), and a short buzz at the moments that matter.
 */

// ------------------------------------------------------------------ screen

let sentinel: WakeLockSentinel | null = null;
let wanted = false;

async function acquire(): Promise<void> {
  if (!wanted || sentinel || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
  if (typeof navigator === 'undefined' || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!wanted) {
      void lock.release().catch(() => undefined);
      return;
    }
    sentinel = lock;
    lock.addEventListener('release', () => {
      if (sentinel === lock) sentinel = null;
    });
  } catch {
    // Refused (low battery, no permission, not a secure page). The screen just sleeps as it normally would.
    sentinel = null;
  }
}

/**
 * Keeps the screen on while a game is open. Safe to call on every redraw. The browser lets go of the lock whenever
 * the page is hidden, so it is taken again when the page comes back.
 */
export function keepAwake(on: boolean): void {
  if (on === wanted) return;
  wanted = on;
  if (on) void acquire();
  else {
    const lock = sentinel;
    sentinel = null;
    void lock?.release().catch(() => undefined);
  }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => void acquire());

// -------------------------------------------------------------------- buzz

/** Vibration patterns, in milliseconds on and off, for the few sound cues that deserve one. */
export const BUZZES: Partial<Record<Cue, number[]>> = {
  turn: [45],
  knockout: [120, 70, 260],
  lose: [160],
};

/** The pattern for a cue, or null if it does not have one. */
export function buzzFor(cue: Cue): number[] | null {
  return BUZZES[cue] ?? null;
}

/** Ten seconds left on your clock. Two short taps. */
export const LOW_TIME_BUZZ = [60, 70, 60];

/** Vibrates if the phone can. `allowed` is the person's sound setting: no sound effects, no buzzing either. */
export function buzz(pattern: number[], allowed: boolean): void {
  if (!allowed || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some browsers refuse until the page has been tapped. Nothing to do.
  }
}
