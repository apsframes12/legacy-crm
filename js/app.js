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
  { k: 'entered', t: 'Entered', c: 'var(--blue)' },
  { k: 'visiting', t: 'Visiting', c: 'var(--gold)' },
  { k: 'committed', t: 'Committed', c: 'var(--green)' }
];
const stageOf = k => STAGES.find(s => s.k === k) || { k, t: cap(k), c: 'var(--dim)' };
const RSTAGE = { interest: 'Interest', contact: 'Contact', offer: 'Offer', unofficial_visit: 'Unofficial visit', official_visit: 'Official visit', committed: 'Committed', signed: 'Signed', decommitted: 'Decommitted', declined: 'Declined' };
const RCOL = { interest: 'var(--grey)', contact: 'var(--grey)', offer: 'var(--blue)', unofficial_visit: 'var(--gold)', official_visit: 'var(--gold)', committed: 'var(--green)', signed: 'var(--green)', decommitted: 'var(--red)', declined: 'var(--dim)' };
const isVisit = s => s === 'official_visit' || s === 'unofficial_visit';
const DKIND = { nil: 'NIL', endorsement: 'Endorsement', appearance: 'Appearance', social: 'Social', merch: 'Merch', camp: 'Camp', other: 'Other' };
const KMAP = { portal_window: 'portal', visit: 'visit', meeting: 'meeting', signing_day: 'portal', deadline: 'portal' };
const KCOL = { portal: 'var(--red)', visit: 'var(--gold)', deal: 'var(--green)', meeting: 'var(--blue)', other: 'var(--grey)' };
const SEVC = { urgent: 'var(--red)', warning: 'var(--gold)', info: 'var(--blue)' };
const SRC = { manual: 'Manual', quick_update: 'Quick update', assistant: 'Assistant', system: 'System' };
const dealCol = s => s === 'active' || s === 'signed' ? 'var(--green)' : s === 'completed' || s === 'lost' ? 'var(--dim)' : 'var(--gold)';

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
  UPDATES = updates.map(u => ({ a: u.athlete_id, who: u.author_id, src: SRC[u.source] || u.source, text: u.body, h: Math.max(0, Math.floor((now - new Date(u.created_at)) / 36e5)) }));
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
  if (win && deciding.length) out.push({ c: 'var(--red)', p: 'The portal window opens in ' + win.d + ' days and ' + deciding.length + ' still ' + (deciding.length > 1 ? 'aren\'t' : 'isn\'t') + ' decided: ' + deciding.map(a => a.first).join(', ') + '.', s: 'Decide on entry before ' + fmt(win.d), go: '#portal' });
  TASKS.filter(t => !t.done && t.due != null && t.due < 0 && t.who === me.id).forEach(t =>
    out.push({ c: 'var(--red)', p: 'Overdue: ' + t.t, s: 'Was due ' + fmt(t.due), go: '#tasks' }));
  ALERTS.filter(x => x.kind !== 'task_overdue').forEach(x => {
    const m = /^\/athletes\/([0-9a-f-]{36})/.exec(x.link_path || '');
    const go = m ? '#a-' + m[1] : x.link_path === '/tasks' ? '#tasks' : x.link_path === '/calendar' ? '#calendar' : '#today';
    out.push({ id: x.id, c: SEVC[x.severity] || 'var(--blue)', p: x.message, s: x.user_id ? 'For you' : 'Team', go });
  });
  return out;
}

