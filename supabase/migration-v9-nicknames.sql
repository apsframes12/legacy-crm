-- v9: players have nicknames, and name lookups match full name or nickname + last name first.
-- A lookup that fits more than one player returns nothing, so the caller asks which one.
alter table public.athletes add column if not exists nicknames text[] not null default '{}';
-- (Avy's two Adams players were set by id in the live database: DJ = Devante Adams, LJ = Lavante Adams.)

create or replace function public.find_athlete(p_name text)
returns uuid language sql stable set search_path to 'public', 'extensions' as $function$
  with q as (select lower(regexp_replace(trim(p_name), '\.', '', 'g')) as n),
  c as (
    select a.id,
      case
        when lower(regexp_replace(a.first_name || ' ' || a.last_name, '\.', '', 'g')) = q.n then 100
        when exists (select 1 from unnest(a.nicknames || coalesce(a.preferred_name, '')) nk
                     where nk <> '' and lower(regexp_replace(nk || ' ' || a.last_name, '\.', '', 'g')) = q.n) then 100
        when exists (select 1 from unnest(a.nicknames || coalesce(a.preferred_name, '') || a.first_name) nk
                     where nk <> '' and lower(regexp_replace(nk, '\.', '', 'g')) = q.n) then 60
        when lower(a.last_name) = q.n then 30
        when lower(regexp_replace(a.first_name || ' ' || a.last_name, '\.', '', 'g')) like '%' || q.n || '%' then 10
        else 0 end as sc
    from athletes a, q)
  select id from c where sc > 0 and sc = (select max(sc) from c)
    and (select count(*) from c c2 where c2.sc = (select max(sc) from c)) = 1;
$function$;
