-- Preserve the first deployment time on migration replay. Earlier accounts
-- can still use the Wiki and sync manually opened guides.
create table if not exists public.feature_guide_rollout (
  singleton boolean primary key default true check (singleton),
  enabled_at timestamptz not null default now()
);
insert into public.feature_guide_rollout (singleton) values (true) on conflict do nothing;
alter table public.feature_guide_rollout enable row level security;
revoke all on public.feature_guide_rollout from public, anon, authenticated;

create table if not exists public.feature_guide_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  guide_id text not null check (guide_id in (
    'workspace-navigation', 'canvas-controls', 'learning-hub', 'folder-manager',
    'document-library', 'pdf-annotation', 'lab-simulation', 'create-quiz',
    'create-flashcards', 'create-takenote', 'tool-hold-shortcuts'
  )),
  status text not null check (status in ('active', 'skipped', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  attempt_id uuid,
  primary key (user_id, guide_id)
);
alter table public.feature_guide_progress enable row level security;
revoke all on public.feature_guide_progress from public, anon, authenticated;
grant select (user_id, guide_id, status, started_at, completed_at) on public.feature_guide_progress to authenticated;
drop policy if exists feature_guide_progress_read_own on public.feature_guide_progress;
create policy feature_guide_progress_read_own on public.feature_guide_progress
  for select to authenticated using ((select auth.uid()) = user_id and attempt_id is null);

create or replace function public.claim_feature_guide(p_owner_id uuid, p_guide_id text, p_attempt_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null or current_user_id is distinct from p_owner_id or p_attempt_id is null or not exists (
    select 1 from auth.users u cross join public.feature_guide_rollout r
    where u.id = current_user_id and u.created_at >= r.enabled_at
  ) then return false; end if;

  insert into public.feature_guide_progress as progress (user_id, guide_id, status, attempt_id)
  values (current_user_id, p_guide_id, 'active', p_attempt_id)
  on conflict (user_id, guide_id) do update set started_at = excluded.started_at, attempt_id = excluded.attempt_id
  where progress.status = 'active' and progress.attempt_id is not null
    and progress.started_at < now() - interval '5 minutes';
  return found;
end;
$$;

create or replace function public.update_feature_guide(p_owner_id uuid, p_guide_id text, p_status text, p_attempt_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null or current_user_id is distinct from p_owner_id then return; end if;

  if p_status = 'cancelled' then
    delete from public.feature_guide_progress where user_id = current_user_id
      and guide_id = p_guide_id and status = 'active' and attempt_id = p_attempt_id;
    return;
  end if;

  if p_attempt_id is not null then
    update public.feature_guide_progress set attempt_id = null
      where user_id = current_user_id and guide_id = p_guide_id and status = 'active'
        and p_status = 'active' and attempt_id = p_attempt_id;
    return;
  end if;

  insert into public.feature_guide_progress as progress (user_id, guide_id, status, completed_at)
  values (current_user_id, p_guide_id, p_status, case when p_status <> 'active' then now() end)
  on conflict (user_id, guide_id) do update set status = excluded.status,
    completed_at = excluded.completed_at, attempt_id = null
  where progress.status <> 'completed' and (excluded.status <> 'active' or progress.status = 'active');
end;
$$;

revoke all on function public.claim_feature_guide(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.update_feature_guide(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.claim_feature_guide(uuid, text, uuid) to authenticated;
grant execute on function public.update_feature_guide(uuid, text, text, uuid) to authenticated;
