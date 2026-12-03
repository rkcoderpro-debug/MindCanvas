create table if not exists public.landing_experience_admin (
  id boolean primary key default true check (id),
  revision integer not null default 0,
  draft jsonb,
  published jsonb,
  previous jsonb,
  previous_assets text[] not null default '{}'
);

create table if not exists public.landing_experience_public (
  id boolean primary key default true check (id),
  content jsonb not null,
  assets text[] not null default '{}'
);

alter table public.landing_experience_admin enable row level security;
alter table public.landing_experience_public enable row level security;
revoke all on public.landing_experience_admin, public.landing_experience_public from public, anon, authenticated;
grant all on public.landing_experience_admin, public.landing_experience_public to service_role;
grant select on public.landing_experience_public to anon, authenticated;

drop policy if exists "Read published landing experience" on public.landing_experience_public;
create policy "Read published landing experience" on public.landing_experience_public for select to anon, authenticated using (true);

insert into public.landing_experience_admin (id) values (true) on conflict do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('landing-experience', 'landing-experience', false, 41943040, array['application/octet-stream','image/png','image/jpeg','image/webp','video/mp4','video/webm','audio/mpeg','audio/wav','audio/mp4'])
on conflict (id) do nothing;

drop policy if exists "Read published landing experience assets" on storage.objects;
create policy "Read published landing experience assets" on storage.objects for select to anon, authenticated
using (bucket_id = 'landing-experience' and exists (
  select 1 from public.landing_experience_public p where p.id and storage.objects.name = any(p.assets)
));

create or replace function public.update_landing_experience(expected_revision integer, action text, next_content jsonb, next_assets text[])
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  current_state public.landing_experience_admin%rowtype;
  current_assets text[];
begin
  select * into strict current_state from public.landing_experience_admin where id for update;
  if current_state.revision <> expected_revision then
    raise exception 'Landing revision has changed' using errcode = '40001';
  end if;
  if action = 'draft' then
    update public.landing_experience_admin set revision = revision + 1, draft = next_content where id;
  elsif action in ('publish', 'restore') then
    select assets into current_assets from public.landing_experience_public where id;
    if action = 'restore' then
      if current_state.previous is null then raise exception 'No previous landing'; end if;
      next_content := current_state.previous;
      next_assets := current_state.previous_assets;
    end if;
    insert into public.landing_experience_public (id, content, assets) values (true, next_content, next_assets)
      on conflict (id) do update set content = excluded.content, assets = excluded.assets;
    update public.landing_experience_admin set revision = revision + 1,
      draft = case when action = 'restore' then draft else next_content end,
      published = next_content, previous = current_state.published, previous_assets = coalesce(current_assets, '{}') where id;
  else
    raise exception 'Invalid landing action';
  end if;
  select * into strict current_state from public.landing_experience_admin where id;
  return jsonb_build_object('revision', current_state.revision, 'draft', current_state.draft,
    'published', current_state.published, 'hasPrevious', current_state.previous is not null);
end;
$$;
revoke all on function public.update_landing_experience(integer,text,jsonb,text[]) from public, anon, authenticated;
grant execute on function public.update_landing_experience(integer,text,jsonb,text[]) to service_role;
