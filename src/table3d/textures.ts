/**
 * Every picture the 3D table wears, drawn in code onto tiny canvases: felt, wood, wallpaper, dice faces,
 * cards, the neon sign. No image files are loaded, so nothing is downloaded and nothing can be copied
 * from anywhere. All of it is original and made of flat colours and hand-placed pixels.
 */
import * as THREE from 'three';
import type { CardCategory } from '../engine/types';
import { Rng } from '../engine/rng';
import { avatarPixels, categoryPixels } from '../ui/sprites';
import { TABLE } from './layout';

export const CREAM = '#f6ecd2';
export const INK = '#160d1f';
export const FELT = '#1d6a58';
export const WOOD = '#8a5a34';
export const WOOD_DARK = '#5c3a20';
export const AMBER = '#f2a33a';
export const CRANBERRY = '#e8456b';
export const MINT = '#5ad1b0';

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('No 2D canvas');
  g.imageSmoothingEnabled = false;
  return [c, g];
}

export function texture(c: HTMLCanvasElement, opts: { crisp?: boolean; repeat?: [number, number] } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (opts.crisp) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
  }
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ dice

const PIPS: number[][] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const QUESTION = ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'];

/** One face of a die: cream with chunky pips, or a "?" when we may not know. 16 by 16 so each pip is a few big pixels. */
export function dieFace(value: number | null): HTMLCanvasElement {
  const [c, g] = canvas(16, 16);
  g.fillStyle = CREAM;
  g.fillRect(0, 0, 16, 16);
  g.fillStyle = '#dccfa8';
  g.fillRect(0, 15, 16, 1);
  g.fillRect(15, 0, 1, 16);
  if (value === null) {
    g.fillStyle = '#6a5a80';
    QUESTION.forEach((row, y) => {
      for (let x = 0; x < 5; x++) if (row[x] === '#') g.fillRect(3 + x * 2, 1 + y * 2, 2, 2);
    });
    return c;
  }
  for (const cell of PIPS[value] ?? []) {
    const cx = 4 + (cell % 3) * 4;
    const cy = 4 + Math.floor(cell / 3) * 4;
    g.fillStyle = value === 1 ? CRANBERRY : INK;
    if (value === 1) g.fillRect(5, 5, 5, 5);
    else g.fillRect(cx - 1, cy - 1, 3, 3);
  }
  return c;
}

// ------------------------------------------------------------------ the table

export function feltTile(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = FELT;
  g.fillRect(0, 0, 32, 32);
  const r = new Rng(7);
  for (let i = 0; i < 90; i++) {
    g.fillStyle = r.next() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.07)';
    g.fillRect(r.int(0, 31), r.int(0, 31), 1 + r.int(0, 1), 1);
  }
  return c;
}

export function woodTile(): HTMLCanvasElement {
  const [c, g] = canvas(64, 16);
  g.fillStyle = WOOD;
  g.fillRect(0, 0, 64, 16);
  const r = new Rng(21);
  for (let y = 0; y < 16; y += 2) {
    g.fillStyle = r.next() > 0.5 ? 'rgba(0,0,0,0.13)' : 'rgba(255,220,170,0.08)';
    g.fillRect(0, y, 64, 1 + r.int(0, 1));
  }
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let i = 0; i < 5; i++) g.fillRect(r.int(0, 60), r.int(0, 15), 3 + r.int(0, 6), 1);
  return c;
}

/** Chalk-line zones and the ring round the target, drawn once over the whole cloth. */
export function zonesCanvas(): HTMLCanvasElement {
  const perUnit = 80;
  const w = Math.round(TABLE.halfW * 2 * perUnit);
  const h = Math.round(TABLE.halfD * 2 * perUnit);
  const [c, g] = canvas(w, h);
  g.strokeStyle = 'rgba(246,236,210,0.34)';
  g.lineWidth = 3;
  g.setLineDash([10, 8]);
  const x = TABLE.halfW - 0.7;
  const rect = (z0: number, z1: number) => g.strokeRect((TABLE.halfW - x) * perUnit, (z0 + TABLE.halfD) * perUnit, x * 2 * perUnit, (z1 - z0) * perUnit);
  rect(0.3, 1.75);
  rect(-1.75, -0.3);
  return c;
}

