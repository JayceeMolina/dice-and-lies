import { CARD_DEFS, CARD_NAMES, CATEGORIES } from '../engine/cards';
import { MAX_FACE_DOWN } from '../engine/config';
import { CATEGORY_LABELS } from './cardInputs';
import { h } from './dom';

let dialog: HTMLDialogElement | undefined;

/**
 * The card guide. It is built from the engine's own card list, so the names and effects shown here
 * are always the real ones. It lives outside the main screen, so redraws never close it.
 */
function build(): HTMLDialogElement {
  const dlg = document.createElement('dialog');
  dlg.className = 'guide';
  dlg.setAttribute('aria-labelledby', 'guide-title');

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

  dlg.append(
    h(
      'div',
      { class: 'guide-head' },
      h('h2', { id: 'guide-title' }, 'Card guide'),
      h('button', { class: 'ghost', onclick: () => dlg.close() }, 'Close'),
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
        `Face-down cards are defenses or decoys. You can have ${MAX_FACE_DOWN} at a time. Your opponent sees that you set one, never what it is or which die it guards. A defense flips only to answer an offensive card, and you choose when. Any other card stays face down as a decoy: it does nothing and is shown when the round ends.`,
      ),
      h(
        'p',
        {},
        'Offensive cards act on your opponent, and they are the only cards your opponent can answer. All other cards take effect at once and tell your opponent nothing. Defense cards can only be set face down.',
      ),
      ...sections,
    ),
  );

  // A click on the dimmed area behind the card guide closes it.
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  return dlg;
}

export function openGuide(): void {
  dialog ??= build();
  if (!dialog.isConnected) document.body.append(dialog);
  if (!dialog.open) dialog.showModal();
}
