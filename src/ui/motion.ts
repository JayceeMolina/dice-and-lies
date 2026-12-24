/**
 * Movement for the page around the 3D table.
 *
 * The screen is rebuilt from scratch on every redraw, so a CSS transition never gets the chance to run: the
 * element that was there a moment ago is gone. This keeps a short memory of what was on the page (by a
 * `data-key` that stays the same for the same thing) and, after each redraw, plays only what is new:
 *
 *   data-key     the identity of a thing. Same key as last time means "the same card, die, glass".
 *   data-enter   how it arrives when its key is new: deal, rise, pop or drop.
 *   data-flip    if it moved on the page since last time, it slides from the old place to the new one.
 *   data-val     a value to compare. When it changes, `data-bump` says how: lift, bump, tumble, tip, roll, turn, shake, soft.
 *   data-exit    if it is gone after the redraw, a copy of it fades away where it was (a card that was played).
 *   data-fx      win or lose: confetti or a red pulse after `data-delay` milliseconds, once.
 *
 * It only moves things and never changes what the page says or does. With reduced motion every function does nothing.
 * Everything is drawn with the browser's own animation call and plain elements. Nothing is fetched, and no text from
 * outside is ever put in as markup.
 */

export const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The soft overshoot the whole page uses for things that settle into place. */
const SETTLE = 'cubic-bezier(.2, 1.1, .3, 1)';
const SMOOTH = 'cubic-bezier(.2, .8, .2, 1)';

/** A thing further than this from where it was moved because the layout changed, not because it travelled. */
export const FLIP_MAX_PX = 480;
/** Smaller than this is not worth moving. */
export const FLIP_MIN_PX = 2;

interface Seen {
  x: number;
  y: number;
  val: string | null;
  /** A copy, kept only for things that fade away when they are gone. */
  ghost: HTMLElement | null;
  rect: { left: number; top: number; width: number; height: number } | null;
}

export interface MotionBefore {
  seen: Map<string, Seen>;
  scene: string;
}

/** Where an element is in the document, without any transform on it (a hover lift is not a move). */
function layoutXY(el: HTMLElement): { x: number; y: number } {
  let x = 0;
  let y = 0;
  let n: HTMLElement | null = el;
  while (n) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

/** Looks at what is on the page now. Call it just before the page is rebuilt. */
export function captureMotion(root: HTMLElement): MotionBefore {
  const seen = new Map<string, Seen>();
  if (!reducedMotion()) {
    root.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => {
      const key = el.dataset.key as string;
      const { x, y } = layoutXY(el);
      let ghost: HTMLElement | null = null;
      let rect: Seen['rect'] = null;
      if (el.dataset.exit) {
        const r = el.getBoundingClientRect();
        rect = { left: r.left, top: r.top, width: r.width, height: r.height };
        ghost = el.cloneNode(true) as HTMLElement;
      }
      seen.set(key, { x, y, val: el.dataset.val ?? null, ghost, rect });
    });
  }
  return { seen, scene: root.dataset.scene ?? '' };
}

// ------------------------------------------------------------------ pure pieces (tested)

/** What a number looks like on the way to its final value, as a spinning counter: never the final one until the end. */
export function tumbleValues(final: number, steps: number, seed: number): number[] {
  const out: number[] = [];
  let s = (seed >>> 0) || 1;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  let last = final;
  for (let i = 0; i < steps - 1; i++) {
    let v = Math.max(1, final - 7 + Math.floor(next() * 15));
    if (v === final || v === last) v = v + 1 === final ? v + 2 : v + 1;
    out.push(v);
    last = v;
  }
  out.push(final);
  return out;
}

/** The move that puts an element back where it was: from the old place to the new one. Null if it did not move enough. */
export function flipDelta(prev: { x: number; y: number }, now: { x: number; y: number }): { dx: number; dy: number } | null {
  const dx = prev.x - now.x;
  const dy = prev.y - now.y;
  const far = Math.abs(dx) > FLIP_MAX_PX || Math.abs(dy) > FLIP_MAX_PX;
  const near = Math.abs(dx) < FLIP_MIN_PX && Math.abs(dy) < FLIP_MIN_PX;
  return far || near ? null : { dx, dy };
}

/** Delay in ms for the nth thing of a group arriving together: quick, and never more than about a second in all. */
export function staggerMs(index: number, step = 70, cap = 900): number {
  return Math.min(cap, Math.max(0, index) * step);
}

// ------------------------------------------------------------------ playing

type Kf = Keyframe[];

function run(el: Element, frames: Kf, ms: number, opts: KeyframeAnimationOptions = {}): void {
  if (typeof el.animate !== 'function') return;
  el.animate(frames, { duration: ms, easing: SMOOTH, ...opts });
}

