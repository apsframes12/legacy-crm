-- v17 (Dec 31, Avy approved): earnings visible to agents and admins (not interns);
-- preset contract answers deleted for good. Athlete contract questions now always go to an agent.
create or replace function public.can_see_earnings() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'agent'));
$$;
drop policy if exists "finance reads athlete earnings" on public.athlete_financials;
drop policy if exists "finance adds athlete earnings" on public.athlete_financials;
drop policy if exists "finance edits athlete earnings" on public.athlete_financials;
create policy "agents read athlete earnings" on public.athlete_financials for select using (public.can_see_earnings() and public.can_see_athlete(athlete_id));
create policy "agents add athlete earnings" on public.athlete_financials for insert with check (public.can_see_earnings() and public.can_see_athlete(athlete_id));
create policy "agents edit athlete earnings" on public.athlete_financials for update using (public.can_see_earnings() and public.can_see_athlete(athlete_id)) with check (public.can_see_earnings() and public.can_see_athlete(athlete_id));
alter table public.contract_questions drop constraint if exists contract_questions_matched_qa_id_fkey;
drop table if exists public.contract_qa;
