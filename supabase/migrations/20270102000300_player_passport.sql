begin;

create table public.score_passport_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  share_id uuid not null unique default gen_random_uuid(),
  role text check (role in ('Batter','Bowler','All-rounder','Wicketkeeper','Wicketkeeper-Batter')),
  is_public boolean not null default false,
  share_in_rooms boolean not null default true,
  share_photo boolean not null default false
);
alter table public.score_passport_settings enable row level security;
revoke all on public.score_passport_settings from public, anon, authenticated;

create index score_room_players_passport_user on public.score_room_players(user_id, room_id)
  where user_id is not null and team in (1, 2);

-- Read the current authoritative score. Replay and undo never add another
-- career result, and an innings reopened for correction leaves the career.
create function public.score_passport_matches(p_users uuid[])
returns table (
  user_id uuid, room_id uuid, played_at timestamptz, name text, team_a text, team_b text,
  team_size integer, max_overs integer, result text, batting boolean, runs bigint, balls bigint,
  dismissed boolean, fours bigint, sixes bigint, bowling boolean, legal_balls bigint,
  conceded bigint, wickets bigint, maidens bigint, wides bigint, no_balls bigint, dots bigint
) language sql stable set search_path = '' as $$
  select p.user_id, r.id, ended.at, r.name, r.team_a, r.team_b, r.team_size, r.max_overs,
    case when r.runs = r.first_runs then 'Tie'
      when (r.runs > r.first_runs) = (p.team = 2) then 'Win' else 'Loss' end,
    bat.appeared, bat.runs, bat.balls, bat.dismissed, bat.fours, bat.sixes,
    bowl.deliveries > 0, bowl.legal_balls, bowl.conceded, bowl.wickets, bowl.maidens, bowl.wides, bowl.no_balls, bowl.dots
  from public.score_room_players p
  join public.score_rooms r on r.id=p.room_id and r.status='finished' and r.first_runs is not null
  cross join lateral (
    select d.recorded_at as at
    from public.score_room_deliveries d where d.room_id=r.id and d.active
    order by d.sequence desc limit 1
  ) ended
  cross join lateral (
    select count(*) > 0 as appeared,
      coalesce(sum(d.bat_runs) filter (where d.batter_id=p.id),0) as runs,
      count(*) filter (where d.batter_id=p.id and d.kind<>'wide') as balls,
      coalesce(bool_or(d.dismissed_id=p.id),false) as dismissed,
      count(*) filter (where d.batter_id=p.id and d.bat_runs=4) as fours,
      count(*) filter (where d.batter_id=p.id and d.bat_runs=6) as sixes
    from public.score_room_deliveries d where d.room_id=r.id and d.active and d.innings=p.team
      and (d.batter_id=p.id or d.dismissed_id=p.id or d.before_state->>'non_striker_id'=p.id::text)
  ) bat
  cross join lateral (
    select coalesce(sum(o.deliveries),0)::bigint as deliveries,
      coalesce(sum(o.legal_balls),0)::bigint as legal_balls, coalesce(sum(o.conceded),0)::bigint as conceded,
      coalesce(sum(o.wickets),0)::bigint as wickets, count(*) filter (where o.legal_balls=6 and o.conceded=0) as maidens,
      coalesce(sum(o.wides),0)::bigint as wides, coalesce(sum(o.no_balls),0)::bigint as no_balls, coalesce(sum(o.dots),0)::bigint as dots
    from (
      select count(*) as deliveries, count(*) filter (where d.legal) as legal_balls,
        coalesce(sum(case when d.kind='no_ball' then d.bat_runs+1 else d.total_runs end)
          filter (where d.kind not in ('bye','leg_bye')),0) as conceded,
        count(*) filter (where d.dismissal in ('Bowled','Caught','LBW','Stumped','Hit Wicket')) as wickets,
        count(*) filter (where d.kind='wide') as wides, count(*) filter (where d.kind='no_ball') as no_balls,
        count(*) filter (where d.legal and d.total_runs=0) as dots
      from public.score_room_deliveries d where d.room_id=r.id and d.active and d.innings=3-p.team and d.bowler_id=p.id
      group by (d.before_state->>'legal_balls')::integer / 6
    ) o
  ) bowl
  where p.user_id=any(p_users) and p.team in (1,2);
