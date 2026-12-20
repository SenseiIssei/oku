// Tiny GLB writer and scale baker. No dependencies, runs in the browser and in Node.
// Units are meters, Y is up, the model stands on y = 0 and faces +Z (front).

const SEG = 24; // cylinder segments

// sRGB hex (#rrggbb) to linear RGB, which is what glTF baseColorFactor expects.
export function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((s) => {
    const c = ((n >> s) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

function pushBox(g, [w, h, d], [x, y, z]) {
  const hx = w / 2, hz = d / 2;
  const x0 = x - hx, x1 = x + hx, y0 = y, y1 = y + h, z0 = z - hz, z1 = z + hz;
  // each face: normal + 4 corners counter-clockwise seen from outside
  const faces = [
    [[0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    [[0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    [[1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
    [[-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    [[0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
    [[0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
  ];
  for (const [n, ...c] of faces) {
    const b = g.pos.length / 3;
    for (const p of c) { g.pos.push(...p); g.nrm.push(...n); }
    g.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
}

// Elliptic cylinder standing on y, size = [diameterX, height, diameterZ].
function pushCyl(g, [w, h, d], [x, y, z]) {
  const rx = w / 2, rz = d / 2;
  const side = g.pos.length / 3;
  for (let i = 0; i <= SEG; i++) {
    const a = (i / SEG) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    const nl = Math.hypot(c / rx, s / rz);
    for (const yy of [y, y + h]) {
      g.pos.push(x + c * rx, yy, z + s * rz);
      g.nrm.push(c / rx / nl, 0, s / rz / nl);
    }
  }
  for (let i = 0; i < SEG; i++) {
    const a = side + i * 2;
    g.idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  for (const [yy, ny] of [[y + h, 1], [y, -1]]) {
    const ctr = g.pos.length / 3;
    g.pos.push(x, yy, z); g.nrm.push(0, ny, 0);
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      g.pos.push(x + Math.cos(a) * rx, yy, z + Math.sin(a) * rz);
      g.nrm.push(0, ny, 0);
    }
    for (let i = 0; i < SEG; i++) {
      if (ny > 0) g.idx.push(ctr, ctr + 2 + i, ctr + 1 + i);
      else g.idx.push(ctr, ctr + 1 + i, ctr + 2 + i);
    }
  }
}

const pad4 = (n) => (n + 3) & ~3;

function assemble(json, bin) {
  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = pad4(enc.length), binLen = bin ? pad4(bin.byteLength) : 0;
  const total = 12 + 8 + jsonLen + (bin ? 8 + binLen : 0);
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(enc, 20);
  out.fill(0x20, 20 + enc.length, 20 + jsonLen);
  if (bin) {
    const o = 20 + jsonLen;
    dv.setUint32(o, binLen, true);
    dv.setUint32(o + 4, 0x004e4942, true); // "BIN\0"
    out.set(new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), o + 8);
  }
  return out;
}

// parts: [{ shape: 'box'|'cyl', size: [w,h,d], pos: [x,y,z], mat: 'name' }]
// mats:  { name: { color: '#rrggbb', rough?: 0..1, metal?: 0..1 } }
// pos is the center of the bottom face. Returns a Uint8Array (GLB).
export function buildGlb(parts, mats, name = 'model') {
  const matNames = Object.keys(mats);
  const groups = matNames.map(() => ({ pos: [], nrm: [], idx: [] }));
  for (const p of parts) {
    const g = groups[matNames.indexOf(p.mat)];
    if (!g) throw new Error(`unknown material ${p.mat}`);
    (p.shape === 'cyl' ? pushCyl : pushBox)(g, p.size, p.pos);
  }
  const used = groups.map((g, i) => [g, i]).filter(([g]) => g.idx.length);
  let bytes = 0;
  for (const [g] of used) {
    g.u32 = g.pos.length / 3 > 65535;
    bytes += g.pos.length * 8 + pad4(g.idx.length * (g.u32 ? 4 : 2));
  }
  const bin = new Uint8Array(bytes);
  const views = [], accessors = [], primitives = [];
  let off = 0;
  for (const [g, mi] of used) {
    const n = g.pos.length / 3;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < g.pos.length; i++) {
      const a = i % 3;
      if (g.pos[i] < min[a]) min[a] = g.pos[i];
      if (g.pos[i] > max[a]) max[a] = g.pos[i];
    }
    const addView = (arr, target) => {
      const len = arr.byteLength;
      new Uint8Array(bin.buffer, off, len).set(new Uint8Array(arr.buffer));
      views.push({ buffer: 0, byteOffset: off, byteLength: len, target });
      off += pad4(len);
      return views.length - 1;
    };
    const pv = addView(new Float32Array(g.pos), 34962);
    accessors.push({ bufferView: pv, componentType: 5126, count: n, type: 'VEC3', min, max });
    const nv = addView(new Float32Array(g.nrm), 34962);
    accessors.push({ bufferView: nv, componentType: 5126, count: n, type: 'VEC3' });
    const iv = addView(g.u32 ? new Uint32Array(g.idx) : new Uint16Array(g.idx), 34963);
    accessors.push({ bufferView: iv, componentType: g.u32 ? 5125 : 5123, count: g.idx.length, type: 'SCALAR' });
    const a = accessors.length;
    primitives.push({ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: mi });
  }
  const json = {
    asset: { version: '2.0', generator: 'oku' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{ name, primitives }],
    materials: matNames.map((m) => ({
      name: m,
      pbrMetallicRoughness: {
        baseColorFactor: [...hexToLinear(mats[m].color), 1],
        roughnessFactor: mats[m].rough ?? 0.8,
        metallicFactor: mats[m].metal ?? 0,
      },
    })),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bin.byteLength }],
  };
  return assemble(json, bin);
}

// Wraps every root node of the default scene in one node with the given scale,
// so the file itself carries the real size. Works for Quick Look, WebXR and Scene Viewer alike.
export function bakeScale(buffer, s) {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen)));
  let bin = null;
  const bo = 20 + jsonLen;
  if (bo + 8 <= buffer.byteLength) bin = new Uint8Array(buffer, bo + 8, dv.getUint32(bo, true));
  const sc = json.scenes[json.scene ?? 0];
  json.nodes = json.nodes || [];
  json.nodes.push({ name: 'oku-scale', scale: [s, s, s], children: sc.nodes || [] });
  sc.nodes = [json.nodes.length - 1];
  return assemble(json, bin);
}
