import { describe, expect, it } from 'vitest';
import { AVATAR_COUNT } from '../net/protocol';
import { SPRITES, SPRITE_SIZE, avatarGrid } from './sprites';

describe('pixel sprites', () => {
  it('every row of every sprite is exactly the same width', () => {
    for (const [name, grid] of Object.entries(SPRITES)) {
      for (const row of grid) expect(row.length, `${name}: "${row}"`).toBe(SPRITE_SIZE);
    }
  });

  it('only use letters their palettes know about', () => {
    const allowed = new Set('.owgldabxshcetm');
    for (const grid of Object.values(SPRITES)) {
      for (const letter of grid.join('')) expect(allowed.has(letter)).toBe(true);
    }
  });

  it('every avatar is a full picture of the same size', () => {
    for (let id = 0; id < AVATAR_COUNT; id++) {
      const grid = avatarGrid(id);
      expect(grid.length).toBe(10);
      for (const row of grid) expect(row.length, `avatar ${id}: "${row}"`).toBe(SPRITE_SIZE);
    }
  });
});