export function blobShadow(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  const grad = g.createRadialGradient(16, 16, 2, 16, 16, 16);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

// ------------------------------------------------------------------ cards

export function cardBack(): HTMLCanvasElement {
  const [c, g] = canvas(32, 44);
  g.fillStyle = INK;
  g.fillRect(0, 0, 32, 44);
  g.fillStyle = CRANBERRY;
  g.fillRect(2, 2, 28, 40);
  g.fillStyle = CREAM;
  g.fillRect(5, 5, 22, 34);
  g.fillStyle = CRANBERRY;
  g.fillRect(7, 7, 18, 30);
  g.fillStyle = CREAM;
  // A diamond in the middle, built from rows.
  for (let r = -10; r < 10; r += 2) {
    const half = 10 - Math.abs(r + 1);
    g.fillRect(16 - half, 22 + r, half * 2, 2);
  }
  return c;
}

/** The face of a card: its category colour, the same little picture as the card in your hand. */
export function cardFront(category: CardCategory): HTMLCanvasElement {
  const art = categoryPixels(category);
  const [c, g] = canvas(32, 44);
  g.fillStyle = INK;
  g.fillRect(0, 0, 32, 44);
  g.fillStyle = CREAM;
  g.fillRect(2, 2, 28, 40);
  g.fillStyle = art.accent;
  g.fillRect(2, 2, 28, 9);
  g.fillStyle = art.dark;
  g.fillRect(2, 10, 28, 1);
  // The picture, doubled, on a dark plate.
  g.fillStyle = INK;
  g.fillRect(6, 14, 20, 20);
  for (const p of art.pixels) {
    g.fillStyle = p.color;
    g.fillRect(6 + p.x * 2, 14 + p.y * 2, 2, 2);
  }
  // Corner pips in the card's colour, like the numbers of a playing card.
  g.fillStyle = art.dark;
  g.fillRect(4, 4, 3, 3);
  g.fillRect(25, 4, 3, 3);
  g.fillRect(4, 36, 24, 2);
  g.fillStyle = art.accent;
  g.fillRect(4, 39, 24, 1);
  return c;
}

// ------------------------------------------------------------------ target chip, people

const DIGITS: Record<string, string[]> = {
  '0': ['###', '#.#', '#.#', '#.#', '###'],
  '1': ['.#.', '##.', '.#.', '.#.', '###'],
  '2': ['###', '..#', '###', '#..', '###'],
  '3': ['###', '..#', '###', '..#', '###'],
  '4': ['#.#', '#.#', '###', '..#', '..#'],
  '5': ['###', '#..', '###', '..#', '###'],
  '6': ['###', '#..', '###', '#.#', '###'],
  '7': ['###', '..#', '..#', '..#', '..#'],
  '8': ['###', '#.#', '###', '#.#', '###'],
  '9': ['###', '#.#', '###', '..#', '###'],
};

/** The target chip: red, with a dashed ring and the number in chunky hand-made digits that stay readable when small. */
export function chipCanvas(target: number): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = INK;
  g.beginPath();
  g.arc(16, 16, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = CRANBERRY;
  g.beginPath();
  g.arc(16, 16, 14, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(246,236,210,0.7)';
  g.lineWidth = 1;
  g.setLineDash([2, 2]);
  g.beginPath();
  g.arc(16, 16, 13, 0, Math.PI * 2);
  g.stroke();
  g.setLineDash([]);
  const text = String(Math.max(0, Math.floor(target))).slice(0, 3);
  const k = text.length > 2 ? 2 : 3;
  const width = (text.length * 4 - 1) * k;
  const x0 = Math.round(16 - width / 2);
  const y0 = Math.round(16 - (5 * k) / 2);
  for (const [dx, dy, color] of [[1, 1, INK], [0, 0, CREAM]] as const) {
    g.fillStyle = color;
    [...text].forEach((ch, i) => {
      (DIGITS[ch] ?? DIGITS['0']).forEach((row, y) => {
        for (let x = 0; x < 3; x++) if (row[x] === '#') g.fillRect(x0 + i * 4 * k + x * k + dx, y0 + y * k + dy, k, k);
      });
    });
  }
  return c;
}

/** The opponent: the same pixel picture as their avatar on the page, standing at the far side of the table. */
export function standeeCanvas(avatar: number): HTMLCanvasElement {
  const { width, height, pixels } = avatarPixels(avatar);
  const k = 10;
  const [c, g] = canvas(width * k, height * k);
  for (const p of pixels) {
    g.fillStyle = p.color;
    g.fillRect(p.x * k, p.y * k, k, k);
  }
  return c;
}

// ------------------------------------------------------------------ the bar around the table

/** Burgundy wallpaper with thin gold stripes and a small diamond between them. */
export function wallpaperTile(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = '#3a1630';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#471b3a';
  for (let x = 0; x < 32; x += 16) g.fillRect(x, 0, 8, 32);
  g.fillStyle = '#8a6a2a';
  g.fillRect(7, 0, 1, 32);
  g.fillRect(15, 0, 1, 32);
  g.fillRect(23, 0, 1, 32);
  g.fillRect(31, 0, 1, 32);
  g.fillStyle = '#a07a30';
  for (const [x, y] of [[11, 8], [27, 24]]) {
    g.fillRect(x, y - 2, 1, 5);
    g.fillRect(x - 2, y, 5, 1);
    g.fillRect(x - 1, y - 1, 3, 3);
  }
  return c;
}

/** Wood panelling for the lower wall: tall panels with a dark frame. */
export function panelTile(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = '#5a3420';
  g.fillRect(0, 0, 32, 32);
  g.fillStyle = '#6a3f26';
  g.fillRect(3, 3, 26, 26);
  g.fillStyle = '#7a4a2c';
  g.fillRect(5, 5, 22, 22);
  g.fillStyle = '#3a2012';
  g.fillRect(3, 3, 26, 1);
  g.fillRect(3, 3, 1, 26);
  g.fillStyle = '#946038';
  g.fillRect(5, 26, 22, 1);
  g.fillRect(26, 5, 1, 22);
  const r = new Rng(9);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 6; i++) g.fillRect(6 + r.int(0, 18), 6 + r.int(0, 18), 1, 3 + r.int(0, 5));
  return c;
}

/** Dark floorboards. */
export function floorTile(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  g.fillStyle = '#2a1810';
  g.fillRect(0, 0, 32, 32);
  const r = new Rng(33);
  for (let y = 0; y < 32; y += 8) {
    g.fillStyle = r.next() > 0.5 ? '#33201a' : '#24140d';
    g.fillRect(0, y, 32, 7);
    g.fillStyle = '#120a06';
    g.fillRect(0, y + 7, 32, 1);
    g.fillRect(r.int(0, 31), y, 1, 7);
  }
  return c;
}

/** The back bar: a lit panel behind the bottles so they stand out as dark shapes. */
export function backlightCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(16, 32);
  const grad = g.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0, '#5a2c3a');
  grad.addColorStop(0.5, '#a8643a');
  grad.addColorStop(1, '#5a2c3a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 16, 32);
  // A brass trim top and bottom.
  g.fillStyle = '#c9a24a';
  g.fillRect(0, 0, 16, 1);
  g.fillRect(0, 31, 16, 1);
  return c;
}

