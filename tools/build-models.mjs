// Builds models/*.glb, thumbs/*.svg and catalog.json from the product list below.
// Every size is in centimeters and is the real size of the product.
// Run: node tools/build-models.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildGlb } from '../glb.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cm = (v) => v / 100;

// part helper: box/cyl with size and bottom-center position, all in cm
const B = (mat, w, h, d, x = 0, y = 0, z = 0) => ({ shape: 'box', mat, size: [w, h, d], pos: [x, y, z] });
const C = (mat, w, h, d, x = 0, y = 0, z = 0) => ({ shape: 'cyl', mat, size: [w, h, d], pos: [x, y, z] });

const legs4 = (mat, w, d, h, s, inset = 0) => {
  const x = w / 2 - s / 2 - inset, z = d / 2 - s / 2 - inset;
  return [[-x, -z], [x, -z], [-x, z], [x, z]].map(([px, pz]) => B(mat, s, h, s, px, 0, pz));
};

const M = {
  fabric: { color: '#7d8a96', rough: 0.95 },
  fabricDark: { color: '#5f6b76', rough: 0.95 },
  oak: { color: '#c49a6c', rough: 0.7 },
  walnut: { color: '#6e4b33', rough: 0.65 },
  white: { color: '#eeeeea', rough: 0.6 },
  black: { color: '#202124', rough: 0.4, metal: 0.3 },
  screen: { color: '#0b0c0f', rough: 0.15 },
  steel: { color: '#b8bcc2', rough: 0.35, metal: 0.8 },
  linen: { color: '#e9e2d4', rough: 0.9 },
  rug: { color: '#b86f50', rough: 1 },
  terracotta: { color: '#b5603c', rough: 0.85 },
  leaf: { color: '#3f7d4e', rough: 0.8 },
};

function sofa(w) {
  const d = 95, arm = 15, legH = 8, baseH = 22, seatT = 14, backD = 20;
  const inner = w - 2 * arm, n = Math.max(1, Math.round(inner / 65)), cw = inner / n;
  const seatY = legH + baseH, seatD = d - backD;
  const p = [
    ...legs4('walnut', w, d, legH, 5, 4),
    B('fabricDark', w, baseH, d, 0, legH, 0),
    B('fabricDark', w, 85 - seatY, backD, 0, seatY, -d / 2 + backD / 2),
    B('fabricDark', arm, 30, d - backD, -w / 2 + arm / 2, seatY, backD / 2),
    B('fabricDark', arm, 30, d - backD, w / 2 - arm / 2, seatY, backD / 2),
  ];
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + cw * i + cw / 2;
    p.push(B('fabric', cw - 1, seatT, seatD - 2, x, seatY, -d / 2 + backD + seatD / 2));
    p.push(B('fabric', cw - 2, 34, 13, x, seatY + seatT, -d / 2 + backD + 6.5));
  }
  return p;
}

function shelf(w, h, d, n) {
  const t = 2, p = [
    B('white', t, h, d, -w / 2 + t / 2), B('white', t, h, d, w / 2 - t / 2),
    B('white', w - 2 * t, t, d, 0, h - t), B('white', w - 2 * t, 6, d - 2, 0, 0, 1),
    B('white', w - 2 * t, h - t - 6, 0.6, 0, 6, -d / 2 + 0.3),
  ];
  const step = (h - 6 - t) / n;
  for (let i = 1; i < n; i++) p.push(B('white', w - 2 * t, t, d - 1, 0, 6 + step * i, 0.5));
  return p;
}

