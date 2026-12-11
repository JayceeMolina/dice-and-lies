import { CARD_DEFS } from '../engine/cards';
import { lossesToChance } from '../engine/config';
import type { Action, Card, CardCategory, CardName, CardParams, MatchView, PlayerId } from '../engine/types';
import { CATEGORY_LABELS, inputsFor } from './cardInputs';
import { h, type Child } from './dom';
import { YOU, type Game, type Shot } from './game';
import { guideIsOpen, toggleGuide } from './guide';
import { categorySprite, glassSprite } from './sprites';
import { odds, type FeedEntry } from './text';

/** What you have selected on screen. Lives only in the browser, never in the engine. */
export interface UiState {
  selected: { cardId: number; down: boolean } | null;
  params: CardParams;
  link: number | null;
  /** Dice ticked for the free reroll, or null while that panel is closed. */
  rerolling: number[] | null;
  /** Newest "On the table" entry already drawn, so only a new one is highlighted. */
  seenFeed: number;
}

export const freshUi = (): UiState => ({ selected: null, params: {}, link: null, rerolling: null, seenFeed: 0 });

interface Ctx {
  game: Game;
  ui: UiState;
  v: MatchView;
  myTurn: boolean;
  refresh: () => void;
  act: (action: Action) => void;
  newMatch: () => void;
}

type Seat = MatchView['me'] | MatchView['opponent'];
type Respond = NonNullable<MatchView['respond']>;

export function render(root: HTMLElement, game: Game, ui: UiState, refresh: () => void): void {
  const v = game.view;
  const ctx: Ctx = {
    game,
    ui,
    v,
    myTurn: v.phase === 'playing' && v.active === YOU,
    refresh,
    act: (action) => {
      const result = game.act(action);
      if (result.ok) Object.assign(ui, freshUi(), { seenFeed: ui.seenFeed });
      refresh();
    },
    newMatch: () => {
      game.newMatch();
      Object.assign(ui, freshUi());
      refresh();
    },
  };

  root.replaceChildren(
    h(
      'header',
      { class: 'top' },
      h('h1', {}, glassSprite('full'), h('span', {}, 'Dice & Lies')),
      h('p', { class: 'round' }, `Round ${v.round}, ${v.me.dice.length} dice each, ${v.actionsPerTurn} ${v.actionsPerTurn === 1 ? 'action' : 'actions'} per turn`),
      h(
        'button',
        { class: 'ghost', onclick: () => { toggleGuide(); refresh(); } },
        guideIsOpen() ? 'Hide card guide' : 'Card guide',
      ),
      h('button', { class: 'ghost', onclick: ctx.newMatch }, 'New match'),
    ),
    h(
      'main',
      { class: 'table' },
      h('div', { class: 'layout' }, table(ctx), h('div', { class: 'felt' }, opponent(ctx), centre(ctx), mine(ctx))),
    ),
  );
}

// ------------------------------------------------------------------- dice

const PIP_CELLS: number[][] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

function die(value: number | null, cls = ''): HTMLElement {
  if (value === null) return h('span', { class: `die unknown ${cls}`, label: 'Unknown die' }, '?');
  const cells = Array.from({ length: 9 }, (_, i) => h('i', { class: PIP_CELLS[value].includes(i) ? 'pip' : '' }));
  return h('span', { class: `die ${cls}`, label: `Die showing ${value}` }, ...cells);
}

function seatNotes(seat: Seat, i: number, mineSeat: boolean, blind: boolean, peeked: boolean): string[] {
  const notes: string[] = [];
  if (i === seat.visibleDie) notes.push(mineSeat ? 'opponent sees this' : 'you see this');
  if (peeked) notes.push('you peeked');
  if (blind) notes.push('hidden by Distortion');
  if (seat.lockedAll[i]) notes.push('locked');
  return notes;
}

function slot(value: number | null, i: number, seat: Seat, mineSeat: boolean): HTMLElement {
  const notes = seatNotes(seat, i, mineSeat, mineSeat && value === null, !mineSeat && value !== null && i !== seat.visibleDie);
  return h(
    'div',
    { class: 'slot' },
    die(value, i === seat.visibleDie ? 'seen' : ''),
    h('small', {}, `Die ${i + 1}`),
    h('small', {}, notes.join(', ') || '\u00a0'),
  );
}

