// Legacy Sports Advisors · Athlete CRM
// Plain JavaScript, no build step. Data and logins come from Supabase;
// every table is protected by row-level security on the server.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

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
const toast = msg => { const t = $('toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 2800); };
const fail = (e, what) => { console.error(e); toast((what || 'That didn\'t save') + ': ' + (e.message || e)); };

const STAGES = [
  { k: 'considering', t: 'Considering', c: 'var(--grey)' },
  { k: 'entered', t: 'Entered', c: 'var(--ink)' },
  { k: 'visiting', t: 'Visiting', c: 'var(--amber)' },
  { k: 'committed', t: 'Committed', c: 'var(--lime)' }
];
const stageOf = k => STAGES.find(s => s.k === k) || { k, t: cap(k), c: 'var(--dim)' };
const RSTAGE = { interest: 'Interest', contact: 'Contact', offer: 'Offer', unofficial_visit: 'Unofficial visit', official_visit: 'Official visit', committed: 'Committed', signed: 'Signed', decommitted: 'Decommitted', declined: 'Declined' };
const RCOL = { interest: 'var(--grey)', contact: 'var(--grey)', offer: 'var(--ink)', unofficial_visit: 'var(--amber)', official_visit: 'var(--amber)', committed: 'var(--lime)', signed: 'var(--lime)', decommitted: 'var(--red)', declined: 'var(--dim)' };
const isVisit = s => s === 'official_visit' || s === 'unofficial_visit';
const DKIND = { nil: 'NIL', endorsement: 'Endorsement', appearance: 'Appearance', social: 'Social', merch: 'Merch', camp: 'Camp', other: 'Other' };
const KMAP = { portal_window: 'portal', visit: 'visit', meeting: 'meeting', signing_day: 'portal', deadline: 'portal' };
const KCOL = { portal: 'var(--lime)', visit: 'var(--amber)', deal: 'var(--ink)', meeting: 'var(--blue)', other: 'var(--grey)' };
const SEVC = { urgent: 'var(--red)', warning: 'var(--amber)', info: 'var(--blue)' };
const SRC = { manual: 'Manual', quick_update: 'Quick update', assistant: 'Assistant', system: 'System' };
const dealCol = s => s === 'active' || s === 'signed' ? 'var(--lime)' : s === 'completed' || s === 'lost' ? 'var(--grey)' : 'var(--amber)';

/* ---------------- state ---------------- */
let session = null, me = null;
let PEOPLE = {}, A = [], SCHOOLS = [], TASKS = [], UPDATES = [], KEYDATES = [], ALERTS = [];
let hlevel = 'all', tfilter = 'mine';
const canMoney = () => !!me && (me.role === 'admin' || me.can_view_finances);
const canPrivate = () => !!me && (me.role === 'admin' || me.can_view_private);
const isAdmin = () => !!me && me.role === 'admin';
const byId = id => A.find(a => a.id === id);
const fullName = a => a.first + ' ' + a.last;
const pname = id => PEOPLE[id]?.name || 'Unassigned';

/* ---------------- data ---------------- */
async function load() {
  const uid = session.user.id;
  const q = (p) => p.then(r => { if (r.error) throw r.error; return r.data; });
  const [profiles, schools, athletes, portal, recruiting, contacts, updates, tasks, keydates, alerts] = await Promise.all([
    q(sb.from('profiles').select('*').order('created_at')),
    q(sb.from('schools').select('id,name,kind')),
    q(sb.from('athletes').select('*').order('last_name')),
    q(sb.from('portal_entries').select('*').order('created_at', { ascending: false })),
    q(sb.from('recruiting').select('*')),
    q(sb.from('contacts').select('*')),
    q(sb.from('updates').select('*').order('created_at', { ascending: false }).limit(300)),
    q(sb.from('tasks').select('*')),
    q(sb.from('key_dates').select('*')),
    q(sb.from('alerts').select('*').is('dismissed_at', null).order('created_at', { ascending: false }).limit(100))
  ]);
  me = profiles.find(p => p.id === uid) || null;
  const deals = canMoney() ? await q(sb.from('deals').select('*')) : await q(sb.rpc('deals_overview'));
  PEOPLE = {};
  profiles.forEach(p => {
    const first = (p.full_name || p.email || '?').split(/\s+/)[0];
    const parts = (p.full_name || '').split(/\s+/).filter(Boolean);
    PEOPLE[p.id] = { ...p, name: first, ini: (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : first.slice(0, 2)).toUpperCase() };
  });
  SCHOOLS = schools;
  const sName = id => schools.find(s => s.id === id)?.name || '';
  const now = Date.now();
  A = athletes.map(a => {
    const p = portal.find(x => x.athlete_id === a.id);
    return {
      id: a.id, first: a.first_name, last: a.last_name, pos: a.position || '', raw: a,
      lvl: a.level === 'high_school' ? 'hs' : a.level, school: sName(a.current_school_id), elig: a.eligibility_left, cls: a.grad_year,
      ht: ht(a.height_inches), wt: a.weight_lbs, num: a.jersey_number || '', home: a.hometown || '', agent: a.primary_agent_id,
      contact: a.last_contacted_at ? -Math.floor((now - new Date(a.last_contacted_at)) / 864e5) : null, every: a.contact_every_days || 14,
      minor: a.is_minor, sample: a.is_sample,
      portal: p ? { id: p.id, stage: p.stage, entered: offset(p.entered_on), committed: sName(p.committed_school_id), posted: p.announcement_posted } : null,
      schools: recruiting.filter(r => r.athlete_id === a.id).map(r => ({ id: r.id, n: sName(r.school_id), s: r.stage, d: offset(r.visit_date), coach: r.coach_name || '', fit: r.fit_score })),
      deals: deals.filter(d => d.athlete_id === a.id).map(d => ({ id: d.id, b: d.brand, k: DKIND[d.kind] || d.kind, s: d.stage, v: d.value_cents != null ? d.value_cents / 100 : null, end: offset(d.end_date) })),
      contacts: contacts.filter(c => c.athlete_id === a.id).map(c => ({ n: c.name, r: c.relationship || '', p: c.phone || c.email || '' }))
    };
  });
  TASKS = tasks.map(t => ({ id: t.id, t: t.title, a: t.athlete_id, who: t.assigned_to, due: offset(t.due_date), pri: t.priority, done: t.stage === 'done' }));
  UPDATES = updates.map(u => ({ a: u.athlete_id, who: u.author_id, src: SRC[u.source] || u.source, text: u.body, at: u.created_at, cat: u.category, h: Math.max(0, Math.floor((now - new Date(u.created_at)) / 36e5)) }));
  KEYDATES = keydates.map(k => ({ id: k.id, t: k.title, k: KMAP[k.kind] || 'other', kind: k.kind, d: offset(k.starts_on), end: offset(k.ends_on), a: k.athlete_id }));
  if (canMoney()) A.forEach(a => a.deals.filter(d => (d.s === 'active' || d.s === 'signed') && d.end != null).forEach(d =>
    KEYDATES.push({ t: d.b + ' deal ends · ' + fullName(a), k: 'deal', d: d.end, a: a.id })));
  ALERTS = alerts;
}
async function refresh(msg) { try { await load(); render(); if (msg) toast(msg); } catch (e) { fail(e, 'Couldn\'t load'); } }
async function run(p, msg) { const r = await p; if (r.error) { fail(r.error); return false; } await refresh(msg); return true; }

/* ---------------- alerts (server alerts + live window check) ---------------- */
function alerts() {
  const out = [];
  const win = KEYDATES.filter(k => k.kind === 'portal_window' && k.d != null && k.d >= 0).sort((a, b) => a.d - b.d)[0];
  const deciding = A.filter(a => a.lvl === 'college' && a.portal?.stage === 'considering');
  if (win && win.d > 0 && deciding.length) out.push({ c: 'var(--red)', p: 'The portal window opens in ' + win.d + ' days and ' + deciding.length + ' still ' + (deciding.length > 1 ? 'aren\'t' : 'isn\'t') + ' decided: ' + deciding.map(a => a.first).join(', ') + '.', s: 'Decide on entry before ' + fmt(win.d), go: '#portal' });
  TASKS.filter(t => !t.done && t.due != null && t.due < 0 && t.who === me.id).forEach(t =>
    out.push({ c: 'var(--red)', p: 'Overdue: ' + t.t, s: 'Was due ' + fmt(t.due), go: '#tasks' }));
  ALERTS.filter(x => x.kind !== 'task_overdue').forEach(x => {
    const m = /^\/athletes\/([0-9a-f-]{36})/.exec(x.link_path || '');
    const go = m ? '#a-' + m[1] : x.link_path === '/tasks' ? '#tasks' : x.link_path === '/calendar' ? '#calendar' : '#desk';
    out.push({ id: x.id, c: SEVC[x.severity] || 'var(--blue)', p: x.message, s: x.user_id ? 'For you' : 'Team', go });
  });
  return out;
}

/* ---------------- small renderers ---------------- */
const st = (c, t, ring) => `<span class="st"><span class="dot${ring ? ' ring' : ''}" style="background:${c}"></span>${esc(t)}</span>`;
const stage = k => { const s = stageOf(k); return st(s.c, s.t, s.k === 'considering'); };
const ini = p => p && PEOPLE[p] ? `<span class="ini" title="${esc(PEOPLE[p].full_name)}">${esc(PEOPLE[p].ini)}</span>` : '<span class="ini" title="Unassigned">–</span>';
const contactTxt = a => a.contact == null ? 'Never' : (-a.contact === 0 ? 'Today' : -a.contact + 'd ago');
const quiet = a => a.contact == null || -a.contact >= a.every;
const yrs = n => n + ' yr' + (n === 1 ? '' : 's');
function taskRow(t, showA = true) {
  const a = byId(t.a), late = !t.done && t.due != null && t.due < 0;
  return `<div class="row${t.done ? ' done' : ''}">
    <input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark done: ${esc(t.t)}">
    <div><p>${esc(t.t)}</p><small>${esc(pname(t.who).toLowerCase())}${showA && a ? ' · ' + esc(fullName(a).toLowerCase()) : ''}${t.pri === 'high' || t.pri === 'urgent' ? ' · <span style="color:var(--red)">' + t.pri + '</span>' : ''}</small></div>
    <span class="due${late ? ' late' : ''}">${t.done ? 'done' : rel(t.due).toLowerCase()}</span></div>`;
}
const alertRow = x => `<div class="row"><span class="dot" style="background:${x.c}"></span><div><p><a href="${x.go}">${esc(x.p)}</a></p><small>${esc(x.s)}</small></div>${x.id ? `<button class="x" type="button" data-dismiss="${x.id}" aria-label="Dismiss">×</button>` : '<span></span>'}</div>`;
const lockIcon = () => '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const CATC = { portal: 'var(--lime)', recruiting: 'var(--amber)', deal: 'var(--ink)', contact: 'var(--blue)' };
const stamp = at => { const d = new Date(at), t = today(); return d >= t ? String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : MON[d.getMonth()].toLowerCase() + ' ' + d.getDate(); };
const logRow = (u, showA = true) => { const a = byId(u.a); return `<div class="logrow"><time>${stamp(u.at)}</time><span class="dot" style="background:${CATC[u.cat] || 'var(--grey)'}"></span><p>${showA && a ? `<a href="#a-${a.id}"><b>${esc(fullName(a))}</b></a> ` : ''}${esc(u.text)}<small>${esc((u.who ? pname(u.who) : 'legacy').toLowerCase())} · ${esc(u.src.toLowerCase())}</small></p></div>`; };
const logBox = (list, title, showA = true) => `<section class="log"><header><span class="mono"><span class="pulse"></span>${title}</span><span class="mono">${pl(list.length, 'event')}</span></header>${list.map(u => logRow(u, showA)).join('') || '<div class="logrow"><time></time><span></span><p>Nothing logged yet.</p></div>'}</section>`;
const section = (title, right, body) => `<section class="sec"><div class="sech"><h2>${title}</h2><span class="mono">${right || ''}</span></div>${body}</section>`;
const empty = msg => `<div class="empty">${msg}</div>`;
const nextWindow = () => KEYDATES.filter(k => k.kind === 'portal_window' && (k.end ?? k.d) != null && (k.end ?? k.d) >= 0).sort((a, b) => a.d - b.d)[0];

/* ---------------- next moves: what each athlete needs next ---------------- */
function moves(a) {
  const out = [], win = nextWindow(), F = a.first;
  const p = a.portal;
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
  if (a.lvl === 'college' && ['entered', 'visiting'].includes(p?.stage) && a.schools.length < 2)
    out.push({ c: 'var(--grey)', p: 'Build ' + F + '\'s school list with ProgramFit', s: a.schools.length + ' schools in play', due: 2 });
  if (a.lvl === 'hs' && a.schools.filter(x => x.s === 'offer').length >= 3 && !a.schools.some(x => isVisit(x.s)))
    out.push({ c: 'var(--grey)', p: 'Plan visits with ' + F + '\'s family', s: a.schools.filter(x => x.s === 'offer').length + ' offers, no visits', due: 5 });
  if (a.minor && !a.contacts.some(c => /mother|father|guardian|parent/i.test(c.r)))
    out.push({ c: 'var(--grey)', p: 'Add a parent or guardian contact for ' + F, s: 'minor', due: 1 });
  const open = TASKS.filter(t => !t.done && t.a === a.id).map(t => t.t.toLowerCase());
  return out.filter(m => !open.includes(m.p.toLowerCase())).map(m => ({ ...m, a: a.id }));
}
const allMoves = () => A.flatMap(moves).sort((x, y) => x.due - y.due);
const moveRow = (m, i) => `<div class="move"><span class="dot" style="background:${m.c}"></span><div><p>${esc(m.p)}</p><small>${esc(m.s)} · do by ${esc(rel(m.due).toLowerCase())}</small></div><button class="btn sm" type="button" data-move="${i}">Make task</button></div>`;
let MOVES = [];
const movesList = (list, n) => { const base = MOVES.length; MOVES = MOVES.concat(list.slice(0, n)); return list.slice(0, n).map((m, i) => moveRow(m, base + i)).join('') || empty('Nothing to suggest right now.'); };

/* ---------------- views ---------------- */
function vDesk() {
  const win = nextWindow(), al = alerts();
  const college = A.filter(a => a.lvl === 'college');
  const inPortal = college.filter(a => ['entered', 'visiting'].includes(a.portal?.stage)).length;
  const deciding = college.filter(a => a.portal?.stage === 'considering').length;
  const visits = KEYDATES.filter(k => k.k === 'visit' && k.d != null && k.d >= 0 && k.d <= 7).length;
  const q = A.filter(quiet).length;
  const myT = TASKS.filter(t => t.who === me.id && !t.done).sort((a, b) => (a.due ?? 999) - (b.due ?? 999));
  const late = myT.filter(t => t.due != null && t.due < 0).length;
  const live = A.flatMap(a => a.deals).filter(d => (d.s === 'active' || d.s === 'signed') && d.v != null).reduce((n, d) => n + d.v, 0);
  const d = today();
  let head = `Morning, <em>${esc(PEOPLE[me.id].name)}.</em>`;
  if (win && win.d > 0) head = `The portal opens <em>in ${pl(win.d, 'day')}.</em>`;
  else if (win && win.end != null) head = `The window closes <em>in ${pl(win.end, 'day')}.</em>`;
  else if (late) head = `${pl(late, 'task')} ${late === 1 ? 'is' : 'are'} <em>overdue.</em>`;
  const bits = [deciding ? pl(deciding, 'athlete') + ' still deciding' : '', visits ? pl(visits, 'visit') + ' this week' : '', q ? pl(q, 'athlete') + ' waiting on a check-in' : ''].filter(Boolean);
  const subline = bits.length ? cap(bits.length > 1 ? bits.slice(0, -1).join(', ') + ' and ' + bits[bits.length - 1] : bits[0]) + '.' : 'Everything is on track.';
  MOVES = [];
  const mv = allMoves();
  return `<section class="hero">
    <div>
      <p class="kicker"><span class="pulse"></span>${WK[d.getDay()].toLowerCase()} · ${MON[d.getMonth()].toLowerCase()} ${d.getDate()} · your desk</p>
      <h1>${head}</h1>
      <p class="sub">${esc(subline)}</p>
      <div class="acts"><button class="btn go" type="button" data-act="quick">Quick update</button><a class="btn" href="#portal">Open the portal board</a></div>
    </div>
    <div class="stats">
      <div class="stat hot"><b>${inPortal}</b><span>in the portal now</span></div>
      <div class="stat"><b>${visits}</b><span>visits in the next 7 days</span></div>
      <div class="stat${q ? ' bad' : ''}"><b>${q}</b><span>need a check-in</span></div>
      ${canMoney() ? `<div class="stat"><b>${live >= 1000 ? '$' + (live / 1000).toFixed(live >= 10000 ? 0 : 1) + 'K' : money(live)}</b><span>live deal value</span></div>` : `<div class="stat${late ? ' bad' : ''}"><b>${late}</b><span>of your tasks overdue</span></div>`}
    </div>
  </section>
  <div class="grid2">
    <div class="stack">
      ${section('Suggested moves', mv.length + ' open', movesList(mv, 7))}
      ${section('Needs attention', al.length ? pl(al.length, 'alert') : '', al.slice(0, 8).map(alertRow).join('') || empty('Nothing needs you right now.'))}
    </div>
    <div class="stack">
      ${logBox(UPDATES.slice(0, 9), 'live log')}
      ${section('Your tasks', '<a href="#tasks">all tasks →</a>', myT.slice(0, 8).map(t => taskRow(t)).join('') || empty('You\'re all caught up.'))}
    </div>
  </div>`;
}

function vPortal() {
  const win = nextWindow();
  const college = A.filter(a => a.lvl === 'college');
  let block = `<div class="window"><div class="lab">No portal window dates yet. <a href="#calendar" style="text-decoration:underline">Add the official dates</a> to start the countdown.</div></div>`;
  if (win) {
    const open = win.d <= 0, n = open ? win.end : win.d;
    const pct = open ? Math.max(3, Math.min(100, (-win.d) / Math.max(1, win.end - win.d) * 100)) : Math.max(3, Math.min(100, 100 - win.d / 45 * 100));
    block = `<div class="window"><b>${n}<small>${n === 1 ? 'day' : 'days'}</small></b><div><div class="lab">${open ? 'left in the window · closes ' + fmt(win.end) : 'until the window opens ' + fmt(win.d) + (win.end != null ? ' · closes ' + fmt(win.end) : '')}</div><div class="bar"><i style="width:${pct}%"></i></div></div></div>`;
  }
  const cols = STAGES.map(s => {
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
        return `<a class="card" href="#a-${a.id}" draggable="true" data-drag="${a.id}">
          <div class="nm">${esc(fullName(a))}</div>
          <div class="meta">${esc([a.pos.toLowerCase(), sub.toLowerCase(), a.elig != null ? yrs(a.elig) + ' left' : ''].filter(Boolean).join(' · '))}</div>
          ${a.schools.length && s.k !== 'committed' ? `<div class="schools">${a.schools.slice(0, 3).map(x => `<span class="tag${isVisit(x.s) ? ' amber' : x.s === 'offer' ? '' : ''}">${esc(x.n)}</span>`).join('')}</div>` : ''}
          <div class="foot">${flag}${ini(a.agent)}</div></a>`;
      }).join('') || '<div class="empty">Drop a player here</div>'}
    </section>`;
  }).join('');
  MOVES = [];
  const mv = college.flatMap(moves).sort((x, y) => x.due - y.due);
  return `<div class="head"><div><p class="kicker">transfer portal · ${college.length} college athletes</p><h1>Portal <em>board.</em></h1></div><button class="btn" type="button" data-act="add-athlete">Add athlete</button></div>
  ${block}
  <div class="layout"><div class="board">${cols}</div>
    <div class="stack">${section('Portal moves', mv.length + ' open', movesList(mv, 6))}${section('Needs attention', '', alerts().filter(x => /portal|commit|visit/i.test(x.p)).slice(0, 5).map(alertRow).join('') || empty('Nothing urgent.'))}</div>
  </div>`;
}

function vAthletes() {
  const list = A.filter(a => hlevel === 'all' || a.lvl === hlevel);
  const chips = [['all', 'Everyone'], ['college', 'College'], ['hs', 'High school'], ['pro', 'Pro']].map(([k, t]) =>
    `<button class="chip${hlevel === k ? ' on' : ''}" data-lvl="${k}" type="button">${t}</button>`).join('');
  return `<div class="head"><div><p class="kicker">${pl(A.length, 'athlete')} · ${A.filter(a => a.lvl === 'college').length} college · ${A.filter(a => a.lvl === 'hs').length} high school</p><h1>The <em>roster.</em></h1></div><button class="btn" type="button" data-act="add-athlete">Add athlete</button></div>
  <div class="chips">${chips}</div>
  ${list.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>athlete</th><th>level</th><th>school</th><th>status</th><th>last contact</th><th>agent</th></tr></thead><tbody>
  ${list.map(a => {
    const top = a.schools.find(x => x.s === 'committed' || x.s === 'signed');
    const offers = a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit'].includes(x.s)).length;
    const status = a.lvl === 'college' ? stage(a.portal?.stage || 'considering') : top ? st('var(--lime)', 'Committed · ' + top.n) : a.lvl === 'hs' ? st('var(--ink)', pl(offers, 'offer')) : '';
    return `<tr class="go" data-go="#a-${a.id}"><td><div class="nm">${esc(fullName(a))}</div><span class="mono">${esc(a.pos.toLowerCase())}${a.num ? ' · #' + esc(a.num) : ''}</span></td>
      <td>${a.lvl === 'hs' ? 'HS' + (a.cls ? ' · ' + a.cls : '') : a.lvl === 'pro' ? 'Pro' : 'College' + (a.elig != null ? ' · ' + yrs(a.elig) : '')}</td><td>${esc(a.school)}</td><td>${status}</td>
      <td style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</td><td>${esc(pname(a.agent))}</td></tr>`;
  }).join('')}</tbody></table></div>` : empty('No athletes yet. Add your first one.')}`;
}

const schoolTable = a => a.schools.length ? `<div class="scroll"><table><thead><tr><th>school</th><th>stage</th><th>date</th><th>contact</th><th>fit</th></tr></thead><tbody>${a.schools.map(x => `<tr><td>${esc(x.n)}</td><td>${st(RCOL[x.s] || 'var(--grey)', RSTAGE[x.s] || x.s)}</td><td class="mono">${x.d == null ? '' : fmt(x.d).toLowerCase()}</td><td style="color:var(--mute)">${esc(x.coach)}</td><td class="mono">${x.fit ?? ''}</td></tr>`).join('')}</tbody></table></div>` : empty('No schools yet. Run ProgramFit to build a list.');

function vRecruiting() {
  const hs = A.filter(a => a.lvl === 'hs');
  const offers = hs.reduce((n, a) => n + a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit', 'committed', 'signed'].includes(x.s)).length, 0);
  return `<div class="head"><div><p class="kicker">${pl(hs.length, 'prospect')} · ${pl(offers, 'offer')} between them</p><h1>High school <em>recruiting.</em></h1></div><button class="btn" type="button" data-act="add-athlete">Add prospect</button></div>
  <div class="stack">${hs.map(a => section(`<a href="#a-${a.id}">${esc(fullName(a))}</a>`, esc([a.pos.toLowerCase(), a.cls ? 'class of ' + a.cls : '', a.school.toLowerCase()].filter(Boolean).join(' · ')), schoolTable(a))).join('') || empty('No high school prospects yet.')}</div>`;
}

function vDeals() {
  const all = A.flatMap(a => a.deals.map(d => ({ ...d, a })));
  const live = all.filter(d => d.s === 'active' || d.s === 'signed');
  const pipe = all.filter(d => d.s === 'negotiating' || d.s === 'lead');
  const ending = live.filter(d => d.end != null && d.end >= 0 && d.end <= 30);
  const sum = l => l.reduce((n, d) => n + (d.v || 0), 0);
  const m = canMoney();
  return `<div class="head"><div><p class="kicker">${pl(live.length, 'live deal')} · ${pipe.length} in negotiation · ${ending.length} ending in 30 days</p><h1>Deals & <em>business.</em></h1></div>${m ? '<button class="btn" type="button" data-act="add-deal">Add deal</button>' : ''}</div>
  ${m ? `<div class="stats" style="grid-template-columns:repeat(4,minmax(0,1fr));margin-bottom:40px">
    <div class="stat hot"><b>${money(sum(live))}</b><span>live deal value</span></div>
    <div class="stat"><b>${money(sum(pipe))}</b><span>in negotiation</span></div>
    <div class="stat"><b>${ending.length}</b><span>ending in 30 days</span></div>
    <div class="stat"><b>${new Set(live.map(d => d.a.id)).size}</b><span>athletes with a deal</span></div></div>`
    : `<div class="lock" style="margin-bottom:20px">${lockIcon()}Deal amounts are hidden for your role. You can still see every brand, stage and end date.</div>`}
  ${all.length ? `<div class="scroll"><table class="stacked"><thead><tr><th>brand</th><th>athlete</th><th>type</th><th>stage</th><th>ends</th><th>value</th></tr></thead><tbody>
  ${all.sort((x, y) => (x.end ?? 999) - (y.end ?? 999)).map(d => `<tr class="go" data-go="#a-${d.a.id}"><td><div class="nm">${esc(d.b)}</div></td><td>${esc(fullName(d.a))}</td><td>${esc(d.k)}</td>
    <td>${st(dealCol(d.s), cap(d.s))}</td>
    <td class="mono" style="color:${d.end != null && d.end >= 0 && d.end <= 30 && d.s !== 'completed' ? 'var(--amber)' : 'inherit'}">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td>
    <td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : m ? '' : '<span class="mono">hidden</span>'}</td></tr>`).join('')}
  </tbody></table></div>` : empty('No deals yet.')}`;
}

function vTasks() {
  const people = Object.values(PEOPLE);
  const chips = [['mine', 'Mine'], ['all', 'Everyone'], ...people.map(p => [p.id, p.name]), ['done', 'Done']].map(([k, t]) =>
    `<button class="chip${tfilter === k ? ' on' : ''}" data-tf="${esc(k)}" type="button">${esc(t)}</button>`).join('');
  let list = TASKS.filter(t => tfilter === 'done' ? t.done : !t.done);
  if (tfilter === 'mine') list = list.filter(t => t.who === me.id);
  else if (PEOPLE[tfilter]) list = list.filter(t => t.who === tfilter);
  const groups = [['Overdue', list.filter(t => !t.done && t.due != null && t.due < 0)], ['Today', list.filter(t => !t.done && t.due === 0)], ['This week', list.filter(t => !t.done && t.due > 0 && t.due <= 7)], ['Later', list.filter(t => !t.done && (t.due == null || t.due > 7))], ['Finished', list.filter(t => t.done)]].filter(g => g[1].length);
  const open = TASKS.filter(t => !t.done), late = open.filter(t => t.due != null && t.due < 0).length;
  return `<div class="head"><div><p class="kicker">${open.length} open across the team · <span style="color:${late ? 'var(--red)' : 'inherit'}">${late} overdue</span></p><h1>Tasks.</h1></div><button class="btn" type="button" data-act="add-task">New task</button></div>
  <div class="chips">${chips}</div>
  <div class="stack">${groups.map(([g, l]) => section(g === 'Overdue' ? '<span style="color:var(--red)">Overdue</span>' : g, l.length, l.sort((a, b) => (a.due ?? 999) - (b.due ?? 999)).map(t => taskRow(t)).join(''))).join('') || empty('No tasks here.')}</div>`;
}

function vCalendar() {
  const ev = KEYDATES.filter(k => k.d != null && k.d >= 0).sort((a, b) => a.d - b.d);
  const days = [...new Set(ev.map(e => e.d))];
  return `<div class="head"><div><p class="kicker">portal windows · visits · deal end dates · meetings</p><h1>Key <em>dates.</em></h1></div><button class="btn" type="button" data-act="add-date">Add date</button></div>
  <p class="mono" style="margin:-12px 0 18px">add the official ncaa portal windows and signing days once they're confirmed.</p>
  ${days.length ? `<section class="cal">${days.map(d => `<div class="day"><div class="date"><b>${D(d).getDate()}</b><span>${WK[D(d).getDay()].toLowerCase()} · ${MON[D(d).getMonth()].toLowerCase()} · ${d === 0 ? 'today' : 'in ' + pl(d, 'day')}</span></div><div>
    ${ev.filter(e => e.d === d).map(e => `<div class="ev"><span class="dot" style="background:${KCOL[e.k]}"></span><span>${e.a ? `<a href="#a-${e.a}">${esc(e.t)}</a>` : esc(e.t)}</span></div>`).join('')}
  </div></div>`).join('')}</section>` : empty('No upcoming dates.')}`;
}

function vTeam() {
  const people = Object.values(PEOPLE), ad = isAdmin(), sample = A.some(a => a.sample);
  return `<div class="head"><div><p class="kicker">${pl(people.length, 'person', 'people')} · new people sign up on the login page and start as interns</p><h1>The <em>team.</em></h1></div>${ad && sample ? '<button class="btn" type="button" data-act="clear-sample">Clear sample data</button>' : ''}</div>
  <div class="scroll"><table class="stacked"><thead><tr><th>name</th><th>email</th><th>role</th><th>sees deal amounts</th><th>sees private details</th></tr></thead><tbody>
  ${people.map(p => `<tr><td><div class="nm">${esc(p.full_name)}${p.id === me.id ? ' <span class="mono">you</span>' : ''}</div></td><td style="color:var(--mute)">${esc(p.email)}</td>
    <td>${ad ? `<select data-role="${p.id}" aria-label="Role for ${esc(p.full_name)}">${['admin', 'agent', 'intern'].map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${cap(r)}</option>`).join('')}</select>` : cap(p.role)}</td>
    <td>${ad ? `<input type="checkbox" style="width:18px;height:18px;accent-color:var(--lime)" data-flag="can_view_finances" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_finances ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Deal amounts">` : (p.role === 'admin' || p.can_view_finances ? 'Yes' : 'No')}</td>
    <td>${ad ? `<input type="checkbox" style="width:18px;height:18px;accent-color:var(--lime)" data-flag="can_view_private" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_private ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Private details">` : (p.role === 'admin' || p.can_view_private ? 'Yes' : 'No')}</td></tr>`).join('')}
  </tbody></table></div>
  ${!ad ? '<p class="mono">only an admin can change roles and access.</p>' : ''}`;
}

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
    nodes.push(n(top ? 'now' : 'next', 'commit', top ? top.n : 'Undecided', top ? 'committed' : '', top ? 'var(--lime)' : 'ring'));
  }
  return `<div class="flow">${nodes.map((x, i) => (i ? `<span class="wire${/node next/.test(x) ? ' dash' : ''}"></span>` : '') + x).join('')}</div>`;
}

