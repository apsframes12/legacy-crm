-- DocuSeal signing for published athlete portal contracts.
alter table public.portal_contracts
  add column if not exists docuseal_adult_template_id bigint,
  add column if not exists docuseal_minor_template_id bigint,
  add column if not exists docuseal_submission_id bigint,
  add column if not exists docuseal_athlete_embed_src text,
  add column if not exists signing_status text not null default 'not_sent',
  add column if not exists signed_at timestamptz,
  add column if not exists signing_error text;

alter table public.portal_contracts
  drop constraint if exists portal_contracts_signing_status_check;
alter table public.portal_contracts
  add constraint portal_contracts_signing_status_check
  check (signing_status in ('not_sent','pending','completed','declined','expired','error'));

alter table public.contracts
  add column if not exists portal_contract_id uuid references public.portal_contracts(id) on delete set null,
  add column if not exists admin_email_sent_at timestamptz,
  add column if not exists admin_email_error text;

create unique index if not exists contracts_docuseal_submission_uidx
  on public.contracts (esign_envelope_id)
  where esign_provider = 'DocuSeal' and esign_envelope_id is not null;
create index if not exists contracts_portal_contract_idx
  on public.contracts (portal_contract_id)
  where portal_contract_id is not null;
