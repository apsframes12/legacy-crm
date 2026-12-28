-- Legacy ARM: transfer portal offers and linked recruiting dates.
create table if not exists public.portal_offers (
  id uuid primary key default gen_random_uuid(),
  athlete_id uuid not null references public.athletes(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  competition_level text not null default 'FBS',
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
create policy "team reads portal offers" on public.portal_offers for select using (public.is_team_member());
create policy "team adds portal offers" on public.portal_offers for insert with check (public.is_team_member());
create policy "team edits portal offers" on public.portal_offers for update using (public.is_team_member()) with check (public.is_team_member());
create policy "admin deletes portal offers" on public.portal_offers for delete using (public.is_admin());
drop trigger if exists t_portal_offers_touch on public.portal_offers;
create trigger t_portal_offers_touch before update on public.portal_offers
  for each row execute function public.touch_updated_at();

-- NIL amounts are isolated in a finance-only table, mirroring deal permissions.
create table if not exists public.portal_offer_financials (
  offer_id uuid primary key references public.portal_offers(id) on delete cascade,
  nil_value_cents bigint check (nil_value_cents is null or nil_value_cents >= 0),
  updated_at timestamptz not null default now()
);
alter table public.portal_offer_financials enable row level security;
drop policy if exists "finance reads portal offer values" on public.portal_offer_financials;
drop policy if exists "finance adds portal offer values" on public.portal_offer_financials;
drop policy if exists "finance edits portal offer values" on public.portal_offer_financials;
drop policy if exists "admin deletes portal offer values" on public.portal_offer_financials;
create policy "finance reads portal offer values" on public.portal_offer_financials for select using (public.can_view_finances());
create policy "finance adds portal offer values" on public.portal_offer_financials for insert with check (public.can_view_finances());
create policy "finance edits portal offer values" on public.portal_offer_financials for update using (public.can_view_finances()) with check (public.can_view_finances());
create policy "admin deletes portal offer values" on public.portal_offer_financials for delete using (public.is_admin());

-- Keep a recruiting visit tied to its school/athlete record so resaving it updates,
-- rather than appending a duplicate calendar event. Unique permits many nulls.
alter table public.key_dates add column if not exists recruiting_id uuid
  references public.recruiting(id) on delete cascade;
create unique index if not exists key_dates_recruiting_id_uidx
  on public.key_dates (recruiting_id);
