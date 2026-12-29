import { BOT_CHARACTERS, BOT_LEVELS, type BotLevel } from '../bot/levels';
import { AVATAR_COUNT, NAME_MAX, PATRON_COUNT, ROOM_ALPHABET, ROOM_CODE_LENGTH, cleanName, type Profile } from '../net/protocol';
import { loadLevel, loadProfile, saveLevel, saveProfile, type ServerInfo, type Session } from './api';
import { h } from './dom';
import { avatarSprite, glassSprite } from './sprites';
import { soundPanel } from '../audio/panel';

export interface LobbyActions {
  playBot(level: BotLevel): void;
  host(profile: Profile): void;
  join(code: string, profile: Profile): void;
  /** Go back into the game this browser was in before the page was closed. */
  rejoin(): void;
  /** Forget that game. */
  forget(): void;
}

export interface LobbyState {
  info: ServerInfo | null;
  /** A message to show, such as why the last game closed or why joining failed. */
  message: string;
  busy: boolean;
  /** A game this browser was in that is still open on the server, offered as "Rejoin". */
  rejoin: Session | null;
  /** A room code from an invite link, to fill into the join box. */
  invite: string | null;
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
    avatar: saved && saved.avatar >= 0 && saved.avatar < AVATAR_COUNT ? saved.avatar : Math.floor(Math.random() * PATRON_COUNT),
  };
  let level = loadLevel();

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
  if (state.invite) codeInput.value = state.invite;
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

  // Who to play offline: three bots, each with a face and a way of playing.
  const playButton = h('button', { class: 'primary' }, '');
  const rivalButtons: HTMLButtonElement[] = [];
  const showLevel = (): void => {
    rivalButtons.forEach((b, i) => {
      const on = BOT_LEVELS[i] === level;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    playButton.textContent = `Play ${BOT_CHARACTERS[level].name}`;
  };
  const rivals = h(
    'div',
    { class: 'rivals', label: 'Choose who to play' },
    ...BOT_LEVELS.map((id) => {
      const who = BOT_CHARACTERS[id];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rival';
      button.dataset.level = id;
      button.append(
        h('span', { class: 'avatar' }, avatarSprite(who.avatar)),
        h('span', { class: 'rival-name' }, who.name),
        h('span', { class: `rival-level ${id}` }, who.difficulty),
        h('span', { class: 'rival-blurb' }, who.blurb),
      );
      button.addEventListener('click', () => {
        level = id;
        saveLevel(level);
        showLevel();
      });
      rivalButtons.push(button);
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

  playButton.addEventListener('click', withProfile(() => actions.playBot(level)));
  showLevel();

  root.replaceChildren(
    h(
      'main',
      { class: 'lobby' },
      h('div', { class: 'lobby-tools' }, soundPanel()),
      h('h1', {}, glassSprite('full'), h('span', {}, 'Dice & Lies')),
      state.rejoin
        ? h(
            'section',
            { class: 'status alert rejoin' },
            h('h2', {}, `Your game ${state.rejoin.room} is still open`),
            h('p', { class: 'muted' }, 'You left it without finishing. Pick up where you stopped.'),
            h(
              'div',
              { class: 'btns left' },
              h('button', { class: 'primary', disabled: state.busy, onclick: () => actions.rejoin() }, 'Rejoin the game'),
              h('button', { class: 'ghost', onclick: () => actions.forget() }, 'Forget it'),
            ),
          )
        : null,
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
        h('h3', {}, 'Play the bot'),
        rivals,
        h('div', { class: 'btns left' }, playButton),
        h('h3', {}, 'Play a friend'),
        online
          ? h(
              'div',
              { class: 'friend' },
              h('div', { class: 'btns left' }, h('button', { class: 'primary', disabled: state.busy, onclick: withProfile((p) => actions.host(p)) }, 'Host a game')),
              state.invite
                ? h('p', { class: 'muted' }, `You were invited to game ${state.invite}. Check your name, then join.`)
                : h('p', { class: 'muted' }, 'or join with a 4-letter code:'),
              h(
                'div',
                { class: 'btns left' },
                codeInput,
                h(
                  'button',
                  {
                    class: state.invite ? 'primary' : '',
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
function joinHelp(info: ServerInfo | null, hasLink: boolean) {
  if (hasLink) return h('p', { class: 'muted' }, 'Or they can open the game themselves, choose Join and type the code.');
  if (info?.public) {
    return h('div', { class: 'lan' }, h('p', { class: 'muted' }, 'They open this link, then choose Join and type the code:'), h('ul', {}, h('li', {}, location.origin)));
  }
  if (info?.lan && info.addresses.length > 0) {
    return h('div', { class: 'lan' }, h('p', { class: 'muted' }, 'They open this on their phone or computer, then choose Join:'), h('ul', {}, ...info.addresses.map((a) => h('li', {}, a))));
  }
  return h('p', { class: 'muted' }, 'They need to open this same game and choose Join. To let a phone on your Wi-Fi in, restart with "npm run play:lan".');
}

/** Shown while the host waits for a friend to join. */
export function renderWaiting(root: HTMLElement, room: string, info: ServerInfo | null, link: string | null, name: string, avatar: number, connection: { offline: boolean; retryNow(): void }, cancel: () => void): void {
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
        link ? inviteBox(link) : null,
        joinHelp(info, link !== null),
        h('p', { class: 'muted' }, 'Waiting for them to join…'),
        connection.offline ? h('p', { class: 'error', live: true }, 'Connection lost. Reconnecting…') : null,
        h(
          'div',
          { class: 'btns left' },
          connection.offline ? h('button', { onclick: () => connection.retryNow() }, 'Retry now') : null,
          h('button', { class: 'ghost', onclick: cancel }, 'Cancel'),
        ),
      ),
    ),
  );
}

/**
 * The invite link has the code after a `#`. A browser never sends that part to the server, so the code is not in any
 * server log, and the link opens the lobby with the code already typed in.
 */
function inviteBox(link: string): HTMLElement {
  const field = document.createElement('input');
  field.type = 'text';
  field.readOnly = true;
  field.value = link;
  field.className = 'field invite';
  field.setAttribute('aria-label', 'Invite link');
  field.addEventListener('focus', () => field.select());
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'primary';
  button.textContent = 'Copy link';
  let reset: ReturnType<typeof setTimeout> | undefined;
  button.addEventListener('click', () => {
    const done = (ok: boolean): void => {
      button.textContent = ok ? 'Copied' : 'Press Ctrl+C to copy';
      if (!ok) field.select();
      clearTimeout(reset);
      reset = setTimeout(() => (button.textContent = 'Copy link'), 2500);
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(link).then(() => done(true), () => done(false));
    else done(false);
  });
  return h('div', { class: 'invite-box' }, h('p', { class: 'muted' }, 'Or send them this link:'), h('div', { class: 'btns left' }, field, button));
}