function enter(el: HTMLElement, kind: string, delay: number): void {
  const o = { delay, fill: 'backwards' as FillMode };
  switch (kind) {
    case 'deal':
      run(el, [{ opacity: 0, transform: 'translate(-2.5rem, -2rem) rotate(-9deg) scale(.82)' }, { opacity: 1, transform: 'none' }], 420, { ...o, easing: SETTLE });
      break;
    case 'rise':
      run(el, [{ opacity: 0, transform: 'translateY(.7rem)' }, { opacity: 1, transform: 'none' }], 320, o);
      break;
    case 'pop':
      run(el, [{ opacity: 0, transform: 'scale(.55)' }, { opacity: 1, transform: 'none' }], 300, { ...o, easing: SETTLE });
      break;
    case 'drop':
      el.style.transformOrigin = '50% 0';
      run(el, [{ opacity: 0, transform: 'translateY(-.6rem) scaleY(.92)' }, { opacity: 1, transform: 'none' }], 240, o);
      break;
  }
}

function tumble(el: HTMLElement): void {
  const final = Number(el.textContent);
  if (!Number.isFinite(final)) return;
  const shown = tumbleValues(final, 9, final * 7919 + Date.now());
  let i = 0;
  const id = window.setInterval(() => {
    if (!el.isConnected || i >= shown.length) {
      window.clearInterval(id);
      el.textContent = String(final);
      return;
    }
    el.textContent = String(shown[i++]);
    if (i === shown.length) {
      window.clearInterval(id);
      run(el, [{ transform: 'scale(1.45)', filter: 'brightness(1.4)' }, { transform: 'scale(1)', filter: 'none' }], 380, { easing: SETTLE });
    }
  }, 55);
}

function change(el: HTMLElement, kind: string, prev: string, now: string): void {
  switch (kind) {
    case 'lift':
      // A card picked up or put back. The resting position is already in the page's own style.
      if (now === 'sel') run(el, [{ transform: 'translateY(0)' }, { transform: 'translateY(-1.35rem)', offset: 0.55 }, { transform: 'translateY(-12px)' }], 260, { easing: SMOOTH });
      else run(el, [{ transform: 'translateY(-12px)' }, { transform: 'translateY(3px)', offset: 0.6 }, { transform: 'none' }], 220);
      break;
    case 'bump':
      run(el, [{ transform: 'scale(1)' }, { transform: 'scale(1.35)', filter: 'brightness(1.35)', offset: 0.4 }, { transform: 'scale(1)' }], 320);
      break;
    case 'tumble':
      tumble(el);
      break;
    case 'tip':
      // A glass that was just drunk: it hops, falls over and lies empty.
      if (now === 'gone' && prev !== 'gone') {
        el.style.transformOrigin = '50% 90%';
        run(el, [{ transform: 'translateY(-6px) rotate(0)' }, { transform: 'translateY(-14px) rotate(-8deg)', offset: 0.3 }, { transform: 'translateY(2px) rotate(-82deg)', offset: 0.7 }, { transform: 'none' }], 640);
      }
      break;
    case 'roll':
      run(el, [{ transform: 'translateY(0) rotate(0) scale(1)' }, { transform: 'translateY(-.9rem) rotate(200deg) scale(1.12)', offset: 0.4 }, { transform: 'translateY(0) rotate(360deg) scale(1)', offset: 0.75 }, { transform: 'translateY(-.2rem) rotate(380deg)', offset: 0.88 }, { transform: 'none' }], 560);
      break;
    case 'turn':
      run(el, [{ transform: 'translateY(-5px) scale(1.012)', filter: 'brightness(1.28)' }, { transform: 'none', filter: 'none' }], 520);
      break;
    case 'shake':
      run(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-7px)', offset: 0.15 }, { transform: 'translateX(6px)', offset: 0.35 }, { transform: 'translateX(-4px)', offset: 0.55 }, { transform: 'translateX(2px)', offset: 0.75 }, { transform: 'none' }], 420, { easing: 'linear' });
      break;
    case 'soft':
      run(el, [{ opacity: 0.35, transform: 'translateY(.4rem)' }, { opacity: 1, transform: 'none' }], 260);
      break;
    case 'slide':
      run(el, [{ opacity: 0, transform: 'translateY(-.5rem)' }, { opacity: 1, transform: 'none' }], 300);
      break;
  }
}

/** A copy of something that was just played fades up and away from where it lay. */
function leave(prev: Seen): void {
  if (!prev.ghost || !prev.rect) return;
  const g = prev.ghost;
  g.classList.remove('sel');
  g.classList.add('ghost');
  g.removeAttribute('data-key');
  g.setAttribute('aria-hidden', 'true');
  g.setAttribute('tabindex', '-1');
  g.style.cssText = `position:fixed;left:${prev.rect.left}px;top:${prev.rect.top}px;width:${prev.rect.width}px;height:${prev.rect.height}px;margin:0;transform:none;pointer-events:none;z-index:20;`;
  document.body.append(g);
  if (typeof g.animate !== 'function') return g.remove();
  const a = g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-2.6rem) scale(.78) rotate(-4deg)' }], { duration: 300, easing: 'cubic-bezier(.4, 0, .9, .6)', fill: 'forwards' });
  a.onfinish = () => g.remove();
}