async function vAthlete(a) {
  const m = canMoney();
  const tasks = TASKS.filter(t => t.a === a.id && !t.done);
  const ups = UPDATES.filter(u => u.a === a.id);
  let priv = null;
  if (canPrivate()) { const r = await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle(); priv = r.data || {}; }
  const pv = priv ? [['Date of birth', priv.date_of_birth], ['Phone', priv.phone], ['Email', priv.email], ['Address', priv.home_address], ['Guardian', priv.guardian_name], ['Guardian phone', priv.guardian_phone], ['GPA', priv.gpa]].filter(x => x[1]) : [];
  const s = a.lvl === 'college' ? stageOf(a.portal?.stage || 'considering') : null;
  MOVES = [];
  return `<a class="back" href="${a.lvl === 'hs' ? '#recruiting' : '#portal'}">← ${a.lvl === 'hs' ? 'recruiting' : 'portal board'}</a>
  <section class="ahead">${a.num ? `<span class="num" aria-hidden="true">${esc(a.num)}</span>` : ''}
    <div><p class="kicker">${esc([a.lvl === 'hs' ? 'high school' : a.lvl, a.pos.toLowerCase(), a.num ? '#' + a.num : ''].filter(Boolean).join(' · '))}${a.minor ? ' · <span style="color:var(--amber)">minor</span>' : ''}</p>
      <h1>${esc(a.first)} <em>${esc(a.last)}</em></h1>
      <div class="facts">
        <div>${a.lvl === 'hs' ? 'high school' : 'school'}<b>${esc(a.school) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'class' : 'eligibility'}<b>${a.lvl === 'hs' ? (a.cls || '–') : a.elig != null ? yrs(a.elig) + ' left' : '–'}</b></div>
        ${a.ht ? `<div>size<b>${esc(a.ht)}${a.wt ? ', ' + a.wt : ''}</b></div>` : ''}
        ${a.home ? `<div>hometown<b>${esc(a.home)}</b></div>` : ''}
        <div>agent<b>${esc(pname(a.agent))}</b></div>
        <div>last contact<b style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</b></div>
        ${s ? `<div>portal<b>${stage(s.k)}</b></div>` : ''}
      </div></div>
    <div class="acts"><button class="btn go" type="button" data-act="add-update">Add update</button><button class="btn" type="button" data-act="log-contact">Log a check-in</button><button class="btn" type="button" data-act="add-task-a">Add task</button><button class="btn" type="button" data-act="edit-athlete">Edit</button></div>
  </section>
  ${section(a.lvl === 'hs' ? 'Recruiting <em>journey</em>' : 'Portal <em>journey</em>', s ? `<label for="move">move to </label><select id="move" style="min-height:32px;padding:2px 8px;font-size:13px">${STAGES.map(x => `<option value="${x.k}"${x.k === s.k ? ' selected' : ''}>${x.t}</option>`).join('')}</select>${s.k === 'committed' ? ` <label class="st" style="margin-left:10px;font-size:13px"><input type="checkbox" id="posted" ${a.portal?.posted ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--lime)"> announced</label>` : ''}` : '', journey(a))}
  <div class="grid2" style="margin-top:36px">
    <div class="stack">
      ${section('Next <em>moves</em>', '', movesList(moves(a), 8))}
      ${section(a.lvl === 'hs' ? 'Offers & visits' : 'Schools in play', '<button class="btn sm" type="button" data-act="add-school">Add school</button>', schoolTable(a))}
      ${section('Deals & business', m ? '<button class="btn sm" type="button" data-act="add-deal-a">Add deal</button>' : a.deals.length,
        (a.deals.length ? `<div class="scroll"><table><thead><tr><th>brand</th><th>type</th><th>stage</th><th>ends</th><th>value</th></tr></thead><tbody>${a.deals.map(d => `<tr><td><div class="nm">${esc(d.b)}</div></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td class="mono">${d.end == null ? '' : fmt(d.end).toLowerCase()}</td><td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : m ? '' : '<span class="mono">hidden</span>'}</td></tr>`).join('')}</tbody></table></div>` : empty('No deals yet.')) + (!m && a.deals.length ? `<div class="lock">${lockIcon()}Amounts are hidden for your role.</div>` : ''))}
    </div>
    <div class="stack">
      ${logBox(ups.slice(0, 12), 'activity · ' + a.first.toLowerCase(), false)}
      ${section('Open tasks', tasks.length, tasks.map(t => taskRow(t, false)).join('') || empty('Nothing open.'))}
      ${section('Contacts', '<button class="btn sm" type="button" data-act="add-contact">Add</button>', a.contacts.map(c => `<div class="kv"><span>${esc(c.n)} <span class="mono">· ${esc(c.r.toLowerCase())}</span></span><span>${esc(c.p)}</span></div>`).join('') || empty('No contacts yet.'))}
      ${section('Private details', priv ? '<button class="btn sm" type="button" data-act="edit-private">Edit</button>' : '', priv ? (pv.map(([k, v]) => `<div class="kv"><span>${k}</span><span>${esc(v)}</span></div>`).join('') || empty('Nothing saved yet.')) : `<div class="lock">${lockIcon()}Hidden for your role.</div>`)}
      ${a.sample ? '<p class="mono" style="margin:0">sample athlete · an admin can clear sample data on the team page</p>' : ''}
    </div>
  </div>`;
}

