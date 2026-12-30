import { CARD_DEFS } from '../engine/cards';
import { lossesToChance } from '../engine/config';
import type { Action, Card, CardCategory, CardName, CardParams, FortuneCall, MatchView, PlayerId } from '../engine/types';
import { GRACE_MS } from '../net/protocol';
import { buzz, buzzFor } from './device';
import { recallShot, rememberShot } from './api';
import { CATEGORY_LABELS, inputsFor } from './cardInputs';
import { clockLook } from './clock';
import { h, type Child } from './dom';
import type { GameApi } from './game';
import type { Shot } from './text';
import { guideIsOpen, toggleGuide } from './guide';
import { avatarSprite, categorySprite, glassSprite } from './sprites';
import { callNote, drinksOf, faceDownNote, odds, settledCalls, type FeedEntry } from './text';
import { say } from './announce';
import { drinkAt, shotMs, verdictAtMs } from '../table3d/layout';
import type { Picker, Pickers } from '../table3d/scene';
import { announceCall, noteCardOrigin, setTable3d, stageFor, table3dBroken, table3dEnabled } from '../table3d/stage';
import { sound } from '../audio/engine';
import { cuesFor, type Heard } from '../audio/cues';
import { soundPanel } from '../audio/panel';
import { tensionFor } from '../audio/music';
import { captureMotion, playMotion } from './motion';

/** What you have selected on screen. Lives only in the browser, never in the engine. */
export interface UiState {
  selected: { cardId: number; down: boolean } | null;
  params: CardParams;
  link: number | null;
  /** Dice ticked for the free reroll, or null while that panel is closed. */
  rerolling: number[] | null;
  /** Newest "On the table" entry already drawn, so only a new one is highlighted. */
  seenFeed: number;
  /** The Drink Roulette shot whose animation has started, and when it started. */
  shotSeen: number;
  shotStart: number;
  /** When "Pass" was tapped once, so a second tap within a few seconds confirms it. 0 when it is not waiting. */
  passAsked: number;
}

export const freshUi = (): UiState => ({ selected: null, params: {}, link: null, rerolling: null, seenFeed: 0, shotSeen: 0, shotStart: 0, passAsked: 0 });

/** A second tap on Pass within this long confirms it. A stray tap just times out. */
export const PASS_CONFIRM_MS = 3000;

/**
 * How long a shot's animation runs. The 3D drink and the tray in the stylesheet are the same length. After All In it is two
 * drinks one after the other, and everything that waits for the end of a shot waits for the second one.
 */
const shotLength = (shot: Shot): number => shotMs(drinksOf(shot));

interface Ctx {
  game: GameApi;
  ui: UiState;
  v: MatchView;
  /** Your seat. */
  you: PlayerId;
  myName: string;
  oppName: string;
  myTurn: boolean;
  /** True while the 3D table is showing, so the flat dice and trays are only there for screen readers. */
  three: boolean;
  refresh: () => void;
  act: (action: Action) => void;
  newMatch: () => void;
}

type Seat = MatchView['me'] | MatchView['opponent'];
type Respond = NonNullable<MatchView['respond']>;

export function render(root: HTMLElement, game: GameApi, ui: UiState, refresh: () => void, onMenu?: () => void): void {
  const v = game.view;
  const online = game.online;
  const ctx: Ctx = {
    game,
    ui,
    v,
    you: game.you,
    myName: online ? online.me.name : 'You',
    oppName: online ? (online.opponent?.name ?? 'Opponent') : (game.rival?.name ?? 'Opponent'),
    myTurn: v.phase === 'playing' && v.active === game.you,
    three: false,
    refresh,
    act: (action) => {
      // A card that is about to fly onto the table starts from where it is lying in your hand.
      if (action.type === 'play' || action.type === 'setFaceDown' || action.type === 'flip') {
        const card = [...v.me.hand, ...v.me.faceDown.map((f) => f.card)].find((c) => c.id === action.cardId);
        if (card) noteCardOrigin(card.name, document.querySelector('.card.sel'));
      }
      const result = game.act(action);
      if (result.ok) Object.assign(ui, freshUi(), { seenFeed: ui.seenFeed });
      refresh();
    },
    newMatch: () => {
      matchEpoch++;
      game.newMatch();
      Object.assign(ui, freshUi());
      refresh();
    },
  };

  // The 3D table, if this browser can show it. The flat table below is the same game, and stays as the fallback.
  const shot = v.phase === 'betweenRounds' || v.phase === 'matchOver' ? game.lastShot : null;
  const stage = stageFor({
    view: v,
    you: game.you,
    labels: { myName: ctx.myName, oppName: ctx.oppName, myAvatar: online?.me.avatar, oppAvatar: online ? online.opponent?.avatar : game.rival?.avatar },
    feed: game.feed,
    shot,
    shotElapsed: shot ? shotElapsed(ui, shot, online?.room) : null,
    pickers: pickersFor(ctx),
    emotes: game.emotes,
    cheer: game.cheer,
  });
  ctx.three = stage !== null;
  soundStep(ctx, shot);
  callStep(ctx);

  // The hand scrolls sideways on a phone. A redraw must not throw it back to the first card.
  const scrolled = Array.from(root.querySelectorAll<HTMLElement>('.cards'), (el) => el.scrollLeft);

  // What is on the page now, so that only what is new moves once the page has been rebuilt.
  const before = captureMotion(root);
  const shape = { round: v.round, losses: v.me.losses + v.opponent.losses };
  if (shape.round < lastShape.round || shape.losses < lastShape.losses) matchEpoch++;
  lastShape = shape;

  const labelled = (long: string, short: string): Child[] => [h('span', { class: 'long' }, long), h('span', { class: 'short' }, short)];
  root.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('h1', {}, glassSprite('full'), h('span', {}, 'Dice & Lies')),
      h('p', { class: 'round', data: { key: 'round', val: v.round, bump: 'slide' } }, `Round ${v.round}, ${v.me.dice.length} dice each, ${v.actionsPerTurn} ${v.actionsPerTurn === 1 ? 'action' : 'actions'} per turn`),
      h(
        'div',
        { class: 'tools' },
        h(
          'button',
          { class: 'ghost', onclick: () => { toggleGuide(); refresh(); } },
          guideIsOpen() ? 'Hide guide' : 'Guide',
        ),
        table3dEnabled() && table3dBroken()
          ? h('button', { class: 'ghost', disabled: true, title: 'This browser cannot draw the 3D table. The flat table works the same.' }, ...labelled('3D table: unavailable', '3D: n/a'))
          : h(
              'button',
              { class: 'ghost', title: 'Show or hide the 3D table', onclick: () => { setTable3d(!table3dEnabled()); refresh(); } },
              ...(table3dEnabled() ? labelled('3D table: on', '3D: on') : labelled('3D table: off', '3D: off')),
            ),
        soundPanel(),
        // On a phone only the code is shown, so the header buttons fit on one row.
        online ? h('span', { class: 'room-chip', title: 'Room code' }, h('span', { class: 'long' }, 'Room '), online.room) : null,
        online
          ? h('button', { class: 'ghost', onclick: online.leave }, ...labelled('Leave game', 'Leave'))
          : h('button', { class: 'ghost', onclick: ctx.newMatch }, ...labelled('New match', 'New')),
        !online && onMenu ? h('button', { class: 'ghost', onclick: () => onMenu() }, 'Menu') : null,
      ),
    ),
    h(
      'main',
      { class: 'table' },
      h(
        'div',
        { class: 'layout' },
        table(ctx),
        // Your opponent's seat is on top, the bar and the dice in the middle, and you and your cards below.
        // `.seats` only groups the three panels so a wide phone can put the table beside them.
        h('div', { class: ctx.three ? 'felt three' : 'felt' }, stage, h('div', { class: 'seats' }, opponent(ctx), centre(ctx), mine(ctx))),
      ),
    ),
  );
  root.querySelectorAll<HTMLElement>('.cards').forEach((el, i) => {
    if (scrolled[i]) el.scrollLeft = scrolled[i];
  });
  playMotion(root, before, String(v.round));
  keepSelectedInView(ctx);
}

