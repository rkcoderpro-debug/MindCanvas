begin;

-- The API authenticates the caller and supplies their account ID.
-- Resolve only a live document embed on a Canvas that account can access.
create or replace function public.ws_share_member_canvas_attachment(p_actor uuid, p_canvas uuid, p_embed text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare attachment jsonb;
begin
  if p_actor is null or not exists (
    select 1 from public.notes n where n.id = p_canvas and n.deleted_at is null
      and public.can_access_project(n.id, p_actor)
      and exists (
        select 1 from jsonb_array_elements(
          case when jsonb_typeof(n.content#>'{board,embeds}') = 'array'
            then n.content#>'{board,embeds}' else '[]'::jsonb end
        ) entry
        where entry->>'kind' = 'document' and entry->>'id' = p_embed
      )
  ) then raise exception 'SHARE_FORBIDDEN'; end if;

  select jsonb_build_object('owner', f.user_id, 'object', coalesce(f.object_id, f.id), 'title', f.name)
    into attachment
    from public.notes n
    join public.workspace_files f on f.canvas_id = n.id and f.user_id = n.user_id and f.ready
    where n.id = p_canvas and n.deleted_at is null and f.embed_id = p_embed;
  if attachment is null then raise exception 'SHARE_FILE_MISSING'; end if;
  return attachment;
end;
$$;

revoke all on function public.ws_share_member_canvas_attachment(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.ws_share_member_canvas_attachment(uuid,uuid,text) to service_role;
notify pgrst, 'reload schema';

commit;
