-- v18 (Dec 31, Avy: "Merge calendar and tasks"): a calendar item and its task are one item.
-- Adding a date makes a task (for the people picked, or for whoever added it); the task's title and
-- date stay in step with the calendar item both ways; deleting either removes both.
-- Team-wide windows (portal window, dead/quiet period, signing day) stay calendar-only unless someone is picked.
alter table public.tasks add column if not exists key_date_id uuid unique references public.key_dates(id) on delete cascade;

create or replace function public.add_event_with_task(p_title text, p_kind public.key_date_kind, p_start date, p_end date default null,
  p_athlete uuid default null, p_notes text default null, p_for uuid[] default '{}', p_waiting uuid[] default '{}',
  p_source public.update_source default 'manual', p_priority public.task_priority default 'normal')
returns uuid language plpgsql security invoker set search_path = public as $$
declare kid uuid; team_wide boolean := p_kind in ('portal_window', 'dead_period', 'quiet_period', 'signing_day');
begin
  if cardinality(coalesce(p_for, '{}')) + cardinality(coalesce(p_waiting, '{}')) = 0 and not team_wide then
    raise exception 'Unable to add task. Please add who the task is for.';
  end if;
  perform set_config('arm.kd_skip', '1', true);
  insert into key_dates (title, kind, starts_on, ends_on, athlete_id, notes, applies_to)
    values (p_title, p_kind, p_start, p_end, p_athlete, p_notes, case when p_kind = 'portal_window' then 'college'::athlete_level end)
    returning id into kid;
  perform set_config('arm.kd_skip', '', true);
  if cardinality(coalesce(p_for, '{}')) + cardinality(coalesce(p_waiting, '{}')) > 0 then
    insert into tasks (title, details, athlete_id, created_by, source, priority, due_date, key_date_id, for_ids, waiting_ids)
      values (p_title, p_notes, p_athlete, auth.uid(), p_source, p_priority, p_start, kid, coalesce(p_for, '{}'), coalesce(p_waiting, '{}'));
  end if;
  return kid;
end $$;

-- any other new calendar item (a visit from a form, Quick update or Audible) becomes a task for whoever added it
create or replace function public.kd_make_task() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('arm.kd_skip', true), '') = '1' or auth.uid() is null
     or new.kind in ('portal_window', 'dead_period', 'quiet_period', 'signing_day') then return new; end if;
  insert into tasks (title, details, athlete_id, created_by, source, due_date, key_date_id, for_ids)
    values (new.title, new.notes, new.athlete_id, auth.uid(), 'manual', new.starts_on, new.id, array[auth.uid()]);
  return new;
end $$;
drop trigger if exists t_kd_make_task on public.key_dates;
create trigger t_kd_make_task after insert on public.key_dates for each row execute function public.kd_make_task();

-- keep the two in step
create or replace function public.kd_sync_task() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update tasks set title = new.title, due_date = new.starts_on, athlete_id = new.athlete_id
   where key_date_id = new.id and (title is distinct from new.title or due_date is distinct from new.starts_on or athlete_id is distinct from new.athlete_id);
  return new;
end $$;
drop trigger if exists t_kd_sync_task on public.key_dates;
create trigger t_kd_sync_task after update of title, starts_on, athlete_id on public.key_dates for each row execute function public.kd_sync_task();

create or replace function public.task_sync_kd() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if old.key_date_id is not null then delete from key_dates where id = old.key_date_id; end if;
    return old;
  end if;
  if new.key_date_id is not null then
    update key_dates set title = new.title, starts_on = coalesce(new.due_date, starts_on), athlete_id = new.athlete_id
     where id = new.key_date_id and (title is distinct from new.title or (new.due_date is not null and starts_on is distinct from new.due_date) or athlete_id is distinct from new.athlete_id);
  end if;
  return new;
end $$;
drop trigger if exists t_task_sync_kd on public.tasks;
create trigger t_task_sync_kd after update of title, due_date, athlete_id or delete on public.tasks for each row execute function public.task_sync_kd();
