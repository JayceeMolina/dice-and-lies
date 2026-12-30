/**
 * Turns what the screen already knows into sounds. Each time the screen is drawn it hands over a small
 * frame (the round, the public feed, the last shot) and gets back the sounds that are new since last time,
 * with how long to wait before each. It only ever looks at public information, the same as the screen, so
 * a sound can never give away a hidden card or die. Both players hear the same table, whoever acts.
 */
import { CARD_DEFS } from '../engine/cards';
import type { CardCategory, CardName, PlayerId } from '../engine/types';
import { DRINK_MS, KO_AT_MS, drinkAt } from '../table3d/layout';

export type Cue =
  | 'click'
  | 'turn'
  | 'diceRattle'
  | 'diceLand'
  | 'chip'
  | 'cardFlip'
  | 'cardPlace'
  | 'pass'
  | 'draw'
  | CardCategory
  | 'clink'
  | 'gulp'
  | 'tipOver'
  | 'knockout'
  | 'win'
  | 'lose'
  | 'victory'
  | 'defeat'
  /** Only ever played for the player who made the call, when their Read or Double Agent is settled. */
  | 'callHit'
  | 'callMiss';

export interface ScheduledCue {
  cue: Cue;
  /** Seconds from now. */
  delay: number;
  /** Which side of the table it happens on: yours is on the right of the picture, theirs on the left. */
  side?: 'me' | 'opp';
}

export interface FrameFeedEntry {
  id: number;
  player: PlayerId;
  kind: 'card' | 'faceDown' | 'pass' | 'reroll' | 'draw' | 'refresh';
  card?: CardName;
  answeredBy?: CardName | null;
}

/** What the screen shows right now. */
export interface SoundFrame {
  round: number;
  you: PlayerId;
  /** True when it is your turn to act. */
  myTurn: boolean;
  feed: FrameFeedEntry[];
  /** The last Drink Roulette shot, still shown, or null. */
  shot: { id: number; player: PlayerId; eliminated: boolean; drinks: number } | null;
  /** Milliseconds since that shot began, or null once it has finished. */
  shotElapsed: number | null;
  /** The most losses either player has. */
  maxLosses: number;
}

/** What was already heard. Null before anything has been drawn. */
export interface Heard {
  round: number;
  feedId: number;
  shotId: number;
  myTurn: boolean;
}

/** The dice leave the hand at about 0.65 s and land one after another. */
const LAND_AT = [0.95, 1.08, 1.2, 1.38, 1.52];
/** Seconds between two things that happened in the same moment. */
const STAGGER = 0.3;

const sideOf = (player: PlayerId, you: PlayerId): 'me' | 'opp' => (player === you ? 'me' : 'opp');

/** The sounds of a new round: the target chip drops in, the dice are scooped, shaken and thrown. */
function newRound(): ScheduledCue[] {
  return [
    { cue: 'chip', delay: 0 },
    { cue: 'diceRattle', delay: 0.15 },
    ...LAND_AT.map((delay): ScheduledCue => ({ cue: 'diceLand', delay })),
  ];
}

function feedCues(e: FrameFeedEntry, you: PlayerId, at: number): ScheduledCue[] {
  const side = sideOf(e.player, you);
  switch (e.kind) {
    case 'card': {
      const out: ScheduledCue[] = [{ cue: 'cardFlip', delay: at, side }];
      // The card rises and shows its face (0.6 s), then does its thing.
      const category = e.card ? CARD_DEFS[e.card]?.category : undefined;
      if (category) out.push({ cue: category, delay: at + 0.6, side });
      if (e.answeredBy) out.push({ cue: 'defense', delay: at + 1.0, side: sideOf((1 - e.player) as PlayerId, you) });
      return out;
    }
    case 'faceDown':
      return [
        { cue: 'cardFlip', delay: at, side },
        { cue: 'cardPlace', delay: at + 0.65, side },
      ];
    case 'pass':
      return [{ cue: 'pass', delay: at, side }];
    case 'reroll':
      return [{ cue: 'diceRattle', delay: at, side }, { cue: 'diceLand', delay: at + 0.5, side }];
    case 'draw':
      return [{ cue: 'draw', delay: at, side }];
    case 'refresh':
      return [{ cue: 'cardPlace', delay: at, side }];
  }
}

/**
 * One shot, start to finish, the same timeline as the animation. `elapsed` is how far into it we already are, in ms.
 * With `drinks` of 2 (All In) the whole drink is heard twice, one after the other, and only the last one can knock them out.
 */
export function shotCues(player: PlayerId, eliminated: boolean, you: PlayerId, elapsed: number, drinks = 1): ScheduledCue[] {
  const side = sideOf(player, you);
  const mine = player === you;
  const at = (ms: number, cue: Cue): ScheduledCue => ({ cue, delay: (ms - elapsed) / 1000, side });
  const all: ScheduledCue[] = [];
  for (let k = 0; k < drinks; k++) {
    const t0 = drinkAt(k);
    all.push(at(t0 + 650, 'clink'), at(t0 + 1550, 'gulp'), at(t0 + 1750, 'gulp'), at(t0 + 1950, 'gulp'));
    if (eliminated && k === drinks - 1) all.push(at(t0 + KO_AT_MS, 'knockout'));
    all.push(at(t0 + 2900, 'tipOver'));
  }
  // The result, a moment after the last glass is down. The loser of the round is the one who drinks.
  all.push({ cue: eliminated ? (mine ? 'defeat' : 'victory') : mine ? 'lose' : 'win', delay: (drinkAt(drinks - 1) + DRINK_MS + 150 - elapsed) / 1000 });
  return all.filter((c) => c.delay >= -0.02).map((c) => ({ ...c, delay: Math.max(0, c.delay) }));
}

/** The new sounds since `heard`, and what has been heard now. */
export function cuesFor(heard: Heard | null, f: SoundFrame): { cues: ScheduledCue[]; heard: Heard } {
  const newest = f.feed.reduce((m, e) => Math.max(m, e.id), 0);

  // Numbers that went backwards mean a different match started in the same place. (The feed and the shot are
  // cleared when a round starts, so an empty one says nothing.)
  if (heard && (f.round < heard.round || (f.feed.length > 0 && newest < heard.feedId) || (f.shot !== null && f.shot.id < heard.shotId))) heard = null;

  const now: Heard = {
    round: f.round,
    feedId: f.feed.length > 0 ? newest : (heard?.feedId ?? 0),
    shotId: f.shot ? f.shot.id : (heard?.shotId ?? 0),
    myTurn: f.myTurn,
  };
  const cues: ScheduledCue[] = [];

  if (heard === null) {
    // The first look at a game. A brand new match starts with a throw; anything else was already under way.
    if (f.round === 1 && f.feed.length === 0 && f.shot === null) cues.push(...newRound());
    return { cues, heard: now };
  }

  if (f.round > heard.round) cues.push(...newRound());

  let at = 0;
  for (const e of f.feed) {
    if (e.id <= heard.feedId) continue;
    cues.push(...feedCues(e, f.you, at));
    at += STAGGER;
  }

  if (f.shot && f.shot.id > heard.shotId && f.shotElapsed !== null) {
    cues.push(...shotCues(f.shot.player, f.shot.eliminated, f.you, f.shotElapsed, f.shot.drinks));
  }

  if (f.myTurn && !heard.myTurn && f.round === heard.round) cues.push({ cue: 'turn', delay: 0.2 });

  return { cues, heard: now };
}
