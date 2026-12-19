/**
 * The sound panel: a button that opens a small box of sliders and mute buttons. The screen is redrawn from
 * scratch often, so this element is built once and moved into each new page, the same way the 3D canvas is.
 * That keeps a slider from being swept away while someone is dragging it.
 */
import { sound } from './engine';
import { CHANNELS, SOUND_LABELS, type MuteKey, type Slider } from './settings';

let panel: HTMLElement | null = null;
/** Slides the open box back on screen; set once the panel is built. */
let fitPanel: () => void = () => {};

const SLIDERS: Slider[] = ['master', ...CHANNELS];

function row(key: Slider): HTMLElement {
  const mute: MuteKey = key === 'master' ? 'all' : key;
  const id = `snd-${key}`;
  const label = document.createElement('label');
  label.htmlFor = id;
  label.textContent = SOUND_LABELS[key];

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.id = id;
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  slider.setAttribute('aria-valuetext', '');
  slider.addEventListener('input', () => {
    sound.setVolume(key, Number(slider.value) / 100);
    // Moving the slider means they want to hear it: take the mute off.
    if (sound.settings.muted[mute]) sound.setMuted(mute, false);
    // A short tick, so the effects slider can be judged by ear.
    if (key === 'effects' || key === 'master') sound.play('chip');
  });

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ghost mute';
  button.dataset.quiet = '';
  button.addEventListener('click', () => sound.setMuted(mute, !sound.settings.muted[mute]));

  const refresh = () => {
    const v = Math.round(sound.settings.volume[key] * 100);
    const off = sound.settings.muted[mute];
    slider.value = String(v);
    slider.setAttribute('aria-valuetext', off ? `${v} percent, muted` : `${v} percent`);
    slider.style.setProperty('--fill', `${v}%`);
    button.textContent = off ? 'Muted' : 'On';
    button.setAttribute('aria-pressed', String(off));
    button.setAttribute('aria-label', `${off ? 'Unmute' : 'Mute'} ${SOUND_LABELS[key].toLowerCase()}`);
    button.classList.toggle('is-muted', off);
    wrap.classList.toggle('is-muted', off);
  };
  const wrap = document.createElement('div');
  wrap.className = 'snd-row';
  wrap.append(label, slider, button);
  sound.onChange(refresh);
  refresh();
  return wrap;
}

/** The panel, built the first time it is asked for. */
export function soundPanel(): HTMLElement {
  if (panel) return panel;
  const root = document.createElement('div');
  root.className = 'sound';
  root.dataset.quiet = '';

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'ghost';
  toggle.id = 'snd-toggle';
  toggle.setAttribute('aria-haspopup', 'true');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'snd-box');

  const box = document.createElement('div');
  box.id = 'snd-box';
  box.className = 'snd-box';
  box.hidden = true;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Sound settings');
  const title = document.createElement('p');
  title.className = 'snd-title';
  title.textContent = 'Sound';
  const note = document.createElement('p');
  note.className = 'muted snd-note';
  note.textContent = 'All sounds are made on your computer. Your choices stay in this browser.';
  box.append(title, ...SLIDERS.map(row), note);

  /** The box hangs from the button, and where the button sits depends on how the header wraps: slide the box back on screen. */
  const fit = () => {
    box.style.translate = '';
    if (box.hidden || getComputedStyle(box).position === 'fixed') return;
    const r = box.getBoundingClientRect();
    const edge = 8;
    const left = Math.min(0, document.documentElement.clientWidth - edge - r.right);
    const shift = left + Math.max(0, edge - (r.left + left));
    if (shift !== 0) box.style.translate = `${Math.round(shift)}px 0`;
  };
  fitPanel = fit;
  const setOpen = (open: boolean) => {
    box.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    fit();
  };
  window.addEventListener('resize', fit);
  toggle.addEventListener('click', () => setOpen(box.hidden));
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !box.hidden) {
      setOpen(false);
      toggle.focus();
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (!box.hidden && e.target instanceof Node && !root.contains(e.target)) setOpen(false);
  });

  const label = () => {
    const s = sound.settings;
    toggle.textContent = s.muted.all || s.volume.master === 0 ? 'Sound: off' : 'Sound';
    toggle.title = 'Volume, music and sound effects';
  };
  sound.onChange(label);
  label();

  root.append(toggle, box);
  panel = root;
  return root;
}

/**
 * Call before the screen is redrawn, and call what it returns afterwards: moving the panel into the new page
 * would otherwise drop the keyboard focus from a slider someone is adjusting.
 */
export function holdSoundFocus(): () => void {
  const el = document.activeElement;
  const id = el instanceof HTMLElement && panel?.contains(el) ? el.id : '';
  return () => {
    fitPanel();
    if (id) document.getElementById(id)?.focus({ preventScroll: true });
  };
}