/**
 * On a phone the hand scrolls sideways and the card panel opens under it. After a card is picked, bring both into view
 * so there is no hunting for the Play button. Only when the person just picked it, not on every redraw.
 */
let shownSelection: number | null = null;
function keepSelectedInView(ctx: Ctx): void {
  const picked = ctx.ui.selected?.cardId ?? null;
  if (picked === shownSelection) return;
  shownSelection = picked;
  if (picked === null || !window.matchMedia('(max-width: 40rem), (max-height: 32rem)').matches) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const behavior: ScrollBehavior = calm ? 'auto' : 'smooth';
  document.querySelector('.card.sel')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior });
  requestAnimationFrame(() => document.querySelector('.seat.mine .card-panel')?.scrollIntoView({ block: 'nearest', behavior }));
}

// ------------------------------------------------------------------- sound

/** What has been heard so far of the game on screen. Starts afresh when the game is left or a new match begins. */
let heard: Heard | null = null;
let heardGame: unknown = null;

/** Plays whatever is new on the table since the screen was last drawn. Only public information goes in. */
function soundStep(ctx: Ctx, shot: Shot | null): void {
  const { v, game, ui } = ctx;
  // A different game starts the listening again. (A rematch in the same game is spotted by the numbers going back.)
  if (heardGame !== game) {
    heardGame = game;
    heard = null;
  }
  const result = cuesFor(heard, {
    round: v.round,
    you: ctx.you,
    myTurn: ctx.myTurn,
    feed: game.feed,
    shot: shot ? { id: shot.id, player: shot.player, eliminated: shot.eliminated, drinks: drinksOf(shot) } : null,
    shotElapsed: shot && ui.shotSeen === shot.id ? shotAge(ui, shot) : null,
    maxLosses: Math.max(v.me.losses, v.opponent.losses),
  });
  heard = result.heard;
  sound.setTension(tensionFor(Math.max(v.me.losses, v.opponent.losses)));
  sound.playAll(result.cues);
  // A short buzz on a phone for your turn and the shot, unless sound effects are switched off.
  for (const c of result.cues) {
    const pattern = buzzFor(c.cue);
    if (pattern && (c.side === undefined || c.side === 'me')) buzz(pattern, sound.effectsAudible);
  }
}

/** What each of your calls this round had on the last screen, so a change can be told from a call that was already settled. */
let seenCalls: Map<string, string> | null = null;
let seenCallsGame: unknown = null;

/**
 * Tells you the moment a Read or Double Agent is settled, or Fortune once the round is scored: a caption on the 3D table,
 * a short sound and a line for screen readers. The chips beside your dice show the same thing and stay after the caption is gone.
 * Only your own calls are in your view, so nothing here can give away the opponent's.
 */
function callStep(ctx: Ctx): void {
  const { v, game } = ctx;
  const key = (i: number) => `${matchEpoch}-${v.round}-${i}`;
  // The first screen of a game only notes what is already there. A page opened mid-round must not replay old news.
  const first = seenCalls === null || seenCallsGame !== game;
  const settled = first ? [] : settledCalls(seenCalls!, key, v.me.calls);
  seenCallsGame = game;
  seenCalls = new Map(v.me.calls.map((c, i) => [key(i), c.outcome]));
  for (const i of settled) {
    const call = v.me.calls[i];
    const note = callNote(call, v.target);
    if (note.tone === 'wait') continue;
    announceCall(note.short, note.tone);
    say(`${note.title}. ${note.detail}`);
    sound.play(note.tone === 'hit' ? 'callHit' : note.tone === 'miss' ? 'callMiss' : 'pass', 0.35);
  }
}

/** How long ago the shot began, in ms, or null once its animation is over. */
function shotAge(ui: UiState, shot: Shot): number | null {
  const el = Date.now() - ui.shotStart;
  return el < shotLength(shot) ? el : null;
}

// ------------------------------------------------------------------- dice

const PIP_CELLS: number[][] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

function die(value: number | null, cls = '', key?: string): HTMLElement {
  // The flat dice tumble when their number changes. `key` is given only to the big ones.
  const data = key ? { key, val: value ?? '?', bump: 'roll' } : undefined;
  if (value === null) return h('span', { class: `die unknown ${cls}`, label: 'Unknown die', data }, '?');
  const cells = Array.from({ length: 9 }, (_, i) => h('i', { class: PIP_CELLS[value].includes(i) ? 'pip' : '' }));
  return h('span', { class: `die ${cls}`, label: `Die showing ${value}`, data }, ...cells);
}

type NoteKind = 'seen' | 'peeked' | 'blind' | 'locked';

/** What the screen knows about one die besides its number. The 3D table draws the same four things as rings under the die. */
function seatNotes(seat: Seat, i: number, mineSeat: boolean, blind: boolean, peeked: boolean): Array<{ kind: NoteKind; text: string }> {
  const notes: Array<{ kind: NoteKind; text: string }> = [];
  if (i === seat.visibleDie) notes.push({ kind: 'seen', text: mineSeat ? 'opponent sees this' : 'you see this' });
  if (peeked) notes.push({ kind: 'peeked', text: 'you peeked' });
  if (blind) notes.push({ kind: 'blind', text: 'hidden by Distortion' });
  if (seat.lockedAll[i]) notes.push({ kind: 'locked', text: 'locked' });
  return notes;
}

const diceNotesFor = (seat: Seat, mineSeat: boolean) =>
  seat.dice.map((value, i) => seatNotes(seat, i, mineSeat, mineSeat && value === null, !mineSeat && value !== null && i !== seat.visibleDie));