/* ---------------- small renderers ---------------- */
const st = (c, t) => `<span class="st"><span class="dot" style="background:${c}"></span>${esc(t)}</span>`;
const ini = p => p && PEOPLE[p] ? `<span class="ini" title="${esc(PEOPLE[p].full_name)}">${esc(PEOPLE[p].ini)}</span>` : '<span class="ini" title="Unassigned">–</span>';
const contactTxt = a => a.contact == null ? 'Never' : (-a.contact === 0 ? 'Today' : -a.contact + ' days ago');
const quiet = a => a.contact == null || -a.contact >= a.every;
function taskRow(t, showA = true) {
  const a = byId(t.a), late = !t.done && t.due != null && t.due < 0;
  return `<div class="task${t.done ? ' done' : ''}">
    <input type="checkbox" data-task="${t.id}" ${t.done ? 'checked' : ''} aria-label="Mark done: ${esc(t.t)}">
    <div><p>${esc(t.t)}</p><small>${esc(pname(t.who))}${showA && a ? ' · ' + esc(fullName(a)) : ''}${t.pri === 'high' || t.pri === 'urgent' ? ' · <span class="flag r">' + cap(t.pri) + '</span>' : ''}</small></div>
    <span class="due${late ? ' late' : ''}">${t.done ? 'Done' : rel(t.due)}</span></div>`;
}
const alertRow = x => `<div class="alert"><span class="dot" style="background:${x.c}"></span><div><p><a href="${x.go}" style="text-decoration:none">${esc(x.p)}</a></p><small>${esc(x.s)}</small></div>${x.id ? `<button class="x" type="button" data-dismiss="${x.id}" aria-label="Dismiss">×</button>` : ''}</div>`;
function rail() {
  const al = alerts();
  const mine = TASKS.filter(t => t.who === me.id && !t.done).sort((a, b) => (a.due ?? 999) - (b.due ?? 999));
  return `<div class="rail">
    <section class="box"><header><h2>Needs attention</h2><span class="sample">${al.length}</span></header>${al.slice(0, 8).map(alertRow).join('') || '<div class="empty">Nothing needs you right now.</div>'}</section>
    <section class="box"><header><h2>Your tasks</h2><a href="#tasks">All tasks</a></header>${mine.map(t => taskRow(t)).join('') || '<div class="empty">You\'re all caught up.</div>'}</section>
  </div>`;
}
const lockIcon = () => '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
const feedItem = u => { const a = byId(u.a); return `<div class="it"><small>${a ? `<a href="#a-${a.id}" style="color:var(--ink);font-weight:600;text-decoration:none">${esc(fullName(a))}</a> · ` : ''}${esc(u.who ? pname(u.who) : 'Legacy')} · ${ago(u.h)} · <span class="src">${esc(u.src)}</span></small><p>${esc(u.text)}</p></div>`; };
const empty = msg => `<div class="box empty">${msg}</div>`;

/* ---------------- views ---------------- */
function vPortal() {
  const win = KEYDATES.filter(k => k.kind === 'portal_window').sort((a, b) => a.d - b.d);
  const next = win.find(k => (k.end ?? k.d) >= 0);
  const college = A.filter(a => a.lvl === 'college');
  let strip = '<div class="strip"><span class="lab">No portal window dates yet. Add the official dates on Key dates.</span></div>';
  if (next) {
    const open = next.d <= 0;
    const n = open ? next.end : next.d;
    const pct = open ? Math.max(4, Math.min(100, (-next.d) / Math.max(1, next.end - next.d) * 100)) : Math.max(4, Math.min(100, 100 - next.d / 30 * 100));
    strip = `<div class="strip"><strong>${n} day${n === 1 ? '' : 's'}</strong><span class="lab">${open ? 'left in ' + esc(next.t.toLowerCase()) + ' · closes ' + fmt(next.end) : 'until ' + esc(next.t.toLowerCase()) + ' opens ' + fmt(next.d) + (next.end != null ? ' · closes ' + fmt(next.end) : '')}</span><div class="meter" aria-hidden="true"><b style="width:${pct}%"></b></div></div>`;
  }
  const cols = STAGES.map(s => {
    const list = college.filter(a => (a.portal?.stage || 'considering') === s.k);
    return `<section class="col" data-drop="${s.k}" aria-label="${s.t}">
      <div class="colh"><span><span class="dot" style="background:${s.c}"></span>${s.t}</span><em>${list.length}</em></div>
      ${list.map(a => {
        const p = a.portal || {}, visit = a.schools.filter(x => isVisit(x.s) && x.d != null && x.d >= 0).sort((x, y) => x.d - y.d)[0];
        let flag = '';
        if (s.k === 'considering') flag = '<span class="flag r">Decide before window</span>';
        else if (s.k === 'committed') flag = p.posted ? '<span class="flag" style="color:var(--green)">Posted</span>' : '<span class="flag">Post announcement</span>';
        else if (visit) flag = `<span class="flag">${esc(visit.n)} visit ${rel(visit.d)}</span>`;
        else if (p.entered != null) flag = `<span>In portal ${-p.entered} days</span>`;
        else flag = '<span></span>';
        const sub = s.k === 'committed' && p.committed ? a.school + ' to ' + p.committed : a.school;
        return `<a class="card" href="#a-${a.id}" draggable="true" data-drag="${a.id}">
          <div class="nm">${esc(fullName(a))}</div>
          <div class="meta">${esc([a.pos, sub, a.elig != null ? a.elig + ' yr' + (a.elig === 1 ? '' : 's') + ' left' : ''].filter(Boolean).join(' · '))}</div>
          ${a.schools.length && s.k !== 'committed' ? `<div class="schools">${a.schools.slice(0, 3).map(x => `<span>${esc(x.n)}</span>`).join('')}</div>` : ''}
          <div class="row">${flag}${ini(a.agent)}</div></a>`;
      }).join('') || '<div class="empty">No one here</div>'}
    </section>`;
  }).join('');
  return `<div class="head"><div><h1>Transfer portal</h1><p class="sub">${pl(college.length, 'college athlete')} · ${college.filter(a => ['entered', 'visiting'].includes(a.portal?.stage)).length} active in the portal</p></div><button class="btn" type="button" data-act="add-athlete">Add athlete</button></div>
  ${strip}
  <div class="layout"><div class="board">${cols}</div>${rail()}</div>`;
}