$$;

create function public.score_passport_careers(p_users uuid[])
returns table(user_id uuid, stats jsonb) language sql stable set search_path = '' as $$
  select m.user_id, jsonb_build_object(
    'matches',count(*),'wins',count(*) filter(where m.result='Win'),
    'runs',sum(m.runs),'balls',sum(m.balls),'fours',sum(m.fours),'sixes',sum(m.sixes),
    'innings',count(*) filter(where m.batting),'not_outs',count(*) filter(where m.batting and not m.dismissed),
    'highest',(array_agg(m.runs order by m.runs desc,m.dismissed asc) filter(where m.batting))[1],
    'highest_not_out',(array_agg(not m.dismissed order by m.runs desc,m.dismissed asc) filter(where m.batting))[1],
    'fifties',count(*) filter(where m.runs between 50 and 99),'hundreds',count(*) filter(where m.runs>=100),
    'ducks',count(*) filter(where m.dismissed and m.runs=0),
    'bowling_innings',count(*) filter(where m.bowling),'wickets',sum(m.wickets),'legal_balls',sum(m.legal_balls),
    'conceded',sum(m.conceded),'maidens',sum(m.maidens),'wides',sum(m.wides),'no_balls',sum(m.no_balls),'dots',sum(m.dots),
    'best_wickets',(array_agg(m.wickets order by m.wickets desc,m.conceded asc) filter(where m.bowling))[1],
    'best_conceded',(array_agg(m.conceded order by m.wickets desc,m.conceded asc) filter(where m.bowling))[1],
    'three_wickets',count(*) filter(where m.wickets=3),'four_wickets',count(*) filter(where m.wickets=4),
    'five_wickets',count(*) filter(where m.wickets>=5)
  ) from public.score_passport_matches(p_users) m group by m.user_id;
$$;

create function public.score_passport_identity(p_user uuid, p_photo boolean)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'name',left(coalesce(nullif(u.raw_user_meta_data->>'full_name',''),nullif(u.raw_user_meta_data->>'name',''),nullif(p.full_name,''),'Player'),80),
    'role',s.role,'avatar_id',p.avatar_id,
    'picture',case when p_photo
      and (u.raw_app_meta_data->>'provider'='google' or (u.raw_app_meta_data->'providers') ? 'google')
      and length(photo.url)<=2048 and photo.url ~ '^https://lh[0-9]+[.]googleusercontent[.]com/[^[:space:]]+$'
      then photo.url end
  )
  from auth.users u
  left join public.profiles p on p.id=u.id
  left join public.score_passport_settings s on s.user_id=u.id
  cross join lateral (select coalesce(u.raw_user_meta_data->>'avatar_url',u.raw_user_meta_data->>'picture') as url) photo
  where u.id=p_user;
$$;

-- Older ScoreRoom installations predate the room-block migration. Resolve
-- the helper at execution so installing room blocks later takes effect here.
create function public.score_passport_room_blocked(p_room uuid)
returns boolean language plpgsql stable set search_path = '' as $$
begin
  if pg_catalog.to_regprocedure('public.score_room_is_blocked(uuid)') is not null then
    return public.score_room_is_blocked(p_room);
  end if;
  if pg_catalog.to_regclass('public.score_room_blocks') is not null then
    return exists (
      select 1 from public.score_room_blocks b where b.room_id=p_room and b.user_id=auth.uid()
    );
  end if;
  return false;
end;
$$;

