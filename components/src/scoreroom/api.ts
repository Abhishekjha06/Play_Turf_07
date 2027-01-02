import { getSupabase } from '@/lib/supabase';
import type { TossResult } from '@/home/TossTime';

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
  allow_spectators: boolean;
  presence_epoch?: number;
  status:
    'lobby' | 'live' | 'paused' | 'innings_break' | 'finished' | 'abandoned';
  toss_result: TossResult | null;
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
  is_captain?: boolean;
};
export type BlockedPlayer = { user_id: string; display_name: string };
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
    .select('*')
    .order('created_at', { ascending: false })
    .limit(30);
  return unwrap(data, error) as Room[];
}

export async function findInviteTeams(code: string, signal: AbortSignal) {
  const db = await getSupabase();
  const { data, error } = await db
    .from('score_rooms')
    .select('code,team_a,team_b')
    .eq('code', code)
    .abortSignal(signal)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Pick<Room, 'code' | 'team_a' | 'team_b'> | null;
}
export async function loadRoom(id: string, signal?: AbortSignal) {
  const db = await getSupabase();
  const query = db.rpc('score_room_snapshot', { p_room: id });
  const { data, error, status } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw Object.assign(new Error(error.message), { status });
  if (!data)
    throw new Error(
      'Room unavailable. Open a room invite or sign in with the account that joined.',
    );
  return data as { room: Room; players: RoomPlayer[]; deliveries: Delivery[]; blocked_players?: BlockedPlayer[] };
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

export async function watchRoomPresence(
  roomId: string,
  epoch: number,
  playerId: string | null,
  onPresence: (online: ReadonlySet<string> | null) => void,
  refresh: () => void,
  signal: AbortSignal,
) {
  const db = await getSupabase();
  signal.throwIfAborted();
  const topic = 'scoreroom:' + roomId + (epoch > 0 ? ':' + epoch : '');
  await db.realtime.setAuth();
  signal.throwIfAborted();
  const previous = db.getChannels().find((channel) => channel.topic === 'realtime:' + topic);
  if (previous) await db.removeChannel(previous);
  signal.throwIfAborted();
  const channel = db.channel(topic, { config: { private: true } });
  channel
    .on('broadcast', { event: 'roster_changed' }, () => {
      if (!signal.aborted) refresh();
    })
    .on('presence', { event: 'sync' }, () => {
      if (signal.aborted) return;
      const present = new Set<string>();
      for (const sessions of Object.values(channel.presenceState<{ player_id?: unknown }>())) {
        for (const session of sessions) {
          if (typeof session.player_id === 'string') present.add(session.player_id);
        }
      }
      onPresence(present);
    })
    .subscribe((status) => {
      if (signal.aborted) return;
      if (status !== 'SUBSCRIBED') {
        onPresence(null);
        return;
      }
      if (playerId) {
        void channel.track({ player_id: playerId })
          .then((result) => { if (!signal.aborted && result !== 'ok') onPresence(null); })
          .catch(() => { if (!signal.aborted) onPresence(null); });
      }
      refresh();
    });
  return () => { void db.removeChannel(channel); };
}
