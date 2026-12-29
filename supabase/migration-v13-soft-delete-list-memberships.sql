-- Soft-remove athlete/list relationships so removing the last list membership
-- cannot fall back to the legacy athletes.book_id visibility rule.
alter table public.athlete_book_memberships
  add column if not exists removed_at timestamptz;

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
    where m.athlete_id = p_athlete and m.removed_at is null and bm.user_id = p_user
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

drop policy if exists "team reads athlete list memberships" on public.athlete_book_memberships;
drop policy if exists "team adds athlete list memberships" on public.athlete_book_memberships;
drop policy if exists "team removes athlete list memberships" on public.athlete_book_memberships;
drop policy if exists "team updates athlete list memberships" on public.athlete_book_memberships;

create policy "team reads athlete list memberships"
on public.athlete_book_memberships for select
using (public.can_see_athlete(athlete_id) or public.is_admin());

create policy "team adds athlete list memberships"
on public.athlete_book_memberships for insert
with check (public.can_see_athlete(athlete_id) and (public.is_admin() or public.can_see_book(book_id)));

create policy "team updates athlete list memberships"
on public.athlete_book_memberships for update
using (public.is_admin() or (public.can_see_athlete(athlete_id) and public.can_see_book(book_id)))
with check (public.is_admin() or removed_at is not null or public.can_see_athlete(athlete_id));

revoke execute on function public.add_athlete_to_book(uuid, uuid) from anon, authenticated, public;
revoke execute on function public.remove_athlete_from_book(uuid, uuid) from anon, authenticated, public;
drop function if exists public.add_athlete_to_book(uuid, uuid);
drop function if exists public.remove_athlete_from_book(uuid, uuid);