function slot(value: number | null, i: number, seat: Seat, mineSeat: boolean): HTMLElement {
  const notes = seatNotes(seat, i, mineSeat, mineSeat && value === null, !mineSeat && value !== null && i !== seat.visibleDie);
  return h(
    'div',
    { class: 'slot' },
    die(value, i === seat.visibleDie ? 'seen' : '', `die-${mineSeat ? 'me' : 'opp'}-${i}`),
    h('small', {}, `Die ${i + 1}`),
    h('small', {}, notes.map((n) => n.text).join(', ') || '\u00a0'),
  );
}

/**
 * Tolerance meter: six glasses. Each loss drains one, so a full glass is tolerance you still have. The
 * last glass is the limit. The number beside them is the chance that the next shot is one too many.
 */
function shots(losses: number, seatKey: string): HTMLElement {
  const next = Math.min(losses + 1, 6);
  return h(
    'div',
    { class: 'shots', label: `Tolerance: ${Math.max(0, 6 - losses)} of 6 left` },
    h('span', { class: 'tol' }, 'Tolerance'),
    h(
      'ol',
      { class: 'glasses' },
      ...[1, 2, 3, 4, 5, 6].map((n) =>
        h(
          'li',
          {
            class: n <= losses ? 'gone' : n === next ? 'next' : '',
            title: `Shot ${n}: ${odds(lossesToChance(n))} chance of passing out`,
            data: { key: `glass-${seatKey}-${n}`, val: n <= losses ? 'gone' : 'full', bump: 'tip' },
          },
          glassSprite(n <= losses ? 'empty' : 'full'),
        ),
      ),
    ),
    h('span', { class: 'odds' }, losses >= 6 ? 'Out' : `Next shot: ${odds(lossesToChance(next))}`),
  );
}

function seatHead(name: string, losses: number, jammed: boolean, seatKey: string, avatar?: number): HTMLElement {
  return h(
    'div',
    { class: 'seat-head' },
    avatar === undefined ? null : h('span', { class: 'avatar' }, avatarSprite(avatar)),
    h('h2', {}, name),
    h('p', { class: 'lossline' }, `${losses} ${losses === 1 ? 'loss' : 'losses'}`),
    jammed ? h('span', { class: 'badge', data: { key: `jam-${seatKey}`, enter: 'pop' } }, 'Jammed') : null,
    shots(losses, seatKey),
  );
}

// ------------------------------------------------------------------ seats

/** The little coloured notes about dice that the 3D table shows as rings: one chip per die that has something to say. */
function notesLine(seat: Seat, mineSeat: boolean): HTMLElement | null {
  const chips: HTMLElement[] = [];
  diceNotesFor(seat, mineSeat).forEach((notes, i) => {
    for (const n of notes) chips.push(h('span', { class: `note ${n.kind}`, title: 'Shown as a ring under the die on the table' }, `Die ${i + 1}: ${n.text}`));
  });
  return chips.length > 0 ? h('p', { class: 'notes', label: 'About the dice' }, ...chips) : null;
}

function opponent(ctx: Ctx): HTMLElement {
  const o = ctx.v.opponent;
  const backs = Array.from({ length: o.handSize }, () => h('span', { class: 'back' }));
  const slots =
    o.faceDownCount > 0
      ? Array.from({ length: o.faceDownCount }, () => h('span', { class: 'fd filled' }, 'Face down'))
      : [h('span', { class: 'fd' }, 'No face-down cards')];
  // With the 3D table the dice, hand and face-down cards are on the table, so these flat copies stay only for screen readers.
  const flat = ctx.three ? ' sr' : '';
  return h(
    'section',
    { class: ctx.three ? 'seat theirs three' : 'seat theirs' },
    seatHead(ctx.oppName, o.losses, o.jammed, 'opp', ctx.game.online ? ctx.game.online.opponent?.avatar : ctx.game.rival?.avatar),
    ctx.three
      ? h(
          'p',
          { class: 'tally' },
          `${o.handSize} ${o.handSize === 1 ? 'card' : 'cards'} in hand, ${o.faceDownCount} face down`,
        )
      : null,
    ctx.three ? notesLine(o, false) : null,
    h('div', { class: `dice${flat}` }, ...o.dice.map((d, i) => slot(d, i, o, false))),
    h(
      'div',
      { class: `tray${flat}` },
      h('div', { class: 'backs', label: `${o.handSize} cards in hand` }, ...backs, h('small', {}, `${o.handSize} cards`)),
      h('div', { class: 'fds' }, ...slots),
    ),
  );
}

/** Counts up when a different match starts, so cards of the new one (whose ids start over) are dealt in, not mistaken for the old ones. */
let matchEpoch = 0;
let lastShape = { round: 0, losses: 0 };

function cardEl(card: Card, selected: boolean, onclick: () => void, note?: string): HTMLElement {
  const def = CARD_DEFS[card.name];
  return h(
    'button',
    {
      class: `card ${def.category}${selected ? ' sel' : ''}`,
      onclick,
      // Dealt in, slides over when a neighbour leaves, lifts when picked, and fades up and away when it is played.
      data: { key: `c${matchEpoch}-${card.id}`, enter: 'deal', group: 'cards', flip: '', val: selected ? 'sel' : '', bump: 'lift', exit: 'play' },
    },
    h('span', { class: 'cat' }, CATEGORY_LABELS[def.category]),
    h('span', { class: 'art' }, categorySprite(def.category)),
    h('b', {}, card.name),
    h('span', { class: 'txt' }, def.text),
    note ? h('em', {}, note) : null,
  );
}

/** Your dice added up, and how far that is from the target. A Distortion can hide part of it. */
function totalLine(ctx: Ctx): HTMLElement {
  const { dice } = ctx.v.me;
  const known = dice.filter((d): d is number => d !== null);
  const hiddenCount = dice.length - known.length;
  const total = known.reduce((a, b) => a + b, 0);
  return h(
    'p',
    { class: 'total', label: 'Your dice total' },
    h('span', {}, 'Your total'),
    h('strong', { data: { key: 'total', val: hiddenCount > 0 ? `${total}+?` : String(total), bump: 'bump' } }, hiddenCount > 0 ? `${total} + ?` : String(total)),
  );
}

/** Your Read, Double Agent and Fortune this round: waiting, or how they went. The opponent's are not in your view. */
function callsList(ctx: Ctx): HTMLElement | null {
  const { v } = ctx;
  if (v.me.calls.length === 0) return null;
  return h(
    'ul',
    { class: 'calls', label: 'Your calls this round' },
    ...v.me.calls.map((c, i) => {
      const n = callNote(c, v.target);
      return h(
        'li',
        { class: `call ${n.tone}`, data: { key: `call-${matchEpoch}-${v.round}-${i}`, enter: 'pop', val: c.outcome, bump: n.tone === 'miss' ? 'shake' : 'bump' } },
        h('strong', {}, n.title),
        h('span', {}, n.detail),
      );
    }),
  );
}

