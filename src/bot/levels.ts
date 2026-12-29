import { AVATAR_COUNT } from '../net/protocol';
import type { BotOptions } from './bot';

/** How hard the bot plays. */
export type BotLevel = 'regular' | 'drunkard' | 'bartender';

export const BOT_LEVELS: readonly BotLevel[] = ['regular', 'drunkard', 'bartender'];
export const DEFAULT_LEVEL: BotLevel = 'drunkard';

export interface BotCharacter {
  level: BotLevel;
  /** The name shown on the table and in the lobby. */
  name: string;
  /** Easy, Medium or Hard, shown next to the name. */
  difficulty: 'Easy' | 'Medium' | 'Hard';
  /** One line on how they play. */
  blurb: string;
  /** Which picture they use: the last three of the avatars. */
  avatar: number;
  /** How often they say yes to a raised glass (0 to 1). */
  cheerYes: number;
  /** How they play. */
  options: BotOptions;
}

export const BOT_CHARACTERS: Record<BotLevel, BotCharacter> = {
  regular: {
    level: 'regular',
    name: 'Regular',
    difficulty: 'Easy',
    blurb: 'Here for a quiet drink. Plays it simple and forgets most of the cards.',
    avatar: AVATAR_COUNT - 3,
    cheerYes: 0.7,
    options: { aim: 0.5, fixAt: 3, sharp: false, slip: 0.2, misread: 1, cunning: 0.35, defend: 0.25, setDown: 0.1, defenseDown: 0.3 },
  },
  drunkard: {
    level: 'drunkard',
    name: 'Drunkard',
    difficulty: 'Medium',
    blurb: 'Plays well when he can see straight, and wastes cards when he cannot.',
    avatar: AVATAR_COUNT - 2,
    cheerYes: 0.95,
    options: { aim: 0.9, fixAt: 2, sharp: true, slip: 0.12, misread: 1, cunning: 0.8, defend: 0.7, setDown: 0.22 },
  },
  bartender: {
    level: 'bartender',
    name: 'Bartender',
    difficulty: 'Hard',
    blurb: 'Has seen every trick. Counts the dice, saves defenses and bluffs.',
    avatar: AVATAR_COUNT - 1,
    cheerYes: 0.5,
    options: { aim: 1, fixAt: 2, sharp: true, slip: 0, misread: 0, cunning: 1, defend: 0.95, guarded: true, setDown: 0.26 },
  },
};

export function isBotLevel(x: unknown): x is BotLevel {
  return typeof x === 'string' && (BOT_LEVELS as readonly string[]).includes(x);
}

export function botCharacter(level: BotLevel): BotCharacter {
  return BOT_CHARACTERS[level];
}
