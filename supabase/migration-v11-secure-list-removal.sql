-- Ensure visibility is based on explicit memberships once an athlete has membership rows.
create or replace function public.can_see_athlete_for(p_user uuid, p_athlete uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $function$
  select exists (
    select 1
    from public.athlete_book_memberships m
    join public.book_members bm on bm.book_id = m.book_id
    where m.athlete_id = p_athlete and bm.user_id = p_user
  )
  or (
    not exists (select 1 from public.athlete_book_memberships m where m.athlete_id = p_athlete)
    and exists (
      select 1 from public.athletes a
      join public.book_members bm on bm.book_id = a.book_id
      where a.id = p_athlete and bm.user_id = p_user
    )
  )
  or exists (
    select 1 from public.athlete_shares s
    where s.athlete_id = p_athlete and s.user_id = p_user
  );
$function$;

create or replace function public.add_athlete_to_book(p_athlete_id uuid, p_book_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
begin
  if auth.uid() is null or not public.is_team_member() then
    raise exception 'Not authorized';
  end if;
  if not public.can_see_athlete(p_athlete_id) then
    raise exception 'Not authorized to manage this athlete';
  end if;
  if not public.is_admin() and not public.can_see_book(p_book_id) then
    raise exception 'Not authorized to manage this client list';
  end if;
  if not exists (select 1 from public.books where id = p_book_id) then
    raise exception 'Client list not found';
  end if;

  insert into public.athlete_book_memberships (athlete_id, book_id)
  values (p_athlete_id, p_book_id)
  on conflict (athlete_id, book_id) do nothing;

  update public.athletes
  set book_id = p_book_id
  where id = p_athlete_id and book_id is null;

  return true;
end;
$function$;

create or replace function public.remove_athlete_from_book(p_athlete_id uuid, p_book_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_user uuid := auth.uid();
  v_next_book uuid;
begin
  if v_user is null or not public.is_team_member() then
    raise exception 'Not authorized';
  end if;
  if not public.can_see_athlete(p_athlete_id) then
    raise exception 'Not authorized to manage this athlete';
  end if;
  if not public.is_admin() and not public.can_see_book(p_book_id) then
    raise exception 'Not authorized to manage this client list';
  end if;
  if not exists (
    select 1 from public.athlete_book_memberships
    where athlete_id = p_athlete_id and book_id = p_book_id
  ) then
    return false;
  end if;

  delete from public.athlete_book_memberships
  where athlete_id = p_athlete_id and book_id = p_book_id;

  select book_id into v_next_book
  from public.athlete_book_memberships
  where athlete_id = p_athlete_id
  order by created_at, book_id
  limit 1;

  update public.athletes
  set book_id = v_next_book
  where id = p_athlete_id;

  return true;
end;
$function$;

revoke execute on function public.add_athlete_to_book(uuid, uuid) from anon, public;
grant execute on function public.add_athlete_to_book(uuid, uuid) to authenticated;
revoke execute on function public.remove_athlete_from_book(uuid, uuid) from anon, public;
grant execute on function public.remove_athlete_from_book(uuid, uuid) to authenticated;
revoke execute on function public.can_see_athlete_for(uuid, uuid) from anon, authenticated, public;