/**
 * Drink Roulette progress: six glasses. Each loss drains one, and the last glass is the spiked one.
 * The number beside them is the chance of being knocked out on the next loss.
 */
function shots(losses: number): HTMLElement {
  const next = Math.min(losses + 1, 6);
  return h(
    'div',
    { class: 'shots', label: `Drink Roulette: ${losses} of 6 glasses drained` },
    h(
      'ol',
      { class: 'glasses' },
      ...[1, 2, 3, 4, 5, 6].map((n) =>
        h(
          'li',
          {
            class: n <= losses ? 'gone' : n === next ? 'next' : '',
            title: `Loss ${n}: ${odds(lossesToChance(n))} chance of being knocked out`,
          },
          glassSprite(n <= losses ? 'empty' : n === 6 ? 'spiked' : 'full'),
        ),
      ),
    ),
    h('span', { class: 'odds' }, losses >= 6 ? 'Out' : `Next loss: ${odds(lossesToChance(next))}`),
  );
}

function seatHead(name: string, losses: number, jammed: boolean): HTMLElement {
  return h(
    'div',
    { class: 'seat-head' },
    h('h2', {}, name),
    h('p', { class: 'lossline' }, `${losses} ${losses === 1 ? 'loss' : 'losses'}`),
    jammed ? h('span', { class: 'badge' }, 'Jammed') : null,
    shots(losses),
  );
}

// ------------------------------------------------------------------ seats

function opponent(ctx: Ctx): HTMLElement {
  const o = ctx.v.opponent;
  const backs = Array.from({ length: o.handSize }, () => h('span', { class: 'back' }));
  const slots =
    o.faceDownCount > 0
      ? Array.from({ length: o.faceDownCount }, () => h('span', { class: 'fd filled' }, 'Face down'))
      : [h('span', { class: 'fd' }, 'No face-down cards')];
  return h(
    'section',
    { class: 'seat' },
    seatHead('Opponent', o.losses, o.jammed),
    h('div', { class: 'dice' }, ...o.dice.map((d, i) => slot(d, i, o, false))),
    h(
      'div',
      { class: 'tray' },
      h('div', { class: 'backs', label: `${o.handSize} cards in hand` }, ...backs, h('small', {}, `${o.handSize} cards`)),
      h('div', { class: 'fds' }, ...slots),
    ),
  );
}

function cardEl(card: Card, selected: boolean, onclick: () => void, note?: string): HTMLElement {
  const def = CARD_DEFS[card.name];
  return h(
    'button',
    { class: `card ${def.category}${selected ? ' sel' : ''}`, onclick },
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
    h('strong', {}, hiddenCount > 0 ? `${total} + ?` : String(total)),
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
    seatHead('You', m.losses, m.jammed),
    h('div', { class: 'dice' }, ...m.dice.map((d, i) => slot(d, i, m, true))),
    totalLine(ctx),
    rerollBox(ctx),
    m.faceDown.length > 0
      ? h(
          'div',
          { class: 'row' },
          h('h3', {}, 'Face down'),
          ...m.faceDown.map((f) =>
            cardEl(
              f.card,
              ui.selected?.cardId === f.card.id,
              () => choose(f.card.id, true),
              f.linkedDie !== null
                ? `Guards die ${f.linkedDie + 1}`
                : CARD_DEFS[f.card.name].category === 'defense'
                  ? 'Answers any offensive card'
                  : 'Costs an action to play',
            ),
          ),
        )
      : null,
    h(
      'div',
      { class: 'row' },
      h('h3', {}, 'Your hand'),
      ...(m.hand.length > 0
        ? m.hand.map((c) => cardEl(c, ui.selected?.cardId === c.id, () => choose(c.id, false)))
        : [h('p', { class: 'muted' }, 'No cards left.')]),
    ),
    cardPanel(ctx),
  );
}

// ------------------------------------------------------------ free reroll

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
  const toggle = (i: number) => {
    ui.rerolling = picks.includes(i) ? picks.filter((x) => x !== i) : [...picks, i].sort((a, b) => a - b);
    ctx.refresh();
  };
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
      h('button', { class: 'primary', disabled: picks.length === 0, onclick: () => ctx.act({ type: 'reroll', player: YOU, dice: picks }) }, 'Reroll selected'),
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

