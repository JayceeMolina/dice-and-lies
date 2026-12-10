import { CARD_DEFS, CARD_NAMES, CATEGORIES } from '../engine/cards';
import { CATEGORY_LABELS } from './cardInputs';
import { h } from './dom';

let panel: HTMLElement | undefined;

/** Wide screens start with the guide open beside the board. Narrow ones start with it closed. */
let open = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 70rem)').matches;

export const guideIsOpen = (): boolean => open;

/**
 * The card guide. It is a panel docked on the right of the screen, so you can read it while you
 * look at the board. It is built from the engine's own card list, so the names and effects shown
 * here are always the real ones. It lives outside the main screen, so redraws never close it or
 * reset its scroll position.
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
        ...names.flatMap((name) => {
          const def = CARD_DEFS[name];
          return [
            h(
              'dt',
              {},
              name,
              def.weight < 1 ? h('span', { class: 'tag' }, 'Rare') : null,
              def.offensive ? h('span', { class: 'tag tag-off' }, 'Offensive') : null,
            ),
            h('dd', {}, def.text),
          ];
        }),
      ),
    );
  });

  aside.append(
    h(
      'div',
      { class: 'guide-head' },
      h('h2', { id: 'guide-title' }, 'Card guide'),
      h('button', { class: 'ghost', onclick: toggleGuide }, 'Close'),
    ),
    h(
      'div',
      { class: 'guide-body' },
      h(
        'p',
        {},
        'Get your dice total as close to the target as you can. The closer player wins the round. The other player spins Fate Roulette, and the odds of elimination climb with every loss.',
      ),
      h(
        'p',
        {},
        'You can set as many cards face down as you like. They are defenses or decoys. Your opponent sees that you set one, never what it is or which die it guards. A defense flips only to answer an offensive card, and you choose when. Any other card stays face down as a decoy: it does nothing and is shown when the round ends.',
      ),
      h(
        'p',
        {},
        'Offensive cards act on your opponent, and they are the only cards your opponent can answer. Defense cards can only be set face down. Once a card has taken effect, its name appears in "On the table" for both players, but never the dice, numbers or guesses behind it.',
      ),
      ...sections,
    ),
  );
  return aside;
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
