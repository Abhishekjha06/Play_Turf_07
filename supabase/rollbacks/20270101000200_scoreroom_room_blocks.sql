-- Roll back Phase 3 only after exporting room block data and approving the return to Phase 2 authorization.
-- A single statement keeps the rollback atomic and makes a second run a no-op.
do $rollback$
begin
  if pg_catalog.to_regclass('public.score_room_blocks') is null
    and not exists (
      select 1 from pg_catalog.pg_attribute
      where attrelid = pg_catalog.to_regclass('public.score_rooms')
        and attname = 'presence_epoch' and not attisdropped
    )
  then
    raise notice 'ScoreRoom Phase 3 is not installed. No changes made.';
    return;
  end if;

  if pg_catalog.to_regprocedure('public.score_room_manage_player(uuid,uuid,text,integer,boolean,text)') is null then
    raise exception 'ScoreRoom Phase 2 is missing. Verify the migration history before running this rollback.';
  end if;

  drop policy if exists "ScoreRoom viewers receive current presence and notices" on realtime.messages;

  drop policy if exists "ScoreRoom members publish current presence" on realtime.messages;
  drop policy if exists "ScoreRoom current topic access is required" on realtime.messages;
  drop policy if exists "ScoreRoom current membership is required to publish" on realtime.messages;
  drop policy if exists "ScoreRoom private topics require authentication" on realtime.messages;
  drop function if exists public.score_room_presence_allowed(text, boolean);

  drop policy if exists "ScoreRoom blocked users cannot read rooms" on public.score_rooms;

  drop policy if exists "ScoreRoom blocked users cannot read rosters" on public.score_room_players;

  drop policy if exists "ScoreRoom blocked users cannot read scores" on public.score_room_deliveries;

  drop trigger if exists score_room_notify_removed_player on public.score_room_players;

  drop function if exists public.score_room_notify_removed_player();

  drop function if exists public.score_room_block_player(uuid, uuid);

  drop function if exists public.score_room_unblock_player(uuid, uuid);

  create or replace function public.score_room_member(p_room uuid)
  returns boolean language sql stable security definer set search_path = ''
  as $$ select exists(select 1 from public.score_room_players p where p.room_id=p_room and p.user_id=(select auth.uid())) $$;

  create or replace function public.score_room_join(p_code text,p_name text,p_team integer default 0)
  returns uuid language plpgsql security definer set search_path = '' as $$
  declare r public.score_rooms%rowtype; v_id uuid;
  begin
    if auth.uid() is null then raise exception 'Sign in to join a room'; end if;
    select * into r from public.score_rooms where code=upper(trim(p_code)) for update;
    if not found then raise exception 'Room code not found'; end if;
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
  end $$;

  create or replace function public.score_room_manage(p_room uuid,p_action text,p_scorer uuid default null)
  returns public.score_rooms language plpgsql security definer set search_path = '' as $$
  declare r public.score_rooms%rowtype;
  begin
    select * into r from public.score_rooms where id=p_room for update;
    if r.host_id is distinct from auth.uid() then raise exception 'Host access required'; end if;
    if p_action='pause' and r.status='live' then r.status:='paused';
    elsif p_action='resume' and r.status='paused' then r.status:='live';
    elsif p_action='abandon' and r.status in ('lobby','live','paused','innings_break') then r.status:='abandoned';
    elsif p_action='transfer' and p_scorer is not null and exists(select 1 from public.score_room_players
      where room_id=p_room and user_id=p_scorer) then r.scorer_id:=p_scorer;
    else raise exception 'Action unavailable'; end if;
    update public.score_rooms set status=r.status,scorer_id=r.scorer_id,version=version+1,updated_at=now()
    where id=p_room returning * into r;
    return r;
  end $$;

  create or replace function public.score_room_snapshot(p_room uuid)
  returns jsonb language sql stable security invoker set search_path = '' as $$
    select jsonb_build_object(
      'room', to_jsonb(r),
      'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.joined_at,p.id)
        from public.score_room_players p where p.room_id=r.id), '[]'::jsonb),
      'deliveries', coalesce((select jsonb_agg((to_jsonb(d)-'before_state') order by d.sequence)
        from public.score_room_deliveries d where d.room_id=r.id and d.active), '[]'::jsonb)
    )
    from public.score_rooms r where r.id=p_room
  $$;

  drop policy if exists "ScoreRoom viewers receive presence and roster notices" on realtime.messages;
  create policy "ScoreRoom viewers receive presence and roster notices" on realtime.messages
    for select to authenticated
    using (
      extension in ('presence', 'broadcast') and exists (
        select 1 from public.score_rooms r where r.id = case
          when (select realtime.topic()) ~ '^scoreroom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
          then split_part((select realtime.topic()), ':', 2)::uuid
        end
      )
    );

  drop policy if exists "ScoreRoom members publish presence" on realtime.messages;
  create policy "ScoreRoom members publish presence" on realtime.messages
    for insert to authenticated
    with check (
      extension = 'presence' and public.score_room_member(case
        when (select realtime.topic()) ~ '^scoreroom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
        then split_part((select realtime.topic()), ':', 2)::uuid
      end)
    );

  drop function if exists public.score_room_is_blocked(uuid);

  drop function if exists public.score_room_presence_topic(uuid, integer);

  drop index if exists public.score_room_players_room_team;

  drop table if exists public.score_room_blocks;

  alter table public.score_rooms drop column if exists presence_epoch;
end;
$rollback$;
