/**
 * Puts the 3D table on the page. The three.js code (a couple of megabytes) is only fetched when a
 * game starts. Until it is ready, and if the browser cannot do 3D or the player turns it off, the page
 * simply shows the same table in 2D. The screen is redrawn from scratch often, so the canvas lives
 * here and is moved into each new page rather than rebuilt.
 */
import type { CardCategory, CardName, MatchView, PlayerId } from '../engine/types';
import type { FeedEntry, Shot } from '../ui/text';
import { eventsOf, snapshotOf } from './layout';
import type { Pickers, TableLabels, TableScene } from './scene';

const KEY = 'dal-3d';

type State = 'idle' | 'loading' | 'ready' | 'failed';

let state: State = 'idle';
let element: HTMLElement | null = null;
let toasts: HTMLElement | null = null;
let scene: TableScene | null = null;
let observer: ResizeObserver | null = null;
let onChange: (() => void) | null = null;

/** Asks the page to redraw when 3D becomes ready or turns out not to work, so it can switch tables. */
export function whenTable3dChanges(callback: () => void): void {
  onChange = callback;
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
  toasts = null;
  if (state !== 'failed') state = 'idle';
}

function fail(): void {
  scene?.dispose();
  scene = null;
  observer?.disconnect();
  observer = null;
  element?.remove();
  element = null;
  toasts = null;
  state = 'failed';
  onChange?.();
}

/** A short caption for a card that was just played. The feed on the page says the same in words, so this is only for show. */
function toast(text: string, category: CardCategory, side: 'me' | 'opp'): void {
  if (!toasts) return;
  const t = document.createElement('div');
  t.className = `toast ${category} ${side}`;
  t.textContent = text;
  toasts.append(t);
  while (toasts.children.length > 3) toasts.firstElementChild?.remove();
  window.setTimeout(() => t.remove(), 2600);
}

async function load(): Promise<void> {
  state = 'loading';
  const el = document.createElement('div');
  el.className = 'stage';
  el.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  const box = document.createElement('div');
  box.className = 'toasts';
  el.append(canvas, box);
  element = el;
  toasts = box;
  try {
    const { createTable } = await import('./scene');
    const made = await createTable(canvas, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onLost: fail,
      onToast: toast,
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
    onChange?.();
  } catch {
    if (element === el) fail();
  }
}

export interface StageInput {
  view: MatchView;
  labels: TableLabels;
  /** Your seat, to tell your plays from theirs. */
  you: PlayerId;
  feed: FeedEntry[];
  shot: Shot | null;
  /** Milliseconds since the shot began, or null once it is over. */
  shotElapsed: number | null;
  pickers: Pickers;
}

/**
 * The element to put on the page for this view, or null while 3D is loading, off, or not possible here.
 * It is drawn only from what `view` and the public feed already let the player see.
 */
export function stageFor(input: StageInput): HTMLElement | null {
  if (!table3dEnabled() || state === 'failed') return null;
  if (state === 'idle') {
    void load();
    return null;
  }
  if (state !== 'ready' || !scene) return null;
  scene.update({
    snap: snapshotOf(input.view),
    labels: input.labels,
    events: eventsOf(input.feed, input.you, input.shot, input.shotElapsed),
    pickers: input.pickers,
  });
  return element;
}

/** Remembers where a card was clicked, so it can fly from there when it is played. */
export function noteCardOrigin(card: CardName, from: Element | null): void {
  if (!scene || !from) return;
  const r = from.getBoundingClientRect();
  scene.noteCardOrigin(card, r.left + r.width / 2, r.top + r.height / 2);
}
