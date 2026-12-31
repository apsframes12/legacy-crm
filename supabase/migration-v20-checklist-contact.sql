-- v20 (Dec 31, Avy: "do 1-5"): player checklist, and any logged call/text counts as contact.
create table if not exists public.athlete_checklist (
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  item text not null check (item ~ '^[a-z_]{2,40}$'),
  done_by uuid default auth.uid() references public.profiles(id) on delete set null,
  done_at timestamptz not null default now(),
  primary key (athlete_id, item)
);
alter table public.athlete_checklist enable row level security;
drop policy if exists "team reads checklist" on public.athlete_checklist;
drop policy if exists "team ticks checklist" on public.athlete_checklist;
drop policy if exists "team unticks checklist" on public.athlete_checklist;
create policy "team reads checklist" on public.athlete_checklist for select using (public.can_see_athlete(athlete_id));
create policy "team ticks checklist" on public.athlete_checklist for insert with check (public.can_see_athlete(athlete_id));
create policy "team unticks checklist" on public.athlete_checklist for delete using (public.can_see_athlete(athlete_id));

create or replace function public.bump_last_contacted() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.category = 'contact' or new.contact_method is not null) and new.athlete_id is not null then
    update athletes set last_contacted_at = greatest(coalesce(last_contacted_at, new.created_at), new.created_at) where id = new.athlete_id;
  end if;
  return new;
end $$;
revoke execute on function public.bump_last_contacted() from public, anon, authenticated;
