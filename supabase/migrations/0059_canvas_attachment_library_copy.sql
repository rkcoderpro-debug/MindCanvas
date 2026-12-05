begin;

-- An imported attachment is a personal file. The source IDs identify which
-- frame to reopen, even if the copy is renamed or moved by its new owner.
alter table public.workspace_files
  add column if not exists source_canvas_id uuid,
  add column if not exists source_canvas_embed_id text;

alter table public.workspace_files drop constraint if exists workspace_file_canvas_copy_check;
alter table public.workspace_files add constraint workspace_file_canvas_copy_check check (
  (source_canvas_id is null and source_canvas_embed_id is null)
  or (source_canvas_id is not null and source_canvas_embed_id is not null
    and canvas_id is null and char_length(source_canvas_embed_id) between 1 and 200)
);

create unique index if not exists workspace_file_canvas_copy_owner_idx
  on public.workspace_files(user_id, source_canvas_id, source_canvas_embed_id)
  where source_canvas_id is not null;

grant insert(source_canvas_id, source_canvas_embed_id) on public.workspace_files to authenticated;
notify pgrst, 'reload schema';

commit;
