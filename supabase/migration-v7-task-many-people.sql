-- v7: a task can be for several people.
-- for_ids holds teammates on ARM, waiting_ids holds teammates who haven't joined yet (team_waiting).
-- assigned_to / waiting_for stay as the first person of each list, so older code and tools keep working.
-- At least one person is still required.

alter table public.tasks add column if not exists for_ids uuid[] not null default '{}';
alter table public.tasks add column if not exists waiting_ids uuid[] not null default '{}';

update public.tasks set for_ids = array[assigned_to] where assigned_to is not null and cardinality(for_ids) = 0;
update public.tasks set waiting_ids = array[waiting_for] where waiting_for is not null and cardinality(waiting_ids) = 0;

create or replace function public.uniq_ids(a uuid[])
returns uuid[] language sql immutable as $$
  select coalesce(array_agg(x order by o), '{}') from (
    select x, min(o) o from unnest(coalesce(a, '{}')) with ordinality u(x, o) where x is not null group by x) s;
$$;

create or replace function public.all_team_profiles(a uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from unnest(coalesce(a, '{}')) x
                     where not exists (select 1 from profiles where id = x and role in ('admin','agent','intern')));
$$;

create or replace function public.tasks_fill_for()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.for_ids := coalesce(new.for_ids, '{}'); new.waiting_ids := coalesce(new.waiting_ids, '{}');
  -- older callers set only assigned_to / waiting_for
  if tg_op = 'INSERT' then
    if cardinality(new.for_ids) = 0 and new.assigned_to is not null then new.for_ids := array[new.assigned_to]; end if;
    if cardinality(new.waiting_ids) = 0 and new.waiting_for is not null then new.waiting_ids := array[new.waiting_for]; end if;
  else
    if new.assigned_to is distinct from old.assigned_to and new.for_ids is not distinct from old.for_ids then
      new.for_ids := case when new.assigned_to is null then '{}' else array[new.assigned_to] end;
      if new.assigned_to is not null and new.waiting_for is not distinct from old.waiting_for then new.waiting_ids := '{}'; end if;
    end if;
    if new.waiting_for is distinct from old.waiting_for and new.waiting_ids is not distinct from old.waiting_ids then
      new.waiting_ids := case when new.waiting_for is null then '{}' else array[new.waiting_for] end;
    end if;
  end if;
  new.for_ids := public.uniq_ids(new.for_ids); new.waiting_ids := public.uniq_ids(new.waiting_ids);
  if cardinality(new.for_ids) + cardinality(new.waiting_ids) = 0 then
    -- people must say who a task is for; only system jobs (no signed-in user) get a fallback
    if auth.uid() is not null then
      raise exception 'Unable to add task. Please add who the task is for.';
    end if;
    new.for_ids := array[coalesce(new.created_by, (select id from profiles where role = 'admin' order by created_at limit 1))];
  end if;
  new.assigned_to := new.for_ids[1];
  new.waiting_for := new.waiting_ids[1];
  if tg_op = 'UPDATE' and auth.uid() is not null and new.athlete_id is not null
     and new.athlete_id is distinct from old.athlete_id and not public.can_see_athlete(new.athlete_id) then
    raise exception 'You can only link a task to an athlete you can see';
  end if;
  return new;
end $$;

alter table public.tasks drop constraint if exists tasks_has_for;
alter table public.tasks add constraint tasks_has_for check (cardinality(for_ids) + cardinality(waiting_ids) > 0);
create index if not exists tasks_for_ids_idx on public.tasks using gin (for_ids);

drop policy if exists "see tasks" on public.tasks;
create policy "see tasks" on public.tasks for select using (
  public.is_team_member() and (for_everyone or auth.uid() = any(for_ids) or created_by = auth.uid()
    or (athlete_id is not null and public.can_see_athlete(athlete_id))));
drop policy if exists "add tasks" on public.tasks;
create policy "add tasks" on public.tasks for insert with check (
  public.is_team_member() and (athlete_id is null or public.can_see_athlete(athlete_id))
  and public.all_team_profiles(for_ids) and (assigned_to is null or public.is_team_profile(assigned_to)));