function mine(ctx: Ctx): HTMLElement {
  const { ui, v } = ctx;
  const m = v.me;
  const choose = (cardId: number, down: boolean) => {
    ui.selected = ui.selected?.cardId === cardId ? null : { cardId, down };
    ui.params = {};
    ui.link = null;
    ctx.refresh();
  };
  return h(
    'section',
    { class: 'seat mine' },
    seatHead(ctx.myName, m.losses, m.jammed, 'me', ctx.game.online?.me.avatar),
    ctx.three ? notesLine(m, true) : null,
    h('div', { class: ctx.three ? 'dice sr' : 'dice' }, ...m.dice.map((d, i) => slot(d, i, m, true))),
    totalLine(ctx),
    callsList(ctx),
    rerollBox(ctx),
    m.faceDown.length > 0
      ? h(
          'div',
          { class: 'row down' },
          h('h3', {}, 'Face down'),
          h(
            'div',
            { class: 'cards' },
            ...m.faceDown.map((f) =>
              cardEl(
                f.card,
                ui.selected?.cardId === f.card.id,
                () => choose(f.card.id, true),
                f.linkedDie !== null
                  ? `Guards die ${f.linkedDie + 1}`
                  : f.call !== null
                    ? `Called ${CALL_WORDS[f.call]}`
                    : CARD_DEFS[f.card.name].category === 'defense'
                      ? 'Answers any offensive card'
                      : 'Costs an action to play',
              ),
            ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'row hand' },
      h('h3', {}, 'Your hand'),
      m.kept.length > 0
        ? h('p', { class: 'muted kept-note' }, `${m.kept.length} kept from last round${m.hand.length > m.kept.length ? `, ${m.hand.length - m.kept.length} new` : ''}.`)
        : null,
      m.hand.length > 0
        ? h(
            'div',
            { class: 'cards' },
            ...m.hand.map((c) => cardEl(c, ui.selected?.cardId === c.id, () => choose(c.id, false), m.kept.includes(c.id) ? 'Kept from last round' : undefined)),
          )
        : h('p', { class: 'muted' }, 'No cards left.'),
    ),
    cardPanel(ctx),
  );
}

// ------------------------------------------------------------ free reroll

function toggleReroll(ctx: Ctx, i: number): void {
  const picks = ctx.ui.rerolling ?? [];
  ctx.ui.rerolling = picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i].sort((a, b) => a - b);
  ctx.refresh();
}

/** Once per round, on your turn, no action needed. Only the die your opponent can see is public. */
function rerollBox(ctx: Ctx): HTMLElement | null {
  const { ui, v } = ctx;
  if (!ctx.myTurn || !v.me.canReroll) return null;
  const picks = ui.rerolling;

  if (picks === null) {
    return h(
      'div',
      { class: 'panel' },
      h('p', {}, 'Free reroll: once per round, reroll any of your dice. It costs no action.'),
      h('div', { class: 'btns' }, h('button', { onclick: () => { ui.rerolling = []; ctx.refresh(); } }, 'Free reroll…')),
    );
  }

  const open = v.me.dice.map((_, i) => i).filter((i) => !v.me.lockedAll[i]);
  const toggle = (i: number) => toggleReroll(ctx, i);
  return h(
    'div',
    { class: 'panel' },
    h('h3', {}, 'Free reroll'),
    h('p', {}, `Pick the dice to reroll. Rerolling die ${v.me.visibleDie + 1} is public because your opponent sees it. Rerolling only hidden dice leaves no trace.`),
    h(
      'div',
      { class: 'picker' },
      ...open.map((i) =>
        h(
          'button',
          { class: `opt${picks.includes(i) ? ' on' : ''}`, onclick: () => toggle(i) },
          h('span', { class: 'optdie' }, die(v.me.dice[i], 'mini'), `Die ${i + 1}`),
        ),
      ),
    ),
    h(
      'div',
      { class: 'btns' },
      h('button', { class: 'primary', disabled: picks.length === 0, onclick: () => ctx.act({ type: 'reroll', player: ctx.you, dice: picks }) }, 'Reroll selected'),
      h('button', { class: 'ghost', onclick: () => { ui.rerolling = null; ctx.refresh(); } }, 'Close'),
    ),
  );
}

// ------------------------------------------------------------ card panel

interface Opt {
  value: string | number;
  content: Child;
  disabled?: boolean;
}

function picker(
  label: string,
  opts: Opt[],
  current: string | number | undefined,
  onPick: (value: string | number) => void,
): HTMLElement {
  return h(
    'div',
    { class: 'picker' },
    h('span', { class: 'plabel' }, label),
    ...opts.map((o) =>
      h('button', { class: `opt${o.value === current ? ' on' : ''}`, disabled: o.disabled, onclick: () => onPick(o.value) }, o.content),
    ),
  );
}

/** One way of picking a die, shared by the buttons in the panel and by clicking the die on the 3D table. */
interface DiePick {
  /** True for dice that cannot be picked. */
  off: (i: number) => boolean;
  current: number | undefined;
  set: (i: number) => void;
}

interface PanelPicks {
  mine?: DiePick;
  theirs?: DiePick;
  link?: DiePick;
}

function selectedCard(ctx: Ctx): { card: Card; down: boolean } | null {
  const sel = ctx.ui.selected;
  if (!sel) return null;
  const card = sel.down ? ctx.v.me.faceDown.find((f) => f.card.id === sel.cardId)?.card : ctx.v.me.hand.find((c) => c.id === sel.cardId);
  return card ? { card, down: sel.down } : null;
}

/** Which dice the selected card can use, and how to choose them. The only place these rules live. */
function panelPicks(ctx: Ctx, card: Card, down: boolean): PanelPicks {
  const { ui, v } = ctx;
  const def = CARD_DEFS[card.name];
  const picks: PanelPicks = {};
  const setParams = (patch: Partial<CardParams>) => {
    ui.params = { ...ui.params, ...patch };
    ctx.refresh();
  };
  const answerOnly = down && (def.category === 'defense' || card.name === 'Fortune');
  for (const kind of answerOnly ? [] : inputsFor(card.name)) {
    if (kind === 'die') {
      picks.mine = { off: (i) => v.me.lockedAll[i], current: ui.params.die, set: (i) => setParams({ die: i }) };
    } else if (kind === 'target' || kind === 'hiddenTarget') {
      picks.theirs = {
        off: (i) =>
          (card.name !== 'Read' && card.name !== 'Peek' && v.opponent.lockedAll[i]) ||
          (kind === 'hiddenTarget' && i === v.opponent.visibleDie) ||
          (card.name === 'Peek' && v.opponent.dice[i] !== null),
        current: ui.params.target,
        set: (i) => setParams({ target: i }),
      };
    }
  }
  if (!down && def.needsLink) {
    picks.link = {
      off: () => false,
      current: ui.link ?? undefined,
      set: (i) => {
        ui.link = i;
        ctx.refresh();
      },
    };
  }
  return picks;
}

