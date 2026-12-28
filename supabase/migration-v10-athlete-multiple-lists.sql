-- Legacy CRM: allow one athlete to appear in multiple independent client lists.
create table if not exists public.athlete_book_memberships (
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (athlete_id, book_id)
);
create index if not exists athlete_book_memberships_book_idx
  on public.athlete_book_memberships (book_id, athlete_id);
alter table public.athlete_book_memberships enable row level security;

insert into public.athlete_book_memberships (athlete_id, book_id)
select id, book_id from public.athletes where book_id is not null
on conflict (athlete_id, book_id) do nothing;

drop policy if exists "team reads athlete list memberships" on public.athlete_book_memberships;
drop policy if exists "team adds athlete list memberships" on public.athlete_book_memberships;
drop policy if exists "team removes athlete list memberships" on public.athlete_book_memberships;
create policy "team reads athlete list memberships"
on public.athlete_book_memberships for select
using (public.can_see_athlete(athlete_id));
create policy "team adds athlete list memberships"
on public.athlete_book_memberships for insert
with check (public.can_see_athlete(athlete_id) and public.can_see_book(book_id));
create policy "team removes athlete list memberships"
on public.athlete_book_memberships for delete
using (public.can_see_athlete(athlete_id) and public.can_see_book(book_id));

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
  if not public.can_see_athlete(p_athlete_id) or not public.can_see_book(p_book_id) then
    raise exception 'Not authorized to manage this athlete list';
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

revoke execute on function public.remove_athlete_from_book(uuid, uuid) from anon, public;
grant execute on function public.remove_athlete_from_book(uuid, uuid) to authenticated;
revoke execute on function public.can_see_athlete_for(uuid, uuid) from anon, authenticated, public;