const CONFETTI = ['#f2a33a', '#e8456b', '#5ad1b0', '#a78bfa', '#f6ecd2', '#8ee36b'];

/** Square bits of paper, the same chunky look as the rest of the page, thrown up from the middle and falling. */
function confetti(): void {
  const layer = document.createElement('div');
  layer.className = 'confetti';
  layer.setAttribute('aria-hidden', 'true');
  const count = 54;
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('i');
    const size = 6 + Math.floor(Math.random() * 3) * 3;
    bit.style.cssText = `width:${size}px;height:${size}px;background:${CONFETTI[i % CONFETTI.length]};`;
    layer.append(bit);
    const dir = (Math.random() - 0.5) * 2;
    const rise = 140 + Math.random() * 260;
    const spin = (Math.random() - 0.5) * 900;
    const drift = dir * (140 + Math.random() * 260);
    const fall = window.innerHeight * (0.45 + Math.random() * 0.5);
    const life = 1700 + Math.random() * 1100;
    if (typeof bit.animate !== 'function') continue;
    bit.animate(
      [
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 1 },
        { transform: `translate(${drift * 0.5}px, ${-rise}px) rotate(${spin * 0.5}deg)`, opacity: 1, offset: 0.3, easing: 'cubic-bezier(.5, 0, 1, .6)' },
        { transform: `translate(${drift}px, ${fall}px) rotate(${spin}deg)`, opacity: 0.9 },
      ],
      { duration: life, easing: 'cubic-bezier(.1, .7, .3, 1)', fill: 'forwards', delay: Math.random() * 160 },
    );
  }
  document.body.append(layer);
  window.setTimeout(() => layer.remove(), 3400);
}

/** The screen goes briefly red at the edges, like the room tilting. */
function sting(): void {
  const veil = document.createElement('div');
  veil.className = 'sting';
  veil.setAttribute('aria-hidden', 'true');
  document.body.append(veil);
  if (typeof veil.animate !== 'function') return veil.remove();
  const a = veil.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], { duration: 1300, easing: 'ease-out' });
  a.onfinish = () => veil.remove();
}

/** Plays what is new since `before`. Call it right after the page was rebuilt (and the scroll was put back). */
export function playMotion(root: HTMLElement, before: MotionBefore, scene: string): void {
  const sameScene = before.scene === scene;
  root.dataset.scene = scene;
  if (reducedMotion()) return;
  const first = before.seen.size === 0;
  const counts = new Map<string, number>();
  const present = new Set<string>();

  root.querySelectorAll<HTMLElement>('[data-key]').forEach((el) => {
    const key = el.dataset.key as string;
    present.add(key);
    const prev = before.seen.get(key);
    if (!prev) {
      const kind = el.dataset.enter;
      // A whole new screen fades in as one piece. Only a hand being dealt is worth animating card by card.
      if (kind && (!first || kind === 'deal')) {
        const group = el.dataset.group ?? kind;
        const n = counts.get(group) ?? 0;
        counts.set(group, n + 1);
        enter(el, kind, staggerMs(n));
      }
      return;
    }
    if (el.dataset.flip !== undefined) {
      const d = flipDelta(prev, layoutXY(el));
      if (d) run(el, [{ transform: `translate(${d.dx}px, ${d.dy}px)` }, { transform: 'none' }], 300, { easing: SMOOTH });
    }
    const val = el.dataset.val;
    if (val !== undefined && prev.val !== null && prev.val !== val && el.dataset.bump) change(el, el.dataset.bump, prev.val, val);
  });

  if (sameScene) for (const [key, prev] of before.seen) if (prev.ghost && !present.has(key)) leave(prev);

  root.querySelectorAll<HTMLElement>('[data-fx]').forEach((el) => {
    const key = el.dataset.key as string;
    if (before.seen.has(key)) return;
    const wait = Math.max(0, Number(el.dataset.delay) || 0);
    const fx = el.dataset.fx;
    window.setTimeout(() => {
      if (reducedMotion()) return;
      if (fx === 'win') confetti();
      else if (fx === 'lose') sting();
    }, wait);
  });
}

/** A whole screen arriving (the lobby, the table): it rises and fades in once. */
export function screenIn(root: HTMLElement): void {
  if (reducedMotion() || typeof root.animate !== 'function') return;
  root.animate([{ opacity: 0, transform: 'translateY(.9rem)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: SMOOTH });
}
