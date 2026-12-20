import type { CardCategory, CardName } from '../engine/types';

/** The choices a player makes before a card can be used. */
export type InputKind = 'die' | 'target' | 'hiddenTarget' | 'value' | 'guess' | 'category' | 'call';

const INPUTS: Partial<Record<CardName, InputKind[]>> = {
  'Loaded Dice': ['die', 'value'],
  Rethrow: ['die'],
  Swap: ['die', 'target'],
  Curse: ['target'],
  Distortion: ['hiddenTarget'],
  Read: ['hiddenTarget', 'guess'],
  Peek: ['hiddenTarget'],
  'Double Agent': ['category'],
  Fortune: ['call'],
};

export const inputsFor = (name: CardName): InputKind[] => INPUTS[name] ?? [];

export const CATEGORY_LABELS: Record<CardCategory, string> = {
  manipulation: 'Manipulation',
  defense: 'Defense',
  prediction: 'Prediction',
  sabotage: 'Sabotage',
  tempo: 'Tempo',
  highrisk: 'High risk',
};