const dieOpts = (values: Array<number | null>, off: (i: number) => boolean): Opt[] =>
  values.map((d, i) => ({
    value: i,
    disabled: off(i),
    content: h('span', { class: 'optdie' }, die(d, 'mini'), `Die ${i + 1}`),
  }));

const NUMBERS: Opt[] = [1, 2, 3, 4, 5, 6].map((n) => ({ value: n, content: String(n) }));

function cardPanel(ctx: Ctx): HTMLElement | null {
  const { ui, v } = ctx;
  const sel = ui.selected;
  if (!sel) return null;
  const card = sel.down
    ? v.me.faceDown.find((f) => f.card.id === sel.cardId)?.card
    : v.me.hand.find((c) => c.id === sel.cardId);
  if (!card) {
    ui.selected = null;
    return null;
  }
  const def = CARD_DEFS[card.name];
  const params = ui.params;
  const set = (patch: Partial<CardParams>) => {
    ui.params = { ...ui.params, ...patch };
    ctx.refresh();
  };
  const parts: Child[] = [h('h3', {}, card.name), h('p', {}, def.text)];

  const answerOnly = sel.down && def.category === 'defense';
  for (const kind of answerOnly ? [] : inputsFor(card.name)) {
    switch (kind) {
      case 'die':
        parts.push(
          picker('Your die', dieOpts(v.me.dice, (i) => v.me.lockedAll[i]), params.die, (x) =>
            set({ die: x as number }),
          ),
        );
        break;
      case 'target':
      case 'hiddenTarget':
        parts.push(
          picker(
            'Their die',
            dieOpts(
              v.opponent.dice,
              (i) =>
                (card.name !== 'Read' && card.name !== 'Peek' && v.opponent.lockedAll[i]) ||
                (kind === 'hiddenTarget' && i === v.opponent.visibleDie) ||
                (card.name === 'Peek' && v.opponent.dice[i] !== null),
            ),
            params.target,
            (x) => set({ target: x as number }),
          ),
        );
        break;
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
            ],
            params.call,
            (x) => set({ call: x as 'above' | 'below' }),
          ),
        );
        break;
    }
  }

  if (!sel.down && def.needsLink) {
    parts.push(
      picker('Link it to one of your dice', dieOpts(v.me.dice, () => false), ui.link ?? undefined, (x) => {
        ui.link = x as number;
        ctx.refresh();
      }),
    );
  }

  const buttons: Child[] = [];
  if (sel.down) {
    if (answerOnly) {
      parts.push(
        h('p', { class: 'muted' }, 'This defense can answer an offensive card. When one is played against you, you choose whether to flip it.'),
      );
    } else {
      buttons.push(
        h('button', { class: 'primary', disabled: !ctx.myTurn, onclick: () => ctx.act({ type: 'flip', player: YOU, cardId: card.id, params }) }, 'Play card'),
      );
      parts.push(
        h('p', { class: 'muted' }, 'Playing a face-down card costs an action, like playing it from your hand. Leave it and it stays a bluff until the round ends.'),
      );
    }
  } else {
    if (def.category !== 'defense') {
      buttons.push(
        h('button', { class: 'primary', disabled: !ctx.myTurn, onclick: () => ctx.act({ type: 'play', player: YOU, cardId: card.id, params }) }, 'Play card'),
      );
    }
    buttons.push(
      h(
        'button',
        {
          disabled: !ctx.myTurn,
          onclick: () => ctx.act({ type: 'setFaceDown', player: YOU, cardId: card.id, linkedDie: ui.link ?? undefined }),
        },
        'Set face down',
      ),
    );
  }
  buttons.push(
    h('button', { class: 'ghost', onclick: () => { ui.selected = null; ctx.refresh(); } }, 'Close'),
  );
  parts.push(h('div', { class: 'btns' }, ...buttons));
  if (!ctx.myTurn) parts.push(h('p', { class: 'muted' }, 'You can use cards on your turn.'));
  return h('div', { class: 'panel' }, ...parts);
}

// ----------------------------------------------------------------- centre