/** What can be clicked on the 3D table right now: the dice of the open free reroll, or of the selected card. */
function pickersFor(ctx: Ctx): Pickers {
  const { ui, v } = ctx;
  if (!ctx.myTurn) return {};
  const make = (dice: unknown[], pick: DiePick): Picker => ({
    enabled: dice.map((_, i) => !pick.off(i)),
    selected: pick.current === undefined ? [] : [pick.current],
    onPick: pick.set,
  });
  if (ui.rerolling !== null) {
    return {
      me: {
        enabled: v.me.dice.map((_, i) => !v.me.lockedAll[i]),
        selected: ui.rerolling,
        onPick: (i) => toggleReroll(ctx, i),
      },
    };
  }
  const chosen = selectedCard(ctx);
  if (!chosen) return {};
  const picks = panelPicks(ctx, chosen.card, chosen.down);
  const mine = picks.mine ?? picks.link;
  return {
    me: mine ? make(v.me.dice, mine) : undefined,
    opp: picks.theirs ? make(v.opponent.dice, picks.theirs) : undefined,
  };
}

const dieOpts = (values: Array<number | null>, off: (i: number) => boolean): Opt[] =>
  values.map((d, i) => ({
    value: i,
    disabled: off(i),
    content: h('span', { class: 'optdie' }, die(d, 'mini'), `Die ${i + 1}`),
  }));

/** How a Fortune call reads in a sentence. */
const CALL_WORDS: Record<FortuneCall, string> = { above: 'above the target', below: 'below the target', exact: 'exactly on the target' };

const NUMBERS: Opt[] = [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, content: String(n) }));

function cardPanel(ctx: Ctx): HTMLElement | null {
  const { ui, v } = ctx;
  const sel = ui.selected;
  if (!sel) return null;
  const chosen = selectedCard(ctx);
  if (!chosen) {
    ui.selected = null;
    return null;
  }
  const card = chosen.card;
  const def = CARD_DEFS[card.name];
  const params = ui.params;
  const set = (patch: Partial<CardParams>) => {
    ui.params = { ...ui.params, ...patch };
    ctx.refresh();
  };
  const picks = panelPicks(ctx, card, sel.down);
  const parts: Child[] = [h('h3', {}, card.name), h('p', {}, def.text)];

  const answerOnly = sel.down && def.category === 'defense';
  // A Fortune that is face down already has its call, and takes effect on its own: nothing more to choose or play.
  const fortuneDown = sel.down && card.name === 'Fortune';
  for (const kind of answerOnly || fortuneDown ? [] : inputsFor(card.name)) {
    switch (kind) {
      case 'die': {
        const pick = picks.mine;
        if (pick) parts.push(picker('Your die', dieOpts(v.me.dice, pick.off), pick.current, (x) => pick.set(x as number)));
        break;
      }
      case 'target':
      case 'hiddenTarget': {
        const pick = picks.theirs;
        if (pick) parts.push(picker('Their die', dieOpts(v.opponent.dice, pick.off), pick.current, (x) => pick.set(x as number)));
        break;
      }
      case 'value':
        parts.push(picker('Set it to', NUMBERS, params.value, (x) => set({ value: x as number })));
        break;
      case 'guess':
        parts.push(picker('Your guess', NUMBERS, params.guess, (x) => set({ guess: x as number })));
        break;
      case 'category':
        parts.push(
          picker(
            'Their next revealed card will be',
            Object.entries(CATEGORY_LABELS).map(([value, text]) => ({ value, content: text })),
            params.category,
            (x) => set({ category: x as CardCategory }),
          ),
        );
        break;
      case 'call':
        parts.push(
          picker(
            'Their final total will be',
            [
              { value: 'above', content: 'Above the target' },
              { value: 'below', content: 'Below the target' },
              { value: 'exact', content: 'Exactly on the target' },
            ],
            params.call,
            (x) => set({ call: x as FortuneCall }),
          ),
        );
        break;
    }
  }

  if (picks.link) {
    const pick = picks.link;
    parts.push(picker('Link it to one of your dice', dieOpts(v.me.dice, pick.off), pick.current, (x) => pick.set(x as number)));
  }
  if (ctx.three && (picks.mine || picks.theirs || picks.link)) {
    parts.push(h('p', { class: 'muted' }, 'You can also click the dice on the table.'));
  }

  const buttons: Child[] = [];
  if (sel.down) {
    const downCard = v.me.faceDown.find((f) => f.card.id === card.id);
    if (fortuneDown) {
      parts.push(
        h('p', {}, `You called ${downCard?.call ? CALL_WORDS[downCard.call] : 'a total'}. Nobody can see it. It takes effect on its own when the round is scored, so there is nothing left to play.`),
      );
    } else if (answerOnly) {
      parts.push(
        h('p', { class: 'muted' }, 'This defense can answer an offensive card. When one is played against you, you choose whether to flip it.'),
      );
    } else {
      buttons.push(
        h('button', { class: 'primary', disabled: !ctx.myTurn, onclick: () => ctx.act({ type: 'flip', player: ctx.you, cardId: card.id, params }) }, 'Play card'),
      );
      parts.push(
        h('p', { class: 'muted' }, 'Playing a face-down card costs an action, like playing it from your hand. Leave it and it stays a bluff until the round ends.'),
      );
    }
  } else {
    const jammed = v.me.jammed;
    if (def.category !== 'defense') {
      buttons.push(
        h('button', { class: 'primary', disabled: !ctx.myTurn || jammed, onclick: () => ctx.act({ type: 'play', player: ctx.you, cardId: card.id, params }) }, 'Play card'),
      );
    }
    // A Fortune is set down with its call, and then takes effect on its own when the round is scored.
    const needsCall = card.name === 'Fortune' && params.call === undefined;
    buttons.push(
      h(
        'button',
        {
          disabled: !ctx.myTurn || jammed || needsCall,
          onclick: () =>
            ctx.act({
              type: 'setFaceDown',
              player: ctx.you,
              cardId: card.id,
              linkedDie: ui.link ?? undefined,
              ...(card.name === 'Fortune' ? { call: params.call } : {}),
            }),
        },
        'Set face down',
      ),
    );
    if (card.name === 'Fortune') {
      parts.push(
        h('p', { class: 'muted' }, needsCall ? 'Choose a call first. Set face down, it takes effect when the round is scored, the same as played.' : 'Set face down, it takes effect when the round is scored, the same as played. Nobody sees your call.'),
      );
    }
  }
  buttons.push(
    h('button', { class: 'ghost', onclick: () => { ui.selected = null; ctx.refresh(); } }, 'Close'),
  );
  parts.push(h('div', { class: 'btns' }, ...buttons));
  if (!sel.down && v.me.jammed) parts.push(h('p', { class: 'muted' }, 'You are jammed: you cannot play or set down cards this turn. Cards already face down still work.'));
  else if (!ctx.myTurn) parts.push(h('p', { class: 'muted' }, 'You can use cards on your turn.'));
  return h('div', { class: 'panel card-panel', data: { key: `panel-${card.id}`, enter: 'drop' } }, ...parts);
}

// ----------------------------------------------------------------- centre

/** "2 minutes", "40 seconds": a rough wait for people, rounded up. */
function waitText(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds >= 90) return `${Math.round(seconds / 60)} minutes`;
  return `${Math.ceil(seconds / 10) * 10} seconds`;
}

