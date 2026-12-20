import { buildGlb, bakeScale } from './glb.js';

const de = (navigator.language || 'de').toLowerCase().startsWith('de');
const T = de ? {} : {
  tagline: 'Put it in your room. At real size.',
  customTitle: 'Your own dimensions', customHint: 'Type in the size from the shop and see if it fits.',
  width: 'Width', depth: 'Depth', height: 'Height', shape: 'Shape', shapeBox: 'Box', shapeCyl: 'Cylinder',
  place: 'Place', floor: 'Floor', wall: 'Wall', color: 'Color', show: 'View',
  ownTitle: 'Your own 3D model', ownHint: 'Load a .glb file and enter one real dimension. Oku scales the model to exactly that size.',
  file: 'File', axis: 'Dimension', value: 'Value', ar: 'View in your room',
  install: 'Tip: "Share → Add to Home Screen" (iPhone) or "Install app" (Android) turns Oku into an app.',
  all: 'All', sofa: 'Seating', table: 'Tables', storage: 'Storage', bed: 'Beds', tech: 'Appliances', deco: 'Decor',
  custom: 'Custom size', own: 'Your model',
  noAr: 'AR works on the phone: iPhone with Safari, Android with Chrome and ARCore.',
  arHint: 'Move the phone slowly over the floor until the object appears. It stays in place and keeps its real size.',
  wallHint: 'Point the phone at a wall, the object sticks to it.',
  badGlb: 'This file could not be read as GLB.',
};
const D = {
  width: 'Breite', depth: 'Tiefe', height: 'Höhe',
  all: 'Alle', sofa: 'Sitzen', table: 'Tische', storage: 'Stauraum', bed: 'Betten', tech: 'Geräte', deco: 'Deko',
  custom: 'Eigenes Maß', own: 'Eigenes Modell',
  noAr: 'AR läuft auf dem Handy: iPhone mit Safari, Android mit Chrome und ARCore.',
  arHint: 'Handy langsam über den Boden bewegen, bis das Objekt erscheint. Es bleibt stehen und behält seine echte Größe.',
  wallHint: 'Handy auf eine Wand richten, das Objekt haftet daran.',
  badGlb: 'Diese Datei ließ sich nicht als GLB lesen.',
};
const t = (k) => T[k] ?? D[k] ?? k;
const lang = de ? 'de' : 'en';
const nf = new Intl.NumberFormat(de ? 'de-DE' : 'en-US', { maximumFractionDigits: 1 });
const cmStr = (v) => `${nf.format(v)} cm`;
const $ = (s) => document.querySelector(s);

document.documentElement.lang = lang;
if (!de) for (const el of document.querySelectorAll('[data-t]')) {
  const k = el.dataset.t;
  if (T[k]) el.textContent = T[k];
}

// ---- catalog
const grid = $('#grid'), chips = $('#chips');
let catalog = [];
let filter = 'all';

function render() {
  const frag = document.createDocumentFragment();
  for (const p of catalog) {
    if (filter !== 'all' && p.cat !== filter) continue;
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = `<img src="thumbs/${p.id}.svg" alt="" loading="lazy" decoding="async"><strong></strong><span></span>`;
    b.querySelector('strong').textContent = p.name[lang];
    b.querySelector('span').textContent = `${nf.format(p.w)} × ${nf.format(p.d)} × ${nf.format(p.h)} cm`;
    b.onclick = () => openProduct(p);
    frag.append(b);
  }
  grid.replaceChildren(frag);
}

function renderChips() {
  const cats = ['all', ...new Set(catalog.map((p) => p.cat))];
  chips.replaceChildren(...cats.map((c) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = t(c);
    b.setAttribute('aria-pressed', c === filter);
    b.onclick = () => { filter = c; renderChips(); render(); };
    return b;
  }));
}

// ---- viewer
const dlg = $('#viewer'), stage = $('#stage');
let mvReady = null, blobUrl = null, mv = null;

// model-viewer (WebGL, WebXR, USDZ export) is the heavy part, so it loads only on first use.
const loadMv = () => (mvReady ??= import('./vendor/model-viewer.min.js'));

// Own button below the canvas, so it never covers the model.
const arBtn = $('#arBtn');
arBtn.onclick = () => mv?.activateAR();

function freeViewer() {
  arBtn.hidden = true;
  if (mv) { mv.remove(); mv = null; }
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
}

function setDims(w, d, h) {
  $('#vdims').textContent = `${t('width')[0]} ${cmStr(w)} · ${t('depth')[0]} ${cmStr(d)} · ${t('height')[0]} ${cmStr(h)}`;
}

