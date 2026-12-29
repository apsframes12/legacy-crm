alter table public.athletes
  add column if not exists projection_college_annual_earnings numeric,
  add column if not exists college_annual_earnings numeric;
