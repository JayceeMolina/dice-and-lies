// Draws the home-screen icons from the same pixel shot glass the game uses, with no image libraries.
// The art is original to this project. Run with: node scripts/make-icons.mjs   (the PNG files are committed)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'icons');
mkdirSync(out, { recursive: true });

// Same grid and colours as `glass` in src/ui/sprites.ts (the full glass).
const GLASS = [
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
];
const PALETTE = { o: '#160d1f', w: '#ffffff', g: '#c9e6ff', l: '#f2a33a', d: '#c9731c' };
const BACKGROUND = '#2b1840';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// PNG needs a CRC of each chunk. This is the standard table-driven one.
const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
};

function icon(size) {
  // The glass sits in the middle with room around it, so a round or rounded mask on a phone never cuts it.
  const cell = Math.floor((size * 0.56) / GLASS[0].length);
  const w = GLASS[0].length * cell;
  const h = GLASS.length * cell;
  const left = Math.floor((size - w) / 2);
  const top = Math.floor((size - h) / 2);
  const bg = rgb(BACKGROUND);
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const gx = Math.floor((x - left) / cell);
      const gy = Math.floor((y - top) / cell);
      const ch = x >= left && y >= top ? GLASS[gy]?.[gx] : undefined;
      const [r, g, b] = ch && ch !== '.' ? rgb(PALETTE[ch]) : bg;
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits per channel
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(join(out, name), icon(size));
  console.log(`wrote web/icons/${name}`);
}