function placeHotspots() {
  const c = mv.getBoundingBoxCenter(), s = mv.getDimensions();
  const x = s.x / 2, y = s.y / 2, z = s.z / 2;
  mv.updateHotspot({ name: 'hotspot-w', position: `${c.x} ${c.y - y} ${c.z + z}` });
  // the camera looks from front right (camera-orbit), so height and depth sit on the right edge
  mv.updateHotspot({ name: 'hotspot-h', position: `${c.x + x} ${c.y} ${c.z + z}` });
  mv.updateHotspot({ name: 'hotspot-d', position: `${c.x + x} ${c.y - y} ${c.z}` });
  mv.querySelector('[slot=hotspot-w]').textContent = cmStr(s.x * 100);
  mv.querySelector('[slot=hotspot-h]').textContent = cmStr(s.y * 100);
  mv.querySelector('[slot=hotspot-d]').textContent = cmStr(s.z * 100);
  return s;
}

async function openViewer({ name, src, placement = 'floor', onLoad, blob = false }) {
  freeViewer();
  if (blob) blobUrl = src;
  $('#vname').textContent = name;
  $('#vdims').textContent = '';
  $('#vhint').textContent = '';
  if (!dlg.open) dlg.showModal();
  await loadMv();
  mv = $('#mvTpl').content.firstElementChild.cloneNode(true);
  mv.setAttribute('ar-placement', placement);
  mv.setAttribute('alt', name);
  const el = mv;
  mv.addEventListener('load', async () => {
    if (el !== mv) return;
    if (onLoad && (await onLoad(el)) === false) return;
    const s = placeHotspots();
    setDims(s.x * 100, s.z * 100, s.y * 100);
    arBtn.hidden = !el.canActivateAR;
    $('#vhint').textContent = el.canActivateAR ? t(placement === 'wall' ? 'wallHint' : 'arHint') : t('noAr');
  });
  const bar = mv.querySelector('.progress');
  mv.addEventListener('progress', (e) => { bar.hidden = e.detail.totalProgress >= 1; });
  mv.addEventListener('error',() => { $('#vhint').textContent = t('badGlb'); });
  mv.src = src;
  stage.append(mv);
}

function openProduct(p) {
  history.replaceState(null, '', `?p=${encodeURIComponent(p.id)}`);
  openViewer({ name: p.name[lang], src: `models/${p.id}.glb`, placement: p.placement });
}

function openBlob(bytes, name, placement, onLoad) {
  const src = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
  openViewer({ name, src, placement, onLoad, blob: true });
}

function onClosed() {
  if (dlg.open) return; // the close event fires late; the dialog may already show the next model
  freeViewer();
  if (location.search) history.replaceState(null, '', location.pathname);
}
dlg.addEventListener('close', onClosed); // Escape and back gesture
$('#close').onclick = () => { dlg.close(); onClosed(); };

// ---- custom box
$('#boxForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const w = +f.get('w'), d = +f.get('d'), h = +f.get('h');
  if (!(w > 0 && d > 0 && h > 0)) return;
  const glb = buildGlb(
    [{ shape: f.get('shape'), mat: 'm', size: [w / 100, h / 100, d / 100], pos: [0, 0, 0] }],
    { m: { color: f.get('color'), rough: 0.75 } },
    'custom',
  );
  openBlob(glb, `${t('custom')} ${nf.format(w)} × ${nf.format(d)} × ${nf.format(h)} cm`, f.get('placement'));
});

// ---- own GLB, scaled to one real dimension
$('#glbForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const file = f.get('file'), axis = f.get('axis'), target = +f.get('v') / 100;
  if (!file?.size || !(target > 0)) return;
  let raw = await file.arrayBuffer();
  const key = { w: 'x', h: 'y', d: 'z' }[axis];
  if (raw.byteLength < 20 || new DataView(raw).getUint32(0, true) !== 0x46546c67) { alert(t('badGlb')); return; }
  let baked = false;
  openBlob(raw, `${t('own')}: ${file.name}`, f.get('placement'), async (el) => {
    if (baked) return true;
    const size = el.getDimensions()[key];
    if (!(size > 0)) return true;
    baked = true;
    const bytes = bakeScale(raw, target / size);
    raw = null; // only the baked copy stays alive
    const url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' }));
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    blobUrl = url;
    el.src = url; // load fires again with the real size
    return false;
  });
});

// ---- start
fetch('catalog.json').then((r) => r.json()).then((c) => {
  catalog = c;
  renderChips();
  render();
  const id = new URLSearchParams(location.search).get('p');
  const p = id && catalog.find((x) => x.id === id);
  if (p) openProduct(p);
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
