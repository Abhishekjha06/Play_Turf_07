import { useQuery } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import type { RoomPlayer } from './api';

export const playingRoles = ['Batter', 'Bowler', 'All-rounder', 'Wicketkeeper', 'Wicketkeeper-Batter'] as const;
export type PlayingRole = typeof playingRoles[number];
export type PassportIdentity = { name?: string; role?: PlayingRole; picture?: string; avatar_id?: string };
export type CareerHighlights = { matches: number; runs: number; balls: number; wickets: number };
export type Career = CareerHighlights & {
  wins: number; fours: number; sixes: number; innings: number; not_outs: number; highest: number | null;
  highest_not_out: boolean; fifties: number; hundreds: number; ducks: number; bowling_innings: number;
  legal_balls: number; conceded: number; maidens: number; wides: number; no_balls: number; dots: number;
  best_wickets: number | null; best_conceded: number | null; three_wickets: number; four_wickets: number; five_wickets: number;
};
export type PassportMatch = {
  room_id: string; played_at: string; name: string; team_a: string; team_b: string; team_size: number;
  max_overs: number; result: 'Win' | 'Loss' | 'Tie'; batting: boolean; runs: number; balls: number;
  dismissed: boolean; fours: number; sixes: number; bowling: boolean; legal_balls: number; conceded: number; wickets: number;
};
export type Passport = PassportIdentity & {
  stats: Career | null; player_id?: string; share_id?: string; is_public?: boolean; share_in_rooms?: boolean;
  share_photo?: boolean; history?: PassportMatch[];
};
export type RosterPassport = PassportIdentity & { visible: boolean; stats: CareerHighlights | null };

async function passportRequest<T>(name: string, args: Record<string, unknown>, signal?: AbortSignal) {
  const db = await getSupabase();
  const request = db.rpc(name, args);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw new Error(error.message);
  return data as T;
}

export function usePassportRoster(viewer: string | null, roomId: string | undefined, players: RoomPlayer[] | undefined, highlights: boolean) {
  const rosterKey = players?.filter((player) => player.team > 0 && player.user_id)
    .map((player) => player.id).sort().join(',');
  return useQuery({
    queryKey: ['passport-roster', viewer, roomId, rosterKey, highlights],
    queryFn: ({ signal }) => passportRequest<Record<string, RosterPassport>>('score_passport_room', { p_room: roomId, p_highlights: highlights }, signal),
    enabled: Boolean(viewer && roomId && rosterKey),
    staleTime: 30_000,
    refetchInterval: highlights ? 60_000 : false,
    retry: false,
  });
}

export function usePassport(viewer: string | null, roomId?: string, playerId?: string, shareId?: string) {
  return useQuery({
    queryKey: ['player-passport', viewer, roomId, playerId, shareId],
    queryFn: ({ signal }) => shareId
      ? passportRequest<Passport | null>('score_passport_public', { p_share: shareId }, signal)
      : passportRequest<Passport | null>('score_passport_detail', roomId ? { p_room: roomId, p_player: playerId } : {}, signal),
    enabled: Boolean(shareId || (viewer && (!roomId || playerId))),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: viewer && !roomId ? 60_000 : false,
    retry: false,
  });
}

export function savePassport(role: PlayingRole | null, isPublic: boolean, shareInRooms: boolean, sharePhoto: boolean) {
  return passportRequest<string>('score_passport_save', {
    p_role: role, p_public: isPublic, p_share_in_rooms: shareInRooms, p_share_photo: sharePhoto,
  });
}