/** The sign over the bar: the game's name in amber tubes. The soft glow behind it is a second copy, blurred. */
export function neonCanvas(glow: boolean): HTMLCanvasElement {
  const [c, g] = canvas(192, 64);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '44px "Jersey 10", ui-monospace, monospace';
  if (glow) {
    g.shadowColor = '#ff9a3c';
    g.shadowBlur = 14;
    g.fillStyle = '#ff9a3c';
    g.fillText('DICE & LIES', 96, 30);
    g.fillText('DICE & LIES', 96, 30);
    return c;
  }
  g.fillStyle = '#ffd890';
  g.fillText('DICE & LIES', 96, 30);
  g.fillStyle = '#e8456b';
  g.fillRect(36, 54, 120, 2);
  g.fillStyle = '#ffd1da';
  g.fillRect(36, 54, 120, 1);
  return c;
}

/** A soft round glow, white in the middle. Tinted by whatever uses it. */
export function glowCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(32, 32);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return c;
}

/** The cone of light under a lamp: bright at the top, fading out at the bottom and the edges. */
export function coneCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(16, 64);
  for (let y = 0; y < 64; y++) {
    const a = 0.5 * (1 - y / 64) ** 1.4;
    g.fillStyle = `rgba(255,214,150,${a.toFixed(3)})`;
    g.fillRect(0, y, 16, 1);
  }
  return c;
}

