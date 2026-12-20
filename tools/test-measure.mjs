// Checks the measuring geometry of measure.js against a synthetic scene with known sizes.
// A box stands on the floor, a calibrated camera looks at it; bounding box and depth map are
// computed exactly, then measured back. Run: node tools/test-measure.mjs
import { _test } from '../measure.js';
const { makeShot, measureFloor, measureDepth, GRID_X, GRID_Y } = _test;

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
// camera-to-world matrix looking from eye to target, y up
function lookAt(eye, target) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = norm(sub(eye, target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([...x, 0, ...y, 0, ...z, 0, ...eye, 1]);
}
function invertRigid(m) {
  const r = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0];
  const t = [m[12], m[13], m[14]];
  return new Float32Array([...r, -(r[0] * t[0] + r[4] * t[1] + r[8] * t[2]), -(r[1] * t[0] + r[5] * t[1] + r[9] * t[2]), -(r[2] * t[0] + r[6] * t[1] + r[10] * t[2]), 1]);
}
const mul = (m, [x, y, z, w]) => [0, 1, 2, 3].map((i) => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i] * w);

// Roughly a phone main camera held upright: about 65 degrees vertical field of view.
function scene({ eye, box, fovy = 1.13, aspect = 1080 / 1920 }) {
  const P = perspective(fovy, aspect, 0.1, 30), M = lookAt(eye, [box.cx, box.h * 0.4, box.cz]), V = invertRigid(M);
  const view = { projectionMatrix: P, transform: { matrix: M } };
  const project = (p) => {
    const c = mul(P, mul(V, [...p, 1]));
    return [(c[0] / c[3] + 1) / 2, (1 - c[1] / c[3]) / 2];
  };
  const x0 = box.cx - box.w / 2, x1 = box.cx + box.w / 2, z0 = box.cz - box.d / 2, z1 = box.cz + box.d / 2;
  let u0 = 1, u1 = 0, v0 = 1, v1 = 0;
  for (const x of [x0, x1]) for (const y of [0, box.h]) for (const z of [z0, z1]) {
    const [u, v] = project([x, y, z]);
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  if (u0 < 0 || u1 > 1 || v0 < 0 || v1 > 1) throw new Error(`object leaves the picture: ${[u0, u1, v0, v1].map((x) => x.toFixed(2))}`);
  // exact depth map: ray against box (slab test), else floor
  const shot = makeShot(view);
  const samples = new Float32Array(GRID_X * GRID_Y);
  const fwd = [-M[8], -M[9], -M[10]];
  for (let gy = 0; gy < GRID_Y; gy++) for (let gx = 0; gx < GRID_X; gx++) {
    const d = shot.ray((gx + 0.5) / GRID_X, (gy + 0.5) / GRID_Y);
    let tmin = 0, tmax = Infinity, ok = true;
    for (const [o, dd, lo, hi] of [[eye[0], d[0], x0, x1], [eye[1], d[1], 0, box.h], [eye[2], d[2], z0, z1]]) {
      if (Math.abs(dd) < 1e-9) { if (o < lo || o > hi) ok = false; continue; }
      let a = (lo - o) / dd, b = (hi - o) / dd;
      if (a > b) [a, b] = [b, a];
      tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
    }
    let t = ok && tmin <= tmax ? tmin : (d[1] < 0 ? -eye[1] / d[1] : 0);
    samples[gy * GRID_X + gx] = t * (d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]); // z depth
  }
  return { shot, b: { x0: u0, x1: u1, y0: v0, y1: v1 }, samples };
}

const cases = [
  { name: 'Sofa 220 x 95 x 85, from the front', ratio: 0.42, eye: [0.3, 1.45, 4.2], box: { cx: 0, cz: 0, w: 2.2, d: 0.95, h: 0.85 } },
  { name: 'Table 160 x 90 x 75, from front left', ratio: 0.56, eye: [-1.6, 1.5, 2.8], box: { cx: 0.2, cz: -0.3, w: 1.6, d: 0.9, h: 0.75 } },
  { name: 'Fridge 60 x 65 x 185', ratio: 1.05, eye: [0.4, 1.5, 2.6], box: { cx: 0, cz: 0, w: 0.6, d: 0.65, h: 1.85 } },
  { name: 'Armchair 90 x 95 x 85, from the side', ratio: 1, eye: [2.2, 1.4, 0.8], box: { cx: 0, cz: 0, w: 0.9, d: 0.95, h: 0.85 } },
];
// The depth map is the real measurement and must be close; the floor-plane fallback is an estimate.
let worstDepth = 0, worstFloor = 0;
const err = (got, want) => (got == null ? 1 : Math.abs(got - want) / want);
for (const c of cases) {
  const { shot, b, samples } = scene(c);
  const f = measureFloor(shot, 0, b, c.ratio), d = measureDepth(shot, 0, b, samples);
  const cm = (v) => (v == null ? '  -  ' : (v * 100).toFixed(1).padStart(5));
  console.log(c.name);
  console.log(`  floor plane: W ${cm(f?.w)}           H ${cm(f?.h)}`);
  console.log(`  depth map:   W ${cm(d?.w)}  D ${cm(d?.d)}  H ${cm(d?.h)}`);
  // from the side the visible "width" is the object's depth, so compare against the facing side
  const facing = Math.abs(c.eye[0] - c.box.cx) > Math.abs(c.eye[2] - c.box.cz) ? c.box.d : c.box.w;
  worstDepth = Math.max(worstDepth, err(d?.w, facing), err(d?.h, c.box.h));
  worstFloor = Math.max(worstFloor, err(f?.h, c.box.h));
}
console.log(`worst error, depth map (width, height): ${(worstDepth * 100).toFixed(1)} %`);
console.log(`worst error, floor plane (height):      ${(worstFloor * 100).toFixed(1)} %`);
process.exit(worstDepth < 0.08 && worstFloor < 0.2 ? 0 : 1);