/** The target again, inside the bar that stays on a phone's screen, so it is never scrolled away. Hidden on a big screen. */
function targetChip(ctx: Ctx): HTMLElement {
  return h('span', { class: 'tgt', label: `Target ${ctx.v.target}` }, `Target ${ctx.v.target}`);
}

/**
 * The turn-clock bar. It is made already at the right level and colour: the page is rebuilt on every redraw, and
 * a bar that started full would flash full after each click until the ticker (main.ts) set it.
 */
function timer(game: GameApi): HTMLElement {
  const fill = h('i');
  const secs = h('span', { class: 'secs' });
  const box = h('div', { class: 'timer', id: 'timer' }, fill, secs);
  const left = game.msLeft();
  if (left !== null && game.span > 0) {
    const look = clockLook(left, game.span);
    fill.style.width = `${look.pct}%`;
    secs.textContent = look.secs;
    box.classList.toggle('low', look.low);
    box.classList.toggle('held', game.online?.hold != null || game.online?.offline === true);
  }
  return box;
}

function responseBody(ctx: Ctx, r: Respond): Child[] {
  const buttons: Child[] = [];
  for (const o of r.options) {
    if (o.name === 'Redirect') {
      ctx.v.me.dice.forEach((_, i) => {
        if (i === o.linkedDie) return;
        buttons.push(
          h('button', { class: 'primary', onclick: () => ctx.act({ type: 'respond', player: ctx.you, use: o.cardId, redirectTo: i }) }, `Flip Redirect to die ${i + 1}`),
        );
      });
    } else {
      buttons.push(
        h('button', { class: 'primary', onclick: () => ctx.act({ type: 'respond', player: ctx.you, use: o.cardId }) }, `Flip ${o.name}`),
      );
    }
  }
  buttons.push(h('button', { onclick: () => ctx.act({ type: 'respond', player: ctx.you }) }, 'Let it through'));
  // The same words every time: you learn that an offensive card was played, and nothing else.
  return [
    h('p', {}, targetChip(ctx), `${ctx.oppName} played an offensive card.`),
    h('p', { class: 'muted' }, 'Flip a defense that fits, or let it through.'),
    timer(ctx.game),
    h('div', { class: 'btns' }, ...buttons),
  ];
}

function status(ctx: Ctx): HTMLElement {
  const { v, game } = ctx;
  const body: Child[] = [];
  let alert = false;
  let anim: number | null = null;

  switch (v.phase) {
    case 'playing':
      if (ctx.myTurn) {
        const left = v.actionsLeft;
        const options = v.me.jammed
          ? 'You are jammed: you cannot play or set down cards from your hand. Cards already face down still work, or pass.'
          : 'Play a card, set one face down, or pass.';
        // The first sentence is what matters at a glance. On a phone the docked bar keeps only that.
        body.push(
          h(
            'p',
            {},
            targetChip(ctx),
            `Your turn, ${left} ${left === 1 ? 'action' : 'actions'} left (turn ${v.turnsTaken[ctx.you] + 1} of ${v.turnCap}). `,
            h('span', { class: v.me.jammed ? '' : 'hint' }, options),
          ),
          timer(ctx.game),
          h('div', { class: 'btns' }, passButton(ctx)),
        );
      } else {
        body.push(h('p', {}, `${ctx.oppName} is thinking…`));
      }
      break;
    case 'response':
      if (v.respond) {
        alert = true;
        body.push(...responseBody(ctx, v.respond));
      } else {
        body.push(h('p', {}, `${ctx.oppName} is thinking…`));
      }
      break;
    case 'roulette':
      if (v.roulette) {
        const mine = v.roulette.player === ctx.you;
        const who = mine ? 'You lost the round and take' : `${ctx.oppName} lost the round and takes`;
        const n = Math.max(1, Math.round(1 / v.roulette.chance));
        // All In makes it two losses: two shots, one after the other, and the tolerance check is for the second.
        const shots = v.roulette.lossesAfter - (mine ? v.me.losses : v.opponent.losses);
        // Against the bot you press the button for both. Between people, only the loser does.
        const canPress = !game.online || mine;
        body.push(
          h('p', { class: 'big' }, 'Drink Roulette'),
          h(
            'p',
            {},
            shots >= 2
              ? n === 1
                ? `${who} two shots (All In), one after the other, with no tolerance left, so passing out is certain.`
                : `${who} two shots (All In), one after the other. The second is the tolerance check: one of these ${n} glasses is one too many (${odds(v.roulette.chance)}).`
              : n === 1
                ? `${who} a shot with no tolerance left, so passing out is certain.`
                : `${who} a shot. Tolerance check: one of these ${n} glasses is one too many (${odds(v.roulette.chance)}).`,
          ),
          h('div', { class: 'tray-glasses' }, ...Array.from({ length: n }, () => h('span', { class: 'glass' }, glassSprite('full')))),
          canPress
            ? h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: () => ctx.act({ type: 'spinRoulette' }) }, mine ? 'Take the shot' : 'Watch the shot'))
            : h('p', { class: 'muted' }, `Waiting for ${ctx.oppName} to take the shot…`),
        );
      }
      break;
    case 'betweenRounds': {
      const el = game.lastShot ? shotElapsed(ctx.ui, game.lastShot, game.online?.room) : null;
      anim = el;
      body.push(
        game.lastShot && !ctx.three ? shotReveal(game.lastShot, el) : null,
        afterShot(
          el,
          game.lastShot,
          h('p', {}, game.notice || (v.lastResult?.winner === null ? 'Tie. Nobody takes a shot.' : 'Round complete.')),
          readyButton(ctx, `Start round ${v.round + 1}`, () => ctx.act({ type: 'nextRound' })),
        ),
      );
      break;
    }
    case 'matchOver': {
      const el = game.lastShot ? shotElapsed(ctx.ui, game.lastShot, game.online?.room) : null;
      anim = el;
      body.push(
        // Who won the match is who held the shot, so the line says nothing until the shot is done. It holds its place
        // while it waits, and comes in with the confetti (or the red flash) and the rest of the verdict.
        heldForShot(
          el,
          h(
            'p',
            {
              class: 'big',
              data: {
                key: `over-${v.winner === ctx.you ? 'win' : 'lose'}`,
                fx: v.winner === ctx.you ? 'win' : 'lose',
                delay: el === null || !game.lastShot ? 0 : Math.max(0, verdictAtMs(drinksOf(game.lastShot)) - el),
                // While it waits, the fade-in of the held block is its entrance.
                ...(el === null ? { enter: 'pop' } : {}),
              },
            },
            v.winner === ctx.you ? 'You win the match.' : `${ctx.oppName} wins the match.`,
          ),
        ),
        game.lastShot && !ctx.three ? shotReveal(game.lastShot, el) : null,
        afterShot(
          el,
          game.lastShot,
          game.notice ? h('p', {}, game.notice) : null,
          readyButton(ctx, game.online ? 'Rematch' : 'New match', ctx.newMatch),
        ),
      );
      break;
    }
  }

  if (game.error) body.push(h('p', { class: 'error' }, game.error));
  const online = game.online;
  if (online?.offline) {
    // One block, so the docked bar on a phone can give it a full-width row of its own.
    body.push(
      h(
        'div',
        { class: 'net' },
        h('p', { class: 'error' }, 'Connection lost. Reconnecting…'),
        h('p', { class: 'muted' }, `If the game is waiting on you, it holds the clock for up to ${waitText(GRACE_MS)} in total this match.`),
        h('div', { class: 'btns left' }, h('button', { onclick: () => online.retryNow() }, 'Retry now')),
      ),
    );
  }
  if (online && online.opponent && !online.opponent.connected) {
    const v = ctx.v;
    const waitingOnThem = v.waitingOnResponse ? v.respond === null : v.active !== ctx.you;
    const text = online.hold?.opponent
      ? `${ctx.oppName} lost their connection. The clock is paused while they reconnect, for up to ${waitText(online.hold.msLeft)}.`
      : waitingOnThem && v.phase !== 'roulette' && v.phase !== 'betweenRounds' && v.phase !== 'matchOver'
        ? `${ctx.oppName} is disconnected, and their reconnecting time is used up, so the clock is running.`
        : `${ctx.oppName} is disconnected.`;
    body.push(h('p', { class: 'muted net' }, text));
  }
  // Only a status you can act on is docked to the bottom of a phone screen, so Pass and the answers are never out of reach.
  const dock = (v.phase === 'playing' && ctx.myTurn) || (v.phase === 'response' && v.respond !== null);
  // When what the box says changes (your turn, an answer is needed, the round is over) it moves a little to say so.
  const says = `${v.phase}:${v.active}:${v.respond ? 1 : 0}:${v.roulette ? v.roulette.player : ''}`;
  const box = h(
    'div',
    {
      class: `status${alert ? ' alert' : ''}${dock ? ' dock' : ''}${v.phase === 'response' ? ' wide' : ''}`,
      data: { key: 'status', val: says, bump: alert ? 'shake' : ctx.myTurn ? 'turn' : 'soft' },
    },
    ...body,
  );
  // Lets a redraw in the middle of the shot animation carry on from where it was.
  // (The stylesheet's timings are for the last drink, so a shot of two starts that far back: `--el` is negative until then.)
  if (anim !== null) box.style.setProperty('--el', `${anim - (game.lastShot ? drinkAt(drinksOf(game.lastShot) - 1) : 0)}ms`);
  return box;
}

