import { awaitsAnswer, cheerSentence } from '../net/cheer';
import { EMOTE_GAP_MS, EMOTES, WHEEL, emoteAvailable, emoteSentence, isHeld, needsHands, wheelDef, type EmoteId, type EmoteMood, type WheelId } from '../net/emotes';
import { sound } from '../audio/engine';
import { handsFree, hideTheirEmotes, mainHandFree, stageReady, whenBeat, whenEmoteEnds, whenToastLost } from '../table3d/stage';
import { say } from './announce';
import { h } from './dom';
import { emoteSprite } from './emoteSprites';
import type { GameApi } from './game';

/**
 * The emote button and the wheel it opens. They live outside the main screen, like the guide, so the redraws that happen
 * all the time neither close the wheel nor take the keyboard focus away. Everything is built here with the page's own
 * elements and styles, and emotes only ever change what the other player's table shows.
 */

const HIDE_KEY = 'dal-hide-emotes';

let dock: HTMLElement | undefined;
let launcher: HTMLButtonElement | undefined;
let wheel: HTMLElement | undefined;
let hub: HTMLElement | undefined;
let note: HTMLElement | undefined;
let hideButton: HTMLButtonElement | undefined;
const items = new Map<WheelId, HTMLButtonElement>();
let ask: HTMLElement | undefined;
let askLine: HTMLElement | undefined;
let askButtons: HTMLElement | undefined;
let lastToast = '';

let game: GameApi | null = null;
let redraw: () => void = () => undefined;
let open = false;
let hidden = readHidden();
let lastStart = 0;
let lastHeard: number | null = null;
let refresher: ReturnType<typeof setInterval> | undefined;

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDE_KEY) === 'on';
  } catch {
    return false;
  }
}

export const emotesAreOpen = (): boolean => open;

const MOOD_WORDS: Record<EmoteMood, string> = { taunt: 'a taunt', friendly: 'friendly', neutral: 'neutral' };

/** What the centre of the wheel says about a gesture: its mood, how long it lasts and whether it needs your hands. */
function describe(id: WheelId): string {
  if (id === 'cheer') return 'friendly, raises your next glass to your opponent. They can join in or say not now.';
  const def = wheelDef(id);
  const how = isHeld(id) ? 'stays up until you lower it' : 'plays for a moment';
  const hands = needsHands(id) ? (def.hands.length > 1 ? 'uses both hands' : 'uses your hand') : 'needs no hands';
  return `${MOOD_WORDS[def.mood]}, ${how}, ${hands}.`;
}

function mount(): void {
  if (dock) return;
  launcher = h('button', { class: 'emote-fab', label: 'Emotes' }, emoteSprite('thumbsUp'), h('span', {}, 'Emote'));
  launcher.type = 'button';
  launcher.setAttribute('aria-haspopup', 'dialog');
  launcher.setAttribute('aria-expanded', 'false');
  launcher.addEventListener('click', () => (holding() ? lower() : toggleEmotes()));

  note = h('p', { class: 'emote-note', live: true });
  hub = h('div', { class: 'emote-hub' }, h('strong', {}, 'Emote'), h('span', {}, 'Pick one to show your opponent.'));
  const ring = h('div', { class: 'emote-ring' });
  WHEEL.forEach((id, i) => {
    const def = wheelDef(id);
    const b = h('button', { class: `emote-item ${def.mood}`, data: { id } }, emoteSprite(id), h('span', {}, def.label));
    b.type = 'button';
    b.style.setProperty('--i', String(i));
    b.addEventListener('click', () => choose(id));
    b.addEventListener('focus', () => showHub(id));
    b.addEventListener('pointerenter', () => showHub(id));
    items.set(id, b);
    ring.append(b);
  });
  ring.append(hub);

  hideButton = h('button', { class: 'emote-hide' });
  hideButton.type = 'button';
  hideButton.addEventListener('click', () => {
    hidden = !hidden;
    try {
      localStorage.setItem(HIDE_KEY, hidden ? 'on' : 'off');
    } catch {
      // Not saved. The choice lasts until the page is closed.
    }
    hideTheirEmotes(hidden);
    paintHide();
    redraw();
  });
  const close = h('button', { class: 'emote-close ghost', onclick: () => setOpen(false) }, 'Close');
  close.type = 'button';

  wheel = h(
    'div',
    { class: 'emote-wheel', label: 'Emotes' },
    h('div', { class: 'emote-panel' }, ring, note, h('div', { class: 'emote-foot' }, hideButton, close)),
  );
  wheel.setAttribute('role', 'dialog');
  wheel.setAttribute('aria-modal', 'true');
  wheel.hidden = true;
  // A click on the dim backdrop, outside the panel, closes the wheel.
  wheel.addEventListener('click', (e) => {
    if (e.target === wheel) setOpen(false);
  });
  wheel.addEventListener('keydown', onWheelKey);

  askLine = h('p', { class: 'cheer-line' });
  askLine.setAttribute('aria-live', 'assertive');
  const yes = h('button', { class: 'cheer-yes' }, 'Cheers');
  yes.type = 'button';
  yes.addEventListener('click', () => answer('accept'));
  const no = h('button', { class: 'cheer-no ghost' }, 'Not now');
  no.type = 'button';
  no.addEventListener('click', () => answer('decline'));
  const down = h('button', { class: 'cheer-down ghost' }, 'Put it down');
  down.type = 'button';
  down.addEventListener('click', () => game?.cheerMove('cancel'));
  askButtons = h('div', { class: 'cheer-btns' }, yes, no, down);
  ask = h('div', { class: 'cheer-ask' }, askLine, askButtons);
  ask.hidden = true;

  dock = h('div', { class: 'emote-dock' }, launcher, wheel, ask);
  dock.hidden = true;
  document.body.append(dock);
  hideTheirEmotes(hidden);
  paintHide();
  // The scene says when a gesture is over: it ran out, was lowered, or the game needed the hands.
  whenEmoteEnds((side, n) => {
    if (!game) return;
    game.emoteEnded(side === 'me' ? game.you : game.you === 0 ? 1 : 0, n);
  });
  // The game needed your hand while your glass was raised: the offer is taken back.
  whenToastLost((side, n) => {
    if (side === 'me' && game?.cheer?.n === n && game.cheer.phase === 'offer') game.cheerMove('cancel');
  });
  // The click of the lighter, the glasses touching and the sip each have a sound, on the side of the table they happen on.
  whenBeat((which, side) => sound.play(which === 'flick' ? 'click' : which === 'clink' ? 'clink' : 'gulp', 0, side));
}

