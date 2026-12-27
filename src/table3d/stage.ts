/**
 * Puts the 3D table on the page. The three.js code (a couple of megabytes) is only fetched when a
 * game starts. Until it is ready, and if the browser cannot do 3D or the player turns it off, the page
 * simply shows the same table in 2D. The screen is redrawn from scratch often, so the canvas lives
 * here and is moved into each new page rather than rebuilt.
 */
import type { CardCategory, CardName, MatchView, PlayerId } from '../engine/types';
import type { CheerState } from '../net/cheer';
import type { EmoteMood, EmoteSlot } from '../net/emotes';
import type { FeedEntry, Shot } from '../ui/text';
import { reducedMotion } from '../ui/motion';
import { eventsOf, snapshotOf } from './layout';
import type { Pickers, TableLabels, TableScene } from './scene';

const KEY = 'dal-3d';

type State = 'idle' | 'loading' | 'ready' | 'failed';

let state: State = 'idle';
let element: HTMLElement | null = null;
let toasts: HTMLElement | null = null;
let bubbles: HTMLElement | null = null;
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
  bubbles = null;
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
  bubbles = null;
  state = 'failed';
  onChange?.();
}

/** A short caption for a card that was just played. The feed on the page says the same in words, so this is only for show. */
function toast(text: string, category: CardCategory, side: 'me' | 'opp'): void {
  show(text, category, side, 2600);
}

/**
 * How one of your own Read, Double Agent or Fortune calls turned out. Only ever called for the person who made it,
 * and it is longer on screen than a card caption because it is a sentence to read. Does nothing without the 3D table;
 * the call is listed beside your dice either way.
 */
export function announceCall(text: string, tone: 'hit' | 'miss' | 'blocked'): void {
  show(text, `call ${tone}`, 'me', 4200);
}

