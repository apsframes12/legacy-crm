-- v19 (Dec 31): tidy-up after the audit.
-- The contract answers table is gone, so its trigger function goes too.
drop function if exists public.stamp_qa();
-- Trigger functions run on their own; nobody needs to call them through the API.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
alter function public.uniq_ids(uuid[]) set search_path = public;
-- School logos the logo sync couldn't match (same free source as the others).
update public.schools set logo_url = 'https://cdn.collegefootballdata.com/logos/500/' || x.id || '.png'
  from (values ('Troy', 2653), ('UConn', 41), ('Penn', 219), ('FAMU', 50)) as x(name, id)
  where schools.name = x.name and schools.kind = 'college' and schools.logo_url is null;