function vToday() {
  const al = alerts();
  const myT = TASKS.filter(t => t.who === me.id && !t.done).sort((a, b) => (a.due ?? 999) - (b.due ?? 999));
  const lateT = myT.filter(t => t.due != null && t.due < 0).length;
  const visits = KEYDATES.filter(k => k.k === 'visit' && k.d != null && k.d >= 0 && k.d <= 7).length;
  const q = A.filter(quiet).length;
  const h = new Date().getHours();
  return `<div class="head"><div><h1>${h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening'}, ${esc(PEOPLE[me.id].name)}</h1><p class="sub">${al.length ? pl(al.length, 'thing') + ' need' + (al.length === 1 ? 's' : '') + ' attention' : 'Nothing needs attention'} and ${pl(myT.length, 'task')} ${myT.length === 1 ? 'is' : 'are'} on your list.</p></div></div>
  <div class="kpis">
    <div class="kpi"><span>Your open tasks</span><b>${myT.length}</b></div>
    <div class="kpi"><span>Overdue</span><b style="color:${lateT ? 'var(--red)' : 'var(--ink)'}">${lateT}</b></div>
    <div class="kpi"><span>Visits this week</span><b>${visits}</b></div>
    <div class="kpi"><span>Need a check-in</span><b>${q}</b></div>
  </div>
  <div class="cols2">
    <div class="stack2">
      <section class="box"><header><h2>Needs attention</h2></header>${al.map(alertRow).join('') || '<div class="empty">Nothing needs you right now.</div>'}</section>
      <section class="box feed"><header><h2>Latest updates</h2></header>${UPDATES.slice(0, 10).map(feedItem).join('') || '<div class="empty">No updates yet.</div>'}</section>
    </div>
    <section class="box"><header><h2>Your tasks</h2><a href="#tasks">All tasks</a></header>${myT.map(t => taskRow(t)).join('') || '<div class="empty">You\'re all caught up.</div>'}</section>
  </div>`;
}

