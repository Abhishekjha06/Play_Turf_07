begin;

alter table public.score_rooms add column presence_epoch integer not null default 0;

create table public.score_room_blocks (
  room_id uuid not null references public.score_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  blocked_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index score_room_blocks_user on public.score_room_blocks(user_id);
create index score_room_players_room_team on public.score_room_players(room_id, team);
alter table public.score_room_blocks enable row level security;
revoke all on public.score_room_blocks from public, anon, authenticated;
grant select on public.score_room_blocks to authenticated;
create policy "ScoreRoom hosts read room blocks" on public.score_room_blocks
  for select to authenticated using (
    exists (select 1 from public.score_rooms r
      where r.id = room_id and r.host_id = (select auth.uid()))
  );

create function public.score_room_is_blocked(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.score_room_blocks b
    where b.room_id = p_room and b.user_id = (select auth.uid()))
$$;
revoke all on function public.score_room_is_blocked(uuid) from public, anon;
grant execute on function public.score_room_is_blocked(uuid) to authenticated;

-- Restrictive policies also cover public rooms and survive other permissive policies.
create policy "ScoreRoom blocked users cannot read rooms" on public.score_rooms
  as restrictive for select to authenticated using (not public.score_room_is_blocked(id));
create policy "ScoreRoom blocked users cannot read rosters" on public.score_room_players
  as restrictive for select to authenticated using (not public.score_room_is_blocked(room_id));
create policy "ScoreRoom blocked users cannot read scores" on public.score_room_deliveries
  as restrictive for select to authenticated using (not public.score_room_is_blocked(room_id));

create or replace function public.score_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.score_room_is_blocked(p_room) and exists (
    select 1 from public.score_room_players p where p.room_id = p_room and p.user_id = (select auth.uid())
  )
$$;

create or replace function public.score_room_join(p_code text,p_name text,p_team integer default 0)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to join a room'; end if;
  select * into r from public.score_rooms where code=upper(trim(p_code)) for update;
  if not found then raise exception 'Room code not found'; end if;
  if public.score_room_is_blocked(r.id) then raise exception 'You are blocked from this room'; end if;
  select id into v_id from public.score_room_players where room_id=r.id and user_id=auth.uid();
  if v_id is not null then return r.id; end if;
  if r.status='abandoned' then raise exception 'This room was abandoned'; end if;
  if r.status <> 'lobby' and p_team <> 0 then raise exception 'Match has started; join as spectator'; end if;
  if p_team is null or p_team not in (0,1,2) then raise exception 'Invalid team'; end if;
  if p_team=0 and not r.allow_spectators then raise exception 'Spectators are disabled'; end if;
  if p_team>0 and (select count(*) from public.score_room_players where room_id=r.id and team=p_team)>=r.team_size then
    raise exception 'Team is full';
  end if;
  insert into public.score_room_players(room_id,user_id,display_name,team)
  values(r.id,auth.uid(),trim(p_name),p_team);
  return r.id;
end;
$$;

create or replace function public.score_room_manage(p_room uuid,p_action text,p_scorer uuid default null)
returns public.score_rooms language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if not found or r.host_id is distinct from auth.uid() then raise exception 'Host access required'; end if;
  if p_action='pause' and r.status='live' then r.status:='paused';
  elsif p_action='resume' and r.status='paused' then r.status:='live';
  elsif p_action='abandon' and r.status in ('lobby','live','paused','innings_break') then r.status:='abandoned';
  elsif p_action='transfer' and p_scorer is not null and exists(select 1 from public.score_room_players
    where room_id=p_room and user_id=p_scorer) and not exists (
      select 1 from public.score_room_blocks where room_id=p_room and user_id=p_scorer
    ) then r.scorer_id:=p_scorer;
  else raise exception 'Action unavailable'; end if;
  update public.score_rooms set status=r.status,scorer_id=r.scorer_id,version=version+1,updated_at=now()
  where id=p_room returning * into r;
  return r;
end;
$$;

create or replace function public.score_room_snapshot(p_room uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'room', to_jsonb(r),
    'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.joined_at,p.id)
      from public.score_room_players p where p.room_id=r.id), '[]'::jsonb),
    'deliveries', coalesce((select jsonb_agg((to_jsonb(d)-'before_state') order by d.sequence)
      from public.score_room_deliveries d where d.room_id=r.id and d.active), '[]'::jsonb),
    'blocked_players', coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', b.user_id, 'display_name', b.display_name) order by b.blocked_at, b.user_id)
      from public.score_room_blocks b where b.room_id=r.id and r.host_id=(select auth.uid())), '[]'::jsonb)
  )
  from public.score_rooms r where r.id=p_room
$$;

create function public.score_room_presence_topic(p_room uuid, p_epoch integer)
returns text language sql immutable strict set search_path = '' as $$
  select 'scoreroom:' || p_room::text || case when p_epoch > 0 then ':' || p_epoch::text else '' end
$$;
revoke all on function public.score_room_presence_topic(uuid, integer) from public, anon;
grant execute on function public.score_room_presence_topic(uuid, integer) to authenticated;

