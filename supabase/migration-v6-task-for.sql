-- v6: every task says who it's for.
-- * A task is for a teammate on ARM (assigned_to) or for a teammate who
--   hasn't joined yet (waiting_for -> team_waiting). One of the two is required.
-- * When a waiting teammate is approved onto the team, their tasks move to them.
-- * A signed-in person can't save a task without saying who it's for.
--   System jobs (no signed-in user) fall back to the creator or the first admin.
-- * The person a task is for can always see it and tick it off, even when
--   it's about an athlete they can't otherwise see.

create table if not exists public.team_waiting (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text,
  claimed_by uuid references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.team_waiting enable row level security;
drop policy if exists "team reads waiting" on public.team_waiting;
create policy "team reads waiting" on public.team_waiting for select using (public.is_team_member());
drop policy if exists "admin manages waiting" on public.team_waiting;
create policy "admin manages waiting" on public.team_waiting for all using (public.is_admin()) with check (public.is_admin());

alter table public.tasks add column if not exists waiting_for uuid references public.team_waiting(id) on delete set null;

create or replace function public.is_team_profile(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = p and role in ('admin','agent','intern'));
$$;

-- fill in "for" when a task arrives without one; keep athlete links honest
create or replace function public.tasks_fill_for()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null then new.waiting_for := null; end if;
  if new.assigned_to is null and new.waiting_for is null then
    -- people must say who a task is for; only system jobs (no signed-in user) get a fallback
    if auth.uid() is not null then
      raise exception 'Unable to add task. Please add who the task is for.';
    end if;
    new.assigned_to := coalesce(new.created_by, (select id from profiles where role = 'admin' order by created_at limit 1));
  end if;
  if tg_op = 'UPDATE' and auth.uid() is not null and new.athlete_id is not null
     and new.athlete_id is distinct from old.athlete_id and not public.can_see_athlete(new.athlete_id) then
    raise exception 'You can only link a task to an athlete you can see';
  end if;
  return new;
end $$;
drop trigger if exists t_tasks_fill_for on public.tasks;
create trigger t_tasks_fill_for before insert or update on public.tasks
  for each row execute function public.tasks_fill_for();

update public.tasks set assigned_to = coalesce(created_by, (select id from profiles where role = 'admin' order by created_at limit 1))
  where assigned_to is null and waiting_for is null;
alter table public.tasks drop constraint if exists tasks_has_for;
alter table public.tasks add constraint tasks_has_for check (assigned_to is not null or waiting_for is not null);

-- RLS: assignee must be on the team; assignee can tick off their own task
drop policy if exists "add tasks" on public.tasks;
create policy "add tasks" on public.tasks for insert with check (
  public.is_team_member() and (athlete_id is null or public.can_see_athlete(athlete_id))
  and (assigned_to is null or public.is_team_profile(assigned_to)));
drop policy if exists "edit tasks" on public.tasks;
create policy "edit tasks" on public.tasks for update
  using (public.is_team_member() and (for_everyone or assigned_to = auth.uid() or created_by = auth.uid()
         or (athlete_id is not null and public.can_see_athlete(athlete_id))))
  with check (public.is_team_member()
         and (athlete_id is null or public.can_see_athlete(athlete_id) or assigned_to = auth.uid())
         and (assigned_to is null or public.is_team_profile(assigned_to)));

-- hand waiting tasks over when the person joins the team
-- (email match, else name: exact, first name for one-word names,
--  or same first initial and last name, so "Don Smith" claims "Donald Smith")
create or replace function public.waiting_name_match(person text, waiting text)
returns boolean language sql immutable set search_path = public as $$
  select case
    when coalesce(trim(person), '') = '' or coalesce(trim(waiting), '') = '' then false
    when lower(trim(person)) = lower(trim(waiting)) then true
    when position(' ' in trim(waiting)) = 0 then split_part(lower(trim(person)), ' ', 1) = lower(trim(waiting))
    else position(' ' in trim(person)) > 0
      and left(lower(trim(person)), 1) = left(lower(trim(waiting)), 1)
      and regexp_replace(lower(trim(person)), '^.* ', '') = regexp_replace(lower(trim(waiting)), '^.* ', '')
  end;
$$;
create or replace function public.link_tasks_on_approval()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record;
begin
  if new.role in ('admin','agent','intern') and (tg_op = 'INSERT' or old.role is distinct from new.role) then
    for w in select * from team_waiting where claimed_by is null and (
        (email is not null and lower(email) = lower(new.email)) or
        (email is null and public.waiting_name_match(new.full_name, full_name))) loop
      update team_waiting set claimed_by = new.id, claimed_at = now() where id = w.id;
      update tasks set assigned_to = new.id, waiting_for = null where waiting_for = w.id;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists t_profiles_link_tasks on public.profiles;
create trigger t_profiles_link_tasks after insert or update of role on public.profiles
  for each row execute function public.link_tasks_on_approval();

-- teammates who haven't joined yet are added by an admin, e.g.
-- insert into public.team_waiting (full_name) values ('First Last');
