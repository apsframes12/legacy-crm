// Legacy · athlete home.
// An athlete signs in with one email and password. Today the page has one section, their contract with its
// question box; more sections (like athlete updates) slot in after it inside .wrap.
// Nothing from Legacy ARM loads here. The database only lets an athlete login read its own published
// contract files, so this page couldn't show anything else even if someone changed the code.
// Staff can open ?preview=<athlete id> from ARM to see exactly what that athlete sees (questions there are tests).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=17';

const DEMO = !!window.ATH_DEMO;
const sb = DEMO ? null : window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const root = $('root');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOGO = '<a class="logo" href="./" aria-label="Legacy Sports Advisors"><img src="../icons/lsa-logo.png" alt="Legacy Sports Advisors" width="132" height="30"></a>';
const params = new URLSearchParams(location.search);
const PREVIEW = params.get('preview');
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const HANDOFF = 'Good question. One of our agents will reach out to you about it soon.';

let session = null, mode = 'athlete', name = '', contracts = [], cur = 0, chat = [], started = false;

/* ---------------- sign in ---------------- */
function signInView(kind = 'in', msg = '', ok = false) {
  root.innerHTML = `<main class="signin"><form class="card" id="auth" novalidate>
    ${LOGO}
    <h1>${kind === 'up' ? 'Create your <em>account.</em>' : kind === 'reset' ? 'Reset your <em>password.</em>' : 'Athlete <em>home.</em>'}</h1>
    <p class="lede">${kind === 'up' ? 'Use the email your agent has for you.' : kind === 'reset' ? 'We\'ll email you a link.' : 'Sign in to your Legacy Sports Advisors account.'}</p>
    ${kind === 'up' ? '<label class="field"><span>Full name</span><input id="f_name" autocomplete="name"></label>' : ''}
    <label class="field"><span>Email</span><input id="f_email" type="email" autocomplete="email" inputmode="email"></label>
    ${kind !== 'reset' ? `<label class="field"><span>Password</span><input id="f_pass" type="password" autocomplete="${kind === 'up' ? 'new-password' : 'current-password'}"></label>` : ''}
    <p class="msg${ok ? ' ok' : ''}" id="f_msg">${esc(msg)}</p>
    <button class="btn" type="submit" id="f_go">${kind === 'up' ? 'Create account' : kind === 'reset' ? 'Send link' : 'Sign in'}</button>
    <div class="row">${kind === 'in' ? '<button class="link" type="button" data-k="up">First time? Create your account</button><button class="link" type="button" data-k="reset">Forgot password</button>' : '<button class="link" type="button" data-k="in">Back to sign in</button>'}</div>
  </form></main>`;
  root.querySelectorAll('[data-k]').forEach(b => b.onclick = () => signInView(b.dataset.k));
  $('auth').onsubmit = async e => {
    e.preventDefault();
    const email = $('f_email').value.trim(), pass = $('f_pass')?.value || '', m = $('f_msg'), go = $('f_go');
    const say = (t, good) => { m.textContent = t; m.className = 'msg' + (good ? ' ok' : ''); };
    if (!email) return say('Enter your email.');
    if (DEMO) { if (kind === 'in') { session = { demo: true }; return start(session); } return say('This is a preview.', true); }
    const back = location.origin + location.pathname;
    go.disabled = true;
    try {
      if (kind === 'reset') { const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); return say(r.error ? r.error.message : 'Check your email for the link.', !r.error); }
      if (pass.length < 8) return say('Use a password with at least 8 characters.');
      if (kind === 'up') {
        const full = $('f_name').value.trim(); if (!full) return say('Enter your full name.');
        const r = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: full, app: 'athlete' }, emailRedirectTo: back } });
        if (r.error) return say(r.error.message);
        if (!r.data.session) return say('Check your email to confirm your account, then sign in here.', true);
        return;
      }
      const r = await sb.auth.signInWithPassword({ email, password: pass });
      if (r.error) say(r.error.message === 'Email not confirmed' ? 'Confirm your email first. The link is in your inbox.' : r.error.message === 'Invalid login credentials' ? 'That email and password don\'t match.' : r.error.message);
    } finally { go.disabled = false; }
  };
}
function newPasswordView() {
  root.innerHTML = `<main class="signin"><form class="card" id="np" novalidate>${LOGO}<h1>New <em>password.</em></h1><p class="lede">Pick one with at least 8 characters.</p>
    <label class="field"><span>Password</span><input id="np_pass" type="password" autocomplete="new-password"></label><p class="msg" id="np_msg"></p><button class="btn" type="submit">Save password</button></form></main>`;
  $('np').onsubmit = async e => {
    e.preventDefault();
    const p = $('np_pass').value; if (p.length < 8) { $('np_msg').textContent = 'Use at least 8 characters.'; return; }
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { $('np_msg').textContent = r.error.message; return; }
    start(session);
  };
}
function messageView(title, text, extra = '') {
  root.innerHTML = `<main class="signin"><div class="card">${LOGO}<h1>${title}</h1><p class="lede">${text}</p>${extra}
    <div class="row"><button class="link" type="button" id="so">Sign out</button></div></div></main>`;
  $('so').onclick = signOut;
}
async function signOut() { if (DEMO) { session = null; signInView(); return; } await sb.auth.signOut(); }