const products = [
  {
    id: 'sofa-3', cat: 'sofa', name: { de: 'Sofa, 3-Sitzer', en: 'Sofa, 3 seats' },
    parts: sofa(220),
  },
  {
    id: 'armchair', cat: 'sofa', name: { de: 'Sessel', en: 'Armchair' },
    parts: sofa(90),
  },
  {
    id: 'coffee-table', cat: 'table', name: { de: 'Couchtisch', en: 'Coffee table' },
    parts: [B('oak', 110, 4, 60, 0, 41), ...legs4('walnut', 110, 60, 41, 4, 3), B('oak', 102, 2, 52, 0, 12)],
  },
  {
    id: 'dining-table', cat: 'table', name: { de: 'Esstisch', en: 'Dining table' },
    parts: [B('oak', 160, 4, 90, 0, 71), ...legs4('oak', 160, 90, 71, 6, 6)],
  },
  {
    id: 'desk', cat: 'table', name: { de: 'Schreibtisch', en: 'Desk' },
    parts: [
      B('white', 140, 3, 70, 0, 72),
      ...[-1, 1].flatMap((s) => [
        B('black', 6, 69, 4, s * 62, 3, 0), B('black', 7, 3, 64, s * 62, 0, 0),
        B('black', 5, 3, 60, s * 62, 69, 0),
      ]),
      B('black', 118, 4, 3, 0, 62, -25),
    ],
  },
  {
    id: 'bookcase', cat: 'storage', name: { de: 'Bücherregal', en: 'Bookcase' },
    parts: shelf(80, 202, 28, 6),
  },
  {
    id: 'lowboard', cat: 'storage', name: { de: 'TV-Lowboard', en: 'TV stand' },
    parts: [
      B('walnut', 180, 38, 40, 0, 7), ...legs4('black', 180, 40, 7, 3, 6),
      B('black', 0.6, 30, 0.5, -30, 11, 20.2), B('black', 0.6, 30, 0.5, 30, 11, 20.2),
    ],
  },
  {
    id: 'tv-65', cat: 'tech', placement: 'wall', name: { de: 'Fernseher 65 Zoll', en: 'TV 65 inch' },
    parts: [B('black', 145, 84, 3, 0, 0, 0), B('screen', 143, 80.5, 0.3, 0, 2.5, 1.55)],
  },
  {
    id: 'bed-140', cat: 'bed', name: { de: 'Bett 140 × 200', en: 'Bed 140 × 200' },
    parts: [
      B('oak', 150, 28, 210, 0, 0, 0),
      B('linen', 140, 22, 200, 0, 28, 3),
      B('oak', 150, 95, 6, 0, 0, -102),
      B('white', 55, 12, 35, -33, 50, -78), B('white', 55, 12, 35, 33, 50, -78),
    ],
  },
  {
    id: 'fridge', cat: 'tech', name: { de: 'Kühlschrank', en: 'Fridge' },
    parts: [
      B('white', 60, 185, 63, 0, 0, -1),
      B('white', 59.6, 120, 2, 0, 63, 31.5), B('white', 59.6, 61, 2, 0, 1, 31.5),
      B('steel', 2, 40, 2.5, 26, 70, 33.5), B('steel', 2, 25, 2.5, 26, 34, 33.5),
    ],
  },
  {
    id: 'washer', cat: 'tech', name: { de: 'Waschmaschine', en: 'Washing machine' },
    // cylinders stand upright, so the round door is drawn as a steel frame with a dark glass
    parts: [
      B('white', 60, 85, 60), B('black', 58, 7, 1, 0, 76, 30.5),
      B('steel', 38, 38, 1.2, 0, 22, 30.6), B('screen', 32, 32, 1.5, 0, 25, 30.7),
    ],
  },
  {
    id: 'plant', cat: 'deco', name: { de: 'Zimmerpflanze', en: 'House plant' },
    parts: [
      C('terracotta', 34, 32, 34), C('leaf', 60, 70, 60, 0, 32, 0), C('leaf', 42, 40, 42, 6, 90, -4),
    ],
  },
  {
    id: 'rug-200', cat: 'deco', name: { de: 'Teppich 200 × 300', en: 'Rug 200 × 300' },
    parts: [B('rug', 200, 1, 300)],
  },
];

function bounds(parts) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const { size: [w, h, d], pos: [x, y, z] } of parts) {
    const lo = [x - w / 2, y, z - d / 2], hi = [x + w / 2, y + h, z + d / 2];
    for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], lo[i]); mx[i] = Math.max(mx[i], hi[i]); }
  }
  return { mn, mx };
}

