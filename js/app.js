// Legacy ARM · Athlete Relationship Management
// Plain JavaScript, no build step. Data and logins come from Supabase;
// every table is protected by row-level security on the server.
import { SUPABASE_URL, SUPABASE_KEY, PF_URL, STUDIO_URL, GOOGLE } from './config.js?v=17';
import { makeHeadshot, seasonNow, warm as warmCutout } from './headshot.js?v=24';
import { mountApps } from './legacy-apps.js?v=1';
import { driveReady, pickFromDrive, driveView, driveThumb, isDrivePath, drivePathId } from './legacy-google.js?v=1';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = id => document.getElementById(id);
const root = $('root');

/* ---------------- helpers ---------------- */
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const WK = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const D = n => { const d = today(); d.setDate(d.getDate() + n); return d; };
const iso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const offset = s => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today()) / 864e5); };
const fmt = n => { const d = D(n); return MON[d.getMonth()] + ' ' + d.getDate(); };
const rel = n => n == null ? 'No date' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n < 0 ? fmt(n) : (n < 7 ? WK[D(n).getDay()] : fmt(n));
const ago = h => h < 1 ? 'Just now' : h < 24 ? h + 'h ago' : Math.round(h / 24) + 'd ago';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => '$' + Number(v).toLocaleString('en-US');
const ht = i => i ? Math.floor(i / 12) + '-' + (i % 12) : '';
const pl = (n, w, ws) => n + ' ' + (n === 1 ? w : (ws || w + 's'));
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : '';
const SHOWCR = new Set();
const toast = msg => { const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 2800); };
const fail = (e, what) => { console.error(e); toast((what || 'That didn\'t save') + ': ' + (e.message || e)); };

const STAGES = [
  { k: 'considering', t: 'Considering', c: 'var(--grey)' },
  { k: 'entered', t: 'Entered', c: 'var(--ink)' },
  { k: 'visiting', t: 'Visiting', c: 'var(--amber)' },
  { k: 'committed', t: 'Committed', c: 'var(--neon)' }
];
const stageOf = k => STAGES.find(s => s.k === k) || { k, t: cap(k), c: 'var(--dim)' };
const RSTAGE = { interest: 'Interest', contact: 'Contact', offer: 'Offer', unofficial_visit: 'Unofficial visit', official_visit: 'Official visit', committed: 'Committed', signed: 'Signed', decommitted: 'Decommitted', declined: 'Declined' };
const RCOL = { interest: 'var(--grey)', contact: 'var(--grey)', offer: 'var(--ink)', unofficial_visit: 'var(--amber)', official_visit: 'var(--amber)', committed: 'var(--neon)', signed: 'var(--neon)', decommitted: 'var(--red)', declined: 'var(--dim)' };
const isVisit = s => s === 'official_visit' || s === 'unofficial_visit';
const DKIND = { nil: 'NIL', endorsement: 'Endorsement', appearance: 'Appearance', social: 'Social', merch: 'Merch', camp: 'Camp', other: 'Other' };
const KMAP = { portal_window: 'portal', visit: 'visit', meeting: 'meeting', signing_day: 'portal', deadline: 'portal', game: 'game', dead_period: 'other', quiet_period: 'other' };
const KCOL = { task: 'var(--neon)', portal: 'var(--lime)', visit: 'var(--amber)', game: 'var(--coral)', deal: 'var(--ink)', birthday: '#d9a6ff', meeting: 'var(--blue)', prospect: '#7fe0c8', other: 'var(--grey)' };
const SEVC = { urgent: 'var(--red)', warning: 'var(--amber)', info: 'var(--blue)' };
const SRC = { manual: 'Manual', quick_update: 'Quick update', assistant: 'Assistant', system: 'System' };
const dealCol = s => s === 'active' || s === 'signed' ? 'var(--neon)' : s === 'completed' || s === 'lost' ? 'var(--grey)' : 'var(--amber)';

/* ---------------- state ---------------- */
let session = null, me = null;
let PEOPLE = {}, A = [], SCHOOLS = [], TASKS = [], UPDATES = [], KEYDATES = [], ALERTS = [], PORTAL_OFFERS = [];
let INTEL = [], PROSPECTS = [], CONTRACTS = [], QUEUE = [], MEDIA = [], PARTNERS = [];
let BOOKS = [], BMEM = [], SHARES = [], ABM = [], WAITING = [];
let PCON = [], PINV = [], PLOG = [], PQS = [];
let calSeenTask = false, vaultF = 'all', hlevel = 'all', tfilter = 'mine', ptab = 'overview', calMonth = 0, calTypes = null, rosterSort = 'priority', rosterSaving = false, selectedPortalOffer = null;
const canMoney = () => !!me && (me.role === 'admin' || me.can_view_finances);
const canPrivate = () => !!me && (me.role === 'admin' || me.can_view_private);
const isAdmin = () => !!me && me.role === 'admin';
const isStaff = () => !!me && ['admin', 'agent', 'intern'].includes(me.role);
const byId = id => A.find(a => a.id === id);
const fullName = a => a.first + ' ' + a.last;
const waitOf = id => String(id || '').startsWith('w:') ? WAITING.find(w => 'w:' + w.id === id) : null;
const pname = id => PEOPLE[id]?.name || waitOf(id)?.full_name.split(/\s+/)[0] || 'Unassigned';
// who a task is for: a teammate's profile id, or 'w:<id>' for a teammate who hasn't joined ARM yet
const forCols = list => { const l = [].concat(list || []).filter(Boolean); return { for_ids: l.filter(x => !x.startsWith('w:')), waiting_ids: l.filter(x => x.startsWith('w:')).map(x => x.slice(2)) }; };
const pnames = list => [].concat(list || []).map(pname).join(', ');
const NEED_FOR = 'Unable to add task. Please add who the task is for.';

/* ---------------- data ---------------- */
async function load() {
  lastLoad = Date.now();
  const uid = session.user.id;
  const q = (p) => p.then(r => { if (r.error) throw r.error; return r.data; });
  const mine = await q(sb.from('profiles').select('*').eq('id', uid).maybeSingle());
  me = mine || null;
  if (!me) return;
  if (me.role === 'partner') return loadPartner(q);
  if (!isStaff()) return;
  const [profiles, schools, athletes, portal, recruiting, contacts, updates, tasks, keydates, alerts, fit, intel, accts, snaps, posts, media, queue, prospects, partners, portalOffers] = await Promise.all([
    q(sb.from('profiles').select('*').order('created_at')),
    q(sb.from('schools').select('id,name,kind,roster_url,color_primary,color_secondary')),
    q(sb.from('athletes').select('*').order('last_name')),
    q(sb.from('portal_entries').select('*').order('created_at', { ascending: false })),
    q(sb.from('recruiting').select('*')),
    q(sb.from('contacts').select('*')),
    q(sb.from('updates').select('*').order('created_at', { ascending: false }).limit(500)),
    q(sb.from('tasks').select('*')),
    q(sb.from('key_dates').select('*')),
    q(sb.from('alerts').select('*').is('dismissed_at', null).order('created_at', { ascending: false }).limit(100)),
    q(sb.from('program_fit').select('*')),
    q(sb.from('school_intel').select('*')),
    q(sb.from('social_accounts').select('*')),
    q(sb.from('social_snapshots').select('*').order('taken_on')),
    q(sb.from('social_posts').select('*').order('posted_on', { ascending: false })),
    q(sb.from('media').select('*').order('created_at', { ascending: false })),
    q(sb.from('content_queue').select('*').order('created_at', { ascending: false })),
    q(sb.from('prospects').select('*').order('created_at', { ascending: false })),
    q(sb.from('athlete_partners').select('*')),
    q(sb.from('portal_offers').select('*').order('created_at', { ascending: false }))
  ]);
  const portalFinancials = canMoney() ? await q(sb.from('portal_offer_financials').select('*')) : [];
  const deals = canMoney() ? await q(sb.from('deals').select('*')) : await q(sb.rpc('deals_overview'));
  const stats = await q(sb.from('athlete_stats').select('*').order('season', { ascending: false }));
  const shots = await q(sb.from('athlete_photos').select('*').order('season', { ascending: false })).catch(() => []);
  BOOKS = await q(sb.from('books').select('*').order('created_at')).catch(() => []);
  WAITING = await q(sb.from('team_waiting').select('*').is('claimed_by', null).order('created_at')).catch(() => []);
  BMEM = await q(sb.from('book_members').select('*')).catch(() => []);
  SHARES = await q(sb.from('athlete_shares').select('*')).catch(() => []);
  ABM = await q(sb.from('athlete_book_memberships').select('*')).catch(() => []);
  try { const td = iso(today()); DISMISS = (await q(sb.from('move_dismissals').select('athlete_id,move_key,kind,hide_until'))).filter(x => x.hide_until >= td); } catch (e) { DISMISS = []; console.warn('move_dismissals', e); }
  const contracts = canMoney() ? await q(sb.from('contracts').select('*').order('created_at', { ascending: false })) : [];
  if (canMoney()) {
    try {
      [PCON, PINV, PLOG, PQS] = await Promise.all([
        q(sb.from('portal_contracts').select('*').order('created_at', { ascending: false })),
        q(sb.from('athlete_invites').select('*')),
        q(sb.from('athlete_logins').select('*')),
        q(sb.from('contract_questions').select('*').eq('is_test', false).order('created_at', { ascending: false }).limit(500))]);
    } catch (e) { console.warn('athlete page', e); PCON = []; PINV = []; PLOG = []; PQS = []; }
  } else { PCON = []; PINV = []; PLOG = []; PQS = []; }
  const dobs = canPrivate() ? await q(sb.from('athlete_private').select('athlete_id,date_of_birth')) : [];
  PEOPLE = {};
  profiles.filter(p => p.role !== 'athlete').forEach(p => {
    const first = (p.full_name || p.email || '?').split(/\s+/)[0];
    const parts = (p.full_name || '').split(/\s+/).filter(Boolean);
    PEOPLE[p.id] = { ...p, name: first, ini: (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : first.slice(0, 2)).toUpperCase() };
  });
  SCHOOLS = schools; PORTAL_OFFERS = (portalOffers || []).map(o => ({ ...o, nil_value_cents: portalFinancials.find(f => f.offer_id === o.id)?.nil_value_cents ?? null }));
  const sName = id => schools.find(s => s.id === id)?.name || '';
  const now = Date.now();
  A = athletes.map(a => {
    const p = portal.find(x => x.athlete_id === a.id);
    const accounts = accts.filter(s => s.athlete_id === a.id).map(s => {
      const ss = snaps.filter(x => x.account_id === s.id);
      const last = ss[ss.length - 1];
      return { id: s.id, platform: s.platform, handle: s.handle, url: s.url, snaps: ss, followers: last?.followers || 0, eng: last?.engagement_rate != null ? +last.engagement_rate : null };
    });
    const dob = dobs.find(d => d.athlete_id === a.id)?.date_of_birth || null;
    return {
      id: a.id, first: a.first_name, last: a.last_name, pos: a.position || '', raw: a, book: a.book_id || null, books: ABM.filter(m => m.athlete_id === a.id && !m.removed_at).map(m => m.book_id), rstat: a.roster_status || null, prio: a.priority ?? null,
      lvl: a.level === 'high_school' ? 'hs' : a.level, school: sName(a.current_school_id), schoolId: a.current_school_id, elig: a.eligibility_left, cls: a.grad_year,
      ht: ht(a.height_inches), wt: a.weight_lbs, num: a.jersey_number || '', home: a.hometown || '',
      contact: a.last_contacted_at ? -Math.floor((now - new Date(a.last_contacted_at)) / 864e5) : null, every: a.contact_every_days || 14,
      minor: a.is_minor, sample: a.is_sample, dob, film: a.film_url,
      portal: p ? { id: p.id, stage: p.stage, entered: offset(p.entered_on), committed: sName(p.committed_school_id), posted: p.announcement_posted } : null,
      schools: recruiting.filter(r => r.athlete_id === a.id).map(r => ({ id: r.id, sid: r.school_id, n: sName(r.school_id), s: r.stage, d: offset(r.visit_date), coach: r.coach_name || '', fit: r.fit_score })),
      deals: deals.filter(d => d.athlete_id === a.id).map(d => ({ raw: d, id: d.id, b: d.brand, k: DKIND[d.kind] || d.kind, s: d.stage, v: d.value_cents != null ? d.value_cents / 100 : null, end: offset(d.end_date) })),
      contacts: contacts.filter(c => c.athlete_id === a.id).map(c => ({ n: c.name, r: c.relationship || '', p: c.phone || c.email || '', ph: c.phone || '', em: c.email || '' })),
      fit: fit.filter(f => f.athlete_id === a.id).map(f => ({ sid: f.school_id, n: sName(f.school_id), overall: f.overall, scores: f.scores || {}, src: f.source || 'manual', note: f.notes || '' })).sort((x, y) => (y.overall || 0) - (x.overall || 0)),
      social: accounts,
      posts: posts.filter(x => x.athlete_id === a.id), photo: a.photo_path || null, shots: shots.filter(x => x.athlete_id === a.id), roster: a.roster_url || '',
      pf: a.pf_athlete_id ? { id: a.pf_athlete_id, at: a.pf_synced_at, sum: a.pf_summary || {} } : null,
      stats: stats.filter(x => x.athlete_id === a.id),
      partners: partners.filter(x => x.athlete_id === a.id).map(x => x.profile_id)
    };
  });
  A.forEach(a => a.score = socialScore(a));
  TASKS = tasks.map(t => ({ raw: t, id: t.id, t: t.title, a: t.athlete_id, all: !!t.for_everyone, whoAll: [...(t.for_ids?.length ? t.for_ids : t.assigned_to ? [t.assigned_to] : []), ...(t.waiting_ids?.length ? t.waiting_ids : t.waiting_for ? [t.waiting_for] : []).map(w => 'w:' + w)], by: t.created_by, due: offset(t.due_date), pri: t.priority, done: t.stage === 'done' }));
  TASKS.forEach(t => t.who = t.whoAll[0] || null);
  UPDATES = updates.map(u => ({ raw: u, id: u.id, a: u.athlete_id, who: u.author_id, src: SRC[u.source] || u.source, text: u.body, at: u.created_at, cat: u.category, method: u.contact_method, h: Math.max(0, Math.floor((now - new Date(u.created_at)) / 36e5)) }));
  KEYDATES = keydates.map(k => ({ raw: k, id: k.id, t: k.title, k: KMAP[k.kind] || 'other', kind: k.kind, d: offset(k.starts_on), end: offset(k.ends_on), a: k.athlete_id }));
  if (canMoney()) A.forEach(a => a.deals.filter(d => (d.s === 'active' || d.s === 'signed') && d.end != null).forEach(d =>
    KEYDATES.push({ t: d.b + ' deal ends · ' + fullName(a), k: 'deal', kind: 'deal', d: d.end, a: a.id })));
  // birthdays this year and next (private details only)
  A.filter(a => a.dob).forEach(a => {
    const [, m, d] = a.dob.split('-').map(Number), t = today();
    let b = new Date(t.getFullYear(), m - 1, d); if (b < t) b.setFullYear(t.getFullYear() + 1);
    const age = b.getFullYear() - +a.dob.slice(0, 4);
    KEYDATES.push({ t: a.first + ' ' + a.last + ' turns ' + age, k: 'birthday', kind: 'birthday', d: Math.round((b - t) / 864e5), a: a.id });
  });
  prospects.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage)).forEach(p =>
    KEYDATES.push({ t: (p.next_step || 'Follow up') + ' · ' + p.first_name + ' ' + p.last_name + ' (prospect)', k: 'prospect', kind: 'prospect', d: offset(p.next_step_on) }));
  ALERTS = alerts;
  INTEL = intel; PROSPECTS = prospects; CONTRACTS = contracts; QUEUE = queue; MEDIA = media; PARTNERS = partners;
}
async function loadPartner(q) {
  const [athletes, media, partners] = await Promise.all([
    q(sb.from('athletes').select('id,first_name,last_name,position')),
    q(sb.from('media').select('*').order('created_at', { ascending: false })),
    q(sb.from('athlete_partners').select('*'))
  ]);
  PEOPLE = { [me.id]: { ...me, name: (me.full_name || 'You').split(/\s+/)[0], ini: '' } };
  A = athletes.map(a => ({ id: a.id, first: a.first_name, last: a.last_name, pos: a.position || '' }));
  MEDIA = media; PARTNERS = partners;
}
async function refresh(msg) { try { await load(); render(); if (msg) toast(msg); } catch (e) { fail(e, 'Couldn\'t load'); } }
async function run(p, msg) { const r = await p; if (r.error) { fail(r.error); return false; } await refresh(msg); return true; }

/* ---------------- social score and school matching ---------------- */
function socialScore(a) {
  if (!a.social?.length) return null;
  const followers = a.social.reduce((n, s) => n + s.followers, 0);
  const prev = a.social.reduce((n, s) => { const o = s.snaps.length > 1 ? s.snaps[s.snaps.length - 2].followers : s.followers; return n + o; }, 0);
  const growth = prev ? (followers - prev) / prev : 0;
  const engs = a.social.map(s => s.eng).filter(x => x != null);
  const eng = engs.length ? engs.reduce((x, y) => x + y, 0) / engs.length : 0;
  const score = Math.round(.4 * Math.min(100, eng * 10) + .4 * Math.min(100, Math.max(0, growth) * 500) + .2 * Math.min(100, Math.log10(Math.max(1, followers)) / 5 * 100));
  return { score, followers, growth, eng };
}
function matches(a) {
  const ids = new Set([...a.schools.map(s => s.sid), ...INTEL.filter(i => (i.position_needs || []).includes(a.pos)).map(i => i.school_id)]);
  if (a.schoolId) ids.delete(a.schoolId);
  const nil = { high: 100, mid: 60, low: 30 };
  return [...ids].map(sid => {
    const s = SCHOOLS.find(x => x.id === sid); if (!s || s.kind !== 'college') return null;
    const f = a.fit.find(x => x.sid === sid), i = INTEL.find(x => x.school_id === sid), inPlay = a.schools.find(x => x.sid === sid);
    const fitScore = f?.overall ?? 50, rel = i?.relationship ? i.relationship / 5 * 100 : 40;
    const need = i ? ((i.position_needs || []).includes(a.pos) ? 100 : 30) : 50, money = i?.nil_budget ? nil[i.nil_budget] : 50;
    const total = Math.round(.6 * rel + .3 * need + .1 * money);
    const why = [];
    if (i?.relationship >= 4) why.push('strong staff relationship'); else if (i?.relationship) why.push('relationship ' + i.relationship + '/5');
    if (i && (i.position_needs || []).includes(a.pos)) why.push('needs a ' + a.pos);
    if (i?.nil_budget === 'high') why.push('big NIL budget');
    if (inPlay) why.push((RSTAGE[inPlay.s] || inPlay.s).toLowerCase() + ' already');
    return { sid, n: s.name, total, fit: fitScore, rel, need, money, why, inPlay: !!inPlay, hasFit: !!f, hasIntel: !!i, note: i?.notes || '' };
  }).filter(Boolean).sort((x, y) => y.total - x.total);
}

/* ---------------- alerts (server alerts + live window check) ---------------- */
function alerts() {
  const out = [];
  const win = KEYDATES.filter(k => k.kind === 'portal_window' && k.d != null && k.d >= 0).sort((a, b) => a.d - b.d)[0];
  const deciding = A.filter(a => a.lvl === 'college' && a.portal?.stage === 'considering');
  if (win && win.d > 0 && deciding.length) out.push({ c: 'var(--red)', p: 'The portal window opens in ' + win.d + ' days and ' + deciding.length + ' still ' + (deciding.length > 1 ? 'aren\'t' : 'isn\'t') + ' decided: ' + deciding.map(a => a.first).join(', ') + '.', s: 'Decide on entry before ' + fmt(win.d), go: '#portal' });
  TASKS.filter(t => !t.done && t.due != null && t.due < 0 && t.whoAll.includes(me.id)).forEach(t =>
    out.push({ c: 'var(--red)', p: 'Overdue: ' + t.t, s: 'Was due ' + fmt(t.due), go: '#tasks' }));
  ALERTS.filter(x => x.kind !== 'task_overdue').forEach(x => {
    const m = /^\/athletes\/([0-9a-f-]{36})/.exec(x.link_path || '');
    const go = m ? '#a-' + m[1] : x.link_path === '/tasks' ? '#tasks' : x.link_path === '/calendar' ? '#calendar' : '#desk';
    out.push({ id: x.id, c: SEVC[x.severity] || 'var(--blue)', p: x.message, s: x.user_id ? 'For you' : 'Team', go });
  });
  return out;
}


/* ---------------- player photos ---------------- */
const hue = a => [...(a.first + a.last)].reduce((n, c) => n + c.charCodeAt(0), 0) % 360;
// School team colors behind the headshot: main color fills the circle, second color is the ring.
const hexLum = h => { const n = parseInt(String(h).slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const isHex = h => /^#[0-9a-f]{6}$/i.test(h || '');
function teamOf(a) { const s = a && SCHOOLS.find(x => x.id === a.schoolId); return s && isHex(s.color_primary) ? s : null; }
function avStyle(a) {
  const s = teamOf(a); if (!s) return { cls: '', css: `--h:${hue(a)}` };
  const c2 = isHex(s.color_secondary) ? s.color_secondary : '#ffffff', rg = hexLum(c2) < .03 || Math.abs(hexLum(c2) - hexLum(s.color_primary)) < .02 ? 'rgba(255,255,255,.22)' : c2;
  return { cls: ' tc', css: `--h:${hue(a)};--c1:${s.color_primary};--rg:${rg}` };
}
const AV = (a, sz = '') => { const t = avStyle(a); return `<span class="av ${sz}${t.cls}" style="${t.css}" ${a.photo ? `data-avatar="${esc(a.photo)}"` : ''}><i>${esc((a.first[0] || '') + (a.last[0] || ''))}</i></span>`; };
const AVURL = {};
async function loadAvatars() {
  const els = [...document.querySelectorAll('[data-avatar]')]; if (!els.length) return;
  const need = [...new Set(els.map(e => e.dataset.avatar))].filter(p => !AVURL[p] || AVURL[p].t < Date.now() - 50 * 60e3);
  const inDb = need.filter(p => p.startsWith('db:')), inStore = need.filter(p => !p.startsWith('db:'));
  if (inDb.length) { const r = await sb.from('athlete_photo_blobs').select('path,mime,data').in('path', inDb.map(p => p.slice(3))); (r.data || []).forEach(x => { AVURL['db:' + x.path] = { u: 'data:' + x.mime + ';base64,' + x.data, t: Date.now() + 1e12 }; }); }
  if (inStore.length) { const r = await sb.storage.from('athlete-files').createSignedUrls(inStore, 3600); (r.data || []).forEach((x, i) => { if (x.signedUrl) AVURL[inStore[i]] = { u: x.signedUrl, t: Date.now() }; }); }
  els.forEach(e => { const u = AVURL[e.dataset.avatar]?.u; if (!u) return; if (/-cut\.(webp|png)$/.test(e.dataset.avatar)) { e.style.setProperty('--img', `url("${u}")`); e.classList.add('img', 'cut'); } else { e.style.backgroundImage = `url("${u}")`; e.classList.add('img'); } });
}
/* ---------------- headshots ---------------- */
let HS = {}, HSBUSY = false, HSGO = null;
const hsSchoolRoster = a => SCHOOLS.find(x => x.id === a.schoolId)?.roster_url || '';
async function saveHeadshot(a, shot, season, source) {
  const path = 'media/' + a.id + '/headshot-' + season + '-' + Date.now() + (shot.type === 'image/jpeg' ? '' : '-cut') + '.' + shot.ext;
  throwIf(await sb.storage.from('athlete-files').upload(path, shot.blob, { contentType: shot.type }));
  throwIf(await sb.from('athlete_photos').upsert({ athlete_id: a.id, season, path, cutout: shot.type !== 'image/jpeg', source_url: source || null, created_by: me.id }, { onConflict: 'athlete_id,season' }));
  const newest = Math.max(season, ...(a.shots || []).map(x => x.season));
  if (season >= newest) throwIf(await sb.from('athletes').update({ photo_path: path }).eq('id', a.id));
  return path;
}
function uploadHeadshot(a) {
  pickFile('image/*').then(file => {
    if (!file) return;
    openForm('Headshot for ' + fullName(a), [
      { id: 'info', type: 'note', wide: true, value: 'The background comes off in your browser, for free. It takes a few seconds, longer the first time while the cutout tool loads.' },
      { id: 'season', label: 'Season', type: 'number', req: true, value: seasonNow() },
      { id: 'cut', label: 'Remove the background', type: 'checkbox', value: true, wide: true }
    ], async v => {
      const season = parseInt(v.season, 10); if (!(season > 1999 && season < 2101)) throw new Error('Enter a season year, like ' + seasonNow() + '.');
      $('formerr').textContent = v.cut ? 'Removing the background…' : 'Saving…';
      const shot = await makeHeadshot(file, { cut: !!v.cut });
      await saveHeadshot(a, shot, season, null);
      await refresh('Headshot saved for ' + season);
    }, 'Save headshot');
  });
}
async function findHeadshot(a) {
  const url = a.roster || hsSchoolRoster(a);
  if (!url) { HS[a.id] = { st: 'nolink' }; return; }
  HS[a.id] = { st: 'busy', msg: 'Looking at the roster page…' }; paintHS(a);
  try {
    const f = await sb.functions.invoke('headshot', { body: { action: 'find', url, name: fullName(a) } });
    if (f.error || f.data?.error) throw new Error(f.data?.error === 'not_configured' || /not_configured/.test(String(f.error?.message || '')) ? 'Finding headshots works in the live app, not this demo.' : 'That roster page didn\'t open.');
    const d = f.data, c = d.candidates || [];
    const pick = c.find(x => x.why === 'alt') || c.find(x => x.why === 'file') || (d.nameOnPage ? c.find(x => x.why === 'og') : null);
    if (!pick || !d.nameOnPage) { HS[a.id] = { st: 'nomatch', source: d.source, title: d.title }; return; }
    HS[a.id] = { st: 'busy', msg: 'Removing the background…', source: d.source, title: d.title }; paintHS(a);
    const im = await sb.functions.invoke('headshot', { body: { action: 'image', src: pick.src } });
    if (im.error || !(im.data instanceof Blob)) throw new Error('The photo on that page didn\'t download.');
    const orig = URL.createObjectURL(im.data);
    const shot = await makeHeadshot(im.data, { cut: true });
    HS[a.id] = { st: 'ready', shot, orig, source: d.source, title: d.title, how: pick.why };
  } catch (e) { HS[a.id] = { st: 'error', msg: e.message || 'Something went wrong.' }; }
}
function hsCard(a) {
  const h = HS[a.id] || {}, cur = (a.shots || []).find(x => x.season === seasonNow());
  const src = h.source ? `<a href="${esc(h.source)}" target="_blank" rel="noopener">${esc(h.title || new URL(h.source).hostname)}</a>` : '';
  let body = '';
  if (h.st === 'busy') body = `<p class="hsmsg"><span class="pulse"></span>${esc(h.msg)}</p>`;
  else if (h.st === 'ready') body = `<div class="hspair"><figure><img src="${h.orig}" alt="Roster photo"><figcaption>roster photo</figcaption></figure><figure class="cutbg"><img src="${h.shot.preview}" alt="Cutout"><figcaption>cutout</figcaption></figure></div>
    <p class="hssrc">From ${src}. Check it's ${esc(a.first)} before you save.</p>
    <div class="hsacts"><button class="btn sm go" type="button" data-hsok="${a.id}">Save as ${seasonNow()} headshot</button><button class="btn sm" type="button" data-hsskip="${a.id}">Skip</button></div>`;
  else if (h.st === 'nomatch') body = `<p class="hsmsg">No photo on ${src || 'that page'} clearly matched ${esc(fullName(a))}, so I left it alone.</p>`;
  else if (h.st === 'error') body = `<p class="hsmsg bad">${esc(h.msg)}</p>`;
  else if (h.st === 'saved') body = `<p class="hsmsg ok">Saved.</p>`;
  const link = a.roster || hsSchoolRoster(a);
  const linkRow = `<div class="hslink"><input type="url" placeholder="Paste ${esc(a.first)}'s roster page link" value="${esc(a.roster || '')}" data-hsurl="${a.id}" aria-label="Roster page link for ${esc(fullName(a))}"><button class="btn sm" type="button" data-hsfind="${a.id}">${link ? 'Find' : 'Save link and find'}</button></div>`;
  return `<div class="hscard" id="hs-${a.id}"><div class="hshead">${AV(a, 'lg')}<div><a class="nm" href="#a-${a.id}">${esc(fullName(a))}</a><span class="mono">${esc([a.pos, a.school].filter(Boolean).join(' · ').toLowerCase())}</span><span class="mono">${cur ? seasonNow() + ' headshot saved' : 'no ' + seasonNow() + ' headshot yet'}</span></div><button class="btn sm" type="button" data-hsup="${a.id}">Upload instead</button></div>
    ${body}${h.st === 'ready' || h.st === 'busy' ? '' : linkRow}</div>`;
}
function paintHS(a) { const el = document.getElementById('hs-' + a.id); if (el) { el.outerHTML = hsCard(a); loadAvatars(); } }
function vHeadshots() {
  const need = A.filter(a => !(a.shots || []).some(x => x.season === seasonNow()));
  const list = [...need, ...A.filter(a => !need.includes(a))];
  return `<a class="back" href="#athletes">← roster</a><div class="pagehead"><div><p class="kicker">${pl(need.length, 'athlete')} without a ${seasonNow()} headshot · official team roster pages only</p><h1>Head<em>shots.</em></h1></div><div class="acts"><button class="btn go" type="button" data-act="hs-all"${need.length ? '' : ' disabled'}>Find all missing</button><button class="btn" type="button" data-act="hs-saveall">Save all found</button></div></div>
  <p class="lede">I look on each player's official roster page, take their headshot and remove the background. Nothing saves until you check the match and tap Save.</p>
  <div class="hsgrid">${list.map(hsCard).join('') || empty('Add athletes first.')}</div>`;
}
async function hsAll() {
  if (HSBUSY) return; HSBUSY = true;
  try { for (const a of A.filter(x => !(x.shots || []).some(s => s.season === seasonNow()))) { if (location.hash !== '#headshots') break; await findHeadshot(a); paintHS(a); } }
  finally { HSBUSY = false; }
}
function headshotPanel(a) {
  const shots = a.shots || [];
  return panel('Headshots', `<button class="btn sm" type="button" data-hsup="${a.id}">Upload</button><a class="btn sm" href="#headshots" data-hsgo="${a.id}">Find on roster</a>`,
    (teamColorsRow(a)) + (shots.length ? `<div class="hsstrip">${shots.map(x => `<div class="hsthumb${x.path === a.photo ? ' on' : ''}"><span class="av lg${avStyle(a).cls}" style="${avStyle(a).css}" data-avatar="${esc(x.path)}"><i>${x.season}</i></span><b>${x.season}</b>${x.path === a.photo ? '<span class="mono">in use</span>' : `<button class="btn sm" type="button" data-hsuse="${x.id}">Use</button>`}<button class="btn sm del" type="button" data-hsdel="${x.id}" aria-label="Delete the ${x.season} headshot">Delete</button></div>`).join('')}</div>` : empty('No headshots yet. Upload one, or find it on the team roster page.')), 's12');
}
// Client lists: each athlete is on one list; people see the lists they're on, plus athletes shared with them.
const myBooks = () => BOOKS.filter(b => BMEM.some(m => m.book_id === b.id && m.user_id === me.id));
const bookName = id => BOOKS.find(b => b.id === id)?.name || '';
const defaultBook = () => { const mine = myBooks(); return (mine.find(b => b.created_by === me.id) || mine[0])?.id || ''; };
function sharePanel(a) {
  const team = Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role));
  const athleteBooks = (a.books || []).map(id => BOOKS.find(b => b.id === id)).filter(Boolean);
  const shared = SHARES.filter(x => x.athlete_id === a.id).map(x => PEOPLE[x.user_id]).filter(Boolean);
  const can = team.filter(p => !shared.includes(p) && !athleteBooks.some(b => BMEM.some(m => m.book_id === b.id && m.user_id === p.id)));
  const availableBooks = (isAdmin() ? BOOKS : myBooks()).filter(b => !(a.books || []).includes(b.id));
  const memberships = athleteBooks.map(b => `<span class="pchip">${esc(b.name)}${isAdmin() ? `<button type="button" data-athletebookdel="${b.id}" data-abid="${a.id}" aria-label="Remove ${esc(fullName(a))} from ${esc(b.name)}" title="Remove from this list">×</button>` : ''}</span>`).join('') || '<span class="mono">No client list memberships</span>';
  return panel('Who sees ' + esc(a.first), '', `<div class="kv"><span>Client lists</span><span class="chipline">${memberships}</span></div>
    ${isAdmin() && availableBooks.length ? `<div class="kv"><span>Add to another list</span><span><select data-athletebookadd="${a.id}" aria-label="Add ${esc(fullName(a))} to another list"><option value="">Choose a list</option>${availableBooks.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></span></div>` : ''}
    <div class="kv"><span>Also shared with</span><span class="chipline">${shared.map(p => `<span class="pchip">${esc(p.full_name || p.name)}<button type="button" data-sharedel="${p.id}" data-said="${a.id}" aria-label="Stop sharing with ${esc(p.full_name)}">×</button></span>`).join('') || '<span class="mono">nobody</span>'}</span></div>
    ${can.length ? `<div class="kv"><span>Share with</span><span><select data-shareadd="${a.id}" aria-label="Share ${esc(fullName(a))} with"><option value="">Pick a person</option>${can.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select></span></div>` : ''}<p class="hint">Removing an athlete from a list only removes that list membership. It does not delete the athlete or affect their other lists.</p>`, 's4');
}
function teamColorsRow(a) {
  const s = a.schoolId && SCHOOLS.find(x => x.id === a.schoolId); if (!s) return '';
  const c1 = isHex(s.color_primary) ? s.color_primary : '#2a2a2e', c2 = isHex(s.color_secondary) ? s.color_secondary : '#ffffff';
  return `<div class="tcrow"><span class="mono">${esc(s.name)} colors behind the headshot</span><label><input type="color" value="${c1}" data-tcol="color_primary" data-tsch="${s.id}" aria-label="${esc(s.name)} main color"><span>main</span></label><label><input type="color" value="${c2}" data-tcol="color_secondary" data-tsch="${s.id}" aria-label="${esc(s.name)} ring color"><span>ring</span></label>${isHex(s.color_primary) ? '' : '<span class="mono">not set yet</span>'}</div>`;
}
function squareJpeg(file, size = 640) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = size; const s = Math.min(img.width, img.height); c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 4, s, s, 0, 0, size, size); URL.revokeObjectURL(url); c.toBlob(b => b ? res(b) : rej(new Error('Couldn\'t read that image')), 'image/jpeg', .88); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Couldn\'t read that image')); };
    img.src = url;
  });
}

/* ---------------- small renderers ---------------- */
const st = (c, t, ring) => `<span class="st"><span class="dot${ring ? ' ring' : ''}" style="background:${c}"></span>${esc(t)}</span>`;
const stage = k => { const s = stageOf(k); return st(s.c, s.t, s.k === 'considering'); };
const ini = p => p && PEOPLE[p] ? `<span class="ini" title="${esc(PEOPLE[p].full_name)}">${esc(PEOPLE[p].ini)}</span>` : '<span class="ini" title="Unassigned">–</span>';
const contactTxt = a => a.contact == null ? 'Never' : (-a.contact === 0 ? 'Today' : -a.contact + 'd ago');
const quiet = a => a.contact == null || -a.contact >= a.every;
const yrs = n => n + ' yr' + (n === 1 ? '' : 's');
const PLAT = { instagram: 'Instagram', tiktok: 'TikTok', x: 'X', youtube: 'YouTube', other: 'Other' };
const METH = { call: 'call', text: 'text', email: 'email', in_person: 'in person', video: 'video call', dm: 'social DM' };
const kfmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e4 ? Math.round(n / 1e3) + 'K' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n);
const money0 = v => v >= 1000 ? '$' + kfmt(v) : money(v);
function taskRow(t, showA = true) {
  const a = byId(t.a), late = !t.done && t.due != null && t.due < 0;
  return `<div class="row${t.done ? ' done' : ''}">
    <input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark done: ${esc(t.t)}">
    <div><p>${esc(t.t)}</p><small>${t.all ? '<span style="color:var(--lime)">everyone</span> · ' : ''}for ${esc(t.whoAll.map(w => (w === me.id ? 'you' : pname(w)) + (waitOf(w) ? ' (not on arm yet)' : '')).join(', ').toLowerCase() || 'nobody')}${t.by && !t.whoAll.includes(t.by) ? ' · from ' + esc((t.by === me.id ? 'you' : pname(t.by)).toLowerCase()) : ''}${showA && a ? ' · ' + esc(fullName(a).toLowerCase()) : ''}${t.pri === 'high' || t.pri === 'urgent' ? ' · <span style="color:var(--red)">' + t.pri + '</span>' : ''}</small></div>
    <span class="due${late ? ' late' : ''}">${t.done ? 'done' : rel(t.due).toLowerCase()}<button class="ed" type="button" data-etask="${t.id}" aria-label="Edit task: ${esc(t.t)}" title="Edit">${PEN}</button></span></div>`;
}
const alertRow = x => `<div class="row"><span class="dot" style="background:${x.c}"></span><div><p><a href="${x.go}">${esc(x.p)}</a></p><small>${esc(x.s)}</small></div>${x.id ? `<button class="x" type="button" data-dismiss="${x.id}" aria-label="Dismiss">×</button>` : '<span></span>'}</div>`;
const lockIcon = () => '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const CATC = { portal: 'var(--lime)', recruiting: 'var(--amber)', deal: 'var(--ink)', contact: 'var(--blue)', media: 'var(--coral)' };
const stamp = at => { const d = new Date(at), t = today(), t2 = D(1); return d >= t && d < t2 ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : MON[d.getMonth()].toLowerCase() + ' ' + d.getDate(); };
// tap to call, text or email
const telHref = v => String(v).replace(/[^\d+]/g, '');
const phoneLinks = v => v ? `<span class="tapc"><a href="tel:${esc(telHref(v))}" title="Call">${esc(v)}</a><a class="tc" href="tel:${esc(telHref(v))}">Call</a><a class="tc" href="sms:${esc(telHref(v))}">Text</a></span>` : '';
const emailLink = v => v ? `<span class="tapc"><a href="mailto:${esc(v)}" title="Email">${esc(v)}</a><a class="tc" href="mailto:${esc(v)}">Email</a></span>` : '';
const PEN = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M14 6l4 4"/></svg>';
const edBtn = (attr, id, label) => `<button class="ed" type="button" ${attr}="${id}" aria-label="${esc(label)}" title="Edit">${PEN}</button>`;
const logRow = (u, showA = true) => { const a = byId(u.a); return `<div class="logrow"><time>${stamp(u.at)}</time><span class="dot" style="background:${CATC[u.cat] || 'var(--grey)'}"></span><p>${showA && a ? `<a href="#a-${a.id}"><b>${esc(fullName(a))}</b></a> ` : ''}${esc(u.text)}<small>${esc((u.who ? pname(u.who) : 'legacy').toLowerCase())} · ${esc(u.src.toLowerCase())}${u.method ? ' · ' + esc(METH[u.method] || u.method) : ''}</small></p>${u.id ? edBtn('data-eupd', u.id, 'Edit note') : ''}</div>`; };
const empty = msg => `<div class="empty">${msg}</div>`;
const nextWindow = () => KEYDATES.filter(k => k.kind === 'portal_window' && (k.end ?? k.d) != null && (k.end ?? k.d) >= 0).sort((a, b) => a.d - b.d)[0];
// a panel: titled box used across the dashboard
const panel = (title, right, body, cls = '') => `<section class="panel ${cls}"><header><h2>${title}</h2><div class="pr">${right || ''}</div></header><div class="pb">${body}</div></section>`;
const kpi = (label, value, sub, tone, spark) => `<div class="kpi${tone ? ' ' + tone : ''}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}${spark || ''}</div>`;

/* ---------------- charts (plain HTML and SVG) ---------------- */
function hbars(rows, opts = {}) {
  const max = opts.max || Math.max(1, ...rows.map(r => r.value));
  return `<div class="hbars">${rows.map(r => `<div class="hb"><span class="hl">${r.href ? `<a href="${r.href}">${esc(r.label)}</a>` : esc(r.label)}</span><span class="ht"><i style="width:${Math.max(2, r.value / max * 100)}%;background:${r.color || 'var(--ink)'}"></i></span><span class="hv">${esc(opts.fmt ? opts.fmt(r.value) : r.value)}</span></div>`).join('') || empty('No data yet.')}</div>`;
}
function stackbar(parts) {
  const total = parts.reduce((n, p) => n + p.value, 0) || 1;
  return `<div class="stackbar">${parts.filter(p => p.value).map(p => `<i style="width:${p.value / total * 100}%;background:${p.color}" title="${esc(p.label)}: ${p.value}"></i>`).join('')}</div>
  <div class="legend">${parts.map(p => `<span><span class="dot" style="background:${p.color}"></span>${esc(p.label)} <b>${p.value}</b></span>`).join('')}</div>`;
}
function cols(items, color = 'var(--lime)') {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<div class="cols">${items.map(i => `<div class="cc" title="${esc(i.label)}: ${i.value}"><span class="cv">${i.value || ''}</span><i style="height:${Math.max(2, i.value / max * 100)}%;background:${i.hi ? color : 'rgba(255,255,255,.22)'}"></i><span class="cl">${esc(i.label)}</span></div>`).join('')}</div>`;
}
function lineChart(pts, h = 150) {
  if (pts.length < 2) return empty('Not enough history yet.');
  const ys = pts.map(p => p.y), min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1, W = 600;
  const X = i => i / (pts.length - 1) * W, Y = v => h - 14 - (v - min) / span * (h - 34);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join(' ');
  return `<div class="line"><svg viewBox="0 0 ${W} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="lg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#5b8dff" stop-opacity=".28"/><stop offset="1" stop-color="#5b8dff" stop-opacity="0"/></linearGradient></defs>
    <path d="${line} L ${W} ${h} L 0 ${h} Z" fill="url(#lg)"/><path d="${line}" fill="none" stroke="#5b8dff" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>
    <div class="lx">${pts.map(p => `<span>${esc(p.x)}</span>`).join('')}</div></div>`;
}
function spark(vals) {
  if (vals.length < 2) return '';
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  return `<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><path d="${vals.map((v, i) => (i ? 'L' : 'M') + (i / (vals.length - 1) * 100).toFixed(1) + ' ' + (26 - (v - min) / span * 24).toFixed(1)).join(' ')}" fill="none" stroke="#5b8dff" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function donut(parts, center) {
  const total = parts.reduce((n, p) => n + p.value, 0); let acc = 0;
  const R = 42, C = 2 * Math.PI * R;
  return `<div class="donut"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="10"/>
    ${total ? parts.filter(p => p.value).map(p => { const len = p.value / total * C, s = `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${p.color}" stroke-width="10" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 50 50)"/>`; acc += len; return s; }).join('') : ''}</svg>
    <div class="dc"><b>${center ?? total}</b></div></div><div class="legend col">${parts.map(p => `<span><span class="dot" style="background:${p.color}"></span>${esc(p.label)} <b>${p.value}</b></span>`).join('')}</div>`;
}
const weekly = (list, weeks = 8) => {
  const t = today(); const out = [];
  for (let w = weeks - 1; w >= 0; w--) { const end = new Date(t); end.setDate(t.getDate() - w * 7 + 1); const start = new Date(end); start.setDate(end.getDate() - 7);
    out.push({ label: MON[start.getMonth()].toLowerCase() + ' ' + start.getDate(), value: list.filter(u => { const d = new Date(u.at); return d >= start && d < end; }).length, hi: w === 0 }); }
  return out;
};

/* ---------------- next moves: what each athlete needs next ---------------- */
function moves(a) {
  const out = [], win = nextWindow(), F = a.first, p = a.portal;
  if (a.lvl === 'college' && p?.stage === 'considering' && win && win.d >= 0 && win.d <= 45)
    out.push({ c: 'var(--red)', p: 'Decide with ' + F + ' on entering the portal', s: 'window opens ' + fmt(win.d), due: Math.max(0, win.d - 3) });
  if (p?.stage === 'committed' && !p.posted)
    out.push({ c: 'var(--lime)', p: 'Post ' + F + '\'s commitment' + (p.committed ? ' to ' + p.committed : ''), s: 'announcement not posted', due: 0 });
  a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0 && x.d <= 14).forEach(x => {
    out.push({ c: 'var(--amber)', p: 'Send ' + x.n + ' updated film before ' + F + '\'s visit', s: 'visit ' + rel(x.d).toLowerCase(), due: Math.max(0, x.d - 2) });
    out.push({ c: 'var(--amber)', p: 'Confirm travel for ' + F + '\'s ' + x.n + ' visit', s: 'visit ' + rel(x.d).toLowerCase(), due: Math.max(0, x.d - 1) });
  });
  if (quiet(a)) out.push({ c: 'var(--blue)', p: 'Check in with ' + F, s: a.contact == null ? 'never contacted' : 'last contact ' + (-a.contact) + ' days ago', due: 0 });
  if (canMoney()) a.deals.forEach(d => {
    if ((d.s === 'active' || d.s === 'signed') && d.end != null && d.end >= 0 && d.end <= 30) out.push({ c: 'var(--ink)', p: 'Pitch ' + d.b + ' a renewal for ' + F, s: 'deal ends ' + fmt(d.end), due: Math.max(0, d.end - 7) });
    if (d.s === 'negotiating') out.push({ c: 'var(--ink)', p: 'Follow up with ' + d.b + ' on ' + F + '\'s deal', s: 'in negotiation', due: 2 });
  });
  if (a.lvl === 'college' && ['entered', 'visiting'].includes(p?.stage)) {
    const top = matches(a).find(m => !m.inPlay && m.total >= 75);
    if (top) out.push({ c: 'var(--lime)', p: 'Reach out to ' + top.n + ' about ' + F, s: 'top match ' + top.total + ' · ' + top.why.slice(0, 2).join(', '), due: 1 });
    if (!a.pf) out.push({ c: 'var(--grey)', p: 'Run ProgramFit for ' + F, s: 'no ProgramFit run yet', due: 2 });
  }
  if (a.score && a.score.growth < 0.01 && a.social.length) out.push({ c: 'var(--coral)', p: 'Plan new content for ' + F, s: 'followers flat this month', due: 4 });
  if (MEDIA.some(m => m.athlete_id === a.id && m.status === 'new')) out.push({ c: 'var(--coral)', p: 'Review new media for ' + F, s: 'uploaded by a partner', due: 0 });
  if (a.lvl === 'hs' && a.schools.filter(x => x.s === 'offer').length >= 3 && !a.schools.some(x => isVisit(x.s)))
    out.push({ c: 'var(--grey)', p: 'Plan visits with ' + F + '\'s family', s: a.schools.filter(x => x.s === 'offer').length + ' offers, no visits', due: 5 });
  if (a.minor && !a.contacts.some(c => /mother|father|guardian|parent/i.test(c.r)))
    out.push({ c: 'var(--grey)', p: 'Add a parent or guardian contact for ' + F, s: 'minor', due: 1 });
  const open = TASKS.filter(t => !t.done && t.a === a.id).map(t => t.t.toLowerCase());
  return out.filter(m => !open.includes(m.p.toLowerCase()) && !DISMISS.some(x => x.athlete_id === a.id && x.move_key === m.p.toLowerCase())).map(m => ({ ...m, a: a.id }));
}
const allMoves = () => A.flatMap(moves).sort((x, y) => x.due - y.due);
let MOVES = [], DISMISS = [];
const moveKey = m => m.p.toLowerCase();
const moveRow = (m, i) => `<div class="move"><span class="dot" style="background:${m.c}"></span><div><p>${esc(m.p)}</p><small>${esc(m.s)} · do by ${esc(rel(m.due).toLowerCase())}</small></div><div class="macts2"><button class="btn sm" type="button" data-move="${i}">Make task</button><button class="btn sm ghost" type="button" data-mdone="${i}" title="Already done: clears it for the whole team">Done</button><button class="btn sm ghost" type="button" data-mnow="${i}" title="Hide it for a week">Not now</button></div></div>`;
const movesList = (list, n) => { const base = MOVES.length; MOVES = MOVES.concat(list.slice(0, n)); return list.slice(0, n).map((m, i) => moveRow(m, base + i)).join('') || empty('Nothing to suggest right now.'); };

/* ---------------- views ---------------- */
function vDesk() {
  const win = nextWindow(), al = alerts(), college = A.filter(a => a.lvl === 'college');
  const by = k => college.filter(a => (a.portal?.stage || 'considering') === k).length;
  const inPortal = by('entered') + by('visiting');
  const visits = KEYDATES.filter(k => k.k === 'visit' && k.d != null && k.d >= 0 && k.d <= 7).length;
  const q = A.filter(quiet).length;
  const open = TASKS.filter(t => !t.done), late = open.filter(t => t.due != null && t.due < 0).length;
  const live = A.flatMap(a => a.deals).filter(d => (d.s === 'active' || d.s === 'signed') && d.v != null).reduce((n, d) => n + d.v, 0);
  const pros = PROSPECTS.filter(p => !['signed', 'passed'].includes(p.stage)).length;
  const reach = A.reduce((n, a) => n + (a.score?.followers || 0), 0);
  const d = today();
  let head = `Morning, <em>${esc(PEOPLE[me.id].name)}.</em>`;
  if (win && win.d > 0) head = `The portal opens <em>in ${pl(win.d, 'day')}.</em>`;
  else if (win && win.end != null) head = `The window closes <em>in ${pl(win.end, 'day')}.</em>`;
  MOVES = [];
  const mv = allMoves();
  const people = Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role));
  const upcoming = KEYDATES.filter(k => k.d != null && k.d >= 0 && k.d <= 7).sort((a, b) => a.d - b.d);
  return `<div class="pagehead"><div><p class="kicker"><span class="pulse"></span>${WK[d.getDay()].toLowerCase()} · ${MON[d.getMonth()].toLowerCase()} ${d.getDate()} · desk</p><h1>${head}</h1></div>
    <div class="acts"><button class="btn go" type="button" data-act="quick">Quick update</button></div></div>
  <div class="kpis">
    ${kpi('in the portal', inPortal, by('considering') + ' still deciding', 'hot')}
    ${kpi('visits next 7 days', visits, upcoming.filter(k => k.k === 'game').length + ' games this week')}
    ${kpi('need a check-in', q, 'of ' + A.length + ' athletes', q ? 'bad' : '')}
    ${kpi('open tasks', open.length, late + ' overdue', late ? 'bad' : '')}
    ${canMoney() ? kpi('live deal value', money0(live), A.flatMap(a => a.deals).filter(x => x.s === 'negotiating').length + ' in negotiation') : kpi('active prospects', pros, PROSPECTS.filter(p => p.stage === 'meeting').length + ' meetings set')}
    ${kpi('total social reach', kfmt(reach), A.filter(a => a.score).length + ' athletes tracked')}
  </div>
  <form class="audbar" id="audbar">${BOT(52, 'big')}<div class="abt"><b>Audible</b><span>Your play-caller. Ask about any athlete, school, deal or what's due.</span></div>
    <div class="abin"><input id="audq" placeholder="Try: best schools for ${esc(A[0]?.first || 'a player')}" autocomplete="off" aria-label="Ask Audible"><button class="btn go" type="submit">Ask</button></div>
    <div class="abchips">${['Brief me', 'Who needs a check-in?', 'What\'s this week?'].map(x => `<button class="chip" type="button" data-askd="${esc(x)}">${esc(x)}</button>`).join('')}</div></form>
  <div class="dash">
    ${panel('Portal pipeline', '<a class="mono" href="#portal">board →</a>', stackbar(STAGES.map(s => ({ label: s.t, value: by(s.k), color: s.k === 'considering' ? 'rgba(255,255,255,.28)' : s.c })))
      + `<div class="mini">${win ? `<span class="mono">window ${win.d > 0 ? 'opens ' + fmt(win.d).toLowerCase() : 'closes ' + fmt(win.end).toLowerCase()}</span>` : '<span class="mono">no window dates yet</span>'}</div>`, 's4')}
    ${panel('Tasks by person', '<a class="mono" href="#tasks">tasks →</a>', hbars(people.map(p => ({ label: p.name, value: open.filter(t => t.whoAll.includes(p.id)).length, color: open.some(t => t.whoAll.includes(p.id) && t.due != null && t.due < 0) ? 'var(--red)' : 'var(--ink)' }))), 's4')}
    ${panel('Updates per week', '<span class="mono">last 8 weeks</span>', cols(weekly(UPDATES)), 's4')}
    ${panel('Suggested moves', `<span class="mono">${mv.length} open</span>`, movesList(mv, 7), 's7')}
    ${panel('Live log', '<span class="mono"><span class="pulse"></span>updates</span>', `<div class="logwrap">${UPDATES.slice(0, 9).map(u => logRow(u)).join('') || empty('Nothing logged yet.')}</div>`, 's5 flush')}
    ${panel('This week', '<a class="mono" href="#calendar">calendar →</a>', upcoming.slice(0, 8).map(k => `<div class="row"><span class="dot" style="background:${KCOL[k.k] || 'var(--grey)'}"></span><div><p>${k.a ? `<a href="#a-${k.a}">${esc(k.t)}</a>` : esc(k.t)}</p><small>${esc(KLABEL[k.k] || k.k)}</small></div><span class="due">${rel(k.d).toLowerCase()}</span></div>`).join('') || empty('Nothing this week.'), 's6')}
    ${panel('Needs attention', al.length ? `<span class="mono">${pl(al.length, 'alert')}</span>` : '', al.slice(0, 7).map(alertRow).join('') || empty('Nothing needs you right now.'), 's6')}
  </div>`;
}

function vPortal() {
  const win = nextWindow(), college = A.filter(a => a.lvl === 'college');
  let block = `<div class="lab">No portal window dates yet. <a href="#calendar" style="text-decoration:underline">Add the official dates</a> to start the countdown.</div>`;
  if (win) {
    const open = win.d <= 0, n = open ? win.end : win.d;
    const pct = open ? Math.max(3, Math.min(100, (-win.d) / Math.max(1, win.end - win.d) * 100)) : Math.max(3, Math.min(100, 100 - win.d / 45 * 100));
    block = `<b>${n}<small>${n === 1 ? 'day' : 'days'}</small></b><div><div class="lab">${open ? 'left in the window · closes ' + fmt(win.end) : 'until the window opens ' + fmt(win.d) + (win.end != null ? ' · closes ' + fmt(win.end) : '')}</div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
  }
  const cols4 = STAGES.map(s => {
    const list = college.filter(a => (a.portal?.stage || 'considering') === s.k);
    return `<section class="col" data-drop="${s.k}" aria-label="${s.t}">
      <div class="colh"><span><span class="dot${s.k === 'considering' ? ' ring' : ''}" style="background:${s.c}"></span>${s.t}</span><em>${list.length}</em></div>
      ${list.map(a => {
        const p = a.portal || {}, visit = a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0];
        let flag = '<span></span>';
        if (s.k === 'considering') flag = '<span class="flag r">Decide before the window</span>';
        else if (s.k === 'committed') flag = p.posted ? '<span class="flag g">Announced</span>' : '<span class="flag a">Post announcement</span>';
        else if (visit) flag = `<span class="flag a">${esc(visit.n)} visit ${esc(rel(visit.d).toLowerCase())}</span>`;
        else if (p.entered != null) flag = `<span class="flag">${-p.entered} days in</span>`;
        const sub = s.k === 'committed' && p.committed ? a.school + ' → ' + p.committed : a.school;
        return `<a class="card" href="#a-${a.id}" draggable="true" data-drag="${a.id}" data-portal-athlete="${a.id}">
          <div class="who">${AV(a, 'sm')}<div class="nm">${esc(fullName(a))}</div></div>
          <div class="meta">${esc([a.pos.toLowerCase(), sub.toLowerCase(), a.elig != null ? yrs(a.elig) + ' left' : ''].filter(Boolean).join(' · '))}</div>
          ${a.schools.length && s.k !== 'committed' ? `<div class="schools">${a.schools.slice(0, 3).map(x => `<span class="tag${isVisit(x.s) ? ' amber' : ''}">${esc(x.n)}</span>`).join('')}</div>` : ''}
          <div class="foot">${flag}</div></a>`;
      }).join('') || '<div class="empty">Drop a player here</div>'}
    </section>`;
  }).join('');
  const rows = college.map(a => { const m = matches(a)[0]; return { a, m, days: a.portal?.entered != null ? -a.portal.entered : null, visits: a.schools.filter(x => isVisit(x.s)).length, offers: PORTAL_OFFERS.filter(x => x.athlete_id === a.id).length }; });
  return `<div class="pagehead"><div><p class="kicker">transfer portal · ${college.length} college athletes</p><h1>Portal <em>board.</em></h1></div><div class="acts">${audBtn('portal', 'Ask about the portal')}<button class="btn" type="button" data-act="add-athlete">Add athlete</button></div></div>
  <div class="window">${block}</div>
  <div class="board">${cols4}</div>
  ${panel('Portal tracker', '<span class="mono">every college athlete</span>', `<div class="scroll"><table class="stacked"><thead><tr><th>athlete</th><th>stage</th><th>days in</th><th>visits</th><th>offers</th><th>top match</th></tr></thead><tbody>
    ${rows.sort((x, y) => STAGES.findIndex(s => s.k === (y.a.portal?.stage || 'considering')) - STAGES.findIndex(s => s.k === (x.a.portal?.stage || 'considering'))).map(r => `<tr class="go" data-go="#a-${r.a.id}"><td><div class="who">${AV(r.a, 'sm')}<div><div class="nm">${esc(fullName(r.a))}</div><span class="mono">${esc(r.a.pos.toLowerCase())} · ${esc(r.a.school.toLowerCase())}</span></div></div></td><td>${stage(r.a.portal?.stage || 'considering')}</td><td class="mono">${r.days ?? '–'}</td><td class="mono">${r.visits}</td><td class="mono">${r.offers}</td><td>${r.m ? `${esc(r.m.n)} <span class="mono">${r.m.total}</span>` : '<span class="mono">–</span>'}</td></tr>`).join('')}
  </tbody></table></div>`, 'mt')}`;
}

// Roster status (Avy's list) and the team's shared priority order.
const RSTAT = {
  college: [['portal', 'Entered transfer portal', 'var(--lime)'], ['considering_portal', 'Considering portal', '#d9a6ff'], ['cruising', 'Cruising', 'var(--blue)'], ['developing', 'Developing', 'var(--amber)'], ['poor_fit', 'Poor fit school', 'var(--red)']],
  hs: [['committed', 'Committed', 'var(--neon)'], ['recruiting', 'Recruiting', 'var(--blue)'], ['offered', 'Offered', 'var(--amber)']]
};
const byPrio = (x, y) => (x.prio ?? 1e6) - (y.prio ?? 1e6) || x.last.localeCompare(y.last);
function rstatCell(a) {
  const opts = RSTAT[a.lvl]; if (!opts) return '<span class="mono">–</span>';
  const cur = opts.find(o => o[0] === a.rstat);
  return `<label class="rstat rowctl" style="--sc:${cur ? cur[2] : 'var(--dim)'}"><i></i><select data-rstat="${a.id}" aria-label="Status for ${esc(fullName(a))}">${cur ? '' : '<option value="" selected>Set status</option>'}${opts.map(([k, t]) => `<option value="${k}"${k === a.rstat ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
}
async function moveRoster(id, dir) {
  // Reorder only the visible group, preserving positions occupied by filtered-out athletes.
  if (rosterSaving || ![-1, 1].includes(dir)) return;
  const visible = A.filter(a => hlevel === 'all' || a.lvl === hlevel).sort(byPrio);
  const from = visible.findIndex(a => a.id === id), to = from + dir;
  if (from < 0 || to < 0 || to >= visible.length) return;

  const ordered = [...A].sort(byPrio);
  const visibleIds = new Set(visible.map(a => a.id));
  const slots = ordered.map((a, i) => visibleIds.has(a.id) ? i : -1).filter(i => i >= 0);
  const reordered = [...visible];
  [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
  slots.forEach((slot, i) => { ordered[slot] = reordered[i]; });

  const changed = ordered.map((a, i) => ({ a, n: i + 1 })).filter(x => x.a.prio !== x.n);
  if (!changed.length) return;
  const previous = changed.map(x => ({ a: x.a, prio: x.a.prio }));
  rosterSaving = true;
  changed.forEach(x => { x.a.prio = x.n; });
  rosterSort = 'priority';
  render();
  try {
    const results = await Promise.all(changed.map(x =>
      sb.from('athletes').update({ priority: x.n }).eq('id', x.a.id).select('id')
    ));
    const failed = results.find(r => r.error || !r.data?.length);
    if (failed) throw failed.error || new Error('A roster priority update was blocked by database permissions.');
  } catch (e) {
    previous.forEach(x => { x.a.prio = x.prio; });
    fail(e, 'Could not save roster order');
    await refresh();
  } finally {
    rosterSaving = false;
    render();
  }
}
function vAthletes() {
  const list = A.filter(a => hlevel === 'all' || a.lvl === hlevel);
  const chips = [['all', 'Everyone'], ['college', 'College'], ['hs', 'High school'], ['pro', 'Pro']].map(([k, t]) =>
    `<button class="chip${hlevel === k ? ' on' : ''}" data-lvl="${k}" type="button">${t}</button>`).join('');
  const sorters = { priority: byPrio, last: (x, y) => x.last.localeCompare(y.last), social: (x, y) => (y.score?.score ?? -1) - (x.score?.score ?? -1), contact: (x, y) => (x.contact ?? -999) - (y.contact ?? -999), tasks: (x, y) => TASKS.filter(t => !t.done && t.a === y.id).length - TASKS.filter(t => !t.done && t.a === x.id).length };
  list.sort(sorters[rosterSort] || byPrio);
  const th = (k, t) => `<th><button class="sort${rosterSort === k ? ' on' : ''}" data-sort="${k}" type="button">${t}</button></th>`;
  const lv = l => A.filter(a => a.lvl === l).length;
  return `<div class="rosterpage"><div class="pagehead"><div><p class="kicker">${pl(A.length, 'athlete')} · ${lv('college')} college · ${lv('hs')} high school</p><h1>The <em>roster.</em></h1></div><div class="acts">${audBtn('Who needs a check-in?', 'Who needs a check-in?')}<a class="btn" href="#headshots">Headshots</a><button class="btn" type="button" data-act="add-athlete">Add athlete</button></div></div>
  <div class="dash">
    ${panel('By level', '', donut([{ label: 'College', value: lv('college'), color: 'var(--lime)' }, { label: 'High school', value: lv('hs'), color: 'var(--amber)' }, { label: 'Pro', value: lv('pro'), color: 'var(--blue)' }]), 's4 dn')}
    ${panel('Social score', '<span class="mono">top athletes</span>', hbars(A.filter(a => a.score).sort((x, y) => y.score.score - x.score.score).slice(0, 5).map(a => ({ label: fullName(a), href: '#a-' + a.id, value: a.score.score, color: 'var(--lime)' })), { max: 100 }), 's4')}
    ${panel('Days since contact', '<span class="mono">longest first</span>', hbars(A.filter(a => a.contact != null).sort((x, y) => x.contact - y.contact).slice(0, 5).map(a => ({ label: fullName(a), href: '#a-' + a.id, value: -a.contact, color: quiet(a) ? 'var(--red)' : 'var(--ink)' }))), 's4')}
  </div>
  <div class="chips" style="margin-top:22px">${chips}</div>
  ${list.length ? `<div class="panel"><div class="pb flush scroll"><table class="stacked roster"><thead><tr>${th('last', 'athlete')}<th>level</th><th>school</th><th>status</th>${canMoney() ? '<th>projection college annual earnings</th><th>college annual earnings</th>' : ''}${th('social', 'social')}${th('contact', 'last contact')}${th('tasks', 'open tasks')}${th('priority', 'priority')}</tr></thead><tbody>
  ${list.map((a, idx) => {
    const status = rstatCell(a), up = rosterSort === 'priority' && idx > 0, down = rosterSort === 'priority' && idx < list.length - 1;
    return `<tr class="go" data-go="#a-${a.id}"><td><div class="who">${AV(a, 'sm')}<div><div class="nm">${esc(fullName(a))}</div><span class="mono">${esc(a.pos.toLowerCase())}${a.num ? ' · #' + esc(a.num) : ''}</span></div></div></td>
      <td>${a.lvl === 'hs' ? 'HS' + (a.cls ? ' · ' + a.cls : '') : a.lvl === 'pro' ? 'Pro' : 'College' + (a.elig != null ? ' · ' + yrs(a.elig) : '')}</td><td>${esc(a.school)}</td><td>${status}</td>
      ${canMoney() ? `<td class="mono">${a.raw.projection_college_annual_earnings == null ? '–' : ' `<span class="score">${a.score.score}</span> <span class="mono">${kfmt(a.score.followers)}</span>` : '<span class="mono">–</span>'}</td>
      <td style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</td><td class="mono">${TASKS.filter(t => !t.done && t.a === a.id).length}</td>
      <td class="prio"><div class="rowctl arrows"><span class="mono">${rosterSort === 'priority' ? idx + 1 : ''}</span><button type="button" class="arw" data-rmove="${a.id}" data-dir="-1" aria-label="Move ${esc(fullName(a))} up"${rosterSaving || up || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="arw" data-rmove="${a.id}" data-dir="1" aria-label="Move ${esc(fullName(a))} down"${rosterSaving || down || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></td></tr>`;
  }).join('')}</tbody></table></div></div>` : empty('No athletes yet. Add your first one.')}</div>`;
}

const schoolTable = a => a.schools.length ? `<div class="scroll"><table><thead><tr><th>school</th><th>stage</th><th>date</th><th>contact</th><th>fit</th></tr></thead><tbody>${a.schools.map(x => { const f = a.fit.find(y => y.sid === x.sid); return `<tr><td>${esc(x.n)}</td><td>${st(RCOL[x.s] || 'var(--grey)', RSTAGE[x.s] || x.s)}</td><td class="mono">${x.d == null ? '' : fmt(x.d).toLowerCase()}</td><td style="color:var(--mute)">${esc(x.coach)}</td><td class="mono">${f?.overall ?? x.fit ?? ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No schools yet.');

function vRecruiting() {
  const hs = A.filter(a => a.lvl === 'hs');
  const off = a => a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit', 'committed', 'signed'].includes(x.s)).length;
  return `<div class="pagehead"><div><p class="kicker">${pl(hs.length, 'prospect')} · ${pl(hs.reduce((n, a) => n + off(a), 0), 'offer')} between them</p><h1>High school <em>recruiting.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'Ask about visits')}<button class="btn" type="button" data-act="add-athlete">Add prospect</button></div></div>
  <div class="dash">
    ${panel('Offers by athlete', '', hbars(hs.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: off(a), color: 'var(--amber)' }))), 's6')}
    ${panel('Class breakdown', '', donut([...new Set(hs.map(a => a.cls))].sort().map((c, i) => ({ label: 'Class of ' + (c || '?'), value: hs.filter(a => a.cls === c).length, color: ['var(--lime)', 'var(--amber)', 'var(--blue)', 'var(--coral)'][i % 4] }))), 's6 dn')}
  </div>
  ${panel('Prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>athlete</th><th>class</th><th>offers</th><th>next visit</th><th>status</th><th>best fit</th></tr></thead><tbody>
  ${hs.map(a => { const v = a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0], top = a.schools.find(x => x.s === 'committed' || x.s === 'signed'), f = a.fit[0];
    return `<tr class="go" data-go="#a-${a.id}"><td><div class="who">${AV(a, 'sm')}<div><div class="nm">${esc(fullName(a))}</div><span class="mono">${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></div></div></td><td class="mono">${a.cls || ''}</td><td class="mono">${off(a)}</td><td>${v ? esc(v.n) + ' <span class="mono">' + fmt(v.d).toLowerCase() + '</span>' : '<span class="mono">–</span>'}</td><td>${top ? st('var(--lime)', 'Committed · ' + top.n) : st('var(--ink)', 'Open')}</td><td>${f ? esc(f.n) + ' <span class="mono">' + f.overall + '</span>' : '<span class="mono">–</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6">' + empty('No high school prospects yet.') + '</td></tr>'}
  </tbody></table></div>`, 'mt')}`;
}

const PSTAGES = [['new', 'New', 'var(--grey)'], ['contacted', 'Contacted', 'var(--ink)'], ['evaluating', 'Evaluating', 'var(--blue)'], ['meeting', 'Meeting', 'var(--amber)'], ['signed', 'Signed', 'var(--lime)'], ['passed', 'Passed', 'var(--dim)']];
function vProspects() {
  const act = PROSPECTS.filter(p => p.stage !== 'passed');
  const srcs = [...new Set(PROSPECTS.map(p => p.referral_source || 'Other'))];
  const conv = PROSPECTS.length ? Math.round(PROSPECTS.filter(p => p.stage === 'signed').length / PROSPECTS.length * 100) : 0;
  const due = PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length;
  return `<div class="pagehead"><div><p class="kicker">referrals and leads · ${act.length} in the pipeline</p><h1>Prospect <em>pipeline.</em></h1></div><div class="acts">${audBtn('prospects', 'Who to follow up with')}<button class="btn go" type="button" data-act="add-prospect">Add prospect</button></div></div>
  <div class="kpis k4">
    ${kpi('in the pipeline', act.filter(p => p.stage !== 'signed').length, '', 'hot')}
    ${kpi('meetings set', PROSPECTS.filter(p => p.stage === 'meeting').length, '')}
    ${kpi('follow-ups due', due, 'today or earlier', due ? 'bad' : '')}
    ${kpi('signed rate', conv + '%', PROSPECTS.filter(p => p.stage === 'signed').length + ' signed of ' + PROSPECTS.length)}
  </div>
  <div class="pboard">${PSTAGES.slice(0, 5).map(([k, t, c]) => { const list = PROSPECTS.filter(p => p.stage === k); return `<section class="col" data-pdrop="${k}"><div class="colh"><span><span class="dot" style="background:${c}"></span>${t}</span><em>${list.length}</em></div>
    ${list.map(p => `<button class="card pc" type="button" data-prospect="${p.id}" draggable="true" data-pdrag="${p.id}"><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><div class="meta">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</div>
      <div class="foot"><span class="flag">${esc(p.referred_by ? 'via ' + p.referred_by : p.referral_source || '')}</span>${ini(p.owner_id)}</div>
      ${p.next_step ? `<div class="meta" style="margin-top:8px;color:${p.next_step_on && offset(p.next_step_on) <= 0 ? 'var(--red)' : 'var(--mute)'}">${esc(p.next_step)}${p.next_step_on ? ' · ' + rel(offset(p.next_step_on)).toLowerCase() : ''}</div>` : ''}</button>`).join('') || '<div class="empty">None</div>'}</section>`; }).join('')}</div>
  <div class="dash mt">
    ${panel('Where referrals come from', '', hbars(srcs.map(s => ({ label: s, value: PROSPECTS.filter(p => (p.referral_source || 'Other') === s).length, color: 'var(--lime)' }))), 's5')}
    ${panel('All prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>stage</th><th>referred by</th><th>next step</th><th>owner</th></tr></thead><tbody>${PROSPECTS.map(p => `<tr class="go" data-prospect="${p.id}"><td><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><span class="mono">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</span></td><td>${st((PSTAGES.find(s => s[0] === p.stage) || [])[2] || 'var(--grey)', cap(p.stage))}</td><td>${esc(p.referred_by || p.referral_source || '')}</td><td>${esc(p.next_step || '')}${p.next_step_on ? ' <span class="mono">' + fmt(offset(p.next_step_on)).toLowerCase() + '</span>' : ''}</td><td>${esc(pname(p.owner_id))}</td></tr>`).join('') || '<tr><td colspan="5">' + empty('No prospects yet.') + '</td></tr>'}</tbody></table></div>`, 's7')}
  </div>`;
}

function vDeals() {
  const all = A.flatMap(a => a.deals.map(d => ({ ...d, a })));
  const live = all.filter(d => d.s === 'active' || d.s === 'signed'), pipe = all.filter(d => d.s === 'negotiating' || d.s === 'lead');
  const ending = live.filter(d => d.end != null && d.end >= 0 && d.end <= 30), sum = l => l.reduce((n, d) => n + (d.v || 0), 0), m = canMoney();
  const byA = A.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: a.deals.filter(d => d.s === 'active' || d.s === 'signed').reduce((n, d) => n + (d.v || 0), 0), color: 'var(--lime)' })).filter(x => x.value).sort((x, y) => y.value - x.value);
  return `<div class="pagehead"><div><p class="kicker">${pl(live.length, 'live deal')} · ${pipe.length} in negotiation · ${ending.length} ending in 30 days</p><h1>Deals & <em>business.</em></h1></div><div class="acts">${canMoney() ? audBtn('deals ending', 'What deals end soon?') : ''}${m ? '<button class="btn" type="button" data-act="add-deal">Add deal</button>' : ''}</div></div>
  ${m ? `<div class="kpis k4">${kpi('live deal value', money0(sum(live)), pl(live.length, 'deal'), 'hot')}${kpi('in negotiation', money0(sum(pipe)), pl(pipe.length, 'deal'))}${kpi('ending in 30 days', ending.length, ending.map(d => d.b).slice(0, 2).join(', '))}${kpi('athletes with a deal', new Set(live.map(d => d.a.id)).size, 'of ' + A.length)}</div>
    <div class="dash">${panel('Live value by athlete', '', hbars(byA.slice(0, 6), { fmt: money0 }), 's7')}${panel('Deals by stage', '', donut(['lead', 'negotiating', 'signed', 'active', 'completed'].map(s => ({ label: cap(s), value: all.filter(d => d.s === s).length, color: dealCol(s) })).map((p, i) => i === 0 ? { ...p, color: 'rgba(255,255,255,.28)' } : p)), 's5 dn')}</div>`
    : `<div class="lock">${lockIcon()}Deal amounts are hidden for your role. You can still see every brand, stage and end date.</div>`}
  ${panel('All deals', '', all.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>athlete</th><th>type</th><th>stage</th><th>ends</th><th>value</th>${canMoney() ? '<th></th>' : ''}</tr></thead><tbody>
  ${all.sort((x, y) => (x.end ?? 999) - (y.end ?? 999)).map(d => `<tr class="go" data-go="#a-${d.a.id}"><td><div class="nm">${esc(d.b)}</div></td><td>${esc(fullName(d.a))}</td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td>
    <td class="mono" style="color:${d.end != null && d.end >= 0 && d.end <= 30 && d.s !== 'completed' ? 'var(--amber)' : 'inherit'}">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td>
    <td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : m ? '' : '<span class="mono">hidden</span>'}</td>${canMoney() ? `<td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt')}`;
}

const KSTAT = { draft: 'var(--grey)', sent: 'var(--amber)', signed: 'var(--neon)', expired: 'var(--red)', terminated: 'var(--dim)' };
const contractTable = (list, showA) => list.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th>${showA ? '<th>athlete</th>' : ''}<th>type</th><th>status</th><th>term</th><th>value</th><th>e-sign</th><th>file</th></tr></thead><tbody>
  ${list.map(k => { const a = byId(k.athlete_id), end = offset(k.end_date); return `<tr><td><div class="nm">${esc(k.title)}</div><span class="mono">${esc((k.counterparty || '').toLowerCase())}</span></td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td>${esc(({ agency: 'Agency', nil: 'NIL', marketing: 'Marketing', endorsement: 'Endorsement' })[k.kind] || cap(k.kind))}</td><td>${st(KSTAT[k.status] || 'var(--grey)', cap(k.status))}</td>
    <td class="mono" style="color:${k.status === 'signed' && end != null && end >= 0 && end <= 45 ? 'var(--amber)' : 'inherit'}">${k.start_date ? fmt(offset(k.start_date)).toLowerCase() : ''}${k.end_date ? ' → ' + fmt(end).toLowerCase() : ''}</td>
    <td>${k.value_cents != null ? `<span class="money">${money(k.value_cents / 100)}</span>` : '<span class="mono">–</span>'}</td>
    <td>${k.esign_provider ? `<span class="tag">${esc(k.esign_provider.toLowerCase())}</span>` : `<button class="btn sm" type="button" data-esign="${k.id}">Send to sign</button>`}</td>
    <td>${k.file_path ? `<button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : `<button class="btn sm" type="button" data-kupload="${k.id}">Upload</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No contracts yet.');
const LEGACYK = k => k.kind === 'agency';
const VF = [['all', 'Everything'], ['legacy', 'Agreements with Legacy'], ['nil', 'NIL and brand deals'], ['expiring', 'Ending in 60 days'], ['nofile', 'Missing a file'], ['out', 'Out for signature']];
const vaultMatch = k => vaultF === 'legacy' ? LEGACYK(k) : vaultF === 'nil' ? !LEGACYK(k) : vaultF === 'expiring' ? (() => { const e = offset(k.end_date); return k.status === 'signed' && e != null && e >= 0 && e <= 60; })() : vaultF === 'nofile' ? !k.file_path : vaultF === 'out' ? k.status === 'sent' : true;
function vContracts() {
  if (!canMoney()) return `<div class="pagehead"><div><h1>Contract <em>vault.</em></h1></div></div><div class="lock">${lockIcon()}Contracts are hidden for your role.</div>`;
  const signed = CONTRACTS.filter(k => k.status === 'signed');
  const ending = signed.filter(k => { const e = offset(k.end_date); return e != null && e >= 0 && e <= 60; });
  const list = CONTRACTS.filter(vaultMatch);
  const groups = A.map(a => ({ a, ks: list.filter(k => k.athlete_id === a.id) })).filter(g => g.ks.length);
  return `<div class="pagehead"><div><p class="kicker">every agreement with Legacy and every NIL deal, in one place</p><h1>Contract <em>vault.</em></h1></div><div class="acts">${audBtn('deals ending', 'What ends soon?')}<button class="btn go" type="button" data-act="add-contract">Add to vault</button></div></div>
  <div class="kpis k4">${kpi('in the vault', CONTRACTS.length, CONTRACTS.filter(k => k.file_path).length + ' with files', 'hot')}${kpi('signed with Legacy', CONTRACTS.filter(k => LEGACYK(k) && k.status === 'signed').length, 'of ' + A.length + ' athletes')}${kpi('NIL and brand', CONTRACTS.filter(k => !LEGACYK(k)).length, money0(CONTRACTS.filter(k => !LEGACYK(k) && k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)) + ' signed value')}${kpi('ending in 60 days', ending.length, ending.map(k => k.counterparty).slice(0, 2).join(', '), ending.length ? 'bad' : '')}</div>
  <div class="chips">${VF.map(([k, t]) => `<button class="chip${vaultF === k ? ' on' : ''}" data-vf="${k}" type="button">${t}</button>`).join('')}</div>
  ${groups.length ? `<div class="vault">${groups.map(g => `<section class="panel"><header><a class="who" href="#a-${g.a.id}">${AV(g.a, 'sm')}<h2>${esc(fullName(g.a))}</h2></a><div class="pr"><span class="mono">${pl(g.ks.length, 'document')}</span></div></header><div class="pb">${contractTable(g.ks, false)}</div></section>`).join('')}</div>` : empty(CONTRACTS.length ? 'Nothing matches this filter.' : 'The vault is empty. Add each athlete\'s Legacy agreement and their NIL contracts with "Add to vault".')}
  <p class="mono mt">files are stored privately and open with a link that expires after 10 minutes. e-signature needs a DocuSign account.</p>`;
}
function athleteVault(a) {
  if (!canMoney()) return `<div class="lock">${lockIcon()}Contracts and deal amounts are hidden for your role.</div>` + panel('Deals & business', '', a.deals.length ? `<div class="scroll"><table><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th></tr></thead><tbody>${a.deals.map(d => `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td></tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt');
  const ks = CONTRACTS.filter(k => k.athlete_id === a.id), leg = ks.filter(LEGACYK), nil = ks.filter(k => !LEGACYK(k));
  const hasLegacy = leg.some(k => k.status === 'signed');
  return portalPanel(a) + `<div class="kpis k4 inner">${kpi('legacy agreement', hasLegacy ? 'Signed' : leg.length ? cap(leg[0].status) : 'None', hasLegacy ? (leg.find(k => k.status === 'signed').end_date ? 'ends ' + fmt(offset(leg.find(k => k.status === 'signed').end_date)).toLowerCase() : '') : 'add it to the vault', hasLegacy ? 'hot' : 'bad')}${kpi('NIL contracts', nil.length, nil.filter(k => k.status === 'signed').length + ' signed')}${kpi('NIL value signed', money0(nil.filter(k => k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)), '')}${kpi('missing files', ks.filter(k => !k.file_path).length, ks.some(k => !k.file_path) ? 'upload the PDFs' : 'all on file', ks.some(k => !k.file_path) ? 'bad' : '')}</div>
  <div class="dash">
    ${panel('Agreements with Legacy', '<button class="btn sm go" type="button" data-act="add-legacy-a">Add agreement</button>', contractTable(leg, false), 's12')}
    ${panel('NIL and brand contracts', '<button class="btn sm" type="button" data-act="add-contract-a">Add contract</button>', contractTable(nil, false), 's12')}
    ${panel('Deals', '<button class="btn sm" type="button" data-act="add-deal-a">Add deal</button>', a.deals.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th><th>value</th><th>contract</th><th></th></tr></thead><tbody>${a.deals.map(d => { const k = CONTRACTS.find(x => x.deal_id === d.id); return `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td><td>${d.v != null ? `<span class="money">${money(d.v)}</span>` : ''}</td><td>${k ? st(KSTAT[k.status] || 'var(--grey)', cap(k.status)) + (k.file_path ? ` <button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : '') : `<button class="btn sm" type="button" data-dealk="${d.id}">Add contract</button>`}</td><td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No deals yet.'), 's12')}
  </div>`;
}

/* ---------------- stats and grades ---------------- */
const SRCN = { manual: 'Entered by staff', cfbd: 'CollegeFootballData', pff: 'PFF grades (typed in)', maxpreps: 'MaxPreps', other: 'Other' };
const STATLAB = { YDS: 'yards', TD: 'TDs', INT: 'INTs', CAR: 'carries', REC: 'catches', YPC: 'yds/carry', YPR: 'yds/catch', COMPLETIONS: 'completions', ATT: 'attempts', PCT: 'comp %', TOT: 'tackles', SOLO: 'solo', SACKS: 'sacks', TFL: 'TFL', PD: 'pass breakups', QB_HUR: 'QB hurries', LONG: 'long', FUM: 'fumbles' };
const flatStats = st => { const out = []; Object.entries(st || {}).forEach(([k, v]) => { if (v && typeof v === 'object') Object.entries(v).forEach(([k2, v2]) => out.push([k, k2, v2])); else out.push(['', k, v]); }); return out; };
const gradeCol = v => v >= 80 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : v >= 60 ? 'var(--amber)' : 'var(--red)';
function statsTab(a) {
  const pff = a.stats.filter(x => x.source === 'pff'), box = a.stats.filter(x => x.source !== 'pff');
  const latest = box[0], lg = pff[0];
  const head = latest ? flatStats(latest.stats).filter(x => typeof x[2] === 'number').slice(0, 3) : [];
  const q = encodeURIComponent(fullName(a) + ' ' + (a.school || '') + ' football');
  const links = [['ESPN', 'site:espn.com'], ['On3', 'site:on3.com'], ['247Sports', 'site:247sports.com'], [a.lvl === 'hs' ? 'MaxPreps' : 'Hudl', a.lvl === 'hs' ? 'site:maxpreps.com' : 'site:hudl.com']];
  return `<div class="kpis k4 inner">
    ${kpi(lg ? 'PFF overall ' + lg.season : 'PFF overall', lg?.stats?.overall ?? '–', lg ? (lg.stats.snaps ? lg.stats.snaps + ' snaps' : 'typed in by staff') : 'add grades by hand', lg && lg.stats.overall >= 75 ? 'hot' : '')}
    ${head.map(([c, k, v]) => kpi(((STATLAB[k] || k.toLowerCase()) + ' ' + latest.season).trim(), typeof v === 'number' && v % 1 ? v.toFixed(1) : v, (c ? c.toLowerCase() + ' · ' : '') + (latest.games ? latest.games + ' games' : SRCN[latest.source]))).join('')}
    ${Array.from({ length: Math.max(0, 3 - head.length) }, (_, i) => kpi(i === 0 ? 'season stats' : i === 1 ? 'seasons logged' : 'sources', i === 0 ? '–' : i === 1 ? new Set(box.map(x => x.season)).size : new Set(a.stats.map(x => x.source)).size, i === 0 ? 'none yet' : '')).join('')}
  </div>
  <div class="dash">
    ${panel('Season stats', `${a.lvl === 'college' ? '<button class="btn sm go" type="button" data-act="pull-stats">Pull from CollegeFootballData</button>' : ''}<button class="btn sm" type="button" data-act="add-stats">Add stats</button>`, box.length ? box.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${esc([x.team, x.games ? x.games + ' games' : '', SRCN[x.source] || x.source].filter(Boolean).join(' · ').toLowerCase())}</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete this season">×</button></div><div class="sgrid">${flatStats(x.stats).map(([c, k, v]) => `<div><span>${esc(((c ? c + ' ' : '') + (STATLAB[k] || k)).toLowerCase())}</span><b>${esc(typeof v === 'number' && v % 1 ? v.toFixed(1) : v)}</b></div>`).join('')}</div>${x.notes ? `<p class="mono">${esc(x.notes)}</p>` : ''}</div>`).join('') : empty(a.lvl === 'college' ? 'No stats yet. Pull them from CollegeFootballData or add them by hand.' : 'No stats yet. Add them by hand from MaxPreps or Hudl.'), 's7')}
    ${panel('PFF grades', '<button class="btn sm" type="button" data-act="add-pff">Add grades</button>', pff.length ? pff.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${x.stats.snaps ? x.stats.snaps + ' snaps · ' : ''}typed in by staff</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete these grades">×</button></div>${hbars(Object.entries(x.stats).filter(([k, v]) => k !== 'snaps' && typeof v === 'number').map(([k, v]) => ({ label: cap(k.replace(/_/g, ' ')), value: v, color: gradeCol(v) })), { max: 100, fmt: v => v.toFixed(1) })}</div>`).join('') : empty('No grades yet. Someone with PFF access can type them in here.'), 's5')}
    ${panel('Look up', '', `<div class="links">${links.map(([n, site]) => `<a class="btn sm" href="https://www.google.com/search?q=${q}+${encodeURIComponent(site)}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}${a.film ? `<a class="btn sm go" href="${esc(a.film)}" target="_blank" rel="noopener">Film ↗</a>` : ''}</div>`, 's12')}
  </div>`;
}

function vContent() {
  const pend = MEDIA.filter(m => m.status === 'new');
  return `<div class="pagehead"><div><p class="kicker">posts, media and partner uploads</p><h1>Content <em>studio.</em></h1></div><div class="acts">${audBtn('Brief me', 'Ask Audible')}<a class="btn" href="${STUDIO_URL}">Make it in Legacy Studio</a><button class="btn go" type="button" data-act="new-post">New post</button></div></div>
  <div class="kpis k4">${kpi('waiting for review', pend.length, 'partner uploads', pend.length ? 'hot' : '')}${kpi('posts queued', QUEUE.filter(q => q.status !== 'posted').length, QUEUE.filter(q => q.status === 'scheduled').length + ' scheduled')}${kpi('posts this month', A.reduce((n, a) => n + a.posts.filter(p => offset(p.posted_on) >= -30).length, 0), 'across all athletes')}${kpi('total reach', kfmt(A.reduce((n, a) => n + (a.score?.followers || 0), 0)), '')}</div>
  <div class="dash">
    ${panel('Post queue', '', queueTable(QUEUE, true), 's7')}
    ${panel('Top posts this month', '', hbars(A.flatMap(a => a.posts.map(p => ({ ...p, a }))).filter(p => offset(p.posted_on) >= -30).sort((x, y) => ((y.likes || 0) + (y.views || 0) / 20) - ((x.likes || 0) + (x.views || 0) / 20)).slice(0, 6).map(p => ({ label: p.a.first + ' · ' + p.platform, href: '#a-' + p.a.id, value: p.likes || 0, color: 'var(--coral)' })), { fmt: v => kfmt(v) + ' likes' }), 's5')}
  </div>
  ${panel('Media library', '<span class="mono">uploads from staff and partners</span>', mediaGrid(MEDIA, true), 'mt')}`;
}
const QSTAT = { draft: 'var(--grey)', ready: 'var(--ink)', scheduled: 'var(--amber)', posted: 'var(--neon)' };
const queueTable = (list, showA) => list.length ? `<div class="scroll"><table><thead><tr><th>post</th>${showA ? '<th>athlete</th>' : ''}<th>where</th><th>when</th><th>status</th><th></th></tr></thead><tbody>${list.map(q => { const a = byId(q.athlete_id); return `<tr><td>${esc((q.caption || '').slice(0, 80))}${q.media_ids?.length ? ' <span class="mono">· ' + pl(q.media_ids.length, 'file') + '</span>' : ''}</td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td class="mono">${esc((q.platforms || []).join(', '))}</td><td class="mono">${q.scheduled_for ? stamp(q.scheduled_for) : '–'}</td><td>${st(QSTAT[q.status] || 'var(--grey)', cap(q.status))}</td><td><span class="qacts">${q.status !== 'posted' ? `<button class="btn sm" type="button" data-posted="${q.id}">Mark posted</button>` : ''}<button class="btn sm del" type="button" data-delq="${q.id}" aria-label="Delete this post">Delete</button></span></td></tr>`; }).join('')}</tbody></table></div>` : empty('Nothing queued. Start a post from an athlete\'s page or New post.');
function mediaGrid(list, showA) {
  if (!list.length) return empty('No media yet. Upload photos or video from an athlete\'s page.');
  return `<div class="mgrid">${list.map(m => { const a = byId(m.athlete_id), img = /^image\//.test(m.mime_type || ''), drv = isDrivePath(m.file_path); return `<figure class="mtile"><div class="mthumb" data-thumb="${esc(m.file_path)}" data-img="${img && !drv ? 1 : 0}">${drv ? `<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(driveThumb(drivePathId(m.file_path)))}" onerror="this.remove()"><span class="mono mdrive">google drive${img ? '' : ' · ' + esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>` : img ? '' : `<span class="mono">${esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>`}</div>
    <figcaption><b>${esc(m.caption || m.file_name || 'Upload')}</b><span class="mono">${showA && a ? esc(fullName(a).toLowerCase()) + ' · ' : ''}${esc(pname(m.uploaded_by).toLowerCase())} · ${stamp(m.created_at)}</span>
    <span class="mact">${st(m.status === 'new' ? 'var(--amber)' : m.status === 'approved' ? 'var(--neon)' : m.status === 'rejected' ? 'var(--red)' : 'var(--ink)', cap(m.status))}${m.status === 'new' && isStaff() ? `<button class="btn sm" type="button" data-mstat="approved" data-mid="${m.id}">Approve</button><button class="btn sm" type="button" data-mstat="rejected" data-mid="${m.id}">Reject</button>` : ''}<button class="btn sm" type="button" data-file="${esc(m.file_path)}">Open</button></span></figcaption></figure>`; }).join('')}</div>`;
}
async function loadThumbs() {
  const els = [...document.querySelectorAll('[data-thumb][data-img="1"]')]; if (!els.length) return;
  const r = await sb.storage.from('athlete-files').createSignedUrls(els.map(e => e.dataset.thumb), 3600);
  (r.data || []).forEach((x, i) => { if (x.signedUrl) { const im = new Image(); im.alt = ''; im.loading = 'lazy'; im.src = x.signedUrl; els[i].appendChild(im); } });
}

function vTasks() {
  const people = [...teamList(), ...WAITING.map(w => ({ id: 'w:' + w.id, name: w.full_name.split(/\s+/)[0] }))];
  const chips = [['mine', 'Mine'], ['all', 'Everyone'], ...people.map(p => [p.id, p.name]), ['done', 'Done']].map(([k, t]) =>
    `<button class="chip${tfilter === k ? ' on' : ''}" data-tf="${esc(k)}" type="button">${esc(t)}</button>`).join('');
  let list = TASKS.filter(t => tfilter === 'done' ? t.done : !t.done);
  if (tfilter === 'mine') list = list.filter(t => t.whoAll.includes(me.id)); else if (PEOPLE[tfilter] || waitOf(tfilter)) list = list.filter(t => t.whoAll.includes(tfilter));
  const groups = [['Overdue', list.filter(t => !t.done && t.due != null && t.due < 0)], ['Today', list.filter(t => !t.done && t.due === 0)], ['This week', list.filter(t => !t.done && t.due > 0 && t.due <= 7)], ['Later', list.filter(t => !t.done && (t.due == null || t.due > 7))], ['Finished', list.filter(t => t.done)]].filter(g => g[1].length);
  const open = TASKS.filter(t => !t.done), late = open.filter(t => t.due != null && t.due < 0).length;
  return `<div class="pagehead"><div><p class="kicker">${open.length} open across the team · <span style="color:${late ? 'var(--red)' : 'inherit'}">${late} overdue</span></p><h1>Tasks.</h1></div><div class="acts">${audBtn('What\'s overdue?', 'What\'s overdue?')}<button class="btn go" type="button" data-act="add-task">New task</button></div></div>
  <div class="dash">${panel('Open by person', '', hbars(people.map(p => ({ label: p.name, value: open.filter(t => t.whoAll.includes(p.id)).length, color: open.some(t => t.whoAll.includes(p.id) && t.due != null && t.due < 0) ? 'var(--red)' : 'var(--ink)' }))), 's6')}${panel('Due over the next 7 days', '', cols(Array.from({ length: 7 }, (_, i) => ({ label: i === 0 ? 'today' : WK[D(i).getDay()].toLowerCase(), value: open.filter(t => t.due === i).length, hi: i === 0 }))), 's6')}</div>
  <div class="chips mt">${chips}</div>
  <div class="dash">${groups.map(([g, l]) => panel(g === 'Overdue' ? '<span style="color:var(--red)">Overdue</span>' : g, `<span class="mono">${l.length}</span>`, l.sort((a, b) => (a.due ?? 999) - (b.due ?? 999)).map(t => taskRow(t)).join(''), 's12')).join('') || empty('No tasks here.')}</div>`;
}

const KLABEL = { task: 'team tasks', portal: 'portal window', visit: 'college visit', game: 'game', deal: 'deal ends', birthday: 'birthday', meeting: 'meeting', prospect: 'prospect follow-up', other: 'other' };
function vCalendar() {
  const types = Object.keys(KLABEL);
  if (!calTypes) calTypes = new Set(types);
  const base = today(); base.setDate(1); base.setMonth(base.getMonth() + calMonth);
  const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  if (!calSeenTask) { calTypes.add('task'); calSeenTask = true; }
  const mine = TASKS.filter(t => !t.done && t.due != null).map(t => ({ t: t.t, k: 'task', kind: 'task', d: t.due, a: t.a, task: t.id }));
  const ev = [...KEYDATES, ...mine].filter(k => k.d != null && calTypes.has(k.k));
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<div class="cd off"></div>');
  for (let dd = 1; dd <= days; dd++) {
    const off = Math.round((new Date(y, m, dd) - today()) / 864e5);
    const list = ev.filter(k => k.d === off || (k.kind === 'portal_window' && k.end != null && off > k.d && off <= k.end));
    cells.push(`<div class="cd${off === 0 ? ' now' : ''}${off < 0 ? ' past' : ''}"><span class="cn">${dd}</span>${list.slice(0, 3).map(k => `<a class="ce" ${k.task ? `href="javascript:void 0" data-etask="${k.task}"` : k.a ? `href="#a-${k.a}"` : ''} style="--c:${KCOL[k.k] || 'var(--grey)'}" title="${esc(k.t)}">${esc(k.t)}</a>`).join('')}${list.length > 3 ? `<span class="mono">+${list.length - 3} more</span>` : ''}</div>`);
  }
  const up = ev.filter(k => k.d >= 0).sort((a, b) => a.d - b.d).slice(0, 14);
  return `<div class="pagehead"><div><p class="kicker">team tasks, games, visits, portal windows, birthdays, deals and follow-ups</p><h1>The <em>calendar.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'What\'s this week?')}<button class="btn go" type="button" data-act="add-date">Add event</button></div></div>
  <div class="chips">${types.map(t => `<button class="chip${calTypes.has(t) ? ' on' : ''}" data-ctype="${t}" type="button"><span class="dot" style="background:${KCOL[t]};margin-right:6px"></span>${KLABEL[t]}</button>`).join('')}</div>
  <div class="dash">
    ${panel(`${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m]} <em>${y}</em>`, '<button class="btn sm" type="button" data-cal="-1">←</button><button class="btn sm" type="button" data-cal="0">Today</button><button class="btn sm" type="button" data-cal="1">→</button>', `<div class="cal"><div class="cw">${WK.map(w => `<span>${w.toLowerCase()}</span>`).join('')}</div><div class="cg">${cells.join('')}</div></div>`, 's8')}
    ${panel('Coming up', '', up.map(k => `<div class="row"><span class="dot" style="background:${KCOL[k.k] || 'var(--grey)'}"></span><div><p>${k.task ? `<a href="javascript:void 0" data-etask="${k.task}">${esc(k.t)}</a>` : k.a ? `<a href="#a-${k.a}">${esc(k.t)}</a>` : esc(k.t)}</p><small>${esc(KLABEL[k.k] || k.k)} · ${fmt(k.d).toLowerCase()}</small></div><span class="due">${rel(k.d).toLowerCase()}${k.id ? edBtn('data-ekd', k.id, 'Edit date: ' + k.t) : ''}</span></div>`).join('') || empty('Nothing coming up.'), 's4')}
  </div>
  ${!canPrivate() ? '<p class="mono mt">birthdays show for people who can see private details.</p>' : ''}`;
}

function vTeam() {
  const isCR = p => p.role === 'pending' && p.signup_app === 'cutroom';
  const isAthSignup = p => p.role === 'pending' && p.signup_app === 'athlete';
  const crs = Object.values(PEOPLE).filter(isCR), people = Object.values(PEOPLE).filter(p => (!isCR(p) || SHOWCR.has(p.id)) && !isAthSignup(p)), ad = isAdmin(), sample = A.some(a => a.sample);
  const pend = people.filter(p => p.role === 'pending' && !isCR(p));
  const roles = ['admin', 'agent', 'intern', 'partner', 'pending'];
  return `<div class="pagehead"><div><p class="kicker">${pl(people.length, 'person', 'people')} · new sign-ups wait here until an admin approves them</p><h1>The <em>team.</em></h1></div><div class="acts">${ad && sample ? '<button class="btn" type="button" data-act="clear-sample">Clear sample data</button>' : ''}</div></div>
  ${pend.length ? `<div class="notice">${pl(pend.length, 'person', 'people')} waiting for approval: ${pend.map(p => esc(p.full_name)).join(', ')}. ${ad ? 'Pick a role below to let them in.' : 'An admin can approve them.'}</div>` : ''}
  ${panel('People and access', '<span class="mono">partners are outside agencies, like photographers. they can only upload media for athletes you assign.</span>', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>email</th><th>role</th><th>deal amounts</th><th>private details</th><th>partner for</th>${ad ? '<th></th>' : ''}</tr></thead><tbody>
  ${people.map(p => `<tr><td><div class="nm">${esc(p.full_name)}${p.id === me.id ? ' <span class="mono">you</span>' : ''}${isCR(p) ? ' <span class="tag">cutroom sign-up</span>' : ''}</div></td><td style="color:var(--mute)">${esc(p.email)}</td>
    <td>${ad ? `<select data-role="${p.id}" aria-label="Role for ${esc(p.full_name)}">${roles.map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${cap(r)}</option>`).join('')}</select>` : cap(p.role)}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_finances" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_finances ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Deal amounts">` : (p.role === 'admin' || p.can_view_finances ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_private" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_private ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Private details">` : (p.role === 'admin' || p.can_view_private ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${p.role === 'partner' ? `${PARTNERS.filter(x => x.profile_id === p.id).map(x => esc(byId(x.athlete_id) ? fullName(byId(x.athlete_id)) : '')).join(', ') || '<span class="mono">none</span>'}${ad ? ` <button class="btn sm" type="button" data-assign="${p.id}">Assign</button>` : ''}` : '<span class="mono">–</span>'}</td>${ad ? `<td>${p.id !== me.id ? `<button class="btn sm del" type="button" data-rmuser="${p.id}" aria-label="Remove ${esc(p.full_name)}">Remove</button>` : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>`)}
  ${crs.length && ad ? panel('Cutroom sign-ups', '', `<p class="mono">${pl(crs.length, 'person', 'people')} signed up for Cutroom, not Legacy ARM. Approve them in Cutroom. They stay out of the team list so nobody joins Legacy by mistake.</p>${crs.map(p => `<div class="kv"><span><b>${esc(p.full_name)}</b> <span class="mono">${esc(p.email)}</span></span><span>${SHOWCR.has(p.id) ? '<span class="mono">shown in the team list</span>' : `<button class="btn sm" type="button" data-showcr="${p.id}">They work with us</button>`}</span></div>`).join('')}`, 'mt') : ''}
  ${panel('Client lists', ad ? '<button class="btn sm" type="button" data-act="new-list">New list</button>' : '', (BOOKS.length ? BOOKS.map(b => { const mem = BMEM.filter(m => m.book_id === b.id).map(m => PEOPLE[m.user_id]).filter(Boolean), out = Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role) && !mem.includes(p)); return `<div class="kv blist"><span><b>${esc(b.name)}</b> <span class="mono">${pl(A.filter(x => (x.books || []).includes(b.id)).length, 'athlete')} you can see</span></span><span class="chipline">${mem.map(p => `<span class="pchip">${esc(p.full_name || p.name)}${ad ? `<button type="button" data-bmdel="${p.id}" data-bid="${b.id}" aria-label="Take ${esc(p.full_name)} off ${esc(b.name)}">×</button>` : ''}</span>`).join('')}${ad && out.length ? `<select data-bmadd="${b.id}" aria-label="Add someone to ${esc(b.name)}"><option value="">Add person</option>${out.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select>` : ''}</span></div>`; }).join('') : empty('No lists yet.')) + '<p class="lede" style="margin:12px 0 0">Everyone sees the athletes on the lists they\'re on, plus athletes shared with them one by one. Tasks marked for everyone show to the whole team.</p>', 'mt')}
  ${panel('Assistants and integrations', '', `<div class="kv"><span>Audible (in-app assistant)</span><span>on · AI answers from your Legacy ARM data (free Gemini)</span></div><div class="kv"><span>Sprout Social (social stats and posting)</span><span>needs your Sprout account</span></div><div class="kv"><span>DocuSign (e-signatures)</span><span>needs your DocuSign account</span></div><div class="kv"><span>Mr. Malloy's assistant and Claude</span><span>add updates and tasks with add_update and add_task</span></div>`, 'mt')}`;
}

/* ---------------- athlete 360 ---------------- */
function journey(a) {
  const n = (cls, label, title, small, c) => `<div class="node ${cls}"><div class="mono"><span class="dot${c === 'ring' ? ' ring' : ''}" style="background:${c === 'ring' ? 'var(--grey)' : c}"></span>${label}</div><b>${esc(title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div>`;
  const nodes = [];
  if (a.lvl === 'college') {
    const p = a.portal || { stage: 'considering' }, sk = p.stage;
    nodes.push(n(sk === 'considering' ? 'now' : 'done', 'from', a.school || 'Current school', a.elig != null ? yrs(a.elig) + ' left' : '', 'var(--grey)'));
    nodes.push(n(sk === 'considering' ? 'next' : sk === 'entered' ? 'now' : 'done', 'portal', sk === 'considering' ? 'Not entered' : 'Entered', p.entered != null ? fmt(p.entered).toLowerCase() : (sk === 'considering' ? 'deciding' : ''), sk === 'considering' ? 'ring' : 'var(--ink)'));
    const vis = a.schools.filter(x => x.s !== 'committed' && x.s !== 'signed').sort((x, y) => (isVisit(y.s) - isVisit(x.s)) || ((x.d ?? 999) - (y.d ?? 999))).slice(0, 3);
    const upcoming = vis.find(x => isVisit(x.s) && x.d != null && x.d >= 0);
    vis.forEach(x => nodes.push(n(sk === 'visiting' && x === upcoming ? 'now' : (x.d != null && x.d >= 0) || !isVisit(x.s) ? 'next' : 'done', (RSTAGE[x.s] || x.s).toLowerCase(), x.n, x.d != null ? fmt(x.d).toLowerCase() : x.coach.toLowerCase(), RCOL[x.s] || 'var(--grey)')));
    nodes.push(n(sk === 'committed' ? 'now' : 'next', 'commit', p.committed || 'Undecided', sk === 'committed' ? (p.posted ? 'announced' : 'announcement to post') : 'next school', sk === 'committed' ? 'var(--lime)' : 'ring'));
  } else {
    const off = a.schools.filter(x => x.s === 'offer').length, top = a.schools.find(x => x.s === 'committed' || x.s === 'signed');
    nodes.push(n(off ? 'done' : 'now', 'prospect', a.school || 'High school', a.cls ? 'class of ' + a.cls : '', 'var(--grey)'));
    nodes.push(n(top ? 'done' : off ? 'now' : 'next', 'offers', pl(off, 'offer'), a.schools.filter(x => x.s === 'offer').map(x => x.n).slice(0, 2).join(', ').toLowerCase(), 'var(--ink)'));
    a.schools.filter(x => isVisit(x.s)).slice(0, 2).forEach(x => nodes.push(n(x.d != null && x.d >= 0 ? 'next' : 'done', 'visit', x.n, x.d != null ? fmt(x.d).toLowerCase() : '', 'var(--amber)')));
    nodes.push(n(top ? 'now' : 'next', 'commit', top ? top.n : 'Undecided', top ? 'committed' : '', top ? 'var(--neon)' : 'ring'));
  }
  return `<div class="flow">${nodes.map((x, i) => (i ? `<span class="wire${/node next/.test(x) ? ' dash' : ''}"></span>` : '') + x).join('')}</div>`;
}
const FITLAB = { roster: 'Roster opportunity', development: 'Development', recruiting: 'Recruiting interest', priorities: 'Athlete priorities', scheme: 'Scheme fit', archetype: 'Archetype need', academic: 'Academics', geo: 'Distance', depth_need: 'Depth chart need', playing_time: 'Playing time', academics: 'Academics', nil_market: 'NIL market', distance: 'Distance from home' };
const pfLink = (a, h) => PF_URL + '#' + h;
function fitReport(a) {
  if (!a.fit.length) return empty('No ProgramFit report yet. Run ProgramFit, or add scores with "Add fit".');
  const keys = Object.keys(FITLAB).filter(k => a.fit.some(f => f.scores?.[k] != null)).slice(0, 7);
  return `<div class="scroll"><table class="fit"><thead><tr><th>school</th><th>overall</th>${keys.map(k => `<th>${FITLAB[k].toLowerCase()}</th>`).join('')}</tr></thead><tbody>${a.fit.map(f => `<tr><td><div class="nm">${esc(f.n)}</div>${f.src === 'programfit' && f.note ? `<small class="mono">${esc(f.note.toLowerCase())}</small>` : ''}</td><td><span class="score${f.overall >= 85 ? ' hi' : ''}">${f.overall ?? '–'}</span></td>${keys.map(k => { const v = f.scores?.[k]; return `<td>${v != null ? `<div class="fbar"><i style="width:${v}%;background:${v >= 85 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : 'var(--amber)'}"></i></div><span class="mono">${v}</span>` : '<span class="mono">–</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function pfPanel(a) {
  const open = a.pf ? `<a class="btn sm go" href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a>` : '';
  const run = `<a class="btn sm${a.pf ? '' : ' go'}" href="${pfLink(a, 'legacy=' + a.id)}">${a.pf ? 'Run again' : 'Run ProgramFit'}</a>`;
  return panel('ProgramFit', open + run, `<p class="hsmsg">${a.pf ? 'Last run ' + esc(stamp(a.pf.sum?.runAt || a.pf.at)) + '. The full report lives in ProgramFit, so you can weigh it against what you know.' : 'No ProgramFit run yet for ' + esc(a.first) + '.'}</p>`, 's7');
}
function matchList(a) {
  const ms = matches(a).slice(0, 6);
  if (!ms.length) return empty('Add staff intel on schools, or schools in play, to get matches.');
  return ms.map((m, i) => `<div class="match"><span class="rank">${i + 1}</span><div><p><b>${esc(m.n)}</b> ${m.inPlay ? '<span class="tag">in play</span>' : ''}</p><small>${esc(m.why.join(' · '))}</small>
    <div class="mbreak"><span style="width:${.6 * m.rel}%;background:var(--lime)" title="Staff relationship"></span><span style="width:${.3 * m.need}%;background:var(--amber)" title="Position need"></span><span style="width:${.1 * m.money}%;background:var(--blue)" title="NIL budget"></span></div></div>
    <span class="mscore">${m.total}</span><span class="macts">${m.inPlay ? '' : `<button class="btn sm" type="button" data-addschool="${m.sid}">Add</button>`}<button class="btn sm" type="button" data-intel="${m.sid}">Intel</button></span></div>`).join('') +
    `<div class="legend" style="margin-top:12px"><span><span class="dot" style="background:var(--lime)"></span>staff relationship 60%</span><span><span class="dot" style="background:var(--amber)"></span>position need 30%</span><span><span class="dot" style="background:var(--blue)"></span>NIL budget 10%</span></div>`;
}
function socialBlock(a) {
  const s = a.score;
  const months = []; const t = today();
  for (let i = 5; i >= 0; i--) { const d = new Date(t); d.setDate(d.getDate() - i * 30); months.push(d); }
  const pts = months.map(d => ({ x: MON[d.getMonth()].toLowerCase(), y: a.social.reduce((n, acc) => { const ss = acc.snaps.filter(x => new Date(x.taken_on) <= new Date(d.getTime() + 864e5)); return n + (ss.length ? ss[ss.length - 1].followers : 0); }, 0) }));
  return `<div class="kpis k4 inner">${kpi('social score', s ? s.score : '–', 'engagement, growth and reach', 'hot')}${kpi('followers', s ? kfmt(s.followers) : '–', a.social.length + ' accounts')}${kpi('30-day growth', s ? (s.growth * 100).toFixed(1) + '%' : '–', '', s && s.growth < 0.01 ? 'bad' : '')}${kpi('engagement', s ? s.eng.toFixed(1) + '%' : '–', 'average rate')}</div>
  <div class="dash">${panel('Followers', '<span class="mono">all accounts · 6 months</span>', lineChart(pts), 's7')}
  ${panel('Accounts', '<button class="btn sm" type="button" data-act="add-social">Add</button>', a.social.length ? `<table><thead><tr><th>platform</th><th>handle</th><th>followers</th><th>eng.</th></tr></thead><tbody>${a.social.map(x => `<tr><td>${esc(PLAT[x.platform] || cap(x.platform))}</td><td class="mono">${esc(x.handle)}</td><td>${kfmt(x.followers)} ${spark(x.snaps.map(y => y.followers))}</td><td class="mono">${x.eng != null ? x.eng + '%' : '–'}</td></tr>`).join('')}</tbody></table>` : empty('No accounts yet.'), 's5')}</div>`;
}
function feed(a) {
  return a.posts.length ? a.posts.slice(0, 8).map(p => `<div class="row"><span class="dot" style="background:var(--coral)"></span><div><p>${esc(p.caption || '(no caption)')}</p><small>${esc(p.platform)} · ${fmt(offset(p.posted_on)).toLowerCase()}${p.likes != null ? ' · ' + kfmt(p.likes) + ' likes' : ''}${p.comments != null ? ' · ' + kfmt(p.comments) + ' comments' : ''}${p.views != null ? ' · ' + kfmt(p.views) + ' views' : ''}</small></div><span></span></div>`).join('') : empty('No posts logged yet.');
}
function contactHistory(a) {
  const list = UPDATES.filter(u => u.a === a.id && u.cat === 'contact');
  const last30 = list.filter(u => u.h <= 720).length;
  const gaps = list.slice(0, -1).map((u, i) => (new Date(u.at) - new Date(list[i + 1].at)) / 864e5);
  const avg = gaps.length ? Math.round(gaps.reduce((x, y) => x + y, 0) / gaps.length) : null;
  const meth = [...new Set(list.map(u => u.method || 'other'))];
  return `<div class="kpis k4 inner">${kpi('last contact', contactTxt(a), 'goal: every ' + a.every + ' days', quiet(a) ? 'bad' : 'hot')}${kpi('contacts in 30 days', last30, '')}${kpi('average gap', avg != null ? avg + 'd' : '–', 'between contacts')}${kpi('total logged', list.length, meth.join(', '))}</div>
  <div class="dash">${panel('Contact history', '<button class="btn sm go" type="button" data-act="log-contact">Log contact</button>', list.length ? `<div class="timeline">${list.map(u => `<div class="tl"><span class="tlm">${esc(METH[u.method] || u.method || 'note')}</span><div><p>${esc(u.text)}</p><small>${esc(pname(u.who).toLowerCase())} · ${stamp(u.at)}</small></div></div>`).join('')}</div>` : empty('No contacts logged yet.'), 's8')}
  ${panel('By method', '', hbars(meth.map(mm => ({ label: cap(METH[mm] || mm), value: list.filter(u => (u.method || 'other') === mm).length, color: 'var(--blue)' }))), 's4')}</div>`;
}

function portalOfferTable(a, offers) {
 if (!offers.length) return empty('No offers tracked yet. Add the first school offer to build this athlete\'s transfer comparison.');
 const sorted = [...offers].sort((x, y) => (y.nil_value_cents || 0) - (x.nil_value_cents || 0));
 const hats = sorted.map(o => {
   const school = SCHOOLS.find(x => x.id === o.school_id);
   const name = school?.name || 'Unknown school';
   const initials = name.split(/\\s+/).filter(Boolean).slice(0, 3).map(x => x[0]).join('').toUpperCase();
   const primary = isHex(school?.color_primary) ? school.color_primary : '#243b67';
   const secondary = isHex(school?.color_secondary) ? school.color_secondary : '#ffffff';
   return `<button type="button" class="offer-hat${selectedPortalOffer === o.id ? ' selected' : ''}" data-offer-hat="${o.id}" aria-pressed="${selectedPortalOffer === o.id}" aria-label="View ${esc(name)} offer details">
     <span class="hat-art" style="--hat-color:${primary};--hat-trim:${secondary}"><span class="hat-crown"></span><span class="hat-mark">${esc(initials)}</span><span class="hat-brim"></span></span>
     <span class="hat-school">${esc(name)}</span>
   </button>`;
 }).join('');
 const selected = sorted.find(o => o.id === selectedPortalOffer);
 const school = selected && SCHOOLS.find(x => x.id === selected.school_id);
 const detail = selected ? `<div class="offer-hat-detail">
   <div><span class="mono">Competition level</span><b>${esc(selected.competition_level || '–')}</b></div>
   <div><span class="mono">NIL value</span><b>${!canMoney() ? 'Restricted' : selected.nil_value_cents != null ? money(selected.nil_value_cents / 100) : 'Not disclosed'}</b></div>
   <div><span class="mono">Scholarship</span><b>${esc(selected.scholarship_status || 'Unknown')}</b></div>
   <div><span class="mono">Expected role</span><b>${esc(selected.expected_role || 'Undetermined')}</b></div>
   <div><span class="mono">Offer status</span><b>${esc(selected.offer_status || 'Active')}</b></div>
   <div><span class="mono">Offer date</span><b>${selected.offer_date ? new Date(selected.offer_date + 'T00:00:00').toLocaleDateString() : 'Not recorded'}</b></div>
   ${selected.coach_name ? `<div><span class="mono">Coach</span><b>${esc(selected.coach_name)}</b></div>` : ''}
   ${selected.notes ? `<p>${esc(selected.notes)}</p>` : ''}
   <div class="offer-hat-actions">${edBtn('data-eoffer', selected.id, 'Edit offer')} <button class="link" type="button" data-offer-follow="${selected.id}">Create follow-up task</button></div>
 </div>` : '<p class="hint">Select a school hat to view its offer details.</p>';
 return `<div class="offer-hats">${hats}</div>${detail}`;
}
function portalOfferForm(a, offer) {
 const r=offer||{};
 openForm((offer?'Edit offer · ':'Add offer · ')+fullName(a),[
 {id:'school',label:'School',req:true,value:SCHOOLS.find(s=>s.id===r.school_id)?.name||'',list:SCHOOLS.filter(s=>s.kind==='college').map(s=>s.name)},
 {id:'level',label:'Competition level',type:'select',value:r.competition_level||'FBS',options:['Power Four','Group of Six','FBS','FCS','Division II','Division III','NAIA','JUCO','Other'].map(x=>[x,x])},
 ...(canMoney()?[{id:'nil',label:'NIL offer value ($)',type:'number',value:r.nil_value_cents!=null?r.nil_value_cents/100:''}]:[]),
 {id:'role',label:'Expected playing role',type:'select',value:r.expected_role||'Undetermined',options:['Starter','Immediate rotation','Rotation','Backup','Developmental','Redshirt','Undetermined'].map(x=>[x,x])},
 {id:'scholarship',label:'Scholarship',type:'select',value:r.scholarship_status||'Unknown',options:['Full scholarship','Partial scholarship','Walk-on','Preferred walk-on','Unknown'].map(x=>[x,x])},
 {id:'status',label:'Offer status',type:'select',value:r.offer_status||'Active',options:['Active','Verbal','Visit scheduled','Negotiating','Accepted','Declined','Withdrawn'].map(x=>[x,x])},
 {id:'date',label:'Offer date',type:'date',value:r.offer_date||''},{id:'coach',label:'Coach / recruiting contact',value:r.coach_name||''},{id:'contact',label:'Coach contact details',value:r.coach_contact||''},{id:'notes',label:'Notes',type:'textarea',value:r.notes||''}
 ],async v=>{const sid=await schoolId(v.school,'college');const row={athlete_id:a.id,school_id:sid,competition_level:v.level,expected_role:v.role,scholarship_status:v.scholarship,offer_status:v.status,offer_date:v.date||null,coach_name:v.coach||null,coach_contact:v.contact||null,notes:v.notes||null,created_by:me.id};
 const saved=throwIf(offer?await sb.from('portal_offers').update(row).eq('id',offer.id).select('id').single():await sb.from('portal_offers').upsert(row,{onConflict:'athlete_id,school_id'}).select('id').single());
 if(canMoney() && v.nil!=='') throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:Math.round(Number(v.nil)*100),updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 else if(canMoney()) throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:null,updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 throwIf(await sb.from('updates').insert({athlete_id:a.id,author_id:me.id,source:'manual',category:'recruiting',body:(offer?'Updated':'Added')+' transfer offer: '+v.school+' · '+v.status+'.'}));
 await refresh(offer?'Offer updated':'Offer saved');},'Save',offer&&isAdmin()?delBtn('Delete offer','Delete this offer?','This school offer will be removed from the athlete\'s transfer comparison.','Yes, delete offer',async()=>{throwIf(await sb.from('portal_offers').delete().eq('id',offer.id));await refresh('Offer deleted');}):null);
}

async function vAthlete(a) {
  const m = canMoney(), tasks = TASKS.filter(t => t.a === a.id && !t.done), ups = UPDATES.filter(u => u.a === a.id), offers = PORTAL_OFFERS.filter(o => o.athlete_id === a.id);
  let priv = null;
  if (canPrivate() && ptab === 'overview') { const r = await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle(); priv = r.data || {}; }
  const pv = priv ? [['Date of birth', priv.date_of_birth], ['Phone', priv.phone], ['Email', priv.email], ['Address', priv.home_address], ['Guardian', priv.guardian_name], ['Guardian phone', priv.guardian_phone], ['Guardian email', priv.guardian_email], ['GPA', priv.gpa]].filter(x => x[1]) : [];
  const s = a.lvl === 'college' ? stageOf(a.portal?.stage || 'considering') : null;
  const topM = matches(a)[0];
  const kcs = CONTRACTS.filter(k => k.athlete_id === a.id), med = MEDIA.filter(x => x.athlete_id === a.id), q = QUEUE.filter(x => x.athlete_id === a.id);
  MOVES = [];
  const tabs = [['overview', 'Overview'], ['stats', 'Stats & grades'], ['fit', 'Recruiting & fit'], ['social', 'Social & content'], ['contracts', 'Contract vault'], ['contact', 'Contact history']];
  let body = '';
  if (ptab === 'fit') body = `<div class="dash">
      ${a.lvl === 'college' ? panel('Transfer portal offers', `<button class="btn sm go" type="button" data-act="add-portal-offer">Add offer</button>`, portalOfferTable(a, offers), 's12') : ''}
      ${panel('Recommended schools', '<span class="mono">staff intel + schools in play</span>', matchList(a), 's7')}
      ${panel(a.lvl === 'hs' ? 'Offers & visits' : 'Schools in play', '<button class="btn sm" type="button" data-act="add-school">Add school</button>', schoolTable(a), 's5')}
      ${pfPanel(a)}</div>`;
  else if (ptab === 'social') body = socialBlock(a) + `<div class="dash mt">
      ${panel('Feed', '<button class="btn sm" type="button" data-act="add-post-log">Log post</button>', feed(a), 's5')}
      ${panel('Post queue', '<button class="btn sm go" type="button" data-act="new-post-a">New post</button>', queueTable(q, false), 's7')}
      ${panel('Media', '<button class="btn sm" type="button" data-act="drive-media">From Google Drive</button><button class="btn sm" type="button" data-act="upload-media">Upload</button>', mediaGrid(med, false), 's12')}</div>`;
  else if (ptab === 'contracts') body = athleteVault(a);
  else if (ptab === 'stats') body = statsTab(a);
  else if (ptab === 'contact') body = contactHistory(a);
  else body = `<div class="kpis k4 inner">
      ${kpi('top match', topM ? esc(topM.n) : '–', topM ? 'score ' + topM.total : 'no data yet', 'hot')}
      ${kpi('social score', a.score ? a.score.score : '–', a.score ? kfmt(a.score.followers) + ' followers' : 'no accounts')}
      ${kpi(s ? 'days in portal' : 'offers', s ? (a.portal?.entered != null ? -a.portal.entered : '–') : a.schools.filter(x => x.s === 'offer').length, s ? s.t.toLowerCase() : '')}
      ${kpi('last contact', contactTxt(a), 'every ' + a.every + ' days', quiet(a) ? 'bad' : '')}</div>
    <div class="dash">
      ${panel(a.lvl === 'hs' ? 'Recruiting <em>journey</em>' : 'Portal <em>journey</em>', s ? `<label class="mono" for="move">move to</label><select id="move" class="sm">${STAGES.map(x => `<option value="${x.k}"${x.k === s.k ? ' selected' : ''}>${x.t}</option>`).join('')}</select>${s.k === 'committed' ? ` <label class="st mono"><input type="checkbox" id="posted" class="cb" ${a.portal?.posted ? 'checked' : ''}> announced</label>` : ''}` : '', journey(a), 's12')}
      ${panel('Next <em>moves</em>', '', movesList(moves(a), 7), 's7')}
      ${panel('Activity', '<span class="mono"><span class="pulse"></span>live</span>', `<div class="logwrap">${ups.slice(0, 8).map(u => logRow(u, false)).join('') || empty('Nothing logged yet.')}</div>`, 's5 flush')}
      ${panel('Open tasks', `<span class="mono">${tasks.length}</span>`, tasks.map(t => taskRow(t, false)).join('') || empty('Nothing open.'), 's4')}
      ${panel('Contacts', '<button class="btn sm" type="button" data-act="add-contact">Add</button>', a.contacts.map(c => `<div class="kv"><span>${esc(c.n)} <span class="mono">· ${esc(c.r.toLowerCase())}</span></span><span class="tapcol">${phoneLinks(c.ph)}${emailLink(c.em)}${!c.ph && !c.em ? '–' : ''}</span></div>`).join('') || empty('No contacts yet.'), 's4')}
      ${headshotPanel(a)}
      ${sharePanel(a)}
      ${panel('Private details', priv ? '<button class="btn sm" type="button" data-act="edit-private">Edit</button>' : '', priv ? (pv.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${/phone/i.test(k) ? phoneLinks(v) : /email/i.test(k) ? emailLink(v) : esc(v)}</span></div>`).join('') || empty('Nothing saved yet.')) : `<div class="lock">${lockIcon()}Hidden for your role.</div>`, 's4')}
    </div>`;
  return `<a class="back" href="${a.lvl === 'hs' ? '#recruiting' : '#portal'}">← ${a.lvl === 'hs' ? 'recruiting' : 'portal board'}</a>
  <section class="ahead">${a.num ? `<span class="num" aria-hidden="true">${esc(a.num)}</span>` : ''}
    <div class="ahero"><button class="photo" type="button" data-act="upload-photo" title="${a.photo ? 'Change photo' : 'Add a photo'}">${AV(a, 'xl')}<span class="plab">${a.photo ? 'Change photo' : 'Add photo'}</span></button><div><p class="kicker">athlete 360 · ${esc([a.lvl === 'hs' ? 'high school' : a.lvl, a.pos.toLowerCase(), a.num ? '#' + a.num : ''].filter(Boolean).join(' · '))}${a.minor ? ' · <span style="color:var(--amber)">minor</span>' : ''}${a.sample ? ' · sample' : ''}</p>
      <h1>${esc(a.first)} <em>${esc(a.last)}</em></h1>
      <div class="facts">
        <div>${a.lvl === 'hs' ? 'high school' : 'school'}<b>${esc(a.school) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'class' : 'eligibility'}<b>${a.lvl === 'hs' ? (a.cls || '–') : a.elig != null ? yrs(a.elig) + ' left' : '–'}</b></div>
        ${a.ht ? `<div>size<b>${esc(a.ht)}${a.wt ? ', ' + a.wt : ''}</b></div>` : ''}
        ${a.home ? `<div>hometown<b>${esc(a.home)}</b></div>` : ''}
        ${RSTAT[a.lvl] ? `<div>status<b>${rstatCell(a)}</b></div>` : ''}
        ${s ? `<div>portal<b>${stage(s.k)}</b></div>` : ''}
      </div></div></div>
    <div class="acts"><button class="btn go" type="button" data-act="add-update">Add update</button><button class="btn" type="button" data-act="log-contact">Log contact</button><a class="btn" href="${pfLink(a, a.pf ? 'results:' + encodeURIComponent(a.pf.id) : 'legacy=' + a.id)}">${a.pf ? 'ProgramFit report' : 'Run ProgramFit'}</a><button class="btn" type="button" data-act="add-task-a">Add task</button><button class="btn audbtn" type="button" data-act="audible-a">${BOT(18)}Ask Audible</button><button class="btn" type="button" data-act="edit-athlete">Edit</button></div>
  </section>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" class="${ptab === k ? 'on' : ''}" data-tab="${k}" aria-selected="${ptab === k}">${t}${k === 'contracts' && m && kcs.length ? `<i>${kcs.length}</i>` : k === 'social' && med.filter(x => x.status === 'new').length ? `<i>${med.filter(x => x.status === 'new').length}</i>` : ''}</button>`).join('')}</div>
  ${body}`;
}

/* ---------------- partner and pending screens ---------------- */
function vPartner() {
  const mine = PARTNERS.filter(x => x.profile_id === me.id).map(x => A.find(a => a.id === x.athlete_id)).filter(Boolean);
  return `<div class="pagehead"><div><p class="kicker">partner upload portal</p><h1>Hi, <em>${esc(me.full_name.split(' ')[0])}.</em></h1><p class="sub">Upload photos and video for the athletes Legacy has assigned to you. The team reviews each upload.</p></div></div>
  <div class="dash">${mine.map(a => panel(esc(fullName(a)), `<button class="btn sm go" type="button" data-pupload="${a.id}">Upload</button>`, mediaGrid(MEDIA.filter(m => m.athlete_id === a.id), false), 's6')).join('') || empty('No athletes assigned yet. Legacy will assign you once they\'re ready.')}</div>`;
}
function pendingView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><p class="kicker"><span class="pulse"></span>account created</p><h1>Almost <em>in.</em></h1><p>Your account is waiting for an admin at Legacy to approve it. Ask Mr. Malloy or Avy to set your role on the Team page, then refresh.</p></div><span></span></section>
  <form onsubmit="return false"><h2>${esc(me.full_name)}</h2><p class="mono">${esc(me.email || '')}</p><button class="btn" type="button" id="refreshme">Check again</button><button class="link" type="button" id="signout2">Sign out</button></form></div>`;
  $('refreshme').onclick = () => start(session);
  $('signout2').onclick = () => sb.auth.signOut();
}

/* ---------------- Audible: the in-app assistant ---------------- */
let CHAT = [];
function audibleAnswer(raw) {
  const q = raw.toLowerCase().trim(), out = [];
  const a = A.find(x => q.includes(x.first.toLowerCase()) || q.includes(x.last.toLowerCase()));
  const link = x => `<a href="#a-${x.id}">${esc(fullName(x))}</a>`;
  if (/^(help|what can you do|\?)$/.test(q)) return 'I read everything in Legacy ARM. Try: <b>brief me</b>, <b>who needs a check-in</b>, <b>best schools for Marcus</b>, <b>tell me about Jalen</b>, <b>what\'s overdue</b>, <b>deals ending</b>, <b>prospects</b>, <b>what\'s this week</b>, or start with <b>log</b> to file a quick update.';
  if (/^log |^note |^update /.test(q)) { setTimeout(() => { closeAudible(); openLog(raw.replace(/^(log|note|update)\s+/i, '')); readNote(); }, 50); return 'Opening a quick update with that note so you can check it before it files.'; }
  if (a && /(programfit|program fit|run)/.test(q)) return a.pf ? `<a href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a> (last run ${stamp(a.pf.sum?.runAt || a.pf.at)}).` : `${link(a)} has no ProgramFit run yet. <a href="${pfLink(a, 'legacy=' + a.id)}">Run ProgramFit</a>.`;
  if (a && /(school|match|fit|where|best)/.test(q)) {
    const ms = matches(a).slice(0, 3);
    return ms.length ? `Best fits for ${link(a)}:<ol>${ms.map(m => `<li><b>${esc(m.n)}</b> · ${m.total} <span class="mono">${esc(m.why.slice(0, 3).join(', '))}</span></li>`).join('')}</ol>From staff intel and schools in play. ProgramFit runs open from the Recruiting & fit tab.` : `I don't have staff intel or schools in play for ${link(a)} yet.`;
  }
  if (a && /(contact|talk|call|last)/.test(q)) { const c = UPDATES.filter(u => u.a === a.id && u.cat === 'contact'); return `Last contact with ${link(a)} was ${contactTxt(a).toLowerCase()}${c[0] ? `: "${esc(c[0].text)}" (${esc(METH[c[0].method] || c[0].method || 'note')})` : ''}. ${quiet(a) ? 'That\'s past the ' + a.every + '-day goal, so a check-in is due.' : 'That\'s within the ' + a.every + '-day goal.'}`; }
  if (a && /(stat|yard|tackle|grade|pff|numbers)/.test(q)) { const b = a.stats.find(x => x.source !== 'pff'), g = a.stats.find(x => x.source === 'pff'); return b || g ? `${link(a)}${b ? ` in ${b.season}: ${flatStats(b.stats).slice(0, 5).map(([c, k, v]) => esc((STATLAB[k] || k).toLowerCase()) + ' ' + esc(v)).join(', ')}.` : '.'}${g?.stats?.overall != null ? ` PFF overall ${g.stats.overall} (${g.season}).` : ''}` : `No stats are saved for ${link(a)} yet. Add them on the Stats tab.`; }
  if (a && /(social|follow|instagram|tiktok|post)/.test(q)) return a.score ? `${link(a)} has ${kfmt(a.score.followers)} followers, a social score of ${a.score.score}, ${(a.score.growth * 100).toFixed(1)}% growth this month and ${a.score.eng.toFixed(1)}% engagement.` : `No social accounts are tracked for ${link(a)} yet.`;
  if (a && /(contract|deal|money|nil)/.test(q)) { if (!canMoney()) return 'Deal and contract details are hidden for your role.'; const k = CONTRACTS.filter(x => x.athlete_id === a.id); return `${link(a)} has ${pl(a.deals.length, 'deal')} and ${pl(k.length, 'contract')}${k.length ? ': ' + k.map(x => esc(x.title) + ' (' + x.status + ')').join(', ') : ''}.`; }
  if (a) {
    const mv = moves(a).slice(0, 3), s = a.portal?.stage;
    return `<b>${link(a)}</b> · ${esc(a.pos)} at ${esc(a.school)}${s ? ', portal: ' + stageOf(s).t.toLowerCase() : ''}${a.portal?.committed ? ' to ' + esc(a.portal.committed) : ''}. Last contact ${contactTxt(a).toLowerCase()}.${mv.length ? '<br>Next moves:<ul>' + mv.map(m => `<li>${esc(m.p)} <span class="mono">${esc(rel(m.due).toLowerCase())}</span></li>`).join('') + '</ul>' : ' Nothing urgent.'}`;
  }
  if (/check.?in|contact|haven.?t talked|quiet/.test(q)) { const l = A.filter(quiet); return l.length ? `${pl(l.length, 'athlete')} need a check-in: ${l.map(x => link(x) + ' <span class="mono">' + contactTxt(x).toLowerCase() + '</span>').join(', ')}.` : 'Everyone has been contacted recently.'; }
  if (/overdue|late|behind/.test(q)) { const l = TASKS.filter(t => !t.done && t.due != null && t.due < 0); return l.length ? `${pl(l.length, 'task')} overdue:<ul>${l.map(t => `<li>${esc(t.t)} <span class="mono">${esc(pnames(t.whoAll).toLowerCase())} · ${fmt(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing is overdue.'; }
  if (/my task|to.?do|what do i/.test(q)) { const l = TASKS.filter(t => !t.done && t.whoAll.includes(me.id)).sort((x, y) => (x.due ?? 999) - (y.due ?? 999)); return l.length ? `You have ${pl(l.length, 'open task')}:<ul>${l.slice(0, 6).map(t => `<li>${esc(t.t)} <span class="mono">${rel(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Your list is clear.'; }
  if (/deal|renew|money|contract/.test(q)) { if (!canMoney()) return 'Deal details are hidden for your role.'; const l = A.flatMap(x => x.deals.filter(d => (d.s === 'active' || d.s === 'signed') && d.end != null && d.end >= 0 && d.end <= 30).map(d => ({ d, x }))); return l.length ? `Deals ending in the next 30 days:<ul>${l.map(({ d, x }) => `<li>${esc(d.b)} · ${link(x)} <span class="mono">${fmt(d.end).toLowerCase()}</span></li>`).join('')}</ul>` : 'No deals end in the next 30 days.'; }
  if (/prospect|referral|lead/.test(q)) { const l = PROSPECTS.filter(p => !['signed', 'passed'].includes(p.stage)); return `${pl(l.length, 'prospect')} in the pipeline: ${PSTAGES.slice(0, 4).map(([k, t]) => l.filter(p => p.stage === k).length + ' ' + t.toLowerCase()).join(', ')}. ${l.filter(p => p.next_step_on && offset(p.next_step_on) <= 0).map(p => esc(p.first_name + ' ' + p.last_name) + ' needs: ' + esc(p.next_step)).join('. ')}`; }
  if (/week|calendar|coming|schedule|game|visit/.test(q)) { const l = KEYDATES.filter(k => k.d != null && k.d >= 0 && k.d <= 7).sort((x, y) => x.d - y.d); return l.length ? `This week:<ul>${l.map(k => `<li>${esc(k.t)} <span class="mono">${rel(k.d).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing on the calendar this week.'; }
  if (/portal|window/.test(q)) { const w = nextWindow(), c = A.filter(x => x.lvl === 'college'); return `${w ? (w.d > 0 ? 'The window opens in ' + pl(w.d, 'day') + '. ' : 'The window is open for ' + pl(w.end, 'more day') + '. ') : 'No window dates are set yet. '}${STAGES.map(s => c.filter(x => (x.portal?.stage || 'considering') === s.k).length + ' ' + s.t.toLowerCase()).join(', ')}.`; }
  if (/brief|morning|today|summary|what.?s up|update me/.test(q) || !q) {
    const w = nextWindow(), late = TASKS.filter(t => !t.done && t.due != null && t.due < 0).length, mv = allMoves().slice(0, 3);
    return `${w && w.d > 0 ? 'Portal opens in ' + pl(w.d, 'day') + '. ' : ''}${late ? pl(late, 'task') + ' overdue. ' : ''}${A.filter(quiet).length} athletes need a check-in. ${KEYDATES.filter(k => k.d === 0).length ? KEYDATES.filter(k => k.d === 0).map(k => esc(k.t)).join(', ') + ' today. ' : ''}<br>Top moves:<ul>${mv.map(m => `<li>${esc(m.p)}</li>`).join('')}</ul>`;
  }
  return 'I couldn\'t match that to anything in Legacy ARM yet. Try <b>help</b> to see what I can answer, or name an athlete.';
}
function drawChat() {
  $('chatlog').innerHTML = CHAT.map(m => `<div class="msg ${m.who}">${m.who === 'bot' ? m.html : esc(m.text)}</div>`).join('') || `<div class="msg bot hello">${BOT(40)}<span>I'm <b>Audible</b>, your play-caller. Ask about any athlete, school match, deal, prospect or what's due. Ask me anything, or tell me what to add, like <b>add DJ's Syracuse visit on Jan 4</b> or <b>remind Hershey to send film Friday</b>. I answer from what's in Legacy ARM and can add visits, dates, notes, tasks and statuses.</span></div>`;
  $('chatlog').scrollTop = 1e6;
}
// Audible's AI answers come from the 'audible' server function (free Gemini).
// Quick commands, the demo and any AI error use the built-in answers above.
function audMd(t) {
  const ids = new Set(A.map(x => x.id));
  const inline = l => esc(l).replace(/\[\[a:([\w-]{1,64})\|([^\]]{1,80})\]\]/g, (m, id, n) => ids.has(id) ? `<a href="#a-${id}">${n}</a>` : n).replace(/\*\*([^*]{1,200})\*\*/g, '<b>$1</b>');
  const out = []; let list = null;
  String(t).replace(/\r/g, '').split('\n').forEach(l => {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { (list = list || []).push('<li>' + inline(m[1]) + '</li>'); return; }
    if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
    if (l.trim()) out.push(inline(l.trim()));
  });
  if (list) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('<br>').replace(/<br><ul>/g, '<ul>').replace(/<\/ul><br>/g, '</ul>');
}
const audPlain = h => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
let audBusy = false;
async function ask(text) {
  if (!text.trim() || audBusy) return;
  const q = text.toLowerCase().trim(), local = /^(help|what can you do|\?)$/.test(q) || /[?&]demo/.test(location.search) || !navigator.onLine;
  const history = CHAT.filter(m => !m.wait).slice(-8).map(m => ({ role: m.who === 'me' ? 'user' : 'model', text: m.who === 'me' ? m.text : (m.plain || audPlain(m.html)) }));
  CHAT.push({ who: 'me', text });
  if (local) { CHAT.push({ who: 'bot', html: audibleAnswer(text) }); drawChat(); return; }
  const wait = { who: 'bot', wait: true, html: '<span class="typing" aria-label="Audible is thinking"><i></i><i></i><i></i></span>' };
  CHAT.push(wait); drawChat(); audBusy = true;
  let reply = null;
  try {
    const r = await sb.functions.invoke('audible', { body: { message: text.slice(0, 1500), history, current_athlete_id: current()?.id || null } });
    if (!r.error && r.data?.reply) { reply = r.data.reply; if (r.data.actions?.length) refresh(); }
    const td = !r.error && r.data?.task_drafts?.[0];
    if (td) taskForm(td.athlete_id || null, null, { title: td.title, details: td.details || '', athlete: td.athlete_id || '', due: td.due_date || '', pri: td.priority || 'normal', who: td.who || [], source: 'assistant', msg: NEED_FOR });
  } catch (e) { /* use the built-in answer */ }
  audBusy = false;
  CHAT.splice(CHAT.indexOf(wait), 1);
  CHAT.push(reply ? { who: 'bot', html: audMd(reply), plain: reply } : { who: 'bot', html: audibleAnswer(text) + '<span class="mono audfb">quick answer · the AI is busy, try again in a minute</span>' });
  drawChat();
}
function closeAudible() { $('audible').classList.remove('open'); document.body.classList.remove('audopen'); }
function openAudible(prefill) { $('audible').classList.add('open'); document.body.classList.add('audopen'); drawChat(); const i = $('chatin'); i.value = prefill || ''; i.focus(); }

/* ---------------- shell + router ---------------- */
const NAV = [['Overview', [['desk', 'Desk'], ['calendar', 'Calendar'], ['tasks', 'Tasks']]], ['Athletes', [['portal', 'Transfer portal'], ['athletes', 'Roster'], ['recruiting', 'Recruiting'], ['prospects', 'Prospects']]], ['Business', [['deals', 'Deals'], ['contracts', 'Contract vault'], ['content', 'Content']]], ['Admin', [['team', 'Team']]]];
const navOk = k => k !== 'contracts' || canMoney();
const ROUTES = NAV.flatMap(g => g[1].map(x => x[0]));
const BOT = (sz = 24, cls = '') => `<svg class="bot ${cls}" width="${sz}" height="${sz}" viewBox="0 0 48 48" aria-hidden="true"><line x1="24" y1="5" x2="24" y2="12" stroke="#c8ff3d" stroke-width="2.4" stroke-linecap="round"/><circle cx="24" cy="4.5" r="3" fill="#c8ff3d"/><path d="M4 27C8 13.5 40 13.5 44 27C40 40.5 8 40.5 4 27Z" fill="#c8ff3d"/><path d="M17.5 18.6H30.5M20 16.8V20.4M23 16.6V20.6M26 16.6V20.6M29 16.8V20.4" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/><rect x="12" y="23" width="24" height="9" rx="4.5" fill="#0b0b0c"/><circle class="eye" cx="18.5" cy="27.5" r="2.3" fill="#c8ff3d"/><circle class="eye" cx="29.5" cy="27.5" r="2.3" fill="#c8ff3d"/><path d="M21 35.2H27" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const audBtn = (q, label = 'Ask Audible') => `<button class="btn audbtn" type="button" data-askd="${esc(q)}">${BOT(18)}${esc(label)}</button>`;
const MARK = '<img class="lsa" src="icons/lsa-mark.png" alt="" width="54" height="20">';
function shell() {
  const partner = me.role === 'partner';
  root.innerHTML = `<div class="app${partner ? ' solo' : ''}">
  ${partner ? '' : `<aside class="side"><a class="logo" href="#desk" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a><nav id="nav"></nav></aside>`}
  <div class="mainwrap">
  <header class="top">
    ${partner ? `<a class="logo" href="#">${MARK}<b>Legacy</b><span>partners</span></a>` : `<div class="search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
      <input id="q" type="search" placeholder="Search athletes, schools, brands, prospects" autocomplete="off" aria-label="Search">
      <div class="results" id="results"></div></div>`}
    <div class="right">
      ${partner ? '' : `<span class="live" title="Alerts refresh every hour"><span class="pulse"></span>${/[?&]demo/.test(location.search) ? 'demo · fake data' : 'alerts live'}</span>
      <button class="btn go" id="openlog" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Quick update</span></button>`}
      ${partner ? '' : '<span id="lxapps" class="lxapps"></span>'}
      <button class="avatar-btn" id="avatar" type="button" aria-label="Account">${esc((me.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase())}</button>
    </div>
    <div class="menu" id="menu"><div class="who"><b>${esc(me.full_name)}</b><span class="mono">${esc(me.role)} · ${esc(me.email || '')}</span></div><button type="button" id="signout">Sign out</button></div>
  </header>
  <main class="view" id="view"></main></div></div>
  ${partner ? '' : `<button class="fab" type="button" id="fab" aria-label="Ask Audible">${BOT(36)}<span>Ask Audible</span></button>
  <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
  <div class="moresheet" id="moresheet" aria-hidden="true"><div class="msback" data-mclose></div><div class="mspanel" role="dialog" aria-label="All pages"><div class="msgrab"></div><div id="moreitems"></div></div></div>`}
  <aside class="drawer" id="audible" aria-label="Audible assistant"><header>${BOT(46)}<div><b>Audible</b><span class="mono">your play-caller · answers from Legacy ARM</span></div><button class="x" type="button" id="closeaud" aria-label="Close">×</button></header>
    <div class="chatlog" id="chatlog"></div>
    <div class="sugg">${['Brief me', 'Who needs a check-in?', 'What\'s overdue?', 'What\'s this week?', 'Prospects'].map(s => `<button class="chip" type="button" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <form id="chatform"><input id="chatin" placeholder="Ask Audible…" autocomplete="off" aria-label="Ask Audible"><button class="btn go" type="submit">Ask</button></form></aside>`;
  if ($('lxapps')) mountApps($('lxapps'), 'arm');
  $('signout').onclick = async () => { await sb.auth.signOut(); };
  $('avatar').onclick = e => { e.stopPropagation(); $('menu').classList.toggle('open'); };
  $('closeaud').onclick = closeAudible;
  if ($('fab')) $('fab').onclick = () => openAudible('');
  $('chatform').onsubmit = e => { e.preventDefault(); const v = $('chatin').value; $('chatin').value = ''; ask(v); };
  $('audible').addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) ask(b.dataset.ask); if (e.target.closest('a[href^="#"]')) closeAudible(); });
  if (!partner) {
    $('tabbar').addEventListener('click', e => {
      if (e.target.closest('[data-tabaud]')) { openAudible(''); return; }
      if (e.target.closest('[data-more]')) { const open = !$('moresheet').classList.contains('open'); $('moresheet').classList.toggle('open', open); $('moresheet').setAttribute('aria-hidden', String(!open)); }
    });
    $('moresheet').addEventListener('click', e => { if (e.target.closest('a,[data-mclose]')) { $('moresheet').classList.remove('open'); $('moresheet').setAttribute('aria-hidden', 'true'); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('moresheet')?.classList.remove('open'); });
    $('openlog').onclick = () => openLog('');
    document.querySelector('.side').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACTIONS[b.dataset.act]?.(); });
    const q = $('q'), res = $('results');
    q.oninput = () => {
      const s = q.value.trim().toLowerCase();
      if (!s) { res.style.display = 'none'; return; }
      const hits = A.filter(a => (fullName(a) + ' ' + a.school + ' ' + a.pos + ' ' + a.schools.map(x => x.n).join(' ') + ' ' + a.deals.map(d => d.b).join(' ')).toLowerCase().includes(s)).slice(0, 6);
      const ph = PROSPECTS.filter(p => (p.first_name + ' ' + p.last_name + ' ' + (p.school || '')).toLowerCase().includes(s)).slice(0, 3);
      res.innerHTML = hits.map(a => `<a href="#a-${a.id}"><b class="who">${AV(a, 'xs')}${esc(fullName(a))}</b><span>${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></a>`).join('') + ph.map(p => `<a href="#prospects"><b>${esc(p.first_name + ' ' + p.last_name)}</b><span>prospect · ${esc((p.school || '').toLowerCase())}</span></a>`).join('') || '<div class="empty" style="padding:12px 14px">No matches</div>';
      res.style.display = 'block'; loadAvatars();
    };
    res.onclick = () => { res.style.display = 'none'; q.value = ''; };
  }
  bindView($('view'));
}
// phone-only bottom tab bar (hidden above 760px wide)
const TABI = {
  desk: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  portal: '<path d="M4 12h12"/><path d="M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  athletes: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4"/><path d="M18 14c2 .7 3 2.8 3 6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
};
const tabIcon = k => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TABI[k]}</svg>`;
function renderTabs(route, badge) {
  const tb = $('tabbar'); if (!tb) return;
  const main = ['desk', 'portal', 'athletes'];
  const label = { desk: 'Desk', portal: 'Portal', athletes: 'Roster' };
  const moreCount = (badge.tasks || 0) + (badge.prospects || 0) + (badge.content || 0) + (badge.team || 0);
  const inMore = !main.includes(route);
  const tab = k => `<a href="#${k}" class="tab${route === k ? ' on' : ''}"${route === k ? ' aria-current="page"' : ''}>${tabIcon(k)}<span>${label[k]}</span>${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`;
  tb.innerHTML = tab('desk') + tab('portal') + `<button class="tab aud" type="button" data-tabaud aria-label="Ask Audible">${BOT(34)}</button>` + tab('athletes') +
    `<button class="tab${inMore ? ' on' : ''}" type="button" data-more aria-label="More pages">${tabIcon('more')}<span>More</span>${moreCount ? `<i>${moreCount}</i>` : ''}</button>`;
  $('moreitems').innerHTML = NAV.map(([g, items]) => `<div class="msg"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k) && !main.includes(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
}
let renderSeq = 0, lastAth = null;
async function render() {
  if (!me) return;
  if (!$('view')) shell();
  if (me.role === 'partner') { $('view').innerHTML = vPartner(); loadThumbs(); return; }
  const h = (location.hash || '#desk').slice(1);
  const a = h.startsWith('a-') ? byId(h.slice(2)) : null;
  if (a && a.id !== lastAth) { ptab = 'overview'; lastAth = a.id; }
  const route = a ? (a.lvl === 'hs' ? 'recruiting' : a.lvl === 'pro' ? 'athletes' : 'portal') : (ROUTES.includes(h) ? h : h === 'headshots' ? 'athletes' : 'desk');
  const badge = { portal: A.filter(x => x.lvl === 'college' && ['entered', 'visiting'].includes(x.portal?.stage)).length, tasks: TASKS.filter(t => t.whoAll.includes(me.id) && !t.done).length, prospects: PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length, content: MEDIA.filter(m => m.status === 'new').length, team: Object.values(PEOPLE).filter(p => p.role === 'pending' && !['cutroom', 'athlete'].includes(p.signup_app)).length };
  $('nav').innerHTML = NAV.map(([g, items]) => `<div class="ng"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
  renderTabs(route, badge);
  const seq = ++renderSeq;
  const html = a ? await vAthlete(a) : h === 'headshots' ? vHeadshots() : ({ desk: vDesk, portal: vPortal, athletes: vAthletes, recruiting: vRecruiting, prospects: vProspects, deals: vDeals, contracts: vContracts, content: vContent, tasks: vTasks, calendar: vCalendar, team: vTeam })[route]();
  if (seq === renderSeq) { $('view').innerHTML = html; loadThumbs(); loadAvatars(); if (h === 'headshots' && HSGO) { const g = byId(HSGO); HSGO = null; if (g) findHeadshot(g).then(() => paintHS(g)); } }
}
const current = () => { const h = location.hash.slice(1); return h.startsWith('a-') ? byId(h.slice(2)) : null; };

/* ---------------- generic form dialog ---------------- */
let formSubmit = null;
function openForm(title, fields, onSubmit, saveLabel = 'Save', extra = null) {
  $('formtitle').textContent = title;
  const xb = $('extraform'); xb.hidden = !extra; xb.textContent = extra ? extra.label : ''; xb.onclick = extra ? () => { $('formdlg').close(); extra.run(); } : null;
  $('saveform').textContent = saveLabel;
  $('saveform').classList.toggle('bad', /^Delete/.test(saveLabel));
  $('formerr').textContent = '';
  $('formfields').innerHTML = fields.map(f => {
    const id = 'f_' + f.id, wide = f.wide || f.type === 'textarea' ? ' wide' : '';
    if (f.type === 'note') return `<p class="field fnote wide${f.warn ? ' warn' : ''}"${f.warn ? ' role="alert"' : ''}>${esc(f.value || '')}</p>`;
    if (f.type === 'checks') { const on = [].concat(f.value || []); return `<fieldset class="field checks wide" id="${id}"><legend>${esc(f.label)}</legend><div class="chkgrid">${f.options.map(([v, t], i) => `<label class="chk"><input type="checkbox" value="${esc(v)}" id="${id}_${i}"${on.includes(v) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>`; }
    if (f.type === 'checkbox') return `<div class="field check${wide}"><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
    if (f.type === 'select') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><select id="${id}">${f.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    if (f.type === 'textarea') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}">${esc(f.value ?? '')}</textarea></div>`;
    return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><input id="${id}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.list ? `list="${id}_l"` : ''} ${f.step ? `step="${f.step}"` : ''}>${f.list ? `<datalist id="${id}_l">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}</div>`;
  }).join('');
  formSubmit = async () => {
    const v = {};
    fields.filter(f => f.type !== 'note').forEach(f => { const el = $('f_' + f.id); v[f.id] = f.type === 'checks' ? [...el.querySelectorAll('input:checked')].map(x => x.value) : f.type === 'checkbox' ? el.checked : el.value.trim(); });
    const missing = fields.find(f => f.req && (Array.isArray(v[f.id]) ? !v[f.id].length : !v[f.id]));
    if (missing) { $('formerr').textContent = missing.reqMsg || missing.label + ' is required.'; return; }
    $('saveform').disabled = true;
    try { const ok = await onSubmit(v); if (ok !== false) $('formdlg').close(); }
    catch (e) { $('formerr').textContent = e.message || String(e); }
    finally { $('saveform').disabled = false; }
  };
  $('formdlg').showModal();
  const first = $('formfields').querySelector('input,select,textarea'); if (first) first.focus();
}
$('form').addEventListener('submit', e => { e.preventDefault(); formSubmit && formSubmit(); });
$('closeform').onclick = $('cancelform').onclick = () => $('formdlg').close();

const peopleOpts = (blank = 'Unassigned') => [['', blank], ...Object.values(PEOPLE).map(p => [p.id, p.full_name])];
const athleteOpts = () => [['', 'No athlete'], ...A.map(a => [a.id, fullName(a)])];
const intOrNull = v => v === '' || v == null ? null : parseInt(v, 10);
const moneyOrNull = v => v === '' || v == null ? null : Number(v);
async function schoolId(name, kind) {
  if (!name) return null;
  const hit = SCHOOLS.find(s => s.name.toLowerCase() === name.toLowerCase() && s.kind === kind);
  if (hit) return hit.id;
  const r = await sb.from('schools').insert({ name, kind }).select('id').single();
  if (r.error) { const again = await sb.from('schools').select('id').eq('name', name).eq('kind', kind).maybeSingle(); if (again.data) return again.data.id; throw r.error; }
  SCHOOLS.push({ id: r.data.id, name, kind });
  return r.data.id;
}
const throwIf = r => { if (r.error) throw r.error; return r.data; };
// tick-to-confirm delete dialog used by every Delete button
// "Already done" on a suggested move: do the matching bookkeeping so it stays cleared
async function moveDone(m) {
  const a = byId(m.a);
  try {
    if (/^check in with /i.test(m.p)) {
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'contact', body: 'Checked in with ' + (a ? a.first : 'them') + '.' }));
      throwIf(await sb.from('athletes').update({ last_contacted_at: new Date().toISOString() }).eq('id', m.a));
    } else if (/^post .*commitment/i.test(m.p) && a?.portal) {
      throwIf(await sb.from('portal_entries').update({ announcement_posted: true }).eq('id', a.portal.id));
    } else {
      throwIf(await sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'done', hide_until: iso(D(365)) }));
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'general', body: 'Done: ' + m.p }));
    }
    await refresh('Marked done');
  } catch (e) { fail(e); }
}
function confirmDelete(title, info, label, doIt) {
  openForm(title, [{ id: 'info', type: 'note', wide: true, value: info }, { id: 'ok', label, type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    await doIt();
  }, 'Delete');
}
const delBtn = (label, title, info, tick, doIt) => ({ label, run: () => confirmDelete(title, info, tick, doIt) });


/* ---------------- athlete contract page (athletes see only their contract and a question box) ---------------- */
const athletePageUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'athlete/';
function portalPanel(a) {
  const ks = PCON.filter(k => k.athlete_id === a.id), inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  const qs = PQS.filter(x => x.athlete_id === a.id), open = qs.filter(x => x.status === 'open');
  const status = linked ? st('var(--neon)', 'Signed up' + (inv ? ' · ' + inv.email : '')) : inv ? st('var(--amber)', 'Waiting for ' + inv.email + ' to sign up') : st('var(--grey)', 'No login yet');
  const right = `<button class="btn sm" type="button" data-act="ap-preview">Preview</button><button class="btn sm" type="button" data-act="ap-invite">${inv || linked ? 'Login' : 'Add login email'}</button><button class="btn sm go" type="button" data-act="ap-upload">Upload contract</button>`;
  const table = ks.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th><th>on their page</th><th>opened</th><th></th></tr></thead><tbody>${ks.map(k => `<tr>
    <td><div class="nm">${esc(k.title)}</div><span class="mono">added ${esc(stampDay(k.created_at))}</span></td>
    <td>${k.published ? st('var(--neon)', 'Showing') : st('var(--grey)', 'Hidden')} <button class="btn sm" type="button" data-apshow="${k.id}">${k.published ? 'Hide' : 'Show it'}</button></td>
    <td class="mono">${k.first_viewed_at ? esc(stampDay(k.first_viewed_at)) : 'not yet'}</td>
    <td><button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button> <button class="btn sm del" type="button" data-aprm="${k.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : empty('No contract on ' + esc(a.first) + '\'s athlete page yet. Upload the PDF, then choose Show it when it\'s ready.');
  const qlist = qs.length ? `<div class="apq">${qs.slice(0, 12).map(x => `<div class="apqi"><div><b>"${esc(x.question)}"</b><span class="mono">${esc(stampDay(x.created_at))} · ${x.answered ? 'answered by Audible' : x.status === 'open' ? 'needs an agent' : 'handled'}</span></div>${x.status === 'open' ? `<button class="btn sm" type="button" data-apq="${x.id}">Mark answered</button>` : ''}</div>`).join('')}</div>` : '';
  return panel('Athlete page' + (open.length ? ` <i class="cnt">${open.length}</i>` : ''), right,
    `<div class="apline">${status}<span class="mono">${esc(athletePageUrl())}</span></div>${table}${qs.length ? `<h3 class="aph">Their questions${open.length ? ' · ' + open.length + ' need an agent' : ''}</h3>${qlist}` : ''}`, 's12 appanel');
}
const stampDay = t => { const d = new Date(t); return MON[d.getMonth()] + ' ' + d.getDate(); };
function inviteForm(a) {
  const inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  openForm('Login for ' + fullName(a), [
    { id: 'info', type: 'note', wide: true, value: 'Add the email ' + a.first + ' will use. Nothing is sent from here. Send them the athlete page link yourself: ' + athletePageUrl() + ' . They create their own password there, it works the same on every device, and their login only ever sees their own contract.' },
    { id: 'email', label: 'Email', type: 'email', value: inv?.email || '', req: true, wide: true }
  ], async v => {
    const email = v.email.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That email doesn\'t look right.');
    const r = inv ? await sb.from('athlete_invites').update({ email, ...(email !== inv.email ? { claimed_by: null, claimed_at: null } : {}) }).eq('id', inv.id)
      : await sb.from('athlete_invites').insert({ athlete_id: a.id, email });
    if (r.error) throw new Error(/duplicate|unique/i.test(r.error.message) ? 'That email is already used for another athlete.' : r.error.message);
    await refresh('Saved. ' + a.first + ' can sign up at the athlete page with ' + email + '.');
  }, inv ? 'Save' : 'Add email', inv || linked ? delBtn('Remove access', 'Remove ' + a.first + '\'s login?', a.first + ' won\'t be able to see their contract page anymore. Their contract stays in Legacy ARM.', 'Yes, remove their access', async () => {
    throwIf(await sb.from('athlete_logins').delete().eq('athlete_id', a.id));
    if (inv) throwIf(await sb.from('athlete_invites').delete().eq('id', inv.id));
    await refresh('Access removed');
  }) : null);
}
async function sendContractToPortal(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  if (!k.file_path) { toast('Upload the contract PDF to the vault before sending it for signature.'); return; }
  if (k.status === 'signed' || k.esign_envelope_id) { toast('This contract already has a completed or active e-signature record.'); return; }
  try {
    let portalId = k.portal_contract_id || null;
    if (portalId) {
      throwIf(await sb.from('portal_contracts').update({ published: true }).eq('id', portalId));
    } else {
      const { data: file, error } = await sb.storage.from('athlete-files').download(k.file_path);
      if (error || !file) throw error || new Error('Could not read the contract PDF.');
      const path = 'portal/' + k.athlete_id + '/' + Date.now() + '-' + safeName(k.title + '.pdf');
      throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: 'application/pdf' }));
      const made = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: k.athlete_id, title: k.title, file_path: path, published: true, created_by: me.id
      }).select('id').single());
      portalId = made.id;
    }
    throwIf(await sb.from('contracts').update({
      portal_contract_id: portalId, status: 'sent', esign_provider: 'DocuSeal'
    }).eq('id', k.id));
    await refresh('Published to the athlete portal. The athlete can sign there; guardian and Chris Rogers are invited in order.');
  } catch (e) { fail(e, 'Could not publish this contract for signing'); }
}

async function portalUpload(a) {
  const file = await pickFile('.pdf,application/pdf'); if (!file) return;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('Use a PDF.'); return; }
  openForm('Contract for ' + a.first + '\'s athlete page', [
    { id: 'info', type: 'note', wide: true, value: file.name + '. It stays hidden from ' + a.first + ' until you choose Show it.' },
    { id: 'title', label: 'Title they see', value: 'NIL Management Agreement', req: true, wide: true },
    { id: 'show', label: 'Show it on ' + a.first + '\'s page now', type: 'checkbox', value: false }
  ], async v => {
    const stamp = Date.now(), fileName = safeName(file.name);
    const vaultPath = 'contracts/' + a.id + '/' + stamp + '-' + fileName;
    const portalPath = 'portal/' + a.id + '/' + stamp + '-' + fileName;
    let portalId = null;
    try {
      throwIf(await sb.storage.from('athlete-files').upload(vaultPath, file, { contentType: 'application/pdf' }));
      throwIf(await sb.storage.from('athlete-files').upload(portalPath, file, { contentType: 'application/pdf' }));
      const portalRow = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: a.id, title: v.title, file_path: portalPath, published: !!v.show, created_by: me.id
      }).select('id').single());
      portalId = portalRow.id;
      throwIf(await sb.from('contracts').insert({
        athlete_id: a.id, portal_contract_id: portalId, title: v.title, kind: 'agency',
        counterparty: 'Legacy Sports Advisors, LLC', status: v.show ? 'sent' : 'draft',
        file_path: vaultPath, esign_provider: v.show ? 'DocuSeal' : null, created_by: me.id
      }));
    } catch (e) {
      if (portalId) await sb.from('portal_contracts').delete().eq('id', portalId);
      await sb.storage.from('athlete-files').remove([vaultPath, portalPath]);
      throw e;
    }
    await refresh(v.show ? 'Contract is on ' + a.first + '\'s page and in the vault. They can sign from their athlete account.' : 'Contract is in the vault and hidden from the athlete until you publish it.');
  }, 'Upload');
}
function portalRemove(id) {
  const k = PCON.find(x => x.id === id); if (!k) return;
  if (['pending', 'completed'].includes(k.signing_status)) { toast('This contract has an active or completed signing record. It cannot be removed from the portal.'); return; }
  confirmDelete('Remove this contract from their page?', '"' + k.title + '" comes off the athlete\'s page. The original vault copy stays in the Contract Vault.', 'Yes, remove it', async () => {
    throwIf(await sb.from('contracts').update({ portal_contract_id: null, status: 'draft', esign_provider: null }).eq('portal_contract_id', id));
    await sb.storage.from('athlete-files').remove([k.file_path]);
    throwIf(await sb.from('portal_contracts').delete().eq('id', id));
    await refresh('Removed from athlete page. The vault copy is unchanged.');
  });
}
/* ---------------- actions ---------------- */
const ACTIONS = {
  'add-portal-offer': () => { const a = current(); if (a) portalOfferForm(a); },
  'ap-invite': () => { const a = current(); if (a) inviteForm(a); },
  'ap-upload': () => { const a = current(); if (a) portalUpload(a); },
  'ap-preview': () => { const a = current(); if (a) window.open('athlete/?preview=' + a.id, '_blank', 'noopener'); },
  'quick': () => openLog(''),
  'add-athlete': () => athleteForm(null),
  'edit-athlete': () => athleteForm(current()),
  'add-task': () => taskForm(null),
  'add-task-a': () => taskForm(current()?.id),
  'add-update': () => openLog(current() ? current().first + ' ' : ''),
  'log-contact': async () => {
    const a = current(); if (!a) return;
    openForm('Log a check-in with ' + a.first, [{ id: 'body', label: 'What did you talk about?', type: 'textarea', value: 'Checked in with ' + a.first + '.' }], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', body: v.body || 'Checked in.' }));
      await refresh('Check-in logged');
    });
  },
  'add-school': () => {
    const a = current(); if (!a) return;
    openForm('Add a school for ' + a.first, [
      { id: 'school', label: 'School', req: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      { id: 'stage', label: 'Stage', type: 'select', value: 'interest', options: Object.entries(RSTAGE) },
      { id: 'date', label: 'Visit date', type: 'date' },
      { id: 'coach', label: 'Coach or contact' },
      { id: 'fit', label: 'ProgramFit score (0 to 100)', type: 'number' }
    ], async v => {
      const sid = await schoolId(v.school, 'college');
      const recruiting = throwIf(await sb.from('recruiting').upsert({ athlete_id: a.id, school_id: sid, stage: v.stage, visit_date: v.date || null, coach_name: v.coach || null, fit_score: intOrNull(v.fit) }, { onConflict: 'athlete_id,school_id' }).select('id').single());
      if (v.date && isVisit(v.stage)) throwIf(await sb.from('key_dates').upsert({ recruiting_id: recruiting.id, title: fullName(a) + ' visit · ' + v.school, kind: 'visit', starts_on: v.date, athlete_id: a.id }, { onConflict: 'recruiting_id' }));
      else throwIf(await sb.from('key_dates').delete().eq('recruiting_id', recruiting.id));
      await refresh('School saved');
    });
  },
  'add-deal': () => dealForm(null),
  'add-deal-a': () => dealForm(current()?.id),
  'add-contact': () => {
    const a = current(); if (!a) return;
    openForm('Add a contact for ' + a.first, [
      { id: 'name', label: 'Name', req: true }, { id: 'rel', label: 'Relationship', list: ['Mother', 'Father', 'Guardian', 'Head coach', 'Position coach', 'Recruiting coordinator', 'Trainer', 'Brand contact'] },
      { id: 'phone', label: 'Phone' }, { id: 'email', label: 'Email', type: 'email' }
    ], async v => {
      throwIf(await sb.from('contacts').insert({ athlete_id: a.id, name: v.name, relationship: v.rel || null, phone: v.phone || null, email: v.email || null }));
      await refresh('Contact saved');
    });
  },
  'edit-private': async () => {
    const a = current(); if (!a) return;
    const p = (await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle()).data || {};
    openForm('Private details · ' + a.first, [
      { id: 'date_of_birth', label: 'Date of birth', type: 'date', value: p.date_of_birth }, { id: 'phone', label: 'Phone', value: p.phone },
      { id: 'email', label: 'Email', type: 'email', value: p.email }, { id: 'gpa', label: 'GPA', type: 'number', step: '0.01', value: p.gpa },
      { id: 'home_address', label: 'Home address', wide: true, value: p.home_address },
      { id: 'guardian_name', label: 'Guardian name', value: p.guardian_name }, { id: 'guardian_phone', label: 'Guardian phone', value: p.guardian_phone },
      { id: 'guardian_email', label: 'Guardian email', type: 'email', wide: true, value: p.guardian_email }
    ], async v => {
      const row = { athlete_id: a.id }; Object.entries(v).forEach(([k, x]) => row[k] = x === '' ? null : x);
      throwIf(await sb.from('athlete_private').upsert(row));
      await refresh('Private details saved');
    });
  },
  'add-date': () => openForm('Add a key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true },
    { id: 'kind', label: 'Type', type: 'select', value: 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true }, { id: 'end', label: 'End date (optional)', type: 'date' }
  ], async v => {
    throwIf(await sb.from('key_dates').insert({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }));
    await refresh('Date added');
  }),
  'new-list': () => openForm('New client list', [{ id: 'name', label: 'List name, like Chris Rogers', req: true, wide: true }], async v => { const b = throwIf(await sb.from('books').insert({ name: v.name.trim() }).select('id').single()); throwIf(await sb.from('book_members').insert({ book_id: b.id, user_id: me.id })); await refresh(v.name.trim() + ' list added'); }),
  'hs-saveall': async () => {
    const ready = A.filter(a => HS[a.id]?.st === 'ready'); if (!ready.length) { toast('Nothing found yet. Tap Find all missing first.'); return; }
    let n = 0; for (const a of ready) { try { await saveHeadshot(a, HS[a.id].shot, seasonNow(), HS[a.id].source); HS[a.id] = { st: 'saved' }; n++; } catch (e) { HS[a.id] = { st: 'error', msg: 'Didn\'t save. Try again.' }; } }
    await refresh(pl(n, 'headshot') + ' saved');
  },
  'clear-sample': () => openForm('Clear sample data?', [{ id: 'ok', label: 'Yes, delete all sample athletes and their records', type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    throwIf(await sb.rpc('clear_sample_data'));
    await refresh('Sample data cleared');
  }, 'Delete sample data')
};

function athleteForm(a) {
  const r = a?.raw || {};
  openForm(a ? 'Edit ' + fullName(a) : 'Add an athlete', [
    { id: 'first', label: 'First name', req: true, value: r.first_name }, { id: 'last', label: 'Last name', req: true, value: r.last_name },
    { id: 'level', label: 'Level', type: 'select', value: r.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'pos', label: 'Position', value: r.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'Current school', value: a?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'elig', label: 'Years of eligibility left (college)', type: 'number', value: r.eligibility_left },
    { id: 'grad', label: 'Class year (high school)', type: 'number', value: r.grad_year },
    { id: 'num', label: 'Jersey number', value: r.jersey_number }, { id: 'home', label: 'Hometown', value: r.hometown },
    { id: 'height', label: 'Height in inches', type: 'number', value: r.height_inches }, { id: 'weight', label: 'Weight', type: 'number', value: r.weight_lbs },
    { id: 'rstat', label: 'Status (same as on the roster)', type: 'select', value: r.roster_status || '', options: [['', 'Not set'], ...RSTAT.college.map(o => [o[0], o[1] + ' (college)']), ...RSTAT.hs.map(o => [o[0], o[1] + ' (high school)'])] },
    { id: 'every', label: 'Check in every (days)', type: 'number', value: r.contact_every_days ?? 14 },
    ...(canMoney() ? [
      { id: 'projectionCollegeAnnualEarnings', label: 'Projection college annual earnings ($)', type: 'number', value: r.projection_college_annual_earnings ?? '' },
      { id: 'collegeAnnualEarnings', label: 'College annual earnings ($)', type: 'number', value: r.college_annual_earnings ?? '' },
    ] : []),
    { id: 'minor', label: 'Under 18', type: 'checkbox', value: r.is_minor },
  ], async v => {
    const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
    const okStat = (RSTAT[v.level === 'high_school' ? 'hs' : v.level] || []).some(o => o[0] === v.rstat);
    if (v.rstat && !okStat) throw new Error('That status doesn\'t fit a ' + (v.level === 'high_school' ? 'high school' : v.level) + ' player. Pick one marked ' + (v.level === 'high_school' ? '(high school)' : v.level === 'college' ? '(college)' : 'Not set') + '.');
    const row = { first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind),
      eligibility_left: intOrNull(v.elig), grad_year: intOrNull(v.grad), jersey_number: v.num || null, hometown: v.home || null,
      height_inches: intOrNull(v.height), weight_lbs: intOrNull(v.weight), contact_every_days: intOrNull(v.every) || 14, is_minor: v.minor, roster_status: v.rstat || null };
    if (canMoney()) {
      row.projection_college_annual_earnings = moneyOrNull(v.projectionCollegeAnnualEarnings);
      row.college_annual_earnings = moneyOrNull(v.collegeAnnualEarnings);
      for (const [label, amount] of [['Projection college annual earnings', row.projection_college_annual_earnings], ['College annual earnings', row.college_annual_earnings]]) {
        if (amount != null && (!Number.isFinite(amount) || amount < 0)) throw new Error(label + ' must be a non-negative number.');
      }
    }
    if (a) { throwIf(await sb.from('athletes').update(row).eq('id', a.id)); await refresh('Saved'); return; }
    const initialBook = defaultBook() || null;
    const made = throwIf(await sb.from('athletes').insert({ ...row, book_id: initialBook, last_contacted_at: new Date().toISOString() }).select('id').single());
    if (initialBook) throwIf(await sb.from('athlete_book_memberships').insert({ athlete_id: made.id, book_id: initialBook }));
    if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, from_school_id: row.current_school_id, stage: 'considering' }));
    await refresh(v.first + ' added');
    location.hash = 'a-' + made.id;
  }, 'Save', a && isAdmin() ? delBtn('Delete athlete', 'Delete ' + fullName(a) + '?',
    fullName(a) + ' comes off Legacy ARM for good, with everything tied to them: portal and recruiting history, deals, contracts, notes, contacts, tasks, stats, social and media records. This can\'t be undone.',
    'Yes, delete ' + fullName(a) + ' and all their records', async () => {
      throwIf(await sb.from('tasks').delete().eq('athlete_id', a.id));
      throwIf(await sb.from('athletes').delete().eq('id', a.id));
      try { const { data } = await sb.storage.from('athlete-files').list('media/' + a.id, { limit: 1000 }); if (data?.length) await sb.storage.from('athlete-files').remove(data.map(f => 'media/' + a.id + '/' + f.name)); } catch (e) { console.warn(e); }
      location.hash = 'athletes';
      await refresh(fullName(a) + ' deleted');
    }) : null);
}
const teamList = () => Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role));
function forOpts(cur) {
  const team = teamList().sort((x, y) => (y.id === me.id) - (x.id === me.id) || (x.full_name || '').localeCompare(y.full_name || ''));
  const o = [...team.map(p => [p.id, (p.full_name || p.name) + (p.id === me.id ? ' (you)' : '')]), ...WAITING.map(w => ['w:' + w.id, w.full_name + ' (not on ARM yet)'])];
  [].concat(cur || []).forEach(c => { if (c && !o.some(x => x[0] === c)) o.push([c, pname(c)]); });
  return o;
}
// pre: { title, details, athlete, due, pri, who (list), msg, source } fills a new task (from Audible, a quick update or a suggested move)
function taskForm(athleteId, t, pre = {}) {
  const r = t?.raw || {}, cur = t ? t.whoAll : [].concat(pre.who || []).filter(Boolean);
  openForm(t ? 'Edit task' : 'New task', [
    ...(pre.msg ? [{ id: 'msg', type: 'note', warn: true, value: pre.msg }] : []),
    { id: 'title', label: 'Task', req: true, wide: true, value: t ? r.title : pre.title },
    { id: 'who', label: 'For (pick everyone it\'s for)', type: 'checks', req: true, reqMsg: NEED_FOR, value: cur, options: forOpts(cur) },
    { id: 'athlete', label: 'Athlete', type: 'select', value: t ? r.athlete_id || '' : pre.athlete || athleteId || '', options: athleteOpts() },
    { id: 'due', label: 'Due', type: 'date', value: t ? r.due_date || '' : pre.due || iso(D(1)) },
    { id: 'pri', label: 'Priority', type: 'select', value: t ? r.priority || 'normal' : pre.pri || 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { id: 'details', label: 'Details', type: 'textarea', value: t ? r.details : pre.details },
    { id: 'everyone', label: 'Show this task to everyone on the team', type: 'checkbox', wide: true, value: r.for_everyone }
  ], async v => {
    if (!v.who.length) throw new Error(NEED_FOR);
    const row = { title: v.title, ...forCols(v.who), athlete_id: v.athlete || null, due_date: v.due || null, priority: v.pri, details: v.details || null, for_everyone: !!v.everyone };
    if (t) { throwIf(await sb.from('tasks').update(row).eq('id', t.id)); await refresh('Task saved'); return; }
    throwIf(await sb.from('tasks').insert({ ...row, created_by: me.id, source: pre.source || 'manual' }));
    await refresh('Task added' + (v.who.length === 1 && v.who[0] === me.id ? '' : ' for ' + v.who.map(w => w === me.id ? 'you' : pname(w)).join(', ')));
  }, 'Save', t && isAdmin() ? delBtn('Delete task', 'Delete this task?', '"' + r.title + '" comes off everyone\'s list for good.', 'Yes, delete this task', async () => {
    throwIf(await sb.from('tasks').delete().eq('id', t.id)); await refresh('Task deleted');
  }) : null);
}
function updateForm(u) {
  const r = u.raw || {}, a = byId(u.a);
  openForm('Edit note' + (a ? ' · ' + fullName(a) : ''), [
    { id: 'body', label: 'Note', type: 'textarea', req: true, value: r.body },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() }
  ], async v => {
    throwIf(await sb.from('updates').update({ body: v.body, athlete_id: v.athlete || null }).eq('id', u.id)); await refresh('Note saved');
  }, 'Save', isAdmin() ? delBtn('Delete note', 'Delete this note?', '"' + String(r.body || '').slice(0, 140) + '" comes off the log for good.', 'Yes, delete this note', async () => {
    throwIf(await sb.from('updates').delete().eq('id', u.id)); await refresh('Note deleted');
  }) : null);
}
function dateForm(k) {
  const r = k.raw || {};
  openForm('Edit key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true, value: r.title },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true, value: r.starts_on }, { id: 'end', label: 'End date (optional)', type: 'date', value: r.ends_on }
  ], async v => {
    throwIf(await sb.from('key_dates').update({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }).eq('id', k.id));
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: v.start }).eq('id', r.recruiting_id));
    await refresh('Date saved');
  }, 'Save', isAdmin() ? delBtn('Delete date', 'Delete this date?', '"' + r.title + '" comes off the calendar for good.', 'Yes, delete this date', async () => {
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: null }).eq('id', r.recruiting_id)); throwIf(await sb.from('key_dates').delete().eq('id', k.id)); await refresh('Date deleted');
  }) : null);
}
function dealForm(athleteId, d) {
  const r = d?.raw || {};
  openForm(d ? 'Edit ' + (r.brand || 'deal') : 'Add a deal', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'brand', label: 'Brand', req: true, value: r.brand },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'nil', options: Object.entries(DKIND) },
    { id: 'stage', label: 'Stage', type: 'select', value: r.stage || 'lead', options: [['lead', 'Lead'], ['negotiating', 'Negotiating'], ['signed', 'Signed'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost']] },
    { id: 'value', label: 'Value ($)', type: 'number', value: r.value_cents != null ? r.value_cents / 100 : '' }, { id: 'commission', label: 'Commission %', type: 'number', step: '0.1', value: r.commission_pct },
    { id: 'start', label: 'Start date', type: 'date', value: r.start_date }, { id: 'end', label: 'End date', type: 'date', value: r.end_date },
    { id: 'deliv', label: 'Deliverables', type: 'textarea', value: r.deliverables }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const row = { athlete_id: v.athlete, brand: v.brand, kind: v.kind, stage: v.stage, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null,
      commission_pct: v.commission ? parseFloat(v.commission) : null, start_date: v.start || null, end_date: v.end || null, deliverables: v.deliv || null };
    if (d) { throwIf(await sb.from('deals').update(row).eq('id', d.id)); await refresh('Deal saved'); return; }
    throwIf(await sb.from('deals').insert({ ...row, owner_id: me.id }));
    await refresh('Deal added');
  }, 'Save', d && isAdmin() ? delBtn('Delete deal', 'Delete the ' + r.brand + ' deal?', 'The ' + r.brand + ' deal and its payments come off Legacy ARM for good. A contract in the vault stays, just no longer tied to this deal.', 'Yes, delete this deal', async () => {
    throwIf(await sb.from('deals').delete().eq('id', d.id)); await refresh('Deal deleted');
  }) : null);
}

async function movePortal(a, stage) {
  if (!a) return;
  const patch = { stage };
  if (stage === 'entered' && a.portal?.entered == null) patch.entered_on = iso(today());
  if (a.portal) await run(sb.from('portal_entries').update(patch).eq('id', a.portal.id), a.first + ' moved to ' + stageOf(stage).t);
  else await run(sb.from('portal_entries').insert({ athlete_id: a.id, ...patch }), a.first + ' moved to ' + stageOf(stage).t);
}

/* ---------------- v3 actions: assistant, contacts, fit, social, media, contracts, prospects ---------------- */
function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '';
    i.onchange = () => res(i.files[0] || null); i.click();
  });
}
const safeName = n => n.replace(/[^\w.\-]+/g, '_').slice(-80);
/* Google Drive: file a link to Drive photos and videos under the athlete. Nothing is copied into Supabase storage. */
async function driveMedia(a, isPartner) {
  if (!driveReady(GOOGLE)) { toast('Google Drive isn\'t set up yet. The setup steps are in Legacy Studio under Add media, then Pick from Google Drive.'); return; }
  try {
    const docs = await pickFromDrive(GOOGLE, { kinds: ['image', 'video'] }); if (!docs.length) return;
    for (const x of docs) throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: 'drive:' + x.id, file_name: x.name, mime_type: x.mimeType, caption: null, status: isPartner ? 'new' : 'approved' }));
    await refresh(docs.length > 1 ? `Added ${docs.length} files from Google Drive` : 'Added from Google Drive');
  } catch (e) { fail(e, 'Google Drive didn\'t work'); }
}
async function uploadMedia(a, isPartner) {
  const file = await pickFile('image/*,video/*'); if (!file) return;
  if (file.size > 50 * 1024 * 1024) { toast('That file is over 50 MB.'); return; }
  openForm('Upload for ' + a.first, [{ id: 'cap', label: 'Caption or note (optional)', wide: true, value: file.name.replace(/\.[^.]+$/, '') }], async v => {
    const path = 'media/' + a.id + '/' + Date.now() + '-' + safeName(file.name);
    throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type }));
    throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: path, file_name: file.name, mime_type: file.type, caption: v.cap || null, status: isPartner ? 'new' : 'approved' }));
    await refresh(isPartner ? 'Uploaded. The Legacy team will review it.' : 'Uploaded');
  }, 'Upload');
}
async function openFile(path) {
  if (isDrivePath(path)) { window.open(driveView(drivePathId(path)), '_blank', 'noopener'); return; }
  const r = await sb.storage.from('athlete-files').createSignedUrl(path, 600);
  if (r.error) { fail(r.error, 'Couldn\'t open the file'); return; }
  window.open(r.data.signedUrl, '_blank', 'noopener');
}
function contractForm(athleteId, pre = {}) {
  const dealOpts = [['', 'Not tied to a deal'], ...A.filter(a => !athleteId || a.id === athleteId).flatMap(a => a.deals.map(d => [d.id, fullName(a) + ' · ' + d.b]))];
  openForm(pre.formTitle || 'Add to the vault', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'title', label: 'Title', req: true, wide: true, value: pre.title },
    { id: 'deal', label: 'NIL deal it covers', type: 'select', value: pre.deal || '', options: dealOpts },
    { id: 'kind', label: 'Type', type: 'select', value: pre.kind || 'nil', options: [['agency', 'Agency agreement'], ['nil', 'NIL'], ['marketing', 'Marketing'], ['endorsement', 'Endorsement'], ['other', 'Other']] },
    { id: 'party', label: 'Other party', value: pre.party },
    { id: 'status', label: 'Status', type: 'select', value: 'draft', options: [['draft', 'Draft'], ['sent', 'Out for signature'], ['signed', 'Signed'], ['expired', 'Expired'], ['terminated', 'Terminated']] },
    { id: 'value', label: 'Value ($)', type: 'number' },
    { id: 'start', label: 'Start date', type: 'date' }, { id: 'end', label: 'End date', type: 'date' },
    { id: 'file', label: 'Attach the contract file now', type: 'checkbox', value: true },
    { id: 'notes', label: 'Notes', type: 'textarea' }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const made = throwIf(await sb.from('contracts').insert({ athlete_id: v.athlete, deal_id: v.deal || null, title: v.title, kind: v.kind, counterparty: v.party || null, status: v.status, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null, start_date: v.start || null, end_date: v.end || null, signed_on: v.status === 'signed' ? iso(today()) : null, notes: v.notes || null, created_by: me.id }).select('id').single());
    if (v.file) { $('formdlg').close(); await refresh(); await uploadContract(made.id); return false; }
    await refresh('Contract added');
  });
}
async function uploadContract(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  const file = await pickFile('.pdf,.doc,.docx,image/*'); if (!file) return;
  const path = 'contracts/' + k.athlete_id + '/' + Date.now() + '-' + safeName(file.name);
  const up = await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type });
  if (up.error) { fail(up.error, 'Upload failed'); return; }
  await run(sb.from('contracts').update({ file_path: path }).eq('id', id), 'Contract file attached');
}
function postForm(athleteId) {
  const med = MEDIA.filter(m => m.athlete_id === athleteId && m.status !== 'rejected');
  openForm('New post', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'cap', label: 'Caption', type: 'textarea', req: true },
    { id: 'ig', label: 'Instagram', type: 'checkbox', value: true }, { id: 'tt', label: 'TikTok', type: 'checkbox' }, { id: 'x', label: 'X', type: 'checkbox' },
    { id: 'when', label: 'Post on (optional)', type: 'datetime-local' },
    ...(med.length ? [{ id: 'media', label: 'Use media', type: 'select', options: [['', 'No media'], ...med.map(m => [m.id, m.caption || m.file_name || 'Upload'])] }] : [])
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const platforms = [v.ig && 'instagram', v.tt && 'tiktok', v.x && 'x'].filter(Boolean);
    if (!platforms.length) throw new Error('Pick at least one platform.');
    throwIf(await sb.from('content_queue').insert({ athlete_id: v.athlete, caption: v.cap, platforms, media_ids: v.media ? [v.media] : [], scheduled_for: v.when ? new Date(v.when).toISOString() : null, status: v.when ? 'scheduled' : 'ready', created_by: me.id }));
    await refresh('Post queued. Mark it posted once it\'s live.');
  }, 'Queue post');
}
function prospectForm(p) {
  openForm(p ? p.first_name + ' ' + p.last_name : 'Add a prospect', [
    { id: 'first', label: 'First name', req: true, value: p?.first_name }, { id: 'last', label: 'Last name', req: true, value: p?.last_name },
    { id: 'pos', label: 'Position', value: p?.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'School', value: p?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'level', label: 'Level', type: 'select', value: p?.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'grad', label: 'Class year', type: 'number', value: p?.grad_year },
    { id: 'by', label: 'Referred by', value: p?.referred_by },
    { id: 'src', label: 'Source', value: p?.referral_source, list: ['Coach', 'Current client', 'Parent', 'Trainer', 'Social media', 'Event', 'Other'] },
    { id: 'stage', label: 'Stage', type: 'select', value: p?.stage || 'new', options: PSTAGES.map(s => [s[0], s[1]]) },
    { id: 'owner', label: 'Owner', type: 'select', value: p?.owner_id ?? me.id, options: peopleOpts() },
    { id: 'next', label: 'Next step', value: p?.next_step }, { id: 'nexton', label: 'Next step date', type: 'date', value: p?.next_step_on },
    { id: 'film', label: 'Film link', type: 'url', wide: true, value: p?.film_url },
    { id: 'notes', label: 'Notes', type: 'textarea', value: p?.notes },
    ...(p && !p.converted_athlete_id ? [{ id: 'convert', label: 'Signed: add them to the roster as an athlete', type: 'checkbox' }] : [])
  ], async v => {
    const row = { first_name: v.first, last_name: v.last, position: v.pos || null, school: v.school || null, level: v.level, grad_year: intOrNull(v.grad), referred_by: v.by || null, referral_source: v.src || null, stage: v.convert ? 'signed' : v.stage, owner_id: v.owner || null, next_step: v.next || null, next_step_on: v.nexton || null, film_url: v.film || null, notes: v.notes || null };
    let id = p?.id;
    if (p) throwIf(await sb.from('prospects').update(row).eq('id', p.id));
    else id = throwIf(await sb.from('prospects').insert(row).select('id').single()).id;
    if (v.convert) {
      const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
      const made = throwIf(await sb.from('athletes').insert({ first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind), grad_year: intOrNull(v.grad), film_url: v.film || null, last_contacted_at: new Date().toISOString() }).select('id').single());
      if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, stage: 'considering' }));
      throwIf(await sb.from('prospects').update({ converted_athlete_id: made.id }).eq('id', id));
      await refresh(v.first + ' is on the roster'); location.hash = 'a-' + made.id; return;
    }
    await refresh(p ? 'Saved' : 'Prospect added');
  }, 'Save', p ? delBtn('Delete prospect', 'Delete ' + p.first_name + ' ' + p.last_name + '?', p.first_name + ' ' + p.last_name + ' comes off the prospect board for good.' + (p.converted_athlete_id ? ' Their athlete page on the roster stays.' : ''), 'Yes, delete this prospect', async () => {
    throwIf(await sb.from('prospects').delete().eq('id', p.id)); await refresh('Prospect deleted');
  }) : null);
}
function intelForm(sid) {
  const i = INTEL.find(x => x.school_id === sid) || {}, s = SCHOOLS.find(x => x.id === sid);
  openForm('Staff intel · ' + (s?.name || 'School'), [
    { id: 'rel', label: 'Our relationship (1 to 5)', type: 'select', value: i.relationship ?? '', options: [['', 'Not set'], ['1', '1 · none'], ['2', '2 · light'], ['3', '3 · working'], ['4', '4 · strong'], ['5', '5 · very close']] },
    { id: 'nil', label: 'NIL budget', type: 'select', value: i.nil_budget ?? '', options: [['', 'Unknown'], ['low', 'Low'], ['mid', 'Mid'], ['high', 'High']] },
    { id: 'needs', label: 'Positions they need (comma separated)', wide: true, value: (i.position_needs || []).join(', ') },
    { id: 'staff', label: 'Staff contact', wide: true, value: i.staff_contact },
    { id: 'notes', label: 'What we know', type: 'textarea', value: i.notes }
  ], async v => {
    throwIf(await sb.from('school_intel').upsert({ school_id: sid, relationship: intOrNull(v.rel), nil_budget: v.nil || null, position_needs: v.needs ? v.needs.split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : [], staff_contact: v.staff || null, notes: v.notes || null, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'school_id' }));
    await refresh('Intel saved');
  });
}
function assignForm(pid) {
  const cur = PARTNERS.filter(x => x.profile_id === pid).map(x => x.athlete_id);
  openForm('Assign athletes to ' + (PEOPLE[pid]?.full_name || 'partner'), A.map(a => ({ id: 'a' + a.id.replace(/-/g, ''), label: fullName(a), type: 'checkbox', value: cur.includes(a.id) })), async v => {
    for (const a of A) {
      const on = v['a' + a.id.replace(/-/g, '')], was = cur.includes(a.id);
      if (on && !was) throwIf(await sb.from('athlete_partners').insert({ athlete_id: a.id, profile_id: pid }));
      if (!on && was) throwIf(await sb.from('athlete_partners').delete().eq('athlete_id', a.id).eq('profile_id', pid));
    }
    await refresh('Assignments saved');
  });
}
Object.assign(ACTIONS, {
  'audible': () => openAudible(''),
  'audible-a': () => { const a = current(); openAudible(); if (a) ask('Tell me about ' + fullName(a)); },
  'log-contact': () => {
    const a = current(); if (!a) return;
    openForm('Log contact with ' + a.first, [
      { id: 'method', label: 'How', type: 'select', value: 'call', options: [['call', 'Call'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person'], ['video', 'Video call'], ['dm', 'Social DM']] },
      { id: 'with', label: 'With', value: a.first, list: [a.first, ...a.contacts.map(c => c.n)] },
      { id: 'body', label: 'What did you talk about?', type: 'textarea', req: true }
    ], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', contact_method: v.method, body: (v.with && v.with !== a.first ? 'With ' + v.with + ': ' : '') + v.body }));
      await refresh('Contact logged');
    });
  },
  'add-fit': () => {
    const a = current(); if (!a) return;
    openForm('ProgramFit scores for ' + a.first, [
      { id: 'school', label: 'School', req: true, wide: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      ...Object.entries(FITLAB).map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number' })),
      { id: 'notes', label: 'Notes', type: 'textarea' }
    ], async v => {
      const sid = await schoolId(v.school, 'college'), scores = {};
      Object.keys(FITLAB).forEach(k => { if (v[k] !== '') scores[k] = Math.max(0, Math.min(100, parseInt(v[k], 10))); });
      const vals = Object.values(scores); if (!vals.length) throw new Error('Add at least one score.');
      const overall = Math.round(vals.reduce((x, y) => x + y, 0) / vals.length);
      throwIf(await sb.from('program_fit').upsert({ athlete_id: a.id, school_id: sid, overall, scores, notes: v.notes || null }, { onConflict: 'athlete_id,school_id' }));
      await refresh('Fit saved · overall ' + overall);
    });
  },
  'add-social': () => {
    const a = current(); if (!a) return;
    openForm('Add a social account for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube'], ['other', 'Other']] },
      { id: 'handle', label: 'Handle', req: true }, { id: 'followers', label: 'Followers today', type: 'number', req: true }, { id: 'eng', label: 'Engagement rate %', type: 'number', step: '0.1' }
    ], async v => {
      const acc = throwIf(await sb.from('social_accounts').upsert({ athlete_id: a.id, platform: v.platform, handle: v.handle.replace(/^@?/, '@') }, { onConflict: 'athlete_id,platform' }).select('id').single());
      throwIf(await sb.from('social_snapshots').upsert({ account_id: acc.id, taken_on: iso(today()), followers: parseInt(v.followers, 10), engagement_rate: v.eng ? parseFloat(v.eng) : null }, { onConflict: 'account_id,taken_on' }));
      await refresh('Account saved');
    });
  },
  'add-post-log': () => {
    const a = current(); if (!a) return;
    openForm('Log a post for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube']] },
      { id: 'on', label: 'Posted on', type: 'date', value: iso(today()) }, { id: 'cap', label: 'Caption', type: 'textarea' },
      { id: 'likes', label: 'Likes', type: 'number' }, { id: 'comments', label: 'Comments', type: 'number' }, { id: 'views', label: 'Views', type: 'number' }, { id: 'url', label: 'Link', type: 'url' }
    ], async v => {
      throwIf(await sb.from('social_posts').insert({ athlete_id: a.id, platform: v.platform, posted_on: v.on || iso(today()), caption: v.cap || null, likes: intOrNull(v.likes), comments: intOrNull(v.comments), views: intOrNull(v.views), url: v.url || null }));
      await refresh('Post logged');
    });
  },
  'new-post': () => postForm(null),
  'new-post-a': () => postForm(current()?.id),
  'upload-media': () => { const a = current(); if (a) uploadMedia(a, false); },
  'drive-media': () => { const a = current(); if (a) driveMedia(a, false); },
  'add-contract': () => contractForm(null),
  'add-contract-a': () => contractForm(current()?.id),
  'add-legacy-a': () => { const a = current(); if (a) contractForm(a.id, { formTitle: 'Agreement with Legacy', title: 'Agency representation agreement', kind: 'agency', party: 'Legacy Sports Advisors' }); },
  'upload-photo': () => { const a = current(); if (a) uploadHeadshot(a); },
  'hs-all': () => hsAll(),
  'add-stats': () => {
    const a = current(); if (!a) return;
    openForm('Season stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'source', label: 'Where from', type: 'select', value: a.lvl === 'hs' ? 'maxpreps' : 'manual', options: [['manual', 'Entered by staff'], ['maxpreps', 'MaxPreps'], ['other', 'Other']] },
      { id: 'team', label: 'Team', value: a.school }, { id: 'games', label: 'Games', type: 'number' },
      { id: 'lines', label: 'One stat per line, like "Rushing yards: 1104" or "Tackles: 62"', type: 'textarea', req: true },
      { id: 'notes', label: 'Notes', wide: true }
    ], async v => {
      const st = {};
      v.lines.split(/\n+/).forEach(l => { const m = l.match(/^\s*([^:=]+?)\s*[:=]\s*(.+?)\s*$/); if (m) st[m[1]] = isNaN(+m[2].replace(/,/g, '')) ? m[2] : +m[2].replace(/,/g, ''); });
      if (!Object.keys(st).length) throw new Error('Write each stat as "name: number".');
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: v.source, team: v.team || null, games: intOrNull(v.games), stats: st, notes: v.notes || null, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Stats saved');
    });
  },
  'add-pff': () => {
    const a = current(); if (!a) return;
    const G = [['overall', 'Overall grade'], ['offense', 'Offense grade'], ['defense', 'Defense grade'], ['run', 'Run grade'], ['pass', 'Pass grade'], ['receiving', 'Receiving grade'], ['pass_block', 'Pass block grade'], ['run_block', 'Run block grade'], ['pass_rush', 'Pass rush grade'], ['run_defense', 'Run defense grade'], ['coverage', 'Coverage grade'], ['tackling', 'Tackling grade']];
    openForm('PFF grades for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'snaps', label: 'Snaps', type: 'number' },
      ...G.map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number', step: '0.1' }))
    ], async v => {
      const st = {}; G.forEach(([k]) => { if (v[k] !== '') st[k] = Math.max(0, Math.min(100, parseFloat(v[k]))); });
      if (!Object.keys(st).length) throw new Error('Add at least one grade.');
      if (v.snaps) st.snaps = parseInt(v.snaps, 10);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'pff', stats: st, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Grades saved');
    });
  },
  'pull-stats': () => {
    const a = current(); if (!a) return;
    openForm('Pull stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'team', label: 'Team that season (as CollegeFootballData spells it)', value: a.school },
      { id: 'name', label: 'Name as listed', value: fullName(a) }
    ], async v => {
      const r = await sb.functions.invoke('cfbd-stats', { body: { name: v.name, team: v.team || undefined, year: parseInt(v.season, 10) } });
      const d = r.data || {};
      if (r.error) throw new Error('The stats service didn\'t answer. Try again in a minute.');
      if (d.error === 'not_configured') throw new Error('This needs a free CollegeFootballData key. An admin gets one at collegefootballdata.com and adds it once, then this button works.');
      if (d.error === 'player_not_found') throw new Error('No ' + v.season + ' stats found for ' + v.name + (d.team ? ' at ' + d.team : '') + '. Check the spelling of the name and team.');
      if (d.error) throw new Error('The stats service said: ' + d.error);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'cfbd', team: d.team, stats: d.stats, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Pulled ' + v.season + ' stats');
    }, 'Pull stats');
  },
  'add-prospect': () => prospectForm(null)
});

function bindView(view) {
  view.addEventListener('click', async e => {
    const g = s => e.target.closest(s);
    let el;
    if ((el = g('.board a[data-portal-athlete]'))) { ptab = 'fit'; return; }
    if ((el = g('[data-etask]'))) { const t = TASKS.find(x => x.id === el.dataset.etask); if (t) taskForm(t.a, t); return; }
    if ((el = g('[data-eupd]'))) { const u = UPDATES.find(x => x.id === el.dataset.eupd); if (u) updateForm(u); return; }
    if ((el = g('[data-edeal]'))) { const d = A.flatMap(a => a.deals).find(x => x.id === el.dataset.edeal); if (d) dealForm(d.raw.athlete_id, d); return; }
    if ((el = g('[data-eoffer]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.eoffer); const a = byId(o?.athlete_id); if (a && o) portalOfferForm(a, o); return; }
    if ((el = g('[data-offer-follow]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.offerFollow), a = byId(o?.athlete_id), school = SCHOOLS.find(s => s.id === o?.school_id); if (a && o) taskForm(a.id, null, { title: 'Follow up with ' + (school?.name || 'school') + ' about transfer offer', athlete: a.id, due: iso(D(3)) }); return; }
    if ((el = g('[data-ekd]'))) { const k = KEYDATES.find(x => x.id === el.dataset.ekd); if (k) dateForm(k); return; }
    if ((el = g('[data-lvl]'))) { hlevel = el.dataset.lvl; render(); return; }
    if ((el = g('[data-tf]'))) { tfilter = el.dataset.tf; render(); return; }
    if ((el = g('[data-tab]'))) { ptab = el.dataset.tab; render(); return; }
    if ((el = g('[data-bmdel]'))) { run(sb.from('book_members').delete().eq('book_id', el.dataset.bid).eq('user_id', el.dataset.bmdel), pname(el.dataset.bmdel) + ' taken off ' + bookName(el.dataset.bid)); return; }
    if ((el = g('[data-athletebookdel]'))) { const bid = el.dataset.athletebookdel, aid = el.dataset.abid, listName = bookName(bid); if (!confirm('Remove ' + fullName(byId(aid)) + ' from ' + listName + '? This will not delete the athlete or remove them from any other list.')) return; run(sb.from('athlete_book_memberships').update({ removed_at: new Date().toISOString() }).eq('athlete_id', aid).eq('book_id', bid).is('removed_at', null), 'Removed from ' + listName); return; }
    if ((el = g('[data-offer-hat]'))) { selectedPortalOffer = selectedPortalOffer === el.dataset.offerHat ? null : el.dataset.offerHat; render(); return; }
    if ((el = g('[data-sharedel]'))) { run(sb.from('athlete_shares').delete().eq('athlete_id', el.dataset.said).eq('user_id', el.dataset.sharedel), 'Stopped sharing with ' + pname(el.dataset.sharedel)); return; }
    if ((el = g('[data-rmove]'))) { moveRoster(el.dataset.rmove, +el.dataset.dir); return; }
    if (g('.rowctl')) return;
    if ((el = g('[data-sort]'))) { rosterSort = el.dataset.sort; render(); return; }
    if ((el = g('[data-cal]'))) { calMonth = +el.dataset.cal === 0 ? 0 : calMonth + +el.dataset.cal; render(); return; }
    if ((el = g('[data-ctype]'))) { const t = el.dataset.ctype; calTypes.has(t) ? calTypes.delete(t) : calTypes.add(t); render(); return; }
    if ((el = g('[data-act]'))) { ACTIONS[el.dataset.act]?.(); return; }
    if ((el = g('[data-askd]'))) { openAudible(); ask(el.dataset.askd); return; }
    if ((el = g('[data-prospect]'))) { prospectForm(PROSPECTS.find(p => p.id === el.dataset.prospect)); return; }
    if ((el = g('[data-addschool]'))) { const a = current(); if (a) { el.disabled = true; run(sb.from('recruiting').upsert({ athlete_id: a.id, school_id: el.dataset.addschool, stage: 'interest' }, { onConflict: 'athlete_id,school_id' }), 'Added to ' + a.first + '\'s schools'); } return; }
    if ((el = g('[data-intel]'))) { intelForm(el.dataset.intel); return; }
    if ((el = g('[data-esign]'))) { sendContractToPortal(el.dataset.esign); return; }
    if ((el = g('[data-file]'))) { openFile(el.dataset.file); return; }
    if ((el = g('[data-kupload]'))) { uploadContract(el.dataset.kupload); return; }
    if ((el = g('[data-vf]'))) { vaultF = el.dataset.vf; render(); return; }
    if ((el = g('[data-apshow]'))) { const k = PCON.find(x => x.id === el.dataset.apshow); if (k) { const next = !k.published; if (!next && ['pending','completed'].includes(k.signing_status)) { toast('This contract cannot be hidden after signing has started.'); return; } el.disabled = true; (async () => { try { throwIf(await sb.from('portal_contracts').update({ published: next }).eq('id', k.id)); throwIf(await sb.from('contracts').update({ status: next ? 'sent' : 'draft', esign_provider: next ? 'DocuSeal' : null }).eq('portal_contract_id', k.id)); await refresh(next ? 'Published for athlete signing' : 'Hidden from the athlete'); } catch (e) { fail(e, 'Could not update athlete contract visibility'); } })(); } return; }
    if ((el = g('[data-aprm]'))) { portalRemove(el.dataset.aprm); return; }
    if ((el = g('[data-apq]'))) { const x = PQS.find(y => y.id === el.dataset.apq); if (x) { el.disabled = true; try { if (x.task_id) throwIf(await sb.from('tasks').update({ stage: 'done' }).eq('id', x.task_id)); await run(sb.from('contract_questions').update({ status: 'done', closed_at: new Date().toISOString(), closed_by: me.id }).eq('id', x.id), 'Marked answered'); } catch (er) { fail(er); } } return; }
    if ((el = g('[data-dealk]'))) { const a = current(), d = a?.deals.find(x => x.id === el.dataset.dealk); if (a && d) contractForm(a.id, { title: d.b + ' NIL agreement', deal: d.id, party: d.b, kind: 'nil' }); return; }
    if ((el = g('[data-delstat]'))) { openForm('Delete this season?', [{ id: 'ok', label: 'Yes, delete these numbers', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('athlete_stats').delete().eq('id', el.dataset.delstat)); await refresh('Deleted'); }, 'Delete'); return; }
    if ((el = g('[data-mstat]'))) { run(sb.from('media').update({ status: el.dataset.mstat }).eq('id', el.dataset.mid), el.dataset.mstat === 'approved' ? 'Approved' : 'Rejected'); return; }
    if ((el = g('[data-rmuser]'))) {
      const id = el.dataset.rmuser, p = PEOPLE[id]; if (!p || !isAdmin() || id === me.id) return;
      if (p.role === 'admin' && Object.values(PEOPLE).filter(x => x.role === 'admin').length <= 1) { toast('Legacy ARM needs at least one admin.'); return; }
      openForm('Remove ' + (p.full_name || p.email || 'this person') + '?', [{ id: 'info', type: 'note', wide: true, value: 'This deletes their account' + (p.email ? ' (' + p.email + ')' : '') + ', so they can no longer sign in to Legacy ARM or ProgramFit. Anything they added, like updates and tasks, stays.' }, { id: 'ok', label: 'Yes, remove ' + (p.full_name || 'them'), type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        const r = await sb.rpc('remove_team_member', { p_id: id });
        if (r.error) throw new Error({ not_admin: 'Only an admin can remove people.', not_self: 'You can\'t remove yourself.', last_admin: 'Legacy ARM needs at least one admin.', not_found: 'That person is already gone.' }[r.error.message] || 'Could not remove them. Try again.');
        await refresh(r.data === 'access_removed' ? (p.full_name || 'They') + ' can no longer get in' : (p.full_name || 'Account') + ' removed');
      }, 'Remove');
      return;
    }
    if ((el = g('[data-hsup]'))) { const a = byId(el.dataset.hsup); if (a) uploadHeadshot(a); return; }
    if ((el = g('[data-hsgo]'))) { HSGO = el.dataset.hsgo; return; }
    if ((el = g('[data-hsskip]'))) { const a = byId(el.dataset.hsskip); delete HS[a.id]; paintHS(a); return; }
    if ((el = g('[data-hsfind]'))) {
      const a = byId(el.dataset.hsfind); if (!a) return;
      const inp = document.querySelector(`[data-hsurl="${a.id}"]`), val = (inp?.value || '').trim();
      if (val && val !== a.roster) {
        if (!/^https:\/\/[^\s/]+\.[^\s/]+\//i.test(val + '/') || /instagram|facebook|twitter|x\.com|tiktok|snapchat/i.test(val)) { toast('Paste the player\'s page on the team\'s official site, starting with https://'); return; }
        const r = await sb.from('athletes').update({ roster_url: val }).eq('id', a.id); if (r.error) { fail(r.error, 'Link didn\'t save'); return; }
        a.roster = val;
      }
      if (!a.roster && !hsSchoolRoster(a)) { toast('Paste ' + a.first + '\'s roster page link first.'); return; }
      el.disabled = true; await findHeadshot(a); paintHS(a); return;
    }
    if ((el = g('[data-showcr]'))) { SHOWCR.add(el.dataset.showcr); render(); return; }
    if ((el = g('[data-hsok]'))) {
      const a = byId(el.dataset.hsok), h = HS[a?.id]; if (!a || h?.st !== 'ready') return;
      el.disabled = true;
      try { await saveHeadshot(a, h.shot, seasonNow(), h.source); HS[a.id] = { st: 'saved' }; await refresh('Headshot saved for ' + fullName(a)); }
      catch (e) { el.disabled = false; fail(e, 'Headshot didn\'t save'); }
      return;
    }
    if ((el = g('[data-hsuse]'))) {
      const id = el.dataset.hsuse, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      await run(sb.from('athletes').update({ photo_path: x.path }).eq('id', a.id), 'Using the ' + x.season + ' headshot'); return;
    }
    if ((el = g('[data-hsdel]'))) {
      const id = el.dataset.hsdel, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      openForm('Delete the ' + x.season + ' headshot?', [{ id: 'ok', label: 'Yes, delete this headshot', type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        throwIf(await sb.from('athlete_photos').delete().eq('id', id));
        if (x.path.startsWith('db:')) await sb.from('athlete_photo_blobs').delete().eq('path', x.path.slice(3)); else await sb.storage.from('athlete-files').remove([x.path]);
        if (a.photo === x.path) { const next = a.shots.find(y => y.id !== id); throwIf(await sb.from('athletes').update({ photo_path: next ? next.path : null }).eq('id', a.id)); }
        await refresh('Headshot deleted');
      }, 'Delete headshot'); return;
    }
    if ((el = g('[data-delq]'))) { const id = el.dataset.delq, item = QUEUE.find(x => x.id === id); openForm('Delete this post?', [{ id: 'info', type: 'note', wide: true, value: '"' + ((item?.caption || '(no caption)').slice(0, 120)) + '" comes off the queue for good. Any photos or video stay in the athlete\'s media.' }, { id: 'ok', label: 'Yes, delete this post', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('content_queue').delete().eq('id', id)); await refresh('Post deleted'); }, 'Delete post'); return; }
    if ((el = g('[data-posted]'))) { run(sb.from('content_queue').update({ status: 'posted' }).eq('id', el.dataset.posted), 'Marked posted'); return; }
    if ((el = g('[data-assign]'))) { assignForm(el.dataset.assign); return; }
    if ((el = g('[data-pupload]'))) { const a = A.find(x => x.id === el.dataset.pupload); if (a) uploadMedia(a, true); return; }
    if ((el = g('[data-mnow]'))) { const m = MOVES[+el.dataset.mnow]; if (m) { el.disabled = true; run(sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'snooze', hide_until: iso(D(7)) }), 'Hidden for a week'); } return; }
    if ((el = g('[data-mdone]'))) { const m = MOVES[+el.dataset.mdone]; if (m) { el.disabled = true; moveDone(m); } return; }
    if ((el = g('[data-move]'))) { const m = MOVES[+el.dataset.move]; if (m) taskForm(m.a, null, { title: m.p, athlete: m.a, due: iso(D(m.due)), source: 'system' }); return; }
    if ((el = g('[data-dismiss]'))) { run(sb.from('alerts').update({ dismissed_at: new Date().toISOString() }).eq('id', el.dataset.dismiss), 'Dismissed'); return; }
    if ((el = g('tr[data-go]'))) { if (location.hash === '#portal') ptab = 'fit'; location.hash = el.dataset.go; }
  });
  view.addEventListener('submit', e => { if (e.target.id === 'audbar') { e.preventDefault(); const v = $('audq').value.trim(); openAudible(); if (v) ask(v); } });
  view.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.bmadd) { if (t.value) run(sb.from('book_members').insert({ book_id: t.dataset.bmadd, user_id: t.value }), pname(t.value) + ' added to ' + bookName(t.dataset.bmadd)); return; }
    if (t.dataset.athletebookadd) { if (t.value) run(sb.from('athlete_book_memberships').upsert({ athlete_id: t.dataset.athletebookadd, book_id: t.value, removed_at: null }, { onConflict: 'athlete_id,book_id' }), fullName(byId(t.dataset.athletebookadd)) + ' added to ' + bookName(t.value)); return; }
    if (t.dataset.shareadd) { if (t.value) run(sb.from('athlete_shares').insert({ athlete_id: t.dataset.shareadd, user_id: t.value }), 'Shared with ' + pname(t.value)); return; }
    if (t.dataset.rstat) { const a = byId(t.dataset.rstat); if (a) { a.rstat = t.value || null; const o = (RSTAT[a.lvl] || []).find(x => x[0] === a.rstat); const lab = t.closest('.rstat'); if (lab && o) { lab.style.setProperty('--sc', o[2]); t.querySelector('option[value=""]')?.remove(); } run(sb.from('athletes').update({ roster_status: a.rstat }).eq('id', a.id), fullName(a) + ': ' + (o ? o[1].toLowerCase() : 'status cleared')); } return; }
    if (t.dataset.tcol) { const v = t.value.toUpperCase(), s = SCHOOLS.find(x => x.id === t.dataset.tsch); if (s && isHex(v)) { s[t.dataset.tcol] = v; if (t.dataset.tcol === 'color_secondary' && !isHex(s.color_primary)) s.color_primary = '#2A2A2E'; run(sb.from('schools').update({ color_primary: s.color_primary, color_secondary: s.color_secondary || null }).eq('id', s.id), s.name + ' colors saved'); } return; }
    if (t.dataset.task) { const done = t.checked; run(sb.from('tasks').update({ stage: done ? 'done' : 'todo' }).eq('id', t.dataset.task), done ? 'Marked done' : 'Reopened'); }
    else if (t.id === 'move') movePortal(current(), t.value);
    else if (t.id === 'posted') { const a = current(); run(sb.from('portal_entries').update({ announcement_posted: t.checked }).eq('id', a.portal.id), t.checked ? 'Marked as announced' : 'Marked as not announced'); }
    else if (t.dataset.role) run(sb.from('profiles').update({ role: t.value }).eq('id', t.dataset.role), 'Role updated');
    else if (t.dataset.flag) run(sb.from('profiles').update({ [t.dataset.flag]: t.checked }).eq('id', t.dataset.pid), 'Access updated');
  });
  // drag cards between portal columns and prospect columns
  view.addEventListener('dragstart', e => { const c = e.target.closest('[data-drag],[data-pdrag]'); if (c) e.dataTransfer.setData('text/plain', (c.dataset.drag ? 'a:' + c.dataset.drag : 'p:' + c.dataset.pdrag)); });
  view.addEventListener('dragover', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) { e.preventDefault(); col.classList.add('drop-on'); } });
  view.addEventListener('dragleave', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) col.classList.remove('drop-on'); });
  view.addEventListener('drop', e => {
    const col = e.target.closest('[data-drop],[data-pdrop]'); if (!col) return;
    e.preventDefault(); col.classList.remove('drop-on');
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    if (kind === 'a' && col.dataset.drop) { const a = byId(id); if (a && (a.portal?.stage || 'considering') !== col.dataset.drop) movePortal(a, col.dataset.drop); }
    if (kind === 'p' && col.dataset.pdrop) { const p = PROSPECTS.find(x => x.id === id); if (p && p.stage !== col.dataset.pdrop) run(sb.from('prospects').update({ stage: col.dataset.pdrop }).eq('id', id), p.first_name + ' moved to ' + cap(col.dataset.pdrop)); }
  });
}
document.addEventListener('click', e => { const r = $('results'); if (r && !e.target.closest('.search')) r.style.display = 'none'; const m = $('menu'); if (m && !e.target.closest('.menu')) m.classList.remove('open'); });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ---------------- quick update: typed note -> update + task + date ---------------- */
let draft = null;
function openLog(prefill) { $('logtext').value = prefill; $('parsed').style.display = 'none'; $('filelog').disabled = true; draft = null; $('logdlg').showModal(); $('logtext').focus(); }
$('closelog').onclick = () => $('logdlg').close();
function whenFrom(s) {
  s = s.toLowerCase();
  if (/\btoday\b/.test(s)) return { n: 0 };
  if (/\btomorrow\b/.test(s)) return { n: 1 };
  const full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i++) { const w = full[i]; if (new RegExp('\\b(' + w + '|' + w.slice(0, 3) + ')\\b').test(s)) return { n: (i - today().getDay() + 7) % 7 || 7 }; }
  const m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (m) { const t = today(); let d = new Date(t.getFullYear(), MON.findIndex(x => x.toLowerCase() === m[1]), +m[2]); if (d < t) d.setFullYear(d.getFullYear() + 1); return { n: Math.round((d - t) / 864e5) }; }
  return null;
}
function teamNames() {
  const out = [];
  Object.values(PEOPLE).forEach(p => {
    const parts = (p.full_name || '').toLowerCase().split(/\s+/).filter(Boolean);
    const alts = [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null];
    if (parts[0] === 'harshit') alts.push('hershey'); if (parts[0] === 'hershey') alts.push('harshit');
    alts.filter(Boolean).forEach(n => out.push([n, p.id]));
  });
  WAITING.forEach(w => {
    [w.full_name, ...(w.aliases || [])].forEach(nm => {
      const parts = nm.toLowerCase().split(/\s+/).filter(Boolean);
      [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null]
        .filter(Boolean).forEach(n => { if (!out.some(x => x[0] === n)) out.push([n, 'w:' + w.id]); });
    });
  });
  return out.sort((a, b) => b[0].length - a[0].length);
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function readNote() {
  const s = $('logtext').value.trim().replace(/\b(Mr|Ms|Mrs|Dr)\./g, '$1'); if (!s) return;
  const low = s.toLowerCase();
  const a = A.find(x => new RegExp('\\b(' + reEsc(x.first) + '|' + reEsc(x.last) + ')\\b', 'i').test(s));
  const names = teamNames();
  const team = names.map(n => reEsc(n[0])).join('|') || 'zzzz';
  const sentences = s.split(new RegExp('(?<=[.!?])\\s+|[,;]\\s+(?=(?:' + team + ')\\b)', 'i')).map(x => x.trim()).filter(Boolean);
  const verb = /\b(send|cut|call|email|text|post|make|build|set up|schedule|follow up|check|confirm|edit|draft|get|book)\b/i;
  const taskS = sentences.find(x => new RegExp('^(' + team + ')\\b', 'i').test(x)) || sentences.find(x => verb.test(x));
  let who = null;
  if (taskS) { const lead = taskS.match(new RegExp('^(' + team + ')\\b', 'i')) || taskS.match(new RegExp('\\b(' + team + ')\\b', 'i')); if (lead) who = names.find(n => n[0] === lead[1].toLowerCase())?.[1] || null; }
  const updS = sentences.filter(x => x !== taskS).join(' ') || (taskS ? '' : s);
  const cat = /\bportal|entered|enter\b/.test(low) ? 'portal' : /\bvisit|offer|commit/.test(low) ? 'recruiting' : /\bdeal|nil|brand|contract|sponsor|signed with/.test(low) ? 'deal' : /\b(talked|called|spoke|texted|met)\b/.test(low) ? 'contact' : 'general';
  const due = taskS ? whenFrom(taskS) : null;
  const visitDay = /visit/i.test(updS) ? whenFrom(updS) : null;
  const visitSchool = visitDay ? ((updS.match(/\b(?:at|to)\s+([A-Z][\w&]*(?:\s+[A-Z][\w&]*)*)/) || [])[1] || '').replace(/\s*\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b.*$/, '').trim() || null : null;
  let title = taskS ? taskS.replace(new RegExp('^(' + team + ')[,:]?\\s*(needs to|should|can you|please|to)?\\s*', 'i'), '').replace(/\s*\b(by|before|on)?\s*(today|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day)\.?$/i, '').replace(/[.!]$/, '') : '';
  if (title) title = title[0].toUpperCase() + title.slice(1);
  draft = { raw: $('logtext').value.trim(), a, upd: updS, cat, task: taskS ? { t: title, who, due: due ? due.n : 3, guessed: !due } : null, visit: visitDay && a ? { d: visitDay.n, school: visitSchool } : null };
  $('parsed').innerHTML = `
    <div class="pi"><span>Athlete</span><div>${a ? esc(fullName(a)) : '<span style="color:var(--red)">No athlete found. It will be saved for review.</span>'}</div></div>
    ${updS ? `<div class="pi"><span>Update</span><div>${esc(updS)} <small class="sample">· ${cap(cat)}</small></div></div>` : ''}
    ${draft.task ? `<div class="pi"><span>New task</span><div>${esc(draft.task.t)}<br><small class="sample">${draft.task.who ? 'For ' + esc(pname(draft.task.who)) : '<span style="color:var(--red)">No one named, so you\'ll pick who it\'s for next</span>'} · due ${rel(draft.task.due)}${draft.task.guessed ? ' (no date given, so 3 days out)' : ''}</small></div></div>` : ''}
    ${draft.visit ? `<div class="pi"><span>Key date</span><div>${esc(a.first)}'s visit${draft.visit.school ? ' to ' + esc(draft.visit.school) : ''} on ${rel(draft.visit.d)} goes on Key dates</div></div>` : ''}`;
  $('parsed').style.display = 'block';
  $('filelog').disabled = false;
  $('filelog').textContent = a ? 'File it' : 'Save for review';
}
$('readlog').onclick = readNote;
$('logtext').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) readNote(); });
$('filelog').onclick = async () => {
  if (!draft) return;
  const d = draft; $('filelog').disabled = true;
  try {
    if (!d.a) {
      throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'needs_review' }));
      $('logdlg').close(); await refresh('Saved for review. Add the athlete\'s name to file it.'); return;
    }
    if (d.upd) throwIf(await sb.from('updates').insert({ athlete_id: d.a.id, author_id: me.id, source: 'quick_update', category: d.cat, body: d.upd }));
    if (d.task && d.task.who) throwIf(await sb.from('tasks').insert({ title: d.task.t, athlete_id: d.a.id, ...forCols([d.task.who]), created_by: me.id, due_date: iso(D(d.task.due)), source: 'quick_update' }));
    if (d.visit) throwIf(await sb.from('key_dates').insert({ title: fullName(d.a) + ' visit' + (d.visit.school ? ' · ' + d.visit.school : ''), kind: 'visit', starts_on: iso(D(d.visit.d)), athlete_id: d.a.id }));
    throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'processed', processed_at: new Date().toISOString(), result: { athlete: d.a.id, update: !!d.upd, task: d.task, visit: d.visit } }));
    $('logdlg').close();
    await refresh('Filed for ' + d.a.first + (d.task && d.task.who ? ' · task for ' + pname(d.task.who) : ''));
    if (d.task && !d.task.who) taskForm(d.a.id, null, { title: d.task.t, athlete: d.a.id, due: iso(D(d.task.due)), source: 'quick_update', msg: NEED_FOR });
  } catch (e) { fail(e); $('filelog').disabled = false; }
};

/* ---------------- login ---------------- */
function loginView(mode = 'in', msg = '') {
  me = null;
  root.innerHTML = `<div class="login">
    <section class="brand">
      <a class="logo" href="#" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a>
      <div><p class="kicker"><span class="pulse"></span>legacy arm · athlete relationship management</p><h1>Every athlete. <em>Every move.</em></h1><p>The portal board, recruiting, deals and tasks in one place, with the next move for every player waiting when you log in.</p></div>
      <div class="points"><div><span class="dot" style="background:var(--lime)"></span>portal windows and commitments</div><div><span class="dot" style="background:var(--amber)"></span>visits, offers and film</div><div><span class="dot" style="background:var(--ink)"></span>deals and renewals</div><div><span class="dot" style="background:var(--blue)"></span>who needs a check-in</div></div>
    </section>
    <form id="auth" novalidate>
      <h2>${mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h2>
      ${mode === 'up' ? '<div class="field"><label for="a_first">First name</label><input id="a_first" autocomplete="given-name"></div><div class="field"><label for="a_last">Last name</label><input id="a_last" autocomplete="family-name"></div>' : ''}
      <div class="field"><label for="a_email">Email</label><input id="a_email" type="email" autocomplete="email"></div>
      ${mode !== 'reset' ? `<div class="field"><label for="a_pass">Password</label><div class="password-wrap"><input id="a_pass" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"><button class="password-toggle" type="button" data-password-toggle="a_pass" aria-controls="a_pass" aria-pressed="false">Show</button></div></div>` : ''}
      <p class="err" id="a_err">${esc(msg)}</p>
      <button class="btn go" type="submit">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:14px">
        ${mode === 'in' ? '<button class="link" type="button" data-mode="up">New to the team? Create an account</button><button class="link" type="button" data-mode="reset">Forgot password</button>' : '<button class="link" type="button" data-mode="in">Back to sign in</button>'}
      </div>
    </form></div>`;
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => loginView(b.dataset.mode));
  root.querySelectorAll('[data-password-toggle]').forEach(b => b.onclick = () => {
    const input = $(b.dataset.passwordToggle);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-pressed', String(show));
    input.focus();
  });
  $('auth').onsubmit = async e => {
    e.preventDefault();
    const email = $('a_email').value.trim(), pass = $('a_pass')?.value || '', err = $('a_err');
    const back = location.origin + location.pathname;
    err.style.color = 'var(--red)';
    if (!email) { err.textContent = 'Enter your email.'; return; }
    if (mode === 'reset') { const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); err.style.color = 'var(--green)'; err.textContent = r.error ? r.error.message : 'Check your email for a reset link.'; return; }
    if (pass.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (mode === 'up') {
      const first = $('a_first').value.trim().replace(/\s+/g, ' '), last = $('a_last').value.trim().replace(/\s+/g, ' ');
      if (!first || !last) { err.textContent = 'Enter your first and last name.'; return; }
      const name = first + ' ' + last;
      const r = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name, first_name: first, last_name: last }, emailRedirectTo: back } });
      if (r.error) { err.textContent = r.error.message; return; }
      if (!r.data.session) { err.style.color = 'var(--green)'; err.textContent = 'Check your email to confirm your account, then sign in.'; }
      return;
    }
    const r = await sb.auth.signInWithPassword({ email, password: pass });
    if (r.error) err.textContent = r.error.message === 'Email not confirmed' ? 'Confirm your email first. Check your inbox for the link.' : r.error.message;
  };
}
function newPasswordView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><h1>New <em>password.</em></h1></div><span></span></section>
    <form id="np" novalidate><h2>New password</h2><div class="field"><label for="np_pass">Password</label><div class="password-wrap"><input id="np_pass" type="password" autocomplete="new-password"><button class="password-toggle" type="button" data-password-toggle="np_pass" aria-controls="np_pass" aria-pressed="false">Show</button></div></div><p class="err" id="np_err"></p><button class="btn go" type="submit">Save password</button></form></div>`;
  $('np').onsubmit = async e => {
    e.preventDefault();
    const p = $('np_pass').value; if (p.length < 8) { $('np_err').textContent = 'Use at least 8 characters.'; return; }
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { $('np_err').textContent = r.error.message; return; }
    start(session);
  };
}

/* ---------------- live refresh: teammates' changes show up without a reload ---------------- */
let liveT = null, livePending = false, liveCh = null, lastLoad = 0;
const liveBusy = () => $('formdlg')?.open || $('logdlg')?.open || !!document.activeElement?.matches?.('input,textarea,select,[contenteditable]');
function liveRefresh() {
  clearTimeout(liveT);
  liveT = setTimeout(async () => {
    if (!session || !isStaff()) return;
    if (document.hidden || liveBusy()) { livePending = true; return; }
    livePending = false;
    if (Date.now() - lastLoad < 1200) return; // our own save just reloaded
    const y = scrollY;
    try { await load(); await render(); scrollTo(0, y); } catch (e) { console.warn('live refresh', e); }
  }, 800);
}
function startLive() {
  if (liveCh || !isStaff()) return;
  if (sb.channel) liveCh = sb.channel('arm-live').on('postgres_changes', { event: '*', schema: 'public' }, liveRefresh).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { livePending = false; lastLoad = 0; liveRefresh(); } });
  ['formdlg', 'logdlg'].forEach(id => $(id)?.addEventListener('close', () => { if (livePending) liveRefresh(); }));
  document.addEventListener('focusout', () => { if (livePending) liveRefresh(); });
  setInterval(() => { if (!document.hidden) { lastLoad = 0; liveRefresh(); } }, 5 * 60 * 1000); // safety net if the live link drops
}

/* ---------------- start ---------------- */
async function start(s) {
  session = s;
  if (!s) { loginView(); return; }
  root.innerHTML = '<div class="loading">Loading your board…</div>';
  try {
    await load();
    if (!me) { loginView('in', 'Your account is signed in but has no team profile yet. Ask Mr. Malloy to check the Team page.'); return; }
    if (me.role === 'athlete') { location.replace('athlete/'); return; }
    if (me.role === 'pending') { pendingView(); return; }
    if (!isStaff() && me.role !== 'partner') { loginView('in', 'Your account doesn\'t have access yet.'); return; }
    shell(); render(); startLive();
  } catch (e) { root.innerHTML = `<div class="loading">Couldn't load Legacy ARM: ${esc(e.message || e)}</div>`; }
}
let started = false;
sb.auth.onAuthStateChange((event, s) => {
  // Keep this callback synchronous: supabase-js can deadlock on awaits here.
  if (event === 'PASSWORD_RECOVERY') { session = s; setTimeout(newPasswordView, 0); return; }
  if (event === 'SIGNED_OUT') { started = false; session = null; setTimeout(() => loginView(), 0); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { session = s; return; }
  if (s && !started) { started = true; setTimeout(() => start(s), 0); }
  else if (!s && event === 'INITIAL_SESSION') setTimeout(() => loginView(), 0);
});
 + Number(a.raw.projection_college_annual_earnings).toLocaleString('en-US')}</td><td class="mono">${a.raw.college_annual_earnings == null ? '–' : ' `<span class="score">${a.score.score}</span> <span class="mono">${kfmt(a.score.followers)}</span>` : '<span class="mono">–</span>'}</td>
      <td style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</td><td class="mono">${TASKS.filter(t => !t.done && t.a === a.id).length}</td>
      <td class="prio"><div class="rowctl arrows"><span class="mono">${rosterSort === 'priority' ? idx + 1 : ''}</span><button type="button" class="arw" data-rmove="${a.id}" data-dir="-1" aria-label="Move ${esc(fullName(a))} up"${rosterSaving || up || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="arw" data-rmove="${a.id}" data-dir="1" aria-label="Move ${esc(fullName(a))} down"${rosterSaving || down || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></td></tr>`;
  }).join('')}</tbody></table></div></div>` : empty('No athletes yet. Add your first one.')}</div>`;
}

const schoolTable = a => a.schools.length ? `<div class="scroll"><table><thead><tr><th>school</th><th>stage</th><th>date</th><th>contact</th><th>fit</th></tr></thead><tbody>${a.schools.map(x => { const f = a.fit.find(y => y.sid === x.sid); return `<tr><td>${esc(x.n)}</td><td>${st(RCOL[x.s] || 'var(--grey)', RSTAGE[x.s] || x.s)}</td><td class="mono">${x.d == null ? '' : fmt(x.d).toLowerCase()}</td><td style="color:var(--mute)">${esc(x.coach)}</td><td class="mono">${f?.overall ?? x.fit ?? ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No schools yet.');

function vRecruiting() {
  const hs = A.filter(a => a.lvl === 'hs');
  const off = a => a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit', 'committed', 'signed'].includes(x.s)).length;
  return `<div class="pagehead"><div><p class="kicker">${pl(hs.length, 'prospect')} · ${pl(hs.reduce((n, a) => n + off(a), 0), 'offer')} between them</p><h1>High school <em>recruiting.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'Ask about visits')}<button class="btn" type="button" data-act="add-athlete">Add prospect</button></div></div>
  <div class="dash">
    ${panel('Offers by athlete', '', hbars(hs.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: off(a), color: 'var(--amber)' }))), 's6')}
    ${panel('Class breakdown', '', donut([...new Set(hs.map(a => a.cls))].sort().map((c, i) => ({ label: 'Class of ' + (c || '?'), value: hs.filter(a => a.cls === c).length, color: ['var(--lime)', 'var(--amber)', 'var(--blue)', 'var(--coral)'][i % 4] }))), 's6 dn')}
  </div>
  ${panel('Prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>athlete</th><th>class</th><th>offers</th><th>next visit</th><th>status</th><th>best fit</th></tr></thead><tbody>
  ${hs.map(a => { const v = a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0], top = a.schools.find(x => x.s === 'committed' || x.s === 'signed'), f = a.fit[0];
    return `<tr class="go" data-go="#a-${a.id}"><td><div class="who">${AV(a, 'sm')}<div><div class="nm">${esc(fullName(a))}</div><span class="mono">${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></div></div></td><td class="mono">${a.cls || ''}</td><td class="mono">${off(a)}</td><td>${v ? esc(v.n) + ' <span class="mono">' + fmt(v.d).toLowerCase() + '</span>' : '<span class="mono">–</span>'}</td><td>${top ? st('var(--lime)', 'Committed · ' + top.n) : st('var(--ink)', 'Open')}</td><td>${f ? esc(f.n) + ' <span class="mono">' + f.overall + '</span>' : '<span class="mono">–</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6">' + empty('No high school prospects yet.') + '</td></tr>'}
  </tbody></table></div>`, 'mt')}`;
}

const PSTAGES = [['new', 'New', 'var(--grey)'], ['contacted', 'Contacted', 'var(--ink)'], ['evaluating', 'Evaluating', 'var(--blue)'], ['meeting', 'Meeting', 'var(--amber)'], ['signed', 'Signed', 'var(--lime)'], ['passed', 'Passed', 'var(--dim)']];
function vProspects() {
  const act = PROSPECTS.filter(p => p.stage !== 'passed');
  const srcs = [...new Set(PROSPECTS.map(p => p.referral_source || 'Other'))];
  const conv = PROSPECTS.length ? Math.round(PROSPECTS.filter(p => p.stage === 'signed').length / PROSPECTS.length * 100) : 0;
  const due = PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length;
  return `<div class="pagehead"><div><p class="kicker">referrals and leads · ${act.length} in the pipeline</p><h1>Prospect <em>pipeline.</em></h1></div><div class="acts">${audBtn('prospects', 'Who to follow up with')}<button class="btn go" type="button" data-act="add-prospect">Add prospect</button></div></div>
  <div class="kpis k4">
    ${kpi('in the pipeline', act.filter(p => p.stage !== 'signed').length, '', 'hot')}
    ${kpi('meetings set', PROSPECTS.filter(p => p.stage === 'meeting').length, '')}
    ${kpi('follow-ups due', due, 'today or earlier', due ? 'bad' : '')}
    ${kpi('signed rate', conv + '%', PROSPECTS.filter(p => p.stage === 'signed').length + ' signed of ' + PROSPECTS.length)}
  </div>
  <div class="pboard">${PSTAGES.slice(0, 5).map(([k, t, c]) => { const list = PROSPECTS.filter(p => p.stage === k); return `<section class="col" data-pdrop="${k}"><div class="colh"><span><span class="dot" style="background:${c}"></span>${t}</span><em>${list.length}</em></div>
    ${list.map(p => `<button class="card pc" type="button" data-prospect="${p.id}" draggable="true" data-pdrag="${p.id}"><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><div class="meta">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</div>
      <div class="foot"><span class="flag">${esc(p.referred_by ? 'via ' + p.referred_by : p.referral_source || '')}</span>${ini(p.owner_id)}</div>
      ${p.next_step ? `<div class="meta" style="margin-top:8px;color:${p.next_step_on && offset(p.next_step_on) <= 0 ? 'var(--red)' : 'var(--mute)'}">${esc(p.next_step)}${p.next_step_on ? ' · ' + rel(offset(p.next_step_on)).toLowerCase() : ''}</div>` : ''}</button>`).join('') || '<div class="empty">None</div>'}</section>`; }).join('')}</div>
  <div class="dash mt">
    ${panel('Where referrals come from', '', hbars(srcs.map(s => ({ label: s, value: PROSPECTS.filter(p => (p.referral_source || 'Other') === s).length, color: 'var(--lime)' }))), 's5')}
    ${panel('All prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>stage</th><th>referred by</th><th>next step</th><th>owner</th></tr></thead><tbody>${PROSPECTS.map(p => `<tr class="go" data-prospect="${p.id}"><td><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><span class="mono">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</span></td><td>${st((PSTAGES.find(s => s[0] === p.stage) || [])[2] || 'var(--grey)', cap(p.stage))}</td><td>${esc(p.referred_by || p.referral_source || '')}</td><td>${esc(p.next_step || '')}${p.next_step_on ? ' <span class="mono">' + fmt(offset(p.next_step_on)).toLowerCase() + '</span>' : ''}</td><td>${esc(pname(p.owner_id))}</td></tr>`).join('') || '<tr><td colspan="5">' + empty('No prospects yet.') + '</td></tr>'}</tbody></table></div>`, 's7')}
  </div>`;
}

function vDeals() {
  const all = A.flatMap(a => a.deals.map(d => ({ ...d, a })));
  const live = all.filter(d => d.s === 'active' || d.s === 'signed'), pipe = all.filter(d => d.s === 'negotiating' || d.s === 'lead');
  const ending = live.filter(d => d.end != null && d.end >= 0 && d.end <= 30), sum = l => l.reduce((n, d) => n + (d.v || 0), 0), m = canMoney();
  const byA = A.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: a.deals.filter(d => d.s === 'active' || d.s === 'signed').reduce((n, d) => n + (d.v || 0), 0), color: 'var(--lime)' })).filter(x => x.value).sort((x, y) => y.value - x.value);
  return `<div class="pagehead"><div><p class="kicker">${pl(live.length, 'live deal')} · ${pipe.length} in negotiation · ${ending.length} ending in 30 days</p><h1>Deals & <em>business.</em></h1></div><div class="acts">${canMoney() ? audBtn('deals ending', 'What deals end soon?') : ''}${m ? '<button class="btn" type="button" data-act="add-deal">Add deal</button>' : ''}</div></div>
  ${m ? `<div class="kpis k4">${kpi('live deal value', money0(sum(live)), pl(live.length, 'deal'), 'hot')}${kpi('in negotiation', money0(sum(pipe)), pl(pipe.length, 'deal'))}${kpi('ending in 30 days', ending.length, ending.map(d => d.b).slice(0, 2).join(', '))}${kpi('athletes with a deal', new Set(live.map(d => d.a.id)).size, 'of ' + A.length)}</div>
    <div class="dash">${panel('Live value by athlete', '', hbars(byA.slice(0, 6), { fmt: money0 }), 's7')}${panel('Deals by stage', '', donut(['lead', 'negotiating', 'signed', 'active', 'completed'].map(s => ({ label: cap(s), value: all.filter(d => d.s === s).length, color: dealCol(s) })).map((p, i) => i === 0 ? { ...p, color: 'rgba(255,255,255,.28)' } : p)), 's5 dn')}</div>`
    : `<div class="lock">${lockIcon()}Deal amounts are hidden for your role. You can still see every brand, stage and end date.</div>`}
  ${panel('All deals', '', all.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>athlete</th><th>type</th><th>stage</th><th>ends</th><th>value</th>${canMoney() ? '<th></th>' : ''}</tr></thead><tbody>
  ${all.sort((x, y) => (x.end ?? 999) - (y.end ?? 999)).map(d => `<tr class="go" data-go="#a-${d.a.id}"><td><div class="nm">${esc(d.b)}</div></td><td>${esc(fullName(d.a))}</td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td>
    <td class="mono" style="color:${d.end != null && d.end >= 0 && d.end <= 30 && d.s !== 'completed' ? 'var(--amber)' : 'inherit'}">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td>
    <td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : m ? '' : '<span class="mono">hidden</span>'}</td>${canMoney() ? `<td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt')}`;
}

const KSTAT = { draft: 'var(--grey)', sent: 'var(--amber)', signed: 'var(--neon)', expired: 'var(--red)', terminated: 'var(--dim)' };
const contractTable = (list, showA) => list.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th>${showA ? '<th>athlete</th>' : ''}<th>type</th><th>status</th><th>term</th><th>value</th><th>e-sign</th><th>file</th></tr></thead><tbody>
  ${list.map(k => { const a = byId(k.athlete_id), end = offset(k.end_date); return `<tr><td><div class="nm">${esc(k.title)}</div><span class="mono">${esc((k.counterparty || '').toLowerCase())}</span></td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td>${esc(({ agency: 'Agency', nil: 'NIL', marketing: 'Marketing', endorsement: 'Endorsement' })[k.kind] || cap(k.kind))}</td><td>${st(KSTAT[k.status] || 'var(--grey)', cap(k.status))}</td>
    <td class="mono" style="color:${k.status === 'signed' && end != null && end >= 0 && end <= 45 ? 'var(--amber)' : 'inherit'}">${k.start_date ? fmt(offset(k.start_date)).toLowerCase() : ''}${k.end_date ? ' → ' + fmt(end).toLowerCase() : ''}</td>
    <td>${k.value_cents != null ? `<span class="money">${money(k.value_cents / 100)}</span>` : '<span class="mono">–</span>'}</td>
    <td>${k.esign_provider ? `<span class="tag">${esc(k.esign_provider.toLowerCase())}</span>` : `<button class="btn sm" type="button" data-esign="${k.id}">Send to sign</button>`}</td>
    <td>${k.file_path ? `<button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : `<button class="btn sm" type="button" data-kupload="${k.id}">Upload</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No contracts yet.');
const LEGACYK = k => k.kind === 'agency';
const VF = [['all', 'Everything'], ['legacy', 'Agreements with Legacy'], ['nil', 'NIL and brand deals'], ['expiring', 'Ending in 60 days'], ['nofile', 'Missing a file'], ['out', 'Out for signature']];
const vaultMatch = k => vaultF === 'legacy' ? LEGACYK(k) : vaultF === 'nil' ? !LEGACYK(k) : vaultF === 'expiring' ? (() => { const e = offset(k.end_date); return k.status === 'signed' && e != null && e >= 0 && e <= 60; })() : vaultF === 'nofile' ? !k.file_path : vaultF === 'out' ? k.status === 'sent' : true;
function vContracts() {
  if (!canMoney()) return `<div class="pagehead"><div><h1>Contract <em>vault.</em></h1></div></div><div class="lock">${lockIcon()}Contracts are hidden for your role.</div>`;
  const signed = CONTRACTS.filter(k => k.status === 'signed');
  const ending = signed.filter(k => { const e = offset(k.end_date); return e != null && e >= 0 && e <= 60; });
  const list = CONTRACTS.filter(vaultMatch);
  const groups = A.map(a => ({ a, ks: list.filter(k => k.athlete_id === a.id) })).filter(g => g.ks.length);
  return `<div class="pagehead"><div><p class="kicker">every agreement with Legacy and every NIL deal, in one place</p><h1>Contract <em>vault.</em></h1></div><div class="acts">${audBtn('deals ending', 'What ends soon?')}<button class="btn go" type="button" data-act="add-contract">Add to vault</button></div></div>
  <div class="kpis k4">${kpi('in the vault', CONTRACTS.length, CONTRACTS.filter(k => k.file_path).length + ' with files', 'hot')}${kpi('signed with Legacy', CONTRACTS.filter(k => LEGACYK(k) && k.status === 'signed').length, 'of ' + A.length + ' athletes')}${kpi('NIL and brand', CONTRACTS.filter(k => !LEGACYK(k)).length, money0(CONTRACTS.filter(k => !LEGACYK(k) && k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)) + ' signed value')}${kpi('ending in 60 days', ending.length, ending.map(k => k.counterparty).slice(0, 2).join(', '), ending.length ? 'bad' : '')}</div>
  <div class="chips">${VF.map(([k, t]) => `<button class="chip${vaultF === k ? ' on' : ''}" data-vf="${k}" type="button">${t}</button>`).join('')}</div>
  ${groups.length ? `<div class="vault">${groups.map(g => `<section class="panel"><header><a class="who" href="#a-${g.a.id}">${AV(g.a, 'sm')}<h2>${esc(fullName(g.a))}</h2></a><div class="pr"><span class="mono">${pl(g.ks.length, 'document')}</span></div></header><div class="pb">${contractTable(g.ks, false)}</div></section>`).join('')}</div>` : empty(CONTRACTS.length ? 'Nothing matches this filter.' : 'The vault is empty. Add each athlete\'s Legacy agreement and their NIL contracts with "Add to vault".')}
  <p class="mono mt">files are stored privately and open with a link that expires after 10 minutes. e-signature needs a DocuSign account.</p>`;
}
function athleteVault(a) {
  if (!canMoney()) return `<div class="lock">${lockIcon()}Contracts and deal amounts are hidden for your role.</div>` + panel('Deals & business', '', a.deals.length ? `<div class="scroll"><table><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th></tr></thead><tbody>${a.deals.map(d => `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td></tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt');
  const ks = CONTRACTS.filter(k => k.athlete_id === a.id), leg = ks.filter(LEGACYK), nil = ks.filter(k => !LEGACYK(k));
  const hasLegacy = leg.some(k => k.status === 'signed');
  return portalPanel(a) + `<div class="kpis k4 inner">${kpi('legacy agreement', hasLegacy ? 'Signed' : leg.length ? cap(leg[0].status) : 'None', hasLegacy ? (leg.find(k => k.status === 'signed').end_date ? 'ends ' + fmt(offset(leg.find(k => k.status === 'signed').end_date)).toLowerCase() : '') : 'add it to the vault', hasLegacy ? 'hot' : 'bad')}${kpi('NIL contracts', nil.length, nil.filter(k => k.status === 'signed').length + ' signed')}${kpi('NIL value signed', money0(nil.filter(k => k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)), '')}${kpi('missing files', ks.filter(k => !k.file_path).length, ks.some(k => !k.file_path) ? 'upload the PDFs' : 'all on file', ks.some(k => !k.file_path) ? 'bad' : '')}</div>
  <div class="dash">
    ${panel('Agreements with Legacy', '<button class="btn sm go" type="button" data-act="add-legacy-a">Add agreement</button>', contractTable(leg, false), 's12')}
    ${panel('NIL and brand contracts', '<button class="btn sm" type="button" data-act="add-contract-a">Add contract</button>', contractTable(nil, false), 's12')}
    ${panel('Deals', '<button class="btn sm" type="button" data-act="add-deal-a">Add deal</button>', a.deals.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th><th>value</th><th>contract</th><th></th></tr></thead><tbody>${a.deals.map(d => { const k = CONTRACTS.find(x => x.deal_id === d.id); return `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td><td>${d.v != null ? `<span class="money">${money(d.v)}</span>` : ''}</td><td>${k ? st(KSTAT[k.status] || 'var(--grey)', cap(k.status)) + (k.file_path ? ` <button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : '') : `<button class="btn sm" type="button" data-dealk="${d.id}">Add contract</button>`}</td><td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No deals yet.'), 's12')}
  </div>`;
}

/* ---------------- stats and grades ---------------- */
const SRCN = { manual: 'Entered by staff', cfbd: 'CollegeFootballData', pff: 'PFF grades (typed in)', maxpreps: 'MaxPreps', other: 'Other' };
const STATLAB = { YDS: 'yards', TD: 'TDs', INT: 'INTs', CAR: 'carries', REC: 'catches', YPC: 'yds/carry', YPR: 'yds/catch', COMPLETIONS: 'completions', ATT: 'attempts', PCT: 'comp %', TOT: 'tackles', SOLO: 'solo', SACKS: 'sacks', TFL: 'TFL', PD: 'pass breakups', QB_HUR: 'QB hurries', LONG: 'long', FUM: 'fumbles' };
const flatStats = st => { const out = []; Object.entries(st || {}).forEach(([k, v]) => { if (v && typeof v === 'object') Object.entries(v).forEach(([k2, v2]) => out.push([k, k2, v2])); else out.push(['', k, v]); }); return out; };
const gradeCol = v => v >= 80 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : v >= 60 ? 'var(--amber)' : 'var(--red)';
function statsTab(a) {
  const pff = a.stats.filter(x => x.source === 'pff'), box = a.stats.filter(x => x.source !== 'pff');
  const latest = box[0], lg = pff[0];
  const head = latest ? flatStats(latest.stats).filter(x => typeof x[2] === 'number').slice(0, 3) : [];
  const q = encodeURIComponent(fullName(a) + ' ' + (a.school || '') + ' football');
  const links = [['ESPN', 'site:espn.com'], ['On3', 'site:on3.com'], ['247Sports', 'site:247sports.com'], [a.lvl === 'hs' ? 'MaxPreps' : 'Hudl', a.lvl === 'hs' ? 'site:maxpreps.com' : 'site:hudl.com']];
  return `<div class="kpis k4 inner">
    ${kpi(lg ? 'PFF overall ' + lg.season : 'PFF overall', lg?.stats?.overall ?? '–', lg ? (lg.stats.snaps ? lg.stats.snaps + ' snaps' : 'typed in by staff') : 'add grades by hand', lg && lg.stats.overall >= 75 ? 'hot' : '')}
    ${head.map(([c, k, v]) => kpi(((STATLAB[k] || k.toLowerCase()) + ' ' + latest.season).trim(), typeof v === 'number' && v % 1 ? v.toFixed(1) : v, (c ? c.toLowerCase() + ' · ' : '') + (latest.games ? latest.games + ' games' : SRCN[latest.source]))).join('')}
    ${Array.from({ length: Math.max(0, 3 - head.length) }, (_, i) => kpi(i === 0 ? 'season stats' : i === 1 ? 'seasons logged' : 'sources', i === 0 ? '–' : i === 1 ? new Set(box.map(x => x.season)).size : new Set(a.stats.map(x => x.source)).size, i === 0 ? 'none yet' : '')).join('')}
  </div>
  <div class="dash">
    ${panel('Season stats', `${a.lvl === 'college' ? '<button class="btn sm go" type="button" data-act="pull-stats">Pull from CollegeFootballData</button>' : ''}<button class="btn sm" type="button" data-act="add-stats">Add stats</button>`, box.length ? box.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${esc([x.team, x.games ? x.games + ' games' : '', SRCN[x.source] || x.source].filter(Boolean).join(' · ').toLowerCase())}</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete this season">×</button></div><div class="sgrid">${flatStats(x.stats).map(([c, k, v]) => `<div><span>${esc(((c ? c + ' ' : '') + (STATLAB[k] || k)).toLowerCase())}</span><b>${esc(typeof v === 'number' && v % 1 ? v.toFixed(1) : v)}</b></div>`).join('')}</div>${x.notes ? `<p class="mono">${esc(x.notes)}</p>` : ''}</div>`).join('') : empty(a.lvl === 'college' ? 'No stats yet. Pull them from CollegeFootballData or add them by hand.' : 'No stats yet. Add them by hand from MaxPreps or Hudl.'), 's7')}
    ${panel('PFF grades', '<button class="btn sm" type="button" data-act="add-pff">Add grades</button>', pff.length ? pff.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${x.stats.snaps ? x.stats.snaps + ' snaps · ' : ''}typed in by staff</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete these grades">×</button></div>${hbars(Object.entries(x.stats).filter(([k, v]) => k !== 'snaps' && typeof v === 'number').map(([k, v]) => ({ label: cap(k.replace(/_/g, ' ')), value: v, color: gradeCol(v) })), { max: 100, fmt: v => v.toFixed(1) })}</div>`).join('') : empty('No grades yet. Someone with PFF access can type them in here.'), 's5')}
    ${panel('Look up', '', `<div class="links">${links.map(([n, site]) => `<a class="btn sm" href="https://www.google.com/search?q=${q}+${encodeURIComponent(site)}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}${a.film ? `<a class="btn sm go" href="${esc(a.film)}" target="_blank" rel="noopener">Film ↗</a>` : ''}</div>`, 's12')}
  </div>`;
}

function vContent() {
  const pend = MEDIA.filter(m => m.status === 'new');
  return `<div class="pagehead"><div><p class="kicker">posts, media and partner uploads</p><h1>Content <em>studio.</em></h1></div><div class="acts">${audBtn('Brief me', 'Ask Audible')}<a class="btn" href="${STUDIO_URL}">Make it in Legacy Studio</a><button class="btn go" type="button" data-act="new-post">New post</button></div></div>
  <div class="kpis k4">${kpi('waiting for review', pend.length, 'partner uploads', pend.length ? 'hot' : '')}${kpi('posts queued', QUEUE.filter(q => q.status !== 'posted').length, QUEUE.filter(q => q.status === 'scheduled').length + ' scheduled')}${kpi('posts this month', A.reduce((n, a) => n + a.posts.filter(p => offset(p.posted_on) >= -30).length, 0), 'across all athletes')}${kpi('total reach', kfmt(A.reduce((n, a) => n + (a.score?.followers || 0), 0)), '')}</div>
  <div class="dash">
    ${panel('Post queue', '', queueTable(QUEUE, true), 's7')}
    ${panel('Top posts this month', '', hbars(A.flatMap(a => a.posts.map(p => ({ ...p, a }))).filter(p => offset(p.posted_on) >= -30).sort((x, y) => ((y.likes || 0) + (y.views || 0) / 20) - ((x.likes || 0) + (x.views || 0) / 20)).slice(0, 6).map(p => ({ label: p.a.first + ' · ' + p.platform, href: '#a-' + p.a.id, value: p.likes || 0, color: 'var(--coral)' })), { fmt: v => kfmt(v) + ' likes' }), 's5')}
  </div>
  ${panel('Media library', '<span class="mono">uploads from staff and partners</span>', mediaGrid(MEDIA, true), 'mt')}`;
}
const QSTAT = { draft: 'var(--grey)', ready: 'var(--ink)', scheduled: 'var(--amber)', posted: 'var(--neon)' };
const queueTable = (list, showA) => list.length ? `<div class="scroll"><table><thead><tr><th>post</th>${showA ? '<th>athlete</th>' : ''}<th>where</th><th>when</th><th>status</th><th></th></tr></thead><tbody>${list.map(q => { const a = byId(q.athlete_id); return `<tr><td>${esc((q.caption || '').slice(0, 80))}${q.media_ids?.length ? ' <span class="mono">· ' + pl(q.media_ids.length, 'file') + '</span>' : ''}</td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td class="mono">${esc((q.platforms || []).join(', '))}</td><td class="mono">${q.scheduled_for ? stamp(q.scheduled_for) : '–'}</td><td>${st(QSTAT[q.status] || 'var(--grey)', cap(q.status))}</td><td><span class="qacts">${q.status !== 'posted' ? `<button class="btn sm" type="button" data-posted="${q.id}">Mark posted</button>` : ''}<button class="btn sm del" type="button" data-delq="${q.id}" aria-label="Delete this post">Delete</button></span></td></tr>`; }).join('')}</tbody></table></div>` : empty('Nothing queued. Start a post from an athlete\'s page or New post.');
function mediaGrid(list, showA) {
  if (!list.length) return empty('No media yet. Upload photos or video from an athlete\'s page.');
  return `<div class="mgrid">${list.map(m => { const a = byId(m.athlete_id), img = /^image\//.test(m.mime_type || ''), drv = isDrivePath(m.file_path); return `<figure class="mtile"><div class="mthumb" data-thumb="${esc(m.file_path)}" data-img="${img && !drv ? 1 : 0}">${drv ? `<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(driveThumb(drivePathId(m.file_path)))}" onerror="this.remove()"><span class="mono mdrive">google drive${img ? '' : ' · ' + esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>` : img ? '' : `<span class="mono">${esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>`}</div>
    <figcaption><b>${esc(m.caption || m.file_name || 'Upload')}</b><span class="mono">${showA && a ? esc(fullName(a).toLowerCase()) + ' · ' : ''}${esc(pname(m.uploaded_by).toLowerCase())} · ${stamp(m.created_at)}</span>
    <span class="mact">${st(m.status === 'new' ? 'var(--amber)' : m.status === 'approved' ? 'var(--neon)' : m.status === 'rejected' ? 'var(--red)' : 'var(--ink)', cap(m.status))}${m.status === 'new' && isStaff() ? `<button class="btn sm" type="button" data-mstat="approved" data-mid="${m.id}">Approve</button><button class="btn sm" type="button" data-mstat="rejected" data-mid="${m.id}">Reject</button>` : ''}<button class="btn sm" type="button" data-file="${esc(m.file_path)}">Open</button></span></figcaption></figure>`; }).join('')}</div>`;
}
async function loadThumbs() {
  const els = [...document.querySelectorAll('[data-thumb][data-img="1"]')]; if (!els.length) return;
  const r = await sb.storage.from('athlete-files').createSignedUrls(els.map(e => e.dataset.thumb), 3600);
  (r.data || []).forEach((x, i) => { if (x.signedUrl) { const im = new Image(); im.alt = ''; im.loading = 'lazy'; im.src = x.signedUrl; els[i].appendChild(im); } });
}

function vTasks() {
  const people = [...teamList(), ...WAITING.map(w => ({ id: 'w:' + w.id, name: w.full_name.split(/\s+/)[0] }))];
  const chips = [['mine', 'Mine'], ['all', 'Everyone'], ...people.map(p => [p.id, p.name]), ['done', 'Done']].map(([k, t]) =>
    `<button class="chip${tfilter === k ? ' on' : ''}" data-tf="${esc(k)}" type="button">${esc(t)}</button>`).join('');
  let list = TASKS.filter(t => tfilter === 'done' ? t.done : !t.done);
  if (tfilter === 'mine') list = list.filter(t => t.whoAll.includes(me.id)); else if (PEOPLE[tfilter] || waitOf(tfilter)) list = list.filter(t => t.whoAll.includes(tfilter));
  const groups = [['Overdue', list.filter(t => !t.done && t.due != null && t.due < 0)], ['Today', list.filter(t => !t.done && t.due === 0)], ['This week', list.filter(t => !t.done && t.due > 0 && t.due <= 7)], ['Later', list.filter(t => !t.done && (t.due == null || t.due > 7))], ['Finished', list.filter(t => t.done)]].filter(g => g[1].length);
  const open = TASKS.filter(t => !t.done), late = open.filter(t => t.due != null && t.due < 0).length;
  return `<div class="pagehead"><div><p class="kicker">${open.length} open across the team · <span style="color:${late ? 'var(--red)' : 'inherit'}">${late} overdue</span></p><h1>Tasks.</h1></div><div class="acts">${audBtn('What\'s overdue?', 'What\'s overdue?')}<button class="btn go" type="button" data-act="add-task">New task</button></div></div>
  <div class="dash">${panel('Open by person', '', hbars(people.map(p => ({ label: p.name, value: open.filter(t => t.whoAll.includes(p.id)).length, color: open.some(t => t.whoAll.includes(p.id) && t.due != null && t.due < 0) ? 'var(--red)' : 'var(--ink)' }))), 's6')}${panel('Due over the next 7 days', '', cols(Array.from({ length: 7 }, (_, i) => ({ label: i === 0 ? 'today' : WK[D(i).getDay()].toLowerCase(), value: open.filter(t => t.due === i).length, hi: i === 0 }))), 's6')}</div>
  <div class="chips mt">${chips}</div>
  <div class="dash">${groups.map(([g, l]) => panel(g === 'Overdue' ? '<span style="color:var(--red)">Overdue</span>' : g, `<span class="mono">${l.length}</span>`, l.sort((a, b) => (a.due ?? 999) - (b.due ?? 999)).map(t => taskRow(t)).join(''), 's12')).join('') || empty('No tasks here.')}</div>`;
}

const KLABEL = { task: 'team tasks', portal: 'portal window', visit: 'college visit', game: 'game', deal: 'deal ends', birthday: 'birthday', meeting: 'meeting', prospect: 'prospect follow-up', other: 'other' };
function vCalendar() {
  const types = Object.keys(KLABEL);
  if (!calTypes) calTypes = new Set(types);
  const base = today(); base.setDate(1); base.setMonth(base.getMonth() + calMonth);
  const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  if (!calSeenTask) { calTypes.add('task'); calSeenTask = true; }
  const mine = TASKS.filter(t => !t.done && t.due != null).map(t => ({ t: t.t, k: 'task', kind: 'task', d: t.due, a: t.a, task: t.id }));
  const ev = [...KEYDATES, ...mine].filter(k => k.d != null && calTypes.has(k.k));
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<div class="cd off"></div>');
  for (let dd = 1; dd <= days; dd++) {
    const off = Math.round((new Date(y, m, dd) - today()) / 864e5);
    const list = ev.filter(k => k.d === off || (k.kind === 'portal_window' && k.end != null && off > k.d && off <= k.end));
    cells.push(`<div class="cd${off === 0 ? ' now' : ''}${off < 0 ? ' past' : ''}"><span class="cn">${dd}</span>${list.slice(0, 3).map(k => `<a class="ce" ${k.task ? `href="javascript:void 0" data-etask="${k.task}"` : k.a ? `href="#a-${k.a}"` : ''} style="--c:${KCOL[k.k] || 'var(--grey)'}" title="${esc(k.t)}">${esc(k.t)}</a>`).join('')}${list.length > 3 ? `<span class="mono">+${list.length - 3} more</span>` : ''}</div>`);
  }
  const up = ev.filter(k => k.d >= 0).sort((a, b) => a.d - b.d).slice(0, 14);
  return `<div class="pagehead"><div><p class="kicker">team tasks, games, visits, portal windows, birthdays, deals and follow-ups</p><h1>The <em>calendar.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'What\'s this week?')}<button class="btn go" type="button" data-act="add-date">Add event</button></div></div>
  <div class="chips">${types.map(t => `<button class="chip${calTypes.has(t) ? ' on' : ''}" data-ctype="${t}" type="button"><span class="dot" style="background:${KCOL[t]};margin-right:6px"></span>${KLABEL[t]}</button>`).join('')}</div>
  <div class="dash">
    ${panel(`${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m]} <em>${y}</em>`, '<button class="btn sm" type="button" data-cal="-1">←</button><button class="btn sm" type="button" data-cal="0">Today</button><button class="btn sm" type="button" data-cal="1">→</button>', `<div class="cal"><div class="cw">${WK.map(w => `<span>${w.toLowerCase()}</span>`).join('')}</div><div class="cg">${cells.join('')}</div></div>`, 's8')}
    ${panel('Coming up', '', up.map(k => `<div class="row"><span class="dot" style="background:${KCOL[k.k] || 'var(--grey)'}"></span><div><p>${k.task ? `<a href="javascript:void 0" data-etask="${k.task}">${esc(k.t)}</a>` : k.a ? `<a href="#a-${k.a}">${esc(k.t)}</a>` : esc(k.t)}</p><small>${esc(KLABEL[k.k] || k.k)} · ${fmt(k.d).toLowerCase()}</small></div><span class="due">${rel(k.d).toLowerCase()}${k.id ? edBtn('data-ekd', k.id, 'Edit date: ' + k.t) : ''}</span></div>`).join('') || empty('Nothing coming up.'), 's4')}
  </div>
  ${!canPrivate() ? '<p class="mono mt">birthdays show for people who can see private details.</p>' : ''}`;
}

function vTeam() {
  const isCR = p => p.role === 'pending' && p.signup_app === 'cutroom';
  const isAthSignup = p => p.role === 'pending' && p.signup_app === 'athlete';
  const crs = Object.values(PEOPLE).filter(isCR), people = Object.values(PEOPLE).filter(p => (!isCR(p) || SHOWCR.has(p.id)) && !isAthSignup(p)), ad = isAdmin(), sample = A.some(a => a.sample);
  const pend = people.filter(p => p.role === 'pending' && !isCR(p));
  const roles = ['admin', 'agent', 'intern', 'partner', 'pending'];
  return `<div class="pagehead"><div><p class="kicker">${pl(people.length, 'person', 'people')} · new sign-ups wait here until an admin approves them</p><h1>The <em>team.</em></h1></div><div class="acts">${ad && sample ? '<button class="btn" type="button" data-act="clear-sample">Clear sample data</button>' : ''}</div></div>
  ${pend.length ? `<div class="notice">${pl(pend.length, 'person', 'people')} waiting for approval: ${pend.map(p => esc(p.full_name)).join(', ')}. ${ad ? 'Pick a role below to let them in.' : 'An admin can approve them.'}</div>` : ''}
  ${panel('People and access', '<span class="mono">partners are outside agencies, like photographers. they can only upload media for athletes you assign.</span>', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>email</th><th>role</th><th>deal amounts</th><th>private details</th><th>partner for</th>${ad ? '<th></th>' : ''}</tr></thead><tbody>
  ${people.map(p => `<tr><td><div class="nm">${esc(p.full_name)}${p.id === me.id ? ' <span class="mono">you</span>' : ''}${isCR(p) ? ' <span class="tag">cutroom sign-up</span>' : ''}</div></td><td style="color:var(--mute)">${esc(p.email)}</td>
    <td>${ad ? `<select data-role="${p.id}" aria-label="Role for ${esc(p.full_name)}">${roles.map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${cap(r)}</option>`).join('')}</select>` : cap(p.role)}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_finances" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_finances ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Deal amounts">` : (p.role === 'admin' || p.can_view_finances ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_private" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_private ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Private details">` : (p.role === 'admin' || p.can_view_private ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${p.role === 'partner' ? `${PARTNERS.filter(x => x.profile_id === p.id).map(x => esc(byId(x.athlete_id) ? fullName(byId(x.athlete_id)) : '')).join(', ') || '<span class="mono">none</span>'}${ad ? ` <button class="btn sm" type="button" data-assign="${p.id}">Assign</button>` : ''}` : '<span class="mono">–</span>'}</td>${ad ? `<td>${p.id !== me.id ? `<button class="btn sm del" type="button" data-rmuser="${p.id}" aria-label="Remove ${esc(p.full_name)}">Remove</button>` : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>`)}
  ${crs.length && ad ? panel('Cutroom sign-ups', '', `<p class="mono">${pl(crs.length, 'person', 'people')} signed up for Cutroom, not Legacy ARM. Approve them in Cutroom. They stay out of the team list so nobody joins Legacy by mistake.</p>${crs.map(p => `<div class="kv"><span><b>${esc(p.full_name)}</b> <span class="mono">${esc(p.email)}</span></span><span>${SHOWCR.has(p.id) ? '<span class="mono">shown in the team list</span>' : `<button class="btn sm" type="button" data-showcr="${p.id}">They work with us</button>`}</span></div>`).join('')}`, 'mt') : ''}
  ${panel('Client lists', ad ? '<button class="btn sm" type="button" data-act="new-list">New list</button>' : '', (BOOKS.length ? BOOKS.map(b => { const mem = BMEM.filter(m => m.book_id === b.id).map(m => PEOPLE[m.user_id]).filter(Boolean), out = Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role) && !mem.includes(p)); return `<div class="kv blist"><span><b>${esc(b.name)}</b> <span class="mono">${pl(A.filter(x => (x.books || []).includes(b.id)).length, 'athlete')} you can see</span></span><span class="chipline">${mem.map(p => `<span class="pchip">${esc(p.full_name || p.name)}${ad ? `<button type="button" data-bmdel="${p.id}" data-bid="${b.id}" aria-label="Take ${esc(p.full_name)} off ${esc(b.name)}">×</button>` : ''}</span>`).join('')}${ad && out.length ? `<select data-bmadd="${b.id}" aria-label="Add someone to ${esc(b.name)}"><option value="">Add person</option>${out.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select>` : ''}</span></div>`; }).join('') : empty('No lists yet.')) + '<p class="lede" style="margin:12px 0 0">Everyone sees the athletes on the lists they\'re on, plus athletes shared with them one by one. Tasks marked for everyone show to the whole team.</p>', 'mt')}
  ${panel('Assistants and integrations', '', `<div class="kv"><span>Audible (in-app assistant)</span><span>on · AI answers from your Legacy ARM data (free Gemini)</span></div><div class="kv"><span>Sprout Social (social stats and posting)</span><span>needs your Sprout account</span></div><div class="kv"><span>DocuSign (e-signatures)</span><span>needs your DocuSign account</span></div><div class="kv"><span>Mr. Malloy's assistant and Claude</span><span>add updates and tasks with add_update and add_task</span></div>`, 'mt')}`;
}

/* ---------------- athlete 360 ---------------- */
function journey(a) {
  const n = (cls, label, title, small, c) => `<div class="node ${cls}"><div class="mono"><span class="dot${c === 'ring' ? ' ring' : ''}" style="background:${c === 'ring' ? 'var(--grey)' : c}"></span>${label}</div><b>${esc(title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div>`;
  const nodes = [];
  if (a.lvl === 'college') {
    const p = a.portal || { stage: 'considering' }, sk = p.stage;
    nodes.push(n(sk === 'considering' ? 'now' : 'done', 'from', a.school || 'Current school', a.elig != null ? yrs(a.elig) + ' left' : '', 'var(--grey)'));
    nodes.push(n(sk === 'considering' ? 'next' : sk === 'entered' ? 'now' : 'done', 'portal', sk === 'considering' ? 'Not entered' : 'Entered', p.entered != null ? fmt(p.entered).toLowerCase() : (sk === 'considering' ? 'deciding' : ''), sk === 'considering' ? 'ring' : 'var(--ink)'));
    const vis = a.schools.filter(x => x.s !== 'committed' && x.s !== 'signed').sort((x, y) => (isVisit(y.s) - isVisit(x.s)) || ((x.d ?? 999) - (y.d ?? 999))).slice(0, 3);
    const upcoming = vis.find(x => isVisit(x.s) && x.d != null && x.d >= 0);
    vis.forEach(x => nodes.push(n(sk === 'visiting' && x === upcoming ? 'now' : (x.d != null && x.d >= 0) || !isVisit(x.s) ? 'next' : 'done', (RSTAGE[x.s] || x.s).toLowerCase(), x.n, x.d != null ? fmt(x.d).toLowerCase() : x.coach.toLowerCase(), RCOL[x.s] || 'var(--grey)')));
    nodes.push(n(sk === 'committed' ? 'now' : 'next', 'commit', p.committed || 'Undecided', sk === 'committed' ? (p.posted ? 'announced' : 'announcement to post') : 'next school', sk === 'committed' ? 'var(--lime)' : 'ring'));
  } else {
    const off = a.schools.filter(x => x.s === 'offer').length, top = a.schools.find(x => x.s === 'committed' || x.s === 'signed');
    nodes.push(n(off ? 'done' : 'now', 'prospect', a.school || 'High school', a.cls ? 'class of ' + a.cls : '', 'var(--grey)'));
    nodes.push(n(top ? 'done' : off ? 'now' : 'next', 'offers', pl(off, 'offer'), a.schools.filter(x => x.s === 'offer').map(x => x.n).slice(0, 2).join(', ').toLowerCase(), 'var(--ink)'));
    a.schools.filter(x => isVisit(x.s)).slice(0, 2).forEach(x => nodes.push(n(x.d != null && x.d >= 0 ? 'next' : 'done', 'visit', x.n, x.d != null ? fmt(x.d).toLowerCase() : '', 'var(--amber)')));
    nodes.push(n(top ? 'now' : 'next', 'commit', top ? top.n : 'Undecided', top ? 'committed' : '', top ? 'var(--neon)' : 'ring'));
  }
  return `<div class="flow">${nodes.map((x, i) => (i ? `<span class="wire${/node next/.test(x) ? ' dash' : ''}"></span>` : '') + x).join('')}</div>`;
}
const FITLAB = { roster: 'Roster opportunity', development: 'Development', recruiting: 'Recruiting interest', priorities: 'Athlete priorities', scheme: 'Scheme fit', archetype: 'Archetype need', academic: 'Academics', geo: 'Distance', depth_need: 'Depth chart need', playing_time: 'Playing time', academics: 'Academics', nil_market: 'NIL market', distance: 'Distance from home' };
const pfLink = (a, h) => PF_URL + '#' + h;
function fitReport(a) {
  if (!a.fit.length) return empty('No ProgramFit report yet. Run ProgramFit, or add scores with "Add fit".');
  const keys = Object.keys(FITLAB).filter(k => a.fit.some(f => f.scores?.[k] != null)).slice(0, 7);
  return `<div class="scroll"><table class="fit"><thead><tr><th>school</th><th>overall</th>${keys.map(k => `<th>${FITLAB[k].toLowerCase()}</th>`).join('')}</tr></thead><tbody>${a.fit.map(f => `<tr><td><div class="nm">${esc(f.n)}</div>${f.src === 'programfit' && f.note ? `<small class="mono">${esc(f.note.toLowerCase())}</small>` : ''}</td><td><span class="score${f.overall >= 85 ? ' hi' : ''}">${f.overall ?? '–'}</span></td>${keys.map(k => { const v = f.scores?.[k]; return `<td>${v != null ? `<div class="fbar"><i style="width:${v}%;background:${v >= 85 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : 'var(--amber)'}"></i></div><span class="mono">${v}</span>` : '<span class="mono">–</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function pfPanel(a) {
  const open = a.pf ? `<a class="btn sm go" href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a>` : '';
  const run = `<a class="btn sm${a.pf ? '' : ' go'}" href="${pfLink(a, 'legacy=' + a.id)}">${a.pf ? 'Run again' : 'Run ProgramFit'}</a>`;
  return panel('ProgramFit', open + run, `<p class="hsmsg">${a.pf ? 'Last run ' + esc(stamp(a.pf.sum?.runAt || a.pf.at)) + '. The full report lives in ProgramFit, so you can weigh it against what you know.' : 'No ProgramFit run yet for ' + esc(a.first) + '.'}</p>`, 's7');
}
function matchList(a) {
  const ms = matches(a).slice(0, 6);
  if (!ms.length) return empty('Add staff intel on schools, or schools in play, to get matches.');
  return ms.map((m, i) => `<div class="match"><span class="rank">${i + 1}</span><div><p><b>${esc(m.n)}</b> ${m.inPlay ? '<span class="tag">in play</span>' : ''}</p><small>${esc(m.why.join(' · '))}</small>
    <div class="mbreak"><span style="width:${.6 * m.rel}%;background:var(--lime)" title="Staff relationship"></span><span style="width:${.3 * m.need}%;background:var(--amber)" title="Position need"></span><span style="width:${.1 * m.money}%;background:var(--blue)" title="NIL budget"></span></div></div>
    <span class="mscore">${m.total}</span><span class="macts">${m.inPlay ? '' : `<button class="btn sm" type="button" data-addschool="${m.sid}">Add</button>`}<button class="btn sm" type="button" data-intel="${m.sid}">Intel</button></span></div>`).join('') +
    `<div class="legend" style="margin-top:12px"><span><span class="dot" style="background:var(--lime)"></span>staff relationship 60%</span><span><span class="dot" style="background:var(--amber)"></span>position need 30%</span><span><span class="dot" style="background:var(--blue)"></span>NIL budget 10%</span></div>`;
}
function socialBlock(a) {
  const s = a.score;
  const months = []; const t = today();
  for (let i = 5; i >= 0; i--) { const d = new Date(t); d.setDate(d.getDate() - i * 30); months.push(d); }
  const pts = months.map(d => ({ x: MON[d.getMonth()].toLowerCase(), y: a.social.reduce((n, acc) => { const ss = acc.snaps.filter(x => new Date(x.taken_on) <= new Date(d.getTime() + 864e5)); return n + (ss.length ? ss[ss.length - 1].followers : 0); }, 0) }));
  return `<div class="kpis k4 inner">${kpi('social score', s ? s.score : '–', 'engagement, growth and reach', 'hot')}${kpi('followers', s ? kfmt(s.followers) : '–', a.social.length + ' accounts')}${kpi('30-day growth', s ? (s.growth * 100).toFixed(1) + '%' : '–', '', s && s.growth < 0.01 ? 'bad' : '')}${kpi('engagement', s ? s.eng.toFixed(1) + '%' : '–', 'average rate')}</div>
  <div class="dash">${panel('Followers', '<span class="mono">all accounts · 6 months</span>', lineChart(pts), 's7')}
  ${panel('Accounts', '<button class="btn sm" type="button" data-act="add-social">Add</button>', a.social.length ? `<table><thead><tr><th>platform</th><th>handle</th><th>followers</th><th>eng.</th></tr></thead><tbody>${a.social.map(x => `<tr><td>${esc(PLAT[x.platform] || cap(x.platform))}</td><td class="mono">${esc(x.handle)}</td><td>${kfmt(x.followers)} ${spark(x.snaps.map(y => y.followers))}</td><td class="mono">${x.eng != null ? x.eng + '%' : '–'}</td></tr>`).join('')}</tbody></table>` : empty('No accounts yet.'), 's5')}</div>`;
}
function feed(a) {
  return a.posts.length ? a.posts.slice(0, 8).map(p => `<div class="row"><span class="dot" style="background:var(--coral)"></span><div><p>${esc(p.caption || '(no caption)')}</p><small>${esc(p.platform)} · ${fmt(offset(p.posted_on)).toLowerCase()}${p.likes != null ? ' · ' + kfmt(p.likes) + ' likes' : ''}${p.comments != null ? ' · ' + kfmt(p.comments) + ' comments' : ''}${p.views != null ? ' · ' + kfmt(p.views) + ' views' : ''}</small></div><span></span></div>`).join('') : empty('No posts logged yet.');
}
function contactHistory(a) {
  const list = UPDATES.filter(u => u.a === a.id && u.cat === 'contact');
  const last30 = list.filter(u => u.h <= 720).length;
  const gaps = list.slice(0, -1).map((u, i) => (new Date(u.at) - new Date(list[i + 1].at)) / 864e5);
  const avg = gaps.length ? Math.round(gaps.reduce((x, y) => x + y, 0) / gaps.length) : null;
  const meth = [...new Set(list.map(u => u.method || 'other'))];
  return `<div class="kpis k4 inner">${kpi('last contact', contactTxt(a), 'goal: every ' + a.every + ' days', quiet(a) ? 'bad' : 'hot')}${kpi('contacts in 30 days', last30, '')}${kpi('average gap', avg != null ? avg + 'd' : '–', 'between contacts')}${kpi('total logged', list.length, meth.join(', '))}</div>
  <div class="dash">${panel('Contact history', '<button class="btn sm go" type="button" data-act="log-contact">Log contact</button>', list.length ? `<div class="timeline">${list.map(u => `<div class="tl"><span class="tlm">${esc(METH[u.method] || u.method || 'note')}</span><div><p>${esc(u.text)}</p><small>${esc(pname(u.who).toLowerCase())} · ${stamp(u.at)}</small></div></div>`).join('')}</div>` : empty('No contacts logged yet.'), 's8')}
  ${panel('By method', '', hbars(meth.map(mm => ({ label: cap(METH[mm] || mm), value: list.filter(u => (u.method || 'other') === mm).length, color: 'var(--blue)' }))), 's4')}</div>`;
}

function portalOfferTable(a, offers) {
 if (!offers.length) return empty('No offers tracked yet. Add the first school offer to build this athlete\'s transfer comparison.');
 const sorted = [...offers].sort((x, y) => (y.nil_value_cents || 0) - (x.nil_value_cents || 0));
 const hats = sorted.map(o => {
   const school = SCHOOLS.find(x => x.id === o.school_id);
   const name = school?.name || 'Unknown school';
   const initials = name.split(/\\s+/).filter(Boolean).slice(0, 3).map(x => x[0]).join('').toUpperCase();
   const primary = isHex(school?.color_primary) ? school.color_primary : '#243b67';
   const secondary = isHex(school?.color_secondary) ? school.color_secondary : '#ffffff';
   return `<button type="button" class="offer-hat${selectedPortalOffer === o.id ? ' selected' : ''}" data-offer-hat="${o.id}" aria-pressed="${selectedPortalOffer === o.id}" aria-label="View ${esc(name)} offer details">
     <span class="hat-art" style="--hat-color:${primary};--hat-trim:${secondary}"><span class="hat-crown"></span><span class="hat-mark">${esc(initials)}</span><span class="hat-brim"></span></span>
     <span class="hat-school">${esc(name)}</span>
   </button>`;
 }).join('');
 const selected = sorted.find(o => o.id === selectedPortalOffer);
 const school = selected && SCHOOLS.find(x => x.id === selected.school_id);
 const detail = selected ? `<div class="offer-hat-detail">
   <div><span class="mono">Competition level</span><b>${esc(selected.competition_level || '–')}</b></div>
   <div><span class="mono">NIL value</span><b>${!canMoney() ? 'Restricted' : selected.nil_value_cents != null ? money(selected.nil_value_cents / 100) : 'Not disclosed'}</b></div>
   <div><span class="mono">Scholarship</span><b>${esc(selected.scholarship_status || 'Unknown')}</b></div>
   <div><span class="mono">Expected role</span><b>${esc(selected.expected_role || 'Undetermined')}</b></div>
   <div><span class="mono">Offer status</span><b>${esc(selected.offer_status || 'Active')}</b></div>
   <div><span class="mono">Offer date</span><b>${selected.offer_date ? new Date(selected.offer_date + 'T00:00:00').toLocaleDateString() : 'Not recorded'}</b></div>
   ${selected.coach_name ? `<div><span class="mono">Coach</span><b>${esc(selected.coach_name)}</b></div>` : ''}
   ${selected.notes ? `<p>${esc(selected.notes)}</p>` : ''}
   <div class="offer-hat-actions">${edBtn('data-eoffer', selected.id, 'Edit offer')} <button class="link" type="button" data-offer-follow="${selected.id}">Create follow-up task</button></div>
 </div>` : '<p class="hint">Select a school hat to view its offer details.</p>';
 return `<div class="offer-hats">${hats}</div>${detail}`;
}
function portalOfferForm(a, offer) {
 const r=offer||{};
 openForm((offer?'Edit offer · ':'Add offer · ')+fullName(a),[
 {id:'school',label:'School',req:true,value:SCHOOLS.find(s=>s.id===r.school_id)?.name||'',list:SCHOOLS.filter(s=>s.kind==='college').map(s=>s.name)},
 {id:'level',label:'Competition level',type:'select',value:r.competition_level||'FBS',options:['Power Four','Group of Six','FBS','FCS','Division II','Division III','NAIA','JUCO','Other'].map(x=>[x,x])},
 ...(canMoney()?[{id:'nil',label:'NIL offer value ($)',type:'number',value:r.nil_value_cents!=null?r.nil_value_cents/100:''}]:[]),
 {id:'role',label:'Expected playing role',type:'select',value:r.expected_role||'Undetermined',options:['Starter','Immediate rotation','Rotation','Backup','Developmental','Redshirt','Undetermined'].map(x=>[x,x])},
 {id:'scholarship',label:'Scholarship',type:'select',value:r.scholarship_status||'Unknown',options:['Full scholarship','Partial scholarship','Walk-on','Preferred walk-on','Unknown'].map(x=>[x,x])},
 {id:'status',label:'Offer status',type:'select',value:r.offer_status||'Active',options:['Active','Verbal','Visit scheduled','Negotiating','Accepted','Declined','Withdrawn'].map(x=>[x,x])},
 {id:'date',label:'Offer date',type:'date',value:r.offer_date||''},{id:'coach',label:'Coach / recruiting contact',value:r.coach_name||''},{id:'contact',label:'Coach contact details',value:r.coach_contact||''},{id:'notes',label:'Notes',type:'textarea',value:r.notes||''}
 ],async v=>{const sid=await schoolId(v.school,'college');const row={athlete_id:a.id,school_id:sid,competition_level:v.level,expected_role:v.role,scholarship_status:v.scholarship,offer_status:v.status,offer_date:v.date||null,coach_name:v.coach||null,coach_contact:v.contact||null,notes:v.notes||null,created_by:me.id};
 const saved=throwIf(offer?await sb.from('portal_offers').update(row).eq('id',offer.id).select('id').single():await sb.from('portal_offers').upsert(row,{onConflict:'athlete_id,school_id'}).select('id').single());
 if(canMoney() && v.nil!=='') throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:Math.round(Number(v.nil)*100),updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 else if(canMoney()) throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:null,updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 throwIf(await sb.from('updates').insert({athlete_id:a.id,author_id:me.id,source:'manual',category:'recruiting',body:(offer?'Updated':'Added')+' transfer offer: '+v.school+' · '+v.status+'.'}));
 await refresh(offer?'Offer updated':'Offer saved');},'Save',offer&&isAdmin()?delBtn('Delete offer','Delete this offer?','This school offer will be removed from the athlete\'s transfer comparison.','Yes, delete offer',async()=>{throwIf(await sb.from('portal_offers').delete().eq('id',offer.id));await refresh('Offer deleted');}):null);
}

async function vAthlete(a) {
  const m = canMoney(), tasks = TASKS.filter(t => t.a === a.id && !t.done), ups = UPDATES.filter(u => u.a === a.id), offers = PORTAL_OFFERS.filter(o => o.athlete_id === a.id);
  let priv = null;
  if (canPrivate() && ptab === 'overview') { const r = await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle(); priv = r.data || {}; }
  const pv = priv ? [['Date of birth', priv.date_of_birth], ['Phone', priv.phone], ['Email', priv.email], ['Address', priv.home_address], ['Guardian', priv.guardian_name], ['Guardian phone', priv.guardian_phone], ['Guardian email', priv.guardian_email], ['GPA', priv.gpa]].filter(x => x[1]) : [];
  const s = a.lvl === 'college' ? stageOf(a.portal?.stage || 'considering') : null;
  const topM = matches(a)[0];
  const kcs = CONTRACTS.filter(k => k.athlete_id === a.id), med = MEDIA.filter(x => x.athlete_id === a.id), q = QUEUE.filter(x => x.athlete_id === a.id);
  MOVES = [];
  const tabs = [['overview', 'Overview'], ['stats', 'Stats & grades'], ['fit', 'Recruiting & fit'], ['social', 'Social & content'], ['contracts', 'Contract vault'], ['contact', 'Contact history']];
  let body = '';
  if (ptab === 'fit') body = `<div class="dash">
      ${a.lvl === 'college' ? panel('Transfer portal offers', `<button class="btn sm go" type="button" data-act="add-portal-offer">Add offer</button>`, portalOfferTable(a, offers), 's12') : ''}
      ${panel('Recommended schools', '<span class="mono">staff intel + schools in play</span>', matchList(a), 's7')}
      ${panel(a.lvl === 'hs' ? 'Offers & visits' : 'Schools in play', '<button class="btn sm" type="button" data-act="add-school">Add school</button>', schoolTable(a), 's5')}
      ${pfPanel(a)}</div>`;
  else if (ptab === 'social') body = socialBlock(a) + `<div class="dash mt">
      ${panel('Feed', '<button class="btn sm" type="button" data-act="add-post-log">Log post</button>', feed(a), 's5')}
      ${panel('Post queue', '<button class="btn sm go" type="button" data-act="new-post-a">New post</button>', queueTable(q, false), 's7')}
      ${panel('Media', '<button class="btn sm" type="button" data-act="drive-media">From Google Drive</button><button class="btn sm" type="button" data-act="upload-media">Upload</button>', mediaGrid(med, false), 's12')}</div>`;
  else if (ptab === 'contracts') body = athleteVault(a);
  else if (ptab === 'stats') body = statsTab(a);
  else if (ptab === 'contact') body = contactHistory(a);
  else body = `<div class="kpis k4 inner">
      ${kpi('top match', topM ? esc(topM.n) : '–', topM ? 'score ' + topM.total : 'no data yet', 'hot')}
      ${kpi('social score', a.score ? a.score.score : '–', a.score ? kfmt(a.score.followers) + ' followers' : 'no accounts')}
      ${kpi(s ? 'days in portal' : 'offers', s ? (a.portal?.entered != null ? -a.portal.entered : '–') : a.schools.filter(x => x.s === 'offer').length, s ? s.t.toLowerCase() : '')}
      ${kpi('last contact', contactTxt(a), 'every ' + a.every + ' days', quiet(a) ? 'bad' : '')}</div>
    <div class="dash">
      ${panel(a.lvl === 'hs' ? 'Recruiting <em>journey</em>' : 'Portal <em>journey</em>', s ? `<label class="mono" for="move">move to</label><select id="move" class="sm">${STAGES.map(x => `<option value="${x.k}"${x.k === s.k ? ' selected' : ''}>${x.t}</option>`).join('')}</select>${s.k === 'committed' ? ` <label class="st mono"><input type="checkbox" id="posted" class="cb" ${a.portal?.posted ? 'checked' : ''}> announced</label>` : ''}` : '', journey(a), 's12')}
      ${panel('Next <em>moves</em>', '', movesList(moves(a), 7), 's7')}
      ${panel('Activity', '<span class="mono"><span class="pulse"></span>live</span>', `<div class="logwrap">${ups.slice(0, 8).map(u => logRow(u, false)).join('') || empty('Nothing logged yet.')}</div>`, 's5 flush')}
      ${panel('Open tasks', `<span class="mono">${tasks.length}</span>`, tasks.map(t => taskRow(t, false)).join('') || empty('Nothing open.'), 's4')}
      ${panel('Contacts', '<button class="btn sm" type="button" data-act="add-contact">Add</button>', a.contacts.map(c => `<div class="kv"><span>${esc(c.n)} <span class="mono">· ${esc(c.r.toLowerCase())}</span></span><span class="tapcol">${phoneLinks(c.ph)}${emailLink(c.em)}${!c.ph && !c.em ? '–' : ''}</span></div>`).join('') || empty('No contacts yet.'), 's4')}
      ${headshotPanel(a)}
      ${sharePanel(a)}
      ${panel('Private details', priv ? '<button class="btn sm" type="button" data-act="edit-private">Edit</button>' : '', priv ? (pv.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${/phone/i.test(k) ? phoneLinks(v) : /email/i.test(k) ? emailLink(v) : esc(v)}</span></div>`).join('') || empty('Nothing saved yet.')) : `<div class="lock">${lockIcon()}Hidden for your role.</div>`, 's4')}
    </div>`;
  return `<a class="back" href="${a.lvl === 'hs' ? '#recruiting' : '#portal'}">← ${a.lvl === 'hs' ? 'recruiting' : 'portal board'}</a>
  <section class="ahead">${a.num ? `<span class="num" aria-hidden="true">${esc(a.num)}</span>` : ''}
    <div class="ahero"><button class="photo" type="button" data-act="upload-photo" title="${a.photo ? 'Change photo' : 'Add a photo'}">${AV(a, 'xl')}<span class="plab">${a.photo ? 'Change photo' : 'Add photo'}</span></button><div><p class="kicker">athlete 360 · ${esc([a.lvl === 'hs' ? 'high school' : a.lvl, a.pos.toLowerCase(), a.num ? '#' + a.num : ''].filter(Boolean).join(' · '))}${a.minor ? ' · <span style="color:var(--amber)">minor</span>' : ''}${a.sample ? ' · sample' : ''}</p>
      <h1>${esc(a.first)} <em>${esc(a.last)}</em></h1>
      <div class="facts">
        <div>${a.lvl === 'hs' ? 'high school' : 'school'}<b>${esc(a.school) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'class' : 'eligibility'}<b>${a.lvl === 'hs' ? (a.cls || '–') : a.elig != null ? yrs(a.elig) + ' left' : '–'}</b></div>
        ${a.ht ? `<div>size<b>${esc(a.ht)}${a.wt ? ', ' + a.wt : ''}</b></div>` : ''}
        ${a.home ? `<div>hometown<b>${esc(a.home)}</b></div>` : ''}
        ${RSTAT[a.lvl] ? `<div>status<b>${rstatCell(a)}</b></div>` : ''}
        ${s ? `<div>portal<b>${stage(s.k)}</b></div>` : ''}
      </div></div></div>
    <div class="acts"><button class="btn go" type="button" data-act="add-update">Add update</button><button class="btn" type="button" data-act="log-contact">Log contact</button><a class="btn" href="${pfLink(a, a.pf ? 'results:' + encodeURIComponent(a.pf.id) : 'legacy=' + a.id)}">${a.pf ? 'ProgramFit report' : 'Run ProgramFit'}</a><button class="btn" type="button" data-act="add-task-a">Add task</button><button class="btn audbtn" type="button" data-act="audible-a">${BOT(18)}Ask Audible</button><button class="btn" type="button" data-act="edit-athlete">Edit</button></div>
  </section>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" class="${ptab === k ? 'on' : ''}" data-tab="${k}" aria-selected="${ptab === k}">${t}${k === 'contracts' && m && kcs.length ? `<i>${kcs.length}</i>` : k === 'social' && med.filter(x => x.status === 'new').length ? `<i>${med.filter(x => x.status === 'new').length}</i>` : ''}</button>`).join('')}</div>
  ${body}`;
}

/* ---------------- partner and pending screens ---------------- */
function vPartner() {
  const mine = PARTNERS.filter(x => x.profile_id === me.id).map(x => A.find(a => a.id === x.athlete_id)).filter(Boolean);
  return `<div class="pagehead"><div><p class="kicker">partner upload portal</p><h1>Hi, <em>${esc(me.full_name.split(' ')[0])}.</em></h1><p class="sub">Upload photos and video for the athletes Legacy has assigned to you. The team reviews each upload.</p></div></div>
  <div class="dash">${mine.map(a => panel(esc(fullName(a)), `<button class="btn sm go" type="button" data-pupload="${a.id}">Upload</button>`, mediaGrid(MEDIA.filter(m => m.athlete_id === a.id), false), 's6')).join('') || empty('No athletes assigned yet. Legacy will assign you once they\'re ready.')}</div>`;
}
function pendingView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><p class="kicker"><span class="pulse"></span>account created</p><h1>Almost <em>in.</em></h1><p>Your account is waiting for an admin at Legacy to approve it. Ask Mr. Malloy or Avy to set your role on the Team page, then refresh.</p></div><span></span></section>
  <form onsubmit="return false"><h2>${esc(me.full_name)}</h2><p class="mono">${esc(me.email || '')}</p><button class="btn" type="button" id="refreshme">Check again</button><button class="link" type="button" id="signout2">Sign out</button></form></div>`;
  $('refreshme').onclick = () => start(session);
  $('signout2').onclick = () => sb.auth.signOut();
}

/* ---------------- Audible: the in-app assistant ---------------- */
let CHAT = [];
function audibleAnswer(raw) {
  const q = raw.toLowerCase().trim(), out = [];
  const a = A.find(x => q.includes(x.first.toLowerCase()) || q.includes(x.last.toLowerCase()));
  const link = x => `<a href="#a-${x.id}">${esc(fullName(x))}</a>`;
  if (/^(help|what can you do|\?)$/.test(q)) return 'I read everything in Legacy ARM. Try: <b>brief me</b>, <b>who needs a check-in</b>, <b>best schools for Marcus</b>, <b>tell me about Jalen</b>, <b>what\'s overdue</b>, <b>deals ending</b>, <b>prospects</b>, <b>what\'s this week</b>, or start with <b>log</b> to file a quick update.';
  if (/^log |^note |^update /.test(q)) { setTimeout(() => { closeAudible(); openLog(raw.replace(/^(log|note|update)\s+/i, '')); readNote(); }, 50); return 'Opening a quick update with that note so you can check it before it files.'; }
  if (a && /(programfit|program fit|run)/.test(q)) return a.pf ? `<a href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a> (last run ${stamp(a.pf.sum?.runAt || a.pf.at)}).` : `${link(a)} has no ProgramFit run yet. <a href="${pfLink(a, 'legacy=' + a.id)}">Run ProgramFit</a>.`;
  if (a && /(school|match|fit|where|best)/.test(q)) {
    const ms = matches(a).slice(0, 3);
    return ms.length ? `Best fits for ${link(a)}:<ol>${ms.map(m => `<li><b>${esc(m.n)}</b> · ${m.total} <span class="mono">${esc(m.why.slice(0, 3).join(', '))}</span></li>`).join('')}</ol>From staff intel and schools in play. ProgramFit runs open from the Recruiting & fit tab.` : `I don't have staff intel or schools in play for ${link(a)} yet.`;
  }
  if (a && /(contact|talk|call|last)/.test(q)) { const c = UPDATES.filter(u => u.a === a.id && u.cat === 'contact'); return `Last contact with ${link(a)} was ${contactTxt(a).toLowerCase()}${c[0] ? `: "${esc(c[0].text)}" (${esc(METH[c[0].method] || c[0].method || 'note')})` : ''}. ${quiet(a) ? 'That\'s past the ' + a.every + '-day goal, so a check-in is due.' : 'That\'s within the ' + a.every + '-day goal.'}`; }
  if (a && /(stat|yard|tackle|grade|pff|numbers)/.test(q)) { const b = a.stats.find(x => x.source !== 'pff'), g = a.stats.find(x => x.source === 'pff'); return b || g ? `${link(a)}${b ? ` in ${b.season}: ${flatStats(b.stats).slice(0, 5).map(([c, k, v]) => esc((STATLAB[k] || k).toLowerCase()) + ' ' + esc(v)).join(', ')}.` : '.'}${g?.stats?.overall != null ? ` PFF overall ${g.stats.overall} (${g.season}).` : ''}` : `No stats are saved for ${link(a)} yet. Add them on the Stats tab.`; }
  if (a && /(social|follow|instagram|tiktok|post)/.test(q)) return a.score ? `${link(a)} has ${kfmt(a.score.followers)} followers, a social score of ${a.score.score}, ${(a.score.growth * 100).toFixed(1)}% growth this month and ${a.score.eng.toFixed(1)}% engagement.` : `No social accounts are tracked for ${link(a)} yet.`;
  if (a && /(contract|deal|money|nil)/.test(q)) { if (!canMoney()) return 'Deal and contract details are hidden for your role.'; const k = CONTRACTS.filter(x => x.athlete_id === a.id); return `${link(a)} has ${pl(a.deals.length, 'deal')} and ${pl(k.length, 'contract')}${k.length ? ': ' + k.map(x => esc(x.title) + ' (' + x.status + ')').join(', ') : ''}.`; }
  if (a) {
    const mv = moves(a).slice(0, 3), s = a.portal?.stage;
    return `<b>${link(a)}</b> · ${esc(a.pos)} at ${esc(a.school)}${s ? ', portal: ' + stageOf(s).t.toLowerCase() : ''}${a.portal?.committed ? ' to ' + esc(a.portal.committed) : ''}. Last contact ${contactTxt(a).toLowerCase()}.${mv.length ? '<br>Next moves:<ul>' + mv.map(m => `<li>${esc(m.p)} <span class="mono">${esc(rel(m.due).toLowerCase())}</span></li>`).join('') + '</ul>' : ' Nothing urgent.'}`;
  }
  if (/check.?in|contact|haven.?t talked|quiet/.test(q)) { const l = A.filter(quiet); return l.length ? `${pl(l.length, 'athlete')} need a check-in: ${l.map(x => link(x) + ' <span class="mono">' + contactTxt(x).toLowerCase() + '</span>').join(', ')}.` : 'Everyone has been contacted recently.'; }
  if (/overdue|late|behind/.test(q)) { const l = TASKS.filter(t => !t.done && t.due != null && t.due < 0); return l.length ? `${pl(l.length, 'task')} overdue:<ul>${l.map(t => `<li>${esc(t.t)} <span class="mono">${esc(pnames(t.whoAll).toLowerCase())} · ${fmt(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing is overdue.'; }
  if (/my task|to.?do|what do i/.test(q)) { const l = TASKS.filter(t => !t.done && t.whoAll.includes(me.id)).sort((x, y) => (x.due ?? 999) - (y.due ?? 999)); return l.length ? `You have ${pl(l.length, 'open task')}:<ul>${l.slice(0, 6).map(t => `<li>${esc(t.t)} <span class="mono">${rel(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Your list is clear.'; }
  if (/deal|renew|money|contract/.test(q)) { if (!canMoney()) return 'Deal details are hidden for your role.'; const l = A.flatMap(x => x.deals.filter(d => (d.s === 'active' || d.s === 'signed') && d.end != null && d.end >= 0 && d.end <= 30).map(d => ({ d, x }))); return l.length ? `Deals ending in the next 30 days:<ul>${l.map(({ d, x }) => `<li>${esc(d.b)} · ${link(x)} <span class="mono">${fmt(d.end).toLowerCase()}</span></li>`).join('')}</ul>` : 'No deals end in the next 30 days.'; }
  if (/prospect|referral|lead/.test(q)) { const l = PROSPECTS.filter(p => !['signed', 'passed'].includes(p.stage)); return `${pl(l.length, 'prospect')} in the pipeline: ${PSTAGES.slice(0, 4).map(([k, t]) => l.filter(p => p.stage === k).length + ' ' + t.toLowerCase()).join(', ')}. ${l.filter(p => p.next_step_on && offset(p.next_step_on) <= 0).map(p => esc(p.first_name + ' ' + p.last_name) + ' needs: ' + esc(p.next_step)).join('. ')}`; }
  if (/week|calendar|coming|schedule|game|visit/.test(q)) { const l = KEYDATES.filter(k => k.d != null && k.d >= 0 && k.d <= 7).sort((x, y) => x.d - y.d); return l.length ? `This week:<ul>${l.map(k => `<li>${esc(k.t)} <span class="mono">${rel(k.d).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing on the calendar this week.'; }
  if (/portal|window/.test(q)) { const w = nextWindow(), c = A.filter(x => x.lvl === 'college'); return `${w ? (w.d > 0 ? 'The window opens in ' + pl(w.d, 'day') + '. ' : 'The window is open for ' + pl(w.end, 'more day') + '. ') : 'No window dates are set yet. '}${STAGES.map(s => c.filter(x => (x.portal?.stage || 'considering') === s.k).length + ' ' + s.t.toLowerCase()).join(', ')}.`; }
  if (/brief|morning|today|summary|what.?s up|update me/.test(q) || !q) {
    const w = nextWindow(), late = TASKS.filter(t => !t.done && t.due != null && t.due < 0).length, mv = allMoves().slice(0, 3);
    return `${w && w.d > 0 ? 'Portal opens in ' + pl(w.d, 'day') + '. ' : ''}${late ? pl(late, 'task') + ' overdue. ' : ''}${A.filter(quiet).length} athletes need a check-in. ${KEYDATES.filter(k => k.d === 0).length ? KEYDATES.filter(k => k.d === 0).map(k => esc(k.t)).join(', ') + ' today. ' : ''}<br>Top moves:<ul>${mv.map(m => `<li>${esc(m.p)}</li>`).join('')}</ul>`;
  }
  return 'I couldn\'t match that to anything in Legacy ARM yet. Try <b>help</b> to see what I can answer, or name an athlete.';
}
function drawChat() {
  $('chatlog').innerHTML = CHAT.map(m => `<div class="msg ${m.who}">${m.who === 'bot' ? m.html : esc(m.text)}</div>`).join('') || `<div class="msg bot hello">${BOT(40)}<span>I'm <b>Audible</b>, your play-caller. Ask about any athlete, school match, deal, prospect or what's due. Ask me anything, or tell me what to add, like <b>add DJ's Syracuse visit on Jan 4</b> or <b>remind Hershey to send film Friday</b>. I answer from what's in Legacy ARM and can add visits, dates, notes, tasks and statuses.</span></div>`;
  $('chatlog').scrollTop = 1e6;
}
// Audible's AI answers come from the 'audible' server function (free Gemini).
// Quick commands, the demo and any AI error use the built-in answers above.
function audMd(t) {
  const ids = new Set(A.map(x => x.id));
  const inline = l => esc(l).replace(/\[\[a:([\w-]{1,64})\|([^\]]{1,80})\]\]/g, (m, id, n) => ids.has(id) ? `<a href="#a-${id}">${n}</a>` : n).replace(/\*\*([^*]{1,200})\*\*/g, '<b>$1</b>');
  const out = []; let list = null;
  String(t).replace(/\r/g, '').split('\n').forEach(l => {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { (list = list || []).push('<li>' + inline(m[1]) + '</li>'); return; }
    if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
    if (l.trim()) out.push(inline(l.trim()));
  });
  if (list) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('<br>').replace(/<br><ul>/g, '<ul>').replace(/<\/ul><br>/g, '</ul>');
}
const audPlain = h => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
let audBusy = false;
async function ask(text) {
  if (!text.trim() || audBusy) return;
  const q = text.toLowerCase().trim(), local = /^(help|what can you do|\?)$/.test(q) || /[?&]demo/.test(location.search) || !navigator.onLine;
  const history = CHAT.filter(m => !m.wait).slice(-8).map(m => ({ role: m.who === 'me' ? 'user' : 'model', text: m.who === 'me' ? m.text : (m.plain || audPlain(m.html)) }));
  CHAT.push({ who: 'me', text });
  if (local) { CHAT.push({ who: 'bot', html: audibleAnswer(text) }); drawChat(); return; }
  const wait = { who: 'bot', wait: true, html: '<span class="typing" aria-label="Audible is thinking"><i></i><i></i><i></i></span>' };
  CHAT.push(wait); drawChat(); audBusy = true;
  let reply = null;
  try {
    const r = await sb.functions.invoke('audible', { body: { message: text.slice(0, 1500), history, current_athlete_id: current()?.id || null } });
    if (!r.error && r.data?.reply) { reply = r.data.reply; if (r.data.actions?.length) refresh(); }
    const td = !r.error && r.data?.task_drafts?.[0];
    if (td) taskForm(td.athlete_id || null, null, { title: td.title, details: td.details || '', athlete: td.athlete_id || '', due: td.due_date || '', pri: td.priority || 'normal', who: td.who || [], source: 'assistant', msg: NEED_FOR });
  } catch (e) { /* use the built-in answer */ }
  audBusy = false;
  CHAT.splice(CHAT.indexOf(wait), 1);
  CHAT.push(reply ? { who: 'bot', html: audMd(reply), plain: reply } : { who: 'bot', html: audibleAnswer(text) + '<span class="mono audfb">quick answer · the AI is busy, try again in a minute</span>' });
  drawChat();
}
function closeAudible() { $('audible').classList.remove('open'); document.body.classList.remove('audopen'); }
function openAudible(prefill) { $('audible').classList.add('open'); document.body.classList.add('audopen'); drawChat(); const i = $('chatin'); i.value = prefill || ''; i.focus(); }

/* ---------------- shell + router ---------------- */
const NAV = [['Overview', [['desk', 'Desk'], ['calendar', 'Calendar'], ['tasks', 'Tasks']]], ['Athletes', [['portal', 'Transfer portal'], ['athletes', 'Roster'], ['recruiting', 'Recruiting'], ['prospects', 'Prospects']]], ['Business', [['deals', 'Deals'], ['contracts', 'Contract vault'], ['content', 'Content']]], ['Admin', [['team', 'Team']]]];
const navOk = k => k !== 'contracts' || canMoney();
const ROUTES = NAV.flatMap(g => g[1].map(x => x[0]));
const BOT = (sz = 24, cls = '') => `<svg class="bot ${cls}" width="${sz}" height="${sz}" viewBox="0 0 48 48" aria-hidden="true"><line x1="24" y1="5" x2="24" y2="12" stroke="#c8ff3d" stroke-width="2.4" stroke-linecap="round"/><circle cx="24" cy="4.5" r="3" fill="#c8ff3d"/><path d="M4 27C8 13.5 40 13.5 44 27C40 40.5 8 40.5 4 27Z" fill="#c8ff3d"/><path d="M17.5 18.6H30.5M20 16.8V20.4M23 16.6V20.6M26 16.6V20.6M29 16.8V20.4" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/><rect x="12" y="23" width="24" height="9" rx="4.5" fill="#0b0b0c"/><circle class="eye" cx="18.5" cy="27.5" r="2.3" fill="#c8ff3d"/><circle class="eye" cx="29.5" cy="27.5" r="2.3" fill="#c8ff3d"/><path d="M21 35.2H27" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const audBtn = (q, label = 'Ask Audible') => `<button class="btn audbtn" type="button" data-askd="${esc(q)}">${BOT(18)}${esc(label)}</button>`;
const MARK = '<img class="lsa" src="icons/lsa-mark.png" alt="" width="54" height="20">';
function shell() {
  const partner = me.role === 'partner';
  root.innerHTML = `<div class="app${partner ? ' solo' : ''}">
  ${partner ? '' : `<aside class="side"><a class="logo" href="#desk" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a><nav id="nav"></nav></aside>`}
  <div class="mainwrap">
  <header class="top">
    ${partner ? `<a class="logo" href="#">${MARK}<b>Legacy</b><span>partners</span></a>` : `<div class="search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
      <input id="q" type="search" placeholder="Search athletes, schools, brands, prospects" autocomplete="off" aria-label="Search">
      <div class="results" id="results"></div></div>`}
    <div class="right">
      ${partner ? '' : `<span class="live" title="Alerts refresh every hour"><span class="pulse"></span>${/[?&]demo/.test(location.search) ? 'demo · fake data' : 'alerts live'}</span>
      <button class="btn go" id="openlog" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Quick update</span></button>`}
      ${partner ? '' : '<span id="lxapps" class="lxapps"></span>'}
      <button class="avatar-btn" id="avatar" type="button" aria-label="Account">${esc((me.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase())}</button>
    </div>
    <div class="menu" id="menu"><div class="who"><b>${esc(me.full_name)}</b><span class="mono">${esc(me.role)} · ${esc(me.email || '')}</span></div><button type="button" id="signout">Sign out</button></div>
  </header>
  <main class="view" id="view"></main></div></div>
  ${partner ? '' : `<button class="fab" type="button" id="fab" aria-label="Ask Audible">${BOT(36)}<span>Ask Audible</span></button>
  <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
  <div class="moresheet" id="moresheet" aria-hidden="true"><div class="msback" data-mclose></div><div class="mspanel" role="dialog" aria-label="All pages"><div class="msgrab"></div><div id="moreitems"></div></div></div>`}
  <aside class="drawer" id="audible" aria-label="Audible assistant"><header>${BOT(46)}<div><b>Audible</b><span class="mono">your play-caller · answers from Legacy ARM</span></div><button class="x" type="button" id="closeaud" aria-label="Close">×</button></header>
    <div class="chatlog" id="chatlog"></div>
    <div class="sugg">${['Brief me', 'Who needs a check-in?', 'What\'s overdue?', 'What\'s this week?', 'Prospects'].map(s => `<button class="chip" type="button" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <form id="chatform"><input id="chatin" placeholder="Ask Audible…" autocomplete="off" aria-label="Ask Audible"><button class="btn go" type="submit">Ask</button></form></aside>`;
  if ($('lxapps')) mountApps($('lxapps'), 'arm');
  $('signout').onclick = async () => { await sb.auth.signOut(); };
  $('avatar').onclick = e => { e.stopPropagation(); $('menu').classList.toggle('open'); };
  $('closeaud').onclick = closeAudible;
  if ($('fab')) $('fab').onclick = () => openAudible('');
  $('chatform').onsubmit = e => { e.preventDefault(); const v = $('chatin').value; $('chatin').value = ''; ask(v); };
  $('audible').addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) ask(b.dataset.ask); if (e.target.closest('a[href^="#"]')) closeAudible(); });
  if (!partner) {
    $('tabbar').addEventListener('click', e => {
      if (e.target.closest('[data-tabaud]')) { openAudible(''); return; }
      if (e.target.closest('[data-more]')) { const open = !$('moresheet').classList.contains('open'); $('moresheet').classList.toggle('open', open); $('moresheet').setAttribute('aria-hidden', String(!open)); }
    });
    $('moresheet').addEventListener('click', e => { if (e.target.closest('a,[data-mclose]')) { $('moresheet').classList.remove('open'); $('moresheet').setAttribute('aria-hidden', 'true'); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('moresheet')?.classList.remove('open'); });
    $('openlog').onclick = () => openLog('');
    document.querySelector('.side').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACTIONS[b.dataset.act]?.(); });
    const q = $('q'), res = $('results');
    q.oninput = () => {
      const s = q.value.trim().toLowerCase();
      if (!s) { res.style.display = 'none'; return; }
      const hits = A.filter(a => (fullName(a) + ' ' + a.school + ' ' + a.pos + ' ' + a.schools.map(x => x.n).join(' ') + ' ' + a.deals.map(d => d.b).join(' ')).toLowerCase().includes(s)).slice(0, 6);
      const ph = PROSPECTS.filter(p => (p.first_name + ' ' + p.last_name + ' ' + (p.school || '')).toLowerCase().includes(s)).slice(0, 3);
      res.innerHTML = hits.map(a => `<a href="#a-${a.id}"><b class="who">${AV(a, 'xs')}${esc(fullName(a))}</b><span>${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></a>`).join('') + ph.map(p => `<a href="#prospects"><b>${esc(p.first_name + ' ' + p.last_name)}</b><span>prospect · ${esc((p.school || '').toLowerCase())}</span></a>`).join('') || '<div class="empty" style="padding:12px 14px">No matches</div>';
      res.style.display = 'block'; loadAvatars();
    };
    res.onclick = () => { res.style.display = 'none'; q.value = ''; };
  }
  bindView($('view'));
}
// phone-only bottom tab bar (hidden above 760px wide)
const TABI = {
  desk: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  portal: '<path d="M4 12h12"/><path d="M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  athletes: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4"/><path d="M18 14c2 .7 3 2.8 3 6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
};
const tabIcon = k => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TABI[k]}</svg>`;
function renderTabs(route, badge) {
  const tb = $('tabbar'); if (!tb) return;
  const main = ['desk', 'portal', 'athletes'];
  const label = { desk: 'Desk', portal: 'Portal', athletes: 'Roster' };
  const moreCount = (badge.tasks || 0) + (badge.prospects || 0) + (badge.content || 0) + (badge.team || 0);
  const inMore = !main.includes(route);
  const tab = k => `<a href="#${k}" class="tab${route === k ? ' on' : ''}"${route === k ? ' aria-current="page"' : ''}>${tabIcon(k)}<span>${label[k]}</span>${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`;
  tb.innerHTML = tab('desk') + tab('portal') + `<button class="tab aud" type="button" data-tabaud aria-label="Ask Audible">${BOT(34)}</button>` + tab('athletes') +
    `<button class="tab${inMore ? ' on' : ''}" type="button" data-more aria-label="More pages">${tabIcon('more')}<span>More</span>${moreCount ? `<i>${moreCount}</i>` : ''}</button>`;
  $('moreitems').innerHTML = NAV.map(([g, items]) => `<div class="msg"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k) && !main.includes(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
}
let renderSeq = 0, lastAth = null;
async function render() {
  if (!me) return;
  if (!$('view')) shell();
  if (me.role === 'partner') { $('view').innerHTML = vPartner(); loadThumbs(); return; }
  const h = (location.hash || '#desk').slice(1);
  const a = h.startsWith('a-') ? byId(h.slice(2)) : null;
  if (a && a.id !== lastAth) { ptab = 'overview'; lastAth = a.id; }
  const route = a ? (a.lvl === 'hs' ? 'recruiting' : a.lvl === 'pro' ? 'athletes' : 'portal') : (ROUTES.includes(h) ? h : h === 'headshots' ? 'athletes' : 'desk');
  const badge = { portal: A.filter(x => x.lvl === 'college' && ['entered', 'visiting'].includes(x.portal?.stage)).length, tasks: TASKS.filter(t => t.whoAll.includes(me.id) && !t.done).length, prospects: PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length, content: MEDIA.filter(m => m.status === 'new').length, team: Object.values(PEOPLE).filter(p => p.role === 'pending' && !['cutroom', 'athlete'].includes(p.signup_app)).length };
  $('nav').innerHTML = NAV.map(([g, items]) => `<div class="ng"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
  renderTabs(route, badge);
  const seq = ++renderSeq;
  const html = a ? await vAthlete(a) : h === 'headshots' ? vHeadshots() : ({ desk: vDesk, portal: vPortal, athletes: vAthletes, recruiting: vRecruiting, prospects: vProspects, deals: vDeals, contracts: vContracts, content: vContent, tasks: vTasks, calendar: vCalendar, team: vTeam })[route]();
  if (seq === renderSeq) { $('view').innerHTML = html; loadThumbs(); loadAvatars(); if (h === 'headshots' && HSGO) { const g = byId(HSGO); HSGO = null; if (g) findHeadshot(g).then(() => paintHS(g)); } }
}
const current = () => { const h = location.hash.slice(1); return h.startsWith('a-') ? byId(h.slice(2)) : null; };

/* ---------------- generic form dialog ---------------- */
let formSubmit = null;
function openForm(title, fields, onSubmit, saveLabel = 'Save', extra = null) {
  $('formtitle').textContent = title;
  const xb = $('extraform'); xb.hidden = !extra; xb.textContent = extra ? extra.label : ''; xb.onclick = extra ? () => { $('formdlg').close(); extra.run(); } : null;
  $('saveform').textContent = saveLabel;
  $('saveform').classList.toggle('bad', /^Delete/.test(saveLabel));
  $('formerr').textContent = '';
  $('formfields').innerHTML = fields.map(f => {
    const id = 'f_' + f.id, wide = f.wide || f.type === 'textarea' ? ' wide' : '';
    if (f.type === 'note') return `<p class="field fnote wide${f.warn ? ' warn' : ''}"${f.warn ? ' role="alert"' : ''}>${esc(f.value || '')}</p>`;
    if (f.type === 'checks') { const on = [].concat(f.value || []); return `<fieldset class="field checks wide" id="${id}"><legend>${esc(f.label)}</legend><div class="chkgrid">${f.options.map(([v, t], i) => `<label class="chk"><input type="checkbox" value="${esc(v)}" id="${id}_${i}"${on.includes(v) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>`; }
    if (f.type === 'checkbox') return `<div class="field check${wide}"><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
    if (f.type === 'select') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><select id="${id}">${f.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    if (f.type === 'textarea') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}">${esc(f.value ?? '')}</textarea></div>`;
    return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><input id="${id}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.list ? `list="${id}_l"` : ''} ${f.step ? `step="${f.step}"` : ''}>${f.list ? `<datalist id="${id}_l">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}</div>`;
  }).join('');
  formSubmit = async () => {
    const v = {};
    fields.filter(f => f.type !== 'note').forEach(f => { const el = $('f_' + f.id); v[f.id] = f.type === 'checks' ? [...el.querySelectorAll('input:checked')].map(x => x.value) : f.type === 'checkbox' ? el.checked : el.value.trim(); });
    const missing = fields.find(f => f.req && (Array.isArray(v[f.id]) ? !v[f.id].length : !v[f.id]));
    if (missing) { $('formerr').textContent = missing.reqMsg || missing.label + ' is required.'; return; }
    $('saveform').disabled = true;
    try { const ok = await onSubmit(v); if (ok !== false) $('formdlg').close(); }
    catch (e) { $('formerr').textContent = e.message || String(e); }
    finally { $('saveform').disabled = false; }
  };
  $('formdlg').showModal();
  const first = $('formfields').querySelector('input,select,textarea'); if (first) first.focus();
}
$('form').addEventListener('submit', e => { e.preventDefault(); formSubmit && formSubmit(); });
$('closeform').onclick = $('cancelform').onclick = () => $('formdlg').close();

const peopleOpts = (blank = 'Unassigned') => [['', blank], ...Object.values(PEOPLE).map(p => [p.id, p.full_name])];
const athleteOpts = () => [['', 'No athlete'], ...A.map(a => [a.id, fullName(a)])];
const intOrNull = v => v === '' || v == null ? null : parseInt(v, 10);
const moneyOrNull = v => v === '' || v == null ? null : Number(v);
async function schoolId(name, kind) {
  if (!name) return null;
  const hit = SCHOOLS.find(s => s.name.toLowerCase() === name.toLowerCase() && s.kind === kind);
  if (hit) return hit.id;
  const r = await sb.from('schools').insert({ name, kind }).select('id').single();
  if (r.error) { const again = await sb.from('schools').select('id').eq('name', name).eq('kind', kind).maybeSingle(); if (again.data) return again.data.id; throw r.error; }
  SCHOOLS.push({ id: r.data.id, name, kind });
  return r.data.id;
}
const throwIf = r => { if (r.error) throw r.error; return r.data; };
// tick-to-confirm delete dialog used by every Delete button
// "Already done" on a suggested move: do the matching bookkeeping so it stays cleared
async function moveDone(m) {
  const a = byId(m.a);
  try {
    if (/^check in with /i.test(m.p)) {
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'contact', body: 'Checked in with ' + (a ? a.first : 'them') + '.' }));
      throwIf(await sb.from('athletes').update({ last_contacted_at: new Date().toISOString() }).eq('id', m.a));
    } else if (/^post .*commitment/i.test(m.p) && a?.portal) {
      throwIf(await sb.from('portal_entries').update({ announcement_posted: true }).eq('id', a.portal.id));
    } else {
      throwIf(await sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'done', hide_until: iso(D(365)) }));
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'general', body: 'Done: ' + m.p }));
    }
    await refresh('Marked done');
  } catch (e) { fail(e); }
}
function confirmDelete(title, info, label, doIt) {
  openForm(title, [{ id: 'info', type: 'note', wide: true, value: info }, { id: 'ok', label, type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    await doIt();
  }, 'Delete');
}
const delBtn = (label, title, info, tick, doIt) => ({ label, run: () => confirmDelete(title, info, tick, doIt) });


/* ---------------- athlete contract page (athletes see only their contract and a question box) ---------------- */
const athletePageUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'athlete/';
function portalPanel(a) {
  const ks = PCON.filter(k => k.athlete_id === a.id), inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  const qs = PQS.filter(x => x.athlete_id === a.id), open = qs.filter(x => x.status === 'open');
  const status = linked ? st('var(--neon)', 'Signed up' + (inv ? ' · ' + inv.email : '')) : inv ? st('var(--amber)', 'Waiting for ' + inv.email + ' to sign up') : st('var(--grey)', 'No login yet');
  const right = `<button class="btn sm" type="button" data-act="ap-preview">Preview</button><button class="btn sm" type="button" data-act="ap-invite">${inv || linked ? 'Login' : 'Add login email'}</button><button class="btn sm go" type="button" data-act="ap-upload">Upload contract</button>`;
  const table = ks.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th><th>on their page</th><th>opened</th><th></th></tr></thead><tbody>${ks.map(k => `<tr>
    <td><div class="nm">${esc(k.title)}</div><span class="mono">added ${esc(stampDay(k.created_at))}</span></td>
    <td>${k.published ? st('var(--neon)', 'Showing') : st('var(--grey)', 'Hidden')} <button class="btn sm" type="button" data-apshow="${k.id}">${k.published ? 'Hide' : 'Show it'}</button></td>
    <td class="mono">${k.first_viewed_at ? esc(stampDay(k.first_viewed_at)) : 'not yet'}</td>
    <td><button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button> <button class="btn sm del" type="button" data-aprm="${k.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : empty('No contract on ' + esc(a.first) + '\'s athlete page yet. Upload the PDF, then choose Show it when it\'s ready.');
  const qlist = qs.length ? `<div class="apq">${qs.slice(0, 12).map(x => `<div class="apqi"><div><b>"${esc(x.question)}"</b><span class="mono">${esc(stampDay(x.created_at))} · ${x.answered ? 'answered by Audible' : x.status === 'open' ? 'needs an agent' : 'handled'}</span></div>${x.status === 'open' ? `<button class="btn sm" type="button" data-apq="${x.id}">Mark answered</button>` : ''}</div>`).join('')}</div>` : '';
  return panel('Athlete page' + (open.length ? ` <i class="cnt">${open.length}</i>` : ''), right,
    `<div class="apline">${status}<span class="mono">${esc(athletePageUrl())}</span></div>${table}${qs.length ? `<h3 class="aph">Their questions${open.length ? ' · ' + open.length + ' need an agent' : ''}</h3>${qlist}` : ''}`, 's12 appanel');
}
const stampDay = t => { const d = new Date(t); return MON[d.getMonth()] + ' ' + d.getDate(); };
function inviteForm(a) {
  const inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  openForm('Login for ' + fullName(a), [
    { id: 'info', type: 'note', wide: true, value: 'Add the email ' + a.first + ' will use. Nothing is sent from here. Send them the athlete page link yourself: ' + athletePageUrl() + ' . They create their own password there, it works the same on every device, and their login only ever sees their own contract.' },
    { id: 'email', label: 'Email', type: 'email', value: inv?.email || '', req: true, wide: true }
  ], async v => {
    const email = v.email.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That email doesn\'t look right.');
    const r = inv ? await sb.from('athlete_invites').update({ email, ...(email !== inv.email ? { claimed_by: null, claimed_at: null } : {}) }).eq('id', inv.id)
      : await sb.from('athlete_invites').insert({ athlete_id: a.id, email });
    if (r.error) throw new Error(/duplicate|unique/i.test(r.error.message) ? 'That email is already used for another athlete.' : r.error.message);
    await refresh('Saved. ' + a.first + ' can sign up at the athlete page with ' + email + '.');
  }, inv ? 'Save' : 'Add email', inv || linked ? delBtn('Remove access', 'Remove ' + a.first + '\'s login?', a.first + ' won\'t be able to see their contract page anymore. Their contract stays in Legacy ARM.', 'Yes, remove their access', async () => {
    throwIf(await sb.from('athlete_logins').delete().eq('athlete_id', a.id));
    if (inv) throwIf(await sb.from('athlete_invites').delete().eq('id', inv.id));
    await refresh('Access removed');
  }) : null);
}
async function sendContractToPortal(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  if (!k.file_path) { toast('Upload the contract PDF to the vault before sending it for signature.'); return; }
  if (k.status === 'signed' || k.esign_envelope_id) { toast('This contract already has a completed or active e-signature record.'); return; }
  try {
    let portalId = k.portal_contract_id || null;
    if (portalId) {
      throwIf(await sb.from('portal_contracts').update({ published: true }).eq('id', portalId));
    } else {
      const { data: file, error } = await sb.storage.from('athlete-files').download(k.file_path);
      if (error || !file) throw error || new Error('Could not read the contract PDF.');
      const path = 'portal/' + k.athlete_id + '/' + Date.now() + '-' + safeName(k.title + '.pdf');
      throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: 'application/pdf' }));
      const made = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: k.athlete_id, title: k.title, file_path: path, published: true, created_by: me.id
      }).select('id').single());
      portalId = made.id;
    }
    throwIf(await sb.from('contracts').update({
      portal_contract_id: portalId, status: 'sent', esign_provider: 'DocuSeal'
    }).eq('id', k.id));
    await refresh('Published to the athlete portal. The athlete can sign there; guardian and Chris Rogers are invited in order.');
  } catch (e) { fail(e, 'Could not publish this contract for signing'); }
}

async function portalUpload(a) {
  const file = await pickFile('.pdf,application/pdf'); if (!file) return;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('Use a PDF.'); return; }
  openForm('Contract for ' + a.first + '\'s athlete page', [
    { id: 'info', type: 'note', wide: true, value: file.name + '. It stays hidden from ' + a.first + ' until you choose Show it.' },
    { id: 'title', label: 'Title they see', value: 'NIL Management Agreement', req: true, wide: true },
    { id: 'show', label: 'Show it on ' + a.first + '\'s page now', type: 'checkbox', value: false }
  ], async v => {
    const stamp = Date.now(), fileName = safeName(file.name);
    const vaultPath = 'contracts/' + a.id + '/' + stamp + '-' + fileName;
    const portalPath = 'portal/' + a.id + '/' + stamp + '-' + fileName;
    let portalId = null;
    try {
      throwIf(await sb.storage.from('athlete-files').upload(vaultPath, file, { contentType: 'application/pdf' }));
      throwIf(await sb.storage.from('athlete-files').upload(portalPath, file, { contentType: 'application/pdf' }));
      const portalRow = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: a.id, title: v.title, file_path: portalPath, published: !!v.show, created_by: me.id
      }).select('id').single());
      portalId = portalRow.id;
      throwIf(await sb.from('contracts').insert({
        athlete_id: a.id, portal_contract_id: portalId, title: v.title, kind: 'agency',
        counterparty: 'Legacy Sports Advisors, LLC', status: v.show ? 'sent' : 'draft',
        file_path: vaultPath, esign_provider: v.show ? 'DocuSeal' : null, created_by: me.id
      }));
    } catch (e) {
      if (portalId) await sb.from('portal_contracts').delete().eq('id', portalId);
      await sb.storage.from('athlete-files').remove([vaultPath, portalPath]);
      throw e;
    }
    await refresh(v.show ? 'Contract is on ' + a.first + '\'s page and in the vault. They can sign from their athlete account.' : 'Contract is in the vault and hidden from the athlete until you publish it.');
  }, 'Upload');
}
function portalRemove(id) {
  const k = PCON.find(x => x.id === id); if (!k) return;
  if (['pending', 'completed'].includes(k.signing_status)) { toast('This contract has an active or completed signing record. It cannot be removed from the portal.'); return; }
  confirmDelete('Remove this contract from their page?', '"' + k.title + '" comes off the athlete\'s page. The original vault copy stays in the Contract Vault.', 'Yes, remove it', async () => {
    throwIf(await sb.from('contracts').update({ portal_contract_id: null, status: 'draft', esign_provider: null }).eq('portal_contract_id', id));
    await sb.storage.from('athlete-files').remove([k.file_path]);
    throwIf(await sb.from('portal_contracts').delete().eq('id', id));
    await refresh('Removed from athlete page. The vault copy is unchanged.');
  });
}
/* ---------------- actions ---------------- */
const ACTIONS = {
  'add-portal-offer': () => { const a = current(); if (a) portalOfferForm(a); },
  'ap-invite': () => { const a = current(); if (a) inviteForm(a); },
  'ap-upload': () => { const a = current(); if (a) portalUpload(a); },
  'ap-preview': () => { const a = current(); if (a) window.open('athlete/?preview=' + a.id, '_blank', 'noopener'); },
  'quick': () => openLog(''),
  'add-athlete': () => athleteForm(null),
  'edit-athlete': () => athleteForm(current()),
  'add-task': () => taskForm(null),
  'add-task-a': () => taskForm(current()?.id),
  'add-update': () => openLog(current() ? current().first + ' ' : ''),
  'log-contact': async () => {
    const a = current(); if (!a) return;
    openForm('Log a check-in with ' + a.first, [{ id: 'body', label: 'What did you talk about?', type: 'textarea', value: 'Checked in with ' + a.first + '.' }], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', body: v.body || 'Checked in.' }));
      await refresh('Check-in logged');
    });
  },
  'add-school': () => {
    const a = current(); if (!a) return;
    openForm('Add a school for ' + a.first, [
      { id: 'school', label: 'School', req: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      { id: 'stage', label: 'Stage', type: 'select', value: 'interest', options: Object.entries(RSTAGE) },
      { id: 'date', label: 'Visit date', type: 'date' },
      { id: 'coach', label: 'Coach or contact' },
      { id: 'fit', label: 'ProgramFit score (0 to 100)', type: 'number' }
    ], async v => {
      const sid = await schoolId(v.school, 'college');
      const recruiting = throwIf(await sb.from('recruiting').upsert({ athlete_id: a.id, school_id: sid, stage: v.stage, visit_date: v.date || null, coach_name: v.coach || null, fit_score: intOrNull(v.fit) }, { onConflict: 'athlete_id,school_id' }).select('id').single());
      if (v.date && isVisit(v.stage)) throwIf(await sb.from('key_dates').upsert({ recruiting_id: recruiting.id, title: fullName(a) + ' visit · ' + v.school, kind: 'visit', starts_on: v.date, athlete_id: a.id }, { onConflict: 'recruiting_id' }));
      else throwIf(await sb.from('key_dates').delete().eq('recruiting_id', recruiting.id));
      await refresh('School saved');
    });
  },
  'add-deal': () => dealForm(null),
  'add-deal-a': () => dealForm(current()?.id),
  'add-contact': () => {
    const a = current(); if (!a) return;
    openForm('Add a contact for ' + a.first, [
      { id: 'name', label: 'Name', req: true }, { id: 'rel', label: 'Relationship', list: ['Mother', 'Father', 'Guardian', 'Head coach', 'Position coach', 'Recruiting coordinator', 'Trainer', 'Brand contact'] },
      { id: 'phone', label: 'Phone' }, { id: 'email', label: 'Email', type: 'email' }
    ], async v => {
      throwIf(await sb.from('contacts').insert({ athlete_id: a.id, name: v.name, relationship: v.rel || null, phone: v.phone || null, email: v.email || null }));
      await refresh('Contact saved');
    });
  },
  'edit-private': async () => {
    const a = current(); if (!a) return;
    const p = (await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle()).data || {};
    openForm('Private details · ' + a.first, [
      { id: 'date_of_birth', label: 'Date of birth', type: 'date', value: p.date_of_birth }, { id: 'phone', label: 'Phone', value: p.phone },
      { id: 'email', label: 'Email', type: 'email', value: p.email }, { id: 'gpa', label: 'GPA', type: 'number', step: '0.01', value: p.gpa },
      { id: 'home_address', label: 'Home address', wide: true, value: p.home_address },
      { id: 'guardian_name', label: 'Guardian name', value: p.guardian_name }, { id: 'guardian_phone', label: 'Guardian phone', value: p.guardian_phone },
      { id: 'guardian_email', label: 'Guardian email', type: 'email', wide: true, value: p.guardian_email }
    ], async v => {
      const row = { athlete_id: a.id }; Object.entries(v).forEach(([k, x]) => row[k] = x === '' ? null : x);
      throwIf(await sb.from('athlete_private').upsert(row));
      await refresh('Private details saved');
    });
  },
  'add-date': () => openForm('Add a key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true },
    { id: 'kind', label: 'Type', type: 'select', value: 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true }, { id: 'end', label: 'End date (optional)', type: 'date' }
  ], async v => {
    throwIf(await sb.from('key_dates').insert({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }));
    await refresh('Date added');
  }),
  'new-list': () => openForm('New client list', [{ id: 'name', label: 'List name, like Chris Rogers', req: true, wide: true }], async v => { const b = throwIf(await sb.from('books').insert({ name: v.name.trim() }).select('id').single()); throwIf(await sb.from('book_members').insert({ book_id: b.id, user_id: me.id })); await refresh(v.name.trim() + ' list added'); }),
  'hs-saveall': async () => {
    const ready = A.filter(a => HS[a.id]?.st === 'ready'); if (!ready.length) { toast('Nothing found yet. Tap Find all missing first.'); return; }
    let n = 0; for (const a of ready) { try { await saveHeadshot(a, HS[a.id].shot, seasonNow(), HS[a.id].source); HS[a.id] = { st: 'saved' }; n++; } catch (e) { HS[a.id] = { st: 'error', msg: 'Didn\'t save. Try again.' }; } }
    await refresh(pl(n, 'headshot') + ' saved');
  },
  'clear-sample': () => openForm('Clear sample data?', [{ id: 'ok', label: 'Yes, delete all sample athletes and their records', type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    throwIf(await sb.rpc('clear_sample_data'));
    await refresh('Sample data cleared');
  }, 'Delete sample data')
};

function athleteForm(a) {
  const r = a?.raw || {};
  openForm(a ? 'Edit ' + fullName(a) : 'Add an athlete', [
    { id: 'first', label: 'First name', req: true, value: r.first_name }, { id: 'last', label: 'Last name', req: true, value: r.last_name },
    { id: 'level', label: 'Level', type: 'select', value: r.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'pos', label: 'Position', value: r.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'Current school', value: a?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'elig', label: 'Years of eligibility left (college)', type: 'number', value: r.eligibility_left },
    { id: 'grad', label: 'Class year (high school)', type: 'number', value: r.grad_year },
    { id: 'num', label: 'Jersey number', value: r.jersey_number }, { id: 'home', label: 'Hometown', value: r.hometown },
    { id: 'height', label: 'Height in inches', type: 'number', value: r.height_inches }, { id: 'weight', label: 'Weight', type: 'number', value: r.weight_lbs },
    { id: 'rstat', label: 'Status (same as on the roster)', type: 'select', value: r.roster_status || '', options: [['', 'Not set'], ...RSTAT.college.map(o => [o[0], o[1] + ' (college)']), ...RSTAT.hs.map(o => [o[0], o[1] + ' (high school)'])] },
    { id: 'every', label: 'Check in every (days)', type: 'number', value: r.contact_every_days ?? 14 },
    ...(canMoney() ? [
      { id: 'projectionCollegeAnnualEarnings', label: 'Projection college annual earnings ($)', type: 'number', value: r.projection_college_annual_earnings ?? '' },
      { id: 'collegeAnnualEarnings', label: 'College annual earnings ($)', type: 'number', value: r.college_annual_earnings ?? '' },
    ] : []),
    { id: 'minor', label: 'Under 18', type: 'checkbox', value: r.is_minor },
  ], async v => {
    const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
    const okStat = (RSTAT[v.level === 'high_school' ? 'hs' : v.level] || []).some(o => o[0] === v.rstat);
    if (v.rstat && !okStat) throw new Error('That status doesn\'t fit a ' + (v.level === 'high_school' ? 'high school' : v.level) + ' player. Pick one marked ' + (v.level === 'high_school' ? '(high school)' : v.level === 'college' ? '(college)' : 'Not set') + '.');
    const row = { first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind),
      eligibility_left: intOrNull(v.elig), grad_year: intOrNull(v.grad), jersey_number: v.num || null, hometown: v.home || null,
      height_inches: intOrNull(v.height), weight_lbs: intOrNull(v.weight), contact_every_days: intOrNull(v.every) || 14, is_minor: v.minor, roster_status: v.rstat || null };
    if (canMoney()) {
      row.projection_college_annual_earnings = moneyOrNull(v.projectionCollegeAnnualEarnings);
      row.college_annual_earnings = moneyOrNull(v.collegeAnnualEarnings);
      for (const [label, amount] of [['Projection college annual earnings', row.projection_college_annual_earnings], ['College annual earnings', row.college_annual_earnings]]) {
        if (amount != null && (!Number.isFinite(amount) || amount < 0)) throw new Error(label + ' must be a non-negative number.');
      }
    }
    if (a) { throwIf(await sb.from('athletes').update(row).eq('id', a.id)); await refresh('Saved'); return; }
    const initialBook = defaultBook() || null;
    const made = throwIf(await sb.from('athletes').insert({ ...row, book_id: initialBook, last_contacted_at: new Date().toISOString() }).select('id').single());
    if (initialBook) throwIf(await sb.from('athlete_book_memberships').insert({ athlete_id: made.id, book_id: initialBook }));
    if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, from_school_id: row.current_school_id, stage: 'considering' }));
    await refresh(v.first + ' added');
    location.hash = 'a-' + made.id;
  }, 'Save', a && isAdmin() ? delBtn('Delete athlete', 'Delete ' + fullName(a) + '?',
    fullName(a) + ' comes off Legacy ARM for good, with everything tied to them: portal and recruiting history, deals, contracts, notes, contacts, tasks, stats, social and media records. This can\'t be undone.',
    'Yes, delete ' + fullName(a) + ' and all their records', async () => {
      throwIf(await sb.from('tasks').delete().eq('athlete_id', a.id));
      throwIf(await sb.from('athletes').delete().eq('id', a.id));
      try { const { data } = await sb.storage.from('athlete-files').list('media/' + a.id, { limit: 1000 }); if (data?.length) await sb.storage.from('athlete-files').remove(data.map(f => 'media/' + a.id + '/' + f.name)); } catch (e) { console.warn(e); }
      location.hash = 'athletes';
      await refresh(fullName(a) + ' deleted');
    }) : null);
}
const teamList = () => Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role));
function forOpts(cur) {
  const team = teamList().sort((x, y) => (y.id === me.id) - (x.id === me.id) || (x.full_name || '').localeCompare(y.full_name || ''));
  const o = [...team.map(p => [p.id, (p.full_name || p.name) + (p.id === me.id ? ' (you)' : '')]), ...WAITING.map(w => ['w:' + w.id, w.full_name + ' (not on ARM yet)'])];
  [].concat(cur || []).forEach(c => { if (c && !o.some(x => x[0] === c)) o.push([c, pname(c)]); });
  return o;
}
// pre: { title, details, athlete, due, pri, who (list), msg, source } fills a new task (from Audible, a quick update or a suggested move)
function taskForm(athleteId, t, pre = {}) {
  const r = t?.raw || {}, cur = t ? t.whoAll : [].concat(pre.who || []).filter(Boolean);
  openForm(t ? 'Edit task' : 'New task', [
    ...(pre.msg ? [{ id: 'msg', type: 'note', warn: true, value: pre.msg }] : []),
    { id: 'title', label: 'Task', req: true, wide: true, value: t ? r.title : pre.title },
    { id: 'who', label: 'For (pick everyone it\'s for)', type: 'checks', req: true, reqMsg: NEED_FOR, value: cur, options: forOpts(cur) },
    { id: 'athlete', label: 'Athlete', type: 'select', value: t ? r.athlete_id || '' : pre.athlete || athleteId || '', options: athleteOpts() },
    { id: 'due', label: 'Due', type: 'date', value: t ? r.due_date || '' : pre.due || iso(D(1)) },
    { id: 'pri', label: 'Priority', type: 'select', value: t ? r.priority || 'normal' : pre.pri || 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { id: 'details', label: 'Details', type: 'textarea', value: t ? r.details : pre.details },
    { id: 'everyone', label: 'Show this task to everyone on the team', type: 'checkbox', wide: true, value: r.for_everyone }
  ], async v => {
    if (!v.who.length) throw new Error(NEED_FOR);
    const row = { title: v.title, ...forCols(v.who), athlete_id: v.athlete || null, due_date: v.due || null, priority: v.pri, details: v.details || null, for_everyone: !!v.everyone };
    if (t) { throwIf(await sb.from('tasks').update(row).eq('id', t.id)); await refresh('Task saved'); return; }
    throwIf(await sb.from('tasks').insert({ ...row, created_by: me.id, source: pre.source || 'manual' }));
    await refresh('Task added' + (v.who.length === 1 && v.who[0] === me.id ? '' : ' for ' + v.who.map(w => w === me.id ? 'you' : pname(w)).join(', ')));
  }, 'Save', t && isAdmin() ? delBtn('Delete task', 'Delete this task?', '"' + r.title + '" comes off everyone\'s list for good.', 'Yes, delete this task', async () => {
    throwIf(await sb.from('tasks').delete().eq('id', t.id)); await refresh('Task deleted');
  }) : null);
}
function updateForm(u) {
  const r = u.raw || {}, a = byId(u.a);
  openForm('Edit note' + (a ? ' · ' + fullName(a) : ''), [
    { id: 'body', label: 'Note', type: 'textarea', req: true, value: r.body },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() }
  ], async v => {
    throwIf(await sb.from('updates').update({ body: v.body, athlete_id: v.athlete || null }).eq('id', u.id)); await refresh('Note saved');
  }, 'Save', isAdmin() ? delBtn('Delete note', 'Delete this note?', '"' + String(r.body || '').slice(0, 140) + '" comes off the log for good.', 'Yes, delete this note', async () => {
    throwIf(await sb.from('updates').delete().eq('id', u.id)); await refresh('Note deleted');
  }) : null);
}
function dateForm(k) {
  const r = k.raw || {};
  openForm('Edit key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true, value: r.title },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true, value: r.starts_on }, { id: 'end', label: 'End date (optional)', type: 'date', value: r.ends_on }
  ], async v => {
    throwIf(await sb.from('key_dates').update({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }).eq('id', k.id));
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: v.start }).eq('id', r.recruiting_id));
    await refresh('Date saved');
  }, 'Save', isAdmin() ? delBtn('Delete date', 'Delete this date?', '"' + r.title + '" comes off the calendar for good.', 'Yes, delete this date', async () => {
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: null }).eq('id', r.recruiting_id)); throwIf(await sb.from('key_dates').delete().eq('id', k.id)); await refresh('Date deleted');
  }) : null);
}
function dealForm(athleteId, d) {
  const r = d?.raw || {};
  openForm(d ? 'Edit ' + (r.brand || 'deal') : 'Add a deal', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'brand', label: 'Brand', req: true, value: r.brand },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'nil', options: Object.entries(DKIND) },
    { id: 'stage', label: 'Stage', type: 'select', value: r.stage || 'lead', options: [['lead', 'Lead'], ['negotiating', 'Negotiating'], ['signed', 'Signed'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost']] },
    { id: 'value', label: 'Value ($)', type: 'number', value: r.value_cents != null ? r.value_cents / 100 : '' }, { id: 'commission', label: 'Commission %', type: 'number', step: '0.1', value: r.commission_pct },
    { id: 'start', label: 'Start date', type: 'date', value: r.start_date }, { id: 'end', label: 'End date', type: 'date', value: r.end_date },
    { id: 'deliv', label: 'Deliverables', type: 'textarea', value: r.deliverables }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const row = { athlete_id: v.athlete, brand: v.brand, kind: v.kind, stage: v.stage, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null,
      commission_pct: v.commission ? parseFloat(v.commission) : null, start_date: v.start || null, end_date: v.end || null, deliverables: v.deliv || null };
    if (d) { throwIf(await sb.from('deals').update(row).eq('id', d.id)); await refresh('Deal saved'); return; }
    throwIf(await sb.from('deals').insert({ ...row, owner_id: me.id }));
    await refresh('Deal added');
  }, 'Save', d && isAdmin() ? delBtn('Delete deal', 'Delete the ' + r.brand + ' deal?', 'The ' + r.brand + ' deal and its payments come off Legacy ARM for good. A contract in the vault stays, just no longer tied to this deal.', 'Yes, delete this deal', async () => {
    throwIf(await sb.from('deals').delete().eq('id', d.id)); await refresh('Deal deleted');
  }) : null);
}

async function movePortal(a, stage) {
  if (!a) return;
  const patch = { stage };
  if (stage === 'entered' && a.portal?.entered == null) patch.entered_on = iso(today());
  if (a.portal) await run(sb.from('portal_entries').update(patch).eq('id', a.portal.id), a.first + ' moved to ' + stageOf(stage).t);
  else await run(sb.from('portal_entries').insert({ athlete_id: a.id, ...patch }), a.first + ' moved to ' + stageOf(stage).t);
}

/* ---------------- v3 actions: assistant, contacts, fit, social, media, contracts, prospects ---------------- */
function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '';
    i.onchange = () => res(i.files[0] || null); i.click();
  });
}
const safeName = n => n.replace(/[^\w.\-]+/g, '_').slice(-80);
/* Google Drive: file a link to Drive photos and videos under the athlete. Nothing is copied into Supabase storage. */
async function driveMedia(a, isPartner) {
  if (!driveReady(GOOGLE)) { toast('Google Drive isn\'t set up yet. The setup steps are in Legacy Studio under Add media, then Pick from Google Drive.'); return; }
  try {
    const docs = await pickFromDrive(GOOGLE, { kinds: ['image', 'video'] }); if (!docs.length) return;
    for (const x of docs) throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: 'drive:' + x.id, file_name: x.name, mime_type: x.mimeType, caption: null, status: isPartner ? 'new' : 'approved' }));
    await refresh(docs.length > 1 ? `Added ${docs.length} files from Google Drive` : 'Added from Google Drive');
  } catch (e) { fail(e, 'Google Drive didn\'t work'); }
}
async function uploadMedia(a, isPartner) {
  const file = await pickFile('image/*,video/*'); if (!file) return;
  if (file.size > 50 * 1024 * 1024) { toast('That file is over 50 MB.'); return; }
  openForm('Upload for ' + a.first, [{ id: 'cap', label: 'Caption or note (optional)', wide: true, value: file.name.replace(/\.[^.]+$/, '') }], async v => {
    const path = 'media/' + a.id + '/' + Date.now() + '-' + safeName(file.name);
    throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type }));
    throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: path, file_name: file.name, mime_type: file.type, caption: v.cap || null, status: isPartner ? 'new' : 'approved' }));
    await refresh(isPartner ? 'Uploaded. The Legacy team will review it.' : 'Uploaded');
  }, 'Upload');
}
async function openFile(path) {
  if (isDrivePath(path)) { window.open(driveView(drivePathId(path)), '_blank', 'noopener'); return; }
  const r = await sb.storage.from('athlete-files').createSignedUrl(path, 600);
  if (r.error) { fail(r.error, 'Couldn\'t open the file'); return; }
  window.open(r.data.signedUrl, '_blank', 'noopener');
}
function contractForm(athleteId, pre = {}) {
  const dealOpts = [['', 'Not tied to a deal'], ...A.filter(a => !athleteId || a.id === athleteId).flatMap(a => a.deals.map(d => [d.id, fullName(a) + ' · ' + d.b]))];
  openForm(pre.formTitle || 'Add to the vault', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'title', label: 'Title', req: true, wide: true, value: pre.title },
    { id: 'deal', label: 'NIL deal it covers', type: 'select', value: pre.deal || '', options: dealOpts },
    { id: 'kind', label: 'Type', type: 'select', value: pre.kind || 'nil', options: [['agency', 'Agency agreement'], ['nil', 'NIL'], ['marketing', 'Marketing'], ['endorsement', 'Endorsement'], ['other', 'Other']] },
    { id: 'party', label: 'Other party', value: pre.party },
    { id: 'status', label: 'Status', type: 'select', value: 'draft', options: [['draft', 'Draft'], ['sent', 'Out for signature'], ['signed', 'Signed'], ['expired', 'Expired'], ['terminated', 'Terminated']] },
    { id: 'value', label: 'Value ($)', type: 'number' },
    { id: 'start', label: 'Start date', type: 'date' }, { id: 'end', label: 'End date', type: 'date' },
    { id: 'file', label: 'Attach the contract file now', type: 'checkbox', value: true },
    { id: 'notes', label: 'Notes', type: 'textarea' }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const made = throwIf(await sb.from('contracts').insert({ athlete_id: v.athlete, deal_id: v.deal || null, title: v.title, kind: v.kind, counterparty: v.party || null, status: v.status, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null, start_date: v.start || null, end_date: v.end || null, signed_on: v.status === 'signed' ? iso(today()) : null, notes: v.notes || null, created_by: me.id }).select('id').single());
    if (v.file) { $('formdlg').close(); await refresh(); await uploadContract(made.id); return false; }
    await refresh('Contract added');
  });
}
async function uploadContract(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  const file = await pickFile('.pdf,.doc,.docx,image/*'); if (!file) return;
  const path = 'contracts/' + k.athlete_id + '/' + Date.now() + '-' + safeName(file.name);
  const up = await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type });
  if (up.error) { fail(up.error, 'Upload failed'); return; }
  await run(sb.from('contracts').update({ file_path: path }).eq('id', id), 'Contract file attached');
}
function postForm(athleteId) {
  const med = MEDIA.filter(m => m.athlete_id === athleteId && m.status !== 'rejected');
  openForm('New post', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'cap', label: 'Caption', type: 'textarea', req: true },
    { id: 'ig', label: 'Instagram', type: 'checkbox', value: true }, { id: 'tt', label: 'TikTok', type: 'checkbox' }, { id: 'x', label: 'X', type: 'checkbox' },
    { id: 'when', label: 'Post on (optional)', type: 'datetime-local' },
    ...(med.length ? [{ id: 'media', label: 'Use media', type: 'select', options: [['', 'No media'], ...med.map(m => [m.id, m.caption || m.file_name || 'Upload'])] }] : [])
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const platforms = [v.ig && 'instagram', v.tt && 'tiktok', v.x && 'x'].filter(Boolean);
    if (!platforms.length) throw new Error('Pick at least one platform.');
    throwIf(await sb.from('content_queue').insert({ athlete_id: v.athlete, caption: v.cap, platforms, media_ids: v.media ? [v.media] : [], scheduled_for: v.when ? new Date(v.when).toISOString() : null, status: v.when ? 'scheduled' : 'ready', created_by: me.id }));
    await refresh('Post queued. Mark it posted once it\'s live.');
  }, 'Queue post');
}
function prospectForm(p) {
  openForm(p ? p.first_name + ' ' + p.last_name : 'Add a prospect', [
    { id: 'first', label: 'First name', req: true, value: p?.first_name }, { id: 'last', label: 'Last name', req: true, value: p?.last_name },
    { id: 'pos', label: 'Position', value: p?.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'School', value: p?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'level', label: 'Level', type: 'select', value: p?.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'grad', label: 'Class year', type: 'number', value: p?.grad_year },
    { id: 'by', label: 'Referred by', value: p?.referred_by },
    { id: 'src', label: 'Source', value: p?.referral_source, list: ['Coach', 'Current client', 'Parent', 'Trainer', 'Social media', 'Event', 'Other'] },
    { id: 'stage', label: 'Stage', type: 'select', value: p?.stage || 'new', options: PSTAGES.map(s => [s[0], s[1]]) },
    { id: 'owner', label: 'Owner', type: 'select', value: p?.owner_id ?? me.id, options: peopleOpts() },
    { id: 'next', label: 'Next step', value: p?.next_step }, { id: 'nexton', label: 'Next step date', type: 'date', value: p?.next_step_on },
    { id: 'film', label: 'Film link', type: 'url', wide: true, value: p?.film_url },
    { id: 'notes', label: 'Notes', type: 'textarea', value: p?.notes },
    ...(p && !p.converted_athlete_id ? [{ id: 'convert', label: 'Signed: add them to the roster as an athlete', type: 'checkbox' }] : [])
  ], async v => {
    const row = { first_name: v.first, last_name: v.last, position: v.pos || null, school: v.school || null, level: v.level, grad_year: intOrNull(v.grad), referred_by: v.by || null, referral_source: v.src || null, stage: v.convert ? 'signed' : v.stage, owner_id: v.owner || null, next_step: v.next || null, next_step_on: v.nexton || null, film_url: v.film || null, notes: v.notes || null };
    let id = p?.id;
    if (p) throwIf(await sb.from('prospects').update(row).eq('id', p.id));
    else id = throwIf(await sb.from('prospects').insert(row).select('id').single()).id;
    if (v.convert) {
      const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
      const made = throwIf(await sb.from('athletes').insert({ first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind), grad_year: intOrNull(v.grad), film_url: v.film || null, last_contacted_at: new Date().toISOString() }).select('id').single());
      if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, stage: 'considering' }));
      throwIf(await sb.from('prospects').update({ converted_athlete_id: made.id }).eq('id', id));
      await refresh(v.first + ' is on the roster'); location.hash = 'a-' + made.id; return;
    }
    await refresh(p ? 'Saved' : 'Prospect added');
  }, 'Save', p ? delBtn('Delete prospect', 'Delete ' + p.first_name + ' ' + p.last_name + '?', p.first_name + ' ' + p.last_name + ' comes off the prospect board for good.' + (p.converted_athlete_id ? ' Their athlete page on the roster stays.' : ''), 'Yes, delete this prospect', async () => {
    throwIf(await sb.from('prospects').delete().eq('id', p.id)); await refresh('Prospect deleted');
  }) : null);
}
function intelForm(sid) {
  const i = INTEL.find(x => x.school_id === sid) || {}, s = SCHOOLS.find(x => x.id === sid);
  openForm('Staff intel · ' + (s?.name || 'School'), [
    { id: 'rel', label: 'Our relationship (1 to 5)', type: 'select', value: i.relationship ?? '', options: [['', 'Not set'], ['1', '1 · none'], ['2', '2 · light'], ['3', '3 · working'], ['4', '4 · strong'], ['5', '5 · very close']] },
    { id: 'nil', label: 'NIL budget', type: 'select', value: i.nil_budget ?? '', options: [['', 'Unknown'], ['low', 'Low'], ['mid', 'Mid'], ['high', 'High']] },
    { id: 'needs', label: 'Positions they need (comma separated)', wide: true, value: (i.position_needs || []).join(', ') },
    { id: 'staff', label: 'Staff contact', wide: true, value: i.staff_contact },
    { id: 'notes', label: 'What we know', type: 'textarea', value: i.notes }
  ], async v => {
    throwIf(await sb.from('school_intel').upsert({ school_id: sid, relationship: intOrNull(v.rel), nil_budget: v.nil || null, position_needs: v.needs ? v.needs.split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : [], staff_contact: v.staff || null, notes: v.notes || null, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'school_id' }));
    await refresh('Intel saved');
  });
}
function assignForm(pid) {
  const cur = PARTNERS.filter(x => x.profile_id === pid).map(x => x.athlete_id);
  openForm('Assign athletes to ' + (PEOPLE[pid]?.full_name || 'partner'), A.map(a => ({ id: 'a' + a.id.replace(/-/g, ''), label: fullName(a), type: 'checkbox', value: cur.includes(a.id) })), async v => {
    for (const a of A) {
      const on = v['a' + a.id.replace(/-/g, '')], was = cur.includes(a.id);
      if (on && !was) throwIf(await sb.from('athlete_partners').insert({ athlete_id: a.id, profile_id: pid }));
      if (!on && was) throwIf(await sb.from('athlete_partners').delete().eq('athlete_id', a.id).eq('profile_id', pid));
    }
    await refresh('Assignments saved');
  });
}
Object.assign(ACTIONS, {
  'audible': () => openAudible(''),
  'audible-a': () => { const a = current(); openAudible(); if (a) ask('Tell me about ' + fullName(a)); },
  'log-contact': () => {
    const a = current(); if (!a) return;
    openForm('Log contact with ' + a.first, [
      { id: 'method', label: 'How', type: 'select', value: 'call', options: [['call', 'Call'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person'], ['video', 'Video call'], ['dm', 'Social DM']] },
      { id: 'with', label: 'With', value: a.first, list: [a.first, ...a.contacts.map(c => c.n)] },
      { id: 'body', label: 'What did you talk about?', type: 'textarea', req: true }
    ], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', contact_method: v.method, body: (v.with && v.with !== a.first ? 'With ' + v.with + ': ' : '') + v.body }));
      await refresh('Contact logged');
    });
  },
  'add-fit': () => {
    const a = current(); if (!a) return;
    openForm('ProgramFit scores for ' + a.first, [
      { id: 'school', label: 'School', req: true, wide: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      ...Object.entries(FITLAB).map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number' })),
      { id: 'notes', label: 'Notes', type: 'textarea' }
    ], async v => {
      const sid = await schoolId(v.school, 'college'), scores = {};
      Object.keys(FITLAB).forEach(k => { if (v[k] !== '') scores[k] = Math.max(0, Math.min(100, parseInt(v[k], 10))); });
      const vals = Object.values(scores); if (!vals.length) throw new Error('Add at least one score.');
      const overall = Math.round(vals.reduce((x, y) => x + y, 0) / vals.length);
      throwIf(await sb.from('program_fit').upsert({ athlete_id: a.id, school_id: sid, overall, scores, notes: v.notes || null }, { onConflict: 'athlete_id,school_id' }));
      await refresh('Fit saved · overall ' + overall);
    });
  },
  'add-social': () => {
    const a = current(); if (!a) return;
    openForm('Add a social account for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube'], ['other', 'Other']] },
      { id: 'handle', label: 'Handle', req: true }, { id: 'followers', label: 'Followers today', type: 'number', req: true }, { id: 'eng', label: 'Engagement rate %', type: 'number', step: '0.1' }
    ], async v => {
      const acc = throwIf(await sb.from('social_accounts').upsert({ athlete_id: a.id, platform: v.platform, handle: v.handle.replace(/^@?/, '@') }, { onConflict: 'athlete_id,platform' }).select('id').single());
      throwIf(await sb.from('social_snapshots').upsert({ account_id: acc.id, taken_on: iso(today()), followers: parseInt(v.followers, 10), engagement_rate: v.eng ? parseFloat(v.eng) : null }, { onConflict: 'account_id,taken_on' }));
      await refresh('Account saved');
    });
  },
  'add-post-log': () => {
    const a = current(); if (!a) return;
    openForm('Log a post for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube']] },
      { id: 'on', label: 'Posted on', type: 'date', value: iso(today()) }, { id: 'cap', label: 'Caption', type: 'textarea' },
      { id: 'likes', label: 'Likes', type: 'number' }, { id: 'comments', label: 'Comments', type: 'number' }, { id: 'views', label: 'Views', type: 'number' }, { id: 'url', label: 'Link', type: 'url' }
    ], async v => {
      throwIf(await sb.from('social_posts').insert({ athlete_id: a.id, platform: v.platform, posted_on: v.on || iso(today()), caption: v.cap || null, likes: intOrNull(v.likes), comments: intOrNull(v.comments), views: intOrNull(v.views), url: v.url || null }));
      await refresh('Post logged');
    });
  },
  'new-post': () => postForm(null),
  'new-post-a': () => postForm(current()?.id),
  'upload-media': () => { const a = current(); if (a) uploadMedia(a, false); },
  'drive-media': () => { const a = current(); if (a) driveMedia(a, false); },
  'add-contract': () => contractForm(null),
  'add-contract-a': () => contractForm(current()?.id),
  'add-legacy-a': () => { const a = current(); if (a) contractForm(a.id, { formTitle: 'Agreement with Legacy', title: 'Agency representation agreement', kind: 'agency', party: 'Legacy Sports Advisors' }); },
  'upload-photo': () => { const a = current(); if (a) uploadHeadshot(a); },
  'hs-all': () => hsAll(),
  'add-stats': () => {
    const a = current(); if (!a) return;
    openForm('Season stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'source', label: 'Where from', type: 'select', value: a.lvl === 'hs' ? 'maxpreps' : 'manual', options: [['manual', 'Entered by staff'], ['maxpreps', 'MaxPreps'], ['other', 'Other']] },
      { id: 'team', label: 'Team', value: a.school }, { id: 'games', label: 'Games', type: 'number' },
      { id: 'lines', label: 'One stat per line, like "Rushing yards: 1104" or "Tackles: 62"', type: 'textarea', req: true },
      { id: 'notes', label: 'Notes', wide: true }
    ], async v => {
      const st = {};
      v.lines.split(/\n+/).forEach(l => { const m = l.match(/^\s*([^:=]+?)\s*[:=]\s*(.+?)\s*$/); if (m) st[m[1]] = isNaN(+m[2].replace(/,/g, '')) ? m[2] : +m[2].replace(/,/g, ''); });
      if (!Object.keys(st).length) throw new Error('Write each stat as "name: number".');
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: v.source, team: v.team || null, games: intOrNull(v.games), stats: st, notes: v.notes || null, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Stats saved');
    });
  },
  'add-pff': () => {
    const a = current(); if (!a) return;
    const G = [['overall', 'Overall grade'], ['offense', 'Offense grade'], ['defense', 'Defense grade'], ['run', 'Run grade'], ['pass', 'Pass grade'], ['receiving', 'Receiving grade'], ['pass_block', 'Pass block grade'], ['run_block', 'Run block grade'], ['pass_rush', 'Pass rush grade'], ['run_defense', 'Run defense grade'], ['coverage', 'Coverage grade'], ['tackling', 'Tackling grade']];
    openForm('PFF grades for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'snaps', label: 'Snaps', type: 'number' },
      ...G.map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number', step: '0.1' }))
    ], async v => {
      const st = {}; G.forEach(([k]) => { if (v[k] !== '') st[k] = Math.max(0, Math.min(100, parseFloat(v[k]))); });
      if (!Object.keys(st).length) throw new Error('Add at least one grade.');
      if (v.snaps) st.snaps = parseInt(v.snaps, 10);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'pff', stats: st, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Grades saved');
    });
  },
  'pull-stats': () => {
    const a = current(); if (!a) return;
    openForm('Pull stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'team', label: 'Team that season (as CollegeFootballData spells it)', value: a.school },
      { id: 'name', label: 'Name as listed', value: fullName(a) }
    ], async v => {
      const r = await sb.functions.invoke('cfbd-stats', { body: { name: v.name, team: v.team || undefined, year: parseInt(v.season, 10) } });
      const d = r.data || {};
      if (r.error) throw new Error('The stats service didn\'t answer. Try again in a minute.');
      if (d.error === 'not_configured') throw new Error('This needs a free CollegeFootballData key. An admin gets one at collegefootballdata.com and adds it once, then this button works.');
      if (d.error === 'player_not_found') throw new Error('No ' + v.season + ' stats found for ' + v.name + (d.team ? ' at ' + d.team : '') + '. Check the spelling of the name and team.');
      if (d.error) throw new Error('The stats service said: ' + d.error);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'cfbd', team: d.team, stats: d.stats, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Pulled ' + v.season + ' stats');
    }, 'Pull stats');
  },
  'add-prospect': () => prospectForm(null)
});

function bindView(view) {
  view.addEventListener('click', async e => {
    const g = s => e.target.closest(s);
    let el;
    if ((el = g('.board a[data-portal-athlete]'))) { ptab = 'fit'; return; }
    if ((el = g('[data-etask]'))) { const t = TASKS.find(x => x.id === el.dataset.etask); if (t) taskForm(t.a, t); return; }
    if ((el = g('[data-eupd]'))) { const u = UPDATES.find(x => x.id === el.dataset.eupd); if (u) updateForm(u); return; }
    if ((el = g('[data-edeal]'))) { const d = A.flatMap(a => a.deals).find(x => x.id === el.dataset.edeal); if (d) dealForm(d.raw.athlete_id, d); return; }
    if ((el = g('[data-eoffer]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.eoffer); const a = byId(o?.athlete_id); if (a && o) portalOfferForm(a, o); return; }
    if ((el = g('[data-offer-follow]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.offerFollow), a = byId(o?.athlete_id), school = SCHOOLS.find(s => s.id === o?.school_id); if (a && o) taskForm(a.id, null, { title: 'Follow up with ' + (school?.name || 'school') + ' about transfer offer', athlete: a.id, due: iso(D(3)) }); return; }
    if ((el = g('[data-ekd]'))) { const k = KEYDATES.find(x => x.id === el.dataset.ekd); if (k) dateForm(k); return; }
    if ((el = g('[data-lvl]'))) { hlevel = el.dataset.lvl; render(); return; }
    if ((el = g('[data-tf]'))) { tfilter = el.dataset.tf; render(); return; }
    if ((el = g('[data-tab]'))) { ptab = el.dataset.tab; render(); return; }
    if ((el = g('[data-bmdel]'))) { run(sb.from('book_members').delete().eq('book_id', el.dataset.bid).eq('user_id', el.dataset.bmdel), pname(el.dataset.bmdel) + ' taken off ' + bookName(el.dataset.bid)); return; }
    if ((el = g('[data-athletebookdel]'))) { const bid = el.dataset.athletebookdel, aid = el.dataset.abid, listName = bookName(bid); if (!confirm('Remove ' + fullName(byId(aid)) + ' from ' + listName + '? This will not delete the athlete or remove them from any other list.')) return; run(sb.from('athlete_book_memberships').update({ removed_at: new Date().toISOString() }).eq('athlete_id', aid).eq('book_id', bid).is('removed_at', null), 'Removed from ' + listName); return; }
    if ((el = g('[data-offer-hat]'))) { selectedPortalOffer = selectedPortalOffer === el.dataset.offerHat ? null : el.dataset.offerHat; render(); return; }
    if ((el = g('[data-sharedel]'))) { run(sb.from('athlete_shares').delete().eq('athlete_id', el.dataset.said).eq('user_id', el.dataset.sharedel), 'Stopped sharing with ' + pname(el.dataset.sharedel)); return; }
    if ((el = g('[data-rmove]'))) { moveRoster(el.dataset.rmove, +el.dataset.dir); return; }
    if (g('.rowctl')) return;
    if ((el = g('[data-sort]'))) { rosterSort = el.dataset.sort; render(); return; }
    if ((el = g('[data-cal]'))) { calMonth = +el.dataset.cal === 0 ? 0 : calMonth + +el.dataset.cal; render(); return; }
    if ((el = g('[data-ctype]'))) { const t = el.dataset.ctype; calTypes.has(t) ? calTypes.delete(t) : calTypes.add(t); render(); return; }
    if ((el = g('[data-act]'))) { ACTIONS[el.dataset.act]?.(); return; }
    if ((el = g('[data-askd]'))) { openAudible(); ask(el.dataset.askd); return; }
    if ((el = g('[data-prospect]'))) { prospectForm(PROSPECTS.find(p => p.id === el.dataset.prospect)); return; }
    if ((el = g('[data-addschool]'))) { const a = current(); if (a) { el.disabled = true; run(sb.from('recruiting').upsert({ athlete_id: a.id, school_id: el.dataset.addschool, stage: 'interest' }, { onConflict: 'athlete_id,school_id' }), 'Added to ' + a.first + '\'s schools'); } return; }
    if ((el = g('[data-intel]'))) { intelForm(el.dataset.intel); return; }
    if ((el = g('[data-esign]'))) { sendContractToPortal(el.dataset.esign); return; }
    if ((el = g('[data-file]'))) { openFile(el.dataset.file); return; }
    if ((el = g('[data-kupload]'))) { uploadContract(el.dataset.kupload); return; }
    if ((el = g('[data-vf]'))) { vaultF = el.dataset.vf; render(); return; }
    if ((el = g('[data-apshow]'))) { const k = PCON.find(x => x.id === el.dataset.apshow); if (k) { const next = !k.published; if (!next && ['pending','completed'].includes(k.signing_status)) { toast('This contract cannot be hidden after signing has started.'); return; } el.disabled = true; (async () => { try { throwIf(await sb.from('portal_contracts').update({ published: next }).eq('id', k.id)); throwIf(await sb.from('contracts').update({ status: next ? 'sent' : 'draft', esign_provider: next ? 'DocuSeal' : null }).eq('portal_contract_id', k.id)); await refresh(next ? 'Published for athlete signing' : 'Hidden from the athlete'); } catch (e) { fail(e, 'Could not update athlete contract visibility'); } })(); } return; }
    if ((el = g('[data-aprm]'))) { portalRemove(el.dataset.aprm); return; }
    if ((el = g('[data-apq]'))) { const x = PQS.find(y => y.id === el.dataset.apq); if (x) { el.disabled = true; try { if (x.task_id) throwIf(await sb.from('tasks').update({ stage: 'done' }).eq('id', x.task_id)); await run(sb.from('contract_questions').update({ status: 'done', closed_at: new Date().toISOString(), closed_by: me.id }).eq('id', x.id), 'Marked answered'); } catch (er) { fail(er); } } return; }
    if ((el = g('[data-dealk]'))) { const a = current(), d = a?.deals.find(x => x.id === el.dataset.dealk); if (a && d) contractForm(a.id, { title: d.b + ' NIL agreement', deal: d.id, party: d.b, kind: 'nil' }); return; }
    if ((el = g('[data-delstat]'))) { openForm('Delete this season?', [{ id: 'ok', label: 'Yes, delete these numbers', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('athlete_stats').delete().eq('id', el.dataset.delstat)); await refresh('Deleted'); }, 'Delete'); return; }
    if ((el = g('[data-mstat]'))) { run(sb.from('media').update({ status: el.dataset.mstat }).eq('id', el.dataset.mid), el.dataset.mstat === 'approved' ? 'Approved' : 'Rejected'); return; }
    if ((el = g('[data-rmuser]'))) {
      const id = el.dataset.rmuser, p = PEOPLE[id]; if (!p || !isAdmin() || id === me.id) return;
      if (p.role === 'admin' && Object.values(PEOPLE).filter(x => x.role === 'admin').length <= 1) { toast('Legacy ARM needs at least one admin.'); return; }
      openForm('Remove ' + (p.full_name || p.email || 'this person') + '?', [{ id: 'info', type: 'note', wide: true, value: 'This deletes their account' + (p.email ? ' (' + p.email + ')' : '') + ', so they can no longer sign in to Legacy ARM or ProgramFit. Anything they added, like updates and tasks, stays.' }, { id: 'ok', label: 'Yes, remove ' + (p.full_name || 'them'), type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        const r = await sb.rpc('remove_team_member', { p_id: id });
        if (r.error) throw new Error({ not_admin: 'Only an admin can remove people.', not_self: 'You can\'t remove yourself.', last_admin: 'Legacy ARM needs at least one admin.', not_found: 'That person is already gone.' }[r.error.message] || 'Could not remove them. Try again.');
        await refresh(r.data === 'access_removed' ? (p.full_name || 'They') + ' can no longer get in' : (p.full_name || 'Account') + ' removed');
      }, 'Remove');
      return;
    }
    if ((el = g('[data-hsup]'))) { const a = byId(el.dataset.hsup); if (a) uploadHeadshot(a); return; }
    if ((el = g('[data-hsgo]'))) { HSGO = el.dataset.hsgo; return; }
    if ((el = g('[data-hsskip]'))) { const a = byId(el.dataset.hsskip); delete HS[a.id]; paintHS(a); return; }
    if ((el = g('[data-hsfind]'))) {
      const a = byId(el.dataset.hsfind); if (!a) return;
      const inp = document.querySelector(`[data-hsurl="${a.id}"]`), val = (inp?.value || '').trim();
      if (val && val !== a.roster) {
        if (!/^https:\/\/[^\s/]+\.[^\s/]+\//i.test(val + '/') || /instagram|facebook|twitter|x\.com|tiktok|snapchat/i.test(val)) { toast('Paste the player\'s page on the team\'s official site, starting with https://'); return; }
        const r = await sb.from('athletes').update({ roster_url: val }).eq('id', a.id); if (r.error) { fail(r.error, 'Link didn\'t save'); return; }
        a.roster = val;
      }
      if (!a.roster && !hsSchoolRoster(a)) { toast('Paste ' + a.first + '\'s roster page link first.'); return; }
      el.disabled = true; await findHeadshot(a); paintHS(a); return;
    }
    if ((el = g('[data-showcr]'))) { SHOWCR.add(el.dataset.showcr); render(); return; }
    if ((el = g('[data-hsok]'))) {
      const a = byId(el.dataset.hsok), h = HS[a?.id]; if (!a || h?.st !== 'ready') return;
      el.disabled = true;
      try { await saveHeadshot(a, h.shot, seasonNow(), h.source); HS[a.id] = { st: 'saved' }; await refresh('Headshot saved for ' + fullName(a)); }
      catch (e) { el.disabled = false; fail(e, 'Headshot didn\'t save'); }
      return;
    }
    if ((el = g('[data-hsuse]'))) {
      const id = el.dataset.hsuse, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      await run(sb.from('athletes').update({ photo_path: x.path }).eq('id', a.id), 'Using the ' + x.season + ' headshot'); return;
    }
    if ((el = g('[data-hsdel]'))) {
      const id = el.dataset.hsdel, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      openForm('Delete the ' + x.season + ' headshot?', [{ id: 'ok', label: 'Yes, delete this headshot', type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        throwIf(await sb.from('athlete_photos').delete().eq('id', id));
        if (x.path.startsWith('db:')) await sb.from('athlete_photo_blobs').delete().eq('path', x.path.slice(3)); else await sb.storage.from('athlete-files').remove([x.path]);
        if (a.photo === x.path) { const next = a.shots.find(y => y.id !== id); throwIf(await sb.from('athletes').update({ photo_path: next ? next.path : null }).eq('id', a.id)); }
        await refresh('Headshot deleted');
      }, 'Delete headshot'); return;
    }
    if ((el = g('[data-delq]'))) { const id = el.dataset.delq, item = QUEUE.find(x => x.id === id); openForm('Delete this post?', [{ id: 'info', type: 'note', wide: true, value: '"' + ((item?.caption || '(no caption)').slice(0, 120)) + '" comes off the queue for good. Any photos or video stay in the athlete\'s media.' }, { id: 'ok', label: 'Yes, delete this post', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('content_queue').delete().eq('id', id)); await refresh('Post deleted'); }, 'Delete post'); return; }
    if ((el = g('[data-posted]'))) { run(sb.from('content_queue').update({ status: 'posted' }).eq('id', el.dataset.posted), 'Marked posted'); return; }
    if ((el = g('[data-assign]'))) { assignForm(el.dataset.assign); return; }
    if ((el = g('[data-pupload]'))) { const a = A.find(x => x.id === el.dataset.pupload); if (a) uploadMedia(a, true); return; }
    if ((el = g('[data-mnow]'))) { const m = MOVES[+el.dataset.mnow]; if (m) { el.disabled = true; run(sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'snooze', hide_until: iso(D(7)) }), 'Hidden for a week'); } return; }
    if ((el = g('[data-mdone]'))) { const m = MOVES[+el.dataset.mdone]; if (m) { el.disabled = true; moveDone(m); } return; }
    if ((el = g('[data-move]'))) { const m = MOVES[+el.dataset.move]; if (m) taskForm(m.a, null, { title: m.p, athlete: m.a, due: iso(D(m.due)), source: 'system' }); return; }
    if ((el = g('[data-dismiss]'))) { run(sb.from('alerts').update({ dismissed_at: new Date().toISOString() }).eq('id', el.dataset.dismiss), 'Dismissed'); return; }
    if ((el = g('tr[data-go]'))) { if (location.hash === '#portal') ptab = 'fit'; location.hash = el.dataset.go; }
  });
  view.addEventListener('submit', e => { if (e.target.id === 'audbar') { e.preventDefault(); const v = $('audq').value.trim(); openAudible(); if (v) ask(v); } });
  view.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.bmadd) { if (t.value) run(sb.from('book_members').insert({ book_id: t.dataset.bmadd, user_id: t.value }), pname(t.value) + ' added to ' + bookName(t.dataset.bmadd)); return; }
    if (t.dataset.athletebookadd) { if (t.value) run(sb.from('athlete_book_memberships').upsert({ athlete_id: t.dataset.athletebookadd, book_id: t.value, removed_at: null }, { onConflict: 'athlete_id,book_id' }), fullName(byId(t.dataset.athletebookadd)) + ' added to ' + bookName(t.value)); return; }
    if (t.dataset.shareadd) { if (t.value) run(sb.from('athlete_shares').insert({ athlete_id: t.dataset.shareadd, user_id: t.value }), 'Shared with ' + pname(t.value)); return; }
    if (t.dataset.rstat) { const a = byId(t.dataset.rstat); if (a) { a.rstat = t.value || null; const o = (RSTAT[a.lvl] || []).find(x => x[0] === a.rstat); const lab = t.closest('.rstat'); if (lab && o) { lab.style.setProperty('--sc', o[2]); t.querySelector('option[value=""]')?.remove(); } run(sb.from('athletes').update({ roster_status: a.rstat }).eq('id', a.id), fullName(a) + ': ' + (o ? o[1].toLowerCase() : 'status cleared')); } return; }
    if (t.dataset.tcol) { const v = t.value.toUpperCase(), s = SCHOOLS.find(x => x.id === t.dataset.tsch); if (s && isHex(v)) { s[t.dataset.tcol] = v; if (t.dataset.tcol === 'color_secondary' && !isHex(s.color_primary)) s.color_primary = '#2A2A2E'; run(sb.from('schools').update({ color_primary: s.color_primary, color_secondary: s.color_secondary || null }).eq('id', s.id), s.name + ' colors saved'); } return; }
    if (t.dataset.task) { const done = t.checked; run(sb.from('tasks').update({ stage: done ? 'done' : 'todo' }).eq('id', t.dataset.task), done ? 'Marked done' : 'Reopened'); }
    else if (t.id === 'move') movePortal(current(), t.value);
    else if (t.id === 'posted') { const a = current(); run(sb.from('portal_entries').update({ announcement_posted: t.checked }).eq('id', a.portal.id), t.checked ? 'Marked as announced' : 'Marked as not announced'); }
    else if (t.dataset.role) run(sb.from('profiles').update({ role: t.value }).eq('id', t.dataset.role), 'Role updated');
    else if (t.dataset.flag) run(sb.from('profiles').update({ [t.dataset.flag]: t.checked }).eq('id', t.dataset.pid), 'Access updated');
  });
  // drag cards between portal columns and prospect columns
  view.addEventListener('dragstart', e => { const c = e.target.closest('[data-drag],[data-pdrag]'); if (c) e.dataTransfer.setData('text/plain', (c.dataset.drag ? 'a:' + c.dataset.drag : 'p:' + c.dataset.pdrag)); });
  view.addEventListener('dragover', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) { e.preventDefault(); col.classList.add('drop-on'); } });
  view.addEventListener('dragleave', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) col.classList.remove('drop-on'); });
  view.addEventListener('drop', e => {
    const col = e.target.closest('[data-drop],[data-pdrop]'); if (!col) return;
    e.preventDefault(); col.classList.remove('drop-on');
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    if (kind === 'a' && col.dataset.drop) { const a = byId(id); if (a && (a.portal?.stage || 'considering') !== col.dataset.drop) movePortal(a, col.dataset.drop); }
    if (kind === 'p' && col.dataset.pdrop) { const p = PROSPECTS.find(x => x.id === id); if (p && p.stage !== col.dataset.pdrop) run(sb.from('prospects').update({ stage: col.dataset.pdrop }).eq('id', id), p.first_name + ' moved to ' + cap(col.dataset.pdrop)); }
  });
}
document.addEventListener('click', e => { const r = $('results'); if (r && !e.target.closest('.search')) r.style.display = 'none'; const m = $('menu'); if (m && !e.target.closest('.menu')) m.classList.remove('open'); });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ---------------- quick update: typed note -> update + task + date ---------------- */
let draft = null;
function openLog(prefill) { $('logtext').value = prefill; $('parsed').style.display = 'none'; $('filelog').disabled = true; draft = null; $('logdlg').showModal(); $('logtext').focus(); }
$('closelog').onclick = () => $('logdlg').close();
function whenFrom(s) {
  s = s.toLowerCase();
  if (/\btoday\b/.test(s)) return { n: 0 };
  if (/\btomorrow\b/.test(s)) return { n: 1 };
  const full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i++) { const w = full[i]; if (new RegExp('\\b(' + w + '|' + w.slice(0, 3) + ')\\b').test(s)) return { n: (i - today().getDay() + 7) % 7 || 7 }; }
  const m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (m) { const t = today(); let d = new Date(t.getFullYear(), MON.findIndex(x => x.toLowerCase() === m[1]), +m[2]); if (d < t) d.setFullYear(d.getFullYear() + 1); return { n: Math.round((d - t) / 864e5) }; }
  return null;
}
function teamNames() {
  const out = [];
  Object.values(PEOPLE).forEach(p => {
    const parts = (p.full_name || '').toLowerCase().split(/\s+/).filter(Boolean);
    const alts = [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null];
    if (parts[0] === 'harshit') alts.push('hershey'); if (parts[0] === 'hershey') alts.push('harshit');
    alts.filter(Boolean).forEach(n => out.push([n, p.id]));
  });
  WAITING.forEach(w => {
    [w.full_name, ...(w.aliases || [])].forEach(nm => {
      const parts = nm.toLowerCase().split(/\s+/).filter(Boolean);
      [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null]
        .filter(Boolean).forEach(n => { if (!out.some(x => x[0] === n)) out.push([n, 'w:' + w.id]); });
    });
  });
  return out.sort((a, b) => b[0].length - a[0].length);
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function readNote() {
  const s = $('logtext').value.trim().replace(/\b(Mr|Ms|Mrs|Dr)\./g, '$1'); if (!s) return;
  const low = s.toLowerCase();
  const a = A.find(x => new RegExp('\\b(' + reEsc(x.first) + '|' + reEsc(x.last) + ')\\b', 'i').test(s));
  const names = teamNames();
  const team = names.map(n => reEsc(n[0])).join('|') || 'zzzz';
  const sentences = s.split(new RegExp('(?<=[.!?])\\s+|[,;]\\s+(?=(?:' + team + ')\\b)', 'i')).map(x => x.trim()).filter(Boolean);
  const verb = /\b(send|cut|call|email|text|post|make|build|set up|schedule|follow up|check|confirm|edit|draft|get|book)\b/i;
  const taskS = sentences.find(x => new RegExp('^(' + team + ')\\b', 'i').test(x)) || sentences.find(x => verb.test(x));
  let who = null;
  if (taskS) { const lead = taskS.match(new RegExp('^(' + team + ')\\b', 'i')) || taskS.match(new RegExp('\\b(' + team + ')\\b', 'i')); if (lead) who = names.find(n => n[0] === lead[1].toLowerCase())?.[1] || null; }
  const updS = sentences.filter(x => x !== taskS).join(' ') || (taskS ? '' : s);
  const cat = /\bportal|entered|enter\b/.test(low) ? 'portal' : /\bvisit|offer|commit/.test(low) ? 'recruiting' : /\bdeal|nil|brand|contract|sponsor|signed with/.test(low) ? 'deal' : /\b(talked|called|spoke|texted|met)\b/.test(low) ? 'contact' : 'general';
  const due = taskS ? whenFrom(taskS) : null;
  const visitDay = /visit/i.test(updS) ? whenFrom(updS) : null;
  const visitSchool = visitDay ? ((updS.match(/\b(?:at|to)\s+([A-Z][\w&]*(?:\s+[A-Z][\w&]*)*)/) || [])[1] || '').replace(/\s*\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b.*$/, '').trim() || null : null;
  let title = taskS ? taskS.replace(new RegExp('^(' + team + ')[,:]?\\s*(needs to|should|can you|please|to)?\\s*', 'i'), '').replace(/\s*\b(by|before|on)?\s*(today|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day)\.?$/i, '').replace(/[.!]$/, '') : '';
  if (title) title = title[0].toUpperCase() + title.slice(1);
  draft = { raw: $('logtext').value.trim(), a, upd: updS, cat, task: taskS ? { t: title, who, due: due ? due.n : 3, guessed: !due } : null, visit: visitDay && a ? { d: visitDay.n, school: visitSchool } : null };
  $('parsed').innerHTML = `
    <div class="pi"><span>Athlete</span><div>${a ? esc(fullName(a)) : '<span style="color:var(--red)">No athlete found. It will be saved for review.</span>'}</div></div>
    ${updS ? `<div class="pi"><span>Update</span><div>${esc(updS)} <small class="sample">· ${cap(cat)}</small></div></div>` : ''}
    ${draft.task ? `<div class="pi"><span>New task</span><div>${esc(draft.task.t)}<br><small class="sample">${draft.task.who ? 'For ' + esc(pname(draft.task.who)) : '<span style="color:var(--red)">No one named, so you\'ll pick who it\'s for next</span>'} · due ${rel(draft.task.due)}${draft.task.guessed ? ' (no date given, so 3 days out)' : ''}</small></div></div>` : ''}
    ${draft.visit ? `<div class="pi"><span>Key date</span><div>${esc(a.first)}'s visit${draft.visit.school ? ' to ' + esc(draft.visit.school) : ''} on ${rel(draft.visit.d)} goes on Key dates</div></div>` : ''}`;
  $('parsed').style.display = 'block';
  $('filelog').disabled = false;
  $('filelog').textContent = a ? 'File it' : 'Save for review';
}
$('readlog').onclick = readNote;
$('logtext').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) readNote(); });
$('filelog').onclick = async () => {
  if (!draft) return;
  const d = draft; $('filelog').disabled = true;
  try {
    if (!d.a) {
      throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'needs_review' }));
      $('logdlg').close(); await refresh('Saved for review. Add the athlete\'s name to file it.'); return;
    }
    if (d.upd) throwIf(await sb.from('updates').insert({ athlete_id: d.a.id, author_id: me.id, source: 'quick_update', category: d.cat, body: d.upd }));
    if (d.task && d.task.who) throwIf(await sb.from('tasks').insert({ title: d.task.t, athlete_id: d.a.id, ...forCols([d.task.who]), created_by: me.id, due_date: iso(D(d.task.due)), source: 'quick_update' }));
    if (d.visit) throwIf(await sb.from('key_dates').insert({ title: fullName(d.a) + ' visit' + (d.visit.school ? ' · ' + d.visit.school : ''), kind: 'visit', starts_on: iso(D(d.visit.d)), athlete_id: d.a.id }));
    throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'processed', processed_at: new Date().toISOString(), result: { athlete: d.a.id, update: !!d.upd, task: d.task, visit: d.visit } }));
    $('logdlg').close();
    await refresh('Filed for ' + d.a.first + (d.task && d.task.who ? ' · task for ' + pname(d.task.who) : ''));
    if (d.task && !d.task.who) taskForm(d.a.id, null, { title: d.task.t, athlete: d.a.id, due: iso(D(d.task.due)), source: 'quick_update', msg: NEED_FOR });
  } catch (e) { fail(e); $('filelog').disabled = false; }
};

/* ---------------- login ---------------- */
function loginView(mode = 'in', msg = '') {
  me = null;
  root.innerHTML = `<div class="login">
    <section class="brand">
      <a class="logo" href="#" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a>
      <div><p class="kicker"><span class="pulse"></span>legacy arm · athlete relationship management</p><h1>Every athlete. <em>Every move.</em></h1><p>The portal board, recruiting, deals and tasks in one place, with the next move for every player waiting when you log in.</p></div>
      <div class="points"><div><span class="dot" style="background:var(--lime)"></span>portal windows and commitments</div><div><span class="dot" style="background:var(--amber)"></span>visits, offers and film</div><div><span class="dot" style="background:var(--ink)"></span>deals and renewals</div><div><span class="dot" style="background:var(--blue)"></span>who needs a check-in</div></div>
    </section>
    <form id="auth" novalidate>
      <h2>${mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h2>
      ${mode === 'up' ? '<div class="field"><label for="a_first">First name</label><input id="a_first" autocomplete="given-name"></div><div class="field"><label for="a_last">Last name</label><input id="a_last" autocomplete="family-name"></div>' : ''}
      <div class="field"><label for="a_email">Email</label><input id="a_email" type="email" autocomplete="email"></div>
      ${mode !== 'reset' ? `<div class="field"><label for="a_pass">Password</label><div class="password-wrap"><input id="a_pass" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"><button class="password-toggle" type="button" data-password-toggle="a_pass" aria-controls="a_pass" aria-pressed="false">Show</button></div></div>` : ''}
      <p class="err" id="a_err">${esc(msg)}</p>
      <button class="btn go" type="submit">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:14px">
        ${mode === 'in' ? '<button class="link" type="button" data-mode="up">New to the team? Create an account</button><button class="link" type="button" data-mode="reset">Forgot password</button>' : '<button class="link" type="button" data-mode="in">Back to sign in</button>'}
      </div>
    </form></div>`;
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => loginView(b.dataset.mode));
  root.querySelectorAll('[data-password-toggle]').forEach(b => b.onclick = () => {
    const input = $(b.dataset.passwordToggle);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-pressed', String(show));
    input.focus();
  });
  $('auth').onsubmit = async e => {
    e.preventDefault();
    const email = $('a_email').value.trim(), pass = $('a_pass')?.value || '', err = $('a_err');
    const back = location.origin + location.pathname;
    err.style.color = 'var(--red)';
    if (!email) { err.textContent = 'Enter your email.'; return; }
    if (mode === 'reset') { const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); err.style.color = 'var(--green)'; err.textContent = r.error ? r.error.message : 'Check your email for a reset link.'; return; }
    if (pass.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (mode === 'up') {
      const first = $('a_first').value.trim().replace(/\s+/g, ' '), last = $('a_last').value.trim().replace(/\s+/g, ' ');
      if (!first || !last) { err.textContent = 'Enter your first and last name.'; return; }
      const name = first + ' ' + last;
      const r = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name, first_name: first, last_name: last }, emailRedirectTo: back } });
      if (r.error) { err.textContent = r.error.message; return; }
      if (!r.data.session) { err.style.color = 'var(--green)'; err.textContent = 'Check your email to confirm your account, then sign in.'; }
      return;
    }
    const r = await sb.auth.signInWithPassword({ email, password: pass });
    if (r.error) err.textContent = r.error.message === 'Email not confirmed' ? 'Confirm your email first. Check your inbox for the link.' : r.error.message;
  };
}
function newPasswordView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><h1>New <em>password.</em></h1></div><span></span></section>
    <form id="np" novalidate><h2>New password</h2><div class="field"><label for="np_pass">Password</label><div class="password-wrap"><input id="np_pass" type="password" autocomplete="new-password"><button class="password-toggle" type="button" data-password-toggle="np_pass" aria-controls="np_pass" aria-pressed="false">Show</button></div></div><p class="err" id="np_err"></p><button class="btn go" type="submit">Save password</button></form></div>`;
  $('np').onsubmit = async e => {
    e.preventDefault();
    const p = $('np_pass').value; if (p.length < 8) { $('np_err').textContent = 'Use at least 8 characters.'; return; }
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { $('np_err').textContent = r.error.message; return; }
    start(session);
  };
}

/* ---------------- live refresh: teammates' changes show up without a reload ---------------- */
let liveT = null, livePending = false, liveCh = null, lastLoad = 0;
const liveBusy = () => $('formdlg')?.open || $('logdlg')?.open || !!document.activeElement?.matches?.('input,textarea,select,[contenteditable]');
function liveRefresh() {
  clearTimeout(liveT);
  liveT = setTimeout(async () => {
    if (!session || !isStaff()) return;
    if (document.hidden || liveBusy()) { livePending = true; return; }
    livePending = false;
    if (Date.now() - lastLoad < 1200) return; // our own save just reloaded
    const y = scrollY;
    try { await load(); await render(); scrollTo(0, y); } catch (e) { console.warn('live refresh', e); }
  }, 800);
}
function startLive() {
  if (liveCh || !isStaff()) return;
  if (sb.channel) liveCh = sb.channel('arm-live').on('postgres_changes', { event: '*', schema: 'public' }, liveRefresh).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { livePending = false; lastLoad = 0; liveRefresh(); } });
  ['formdlg', 'logdlg'].forEach(id => $(id)?.addEventListener('close', () => { if (livePending) liveRefresh(); }));
  document.addEventListener('focusout', () => { if (livePending) liveRefresh(); });
  setInterval(() => { if (!document.hidden) { lastLoad = 0; liveRefresh(); } }, 5 * 60 * 1000); // safety net if the live link drops
}

/* ---------------- start ---------------- */
async function start(s) {
  session = s;
  if (!s) { loginView(); return; }
  root.innerHTML = '<div class="loading">Loading your board…</div>';
  try {
    await load();
    if (!me) { loginView('in', 'Your account is signed in but has no team profile yet. Ask Mr. Malloy to check the Team page.'); return; }
    if (me.role === 'athlete') { location.replace('athlete/'); return; }
    if (me.role === 'pending') { pendingView(); return; }
    if (!isStaff() && me.role !== 'partner') { loginView('in', 'Your account doesn\'t have access yet.'); return; }
    shell(); render(); startLive();
  } catch (e) { root.innerHTML = `<div class="loading">Couldn't load Legacy ARM: ${esc(e.message || e)}</div>`; }
}
let started = false;
sb.auth.onAuthStateChange((event, s) => {
  // Keep this callback synchronous: supabase-js can deadlock on awaits here.
  if (event === 'PASSWORD_RECOVERY') { session = s; setTimeout(newPasswordView, 0); return; }
  if (event === 'SIGNED_OUT') { started = false; session = null; setTimeout(() => loginView(), 0); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { session = s; return; }
  if (s && !started) { started = true; setTimeout(() => start(s), 0); }
  else if (!s && event === 'INITIAL_SESSION') setTimeout(() => loginView(), 0);
});
 + Number(a.raw.college_annual_earnings).toLocaleString('en-US')}</td>` : ''}
      <td>${a.score ? `<span class="score">${a.score.score}</span> <span class="mono">${kfmt(a.score.followers)}</span>` : '<span class="mono">–</span>'}</td>
      <td style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</td><td class="mono">${TASKS.filter(t => !t.done && t.a === a.id).length}</td>
      <td class="prio"><div class="rowctl arrows"><span class="mono">${rosterSort === 'priority' ? idx + 1 : ''}</span><button type="button" class="arw" data-rmove="${a.id}" data-dir="-1" aria-label="Move ${esc(fullName(a))} up"${rosterSaving || up || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" class="arw" data-rmove="${a.id}" data-dir="1" aria-label="Move ${esc(fullName(a))} down"${rosterSaving || down || rosterSort !== 'priority' ? ' disabled' : ''}><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></td></tr>`;
  }).join('')}</tbody></table></div></div>` : empty('No athletes yet. Add your first one.')}</div>`;
}

const schoolTable = a => a.schools.length ? `<div class="scroll"><table><thead><tr><th>school</th><th>stage</th><th>date</th><th>contact</th><th>fit</th></tr></thead><tbody>${a.schools.map(x => { const f = a.fit.find(y => y.sid === x.sid); return `<tr><td>${esc(x.n)}</td><td>${st(RCOL[x.s] || 'var(--grey)', RSTAGE[x.s] || x.s)}</td><td class="mono">${x.d == null ? '' : fmt(x.d).toLowerCase()}</td><td style="color:var(--mute)">${esc(x.coach)}</td><td class="mono">${f?.overall ?? x.fit ?? ''}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No schools yet.');

function vRecruiting() {
  const hs = A.filter(a => a.lvl === 'hs');
  const off = a => a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit', 'committed', 'signed'].includes(x.s)).length;
  return `<div class="pagehead"><div><p class="kicker">${pl(hs.length, 'prospect')} · ${pl(hs.reduce((n, a) => n + off(a), 0), 'offer')} between them</p><h1>High school <em>recruiting.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'Ask about visits')}<button class="btn" type="button" data-act="add-athlete">Add prospect</button></div></div>
  <div class="dash">
    ${panel('Offers by athlete', '', hbars(hs.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: off(a), color: 'var(--amber)' }))), 's6')}
    ${panel('Class breakdown', '', donut([...new Set(hs.map(a => a.cls))].sort().map((c, i) => ({ label: 'Class of ' + (c || '?'), value: hs.filter(a => a.cls === c).length, color: ['var(--lime)', 'var(--amber)', 'var(--blue)', 'var(--coral)'][i % 4] }))), 's6 dn')}
  </div>
  ${panel('Prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>athlete</th><th>class</th><th>offers</th><th>next visit</th><th>status</th><th>best fit</th></tr></thead><tbody>
  ${hs.map(a => { const v = a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0], top = a.schools.find(x => x.s === 'committed' || x.s === 'signed'), f = a.fit[0];
    return `<tr class="go" data-go="#a-${a.id}"><td><div class="who">${AV(a, 'sm')}<div><div class="nm">${esc(fullName(a))}</div><span class="mono">${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></div></div></td><td class="mono">${a.cls || ''}</td><td class="mono">${off(a)}</td><td>${v ? esc(v.n) + ' <span class="mono">' + fmt(v.d).toLowerCase() + '</span>' : '<span class="mono">–</span>'}</td><td>${top ? st('var(--lime)', 'Committed · ' + top.n) : st('var(--ink)', 'Open')}</td><td>${f ? esc(f.n) + ' <span class="mono">' + f.overall + '</span>' : '<span class="mono">–</span>'}</td></tr>`; }).join('') || '<tr><td colspan="6">' + empty('No high school prospects yet.') + '</td></tr>'}
  </tbody></table></div>`, 'mt')}`;
}

const PSTAGES = [['new', 'New', 'var(--grey)'], ['contacted', 'Contacted', 'var(--ink)'], ['evaluating', 'Evaluating', 'var(--blue)'], ['meeting', 'Meeting', 'var(--amber)'], ['signed', 'Signed', 'var(--lime)'], ['passed', 'Passed', 'var(--dim)']];
function vProspects() {
  const act = PROSPECTS.filter(p => p.stage !== 'passed');
  const srcs = [...new Set(PROSPECTS.map(p => p.referral_source || 'Other'))];
  const conv = PROSPECTS.length ? Math.round(PROSPECTS.filter(p => p.stage === 'signed').length / PROSPECTS.length * 100) : 0;
  const due = PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length;
  return `<div class="pagehead"><div><p class="kicker">referrals and leads · ${act.length} in the pipeline</p><h1>Prospect <em>pipeline.</em></h1></div><div class="acts">${audBtn('prospects', 'Who to follow up with')}<button class="btn go" type="button" data-act="add-prospect">Add prospect</button></div></div>
  <div class="kpis k4">
    ${kpi('in the pipeline', act.filter(p => p.stage !== 'signed').length, '', 'hot')}
    ${kpi('meetings set', PROSPECTS.filter(p => p.stage === 'meeting').length, '')}
    ${kpi('follow-ups due', due, 'today or earlier', due ? 'bad' : '')}
    ${kpi('signed rate', conv + '%', PROSPECTS.filter(p => p.stage === 'signed').length + ' signed of ' + PROSPECTS.length)}
  </div>
  <div class="pboard">${PSTAGES.slice(0, 5).map(([k, t, c]) => { const list = PROSPECTS.filter(p => p.stage === k); return `<section class="col" data-pdrop="${k}"><div class="colh"><span><span class="dot" style="background:${c}"></span>${t}</span><em>${list.length}</em></div>
    ${list.map(p => `<button class="card pc" type="button" data-prospect="${p.id}" draggable="true" data-pdrag="${p.id}"><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><div class="meta">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</div>
      <div class="foot"><span class="flag">${esc(p.referred_by ? 'via ' + p.referred_by : p.referral_source || '')}</span>${ini(p.owner_id)}</div>
      ${p.next_step ? `<div class="meta" style="margin-top:8px;color:${p.next_step_on && offset(p.next_step_on) <= 0 ? 'var(--red)' : 'var(--mute)'}">${esc(p.next_step)}${p.next_step_on ? ' · ' + rel(offset(p.next_step_on)).toLowerCase() : ''}</div>` : ''}</button>`).join('') || '<div class="empty">None</div>'}</section>`; }).join('')}</div>
  <div class="dash mt">
    ${panel('Where referrals come from', '', hbars(srcs.map(s => ({ label: s, value: PROSPECTS.filter(p => (p.referral_source || 'Other') === s).length, color: 'var(--lime)' }))), 's5')}
    ${panel('All prospects', '', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>stage</th><th>referred by</th><th>next step</th><th>owner</th></tr></thead><tbody>${PROSPECTS.map(p => `<tr class="go" data-prospect="${p.id}"><td><div class="nm">${esc(p.first_name + ' ' + p.last_name)}</div><span class="mono">${esc([p.position, p.school].filter(Boolean).join(' · ').toLowerCase())}</span></td><td>${st((PSTAGES.find(s => s[0] === p.stage) || [])[2] || 'var(--grey)', cap(p.stage))}</td><td>${esc(p.referred_by || p.referral_source || '')}</td><td>${esc(p.next_step || '')}${p.next_step_on ? ' <span class="mono">' + fmt(offset(p.next_step_on)).toLowerCase() + '</span>' : ''}</td><td>${esc(pname(p.owner_id))}</td></tr>`).join('') || '<tr><td colspan="5">' + empty('No prospects yet.') + '</td></tr>'}</tbody></table></div>`, 's7')}
  </div>`;
}

function vDeals() {
  const all = A.flatMap(a => a.deals.map(d => ({ ...d, a })));
  const live = all.filter(d => d.s === 'active' || d.s === 'signed'), pipe = all.filter(d => d.s === 'negotiating' || d.s === 'lead');
  const ending = live.filter(d => d.end != null && d.end >= 0 && d.end <= 30), sum = l => l.reduce((n, d) => n + (d.v || 0), 0), m = canMoney();
  const byA = A.map(a => ({ label: fullName(a), href: '#a-' + a.id, value: a.deals.filter(d => d.s === 'active' || d.s === 'signed').reduce((n, d) => n + (d.v || 0), 0), color: 'var(--lime)' })).filter(x => x.value).sort((x, y) => y.value - x.value);
  return `<div class="pagehead"><div><p class="kicker">${pl(live.length, 'live deal')} · ${pipe.length} in negotiation · ${ending.length} ending in 30 days</p><h1>Deals & <em>business.</em></h1></div><div class="acts">${canMoney() ? audBtn('deals ending', 'What deals end soon?') : ''}${m ? '<button class="btn" type="button" data-act="add-deal">Add deal</button>' : ''}</div></div>
  ${m ? `<div class="kpis k4">${kpi('live deal value', money0(sum(live)), pl(live.length, 'deal'), 'hot')}${kpi('in negotiation', money0(sum(pipe)), pl(pipe.length, 'deal'))}${kpi('ending in 30 days', ending.length, ending.map(d => d.b).slice(0, 2).join(', '))}${kpi('athletes with a deal', new Set(live.map(d => d.a.id)).size, 'of ' + A.length)}</div>
    <div class="dash">${panel('Live value by athlete', '', hbars(byA.slice(0, 6), { fmt: money0 }), 's7')}${panel('Deals by stage', '', donut(['lead', 'negotiating', 'signed', 'active', 'completed'].map(s => ({ label: cap(s), value: all.filter(d => d.s === s).length, color: dealCol(s) })).map((p, i) => i === 0 ? { ...p, color: 'rgba(255,255,255,.28)' } : p)), 's5 dn')}</div>`
    : `<div class="lock">${lockIcon()}Deal amounts are hidden for your role. You can still see every brand, stage and end date.</div>`}
  ${panel('All deals', '', all.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>athlete</th><th>type</th><th>stage</th><th>ends</th><th>value</th>${canMoney() ? '<th></th>' : ''}</tr></thead><tbody>
  ${all.sort((x, y) => (x.end ?? 999) - (y.end ?? 999)).map(d => `<tr class="go" data-go="#a-${d.a.id}"><td><div class="nm">${esc(d.b)}</div></td><td>${esc(fullName(d.a))}</td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td>
    <td class="mono" style="color:${d.end != null && d.end >= 0 && d.end <= 30 && d.s !== 'completed' ? 'var(--amber)' : 'inherit'}">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td>
    <td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : m ? '' : '<span class="mono">hidden</span>'}</td>${canMoney() ? `<td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt')}`;
}

const KSTAT = { draft: 'var(--grey)', sent: 'var(--amber)', signed: 'var(--neon)', expired: 'var(--red)', terminated: 'var(--dim)' };
const contractTable = (list, showA) => list.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th>${showA ? '<th>athlete</th>' : ''}<th>type</th><th>status</th><th>term</th><th>value</th><th>e-sign</th><th>file</th></tr></thead><tbody>
  ${list.map(k => { const a = byId(k.athlete_id), end = offset(k.end_date); return `<tr><td><div class="nm">${esc(k.title)}</div><span class="mono">${esc((k.counterparty || '').toLowerCase())}</span></td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td>${esc(({ agency: 'Agency', nil: 'NIL', marketing: 'Marketing', endorsement: 'Endorsement' })[k.kind] || cap(k.kind))}</td><td>${st(KSTAT[k.status] || 'var(--grey)', cap(k.status))}</td>
    <td class="mono" style="color:${k.status === 'signed' && end != null && end >= 0 && end <= 45 ? 'var(--amber)' : 'inherit'}">${k.start_date ? fmt(offset(k.start_date)).toLowerCase() : ''}${k.end_date ? ' → ' + fmt(end).toLowerCase() : ''}</td>
    <td>${k.value_cents != null ? `<span class="money">${money(k.value_cents / 100)}</span>` : '<span class="mono">–</span>'}</td>
    <td>${k.esign_provider ? `<span class="tag">${esc(k.esign_provider.toLowerCase())}</span>` : `<button class="btn sm" type="button" data-esign="${k.id}">Send to sign</button>`}</td>
    <td>${k.file_path ? `<button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : `<button class="btn sm" type="button" data-kupload="${k.id}">Upload</button>`}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No contracts yet.');
const LEGACYK = k => k.kind === 'agency';
const VF = [['all', 'Everything'], ['legacy', 'Agreements with Legacy'], ['nil', 'NIL and brand deals'], ['expiring', 'Ending in 60 days'], ['nofile', 'Missing a file'], ['out', 'Out for signature']];
const vaultMatch = k => vaultF === 'legacy' ? LEGACYK(k) : vaultF === 'nil' ? !LEGACYK(k) : vaultF === 'expiring' ? (() => { const e = offset(k.end_date); return k.status === 'signed' && e != null && e >= 0 && e <= 60; })() : vaultF === 'nofile' ? !k.file_path : vaultF === 'out' ? k.status === 'sent' : true;
function vContracts() {
  if (!canMoney()) return `<div class="pagehead"><div><h1>Contract <em>vault.</em></h1></div></div><div class="lock">${lockIcon()}Contracts are hidden for your role.</div>`;
  const signed = CONTRACTS.filter(k => k.status === 'signed');
  const ending = signed.filter(k => { const e = offset(k.end_date); return e != null && e >= 0 && e <= 60; });
  const list = CONTRACTS.filter(vaultMatch);
  const groups = A.map(a => ({ a, ks: list.filter(k => k.athlete_id === a.id) })).filter(g => g.ks.length);
  return `<div class="pagehead"><div><p class="kicker">every agreement with Legacy and every NIL deal, in one place</p><h1>Contract <em>vault.</em></h1></div><div class="acts">${audBtn('deals ending', 'What ends soon?')}<button class="btn go" type="button" data-act="add-contract">Add to vault</button></div></div>
  <div class="kpis k4">${kpi('in the vault', CONTRACTS.length, CONTRACTS.filter(k => k.file_path).length + ' with files', 'hot')}${kpi('signed with Legacy', CONTRACTS.filter(k => LEGACYK(k) && k.status === 'signed').length, 'of ' + A.length + ' athletes')}${kpi('NIL and brand', CONTRACTS.filter(k => !LEGACYK(k)).length, money0(CONTRACTS.filter(k => !LEGACYK(k) && k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)) + ' signed value')}${kpi('ending in 60 days', ending.length, ending.map(k => k.counterparty).slice(0, 2).join(', '), ending.length ? 'bad' : '')}</div>
  <div class="chips">${VF.map(([k, t]) => `<button class="chip${vaultF === k ? ' on' : ''}" data-vf="${k}" type="button">${t}</button>`).join('')}</div>
  ${groups.length ? `<div class="vault">${groups.map(g => `<section class="panel"><header><a class="who" href="#a-${g.a.id}">${AV(g.a, 'sm')}<h2>${esc(fullName(g.a))}</h2></a><div class="pr"><span class="mono">${pl(g.ks.length, 'document')}</span></div></header><div class="pb">${contractTable(g.ks, false)}</div></section>`).join('')}</div>` : empty(CONTRACTS.length ? 'Nothing matches this filter.' : 'The vault is empty. Add each athlete\'s Legacy agreement and their NIL contracts with "Add to vault".')}
  <p class="mono mt">files are stored privately and open with a link that expires after 10 minutes. e-signature needs a DocuSign account.</p>`;
}
function athleteVault(a) {
  if (!canMoney()) return `<div class="lock">${lockIcon()}Contracts and deal amounts are hidden for your role.</div>` + panel('Deals & business', '', a.deals.length ? `<div class="scroll"><table><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th></tr></thead><tbody>${a.deals.map(d => `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td></tr>`).join('')}</tbody></table></div>` : empty('No deals yet.'), 'mt');
  const ks = CONTRACTS.filter(k => k.athlete_id === a.id), leg = ks.filter(LEGACYK), nil = ks.filter(k => !LEGACYK(k));
  const hasLegacy = leg.some(k => k.status === 'signed');
  return portalPanel(a) + `<div class="kpis k4 inner">${kpi('legacy agreement', hasLegacy ? 'Signed' : leg.length ? cap(leg[0].status) : 'None', hasLegacy ? (leg.find(k => k.status === 'signed').end_date ? 'ends ' + fmt(offset(leg.find(k => k.status === 'signed').end_date)).toLowerCase() : '') : 'add it to the vault', hasLegacy ? 'hot' : 'bad')}${kpi('NIL contracts', nil.length, nil.filter(k => k.status === 'signed').length + ' signed')}${kpi('NIL value signed', money0(nil.filter(k => k.status === 'signed').reduce((n, k) => n + (k.value_cents || 0) / 100, 0)), '')}${kpi('missing files', ks.filter(k => !k.file_path).length, ks.some(k => !k.file_path) ? 'upload the PDFs' : 'all on file', ks.some(k => !k.file_path) ? 'bad' : '')}</div>
  <div class="dash">
    ${panel('Agreements with Legacy', '<button class="btn sm go" type="button" data-act="add-legacy-a">Add agreement</button>', contractTable(leg, false), 's12')}
    ${panel('NIL and brand contracts', '<button class="btn sm" type="button" data-act="add-contract-a">Add contract</button>', contractTable(nil, false), 's12')}
    ${panel('Deals', '<button class="btn sm" type="button" data-act="add-deal-a">Add deal</button>', a.deals.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th><th>value</th><th>contract</th><th></th></tr></thead><tbody>${a.deals.map(d => { const k = CONTRACTS.find(x => x.deal_id === d.id); return `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td><td>${d.v != null ? `<span class="money">${money(d.v)}</span>` : ''}</td><td>${k ? st(KSTAT[k.status] || 'var(--grey)', cap(k.status)) + (k.file_path ? ` <button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button>` : '') : `<button class="btn sm" type="button" data-dealk="${d.id}">Add contract</button>`}</td><td>${edBtn('data-edeal', d.id, 'Edit deal: ' + d.b)}</td></tr>`; }).join('')}</tbody></table></div>` : empty('No deals yet.'), 's12')}
  </div>`;
}

/* ---------------- stats and grades ---------------- */
const SRCN = { manual: 'Entered by staff', cfbd: 'CollegeFootballData', pff: 'PFF grades (typed in)', maxpreps: 'MaxPreps', other: 'Other' };
const STATLAB = { YDS: 'yards', TD: 'TDs', INT: 'INTs', CAR: 'carries', REC: 'catches', YPC: 'yds/carry', YPR: 'yds/catch', COMPLETIONS: 'completions', ATT: 'attempts', PCT: 'comp %', TOT: 'tackles', SOLO: 'solo', SACKS: 'sacks', TFL: 'TFL', PD: 'pass breakups', QB_HUR: 'QB hurries', LONG: 'long', FUM: 'fumbles' };
const flatStats = st => { const out = []; Object.entries(st || {}).forEach(([k, v]) => { if (v && typeof v === 'object') Object.entries(v).forEach(([k2, v2]) => out.push([k, k2, v2])); else out.push(['', k, v]); }); return out; };
const gradeCol = v => v >= 80 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : v >= 60 ? 'var(--amber)' : 'var(--red)';
function statsTab(a) {
  const pff = a.stats.filter(x => x.source === 'pff'), box = a.stats.filter(x => x.source !== 'pff');
  const latest = box[0], lg = pff[0];
  const head = latest ? flatStats(latest.stats).filter(x => typeof x[2] === 'number').slice(0, 3) : [];
  const q = encodeURIComponent(fullName(a) + ' ' + (a.school || '') + ' football');
  const links = [['ESPN', 'site:espn.com'], ['On3', 'site:on3.com'], ['247Sports', 'site:247sports.com'], [a.lvl === 'hs' ? 'MaxPreps' : 'Hudl', a.lvl === 'hs' ? 'site:maxpreps.com' : 'site:hudl.com']];
  return `<div class="kpis k4 inner">
    ${kpi(lg ? 'PFF overall ' + lg.season : 'PFF overall', lg?.stats?.overall ?? '–', lg ? (lg.stats.snaps ? lg.stats.snaps + ' snaps' : 'typed in by staff') : 'add grades by hand', lg && lg.stats.overall >= 75 ? 'hot' : '')}
    ${head.map(([c, k, v]) => kpi(((STATLAB[k] || k.toLowerCase()) + ' ' + latest.season).trim(), typeof v === 'number' && v % 1 ? v.toFixed(1) : v, (c ? c.toLowerCase() + ' · ' : '') + (latest.games ? latest.games + ' games' : SRCN[latest.source]))).join('')}
    ${Array.from({ length: Math.max(0, 3 - head.length) }, (_, i) => kpi(i === 0 ? 'season stats' : i === 1 ? 'seasons logged' : 'sources', i === 0 ? '–' : i === 1 ? new Set(box.map(x => x.season)).size : new Set(a.stats.map(x => x.source)).size, i === 0 ? 'none yet' : '')).join('')}
  </div>
  <div class="dash">
    ${panel('Season stats', `${a.lvl === 'college' ? '<button class="btn sm go" type="button" data-act="pull-stats">Pull from CollegeFootballData</button>' : ''}<button class="btn sm" type="button" data-act="add-stats">Add stats</button>`, box.length ? box.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${esc([x.team, x.games ? x.games + ' games' : '', SRCN[x.source] || x.source].filter(Boolean).join(' · ').toLowerCase())}</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete this season">×</button></div><div class="sgrid">${flatStats(x.stats).map(([c, k, v]) => `<div><span>${esc(((c ? c + ' ' : '') + (STATLAB[k] || k)).toLowerCase())}</span><b>${esc(typeof v === 'number' && v % 1 ? v.toFixed(1) : v)}</b></div>`).join('')}</div>${x.notes ? `<p class="mono">${esc(x.notes)}</p>` : ''}</div>`).join('') : empty(a.lvl === 'college' ? 'No stats yet. Pull them from CollegeFootballData or add them by hand.' : 'No stats yet. Add them by hand from MaxPreps or Hudl.'), 's7')}
    ${panel('PFF grades', '<button class="btn sm" type="button" data-act="add-pff">Add grades</button>', pff.length ? pff.map(x => `<div class="season"><div class="sh"><b>${x.season}</b><span class="mono">${x.stats.snaps ? x.stats.snaps + ' snaps · ' : ''}typed in by staff</span><button class="x" type="button" data-delstat="${x.id}" aria-label="Delete these grades">×</button></div>${hbars(Object.entries(x.stats).filter(([k, v]) => k !== 'snaps' && typeof v === 'number').map(([k, v]) => ({ label: cap(k.replace(/_/g, ' ')), value: v, color: gradeCol(v) })), { max: 100, fmt: v => v.toFixed(1) })}</div>`).join('') : empty('No grades yet. Someone with PFF access can type them in here.'), 's5')}
    ${panel('Look up', '', `<div class="links">${links.map(([n, site]) => `<a class="btn sm" href="https://www.google.com/search?q=${q}+${encodeURIComponent(site)}" target="_blank" rel="noopener">${n} ↗</a>`).join('')}${a.film ? `<a class="btn sm go" href="${esc(a.film)}" target="_blank" rel="noopener">Film ↗</a>` : ''}</div>`, 's12')}
  </div>`;
}

function vContent() {
  const pend = MEDIA.filter(m => m.status === 'new');
  return `<div class="pagehead"><div><p class="kicker">posts, media and partner uploads</p><h1>Content <em>studio.</em></h1></div><div class="acts">${audBtn('Brief me', 'Ask Audible')}<a class="btn" href="${STUDIO_URL}">Make it in Legacy Studio</a><button class="btn go" type="button" data-act="new-post">New post</button></div></div>
  <div class="kpis k4">${kpi('waiting for review', pend.length, 'partner uploads', pend.length ? 'hot' : '')}${kpi('posts queued', QUEUE.filter(q => q.status !== 'posted').length, QUEUE.filter(q => q.status === 'scheduled').length + ' scheduled')}${kpi('posts this month', A.reduce((n, a) => n + a.posts.filter(p => offset(p.posted_on) >= -30).length, 0), 'across all athletes')}${kpi('total reach', kfmt(A.reduce((n, a) => n + (a.score?.followers || 0), 0)), '')}</div>
  <div class="dash">
    ${panel('Post queue', '', queueTable(QUEUE, true), 's7')}
    ${panel('Top posts this month', '', hbars(A.flatMap(a => a.posts.map(p => ({ ...p, a }))).filter(p => offset(p.posted_on) >= -30).sort((x, y) => ((y.likes || 0) + (y.views || 0) / 20) - ((x.likes || 0) + (x.views || 0) / 20)).slice(0, 6).map(p => ({ label: p.a.first + ' · ' + p.platform, href: '#a-' + p.a.id, value: p.likes || 0, color: 'var(--coral)' })), { fmt: v => kfmt(v) + ' likes' }), 's5')}
  </div>
  ${panel('Media library', '<span class="mono">uploads from staff and partners</span>', mediaGrid(MEDIA, true), 'mt')}`;
}
const QSTAT = { draft: 'var(--grey)', ready: 'var(--ink)', scheduled: 'var(--amber)', posted: 'var(--neon)' };
const queueTable = (list, showA) => list.length ? `<div class="scroll"><table><thead><tr><th>post</th>${showA ? '<th>athlete</th>' : ''}<th>where</th><th>when</th><th>status</th><th></th></tr></thead><tbody>${list.map(q => { const a = byId(q.athlete_id); return `<tr><td>${esc((q.caption || '').slice(0, 80))}${q.media_ids?.length ? ' <span class="mono">· ' + pl(q.media_ids.length, 'file') + '</span>' : ''}</td>${showA ? `<td>${a ? `<a href="#a-${a.id}">${esc(fullName(a))}</a>` : ''}</td>` : ''}<td class="mono">${esc((q.platforms || []).join(', '))}</td><td class="mono">${q.scheduled_for ? stamp(q.scheduled_for) : '–'}</td><td>${st(QSTAT[q.status] || 'var(--grey)', cap(q.status))}</td><td><span class="qacts">${q.status !== 'posted' ? `<button class="btn sm" type="button" data-posted="${q.id}">Mark posted</button>` : ''}<button class="btn sm del" type="button" data-delq="${q.id}" aria-label="Delete this post">Delete</button></span></td></tr>`; }).join('')}</tbody></table></div>` : empty('Nothing queued. Start a post from an athlete\'s page or New post.');
function mediaGrid(list, showA) {
  if (!list.length) return empty('No media yet. Upload photos or video from an athlete\'s page.');
  return `<div class="mgrid">${list.map(m => { const a = byId(m.athlete_id), img = /^image\//.test(m.mime_type || ''), drv = isDrivePath(m.file_path); return `<figure class="mtile"><div class="mthumb" data-thumb="${esc(m.file_path)}" data-img="${img && !drv ? 1 : 0}">${drv ? `<img loading="lazy" alt="" referrerpolicy="no-referrer" src="${esc(driveThumb(drivePathId(m.file_path)))}" onerror="this.remove()"><span class="mono mdrive">google drive${img ? '' : ' · ' + esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>` : img ? '' : `<span class="mono">${esc((m.mime_type || 'file').split('/')[1] || 'file')}</span>`}</div>
    <figcaption><b>${esc(m.caption || m.file_name || 'Upload')}</b><span class="mono">${showA && a ? esc(fullName(a).toLowerCase()) + ' · ' : ''}${esc(pname(m.uploaded_by).toLowerCase())} · ${stamp(m.created_at)}</span>
    <span class="mact">${st(m.status === 'new' ? 'var(--amber)' : m.status === 'approved' ? 'var(--neon)' : m.status === 'rejected' ? 'var(--red)' : 'var(--ink)', cap(m.status))}${m.status === 'new' && isStaff() ? `<button class="btn sm" type="button" data-mstat="approved" data-mid="${m.id}">Approve</button><button class="btn sm" type="button" data-mstat="rejected" data-mid="${m.id}">Reject</button>` : ''}<button class="btn sm" type="button" data-file="${esc(m.file_path)}">Open</button></span></figcaption></figure>`; }).join('')}</div>`;
}
async function loadThumbs() {
  const els = [...document.querySelectorAll('[data-thumb][data-img="1"]')]; if (!els.length) return;
  const r = await sb.storage.from('athlete-files').createSignedUrls(els.map(e => e.dataset.thumb), 3600);
  (r.data || []).forEach((x, i) => { if (x.signedUrl) { const im = new Image(); im.alt = ''; im.loading = 'lazy'; im.src = x.signedUrl; els[i].appendChild(im); } });
}

function vTasks() {
  const people = [...teamList(), ...WAITING.map(w => ({ id: 'w:' + w.id, name: w.full_name.split(/\s+/)[0] }))];
  const chips = [['mine', 'Mine'], ['all', 'Everyone'], ...people.map(p => [p.id, p.name]), ['done', 'Done']].map(([k, t]) =>
    `<button class="chip${tfilter === k ? ' on' : ''}" data-tf="${esc(k)}" type="button">${esc(t)}</button>`).join('');
  let list = TASKS.filter(t => tfilter === 'done' ? t.done : !t.done);
  if (tfilter === 'mine') list = list.filter(t => t.whoAll.includes(me.id)); else if (PEOPLE[tfilter] || waitOf(tfilter)) list = list.filter(t => t.whoAll.includes(tfilter));
  const groups = [['Overdue', list.filter(t => !t.done && t.due != null && t.due < 0)], ['Today', list.filter(t => !t.done && t.due === 0)], ['This week', list.filter(t => !t.done && t.due > 0 && t.due <= 7)], ['Later', list.filter(t => !t.done && (t.due == null || t.due > 7))], ['Finished', list.filter(t => t.done)]].filter(g => g[1].length);
  const open = TASKS.filter(t => !t.done), late = open.filter(t => t.due != null && t.due < 0).length;
  return `<div class="pagehead"><div><p class="kicker">${open.length} open across the team · <span style="color:${late ? 'var(--red)' : 'inherit'}">${late} overdue</span></p><h1>Tasks.</h1></div><div class="acts">${audBtn('What\'s overdue?', 'What\'s overdue?')}<button class="btn go" type="button" data-act="add-task">New task</button></div></div>
  <div class="dash">${panel('Open by person', '', hbars(people.map(p => ({ label: p.name, value: open.filter(t => t.whoAll.includes(p.id)).length, color: open.some(t => t.whoAll.includes(p.id) && t.due != null && t.due < 0) ? 'var(--red)' : 'var(--ink)' }))), 's6')}${panel('Due over the next 7 days', '', cols(Array.from({ length: 7 }, (_, i) => ({ label: i === 0 ? 'today' : WK[D(i).getDay()].toLowerCase(), value: open.filter(t => t.due === i).length, hi: i === 0 }))), 's6')}</div>
  <div class="chips mt">${chips}</div>
  <div class="dash">${groups.map(([g, l]) => panel(g === 'Overdue' ? '<span style="color:var(--red)">Overdue</span>' : g, `<span class="mono">${l.length}</span>`, l.sort((a, b) => (a.due ?? 999) - (b.due ?? 999)).map(t => taskRow(t)).join(''), 's12')).join('') || empty('No tasks here.')}</div>`;
}

const KLABEL = { task: 'team tasks', portal: 'portal window', visit: 'college visit', game: 'game', deal: 'deal ends', birthday: 'birthday', meeting: 'meeting', prospect: 'prospect follow-up', other: 'other' };
function vCalendar() {
  const types = Object.keys(KLABEL);
  if (!calTypes) calTypes = new Set(types);
  const base = today(); base.setDate(1); base.setMonth(base.getMonth() + calMonth);
  const y = base.getFullYear(), m = base.getMonth(), first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  if (!calSeenTask) { calTypes.add('task'); calSeenTask = true; }
  const mine = TASKS.filter(t => !t.done && t.due != null).map(t => ({ t: t.t, k: 'task', kind: 'task', d: t.due, a: t.a, task: t.id }));
  const ev = [...KEYDATES, ...mine].filter(k => k.d != null && calTypes.has(k.k));
  const cells = [];
  for (let i = 0; i < first; i++) cells.push('<div class="cd off"></div>');
  for (let dd = 1; dd <= days; dd++) {
    const off = Math.round((new Date(y, m, dd) - today()) / 864e5);
    const list = ev.filter(k => k.d === off || (k.kind === 'portal_window' && k.end != null && off > k.d && off <= k.end));
    cells.push(`<div class="cd${off === 0 ? ' now' : ''}${off < 0 ? ' past' : ''}"><span class="cn">${dd}</span>${list.slice(0, 3).map(k => `<a class="ce" ${k.task ? `href="javascript:void 0" data-etask="${k.task}"` : k.a ? `href="#a-${k.a}"` : ''} style="--c:${KCOL[k.k] || 'var(--grey)'}" title="${esc(k.t)}">${esc(k.t)}</a>`).join('')}${list.length > 3 ? `<span class="mono">+${list.length - 3} more</span>` : ''}</div>`);
  }
  const up = ev.filter(k => k.d >= 0).sort((a, b) => a.d - b.d).slice(0, 14);
  return `<div class="pagehead"><div><p class="kicker">team tasks, games, visits, portal windows, birthdays, deals and follow-ups</p><h1>The <em>calendar.</em></h1></div><div class="acts">${audBtn('What\'s this week?', 'What\'s this week?')}<button class="btn go" type="button" data-act="add-date">Add event</button></div></div>
  <div class="chips">${types.map(t => `<button class="chip${calTypes.has(t) ? ' on' : ''}" data-ctype="${t}" type="button"><span class="dot" style="background:${KCOL[t]};margin-right:6px"></span>${KLABEL[t]}</button>`).join('')}</div>
  <div class="dash">
    ${panel(`${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m]} <em>${y}</em>`, '<button class="btn sm" type="button" data-cal="-1">←</button><button class="btn sm" type="button" data-cal="0">Today</button><button class="btn sm" type="button" data-cal="1">→</button>', `<div class="cal"><div class="cw">${WK.map(w => `<span>${w.toLowerCase()}</span>`).join('')}</div><div class="cg">${cells.join('')}</div></div>`, 's8')}
    ${panel('Coming up', '', up.map(k => `<div class="row"><span class="dot" style="background:${KCOL[k.k] || 'var(--grey)'}"></span><div><p>${k.task ? `<a href="javascript:void 0" data-etask="${k.task}">${esc(k.t)}</a>` : k.a ? `<a href="#a-${k.a}">${esc(k.t)}</a>` : esc(k.t)}</p><small>${esc(KLABEL[k.k] || k.k)} · ${fmt(k.d).toLowerCase()}</small></div><span class="due">${rel(k.d).toLowerCase()}${k.id ? edBtn('data-ekd', k.id, 'Edit date: ' + k.t) : ''}</span></div>`).join('') || empty('Nothing coming up.'), 's4')}
  </div>
  ${!canPrivate() ? '<p class="mono mt">birthdays show for people who can see private details.</p>' : ''}`;
}

function vTeam() {
  const isCR = p => p.role === 'pending' && p.signup_app === 'cutroom';
  const isAthSignup = p => p.role === 'pending' && p.signup_app === 'athlete';
  const crs = Object.values(PEOPLE).filter(isCR), people = Object.values(PEOPLE).filter(p => (!isCR(p) || SHOWCR.has(p.id)) && !isAthSignup(p)), ad = isAdmin(), sample = A.some(a => a.sample);
  const pend = people.filter(p => p.role === 'pending' && !isCR(p));
  const roles = ['admin', 'agent', 'intern', 'partner', 'pending'];
  return `<div class="pagehead"><div><p class="kicker">${pl(people.length, 'person', 'people')} · new sign-ups wait here until an admin approves them</p><h1>The <em>team.</em></h1></div><div class="acts">${ad && sample ? '<button class="btn" type="button" data-act="clear-sample">Clear sample data</button>' : ''}</div></div>
  ${pend.length ? `<div class="notice">${pl(pend.length, 'person', 'people')} waiting for approval: ${pend.map(p => esc(p.full_name)).join(', ')}. ${ad ? 'Pick a role below to let them in.' : 'An admin can approve them.'}</div>` : ''}
  ${panel('People and access', '<span class="mono">partners are outside agencies, like photographers. they can only upload media for athletes you assign.</span>', `<div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>email</th><th>role</th><th>deal amounts</th><th>private details</th><th>partner for</th>${ad ? '<th></th>' : ''}</tr></thead><tbody>
  ${people.map(p => `<tr><td><div class="nm">${esc(p.full_name)}${p.id === me.id ? ' <span class="mono">you</span>' : ''}${isCR(p) ? ' <span class="tag">cutroom sign-up</span>' : ''}</div></td><td style="color:var(--mute)">${esc(p.email)}</td>
    <td>${ad ? `<select data-role="${p.id}" aria-label="Role for ${esc(p.full_name)}">${roles.map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${cap(r)}</option>`).join('')}</select>` : cap(p.role)}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_finances" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_finances ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Deal amounts">` : (p.role === 'admin' || p.can_view_finances ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${['admin', 'agent', 'intern'].includes(p.role) ? (ad ? `<input type="checkbox" class="cb" data-flag="can_view_private" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_private ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Private details">` : (p.role === 'admin' || p.can_view_private ? 'Yes' : 'No')) : '<span class="mono">–</span>'}</td>
    <td>${p.role === 'partner' ? `${PARTNERS.filter(x => x.profile_id === p.id).map(x => esc(byId(x.athlete_id) ? fullName(byId(x.athlete_id)) : '')).join(', ') || '<span class="mono">none</span>'}${ad ? ` <button class="btn sm" type="button" data-assign="${p.id}">Assign</button>` : ''}` : '<span class="mono">–</span>'}</td>${ad ? `<td>${p.id !== me.id ? `<button class="btn sm del" type="button" data-rmuser="${p.id}" aria-label="Remove ${esc(p.full_name)}">Remove</button>` : ''}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>`)}
  ${crs.length && ad ? panel('Cutroom sign-ups', '', `<p class="mono">${pl(crs.length, 'person', 'people')} signed up for Cutroom, not Legacy ARM. Approve them in Cutroom. They stay out of the team list so nobody joins Legacy by mistake.</p>${crs.map(p => `<div class="kv"><span><b>${esc(p.full_name)}</b> <span class="mono">${esc(p.email)}</span></span><span>${SHOWCR.has(p.id) ? '<span class="mono">shown in the team list</span>' : `<button class="btn sm" type="button" data-showcr="${p.id}">They work with us</button>`}</span></div>`).join('')}`, 'mt') : ''}
  ${panel('Client lists', ad ? '<button class="btn sm" type="button" data-act="new-list">New list</button>' : '', (BOOKS.length ? BOOKS.map(b => { const mem = BMEM.filter(m => m.book_id === b.id).map(m => PEOPLE[m.user_id]).filter(Boolean), out = Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role) && !mem.includes(p)); return `<div class="kv blist"><span><b>${esc(b.name)}</b> <span class="mono">${pl(A.filter(x => (x.books || []).includes(b.id)).length, 'athlete')} you can see</span></span><span class="chipline">${mem.map(p => `<span class="pchip">${esc(p.full_name || p.name)}${ad ? `<button type="button" data-bmdel="${p.id}" data-bid="${b.id}" aria-label="Take ${esc(p.full_name)} off ${esc(b.name)}">×</button>` : ''}</span>`).join('')}${ad && out.length ? `<select data-bmadd="${b.id}" aria-label="Add someone to ${esc(b.name)}"><option value="">Add person</option>${out.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('')}</select>` : ''}</span></div>`; }).join('') : empty('No lists yet.')) + '<p class="lede" style="margin:12px 0 0">Everyone sees the athletes on the lists they\'re on, plus athletes shared with them one by one. Tasks marked for everyone show to the whole team.</p>', 'mt')}
  ${panel('Assistants and integrations', '', `<div class="kv"><span>Audible (in-app assistant)</span><span>on · AI answers from your Legacy ARM data (free Gemini)</span></div><div class="kv"><span>Sprout Social (social stats and posting)</span><span>needs your Sprout account</span></div><div class="kv"><span>DocuSign (e-signatures)</span><span>needs your DocuSign account</span></div><div class="kv"><span>Mr. Malloy's assistant and Claude</span><span>add updates and tasks with add_update and add_task</span></div>`, 'mt')}`;
}

/* ---------------- athlete 360 ---------------- */
function journey(a) {
  const n = (cls, label, title, small, c) => `<div class="node ${cls}"><div class="mono"><span class="dot${c === 'ring' ? ' ring' : ''}" style="background:${c === 'ring' ? 'var(--grey)' : c}"></span>${label}</div><b>${esc(title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div>`;
  const nodes = [];
  if (a.lvl === 'college') {
    const p = a.portal || { stage: 'considering' }, sk = p.stage;
    nodes.push(n(sk === 'considering' ? 'now' : 'done', 'from', a.school || 'Current school', a.elig != null ? yrs(a.elig) + ' left' : '', 'var(--grey)'));
    nodes.push(n(sk === 'considering' ? 'next' : sk === 'entered' ? 'now' : 'done', 'portal', sk === 'considering' ? 'Not entered' : 'Entered', p.entered != null ? fmt(p.entered).toLowerCase() : (sk === 'considering' ? 'deciding' : ''), sk === 'considering' ? 'ring' : 'var(--ink)'));
    const vis = a.schools.filter(x => x.s !== 'committed' && x.s !== 'signed').sort((x, y) => (isVisit(y.s) - isVisit(x.s)) || ((x.d ?? 999) - (y.d ?? 999))).slice(0, 3);
    const upcoming = vis.find(x => isVisit(x.s) && x.d != null && x.d >= 0);
    vis.forEach(x => nodes.push(n(sk === 'visiting' && x === upcoming ? 'now' : (x.d != null && x.d >= 0) || !isVisit(x.s) ? 'next' : 'done', (RSTAGE[x.s] || x.s).toLowerCase(), x.n, x.d != null ? fmt(x.d).toLowerCase() : x.coach.toLowerCase(), RCOL[x.s] || 'var(--grey)')));
    nodes.push(n(sk === 'committed' ? 'now' : 'next', 'commit', p.committed || 'Undecided', sk === 'committed' ? (p.posted ? 'announced' : 'announcement to post') : 'next school', sk === 'committed' ? 'var(--lime)' : 'ring'));
  } else {
    const off = a.schools.filter(x => x.s === 'offer').length, top = a.schools.find(x => x.s === 'committed' || x.s === 'signed');
    nodes.push(n(off ? 'done' : 'now', 'prospect', a.school || 'High school', a.cls ? 'class of ' + a.cls : '', 'var(--grey)'));
    nodes.push(n(top ? 'done' : off ? 'now' : 'next', 'offers', pl(off, 'offer'), a.schools.filter(x => x.s === 'offer').map(x => x.n).slice(0, 2).join(', ').toLowerCase(), 'var(--ink)'));
    a.schools.filter(x => isVisit(x.s)).slice(0, 2).forEach(x => nodes.push(n(x.d != null && x.d >= 0 ? 'next' : 'done', 'visit', x.n, x.d != null ? fmt(x.d).toLowerCase() : '', 'var(--amber)')));
    nodes.push(n(top ? 'now' : 'next', 'commit', top ? top.n : 'Undecided', top ? 'committed' : '', top ? 'var(--neon)' : 'ring'));
  }
  return `<div class="flow">${nodes.map((x, i) => (i ? `<span class="wire${/node next/.test(x) ? ' dash' : ''}"></span>` : '') + x).join('')}</div>`;
}
const FITLAB = { roster: 'Roster opportunity', development: 'Development', recruiting: 'Recruiting interest', priorities: 'Athlete priorities', scheme: 'Scheme fit', archetype: 'Archetype need', academic: 'Academics', geo: 'Distance', depth_need: 'Depth chart need', playing_time: 'Playing time', academics: 'Academics', nil_market: 'NIL market', distance: 'Distance from home' };
const pfLink = (a, h) => PF_URL + '#' + h;
function fitReport(a) {
  if (!a.fit.length) return empty('No ProgramFit report yet. Run ProgramFit, or add scores with "Add fit".');
  const keys = Object.keys(FITLAB).filter(k => a.fit.some(f => f.scores?.[k] != null)).slice(0, 7);
  return `<div class="scroll"><table class="fit"><thead><tr><th>school</th><th>overall</th>${keys.map(k => `<th>${FITLAB[k].toLowerCase()}</th>`).join('')}</tr></thead><tbody>${a.fit.map(f => `<tr><td><div class="nm">${esc(f.n)}</div>${f.src === 'programfit' && f.note ? `<small class="mono">${esc(f.note.toLowerCase())}</small>` : ''}</td><td><span class="score${f.overall >= 85 ? ' hi' : ''}">${f.overall ?? '–'}</span></td>${keys.map(k => { const v = f.scores?.[k]; return `<td>${v != null ? `<div class="fbar"><i style="width:${v}%;background:${v >= 85 ? 'var(--lime)' : v >= 70 ? 'var(--ink)' : 'var(--amber)'}"></i></div><span class="mono">${v}</span>` : '<span class="mono">–</span>'}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function pfPanel(a) {
  const open = a.pf ? `<a class="btn sm go" href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a>` : '';
  const run = `<a class="btn sm${a.pf ? '' : ' go'}" href="${pfLink(a, 'legacy=' + a.id)}">${a.pf ? 'Run again' : 'Run ProgramFit'}</a>`;
  return panel('ProgramFit', open + run, `<p class="hsmsg">${a.pf ? 'Last run ' + esc(stamp(a.pf.sum?.runAt || a.pf.at)) + '. The full report lives in ProgramFit, so you can weigh it against what you know.' : 'No ProgramFit run yet for ' + esc(a.first) + '.'}</p>`, 's7');
}
function matchList(a) {
  const ms = matches(a).slice(0, 6);
  if (!ms.length) return empty('Add staff intel on schools, or schools in play, to get matches.');
  return ms.map((m, i) => `<div class="match"><span class="rank">${i + 1}</span><div><p><b>${esc(m.n)}</b> ${m.inPlay ? '<span class="tag">in play</span>' : ''}</p><small>${esc(m.why.join(' · '))}</small>
    <div class="mbreak"><span style="width:${.6 * m.rel}%;background:var(--lime)" title="Staff relationship"></span><span style="width:${.3 * m.need}%;background:var(--amber)" title="Position need"></span><span style="width:${.1 * m.money}%;background:var(--blue)" title="NIL budget"></span></div></div>
    <span class="mscore">${m.total}</span><span class="macts">${m.inPlay ? '' : `<button class="btn sm" type="button" data-addschool="${m.sid}">Add</button>`}<button class="btn sm" type="button" data-intel="${m.sid}">Intel</button></span></div>`).join('') +
    `<div class="legend" style="margin-top:12px"><span><span class="dot" style="background:var(--lime)"></span>staff relationship 60%</span><span><span class="dot" style="background:var(--amber)"></span>position need 30%</span><span><span class="dot" style="background:var(--blue)"></span>NIL budget 10%</span></div>`;
}
function socialBlock(a) {
  const s = a.score;
  const months = []; const t = today();
  for (let i = 5; i >= 0; i--) { const d = new Date(t); d.setDate(d.getDate() - i * 30); months.push(d); }
  const pts = months.map(d => ({ x: MON[d.getMonth()].toLowerCase(), y: a.social.reduce((n, acc) => { const ss = acc.snaps.filter(x => new Date(x.taken_on) <= new Date(d.getTime() + 864e5)); return n + (ss.length ? ss[ss.length - 1].followers : 0); }, 0) }));
  return `<div class="kpis k4 inner">${kpi('social score', s ? s.score : '–', 'engagement, growth and reach', 'hot')}${kpi('followers', s ? kfmt(s.followers) : '–', a.social.length + ' accounts')}${kpi('30-day growth', s ? (s.growth * 100).toFixed(1) + '%' : '–', '', s && s.growth < 0.01 ? 'bad' : '')}${kpi('engagement', s ? s.eng.toFixed(1) + '%' : '–', 'average rate')}</div>
  <div class="dash">${panel('Followers', '<span class="mono">all accounts · 6 months</span>', lineChart(pts), 's7')}
  ${panel('Accounts', '<button class="btn sm" type="button" data-act="add-social">Add</button>', a.social.length ? `<table><thead><tr><th>platform</th><th>handle</th><th>followers</th><th>eng.</th></tr></thead><tbody>${a.social.map(x => `<tr><td>${esc(PLAT[x.platform] || cap(x.platform))}</td><td class="mono">${esc(x.handle)}</td><td>${kfmt(x.followers)} ${spark(x.snaps.map(y => y.followers))}</td><td class="mono">${x.eng != null ? x.eng + '%' : '–'}</td></tr>`).join('')}</tbody></table>` : empty('No accounts yet.'), 's5')}</div>`;
}
function feed(a) {
  return a.posts.length ? a.posts.slice(0, 8).map(p => `<div class="row"><span class="dot" style="background:var(--coral)"></span><div><p>${esc(p.caption || '(no caption)')}</p><small>${esc(p.platform)} · ${fmt(offset(p.posted_on)).toLowerCase()}${p.likes != null ? ' · ' + kfmt(p.likes) + ' likes' : ''}${p.comments != null ? ' · ' + kfmt(p.comments) + ' comments' : ''}${p.views != null ? ' · ' + kfmt(p.views) + ' views' : ''}</small></div><span></span></div>`).join('') : empty('No posts logged yet.');
}
function contactHistory(a) {
  const list = UPDATES.filter(u => u.a === a.id && u.cat === 'contact');
  const last30 = list.filter(u => u.h <= 720).length;
  const gaps = list.slice(0, -1).map((u, i) => (new Date(u.at) - new Date(list[i + 1].at)) / 864e5);
  const avg = gaps.length ? Math.round(gaps.reduce((x, y) => x + y, 0) / gaps.length) : null;
  const meth = [...new Set(list.map(u => u.method || 'other'))];
  return `<div class="kpis k4 inner">${kpi('last contact', contactTxt(a), 'goal: every ' + a.every + ' days', quiet(a) ? 'bad' : 'hot')}${kpi('contacts in 30 days', last30, '')}${kpi('average gap', avg != null ? avg + 'd' : '–', 'between contacts')}${kpi('total logged', list.length, meth.join(', '))}</div>
  <div class="dash">${panel('Contact history', '<button class="btn sm go" type="button" data-act="log-contact">Log contact</button>', list.length ? `<div class="timeline">${list.map(u => `<div class="tl"><span class="tlm">${esc(METH[u.method] || u.method || 'note')}</span><div><p>${esc(u.text)}</p><small>${esc(pname(u.who).toLowerCase())} · ${stamp(u.at)}</small></div></div>`).join('')}</div>` : empty('No contacts logged yet.'), 's8')}
  ${panel('By method', '', hbars(meth.map(mm => ({ label: cap(METH[mm] || mm), value: list.filter(u => (u.method || 'other') === mm).length, color: 'var(--blue)' }))), 's4')}</div>`;
}

function portalOfferTable(a, offers) {
 if (!offers.length) return empty('No offers tracked yet. Add the first school offer to build this athlete\'s transfer comparison.');
 const sorted = [...offers].sort((x, y) => (y.nil_value_cents || 0) - (x.nil_value_cents || 0));
 const hats = sorted.map(o => {
   const school = SCHOOLS.find(x => x.id === o.school_id);
   const name = school?.name || 'Unknown school';
   const initials = name.split(/\\s+/).filter(Boolean).slice(0, 3).map(x => x[0]).join('').toUpperCase();
   const primary = isHex(school?.color_primary) ? school.color_primary : '#243b67';
   const secondary = isHex(school?.color_secondary) ? school.color_secondary : '#ffffff';
   return `<button type="button" class="offer-hat${selectedPortalOffer === o.id ? ' selected' : ''}" data-offer-hat="${o.id}" aria-pressed="${selectedPortalOffer === o.id}" aria-label="View ${esc(name)} offer details">
     <span class="hat-art" style="--hat-color:${primary};--hat-trim:${secondary}"><span class="hat-crown"></span><span class="hat-mark">${esc(initials)}</span><span class="hat-brim"></span></span>
     <span class="hat-school">${esc(name)}</span>
   </button>`;
 }).join('');
 const selected = sorted.find(o => o.id === selectedPortalOffer);
 const school = selected && SCHOOLS.find(x => x.id === selected.school_id);
 const detail = selected ? `<div class="offer-hat-detail">
   <div><span class="mono">Competition level</span><b>${esc(selected.competition_level || '–')}</b></div>
   <div><span class="mono">NIL value</span><b>${!canMoney() ? 'Restricted' : selected.nil_value_cents != null ? money(selected.nil_value_cents / 100) : 'Not disclosed'}</b></div>
   <div><span class="mono">Scholarship</span><b>${esc(selected.scholarship_status || 'Unknown')}</b></div>
   <div><span class="mono">Expected role</span><b>${esc(selected.expected_role || 'Undetermined')}</b></div>
   <div><span class="mono">Offer status</span><b>${esc(selected.offer_status || 'Active')}</b></div>
   <div><span class="mono">Offer date</span><b>${selected.offer_date ? new Date(selected.offer_date + 'T00:00:00').toLocaleDateString() : 'Not recorded'}</b></div>
   ${selected.coach_name ? `<div><span class="mono">Coach</span><b>${esc(selected.coach_name)}</b></div>` : ''}
   ${selected.notes ? `<p>${esc(selected.notes)}</p>` : ''}
   <div class="offer-hat-actions">${edBtn('data-eoffer', selected.id, 'Edit offer')} <button class="link" type="button" data-offer-follow="${selected.id}">Create follow-up task</button></div>
 </div>` : '<p class="hint">Select a school hat to view its offer details.</p>';
 return `<div class="offer-hats">${hats}</div>${detail}`;
}
function portalOfferForm(a, offer) {
 const r=offer||{};
 openForm((offer?'Edit offer · ':'Add offer · ')+fullName(a),[
 {id:'school',label:'School',req:true,value:SCHOOLS.find(s=>s.id===r.school_id)?.name||'',list:SCHOOLS.filter(s=>s.kind==='college').map(s=>s.name)},
 {id:'level',label:'Competition level',type:'select',value:r.competition_level||'FBS',options:['Power Four','Group of Six','FBS','FCS','Division II','Division III','NAIA','JUCO','Other'].map(x=>[x,x])},
 ...(canMoney()?[{id:'nil',label:'NIL offer value ($)',type:'number',value:r.nil_value_cents!=null?r.nil_value_cents/100:''}]:[]),
 {id:'role',label:'Expected playing role',type:'select',value:r.expected_role||'Undetermined',options:['Starter','Immediate rotation','Rotation','Backup','Developmental','Redshirt','Undetermined'].map(x=>[x,x])},
 {id:'scholarship',label:'Scholarship',type:'select',value:r.scholarship_status||'Unknown',options:['Full scholarship','Partial scholarship','Walk-on','Preferred walk-on','Unknown'].map(x=>[x,x])},
 {id:'status',label:'Offer status',type:'select',value:r.offer_status||'Active',options:['Active','Verbal','Visit scheduled','Negotiating','Accepted','Declined','Withdrawn'].map(x=>[x,x])},
 {id:'date',label:'Offer date',type:'date',value:r.offer_date||''},{id:'coach',label:'Coach / recruiting contact',value:r.coach_name||''},{id:'contact',label:'Coach contact details',value:r.coach_contact||''},{id:'notes',label:'Notes',type:'textarea',value:r.notes||''}
 ],async v=>{const sid=await schoolId(v.school,'college');const row={athlete_id:a.id,school_id:sid,competition_level:v.level,expected_role:v.role,scholarship_status:v.scholarship,offer_status:v.status,offer_date:v.date||null,coach_name:v.coach||null,coach_contact:v.contact||null,notes:v.notes||null,created_by:me.id};
 const saved=throwIf(offer?await sb.from('portal_offers').update(row).eq('id',offer.id).select('id').single():await sb.from('portal_offers').upsert(row,{onConflict:'athlete_id,school_id'}).select('id').single());
 if(canMoney() && v.nil!=='') throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:Math.round(Number(v.nil)*100),updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 else if(canMoney()) throwIf(await sb.from('portal_offer_financials').upsert({offer_id:saved.id,nil_value_cents:null,updated_at:new Date().toISOString()},{onConflict:'offer_id'}));
 throwIf(await sb.from('updates').insert({athlete_id:a.id,author_id:me.id,source:'manual',category:'recruiting',body:(offer?'Updated':'Added')+' transfer offer: '+v.school+' · '+v.status+'.'}));
 await refresh(offer?'Offer updated':'Offer saved');},'Save',offer&&isAdmin()?delBtn('Delete offer','Delete this offer?','This school offer will be removed from the athlete\'s transfer comparison.','Yes, delete offer',async()=>{throwIf(await sb.from('portal_offers').delete().eq('id',offer.id));await refresh('Offer deleted');}):null);
}

async function vAthlete(a) {
  const m = canMoney(), tasks = TASKS.filter(t => t.a === a.id && !t.done), ups = UPDATES.filter(u => u.a === a.id), offers = PORTAL_OFFERS.filter(o => o.athlete_id === a.id);
  let priv = null;
  if (canPrivate() && ptab === 'overview') { const r = await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle(); priv = r.data || {}; }
  const pv = priv ? [['Date of birth', priv.date_of_birth], ['Phone', priv.phone], ['Email', priv.email], ['Address', priv.home_address], ['Guardian', priv.guardian_name], ['Guardian phone', priv.guardian_phone], ['Guardian email', priv.guardian_email], ['GPA', priv.gpa]].filter(x => x[1]) : [];
  const s = a.lvl === 'college' ? stageOf(a.portal?.stage || 'considering') : null;
  const topM = matches(a)[0];
  const kcs = CONTRACTS.filter(k => k.athlete_id === a.id), med = MEDIA.filter(x => x.athlete_id === a.id), q = QUEUE.filter(x => x.athlete_id === a.id);
  MOVES = [];
  const tabs = [['overview', 'Overview'], ['stats', 'Stats & grades'], ['fit', 'Recruiting & fit'], ['social', 'Social & content'], ['contracts', 'Contract vault'], ['contact', 'Contact history']];
  let body = '';
  if (ptab === 'fit') body = `<div class="dash">
      ${a.lvl === 'college' ? panel('Transfer portal offers', `<button class="btn sm go" type="button" data-act="add-portal-offer">Add offer</button>`, portalOfferTable(a, offers), 's12') : ''}
      ${panel('Recommended schools', '<span class="mono">staff intel + schools in play</span>', matchList(a), 's7')}
      ${panel(a.lvl === 'hs' ? 'Offers & visits' : 'Schools in play', '<button class="btn sm" type="button" data-act="add-school">Add school</button>', schoolTable(a), 's5')}
      ${pfPanel(a)}</div>`;
  else if (ptab === 'social') body = socialBlock(a) + `<div class="dash mt">
      ${panel('Feed', '<button class="btn sm" type="button" data-act="add-post-log">Log post</button>', feed(a), 's5')}
      ${panel('Post queue', '<button class="btn sm go" type="button" data-act="new-post-a">New post</button>', queueTable(q, false), 's7')}
      ${panel('Media', '<button class="btn sm" type="button" data-act="drive-media">From Google Drive</button><button class="btn sm" type="button" data-act="upload-media">Upload</button>', mediaGrid(med, false), 's12')}</div>`;
  else if (ptab === 'contracts') body = athleteVault(a);
  else if (ptab === 'stats') body = statsTab(a);
  else if (ptab === 'contact') body = contactHistory(a);
  else body = `<div class="kpis k4 inner">
      ${kpi('top match', topM ? esc(topM.n) : '–', topM ? 'score ' + topM.total : 'no data yet', 'hot')}
      ${kpi('social score', a.score ? a.score.score : '–', a.score ? kfmt(a.score.followers) + ' followers' : 'no accounts')}
      ${kpi(s ? 'days in portal' : 'offers', s ? (a.portal?.entered != null ? -a.portal.entered : '–') : a.schools.filter(x => x.s === 'offer').length, s ? s.t.toLowerCase() : '')}
      ${kpi('last contact', contactTxt(a), 'every ' + a.every + ' days', quiet(a) ? 'bad' : '')}</div>
    <div class="dash">
      ${panel(a.lvl === 'hs' ? 'Recruiting <em>journey</em>' : 'Portal <em>journey</em>', s ? `<label class="mono" for="move">move to</label><select id="move" class="sm">${STAGES.map(x => `<option value="${x.k}"${x.k === s.k ? ' selected' : ''}>${x.t}</option>`).join('')}</select>${s.k === 'committed' ? ` <label class="st mono"><input type="checkbox" id="posted" class="cb" ${a.portal?.posted ? 'checked' : ''}> announced</label>` : ''}` : '', journey(a), 's12')}
      ${panel('Next <em>moves</em>', '', movesList(moves(a), 7), 's7')}
      ${panel('Activity', '<span class="mono"><span class="pulse"></span>live</span>', `<div class="logwrap">${ups.slice(0, 8).map(u => logRow(u, false)).join('') || empty('Nothing logged yet.')}</div>`, 's5 flush')}
      ${panel('Open tasks', `<span class="mono">${tasks.length}</span>`, tasks.map(t => taskRow(t, false)).join('') || empty('Nothing open.'), 's4')}
      ${panel('Contacts', '<button class="btn sm" type="button" data-act="add-contact">Add</button>', a.contacts.map(c => `<div class="kv"><span>${esc(c.n)} <span class="mono">· ${esc(c.r.toLowerCase())}</span></span><span class="tapcol">${phoneLinks(c.ph)}${emailLink(c.em)}${!c.ph && !c.em ? '–' : ''}</span></div>`).join('') || empty('No contacts yet.'), 's4')}
      ${headshotPanel(a)}
      ${sharePanel(a)}
      ${panel('Private details', priv ? '<button class="btn sm" type="button" data-act="edit-private">Edit</button>' : '', priv ? (pv.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${/phone/i.test(k) ? phoneLinks(v) : /email/i.test(k) ? emailLink(v) : esc(v)}</span></div>`).join('') || empty('Nothing saved yet.')) : `<div class="lock">${lockIcon()}Hidden for your role.</div>`, 's4')}
    </div>`;
  return `<a class="back" href="${a.lvl === 'hs' ? '#recruiting' : '#portal'}">← ${a.lvl === 'hs' ? 'recruiting' : 'portal board'}</a>
  <section class="ahead">${a.num ? `<span class="num" aria-hidden="true">${esc(a.num)}</span>` : ''}
    <div class="ahero"><button class="photo" type="button" data-act="upload-photo" title="${a.photo ? 'Change photo' : 'Add a photo'}">${AV(a, 'xl')}<span class="plab">${a.photo ? 'Change photo' : 'Add photo'}</span></button><div><p class="kicker">athlete 360 · ${esc([a.lvl === 'hs' ? 'high school' : a.lvl, a.pos.toLowerCase(), a.num ? '#' + a.num : ''].filter(Boolean).join(' · '))}${a.minor ? ' · <span style="color:var(--amber)">minor</span>' : ''}${a.sample ? ' · sample' : ''}</p>
      <h1>${esc(a.first)} <em>${esc(a.last)}</em></h1>
      <div class="facts">
        <div>${a.lvl === 'hs' ? 'high school' : 'school'}<b>${esc(a.school) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'class' : 'eligibility'}<b>${a.lvl === 'hs' ? (a.cls || '–') : a.elig != null ? yrs(a.elig) + ' left' : '–'}</b></div>
        ${a.ht ? `<div>size<b>${esc(a.ht)}${a.wt ? ', ' + a.wt : ''}</b></div>` : ''}
        ${a.home ? `<div>hometown<b>${esc(a.home)}</b></div>` : ''}
        ${RSTAT[a.lvl] ? `<div>status<b>${rstatCell(a)}</b></div>` : ''}
        ${s ? `<div>portal<b>${stage(s.k)}</b></div>` : ''}
      </div></div></div>
    <div class="acts"><button class="btn go" type="button" data-act="add-update">Add update</button><button class="btn" type="button" data-act="log-contact">Log contact</button><a class="btn" href="${pfLink(a, a.pf ? 'results:' + encodeURIComponent(a.pf.id) : 'legacy=' + a.id)}">${a.pf ? 'ProgramFit report' : 'Run ProgramFit'}</a><button class="btn" type="button" data-act="add-task-a">Add task</button><button class="btn audbtn" type="button" data-act="audible-a">${BOT(18)}Ask Audible</button><button class="btn" type="button" data-act="edit-athlete">Edit</button></div>
  </section>
  <div class="tabs" role="tablist">${tabs.map(([k, t]) => `<button type="button" role="tab" class="${ptab === k ? 'on' : ''}" data-tab="${k}" aria-selected="${ptab === k}">${t}${k === 'contracts' && m && kcs.length ? `<i>${kcs.length}</i>` : k === 'social' && med.filter(x => x.status === 'new').length ? `<i>${med.filter(x => x.status === 'new').length}</i>` : ''}</button>`).join('')}</div>
  ${body}`;
}

/* ---------------- partner and pending screens ---------------- */
function vPartner() {
  const mine = PARTNERS.filter(x => x.profile_id === me.id).map(x => A.find(a => a.id === x.athlete_id)).filter(Boolean);
  return `<div class="pagehead"><div><p class="kicker">partner upload portal</p><h1>Hi, <em>${esc(me.full_name.split(' ')[0])}.</em></h1><p class="sub">Upload photos and video for the athletes Legacy has assigned to you. The team reviews each upload.</p></div></div>
  <div class="dash">${mine.map(a => panel(esc(fullName(a)), `<button class="btn sm go" type="button" data-pupload="${a.id}">Upload</button>`, mediaGrid(MEDIA.filter(m => m.athlete_id === a.id), false), 's6')).join('') || empty('No athletes assigned yet. Legacy will assign you once they\'re ready.')}</div>`;
}
function pendingView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><p class="kicker"><span class="pulse"></span>account created</p><h1>Almost <em>in.</em></h1><p>Your account is waiting for an admin at Legacy to approve it. Ask Mr. Malloy or Avy to set your role on the Team page, then refresh.</p></div><span></span></section>
  <form onsubmit="return false"><h2>${esc(me.full_name)}</h2><p class="mono">${esc(me.email || '')}</p><button class="btn" type="button" id="refreshme">Check again</button><button class="link" type="button" id="signout2">Sign out</button></form></div>`;
  $('refreshme').onclick = () => start(session);
  $('signout2').onclick = () => sb.auth.signOut();
}

/* ---------------- Audible: the in-app assistant ---------------- */
let CHAT = [];
function audibleAnswer(raw) {
  const q = raw.toLowerCase().trim(), out = [];
  const a = A.find(x => q.includes(x.first.toLowerCase()) || q.includes(x.last.toLowerCase()));
  const link = x => `<a href="#a-${x.id}">${esc(fullName(x))}</a>`;
  if (/^(help|what can you do|\?)$/.test(q)) return 'I read everything in Legacy ARM. Try: <b>brief me</b>, <b>who needs a check-in</b>, <b>best schools for Marcus</b>, <b>tell me about Jalen</b>, <b>what\'s overdue</b>, <b>deals ending</b>, <b>prospects</b>, <b>what\'s this week</b>, or start with <b>log</b> to file a quick update.';
  if (/^log |^note |^update /.test(q)) { setTimeout(() => { closeAudible(); openLog(raw.replace(/^(log|note|update)\s+/i, '')); readNote(); }, 50); return 'Opening a quick update with that note so you can check it before it files.'; }
  if (a && /(programfit|program fit|run)/.test(q)) return a.pf ? `<a href="${pfLink(a, 'results:' + encodeURIComponent(a.pf.id))}">Open ${esc(a.first)}'s ProgramFit run</a> (last run ${stamp(a.pf.sum?.runAt || a.pf.at)}).` : `${link(a)} has no ProgramFit run yet. <a href="${pfLink(a, 'legacy=' + a.id)}">Run ProgramFit</a>.`;
  if (a && /(school|match|fit|where|best)/.test(q)) {
    const ms = matches(a).slice(0, 3);
    return ms.length ? `Best fits for ${link(a)}:<ol>${ms.map(m => `<li><b>${esc(m.n)}</b> · ${m.total} <span class="mono">${esc(m.why.slice(0, 3).join(', '))}</span></li>`).join('')}</ol>From staff intel and schools in play. ProgramFit runs open from the Recruiting & fit tab.` : `I don't have staff intel or schools in play for ${link(a)} yet.`;
  }
  if (a && /(contact|talk|call|last)/.test(q)) { const c = UPDATES.filter(u => u.a === a.id && u.cat === 'contact'); return `Last contact with ${link(a)} was ${contactTxt(a).toLowerCase()}${c[0] ? `: "${esc(c[0].text)}" (${esc(METH[c[0].method] || c[0].method || 'note')})` : ''}. ${quiet(a) ? 'That\'s past the ' + a.every + '-day goal, so a check-in is due.' : 'That\'s within the ' + a.every + '-day goal.'}`; }
  if (a && /(stat|yard|tackle|grade|pff|numbers)/.test(q)) { const b = a.stats.find(x => x.source !== 'pff'), g = a.stats.find(x => x.source === 'pff'); return b || g ? `${link(a)}${b ? ` in ${b.season}: ${flatStats(b.stats).slice(0, 5).map(([c, k, v]) => esc((STATLAB[k] || k).toLowerCase()) + ' ' + esc(v)).join(', ')}.` : '.'}${g?.stats?.overall != null ? ` PFF overall ${g.stats.overall} (${g.season}).` : ''}` : `No stats are saved for ${link(a)} yet. Add them on the Stats tab.`; }
  if (a && /(social|follow|instagram|tiktok|post)/.test(q)) return a.score ? `${link(a)} has ${kfmt(a.score.followers)} followers, a social score of ${a.score.score}, ${(a.score.growth * 100).toFixed(1)}% growth this month and ${a.score.eng.toFixed(1)}% engagement.` : `No social accounts are tracked for ${link(a)} yet.`;
  if (a && /(contract|deal|money|nil)/.test(q)) { if (!canMoney()) return 'Deal and contract details are hidden for your role.'; const k = CONTRACTS.filter(x => x.athlete_id === a.id); return `${link(a)} has ${pl(a.deals.length, 'deal')} and ${pl(k.length, 'contract')}${k.length ? ': ' + k.map(x => esc(x.title) + ' (' + x.status + ')').join(', ') : ''}.`; }
  if (a) {
    const mv = moves(a).slice(0, 3), s = a.portal?.stage;
    return `<b>${link(a)}</b> · ${esc(a.pos)} at ${esc(a.school)}${s ? ', portal: ' + stageOf(s).t.toLowerCase() : ''}${a.portal?.committed ? ' to ' + esc(a.portal.committed) : ''}. Last contact ${contactTxt(a).toLowerCase()}.${mv.length ? '<br>Next moves:<ul>' + mv.map(m => `<li>${esc(m.p)} <span class="mono">${esc(rel(m.due).toLowerCase())}</span></li>`).join('') + '</ul>' : ' Nothing urgent.'}`;
  }
  if (/check.?in|contact|haven.?t talked|quiet/.test(q)) { const l = A.filter(quiet); return l.length ? `${pl(l.length, 'athlete')} need a check-in: ${l.map(x => link(x) + ' <span class="mono">' + contactTxt(x).toLowerCase() + '</span>').join(', ')}.` : 'Everyone has been contacted recently.'; }
  if (/overdue|late|behind/.test(q)) { const l = TASKS.filter(t => !t.done && t.due != null && t.due < 0); return l.length ? `${pl(l.length, 'task')} overdue:<ul>${l.map(t => `<li>${esc(t.t)} <span class="mono">${esc(pnames(t.whoAll).toLowerCase())} · ${fmt(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing is overdue.'; }
  if (/my task|to.?do|what do i/.test(q)) { const l = TASKS.filter(t => !t.done && t.whoAll.includes(me.id)).sort((x, y) => (x.due ?? 999) - (y.due ?? 999)); return l.length ? `You have ${pl(l.length, 'open task')}:<ul>${l.slice(0, 6).map(t => `<li>${esc(t.t)} <span class="mono">${rel(t.due).toLowerCase()}</span></li>`).join('')}</ul>` : 'Your list is clear.'; }
  if (/deal|renew|money|contract/.test(q)) { if (!canMoney()) return 'Deal details are hidden for your role.'; const l = A.flatMap(x => x.deals.filter(d => (d.s === 'active' || d.s === 'signed') && d.end != null && d.end >= 0 && d.end <= 30).map(d => ({ d, x }))); return l.length ? `Deals ending in the next 30 days:<ul>${l.map(({ d, x }) => `<li>${esc(d.b)} · ${link(x)} <span class="mono">${fmt(d.end).toLowerCase()}</span></li>`).join('')}</ul>` : 'No deals end in the next 30 days.'; }
  if (/prospect|referral|lead/.test(q)) { const l = PROSPECTS.filter(p => !['signed', 'passed'].includes(p.stage)); return `${pl(l.length, 'prospect')} in the pipeline: ${PSTAGES.slice(0, 4).map(([k, t]) => l.filter(p => p.stage === k).length + ' ' + t.toLowerCase()).join(', ')}. ${l.filter(p => p.next_step_on && offset(p.next_step_on) <= 0).map(p => esc(p.first_name + ' ' + p.last_name) + ' needs: ' + esc(p.next_step)).join('. ')}`; }
  if (/week|calendar|coming|schedule|game|visit/.test(q)) { const l = KEYDATES.filter(k => k.d != null && k.d >= 0 && k.d <= 7).sort((x, y) => x.d - y.d); return l.length ? `This week:<ul>${l.map(k => `<li>${esc(k.t)} <span class="mono">${rel(k.d).toLowerCase()}</span></li>`).join('')}</ul>` : 'Nothing on the calendar this week.'; }
  if (/portal|window/.test(q)) { const w = nextWindow(), c = A.filter(x => x.lvl === 'college'); return `${w ? (w.d > 0 ? 'The window opens in ' + pl(w.d, 'day') + '. ' : 'The window is open for ' + pl(w.end, 'more day') + '. ') : 'No window dates are set yet. '}${STAGES.map(s => c.filter(x => (x.portal?.stage || 'considering') === s.k).length + ' ' + s.t.toLowerCase()).join(', ')}.`; }
  if (/brief|morning|today|summary|what.?s up|update me/.test(q) || !q) {
    const w = nextWindow(), late = TASKS.filter(t => !t.done && t.due != null && t.due < 0).length, mv = allMoves().slice(0, 3);
    return `${w && w.d > 0 ? 'Portal opens in ' + pl(w.d, 'day') + '. ' : ''}${late ? pl(late, 'task') + ' overdue. ' : ''}${A.filter(quiet).length} athletes need a check-in. ${KEYDATES.filter(k => k.d === 0).length ? KEYDATES.filter(k => k.d === 0).map(k => esc(k.t)).join(', ') + ' today. ' : ''}<br>Top moves:<ul>${mv.map(m => `<li>${esc(m.p)}</li>`).join('')}</ul>`;
  }
  return 'I couldn\'t match that to anything in Legacy ARM yet. Try <b>help</b> to see what I can answer, or name an athlete.';
}
function drawChat() {
  $('chatlog').innerHTML = CHAT.map(m => `<div class="msg ${m.who}">${m.who === 'bot' ? m.html : esc(m.text)}</div>`).join('') || `<div class="msg bot hello">${BOT(40)}<span>I'm <b>Audible</b>, your play-caller. Ask about any athlete, school match, deal, prospect or what's due. Ask me anything, or tell me what to add, like <b>add DJ's Syracuse visit on Jan 4</b> or <b>remind Hershey to send film Friday</b>. I answer from what's in Legacy ARM and can add visits, dates, notes, tasks and statuses.</span></div>`;
  $('chatlog').scrollTop = 1e6;
}
// Audible's AI answers come from the 'audible' server function (free Gemini).
// Quick commands, the demo and any AI error use the built-in answers above.
function audMd(t) {
  const ids = new Set(A.map(x => x.id));
  const inline = l => esc(l).replace(/\[\[a:([\w-]{1,64})\|([^\]]{1,80})\]\]/g, (m, id, n) => ids.has(id) ? `<a href="#a-${id}">${n}</a>` : n).replace(/\*\*([^*]{1,200})\*\*/g, '<b>$1</b>');
  const out = []; let list = null;
  String(t).replace(/\r/g, '').split('\n').forEach(l => {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { (list = list || []).push('<li>' + inline(m[1]) + '</li>'); return; }
    if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
    if (l.trim()) out.push(inline(l.trim()));
  });
  if (list) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('<br>').replace(/<br><ul>/g, '<ul>').replace(/<\/ul><br>/g, '</ul>');
}
const audPlain = h => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
let audBusy = false;
async function ask(text) {
  if (!text.trim() || audBusy) return;
  const q = text.toLowerCase().trim(), local = /^(help|what can you do|\?)$/.test(q) || /[?&]demo/.test(location.search) || !navigator.onLine;
  const history = CHAT.filter(m => !m.wait).slice(-8).map(m => ({ role: m.who === 'me' ? 'user' : 'model', text: m.who === 'me' ? m.text : (m.plain || audPlain(m.html)) }));
  CHAT.push({ who: 'me', text });
  if (local) { CHAT.push({ who: 'bot', html: audibleAnswer(text) }); drawChat(); return; }
  const wait = { who: 'bot', wait: true, html: '<span class="typing" aria-label="Audible is thinking"><i></i><i></i><i></i></span>' };
  CHAT.push(wait); drawChat(); audBusy = true;
  let reply = null;
  try {
    const r = await sb.functions.invoke('audible', { body: { message: text.slice(0, 1500), history, current_athlete_id: current()?.id || null } });
    if (!r.error && r.data?.reply) { reply = r.data.reply; if (r.data.actions?.length) refresh(); }
    const td = !r.error && r.data?.task_drafts?.[0];
    if (td) taskForm(td.athlete_id || null, null, { title: td.title, details: td.details || '', athlete: td.athlete_id || '', due: td.due_date || '', pri: td.priority || 'normal', who: td.who || [], source: 'assistant', msg: NEED_FOR });
  } catch (e) { /* use the built-in answer */ }
  audBusy = false;
  CHAT.splice(CHAT.indexOf(wait), 1);
  CHAT.push(reply ? { who: 'bot', html: audMd(reply), plain: reply } : { who: 'bot', html: audibleAnswer(text) + '<span class="mono audfb">quick answer · the AI is busy, try again in a minute</span>' });
  drawChat();
}
function closeAudible() { $('audible').classList.remove('open'); document.body.classList.remove('audopen'); }
function openAudible(prefill) { $('audible').classList.add('open'); document.body.classList.add('audopen'); drawChat(); const i = $('chatin'); i.value = prefill || ''; i.focus(); }

/* ---------------- shell + router ---------------- */
const NAV = [['Overview', [['desk', 'Desk'], ['calendar', 'Calendar'], ['tasks', 'Tasks']]], ['Athletes', [['portal', 'Transfer portal'], ['athletes', 'Roster'], ['recruiting', 'Recruiting'], ['prospects', 'Prospects']]], ['Business', [['deals', 'Deals'], ['contracts', 'Contract vault'], ['content', 'Content']]], ['Admin', [['team', 'Team']]]];
const navOk = k => k !== 'contracts' || canMoney();
const ROUTES = NAV.flatMap(g => g[1].map(x => x[0]));
const BOT = (sz = 24, cls = '') => `<svg class="bot ${cls}" width="${sz}" height="${sz}" viewBox="0 0 48 48" aria-hidden="true"><line x1="24" y1="5" x2="24" y2="12" stroke="#c8ff3d" stroke-width="2.4" stroke-linecap="round"/><circle cx="24" cy="4.5" r="3" fill="#c8ff3d"/><path d="M4 27C8 13.5 40 13.5 44 27C40 40.5 8 40.5 4 27Z" fill="#c8ff3d"/><path d="M17.5 18.6H30.5M20 16.8V20.4M23 16.6V20.6M26 16.6V20.6M29 16.8V20.4" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/><rect x="12" y="23" width="24" height="9" rx="4.5" fill="#0b0b0c"/><circle class="eye" cx="18.5" cy="27.5" r="2.3" fill="#c8ff3d"/><circle class="eye" cx="29.5" cy="27.5" r="2.3" fill="#c8ff3d"/><path d="M21 35.2H27" stroke="#0b0b0c" stroke-width="1.8" stroke-linecap="round"/></svg>`;
const audBtn = (q, label = 'Ask Audible') => `<button class="btn audbtn" type="button" data-askd="${esc(q)}">${BOT(18)}${esc(label)}</button>`;
const MARK = '<img class="lsa" src="icons/lsa-mark.png" alt="" width="54" height="20">';
function shell() {
  const partner = me.role === 'partner';
  root.innerHTML = `<div class="app${partner ? ' solo' : ''}">
  ${partner ? '' : `<aside class="side"><a class="logo" href="#desk" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a><nav id="nav"></nav></aside>`}
  <div class="mainwrap">
  <header class="top">
    ${partner ? `<a class="logo" href="#">${MARK}<b>Legacy</b><span>partners</span></a>` : `<div class="search">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
      <input id="q" type="search" placeholder="Search athletes, schools, brands, prospects" autocomplete="off" aria-label="Search">
      <div class="results" id="results"></div></div>`}
    <div class="right">
      ${partner ? '' : `<span class="live" title="Alerts refresh every hour"><span class="pulse"></span>${/[?&]demo/.test(location.search) ? 'demo · fake data' : 'alerts live'}</span>
      <button class="btn go" id="openlog" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Quick update</span></button>`}
      ${partner ? '' : '<span id="lxapps" class="lxapps"></span>'}
      <button class="avatar-btn" id="avatar" type="button" aria-label="Account">${esc((me.full_name || '?').split(/\s+/).map(x => x[0]).slice(0, 2).join('').toUpperCase())}</button>
    </div>
    <div class="menu" id="menu"><div class="who"><b>${esc(me.full_name)}</b><span class="mono">${esc(me.role)} · ${esc(me.email || '')}</span></div><button type="button" id="signout">Sign out</button></div>
  </header>
  <main class="view" id="view"></main></div></div>
  ${partner ? '' : `<button class="fab" type="button" id="fab" aria-label="Ask Audible">${BOT(36)}<span>Ask Audible</span></button>
  <nav class="tabbar" id="tabbar" aria-label="Main"></nav>
  <div class="moresheet" id="moresheet" aria-hidden="true"><div class="msback" data-mclose></div><div class="mspanel" role="dialog" aria-label="All pages"><div class="msgrab"></div><div id="moreitems"></div></div></div>`}
  <aside class="drawer" id="audible" aria-label="Audible assistant"><header>${BOT(46)}<div><b>Audible</b><span class="mono">your play-caller · answers from Legacy ARM</span></div><button class="x" type="button" id="closeaud" aria-label="Close">×</button></header>
    <div class="chatlog" id="chatlog"></div>
    <div class="sugg">${['Brief me', 'Who needs a check-in?', 'What\'s overdue?', 'What\'s this week?', 'Prospects'].map(s => `<button class="chip" type="button" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div>
    <form id="chatform"><input id="chatin" placeholder="Ask Audible…" autocomplete="off" aria-label="Ask Audible"><button class="btn go" type="submit">Ask</button></form></aside>`;
  if ($('lxapps')) mountApps($('lxapps'), 'arm');
  $('signout').onclick = async () => { await sb.auth.signOut(); };
  $('avatar').onclick = e => { e.stopPropagation(); $('menu').classList.toggle('open'); };
  $('closeaud').onclick = closeAudible;
  if ($('fab')) $('fab').onclick = () => openAudible('');
  $('chatform').onsubmit = e => { e.preventDefault(); const v = $('chatin').value; $('chatin').value = ''; ask(v); };
  $('audible').addEventListener('click', e => { const b = e.target.closest('[data-ask]'); if (b) ask(b.dataset.ask); if (e.target.closest('a[href^="#"]')) closeAudible(); });
  if (!partner) {
    $('tabbar').addEventListener('click', e => {
      if (e.target.closest('[data-tabaud]')) { openAudible(''); return; }
      if (e.target.closest('[data-more]')) { const open = !$('moresheet').classList.contains('open'); $('moresheet').classList.toggle('open', open); $('moresheet').setAttribute('aria-hidden', String(!open)); }
    });
    $('moresheet').addEventListener('click', e => { if (e.target.closest('a,[data-mclose]')) { $('moresheet').classList.remove('open'); $('moresheet').setAttribute('aria-hidden', 'true'); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') $('moresheet')?.classList.remove('open'); });
    $('openlog').onclick = () => openLog('');
    document.querySelector('.side').addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACTIONS[b.dataset.act]?.(); });
    const q = $('q'), res = $('results');
    q.oninput = () => {
      const s = q.value.trim().toLowerCase();
      if (!s) { res.style.display = 'none'; return; }
      const hits = A.filter(a => (fullName(a) + ' ' + a.school + ' ' + a.pos + ' ' + a.schools.map(x => x.n).join(' ') + ' ' + a.deals.map(d => d.b).join(' ')).toLowerCase().includes(s)).slice(0, 6);
      const ph = PROSPECTS.filter(p => (p.first_name + ' ' + p.last_name + ' ' + (p.school || '')).toLowerCase().includes(s)).slice(0, 3);
      res.innerHTML = hits.map(a => `<a href="#a-${a.id}"><b class="who">${AV(a, 'xs')}${esc(fullName(a))}</b><span>${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></a>`).join('') + ph.map(p => `<a href="#prospects"><b>${esc(p.first_name + ' ' + p.last_name)}</b><span>prospect · ${esc((p.school || '').toLowerCase())}</span></a>`).join('') || '<div class="empty" style="padding:12px 14px">No matches</div>';
      res.style.display = 'block'; loadAvatars();
    };
    res.onclick = () => { res.style.display = 'none'; q.value = ''; };
  }
  bindView($('view'));
}
// phone-only bottom tab bar (hidden above 760px wide)
const TABI = {
  desk: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  portal: '<path d="M4 12h12"/><path d="M12 6l6 6-6 6"/><path d="M20 4v16"/>',
  athletes: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6.4"/><path d="M18 14c2 .7 3 2.8 3 6"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'
};
const tabIcon = k => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TABI[k]}</svg>`;
function renderTabs(route, badge) {
  const tb = $('tabbar'); if (!tb) return;
  const main = ['desk', 'portal', 'athletes'];
  const label = { desk: 'Desk', portal: 'Portal', athletes: 'Roster' };
  const moreCount = (badge.tasks || 0) + (badge.prospects || 0) + (badge.content || 0) + (badge.team || 0);
  const inMore = !main.includes(route);
  const tab = k => `<a href="#${k}" class="tab${route === k ? ' on' : ''}"${route === k ? ' aria-current="page"' : ''}>${tabIcon(k)}<span>${label[k]}</span>${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`;
  tb.innerHTML = tab('desk') + tab('portal') + `<button class="tab aud" type="button" data-tabaud aria-label="Ask Audible">${BOT(34)}</button>` + tab('athletes') +
    `<button class="tab${inMore ? ' on' : ''}" type="button" data-more aria-label="More pages">${tabIcon('more')}<span>More</span>${moreCount ? `<i>${moreCount}</i>` : ''}</button>`;
  $('moreitems').innerHTML = NAV.map(([g, items]) => `<div class="msg"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k) && !main.includes(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
}
let renderSeq = 0, lastAth = null;
async function render() {
  if (!me) return;
  if (!$('view')) shell();
  if (me.role === 'partner') { $('view').innerHTML = vPartner(); loadThumbs(); return; }
  const h = (location.hash || '#desk').slice(1);
  const a = h.startsWith('a-') ? byId(h.slice(2)) : null;
  if (a && a.id !== lastAth) { ptab = 'overview'; lastAth = a.id; }
  const route = a ? (a.lvl === 'hs' ? 'recruiting' : a.lvl === 'pro' ? 'athletes' : 'portal') : (ROUTES.includes(h) ? h : h === 'headshots' ? 'athletes' : 'desk');
  const badge = { portal: A.filter(x => x.lvl === 'college' && ['entered', 'visiting'].includes(x.portal?.stage)).length, tasks: TASKS.filter(t => t.whoAll.includes(me.id) && !t.done).length, prospects: PROSPECTS.filter(p => p.next_step_on && !['signed', 'passed'].includes(p.stage) && offset(p.next_step_on) <= 0).length, content: MEDIA.filter(m => m.status === 'new').length, team: Object.values(PEOPLE).filter(p => p.role === 'pending' && !['cutroom', 'athlete'].includes(p.signup_app)).length };
  $('nav').innerHTML = NAV.map(([g, items]) => `<div class="ng"><span class="mono">${g.toLowerCase()}</span>${items.filter(([k]) => navOk(k)).map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('')}${g === 'Athletes' ? `<a href="${PF_URL}" class="ext">ProgramFit<i>↗</i></a>` : ''}${g === 'Business' ? `<a href="${STUDIO_URL}" class="ext">Legacy Studio<i>↗</i></a>` : ''}</div>`).join('');
  renderTabs(route, badge);
  const seq = ++renderSeq;
  const html = a ? await vAthlete(a) : h === 'headshots' ? vHeadshots() : ({ desk: vDesk, portal: vPortal, athletes: vAthletes, recruiting: vRecruiting, prospects: vProspects, deals: vDeals, contracts: vContracts, content: vContent, tasks: vTasks, calendar: vCalendar, team: vTeam })[route]();
  if (seq === renderSeq) { $('view').innerHTML = html; loadThumbs(); loadAvatars(); if (h === 'headshots' && HSGO) { const g = byId(HSGO); HSGO = null; if (g) findHeadshot(g).then(() => paintHS(g)); } }
}
const current = () => { const h = location.hash.slice(1); return h.startsWith('a-') ? byId(h.slice(2)) : null; };

/* ---------------- generic form dialog ---------------- */
let formSubmit = null;
function openForm(title, fields, onSubmit, saveLabel = 'Save', extra = null) {
  $('formtitle').textContent = title;
  const xb = $('extraform'); xb.hidden = !extra; xb.textContent = extra ? extra.label : ''; xb.onclick = extra ? () => { $('formdlg').close(); extra.run(); } : null;
  $('saveform').textContent = saveLabel;
  $('saveform').classList.toggle('bad', /^Delete/.test(saveLabel));
  $('formerr').textContent = '';
  $('formfields').innerHTML = fields.map(f => {
    const id = 'f_' + f.id, wide = f.wide || f.type === 'textarea' ? ' wide' : '';
    if (f.type === 'note') return `<p class="field fnote wide${f.warn ? ' warn' : ''}"${f.warn ? ' role="alert"' : ''}>${esc(f.value || '')}</p>`;
    if (f.type === 'checks') { const on = [].concat(f.value || []); return `<fieldset class="field checks wide" id="${id}"><legend>${esc(f.label)}</legend><div class="chkgrid">${f.options.map(([v, t], i) => `<label class="chk"><input type="checkbox" value="${esc(v)}" id="${id}_${i}"${on.includes(v) ? ' checked' : ''}><span>${esc(t)}</span></label>`).join('')}</div></fieldset>`; }
    if (f.type === 'checkbox') return `<div class="field check${wide}"><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
    if (f.type === 'select') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><select id="${id}">${f.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    if (f.type === 'textarea') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}">${esc(f.value ?? '')}</textarea></div>`;
    return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><input id="${id}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.list ? `list="${id}_l"` : ''} ${f.step ? `step="${f.step}"` : ''}>${f.list ? `<datalist id="${id}_l">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}</div>`;
  }).join('');
  formSubmit = async () => {
    const v = {};
    fields.filter(f => f.type !== 'note').forEach(f => { const el = $('f_' + f.id); v[f.id] = f.type === 'checks' ? [...el.querySelectorAll('input:checked')].map(x => x.value) : f.type === 'checkbox' ? el.checked : el.value.trim(); });
    const missing = fields.find(f => f.req && (Array.isArray(v[f.id]) ? !v[f.id].length : !v[f.id]));
    if (missing) { $('formerr').textContent = missing.reqMsg || missing.label + ' is required.'; return; }
    $('saveform').disabled = true;
    try { const ok = await onSubmit(v); if (ok !== false) $('formdlg').close(); }
    catch (e) { $('formerr').textContent = e.message || String(e); }
    finally { $('saveform').disabled = false; }
  };
  $('formdlg').showModal();
  const first = $('formfields').querySelector('input,select,textarea'); if (first) first.focus();
}
$('form').addEventListener('submit', e => { e.preventDefault(); formSubmit && formSubmit(); });
$('closeform').onclick = $('cancelform').onclick = () => $('formdlg').close();

const peopleOpts = (blank = 'Unassigned') => [['', blank], ...Object.values(PEOPLE).map(p => [p.id, p.full_name])];
const athleteOpts = () => [['', 'No athlete'], ...A.map(a => [a.id, fullName(a)])];
const intOrNull = v => v === '' || v == null ? null : parseInt(v, 10);
const moneyOrNull = v => v === '' || v == null ? null : Number(v);
async function schoolId(name, kind) {
  if (!name) return null;
  const hit = SCHOOLS.find(s => s.name.toLowerCase() === name.toLowerCase() && s.kind === kind);
  if (hit) return hit.id;
  const r = await sb.from('schools').insert({ name, kind }).select('id').single();
  if (r.error) { const again = await sb.from('schools').select('id').eq('name', name).eq('kind', kind).maybeSingle(); if (again.data) return again.data.id; throw r.error; }
  SCHOOLS.push({ id: r.data.id, name, kind });
  return r.data.id;
}
const throwIf = r => { if (r.error) throw r.error; return r.data; };
// tick-to-confirm delete dialog used by every Delete button
// "Already done" on a suggested move: do the matching bookkeeping so it stays cleared
async function moveDone(m) {
  const a = byId(m.a);
  try {
    if (/^check in with /i.test(m.p)) {
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'contact', body: 'Checked in with ' + (a ? a.first : 'them') + '.' }));
      throwIf(await sb.from('athletes').update({ last_contacted_at: new Date().toISOString() }).eq('id', m.a));
    } else if (/^post .*commitment/i.test(m.p) && a?.portal) {
      throwIf(await sb.from('portal_entries').update({ announcement_posted: true }).eq('id', a.portal.id));
    } else {
      throwIf(await sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'done', hide_until: iso(D(365)) }));
      throwIf(await sb.from('updates').insert({ athlete_id: m.a, author_id: me.id, source: 'manual', category: 'general', body: 'Done: ' + m.p }));
    }
    await refresh('Marked done');
  } catch (e) { fail(e); }
}
function confirmDelete(title, info, label, doIt) {
  openForm(title, [{ id: 'info', type: 'note', wide: true, value: info }, { id: 'ok', label, type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    await doIt();
  }, 'Delete');
}
const delBtn = (label, title, info, tick, doIt) => ({ label, run: () => confirmDelete(title, info, tick, doIt) });


/* ---------------- athlete contract page (athletes see only their contract and a question box) ---------------- */
const athletePageUrl = () => location.origin + location.pathname.replace(/[^/]*$/, '') + 'athlete/';
function portalPanel(a) {
  const ks = PCON.filter(k => k.athlete_id === a.id), inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  const qs = PQS.filter(x => x.athlete_id === a.id), open = qs.filter(x => x.status === 'open');
  const status = linked ? st('var(--neon)', 'Signed up' + (inv ? ' · ' + inv.email : '')) : inv ? st('var(--amber)', 'Waiting for ' + inv.email + ' to sign up') : st('var(--grey)', 'No login yet');
  const right = `<button class="btn sm" type="button" data-act="ap-preview">Preview</button><button class="btn sm" type="button" data-act="ap-invite">${inv || linked ? 'Login' : 'Add login email'}</button><button class="btn sm go" type="button" data-act="ap-upload">Upload contract</button>`;
  const table = ks.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>contract</th><th>on their page</th><th>opened</th><th></th></tr></thead><tbody>${ks.map(k => `<tr>
    <td><div class="nm">${esc(k.title)}</div><span class="mono">added ${esc(stampDay(k.created_at))}</span></td>
    <td>${k.published ? st('var(--neon)', 'Showing') : st('var(--grey)', 'Hidden')} <button class="btn sm" type="button" data-apshow="${k.id}">${k.published ? 'Hide' : 'Show it'}</button></td>
    <td class="mono">${k.first_viewed_at ? esc(stampDay(k.first_viewed_at)) : 'not yet'}</td>
    <td><button class="btn sm" type="button" data-file="${esc(k.file_path)}">Open</button> <button class="btn sm del" type="button" data-aprm="${k.id}">Remove</button></td></tr>`).join('')}</tbody></table></div>` : empty('No contract on ' + esc(a.first) + '\'s athlete page yet. Upload the PDF, then choose Show it when it\'s ready.');
  const qlist = qs.length ? `<div class="apq">${qs.slice(0, 12).map(x => `<div class="apqi"><div><b>"${esc(x.question)}"</b><span class="mono">${esc(stampDay(x.created_at))} · ${x.answered ? 'answered by Audible' : x.status === 'open' ? 'needs an agent' : 'handled'}</span></div>${x.status === 'open' ? `<button class="btn sm" type="button" data-apq="${x.id}">Mark answered</button>` : ''}</div>`).join('')}</div>` : '';
  return panel('Athlete page' + (open.length ? ` <i class="cnt">${open.length}</i>` : ''), right,
    `<div class="apline">${status}<span class="mono">${esc(athletePageUrl())}</span></div>${table}${qs.length ? `<h3 class="aph">Their questions${open.length ? ' · ' + open.length + ' need an agent' : ''}</h3>${qlist}` : ''}`, 's12 appanel');
}
const stampDay = t => { const d = new Date(t); return MON[d.getMonth()] + ' ' + d.getDate(); };
function inviteForm(a) {
  const inv = PINV.find(x => x.athlete_id === a.id), linked = PLOG.some(x => x.athlete_id === a.id);
  openForm('Login for ' + fullName(a), [
    { id: 'info', type: 'note', wide: true, value: 'Add the email ' + a.first + ' will use. Nothing is sent from here. Send them the athlete page link yourself: ' + athletePageUrl() + ' . They create their own password there, it works the same on every device, and their login only ever sees their own contract.' },
    { id: 'email', label: 'Email', type: 'email', value: inv?.email || '', req: true, wide: true }
  ], async v => {
    const email = v.email.toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That email doesn\'t look right.');
    const r = inv ? await sb.from('athlete_invites').update({ email, ...(email !== inv.email ? { claimed_by: null, claimed_at: null } : {}) }).eq('id', inv.id)
      : await sb.from('athlete_invites').insert({ athlete_id: a.id, email });
    if (r.error) throw new Error(/duplicate|unique/i.test(r.error.message) ? 'That email is already used for another athlete.' : r.error.message);
    await refresh('Saved. ' + a.first + ' can sign up at the athlete page with ' + email + '.');
  }, inv ? 'Save' : 'Add email', inv || linked ? delBtn('Remove access', 'Remove ' + a.first + '\'s login?', a.first + ' won\'t be able to see their contract page anymore. Their contract stays in Legacy ARM.', 'Yes, remove their access', async () => {
    throwIf(await sb.from('athlete_logins').delete().eq('athlete_id', a.id));
    if (inv) throwIf(await sb.from('athlete_invites').delete().eq('id', inv.id));
    await refresh('Access removed');
  }) : null);
}
async function sendContractToPortal(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  if (!k.file_path) { toast('Upload the contract PDF to the vault before sending it for signature.'); return; }
  if (k.status === 'signed' || k.esign_envelope_id) { toast('This contract already has a completed or active e-signature record.'); return; }
  try {
    let portalId = k.portal_contract_id || null;
    if (portalId) {
      throwIf(await sb.from('portal_contracts').update({ published: true }).eq('id', portalId));
    } else {
      const { data: file, error } = await sb.storage.from('athlete-files').download(k.file_path);
      if (error || !file) throw error || new Error('Could not read the contract PDF.');
      const path = 'portal/' + k.athlete_id + '/' + Date.now() + '-' + safeName(k.title + '.pdf');
      throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: 'application/pdf' }));
      const made = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: k.athlete_id, title: k.title, file_path: path, published: true, created_by: me.id
      }).select('id').single());
      portalId = made.id;
    }
    throwIf(await sb.from('contracts').update({
      portal_contract_id: portalId, status: 'sent', esign_provider: 'DocuSeal'
    }).eq('id', k.id));
    await refresh('Published to the athlete portal. The athlete can sign there; guardian and Chris Rogers are invited in order.');
  } catch (e) { fail(e, 'Could not publish this contract for signing'); }
}

async function portalUpload(a) {
  const file = await pickFile('.pdf,application/pdf'); if (!file) return;
  if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { toast('Use a PDF.'); return; }
  openForm('Contract for ' + a.first + '\'s athlete page', [
    { id: 'info', type: 'note', wide: true, value: file.name + '. It stays hidden from ' + a.first + ' until you choose Show it.' },
    { id: 'title', label: 'Title they see', value: 'NIL Management Agreement', req: true, wide: true },
    { id: 'show', label: 'Show it on ' + a.first + '\'s page now', type: 'checkbox', value: false }
  ], async v => {
    const stamp = Date.now(), fileName = safeName(file.name);
    const vaultPath = 'contracts/' + a.id + '/' + stamp + '-' + fileName;
    const portalPath = 'portal/' + a.id + '/' + stamp + '-' + fileName;
    let portalId = null;
    try {
      throwIf(await sb.storage.from('athlete-files').upload(vaultPath, file, { contentType: 'application/pdf' }));
      throwIf(await sb.storage.from('athlete-files').upload(portalPath, file, { contentType: 'application/pdf' }));
      const portalRow = throwIf(await sb.from('portal_contracts').insert({
        athlete_id: a.id, title: v.title, file_path: portalPath, published: !!v.show, created_by: me.id
      }).select('id').single());
      portalId = portalRow.id;
      throwIf(await sb.from('contracts').insert({
        athlete_id: a.id, portal_contract_id: portalId, title: v.title, kind: 'agency',
        counterparty: 'Legacy Sports Advisors, LLC', status: v.show ? 'sent' : 'draft',
        file_path: vaultPath, esign_provider: v.show ? 'DocuSeal' : null, created_by: me.id
      }));
    } catch (e) {
      if (portalId) await sb.from('portal_contracts').delete().eq('id', portalId);
      await sb.storage.from('athlete-files').remove([vaultPath, portalPath]);
      throw e;
    }
    await refresh(v.show ? 'Contract is on ' + a.first + '\'s page and in the vault. They can sign from their athlete account.' : 'Contract is in the vault and hidden from the athlete until you publish it.');
  }, 'Upload');
}
function portalRemove(id) {
  const k = PCON.find(x => x.id === id); if (!k) return;
  if (['pending', 'completed'].includes(k.signing_status)) { toast('This contract has an active or completed signing record. It cannot be removed from the portal.'); return; }
  confirmDelete('Remove this contract from their page?', '"' + k.title + '" comes off the athlete\'s page. The original vault copy stays in the Contract Vault.', 'Yes, remove it', async () => {
    throwIf(await sb.from('contracts').update({ portal_contract_id: null, status: 'draft', esign_provider: null }).eq('portal_contract_id', id));
    await sb.storage.from('athlete-files').remove([k.file_path]);
    throwIf(await sb.from('portal_contracts').delete().eq('id', id));
    await refresh('Removed from athlete page. The vault copy is unchanged.');
  });
}
/* ---------------- actions ---------------- */
const ACTIONS = {
  'add-portal-offer': () => { const a = current(); if (a) portalOfferForm(a); },
  'ap-invite': () => { const a = current(); if (a) inviteForm(a); },
  'ap-upload': () => { const a = current(); if (a) portalUpload(a); },
  'ap-preview': () => { const a = current(); if (a) window.open('athlete/?preview=' + a.id, '_blank', 'noopener'); },
  'quick': () => openLog(''),
  'add-athlete': () => athleteForm(null),
  'edit-athlete': () => athleteForm(current()),
  'add-task': () => taskForm(null),
  'add-task-a': () => taskForm(current()?.id),
  'add-update': () => openLog(current() ? current().first + ' ' : ''),
  'log-contact': async () => {
    const a = current(); if (!a) return;
    openForm('Log a check-in with ' + a.first, [{ id: 'body', label: 'What did you talk about?', type: 'textarea', value: 'Checked in with ' + a.first + '.' }], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', body: v.body || 'Checked in.' }));
      await refresh('Check-in logged');
    });
  },
  'add-school': () => {
    const a = current(); if (!a) return;
    openForm('Add a school for ' + a.first, [
      { id: 'school', label: 'School', req: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      { id: 'stage', label: 'Stage', type: 'select', value: 'interest', options: Object.entries(RSTAGE) },
      { id: 'date', label: 'Visit date', type: 'date' },
      { id: 'coach', label: 'Coach or contact' },
      { id: 'fit', label: 'ProgramFit score (0 to 100)', type: 'number' }
    ], async v => {
      const sid = await schoolId(v.school, 'college');
      const recruiting = throwIf(await sb.from('recruiting').upsert({ athlete_id: a.id, school_id: sid, stage: v.stage, visit_date: v.date || null, coach_name: v.coach || null, fit_score: intOrNull(v.fit) }, { onConflict: 'athlete_id,school_id' }).select('id').single());
      if (v.date && isVisit(v.stage)) throwIf(await sb.from('key_dates').upsert({ recruiting_id: recruiting.id, title: fullName(a) + ' visit · ' + v.school, kind: 'visit', starts_on: v.date, athlete_id: a.id }, { onConflict: 'recruiting_id' }));
      else throwIf(await sb.from('key_dates').delete().eq('recruiting_id', recruiting.id));
      await refresh('School saved');
    });
  },
  'add-deal': () => dealForm(null),
  'add-deal-a': () => dealForm(current()?.id),
  'add-contact': () => {
    const a = current(); if (!a) return;
    openForm('Add a contact for ' + a.first, [
      { id: 'name', label: 'Name', req: true }, { id: 'rel', label: 'Relationship', list: ['Mother', 'Father', 'Guardian', 'Head coach', 'Position coach', 'Recruiting coordinator', 'Trainer', 'Brand contact'] },
      { id: 'phone', label: 'Phone' }, { id: 'email', label: 'Email', type: 'email' }
    ], async v => {
      throwIf(await sb.from('contacts').insert({ athlete_id: a.id, name: v.name, relationship: v.rel || null, phone: v.phone || null, email: v.email || null }));
      await refresh('Contact saved');
    });
  },
  'edit-private': async () => {
    const a = current(); if (!a) return;
    const p = (await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle()).data || {};
    openForm('Private details · ' + a.first, [
      { id: 'date_of_birth', label: 'Date of birth', type: 'date', value: p.date_of_birth }, { id: 'phone', label: 'Phone', value: p.phone },
      { id: 'email', label: 'Email', type: 'email', value: p.email }, { id: 'gpa', label: 'GPA', type: 'number', step: '0.01', value: p.gpa },
      { id: 'home_address', label: 'Home address', wide: true, value: p.home_address },
      { id: 'guardian_name', label: 'Guardian name', value: p.guardian_name }, { id: 'guardian_phone', label: 'Guardian phone', value: p.guardian_phone },
      { id: 'guardian_email', label: 'Guardian email', type: 'email', wide: true, value: p.guardian_email }
    ], async v => {
      const row = { athlete_id: a.id }; Object.entries(v).forEach(([k, x]) => row[k] = x === '' ? null : x);
      throwIf(await sb.from('athlete_private').upsert(row));
      await refresh('Private details saved');
    });
  },
  'add-date': () => openForm('Add a key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true },
    { id: 'kind', label: 'Type', type: 'select', value: 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true }, { id: 'end', label: 'End date (optional)', type: 'date' }
  ], async v => {
    throwIf(await sb.from('key_dates').insert({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }));
    await refresh('Date added');
  }),
  'new-list': () => openForm('New client list', [{ id: 'name', label: 'List name, like Chris Rogers', req: true, wide: true }], async v => { const b = throwIf(await sb.from('books').insert({ name: v.name.trim() }).select('id').single()); throwIf(await sb.from('book_members').insert({ book_id: b.id, user_id: me.id })); await refresh(v.name.trim() + ' list added'); }),
  'hs-saveall': async () => {
    const ready = A.filter(a => HS[a.id]?.st === 'ready'); if (!ready.length) { toast('Nothing found yet. Tap Find all missing first.'); return; }
    let n = 0; for (const a of ready) { try { await saveHeadshot(a, HS[a.id].shot, seasonNow(), HS[a.id].source); HS[a.id] = { st: 'saved' }; n++; } catch (e) { HS[a.id] = { st: 'error', msg: 'Didn\'t save. Try again.' }; } }
    await refresh(pl(n, 'headshot') + ' saved');
  },
  'clear-sample': () => openForm('Clear sample data?', [{ id: 'ok', label: 'Yes, delete all sample athletes and their records', type: 'checkbox', wide: true }], async v => {
    if (!v.ok) throw new Error('Tick the box to confirm.');
    throwIf(await sb.rpc('clear_sample_data'));
    await refresh('Sample data cleared');
  }, 'Delete sample data')
};

function athleteForm(a) {
  const r = a?.raw || {};
  openForm(a ? 'Edit ' + fullName(a) : 'Add an athlete', [
    { id: 'first', label: 'First name', req: true, value: r.first_name }, { id: 'last', label: 'Last name', req: true, value: r.last_name },
    { id: 'level', label: 'Level', type: 'select', value: r.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'pos', label: 'Position', value: r.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'Current school', value: a?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'elig', label: 'Years of eligibility left (college)', type: 'number', value: r.eligibility_left },
    { id: 'grad', label: 'Class year (high school)', type: 'number', value: r.grad_year },
    { id: 'num', label: 'Jersey number', value: r.jersey_number }, { id: 'home', label: 'Hometown', value: r.hometown },
    { id: 'height', label: 'Height in inches', type: 'number', value: r.height_inches }, { id: 'weight', label: 'Weight', type: 'number', value: r.weight_lbs },
    { id: 'rstat', label: 'Status (same as on the roster)', type: 'select', value: r.roster_status || '', options: [['', 'Not set'], ...RSTAT.college.map(o => [o[0], o[1] + ' (college)']), ...RSTAT.hs.map(o => [o[0], o[1] + ' (high school)'])] },
    { id: 'every', label: 'Check in every (days)', type: 'number', value: r.contact_every_days ?? 14 },
    ...(canMoney() ? [
      { id: 'projectionCollegeAnnualEarnings', label: 'Projection college annual earnings ($)', type: 'number', value: r.projection_college_annual_earnings ?? '' },
      { id: 'collegeAnnualEarnings', label: 'College annual earnings ($)', type: 'number', value: r.college_annual_earnings ?? '' },
    ] : []),
    { id: 'minor', label: 'Under 18', type: 'checkbox', value: r.is_minor },
  ], async v => {
    const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
    const okStat = (RSTAT[v.level === 'high_school' ? 'hs' : v.level] || []).some(o => o[0] === v.rstat);
    if (v.rstat && !okStat) throw new Error('That status doesn\'t fit a ' + (v.level === 'high_school' ? 'high school' : v.level) + ' player. Pick one marked ' + (v.level === 'high_school' ? '(high school)' : v.level === 'college' ? '(college)' : 'Not set') + '.');
    const row = { first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind),
      eligibility_left: intOrNull(v.elig), grad_year: intOrNull(v.grad), jersey_number: v.num || null, hometown: v.home || null,
      height_inches: intOrNull(v.height), weight_lbs: intOrNull(v.weight), contact_every_days: intOrNull(v.every) || 14, is_minor: v.minor, roster_status: v.rstat || null };
    if (canMoney()) {
      row.projection_college_annual_earnings = moneyOrNull(v.projectionCollegeAnnualEarnings);
      row.college_annual_earnings = moneyOrNull(v.collegeAnnualEarnings);
      for (const [label, amount] of [['Projection college annual earnings', row.projection_college_annual_earnings], ['College annual earnings', row.college_annual_earnings]]) {
        if (amount != null && (!Number.isFinite(amount) || amount < 0)) throw new Error(label + ' must be a non-negative number.');
      }
    }
    if (a) { throwIf(await sb.from('athletes').update(row).eq('id', a.id)); await refresh('Saved'); return; }
    const initialBook = defaultBook() || null;
    const made = throwIf(await sb.from('athletes').insert({ ...row, book_id: initialBook, last_contacted_at: new Date().toISOString() }).select('id').single());
    if (initialBook) throwIf(await sb.from('athlete_book_memberships').insert({ athlete_id: made.id, book_id: initialBook }));
    if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, from_school_id: row.current_school_id, stage: 'considering' }));
    await refresh(v.first + ' added');
    location.hash = 'a-' + made.id;
  }, 'Save', a && isAdmin() ? delBtn('Delete athlete', 'Delete ' + fullName(a) + '?',
    fullName(a) + ' comes off Legacy ARM for good, with everything tied to them: portal and recruiting history, deals, contracts, notes, contacts, tasks, stats, social and media records. This can\'t be undone.',
    'Yes, delete ' + fullName(a) + ' and all their records', async () => {
      throwIf(await sb.from('tasks').delete().eq('athlete_id', a.id));
      throwIf(await sb.from('athletes').delete().eq('id', a.id));
      try { const { data } = await sb.storage.from('athlete-files').list('media/' + a.id, { limit: 1000 }); if (data?.length) await sb.storage.from('athlete-files').remove(data.map(f => 'media/' + a.id + '/' + f.name)); } catch (e) { console.warn(e); }
      location.hash = 'athletes';
      await refresh(fullName(a) + ' deleted');
    }) : null);
}
const teamList = () => Object.values(PEOPLE).filter(p => ['admin', 'agent', 'intern'].includes(p.role));
function forOpts(cur) {
  const team = teamList().sort((x, y) => (y.id === me.id) - (x.id === me.id) || (x.full_name || '').localeCompare(y.full_name || ''));
  const o = [...team.map(p => [p.id, (p.full_name || p.name) + (p.id === me.id ? ' (you)' : '')]), ...WAITING.map(w => ['w:' + w.id, w.full_name + ' (not on ARM yet)'])];
  [].concat(cur || []).forEach(c => { if (c && !o.some(x => x[0] === c)) o.push([c, pname(c)]); });
  return o;
}
// pre: { title, details, athlete, due, pri, who (list), msg, source } fills a new task (from Audible, a quick update or a suggested move)
function taskForm(athleteId, t, pre = {}) {
  const r = t?.raw || {}, cur = t ? t.whoAll : [].concat(pre.who || []).filter(Boolean);
  openForm(t ? 'Edit task' : 'New task', [
    ...(pre.msg ? [{ id: 'msg', type: 'note', warn: true, value: pre.msg }] : []),
    { id: 'title', label: 'Task', req: true, wide: true, value: t ? r.title : pre.title },
    { id: 'who', label: 'For (pick everyone it\'s for)', type: 'checks', req: true, reqMsg: NEED_FOR, value: cur, options: forOpts(cur) },
    { id: 'athlete', label: 'Athlete', type: 'select', value: t ? r.athlete_id || '' : pre.athlete || athleteId || '', options: athleteOpts() },
    { id: 'due', label: 'Due', type: 'date', value: t ? r.due_date || '' : pre.due || iso(D(1)) },
    { id: 'pri', label: 'Priority', type: 'select', value: t ? r.priority || 'normal' : pre.pri || 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { id: 'details', label: 'Details', type: 'textarea', value: t ? r.details : pre.details },
    { id: 'everyone', label: 'Show this task to everyone on the team', type: 'checkbox', wide: true, value: r.for_everyone }
  ], async v => {
    if (!v.who.length) throw new Error(NEED_FOR);
    const row = { title: v.title, ...forCols(v.who), athlete_id: v.athlete || null, due_date: v.due || null, priority: v.pri, details: v.details || null, for_everyone: !!v.everyone };
    if (t) { throwIf(await sb.from('tasks').update(row).eq('id', t.id)); await refresh('Task saved'); return; }
    throwIf(await sb.from('tasks').insert({ ...row, created_by: me.id, source: pre.source || 'manual' }));
    await refresh('Task added' + (v.who.length === 1 && v.who[0] === me.id ? '' : ' for ' + v.who.map(w => w === me.id ? 'you' : pname(w)).join(', ')));
  }, 'Save', t && isAdmin() ? delBtn('Delete task', 'Delete this task?', '"' + r.title + '" comes off everyone\'s list for good.', 'Yes, delete this task', async () => {
    throwIf(await sb.from('tasks').delete().eq('id', t.id)); await refresh('Task deleted');
  }) : null);
}
function updateForm(u) {
  const r = u.raw || {}, a = byId(u.a);
  openForm('Edit note' + (a ? ' · ' + fullName(a) : ''), [
    { id: 'body', label: 'Note', type: 'textarea', req: true, value: r.body },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() }
  ], async v => {
    throwIf(await sb.from('updates').update({ body: v.body, athlete_id: v.athlete || null }).eq('id', u.id)); await refresh('Note saved');
  }, 'Save', isAdmin() ? delBtn('Delete note', 'Delete this note?', '"' + String(r.body || '').slice(0, 140) + '" comes off the log for good.', 'Yes, delete this note', async () => {
    throwIf(await sb.from('updates').delete().eq('id', u.id)); await refresh('Note deleted');
  }) : null);
}
function dateForm(k) {
  const r = k.raw || {};
  openForm('Edit key date', [
    { id: 'title', label: 'What is it?', req: true, wide: true, value: r.title },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'other', options: [['portal_window', 'Portal window'], ['signing_day', 'Signing day'], ['dead_period', 'Dead period'], ['visit', 'Visit'], ['game', 'Game'], ['deadline', 'Deadline'], ['meeting', 'Meeting'], ['other', 'Other']] },
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || '', options: athleteOpts() },
    { id: 'start', label: 'Date (or start)', type: 'date', req: true, value: r.starts_on }, { id: 'end', label: 'End date (optional)', type: 'date', value: r.ends_on }
  ], async v => {
    throwIf(await sb.from('key_dates').update({ title: v.title, kind: v.kind, starts_on: v.start, ends_on: v.end || null, athlete_id: v.athlete || null, applies_to: v.kind === 'portal_window' ? 'college' : null }).eq('id', k.id));
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: v.start }).eq('id', r.recruiting_id));
    await refresh('Date saved');
  }, 'Save', isAdmin() ? delBtn('Delete date', 'Delete this date?', '"' + r.title + '" comes off the calendar for good.', 'Yes, delete this date', async () => {
    if (r.recruiting_id) throwIf(await sb.from('recruiting').update({ visit_date: null }).eq('id', r.recruiting_id)); throwIf(await sb.from('key_dates').delete().eq('id', k.id)); await refresh('Date deleted');
  }) : null);
}
function dealForm(athleteId, d) {
  const r = d?.raw || {};
  openForm(d ? 'Edit ' + (r.brand || 'deal') : 'Add a deal', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: r.athlete_id || athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'brand', label: 'Brand', req: true, value: r.brand },
    { id: 'kind', label: 'Type', type: 'select', value: r.kind || 'nil', options: Object.entries(DKIND) },
    { id: 'stage', label: 'Stage', type: 'select', value: r.stage || 'lead', options: [['lead', 'Lead'], ['negotiating', 'Negotiating'], ['signed', 'Signed'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost']] },
    { id: 'value', label: 'Value ($)', type: 'number', value: r.value_cents != null ? r.value_cents / 100 : '' }, { id: 'commission', label: 'Commission %', type: 'number', step: '0.1', value: r.commission_pct },
    { id: 'start', label: 'Start date', type: 'date', value: r.start_date }, { id: 'end', label: 'End date', type: 'date', value: r.end_date },
    { id: 'deliv', label: 'Deliverables', type: 'textarea', value: r.deliverables }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const row = { athlete_id: v.athlete, brand: v.brand, kind: v.kind, stage: v.stage, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null,
      commission_pct: v.commission ? parseFloat(v.commission) : null, start_date: v.start || null, end_date: v.end || null, deliverables: v.deliv || null };
    if (d) { throwIf(await sb.from('deals').update(row).eq('id', d.id)); await refresh('Deal saved'); return; }
    throwIf(await sb.from('deals').insert({ ...row, owner_id: me.id }));
    await refresh('Deal added');
  }, 'Save', d && isAdmin() ? delBtn('Delete deal', 'Delete the ' + r.brand + ' deal?', 'The ' + r.brand + ' deal and its payments come off Legacy ARM for good. A contract in the vault stays, just no longer tied to this deal.', 'Yes, delete this deal', async () => {
    throwIf(await sb.from('deals').delete().eq('id', d.id)); await refresh('Deal deleted');
  }) : null);
}

async function movePortal(a, stage) {
  if (!a) return;
  const patch = { stage };
  if (stage === 'entered' && a.portal?.entered == null) patch.entered_on = iso(today());
  if (a.portal) await run(sb.from('portal_entries').update(patch).eq('id', a.portal.id), a.first + ' moved to ' + stageOf(stage).t);
  else await run(sb.from('portal_entries').insert({ athlete_id: a.id, ...patch }), a.first + ' moved to ' + stageOf(stage).t);
}

/* ---------------- v3 actions: assistant, contacts, fit, social, media, contracts, prospects ---------------- */
function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = accept || '';
    i.onchange = () => res(i.files[0] || null); i.click();
  });
}
const safeName = n => n.replace(/[^\w.\-]+/g, '_').slice(-80);
/* Google Drive: file a link to Drive photos and videos under the athlete. Nothing is copied into Supabase storage. */
async function driveMedia(a, isPartner) {
  if (!driveReady(GOOGLE)) { toast('Google Drive isn\'t set up yet. The setup steps are in Legacy Studio under Add media, then Pick from Google Drive.'); return; }
  try {
    const docs = await pickFromDrive(GOOGLE, { kinds: ['image', 'video'] }); if (!docs.length) return;
    for (const x of docs) throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: 'drive:' + x.id, file_name: x.name, mime_type: x.mimeType, caption: null, status: isPartner ? 'new' : 'approved' }));
    await refresh(docs.length > 1 ? `Added ${docs.length} files from Google Drive` : 'Added from Google Drive');
  } catch (e) { fail(e, 'Google Drive didn\'t work'); }
}
async function uploadMedia(a, isPartner) {
  const file = await pickFile('image/*,video/*'); if (!file) return;
  if (file.size > 50 * 1024 * 1024) { toast('That file is over 50 MB.'); return; }
  openForm('Upload for ' + a.first, [{ id: 'cap', label: 'Caption or note (optional)', wide: true, value: file.name.replace(/\.[^.]+$/, '') }], async v => {
    const path = 'media/' + a.id + '/' + Date.now() + '-' + safeName(file.name);
    throwIf(await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type }));
    throwIf(await sb.from('media').insert({ athlete_id: a.id, uploaded_by: me.id, file_path: path, file_name: file.name, mime_type: file.type, caption: v.cap || null, status: isPartner ? 'new' : 'approved' }));
    await refresh(isPartner ? 'Uploaded. The Legacy team will review it.' : 'Uploaded');
  }, 'Upload');
}
async function openFile(path) {
  if (isDrivePath(path)) { window.open(driveView(drivePathId(path)), '_blank', 'noopener'); return; }
  const r = await sb.storage.from('athlete-files').createSignedUrl(path, 600);
  if (r.error) { fail(r.error, 'Couldn\'t open the file'); return; }
  window.open(r.data.signedUrl, '_blank', 'noopener');
}
function contractForm(athleteId, pre = {}) {
  const dealOpts = [['', 'Not tied to a deal'], ...A.filter(a => !athleteId || a.id === athleteId).flatMap(a => a.deals.map(d => [d.id, fullName(a) + ' · ' + d.b]))];
  openForm(pre.formTitle || 'Add to the vault', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'title', label: 'Title', req: true, wide: true, value: pre.title },
    { id: 'deal', label: 'NIL deal it covers', type: 'select', value: pre.deal || '', options: dealOpts },
    { id: 'kind', label: 'Type', type: 'select', value: pre.kind || 'nil', options: [['agency', 'Agency agreement'], ['nil', 'NIL'], ['marketing', 'Marketing'], ['endorsement', 'Endorsement'], ['other', 'Other']] },
    { id: 'party', label: 'Other party', value: pre.party },
    { id: 'status', label: 'Status', type: 'select', value: 'draft', options: [['draft', 'Draft'], ['sent', 'Out for signature'], ['signed', 'Signed'], ['expired', 'Expired'], ['terminated', 'Terminated']] },
    { id: 'value', label: 'Value ($)', type: 'number' },
    { id: 'start', label: 'Start date', type: 'date' }, { id: 'end', label: 'End date', type: 'date' },
    { id: 'file', label: 'Attach the contract file now', type: 'checkbox', value: true },
    { id: 'notes', label: 'Notes', type: 'textarea' }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const made = throwIf(await sb.from('contracts').insert({ athlete_id: v.athlete, deal_id: v.deal || null, title: v.title, kind: v.kind, counterparty: v.party || null, status: v.status, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null, start_date: v.start || null, end_date: v.end || null, signed_on: v.status === 'signed' ? iso(today()) : null, notes: v.notes || null, created_by: me.id }).select('id').single());
    if (v.file) { $('formdlg').close(); await refresh(); await uploadContract(made.id); return false; }
    await refresh('Contract added');
  });
}
async function uploadContract(id) {
  const k = CONTRACTS.find(x => x.id === id); if (!k) return;
  const file = await pickFile('.pdf,.doc,.docx,image/*'); if (!file) return;
  const path = 'contracts/' + k.athlete_id + '/' + Date.now() + '-' + safeName(file.name);
  const up = await sb.storage.from('athlete-files').upload(path, file, { contentType: file.type });
  if (up.error) { fail(up.error, 'Upload failed'); return; }
  await run(sb.from('contracts').update({ file_path: path }).eq('id', id), 'Contract file attached');
}
function postForm(athleteId) {
  const med = MEDIA.filter(m => m.athlete_id === athleteId && m.status !== 'rejected');
  openForm('New post', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'cap', label: 'Caption', type: 'textarea', req: true },
    { id: 'ig', label: 'Instagram', type: 'checkbox', value: true }, { id: 'tt', label: 'TikTok', type: 'checkbox' }, { id: 'x', label: 'X', type: 'checkbox' },
    { id: 'when', label: 'Post on (optional)', type: 'datetime-local' },
    ...(med.length ? [{ id: 'media', label: 'Use media', type: 'select', options: [['', 'No media'], ...med.map(m => [m.id, m.caption || m.file_name || 'Upload'])] }] : [])
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    const platforms = [v.ig && 'instagram', v.tt && 'tiktok', v.x && 'x'].filter(Boolean);
    if (!platforms.length) throw new Error('Pick at least one platform.');
    throwIf(await sb.from('content_queue').insert({ athlete_id: v.athlete, caption: v.cap, platforms, media_ids: v.media ? [v.media] : [], scheduled_for: v.when ? new Date(v.when).toISOString() : null, status: v.when ? 'scheduled' : 'ready', created_by: me.id }));
    await refresh('Post queued. Mark it posted once it\'s live.');
  }, 'Queue post');
}
function prospectForm(p) {
  openForm(p ? p.first_name + ' ' + p.last_name : 'Add a prospect', [
    { id: 'first', label: 'First name', req: true, value: p?.first_name }, { id: 'last', label: 'Last name', req: true, value: p?.last_name },
    { id: 'pos', label: 'Position', value: p?.position, list: ['QB', 'RB', 'WR', 'TE', 'OL', 'DL', 'EDGE', 'LB', 'CB', 'S', 'ATH', 'K', 'P'] },
    { id: 'school', label: 'School', value: p?.school, list: SCHOOLS.map(s => s.name) },
    { id: 'level', label: 'Level', type: 'select', value: p?.level || 'college', options: [['college', 'College'], ['high_school', 'High school'], ['pro', 'Pro']] },
    { id: 'grad', label: 'Class year', type: 'number', value: p?.grad_year },
    { id: 'by', label: 'Referred by', value: p?.referred_by },
    { id: 'src', label: 'Source', value: p?.referral_source, list: ['Coach', 'Current client', 'Parent', 'Trainer', 'Social media', 'Event', 'Other'] },
    { id: 'stage', label: 'Stage', type: 'select', value: p?.stage || 'new', options: PSTAGES.map(s => [s[0], s[1]]) },
    { id: 'owner', label: 'Owner', type: 'select', value: p?.owner_id ?? me.id, options: peopleOpts() },
    { id: 'next', label: 'Next step', value: p?.next_step }, { id: 'nexton', label: 'Next step date', type: 'date', value: p?.next_step_on },
    { id: 'film', label: 'Film link', type: 'url', wide: true, value: p?.film_url },
    { id: 'notes', label: 'Notes', type: 'textarea', value: p?.notes },
    ...(p && !p.converted_athlete_id ? [{ id: 'convert', label: 'Signed: add them to the roster as an athlete', type: 'checkbox' }] : [])
  ], async v => {
    const row = { first_name: v.first, last_name: v.last, position: v.pos || null, school: v.school || null, level: v.level, grad_year: intOrNull(v.grad), referred_by: v.by || null, referral_source: v.src || null, stage: v.convert ? 'signed' : v.stage, owner_id: v.owner || null, next_step: v.next || null, next_step_on: v.nexton || null, film_url: v.film || null, notes: v.notes || null };
    let id = p?.id;
    if (p) throwIf(await sb.from('prospects').update(row).eq('id', p.id));
    else id = throwIf(await sb.from('prospects').insert(row).select('id').single()).id;
    if (v.convert) {
      const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
      const made = throwIf(await sb.from('athletes').insert({ first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind), grad_year: intOrNull(v.grad), film_url: v.film || null, last_contacted_at: new Date().toISOString() }).select('id').single());
      if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, stage: 'considering' }));
      throwIf(await sb.from('prospects').update({ converted_athlete_id: made.id }).eq('id', id));
      await refresh(v.first + ' is on the roster'); location.hash = 'a-' + made.id; return;
    }
    await refresh(p ? 'Saved' : 'Prospect added');
  }, 'Save', p ? delBtn('Delete prospect', 'Delete ' + p.first_name + ' ' + p.last_name + '?', p.first_name + ' ' + p.last_name + ' comes off the prospect board for good.' + (p.converted_athlete_id ? ' Their athlete page on the roster stays.' : ''), 'Yes, delete this prospect', async () => {
    throwIf(await sb.from('prospects').delete().eq('id', p.id)); await refresh('Prospect deleted');
  }) : null);
}
function intelForm(sid) {
  const i = INTEL.find(x => x.school_id === sid) || {}, s = SCHOOLS.find(x => x.id === sid);
  openForm('Staff intel · ' + (s?.name || 'School'), [
    { id: 'rel', label: 'Our relationship (1 to 5)', type: 'select', value: i.relationship ?? '', options: [['', 'Not set'], ['1', '1 · none'], ['2', '2 · light'], ['3', '3 · working'], ['4', '4 · strong'], ['5', '5 · very close']] },
    { id: 'nil', label: 'NIL budget', type: 'select', value: i.nil_budget ?? '', options: [['', 'Unknown'], ['low', 'Low'], ['mid', 'Mid'], ['high', 'High']] },
    { id: 'needs', label: 'Positions they need (comma separated)', wide: true, value: (i.position_needs || []).join(', ') },
    { id: 'staff', label: 'Staff contact', wide: true, value: i.staff_contact },
    { id: 'notes', label: 'What we know', type: 'textarea', value: i.notes }
  ], async v => {
    throwIf(await sb.from('school_intel').upsert({ school_id: sid, relationship: intOrNull(v.rel), nil_budget: v.nil || null, position_needs: v.needs ? v.needs.split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : [], staff_contact: v.staff || null, notes: v.notes || null, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'school_id' }));
    await refresh('Intel saved');
  });
}
function assignForm(pid) {
  const cur = PARTNERS.filter(x => x.profile_id === pid).map(x => x.athlete_id);
  openForm('Assign athletes to ' + (PEOPLE[pid]?.full_name || 'partner'), A.map(a => ({ id: 'a' + a.id.replace(/-/g, ''), label: fullName(a), type: 'checkbox', value: cur.includes(a.id) })), async v => {
    for (const a of A) {
      const on = v['a' + a.id.replace(/-/g, '')], was = cur.includes(a.id);
      if (on && !was) throwIf(await sb.from('athlete_partners').insert({ athlete_id: a.id, profile_id: pid }));
      if (!on && was) throwIf(await sb.from('athlete_partners').delete().eq('athlete_id', a.id).eq('profile_id', pid));
    }
    await refresh('Assignments saved');
  });
}
Object.assign(ACTIONS, {
  'audible': () => openAudible(''),
  'audible-a': () => { const a = current(); openAudible(); if (a) ask('Tell me about ' + fullName(a)); },
  'log-contact': () => {
    const a = current(); if (!a) return;
    openForm('Log contact with ' + a.first, [
      { id: 'method', label: 'How', type: 'select', value: 'call', options: [['call', 'Call'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person'], ['video', 'Video call'], ['dm', 'Social DM']] },
      { id: 'with', label: 'With', value: a.first, list: [a.first, ...a.contacts.map(c => c.n)] },
      { id: 'body', label: 'What did you talk about?', type: 'textarea', req: true }
    ], async v => {
      throwIf(await sb.from('updates').insert({ athlete_id: a.id, author_id: me.id, source: 'manual', category: 'contact', contact_method: v.method, body: (v.with && v.with !== a.first ? 'With ' + v.with + ': ' : '') + v.body }));
      await refresh('Contact logged');
    });
  },
  'add-fit': () => {
    const a = current(); if (!a) return;
    openForm('ProgramFit scores for ' + a.first, [
      { id: 'school', label: 'School', req: true, wide: true, list: SCHOOLS.filter(s => s.kind === 'college').map(s => s.name) },
      ...Object.entries(FITLAB).map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number' })),
      { id: 'notes', label: 'Notes', type: 'textarea' }
    ], async v => {
      const sid = await schoolId(v.school, 'college'), scores = {};
      Object.keys(FITLAB).forEach(k => { if (v[k] !== '') scores[k] = Math.max(0, Math.min(100, parseInt(v[k], 10))); });
      const vals = Object.values(scores); if (!vals.length) throw new Error('Add at least one score.');
      const overall = Math.round(vals.reduce((x, y) => x + y, 0) / vals.length);
      throwIf(await sb.from('program_fit').upsert({ athlete_id: a.id, school_id: sid, overall, scores, notes: v.notes || null }, { onConflict: 'athlete_id,school_id' }));
      await refresh('Fit saved · overall ' + overall);
    });
  },
  'add-social': () => {
    const a = current(); if (!a) return;
    openForm('Add a social account for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube'], ['other', 'Other']] },
      { id: 'handle', label: 'Handle', req: true }, { id: 'followers', label: 'Followers today', type: 'number', req: true }, { id: 'eng', label: 'Engagement rate %', type: 'number', step: '0.1' }
    ], async v => {
      const acc = throwIf(await sb.from('social_accounts').upsert({ athlete_id: a.id, platform: v.platform, handle: v.handle.replace(/^@?/, '@') }, { onConflict: 'athlete_id,platform' }).select('id').single());
      throwIf(await sb.from('social_snapshots').upsert({ account_id: acc.id, taken_on: iso(today()), followers: parseInt(v.followers, 10), engagement_rate: v.eng ? parseFloat(v.eng) : null }, { onConflict: 'account_id,taken_on' }));
      await refresh('Account saved');
    });
  },
  'add-post-log': () => {
    const a = current(); if (!a) return;
    openForm('Log a post for ' + a.first, [
      { id: 'platform', label: 'Platform', type: 'select', value: 'instagram', options: [['instagram', 'Instagram'], ['tiktok', 'TikTok'], ['x', 'X'], ['youtube', 'YouTube']] },
      { id: 'on', label: 'Posted on', type: 'date', value: iso(today()) }, { id: 'cap', label: 'Caption', type: 'textarea' },
      { id: 'likes', label: 'Likes', type: 'number' }, { id: 'comments', label: 'Comments', type: 'number' }, { id: 'views', label: 'Views', type: 'number' }, { id: 'url', label: 'Link', type: 'url' }
    ], async v => {
      throwIf(await sb.from('social_posts').insert({ athlete_id: a.id, platform: v.platform, posted_on: v.on || iso(today()), caption: v.cap || null, likes: intOrNull(v.likes), comments: intOrNull(v.comments), views: intOrNull(v.views), url: v.url || null }));
      await refresh('Post logged');
    });
  },
  'new-post': () => postForm(null),
  'new-post-a': () => postForm(current()?.id),
  'upload-media': () => { const a = current(); if (a) uploadMedia(a, false); },
  'drive-media': () => { const a = current(); if (a) driveMedia(a, false); },
  'add-contract': () => contractForm(null),
  'add-contract-a': () => contractForm(current()?.id),
  'add-legacy-a': () => { const a = current(); if (a) contractForm(a.id, { formTitle: 'Agreement with Legacy', title: 'Agency representation agreement', kind: 'agency', party: 'Legacy Sports Advisors' }); },
  'upload-photo': () => { const a = current(); if (a) uploadHeadshot(a); },
  'hs-all': () => hsAll(),
  'add-stats': () => {
    const a = current(); if (!a) return;
    openForm('Season stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'source', label: 'Where from', type: 'select', value: a.lvl === 'hs' ? 'maxpreps' : 'manual', options: [['manual', 'Entered by staff'], ['maxpreps', 'MaxPreps'], ['other', 'Other']] },
      { id: 'team', label: 'Team', value: a.school }, { id: 'games', label: 'Games', type: 'number' },
      { id: 'lines', label: 'One stat per line, like "Rushing yards: 1104" or "Tackles: 62"', type: 'textarea', req: true },
      { id: 'notes', label: 'Notes', wide: true }
    ], async v => {
      const st = {};
      v.lines.split(/\n+/).forEach(l => { const m = l.match(/^\s*([^:=]+?)\s*[:=]\s*(.+?)\s*$/); if (m) st[m[1]] = isNaN(+m[2].replace(/,/g, '')) ? m[2] : +m[2].replace(/,/g, ''); });
      if (!Object.keys(st).length) throw new Error('Write each stat as "name: number".');
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: v.source, team: v.team || null, games: intOrNull(v.games), stats: st, notes: v.notes || null, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Stats saved');
    });
  },
  'add-pff': () => {
    const a = current(); if (!a) return;
    const G = [['overall', 'Overall grade'], ['offense', 'Offense grade'], ['defense', 'Defense grade'], ['run', 'Run grade'], ['pass', 'Pass grade'], ['receiving', 'Receiving grade'], ['pass_block', 'Pass block grade'], ['run_block', 'Run block grade'], ['pass_rush', 'Pass rush grade'], ['run_defense', 'Run defense grade'], ['coverage', 'Coverage grade'], ['tackling', 'Tackling grade']];
    openForm('PFF grades for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'snaps', label: 'Snaps', type: 'number' },
      ...G.map(([k, t]) => ({ id: k, label: t + ' (0 to 100)', type: 'number', step: '0.1' }))
    ], async v => {
      const st = {}; G.forEach(([k]) => { if (v[k] !== '') st[k] = Math.max(0, Math.min(100, parseFloat(v[k]))); });
      if (!Object.keys(st).length) throw new Error('Add at least one grade.');
      if (v.snaps) st.snaps = parseInt(v.snaps, 10);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'pff', stats: st, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Grades saved');
    });
  },
  'pull-stats': () => {
    const a = current(); if (!a) return;
    openForm('Pull stats for ' + a.first, [
      { id: 'season', label: 'Season', type: 'number', req: true, value: today().getMonth() < 7 ? today().getFullYear() - 1 : today().getFullYear() },
      { id: 'team', label: 'Team that season (as CollegeFootballData spells it)', value: a.school },
      { id: 'name', label: 'Name as listed', value: fullName(a) }
    ], async v => {
      const r = await sb.functions.invoke('cfbd-stats', { body: { name: v.name, team: v.team || undefined, year: parseInt(v.season, 10) } });
      const d = r.data || {};
      if (r.error) throw new Error('The stats service didn\'t answer. Try again in a minute.');
      if (d.error === 'not_configured') throw new Error('This needs a free CollegeFootballData key. An admin gets one at collegefootballdata.com and adds it once, then this button works.');
      if (d.error === 'player_not_found') throw new Error('No ' + v.season + ' stats found for ' + v.name + (d.team ? ' at ' + d.team : '') + '. Check the spelling of the name and team.');
      if (d.error) throw new Error('The stats service said: ' + d.error);
      throwIf(await sb.from('athlete_stats').upsert({ athlete_id: a.id, season: parseInt(v.season, 10), source: 'cfbd', team: d.team, stats: d.stats, created_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'athlete_id,season,source' }));
      await refresh('Pulled ' + v.season + ' stats');
    }, 'Pull stats');
  },
  'add-prospect': () => prospectForm(null)
});

function bindView(view) {
  view.addEventListener('click', async e => {
    const g = s => e.target.closest(s);
    let el;
    if ((el = g('.board a[data-portal-athlete]'))) { ptab = 'fit'; return; }
    if ((el = g('[data-etask]'))) { const t = TASKS.find(x => x.id === el.dataset.etask); if (t) taskForm(t.a, t); return; }
    if ((el = g('[data-eupd]'))) { const u = UPDATES.find(x => x.id === el.dataset.eupd); if (u) updateForm(u); return; }
    if ((el = g('[data-edeal]'))) { const d = A.flatMap(a => a.deals).find(x => x.id === el.dataset.edeal); if (d) dealForm(d.raw.athlete_id, d); return; }
    if ((el = g('[data-eoffer]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.eoffer); const a = byId(o?.athlete_id); if (a && o) portalOfferForm(a, o); return; }
    if ((el = g('[data-offer-follow]'))) { const o = PORTAL_OFFERS.find(x => x.id === el.dataset.offerFollow), a = byId(o?.athlete_id), school = SCHOOLS.find(s => s.id === o?.school_id); if (a && o) taskForm(a.id, null, { title: 'Follow up with ' + (school?.name || 'school') + ' about transfer offer', athlete: a.id, due: iso(D(3)) }); return; }
    if ((el = g('[data-ekd]'))) { const k = KEYDATES.find(x => x.id === el.dataset.ekd); if (k) dateForm(k); return; }
    if ((el = g('[data-lvl]'))) { hlevel = el.dataset.lvl; render(); return; }
    if ((el = g('[data-tf]'))) { tfilter = el.dataset.tf; render(); return; }
    if ((el = g('[data-tab]'))) { ptab = el.dataset.tab; render(); return; }
    if ((el = g('[data-bmdel]'))) { run(sb.from('book_members').delete().eq('book_id', el.dataset.bid).eq('user_id', el.dataset.bmdel), pname(el.dataset.bmdel) + ' taken off ' + bookName(el.dataset.bid)); return; }
    if ((el = g('[data-athletebookdel]'))) { const bid = el.dataset.athletebookdel, aid = el.dataset.abid, listName = bookName(bid); if (!confirm('Remove ' + fullName(byId(aid)) + ' from ' + listName + '? This will not delete the athlete or remove them from any other list.')) return; run(sb.from('athlete_book_memberships').update({ removed_at: new Date().toISOString() }).eq('athlete_id', aid).eq('book_id', bid).is('removed_at', null), 'Removed from ' + listName); return; }
    if ((el = g('[data-offer-hat]'))) { selectedPortalOffer = selectedPortalOffer === el.dataset.offerHat ? null : el.dataset.offerHat; render(); return; }
    if ((el = g('[data-sharedel]'))) { run(sb.from('athlete_shares').delete().eq('athlete_id', el.dataset.said).eq('user_id', el.dataset.sharedel), 'Stopped sharing with ' + pname(el.dataset.sharedel)); return; }
    if ((el = g('[data-rmove]'))) { moveRoster(el.dataset.rmove, +el.dataset.dir); return; }
    if (g('.rowctl')) return;
    if ((el = g('[data-sort]'))) { rosterSort = el.dataset.sort; render(); return; }
    if ((el = g('[data-cal]'))) { calMonth = +el.dataset.cal === 0 ? 0 : calMonth + +el.dataset.cal; render(); return; }
    if ((el = g('[data-ctype]'))) { const t = el.dataset.ctype; calTypes.has(t) ? calTypes.delete(t) : calTypes.add(t); render(); return; }
    if ((el = g('[data-act]'))) { ACTIONS[el.dataset.act]?.(); return; }
    if ((el = g('[data-askd]'))) { openAudible(); ask(el.dataset.askd); return; }
    if ((el = g('[data-prospect]'))) { prospectForm(PROSPECTS.find(p => p.id === el.dataset.prospect)); return; }
    if ((el = g('[data-addschool]'))) { const a = current(); if (a) { el.disabled = true; run(sb.from('recruiting').upsert({ athlete_id: a.id, school_id: el.dataset.addschool, stage: 'interest' }, { onConflict: 'athlete_id,school_id' }), 'Added to ' + a.first + '\'s schools'); } return; }
    if ((el = g('[data-intel]'))) { intelForm(el.dataset.intel); return; }
    if ((el = g('[data-esign]'))) { sendContractToPortal(el.dataset.esign); return; }
    if ((el = g('[data-file]'))) { openFile(el.dataset.file); return; }
    if ((el = g('[data-kupload]'))) { uploadContract(el.dataset.kupload); return; }
    if ((el = g('[data-vf]'))) { vaultF = el.dataset.vf; render(); return; }
    if ((el = g('[data-apshow]'))) { const k = PCON.find(x => x.id === el.dataset.apshow); if (k) { const next = !k.published; if (!next && ['pending','completed'].includes(k.signing_status)) { toast('This contract cannot be hidden after signing has started.'); return; } el.disabled = true; (async () => { try { throwIf(await sb.from('portal_contracts').update({ published: next }).eq('id', k.id)); throwIf(await sb.from('contracts').update({ status: next ? 'sent' : 'draft', esign_provider: next ? 'DocuSeal' : null }).eq('portal_contract_id', k.id)); await refresh(next ? 'Published for athlete signing' : 'Hidden from the athlete'); } catch (e) { fail(e, 'Could not update athlete contract visibility'); } })(); } return; }
    if ((el = g('[data-aprm]'))) { portalRemove(el.dataset.aprm); return; }
    if ((el = g('[data-apq]'))) { const x = PQS.find(y => y.id === el.dataset.apq); if (x) { el.disabled = true; try { if (x.task_id) throwIf(await sb.from('tasks').update({ stage: 'done' }).eq('id', x.task_id)); await run(sb.from('contract_questions').update({ status: 'done', closed_at: new Date().toISOString(), closed_by: me.id }).eq('id', x.id), 'Marked answered'); } catch (er) { fail(er); } } return; }
    if ((el = g('[data-dealk]'))) { const a = current(), d = a?.deals.find(x => x.id === el.dataset.dealk); if (a && d) contractForm(a.id, { title: d.b + ' NIL agreement', deal: d.id, party: d.b, kind: 'nil' }); return; }
    if ((el = g('[data-delstat]'))) { openForm('Delete this season?', [{ id: 'ok', label: 'Yes, delete these numbers', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('athlete_stats').delete().eq('id', el.dataset.delstat)); await refresh('Deleted'); }, 'Delete'); return; }
    if ((el = g('[data-mstat]'))) { run(sb.from('media').update({ status: el.dataset.mstat }).eq('id', el.dataset.mid), el.dataset.mstat === 'approved' ? 'Approved' : 'Rejected'); return; }
    if ((el = g('[data-rmuser]'))) {
      const id = el.dataset.rmuser, p = PEOPLE[id]; if (!p || !isAdmin() || id === me.id) return;
      if (p.role === 'admin' && Object.values(PEOPLE).filter(x => x.role === 'admin').length <= 1) { toast('Legacy ARM needs at least one admin.'); return; }
      openForm('Remove ' + (p.full_name || p.email || 'this person') + '?', [{ id: 'info', type: 'note', wide: true, value: 'This deletes their account' + (p.email ? ' (' + p.email + ')' : '') + ', so they can no longer sign in to Legacy ARM or ProgramFit. Anything they added, like updates and tasks, stays.' }, { id: 'ok', label: 'Yes, remove ' + (p.full_name || 'them'), type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        const r = await sb.rpc('remove_team_member', { p_id: id });
        if (r.error) throw new Error({ not_admin: 'Only an admin can remove people.', not_self: 'You can\'t remove yourself.', last_admin: 'Legacy ARM needs at least one admin.', not_found: 'That person is already gone.' }[r.error.message] || 'Could not remove them. Try again.');
        await refresh(r.data === 'access_removed' ? (p.full_name || 'They') + ' can no longer get in' : (p.full_name || 'Account') + ' removed');
      }, 'Remove');
      return;
    }
    if ((el = g('[data-hsup]'))) { const a = byId(el.dataset.hsup); if (a) uploadHeadshot(a); return; }
    if ((el = g('[data-hsgo]'))) { HSGO = el.dataset.hsgo; return; }
    if ((el = g('[data-hsskip]'))) { const a = byId(el.dataset.hsskip); delete HS[a.id]; paintHS(a); return; }
    if ((el = g('[data-hsfind]'))) {
      const a = byId(el.dataset.hsfind); if (!a) return;
      const inp = document.querySelector(`[data-hsurl="${a.id}"]`), val = (inp?.value || '').trim();
      if (val && val !== a.roster) {
        if (!/^https:\/\/[^\s/]+\.[^\s/]+\//i.test(val + '/') || /instagram|facebook|twitter|x\.com|tiktok|snapchat/i.test(val)) { toast('Paste the player\'s page on the team\'s official site, starting with https://'); return; }
        const r = await sb.from('athletes').update({ roster_url: val }).eq('id', a.id); if (r.error) { fail(r.error, 'Link didn\'t save'); return; }
        a.roster = val;
      }
      if (!a.roster && !hsSchoolRoster(a)) { toast('Paste ' + a.first + '\'s roster page link first.'); return; }
      el.disabled = true; await findHeadshot(a); paintHS(a); return;
    }
    if ((el = g('[data-showcr]'))) { SHOWCR.add(el.dataset.showcr); render(); return; }
    if ((el = g('[data-hsok]'))) {
      const a = byId(el.dataset.hsok), h = HS[a?.id]; if (!a || h?.st !== 'ready') return;
      el.disabled = true;
      try { await saveHeadshot(a, h.shot, seasonNow(), h.source); HS[a.id] = { st: 'saved' }; await refresh('Headshot saved for ' + fullName(a)); }
      catch (e) { el.disabled = false; fail(e, 'Headshot didn\'t save'); }
      return;
    }
    if ((el = g('[data-hsuse]'))) {
      const id = el.dataset.hsuse, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      await run(sb.from('athletes').update({ photo_path: x.path }).eq('id', a.id), 'Using the ' + x.season + ' headshot'); return;
    }
    if ((el = g('[data-hsdel]'))) {
      const id = el.dataset.hsdel, a = current(), x = a?.shots.find(y => y.id === id); if (!x) return;
      openForm('Delete the ' + x.season + ' headshot?', [{ id: 'ok', label: 'Yes, delete this headshot', type: 'checkbox', wide: true }], async v => {
        if (!v.ok) throw new Error('Tick the box to confirm.');
        throwIf(await sb.from('athlete_photos').delete().eq('id', id));
        if (x.path.startsWith('db:')) await sb.from('athlete_photo_blobs').delete().eq('path', x.path.slice(3)); else await sb.storage.from('athlete-files').remove([x.path]);
        if (a.photo === x.path) { const next = a.shots.find(y => y.id !== id); throwIf(await sb.from('athletes').update({ photo_path: next ? next.path : null }).eq('id', a.id)); }
        await refresh('Headshot deleted');
      }, 'Delete headshot'); return;
    }
    if ((el = g('[data-delq]'))) { const id = el.dataset.delq, item = QUEUE.find(x => x.id === id); openForm('Delete this post?', [{ id: 'info', type: 'note', wide: true, value: '"' + ((item?.caption || '(no caption)').slice(0, 120)) + '" comes off the queue for good. Any photos or video stay in the athlete\'s media.' }, { id: 'ok', label: 'Yes, delete this post', type: 'checkbox', wide: true }], async v => { if (!v.ok) throw new Error('Tick the box to confirm.'); throwIf(await sb.from('content_queue').delete().eq('id', id)); await refresh('Post deleted'); }, 'Delete post'); return; }
    if ((el = g('[data-posted]'))) { run(sb.from('content_queue').update({ status: 'posted' }).eq('id', el.dataset.posted), 'Marked posted'); return; }
    if ((el = g('[data-assign]'))) { assignForm(el.dataset.assign); return; }
    if ((el = g('[data-pupload]'))) { const a = A.find(x => x.id === el.dataset.pupload); if (a) uploadMedia(a, true); return; }
    if ((el = g('[data-mnow]'))) { const m = MOVES[+el.dataset.mnow]; if (m) { el.disabled = true; run(sb.from('move_dismissals').insert({ athlete_id: m.a, move_key: moveKey(m), kind: 'snooze', hide_until: iso(D(7)) }), 'Hidden for a week'); } return; }
    if ((el = g('[data-mdone]'))) { const m = MOVES[+el.dataset.mdone]; if (m) { el.disabled = true; moveDone(m); } return; }
    if ((el = g('[data-move]'))) { const m = MOVES[+el.dataset.move]; if (m) taskForm(m.a, null, { title: m.p, athlete: m.a, due: iso(D(m.due)), source: 'system' }); return; }
    if ((el = g('[data-dismiss]'))) { run(sb.from('alerts').update({ dismissed_at: new Date().toISOString() }).eq('id', el.dataset.dismiss), 'Dismissed'); return; }
    if ((el = g('tr[data-go]'))) { if (location.hash === '#portal') ptab = 'fit'; location.hash = el.dataset.go; }
  });
  view.addEventListener('submit', e => { if (e.target.id === 'audbar') { e.preventDefault(); const v = $('audq').value.trim(); openAudible(); if (v) ask(v); } });
  view.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.bmadd) { if (t.value) run(sb.from('book_members').insert({ book_id: t.dataset.bmadd, user_id: t.value }), pname(t.value) + ' added to ' + bookName(t.dataset.bmadd)); return; }
    if (t.dataset.athletebookadd) { if (t.value) run(sb.from('athlete_book_memberships').upsert({ athlete_id: t.dataset.athletebookadd, book_id: t.value, removed_at: null }, { onConflict: 'athlete_id,book_id' }), fullName(byId(t.dataset.athletebookadd)) + ' added to ' + bookName(t.value)); return; }
    if (t.dataset.shareadd) { if (t.value) run(sb.from('athlete_shares').insert({ athlete_id: t.dataset.shareadd, user_id: t.value }), 'Shared with ' + pname(t.value)); return; }
    if (t.dataset.rstat) { const a = byId(t.dataset.rstat); if (a) { a.rstat = t.value || null; const o = (RSTAT[a.lvl] || []).find(x => x[0] === a.rstat); const lab = t.closest('.rstat'); if (lab && o) { lab.style.setProperty('--sc', o[2]); t.querySelector('option[value=""]')?.remove(); } run(sb.from('athletes').update({ roster_status: a.rstat }).eq('id', a.id), fullName(a) + ': ' + (o ? o[1].toLowerCase() : 'status cleared')); } return; }
    if (t.dataset.tcol) { const v = t.value.toUpperCase(), s = SCHOOLS.find(x => x.id === t.dataset.tsch); if (s && isHex(v)) { s[t.dataset.tcol] = v; if (t.dataset.tcol === 'color_secondary' && !isHex(s.color_primary)) s.color_primary = '#2A2A2E'; run(sb.from('schools').update({ color_primary: s.color_primary, color_secondary: s.color_secondary || null }).eq('id', s.id), s.name + ' colors saved'); } return; }
    if (t.dataset.task) { const done = t.checked; run(sb.from('tasks').update({ stage: done ? 'done' : 'todo' }).eq('id', t.dataset.task), done ? 'Marked done' : 'Reopened'); }
    else if (t.id === 'move') movePortal(current(), t.value);
    else if (t.id === 'posted') { const a = current(); run(sb.from('portal_entries').update({ announcement_posted: t.checked }).eq('id', a.portal.id), t.checked ? 'Marked as announced' : 'Marked as not announced'); }
    else if (t.dataset.role) run(sb.from('profiles').update({ role: t.value }).eq('id', t.dataset.role), 'Role updated');
    else if (t.dataset.flag) run(sb.from('profiles').update({ [t.dataset.flag]: t.checked }).eq('id', t.dataset.pid), 'Access updated');
  });
  // drag cards between portal columns and prospect columns
  view.addEventListener('dragstart', e => { const c = e.target.closest('[data-drag],[data-pdrag]'); if (c) e.dataTransfer.setData('text/plain', (c.dataset.drag ? 'a:' + c.dataset.drag : 'p:' + c.dataset.pdrag)); });
  view.addEventListener('dragover', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) { e.preventDefault(); col.classList.add('drop-on'); } });
  view.addEventListener('dragleave', e => { const col = e.target.closest('[data-drop],[data-pdrop]'); if (col) col.classList.remove('drop-on'); });
  view.addEventListener('drop', e => {
    const col = e.target.closest('[data-drop],[data-pdrop]'); if (!col) return;
    e.preventDefault(); col.classList.remove('drop-on');
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    if (kind === 'a' && col.dataset.drop) { const a = byId(id); if (a && (a.portal?.stage || 'considering') !== col.dataset.drop) movePortal(a, col.dataset.drop); }
    if (kind === 'p' && col.dataset.pdrop) { const p = PROSPECTS.find(x => x.id === id); if (p && p.stage !== col.dataset.pdrop) run(sb.from('prospects').update({ stage: col.dataset.pdrop }).eq('id', id), p.first_name + ' moved to ' + cap(col.dataset.pdrop)); }
  });
}
document.addEventListener('click', e => { const r = $('results'); if (r && !e.target.closest('.search')) r.style.display = 'none'; const m = $('menu'); if (m && !e.target.closest('.menu')) m.classList.remove('open'); });
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ---------------- quick update: typed note -> update + task + date ---------------- */
let draft = null;
function openLog(prefill) { $('logtext').value = prefill; $('parsed').style.display = 'none'; $('filelog').disabled = true; draft = null; $('logdlg').showModal(); $('logtext').focus(); }
$('closelog').onclick = () => $('logdlg').close();
function whenFrom(s) {
  s = s.toLowerCase();
  if (/\btoday\b/.test(s)) return { n: 0 };
  if (/\btomorrow\b/.test(s)) return { n: 1 };
  const full = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (let i = 0; i < 7; i++) { const w = full[i]; if (new RegExp('\\b(' + w + '|' + w.slice(0, 3) + ')\\b').test(s)) return { n: (i - today().getDay() + 7) % 7 || 7 }; }
  const m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/);
  if (m) { const t = today(); let d = new Date(t.getFullYear(), MON.findIndex(x => x.toLowerCase() === m[1]), +m[2]); if (d < t) d.setFullYear(d.getFullYear() + 1); return { n: Math.round((d - t) / 864e5) }; }
  return null;
}
function teamNames() {
  const out = [];
  Object.values(PEOPLE).forEach(p => {
    const parts = (p.full_name || '').toLowerCase().split(/\s+/).filter(Boolean);
    const alts = [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null];
    if (parts[0] === 'harshit') alts.push('hershey'); if (parts[0] === 'hershey') alts.push('harshit');
    alts.filter(Boolean).forEach(n => out.push([n, p.id]));
  });
  WAITING.forEach(w => {
    [w.full_name, ...(w.aliases || [])].forEach(nm => {
      const parts = nm.toLowerCase().split(/\s+/).filter(Boolean);
      [parts.join(' '), parts[0], parts.length > 1 ? 'mr ' + parts[parts.length - 1] : null, parts.length > 1 ? parts[parts.length - 1] : null]
        .filter(Boolean).forEach(n => { if (!out.some(x => x[0] === n)) out.push([n, 'w:' + w.id]); });
    });
  });
  return out.sort((a, b) => b[0].length - a[0].length);
}
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function readNote() {
  const s = $('logtext').value.trim().replace(/\b(Mr|Ms|Mrs|Dr)\./g, '$1'); if (!s) return;
  const low = s.toLowerCase();
  const a = A.find(x => new RegExp('\\b(' + reEsc(x.first) + '|' + reEsc(x.last) + ')\\b', 'i').test(s));
  const names = teamNames();
  const team = names.map(n => reEsc(n[0])).join('|') || 'zzzz';
  const sentences = s.split(new RegExp('(?<=[.!?])\\s+|[,;]\\s+(?=(?:' + team + ')\\b)', 'i')).map(x => x.trim()).filter(Boolean);
  const verb = /\b(send|cut|call|email|text|post|make|build|set up|schedule|follow up|check|confirm|edit|draft|get|book)\b/i;
  const taskS = sentences.find(x => new RegExp('^(' + team + ')\\b', 'i').test(x)) || sentences.find(x => verb.test(x));
  let who = null;
  if (taskS) { const lead = taskS.match(new RegExp('^(' + team + ')\\b', 'i')) || taskS.match(new RegExp('\\b(' + team + ')\\b', 'i')); if (lead) who = names.find(n => n[0] === lead[1].toLowerCase())?.[1] || null; }
  const updS = sentences.filter(x => x !== taskS).join(' ') || (taskS ? '' : s);
  const cat = /\bportal|entered|enter\b/.test(low) ? 'portal' : /\bvisit|offer|commit/.test(low) ? 'recruiting' : /\bdeal|nil|brand|contract|sponsor|signed with/.test(low) ? 'deal' : /\b(talked|called|spoke|texted|met)\b/.test(low) ? 'contact' : 'general';
  const due = taskS ? whenFrom(taskS) : null;
  const visitDay = /visit/i.test(updS) ? whenFrom(updS) : null;
  const visitSchool = visitDay ? ((updS.match(/\b(?:at|to)\s+([A-Z][\w&]*(?:\s+[A-Z][\w&]*)*)/) || [])[1] || '').replace(/\s*\b(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b.*$/, '').trim() || null : null;
  let title = taskS ? taskS.replace(new RegExp('^(' + team + ')[,:]?\\s*(needs to|should|can you|please|to)?\\s*', 'i'), '').replace(/\s*\b(by|before|on)?\s*(today|tomorrow|(mon|tues|wednes|thurs|fri|satur|sun)day)\.?$/i, '').replace(/[.!]$/, '') : '';
  if (title) title = title[0].toUpperCase() + title.slice(1);
  draft = { raw: $('logtext').value.trim(), a, upd: updS, cat, task: taskS ? { t: title, who, due: due ? due.n : 3, guessed: !due } : null, visit: visitDay && a ? { d: visitDay.n, school: visitSchool } : null };
  $('parsed').innerHTML = `
    <div class="pi"><span>Athlete</span><div>${a ? esc(fullName(a)) : '<span style="color:var(--red)">No athlete found. It will be saved for review.</span>'}</div></div>
    ${updS ? `<div class="pi"><span>Update</span><div>${esc(updS)} <small class="sample">· ${cap(cat)}</small></div></div>` : ''}
    ${draft.task ? `<div class="pi"><span>New task</span><div>${esc(draft.task.t)}<br><small class="sample">${draft.task.who ? 'For ' + esc(pname(draft.task.who)) : '<span style="color:var(--red)">No one named, so you\'ll pick who it\'s for next</span>'} · due ${rel(draft.task.due)}${draft.task.guessed ? ' (no date given, so 3 days out)' : ''}</small></div></div>` : ''}
    ${draft.visit ? `<div class="pi"><span>Key date</span><div>${esc(a.first)}'s visit${draft.visit.school ? ' to ' + esc(draft.visit.school) : ''} on ${rel(draft.visit.d)} goes on Key dates</div></div>` : ''}`;
  $('parsed').style.display = 'block';
  $('filelog').disabled = false;
  $('filelog').textContent = a ? 'File it' : 'Save for review';
}
$('readlog').onclick = readNote;
$('logtext').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) readNote(); });
$('filelog').onclick = async () => {
  if (!draft) return;
  const d = draft; $('filelog').disabled = true;
  try {
    if (!d.a) {
      throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'needs_review' }));
      $('logdlg').close(); await refresh('Saved for review. Add the athlete\'s name to file it.'); return;
    }
    if (d.upd) throwIf(await sb.from('updates').insert({ athlete_id: d.a.id, author_id: me.id, source: 'quick_update', category: d.cat, body: d.upd }));
    if (d.task && d.task.who) throwIf(await sb.from('tasks').insert({ title: d.task.t, athlete_id: d.a.id, ...forCols([d.task.who]), created_by: me.id, due_date: iso(D(d.task.due)), source: 'quick_update' }));
    if (d.visit) throwIf(await sb.from('key_dates').insert({ title: fullName(d.a) + ' visit' + (d.visit.school ? ' · ' + d.visit.school : ''), kind: 'visit', starts_on: iso(D(d.visit.d)), athlete_id: d.a.id }));
    throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'processed', processed_at: new Date().toISOString(), result: { athlete: d.a.id, update: !!d.upd, task: d.task, visit: d.visit } }));
    $('logdlg').close();
    await refresh('Filed for ' + d.a.first + (d.task && d.task.who ? ' · task for ' + pname(d.task.who) : ''));
    if (d.task && !d.task.who) taskForm(d.a.id, null, { title: d.task.t, athlete: d.a.id, due: iso(D(d.task.due)), source: 'quick_update', msg: NEED_FOR });
  } catch (e) { fail(e); $('filelog').disabled = false; }
};

/* ---------------- login ---------------- */
function loginView(mode = 'in', msg = '') {
  me = null;
  root.innerHTML = `<div class="login">
    <section class="brand">
      <a class="logo" href="#" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>arm</span></a>
      <div><p class="kicker"><span class="pulse"></span>legacy arm · athlete relationship management</p><h1>Every athlete. <em>Every move.</em></h1><p>The portal board, recruiting, deals and tasks in one place, with the next move for every player waiting when you log in.</p></div>
      <div class="points"><div><span class="dot" style="background:var(--lime)"></span>portal windows and commitments</div><div><span class="dot" style="background:var(--amber)"></span>visits, offers and film</div><div><span class="dot" style="background:var(--ink)"></span>deals and renewals</div><div><span class="dot" style="background:var(--blue)"></span>who needs a check-in</div></div>
    </section>
    <form id="auth" novalidate>
      <h2>${mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h2>
      ${mode === 'up' ? '<div class="field"><label for="a_first">First name</label><input id="a_first" autocomplete="given-name"></div><div class="field"><label for="a_last">Last name</label><input id="a_last" autocomplete="family-name"></div>' : ''}
      <div class="field"><label for="a_email">Email</label><input id="a_email" type="email" autocomplete="email"></div>
      ${mode !== 'reset' ? `<div class="field"><label for="a_pass">Password</label><div class="password-wrap"><input id="a_pass" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"><button class="password-toggle" type="button" data-password-toggle="a_pass" aria-controls="a_pass" aria-pressed="false">Show</button></div></div>` : ''}
      <p class="err" id="a_err">${esc(msg)}</p>
      <button class="btn go" type="submit">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:14px">
        ${mode === 'in' ? '<button class="link" type="button" data-mode="up">New to the team? Create an account</button><button class="link" type="button" data-mode="reset">Forgot password</button>' : '<button class="link" type="button" data-mode="in">Back to sign in</button>'}
      </div>
    </form></div>`;
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => loginView(b.dataset.mode));
  root.querySelectorAll('[data-password-toggle]').forEach(b => b.onclick = () => {
    const input = $(b.dataset.passwordToggle);
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.textContent = show ? 'Hide' : 'Show';
    b.setAttribute('aria-pressed', String(show));
    input.focus();
  });
  $('auth').onsubmit = async e => {
    e.preventDefault();
    const email = $('a_email').value.trim(), pass = $('a_pass')?.value || '', err = $('a_err');
    const back = location.origin + location.pathname;
    err.style.color = 'var(--red)';
    if (!email) { err.textContent = 'Enter your email.'; return; }
    if (mode === 'reset') { const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); err.style.color = 'var(--green)'; err.textContent = r.error ? r.error.message : 'Check your email for a reset link.'; return; }
    if (pass.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (mode === 'up') {
      const first = $('a_first').value.trim().replace(/\s+/g, ' '), last = $('a_last').value.trim().replace(/\s+/g, ' ');
      if (!first || !last) { err.textContent = 'Enter your first and last name.'; return; }
      const name = first + ' ' + last;
      const r = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name, first_name: first, last_name: last }, emailRedirectTo: back } });
      if (r.error) { err.textContent = r.error.message; return; }
      if (!r.data.session) { err.style.color = 'var(--green)'; err.textContent = 'Check your email to confirm your account, then sign in.'; }
      return;
    }
    const r = await sb.auth.signInWithPassword({ email, password: pass });
    if (r.error) err.textContent = r.error.message === 'Email not confirmed' ? 'Confirm your email first. Check your inbox for the link.' : r.error.message;
  };
}
function newPasswordView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>arm</span></a><div><h1>New <em>password.</em></h1></div><span></span></section>
    <form id="np" novalidate><h2>New password</h2><div class="field"><label for="np_pass">Password</label><div class="password-wrap"><input id="np_pass" type="password" autocomplete="new-password"><button class="password-toggle" type="button" data-password-toggle="np_pass" aria-controls="np_pass" aria-pressed="false">Show</button></div></div><p class="err" id="np_err"></p><button class="btn go" type="submit">Save password</button></form></div>`;
  $('np').onsubmit = async e => {
    e.preventDefault();
    const p = $('np_pass').value; if (p.length < 8) { $('np_err').textContent = 'Use at least 8 characters.'; return; }
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { $('np_err').textContent = r.error.message; return; }
    start(session);
  };
}

/* ---------------- live refresh: teammates' changes show up without a reload ---------------- */
let liveT = null, livePending = false, liveCh = null, lastLoad = 0;
const liveBusy = () => $('formdlg')?.open || $('logdlg')?.open || !!document.activeElement?.matches?.('input,textarea,select,[contenteditable]');
function liveRefresh() {
  clearTimeout(liveT);
  liveT = setTimeout(async () => {
    if (!session || !isStaff()) return;
    if (document.hidden || liveBusy()) { livePending = true; return; }
    livePending = false;
    if (Date.now() - lastLoad < 1200) return; // our own save just reloaded
    const y = scrollY;
    try { await load(); await render(); scrollTo(0, y); } catch (e) { console.warn('live refresh', e); }
  }, 800);
}
function startLive() {
  if (liveCh || !isStaff()) return;
  if (sb.channel) liveCh = sb.channel('arm-live').on('postgres_changes', { event: '*', schema: 'public' }, liveRefresh).subscribe();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { livePending = false; lastLoad = 0; liveRefresh(); } });
  ['formdlg', 'logdlg'].forEach(id => $(id)?.addEventListener('close', () => { if (livePending) liveRefresh(); }));
  document.addEventListener('focusout', () => { if (livePending) liveRefresh(); });
  setInterval(() => { if (!document.hidden) { lastLoad = 0; liveRefresh(); } }, 5 * 60 * 1000); // safety net if the live link drops
}

/* ---------------- start ---------------- */
async function start(s) {
  session = s;
  if (!s) { loginView(); return; }
  root.innerHTML = '<div class="loading">Loading your board…</div>';
  try {
    await load();
    if (!me) { loginView('in', 'Your account is signed in but has no team profile yet. Ask Mr. Malloy to check the Team page.'); return; }
    if (me.role === 'athlete') { location.replace('athlete/'); return; }
    if (me.role === 'pending') { pendingView(); return; }
    if (!isStaff() && me.role !== 'partner') { loginView('in', 'Your account doesn\'t have access yet.'); return; }
    shell(); render(); startLive();
  } catch (e) { root.innerHTML = `<div class="loading">Couldn't load Legacy ARM: ${esc(e.message || e)}</div>`; }
}
let started = false;
sb.auth.onAuthStateChange((event, s) => {
  // Keep this callback synchronous: supabase-js can deadlock on awaits here.
  if (event === 'PASSWORD_RECOVERY') { session = s; setTimeout(newPasswordView, 0); return; }
  if (event === 'SIGNED_OUT') { started = false; session = null; setTimeout(() => loginView(), 0); return; }
  if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') { session = s; return; }
  if (s && !started) { started = true; setTimeout(() => start(s), 0); }
  else if (!s && event === 'INITIAL_SESSION') setTimeout(() => loginView(), 0);
});
