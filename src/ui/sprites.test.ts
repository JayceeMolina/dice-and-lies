import { describe, expect, it } from 'vitest';
import { SPRITES, SPRITE_SIZE } from './sprites';

describe('pixel sprites', () => {
  it('every row of every sprite is exactly the same width', () => {
    for (const [name, grid] of Object.entries(SPRITES)) {
      for (const row of grid) expect(row.length, `${name}: "${row}"`).toBe(SPRITE_SIZE);
    }
  });

  it('only use letters their palettes know about', () => {
    const allowed = new Set('.owgldabx');
    for (const grid of Object.values(SPRITES)) {
      for (const letter of grid.join('')) expect(allowed.has(letter)).toBe(true);
    }
  });
});
