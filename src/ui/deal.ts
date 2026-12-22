import { CARD_NAMES, CATEGORIES } from '../engine/cards';
import { roundConfig } from '../engine/config';
import { Rng } from '../engine/rng';
import { blankPicks, checkPicks, fitPicks, picksTotal, suggestPicks } from '../engine/stacks';
import type { Action, CardCategory, MatchView, Picks, PlayerId } from '../engine/types';
import { DEAL_STALL_MS } from '../net/protocol';
import { CATEGORY_LABELS } from './cardInputs';
import { h } from './dom';
import { categorySprite } from './sprites';

/** What the deal panel remembers between redraws. Lives only in the browser. */
export interface DealUi {
  /** Your choice so far, for the round named in `picksRound`. */
  picks: Picks | null;
  picksRound: number;
  /** What you took last round, so "Same mix" can offer it again. */
  lastPicks: Picks | null;
}

export interface DealCtx {
  v: MatchView;
  ui: DealUi;
  you: PlayerId;
  oppName: string;
  online: boolean;
  refresh: () => void;
  act: (action: Action) => void;
}

/** The cards still in one stack, most numerous first in the order the guide lists them: "Rethrow 2, Swap 2". */
export function stackLine(left: Partial<Record<string, number>>): string {
  const parts = CARD_NAMES.filter((n) => (left[n] ?? 0) > 0).map((n) => `${n} ${left[n]}`);
  return parts.length > 0 ? parts.join(', ') : 'Empty';
}

const countOf = (left: Partial<Record<string, number>>): number => Object.values(left).reduce<number>((a, b) => a + (b ?? 0), 0);

/** Your picks for this round: kept while you work on them, thrown away when a new round's deal begins. */
function currentPicks(ctx: DealCtx): Picks {
  const { ui, v } = ctx;
  if (!ui.picks || ui.picksRound !== v.round) {
    ui.picks = blankPicks();
    ui.picksRound = v.round;
  }
  return ui.picks;
}

/**
 * The deal: before every round, including the first, you choose how many cards to take from each of the six stacks.
 * What is left in each stack is no secret (the count works it out from everything that has been shown), so this is
 * where counting pays: you know what you can draw, but not which card you will get.
 */
export function dealPanel(ctx: DealCtx): HTMLElement | null {
  const { v } = ctx;
  const deal = v.deal;
  if (!deal) return null;
  const next = roundConfig(v.round + 1);
  const picks = currentPicks(ctx);
  const total = picksTotal(picks);
  const locked = deal.chosen;
  const problem = checkPicks(picks, deal.limits, deal.handSize);
  const extra = deal.handSize - next.cards;

  const set = (c: CardCategory, n: number) => {
    if (locked) return;
    picks[c] = Math.max(0, Math.min(deal.limits[c], n));
    ctx.refresh();
  };
  const fill = (to: Picks) => {
    if (locked) return;
    for (const c of CATEGORIES) picks[c] = to[c];
    ctx.refresh();
  };

  const tiles = CATEGORIES.map((c) => {
    const size = countOf(deal.stacks[c]);
    const n = picks[c];
    const lim = deal.limits[c];
    const art = h('span', { class: 'art' }, categorySprite(c));
    return h(
      'li',
      { class: `stack ${c}${n > 0 ? ' used' : ''}` },
      h(
        'div',
        { class: 's-head' },
        art,
        h('b', {}, CATEGORY_LABELS[c]),
        h('span', { class: 's-size', label: `${size} cards left in this stack` }, `${size} left`),
      ),
      h('p', { class: 's-comp', label: 'What is left in this stack' }, stackLine(deal.stacks[c])),
      h(
        'div',
        { class: 's-step' },
        h('button', { class: 'step', label: `Take one fewer ${CATEGORY_LABELS[c]} card`, disabled: locked || n === 0, onclick: () => set(c, n - 1) }, '\u2212'),
        h('output', { label: `${CATEGORY_LABELS[c]} cards to take` }, String(n)),
        h('button', { class: 'step', label: `Take one more ${CATEGORY_LABELS[c]} card`, disabled: locked || n >= lim || total >= deal.handSize, onclick: () => set(c, n + 1) }, '+'),
        h('small', {}, lim === 0 ? 'none to take' : `up to ${lim}`),
      ),
    );
  });

  const summary = CATEGORIES.filter((c) => picks[c] > 0)
    .map((c) => `${picks[c]} ${CATEGORY_LABELS[c]}`)
    .join(', ');

  const buttons = locked
    ? null
    : h(
        'div',
        { class: 'btns' },
        h(
          'button',
          {
            class: 'ghost',
            title: 'A random hand, weighted by how much is left in each stack',
            onclick: () => {
              const sizes = Object.fromEntries(CATEGORIES.map((c) => [c, countOf(deal.stacks[c])])) as Record<CardCategory, number>;
              fill(suggestPicks(sizes, deal.limits, deal.handSize, new Rng(crypto.getRandomValues(new Uint32Array(1))[0])));
            },
          },
          'Surprise me',
        ),
        ctx.ui.lastPicks
          ? h('button', { class: 'ghost', title: 'The same mix as last round, adjusted to fit this one', onclick: () => fill(fitPicks(ctx.ui.lastPicks!, deal.limits, deal.handSize)) }, 'Same mix')
          : null,
        h(
          'button',
          {
            class: 'primary',
            disabled: problem !== null,
            onclick: () => {
              ctx.ui.lastPicks = { ...picks };
              ctx.act({ type: 'chooseHand', player: ctx.you, picks: { ...picks } });
            },
          },
          'Lock in hand',
        ),
      );

  const reshuffled = deal.reshuffled.length > 0 ? `Shuffled back together with their discards: ${deal.reshuffled.map((c) => CATEGORY_LABELS[c]).join(', ')}.` : '';

  return h(
    'div',
    { class: 'status deal wide' },
    h('p', { class: 'big' }, locked ? 'Hand locked in' : `Choose your cards for round ${v.round + 1}`),
    h(
      'p',
      { class: 'muted deal-rules' },
      `${next.dice} dice each, ${next.actions} ${next.actions === 1 ? 'action' : 'actions'} per turn. You take ${deal.handSize} ${deal.handSize === 1 ? 'card' : 'cards'}${extra > 0 ? ' (one extra, because you lost the last round)' : ''}; ${ctx.oppName} takes ${deal.opponentHandSize}.`,
    ),
    locked
      ? h('p', {}, summary ? `You took ${summary}.` : 'You locked in your hand.')
      : h('ul', { class: 'stacks' }, ...tiles),
    locked
      ? h('p', { class: 'muted', live: true }, deal.opponentChosen ? 'Dealing…' : `Waiting for ${ctx.oppName} to choose…`)
      : h(
          'p',
          { class: 'deal-total', live: true },
          h('strong', {}, `${total} of ${deal.handSize}`),
          ` chosen. `,
          deal.opponentChosen ? `${ctx.oppName} has locked in.` : '',
        ),
    reshuffled && !locked ? h('p', { class: 'muted' }, reshuffled) : null,
    buttons,
    !locked
      ? h(
          'p',
          { class: 'muted hint' },
          `Both choices are shown only once both players have locked in. You see what is left in each stack, not which card you will draw.${ctx.online ? ` If you take longer than ${Math.round(DEAL_STALL_MS / 1000)} seconds, a random hand is dealt for you.` : ''}`,
        )
      : null,
  );
}
