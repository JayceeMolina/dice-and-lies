import type { CardCategory } from '../engine/types';
import { AVATAR_COUNT, PATRON_COUNT } from '../net/protocol';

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

export interface Palette {
  [letter: string]: string;
}

const GLASS_PALETTES = {
  /** A full shot of whiskey-coloured drink. */
  full: { o: INK, w: '#ffffff', g: '#c9e6ff', l: '#f2a33a', d: '#c9731c' },
  /** A drained glass: clear all the way down. */
  empty: { o: INK, w: '#ffffff', g: '#c9e6ff', l: '#c9e6ff', d: '#9fc4e6' },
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

export function draw(grid: string[], palette: Palette, label: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${grid[0]?.length ?? SPRITE_SIZE} ${grid.length}`);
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

/** A shot glass: full, drained, or the one that is one too many. */
export function glassSprite(kind: GlassKind, label = ''): SVGSVGElement {
  const svg = draw(SPRITES.glass, GLASS_PALETTES[kind], label);
  svg.classList.add('glass-sprite', kind);
  return svg;
}

/** The picture on the face of a card of this category. */
export function categorySprite(category: CardCategory): SVGSVGElement {
  return draw(SPRITES[CATEGORY_SPRITES[category]], CATEGORY_PALETTES[category], '');
}

/** The picture on the face of a card of this category, as plain pixels for the 3D table. */
export function categoryPixels(category: CardCategory): { width: number; height: number; pixels: Pixel[]; accent: string; dark: string } {
  const grid = SPRITES[CATEGORY_SPRITES[category]];
  const palette = CATEGORY_PALETTES[category];
  const pixels: Pixel[] = [];
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (row[x] !== '.' && color) pixels.push({ x, y, color });
    }
  });
  return { width: SPRITE_SIZE, height: grid.length, pixels, accent: palette.a, dark: palette.b };
}

// ------------------------------------------------------------------ avatars

/**
 * Player pictures: a bar patron, eight ways. A face and shoulders drawn once, with eight colour
 * schemes and four kinds of headwear. They stand in for accounts: nobody signs up, they just pick one.
 * After the eight patrons come the three bot characters, drawn one by one (see CHARACTER_GRIDS).
 */
const AVATAR_BASE = [
  '..oooooo..',
  '.ohhhhhho.',
  'ohhhhhhhho',
  'ohssssssho',
  'ossessesso',
  'osssssssso',
  '.ossmmsso.',
  '...osso...',
  '.occccccco',
  'occccccccc',
];

/** Rows 0 to 2 replaced by each kind of headwear. Null keeps the hair. */
const AVATAR_HATS: Array<string[] | null> = [
  null,
  ['...oooo...', '..otttto..', 'oottttttoo'],
  ['..oooooo..', '.ottttttoo', 'otttttttto'],
  ['..oooooo..', '.otttttto.', 'ottttttttt'],
];

const AVATAR_PALETTES: Palette[] = [
  { o: INK, s: '#f1c8a0', h: '#3b2a24', c: '#e8456b', t: '#f2a33a', e: INK, m: '#b2314f' },
  { o: INK, s: '#c68c5f', h: '#1c1c28', c: '#4f8be8', t: '#e8456b', e: INK, m: '#7a2a3c' },
  { o: INK, s: '#8a5a3c', h: '#e0c15a', c: '#5ad1b0', t: '#4f3b8a', e: INK, m: '#5a2230' },
  { o: INK, s: '#f6d9bf', h: '#c2502a', c: '#a78bfa', t: '#2f6b57', e: INK, m: '#b2314f' },
  { o: INK, s: '#e2b48a', h: '#7a7a8a', c: '#f2a33a', t: '#3a2456', e: INK, m: '#8a3040' },
  { o: INK, s: '#6b4430', h: '#161018', c: '#ff7aa8', t: '#5ad1b0', e: INK, m: '#4a1c28' },
  { o: INK, s: '#f1c8a0', h: '#e8e0d0', c: '#2f6b57', t: '#c24b57', e: INK, m: '#b2314f' },
  { o: INK, s: '#d9a273', h: '#5a2a1a', c: '#8ee36b', t: '#3a5fa8', e: INK, m: '#7a2a3c' },
];

/**
 * The three bot characters, in the order Regular, Drunkard, Bartender. They have more detail than the patrons (12
 * squares across instead of 10), and each has a prop. All three are original drawings.
 */
const CHARACTER_GRIDS: string[][] = [
  // Regular: a flat cap, a calm face with some stubble, a worn jacket, and his usual pint.
  [
    '...oooooo...',
    '..ottvttto..',
    '.otttvtttto.',
    'ouuuuuuuuuuo',
    'ohsbbssbbsho',
    'ohsessssesho',
    'ossssnnsssso',
    '.osdsmmsdso.',
    '..owdddddo..',
    '.occwsssoffo',
    'occkwwwwoaao',
    'occkkwwkoaao',
  ],
  // Drunkard: a hat on crooked, swirly eyes, a red nose, flushed cheeks, a gap in his grin, and a bottle.
  [
    '.....oooo...',
    '....ottvto..',
    '..ottttttto.',
    '.ouuuuuuuuuo',
    'uussssssssso',
    'osswesseesoh',
    'osrewsswersh',
    'osrssnnssrso',
    '.osmmxmmmsoj',
    '..osssssso.b',
    '.oyyccccypbb',
    'occckkkccblb',
  ],
  // Bartender: slicked hair, a raised eyebrow, a handlebar moustache, a bow tie, a vest, and a towel on the shoulder.
  [
    '...oooooo...',
    '..ohhhhllo..',
    '.ohhlllhhho.',
    'ohsbbsssssho',
    'ossssssbbsso',
    'osswesswesso',
    'ossssnnsssso',
    'oskkksskkkso',
    '.ossmmmssso.',
    '.occrzzrcco.',
    'oqwvccccvvvo',
    'oqwvgccgvvvo',
  ],
];

const CHARACTER_PALETTES: Palette[] = [
  { o: INK, t: '#5f7aa0', u: '#46607f', v: '#86a0c4', h: '#5a3f2b', s: '#e2b48a', n: '#c78f66', d: '#b08462', b: '#4a3322', e: INK, m: '#b4605a', c: '#8b6b43', k: '#6a4f2f', w: '#ece4d2', f: '#fff6dc', a: '#e9a93a' },
  { o: INK, t: '#8a9a3c', u: '#5d6a26', v: '#b0c25a', h: '#b0642a', s: '#f0b090', r: '#e8606a', n: '#e0504a', e: INK, w: '#ffffff', m: '#7a1f2f', x: '#fff3c4', c: '#b04a6a', k: '#8a3350', y: '#ece4d2', b: '#3f7a46', p: '#6fb878', l: '#f2e2a0', j: '#e8b84a' },
  { o: INK, t: '#2b2838', h: '#1d1722', l: '#3d3456', s: '#e6b890', n: '#c99468', b: '#2a1f26', e: INK, w: '#ffffff', k: '#2a1f26', m: '#8a3040', c: '#efe9dc', v: '#2b2838', r: '#c2304f', z: '#8a1f38', q: '#8fc7e8', g: '#e8b84a' },
];

/** The picture grid for one avatar number. Exposed so a test can check every one. */
export function avatarGrid(id: number): string[] {
  if (id >= PATRON_COUNT) return CHARACTER_GRIDS[id - PATRON_COUNT] ?? AVATAR_BASE;
  const hat = AVATAR_HATS[id % AVATAR_HATS.length];
  return hat ? [...hat, ...AVATAR_BASE.slice(3)] : AVATAR_BASE;
}

/** The colours of one avatar number. */
export function avatarPalette(id: number): Palette {
  return id >= PATRON_COUNT ? CHARACTER_PALETTES[id - PATRON_COUNT] ?? AVATAR_PALETTES[0] : AVATAR_PALETTES[id];
}

export function avatarSprite(id: number, label = ''): SVGSVGElement {
  const safe = Number.isInteger(id) && id >= 0 && id < AVATAR_COUNT ? id : 0;
  const svg = draw(avatarGrid(safe), avatarPalette(safe), label);
  svg.classList.add('avatar-sprite');
  return svg;
}

/** One coloured square of a pixel picture. */
export interface Pixel {
  x: number;
  y: number;
  color: string;
}

/** The colours of one avatar that matter outside its picture: skin for hands, shirt for sleeves, hair. */
export function avatarColors(id: number): { skin: string; shirt: string; hair: string; hat: string } {
  const safe = Number.isInteger(id) && id >= 0 && id < AVATAR_COUNT ? id : 0;
  const p = avatarPalette(safe);
  return { skin: p.s, shirt: p.c, hair: p.h, hat: p.t };
}

/**
 * An avatar as plain pixels, for drawing it somewhere other than the page (the 3D table paints it
 * onto a canvas). Same picture as `avatarSprite`, with transparent squares left out.
 */
export function avatarPixels(id: number): { width: number; height: number; pixels: Pixel[] } {
  const safe = Number.isInteger(id) && id >= 0 && id < AVATAR_COUNT ? id : 0;
  const grid = avatarGrid(safe);
  const palette = avatarPalette(safe);
  const pixels: Pixel[] = [];
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (row[x] !== '.' && color) pixels.push({ x, y, color });
    }
  });
  return { width: grid[0].length, height: grid.length, pixels };
}
