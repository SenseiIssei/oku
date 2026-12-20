// Writes the 1024 x 1024 iOS app icon (RGB, no alpha, as App Store Connect wants it).
// Same design as tools/make-icons.mjs. No dependencies.
// Run from the repo root: node ios/tools/make-appicon.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'App', 'Assets.xcassets', 'AppIcon.appiconset', 'AppIcon-1024.png');

const BG = '#f4efe7';
const c = 0.866;
const cx = 50, cy = 56, r = 26;
const polys = [
  [[[cx, cy - r], [cx + r * c, cy - r / 2], [cx, cy], [cx - r * c, cy - r / 2]], '#e08a63'],
  [[[cx - r * c, cy - r / 2], [cx, cy], [cx, cy + r], [cx - r * c, cy + r / 2]], '#b5603c'],
  [[[cx, cy], [cx + r * c, cy - r / 2], [cx + r * c, cy + r / 2], [cx, cy + r]], '#8f4529'],
];

const crcT = new Uint32Array(256).map((_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (b) => { let x = ~0; for (const v of b) x = crcT[(x ^ v) & 255] ^ (x >>> 8); return ~x >>> 0; };
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
  b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length);
  return b;
}
const inside = (pts, x, y) => {
  let res = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) res = !res;
  }
  return res;
};
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

const size = 1024, SS = 3, bg = rgb(BG);
const raw = Buffer.alloc(size * (size * 3 + 1));
for (let py = 0; py < size; py++) {
  raw[py * (size * 3 + 1)] = 0;
  for (let px = 0; px < size; px++) {
    let R = 0, G = 0, B = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const x = ((px + (sx + 0.5) / SS) / size) * 100, y = ((py + (sy + 0.5) / SS) / size) * 100;
      let col = bg;
      for (const [p, f] of polys) if (inside(p, x, y)) col = rgb(f);
      R += col[0]; G += col[1]; B += col[2];
    }
    const n = SS * SS, o = py * (size * 3 + 1) + 1 + px * 3;
    raw[o] = Math.round(R / n); raw[o + 1] = Math.round(G / n); raw[o + 2] = Math.round(B / n);
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; // 8 bit RGB, no alpha
writeFileSync(out, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log('app icon written');
