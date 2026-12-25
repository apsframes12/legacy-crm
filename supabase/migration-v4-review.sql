-- Dec 25 review fixes (applied to the live project already)
-- Fix 2: live refresh. Change events for open screens (no money or private tables).
alter publication supabase_realtime add table public.athletes, public.portal_entries, public.recruiting, public.contacts, public.updates, public.tasks, public.key_dates, public.alerts, public.prospects, public.media, public.content_queue, public.athlete_stats, public.program_fit;

-- Fix 5: suggested moves the team cleared with "Not now" (hidden until a date) or "Already done".
create table if not exists public.move_dismissals (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid references public.athletes(id) on delete cascade,
  move_key text not null,
  kind text not null check (kind in ('snooze','done')),
  hide_until date not null,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists move_dismissals_athlete_idx on public.move_dismissals(athlete_id);
alter table public.move_dismissals enable row level security;
create policy "team reads move_dismissals" on public.move_dismissals for select to authenticated using ((select public.is_team_member()));
create policy "team adds move_dismissals" on public.move_dismissals for insert to authenticated with check ((select public.is_team_member()));
create policy "team deletes move_dismissals" on public.move_dismissals for delete to authenticated using ((select public.is_team_member()));
alter publication supabase_realtime add table public.move_dismissals;
