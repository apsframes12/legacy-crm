-- v16: audit fixes after the Dec 28-29 changes
-- 1. Earnings are money: keep them in a finance-only table (only admins and people with finance access).
create table if not exists public.athlete_financials (
  athlete_id uuid primary key references public.athletes(id) on delete cascade,
  projection_college_annual_earnings numeric check (projection_college_annual_earnings is null or projection_college_annual_earnings >= 0),
  college_annual_earnings numeric check (college_annual_earnings is null or college_annual_earnings >= 0),
  updated_at timestamptz not null default now()
);
alter table public.athlete_financials enable row level security;
insert into public.athlete_financials (athlete_id, projection_college_annual_earnings, college_annual_earnings)
  select id, projection_college_annual_earnings, college_annual_earnings from public.athletes
  where projection_college_annual_earnings is not null or college_annual_earnings is not null
  on conflict (athlete_id) do nothing;
drop policy if exists "finance reads athlete earnings" on public.athlete_financials;
drop policy if exists "finance adds athlete earnings" on public.athlete_financials;
drop policy if exists "finance edits athlete earnings" on public.athlete_financials;
drop policy if exists "admin deletes athlete earnings" on public.athlete_financials;
create policy "finance reads athlete earnings" on public.athlete_financials for select using (public.can_view_finances() and public.can_see_athlete(athlete_id));
create policy "finance adds athlete earnings" on public.athlete_financials for insert with check (public.can_view_finances() and public.can_see_athlete(athlete_id));
create policy "finance edits athlete earnings" on public.athlete_financials for update using (public.can_view_finances() and public.can_see_athlete(athlete_id)) with check (public.can_view_finances() and public.can_see_athlete(athlete_id));
create policy "admin deletes athlete earnings" on public.athlete_financials for delete using (public.is_admin());
alter table public.athletes drop column if exists projection_college_annual_earnings, drop column if exists college_annual_earnings;

-- 2. Offers follow the same rule as the player: you see and edit them only for players you can see.
alter table public.portal_offers add column if not exists offer_length text;
drop policy if exists "team reads portal offers" on public.portal_offers;
drop policy if exists "team adds portal offers" on public.portal_offers;
drop policy if exists "team edits portal offers" on public.portal_offers;
create policy "team reads portal offers" on public.portal_offers for select using (public.can_see_athlete(athlete_id));
create policy "team adds portal offers" on public.portal_offers for insert with check (public.can_see_athlete(athlete_id));
create policy "team edits portal offers" on public.portal_offers for update using (public.can_see_athlete(athlete_id)) with check (public.can_see_athlete(athlete_id));
drop policy if exists "finance reads portal offer values" on public.portal_offer_financials;
create policy "finance reads portal offer values" on public.portal_offer_financials for select
  using (public.can_view_finances() and exists (select 1 from public.portal_offers o where o.id = offer_id and public.can_see_athlete(o.athlete_id)));

-- 3. Only an admin moves a player between client lists (the app only offers this to admins).
drop policy if exists "team updates athlete list memberships" on public.athlete_book_memberships;
create policy "team updates athlete list memberships" on public.athlete_book_memberships for update using (public.is_admin()) with check (public.is_admin());
