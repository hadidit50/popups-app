-- Advertiser agreement consents (clickwrap). One row each time an advertiser ticks the
-- "I have read and agree" box: who, which business, when, which document versions, from which IP.
-- Rows are written only by the website's server (service role), so the IP and time can be trusted;
-- nobody can change or delete them from the browser.
create table if not exists public.advertiser_consents (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  organizer_id uuid references public.organizers (id) on delete set null,
  business_name text not null check (char_length(business_name) between 1 and 200),
  email text,
  phone text,
  agreement_version int not null check (agreement_version > 0),
  terms_version int not null check (terms_version > 0),
  context text not null check (context in ('signup', 'reaccept', 'promote')),
  ip text,
  user_agent text,
  accepted_at timestamptz not null default now()
);
create index if not exists advertiser_consents_user_idx on public.advertiser_consents (user_id, agreement_version);

alter table public.advertiser_consents enable row level security;
revoke all on public.advertiser_consents from anon, authenticated;
grant select on public.advertiser_consents to authenticated;
drop policy if exists "read own consents" on public.advertiser_consents;
create policy "read own consents" on public.advertiser_consents for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