/* ---------------- loading the contract ---------------- */
async function start(s) {
  session = s;
  if (!s) { signInView(); return; }
  root.innerHTML = '<div class="loading">Loading…</div>';
  try {
    if (DEMO) { name = 'Test'; contracts = [{ id: 'demo', title: 'NIL Management Agreement', file_path: 'sample.pdf' }]; }
    else if (PREVIEW) {
      const { data: ok } = await sb.rpc('can_manage_portal', { p_athlete: PREVIEW });
      if (ok !== true) { messageView('Not <em>available.</em>', 'You don\'t have access to this athlete\'s page.'); return; }
      mode = 'preview';
      const a = (await sb.from('athletes').select('first_name,preferred_name').eq('id', PREVIEW).maybeSingle()).data;
      name = a ? (a.preferred_name || a.first_name) : '';
      contracts = (await sb.from('portal_contracts').select('id,title,file_path,published,created_at,signing_status,signed_at').eq('athlete_id', PREVIEW).order('created_at', { ascending: false })).data || [];
    } else {
      const { data: aid, error } = await sb.rpc('claim_athlete_access');
      if (error) throw error;
      if (!aid) {
        const me = (await sb.from('profiles').select('role').eq('id', s.user.id).maybeSingle()).data;
        if (me && ['admin', 'agent', 'intern'].includes(me.role)) { messageView('For <em>athletes.</em>', 'This page is for athletes. To see what an athlete sees, open their profile in Legacy ARM and choose Preview.', '<a class="btn" href="../">Open Legacy ARM</a>'); return; }
        messageView('Almost <em>there.</em>', 'We don\'t have an athlete account for ' + esc(s.user.email) + ' yet. Check with your agent at Legacy.');
        return;
      }
      name = (await sb.rpc('my_athlete_name')).data || '';
      contracts = (await sb.from('portal_contracts').select('id,title,file_path,published,created_at,signing_status,signed_at').order('created_at', { ascending: false })).data || [];
    }
    cur = 0; chat = [];
    contractView();
  } catch (e) { console.error(e); root.innerHTML = `<div class="loading">Something went wrong loading the page. Refresh to try again.</div>`; }
}