function timer(): HTMLElement {
  return h('div', { class: 'timer', id: 'timer' }, h('i'));
}

function responseBody(ctx: Ctx, r: Respond): Child[] {
  const buttons: Child[] = [];
  for (const o of r.options) {
    if (o.name === 'Redirect') {
      ctx.v.me.dice.forEach((_, i) => {
        if (i === o.linkedDie) return;
        buttons.push(
          h('button', { class: 'primary', onclick: () => ctx.act({ type: 'respond', player: YOU, use: o.cardId, redirectTo: i }) }, `Flip Redirect to die ${i + 1}`),
        );
      });
    } else {
      buttons.push(
        h('button', { class: 'primary', onclick: () => ctx.act({ type: 'respond', player: YOU, use: o.cardId }) }, `Flip ${o.name}`),
      );
    }
  }
  buttons.push(h('button', { onclick: () => ctx.act({ type: 'respond', player: YOU }) }, 'Let it through'));
  // The same words every time: you learn that an offensive card was played, and nothing else.
  return [
    h('p', {}, 'Opponent played an offensive card.'),
    h('p', { class: 'muted' }, 'Flip a defense that fits, or let it through.'),
    timer(),
    h('div', { class: 'btns' }, ...buttons),
  ];
}

function status(ctx: Ctx): HTMLElement {
  const { v, game } = ctx;
  const body: Child[] = [];
  let alert = false;

  switch (v.phase) {
    case 'playing':
      if (ctx.myTurn) {
        const left = v.actionsLeft;
        body.push(
          h('p', {}, `Your turn, ${left} ${left === 1 ? 'action' : 'actions'} left (turn ${v.turnsTaken[YOU] + 1} of ${v.turnCap}). Play a card, set one face down, or pass.`),
          timer(),
          h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: () => ctx.act({ type: 'pass', player: YOU }) }, 'Pass')),
        );
      } else {
        body.push(h('p', {}, 'Opponent is thinking…'));
      }
      break;
    case 'response':
      if (v.respond) {
        alert = true;
        body.push(...responseBody(ctx, v.respond));
      } else {
        body.push(h('p', {}, 'Opponent is thinking…'));
      }
      break;
    case 'roulette':
      if (v.roulette) {
        const you = v.roulette.player === YOU;
        const who = you ? 'You lost the round and take' : 'Opponent lost the round and takes';
        const n = Math.max(1, Math.round(1 / v.roulette.chance));
        body.push(
          h('p', { class: 'big' }, 'Drink Roulette'),
          h(
            'p',
            {},
            n === 1
              ? `${who} the last glass, and it is spiked.`
              : `${who} a shot. One of these ${n} glasses is spiked (${odds(v.roulette.chance)}).`,
          ),
          h('div', { class: 'tray-glasses' }, ...Array.from({ length: n }, () => h('span', { class: 'glass' }, glassSprite('full')))),
          h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: () => ctx.act({ type: 'spinRoulette' }) }, you ? 'Take the shot' : 'Watch the shot')),
        );
      }
      break;
    case 'betweenRounds':
      body.push(
        game.lastShot ? shotReveal(game.lastShot) : null,
        h('p', {}, game.notice || (v.lastResult?.winner === null ? 'Tie. Nobody takes a shot.' : 'Round complete.')),
        h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: () => ctx.act({ type: 'nextRound' }) }, `Start round ${v.round + 1}`)),
      );
      break;
    case 'matchOver':
      body.push(
        h('p', { class: 'big' }, v.winner === YOU ? 'You win the match.' : 'Opponent wins the match.'),
        game.lastShot ? shotReveal(game.lastShot) : null,
        game.notice ? h('p', {}, game.notice) : null,
        h('div', { class: 'btns' }, h('button', { class: 'primary', onclick: ctx.newMatch }, 'New match')),
      );
      break;
  }

  if (game.error) body.push(h('p', { class: 'error' }, game.error));
  return h('div', { class: alert ? 'status alert' : 'status' }, ...body);
}

/**
 * The glasses after a shot. Which glass was drunk is only for show: the engine decides the outcome,
 * and here we just draw the tray so the result is easy to read.
 */