// --- isometric SVG thumbnail (painter's algorithm, good enough for boxy furniture)
const lin2hex = (hex, f) => {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [16, 8, 0].map((s) => Math.min(255, Math.round(((n >> s) & 255) * f)).toString(16).padStart(2, '0')).join('');
};
function thumb(parts) {
  const { mn, mx } = bounds(parts);
  const cx = (mn[0] + mx[0]) / 2, cz = (mn[2] + mx[2]) / 2;
  const cos = Math.cos(Math.PI / 6), sin = 0.5;
  const P = ([x, y, z]) => [(x - cx - (z - cz)) * cos, -y + (x - cx + (z - cz)) * sin];
  const sorted = [...parts].sort((a, b) => {
    const ka = a.pos[0] + a.pos[2] + a.pos[1] * 0.5 + a.size[1] * 0.25;
    const kb = b.pos[0] + b.pos[2] + b.pos[1] * 0.5 + b.size[1] * 0.25;
    return ka - kb;
  });
  const polys = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of sorted) {
    const [w, h, d] = p.size, [x, y, z] = p.pos;
    const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2, t = y + h;
    const col = M[p.mat].color;
    const faces = [
      [[[a, t, c], [b, t, c], [b, t, e], [a, t, e]], 1.12],
      [[[a, y, e], [b, y, e], [b, t, e], [a, t, e]], 0.92],
      [[[b, y, c], [b, y, e], [b, t, e], [b, t, c]], 0.72],
    ];
    for (const [pts, f] of faces) {
      const q = pts.map(P);
      for (const [u, v] of q) { x0 = Math.min(x0, u); y0 = Math.min(y0, v); x1 = Math.max(x1, u); y1 = Math.max(y1, v); }
      polys.push(`<path d="M${q.map(([u, v]) => `${u.toFixed(1)} ${v.toFixed(1)}`).join('L')}Z" fill="${lin2hex(col, f)}"/>`);
    }
  }
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${(x0 - pad).toFixed(1)} ${(y0 - pad).toFixed(1)} ${(x1 - x0 + 2 * pad).toFixed(1)} ${(y1 - y0 + 2 * pad).toFixed(1)}" stroke="#00000014" stroke-width="0.4" stroke-linejoin="round">${polys.join('')}</svg>`;
}

// Which classes of the Roboflow workflow "oku-furniture" (pretrained COCO) point to which product.
// The first product listing a class is the default match for it.
const COCO = {
  'sofa-3': ['couch'], armchair: ['chair', 'couch'], 'dining-table': ['dining table'],
  'coffee-table': ['dining table'], desk: ['dining table', 'laptop'], bookcase: ['book'],
  'bed-140': ['bed'], 'tv-65': ['tv'], fridge: ['refrigerator'], plant: ['potted plant', 'vase'],
};
const partsOut = [];

mkdirSync(join(root, 'models'), { recursive: true });
mkdirSync(join(root, 'thumbs'), { recursive: true });
const catalog = [];
for (const p of products) {
  const used = {};
  for (const part of p.parts) used[part.mat] = M[part.mat];
  const meters = p.parts.map((q) => ({ ...q, size: q.size.map(cm), pos: q.pos.map(cm) }));
  const glb = buildGlb(meters, used, p.id);
  writeFileSync(join(root, 'models', `${p.id}.glb`), glb);
  writeFileSync(join(root, 'thumbs', `${p.id}.svg`), thumb(p.parts));
  const { mn, mx } = bounds(p.parts);
  const dims = [mx[0] - mn[0], mx[2] - mn[2], mx[1] - mn[1]].map((v) => Math.round(v * 10) / 10);
  catalog.push({
    id: p.id, cat: p.cat, name: p.name, w: dims[0], d: dims[1], h: dims[2],
    placement: p.placement || 'floor', coco: COCO[p.id] || [],
  });
  partsOut.push({ id: p.id, parts: p.parts.map(({ shape, mat, size, pos }) => ({ shape, mat, size, pos })) });
  console.log(`${p.id.padEnd(14)} ${dims.join(' x ')} cm  ${glb.byteLength} B`);
}
writeFileSync(join(root, 'catalog.json'), JSON.stringify(catalog, null, 1) + '\n');
// Same parts for the iPhone app, which builds the models natively (sizes in cm, pos = bottom center).
writeFileSync(join(root, 'catalog-parts.json'), JSON.stringify({ materials: M, products: partsOut }) + '\n');
