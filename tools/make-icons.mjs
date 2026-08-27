/* Generates the app icons as real PNGs with no image library — Node's zlib and
 * a hand-rolled PNG chunk writer. Deterministic, and nothing to install.
 *
 * Mark: ink field, blue bar, yellow plates. A dumbbell reads at 32px where
 * anything more detailed turns to mush. */

import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const CRC = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return (buf) => {
    let c = -1;
    for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
})();

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(CRC(td));
  return Buffer.concat([len, td, crc]);
}

function png(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;                       /* filter: none */
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const INK = hex('#15171B'), BLUE = hex('#1B5FA8'), YELLOW = hex('#C98A08');

/* `inset` shrinks the mark for the maskable variant's safe zone. */
function draw(size, inset, rounded) {
  const buf = Buffer.alloc(size * size * 4);
  const r = rounded ? size * 0.22 : 0;
  const s = size;
  const put = (x, y, c) => {
    const i = (y * s + x) * 4;
    buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  };

  const m = s * inset;                  /* mark margin */
  const barH = s * 0.13;
  const barY0 = (s - barH) / 2, barY1 = barY0 + barH;
  const plateW = s * 0.115, plateH = s * 0.42;
  const plateY0 = (s - plateH) / 2, plateY1 = plateY0 + plateH;
  const innerX0 = m, innerX1 = s - m;

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      /* rounded-corner background */
      if (rounded) {
        const cx = x < r ? r : x > s - r ? s - r : x;
        const cy = y < r ? r : y > s - r ? s - r : y;
        if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) { buf[(y * s + x) * 4 + 3] = 0; continue; }
      }
      let c = INK;
      const inBar = y >= barY0 && y < barY1 && x >= innerX0 && x < innerX1;
      const inLeftPlate = y >= plateY0 && y < plateY1 && x >= innerX0 && x < innerX0 + plateW;
      const inRightPlate = y >= plateY0 && y < plateY1 && x >= innerX1 - plateW && x < innerX1;
      if (inLeftPlate || inRightPlate) c = YELLOW;
      else if (inBar) c = BLUE;
      put(x, y, c);
    }
  }
  return buf;
}

mkdirSync('icons', { recursive: true });
const out = [
  ['icons/icon-192.png', 192, 0.14, true],
  ['icons/icon-512.png', 512, 0.14, true],
  ['icons/maskable-512.png', 512, 0.26, false],   /* full bleed, mark inside the safe zone */
  ['icons/apple-touch-icon.png', 180, 0.14, false] /* iOS applies its own mask */
];
for (const [file, size, inset, rounded] of out) {
  writeFileSync(file, png(size, size, draw(size, inset, rounded)));
  console.log('wrote', file, size + 'x' + size);
}
