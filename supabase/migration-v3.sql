-- Applied Dec 24 as crm_v3_vault_photos_stats
alter table public.athletes add column if not exists photo_path text;
alter table public.contracts add column if not exists deal_id uuid references public.deals(id) on delete set null;
create table if not exists public.athlete_stats (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  season int not null,
  source text not null default 'manual' check (source in ('manual','cfbd','pff','maxpreps','other')),
  team text, games int, stats jsonb not null default '{}', notes text,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (athlete_id, season, source)
);
alter table public.athlete_stats enable row level security;
create policy "team reads athlete_stats"   on public.athlete_stats for select using (public.is_team_member());
create policy "team adds athlete_stats"    on public.athlete_stats for insert with check (public.is_team_member());
create policy "team edits athlete_stats"   on public.athlete_stats for update using (public.is_team_member()) with check (public.is_team_member());
create policy "team deletes athlete_stats" on public.athlete_stats for delete using (public.is_team_member());
-- Edge function cfbd-stats (supabase/functions/cfbd-stats) needs the secret CFBD_KEY.
