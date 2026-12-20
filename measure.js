// Live measuring with WebXR (Chrome on Android with ARCore).
// Uses what the phone already knows about its camera: the projection matrix (built from the
// calibrated camera intrinsics), the ARCore floor from hit testing and, where the phone has it,
// the ARCore depth map. The camera frame goes to the furniture detector, the box that comes back
// is turned into real centimeters with that geometry.
import { toJpeg, detect } from './detect.js';

const OUT = 640; // long side of the frame sent to the detector
const GRID_X = 48, GRID_Y = 64; // depth samples over the whole view, taken at the moment of the shot

// Typical depth / width ratio per class, only used when the back side cannot be measured.
const RATIO = { couch: 0.42, chair: 1, bed: 1.35, 'dining table': 0.56, tv: 0.06, refrigerator: 1.05, 'potted plant': 1, bench: 0.3 };

const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
// Flipped vertically so that readPixels (bottom row first) yields the image top row first.
const FS = `#version 300 es
precision mediump float;
in vec2 uv; uniform sampler2D t; out vec4 o;
void main() { o = texture(t, vec2(uv.x, 1.0 - uv.y)); }`;

function invert4(m) {
  const a = m, o = new Float32Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4];
  const b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6];
  const b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12];
  const b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * det; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * det;
  o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * det; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * det;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * det; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * det;
  o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * det; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * det;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * det; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * det;
  o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * det; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * det;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * det; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * det;
  o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * det; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * det;
  return o;
}
const mul4v = (m, [x, y, z, w]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w,
  m[2] * x + m[6] * y + m[10] * z + m[14] * w, m[3] * x + m[7] * y + m[11] * z + m[15] * w,
];

// Geometry of one shot: everything needed after the frame is gone.
function makeShot(view) {
  const invP = invert4(view.projectionMatrix);
  const M = view.transform.matrix; // view -> world
  const origin = [M[12], M[13], M[14]];
  // u, v in 0..1 with v going down, as in the image
  const viewDir = (u, v) => {
    const n = mul4v(invP, [u * 2 - 1, 1 - v * 2, -1, 1]);
    return [n[0] / n[3], n[1] / n[3], n[2] / n[3]];
  };
  const toWorld = (d) => {
    const w = mul4v(M, [d[0], d[1], d[2], 0]);
    return [w[0], w[1], w[2]];
  };
  const ray = (u, v) => {
    const d = toWorld(viewDir(u, v)), l = Math.hypot(...d);
    return [d[0] / l, d[1] / l, d[2] / l];
  };
  // depth is measured along the view axis (-z), as ARCore reports it
  const point = (u, v, depth) => {
    const d = viewDir(u, v), s = depth / -d[2], w = toWorld([d[0] * s, d[1] * s, d[2] * s]);
    return [origin[0] + w[0], origin[1] + w[1], origin[2] + w[2]];
  };
  const fwd = toWorld([0, 0, -1]);
  return { origin, ray, point, fwd };
}

const pct = (arr, q) => {
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.round(q * (s.length - 1))))];
};

function hitFloor(o, d, floorY) {
  if (Math.abs(d[1]) < 1e-4) return null;
  const s = (floorY - o[1]) / d[1];
  return s > 0 ? [o[0] + d[0] * s, floorY, o[2] + d[2] * s] : null;
}

// Width and height from the floor plane alone: bottom corners on the floor, top edge above the
// bottom center. Depth cannot be seen in one picture this way.
function measureFloor(shot, floorY, b, ratio) {
  const L = hitFloor(shot.origin, shot.ray(b.x0, b.y1), floorY);
  const R = hitFloor(shot.origin, shot.ray(b.x1, b.y1), floorY);
  const P = hitFloor(shot.origin, shot.ray((b.x0 + b.x1) / 2, b.y1), floorY);
  if (!L || !R || !P) return null;
  const w = Math.hypot(R[0] - L[0], R[2] - L[2]);
  const o = shot.origin, top = shot.ray((b.x0 + b.x1) / 2, b.y0);
  // height where the top ray passes the vertical line through a floor point Q
  const heightAt = (Q) => {
    const wv = [o[0] - Q[0], o[1] - Q[1], o[2] - Q[2]];
    const a = top[0] * top[0] + top[1] * top[1] + top[2] * top[2], bb = top[1];
    const dd = top[0] * wv[0] + top[1] * wv[1] + top[2] * wv[2], e = wv[1];
    const den = a - bb * bb;
    return den > 1e-6 ? Math.max(0, (a * e - bb * dd) / den) : 0;
  };
  let h = heightAt(P);
  // Below eye level the top surface is visible, so the top of the box is the BACK top edge:
  // move the vertical line back by the typical depth of this kind of object.
  if (floorY + h < o[1]) {
    const f = Math.hypot(shot.fwd[0], shot.fwd[2]) || 1, dep = ratio * w;
    h = heightAt([P[0] + (shot.fwd[0] / f) * dep, floorY, P[2] + (shot.fwd[2] / f) * dep]);
  }
  return { w, h, d: null };
}

