begin;

create index if not exists connection_invitations_target_pending
  on public.connection_invitations(recipient_id, sender_id) where status='pending' and recipient_id is not null;

-- A direct invitation is matched on immutable account ID. Legacy email and
-- one-time link invitations still use their existing recipient rules.
drop policy if exists connection_invitations_read on public.connection_invitations;
create policy connection_invitations_read on public.connection_invitations for select to authenticated
  using (sender_id=auth.uid() or recipient_id=auth.uid() or
    (status='pending' and recipient_id is null and recipient_email=lower(auth.jwt()->>'email')));

create or replace function public.find_connection_username(p_username text)
returns table(peer_id uuid, username text, display_name text, relationship text)
language sql stable security definer set search_path = '' as $$
  select d.user_id,d.username,coalesce(case when lower(trim(p.display_name)) is distinct from lower(u.email) then nullif(trim(p.display_name),'') end,'@'||d.username),
    case when public.connection_is_active(d.user_id) then 'connected'
      when exists(select 1 from public.connection_invitations i
        where i.sender_id=d.user_id and i.status='pending' and i.expires_at>now()
          and (i.recipient_id=auth.uid() or (i.recipient_id is null and i.recipient_email=lower(auth.jwt()->>'email'))))
        then 'incoming'
      when exists(select 1 from public.connection_invitations i
        where i.sender_id=auth.uid() and i.status='pending' and i.expires_at>now()
          and (i.recipient_id=d.user_id or (i.recipient_id is null and i.recipient_email=lower(u.email))))
        then 'outgoing'
      else 'available' end
  from public.account_profile_details d
  join auth.users u on u.id=d.user_id
  left join public.profiles p on p.id=d.user_id
  where auth.uid() is not null and d.user_id<>auth.uid()
    and d.username=lower(trim(p_username))
    and not exists(select 1 from public.connection_blocks b
      where (b.blocker_id=auth.uid() and b.blocked_id=d.user_id) or (b.blocker_id=d.user_id and b.blocked_id=auth.uid()))
$$;

create or replace function public.invite_connection_username(p_username text,p_peer uuid,p_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  sender uuid := auth.uid();
  target record;
  invitation_id uuid;
begin
  if sender is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_peer is null or p_peer=sender or p_hash is null or p_hash !~ '^[0-9a-f]{64}$'
     or p_username is null or lower(trim(p_username)) !~ '^[a-z0-9][a-z0-9_]{2,23}$'
    then raise exception 'INVALID_INVITATION'; end if;
  -- Share the email/link quota and serialize invitation changes for this pair.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sender::text,0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'connection:'||least(sender,p_peer)::text||':'||greatest(sender,p_peer)::text,0));
  select * into target from public.find_connection_username(p_username);
  if target.peer_id is distinct from p_peer then raise exception 'CONNECTION_UNAVAILABLE'; end if;
  if target.relationship <> 'available' then raise exception 'INVITATION_ALREADY_EXISTS'; end if;
  if (select count(*) from public.connection_invitations
      where sender_id=sender and created_at>now()-interval '1 day')>=10 then
    raise exception 'INVITATION_RATE_LIMIT';
  end if;
  insert into public.connection_invitations(sender_id,recipient_id,token_hash)
    values(sender,p_peer,p_hash) returning id into invitation_id;
  return invitation_id;
end $$;

create or replace function public.respond_connection_invitation(p_hash text,p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.connection_invitations;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_action is null or p_action not in ('accepted','declined') then raise exception 'INVALID_ACTION'; end if;
  select * into v from public.connection_invitations where token_hash=p_hash;
  if v.id is null then raise exception 'INVITATION_UNAVAILABLE'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'connection:'||least(auth.uid(),v.sender_id)::text||':'||greatest(auth.uid(),v.sender_id)::text,0));
  select * into v from public.connection_invitations where id=v.id for update;
  if v.id is null or v.status<>'pending' or v.expires_at<=now() or v.sender_id=auth.uid()
     or (v.recipient_id is not null and v.recipient_id is distinct from auth.uid())
     or (v.recipient_id is null and v.recipient_email is not null and v.recipient_email is distinct from lower(auth.jwt()->>'email')) then
    raise exception 'INVITATION_UNAVAILABLE';
  end if;
  if exists (select 1 from public.connection_blocks where
    (blocker_id=v.sender_id and blocked_id=auth.uid()) or (blocker_id=auth.uid() and blocked_id=v.sender_id)) then raise exception 'CONNECTION_UNAVAILABLE'; end if;
  if p_action='accepted' then
    insert into public.connections(user_a,user_b) values(least(auth.uid(),v.sender_id),greatest(auth.uid(),v.sender_id)) on conflict do nothing;
  end if;
  update public.connection_invitations set status=p_action,recipient_id=auth.uid(),resolved_at=now() where id=v.id;
  return v.sender_id;
