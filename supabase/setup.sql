-- =====================================================================
-- Legacy Sports Advisors — Athlete CRM
-- Supabase database setup
--
-- How to use: open your Supabase project > SQL Editor > New query,
-- paste this whole file, and press Run. It is safe to run on a fresh
-- project. Then turn on the pg_cron extension (Database > Extensions)
-- before running the scheduling section at the bottom, if it errors.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Extensions
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto;      -- gen_random_uuid()
create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;  -- fuzzy name search for AI updates

-- ---------------------------------------------------------------------
-- 1. Types
-- ---------------------------------------------------------------------
create type team_role        as enum ('admin', 'agent', 'intern');
create type athlete_level    as enum ('high_school', 'college', 'pro');
create type athlete_status   as enum ('prospect', 'active', 'inactive');
create type company_tag      as enum ('Legacy', 'AthleteX', 'Both');
create type recruit_stage    as enum ('interest', 'contact', 'offer', 'unofficial_visit',
                                      'official_visit', 'committed', 'signed',
                                      'decommitted', 'declined');
create type portal_stage     as enum ('considering', 'entered', 'visiting',
                                      'committed', 'withdrawn');
create type deal_stage       as enum ('lead', 'negotiating', 'signed', 'active',
                                      'completed', 'lost');
create type deal_kind        as enum ('nil', 'endorsement', 'appearance', 'social',
                                      'merch', 'camp', 'other');
create type payment_stage    as enum ('scheduled', 'invoiced', 'paid', 'late', 'cancelled');
create type task_stage       as enum ('todo', 'doing', 'done');
create type task_priority    as enum ('low', 'normal', 'high', 'urgent');
create type update_category  as enum ('recruiting', 'portal', 'deal', 'academic',
                                      'health', 'contact', 'media', 'general');
create type update_source    as enum ('manual', 'quick_update', 'assistant', 'system');
create type key_date_kind    as enum ('portal_window', 'signing_day', 'dead_period',
                                      'quiet_period', 'visit', 'game', 'deadline',
                                      'meeting', 'other');
create type alert_severity   as enum ('info', 'warning', 'urgent');

-- ---------------------------------------------------------------------
-- 2. Team members (one row per login)
-- ---------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key references auth.users(id) on delete cascade,
  full_name          text not null,
  email              text,
  role               team_role not null default 'intern',
  can_view_finances  boolean not null default false,  -- deals amounts, payments
  can_view_private   boolean not null default false,  -- DOB, home address, guardian contact
  digest_enabled     boolean not null default true,
  created_at         timestamptz not null default now()
);

-- New sign-ups get a profile automatically. They start as 'intern'
-- with no money/private access until an admin upgrades them.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- The very first person to sign up becomes the admin; everyone after
  -- starts as an intern until an admin changes them.
  insert into public.profiles (id, full_name, email, role, can_view_finances, can_view_private)
  select new.id,
         coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
         new.email,
         case when first then 'admin'::team_role else 'intern'::team_role end,
         first, first
  from (select not exists (select 1 from public.profiles where role = 'admin') as first) f
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Access helpers used by the security rules below
create or replace function public.is_team_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid());
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.can_view_finances()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                 where id = auth.uid() and (role = 'admin' or can_view_finances));
$$;

create or replace function public.can_view_private()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles
                 where id = auth.uid() and (role = 'admin' or can_view_private));
$$;

-- ---------------------------------------------------------------------
-- 3. Schools (high schools, colleges, pro teams)
-- ---------------------------------------------------------------------
create table public.schools (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  short_name  text,
  kind        text not null default 'college' check (kind in ('high_school', 'college', 'pro')),
  division    text,            -- FBS, FCS, D2, D3, NAIA, JUCO, NFL, 6A ...
  conference  text,
  city        text,
  state       text,
  logo_url    text,
  created_at  timestamptz not null default now(),
  unique (name, kind)
);

