import { describe, expect, it } from 'vitest';
import { stackLine } from './deal';

describe('stackLine', () => {
  it('lists what is left in a stack in the guide order, with counts', () => {
    expect(stackLine({ Swap: 2, 'Loaded Dice': 1, Rethrow: 2 })).toBe('Loaded Dice 1, Rethrow 2, Swap 2');
  });

  it('leaves out cards with none left, and says so when the stack is empty', () => {
    expect(stackLine({ Rethrow: 0, Swap: 1 })).toBe('Swap 1');
    expect(stackLine({})).toBe('Empty');
  });
});
