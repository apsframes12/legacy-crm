import { SUPABASE_URL, ANON_JWT, DOCUSEAL_LINK } from './config.js?v=4';
const $ = id => document.getElementById(id);
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const FN = SUPABASE_URL + '/functions/v1/agreement';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const call = async (body) => {
  const r = await fetch(FN, { method: 'POST', headers: { Authorization: 'Bearer ' + ANON_JWT, apikey: ANON_JWT, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
};
$('ds').href = DOCUSEAL_LINK;

// the agreement, drawn with PDF.js so it reads the same on every phone
let pdf = null, drawnW = 0;
async function draw() {
  const box = $('pages'); if (!pdf) return;
  const w = Math.max(280, box.clientWidth - 16); if (Math.abs(w - drawnW) < 40) return; drawnW = w;
  const dpr = Math.min(devicePixelRatio || 1, 2.5), frag = document.createDocumentFragment();
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: (w / base.width) * dpr });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); c.setAttribute('aria-label', 'Page ' + i);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; frag.appendChild(c);
  }
  box.innerHTML = ''; box.appendChild(frag);
}
(async () => {
  try {
    const { pdf: b64 } = await call({ action: 'template' });
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const lib = await import(PDFJS + 'pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    pdf = await lib.getDocument({ data: bytes }).promise; await draw();
  } catch (e) { console.warn(e); $('pages').innerHTML = '<div class="empty">The agreement didn\'t load. Refresh to try again.</div>'; }
})();
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 250); });

// signature pads
const pads = {};
function pad(id) {
  const c = $(id), ctx = c.getContext('2d'); let drawing = false, inked = false, last = null;
  const size = () => { const r = c.getBoundingClientRect(), d = devicePixelRatio || 1; c.width = r.width * d; c.height = r.height * d; ctx.scale(d, d); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b1b44'; inked = false; };
  const pt = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.addEventListener('pointerdown', e => { drawing = true; last = pt(e); c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => { if (!drawing) return; const p = pt(e); ctx.beginPath(); ctx.moveTo(...last); ctx.lineTo(...p); ctx.stroke(); last = p; inked = true; });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => c.addEventListener(t, () => { drawing = false; }));
  pads[id] = { size, has: () => inked, png: () => c.toDataURL('image/png'), clear: () => { ctx.clearRect(0, 0, c.width, c.height); inked = false; } };
}
document.addEventListener('click', e => { const b = e.target.closest('[data-clear]'); if (b) pads[b.dataset.clear]?.clear(); });

// what fills in for them, shown before they sign
const today = new Date().toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'long', day: 'numeric', year: 'numeric' });
function fills() {
  const n = $('name').value.trim(), a = $('address').value.trim(), minor = $('minor').checked;
  $('fills').innerHTML = `<div class="mt">This fills in for you:</div>
    <div><b>Effective date:</b> ${esc(today)}</div>
    <div><b>Athlete:</b> ${n ? esc(n) : '<i>your name</i>'}</div>
    <div><b>Residing at:</b> ${a ? esc(a) : '<i>your address</i>'}</div>
    <div><b>Page 4:</b> your signature, printed name and today's date</div>${minor ? '<div><b>Page 5:</b> your parent or guardian\'s signature, name, relationship and date</div>' : ''}`;
}
['name', 'address'].forEach(id => $(id).addEventListener('input', fills));
$('minor').addEventListener('change', () => { $('gbox').hidden = !$('minor').checked; if ($('minor').checked) pads.gsig.size(); fills(); });

$('signnow').onclick = () => {
  $('signform').hidden = false; $('cta').hidden = true;
  if (!pads.sig) { pad('sig'); pad('gsig'); }
  pads.sig.size(); fills();
  $('signform').scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => $('name').focus(), 400);
};

$('signform').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('err'), btn = $('submit'), minor = $('minor').checked; err.textContent = '';
  const v = { name: $('name').value.trim(), email: $('email').value.trim(), phone: $('phone').value.trim(), school: $('school').value.trim(), address: $('address').value.trim() };
  if (!v.name.includes(' ')) return err.textContent = 'Add your full name.';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return err.textContent = 'Add a valid email.';
  if (v.address.length < 5) return err.textContent = 'Add your home address.';
  if (!pads.sig.has()) return err.textContent = 'Draw your signature in the box.';
  if (minor && (!$('gname').value.trim() || !$('grel').value.trim() || !pads.gsig.has())) return err.textContent = 'A parent or guardian needs to add their name, relationship and signature.';
  if (!$('consent').checked) return err.textContent = 'Tick the box to agree to sign electronically.';
  btn.disabled = true; btn.textContent = 'Signing…';
  try {
    await call({ action: 'submit', ...v, is_minor: minor, guardian_name: $('gname').value.trim(), guardian_relationship: $('grel').value.trim(), signature: pads.sig.png(), guardian_signature: minor ? pads.gsig.png() : null, consent: true });
    $('main').innerHTML = `<div class="done"><h2>Signed. <em>Thank you, ${esc(v.name.split(' ')[0])}.</em></h2><p>Legacy Sports Advisors will countersign, and your agent will send you the final copy.</p></div>`;
    scrollTo({ top: 0 });
  } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Sign the agreement'; }
});
