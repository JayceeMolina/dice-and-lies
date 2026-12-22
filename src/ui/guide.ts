import { CARD_DEFS, CARD_NAMES, CATEGORIES } from '../engine/cards';
import { unseen } from '../engine/stacks';
import type { CardCategory, CardName, MatchView } from '../engine/types';
import { CATEGORY_LABELS } from './cardInputs';
import { h } from './dom';

let panel: HTMLElement | undefined;
/** The parts of the panel that change as the game goes on, so a redraw never has to rebuild it. */
const live = {
  pips: new Map<CardName, { box: HTMLElement; pips: HTMLElement[]; left: HTMLElement }>(),
  stacks: new Map<CardCategory, HTMLElement>(),
};

/** Wide screens start with the guide open beside the board. Narrow ones start with it closed. */
let open = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 70rem)').matches;

export const guideIsOpen = (): boolean => open;

/** The short rules shown above the cards. Each one is a heading and one or two plain sentences. */
const BASICS: Array<[string, string]> = [
  [
    'Winning a round',
    'Get your dice total closest to the target. The closer player wins. The other player takes a shot of Drink Roulette, a check of their tolerance. Every loss lowers it, so the chance of passing out climbs from 1 in 6 to certain.',
  ],
  [
    'Choosing your cards',
    'Cards live in six stacks, one for each kind. Before every round, the first included, you secretly choose how many cards to take from each stack. You pick the stack, the stack picks the card. Both choices are shown together once both of you have locked in, so nobody gets the first pick. You can take at most a third of a stack, and at most half your hand from one stack. Whoever lost the last round takes one extra card.',
  ],
  [
    'Counting cards',
    'Every card has a fixed number of copies. A card is named on the table when it takes effect, and when a round ends both players show the cards they never used. All of it goes to the open pile, and a stack that runs low is shuffled back together with it. So you can always work out what is left. The count below does the sums for you.',
  ],
  [
    'What you know about their hand',
    'You can see how many cards of each kind your opponent still holds, never which ones. Put that next to the count and you can reason about it: if both Nullify copies are in the open, nothing they hold can cancel your next attack outright.',
  ],
  [
    'Gone for good',
    'Peek, Jam and Fate Swap vanish once played. That copy never comes back this match. One that was never played goes back to its stack at the end of the round.',
  ],
  [
    'Face-down cards',
    'Set as many as you like. Your opponent sees that you set one, never what it is or which die it guards. A defense flips only to answer an offensive card, and you choose when. Any other card can be played on a later turn for one action, or left face down as a bluff until the round ends.',
  ],
  [
    'Offensive cards',
    'They act on your opponent, and they are the only cards your opponent can answer. Defenses can only be set face down.',
  ],
  [
    'On the table',
    'Once a card has taken effect, its name shows for both players. The dice, numbers and guesses behind it never do.',
  ],
  [
    'Shortcuts',
    'On a keyboard: 1 to 9 pick a card from your hand, G opens or closes this guide, and Escape closes a panel. Playing and passing always take a click or a tap. On a phone, the card strip scrolls sideways, and the Pass button asks for a second tap.',
  ],
];

/** What each square in the count means. Shape and fill carry the meaning, so it does not rely on colour. */
const KEY: Array<[string, string]> = [
  ['mine', 'Yours'],
  ['open', 'In the open'],
  ['gone', 'Gone for good'],
  ['unseen', 'Unseen'],
];

/**
 * The guide: the rules, then every card with a live count of its copies. It is a panel docked on the right of the screen, so you can read it while you
 * look at the board. It is built from the engine's own card list, so the names and effects shown
 * here are always the real ones. It lives outside the main screen, so redraws never close it or
 * reset its scroll position. The header button shows and hides it, and so does the Escape key.
 */
