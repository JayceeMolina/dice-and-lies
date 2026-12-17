import { describe, expect, it } from 'vitest';
import { AVATAR_COUNT } from '../net/protocol';
import { CATEGORIES } from '../engine/cards';
import { SPRITES, SPRITE_SIZE, avatarColors, avatarGrid, categoryPixels } from './sprites';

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

describe('pictures for the 3D table', () => {
  it('every card category has a picture inside its square, in real colours', () => {
    for (const category of CATEGORIES) {
      const p = categoryPixels(category);
      expect(p.pixels.length).toBeGreaterThan(8);
      for (const px of p.pixels) {
        expect(px.x).toBeGreaterThanOrEqual(0);
        expect(px.x).toBeLessThan(p.width);
        expect(px.y).toBeLessThan(p.height);
        expect(px.color).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(p.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(p.dark).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('every avatar has hand and sleeve colours, and an unknown id falls back to the first', () => {
    for (let id = 0; id < AVATAR_COUNT; id++) {
      const c = avatarColors(id);
      for (const colour of Object.values(c)) expect(colour).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(avatarColors(-1)).toEqual(avatarColors(0));
    expect(avatarColors(AVATAR_COUNT + 5)).toEqual(avatarColors(0));
    expect(avatarColors(1.5)).toEqual(avatarColors(0));
  });
});
