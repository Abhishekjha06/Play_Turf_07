import { getSupabase } from '@/lib/supabase';

export type Room = {
  id: string;
  code: string;
  host_id: string;
  scorer_id: string;
  name: string;
  team_a: string;
  team_b: string;
  team_size: number;
  max_overs: number;
  is_public: boolean;
  status:
    'lobby' | 'live' | 'paused' | 'innings_break' | 'finished' | 'abandoned';
  innings: number;
  runs: number;
  wickets: number;
  legal_balls: number;
  extras: number;
  first_runs: number | null;
  first_wickets: number | null;
  target: number | null;
  striker_id: string | null;
  non_striker_id: string | null;
  bowler_id: string | null;
  awaiting_bowler: boolean;
  free_hit: boolean;
  version: number;
  created_at: string;
};
export type RoomPlayer = {
  id: string;
  room_id: string;
  user_id: string | null;
  display_name: string;
  team: number;
  ready: boolean;
};
export type Delivery = {
  id: string;
  room_id: string;
  innings: number;
  sequence: number;
  kind: string;
  bat_runs: number;
  completed_runs: number;
  total_runs: number;
  legal: boolean;
  batter_id: string;
  bowler_id: string;
  dismissed_id: string | null;
  incoming_id: string | null;
  dismissal: string | null;
  active: boolean;
};

const unwrap = <T>(data: T | null, error: { message: string } | null): T => {
  if (error) throw new Error(error.message);
  if (data === null) throw new Error('No data returned');
  return data;
};
export async function listRooms() {
  const db = await getSupabase();
  const { data, error } = await db
    .from('score_rooms')
    .select('id,code,name,team_a,team_b,status,max_overs,runs,wickets,legal_balls')
    .order('created_at', { ascending: false })
    .limit(30);
  return unwrap(data, error);
}
export async function loadRoom(id: string, signal?: AbortSignal) {
  const db = await getSupabase();
  const query = db.rpc('score_room_snapshot', { p_room: id });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error(error.message);
  if (!data)
    throw new Error(
      'Room unavailable. Open a room invite or sign in with the account that joined.',
    );
  return data as { room: Room; players: RoomPlayer[]; deliveries: Delivery[] };
}
export async function rpc<T = unknown>(
  name: string,
  args: Record<string, unknown>,
) {
  const db = await getSupabase();
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return (data ?? true) as T;
}
export async function watchRoom(
  id: string,
  refresh: () => void,
  connection: (value: string) => void,
  signal: AbortSignal,
) {
  const db = await getSupabase();
  signal.throwIfAborted();
  const channel = db
    .channel('score-room-' + id + '-' + crypto.randomUUID())
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'score_rooms',
        filter: 'id=eq.' + id,
      },
      refresh,
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'score_room_players',
        filter: 'room_id=eq.' + id,
      },
      refresh,
    )
    .subscribe((status) => {
      connection(status);
      if (status === 'SUBSCRIBED') refresh();
    });
  return () => {
    void db.removeChannel(channel);
  };
}
