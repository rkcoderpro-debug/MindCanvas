create table if not exists public.landing_showcases (
  slot text primary key check (slot in ('canvas','sources','capture','mindmap','quiz','lab')),
  title text not null,
  description text not null,
  media_path text,
  updated_at timestamptz not null default now()
);
alter table public.landing_showcases enable row level security;
revoke all on public.landing_showcases from public, anon, authenticated;
grant select on public.landing_showcases to anon, authenticated;
grant all on public.landing_showcases to service_role;
drop policy if exists "Read published showcases" on public.landing_showcases;
create policy "Read published showcases" on public.landing_showcases for select to anon, authenticated using (true);
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('landing-showcases','landing-showcases',true,41943040,array['video/mp4','video/webm'])
on conflict (id) do nothing;
