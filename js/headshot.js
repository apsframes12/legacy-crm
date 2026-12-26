// Headshots: background removal runs in the browser with a free, open model (MODNet, Apache-2.0)
// through transformers.js. Nothing is sent to a paid service and no keys are involved.
const TF = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2';
let M = null;
function load() {
  if (!M) M = (async () => {
    const t = await import(TF);
    t.env.allowLocalModels = false;
    const model = await t.AutoModel.from_pretrained('Xenova/modnet', { dtype: 'fp32' });
    const processor = await t.AutoProcessor.from_pretrained('Xenova/modnet');
    return { t, model, processor };
  })().catch(e => { M = null; throw e; });
  return M;
}
export const warm = () => load().then(() => true, () => false);
const loadImg = url => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file is not a picture this browser can open.')); i.src = url; });
const toBlob = (c, type, q) => new Promise(ok => c.toBlob(ok, type, q));

// Season a headshot belongs to: rosters turn over in the summer.
export const seasonNow = (d = new Date()) => d.getMonth() >= 5 ? d.getFullYear() : d.getFullYear() - 1;

// Square headshot, 640px. With cut: background removed (transparent), framed on the person.
export async function makeHeadshot(blob, { cut = true, size = 640 } = {}) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImg(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    const src = document.createElement('canvas'); src.width = w; src.height = h;
    const ctx = src.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0);
    let box = { x: 0, y: 0, w, h };
    if (cut) {
      const { t, model, processor } = await load();
      const image = await t.RawImage.fromURL(url);
      const { pixel_values } = await processor(image);
      const { output } = await model({ input: pixel_values });
      const mask = await t.RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(w, h);
      const px = ctx.getImageData(0, 0, w, h), m = mask.data, ch = mask.channels || 1;
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let i = 0, p = 0; i < w * h; i++, p += 4) {
        const al = m[i * ch]; px.data[p + 3] = al;
        if (al > 60) { const x = i % w, y = (i / w) | 0; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
      }
      ctx.putImageData(px, 0, 0);
      if (maxX < 0) throw new Error('No person found in that photo.');
      box = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
    }
    // Frame: square around the person, a little air above the head, centred left to right.
    const side = Math.round(Math.min(Math.max(box.w * 1.12, Math.min(box.h, box.w * 1.35)), Math.max(w, h)));
    const sx = Math.round(box.x + box.w / 2 - side / 2), sy = Math.round(Math.max(0, box.y - side * 0.06) - (cut ? 0 : 0));
    const out = document.createElement('canvas'); out.width = out.height = size;
    const o = out.getContext('2d'); o.imageSmoothingQuality = 'high';
    if (!cut) { o.fillStyle = '#111'; o.fillRect(0, 0, size, size); }
    o.drawImage(src, sx, cut ? sy : Math.max(0, Math.round((h - side) / 2)), side, side, 0, 0, size, size);
    let type = cut ? 'image/webp' : 'image/jpeg', file = await toBlob(out, type, 0.9);
    if (!file || (cut && file.type !== 'image/webp')) { type = cut ? 'image/png' : 'image/jpeg'; file = await toBlob(out, type, 0.9); }
    return { blob: file, type, ext: type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg', preview: out.toDataURL(type, 0.8) };
  } finally { URL.revokeObjectURL(url); }
}
