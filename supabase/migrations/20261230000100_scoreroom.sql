-- ScoreRoom: authoritative cricket rooms and an append-only delivery audit.
create table public.score_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  host_id uuid not null references auth.users(id),
  scorer_id uuid not null references auth.users(id),
  name text not null check (char_length(name) between 3 and 80),
  team_a text not null check (char_length(team_a) between 2 and 40),
  team_b text not null check (char_length(team_b) between 2 and 40),
  team_size integer not null default 6 check (team_size between 2 and 15),
  max_overs integer not null default 6 check (max_overs between 2 and 20),
  is_public boolean not null default false,
  allow_spectators boolean not null default true,
  status text not null default 'lobby' check (status in ('lobby','live','paused','innings_break','finished','abandoned')),
  innings integer not null default 1 check (innings in (1,2)),
  runs integer not null default 0,
  wickets integer not null default 0,
  legal_balls integer not null default 0,
  extras integer not null default 0,
  first_runs integer,
  first_wickets integer,
  target integer,
  striker_id uuid,
  non_striker_id uuid,
  bowler_id uuid,
  awaiting_bowler boolean not null default false,
  free_hit boolean not null default false,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.score_room_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.score_rooms(id) on delete cascade,
  user_id uuid references auth.users(id),
  display_name text not null check (char_length(display_name) between 2 and 40),
  team integer not null default 0 check (team in (0,1,2)),
  ready boolean not null default false,
  joined_at timestamptz not null default now()
);
create unique index score_room_one_membership on public.score_room_players(room_id,user_id) where user_id is not null;
create index score_room_players_room on public.score_room_players(room_id);
create index score_rooms_host on public.score_rooms(host_id,created_at desc);

create table public.score_room_deliveries (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.score_rooms(id) on delete cascade,
  client_id uuid not null,
  innings integer not null,
  sequence integer not null,
  kind text not null check (kind in ('run','wide','no_ball','bye','leg_bye','wicket')),
  bat_runs integer not null,
  completed_runs integer not null,
  total_runs integer not null,
  legal boolean not null,
  batter_id uuid,
  bowler_id uuid,
  dismissed_id uuid,
  incoming_id uuid,
  dismissal text,
  before_state jsonb not null,
  active boolean not null default true,
  recorded_by uuid not null references auth.users(id),
  recorded_at timestamptz not null default now(),
  undone_by uuid references auth.users(id),
  undone_at timestamptz,
  unique(room_id,client_id),
  unique(room_id,sequence)
);
create index score_room_deliveries_room on public.score_room_deliveries(room_id,sequence desc);

create or replace function public.score_room_member(p_room uuid)
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.score_room_players p where p.room_id=p_room and p.user_id=(select auth.uid())) $$;

alter table public.score_rooms enable row level security;
alter table public.score_room_players enable row level security;
alter table public.score_room_deliveries enable row level security;
create policy "Room members and public rooms read" on public.score_rooms for select to authenticated
  using (is_public or host_id=(select auth.uid()) or public.score_room_member(id));
create policy "Room members read roster" on public.score_room_players for select to authenticated
  using (public.score_room_member(room_id) or exists(select 1 from public.score_rooms r where r.id=room_id and r.is_public));
create policy "Room members read deliveries" on public.score_room_deliveries for select to authenticated
  using (public.score_room_member(room_id) or exists(select 1 from public.score_rooms r where r.id=room_id and r.is_public));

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

