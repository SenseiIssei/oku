// Furniture detection through the Roboflow workflow "oku-furniture".
// The request goes to our own nginx route, which adds the Roboflow key server side.
export const DETECT_URL = 'https://senseiissei.dev/oku/api/detect';
const MAX_SIDE = 640;

// Any image source (File, Blob, ImageBitmap, canvas) -> JPEG of at most 640 px, as base64 + blob.
export async function toJpeg(src) {
  const bmp = src instanceof ImageBitmap ? src : await createImageBitmap(src);
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s), h = Math.round(bmp.height * s);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  if (bmp !== src) bmp.close(); // the full size photo is not needed any more
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  c.width = c.height = 0;
  const b64 = await new Promise((r) => {
    const fr = new FileReader();
    fr.onload = () => r(String(fr.result).split(',')[1]);
    fr.readAsDataURL(blob);
  });
  return { blob, b64, w, h };
}

// -> { width, height, predictions: [{ x, y, width, height, class, confidence }] } in pixels of the sent JPEG
export async function detect(b64, signal) {
  const res = await fetch(DETECT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputs: { image: { type: 'base64', value: b64 } } }),
    signal,
  });
  if (res.status === 429) throw new Error('rate');
  if (!res.ok) throw new Error(`http ${res.status}`);
  const out = (await res.json()).outputs?.[0]?.predictions;
  if (!out) throw new Error('shape');
  const preds = (out.predictions || []).sort((a, b) => b.confidence - a.confidence);
  return { width: out.image.width, height: out.image.height, predictions: preds };
}
