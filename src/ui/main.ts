import { Game } from './game';
import type { GameApi } from './game';
import { guideIsOpen, mountGuide, toggleGuide } from './guide';
import { createRoom, forgetGame, inviteFromAddress, inviteLink, joinRoom, lastGame, loadSession, saveSession, serverInfo, stillOpen, type ServerInfo, type Session } from './api';
import { renderLobby, renderWaiting, type LobbyState } from './lobby';
import { OnlineGame } from './online';
import type { Profile } from '../net/protocol';
import { freshUi, render } from './view';
import { releaseStage, whenTable3dChanges } from '../table3d/stage';
import { installSound } from '../audio/engine';
import { holdSoundFocus } from '../audio/panel';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element.');

type Mode =
  | { kind: 'lobby' }
  | { kind: 'bot'; game: Game }
  | { kind: 'online'; game: OnlineGame; profile: Profile | null };

let mode: Mode = { kind: 'lobby' };
let ui = freshUi();
let info: ServerInfo | null = null;
const lobby: LobbyState = { info: null, message: '', busy: false, rejoin: null, invite: null };
const BASE_TITLE = document.title;

/** Keeps the countdown bar moving without redrawing the whole screen. */
const tick = (): void => {
  const bar = document.querySelector<HTMLElement>('#timer > i');
  const game: GameApi | null = mode.kind === 'lobby' ? null : mode.game;
  const left = game?.msLeft() ?? null;
  if (bar && game && left !== null && game.span > 0) {
    bar.style.width = `${Math.max(0, Math.min(100, (left / game.span) * 100))}%`;
    bar.parentElement?.classList.toggle('held', game.online?.hold != null || game.online?.offline === true);
  }
};

const draw = (): void => {
  const target = root;
  const keepFocus = holdSoundFocus();
  if (mode.kind === 'lobby') {
    lobby.info = info;
    renderLobby(target, lobby, { playBot: startBot, host: startHosting, join: startJoining, rejoin: rejoinLast, forget: forgetLast });
  } else if (mode.kind === 'bot') {
    render(target, mode.game, ui, draw, toLobby);
  } else if (mode.game.waiting) {
    const game = mode.game;
    const o = game.online;
    renderWaiting(target, o.room, info, inviteLink(info, o.room, location.origin), o.me.name, o.me.avatar, o, () => void game.leave());
  } else {
    render(target, mode.game, ui, draw);
  }
  keepFocus();
  tick();
  syncTitle();
};

/** Puts "Your turn" in the tab's title while the page is in the background, so you notice without watching it. */
function syncTitle(): void {
  const game = mode.kind === 'online' && !mode.game.waiting ? mode.game : null;
  let message = '';
  if (game) {
    const v = game.view;
    const mine = v.respond !== null || (v.phase === 'playing' && v.active === game.you) || (v.phase === 'roulette' && v.roulette?.player === game.you);
    if (mine && document.hidden) message = v.phase === 'roulette' ? 'Your shot' : 'Your turn';
  }
  document.title = message ? `${message} · ${BASE_TITLE}` : BASE_TITLE;
}

function stopCurrent(): void {
  if (mode.kind === 'bot') mode.game.stop();
  if (mode.kind === 'online') mode.game.stop();
}

function toLobby(message = ''): void {
  // Leaving an online game for good (it ended, or you left) forgets the way back into it.
  if (mode.kind === 'online') forgetGame();
  else saveSession(null);
  stopCurrent();
  mode = { kind: 'lobby' };
  releaseStage();
  ui = freshUi();
  lobby.message = message;
  lobby.busy = false;
  draw();
}

function startBot(): void {
  stopCurrent();
  ui = freshUi();
  const game = new Game(() => {
    if (mode.kind === 'bot' && mode.game === game) draw();
  });
  mode = { kind: 'bot', game };
  draw();
}

function enterRoom(session: Session, profile: Profile | null): void {
  stopCurrent();
  saveSession(session);
  ui = freshUi();
  const game = new OnlineGame(
    session,
    () => {
      if (mode.kind === 'online' && mode.game === game) draw();
    },
    (reason) => {
      if (mode.kind === 'online' && mode.game === game) toLobby(reason);
    },
  );
  mode = { kind: 'online', game, profile };
  game.connect();
  draw();
}

function rejoinLast(): void {
  const session = lobby.rejoin;
  if (!session) return;
  lobby.rejoin = null;
  lobby.message = '';
  enterRoom(session, null);
}

function forgetLast(): void {
  forgetGame();
  lobby.rejoin = null;
  draw();
}

async function startHosting(profile: Profile): Promise<void> {
  lobby.busy = true;
  lobby.message = '';
  draw();
  const result = await createRoom(profile);
  lobby.busy = false;
  if (result.session) enterRoom(result.session, profile);
  else {
    lobby.message = result.error ?? 'Could not start a game.';
    draw();
  }
}

async function startJoining(code: string, profile: Profile): Promise<void> {
  lobby.busy = true;
  lobby.message = '';
  draw();
  const result = await joinRoom(code, profile);
  lobby.busy = false;
  if (result.session) enterRoom(result.session, profile);
  else {
    lobby.message = result.error ?? 'Could not join that game.';
    draw();
  }
}

mountGuide();
installSound();
whenTable3dChanges(draw);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && guideIsOpen()) {
    toggleGuide();
    draw();
  }
});
window.setInterval(tick, 100);
window.addEventListener('pagehide', () => stopCurrent());
// A page the browser kept in memory and brings back has had its connection closed. Starting over from the address
// picks an online game straight back up, and puts the lobby back for anything else.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
document.addEventListener('visibilitychange', () => {
  syncTitle();
});

// Start: a refresh in the middle of an online game picks it back up. Otherwise show the lobby.
void (async () => {
  info = await serverInfo();
  const session = info ? loadSession() : null;
  if (session) return enterRoom(session, null);

  // An invite link carries the code after a `#`. Use it once, then take it out of the address bar.
  lobby.invite = inviteFromAddress(location.hash);
  if (lobby.invite) history.replaceState(null, '', location.pathname + location.search);

  // A game from before the tab was closed: offer it only if the server still has it.
  const last = info && !lobby.invite ? lastGame() : null;
  if (last) {
    const open = await stillOpen(last);
    if (open === true) lobby.rejoin = last;
    else if (open === false) forgetGame();
  }
  draw();
})();
