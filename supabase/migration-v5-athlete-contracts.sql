-- Legacy ARM v5: athlete contract page.
-- Athletes sign in with one email and password and see only their own contract PDF and a question box.
-- They are never team members, so every existing ARM rule already shuts them out. These tables and rules
-- give them exactly two things: their own published contract files, and the approved answers for them.
-- (Run "alter type team_role add value if not exists 'athlete';" first, on its own.)

create table if not exists public.athlete_logins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists athlete_logins_athlete on public.athlete_logins(athlete_id);

create table if not exists public.athlete_invites (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  claimed_by uuid references auth.users(id) on delete set null,
  claimed_at timestamptz
);
create unique index if not exists athlete_invites_email on public.athlete_invites(email);

create table if not exists public.contract_qa (
  id uuid primary key default gen_random_uuid(),
  qa_set text not null,
  sort int not null default 0,
  topic text,
  question text not null,
  aliases text[] not null default '{}',
  answer text not null,
  section text not null,
  unsure boolean not null default false,
  review_note text,
  approved boolean not null default false,
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists contract_qa_set on public.contract_qa(qa_set, sort);

create table if not exists public.portal_contracts (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  title text not null,
  file_path text not null,
  qa_set text not null default 'lsa_nil_v1',
  published boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  first_viewed_at timestamptz,
  check (split_part(file_path, '/', 1) = 'portal' and split_part(file_path, '/', 2) = athlete_id::text)
);
create index if not exists portal_contracts_athlete on public.portal_contracts(athlete_id);

create table if not exists public.contract_questions (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  portal_contract_id uuid references public.portal_contracts(id) on delete set null,
  asked_by uuid references auth.users(id) on delete set null,
  question text not null,
  matched_qa_id uuid references public.contract_qa(id) on delete set null,
  answered boolean not null default false,
  is_test boolean not null default false,
  status text not null default 'open' check (status in ('open', 'done')),
  task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by uuid references public.profiles(id) on delete set null
);
create index if not exists contract_questions_athlete on public.contract_questions(athlete_id, created_at desc);

-- who is this athlete login (null for everyone else)
create or replace function public.my_athlete_id() returns uuid
language sql stable security definer set search_path = public as $$
  select l.athlete_id from athlete_logins l join profiles p on p.id = l.user_id
  where l.user_id = auth.uid() and p.role = 'athlete' limit 1;
$$;

-- staff who handle an athlete's contracts: deal access plus access to that athlete
create or replace function public.can_manage_portal(p_athlete uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_view_finances() and public.can_see_athlete(p_athlete);
$$;

-- profiles guard: only an admin changes roles, except the athlete claim below (pending -> athlete, nothing else)
create or replace function public.guard_profile_changes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.athlete_claim', true), '') = 'on'
     and old.role in ('pending', 'athlete') and new.role = 'athlete'
     and new.can_view_finances is not distinct from old.can_view_finances
     and new.can_view_private is not distinct from old.can_view_private then
    return new;
  end if;
  if not public.is_admin() and auth.uid() is not null and (
       new.role is distinct from old.role
    or new.can_view_finances is distinct from old.can_view_finances
    or new.can_view_private is distinct from old.can_view_private
    or new.signup_app is distinct from old.signup_app) then
    raise exception 'Only an admin can change roles or access';
  end if;
  return new;
end $$;

-- An athlete signs in; if their confirmed email matches an invite, the login is linked to that athlete.
-- Never touches staff, partners or anyone already approved for something else.
create or replace function public.claim_athlete_access() returns uuid
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_email text; v_conf timestamptz; v_role team_role; v_inv record; v_have uuid;
begin
  if v_uid is null then return null; end if;
  select role into v_role from profiles where id = v_uid;
  if v_role is null or v_role not in ('pending', 'athlete') then return null; end if;
  v_have := public.my_athlete_id();
  if v_have is not null then return v_have; end if;
  select lower(email), email_confirmed_at into v_email, v_conf from auth.users where id = v_uid;
  if v_email is null or v_conf is null then return null; end if;
  select * into v_inv from athlete_invites where email = v_email and (claimed_by is null or claimed_by = v_uid) limit 1;
  if not found then return null; end if;
  perform set_config('app.athlete_claim', 'on', true);
  update profiles set role = 'athlete', signup_app = 'athlete' where id = v_uid;
  perform set_config('app.athlete_claim', 'off', true);
  insert into athlete_logins(user_id, athlete_id) values (v_uid, v_inv.athlete_id)
    on conflict (user_id) do update set athlete_id = excluded.athlete_id;
  update athlete_invites set claimed_by = v_uid, claimed_at = now() where id = v_inv.id;
  return v_inv.athlete_id;
end $$;

-- the athlete's first name for the greeting, and nothing else about their record
create or replace function public.my_athlete_name() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(a.preferred_name, ''), a.first_name) from athletes a where a.id = public.my_athlete_id();
$$;

create or replace function public.mark_contract_viewed(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update portal_contracts set first_viewed_at = coalesce(first_viewed_at, now())
  where id = p_id and published and athlete_id = public.my_athlete_id();
$$;

-- approvals are stamped by the database
create or replace function public.stamp_qa() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if new.approved and (tg_op = 'INSERT' or not old.approved
      or new.question is distinct from old.question or new.answer is distinct from old.answer
      or new.aliases is distinct from old.aliases or new.section is distinct from old.section) then
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  if not new.approved then new.approved_by := null; new.approved_at := null; end if;
  return new;
end $$;
drop trigger if exists t_contract_qa_stamp on public.contract_qa;
create trigger t_contract_qa_stamp before insert or update on public.contract_qa for each row execute function public.stamp_qa();

revoke execute on function public.claim_athlete_access(), public.my_athlete_id(), public.my_athlete_name(), public.mark_contract_viewed(uuid), public.can_manage_portal(uuid) from anon, public;
grant execute on function public.claim_athlete_access(), public.my_athlete_id(), public.my_athlete_name(), public.mark_contract_viewed(uuid), public.can_manage_portal(uuid) to authenticated;

alter table public.athlete_logins enable row level security;
alter table public.athlete_invites enable row level security;
alter table public.contract_qa enable row level security;
alter table public.portal_contracts enable row level security;
alter table public.contract_questions enable row level security;

drop policy if exists "read athlete logins" on public.athlete_logins;
create policy "read athlete logins" on public.athlete_logins for select using (user_id = auth.uid() or public.can_manage_portal(athlete_id));
drop policy if exists "staff removes athlete logins" on public.athlete_logins;
create policy "staff removes athlete logins" on public.athlete_logins for delete using (public.can_manage_portal(athlete_id));

drop policy if exists "staff manages athlete invites" on public.athlete_invites;
create policy "staff manages athlete invites" on public.athlete_invites for all using (public.can_manage_portal(athlete_id)) with check (public.can_manage_portal(athlete_id));

drop policy if exists "read contract answers" on public.contract_qa;
create policy "read contract answers" on public.contract_qa for select using (
  public.is_team_member() or (approved and exists (select 1 from public.portal_contracts pc
    where pc.qa_set = contract_qa.qa_set and pc.published and pc.athlete_id = public.my_athlete_id())));
drop policy if exists "admin writes contract answers" on public.contract_qa;
create policy "admin writes contract answers" on public.contract_qa for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "staff manages athlete contracts" on public.portal_contracts;
create policy "staff manages athlete contracts" on public.portal_contracts for all using (public.can_manage_portal(athlete_id)) with check (public.can_manage_portal(athlete_id));
drop policy if exists "athlete reads own contracts" on public.portal_contracts;
create policy "athlete reads own contracts" on public.portal_contracts for select using (published and athlete_id = public.my_athlete_id());

drop policy if exists "read contract questions" on public.contract_questions;
create policy "read contract questions" on public.contract_questions for select using (
  public.can_manage_portal(athlete_id) or (asked_by = auth.uid() and athlete_id = public.my_athlete_id() and not is_test));
drop policy if exists "staff updates contract questions" on public.contract_questions;
create policy "staff updates contract questions" on public.contract_questions for update using (public.can_manage_portal(athlete_id)) with check (public.can_manage_portal(athlete_id));
drop policy if exists "admin deletes contract questions" on public.contract_questions;
create policy "admin deletes contract questions" on public.contract_questions for delete using (public.is_admin());

-- files: athlete contract PDFs live under portal/<athlete id>/ in the private athlete-files bucket
drop policy if exists "staff reads athlete contract files" on storage.objects;
create policy "staff reads athlete contract files" on storage.objects for select using (
  bucket_id = 'athlete-files' and (storage.foldername(name))[1] = 'portal' and public.can_view_finances() and public.can_see_athlete_path(name));
drop policy if exists "athlete reads own contract file" on storage.objects;
create policy "athlete reads own contract file" on storage.objects for select using (
  bucket_id = 'athlete-files' and (storage.foldername(name))[1] = 'portal' and exists (select 1 from public.portal_contracts pc
    where pc.file_path = objects.name and pc.published and pc.athlete_id = public.my_athlete_id()));
drop policy if exists "staff uploads athlete contract files" on storage.objects;
create policy "staff uploads athlete contract files" on storage.objects for insert with check (
  bucket_id = 'athlete-files' and (storage.foldername(name))[1] = 'portal' and public.can_view_finances() and public.can_see_athlete_path(name));