function show(text: string, classes: string, side: 'me' | 'opp', ms: number): void {
  if (!toasts) return;
  const t = document.createElement('div');
  t.className = `toast ${classes} ${side}`;
  t.textContent = text;
  toasts.append(t);
  while (toasts.children.length > 3) toasts.firstElementChild?.remove();
  // Drawn with the animation call rather than a style rule: the page is rebuilt often and moves this element every time,
  // which would start a style animation over from the beginning.
  if (reducedMotion() || typeof t.animate !== 'function') {
    window.setTimeout(() => t.remove(), ms);
    return;
  }
  const side_ = side === 'me' ? 1 : -1;
  const lead = 0.15 * (2600 / ms);
  t.animate(
    [
      { opacity: 0, transform: `translate(${side_ * -1.6}rem, -.9rem) scale(.78)` },
      { opacity: 1, transform: `translate(0, .15rem) scale(1.08)`, offset: lead * 0.6 },
      { opacity: 1, transform: 'none', offset: lead },
      { opacity: 1, transform: 'none', offset: 1 - 0.18 * (2600 / ms) },
      { opacity: 0, transform: 'translateY(-.5rem) scale(.96)' },
    ],
    { duration: ms, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => t.remove();
  t.animate(
    [{ boxShadow: '0 3px 0 rgba(0,0,0,.4), 0 0 0 0 var(--cat, #7a58a8)' }, { boxShadow: '0 3px 0 rgba(0,0,0,.4), 0 0 0 .7rem transparent' }],
    { duration: 700, easing: 'ease-out', delay: 120 },
  );
}

// ---- gestures

let emoteEnded: ((side: 'me' | 'opp', n: number) => void) | null = null;
let hideTheirs = false;

/** Called when a gesture is no longer being shown on the table: it ran its time, was lowered, or the game needed the hands. */
export function whenEmoteEnds(callback: (side: 'me' | 'opp', n: number) => void): void {
  emoteEnded = callback;
}

/** Hides the other player's gestures, for someone who would rather not see them. Their own are always shown. */
export function hideTheirEmotes(hide: boolean): void {
  hideTheirs = hide;
}

/** True once the 3D table is up, which is where gestures are shown. */
export function stageReady(): boolean {
  return state === 'ready' && scene !== null;
}

/** True when neither of your hands is busy with the game, so a gesture with the hands can be made. */
export function handsFree(): boolean {
  return scene?.handsFree() ?? false;
}

let beat: ((which: 'flick' | 'clink' | 'sip', side: 'me' | 'opp') => void) | null = null;
let toastLost: ((side: 'me' | 'opp', n: number) => void) | null = null;

/** Called at the moments that have a sound: the lighter's click, the glasses touching, a sip. */
export function whenBeat(callback: (which: 'flick' | 'clink' | 'sip', side: 'me' | 'opp') => void): void {
  beat = callback;
}

/** Called when a raised glass was put down because the game needed the hand. The page takes the offer back. */
export function whenToastLost(callback: (side: 'me' | 'opp', n: number) => void): void {
  toastLost = callback;
}

/** True when your main hand is free to hold a glass. */
export function mainHandFree(): boolean {
  return scene?.mainFree() ?? false;
}

/** The words of a body gesture, or "Cheers!", in a bubble by the player who said them. They last as long as the gesture does. */
function bubble(side: 'me' | 'opp', text: string, mood: EmoteMood, ms: number): void {
  if (!bubbles || !text) return;
  // One bubble a side: a new one replaces the old.
  for (const old of Array.from(bubbles.querySelectorAll(`.bubble.${side}`))) old.remove();
  const b = document.createElement('div');
  b.className = `bubble ${side} ${mood}`;
  b.textContent = text;
  bubbles.append(b);
  if (reducedMotion() || typeof b.animate !== 'function') {
    window.setTimeout(() => b.remove(), ms);
    return;
  }
  const grow = Math.min(0.2, 260 / ms);
  const shrink = Math.min(0.2, 300 / ms);
  b.animate(
    [
      { opacity: 0, transform: 'translateY(.8rem) scale(.6)' },
      { opacity: 1, transform: 'translateY(-.15rem) scale(1.12)', offset: grow * 0.7 },
      { opacity: 1, transform: 'none', offset: grow },
      { opacity: 1, transform: 'none', offset: 1 - shrink },
      { opacity: 0, transform: 'translateY(-.6rem) scale(.9)' },
    ],
    { duration: ms, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => b.remove();
}

async function load(): Promise<void> {
  state = 'loading';
  const el = document.createElement('div');
  el.className = 'stage';
  el.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  const box = document.createElement('div');
  box.className = 'toasts';
  const talk = document.createElement('div');
  talk.className = 'bubbles';
  el.append(canvas, box, talk);
  element = el;
  toasts = box;
  bubbles = talk;
  try {
    const { createTable } = await import('./scene');
    const made = await createTable(canvas, {
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      onLost: fail,
      onToast: toast,
      onBubble: bubble,
      onBeat: (which, side) => beat?.(which, side),
      onToastLost: (side, n) => queueMicrotask(() => toastLost?.(side, n)),
      // Told after the current redraw, never in the middle of one, because the page redraws when it hears this.
      onEmoteEnd: (side, n) => queueMicrotask(() => emoteEnded?.(side, n)),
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
  /** The gesture each seat is making, by seat. */
  emotes: [EmoteSlot | null, EmoteSlot | null];
  /** The toast going on, if any. */
  cheer: CheerState | null;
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
    emotes: { me: input.emotes[input.you], opp: hideTheirs ? null : input.emotes[input.you === 0 ? 1 : 0] },
    cheer: input.cheer ? { n: input.cheer.n, from: input.cheer.from === input.you ? 'me' : 'opp', phase: input.cheer.phase } : null,
  });
  return element;
}

/** Remembers where a card was clicked, so it can fly from there when it is played. */
export function noteCardOrigin(card: CardName, from: Element | null): void {
  if (!scene || !from) return;
  const r = from.getBoundingClientRect();
  scene.noteCardOrigin(card, r.left + r.width / 2, r.top + r.height / 2);
}
