import { Game } from './game';
import type { GameApi } from './game';
import { guideIsOpen, mountGuide, toggleGuide } from './guide';
import { createRoom, joinRoom, loadSession, saveSession, serverInfo, type ServerInfo, type Session } from './api';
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
const lobby: LobbyState = { info: null, message: '', busy: false };

/** Keeps the countdown bar moving without redrawing the whole screen. */
const tick = (): void => {
  const bar = document.querySelector<HTMLElement>('#timer > i');
  const game: GameApi | null = mode.kind === 'lobby' ? null : mode.game;
  const left = game?.msLeft() ?? null;
  if (bar && game && left !== null && game.span > 0) {
    bar.style.width = `${Math.max(0, Math.min(100, (left / game.span) * 100))}%`;
  }
};

const draw = (): void => {
  const target = root;
  const keepFocus = holdSoundFocus();
  if (mode.kind === 'lobby') {
    lobby.info = info;
    renderLobby(target, lobby, { playBot: startBot, host: startHosting, join: startJoining });
  } else if (mode.kind === 'bot') {
    render(target, mode.game, ui, draw, toLobby);
  } else if (mode.game.waiting) {
    const game = mode.game;
    const o = game.online;
    renderWaiting(target, o.room, info, o.me.name, o.me.avatar, () => void game.leave());
  } else {
    render(target, mode.game, ui, draw);
  }
  keepFocus();
  tick();
};

function stopCurrent(): void {
  if (mode.kind === 'bot') mode.game.stop();
  if (mode.kind === 'online') mode.game.stop();
}

function toLobby(message = ''): void {
  stopCurrent();
  saveSession(null);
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

// Start: a refresh in the middle of an online game picks it back up. Otherwise show the lobby.
void (async () => {
  info = await serverInfo();
  const session = info ? loadSession() : null;
  if (session) enterRoom(session, null);
  else draw();
})();
