/**
 * Puts the 3D table on the page. The three.js code (a couple of megabytes) is only fetched when a
 * game starts, and if the browser cannot do 3D, or the player turns it off, the page simply shows
 * the same table in 2D. The screen is redrawn from scratch often, so the canvas lives here and is
 * moved into each new page rather than rebuilt.
 */
import type { MatchView } from '../engine/types';
import { snapshotOf, type TableSnapshot } from './layout';
import type { TableLabels, TableScene } from './scene';

const KEY = 'dal-3d';

type State = 'idle' | 'loading' | 'ready' | 'failed';

let state: State = 'idle';
let element: HTMLElement | null = null;
let scene: TableScene | null = null;
let observer: ResizeObserver | null = null;
let pending: { snap: TableSnapshot; labels: TableLabels } | null = null;
let onBroken: (() => void) | null = null;

/** Asks the page to redraw when 3D turns out not to work, so the button can say so. */
export function whenTable3dBreaks(callback: () => void): void {
  onBroken = callback;
}

/** The player's choice, kept in this browser only. On unless they turned it off. */
export function table3dEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

/** True once this browser has shown it cannot do 3D (no WebGL, or the context was lost). */
export function table3dBroken(): boolean {
  return state === 'failed';
}

export function setTable3d(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Not saved. The choice lasts until the page is closed.
  }
  if (!on) releaseStage();
  else if (state === 'failed') state = 'idle';
}

/** Frees the graphics memory, for example when going back to the lobby. */
export function releaseStage(): void {
  scene?.dispose();
  scene = null;
  observer?.disconnect();
  observer = null;
  element?.remove();
  element = null;
  pending = null;
  if (state !== 'failed') state = 'idle';
}

function fail(): void {
  scene?.dispose();
  scene = null;
  observer?.disconnect();
  observer = null;
  element?.remove();
  element = null;
  state = 'failed';
  onBroken?.();
}

async function load(): Promise<void> {
  state = 'loading';
  const el = document.createElement('div');
  el.className = 'stage';
  el.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  el.append(canvas);
  element = el;
  try {
    const { createTable } = await import('./scene');
    const made = await createTable(canvas, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onLost: fail,
    });
    if (element !== el) {
      // Released while loading.
      made?.dispose();
      return;
    }
    if (!made) return fail();
    scene = made;
    state = 'ready';
    observer = new ResizeObserver(() => scene?.resize());
    observer.observe(el);
    if (pending) scene.update(pending.snap, pending.labels);
  } catch {
    if (element === el) fail();
  }
}

/**
 * The element to put on the page for this view, or null when 3D is off or not possible here.
 * It is drawn only from what `view` already lets the player see.
 */
export function stageFor(view: MatchView, labels: TableLabels): HTMLElement | null {
  if (!table3dEnabled() || state === 'failed') return null;
  pending = { snap: snapshotOf(view), labels };
  if (state === 'idle') void load();
  else if (state === 'ready') scene?.update(pending.snap, pending.labels);
  return element;
}
