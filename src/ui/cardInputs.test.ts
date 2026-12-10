import { describe, expect, it } from 'vitest';
import { CARD_NAMES } from '../engine/cards';
import { inputsFor } from './cardInputs';

describe('card inputs', () => {
  it('asks for the choices each card needs', () => {
    expect(inputsFor('Loaded Dice')).toEqual(['die', 'value']);
    expect(inputsFor('Swap')).toEqual(['die', 'target']);
    expect(inputsFor('Read')).toEqual(['hiddenTarget', 'guess']);
    expect(inputsFor('Fortune')).toEqual(['call']);
    expect(inputsFor('Peek')).toEqual(['hiddenTarget']);
  });

  it('asks for nothing on cards that need no choice', () => {
    for (const name of ['Jam', 'All In', 'Fate Swap', 'Chaos', 'Corruption', 'Desperation', 'Overtime', 'Stall'] as const) {
      expect(inputsFor(name)).toEqual([]);
    }
  });

  it('has an entry (possibly empty) for every card', () => {
    for (const name of CARD_NAMES) expect(Array.isArray(inputsFor(name))).toBe(true);
  });
});