// Width, depth and height from the depth samples inside the box.
function measureDepth(shot, floorY, b, samples) {
  const pts = [];
  for (let gy = 0; gy < GRID_Y; gy++) {
    const v = (gy + 0.5) / GRID_Y;
    if (v < b.y0 || v > b.y1) continue;
    for (let gx = 0; gx < GRID_X; gx++) {
      const u = (gx + 0.5) / GRID_X;
      if (u < b.x0 || u > b.x1) continue;
      const z = samples[gy * GRID_X + gx];
      if (z > 0.1 && z < 8) pts.push(shot.point(u, v, z));
    }
  }
  if (pts.length < 12) return null;
  const o = shot.origin;
  // drop the floor, and the wall or room behind the object (more than 1 m behind its median distance)
  const above = pts.filter((p) => p[1] > floorY + 0.02);
  if (above.length < 8) return null;
  const dist = above.map((p) => Math.hypot(p[0] - o[0], p[2] - o[2]));
  const med = pct(dist, 0.5);
  const keep = above.filter((p, i) => dist[i] <= med + 1 && dist[i] >= med - 2);
  if (keep.length < 8) return null;
  const h = pct(keep.map((p) => p[1]), 0.98) - floorY;
  // Footprint: the smallest rectangle around the points, turned in 2 degree steps. Furniture is
  // rectangular, and with two visible sides the principal axis would run diagonally.
  const ext = (a) => {
    const v = keep.map((p) => p[0] * a[0] + p[2] * a[1]);
    return pct(v, 0.98) - pct(v, 0.02);
  };
  let best = Infinity, ax = [1, 0], az = [0, 1], e1 = 0, e2 = 0;
  for (let deg = 0; deg < 90; deg += 2) {
    const r = (deg * Math.PI) / 180, a = [Math.cos(r), Math.sin(r)], c = [-a[1], a[0]];
    const ea = ext(a), ec = ext(c);
    if (ea * ec < best) { best = ea * ec; ax = a; az = c; e1 = ea; e2 = ec; }
  }
  // the axis that points away from the camera is the depth
  const f = Math.hypot(shot.fwd[0], shot.fwd[2]) || 1;
  const fx = shot.fwd[0] / f, fz = shot.fwd[2] / f;
  if (Math.abs(ax[0] * fx + ax[1] * fz) > Math.abs(az[0] * fx + az[1] * fz)) [e1, e2] = [e2, e1];
  return { w: e1, h, d: e2 };
}

export const _test = { makeShot, measureFloor, measureDepth, GRID_X, GRID_Y }; // used by tools/test-measure.mjs

