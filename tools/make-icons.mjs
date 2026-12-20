// Writes icons/icon.svg and the PNG icons the manifest and iOS need. No dependencies.
// Run: node tools/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(out, { recursive: true });

// Design on a 100 x 100 grid: warm background, an isometric box standing on a floor line.
const BG = '#f4efe7';
const c = 0.866;
const box = (s) => {
  const cx = 50, cy = 56, r = 26 * s;
  const top = [[cx, cy - r], [cx + r * c, cy - r / 2], [cx, cy], [cx - r * c, cy - r / 2]];
  const left = [[cx - r * c, cy - r / 2], [cx, cy], [cx, cy + r], [cx - r * c, cy + r / 2]];
  const right = [[cx, cy], [cx + r * c, cy - r / 2], [cx + r * c, cy + r / 2], [cx, cy + r]];
  return [[top, '#e08a63'], [left, '#b5603c'], [right, '#8f4529']];
};

const svgPoly = (pts) => pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
writeFileSync(join(out, 'icon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${BG}"/>` +
  box(1).map(([p, f]) => `<polygon points="${svgPoly(p)}" fill="${f}"/>`).join('') + '</svg>\n');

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
  let r = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
};
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function png(size, scale, rounded) {
  const polys = box(scale), bg = rgb(BG), SS = 4;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = ((px + (sx + 0.5) / SS) / size) * 100, y = ((py + (sy + 0.5) / SS) / size) * 100;
        if (rounded) { // rounded square mask like the SVG
          const dx = Math.max(22 - x, 0, x - 78), dy = Math.max(22 - y, 0, y - 78);
          if (dx * dx + dy * dy > 22 * 22) continue;
        }
        let col = bg;
        for (const [p, f] of polys) if (inside(p, x, y)) col = rgb(f);
        r += col[0]; g += col[1]; b += col[2]; a += 255;
      }
      const n = SS * SS, o = py * (size * 4 + 1) + 1 + px * 4;
      const cov = a / n;
      raw[o] = cov ? Math.round((r / n) * 255 / cov) : 0;
      raw[o + 1] = cov ? Math.round((g / n) * 255 / cov) : 0;
      raw[o + 2] = cov ? Math.round((b / n) * 255 / cov) : 0;
      raw[o + 3] = Math.round(cov);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

writeFileSync(join(out, 'icon-192.png'), png(192, 1, true));
writeFileSync(join(out, 'icon-512.png'), png(512, 1, true));
writeFileSync(join(out, 'maskable-512.png'), png(512, 0.75, false)); // full bleed, box inside the safe zone
writeFileSync(join(out, 'apple-touch-icon.png'), png(180, 1, false)); // iOS rounds the corners itself
console.log('icons written');
