-- v8: teammates waiting to join can have older names (aliases), and sign-up asks first and last name.
-- Avy renamed Harshit to "Hershey" in ARM; a sign-up as Harshit still links and shows as Hershey.
alter table public.team_waiting add column if not exists aliases text[] not null default '{}';
update public.team_waiting set full_name = 'Hershey', aliases = array['Harshit']
  where lower(full_name) = 'harshit' and claimed_by is null;

create or replace function public.link_tasks_on_approval()
returns trigger language plpgsql security definer set search_path = public as $$
declare w record; nm text := trim(coalesce(new.full_name, ''));
begin
  if new.role in ('admin','agent','intern') and (tg_op = 'INSERT' or old.role is distinct from new.role) then
    for w in select * from team_waiting t where claimed_by is null and (
        (email is not null and lower(email) = lower(new.email)) or
        (email is null and (public.waiting_name_match(nm, t.full_name)
          or exists (select 1 from unnest(t.aliases) al where public.waiting_name_match(nm, al))))) loop
      update team_waiting set claimed_by = new.id, claimed_at = now() where id = w.id;
      update tasks set for_ids = public.uniq_ids(array_append(for_ids, new.id)), waiting_ids = array_remove(waiting_ids, w.id)
        where w.id = any(waiting_ids);
      -- matched by an old name (e.g. signed up as Harshit, team calls him Hershey): show the team's name
      if w.email is null and not public.waiting_name_match(nm, w.full_name) then
        update profiles set full_name = case when position(' ' in trim(w.full_name)) > 0 or position(' ' in nm) = 0 then w.full_name
                                             else w.full_name || substr(nm, position(' ' in nm)) end
          where id = new.id;
      end if;
    end loop;
  end if;
  return new;
end $$;
