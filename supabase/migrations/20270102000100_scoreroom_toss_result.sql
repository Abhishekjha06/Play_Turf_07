alter table public.score_rooms
  add column toss_result text check (toss_result in ('HEADS', 'TAILS'));

create function public.score_room_save_toss(p_room uuid, p_result text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  room public.score_rooms%rowtype;
begin
  select * into room from public.score_rooms where id = p_room for update;
  if not found or room.host_id is distinct from auth.uid() then
    raise exception 'Host access required';
  end if;
  if p_result is null or p_result not in ('HEADS', 'TAILS') then
    raise exception 'Expected heads or tails';
  end if;

  -- A retry or a second host tab receives the original result.
  if room.toss_result is not null then
    return room.toss_result;
  end if;
  if room.status <> 'lobby' then
    raise exception 'The toss must be recorded in the lobby';
  end if;

  update public.score_rooms
    set toss_result = p_result, version = room.version + 1, updated_at = now()
    where id = p_room;
  return p_result;
end;
$$;

revoke all on function public.score_room_save_toss(uuid, text) from public, anon;
grant execute on function public.score_room_save_toss(uuid, text) to authenticated;
