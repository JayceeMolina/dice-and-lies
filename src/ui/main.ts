import { Game } from './game';
import { guideIsOpen, mountGuide, toggleGuide } from './guide';
import { freshUi, render } from './view';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element.');

const ui = freshUi();

/** Keeps the countdown bar moving without redrawing the whole screen. */
const tick = (): void => {
  const bar = document.querySelector<HTMLElement>('#timer > i');
  const left = game.msLeft();
  if (bar && left !== null && game.span > 0) {
    bar.style.width = `${Math.max(0, Math.min(100, (left / game.span) * 100))}%`;
  }
};

const draw = (): void => {
  render(root, game, ui, draw);
  tick();
};

mountGuide();
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && guideIsOpen()) {
    toggleGuide();
    draw();
  }
});
const game = new Game(draw);
window.setInterval(tick, 100);
draw();