drop policy if exists "edit tasks" on public.tasks;
create policy "edit tasks" on public.tasks for update
  using (public.is_team_member() and (for_everyone or auth.uid() = any(for_ids) or created_by = auth.uid()
         or (athlete_id is not null and public.can_see_athlete(athlete_id))))
  with check (public.is_team_member()
         and (athlete_id is null or public.can_see_athlete(athlete_id) or auth.uid() = any(for_ids))
         and public.all_team_profiles(for_ids));
drop policy if exists "delete tasks" on public.tasks;
create policy "delete tasks" on public.tasks for delete using (
  public.is_team_member() and (created_by = auth.uid() or (public.is_admin() and (for_everyone or auth.uid() = any(for_ids)
    or (athlete_id is not null and public.can_see_athlete(athlete_id))))));

create or replace function public.link_tasks_on_approval()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record;
begin
  if new.role in ('admin','agent','intern') and (tg_op = 'INSERT' or old.role is distinct from new.role) then
    for w in select * from team_waiting where claimed_by is null and (
        (email is not null and lower(email) = lower(new.email)) or
        (email is null and public.waiting_name_match(new.full_name, full_name))) loop
      update team_waiting set claimed_by = new.id, claimed_at = now() where id = w.id;
      update tasks set for_ids = public.uniq_ids(array_append(for_ids, new.id)), waiting_ids = array_remove(waiting_ids, w.id)
        where w.id = any(waiting_ids);
    end loop;
  end if;
  return new;
end $$;

-- everyone a task is for gets its digest line and its due/overdue alert
create or replace function public.digest_for(p_user uuid)
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select jsonb_build_object(
    'person', (select full_name from profiles where id = p_user),
    'tasks_today_or_late', (select coalesce(jsonb_agg(jsonb_build_object('title', t.title, 'due', t.due_date, 'priority', t.priority,
        'athlete', (select first_name || ' ' || last_name from athletes where id = t.athlete_id)) order by t.due_date), '[]')
      from tasks t where p_user = any(t.for_ids) and t.stage <> 'done' and t.due_date <= current_date),
    'alerts', (select coalesce(jsonb_agg(jsonb_build_object('severity', a.severity, 'message', a.message) order by a.created_at desc), '[]')
      from alerts a join profiles me on me.id = p_user
      where a.dismissed_at is null and a.created_at > now() - interval '1 day'
        and (a.user_id is null or a.user_id = p_user)
        and (not a.is_money or me.role = 'admin' or me.can_view_finances)
        and (a.athlete_id is null or public.can_see_athlete_for(p_user, a.athlete_id))),
    'new_updates', (select coalesce(jsonb_agg(jsonb_build_object('athlete', (select first_name || ' ' || last_name from athletes where id = u.athlete_id), 'body', u.body) order by u.created_at desc), '[]')
      from updates u where u.created_at > now() - interval '1 day' and public.can_see_athlete_for(p_user, u.athlete_id))
  );
$function$;

do $mig$
declare d text; d0 text;
begin
  d := pg_get_functiondef('public.generate_alerts()'::regprocedure); d0 := d;
  d := replace(d, $o$  select t.assigned_to, t.athlete_id, 'task_overdue', 'urgent', 'Overdue: ' || t.title, '/tasks', 'task_overdue:' || t.id || ':' || current_date
  from tasks t where t.stage <> 'done' and t.due_date < current_date$o$,
  $n$  select u, t.athlete_id, 'task_overdue', 'urgent', 'Overdue: ' || t.title, '/tasks', 'task_overdue:' || t.id || ':' || current_date || case when u = t.for_ids[1] then '' else ':' || u end
  from tasks t cross join unnest(t.for_ids) u where t.stage <> 'done' and t.due_date < current_date$n$);
  d := replace(d, $o$  select t.assigned_to, t.athlete_id, 'task_due_today', 'warning', 'Due today: ' || t.title, '/tasks', 'task_due:' || t.id || ':' || current_date
  from tasks t where t.stage <> 'done' and t.due_date = current_date$o$,
  $n$  select u, t.athlete_id, 'task_due_today', 'warning', 'Due today: ' || t.title, '/tasks', 'task_due:' || t.id || ':' || current_date || case when u = t.for_ids[1] then '' else ':' || u end
  from tasks t cross join unnest(t.for_ids) u where t.stage <> 'done' and t.due_date = current_date$n$);
  if d = d0 or position('t.assigned_to' in d) > 0 then raise exception 'generate_alerts did not match'; end if;
  execute d;
end $mig$;