function vAthletes() {
  const list = A.filter(a => hlevel === 'all' || a.lvl === hlevel);
  const chips = [['all', 'Everyone'], ['college', 'College'], ['hs', 'High school'], ['pro', 'Pro']].map(([k, t]) =>
    `<button class="chip${hlevel === k ? ' on' : ''}" data-lvl="${k}" type="button">${t}</button>`).join('');
  return `<div class="head"><div><h1>Athletes</h1><p class="sub">${pl(A.length, 'athlete')} · ${A.filter(a => a.lvl === 'college').length} college, ${A.filter(a => a.lvl === 'hs').length} high school</p></div><button class="btn" type="button" data-act="add-athlete">Add athlete</button></div>
  <div class="filters">${chips}</div>
  ${list.length ? `<div class="box"><table class="stack"><thead><tr><th>Athlete</th><th>Level</th><th>School</th><th>Status</th><th>Last contact</th><th>Agent</th></tr></thead><tbody>
  ${list.map(a => {
    const s = a.lvl === 'college' && a.portal ? stageOf(a.portal.stage) : null;
    const top = a.schools.find(x => x.s === 'committed' || x.s === 'signed');
    const offers = a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit'].includes(x.s)).length;
    const status = s ? st(s.c, 'Portal: ' + s.t) : top ? st('var(--green)', 'Committed · ' + top.n) : a.lvl === 'hs' ? st('var(--blue)', offers + ' offer' + (offers === 1 ? '' : 's')) : '';
    return `<tr class="link" data-go="#a-${a.id}"><td><div class="nm">${esc(fullName(a))}</div><span class="sample">${esc(a.pos)}${a.num ? ' · #' + esc(a.num) : ''}</span></td>
      <td>${a.lvl === 'hs' ? 'HS' + (a.cls ? ' · ' + a.cls : '') : a.lvl === 'pro' ? 'Pro' : 'College' + (a.elig != null ? ' · ' + a.elig + ' yr' + (a.elig === 1 ? '' : 's') : '')}</td><td>${esc(a.school)}</td><td>${status}</td>
      <td style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</td><td>${esc(pname(a.agent))}</td></tr>`;
  }).join('')}</tbody></table></div>` : empty('No athletes yet. Add your first one.')}`;
}

function vRecruiting() {
  const hs = A.filter(a => a.lvl === 'hs');
  return `<div class="head"><div><h1>High school recruiting</h1><p class="sub">${pl(hs.length, 'prospect')} · ${pl(hs.reduce((n, a) => n + a.schools.filter(x => ['offer', 'official_visit', 'unofficial_visit', 'committed', 'signed'].includes(x.s)).length, 0), 'offer')} between them</p></div><button class="btn" type="button" data-act="add-athlete">Add prospect</button></div>
  <div class="stack2">${hs.map(a => `<section class="box"><header><a href="#a-${a.id}" style="text-decoration:none"><h2>${esc(fullName(a))}</h2></a><span class="sample">${esc([a.pos, a.cls ? 'Class of ' + a.cls : '', a.school].filter(Boolean).join(' · '))}</span></header>
    ${schoolTable(a)}</section>`).join('') || empty('No high school prospects yet.')}</div>`;
}
const schoolTable = a => a.schools.length ? `<div class="scroll"><table><thead><tr><th>School</th><th>Stage</th><th>Date</th><th>Contact</th><th>Fit</th></tr></thead><tbody>${a.schools.map(x => `<tr><td>${esc(x.n)}</td><td>${st(RCOL[x.s] || 'var(--grey)', RSTAGE[x.s] || x.s)}</td><td>${x.d == null ? '' : fmt(x.d)}</td><td style="color:var(--mute)">${esc(x.coach)}</td><td>${x.fit ?? ''}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No schools yet. Run ProgramFit to build a list.</div>';