export async function startMeasure({ t, showScan, onError }) {
  const overlay = document.getElementById('xrOverlay');
  const msg = document.getElementById('xrMsg');
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { xrCompatible: true, alpha: true, antialias: false, depth: false });
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'camera-access'],
      optionalFeatures: ['dom-overlay', 'depth-sensing'],
      domOverlay: { root: overlay },
      depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    });
  } catch (err) {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    onError(err);
    return;
  }

  overlay.hidden = false;
  msg.textContent = t('xrFloor');
  const layer = new XRWebGLLayer(session, gl);
  session.updateRenderState({ baseLayer: layer });
  const refSpace = await session.requestReferenceSpace('local');
  const viewer = await session.requestReferenceSpace('viewer');
  const hitSource = await session.requestHitTestSource({ space: viewer });
  const binding = new XRWebGLBinding(session, gl);
  const hasDepth = !!session.enabledFeatures?.includes('depth-sensing');

  // one small program and buffer to copy the camera texture into our own, smaller texture
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  const quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  let floorY = null, want = false, busy = false, done = false;

  const close = () => {
    if (done) return;
    done = true;
    overlay.hidden = true;
    hitSource.cancel();
    session.end().catch(() => {});
  };
  session.addEventListener('end', () => {
    done = true;
    overlay.hidden = true;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  });
  document.getElementById('xrClose').onclick = close;
  document.getElementById('xrShot').onclick = () => { if (floorY !== null && !busy) want = true; };

  function grab(frame, view) {
    const cam = view.camera;
    const s = Math.min(1, OUT / Math.max(cam.width, cam.height));
    const w = Math.round(cam.width * s), h = Math.round(cam.height * s);
    const tex = binding.getCameraImage(cam);
    const target = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(gl.getUniformLocation(prog, 't'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    const px = new Uint8ClampedArray(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(target);

    let samples = null;
    if (hasDepth) {
      try {
        const di = frame.getDepthInformation(view);
        if (di) {
          samples = new Float32Array(GRID_X * GRID_Y);
          for (let gy = 0; gy < GRID_Y; gy++) for (let gx = 0; gx < GRID_X; gx++) {
            samples[gy * GRID_X + gx] = di.getDepthInMeters((gx + 0.5) / GRID_X, (gy + 0.5) / GRID_Y);
          }
        }
      } catch { samples = null; }
    }
    return { image: new ImageData(px, w, h), shot: makeShot(view), samples };
  }

  async function analyse({ image, shot, samples }) {
    try {
      const bmp = await createImageBitmap(image);
      const jpg = await toJpeg(bmp);
      const r = await detect(jpg.b64);
      const predictions = r.predictions.map((p) => {
        const b = {
          x0: (p.x - p.width / 2) / r.width, x1: (p.x + p.width / 2) / r.width,
          y0: (p.y - p.height / 2) / r.height, y1: (p.y + p.height / 2) / r.height,
        };
        const ratio = RATIO[p.class] ?? 0.6;
        let m = samples && measureDepth(shot, floorY, b, samples);
        let guess = false;
        if (!m) m = measureFloor(shot, floorY, b, ratio);
        if (m) {
          // only the front was seen: the measured depth is far too small for this kind of object
          if (m.d === null || m.d < ratio * m.w * 0.5) { m.d = ratio * m.w; guess = true; }
          p.dims = { w: m.w * 100, d: m.d * 100, h: m.h * 100, depthGuess: guess };
        }
        return p;
      });
      close();
      showScan({
        url: URL.createObjectURL(jpg.blob), w: r.width, h: r.height, predictions,
        sub: hasDepth && samples ? t('measured') : t('xrNoDepth'),
      });
    } catch (err) {
      busy = false;
      msg.textContent = t('xrReady');
      onError(err);
    }
  }

  function onFrame(_time, frame) {
    if (done) return;
    session.requestAnimationFrame(onFrame);
    const pose = frame.getViewerPose(refSpace);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!pose) return;
    // floor = lowest roughly horizontal surface at least 50 cm below the phone
    for (const hit of frame.getHitTestResults(hitSource)) {
      const p = hit.getPose(refSpace);
      if (!p) continue;
      const q = p.transform.orientation;
      const upY = 1 - 2 * (q.x * q.x + q.z * q.z);
      const y = p.transform.position.y;
      if (upY > 0.9 && y < pose.transform.position.y - 0.5) {
        if (floorY === null || y < floorY - 0.05) floorY = y;
        else if (Math.abs(y - floorY) < 0.05) floorY += (y - floorY) * 0.1;
      }
      break;
    }
    if (floorY !== null && !busy) msg.textContent = t('xrReady');
    if (want) {
      want = false;
      busy = true;
      msg.textContent = t('xrBusy');
      const view = pose.views[0];
      let got = null;
      try { if (view.camera) got = grab(frame, view); } catch { got = null; }
      if (!got) { busy = false; msg.textContent = t('xrReady'); onError(new Error('camera')); return; }
      analyse(got); // grab ran inside the frame, where the camera image is valid; the network part runs after
    }
  }
  session.requestAnimationFrame(onFrame);
}