/**
 * Passing cannot be taken back, and on a phone the button sits where a thumb rests. So while there are still cards to use,
 * the first tap asks and a second tap within a few seconds passes. With nothing left to play it passes at once.
 */
function passButton(ctx: Ctx): HTMLElement {
  const { ui, v } = ctx;
  const hasOptions = v.me.hand.length > 0 || v.me.faceDown.length > 0;
  const asked = ui.passAsked > 0 && Date.now() - ui.passAsked < PASS_CONFIRM_MS;
  return h(
    'button',
    {
      class: asked ? 'primary asking' : 'primary',
      onclick: () => {
        if (!hasOptions || asked) {
          ui.passAsked = 0;
          ctx.act({ type: 'pass', player: ctx.you });
          return;
        }
        ui.passAsked = Date.now();
        ctx.refresh();
        // If nobody taps again, put the button back as it was.
        setTimeout(() => {
          if (ui.passAsked > 0 && Date.now() - ui.passAsked >= PASS_CONFIRM_MS) {
            ui.passAsked = 0;
            ctx.refresh();
          }
        }, PASS_CONFIRM_MS + 50);
      },
    },
    asked ? 'Tap again to pass' : 'Pass',
  );
}

/**
 * One thing held back until the verdict. While the shot plays it is invisible and takes no room, so the panel is the same
 * size whether the match is ending or not, and it unfolds when the verdict arrives. With no shot playing it is simply there.
 */
function heldForShot(el: number | null, child: HTMLElement): HTMLElement {
  const playing = el !== null;
  return h('div', { class: playing ? 'held-shot anim' : 'held-shot' }, h('div', { class: playing ? 'after-shot anim' : 'after-shot' }, child));
}

/**
 * What comes after the shot: the verdict and the button. While the shot animation is still playing, a short
 * line holds the same space, so nothing jumps when the result fades in.
 */
function afterShot(el: number | null, shot: Shot | null, ...children: (HTMLElement | null)[]): HTMLElement {
  const playing = el !== null;
  return h(
    'div',
    { class: playing ? 'after-slot anim' : 'after-slot' },
    playing ? h('p', { class: 'shot-wait' }, shot && drinksOf(shot) === 2 ? 'All In: here go two shots…' : 'Here goes the shot…') : null,
    h('div', { class: playing ? 'after-shot anim' : 'after-shot' }, ...children),
  );
}

/**
 * The button that moves on after a round or match. Against the bot it just does it. Between people
 * both players have to be ready, so nobody is rushed past the result.
 */
function readyButton(ctx: Ctx, label: string, solo: () => void): HTMLElement {
  const online = ctx.game.online;
  if (!online) return h('div', { class: 'btns' }, h('button', { class: 'primary cta', onclick: solo }, label));
  const mineReady = online.ready[ctx.you];
  return h(
    'div',
    { class: 'btns' },
    h('button', { class: mineReady ? 'primary' : 'primary cta', disabled: mineReady, onclick: online.sendReady }, mineReady ? `Waiting for ${ctx.oppName}…` : label),
  );
}

/** Milliseconds since this shot's animation began, or null once it has finished. */
function shotElapsed(ui: UiState, shot: Shot, room?: string): number | null {
  const now = Date.now();
  if (ui.shotSeen !== shot.id) {
    ui.shotSeen = shot.id;
    // After a page refresh the start time comes back from this tab's storage, so the animation continues.
    ui.shotStart = (room !== undefined ? recallShot(room, shot.id) : null) ?? now;
    if (room !== undefined && ui.shotStart === now) rememberShot(room, shot.id, now);
  }
  const el = now - ui.shotStart;
  return el < shotLength(shot) ? el : null;
}

/**
 * The glasses after a shot. Which glass was drunk is only for show: the engine decides the outcome,
 * and here we just draw the tray so the result is easy to read. While `elapsed` is a number the shot
 * is still playing: the glasses shuffle all looking the same, one lifts, tips, and only then shows
 * whether it was the one too many. Once it is null, or if the person prefers reduced motion, the
 * finished tray is shown at once.
 */