function paintHide(): void {
  if (!hideButton) return;
  hideButton.textContent = hidden ? 'Show their emotes' : 'Hide their emotes';
  hideButton.setAttribute('aria-pressed', String(hidden));
}

function showHub(id: WheelId | null): void {
  if (!hub) return;
  hub.replaceChildren(
    h('strong', {}, id ? wheelDef(id).label : 'Emote'),
    h('span', {}, id ? describe(id) : 'Pick one to show your opponent.'),
  );
}

function say_(text: string): void {
  if (note) note.textContent = text;
}

/** The gesture of yours that is up now and stays up until you lower it, if there is one. */
function holding(): EmoteId | null {
  const mine = game?.emotes[game.you];
  return mine && isHeld(mine.id) ? mine.id : null;
}

function lower(): void {
  game?.emote(null);
}

/** Why a toast cannot be raised right now, or null when it can. */
function toastBlocker(): string | null {
  if (!game) return 'Not now.';
  const phase = game.view.phase;
  if (phase === 'roulette' || phase === 'matchOver') return 'A toast has to wait until the shot is done.';
  if (game.cheer) return game.cheer.phase === 'offer' ? 'A glass is already raised.' : 'A toast is already going.';
  if (game.online?.waiting || game.online?.opponent === null) return 'Nobody is here to drink with yet.';
  if (!mainHandFree()) return 'Your hand is busy with the game. Try again in a moment.';
  return null;
}

function choose(id: WheelId): void {
  if (!game) return;
  const now = Date.now();
  if (now - lastStart < EMOTE_GAP_MS) {
    say_('Easy on the emotes.');
    return;
  }
  if (id === 'cheer') {
    const why = toastBlocker();
    if (why) {
      say_(why);
      return;
    }
    lastStart = now;
    game.cheerMove('offer');
    setOpen(false);
    return;
  }
  if (emoteAvailable(id, handsFree()) === 'busy') {
    say_('Your hands are busy with the game. Try again in a moment, or pick one that needs no hands.');
    return;
  }
  lastStart = now;
  game.emote(id);
  setOpen(false);
}

/** Opens or closes the wheel. */
export function toggleEmotes(): void {
  setOpen(!open);
}

export function closeEmotes(): void {
  setOpen(false);
}

function setOpen(next: boolean): void {
  if (!dock || !wheel || !launcher) return;
  if (next && (!game || dock.hidden)) return;
  open = next;
  wheel.hidden = !next;
  launcher.setAttribute('aria-expanded', String(next));
  clearInterval(refresher);
  if (next) {
    say_('');
    showHub(null);
    paintItems();
    refresher = setInterval(paintItems, 250);
    const first = items.get(holding() ?? 'finger');
    first?.focus({ preventScroll: true });
  } else {
    launcher.focus({ preventScroll: true });
  }
}

/** Marks the gestures that need hands as busy while the game has the hands. */
function paintItems(): void {
  const free = handsFree();
  for (const [id, b] of items) {
    const busy = id === 'cheer' ? toastBlocker() !== null : emoteAvailable(id, free) === 'busy';
    b.classList.toggle('busy', busy);
    b.setAttribute('aria-disabled', String(busy));
    b.title = busy ? (id === 'cheer' ? (toastBlocker() ?? '') : 'Your hands are busy with the game') : '';
  }
}