create or replace function public.score_room_create(
  p_name text, p_team_a text, p_team_b text, p_team_size integer, p_max_overs integer, p_public boolean, p_display_name text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_code text;
begin
  if auth.uid() is null then raise exception 'Sign in to create a room'; end if;
  if p_team_size not between 2 and 15 or p_max_overs not between 2 and 20 then raise exception 'Invalid match settings'; end if;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
    insert into public.score_rooms(code,host_id,scorer_id,name,team_a,team_b,team_size,max_overs,is_public)
    values(v_code,auth.uid(),auth.uid(),trim(p_name),trim(p_team_a),trim(p_team_b),p_team_size,p_max_overs,coalesce(p_public,false))
    on conflict (code) do nothing returning id into v_id;
    exit when found;
  end loop;
  insert into public.score_room_players(room_id,user_id,display_name,team,ready)
  values(v_id,auth.uid(),trim(p_display_name),1,true);
  return v_id;
end $$;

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

create or replace function public.score_room_add_guest(p_room uuid,p_name text,p_team integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype; v_id uuid;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if r.host_id is distinct from auth.uid() or r.status<>'lobby' then raise exception 'Host lobby access required'; end if;
  if p_team not in (1,2) then raise exception 'Choose a team'; end if;
  if (select count(*) from public.score_room_players where room_id=p_room and team=p_team)>=r.team_size then raise exception 'Team is full'; end if;
  insert into public.score_room_players(room_id,display_name,team,ready) values(p_room,trim(p_name),p_team,true) returning id into v_id;
  return v_id;
end $$;

create or replace function public.score_room_ready(p_room uuid,p_ready boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.score_rooms where id=p_room and status='lobby' for update;
  if not found then raise exception 'Lobby membership required'; end if;
  update public.score_room_players p set ready=p_ready
  where room_id=p_room and user_id=auth.uid() and team>0;
  if not found then raise exception 'Lobby membership required'; end if;
end $$;

create or replace function public.score_room_start(p_room uuid,p_striker uuid,p_non_striker uuid,p_bowler uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if r.host_id is distinct from auth.uid() or r.status<>'lobby' then raise exception 'Host lobby access required'; end if;
  if exists(select 1 from generate_series(1,2) as t(team)
    where (select count(*) from public.score_room_players p where p.room_id=p_room and p.team=t.team)<2)
  then raise exception 'Each team needs at least two players'; end if;
  if p_striker=p_non_striker or
     not exists(select 1 from public.score_room_players where id=p_striker and room_id=p_room and team=1) or
     not exists(select 1 from public.score_room_players where id=p_non_striker and room_id=p_room and team=1) or
     not exists(select 1 from public.score_room_players where id=p_bowler and room_id=p_room and team=2)
  then raise exception 'Select two batters and an opposing bowler'; end if;
  update public.score_rooms set status='live',striker_id=p_striker,non_striker_id=p_non_striker,bowler_id=p_bowler,
    version=version+1,updated_at=now() where id=p_room;
end $$;

create or replace function public.score_room_set_bowler(p_room uuid,p_bowler uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if r.scorer_id is distinct from auth.uid() or r.status<>'live' or not r.awaiting_bowler then raise exception 'Bowler selection is unavailable'; end if;
  if p_bowler=r.bowler_id or not exists(select 1 from public.score_room_players
    where id=p_bowler and room_id=p_room and team=case when r.innings=1 then 2 else 1 end)
  then raise exception 'Choose a different eligible bowler'; end if;
  update public.score_rooms set bowler_id=p_bowler,awaiting_bowler=false,version=version+1,updated_at=now() where id=p_room;
end $$;

create or replace function public.score_room_next_innings(p_room uuid,p_striker uuid,p_non_striker uuid,p_bowler uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if r.host_id is distinct from auth.uid() or r.status<>'innings_break' then raise exception 'Innings break required'; end if;
  if p_striker=p_non_striker or
     not exists(select 1 from public.score_room_players where id=p_striker and room_id=p_room and team=2) or
     not exists(select 1 from public.score_room_players where id=p_non_striker and room_id=p_room and team=2) or
     not exists(select 1 from public.score_room_players where id=p_bowler and room_id=p_room and team=1)
  then raise exception 'Select two batters and an opposing bowler'; end if;
  update public.score_rooms set innings=2,status='live',first_runs=r.runs,first_wickets=r.wickets,target=r.runs+1,
    runs=0,wickets=0,legal_balls=0,extras=0,striker_id=p_striker,non_striker_id=p_non_striker,bowler_id=p_bowler,
    awaiting_bowler=false,free_hit=false,version=version+1,updated_at=now() where id=p_room;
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

create or replace function public.score_room_record(
  p_room uuid,p_client_id uuid,p_version integer,p_kind text,p_bat_runs integer default 0,
  p_completed_runs integer default 0,p_dismissal text default null,p_dismissed uuid default null,p_incoming uuid default null
) returns public.score_rooms language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype; v_total integer; v_legal boolean; v_striker uuid; v_non uuid; v_swap uuid; v_wickets integer;
  v_status text; v_await boolean; v_free boolean; v_seq integer; v_team integer;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if not found or r.scorer_id is distinct from auth.uid() then raise exception 'Scorer access required'; end if;
  if exists(select 1 from public.score_room_deliveries where room_id=p_room and client_id=p_client_id) then return r; end if;
  if r.version is distinct from p_version then raise exception 'Score changed; refresh and retry'; end if;
  if r.status<>'live' or r.awaiting_bowler then raise exception 'Match is not ready for a delivery'; end if;
  if p_kind is null or p_bat_runs is null or p_completed_runs is null or
     p_kind not in ('run','wide','no_ball','bye','leg_bye','wicket') or
     p_bat_runs not between 0 and 6 or p_completed_runs not between 0 and 6
  then raise exception 'Invalid delivery'; end if;
  if (p_kind='run' and p_bat_runs<>p_completed_runs) or
     (p_kind in ('wide','bye','leg_bye','wicket') and p_bat_runs<>0) or
     (p_kind='no_ball' and p_completed_runs<p_bat_runs)
  then raise exception 'Invalid run breakdown'; end if;
  if p_kind<>'wicket' and (p_dismissal is not null or p_dismissed is not null or p_incoming is not null)
  then raise exception 'Dismissal details require a wicket'; end if;
  if p_kind='wicket' then
    if p_dismissal is null or p_dismissal not in ('Bowled','Caught','Run Out','LBW','Stumped','Hit Wicket','Retired Out') or
       p_dismissed is null or p_dismissed not in (r.striker_id,r.non_striker_id) or r.free_hit and p_dismissal<>'Run Out' or
       (p_dismissal<>'Run Out' and (p_completed_runs<>0 or p_dismissed<>r.striker_id))
    then raise exception 'Invalid dismissal'; end if;
    v_team := case when r.innings=1 then 1 else 2 end;
    if p_incoming is null and r.wickets+1 < (select count(*)-1 from public.score_room_players where room_id=p_room and team=v_team)
    then raise exception 'Choose an incoming batter'; end if;
    if p_incoming is not null and not exists(select 1 from public.score_room_players p where p.id=p_incoming
      and p.room_id=p_room and p.team=v_team and p.id not in (r.striker_id,r.non_striker_id)
      and not exists(select 1 from public.score_room_deliveries d where d.room_id=p_room and d.active
        and d.innings=r.innings and d.dismissed_id=p.id))
    then raise exception 'Incoming batter is ineligible'; end if;
  end if;
  v_legal := p_kind not in ('wide','no_ball');
  v_total := p_completed_runs + case when p_kind in ('wide','no_ball') then 1 else 0 end;
  v_striker := r.striker_id; v_non := r.non_striker_id;
  v_wickets := r.wickets + case when p_kind='wicket' then 1 else 0 end;
  v_free := p_kind='no_ball' or (p_kind='wide' and r.free_hit);
  if p_kind='wicket' and p_incoming is not null then
    if p_dismissed=r.striker_id then v_striker:=p_incoming; else v_non:=p_incoming; end if;
  end if;
  if p_completed_runs%2=1 then v_swap:=v_striker; v_striker:=v_non; v_non:=v_swap; end if;
  if v_legal and (r.legal_balls+1)%6=0 then
    select v_non,v_striker into v_striker,v_non;
  end if;
  v_status := 'live';
  if r.innings=2 and r.runs+v_total>=r.target then v_status:='finished';
  elsif v_wickets >= (select count(*)-1 from public.score_room_players where room_id=p_room and team=case when r.innings=1 then 1 else 2 end)
    or r.legal_balls+(case when v_legal then 1 else 0 end) >= r.max_overs*6 then
    v_status:=case when r.innings=1 then 'innings_break' else 'finished' end;
  end if;
  v_await := v_status='live' and v_legal and (r.legal_balls+1)%6=0;
  select coalesce(max(sequence),0)+1 into v_seq from public.score_room_deliveries where room_id=p_room;
  insert into public.score_room_deliveries(room_id,client_id,innings,sequence,kind,bat_runs,completed_runs,total_runs,
    legal,batter_id,bowler_id,dismissed_id,incoming_id,dismissal,before_state,recorded_by)
  values(p_room,p_client_id,r.innings,v_seq,p_kind,p_bat_runs,p_completed_runs,v_total,v_legal,r.striker_id,r.bowler_id,
    case when p_kind='wicket' then p_dismissed end,p_incoming,p_dismissal,to_jsonb(r),auth.uid());
  update public.score_rooms set runs=r.runs+v_total,wickets=v_wickets,legal_balls=r.legal_balls+case when v_legal then 1 else 0 end,
    extras=r.extras+v_total-p_bat_runs,striker_id=v_striker,non_striker_id=v_non,free_hit=v_free,
    awaiting_bowler=v_await,status=v_status,version=r.version+1,updated_at=now()
    where id=p_room returning * into r;
  return r;
end $$;

create or replace function public.score_room_undo(p_room uuid,p_version integer)
returns public.score_rooms language plpgsql security definer set search_path = '' as $$
declare r public.score_rooms%rowtype; d public.score_room_deliveries%rowtype;
begin
  select * into r from public.score_rooms where id=p_room for update;
  if r.scorer_id is distinct from auth.uid() or r.version is distinct from p_version then raise exception 'Scorer access or score version changed'; end if;
  if r.status not in ('live','paused','innings_break','finished') then raise exception 'Undo unavailable'; end if;
  select * into d from public.score_room_deliveries where room_id=p_room and active order by sequence desc limit 1 for update;
  if not found then raise exception 'No delivery to undo'; end if;
  if d.innings<>r.innings then raise exception 'Previous innings cannot be undone'; end if;
  update public.score_room_deliveries set active=false,undone_by=auth.uid(),undone_at=now() where id=d.id;
  update public.score_rooms set runs=(d.before_state->>'runs')::integer,wickets=(d.before_state->>'wickets')::integer,
    legal_balls=(d.before_state->>'legal_balls')::integer,extras=(d.before_state->>'extras')::integer,
    striker_id=(d.before_state->>'striker_id')::uuid,non_striker_id=(d.before_state->>'non_striker_id')::uuid,
    bowler_id=(d.before_state->>'bowler_id')::uuid,free_hit=(d.before_state->>'free_hit')::boolean,
    awaiting_bowler=(d.before_state->>'awaiting_bowler')::boolean,status=case when r.status='paused' then 'paused' else d.before_state->>'status' end,
    version=r.version+1,updated_at=now() where id=p_room returning * into r;
  return r;
end $$;

revoke all on public.score_rooms, public.score_room_players, public.score_room_deliveries from anon, authenticated;
revoke all on function public.score_room_member(uuid) from public, anon;
revoke all on function public.score_room_snapshot(uuid) from public, anon;
revoke all on function public.score_room_create(text,text,text,integer,integer,boolean,text) from public;
revoke all on function public.score_room_join(text,text,integer) from public;
revoke all on function public.score_room_add_guest(uuid,text,integer) from public;
revoke all on function public.score_room_ready(uuid,boolean) from public;
revoke all on function public.score_room_start(uuid,uuid,uuid,uuid) from public;
revoke all on function public.score_room_set_bowler(uuid,uuid) from public;
revoke all on function public.score_room_next_innings(uuid,uuid,uuid,uuid) from public;
revoke all on function public.score_room_manage(uuid,text,uuid) from public;
revoke all on function public.score_room_record(uuid,uuid,integer,text,integer,integer,text,uuid,uuid) from public;
revoke all on function public.score_room_undo(uuid,integer) from public;
grant select on public.score_rooms, public.score_room_players, public.score_room_deliveries to authenticated;
grant execute on function public.score_room_member(uuid) to authenticated;
grant execute on function public.score_room_snapshot(uuid) to authenticated;
grant execute on function public.score_room_create(text,text,text,integer,integer,boolean,text) to authenticated;
grant execute on function public.score_room_join(text,text,integer) to authenticated;
grant execute on function public.score_room_add_guest(uuid,text,integer) to authenticated;
grant execute on function public.score_room_ready(uuid,boolean) to authenticated;
grant execute on function public.score_room_start(uuid,uuid,uuid,uuid) to authenticated;
grant execute on function public.score_room_set_bowler(uuid,uuid) to authenticated;
grant execute on function public.score_room_next_innings(uuid,uuid,uuid,uuid) to authenticated;
grant execute on function public.score_room_manage(uuid,text,uuid) to authenticated;
grant execute on function public.score_room_record(uuid,uuid,integer,text,integer,integer,text,uuid,uuid) to authenticated;
grant execute on function public.score_room_undo(uuid,integer) to authenticated;
alter publication supabase_realtime add table public.score_rooms;
alter publication supabase_realtime add table public.score_room_players;
alter publication supabase_realtime add table public.score_room_deliveries;
