-- Account-bound Canvas invitations use the project membership and inbox already in use.
begin;

alter table public.project_invitations
  add column if not exists recipient_id uuid references auth.users(id) on delete cascade,
  alter column email drop not null;

alter table public.project_invitations drop constraint if exists project_invitation_recipient_check;
alter table public.project_invitations add constraint project_invitation_recipient_check
  check ((recipient_id is null) <> (email is null));

create unique index if not exists project_friend_pending_idx
  on public.project_invitations(project_id, recipient_id)
  where recipient_id is not null and status = 'pending';

create or replace function public.invite_project_friend(p_project_id uuid, p_peer_id uuid, p_role text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  invitation_id uuid;
begin
  if actor is null or p_peer_id is null or p_peer_id = actor
    or p_role is null or p_role not in ('viewer', 'editor') then
    raise exception 'PROJECT_INVITE_INVALID';
  end if;
  perform 1 from public.notes where id = p_project_id and user_id = actor and deleted_at is null for share;
  if not found then raise exception 'PROJECT_INVITE_FORBIDDEN'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_project_id::text || ':' || p_peer_id::text, 57));
  perform 1 from public.connections
    where user_a = least(actor, p_peer_id) and user_b = greatest(actor, p_peer_id) for key share;
  if not found or not public.ws_share_file_friends_connected(actor, p_peer_id) then
    raise exception 'CONNECTION_REQUIRED';
  end if;
  if exists(select 1 from public.project_members where project_id = p_project_id and user_id = p_peer_id) then
    raise exception 'PROJECT_FRIEND_ALREADY_MEMBER';
  end if;

  insert into public.project_invitations(project_id, inviter_id, recipient_id, role, token_hash, expires_at)
    values (p_project_id, actor, p_peer_id, p_role,
      replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), now() + interval '7 days')
  on conflict (project_id, recipient_id) where recipient_id is not null and status = 'pending'
    do update set role = excluded.role, expires_at = excluded.expires_at, created_at = clock_timestamp()
  returning id into invitation_id;
  perform public.log_project_activity(p_project_id, 'invited', jsonb_build_object('recipient_id', p_peer_id, 'role', p_role));
  return invitation_id;
end;
$$;