function shotReveal(shot: Shot): HTMLElement {
  const n = Math.max(1, Math.round(1 / shot.chance));
  const picked = (shot.round * 3 + shot.player) % n;
  const spiked = shot.eliminated ? picked : (picked + 1) % n;
  return h(
    'div',
    { class: 'tray-glasses revealed', label: shot.eliminated ? 'The spiked glass was drunk' : 'The shot was safe' },
    ...Array.from({ length: n }, (_, i) =>
      h(
        'span',
        { class: `glass${i === picked ? ' picked' : ' dim'}` },
        glassSprite(i === spiked ? 'spiked' : i === picked ? 'empty' : 'full'),
      ),
    ),
  );
}

function resultPanel(ctx: Ctx): HTMLElement | null {
  const r = ctx.v.lastResult;
  if (!r || !['roulette', 'betweenRounds', 'matchOver'].includes(ctx.v.phase)) return null;
  const row = (name: string, p: PlayerId) =>
    h(
      'tr',
      {},
      h('th', {}, name),
      h('td', {}, r.dice[p].join(' + ')),
      h('td', {}, r.scoredTotals[p]),
      h('td', {}, r.distances[p]),
      h('td', {}, r.rewards[p] > 0 ? `-${r.rewards[p]}` : '0'),
      h('td', { class: 'final' }, r.finalDistances[p]),
    );
  const names = (cards: Card[]) => (cards.length > 0 ? cards.map((c) => c.name).join(', ') : 'none');
  return h(
    'div',
    { class: 'status result' },
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, ...['', 'Dice', 'Total', 'Away', 'Bonus', 'Final'].map((t) => h('th', {}, t)))),
      h('tbody', {}, row('You', 0), row('Opponent', 1)),
    ),
    r.totals[0] !== r.scoredTotals[0] ? h('p', { class: 'muted' }, 'Fate Swap: the two totals traded places before scoring.') : null,
    h('p', { class: 'muted' }, `Still face down: you had ${names(r.revealedFaceDown[0])}; opponent had ${names(r.revealedFaceDown[1])}.`),
  );
}

function centre(ctx: Ctx): HTMLElement {
  return h(
    'section',
    { class: 'centre' },
    h('div', { class: 'plate' }, h('span', {}, 'Closest wins'), h('strong', {}, ctx.v.target)),
    status(ctx),
    resultPanel(ctx),
  );
}

// ------------------------------------------------------------- on the table

const ANSWER_WORDS: Partial<Record<CardName, string>> = { Nullify: 'Cancelled by', Redirect: 'Redirected by' };

function feedLine(e: FeedEntry, newest: boolean, fresh: boolean): HTMLElement {
  const mineEntry = e.player === YOU;
  const base = `entry ${mineEntry ? 'by-me' : 'by-them'}${newest ? ' newest' : ''}${fresh ? ' fresh' : ''}`;
  const who = h('span', { class: 'who' }, mineEntry ? 'You' : 'Opponent');
  const note = (text: string): HTMLElement => h('li', { class: base }, who, h('span', { class: 'what' }, text));

  switch (e.kind) {
    case 'card': {
      const def = CARD_DEFS[e.card!];
      return h(
        'li',
        { class: `${base} ${def.category}`, title: `${e.card}: ${def.text}` },
        who,
        h('b', { class: 'name' }, e.card),
        h('span', { class: 'cat' }, CATEGORY_LABELS[def.category]),
        e.answeredBy ? h('em', {}, `${ANSWER_WORDS[e.answeredBy] ?? 'Blocked by'} ${e.answeredBy}`) : null,
      );
    }
    case 'faceDown':
      return h('li', { class: base }, who, h('span', { class: 'what' }, h('span', { class: 'back' }), 'set a card face down'));
    case 'pass':
      return note('passed');
    case 'reroll':
      return note(mineEntry ? 'rerolled the die your opponent can see' : 'rerolled the die you can see');
    case 'draw':
      return note('guessed right with Double Agent and drew a card');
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
    h('h2', {}, 'On the table'),
    entries.length === 0
      ? h('p', { class: 'muted' }, 'Nothing played yet this round.')
      : h('ol', {}, ...entries.map((e, i) => feedLine(e, i === 0, animate && i === 0))),
  );
}
