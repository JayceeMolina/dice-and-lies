import type { WheelId } from '../net/emotes';
import { draw, type Palette } from './sprites';

/**
 * The little pictures in the emote wheel, drawn from letter grids like the other sprites. Every picture is original to this
 * project. The grids are 12 wide: '.' is empty and each letter is a colour from the palette below.
 */
const PALETTE: Palette = {
  o: '#160d1f',
  s: '#f1c8a0',
  d: '#d49a6f',
  w: '#ffffff',
  y: '#f2c14e',
  r: '#e8456b',
  b: '#7fd0ff',
  k: '#160d1f',
  a: '#f2a33a',
  g: '#b9b0c8',
  p: '#f6ecd2',
  f: '#d9a066',
  e: '#ff6a3d',
};

const THUMB_UP = [
  '.....oo.....',
  '....osso....',
  '....osso....',
  '....osso....',
  '..ooosssoo..',
  '.osssssssso.',
  '.osssssssso.',
  '.osdsdsdsso.',
  '.osssssssso.',
  '.osdsdsdsso.',
  '..ossssssso.',
  '...ooooooo..',
];

const GRIDS: Record<WheelId, string[]> = {
  // A cigarette with its tip glowing and a curl of smoke going up.
  smoke: [
    '.........g..',
    '........g.g.',
    '.........g..',
    '........g...',
    '.........g..',
    '........g.g.',
    '.........g..',
    '..........g.',
    '.oooooooooo.',
    '.offppppppeo',
    '.oooooooooo.',
    '............',
  ],
  // Two glasses touching at the rim, with sparks where they meet.
  cheer: [
    '.....yy.....',
    '..y..yy..y..',
    '...y.yy.y...',
    '.oooooooooo.',
    '.oayaooayao.',
    '.oaaaooaaao.',
    '.oaaaooaaao.',
    '..oaaooaao..',
    '..oaaooaao..',
    '..oooooooo..',
    '............',
    '............',
  ],
  // A fist with the middle finger straight up.
  finger: [
    '....ooo.....',
    '...osssoo...',
    '...osssso...',
    '...osssso...',
    '.oooosssooo.',
    '.ossossosso.',
    '.osssssssso.',
    '.osdsdsdsso.',
    '.osssssssso.',
    '..ossssssso.',
    '...osssssso.',
    '....ooooooo.',
  ],
  thumbsUp: THUMB_UP,
  thumbsDown: [...THUMB_UP].reverse(),
  // A hand turned palm up, the fingers curling in towards you.
  beckon: [
    '............',
    '.....ooo....',
    '....osssoo..',
    '...ossssso..',
    '...oosssso..',
    '....ooosso..',
    '..ooooosso..',
    '.osssssssoo.',
    '.ossssssssso',
    '.osdsdsdssso',
    '..osssssssoo',
    '...ooooooo..',
  ],
  // An open hand with the fingers up, and marks for the swing.
  wave: [
    '..o.o.o.o...',
    '.oso.sososo.',
    '.osososososo',
    '.osososossso',
    '.ossssssssso',
    '.osssssssso.',
    'oossssssssoo',
    'o.ossdddsso.',
    '..ossssssso.',
    '...ossssso..',
    '....ooooo...',
    '............',
  ],
  // Two hands meeting, with sparks.
  clap: [
    '.y........y.',
    '..y..yy..y..',
    '....y..y....',
    '...oo..oo...',
    '..osso.osso.',
    '..ossooosso.',
    '..osssssso..',
    '..osssssso..',
    '..ossdddsso.',
    '..ossssssso.',
    '...ooooooo..',
    '............',
  ],
  // A grinning face with its mouth wide open.
  laugh: [
    '...oooooo...',
    '..osssssso..',
    '.osssssssso.',
    '.oskssksso..',
    '.osssssssso.',
    '.osooooooso.',
    '.osorrrrroso',
    '..oorwwrroo.',
    '..osorrroso.',
    '...ooooooo..',
    '............',
    '............',
  ],
  // A face with its eyes shut, and a Z drifting up.
  bored: [
    '........www.',
    '...oooo...w.',
    '..osssso.www',
    '.osssssso...',
    '.ossoossso..',
    '.osssssso...',
    '.osooooso...',
    '.osssssso...',
    '..osssso....',
    '...oooo.....',
    '............',
    '............',
  ],
  // A face with a drop running down its forehead.
  sweat: [
    '...oooooo...',
    '..osssssso..',
    '.osssssssbo.',
    '.ossssssbbo.',
    '.oskssksbso.',
    '.osssssssso.',
    '.ossooooosso',
    '.osssssssso.',
    '..osssssso..',
    '...oooooo...',
    '............',
    '............',
  ],
  // The letters G and G.
  gg: [
    '............',
    '.yyyy..yyyy.',
    'y....yy.....',
    'y....yy.....',
    'y.yy.yy.yy..',
    'y..y.yy..y..',
    '.yyy..yyyy..',
    '............',
    '............',
    '............',
    '............',
    '............',
  ],
};

/** The picture for an emote in the wheel. Decoration only: the button beside it says the name in words. */
export function emoteSprite(id: WheelId): SVGSVGElement {
  const svg = draw(GRIDS[id], PALETTE, '');
  svg.classList.add('emote-sprite');
  return svg;
}

export const emoteGrid = (id: WheelId): string[] => GRIDS[id];
