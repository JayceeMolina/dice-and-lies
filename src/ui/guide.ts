import { CARD_DEFS, CARD_NAMES, CATEGORIES } from '../engine/cards';
import { CATEGORY_LABELS } from './cardInputs';
import { h } from './dom';
import { reducedMotion } from './motion';

let panel: HTMLElement | undefined;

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
    'Drawing cards',
    'Each player has their own pile, and both piles hold the same cards. Every card has a fixed number of copies, shown below: the stronger the card, the fewer copies. Each round you are dealt cards at random from your own pile and your opponent is dealt from theirs, so one player being lucky never takes a card away from the other. A card you did not use stays in your hand: next round you keep it and are dealt the new cards on top.',
  ],
  [
    'Counting cards',
    'A card you play is used up for a while: it stays out of your pile for the rest of that round and the next two, then it is shuffled back in. A card played in round 2 is back for round 5. Cards you were dealt but never played are not used up: you keep them in your hand for the next round, so a hand grows by what you leave unplayed. So when your opponent has played the only copy of a card, they cannot be holding another until it comes back. The table names every card as it is played, and says when cards come back, so keep count.',
  ],
  [
    'Face-down cards',
    'Set as many as you like. Your opponent sees that you set one, never what it is or which die it guards. A defense flips only to answer an offensive card, and you choose when. Any other card can be played on a later turn for one action, or left face down as a bluff until the round ends, when it is shown and goes back to your hand. A Fortune is the exception: you choose its call when you set it down, and it takes effect on its own when the round is scored.',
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
    'On a keyboard: 1 to 9 pick a card from your hand, G opens or closes this guide, E opens the emote wheel (or lowers an emote you are holding), Y or N answers a raised glass, and Escape closes a panel. Playing and passing always take a click or a tap. On a phone, the card strip scrolls sideways, and the Pass button asks for a second tap.',
  ],
];

/**
 * The guide: the rules, then every card and how many copies each player has. It is a panel docked on the right of the screen, so you can read it while you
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
    return h(
      'section',
      { class: `guide-cat ${category}` },
      h('h3', {}, CATEGORY_LABELS[category]),
      h(
        'dl',
        {},
        ...names.map((name) => {
          const def = CARD_DEFS[name];
          return h(
            'div',
            { class: 'g-item' },
            h(
              'dt',
              {},
              name,
              h('span', { class: 'tag', title: 'How many of this card each player has in their pile' }, `${def.copies} ${def.copies === 1 ? 'copy' : 'copies'}`),
            ),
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
      ...sections,
    ),
  );
  return aside;
}

function sync(): void {
  panel ??= build();
  if (!panel.isConnected) document.body.append(panel);
  document.body.classList.toggle('guide-open', open);
  const el = panel;
  if (open) {
    el.classList.remove('closing');
    el.hidden = false;
  } else if (!el.hidden && !el.classList.contains('closing') && !reducedMotion()) {
    // It slides away first, and is taken out of the page when that is done.
    el.classList.add('closing');
    const done = (): void => {
      el.classList.remove('closing');
      if (!open) el.hidden = true;
    };
    el.addEventListener('animationend', done, { once: true });
    window.setTimeout(done, 420);
  } else if (!el.classList.contains('closing')) el.hidden = !open;
}

/** Puts the guide on the page. Call once at start-up. */
export function mountGuide(): void {
  sync();
}

export function toggleGuide(): void {
  open = !open;
  sync();
}
