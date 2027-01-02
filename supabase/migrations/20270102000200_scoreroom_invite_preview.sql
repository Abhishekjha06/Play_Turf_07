begin;

create function public.score_room_invite_preview(p_code text)
returns table (
  is_public boolean,
  name text,
  team_a text,
  team_b text,
  team_size integer,
  max_overs integer,
  host_name text
) language sql stable security definer set search_path = '' as $$
  select r.is_public, r.name, r.team_a, r.team_b, r.team_size, r.max_overs, host.display_name
  from public.score_rooms r
  left join public.score_room_players host
    on host.room_id = r.id and host.user_id = r.host_id
  where r.code = upper(trim(p_code)) and r.is_public and r.status <> 'abandoned';
$$;

revoke all on function public.score_room_invite_preview(text) from public, anon, authenticated;
grant execute on function public.score_room_invite_preview(text) to anon, authenticated;

commit;