/* ---------------- shell + router ---------------- */
const NAV = [['desk', 'Desk'], ['portal', 'Portal'], ['athletes', 'Roster'], ['recruiting', 'Recruiting'], ['deals', 'Deals'], ['tasks', 'Tasks'], ['calendar', 'Dates'], ['team', 'Team']];
const MARK = '<svg width="26" height="26" viewBox="0 0 30 30" aria-hidden="true"><path d="M4 3h7v17h12l-3 7H4z" fill="#fff"/><path d="M15 3h11l-4 9h-7z" fill="#c8ff3d"/></svg>';
function shell() {
  root.innerHTML = `<header class="top">
    <a class="logo" href="#desk" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>crm</span></a>
    <nav id="nav"></nav>
    <div class="right">
      <span class="live" title="Alerts refresh every hour"><span class="pulse"></span>${/[?&]demo/.test(location.search) ? 'demo · fake data' : 'alerts live'}</span>
      <div class="search">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input id="q" type="search" placeholder="Search athletes, schools, brands" autocomplete="off" aria-label="Search">
        <div class="results" id="results"></div>
      </div>
      <button class="btn go" id="openlog" type="button"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Quick update</span></button>
      <button class="avatar-btn" id="avatar" type="button" aria-label="Account">${esc(PEOPLE[me.id].ini)}</button>
    </div>
    <div class="menu" id="menu"><div class="who"><b>${esc(me.full_name)}</b><span class="mono">${esc(me.role)} · ${esc(me.email || '')}</span></div><button type="button" id="signout">Sign out</button></div>
  </header>
  <main class="view" id="view"></main>`;
  $('signout').onclick = async () => { await sb.auth.signOut(); };
  $('openlog').onclick = () => openLog('');
  $('avatar').onclick = e => { e.stopPropagation(); $('menu').classList.toggle('open'); };
  const q = $('q'), res = $('results');
  q.oninput = () => {
    const s = q.value.trim().toLowerCase();
    if (!s) { res.style.display = 'none'; return; }
    const hits = A.filter(a => (fullName(a) + ' ' + a.school + ' ' + a.pos + ' ' + a.schools.map(x => x.n).join(' ') + ' ' + a.deals.map(d => d.b).join(' ')).toLowerCase().includes(s)).slice(0, 6);
    res.innerHTML = hits.map(a => `<a href="#a-${a.id}"><b>${esc(fullName(a))}</b><span>${esc(a.pos.toLowerCase())} · ${esc(a.school.toLowerCase())}</span></a>`).join('') || '<div class="empty" style="padding:12px 14px">No matches</div>';
    res.style.display = 'block';
  };
  res.onclick = () => { res.style.display = 'none'; q.value = ''; };
  bindView($('view'));
}
let renderSeq = 0;
async function render() {
  if (!me) return;
  if (!$('view')) shell();
  const h = (location.hash || '#desk').slice(1);
  const a = h.startsWith('a-') ? byId(h.slice(2)) : null;
  const route = a ? (a.lvl === 'hs' ? 'recruiting' : a.lvl === 'pro' ? 'athletes' : 'portal') : (NAV.some(n => n[0] === h) ? h : 'desk');
  const badge = { portal: A.filter(x => x.lvl === 'college' && ['entered', 'visiting'].includes(x.portal?.stage)).length, tasks: TASKS.filter(t => t.who === me.id && !t.done).length };
  $('nav').innerHTML = NAV.map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('');
  const seq = ++renderSeq;
  const html = a ? await vAthlete(a) : ({ desk: vDesk, portal: vPortal, athletes: vAthletes, recruiting: vRecruiting, deals: vDeals, tasks: vTasks, calendar: vCalendar, team: vTeam })[route]();
  if (seq === renderSeq) $('view').innerHTML = html;
}
const current = () => { const h = location.hash.slice(1); return h.startsWith('a-') ? byId(h.slice(2)) : null; };

