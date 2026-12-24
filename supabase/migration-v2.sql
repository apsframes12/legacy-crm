-- Legacy CRM v2: approval for new sign-ups, outside partners, contact
-- history, ProgramFit, staff school intel, social, media uploads,
-- content queue, contracts and prospects.
-- (Run after: alter type team_role add value 'pending'; ... 'partner';)

-- 1. New sign-ups wait for approval; partners are outside agencies.
create or replace function public.is_team_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin','agent','intern'));
$$;
create or replace function public.is_partner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'partner');
$$;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email, role, can_view_finances, can_view_private)
  select new.id,
         coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
         new.email,
         case when first then 'admin'::team_role else 'pending'::team_role end,
         first, first
  from (select not exists (select 1 from public.profiles where role = 'admin') as first) f
  on conflict (id) do nothing;
  return new;
end $$;
-- Everyone signed in can read their own profile (so pending people see their status).
create policy "read own profile" on public.profiles for select using (id = auth.uid());

-- 2. Contact history lives in updates, with how they were reached.
alter table public.updates add column if not exists contact_method text;

-- 3. ProgramFit: data-science fit per athlete and school.
create table public.program_fit (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid not null references public.athletes(id) on delete cascade,
  school_id   uuid not null references public.schools(id) on delete cascade,
  overall     int check (overall between 0 and 100),
  scores      jsonb not null default '{}',
  notes       text,
  created_at  timestamptz not null default now(),
  unique (athlete_id, school_id)
);

-- 4. First-party intel from LSA staff, per school.
create table public.school_intel (
  id             uuid primary key default gen_random_uuid(),
  school_id      uuid not null unique references public.schools(id) on delete cascade,
  relationship   int check (relationship between 1 and 5),
  position_needs text[] not null default '{}',
  nil_budget     text check (nil_budget in ('low','mid','high')),
  staff_contact  text,
  notes          text,
  is_sample      boolean not null default false,
  updated_by     uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now()
);

-- 5. Social: accounts, follower snapshots, and a feed of posts.
create table public.social_accounts (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid not null references public.athletes(id) on delete cascade,
  platform    text not null check (platform in ('instagram','tiktok','x','youtube','other')),
  handle      text not null,
  url         text,
  created_at  timestamptz not null default now(),
  unique (athlete_id, platform)
);
create table public.social_snapshots (
  id               uuid primary key default gen_random_uuid(),
  account_id       uuid not null references public.social_accounts(id) on delete cascade,
  taken_on         date not null default current_date,
  followers        int not null,
  engagement_rate  numeric(5,2),
  posts            int,
  unique (account_id, taken_on)
);
create table public.social_posts (
  id          uuid primary key default gen_random_uuid(),
  athlete_id  uuid not null references public.athletes(id) on delete cascade,
  platform    text not null,
  posted_on   date not null default current_date,
  caption     text,
  url         text,
  likes       int,
  comments    int,
  views       int,
  created_at  timestamptz not null default now()
);

