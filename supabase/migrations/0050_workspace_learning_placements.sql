begin;

create table if not exists public.workspace_learning_placements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_id uuid unique references public.quiz_tests(id) on delete cascade,
  deck_id uuid unique references public.flashcard_decks(id) on delete cascade,
  folder_id uuid not null,
  check (num_nonnulls(quiz_id, deck_id) = 1),
  foreign key (user_id, folder_id) references public.folders(user_id, id) on delete cascade
);

create index if not exists workspace_learning_placements_owner_folder_idx
  on public.workspace_learning_placements(user_id, folder_id);

alter table public.workspace_learning_placements enable row level security;
drop policy if exists workspace_learning_placements_owner_read on public.workspace_learning_placements;
create policy workspace_learning_placements_owner_read on public.workspace_learning_placements
  for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.workspace_learning_placements from public, anon, authenticated;
grant select (quiz_id, deck_id, folder_id) on public.workspace_learning_placements to authenticated;

create or replace function public.workspace_learning_place(p_kind text, p_item uuid, p_folder uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then raise exception 'WORKSPACE_LEARNING_FORBIDDEN'; end if;
  if p_kind = 'quiz' then
    perform 1 from public.quiz_tests where id = p_item and user_id = actor for share;
  elsif p_kind = 'flashcard' then
    perform 1 from public.flashcard_decks where id = p_item and user_id = actor for share;
  else
    raise exception 'WORKSPACE_LEARNING_FORBIDDEN';
  end if;
  if not found then raise exception 'WORKSPACE_LEARNING_FORBIDDEN'; end if;

  if p_folder is not null then
    perform 1 from public.folders where id = p_folder and user_id = actor for key share;
    if not found then raise exception 'WORKSPACE_LEARNING_FORBIDDEN'; end if;
  end if;

  if p_folder is null then
    delete from public.workspace_learning_placements
      where user_id = actor and ((p_kind = 'quiz' and quiz_id = p_item) or (p_kind = 'flashcard' and deck_id = p_item));
  elsif p_kind = 'quiz' then
    insert into public.workspace_learning_placements (user_id, quiz_id, folder_id) values (actor, p_item, p_folder)
      on conflict (quiz_id) do update set folder_id = excluded.folder_id
      where workspace_learning_placements.user_id = actor;
  else
    insert into public.workspace_learning_placements (user_id, deck_id, folder_id) values (actor, p_item, p_folder)
      on conflict (deck_id) do update set folder_id = excluded.folder_id
      where workspace_learning_placements.user_id = actor;
  end if;
end;
$$;

revoke all on function public.workspace_learning_place(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.workspace_learning_place(text, uuid, uuid) to authenticated;

commit;