/* ---------------- athlete home: sections stack in .wrap; the contract is the first one ---------------- */
function contractView() {
  const k = contracts[cur];
  root.innerHTML = `${mode === 'preview' ? `<div class="preview">Preview of ${esc(name || 'the athlete')}'s page. ${k && !k.published ? 'This contract is hidden from them right now. ' : ''}Questions here are tests and can use draft answers.</div>` : ''}
  <header class="top">${LOGO}<button class="link" type="button" id="so">Sign out</button></header>
  <main class="wrap">
    <div class="head"><h1>${name ? 'Hi, <em>' + esc(name) + '.</em>' : 'Athlete <em>home.</em>'}</h1><p>Welcome to your Legacy Sports Advisors home.</p></div>
    <h2 class="seclab">Contract</h2>
    ${k ? `<section class="doc" aria-label="Contract">
      ${contracts.length > 1 ? `<div class="pick" style="padding:14px 18px 0">${contracts.map((c, i) => `<button type="button" data-c="${i}" class="${i === cur ? 'on' : ''}">${esc(c.title)}</button>`).join('')}</div>` : ''}
      <div class="dochead"><b>${esc(k.title)}</b><div class="doc-actions"><a class="dl" id="dl" href="#" rel="noopener">Download</a>${mode === 'athlete' && !DEMO && k.published && k.signing_status !== 'completed' && !k.athlete_signed ? `<button class="btn sign-btn" id="sign-contract" type="button">${k.signing_status === 'pending' ? 'Continue signing' : 'Sign agreement'}</button>` : ''}</div></div>${mode === 'athlete' && k.signing_status === 'completed' ? `<p class="sign-note done">Fully signed and filed in the Legacy Contract Vault${k.signed_at ? ' · ' + new Date(k.signed_at).toLocaleDateString() : ''}.</p>` : ''}${mode === 'athlete' && k.athlete_signed ? `<p class="sign-note">${esc(k.signing_notice || 'Your signature is complete. The next signer will be notified.')}</p>` : ''}${k.signing_notice && !k.athlete_signed ? `<p class="sign-note error">${esc(k.signing_notice)}</p>` : ''}
      <div class="pages" id="pages"><div class="loading">Opening the PDF…</div></div>
    </section>
    <aside class="ask" aria-label="Ask about the contract">
      <header><h2>Ask a <em>question.</em></h2><p>Answers come straight from the contract.</p></header>
      <div class="thread" id="thread" aria-live="polite"></div>
      <form class="askform" id="askf"><input id="askin" placeholder="Type a question" autocomplete="off" maxlength="500" aria-label="Your question"><button class="btn" type="submit">Ask</button></form>
      <p class="note">If it's about your own situation, one of our agents will reach out to you.</p>
    </aside>` : `<section class="doc" style="grid-column:1/-1"><div class="empty">${mode === 'preview' ? 'No contract on this athlete\'s page yet. Upload one from their profile in Legacy ARM.' : 'Nothing here yet. Your agent will let you know when your contract is ready.'}</div></section>`}
  </main>`;
  $('so').onclick = signOut;
  if (!k) return;
  root.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { cur = +b.dataset.c; chat = []; contractView(); });
  $('askf').onsubmit = e => { e.preventDefault(); const v = $('askin').value.trim(); if (!v) return; $('askin').value = ''; ask(v); };
  const signButton = $('sign-contract');
  if (signButton) signButton.onclick = () => startSigning(k, true);
  drawChat();
  showPdf(k);
  if (mode === 'athlete' && !DEMO) sb.rpc('mark_contract_viewed', { p_id: k.id }).then(() => {}, () => {});
}
async function startSigning(k, openForm = true) {
  const button = $('sign-contract');
  if (button) { button.disabled = true; button.textContent = 'Preparing…'; }
  try {
    const { data, error } = await sb.functions.invoke('docuseal-start-signing', { body: { portal_contract_id: k.id } });
    if (error) {
      let message = data?.error || error.message || 'Unable to start signing.';
      try { if (error.context?.json) { const body = await error.context.json(); message = body?.error || message; } } catch {}
      throw new Error(message);
    }
    if (data?.status === 'completed') {
      k.signing_status = 'completed'; k.signing_notice = null; k.athlete_signed = false; contractView(); return;
    }
    if (data?.status === 'awaiting' || data?.status === 'awaiting_final') {
      k.athlete_signed = true; k.signing_notice = data.message || 'Your signature is complete. The next signer will be notified.'; contractView(); return;
    }
    if (data?.status === 'ready' && data.embed_src) {
      if (openForm) openSigningModal(k, data.embed_src);
      else { k.signing_notice = 'Your signing form is still open. Choose Continue signing when you are ready to finish.'; contractView(); }
      return;
    }
    throw new Error(data?.error || 'DocuSeal did not return a signing link.');
  } catch (e) {
    k.signing_notice = String(e?.message || 'Unable to start signing.').slice(0, 240);
    contractView();
  }
}
function openSigningModal(k, src) {
  const modal = document.createElement('div');
  modal.className = 'sign-modal';
  modal.innerHTML = `<section class="sign-modal-card" role="dialog" aria-modal="true" aria-label="Sign ${esc(k.title)}">
    <header><div><b>Sign agreement</b><span>${esc(k.title)}</span></div><button type="button" class="link" id="close-sign">Close</button></header>
    <iframe src="${esc(src)}" title="DocuSeal signing form" allow="fullscreen"></iframe>
  </section>`;
  root.appendChild(modal);
  const close = () => { modal.remove(); startSigning(k, false); };
  modal.querySelector('#close-sign').onclick = close;
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
}

function drawChat() {
  const t = $('thread'); if (!t) return;
  t.innerHTML = chat.map(m => m.q != null ? `<div class="q">${esc(m.q)}</div>`
    : m.wait ? '<div class="a wait"><span class="dots">Checking the contract</span></div>'
    : `<div class="a${m.hand ? ' hand' : ''}">${esc(m.text)}${m.src ? `<span class="src">From the contract · ${esc(m.src)}</span>` : ''}${m.test ? `<span class="src">test · ${esc(m.test)}</span>` : ''}</div>`).join('');
  t.scrollTop = t.scrollHeight;
}
async function ask(q) {
  chat.push({ q }); const w = { wait: true }; chat.push(w); drawChat();
  let r;
  try {
    if (DEMO) { await new Promise(x => setTimeout(x, 700)); r = demoAnswer(q); }
    else {
      const { data, error } = await sb.functions.invoke('contract-help', { body: { contract_id: contracts[cur].id, question: q } });
      if (error) throw error; r = data;
    }
  } catch (e) { console.error(e); r = { failed: true }; }
  chat.splice(chat.indexOf(w), 1);
  if (r?.failed) chat.push({ text: 'That didn\'t send. Check your connection and try again.', hand: true });
  else if (r?.answered) chat.push({ text: r.answer, src: r.section, test: mode === 'preview' ? (r.draft ? 'draft answer, ' : 'approved, ') + 'matched "' + r.matched + '"' : '' });
  else chat.push({ text: r?.message || HANDOFF, hand: true, test: mode === 'preview' ? 'handed to an agent (' + (r?.how || 'no match') + '). Tests make no task.' : '' });
  drawChat();
}

/* ---------------- PDF: drawn with PDF.js so it reads the same on every phone ---------------- */
let pdfDoc = null, pdfW = 0, pdfLib = null;
async function fileUrl(k, download) {
  if (DEMO) return 'sample.pdf';
  const r = await sb.storage.from('athlete-files').createSignedUrl(k.file_path, 3600, download ? { download: (k.title || 'Contract').replace(/[^\w .-]+/g, '') + '.pdf' } : undefined);
  if (r.error) throw r.error;
  return r.data.signedUrl;
}
async function showPdf(k) {
  const box = $('pages');
  try {
    const dl = $('dl'), href = await fileUrl(k, true);
    dl.href = href; if (DEMO) dl.setAttribute('download', 'Sample contract.pdf');
  } catch (e) { console.warn(e); }
  let url;
  try { url = await fileUrl(k, false); } catch (e) { box.innerHTML = '<div class="empty">The PDF didn\'t load. Refresh to try again.</div>'; return; }
  try {
    pdfLib = pdfLib || await import(PDFJS + 'pdf.min.mjs');
    pdfLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
    const buf = await (await fetch(url)).arrayBuffer();
    pdfDoc = await pdfLib.getDocument({ data: buf }).promise;
    pdfW = 0; await drawPages();
  } catch (e) {
    console.warn('pdf.js', e);
    box.innerHTML = `<iframe src="${esc(url)}" title="${esc(k.title)}"></iframe>`;
  }
}
async function drawPages() {
  const box = $('pages'); if (!box || !pdfDoc) return;
  const w = Math.max(280, box.clientWidth - 32);
  if (Math.abs(w - pdfW) < 40) return; pdfW = w;
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5), frag = document.createDocumentFragment();
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: (w / base.width) * dpr });
    const c = document.createElement('canvas'); c.width = Math.floor(vp.width); c.height = Math.floor(vp.height); c.setAttribute('aria-label', 'Page ' + i);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    frag.appendChild(c);
  }
  box.innerHTML = ''; box.appendChild(frag);
}
let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawPages, 250); });

/* ---------------- preview with a sample contract (?demo) ---------------- */
function demoAnswer(q) {
  const s = q.toLowerCase();
  if (/(should|what if|if i|my situation|\$|\d{3,})/.test(s)) return { answered: false, message: HANDOFF };
  if (/(how long|last|term)/.test(s)) return { answered: true, answer: 'One year. Section 3.1 says this sample agreement lasts "for one (1) year" from the start date.', section: '3.1 Term' };
  if (/(end|cancel|terminate|notice)/.test(s)) return { answered: true, answer: 'Yes. Section 3.2 says you can end this sample agreement "with thirty (30) days\' written notice."', section: '3.2 Ending it' };
  return { answered: false, message: HANDOFF };
}

/* ---------------- start ---------------- */
if (DEMO) { if (params.get('demo') === 'signin') signInView(); else start({ demo: true }); }
else sb.auth.onAuthStateChange((event, s) => {
  // keep this callback synchronous: supabase-js can deadlock on awaits here
  if (event === 'PASSWORD_RECOVERY') { session = s; setTimeout(newPasswordView, 0); return; }
  if (event === 'SIGNED_OUT') { started = false; session = null; setTimeout(() => signInView(), 0); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { session = s; return; }
  if (s && !started) { started = true; setTimeout(() => start(s), 0); }
  else if (!s && event === 'INITIAL_SESSION') setTimeout(() => signInView(), 0);
});
