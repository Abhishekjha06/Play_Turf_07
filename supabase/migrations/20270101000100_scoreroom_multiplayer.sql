begin;

alter table public.score_room_players
  add column is_captain boolean not null default false,
  add constraint score_room_captain_is_registered_player
    check (not is_captain or (user_id is not null and team in (1, 2)));

create unique index score_room_one_captain_per_side
  on public.score_room_players(room_id, team) where is_captain;

-- Keep a replay receipt even if the host later moves or removes the guest.
create table public.score_room_guest_requests (
  room_id uuid not null references public.score_rooms(id) on delete cascade,
  request_id uuid not null,
  guest_id uuid not null,
  primary key (room_id, request_id)
);
alter table public.score_room_guest_requests enable row level security;
revoke all on public.score_room_guest_requests from public, anon, authenticated;

create function public.score_room_add_guest(p_room uuid, p_name text, p_team integer, p_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  room public.score_rooms%rowtype;
  guest_name text := trim(p_name);
  guest uuid;
begin
  select * into room from public.score_rooms where id = p_room for update;
  if not found or room.host_id is distinct from auth.uid() then
    raise exception 'Host lobby access required';
  end if;
  if p_request_id is not null then
    select guest_id into guest from public.score_room_guest_requests
      where room_id = p_room and request_id = p_request_id;
    if found then return guest; end if;
  end if;
  if room.status <> 'lobby' then raise exception 'Host lobby access required'; end if;
  if p_team is null or p_team not in (1, 2) then raise exception 'Choose a team'; end if;
  if guest_name is null or char_length(guest_name) not between 2 and 40 then
    raise exception 'Enter a guest name between 2 and 40 characters';
  end if;
  -- The room lock also serializes legacy requests and submissions from two host tabs.
  select id into guest from public.score_room_players
    where room_id = p_room and user_id is null and team = p_team and lower(trim(display_name)) = lower(guest_name)
    order by joined_at, id limit 1;
  if not found then
    if (select count(*) from public.score_room_players where room_id = p_room and team = p_team) >= room.team_size then
      raise exception 'Team is full';
    end if;
    insert into public.score_room_players(room_id, display_name, team, ready)
      values(p_room, guest_name, p_team, true) returning id into guest;
  end if;
  if p_request_id is not null then
    insert into public.score_room_guest_requests values(p_room, p_request_id, guest);
  end if;
  return guest;
end;
$$;

create or replace function public.score_room_add_guest(p_room uuid, p_name text, p_team integer)
returns uuid language sql security definer set search_path = '' as $$
  select public.score_room_add_guest(p_room, p_name, p_team, null::uuid)
$$;

create function public.score_room_switch_team(p_room uuid, p_team integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  room public.score_rooms%rowtype;
  player public.score_room_players%rowtype;
begin
  select * into room from public.score_rooms where id = p_room for update;
  if not found or room.status <> 'lobby' then raise exception 'Lobby membership required'; end if;
  select * into player from public.score_room_players where room_id = p_room and user_id = auth.uid();
  if not found then raise exception 'Lobby membership required'; end if;
  if p_team is null or p_team not in (1, 2) then raise exception 'Choose a team'; end if;
  if player.team = p_team then return; end if;
  if (select count(*) from public.score_room_players where room_id = p_room and team = p_team) >= room.team_size then
    raise exception 'Team is full';
  end if;
  update public.score_room_players set team = p_team, ready = false, is_captain = false
    where id = player.id;
end;
$$;

create function public.score_room_manage_player(
  p_room uuid, p_player uuid, p_action text,
  p_team integer default null, p_flag boolean default null, p_name text default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  room public.score_rooms%rowtype;
  player public.score_room_players%rowtype;
  guest_name text := trim(p_name);
  is_host boolean;
begin
  select * into room from public.score_rooms where id = p_room for update;
  if not found or room.status <> 'lobby' or auth.uid() is null then
    raise exception 'Roster management requires a lobby';
  end if;
  is_host := room.host_id = auth.uid();
  if not is_host and (
    p_action is distinct from 'guest_ready' or not exists (
      select 1 from public.score_room_players where room_id = p_room and user_id = auth.uid() and is_captain
    )
  ) then raise exception 'Host access required'; end if;

  select * into player from public.score_room_players where id = p_player and room_id = p_room;
  if not found then raise exception 'Player is no longer in this room'; end if;

  case p_action
    when 'remove' then
      if player.user_id = room.host_id then raise exception 'The host cannot be removed'; end if;
      delete from public.score_room_players where id = player.id;
      -- Parent UPDATE notifies remaining subscribers even where filtered DELETE events are unavailable.
      update public.score_rooms
        set updated_at = now(), version = version + 1,
            scorer_id = case when scorer_id = player.user_id then host_id else scorer_id end
        where id = p_room;
      if player.user_id is not null then
        -- A private-room member may lose SELECT access to the parent UPDATE.
        perform realtime.send('{}'::jsonb, 'roster_changed', 'scoreroom:' || p_room::text, true);
      end if;
    when 'move' then
      if p_team is null or p_team not in (0, 1, 2)
        or (p_team = 0 and (player.user_id is null or not room.allow_spectators)) then
        raise exception 'Choose an available team';
      end if;
      if player.team = p_team then return; end if;
      if p_team > 0 and (select count(*) from public.score_room_players where room_id = p_room and team = p_team) >= room.team_size then
        raise exception 'Team is full';
      end if;
      if player.user_id is null and exists (
        select 1 from public.score_room_players where room_id = p_room and team = p_team and user_id is null
          and lower(trim(display_name)) = lower(trim(player.display_name))
      ) then raise exception 'A guest with that name is already on this team'; end if;
      update public.score_room_players set team = p_team, ready = false, is_captain = false where id = player.id;
    when 'captain' then
      if p_flag is null or player.user_id is null or player.team = 0 then
        raise exception 'Choose a registered team player';
      end if;
      if p_flag then
        update public.score_room_players set is_captain = false
          where room_id = p_room and team = player.team and is_captain and id <> player.id;
      end if;
      update public.score_room_players set is_captain = p_flag where id = player.id;
    when 'guest_name' then
      if player.user_id is not null or guest_name is null or char_length(guest_name) not between 2 and 40 then
        raise exception 'Enter a guest name between 2 and 40 characters';
      end if;
      if exists (
        select 1 from public.score_room_players where room_id = p_room and team = player.team and user_id is null
          and id <> player.id and lower(trim(display_name)) = lower(guest_name)
      ) then raise exception 'A guest with that name is already on this team'; end if;
      update public.score_room_players set display_name = guest_name where id = player.id;
    when 'guest_ready' then
      if player.user_id is not null or player.team = 0 or p_flag is null then raise exception 'Choose a team guest'; end if;
      if not is_host and not exists (
        select 1 from public.score_room_players
          where room_id = p_room and user_id = auth.uid() and is_captain and team = player.team
      ) then raise exception 'Captains may set readiness for guests on their own team'; end if;
      update public.score_room_players set ready = p_flag where id = player.id;
    else raise exception 'Unsupported roster action';
  end case;
end;
$$;

revoke all on function public.score_room_add_guest(uuid, text, integer, uuid) from public, anon;
revoke all on function public.score_room_add_guest(uuid, text, integer) from public, anon;
revoke all on function public.score_room_switch_team(uuid, integer) from public, anon;
revoke all on function public.score_room_manage_player(uuid, uuid, text, integer, boolean, text) from public, anon;
grant execute on function public.score_room_add_guest(uuid, text, integer, uuid) to authenticated;
grant execute on function public.score_room_add_guest(uuid, text, integer) to authenticated;
grant execute on function public.score_room_switch_team(uuid, integer) to authenticated;
grant execute on function public.score_room_manage_player(uuid, uuid, text, integer, boolean, text) to authenticated;

-- Presence is separate from database-owned readiness, roster roles and scores.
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

create policy "ScoreRoom members publish presence" on realtime.messages
  for insert to authenticated
  with check (
    extension = 'presence' and public.score_room_member(case
      when (select realtime.topic()) ~ '^scoreroom:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then split_part((select realtime.topic()), ':', 2)::uuid
    end)
  );

commit;
