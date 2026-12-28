-- Legacy ARM: transfer portal offer management
-- Apply once in Supabase SQL Editor. Team-wide visibility is intentional:
-- the agency team can compare opportunities for each portal athlete.
create table if not exists public.portal_offers (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  competition_level text not null default 'FBS',
  nil_value_cents bigint check (nil_value_cents is null or nil_value_cents >= 0),
  expected_role text not null default 'Undetermined'
    check (expected_role in ('Starter','Immediate rotation','Rotation','Backup','Developmental','Redshirt','Undetermined')),
  scholarship_status text not null default 'Unknown'
    check (scholarship_status in ('Full scholarship','Partial scholarship','Walk-on','Preferred walk-on','Unknown')),
  offer_status text not null default 'Active'
    check (offer_status in ('Active','Verbal','Visit scheduled','Negotiating','Accepted','Declined','Withdrawn')),
  offer_date date,
  coach_name text,
  coach_contact text,
  notes text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (athlete_id, school_id)
);
create index if not exists portal_offers_athlete_idx
  on public.portal_offers (athlete_id, offer_status, offer_date);
alter table public.portal_offers enable row level security;
drop policy if exists "team reads portal offers" on public.portal_offers;
drop policy if exists "team adds portal offers" on public.portal_offers;
drop policy if exists "team edits portal offers" on public.portal_offers;
drop policy if exists "admin deletes portal offers" on public.portal_offers;
create policy "team reads portal offers" on public.portal_offers
  for select using (public.is_team_member());
create policy "team adds portal offers" on public.portal_offers
  for insert with check (public.is_team_member());
create policy "team edits portal offers" on public.portal_offers
  for update using (public.is_team_member()) with check (public.is_team_member());
create policy "admin deletes portal offers" on public.portal_offers
  for delete using (public.is_admin());
drop trigger if exists t_portal_offers_touch on public.portal_offers;
create trigger t_portal_offers_touch before update on public.portal_offers
  for each row execute function public.touch_updated_at();