function vDeals() {
  const all = A.flatMap(a => a.deals.map(d => ({ ...d, a })));
  const live = all.filter(d => d.s === 'active' || d.s === 'signed');
  const pipe = all.filter(d => d.s === 'negotiating' || d.s === 'lead');
  const ending = live.filter(d => d.end != null && d.end >= 0 && d.end <= 30);
  const sum = l => l.reduce((n, d) => n + (d.v || 0), 0);
  const m = canMoney();
  return `<div class="head"><div><h1>Deals & business</h1><p class="sub">${pl(live.length, 'live deal')} · ${pipe.length} in negotiation · ${ending.length} ending in 30 days</p></div>${m ? '<button class="btn" type="button" data-act="add-deal">Add deal</button>' : ''}</div>
  ${m ? `<div class="kpis">
    <div class="kpi"><span>Live deal value</span><b>${money(sum(live))}</b></div>
    <div class="kpi"><span>In negotiation</span><b>${money(sum(pipe))}</b></div>
    <div class="kpi"><span>Ending in 30 days</span><b style="color:var(--gold)">${ending.length}</b></div>
    <div class="kpi"><span>Athletes with a deal</span><b>${new Set(live.map(d => d.a.id)).size}</b></div></div>`
    : `<div class="box lock" style="margin-bottom:20px">${lockIcon()}Deal amounts are hidden for your role. You can still see every brand, stage and end date.</div>`}
  ${all.length ? `<div class="box"><table class="stack"><thead><tr><th>Brand</th><th>Athlete</th><th>Type</th><th>Stage</th><th>Ends</th><th>Value</th></tr></thead><tbody>
  ${all.sort((x, y) => (x.end ?? 999) - (y.end ?? 999)).map(d => `<tr class="link" data-go="#a-${d.a.id}"><td><b>${esc(d.b)}</b></td><td>${esc(fullName(d.a))}</td><td>${esc(d.k)}</td>
    <td>${st(dealCol(d.s), cap(d.s))}</td>
    <td style="color:${d.end != null && d.end >= 0 && d.end <= 30 && d.s !== 'completed' ? 'var(--gold)' : 'inherit'}">${d.end == null ? '' : fmt(d.end)}</td>
    <td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : '<span class="sample">' + (m ? '' : 'Hidden') + '</span>'}</td></tr>`).join('')}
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
  return `<div class="head"><div><h1>Tasks</h1><p class="sub">${TASKS.filter(t => !t.done).length} open across the team · ${TASKS.filter(t => !t.done && t.due != null && t.due < 0).length} overdue</p></div><button class="btn" type="button" data-act="add-task">New task</button></div>
  <div class="filters">${chips}</div>
  <div class="stack2">${groups.map(([g, l]) => `<section class="box"><header><h2 style="${g === 'Overdue' ? 'color:var(--red)' : ''}">${g}</h2><span class="sample">${l.length}</span></header>${l.sort((a, b) => (a.due ?? 999) - (b.due ?? 999)).map(t => taskRow(t)).join('')}</section>`).join('') || empty('No tasks here.')}</div>`;
}

function vCalendar() {
  const ev = KEYDATES.filter(k => k.d != null && k.d >= 0).sort((a, b) => a.d - b.d);
  const days = [...new Set(ev.map(e => e.d))];
  return `<div class="head"><div><h1>Key dates</h1><p class="sub">Portal windows, visits, deal end dates and meetings</p></div><button class="btn" type="button" data-act="add-date">Add date</button></div>
  <p class="sample" style="margin:-10px 0 16px">Add the official NCAA portal windows and signing days here once they're confirmed.</p>
  ${days.length ? `<section class="box cal">${days.map(d => `<div class="day"><div class="date"><b>${D(d).getDate()}</b><span>${WK[D(d).getDay()]} · ${MON[D(d).getMonth()]}</span></div><div>
    ${ev.filter(e => e.d === d).map(e => `<div class="ev"><span class="dot" style="background:${KCOL[e.k]}"></span><span>${e.a ? `<a href="#a-${e.a}" style="text-decoration:none">${esc(e.t)}</a>` : esc(e.t)}</span></div>`).join('')}
  </div></div>`).join('')}</section>` : empty('No upcoming dates.')}`;
}

function vTeam() {
  const people = Object.values(PEOPLE);
  const ad = isAdmin();
  const sample = A.some(a => a.sample);
  return `<div class="head"><div><h1>Team</h1><p class="sub">${pl(people.length, 'person', 'people')}. New people sign up on the login page and start as interns.</p></div>${ad && sample ? '<button class="btn" type="button" data-act="clear-sample">Clear sample data</button>' : ''}</div>
  <div class="box"><table class="stack"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Sees deal amounts</th><th>Sees private details</th></tr></thead><tbody>
  ${people.map(p => `<tr><td><b>${esc(p.full_name)}</b>${p.id === me.id ? ' <span class="sample">(you)</span>' : ''}</td><td style="color:var(--mute)">${esc(p.email)}</td>
    <td>${ad ? `<select data-role="${p.id}" aria-label="Role for ${esc(p.full_name)}">${['admin', 'agent', 'intern'].map(r => `<option value="${r}"${p.role === r ? ' selected' : ''}>${cap(r)}</option>`).join('')}</select>` : cap(p.role)}</td>
    <td>${ad ? `<input type="checkbox" data-flag="can_view_finances" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_finances ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Deal amounts">` : (p.role === 'admin' || p.can_view_finances ? 'Yes' : 'No')}</td>
    <td>${ad ? `<input type="checkbox" data-flag="can_view_private" data-pid="${p.id}" ${p.role === 'admin' || p.can_view_private ? 'checked' : ''} ${p.role === 'admin' ? 'disabled' : ''} aria-label="Private details">` : (p.role === 'admin' || p.can_view_private ? 'Yes' : 'No')}</td></tr>`).join('')}
  </tbody></table></div>
  ${!ad ? '<p class="sample">Only an admin can change roles and access.</p>' : ''}`;
}

