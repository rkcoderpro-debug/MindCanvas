-- The default simulation ships with the frontend. This singleton overrides it.
create table if not exists public.landing_public_lab (
  id boolean primary key default true check (id),
  title text not null check (char_length(title) between 1 and 90),
  html text not null check (octet_length(html) between 1 and 1500000),
  updated_at timestamptz not null default now()
);

alter table public.landing_public_lab enable row level security;
revoke all on public.landing_public_lab from public, anon, authenticated;
grant select on public.landing_public_lab to anon, authenticated;
grant all on public.landing_public_lab to service_role;

drop policy if exists "Read public landing lab" on public.landing_public_lab;
create policy "Read public landing lab" on public.landing_public_lab
  for select to anon, authenticated using (true);

drop policy if exists "Manage public landing lab" on public.landing_public_lab;
create policy "Manage public landing lab" on public.landing_public_lab
  for all to service_role using (true) with check (true);