end $$;

create or replace function public.block_connection(p_peer uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or p_peer is null or p_peer=auth.uid() then raise exception 'INVALID_PEER'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'connection:'||least(auth.uid(),p_peer)::text||':'||greatest(auth.uid(),p_peer)::text,0));
  insert into public.connection_blocks(blocker_id,blocked_id) values(auth.uid(),p_peer) on conflict do nothing;
  delete from public.connections where user_a=least(auth.uid(),p_peer) and user_b=greatest(auth.uid(),p_peer);
  delete from public.learning_share_members where (owner_id=auth.uid() and user_id=p_peer)
    or (owner_id=p_peer and user_id=auth.uid());
  update public.connection_invitations set status='cancelled',resolved_at=now() where status='pending'
    and ((sender_id=auth.uid() and (recipient_id=p_peer or (recipient_id is null and recipient_email=(select lower(email) from auth.users where id=p_peer))))
      or (sender_id=p_peer and (recipient_id=auth.uid() or (recipient_id is null and recipient_email=lower(auth.jwt()->>'email')))));
end $$;

create or replace function public.list_connection_invitations()
returns table(id uuid, sender_id uuid, sender_name text, recipient_email text, token_hash text,
  status text, expires_at timestamptz, outgoing boolean)
language sql stable security definer set search_path = '' as $$
  select i.id,i.sender_id,coalesce(nullif(p.display_name,''),'Người dùng MindCanvas'),
    i.recipient_email,i.token_hash,i.status,i.expires_at,(i.sender_id=auth.uid())
  from public.connection_invitations i left join public.profiles p on p.id=i.sender_id
  where i.sender_id=auth.uid() or (i.status='pending' and (i.recipient_id=auth.uid() or (i.recipient_id is null and i.recipient_email=lower(auth.jwt()->>'email'))))
  order by i.created_at desc limit 100
$$;

create or replace function public.list_connection_invitations_with_usernames()
returns table(id uuid,sender_id uuid,sender_name text,recipient_email text,token_hash text,
  status text,expires_at timestamptz,outgoing boolean,recipient_username text)
language sql stable security definer set search_path = '' as $$
  select l.id,l.sender_id,l.sender_name,l.recipient_email,l.token_hash,l.status,l.expires_at,l.outgoing,d.username
  from public.list_connection_invitations() l
  join public.connection_invitations i on i.id=l.id
  left join public.account_profile_details d on l.outgoing and i.recipient_email is null
    and i.status='pending' and d.user_id=i.recipient_id
  order by i.created_at desc,i.id desc
$$;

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
    select 'project_invite',i.id,i.inviter_id,'Canvas được chia sẻ','Lời mời cộng tác đang chờ',
      i.created_at,'workspace',i.project_id
    from public.project_invitations i where i.status='pending' and i.expires_at>now()
      and lower(i.email)=lower(auth.jwt()->>'email')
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

create or replace function public.respond_connection_invitation_by_id(p_id uuid,p_action text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hash text;
begin
  select token_hash into v_hash from public.connection_invitations
    where id=p_id and status='pending' and expires_at>now()
      and (recipient_id=auth.uid() or (recipient_id is null and recipient_email=lower(auth.jwt()->>'email')));
  if v_hash is null then raise exception 'ACCESS_DENIED'; end if;
  perform public.respond_connection_invitation(v_hash,p_action);
end $$;

revoke all on function public.find_connection_username(text), public.invite_connection_username(text,uuid,text),
  public.list_connection_invitations_with_usernames() from public,anon;
grant execute on function public.find_connection_username(text), public.invite_connection_username(text,uuid,text),
  public.list_connection_invitations_with_usernames() to authenticated;

commit;