/** The narrowing piece above a beam: as bright as the top of the beam where they meet, then fading to nothing. */
export function coneTopCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(16, 64);
  for (let y = 0; y < 64; y++) {
    const a = 0.5 * (y / 64) ** 1.4;
    g.fillStyle = `rgba(255,214,150,${a.toFixed(3)})`;
    g.fillRect(0, y, 16, 1);
  }
  return c;
}

/** A small flame for the candle. */
export function flameCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(8, 12);
  const rows = ['...##...', '..####..', '..####..', '.######.', '.######.', '.######.', '.######.', '..####..', '..####..', '...##...'];
  rows.forEach((row, y) => {
    for (let x = 0; x < 8; x++) {
      if (row[x] !== '#') continue;
      g.fillStyle = y > 6 ? '#ffe9a0' : y > 3 ? '#ffb84a' : '#ff8a2a';
      g.fillRect(x, y, 1, 1);
    }
  });
  return c;
}

/** A four-pointed star for when somebody passes out. */
export function starCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(9, 9);
  g.fillStyle = '#ffe27a';
  g.fillRect(4, 0, 1, 9);
  g.fillRect(0, 4, 9, 1);
  g.fillRect(3, 3, 3, 3);
  g.fillStyle = '#fff6c8';
  g.fillRect(4, 3, 1, 3);
  g.fillRect(3, 4, 3, 1);
  return c;
}

/** Rings that sit under a die and say what the screen knows about it. Each kind is its own ring. */
export function ringCanvas(mask: number): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  const ring = (r: number, w: number, color: string, dash: number[] = []) => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.setLineDash(dash);
    g.beginPath();
    g.arc(32, 32, r, 0, Math.PI * 2);
    g.stroke();
  };
  if (mask & 1) ring(29, 4, AMBER);
  if (mask & 2) ring(23, 3, MINT);
  if (mask & 4) ring(17, 3, '#8fb8ff', [5, 4]);
  if (mask & 8) ring(11, 3, CRANBERRY, [3, 3]);
  return c;
}

/** The ring that says "you can pick this die" (dashed) or "you have picked it" (solid, bright). */
export function pickRingCanvas(on: boolean): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  g.strokeStyle = on ? '#ffe27a' : 'rgba(246,236,210,0.85)';
  g.lineWidth = on ? 6 : 3;
  g.setLineDash(on ? [] : [6, 5]);
  g.beginPath();
  g.arc(32, 32, on ? 28 : 27, 0, Math.PI * 2);
  g.stroke();
  return c;
}

/** The soft dark edge of the screen, and the closing eyelids, when you pass out. */
export function vignetteCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(64, 64);
  const grad = g.createRadialGradient(32, 32, 10, 32, 32, 46);
  grad.addColorStop(0, 'rgba(8,3,14,0)');
  grad.addColorStop(1, 'rgba(8,3,14,0.95)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

export function lidCanvas(): HTMLCanvasElement {
  const [c, g] = canvas(4, 32);
  const grad = g.createLinearGradient(0, 0, 0, 32);
  grad.addColorStop(0, 'rgba(8,3,14,1)');
  grad.addColorStop(0.7, 'rgba(8,3,14,1)');
  grad.addColorStop(1, 'rgba(8,3,14,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 32);
  return c;
}