create function public.score_room_notify_removed_player()
returns trigger language plpgsql security definer set search_path = '' as $$
declare epoch integer;
begin
  if old.user_id is not null and not exists (
    select 1 from public.score_room_blocks where room_id=old.room_id and user_id=old.user_id
  ) then
    select presence_epoch into epoch from public.score_rooms where id=old.room_id;
    -- Phase 2 already publishes to the original topic.
    if epoch > 0 then
      perform realtime.send('{}'::jsonb, 'roster_changed', public.score_room_presence_topic(old.room_id, epoch), true);
    end if;
  end if;
  return old;
end;
$$;
revoke all on function public.score_room_notify_removed_player() from public, anon, authenticated;
create trigger score_room_notify_removed_player after delete on public.score_room_players
  for each row execute function public.score_room_notify_removed_player();

create function public.score_room_block_player(p_room uuid, p_player uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare room public.score_rooms%rowtype; player public.score_room_players%rowtype;
begin
  select * into room from public.score_rooms where id=p_room for update;
  if not found or room.host_id is distinct from auth.uid() then raise exception 'Host access required'; end if;
  select * into player from public.score_room_players where room_id=p_room and id=p_player;
  if not found or player.user_id is null then raise exception 'Choose a registered room player'; end if;
  if player.user_id=room.host_id then raise exception 'The host cannot be blocked'; end if;
  insert into public.score_room_blocks (room_id, user_id, display_name)
    values (p_room, player.user_id, player.display_name) on conflict do nothing;
  if not found then return; end if;

  if room.status='lobby' then
    delete from public.score_room_players where id=player.id;
  else
    -- The recorded cricket lineup must survive access revocation.
    update public.score_room_players set is_captain=false, ready=false where id=player.id;
  end if;
  update public.score_rooms set updated_at=now(), version=version+1, presence_epoch=presence_epoch+1,
    scorer_id=case when scorer_id=player.user_id then host_id else scorer_id end where id=p_room;
  -- Authorization on an already joined Realtime topic is cached by Supabase.
  perform realtime.send('{}'::jsonb, 'roster_changed', public.score_room_presence_topic(p_room, room.presence_epoch), true);
end;
$$;

create function public.score_room_unblock_player(p_room uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare room public.score_rooms%rowtype;
begin
  select * into room from public.score_rooms where id=p_room for update;
  if not found or room.host_id is distinct from auth.uid() then raise exception 'Host access required'; end if;
  delete from public.score_room_blocks where room_id=p_room and user_id=p_user;
  if found then
    update public.score_rooms set updated_at=now(), version=version+1 where id=p_room;
  end if;
end;
$$;

revoke all on function public.score_room_block_player(uuid, uuid) from public, anon;
revoke all on function public.score_room_unblock_player(uuid, uuid) from public, anon;
grant execute on function public.score_room_block_player(uuid, uuid) to authenticated;
grant execute on function public.score_room_unblock_player(uuid, uuid) to authenticated;

-- Hosted projects may have an explicit anon default grant in addition to PUBLIC.
revoke execute on function
  public.score_room_create(text, text, text, integer, integer, boolean, text),
  public.score_room_join(text, text, integer), public.score_room_ready(uuid, boolean),
  public.score_room_start(uuid, uuid, uuid, uuid), public.score_room_set_bowler(uuid, uuid),
  public.score_room_next_innings(uuid, uuid, uuid, uuid), public.score_room_manage(uuid, text, uuid),
  public.score_room_record(uuid, uuid, integer, text, integer, integer, text, uuid, uuid),
  public.score_room_undo(uuid, integer)
from public, anon;

drop policy "ScoreRoom viewers receive presence and roster notices" on realtime.messages;
drop policy "ScoreRoom members publish presence" on realtime.messages;

create function public.score_room_presence_allowed(p_topic text, p_publish boolean)
returns boolean language sql stable strict security invoker set search_path = '' as $$
  select exists (
    select 1 from public.score_rooms r where r.id=case
      when p_topic ~ '^scoreroom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:[0-9]{1,10})?$'
      then split_part(p_topic, ':', 2)::uuid
    end and public.score_room_presence_topic(r.id, r.presence_epoch)=p_topic
    and (not p_publish or public.score_room_member(r.id))
  )
$$;
revoke all on function public.score_room_presence_allowed(text, boolean) from public, anon;
grant execute on function public.score_room_presence_allowed(text, boolean) to authenticated;

create policy "ScoreRoom viewers receive current presence and notices" on realtime.messages
  for select to authenticated using (
    extension in ('presence', 'broadcast') and public.score_room_presence_allowed((select realtime.topic()), false)
  );

create policy "ScoreRoom members publish current presence" on realtime.messages
  for insert to authenticated with check (
    extension='presence' and public.score_room_presence_allowed((select realtime.topic()), true)
  );

create policy "ScoreRoom current topic access is required" on realtime.messages
  as restrictive for select to authenticated using (
    coalesce((select realtime.topic()), '') not like 'scoreroom:%'
    or (extension in ('presence', 'broadcast') and public.score_room_presence_allowed((select realtime.topic()), false))
  );

create policy "ScoreRoom current membership is required to publish" on realtime.messages
  as restrictive for insert to authenticated with check (
    coalesce((select realtime.topic()), '') not like 'scoreroom:%'
    or (extension='presence' and public.score_room_presence_allowed((select realtime.topic()), true))
  );

create policy "ScoreRoom private topics require authentication" on realtime.messages
  as restrictive for all to anon
  using (coalesce((select realtime.topic()), '') not like 'scoreroom:%')
  with check (coalesce((select realtime.topic()), '') not like 'scoreroom:%');

commit;