/** Arrow keys walk round the ring, and Escape closes it. Tab keeps to the buttons in the wheel. */
function onWheelKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.stopPropagation();
    setOpen(false);
    return;
  }
  const order = WHEEL;
  const at = order.findIndex((id) => items.get(id) === document.activeElement);
  if (at < 0) return;
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (step) {
    e.preventDefault();
    items.get(order[(at + step + order.length) % order.length])?.focus();
  } else if (e.key === 'Home' || e.key === 'End') {
    e.preventDefault();
    items.get(order[e.key === 'Home' ? 0 : order.length - 1])?.focus();
  }
}

/**
 * Called after every redraw with the game on the screen, or null on the lobby and waiting screens. Shows or hides the
 * button, keeps it saying the right thing, and says out loud (for screen readers) when the opponent makes one.
 */
export function syncEmotes(current: GameApi | null, refresh: () => void): void {
  mount();
  redraw = refresh;
  game = current;
  if (!dock || !launcher) return;
  const show = current !== null && stageReady();
  dock.hidden = !show;
  if (!show) {
    if (open) setOpen(false);
    lastHeard = null;
    lastToast = '';
    return;
  }
  paintToast(current);
  const up = holding();
  launcher.classList.toggle('holding', up !== null);
  // The button shows the gesture that is up, so it is clear what "Lower" will put down.
  const shown = up ?? 'thumbsUp';
  if (launcher.dataset.icon !== shown) {
    launcher.dataset.icon = shown;
    launcher.querySelector('svg')?.replaceWith(emoteSprite(shown));
  }
  const text = launcher.querySelector('span');
  // Short on the page so it stays clear of the player's name; the full words are for a screen reader and the tooltip.
  if (text) text.textContent = up ? 'Lower' : 'Emote';
  launcher.setAttribute('aria-label', up ? `Lower your ${EMOTES[up].label.toLowerCase()}` : 'Emotes');
  launcher.title = up ? `Lower your ${EMOTES[up].label.toLowerCase()} (E)` : 'Show an emote (E)';
  if (up && open) setOpen(false);

  // The other player's gesture, for someone who cannot see the table.
  const theirs = current.emotes[current.you === 0 ? 1 : 0];
  // Remembered by number, so a gesture is read out once and not again at every redraw.
  if (theirs && theirs.n !== lastHeard) {
    lastHeard = theirs.n;
    if (!hidden) say(emoteSentence(current.online?.opponent?.name ?? 'Opponent', theirs.id));
  }
}

function answer(move: 'accept' | 'decline'): void {
  const c = game?.cheer;
  // The glass has to be able to come up: if the hand is busy with the game, wait a moment rather than miss the toast.
  if (move === 'accept' && c && !mainHandFree()) {
    if (askLine) askLine.textContent = 'Your hand is busy with the game. One moment...';
    return;
  }
  game?.cheerMove(move);
}

/** The Y and N keys answer a raised glass when there is one. Returns true if the key was used. */
export function toastKey(key: string): boolean {
  if (!game || !awaitsAnswer(game.cheer, game.you) || !ask || ask.hidden) return false;
  const k = key.toLowerCase();
  if (k === 'y') answer('accept');
  else if (k === 'n') answer('decline');
  else return false;
  return true;
}

/** Shows the raised glass of the other player, or says that yours is waiting; says out loud how a toast went. */
function paintToast(current: GameApi): void {
  if (!ask || !askLine || !askButtons) return;
  const c = current.cheer;
  const theirs = awaitsAnswer(c, current.you);
  const mine = c !== null && c.phase === 'offer' && c.from === current.you;
  const who = current.online?.opponent?.name ?? 'Your opponent';
  ask.hidden = !(theirs || mine);
  ask.classList.toggle('mine', mine);
  if (theirs) askLine.textContent = `${who} raises a glass.`;
  else if (mine) askLine.textContent = `You raised a glass. Waiting for ${current.online?.opponent?.name ?? 'your opponent'}...`;
  askButtons.querySelector('.cheer-yes')?.toggleAttribute('hidden', !theirs);
  askButtons.querySelector('.cheer-no')?.toggleAttribute('hidden', !theirs);
  askButtons.querySelector('.cheer-down')?.toggleAttribute('hidden', !mine);
  // Read out once for each thing that happens to a toast: the offer, then how it ended.
  const key = c ? `${c.n}:${c.phase}` : '';
  if (key !== lastToast) {
    lastToast = key;
    if (c && c.from !== current.you && c.phase === 'offer') say(cheerSentence(who, 'offer', false));
    else if (c && c.phase !== 'offer') say(cheerSentence(who, c.phase, c.from === current.you));
  }
}

/** The E key: lowers the gesture being held, or opens the wheel. */
export function emoteKey(): void {
  if (!dock || dock.hidden) return;
  if (holding()) lower();
  else toggleEmotes();
}