/* ---------------- generic form dialog ---------------- */
let formSubmit = null;
function openForm(title, fields, onSubmit, saveLabel = 'Save') {
  $('formtitle').textContent = title;
  $('saveform').textContent = saveLabel;
  $('formerr').textContent = '';
  $('formfields').innerHTML = fields.map(f => {
    const id = 'f_' + f.id, wide = f.wide || f.type === 'textarea' ? ' wide' : '';
    if (f.type === 'checkbox') return `<div class="field check${wide}"><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''}><label for="${id}">${esc(f.label)}</label></div>`;
    if (f.type === 'select') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><select id="${id}">${f.options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(f.value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    if (f.type === 'textarea') return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><textarea id="${id}">${esc(f.value ?? '')}</textarea></div>`;
    return `<div class="field${wide}"><label for="${id}">${esc(f.label)}</label><input id="${id}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.list ? `list="${id}_l"` : ''} ${f.step ? `step="${f.step}"` : ''}>${f.list ? `<datalist id="${id}_l">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}</div>`;
  }).join('');
  formSubmit = async () => {
    const v = {};
    fields.forEach(f => { const el = $('f_' + f.id); v[f.id] = f.type === 'checkbox' ? el.checked : el.value.trim(); });
    const missing = fields.find(f => f.req && !v[f.id]);
    if (missing) { $('formerr').textContent = missing.label + ' is required.'; return; }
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

/* ---------------- actions ---------------- */
const ACTIONS = {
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
      throwIf(await sb.from('recruiting').upsert({ athlete_id: a.id, school_id: sid, stage: v.stage, visit_date: v.date || null, coach_name: v.coach || null, fit_score: intOrNull(v.fit) }, { onConflict: 'athlete_id,school_id' }));
      if (v.date && isVisit(v.stage)) throwIf(await sb.from('key_dates').insert({ title: fullName(a) + ' visit · ' + v.school, kind: 'visit', starts_on: v.date, athlete_id: a.id }));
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
    { id: 'agent', label: 'Agent', type: 'select', value: r.primary_agent_id ?? me.id, options: peopleOpts() },
    { id: 'elig', label: 'Years of eligibility left (college)', type: 'number', value: r.eligibility_left },
    { id: 'grad', label: 'Class year (high school)', type: 'number', value: r.grad_year },
    { id: 'num', label: 'Jersey number', value: r.jersey_number }, { id: 'home', label: 'Hometown', value: r.hometown },
    { id: 'height', label: 'Height in inches', type: 'number', value: r.height_inches }, { id: 'weight', label: 'Weight', type: 'number', value: r.weight_lbs },
    { id: 'every', label: 'Check in every (days)', type: 'number', value: r.contact_every_days ?? 14 },
    { id: 'minor', label: 'Under 18', type: 'checkbox', value: r.is_minor }
  ], async v => {
    const kind = v.level === 'high_school' ? 'high_school' : v.level === 'pro' ? 'pro' : 'college';
    const row = { first_name: v.first, last_name: v.last, level: v.level, position: v.pos || null, current_school_id: await schoolId(v.school, kind),
      primary_agent_id: v.agent || null, eligibility_left: intOrNull(v.elig), grad_year: intOrNull(v.grad), jersey_number: v.num || null, hometown: v.home || null,
      height_inches: intOrNull(v.height), weight_lbs: intOrNull(v.weight), contact_every_days: intOrNull(v.every) || 14, is_minor: v.minor };
    if (a) { throwIf(await sb.from('athletes').update(row).eq('id', a.id)); await refresh('Saved'); return; }
    const made = throwIf(await sb.from('athletes').insert({ ...row, last_contacted_at: new Date().toISOString() }).select('id').single());
    if (v.level === 'college') throwIf(await sb.from('portal_entries').insert({ athlete_id: made.id, from_school_id: row.current_school_id, stage: 'considering' }));
    await refresh(v.first + ' added');
    location.hash = 'a-' + made.id;
  });
}
function taskForm(athleteId) {
  openForm('New task', [
    { id: 'title', label: 'Task', req: true, wide: true },
    { id: 'who', label: 'Assign to', type: 'select', value: me.id, options: peopleOpts() },
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: athleteOpts() },
    { id: 'due', label: 'Due', type: 'date', value: iso(D(1)) },
    { id: 'pri', label: 'Priority', type: 'select', value: 'normal', options: [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']] },
    { id: 'details', label: 'Details', type: 'textarea' }
  ], async v => {
    throwIf(await sb.from('tasks').insert({ title: v.title, assigned_to: v.who || null, athlete_id: v.athlete || null, due_date: v.due || null, priority: v.pri, details: v.details || null, created_by: me.id }));
    await refresh('Task added' + (v.who && v.who !== me.id ? ' for ' + pname(v.who) : ''));
  });
}
function dealForm(athleteId) {
  openForm('Add a deal', [
    { id: 'athlete', label: 'Athlete', type: 'select', value: athleteId || '', options: A.map(a => [a.id, fullName(a)]) },
    { id: 'brand', label: 'Brand', req: true },
    { id: 'kind', label: 'Type', type: 'select', value: 'nil', options: Object.entries(DKIND) },
    { id: 'stage', label: 'Stage', type: 'select', value: 'lead', options: [['lead', 'Lead'], ['negotiating', 'Negotiating'], ['signed', 'Signed'], ['active', 'Active'], ['completed', 'Completed'], ['lost', 'Lost']] },
    { id: 'value', label: 'Value ($)', type: 'number' }, { id: 'commission', label: 'Commission %', type: 'number', step: '0.1' },
    { id: 'start', label: 'Start date', type: 'date' }, { id: 'end', label: 'End date', type: 'date' },
    { id: 'deliv', label: 'Deliverables', type: 'textarea' }
  ], async v => {
    if (!v.athlete) throw new Error('Pick an athlete.');
    throwIf(await sb.from('deals').insert({ athlete_id: v.athlete, brand: v.brand, kind: v.kind, stage: v.stage, value_cents: v.value ? Math.round(parseFloat(v.value) * 100) : null,
      commission_pct: v.commission ? parseFloat(v.commission) : null, start_date: v.start || null, end_date: v.end || null, deliverables: v.deliv || null, owner_id: me.id }));
    await refresh('Deal added');
  });
}

async function movePortal(a, stage) {
  if (!a) return;
  const patch = { stage };
  if (stage === 'entered' && a.portal?.entered == null) patch.entered_on = iso(today());
  if (a.portal) await run(sb.from('portal_entries').update(patch).eq('id', a.portal.id), a.first + ' moved to ' + stageOf(stage).t);
  else await run(sb.from('portal_entries').insert({ athlete_id: a.id, ...patch }), a.first + ' moved to ' + stageOf(stage).t);
}

function bindView(view) {
  view.addEventListener('click', e => {
    const lv = e.target.closest('[data-lvl]'); if (lv) { hlevel = lv.dataset.lvl; render(); return; }
    const tf = e.target.closest('[data-tf]'); if (tf) { tfilter = tf.dataset.tf; render(); return; }
    const act = e.target.closest('[data-act]'); if (act) { ACTIONS[act.dataset.act]?.(); return; }
    const mv = e.target.closest('[data-move]'); if (mv) { const m = MOVES[+mv.dataset.move]; if (m) { mv.disabled = true; const a = byId(m.a); run(sb.from('tasks').insert({ title: m.p, athlete_id: m.a, assigned_to: a?.agent || me.id, created_by: me.id, due_date: iso(D(m.due)), source: 'system' }), 'Task added for ' + pname(a?.agent || me.id)); } return; }
    const dis = e.target.closest('[data-dismiss]'); if (dis) { run(sb.from('alerts').update({ dismissed_at: new Date().toISOString() }).eq('id', dis.dataset.dismiss), 'Dismissed'); return; }
    const row = e.target.closest('tr[data-go]'); if (row) location.hash = row.dataset.go;
  });
  view.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.task) { const done = t.checked; run(sb.from('tasks').update({ stage: done ? 'done' : 'todo' }).eq('id', t.dataset.task), done ? 'Marked done' : 'Reopened'); }
    else if (t.id === 'move') movePortal(current(), t.value);
    else if (t.id === 'posted') { const a = current(); run(sb.from('portal_entries').update({ announcement_posted: t.checked }).eq('id', a.portal.id), t.checked ? 'Marked as posted' : 'Marked as not posted'); }
    else if (t.dataset.role) run(sb.from('profiles').update({ role: t.value }).eq('id', t.dataset.role), 'Role updated');
    else if (t.dataset.flag) run(sb.from('profiles').update({ [t.dataset.flag]: t.checked }).eq('id', t.dataset.pid), 'Access updated');
  });
  // drag cards between portal columns
  view.addEventListener('dragstart', e => { const c = e.target.closest('[data-drag]'); if (c) e.dataTransfer.setData('text/plain', c.dataset.drag); });
  view.addEventListener('dragover', e => { const col = e.target.closest('[data-drop]'); if (col) { e.preventDefault(); col.classList.add('drop-on'); } });
  view.addEventListener('dragleave', e => { const col = e.target.closest('[data-drop]'); if (col) col.classList.remove('drop-on'); });
  view.addEventListener('drop', e => {
    const col = e.target.closest('[data-drop]'); if (!col) return;
    e.preventDefault(); col.classList.remove('drop-on');
    const a = byId(e.dataTransfer.getData('text/plain'));
    if (a && (a.portal?.stage || 'considering') !== col.dataset.drop) movePortal(a, col.dataset.drop);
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
    if (parts[0] === 'harshit') alts.push('hershey');
    alts.filter(Boolean).forEach(n => out.push([n, p.id]));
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
  draft = { raw: $('logtext').value.trim(), a, upd: updS, cat, task: taskS ? { t: title, who: who || me.id, due: due ? due.n : 3, guessed: !due } : null, visit: visitDay && a ? { d: visitDay.n, school: visitSchool } : null };
  $('parsed').innerHTML = `
    <div class="pi"><span>Athlete</span><div>${a ? esc(fullName(a)) : '<span style="color:var(--red)">No athlete found. It will be saved for review.</span>'}</div></div>
    ${updS ? `<div class="pi"><span>Update</span><div>${esc(updS)} <small class="sample">· ${cap(cat)}</small></div></div>` : ''}
    ${draft.task ? `<div class="pi"><span>New task</span><div>${esc(draft.task.t)}<br><small class="sample">For ${esc(pname(draft.task.who))} · due ${rel(draft.task.due)}${draft.task.guessed ? ' (no date given, so 3 days out)' : ''}</small></div></div>` : ''}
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
    if (d.task) throwIf(await sb.from('tasks').insert({ title: d.task.t, athlete_id: d.a.id, assigned_to: d.task.who, created_by: me.id, due_date: iso(D(d.task.due)), source: 'quick_update' }));
    if (d.visit) throwIf(await sb.from('key_dates').insert({ title: fullName(d.a) + ' visit' + (d.visit.school ? ' · ' + d.visit.school : ''), kind: 'visit', starts_on: iso(D(d.visit.d)), athlete_id: d.a.id }));
    throwIf(await sb.from('inbox').insert({ raw_text: d.raw, submitted_by: me.id, status: 'processed', processed_at: new Date().toISOString(), result: { athlete: d.a.id, update: !!d.upd, task: d.task, visit: d.visit } }));
    $('logdlg').close();
    await refresh('Filed for ' + d.a.first + (d.task ? ' · task for ' + pname(d.task.who) : ''));
  } catch (e) { fail(e); $('filelog').disabled = false; }
};

/* ---------------- login ---------------- */
function loginView(mode = 'in', msg = '') {
  me = null;
  root.innerHTML = `<div class="login">
    <section class="brand">
      <a class="logo" href="#" aria-label="Legacy Sports Advisors">${MARK}<b>Legacy</b><span>crm</span></a>
      <div><p class="kicker"><span class="pulse"></span>legacy sports advisors · team only</p><h1>Every athlete. <em>Every move.</em></h1><p>The portal board, recruiting, deals and tasks in one place, with the next move for every player waiting when you log in.</p></div>
      <div class="points"><div><span class="dot" style="background:var(--lime)"></span>portal windows and commitments</div><div><span class="dot" style="background:var(--amber)"></span>visits, offers and film</div><div><span class="dot" style="background:var(--ink)"></span>deals and renewals</div><div><span class="dot" style="background:var(--blue)"></span>who needs a check-in</div></div>
    </section>
    <form id="auth" novalidate>
      <h2>${mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h2>
      ${mode === 'up' ? '<div class="field"><label for="a_name">Full name</label><input id="a_name" autocomplete="name"></div>' : ''}
      <div class="field"><label for="a_email">Email</label><input id="a_email" type="email" autocomplete="email"></div>
      ${mode !== 'reset' ? `<div class="field"><label for="a_pass">Password</label><input id="a_pass" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></div>` : ''}
      <p class="err" id="a_err">${esc(msg)}</p>
      <button class="btn go" type="submit">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:14px">
        ${mode === 'in' ? '<button class="link" type="button" data-mode="up">New to the team? Create an account</button><button class="link" type="button" data-mode="reset">Forgot password</button>' : '<button class="link" type="button" data-mode="in">Back to sign in</button>'}
      </div>
    </form></div>`;
  root.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => loginView(b.dataset.mode));
  $('auth').onsubmit = async e => {
    e.preventDefault();
    const email = $('a_email').value.trim(), pass = $('a_pass')?.value || '', err = $('a_err');
    const back = location.origin + location.pathname;
    err.style.color = 'var(--red)';
    if (!email) { err.textContent = 'Enter your email.'; return; }
    if (mode === 'reset') { const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back }); err.style.color = 'var(--green)'; err.textContent = r.error ? r.error.message : 'Check your email for a reset link.'; return; }
    if (pass.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (mode === 'up') {
      const name = $('a_name').value.trim();
      if (!name) { err.textContent = 'Enter your full name.'; return; }
      const r = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name }, emailRedirectTo: back } });
      if (r.error) { err.textContent = r.error.message; return; }
      if (!r.data.session) { err.style.color = 'var(--green)'; err.textContent = 'Check your email to confirm your account, then sign in.'; }
      return;
    }
    const r = await sb.auth.signInWithPassword({ email, password: pass });
    if (r.error) err.textContent = r.error.message === 'Email not confirmed' ? 'Confirm your email first. Check your inbox for the link.' : r.error.message;
  };
}
function newPasswordView() {
  root.innerHTML = `<div class="login"><section class="brand"><a class="logo" href="#">${MARK}<b>Legacy</b><span>crm</span></a><div><h1>New <em>password.</em></h1></div><span></span></section>
    <form id="np" novalidate><h2>New password</h2><div class="field"><label for="np_pass">Password</label><input id="np_pass" type="password" autocomplete="new-password"></div><p class="err" id="np_err"></p><button class="btn go" type="submit">Save password</button></form></div>`;
  $('np').onsubmit = async e => {
    e.preventDefault();
    const p = $('np_pass').value; if (p.length < 8) { $('np_err').textContent = 'Use at least 8 characters.'; return; }
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { $('np_err').textContent = r.error.message; return; }
    start(session);
  };
}

/* ---------------- start ---------------- */
async function start(s) {
  session = s;
  if (!s) { loginView(); return; }
  root.innerHTML = '<div class="loading">Loading your board…</div>';
  try {
    await load();
    if (!me) { loginView('in', 'Your account is signed in but has no team profile yet. Ask Mr. Malloy to check the Team page.'); return; }
    shell(); render();
  } catch (e) { root.innerHTML = `<div class="loading">Couldn't load the CRM: ${esc(e.message || e)}</div>`; }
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