create or replace function public.list_my_pending_project_invitations()
returns table(id uuid, project_id uuid, project_title text, inviter_id uuid, inviter_name text, email text,
  role text, status text, expires_at timestamptz, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select i.id, i.project_id, n.title, i.inviter_id,
    coalesce(nullif(p.display_name, ''), inviter.email::text, 'MindCanvas'), coalesce(i.email, ''),
    i.role, i.status, i.expires_at, i.created_at
  from public.project_invitations i
  join public.notes n on n.id = i.project_id and n.user_id = i.inviter_id and n.deleted_at is null
  join auth.users inviter on inviter.id = i.inviter_id
  join auth.users recipient on recipient.id = auth.uid()
  left join public.profiles p on p.id = i.inviter_id
  where i.status = 'pending' and i.expires_at > now()
    and ((i.recipient_id is null and lower(i.email) = lower(recipient.email))
      or (i.recipient_id = recipient.id and public.ws_share_file_friends_connected(i.inviter_id, recipient.id)))
  order by i.created_at desc;
$$;

create or replace function public.list_project_invitations(p_project_id uuid)
returns table(id uuid, project_id uuid, email text, role text, status text, expires_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.project_owner_id(p_project_id) is distinct from auth.uid() then
    raise exception 'Only the project owner can view invitations';
  end if;
  update public.project_invitations i set status = 'expired'
    where i.project_id = p_project_id and i.status = 'pending' and i.expires_at <= now();
  -- The existing UI uses email as the invitation's display label.
  return query
    select i.id, i.project_id, coalesce(i.email, nullif(p.display_name, ''), 'MindCanvas'), i.role,
      i.status, i.expires_at, i.created_at
    from public.project_invitations i left join public.profiles p on p.id = i.recipient_id
    where i.project_id = p_project_id order by i.created_at desc;
end;
$$;

create or replace function public.accept_project_invitation_by_id(p_invitation_id uuid)
returns table(project_id uuid, role text, title text)
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  invitation public.project_invitations;
  account_email text;
  effective_role text;
  target_project uuid;
begin
  if actor is null then raise exception 'You must be signed in to accept an invitation'; end if;
  select i.project_id into target_project from public.project_invitations i where i.id = p_invitation_id and i.recipient_id = actor;
  if target_project is not null then
    perform pg_advisory_xact_lock(hashtextextended(target_project::text || ':' || actor::text, 57));
  end if;
  select i.* into invitation from public.project_invitations i
    where i.id = p_invitation_id and i.status = 'pending' and i.expires_at > now() for update;
  if invitation.id is null or invitation.inviter_id = actor then
    raise exception 'This invitation is invalid, revoked or already used';
  end if;
  if not exists(select 1 from public.notes n
    where n.id = invitation.project_id and n.user_id = invitation.inviter_id and n.deleted_at is null) then
    raise exception 'This invitation is invalid, revoked or already used';
  end if;
  if invitation.recipient_id is null then
    select lower(u.email) into account_email from auth.users u where u.id = actor;
    if account_email is null or account_email <> lower(invitation.email) then
      raise exception 'Sign in with the invited email address to accept this invitation';
    end if;
    insert into public.project_members(project_id, user_id, role)
      values (invitation.project_id, actor, invitation.role)
      on conflict on constraint project_members_pkey do update set role = excluded.role, updated_at = now();
  else
    if invitation.recipient_id <> actor then raise exception 'PROJECT_INVITE_FORBIDDEN'; end if;
    perform 1 from public.connections
      where user_a = least(actor, invitation.inviter_id) and user_b = greatest(actor, invitation.inviter_id) for key share;
    if not found or not public.ws_share_file_friends_connected(invitation.inviter_id, actor) then
      raise exception 'CONNECTION_REQUIRED';
    end if;
    insert into public.project_members(project_id, user_id, role)
      values (invitation.project_id, actor, invitation.role)
      on conflict on constraint project_members_pkey do nothing;
  end if;
  select m.role into effective_role from public.project_members m where m.project_id = invitation.project_id and m.user_id = actor;
  update public.project_invitations i set status = 'accepted', accepted_by = actor, accepted_at = now() where i.id = invitation.id;
  perform public.log_project_activity(invitation.project_id, 'invitation_accepted', '{}'::jsonb);
  return query select n.id, effective_role, n.title from public.notes n where n.id = invitation.project_id;
end;
$$;

create or replace function public.decline_project_invitation(p_invitation_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then return false; end if;
  update public.project_invitations i set status = 'declined', declined_by = actor, declined_at = now()
  where i.id = p_invitation_id and i.status = 'pending' and i.expires_at > now()
    and (i.recipient_id = actor or (i.recipient_id is null
      and lower(i.email) = (select lower(u.email) from auth.users u where u.id = actor)));
  return found;
end;
$$;

-- Preserve the owner's stored viewport when another account writes via RLS.
-- Link writes also set the original viewport explicitly below.
create or replace function public.preserve_collaborator_canvas_viewport()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() <> old.user_id
    and old.content->>'type' = 'mindcanvas-board' and new.content->>'type' = 'mindcanvas-board'
    and jsonb_typeof(new.content->'board') = 'object' then
    new.content := jsonb_set(new.content, '{board}',
      ((new.content->'board') - 'viewport') ||
      case when old.content->'board' ? 'viewport'
        then jsonb_build_object('viewport', old.content#>'{board,viewport}') else '{}'::jsonb end);
  end if;
  return new;
end;
$$;

drop trigger if exists preserve_collaborator_canvas_viewport on public.notes;
create trigger preserve_collaborator_canvas_viewport before update of content on public.notes
  for each row execute function public.preserve_collaborator_canvas_viewport();

revoke all on function public.preserve_collaborator_canvas_viewport() from public, anon, authenticated;
revoke all on function public.invite_project_friend(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.invite_project_friend(uuid,uuid,text) to authenticated;

create or replace function public.list_activity_notifications()
returns jsonb language sql stable security definer set search_path = '' as $$
  with events as (
    select 'message'::text kind,m.id source_id,m.sender_id actor_id,'Tin nhắn mới'::text title,
      case when m.resource_kind is null then left(m.body,120)
        else 'Đã chia sẻ '||case m.resource_kind when 'quiz' then 'Quiz' when 'flashcard' then 'Flashcard' when 'lab' then 'Lab' else 'tài liệu' end||coalesce(': '||m.resource_title,'') end preview,
      m.created_at,'connections'::text target,m.sender_id target_id
    from (select distinct on (sender_id) * from public.direct_messages
      where recipient_id=auth.uid() order by sender_id,created_at desc,id desc) m
    where public.connection_is_active(m.sender_id)
    union all
    select 'connection_invite',i.id,i.sender_id,'Lời mời kết nối',
      coalesce(nullif(p.display_name,''),'Một người dùng')||' muốn kết nối',i.created_at,'connections',null::uuid
    from public.connection_invitations i left join public.profiles p on p.id=i.sender_id
    where i.status='pending' and i.expires_at>now() and (i.recipient_id=auth.uid() or (i.recipient_id is null and i.recipient_email=lower(auth.jwt()->>'email')))
      and not exists(select 1 from public.connection_blocks b where
        (b.blocker_id=auth.uid() and b.blocked_id=i.sender_id) or (b.blocker_id=i.sender_id and b.blocked_id=auth.uid()))
    union all
    select 'learning_invite',i.id,i.owner_id,'Lời mời chia sẻ học liệu',
      case i.kind when 'quiz' then 'Quiz' when 'flashcard' then 'Flashcard' when 'document' then 'Tài liệu' else 'Lab' end||' được chia sẻ với bạn',
      i.created_at,'shared',i.resource_id
    from public.learning_share_invitations i
    where i.status='pending' and i.expires_at>now() and i.email=lower(auth.jwt()->>'email')
      and public.learning_resource_owner(i.kind,i.resource_id,i.owner_id)
      and public.learning_share_tier(i.owner_id)>=public.learning_required_tier(i.kind)
    union all
    select 'shared_learning',m.resource_id,m.owner_id,'Học liệu đã chia sẻ',
      case m.kind when 'quiz' then 'Quiz' when 'flashcard' then 'Flashcard' when 'document' then 'Tài liệu' else 'Lab' end||' đã có trong mục chia sẻ',
      m.created_at,'shared',m.resource_id
    from public.learning_share_members m
    where m.user_id=auth.uid() and m.invitation_id is null
      and public.learning_resource_owner(m.kind,m.resource_id,m.owner_id)
      and public.learning_share_tier(m.owner_id)>=public.learning_required_tier(m.kind)
      and not exists(select 1 from public.direct_messages dm where dm.recipient_id=auth.uid()
        and dm.sender_id=m.owner_id and dm.resource_kind=m.kind and dm.resource_id=m.resource_id)
    union all
    select 'class_invite',m.class_id,c.teacher_id,'Lời mời vào lớp',c.name,m.created_at,'classrooms',m.class_id
    from public.classroom_members m join public.classrooms c on c.id=m.class_id
    where m.student_id=auth.uid() and m.status='pending'
    union all
    select 'teacher_invite',l.teacher_id,l.teacher_id,'Lời mời học trò',
      coalesce(nullif(p.display_name,''),'Giáo viên')||' muốn kết nối học tập',l.created_at,'classrooms',null::uuid
    from public.teacher_student_links l left join public.profiles p on p.id=l.teacher_id
    where l.student_id=auth.uid() and l.status='pending'
    union all
    select 'assignment',a.id,c.teacher_id,'Bài tập mới',a.title,a.created_at,'classrooms',a.class_id
    from public.class_assignments a join public.classrooms c on c.id=a.class_id
    join public.classroom_members m on m.class_id=a.class_id and m.student_id=auth.uid()
    where m.status='active' and a.archived_at is null and a.created_at>=m.created_at
    union all
    select 'project_invite',i.id,i.inviter_id,'Lời mời vào Canvas',
      n.title || ' · ' || case when i.role = 'editor' then 'Có thể chỉnh sửa' else 'Chỉ xem' end,
      i.created_at,'workspace',i.project_id
    from public.project_invitations i
    join public.notes n on n.id = i.project_id and n.user_id = i.inviter_id and n.deleted_at is null
    where i.status = 'pending' and i.expires_at > now()
      and ((i.recipient_id is null and lower(i.email) = lower(auth.jwt()->>'email'))
        or (i.recipient_id = auth.uid() and public.ws_share_file_friends_connected(i.inviter_id, i.recipient_id)))
  )
  select coalesce(jsonb_agg(to_jsonb(n) order by n.read_at nulls first,n.created_at desc,n.source_id desc),'[]'::jsonb)
  from (select e.kind,e.source_id,e.actor_id,e.title,e.preview,e.created_at,e.target,e.target_id,
      coalesce(case when r.read_at>=e.created_at then r.read_at end,case when e.kind='message' then (
        select d.last_read_at from public.direct_message_reads d
        where d.user_id=auth.uid() and d.peer_id=e.actor_id and d.last_read_at>=e.created_at
      ) end) read_at
    from events e left join public.activity_notification_reads r
      on r.user_id=auth.uid() and r.kind=e.kind and r.source_id=e.source_id
    order by read_at nulls first,e.created_at desc,e.source_id desc limit 100) n
$$;

-- Link editors retain the stored viewport and can save again using the returned revision.
create or replace function public.ws_share_write(p_token text,p_actor uuid,p_kind text,p_id uuid,p_op text,p jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare g public.workspace_share_grants; r text; target record; f public.workspace_files; staged uuid; orig uuid; new_questions jsonb; saved_canvas_revision text;
begin
  if p_actor is null then raise exception 'SHARE_FORBIDDEN'; end if;
  if p_op='attach' then
    select * into target from public.ws_share_resource('canvas',p_id);
    if p_kind<>'canvas' or target.owner_id is distinct from p_actor then raise exception 'SHARE_FORBIDDEN'; end if;
    g.owner_id:=p_actor;
    if not exists(select 1 from public.notes n cross join lateral jsonb_array_elements(n.content->'board'->'embeds') e
      where n.id=p_id and n.user_id=p_actor and n.deleted_at is null and e->>'kind'='document' and e->>'id'=p->>'embed') then raise exception 'SHARE_CONFLICT'; end if;
  else
    select * into g from public.workspace_share_grants where token=p_token for share;
    -- Check after locking the resource: a concurrent move must not carry
    -- an edit through using the resource's former folder permissions.
    if p_kind='file' then perform 1 from public.workspace_files where id=p_id for update;
    elsif p_kind='folder' then perform 1 from public.folders where id=p_id for update;
    elsif p_kind='canvas' then perform 1 from public.notes where id=p_id for update;
    elsif p_kind='quiz' then perform 1 from public.quiz_tests where id=p_id for update;
    elsif p_kind='flashcard' then perform 1 from public.flashcard_decks where id=p_id for update; end if;
    r:=public.ws_share_role(p_token,p_actor,null,p_kind,p_id);
    if r is null or r not in ('owner','editor') then raise exception 'SHARE_FORBIDDEN'; end if;
  end if;
  if p_op in ('attach','replace','add-file') then
    staged:=(p->>'object')::uuid;
    if not exists(select 1 from storage.objects o where o.bucket_id='workspace-files' and o.name=g.owner_id::text||'/'||staged::text and o.metadata->>'size'=p->>'size') then raise exception 'SHARE_INVALID'; end if;
    if p_op='replace' and p_kind='file' then
      select * into f from public.workspace_files where id=p_id and ready and user_id=g.owner_id for update;
      if f.id is null or f.content_revision::text is distinct from p->>'revision' then raise exception 'SHARE_CONFLICT'; end if;
      orig:=coalesce(f.object_id,f.id);
      update public.workspace_files set size_bytes=(p->>'size')::bigint,object_id=staged,content_revision=gen_random_uuid()
        where id=f.id and user_id=g.owner_id;
    elsif p_op='add-file' and p_kind='folder' then
      insert into public.workspace_files(id,user_id,folder_id,name,size_bytes,ready) values(staged,g.owner_id,p_id,p->>'name',(p->>'size')::bigint,true);
    elsif p_op='attach' then
      perform pg_advisory_xact_lock(hashtextextended(p_id::text||(p->>'embed'),449));
      select * into f from public.workspace_files where canvas_id=p_id and embed_id=p->>'embed' and user_id=g.owner_id for update;
      if f.id is not null then
        orig:=coalesce(f.object_id,f.id);
        update public.workspace_files set size_bytes=(p->>'size')::bigint,object_id=staged,name=p->>'name',content_revision=gen_random_uuid() where id=f.id;
        return jsonb_build_object('id',f.id,'old',orig);
      end if;
      insert into public.workspace_files(id,user_id,canvas_id,embed_id,name,size_bytes,ready)
        values(staged,g.owner_id,p_id,p->>'embed',p->>'name',(p->>'size')::bigint,true);
    else raise exception 'SHARE_INVALID';
    end if;
    return jsonb_build_object('id',case when p_op='replace' then p_id else staged end,'old',orig);
  elsif p_op='mkdir' and p_kind='folder' then
    insert into public.folders(user_id,parent_id,name) values(g.owner_id,p_id,left(btrim(p->>'title'),80));
  elsif p_op='rename' and p_kind='folder' then
    update public.folders set name=left(btrim(p->>'title'),80) where id=p_id and user_id=g.owner_id;
  elsif p_op='rename' and p_kind='file' then
    update public.workspace_files set name=p->>'title' where id=p_id and user_id=g.owner_id and ready;
  elsif p_op='rename' and p_kind='flashcard' then
    update public.flashcard_decks set name=p->>'title',updated_at=clock_timestamp() where id=p_id and user_id=g.owner_id;
  elsif p_op='card' and p_kind='flashcard' then
    if p->>'id' is null then
      insert into public.flashcards(deck_id,user_id,front,back) values(p_id,g.owner_id,p->>'front',p->>'back');
    else
      update public.flashcards set front=p->>'front',back=p->>'back',updated_at=clock_timestamp()
        where id=(p->>'id')::uuid and deck_id=p_id and user_id=g.owner_id and updated_at::text=p->>'revision';
      if not found then raise exception 'SHARE_CONFLICT'; end if;
    end if;
    update public.flashcard_decks set updated_at=clock_timestamp() where id=p_id and user_id=g.owner_id;
  elsif p_op='quiz' and p_kind='quiz' then
    new_questions:=p->'questions';
    if jsonb_typeof(new_questions) is distinct from 'array' or jsonb_array_length(new_questions) not between 1 and 100 then raise exception 'SHARE_INVALID'; end if;
    if exists(select 1 from jsonb_array_elements(new_questions) item where item->>'prompt' is null or length(btrim(item->>'prompt'))=0
      or coalesce(jsonb_typeof(item->'options'),'')<>'array' or coalesce(item->>'correctIndex','') !~ '^[0-3]$') then raise exception 'SHARE_INVALID'; end if;
    if exists(select 1 from jsonb_array_elements(new_questions) item where jsonb_array_length(item->'options')<>4
      or exists(select 1 from jsonb_array_elements(item->'options') option where jsonb_typeof(option)<>'string' or length(btrim(option#>>'{}'))=0)) then raise exception 'SHARE_INVALID'; end if;
    if (select count(distinct e->>'id') from jsonb_array_elements(new_questions) e)<>jsonb_array_length(new_questions) then raise exception 'SHARE_INVALID'; end if;
    update public.quiz_tests q set title=p->>'title',description=coalesce(p->>'description',''),questions=(
      select jsonb_agg(coalesce((select jsonb_strip_nulls(jsonb_build_object('sourcePage',old->'sourcePage','topic',old->'topic'))
        from jsonb_array_elements(q.questions) old where old->>'id'=item->>'id' limit 1),'{}'::jsonb)||item order by n)
      from jsonb_array_elements(new_questions) with ordinality items(item,n)),updated_at=clock_timestamp()
      where id=p_id and user_id=g.owner_id and updated_at::text=p->>'revision';
  elsif p_op='canvas' and p_kind='canvas' then
    if jsonb_typeof(p->'board') is distinct from 'object' or p->'board'->>'id' is distinct from p_id::text then raise exception 'SHARE_INVALID'; end if;
    update public.notes set title=p->'board'->>'title',
      content=jsonb_set(content,'{board}',((p->'board')-'media'-'embeds'-'background'-'sourceDocuments'-'viewport')
        || jsonb_strip_nulls(jsonb_build_object('media',coalesce(content#>'{board,media}','[]'::jsonb),
           'embeds',coalesce(content#>'{board,embeds}','[]'::jsonb),'background',content#>'{board,background}',
           'sourceDocuments',content#>'{board,sourceDocuments}','viewport',content#>'{board,viewport}'))),updated_at=clock_timestamp(),revision=revision+1,thumbnail=null
      where id=p_id and user_id=g.owner_id and deleted_at is null and updated_at::text=p->>'revision'
      returning updated_at::text into saved_canvas_revision;
  else raise exception 'SHARE_INVALID';
  end if;
  if not found then raise exception 'SHARE_CONFLICT'; end if;
  return jsonb_strip_nulls(jsonb_build_object('ok', true, 'revision', saved_canvas_revision));
end $$;

notify pgrst, 'reload schema';
commit;