async function vAthlete(a) {
  const m = canMoney();
  const s = a.lvl === 'college' ? stageOf(a.portal?.stage || 'considering') : null;
  const steps = s ? STAGES.map((x, i) => `<div class="${i <= STAGES.indexOf(s) ? 'on' : ''}" style="--c:${s.c}">${x.t}</div>`).join('') : '';
  const tasks = TASKS.filter(t => t.a === a.id && !t.done);
  const ups = UPDATES.filter(u => u.a === a.id);
  let priv = null;
  if (canPrivate()) { const r = await sb.from('athlete_private').select('*').eq('athlete_id', a.id).maybeSingle(); priv = r.data || {}; }
  const pv = priv ? [['Date of birth', priv.date_of_birth], ['Phone', priv.phone], ['Email', priv.email], ['Address', priv.home_address], ['Guardian', priv.guardian_name], ['Guardian phone', priv.guardian_phone], ['GPA', priv.gpa]].filter(x => x[1]) : [];
  return `<p style="margin:0 0 14px"><a href="${a.lvl === 'hs' ? '#recruiting' : '#portal'}" style="color:var(--mute);text-decoration:none">← ${a.lvl === 'hs' ? 'Recruiting' : 'Transfer portal'}</a></p>
  <section class="hero">${a.num ? `<span class="num" aria-hidden="true">${esc(a.num)}</span>` : ''}
    <div class="avatar">${esc(a.first[0] || '')}${esc(a.last[0] || '')}</div>
    <div><h1>${esc(fullName(a))}</h1>
      <div class="facts">
        <div>Position<b>${esc(a.pos) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'High school' : 'School'}<b>${esc(a.school) || '–'}</b></div>
        <div>${a.lvl === 'hs' ? 'Class' : 'Eligibility'}<b>${a.lvl === 'hs' ? (a.cls || '–') : a.elig != null ? a.elig + ' yr' + (a.elig === 1 ? '' : 's') + ' left' : '–'}</b></div>
        ${a.ht ? `<div>Size<b>${esc(a.ht)}${a.wt ? ', ' + a.wt : ''}</b></div>` : ''}
        ${a.home ? `<div>Hometown<b>${esc(a.home)}</b></div>` : ''}
        <div>Agent<b>${esc(pname(a.agent))}</b></div>
        <div>Last contact<b style="color:${quiet(a) ? 'var(--red)' : 'inherit'}">${contactTxt(a)}</b></div>
      </div></div></section>
  <div class="filters"><button class="btn sm" type="button" data-act="log-contact">Log a check-in</button><button class="btn sm" type="button" data-act="add-task-a">Add task</button><button class="btn sm" type="button" data-act="edit-athlete">Edit</button></div>
  <div class="cols2"><div class="stack2">
    ${s ? `<section class="box"><header><h2>Transfer portal</h2>${st(s.c, s.t)}</header><div class="steps">${steps}</div>
      <div class="moverow"><label for="move">Move to</label><select id="move">${STAGES.map(x => `<option value="${x.k}"${x.k === s.k ? ' selected' : ''}>${x.t}</option>`).join('')}</select>
      ${a.portal?.entered != null ? `<span>Entered ${fmt(a.portal.entered)}</span>` : ''}${a.portal?.committed ? `<span>Committed to ${esc(a.portal.committed)}</span>` : ''}
      ${s.k === 'committed' ? `<label class="st"><input type="checkbox" id="posted" ${a.portal?.posted ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--green)"> Announcement posted</label>` : ''}</div></section>` : ''}
    <section class="box"><header><h2>${a.lvl === 'hs' ? 'Recruiting' : 'Schools in play'}</h2><button class="btn sm" type="button" data-act="add-school">Add school</button></header>${schoolTable(a)}</section>
    <section class="box"><header><h2>Deals & business</h2>${m ? '<button class="btn sm" type="button" data-act="add-deal-a">Add deal</button>' : `<span class="sample">${a.deals.length}</span>`}</header>
      ${a.deals.length ? `<div class="scroll"><table><thead><tr><th>Brand</th><th>Type</th><th>Stage</th><th>Ends</th><th>Value</th></tr></thead><tbody>${a.deals.map(d => `<tr><td><b>${esc(d.b)}</b></td><td>${esc(d.k)}</td><td>${st(dealCol(d.s), cap(d.s))}</td><td>${d.end == null ? '' : fmt(d.end)}</td><td>${m && d.v != null ? `<span class="money">${money(d.v)}</span>` : '<span class="sample">' + (m ? '' : 'Hidden') + '</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No deals yet.</div>'}
      ${!m && a.deals.length ? `<div class="lock">${lockIcon()}Amounts are hidden for your role.</div>` : ''}</section>
    <section class="box feed"><header><h2>Updates</h2><button class="btn sm" type="button" data-act="add-update">Add update</button></header>${ups.map(feedItem).join('') || '<div class="empty">No updates yet.</div>'}</section>
  </div><div class="stack2">
    <section class="box"><header><h2>Open tasks</h2><span class="sample">${tasks.length}</span></header>${tasks.map(t => taskRow(t, false)).join('') || '<div class="empty">Nothing open.</div>'}</section>
    <section class="box"><header><h2>Contacts</h2><button class="btn sm" type="button" data-act="add-contact">Add</button></header>${a.contacts.map(c => `<div class="task" style="grid-template-columns:minmax(0,1fr) auto"><div><p>${esc(c.n)}</p><small>${esc(c.r)}</small></div><span class="due">${esc(c.p)}</span></div>`).join('') || '<div class="empty">No contacts yet.</div>'}</section>
    <section class="box"><header><h2>Private details</h2>${priv ? '<button class="btn sm" type="button" data-act="edit-private">Edit</button>' : ''}</header>
      ${priv ? (pv.map(([k, v]) => `<div class="task" style="grid-template-columns:minmax(0,1fr) auto"><small>${k}</small><span class="due">${esc(v)}</span></div>`).join('') || '<div class="empty">Nothing saved yet.</div>') : `<div class="lock">${lockIcon()}Hidden for your role.</div>`}
      ${a.minor ? '<div class="lock" style="padding-top:0">Minor. Keep guardian details current and loop in a parent on decisions.</div>' : ''}</section>
    ${a.sample ? '<p class="sample" style="margin:0">Sample athlete. An admin can clear sample data on the Team page.</p>' : ''}
  </div></div>`;
}

/* ---------------- shell + router ---------------- */
const NAV = [['portal', 'Transfer portal'], ['today', 'Today'], ['athletes', 'Athletes'], ['recruiting', 'Recruiting'], ['deals', 'Deals'], ['tasks', 'Tasks'], ['calendar', 'Key dates'], ['team', 'Team']];
function shell() {
  root.innerHTML = `<div class="app">
  <aside class="side">
    <a class="logo" href="#portal" aria-label="Legacy Sports Advisors home">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path d="M4 3h7v17h12l-3 7H4z" fill="#f3f2ee"/><path d="M15 3h11l-4 9h-7z" fill="#ff4b2b"/></svg>
      <div><b>Legacy</b><span>Sports Advisors</span></div>
    </a>
    <nav id="nav"></nav>
    <div class="who"><div class="me"><span class="ini">${esc(PEOPLE[me.id].ini)}</span><div><b>${esc(me.full_name)}</b><span>${cap(me.role)}</span></div></div>
      <button class="link" type="button" id="signout" style="margin-top:12px">Sign out</button></div>
  </aside>
  <main>
    <div class="top">
      <div class="search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
        <input id="q" type="search" placeholder="Find an athlete, school or brand" autocomplete="off" aria-label="Search">
        <div class="results" id="results"></div>
      </div>
      <button class="btn go" id="openlog" type="button"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Quick update</span></button>
    </div>
    <div class="view" id="view"></div>
  </main></div>`;
  $('signout').onclick = async () => { await sb.auth.signOut(); };
  $('openlog').onclick = () => openLog('');
  const q = $('q'), res = $('results');
  q.oninput = () => {
    const s = q.value.trim().toLowerCase();
    if (!s) { res.style.display = 'none'; return; }
    const hits = A.filter(a => (fullName(a) + ' ' + a.school + ' ' + a.pos + ' ' + a.schools.map(x => x.n).join(' ') + ' ' + a.deals.map(d => d.b).join(' ')).toLowerCase().includes(s)).slice(0, 6);
    res.innerHTML = hits.map(a => `<a href="#a-${a.id}"><b>${esc(fullName(a))}</b><span>${esc(a.pos)} · ${esc(a.school)}</span></a>`).join('') || '<div class="empty">No matches</div>';
    res.style.display = 'block';
  };
  res.onclick = () => { res.style.display = 'none'; q.value = ''; };
  bindView($('view'));
}
let renderSeq = 0;
async function render() {
  if (!me) return;
  if (!$('view')) shell();
  const h = (location.hash || '#portal').slice(1);
  const a = h.startsWith('a-') ? byId(h.slice(2)) : null;
  const route = a ? (a.lvl === 'hs' ? 'recruiting' : a.lvl === 'pro' ? 'athletes' : 'portal') : (NAV.some(n => n[0] === h) ? h : 'portal');
  const badge = { portal: A.filter(x => x.lvl === 'college' && x.portal?.stage !== 'committed').length, today: alerts().length, tasks: TASKS.filter(t => t.who === me.id && !t.done).length };
  $('nav').innerHTML = NAV.map(([k, t]) => `<a href="#${k}" class="${k === route ? 'on' : ''}">${t}${badge[k] ? `<i>${badge[k]}</i>` : ''}</a>`).join('');
  const seq = ++renderSeq;
  const html = a ? await vAthlete(a) : ({ portal: vPortal, today: vToday, athletes: vAthletes, recruiting: vRecruiting, deals: vDeals, tasks: vTasks, calendar: vCalendar, team: vTeam })[route]();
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
document.addEventListener('click', e => { const r = $('results'); if (r && !e.target.closest('.search')) r.style.display = 'none'; });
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
      <a class="logo" href="#" aria-label="Legacy Sports Advisors"><svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path d="M4 3h7v17h12l-3 7H4z" fill="#f3f2ee"/><path d="M15 3h11l-4 9h-7z" fill="#ff4b2b"/></svg><div><b>Legacy</b><span>Sports Advisors</span></div></a>
      <div><h1>Every athlete, every move, in one place.</h1><p>The team's portal board, recruiting, deals and tasks, with alerts for what needs attention today.</p></div>
      <ul><li><span class="dot" style="background:var(--red)"></span>Portal windows and deadlines</li><li><span class="dot" style="background:var(--gold)"></span>Visits and offers</li><li><span class="dot" style="background:var(--green)"></span>Deals and renewals</li><li><span class="dot" style="background:var(--blue)"></span>Who needs a check-in</li></ul>
    </section>
    <form id="auth" novalidate>
      <h2>${mode === 'up' ? 'Create your account' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h2>
      ${mode === 'up' ? '<div class="field"><label for="a_name">Full name</label><input id="a_name" autocomplete="name"></div>' : ''}
      <div class="field"><label for="a_email">Email</label><input id="a_email" type="email" autocomplete="email"></div>
      ${mode !== 'reset' ? `<div class="field"><label for="a_pass">Password</label><input id="a_pass" type="password" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}"></div>` : ''}
      <p class="err" id="a_err">${esc(msg)}</p>
      <button class="btn go" type="submit">${mode === 'up' ? 'Create account' : mode === 'reset' ? 'Send reset link' : 'Sign in'}</button>
      <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap">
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
  root.innerHTML = `<div class="login"><section class="brand"><div><h1>Set a new password</h1></div></section>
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