function build(): HTMLElement {
  const aside = document.createElement('aside');
  aside.className = 'guide';
  aside.setAttribute('aria-labelledby', 'guide-title');

  const sections = CATEGORIES.map((category) => {
    const names = CARD_NAMES.filter((n) => CARD_DEFS[n].category === category);
    const total = names.reduce((n, name) => n + CARD_DEFS[name].copies, 0);
    const stack = h('p', { class: 'g-stack' }, `${total} cards in the full stack`);
    live.stacks.set(category, stack);
    return h(
      'section',
      { class: `guide-cat ${category}` },
      h('h3', {}, CATEGORY_LABELS[category]),
      stack,
      h(
        'dl',
        {},
        ...names.map((name) => {
          const def = CARD_DEFS[name];
          const pips = Array.from({ length: def.copies }, () => h('span', { class: 'pip unseen' }));
          const box = h('span', { class: 'pips' }, ...pips);
          const left = h('span', { class: 'g-left' }, `${def.copies} ${def.copies === 1 ? 'copy' : 'copies'}`);
          live.pips.set(name, { box, pips, left });
          return h(
            'div',
            { class: 'g-item' },
            h('dt', {}, name, def.vanishes ? h('span', { class: 'tag', title: 'Once played, this copy is gone for the rest of the match' }, 'Vanishes') : null, left, box),
            h('dd', {}, def.text),
          );
        }),
      ),
    );
  });

  aside.append(
    h('div', { class: 'guide-head' }, h('h2', { id: 'guide-title' }, 'Guide')),
    h(
      'div',
      { class: 'guide-body' },
      h(
        'ul',
        { class: 'guide-basics' },
        ...BASICS.map(([title, text]) => h('li', {}, h('b', {}, title), text)),
      ),
      h(
        'div',
        { class: 'guide-key', label: 'What each square in the count means' },
        h('b', {}, 'Count'),
        h('p', { class: 'muted' }, 'One square for each copy of a card.'),
        h('ul', {}, ...KEY.map(([kind, text]) => h('li', {}, h('span', { class: `pip ${kind}` }), text))),
        h('p', { class: 'muted' }, 'Unseen copies are in a stack or in your opponent\'s hand.'),
      ),
      ...sections,
    ),
  );
  return aside;
}

const KIND_WORDS: Record<string, string> = { mine: 'yours', open: 'in the open', gone: 'gone for good', unseen: 'unseen' };

/**
 * Brings the count up to date with what you can see. It only changes classes and text on the panel that is already
 * there, so it never closes the guide or moves its scroll. Pass null where there is no game (the lobby).
 */
export function updateGuide(view: MatchView | null): void {
  panel ??= build();
  for (const name of CARD_NAMES) {
    const entry = live.pips.get(name);
    if (!entry) continue;
    const copies = CARD_DEFS[name].copies;
    const c = view?.count;
    const kinds: string[] = [];
    if (c) {
      const gone = Math.min(copies, c.gone[name] ?? 0);
      const open = Math.min(copies - gone, c.open[name] ?? 0);
      const mine = Math.min(copies - gone - open, c.mine[name] ?? 0);
      for (let i = 0; i < mine; i++) kinds.push('mine');
      for (let i = 0; i < open; i++) kinds.push('open');
      for (let i = 0; i < gone; i++) kinds.push('gone');
    }
    while (kinds.length < copies) kinds.push('unseen');
    entry.pips.forEach((pip, i) => {
      pip.className = `pip ${kinds[i]}`;
    });
    const parts = (['mine', 'open', 'gone', 'unseen'] as const)
      .map((k) => [k, kinds.filter((x) => x === k).length] as const)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${KIND_WORDS[k]}`);
    entry.box.setAttribute('role', 'img');
    entry.box.setAttribute('aria-label', `${name}, ${copies} ${copies === 1 ? 'copy' : 'copies'}: ${parts.join(', ')}`);
    if (view && c) {
      const left = unseen(name, c);
      entry.left.textContent = left === 0 ? 'none unseen' : `${left} unseen`;
    } else {
      entry.left.textContent = `${copies} ${copies === 1 ? 'copy' : 'copies'}`;
    }
  }
  for (const category of CATEGORIES) {
    const line = live.stacks.get(category);
    if (!line) continue;
    const full = CARD_NAMES.filter((n) => CARD_DEFS[n].category === category).reduce((n, name) => n + CARD_DEFS[name].copies, 0);
    line.textContent = view
      ? `${view.stackSizes[category]} in the stack. Your opponent holds ${view.opponent.unplayed[category]}.`
      : `${full} cards in the full stack`;
  }
}

function sync(): void {
  panel ??= build();
  if (!panel.isConnected) document.body.append(panel);
  panel.hidden = !open;
  document.body.classList.toggle('guide-open', open);
}

/** Puts the guide on the page. Call once at start-up. */
export function mountGuide(): void {
  sync();
}

export function toggleGuide(): void {
  open = !open;
  sync();
}
