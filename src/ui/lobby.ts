import { AVATAR_COUNT, NAME_MAX, ROOM_ALPHABET, ROOM_CODE_LENGTH, cleanName, type Profile } from '../net/protocol';
import { loadProfile, saveProfile, type ServerInfo } from './api';
import { h } from './dom';
import { avatarSprite, glassSprite } from './sprites';
import { soundPanel } from '../audio/panel';

export interface LobbyActions {
  playBot(): void;
  host(profile: Profile): void;
  join(code: string, profile: Profile): void;
}

export interface LobbyState {
  info: ServerInfo | null;
  /** A message to show, such as why the last game closed or why joining failed. */
  message: string;
  busy: boolean;
}

const NAMES = ['Dealer', 'Lucky', 'Ace', 'Bluff', 'Nova', 'Pip', 'Mara', 'Rook'];

/**
 * The first screen: pick a name and a picture (no account, nothing leaves this computer except what
 * you send when you host or join), then play the bot, host a game, or join one with its code.
 * The text fields are plain inputs that are not redrawn while you type.
 */
export function renderLobby(root: HTMLElement, state: LobbyState, actions: LobbyActions): void {
  const saved = loadProfile();
  const profile: Profile = {
    name: saved ? saved.name : NAMES[Math.floor(Math.random() * NAMES.length)],
    avatar: saved && saved.avatar >= 0 && saved.avatar < AVATAR_COUNT ? saved.avatar : Math.floor(Math.random() * AVATAR_COUNT),
  };

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.value = profile.name;
  nameInput.maxLength = NAME_MAX;
  nameInput.autocomplete = 'off';
  nameInput.spellcheck = false;
  nameInput.id = 'name';
  nameInput.className = 'field';

  const codeInput = document.createElement('input');
  codeInput.type = 'text';
  codeInput.maxLength = ROOM_CODE_LENGTH;
  codeInput.placeholder = 'ABCD';
  codeInput.autocomplete = 'off';
  codeInput.autocapitalize = 'characters';
  codeInput.spellcheck = false;
  codeInput.id = 'code';
  codeInput.className = 'field code';
  codeInput.addEventListener('input', () => {
    const letters = new Set(ROOM_ALPHABET);
    codeInput.value = Array.from(codeInput.value.toUpperCase())
      .filter((c) => letters.has(c))
      .join('');
  });

  const picks: HTMLButtonElement[] = [];
  const picker = h(
    'div',
    { class: 'avatars', label: 'Choose a picture' },
    ...Array.from({ length: AVATAR_COUNT }, (_, id) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `avatar-pick${id === profile.avatar ? ' on' : ''}`;
      button.setAttribute('aria-label', `Picture ${id + 1}`);
      button.setAttribute('aria-pressed', String(id === profile.avatar));
      button.append(avatarSprite(id));
      button.addEventListener('click', () => {
        profile.avatar = id;
        picks.forEach((p, i) => {
          p.classList.toggle('on', i === id);
          p.setAttribute('aria-pressed', String(i === id));
        });
      });
      picks.push(button);
      return button;
    }),
  );

  const error = h('p', { class: 'error', live: true }, state.message);
  const current = (): Profile | null => {
    const name = cleanName(nameInput.value);
    if (!name) {
      error.textContent = 'Pick a name first.';
      nameInput.focus();
      return null;
    }
    error.textContent = '';
    const chosen = { name, avatar: profile.avatar };
    saveProfile(chosen);
    return chosen;
  };

  const online = state.info !== null;
  const withProfile = (fn: (p: Profile) => void) => () => {
    const p = current();
    if (p) fn(p);
  };

  root.replaceChildren(
    h(
      'main',
      { class: 'lobby' },
      h('div', { class: 'lobby-tools' }, soundPanel()),
      h('h1', {}, glassSprite('full'), h('span', {}, 'Dice & Lies')),
      h('p', { class: 'tagline' }, 'Roll closest to the target. Bluff with hidden cards. Whoever loses the round takes a shot of Drink Roulette.'),
      h(
        'section',
        { class: 'status' },
        h('h2', {}, 'Who are you?'),
        h('label', { class: 'plabel', for: 'name' }, 'Name (shown to your opponent)'),
        nameInput,
        h('span', { class: 'plabel' }, 'Picture'),
        picker,
        h('p', { class: 'muted' }, 'No account. Your name and picture are saved only in this browser.'),
      ),
      h(
        'section',
        { class: 'status' },
        h('h2', {}, 'Play'),
        h('div', { class: 'btns left' }, h('button', { class: 'primary', onclick: withProfile(() => actions.playBot()) }, 'Play the bot')),
        h('h3', {}, 'Play a friend'),
        online
          ? h(
              'div',
              { class: 'friend' },
              h('div', { class: 'btns left' }, h('button', { class: 'primary', disabled: state.busy, onclick: withProfile((p) => actions.host(p)) }, 'Host a game')),
              h('p', { class: 'muted' }, 'or join with a 4-letter code:'),
              h(
                'div',
                { class: 'btns left' },
                codeInput,
                h(
                  'button',
                  {
                    disabled: state.busy,
                    onclick: withProfile((p) => {
                      if (codeInput.value.length !== ROOM_CODE_LENGTH) {
                        error.textContent = 'Room codes are 4 letters.';
                        codeInput.focus();
                        return;
                      }
                      actions.join(codeInput.value, p);
                    }),
                  },
                  'Join',
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'Playing a friend needs the game server. Start it with "npm run play" and open the address it prints.'),
        error,
        lanHelp(state.info),
      ),
    ),
  );
}

function lanHelp(info: ServerInfo | null) {
  if (!info || info.public) return null;
  if (!info.lan) {
    return h(
      'p',
      { class: 'muted' },
      'Only this computer can reach the game right now. To play from your phone on the same Wi-Fi, stop the game and start it with "npm run play:lan".',
    );
  }
  return h(
    'div',
    { class: 'lan' },
    h('p', { class: 'muted' }, 'On your phone (same Wi-Fi), open:'),
    h('ul', {}, ...(info.addresses.length > 0 ? info.addresses.map((a) => h('li', {}, a)) : [h('li', {}, 'No network address found.')])),
  );
}

/** How a friend gets to this game, which depends on where the server is running. */
function joinHelp(info: ServerInfo | null) {
  if (info?.public) {
    return h('div', { class: 'lan' }, h('p', { class: 'muted' }, 'They open this link, then choose Join and type the code:'), h('ul', {}, h('li', {}, location.origin)));
  }
  if (info?.lan && info.addresses.length > 0) {
    return h('div', { class: 'lan' }, h('p', { class: 'muted' }, 'They open this on their phone or computer, then choose Join:'), h('ul', {}, ...info.addresses.map((a) => h('li', {}, a))));
  }
  return h('p', { class: 'muted' }, 'They need to open this same game and choose Join. To let a phone on your Wi-Fi in, restart with "npm run play:lan".');
}

/** Shown while the host waits for a friend to join. */
export function renderWaiting(root: HTMLElement, room: string, info: ServerInfo | null, name: string, avatar: number, cancel: () => void): void {
  root.replaceChildren(
    h(
      'main',
      { class: 'lobby' },
      h('div', { class: 'lobby-tools' }, soundPanel()),
      h('h1', {}, glassSprite('full'), h('span', {}, 'Dice & Lies')),
      h(
        'section',
        { class: 'status' },
        h('div', { class: 'whoami' }, h('span', { class: 'avatar' }, avatarSprite(avatar)), h('strong', {}, name)),
        h('p', { class: 'muted' }, 'Tell your friend this code:'),
        h('p', { class: 'room-code', label: `Room code ${room.split('').join(' ')}` }, room),
        joinHelp(info),
        h('p', { class: 'muted' }, 'Waiting for them to join…'),
        h('div', { class: 'btns left' }, h('button', { class: 'ghost', onclick: cancel }, 'Cancel')),
      ),
    ),
  );
}