-- 6. Media from staff and outside partners (photographers, editors).
create table public.athlete_partners (
  athlete_id  uuid not null references public.athletes(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  primary key (athlete_id, profile_id)
);
create table public.media (
  id           uuid primary key default gen_random_uuid(),
  athlete_id   uuid not null references public.athletes(id) on delete cascade,
  uploaded_by  uuid references public.profiles(id) on delete set null,
  file_path    text not null,
  file_name    text,
  mime_type    text,
  caption      text,
  status       text not null default 'new' check (status in ('new','approved','posted','rejected')),
  created_at   timestamptz not null default now()
);
create or replace function public.partner_for(p_athlete uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from athlete_partners where athlete_id = p_athlete and profile_id = auth.uid())
     and public.is_partner();
$$;

-- 7. Posts waiting to go out on the athlete's accounts.
create table public.content_queue (
  id             uuid primary key default gen_random_uuid(),
  athlete_id     uuid not null references public.athletes(id) on delete cascade,
  platforms      text[] not null default '{instagram}',
  caption        text,
  media_ids      uuid[] not null default '{}',
  scheduled_for  timestamptz,
  status         text not null default 'draft' check (status in ('draft','ready','scheduled','posted')),
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now()
);

-- 8. Contracts (finance access only, since they hold money terms).
create table public.contracts (
  id                 uuid primary key default gen_random_uuid(),
  athlete_id         uuid not null references public.athletes(id) on delete cascade,
  title              text not null,
  kind               text not null default 'nil' check (kind in ('agency','nil','marketing','endorsement','other')),
  counterparty       text,
  status             text not null default 'draft' check (status in ('draft','sent','signed','expired','terminated')),
  value_cents        bigint,
  start_date         date,
  end_date           date,
  signed_on          date,
  file_path          text,
  esign_provider     text,
  esign_envelope_id  text,
  notes              text,
  created_by         uuid references public.profiles(id) on delete set null,
  created_at         timestamptz not null default now()
);

-- 9. Prospects and referrals.
create table public.prospects (
  id                    uuid primary key default gen_random_uuid(),
  first_name            text not null,
  last_name             text not null,
  position              text,
  school                text,
  level                 athlete_level not null default 'college',
  grad_year             int,
  referred_by           text,
  referral_source       text,
  stage                 text not null default 'new' check (stage in ('new','contacted','evaluating','meeting','signed','passed')),
  owner_id              uuid references public.profiles(id) on delete set null,
  film_url              text,
  notes                 text,
  next_step             text,
  next_step_on          date,
  converted_athlete_id  uuid references public.athletes(id) on delete set null,
  is_sample             boolean not null default false,
  created_at            timestamptz not null default now()
);

-- 10. Security rules
alter table public.program_fit       enable row level security;
alter table public.school_intel      enable row level security;
alter table public.social_accounts   enable row level security;
alter table public.social_snapshots  enable row level security;
alter table public.social_posts      enable row level security;
alter table public.athlete_partners  enable row level security;
alter table public.media             enable row level security;
alter table public.content_queue     enable row level security;
alter table public.contracts         enable row level security;
alter table public.prospects         enable row level security;
do $$
declare t text;
begin
  foreach t in array array['program_fit','school_intel','social_accounts','social_snapshots','social_posts','content_queue','prospects'] loop
    execute format('create policy "team reads %1$s"  on public.%1$I for select using (public.is_team_member())', t);
    execute format('create policy "team adds %1$s"   on public.%1$I for insert with check (public.is_team_member())', t);
    execute format('create policy "team edits %1$s"  on public.%1$I for update using (public.is_team_member()) with check (public.is_team_member())', t);
    execute format('create policy "team deletes %1$s" on public.%1$I for delete using (public.is_team_member())', t);
  end loop;
end $$;
create policy "team reads partners"  on public.athlete_partners for select using (public.is_team_member() or profile_id = auth.uid());
create policy "admin sets partners"  on public.athlete_partners for all using (public.is_admin()) with check (public.is_admin());
create policy "team reads media"     on public.media for select using (public.is_team_member() or uploaded_by = auth.uid());
create policy "team or partner adds media" on public.media for insert with check (
  uploaded_by = auth.uid() and (public.is_team_member() or public.partner_for(athlete_id)));
create policy "team edits media"     on public.media for update using (public.is_team_member()) with check (public.is_team_member());
create policy "team deletes media"   on public.media for delete using (public.is_team_member());
create policy "money reads contracts"   on public.contracts for select using (public.can_view_finances());
create policy "money adds contracts"    on public.contracts for insert with check (public.can_view_finances());
create policy "money edits contracts"   on public.contracts for update using (public.can_view_finances()) with check (public.can_view_finances());
create policy "admin deletes contracts" on public.contracts for delete using (public.is_admin());
-- Partners can see the names of athletes they're assigned to, nothing else.
create policy "partners read their athletes" on public.athletes for select using (public.partner_for(id));

-- 11. File storage for media and contracts (private bucket).
insert into storage.buckets (id, name, public) values ('athlete-files', 'athlete-files', false) on conflict (id) do nothing;
create policy "team reads files" on storage.objects for select using (
  bucket_id = 'athlete-files' and (
    (public.is_team_member() and (storage.foldername(name))[1] = 'media')
    or (public.can_view_finances() and (storage.foldername(name))[1] = 'contracts')
    or owner = auth.uid()));
create policy "team and partners upload media" on storage.objects for insert with check (
  bucket_id = 'athlete-files' and (
    ((storage.foldername(name))[1] = 'media' and (public.is_team_member() or public.partner_for(((storage.foldername(name))[2])::uuid)))
    or ((storage.foldername(name))[1] = 'contracts' and public.can_view_finances())));
create policy "team deletes files" on storage.objects for delete using (
  bucket_id = 'athlete-files' and public.is_team_member());

-- 12. More proactive alerts: prospect follow-ups and contracts ending.
create or replace function public.generate_alerts_v2()
returns int language plpgsql security definer set search_path = public as $$
declare n int; c int;
begin
  n := public.generate_alerts();
  insert into alerts (user_id, kind, severity, message, link_path, dedupe_key)
  select p.owner_id, 'prospect_followup', case when p.next_step_on < current_date then 'urgent' else 'warning' end::alert_severity,
         'Prospect ' || p.first_name || ' ' || p.last_name || ': ' || coalesce(p.next_step, 'next step') || ' ' ||
         case when p.next_step_on < current_date then 'was due ' || to_char(p.next_step_on, 'Mon DD') else 'is due today' end,
         '/prospects', 'prospect:' || p.id || ':' || current_date
  from prospects p
  where p.stage not in ('signed','passed') and p.next_step_on <= current_date
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key, is_money)
  select k.created_by, k.athlete_id, 'contract_ending', 'warning',
         k.title || ' ends ' || to_char(k.end_date, 'Mon DD') || '. Renew or close out?',
         '/athletes/' || k.athlete_id, 'contract_end:' || k.id, true
  from contracts k
  where k.status = 'signed' and k.end_date between current_date and current_date + 45
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;
  insert into alerts (user_id, athlete_id, kind, severity, message, link_path, dedupe_key)
  select null, m.athlete_id, 'media_new', 'info',
         'New media uploaded for ' || a.first_name || ' ' || a.last_name || '. Review it.',
         '/athletes/' || m.athlete_id, 'media:' || m.id
  from media m join athletes a on a.id = m.athlete_id
  where m.status = 'new'
  on conflict (dedupe_key) do nothing;
  get diagnostics c = row_count; n := n + c;
  return n;
end $$;
revoke execute on function public.generate_alerts_v2() from public, anon, authenticated;
select cron.unschedule('crm-alerts-hourly');
select cron.schedule('crm-alerts-hourly', '5 * * * *', $$select public.generate_alerts_v2();$$);

-- 13. Sample clean-up covers the new sample rows too.
create or replace function public.clear_sample_data()
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Only an admin can clear sample data'; end if;
  delete from key_dates where athlete_id in (select id from athletes where is_sample) or notes = 'sample';
  delete from prospects where is_sample;
  delete from school_intel where is_sample;
  delete from athletes where is_sample;
  get diagnostics n = row_count;
  delete from schools s where not exists (select 1 from recruiting r where r.school_id = s.id)
    and not exists (select 1 from athletes a where a.current_school_id = s.id)
    and not exists (select 1 from portal_entries p where p.committed_school_id = s.id or p.from_school_id = s.id)
    and not exists (select 1 from program_fit f where f.school_id = s.id)
    and not exists (select 1 from school_intel i where i.school_id = s.id);
  return n;
end $$;

revoke execute on function public.is_partner(), public.partner_for(uuid) from public, anon;
grant execute on function public.is_partner(), public.partner_for(uuid) to authenticated;