create function public.score_passport_room(p_room uuid, p_highlights boolean default true)
returns jsonb language sql stable security definer set search_path = '' as $$
  with viewer as (
    select public.score_room_member(r.id) as joined
    from public.score_rooms r where r.id=p_room and auth.uid() is not null
      and (r.is_public or r.host_id=auth.uid() or public.score_room_member(r.id))
      and not public.score_passport_room_blocked(r.id)
  ), players as (
    select p.id,p.user_id,
      (p.user_id=auth.uid() or coalesce(s.is_public,false) or (v.joined and coalesce(s.share_in_rooms,true))) as visible
    from viewer v
    cross join public.score_room_players p
    left join public.score_passport_settings s on s.user_id=p.user_id
    where p.room_id=p_room and p.user_id is not null and p.team in (1,2)
  ), careers as (
    select * from public.score_passport_careers(array(select p.user_id from players p where p_highlights and p.visible))
  )
  select coalesce(jsonb_object_agg(p.id, public.score_passport_identity(p.user_id,true) ||
    jsonb_build_object('visible',p.visible,'stats',case when p_highlights and p.visible then
      jsonb_build_object('matches',c.stats->'matches','runs',c.stats->'runs','balls',c.stats->'balls','wickets',c.stats->'wickets')
    end)), '{}'::jsonb)
  from players p left join careers c on c.user_id=p.user_id;
$$;

create function public.score_passport_detail(p_player uuid default null, p_room uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); subject uuid; settings public.score_passport_settings%rowtype; career jsonb;
begin
  if viewer is null then return null; end if;
  subject := viewer;
  if p_player is not null then
    select p.user_id into subject from public.score_room_players p join public.score_rooms r on r.id=p.room_id
    where p.id=p_player and p.room_id=p_room and p.team in (1,2)
      and (r.is_public or r.host_id=viewer or public.score_room_member(r.id))
      and not public.score_passport_room_blocked(r.id);
    if subject is null then return null; end if;
  end if;
  select * into settings from public.score_passport_settings where user_id=subject;
  if subject<>viewer and not (coalesce(settings.is_public,false)
    or (public.score_room_member(p_room) and coalesce(settings.share_in_rooms,true))) then return null; end if;
  select s.stats into career from public.score_passport_careers(array[subject]) s;
  return public.score_passport_identity(subject,true) || jsonb_build_object('stats',career)
    || case when subject=viewer and p_room is null then jsonb_build_object(
      'player_id',subject,'share_id',settings.share_id,'is_public',coalesce(settings.is_public,false),
      'share_in_rooms',coalesce(settings.share_in_rooms,true),'share_photo',coalesce(settings.share_photo,false),
      'history',(select coalesce(jsonb_agg(to_jsonb(m)-'user_id' order by m.played_at desc,m.room_id),'[]'::jsonb)
        from public.score_passport_matches(array[subject]) m)
    ) else '{}'::jsonb end;
end;
$$;

create function public.score_passport_save(p_role text, p_public boolean, p_share_in_rooms boolean, p_share_photo boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare viewer uuid := auth.uid(); link uuid;
begin
  if viewer is null then raise exception 'Sign in to update your Player Passport'; end if;
  insert into public.score_passport_settings(user_id,role,is_public,share_in_rooms,share_photo)
  values(viewer,p_role,p_public,p_share_in_rooms,p_share_photo)
  on conflict(user_id) do update set role=excluded.role,is_public=excluded.is_public,
    share_in_rooms=excluded.share_in_rooms,share_photo=excluded.share_photo
  returning share_id into link;
  return link;
end;
$$;

create function public.score_passport_public(p_share uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.score_passport_identity(s.user_id,s.share_photo) || jsonb_build_object('stats',c.stats)
  from public.score_passport_settings s
  left join lateral public.score_passport_careers(array[s.user_id]) c on true
  where s.share_id=p_share and s.is_public;
$$;

revoke all on function public.score_passport_matches(uuid[]),public.score_passport_careers(uuid[]),
  public.score_passport_identity(uuid,boolean),public.score_passport_room_blocked(uuid),public.score_passport_room(uuid,boolean),
  public.score_passport_detail(uuid,uuid),public.score_passport_save(text,boolean,boolean,boolean),
  public.score_passport_public(uuid) from public,anon,authenticated;
grant execute on function public.score_passport_room(uuid,boolean),public.score_passport_detail(uuid,uuid),
  public.score_passport_save(text,boolean,boolean,boolean) to authenticated;
grant execute on function public.score_passport_public(uuid) to anon,authenticated;

commit;