function shotReveal(shot: Shot, elapsed: number | null): HTMLElement {
  const n = Math.max(1, Math.round(1 / shot.chance));
  const picked = (shot.round * 3 + shot.player) % n;
  const animating = elapsed !== null;
  const tray = h(
    'div',
    {
      class: `tray-glasses revealed ${shot.eliminated ? 'ko' : 'safe'}${animating ? ' anim' : ''}`,
      label: shot.eliminated ? 'That shot was one too many' : 'The shot was held',
    },
    ...Array.from({ length: n }, (_, i) =>
      h(
        'span',
        { class: `glass${i === picked ? ' picked' : ' dim'}` },
        animating ? h('span', { class: 'pre' }, glassSprite('full')) : null,
        h('span', { class: 'post' }, glassSprite(i === picked ? 'empty' : 'full')),
      ),
    ),
  );
  // The tray's shuffle and pick belong to the last drink of the shot, so with two it holds still through the first.
  if (elapsed !== null) tray.style.setProperty('--el', `${elapsed - drinkAt(drinksOf(shot) - 1)}ms`);
  return tray;
}

function resultPanel(ctx: Ctx): HTMLElement | null {
  const r = ctx.v.lastResult;
  if (!r || !['roulette', 'betweenRounds', 'matchOver'].includes(ctx.v.phase)) return null;
  const row = (name: string, p: PlayerId) =>
    h(
      'tr',
      { class: r.winner === p ? 'won' : '', data: { key: `result-${ctx.v.round}-${p}`, enter: 'rise', group: 'result' } },
      h('th', {}, name),
      h('td', {}, r.dice[p].join(' + ')),
      h('td', {}, r.scoredTotals[p]),
      h('td', {}, r.distances[p]),
      h('td', {}, r.rewards[p] > 0 ? `-${r.rewards[p]}` : '0'),
      h('td', { class: 'final' }, r.finalDistances[p]),
    );
  // Every call from the round, both players', now that the dice are out and nothing can be given away.
  const them = ctx.you === 0 ? 1 : 0;
  const callItems = ([ctx.you, them] as PlayerId[]).flatMap((p) =>
    r.calls[p].map((c, i) => {
      const n = callNote(c, ctx.v.target, p === ctx.you ? 'you' : 'them');
      return h(
        'li',
        { class: `call ${n.tone}`, data: { key: `rcall-${matchEpoch}-${ctx.v.round}-${p}-${i}`, enter: 'rise' } },
        h('strong', {}, `${p === ctx.you ? ctx.myName : ctx.oppName}: ${n.title}`),
        h('span', {}, n.detail),
      );
    }),
  );
  return h(
    'div',
    { class: 'status result', data: { key: `result-${ctx.v.round}`, enter: 'rise' } },
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ...['', 'Dice', 'Total', 'Away', 'Bonus', 'Final'].map((t) => h('th', {}, t)))),
      h('tbody', {}, row(ctx.myName, ctx.you), row(ctx.oppName, ctx.you === 0 ? 1 : 0)),
    ),
    r.totals[0] !== r.scoredTotals[0] ? h('p', { class: 'muted' }, 'Fate Swap: the two totals traded places before scoring.') : null,
    callItems.length > 0 ? h('ul', { class: 'calls scored', label: 'Read, Double Agent and Fortune this round' }, ...callItems) : null,
    h('p', { class: 'muted' }, faceDownNote(r.revealedFaceDown, ctx.you)),
  );
}

function centre(ctx: Ctx): HTMLElement {
  return h(
    'section',
    { class: ctx.three ? 'centre three' : 'centre' },
    h(
      'div',
      { class: ctx.three ? 'plate slim' : 'plate' },
      h('span', {}, 'Closest wins'),
      h('strong', { data: { key: 'target', val: ctx.v.target, bump: 'tumble' } }, ctx.v.target),
    ),
    status(ctx),
    resultPanel(ctx),
  );
}

// ------------------------------------------------------------- on the table

const ANSWER_WORDS: Partial<Record<CardName, string>> = { Nullify: 'Cancelled by', Redirect: 'Redirected by' };

/** "Peek", "Peek and Nullify" or "Peek, Nullify and Rethrow". */
function list(names: CardName[]): string {
  const unique = names.filter((n, i) => names.indexOf(n) === i);
  if (unique.length <= 1) return unique.join('');
  return `${unique.slice(0, -1).join(', ')} and ${unique[unique.length - 1]}`;
}

function feedLine(ctx: Ctx, e: FeedEntry, newest: boolean, fresh: boolean): HTMLElement {
  const mineEntry = e.player === ctx.you;
  const base = `entry ${mineEntry ? 'by-me' : 'by-them'}${newest ? ' newest' : ''}${fresh ? ' fresh' : ''}`;
  const who = h('span', { class: 'who' }, mineEntry ? ctx.myName : ctx.oppName);
  // Older entries glide down to make room when a new one arrives at the top.
  const data = { key: `e${e.id}`, flip: '' };
  // A plain sentence: "Mara passed". The space keeps it readable when the styling is off and for a screen reader.
  const note = (text: string): HTMLElement => h('li', { class: `${base} says`, data }, who, ' ', h('span', { class: 'what' }, text));

  switch (e.kind) {
    case 'card': {
      const def = CARD_DEFS[e.card!];
      // A card that was blocked is struck off the tab. One that was redirected still happened, just somewhere else.
      const struck = !!e.answeredBy && e.answeredBy !== 'Redirect';
      return h(
        'li',
        { class: `${base} ${def.category}${struck ? ' struck' : ''}`, title: `${e.card}: ${def.text}`, data },
        who,
        h('b', { class: 'name' }, e.card),
        h('span', { class: 'cat' }, CATEGORY_LABELS[def.category]),
        e.answeredBy ? h('em', {}, `${ANSWER_WORDS[e.answeredBy] ?? 'Blocked by'} ${e.answeredBy}`) : null,
      );
    }
    case 'faceDown':
      return h('li', { class: `${base} says`, data }, who, ' ', h('span', { class: 'what' }, h('span', { class: 'back' }), 'set a card face down'));
    case 'pass':
      return note('passed');
    case 'reroll':
      return note(mineEntry ? 'rerolled the die your opponent can see' : 'rerolled the die you can see');
    case 'draw':
      return note('guessed right with Double Agent and drew a card');
    case 'refresh':
      return note(`${list(e.cards ?? [])} ${mineEntry ? 'came back into your pile' : 'came back into their pile'}`);
  }
}

/**
 * Shows what just happened, newest first, so nobody loses track. Everything on it is already public:
 * card names appear only after a card has taken effect, and never with dice, values or guesses.
 */
function table(ctx: Ctx): HTMLElement {
  const { game, ui } = ctx;
  const entries = game.feed.slice(-12).reverse();
  const newest = game.feed.length > 0 ? game.feed[game.feed.length - 1].id : 0;
  const animate = newest > ui.seenFeed;
  ui.seenFeed = newest;
  return h(
    'section',
    { class: 'feed', label: 'On the table', live: true },
    h('h2', {}, 'On the table', h('span', { class: 'no' }, `Round ${ctx.v.round}`)),
    entries.length === 0
      ? h('p', { class: 'muted' }, 'Nothing played yet this round.')
      : h('ol', {}, ...entries.map((e, i) => feedLine(ctx, e, i === 0, animate && i === 0))),
  );
}
