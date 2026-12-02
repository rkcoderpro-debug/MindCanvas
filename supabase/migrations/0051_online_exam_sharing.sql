begin;

create table public.shared_online_exams (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  exam_id uuid not null,
  token text not null unique check (token ~ '^[a-f0-9]{48}$'),
  revision text not null check (revision ~ '^[a-f0-9]{64}$'),
  exam jsonb not null check (jsonb_typeof(exam) = 'object' and octet_length(exam::text) <= 3145728),
  created_at timestamptz not null default now(),
  unique (owner_id, exam_id)
);

alter table public.shared_online_exams enable row level security;
revoke all on public.shared_online_exams from public, anon, authenticated;

create function public.online_exam_share_manage(
  p_actor uuid, p_exam_id uuid, p_operation text, p_token text default null,
  p_revision text default null, p_exam jsonb default null
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  entry public.shared_online_exams%rowtype;
begin
  if p_actor is null or p_exam_id is null then
    raise exception 'SHARE_FORBIDDEN';
  end if;

  if p_operation in ('publish', 'revoke') then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('shared_online_exams:' || p_actor::text || ':' || p_exam_id::text, 0));
  end if;
  if p_operation = 'publish' then
    insert into public.shared_online_exams (owner_id, exam_id, token, revision, exam)
    values (p_actor, p_exam_id, p_token, p_revision, p_exam)
    on conflict (owner_id, exam_id) do update
      set exam = excluded.exam, revision = excluded.revision
    returning * into entry;
  elsif p_operation = 'status' then
    select id, token, revision into entry.id, entry.token, entry.revision
    from public.shared_online_exams
    where owner_id = p_actor and exam_id = p_exam_id;
  elsif p_operation = 'revoke' then
    delete from public.shared_online_exams where owner_id = p_actor and exam_id = p_exam_id;
  else
    raise exception 'SHARE_INVALID';
  end if;
  if entry.id is null then
    return null;
  end if;
  return jsonb_build_object('token', entry.token, 'revision', entry.revision);
end;
$$;

create function public.online_exam_share_read(p_token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', id, 'revision', revision, 'createdAt', created_at, 'exam', exam)
  from public.shared_online_exams
  where token = p_token
$$;

revoke all on function public.online_exam_share_manage(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.online_exam_share_read(text) from public, anon, authenticated;
grant execute on function public.online_exam_share_manage(uuid, uuid, text, text, text, jsonb) to service_role;
grant execute on function public.online_exam_share_read(text) to service_role;

commit;