-- ---------------------------------------------------------------------
-- 4. Athletes
-- ---------------------------------------------------------------------
create table public.athletes (
  id                  uuid primary key default gen_random_uuid(),
  first_name          text not null,
  last_name           text not null,
  preferred_name      text,
  level               athlete_level not null,
  status              athlete_status not null default 'active',
  company             company_tag not null default 'Legacy',
  sport               text not null default 'Football',
  position            text,
  current_school_id   uuid references public.schools(id) on delete set null,
  grad_year           int,           -- HS class year
  eligibility_left    int,           -- college years of eligibility left
  jersey_number       text,
  height_inches       int,
  weight_lbs          int,
  hometown            text,
  home_state          text,
  is_minor            boolean not null default false,
  primary_agent_id    uuid references public.profiles(id) on delete set null,
  photo_url           text,
  instagram           text,
  x_handle            text,
  film_url            text,          -- Hudl / YouTube highlights
  bio                 text,
  contact_every_days  int not null default 14,  -- "no contact" alert threshold
  last_contacted_at   timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index athletes_name_trgm on public.athletes
  using gin ((first_name || ' ' || last_name) extensions.gin_trgm_ops);

-- Sensitive personal details live in their own table so they can be
-- locked down separately (minors' details especially).
create table public.athlete_private (
  athlete_id      uuid primary key references public.athletes(id) on delete cascade,
  date_of_birth   date,
  phone           text,
  email           text,
  home_address    text,
  guardian_name   text,
  guardian_phone  text,
  guardian_email  text,
  gpa             numeric(3,2),
  notes           text,
  updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 5. Recruiting (mostly high school) and transfer portal (college)
-- ---------------------------------------------------------------------
create table public.recruiting (
  id            uuid primary key default gen_random_uuid(),
  athlete_id    uuid not null references public.athletes(id) on delete cascade,
  school_id     uuid not null references public.schools(id) on delete cascade,
  stage         recruit_stage not null default 'interest',
  offer_date    date,
  visit_date    date,
  coach_name    text,
  coach_contact text,
  fit_score     int check (fit_score between 0 and 100),  -- ProgramFit can fill this
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (athlete_id, school_id)
);

create table public.portal_entries (
  id                  uuid primary key default gen_random_uuid(),
  athlete_id          uuid not null references public.athletes(id) on delete cascade,
  from_school_id      uuid references public.schools(id) on delete set null,
  stage               portal_stage not null default 'considering',
  window_label        text,           -- e.g. "Winter 2027"
  entered_on          date,
  committed_school_id uuid references public.schools(id) on delete set null,
  committed_on        date,
  announcement_posted boolean not null default false,  -- portal graphic posted?
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 6. Deals, payments and business opportunities (money side)
-- ---------------------------------------------------------------------
create table public.deals (
  id              uuid primary key default gen_random_uuid(),
  athlete_id      uuid not null references public.athletes(id) on delete cascade,
  brand           text not null,
  kind            deal_kind not null default 'nil',
  stage           deal_stage not null default 'lead',
  value_cents     bigint,
  commission_pct  numeric(5,2),
  start_date      date,
  end_date        date,
  deliverables    text,
  owner_id        uuid references public.profiles(id) on delete set null,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.deal_payments (
  id            uuid primary key default gen_random_uuid(),
  deal_id       uuid not null references public.deals(id) on delete cascade,
  amount_cents  bigint not null,
  due_date      date,
  paid_on       date,
  stage         payment_stage not null default 'scheduled',
  notes         text,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 7. Contacts (parents, coaches, trainers, brand people)
-- ---------------------------------------------------------------------
create table public.contacts (
  id            uuid primary key default gen_random_uuid(),
  athlete_id    uuid references public.athletes(id) on delete cascade,
  school_id     uuid references public.schools(id) on delete set null,
  name          text not null,
  relationship  text,      -- parent, HC, position coach, recruiting coordinator, trainer, brand
  phone         text,
  email         text,
  notes         text,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 8. Updates feed (the timeline on each athlete)
-- ---------------------------------------------------------------------
create table public.updates (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid references public.athletes(id) on delete cascade,
  author_id   uuid references public.profiles(id) on delete set null,
  source      update_source not null default 'manual',
  category    update_category not null default 'general',
  body        text not null,
  is_pinned   boolean not null default false,
  created_at  timestamptz not null default now()
);
create index updates_athlete_idx on public.updates (athlete_id, created_at desc);

-- ---------------------------------------------------------------------
-- 9. Tasks
-- ---------------------------------------------------------------------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  details       text,
  athlete_id    uuid references public.athletes(id) on delete set null,
  assigned_to   uuid references public.profiles(id) on delete set null,
  created_by    uuid references public.profiles(id) on delete set null,
  source        update_source not null default 'manual',
  priority      task_priority not null default 'normal',
  stage         task_stage not null default 'todo',
  due_date      date,
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index tasks_assignee_idx on public.tasks (assigned_to, stage, due_date);

-- ---------------------------------------------------------------------
-- 10. Key dates (portal windows, signing days, visits, deadlines)
-- ---------------------------------------------------------------------
create table public.key_dates (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  kind        key_date_kind not null default 'other',
  starts_on   date not null,
  ends_on     date,
  applies_to  athlete_level,   -- null = everyone
  athlete_id  uuid references public.athletes(id) on delete cascade,
  notes       text,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 11. Smart alerts (written by the scheduled job, read by the app)
-- ---------------------------------------------------------------------
create table public.alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references public.profiles(id) on delete cascade,  -- null = whole team
  athlete_id    uuid references public.athletes(id) on delete cascade,
  kind          text not null,
  severity      alert_severity not null default 'info',
  message       text not null,
  link_path     text,          -- e.g. /athletes/<id>
  dedupe_key    text unique,   -- stops the same alert being created twice
  is_money      boolean not null default false,
  dismissed_at  timestamptz,
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 12. Quick-update inbox (raw text from the app box or an AI assistant)
-- ---------------------------------------------------------------------
create table public.inbox (
  id            uuid primary key default gen_random_uuid(),
  raw_text      text not null,
  submitted_by  uuid references public.profiles(id) on delete set null,
  source        update_source not null default 'quick_update',
  status        text not null default 'pending' check (status in ('pending', 'processed', 'needs_review', 'failed')),
  result        jsonb,         -- what the AI filed: updates, tasks, dates
  created_at    timestamptz not null default now(),
  processed_at  timestamptz
);

-- ---------------------------------------------------------------------
-- 13. Housekeeping triggers
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger t_athletes_touch   before update on public.athletes       for each row execute function public.touch_updated_at();
create trigger t_private_touch    before update on public.athlete_private for each row execute function public.touch_updated_at();
create trigger t_recruiting_touch before update on public.recruiting     for each row execute function public.touch_updated_at();
create trigger t_portal_touch     before update on public.portal_entries for each row execute function public.touch_updated_at();
create trigger t_deals_touch      before update on public.deals          for each row execute function public.touch_updated_at();
create trigger t_tasks_touch      before update on public.tasks          for each row execute function public.touch_updated_at();

-- Completing a task stamps completed_at
create or replace function public.stamp_task_done()
returns trigger language plpgsql as $$
begin
  if new.stage = 'done' and (old.stage is distinct from 'done') then
    new.completed_at := now();
  elsif new.stage <> 'done' then
    new.completed_at := null;
  end if;
  return new;
end $$;
create trigger t_tasks_done before update on public.tasks
  for each row execute function public.stamp_task_done();

-- Logging a "contact" update resets the athlete's no-contact clock
create or replace function public.bump_last_contacted()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category = 'contact' and new.athlete_id is not null then
    update athletes set last_contacted_at = new.created_at where id = new.athlete_id;
  end if;
  return new;
end $$;
create trigger t_updates_contact after insert on public.updates
  for each row execute function public.bump_last_contacted();

-- Portal and recruiting changes post themselves to the athlete's feed
create or replace function public.log_portal_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    insert into updates (athlete_id, author_id, source, category, body)
    values (new.athlete_id, auth.uid(), 'system', 'portal',
            'Portal status is now: ' || new.stage::text);
  end if;
  return new;
end $$;
create trigger t_portal_log after insert or update on public.portal_entries
  for each row execute function public.log_portal_change();

create or replace function public.log_recruiting_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare s text;
begin
  if tg_op = 'INSERT' or new.stage is distinct from old.stage then
    select name into s from schools where id = new.school_id;
    insert into updates (athlete_id, author_id, source, category, body)
    values (new.athlete_id, auth.uid(), 'system', 'recruiting',
            coalesce(s, 'A school') || ': ' || replace(new.stage::text, '_', ' '));
  end if;
  return new;
end $$;
create trigger t_recruiting_log after insert or update on public.recruiting
  for each row execute function public.log_recruiting_change();

-- ---------------------------------------------------------------------
-- 14. Security rules (row-level security)
--   * Only logged-in team members see anything.
--   * Deals and payments: admins plus anyone with can_view_finances.
--   * athlete_private: admins plus anyone with can_view_private.
--   * Only admins delete records and change people's roles.
-- ---------------------------------------------------------------------
alter table public.profiles        enable row level security;
alter table public.schools         enable row level security;
alter table public.athletes        enable row level security;
alter table public.athlete_private enable row level security;
alter table public.recruiting      enable row level security;
alter table public.portal_entries  enable row level security;
alter table public.deals           enable row level security;
alter table public.deal_payments   enable row level security;
alter table public.contacts        enable row level security;
alter table public.updates         enable row level security;
alter table public.tasks           enable row level security;
alter table public.key_dates       enable row level security;
alter table public.alerts          enable row level security;
alter table public.inbox           enable row level security;

-- profiles
create policy "team reads profiles"   on public.profiles for select using (public.is_team_member());
create policy "admin manages profiles" on public.profiles for all using (public.is_admin()) with check (public.is_admin());
create policy "edit own name"          on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid());
-- Stop non-admins from raising their own role or access flags
create or replace function public.guard_profile_changes()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null and (
       new.role is distinct from old.role
    or new.can_view_finances is distinct from old.can_view_finances
    or new.can_view_private is distinct from old.can_view_private) then
    raise exception 'Only an admin can change roles or access';
  end if;
  return new;
end $$;
create trigger t_profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_changes();

-- Shared tables: whole team reads and writes, admins delete
do $$
declare t text;
begin
  foreach t in array array['schools','athletes','recruiting','portal_entries',
                           'contacts','updates','tasks','key_dates'] loop
    execute format('create policy "team reads %1$s"  on public.%1$I for select using (public.is_team_member())', t);
    execute format('create policy "team adds %1$s"   on public.%1$I for insert with check (public.is_team_member())', t);
    execute format('create policy "team edits %1$s"  on public.%1$I for update using (public.is_team_member()) with check (public.is_team_member())', t);
    execute format('create policy "admin deletes %1$s" on public.%1$I for delete using (public.is_admin())', t);
  end loop;
end $$;

-- Private athlete details
create policy "private read"   on public.athlete_private for select using (public.can_view_private());
create policy "private add"    on public.athlete_private for insert with check (public.can_view_private());
create policy "private edit"   on public.athlete_private for update using (public.can_view_private()) with check (public.can_view_private());
create policy "private delete" on public.athlete_private for delete using (public.is_admin());

-- Money
create policy "money read deals"   on public.deals for select using (public.can_view_finances());
create policy "money add deals"    on public.deals for insert with check (public.can_view_finances());
create policy "money edit deals"   on public.deals for update using (public.can_view_finances()) with check (public.can_view_finances());
create policy "money delete deals" on public.deals for delete using (public.is_admin());
create policy "money read pay"     on public.deal_payments for select using (public.can_view_finances());
create policy "money add pay"      on public.deal_payments for insert with check (public.can_view_finances());
create policy "money edit pay"     on public.deal_payments for update using (public.can_view_finances()) with check (public.can_view_finances());
create policy "money delete pay"   on public.deal_payments for delete using (public.is_admin());

-- A money-free view of deals so everyone can see that a deal exists
-- (brand, stage, dates, deliverables) without the dollar amounts.
create or replace view public.deals_public
with (security_invoker = false) as
  select id, athlete_id, brand, kind, stage, start_date, end_date, deliverables, owner_id
  from public.deals
  where public.is_team_member();
grant select on public.deals_public to authenticated;

-- Alerts: your own plus team-wide ones; money alerts only for money people
create policy "read my alerts" on public.alerts for select using (
  public.is_team_member()
  and (user_id is null or user_id = auth.uid())
  and (not is_money or public.can_view_finances()));
create policy "dismiss my alerts" on public.alerts for update using (
  public.is_team_member() and (user_id is null or user_id = auth.uid()))
  with check (public.is_team_member());

-- Inbox: team submits, sees own submissions; admins see all
create policy "submit to inbox" on public.inbox for insert with check (public.is_team_member() and submitted_by = auth.uid());
create policy "read inbox"      on public.inbox for select using (submitted_by = auth.uid() or public.is_admin());

-- ---------------------------------------------------------------------
-- 15. Functions AI assistants (and the quick-update box) call
--     Claude, Mr. Malloy's assistant, etc. call these through the
--     Supabase connector or the API while signed in as a team member.
-- ---------------------------------------------------------------------

-- Find an athlete by a loose name like "DJ", "Adams" or "D.J. Adams"
create or replace function public.find_athlete(p_name text)
returns uuid language sql stable security invoker set search_path = public, extensions as $$
  select id from athletes
  where (first_name || ' ' || last_name) ilike '%' || p_name || '%'
     or coalesce(preferred_name, '') ilike '%' || p_name || '%'
     or last_name ilike p_name
  order by similarity(first_name || ' ' || last_name, p_name) desc
  limit 1;
$$;

-- Find a team member by first name or full name
create or replace function public.find_member(p_name text)
returns uuid language sql stable security invoker set search_path = public as $$
  select id from profiles
  where full_name ilike '%' || p_name || '%'
  order by length(full_name)
  limit 1;
$$;

create or replace function public.add_update(
  p_athlete   text,
  p_body      text,
  p_category  update_category default 'general',
  p_source    update_source default 'assistant')
returns uuid language plpgsql security invoker set search_path = public as $$
declare a uuid; u uuid;
begin
  if not public.is_team_member() then raise exception 'Not a team member'; end if;
  a := public.find_athlete(p_athlete);
  if a is null then raise exception 'No athlete matches "%"', p_athlete; end if;
  insert into updates (athlete_id, author_id, source, category, body)
  values (a, auth.uid(), p_source, p_category, p_body) returning id into u;
  return u;
end $$;

create or replace function public.add_task(
  p_title     text,
  p_assignee  text default null,
  p_athlete   text default null,
  p_due       date default null,
  p_priority  task_priority default 'normal',
  p_details   text default null,
  p_source    update_source default 'assistant')
returns uuid language plpgsql security invoker set search_path = public as $$
declare t uuid;
begin
  if not public.is_team_member() then raise exception 'Not a team member'; end if;
  insert into tasks (title, details, athlete_id, assigned_to, created_by, due_date, priority, source)
  values (p_title, p_details,
          case when p_athlete  is not null then public.find_athlete(p_athlete) end,
          coalesce(case when p_assignee is not null then public.find_member(p_assignee) end, auth.uid()),
          auth.uid(), p_due, p_priority, p_source)
  returning id into t;
  return t;
end $$;

-- One call that gives an assistant (or the app's "Ask" box) a full
-- picture of an athlete, respecting the caller's access.
create or replace function public.athlete_snapshot(p_athlete text)
returns jsonb language plpgsql stable security invoker set search_path = public as $$
declare a uuid; r jsonb;
begin
  a := public.find_athlete(p_athlete);
  if a is null then return null; end if;
  select jsonb_build_object(
    'athlete',    to_jsonb(x.*),
    'school',     (select to_jsonb(s.*) from schools s where s.id = x.current_school_id),
    'recruiting', (select coalesce(jsonb_agg(to_jsonb(rc.*) || jsonb_build_object('school', sc.name)), '[]')
                     from recruiting rc join schools sc on sc.id = rc.school_id where rc.athlete_id = a),
    'portal',     (select coalesce(jsonb_agg(to_jsonb(p.*)), '[]') from portal_entries p where p.athlete_id = a),
    'deals',      (select coalesce(jsonb_agg(to_jsonb(d.*)), '[]') from deals d where d.athlete_id = a),
    'open_tasks', (select coalesce(jsonb_agg(to_jsonb(t.*)), '[]') from tasks t where t.athlete_id = a and t.stage <> 'done'),
    'recent_updates', (select coalesce(jsonb_agg(to_jsonb(u.*) order by u.created_at desc), '[]')
                         from (select * from updates where athlete_id = a order by created_at desc limit 15) u)
  ) into r
  from athletes x where x.id = a;
  return r;
end $$;

grant execute on function public.find_athlete(text), public.find_member(text),
  public.add_update(text, text, update_category, update_source),
  public.add_task(text, text, text, date, task_priority, text, update_source),
  public.athlete_snapshot(text) to authenticated;

-- ---------------------------------------------------------------------
-- 16. The proactive engine: builds alerts. Runs every hour (section 17).
-- ---------------------------------------------------------------------
create or replace function public.generate_alerts()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; c int;
begin
  -- Overdue tasks -> the person they're assigned to
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select t.assigned_to, t.athlete_id, 'task_overdue', 'urgent',
         'Overdue: ' || t.title, '/tasks', 'task_overdue:' || t.id || ':' || current_date
  from tasks t
  where t.stage <> 'done' and t.due_date < current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Tasks due today
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select t.assigned_to, t.athlete_id, 'task_due_today', 'warning',
         'Due today: ' || t.title, '/tasks', 'task_due:' || t.id || ':' || current_date
  from tasks t
  where t.stage <> 'done' and t.due_date = current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Athletes nobody has contacted in their contact window -> their agent
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select a.primary_agent_id, a.id, 'no_contact', 'warning',
         'No contact with ' || a.first_name || ' ' || a.last_name || ' in ' ||
           coalesce(extract(day from now() - a.last_contacted_at)::int::text || ' days', 'a while'),
         '/athletes/' || a.id,
         'no_contact:' || a.id || ':' || to_char(current_date, 'IYYY-IW')
  from athletes a
  where a.status = 'active'
    and (a.last_contacted_at is null or a.last_contacted_at < now() - make_interval(days => a.contact_every_days))
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Deals ending in the next 30 days (money alert)
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key, is_money)
  select d.owner_id, d.athlete_id, 'deal_ending', 'warning',
         d.brand || ' deal ends ' || to_char(d.end_date, 'Mon DD') || '. Renew or replace?',
         '/athletes/' || d.athlete_id || '?tab=deals', 'deal_ending:' || d.id, true
  from deals d
  where d.stage in ('signed', 'active') and d.end_date between current_date and current_date + 30
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Payments past due (money alert)
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key, is_money)
  select d.owner_id, d.athlete_id, 'payment_late', 'urgent',
         d.brand || ' payment was due ' || to_char(p.due_date, 'Mon DD'),
         '/athletes/' || d.athlete_id || '?tab=deals', 'payment_late:' || p.id, true
  from deal_payments p join deals d on d.id = p.deal_id
  where p.stage in ('scheduled', 'invoiced') and p.due_date < current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Key dates in the next 14 days (portal windows, signing days, visits)
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select null, k.athlete_id, 'key_date', case when k.starts_on <= current_date + 3 then 'urgent' else 'info' end::alert_severity,
         k.title || ' ' || case when k.starts_on = current_date then 'is today'
                                else 'in ' || (k.starts_on - current_date) || ' days' end,
         '/calendar', 'key_date:' || k.id || ':' || case when k.starts_on <= current_date + 3 then 'soon' else 'ahead' end
  from key_dates k
  where k.starts_on between current_date and current_date + 14
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- College athletes thinking about the portal while a window is open
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select a.primary_agent_id, a.id, 'portal_window_open', 'urgent',
         k.title || ' is open and ' || a.first_name || ' ' || a.last_name || ' is still "considering". Decide on entry.',
         '/athletes/' || a.id || '?tab=recruiting', 'portal_open:' || a.id || ':' || k.id
  from key_dates k
  join athletes a on a.level = 'college'
  join portal_entries p on p.athlete_id = a.id and p.stage = 'considering'
  where k.kind = 'portal_window' and current_date between k.starts_on and coalesce(k.ends_on, k.starts_on)
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Committed in the portal but no announcement posted yet
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select a.primary_agent_id, a.id, 'announcement_needed', 'info',
         a.first_name || ' ' || a.last_name || ' committed. Portal graphic not posted yet.',
         '/athletes/' || a.id, 'announce:' || p.id
  from portal_entries p join athletes a on a.id = p.athlete_id
  where p.stage = 'committed' and not p.announcement_posted
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  -- Quick updates the AI couldn't file confidently
  insert into alerts (user_id, kind, severity, message, link_path, dedupe_key)
  select i.submitted_by, 'inbox_review', 'warning',
         'An update needs a quick look before it''s filed', '/inbox', 'inbox:' || i.id
  from inbox i where i.status = 'needs_review'
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;

  return n;
end $$;

-- Per-person daily digest data (the digest Edge Function emails this)
create or replace function public.digest_for(p_user uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'person', (select full_name from profiles where id = p_user),
    'tasks_today_or_late', (select coalesce(jsonb_agg(jsonb_build_object(
        'title', t.title, 'due', t.due_date, 'priority', t.priority,
        'athlete', (select first_name || ' ' || last_name from athletes where id = t.athlete_id))
        order by t.due_date), '[]')
      from tasks t where t.assigned_to = p_user and t.stage <> 'done' and t.due_date <= current_date),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('severity', a.severity, 'message', a.message)
        order by a.created_at desc), '[]')
      from alerts a
      join profiles me on me.id = p_user
      where a.dismissed_at is null and a.created_at > now() - interval '1 day'
        and (a.user_id is null or a.user_id = p_user)
        and (not a.is_money or me.role = 'admin' or me.can_view_finances)),
    'new_updates', (select coalesce(jsonb_agg(jsonb_build_object(
        'athlete', (select first_name || ' ' || last_name from athletes where id = u.athlete_id),
        'body', u.body) order by u.created_at desc), '[]')
      from updates u where u.created_at > now() - interval '1 day')
  );
$$;
revoke execute on function public.digest_for(uuid) from public, anon, authenticated;
revoke execute on function public.generate_alerts() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 17. Schedule (needs the pg_cron extension turned on)
-- ---------------------------------------------------------------------
create extension if not exists pg_cron;
select cron.schedule('crm-alerts-hourly', '5 * * * *', $$select public.generate_alerts();$$);
-- The daily digest is sent by a Supabase Edge Function ("daily-digest")
-- scheduled for 7:00 AM Central, which calls digest_for() for each
-- profile with digest_enabled and emails it. Lovable will build it.

-- ---------------------------------------------------------------------
-- 18. Starter data you can keep
-- ---------------------------------------------------------------------
-- Add official dates here once confirmed (NCAA portal windows,
-- early/regular signing days, dead periods). Example shape:
-- insert into public.key_dates (title, kind, starts_on, ends_on, applies_to)
-- values ('Winter transfer portal window', 'portal_window', 'YYYY-MM-DD', 'YYYY-MM-DD', 'college');

-- After everyone signs up, make Mr. Malloy the admin, e.g.:
-- update public.profiles set role = 'admin' where email = '<his email>';
-- update public.profiles set role = 'agent', can_view_finances = true, can_view_private = true where email = '<your email>';

-- ---------------------------------------------------------------------
-- 19. Changes applied after the first setup (Dec 23)
-- ---------------------------------------------------------------------
-- Replace the money-free view with a function (Supabase flags definer views).
drop view if exists public.deals_public;
create or replace function public.deals_overview()
returns table (id uuid, athlete_id uuid, brand text, kind deal_kind, stage deal_stage, start_date date, end_date date, deliverables text, owner_id uuid)
language sql stable security definer set search_path = public as $$
  select id, athlete_id, brand, kind, stage, start_date, end_date, deliverables, owner_id
  from deals where public.is_team_member();
$$;
revoke execute on function public.deals_overview() from public, anon;
grant execute on function public.deals_overview() to authenticated;

-- Sample athletes are flagged so an admin can clear them in one click.
alter table public.athletes add column if not exists is_sample boolean not null default false;
create or replace function public.clear_sample_data()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Only an admin can clear sample data'; end if;
  delete from key_dates where athlete_id in (select id from athletes where is_sample) or notes = 'sample';
  delete from athletes where is_sample;
  get diagnostics n = row_count;
  delete from schools s where not exists (select 1 from recruiting r where r.school_id = s.id)
    and not exists (select 1 from athletes a where a.current_school_id = s.id)
    and not exists (select 1 from portal_entries p where p.committed_school_id = s.id or p.from_school_id = s.id);
  return n;
end $$;

-- Lock down internal functions.
revoke execute on function public.bump_last_contacted(), public.guard_profile_changes(), public.handle_new_user(), public.log_portal_change(), public.log_recruiting_change(), public.touch_updated_at(), public.stamp_task_done() from public, anon, authenticated;
revoke execute on function public.is_team_member(), public.is_admin(), public.can_view_finances(), public.can_view_private(), public.clear_sample_data() from public, anon;
grant execute on function public.is_team_member(), public.is_admin(), public.can_view_finances(), public.can_view_private(), public.clear_sample_data() to authenticated;
