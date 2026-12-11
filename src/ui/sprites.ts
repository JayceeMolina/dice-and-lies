import type { CardCategory } from '../engine/types';

/**
 * Tiny pixel sprites, drawn here from letter grids. Every picture is original to this project.
 * Each grid is 10 columns wide; '.' is empty and every other letter is looked up in a palette.
 * They are drawn as inline SVG rectangles, so no image files are loaded and nothing is fetched.
 */
export const SPRITE_SIZE = 10;

const INK = '#160d1f';

export type SpriteName =
  | 'glass'
  | 'die'
  | 'shield'
  | 'eye'
  | 'bolt'
  | 'hourglass'
  | 'flame';

export const SPRITES: Record<SpriteName, string[]> = {
  // A shot glass. l/d are the drink (light and dark), g is the clear glass, w is a shine.
  glass: [
    'oooooooooo',
    'owgggggggo',
    'owgggggggo',
    'ollllllllo',
    'owlllllldo',
    'owlllllldo',
    '.ollllllo.',
    '.owllllddo',
    '..oddddo..',
    '..oooooo..',
    '.oooooooo.',
  ],
  die: [
    '.oooooooo.',
    'oaaaaaaaao',
    'oaooaaooao',
    'oaooaaooao',
    'oaaaooaaao',
    'oaaaooaaao',
    'oaooaaooao',
    'oaooaaooao',
    'obbbbbbbbo',
    '.oooooooo.',
  ],
  shield: [
    'oooooooooo',
    'oaaaaaaaao',
    'oawaaaaaao',
    'oawaaaaabo',
    'oawaaaaabo',
    '.oaaaaabo.',
    '.oaaaaabo.',
    '..oaaabo..',
    '...oabo...',
    '....oo....',
  ],
  eye: [
    '..........',
    '..oooooo..',
    '.owwwwwwo.',
    'owwaaaawwo',
    'owaaooaawo',
    'owaaooaawo',
    'owwaaaawwo',
    '.owwwwwwo.',
    '..oooooo..',
    '..........',
  ],
  bolt: [
    '....oooo..',
    '...oaaao..',
    '..oaaao...',
    '.oaaaaaao.',
    '.oooaaao..',
    '...oaao...',
    '..oaao....',
    '..oao.....',
    '.oao......',
    '.oo.......',
  ],
  hourglass: [
    'oooooooooo',
    '.oaaaaaao.',
    '..oaaaao..',
    '...oaao...',
    '....oo....',
    '...obbo...',
    '..obbbbo..',
    '.obbbbbbo.',
    'oooooooooo',
    '..........',
  ],
  flame: [
    '....o.....',
    '...oao....',
    '..oaao.o..',
    '..oaaoao..',
    '.oaabaaao.',
    '.oabbbaao.',
    '.oabwbbao.',
    '.oabwwbao.',
    '..oabbao..',
    '...oooo...',
  ],
};

interface Palette {
  [letter: string]: string;
}

const GLASS_PALETTES = {
  /** A full shot of whiskey-coloured drink. */
  full: { o: INK, w: '#ffffff', g: '#c9e6ff', l: '#f2a33a', d: '#c9731c' },
  /** A drained glass: clear all the way down. */
  empty: { o: INK, w: '#ffffff', g: '#c9e6ff', l: '#c9e6ff', d: '#9fc4e6' },
  /** The spiked glass: a sickly green drink. */
  spiked: { o: INK, w: '#ffffff', g: '#c9e6ff', l: '#6fe08a', d: '#2f9c55' },
} as const;

export type GlassKind = keyof typeof GLASS_PALETTES;

/** Card art colours. These match the --cat colours in the stylesheet. */
const CATEGORY_PALETTES: Record<CardCategory, Palette> = {
  manipulation: { o: INK, a: '#f2c14e', b: '#c4932a', w: '#fff3c4' },
  defense: { o: INK, a: '#4fd1b5', b: '#2c9a86', w: '#d2fff3' },
  prediction: { o: INK, a: '#a78bfa', b: '#7656d6', w: '#ece5ff' },
  sabotage: { o: INK, a: '#ff5c7a', b: '#c2304f', w: '#ffd1da' },
  tempo: { o: INK, a: '#8ee36b', b: '#58b03e', w: '#e4ffd6' },
  highrisk: { o: INK, a: '#ff9a3c', b: '#d4601a', w: '#fff0a0' },
};

const CATEGORY_SPRITES: Record<CardCategory, SpriteName> = {
  manipulation: 'die',
  defense: 'shield',
  prediction: 'eye',
  sabotage: 'bolt',
  tempo: 'hourglass',
  highrisk: 'flame',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function draw(grid: string[], palette: Palette, label: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${SPRITE_SIZE} ${grid.length}`);
  svg.setAttribute('class', 'sprite');
  svg.setAttribute('shape-rendering', 'crispEdges');
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else {
    svg.setAttribute('aria-hidden', 'true');
  }
  grid.forEach((row, y) => {
    // One rectangle per run of the same colour keeps the picture small.
    let x = 0;
    while (x < row.length) {
      const letter = row[x];
      let end = x + 1;
      while (end < row.length && row[end] === letter) end++;
      const fill = palette[letter];
      if (letter !== '.' && fill) {
        const rect = document.createElementNS(SVG_NS, 'rect');
        rect.setAttribute('x', String(x));
        rect.setAttribute('y', String(y));
        rect.setAttribute('width', String(end - x));
        rect.setAttribute('height', '1');
        rect.setAttribute('fill', fill);
        svg.append(rect);
      }
      x = end;
    }
  });
  return svg;
}

/** A shot glass: full, drained, or the spiked one. */
export function glassSprite(kind: GlassKind, label = ''): SVGSVGElement {
  const svg = draw(SPRITES.glass, GLASS_PALETTES[kind], label);
  svg.classList.add('glass-sprite', kind);
  return svg;
}

/** The picture on the face of a card of this category. */
export function categorySprite(category: CardCategory): SVGSVGElement {
  return draw(SPRITES[CATEGORY_SPRITES[category]], CATEGORY_PALETTES[category], '');
}
