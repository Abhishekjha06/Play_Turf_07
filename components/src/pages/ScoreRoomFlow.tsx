import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  Radio,
  Share2,
  ShieldCheck,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSeo } from '@/hooks/use-seo';
import { useAuth } from '@/hooks/use-auth';
import { useLuxuryTheme } from '@/luxury/LuxuryThemeProvider';
import {
  listRooms,
  loadRoom,
  rpc,
  watchRoom,
  type Delivery,
  type Room,
  type RoomPlayer,
} from '@/scoreroom/api';
import { Dialog, DialogContent, DialogTitle } from '@/ui/dialog';
import { toast } from 'sonner';

const card =
  'rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0a0f0d]';
const input =
  'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-[#111815] dark:text-white';
const primary =
  'min-h-11 rounded-full bg-emerald-600 px-5 font-bold text-white transition active:scale-[.98] disabled:opacity-50 dark:bg-emerald-400 dark:text-[#002116]';
const secondary =
  'min-h-11 rounded-full border border-slate-300 bg-slate-100 px-5 font-bold dark:border-slate-700 dark:bg-[#1f2e28]';
const fmtOvers = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;
const playerName = (players: RoomPlayer[], id: string | null) =>
  players.find((p) => p.id === id)?.display_name ?? 'Select player';
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((x) => x[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong';
type RoomData = Awaited<ReturnType<typeof loadRoom>>;
type Tab = 'Live' | 'Scorecard' | 'Commentary' | 'Teams' | 'Stats';

function Shell({
  children,
  narrow = false,
}: {
  children: React.ReactNode;
  narrow?: boolean;
}) {
  const { isDark } = useLuxuryTheme();
  return (
    <div
      data-score-room
      className={`${isDark ? 'dark' : ''} min-h-dvh bg-[#f1f5f9] font-sans text-slate-900 dark:bg-black dark:text-slate-50`}
    >
      <div
        className={`${narrow ? 'max-w-2xl' : 'max-w-6xl'} mx-auto min-h-dvh`}
      >
        {children}
      </div>
    </div>
  );
}
function Header({
  title,
  subtitle,
  back = '/',
  action,
}: {
  title: string;
  subtitle?: string;
  back?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="sticky top-0 z-30 flex min-h-16 items-center gap-3 border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-slate-800 dark:bg-black/95">
      <Link
        to={back}
        aria-label="Go back"
        className="grid size-11 shrink-0 place-items-center rounded-full bg-slate-100 dark:bg-[#111815]"
      >
        <ArrowLeft className="size-5" />
      </Link>
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-xl font-black uppercase tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </header>
  );
}
function Notice({
  children,
  tone = 'error',
}: {
  children: React.ReactNode;
  tone?: 'error' | 'info';
}) {
  return (
    <p
      role="status"
      className={`rounded-xl border p-3 text-sm ${tone === 'error' ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}
    >
      {children}
    </p>
  );
}
function SignInLink() {
  const { pathname, search } = useLocation();
  return (
    <Link
      className={`${primary} grid place-items-center`}
      to="/login"
      state={{ from: pathname + search }}
    >
      Sign in
    </Link>
  );
}
function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-500/15 text-sm font-black text-emerald-600 dark:text-emerald-400"
    >
      {initials(name)}
    </span>
  );
}
function useRoom(id?: string) {
  const [snapshot, setSnapshot] = useState<{ userId: string; data: RoomData } | null>(null);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('CONNECTING');
  const { user, loading } = useAuth();
  const userId = user?.user_id ?? null;
  const refreshRoom = useRef<() => Promise<void>>(async () => {});
  const refresh = useCallback(() => refreshRoom.current(), []);
  useEffect(() => {
    setSnapshot(null);
    setError('');
    setConnection('CONNECTING');
    if (!id || !userId) return;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    let cleanup: (() => void) | undefined;
    let connected = false;
    let pending = false;
    let inFlight: Promise<void> | undefined;

    // Coalesce a burst into one follow-up snapshot. A score event or completed
    // write can arrive during a read, so a shared promise alone is insufficient.
    const readSnapshots = async () => {
      while (pending && !signal.aborted) {
        pending = false;
        try {
          const result = await loadRoom(id, signal);
          if (!signal.aborted) {
            setSnapshot({ userId, data: result });
            setError('');
          }
        } catch (e) {
          if (!signal.aborted) {
            setSnapshot(null);
            setError(message(e));
          }
        }
      }
      inFlight = undefined;
    };
    const sync = () => {
      if (signal.aborted) return Promise.resolve();
      pending = true;
      inFlight ??= readSnapshots();
      return inFlight;
    };

    refreshRoom.current = sync;
    void sync();
    void watchRoom(
      id,
      () => {
        void sync();
      },
      (status) => {
        if (signal.aborted) return;
        connected = status === 'SUBSCRIBED';
        setConnection(status);
      },
      signal,
    )
      .then((fn) => {
        if (signal.aborted) fn();
        else cleanup = fn;
      })
      .catch(() => {
        if (!signal.aborted) setConnection('CHANNEL_ERROR');
      });
    const reconnect = () => {
      if (!document.hidden) void sync();
    };
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    const poll = window.setInterval(() => {
      if (!connected && navigator.onLine) reconnect();
    }, 15000);
    return () => {
      lifetime.abort();
      cleanup?.();
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
      window.clearInterval(poll);
    };
  }, [id, userId]);
  return {
    data: snapshot && snapshot.userId === userId && snapshot.data.room.id === id ? snapshot.data : null,
    error,
    connection,
    userId,
    refresh,
    loading,
  };
}
function useAction(refresh?: () => Promise<void>) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (name: string, args: Record<string, unknown>) => {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await rpc(name, args);
      await refresh?.();
      return result;
    } catch (e) {
      setError(message(e));
      await refresh?.();
      return null;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}
async function shareRoom(room: Room) {
  const url = new URL(
    '/score-room/join?code=' + room.code,
    window.location.origin,
  ).toString();
  if (navigator.share)
    await navigator.share({ title: room.name, url }).catch(() => {});
  else await copyInvite(url, 'Invite link copied');
}
async function copyInvite(value: string, confirmation: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(confirmation);
  } catch {
    toast.error('Clipboard unavailable. Share the room code instead.');
  }
}
function InviteQr({ code }: { code: string }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let active = true;
    const url = new URL('/score-room/join?code=' + code, location.origin);
    void import('qrcode')
      .then(({ default: qr }) =>
        qr.toDataURL(url.href, { width: 160, margin: 2 }),
      )
      .then((value) => {
        if (active) setImage(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [code]);
  return image ? (
    <img
      className="mx-auto rounded-xl"
      src={image}
      width={160}
      height={160}
      alt="Scan to open the room invite"
    />
  ) : null;
}

export function ScoreRoomHome() {
  useSeo({
    title: 'ScoreRoom | PlayTurf',
    description: 'Create and score live multiplayer cricket matches.',
    path: '/score-room',
    noindex: true,
  });
  const { user } = useAuth();
  const [roomList, setRoomList] = useState<{ userId: string; rooms: Awaited<ReturnType<typeof listRooms>> }>();
  const [error, setError] = useState('');
  const userId = user?.user_id;
  const rooms = roomList?.userId === userId ? roomList?.rooms ?? [] : [];
  useEffect(() => {
    setRoomList(undefined);
    setError('');
    if (!userId) return;
    let active = true;
    void listRooms()
      .then(rooms => { if (active) setRoomList({ userId, rooms }); })
      .catch(e => { if (active) setError(message(e)); });
    return () => { active = false; };
  }, [userId]);
  return (
    <Shell>
      <Header
        title="ScoreRoom"
        subtitle="PlayTurf Multiplayer"
        back="/more"
        action={
          <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            CRICKET LIVE
          </span>
        }
      />
      <main className="space-y-7 px-4 py-5 pb-28">
        <section
          className={`${card} relative overflow-hidden bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,.22),transparent_45%)] p-6`}
        >
          <span className="text-xs font-black uppercase tracking-[.2em] text-emerald-600 dark:text-emerald-400">
            Squad arena
          </span>
          <h2 className="mt-3 text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl">
            Squad up.
            <br />
            <span className="text-emerald-600 dark:text-emerald-400">
              Score live.
            </span>
          </h2>
          <p className="mt-3 max-w-xl text-sm text-slate-500 dark:text-slate-400">
            Create a match room, set the teams, and share a server-confirmed
            ball-by-ball score.
          </p>
          <div className="mt-6 grid grid-cols-2 gap-2 sm:max-w-md">
            <Link
              className={`${primary} grid place-items-center text-sm`}
              to="/score-room/create"
            >
              Create room
            </Link>
            <Link
              className={`${secondary} grid place-items-center text-sm`}
              to="/score-room/join"
            >
              Join room
            </Link>
          </div>
        </section>
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-black uppercase">Choose sport</h2>
            <span className="text-xs text-slate-500">Cricket available</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['🏏', 'Cricket', 'Live scoring', true],
              ['⚽', 'Football', 'Coming soon', false],
              ['🏑', 'Hockey', 'Coming soon', false],
              ['🏸', 'Badminton', 'Coming soon', false],
            ].map(([icon, name, sub, enabled]) => (
              <div
                key={String(name)}
                className={`${card} ${enabled ? 'border-emerald-500' : 'opacity-60'}`}
              >
                <span className="text-2xl">{icon}</span>
                <h3 className="mt-3 font-bold">{name}</h3>
                <p className="text-xs text-slate-500">{sub}</p>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3 text-xl font-black uppercase">Your rooms</h2>
          {error && <Notice>{error}</Notice>}
          {!user ? (
            <div className={card}>
              <p className="text-sm">
                Sign in to create, join, or score a room.
              </p>
              <div className="mt-3">
                <SignInLink />
              </div>
            </div>
          ) : rooms.length ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {rooms.map((room) => (
                <Link
                  key={room.id}
                  to={
                    room.status === 'lobby'
                      ? '/score-room/' + room.id
                      : '/score-room/' + room.id + '/live'
                  }
                  className={`${card} block transition hover:border-emerald-500`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-emerald-600 dark:text-emerald-400">
                      {room.code} · {room.status.replace('_', ' ')}
                    </span>
                    <ChevronRight className="size-4" />
                  </div>
                  <h3 className="mt-3 font-bold">{room.name}</h3>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {room.team_a} vs {room.team_b} · {room.max_overs} overs
                  </p>
                  {room.status !== 'lobby' && (
                    <p className="mt-3 text-2xl font-black tabular-nums">
                      {room.runs}/{room.wickets}{' '}
                      <span className="text-sm font-normal text-slate-500">
                        ({fmtOvers(room.legal_balls)})
                      </span>
                    </p>
                  )}
                </Link>
              ))}
            </div>
          ) : (
            <div className={card}>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No rooms yet. Create one and invite your squad.
              </p>
            </div>
          )}
        </section>
      </main>
    </Shell>
  );
}

export function CreateRoomWizard() {
  useSeo({
    title: 'Create Room | ScoreRoom',
    description: 'Create a live cricket room.',
    path: '/score-room/create',
    noindex: true,
  });
  const { user } = useAuth();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('Friday Night Turf Clash');
  const [teamA, setTeamA] = useState('Turf Titans');
  const [teamB, setTeamB] = useState('Night Owls');
  const [teamSize, setTeamSize] = useState(6);
  const [overs, setOvers] = useState(6);
  const [isPublic, setIsPublic] = useState(false);
  const [display, setDisplay] = useState(user?.name ?? '');
  const [roomId, setRoomId] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const create = async () => {
    const id = await run('score_room_create', {
      p_name: name,
      p_team_a: teamA,
      p_team_b: teamB,
      p_team_size: teamSize,
      p_max_overs: overs,
      p_public: isPublic,
      p_display_name: display || user?.name || 'Host',
    });
    if (typeof id === 'string') {
      setRoomId(id);
      try {
        const result = await loadRoom(id);
        setRoomCode(result.room.code);
        setStep(3);
      } catch {
        navigate('/score-room/' + id);
      }
    }
  };
  return (
    <Shell narrow>
      <Header
        title="Create match room"
        subtitle={`Step ${step} of 3`}
        back="/score-room"
      />
      <main className="space-y-5 px-4 py-6 pb-16">
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full ${step >= n ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}
            />
          ))}
        </div>
        {step === 1 && (
          <>
            <div>
              <h2 className="text-3xl font-black uppercase">
                Choose your arena
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Cricket match rules and live scoring are ready.
              </p>
            </div>
            <div className={`${card} border-emerald-500`}>
              <span className="text-3xl">🏏</span>
              <h3 className="mt-2 text-xl font-bold">Cricket</h3>
              <p className="text-sm text-slate-500">
                2–20 overs · 2–15 players per team · live scorecard
              </p>
            </div>
            <button className={`${primary} w-full`} onClick={() => setStep(2)}>
              Configure match
            </button>
          </>
        )}
        {step === 2 && (
          <>
            <div>
              <h2 className="text-3xl font-black uppercase">Match setup</h2>
              <p className="mt-1 text-sm text-slate-500">
                These settings are saved with the room.
              </p>
            </div>
            <div className={`${card} space-y-4`}>
              <label className="block text-sm font-bold">
                Room name
                <input
                  className={`${input} mt-1`}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="block text-sm font-bold">
                Your display name
                <input
                  className={`${input} mt-1`}
                  value={display}
                  maxLength={40}
                  onChange={(e) => setDisplay(e.target.value)}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-bold">
                  Team A
                  <input
                    className={`${input} mt-1`}
                    value={teamA}
                    onChange={(e) => setTeamA(e.target.value)}
                  />
                </label>
                <label className="text-sm font-bold">
                  Team B
                  <input
                    className={`${input} mt-1`}
                    value={teamB}
                    onChange={(e) => setTeamB(e.target.value)}
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-bold">
                  Players / team
                  <select
                    className={`${input} mt-1`}
                    value={teamSize}
                    onChange={(e) => setTeamSize(Number(e.target.value))}
                  >
                    {[2, 4, 6, 8, 11, 15].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm font-bold">
                  Overs
                  <select
                    className={`${input} mt-1`}
                    value={overs}
                    onChange={(e) => setOvers(Number(e.target.value))}
                  >
                    {[2, 4, 6, 8, 10, 15, 20].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                />{' '}
                List this room publicly
              </label>
            </div>
            {error && <Notice>{error}</Notice>}
            {!user && (
              <Notice tone="info">Sign in before creating a room.</Notice>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button className={secondary} onClick={() => setStep(1)}>
                Back
              </button>
              {user ? (
                <button
                  className={primary}
                  disabled={
                    busy ||
                    name.trim().length < 3 ||
                    teamA.trim().length < 2 ||
                    teamB.trim().length < 2
                  }
                  onClick={() => void create()}
                >
                  {busy ? 'Creating…' : 'Create & invite'}
                </button>
              ) : (
                <SignInLink />
              )}
            </div>
          </>
        )}
        {step === 3 && (
          <div className={`${card} space-y-5 p-7 text-center`}>
            <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-black uppercase text-emerald-600 dark:text-emerald-400">
              Room ready
            </span>
            <h2 className="text-3xl font-black uppercase">Invite your squad</h2>
            <p className="text-sm text-slate-500">Room code</p>
            <p className="rounded-xl border border-emerald-500 bg-emerald-500/10 p-3 font-mono text-4xl font-black tracking-[.2em] text-emerald-600 dark:text-emerald-400">
              {roomCode}
            </p>
            <InviteQr code={roomCode} />
            <div className="grid grid-cols-2 gap-2">
              <button
                className={secondary}
                onClick={() => void copyInvite(roomCode, 'Room code copied')}
              >
                Copy code
              </button>
              <button
                className={secondary}
                onClick={() =>
                  void copyInvite(
                    new URL(
                      '/score-room/join?code=' + roomCode,
                      location.origin,
                    ).toString(),
                    'Invite link copied',
                  )
                }
              >
                Copy link
              </button>
            </div>
            <button
              className={`${primary} w-full`}
              onClick={() => navigate('/score-room/' + roomId)}
            >
              Enter lobby
            </button>
          </div>
        )}
      </main>
    </Shell>
  );
}

export function JoinRoom() {
  useSeo({
    title: 'Join Room | ScoreRoom',
    description: 'Join a cricket match room.',
    path: '/score-room/join',
    noindex: true,
  });
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const [code, setCode] = useState(
    query.get('code')?.toUpperCase().slice(0, 6) ?? '',
  );
  const [name, setName] = useState(user?.name ?? '');
  const [team, setTeam] = useState(0);
  const { busy, error, run } = useAction();
  const join = async () => {
    const id = await run('score_room_join', {
      p_code: code,
      p_name: name || user?.name || 'Player',
      p_team: team,
    });
    if (typeof id === 'string') navigate('/score-room/' + id);
  };
  return (
    <Shell narrow>
      <Header
        title="Join match room"
        subtitle="Enter your invite code"
        back="/score-room"
      />
      <main className="space-y-5 px-4 py-7">
        <div className={`${card} space-y-5 p-6`}>
          <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
            6 character room code
            <input
              autoFocus
              className={`${input} mt-2 h-14 text-center font-mono text-xl font-black uppercase tracking-[.2em] text-emerald-600`}
              value={code}
              maxLength={6}
              placeholder="ABC123"
              onChange={(e) =>
                setCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())
              }
            />
          </label>
          <label className="block text-sm font-bold">
            Your display name
            <input
              className={`${input} mt-1`}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block text-sm font-bold">
            Join as
            <select
              className={`${input} mt-1`}
              value={team}
              onChange={(e) => setTeam(Number(e.target.value))}
            >
              <option value={0}>Spectator</option>
              <option value={1}>Team A player</option>
              <option value={2}>Team B player</option>
            </select>
          </label>
          {error && <Notice>{error}</Notice>}
          {user ? (
            <button
              className={`${primary} w-full`}
              disabled={busy || code.length !== 6}
              onClick={() => void join()}
            >
              {busy ? 'Joining…' : 'Enter lobby'}
            </button>
          ) : (
            <>
              <Notice tone="info">
                Sign in to join this room. Your invite will be available when
                you return.
              </Notice>
              <SignInLink />
            </>
          )}
        </div>
        <div className={`${card} flex gap-3`}>
          <ShieldCheck className="size-6 shrink-0 text-emerald-500" />
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Scores are saved by the match server. Spectators see the same
            confirmed score as the scorer.
          </p>
        </div>
      </main>
    </Shell>
  );
}

function PlayerSelect({
  label,
  players,
  value,
  onChange,
}: {
  label: string;
  players: RoomPlayer[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-sm font-bold">
      {label}
      <select
        className={`${input} mt-1`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Choose player</option>
        {players.map((p) => (
          <option key={p.id} value={p.id}>
            {p.display_name}
          </option>
        ))}
      </select>
    </label>
  );
}
function SetupLineup({
  room,
  players,
  second,
  onStarted,
}: {
  room: Room;
  players: RoomPlayer[];
  second?: boolean;
  onStarted: () => void;
}) {
  const batters = players.filter((p) => p.team === (second ? 2 : 1));
  const bowlers = players.filter((p) => p.team === (second ? 1 : 2));
  const [striker, setStriker] = useState('');
  const [non, setNon] = useState('');
  const [bowler, setBowler] = useState('');
  const { busy, error, run } = useAction();
  const submit = async () => {
    const result = await run(
      second ? 'score_room_next_innings' : 'score_room_start',
      {
        p_room: room.id,
        p_striker: striker,
        p_non_striker: non,
        p_bowler: bowler,
      },
    );
    if (result !== null) onStarted();
  };
  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-xl font-black uppercase">
        {second ? 'Start second innings' : 'Start match'}
      </h3>
      <p className="text-xs text-slate-500">
        Select two {second ? room.team_b : room.team_a} batters and one{' '}
        {second ? room.team_a : room.team_b} bowler.
      </p>
      <PlayerSelect
        label="Striker"
        players={batters}
        value={striker}
        onChange={setStriker}
      />
      <PlayerSelect
        label="Non-striker"
        players={batters.filter((p) => p.id !== striker)}
        value={non}
        onChange={setNon}
      />
      <PlayerSelect
        label="Opening bowler"
        players={bowlers}
        value={bowler}
        onChange={setBowler}
      />
      {error && <Notice>{error}</Notice>}
      <button
        className={`${primary} w-full`}
        disabled={busy || !striker || !non || !bowler}
        onClick={() => void submit()}
      >
        {busy ? 'Starting…' : second ? 'Start chase' : 'Start live scoring'}
      </button>
    </div>
  );
}
export function MultiplayerLobby() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, connection, userId, refresh, loading } = useRoom(id);
  const { busy, error: actionError, run } = useAction(refresh);
  const [guest, setGuest] = useState('');
  const [guestTeam, setGuestTeam] = useState(1);
  useSeo({
    title: 'Match Lobby | ScoreRoom',
    description: 'Live match lobby.',
    path: '/score-room/' + (id ?? ''),
    noindex: true,
  });
  if (!data)
    return (
      <Shell>
        <Header title="Match lobby" back="/score-room" />
        <main className="p-4">
          {!loading && !userId ? (
            <SignInLink />
          ) : error ? (
            <Notice>{error}</Notice>
          ) : (
            <p role="status">Loading room…</p>
          )}
        </main>
      </Shell>
    );
  const { room, players } = data;
  if (room.status !== 'lobby')
    return <Navigate to={'/score-room/' + room.id + '/live'} replace />;
  const isHost = userId === room.host_id;
  const me = players.find((p) => p.user_id === userId);
  const add = async () => {
    if (
      (await run('score_room_add_guest', {
        p_room: room.id,
        p_name: guest,
        p_team: guestTeam,
      })) !== null
    )
      setGuest('');
  };
  return (
    <Shell>
      <Header
        title={room.name}
        subtitle={`${room.max_overs} over cricket · ${room.team_size}v${room.team_size}`}
        back="/score-room"
        action={
          <button
            className="rounded-full bg-emerald-500/15 px-3 py-2 font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400"
            onClick={() => void copyInvite(room.code, 'Room code copied')}
            aria-label="Copy room code"
          >
            {room.code} <Copy className="ml-1 inline size-3" />
          </button>
        }
      />
      <main className="space-y-5 px-4 py-5 pb-24">
        <div
          className={`${card} space-y-3 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,.16),transparent_50%)]`}
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-xs font-black uppercase">
              <span
                className={`size-2 rounded-full ${connection === 'SUBSCRIBED' ? 'bg-emerald-500' : 'bg-amber-500'}`}
              />
              {connection === 'SUBSCRIBED' ? 'Live sync' : 'Reconnecting'}
            </span>
            <span className="text-xs text-slate-500">
              {players.filter((p) => p.team > 0).length}/{room.team_size * 2}{' '}
              slots
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className="h-full bg-emerald-500"
              style={{
                width: `${(players.filter((p) => p.team > 0 && p.ready).length / Math.max(1, room.team_size * 2)) * 100}%`,
              }}
            />
          </div>
          <p className="text-xs text-slate-500">
            {players.filter((p) => p.team > 0 && p.ready).length} players ready
            · Host:{' '}
            {playerName(
              players,
              players.find((p) => p.user_id === room.host_id)?.id ?? null,
            )}
          </p>
        </div>
        {actionError && <Notice>{actionError}</Notice>}
        <div className="grid gap-5 lg:grid-cols-2">
          {[1, 2].map((team) => (
            <section key={team}>
              <div className="mb-2 flex justify-between">
                <h2 className="text-xl font-black uppercase">
                  {team === 1 ? room.team_a : room.team_b}
                </h2>
                <span className="font-mono text-sm text-emerald-500">
                  {players.filter((p) => p.team === team).length}/
                  {room.team_size}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {players
                  .filter((p) => p.team === team)
                  .map((p) => (
                    <div key={p.id} className={card}>
                      <Avatar name={p.display_name} />
                      <p className="mt-2 truncate text-sm font-bold">
                        {p.display_name}
                      </p>
                      <p
                        className={`text-xs ${p.ready ? 'text-emerald-500' : 'text-slate-500'}`}
                      >
                        {p.user_id === room.host_id ? 'Host · ' : ''}
                        {p.ready ? 'Ready' : 'Not ready'}
                      </p>
                    </div>
                  ))}
                {Array.from(
                  {
                    length: Math.max(
                      0,
                      room.team_size -
                        players.filter((p) => p.team === team).length,
                    ),
                  },
                  (_, i) => (
                    <div
                      key={i}
                      className={`${card} grid min-h-28 place-items-center border-dashed text-xs text-slate-500`}
                    >
                      Open slot
                    </div>
                  ),
                )}
              </div>
            </section>
          ))}
        </div>
        {isHost && room.status === 'lobby' && (
          <div className={`${card} space-y-3`}>
            <h3 className="font-black uppercase">Add guest player</h3>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <input
                className={input}
                placeholder="Player name"
                value={guest}
                onChange={(e) => setGuest(e.target.value)}
              />
              <select
                className={input}
                value={guestTeam}
                onChange={(e) => setGuestTeam(Number(e.target.value))}
              >
                <option value={1}>{room.team_a}</option>
                <option value={2}>{room.team_b}</option>
              </select>
            </div>
            <button
              disabled={busy || guest.trim().length < 2}
              className={secondary}
              onClick={() => void add()}
            >
              Add guest
            </button>
          </div>
        )}
        {isHost && room.status === 'lobby' && (
          <SetupLineup
            room={room}
            players={players}
            onStarted={() => navigate('/score-room/' + room.id + '/live')}
          />
        )}
        {!isHost && me && room.status === 'lobby' && me.team > 0 && (
          <button
            className={`${primary} w-full`}
            disabled={busy}
            onClick={() =>
              void run('score_room_ready', {
                p_room: room.id,
                p_ready: !me.ready,
              })
            }
          >
            {me.ready ? 'Cancel ready' : 'Ready up'}
          </button>
        )}
        {room.status !== 'lobby' && (
          <Link
            className={`${primary} grid w-full place-items-center`}
            to={'/score-room/' + room.id + '/live'}
          >
            Open live scorecard
          </Link>
        )}
        <button
          className={`${secondary} w-full`}
          onClick={() => void shareRoom(room)}
        >
          <Share2 className="mr-2 inline size-4" />
          Share invite
        </button>
      </main>
    </Shell>
  );
}

function deriveStats(
  deliveries: Delivery[],
  players: RoomPlayer[],
  innings: number,
) {
  const stats = new Map(
    players.map((p) => [
      p.id,
      {
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        outs: 0,
        bowlerRuns: 0,
        bowlerBalls: 0,
        bowlerWickets: 0,
      },
    ]),
  );
  for (const d of deliveries.filter((x) => x.active && x.innings === innings)) {
    const bat = stats.get(d.batter_id);
    const bowl = stats.get(d.bowler_id);
    if (bat) {
      bat.runs += d.bat_runs;
      if (d.legal) bat.balls++;
      if (d.bat_runs === 4) bat.fours++;
      if (d.bat_runs === 6) bat.sixes++;
    }
    if (bowl) {
      bowl.bowlerRuns +=
        d.kind === 'bye' || d.kind === 'leg_bye'
          ? 0
          : d.kind === 'no_ball'
            ? d.bat_runs + 1
            : d.total_runs;
      if (d.legal) bowl.bowlerBalls++;
      if (
        d.kind === 'wicket' &&
        !['Run Out', 'Retired Out'].includes(d.dismissal ?? '')
      )
        bowl.bowlerWickets++;
    }
    if (d.dismissed_id) {
      const out = stats.get(d.dismissed_id);
      if (out) out.outs++;
    }
  }
  return stats;
}
function Timeline({
  deliveries,
  balls,
}: {
  deliveries: Delivery[];
  balls: number;
}) {
  const [all, setAll] = useState(false);
  const current = Math.floor(balls / 6) + 1;
  const active = deliveries.filter((d) => d.active);
  let legal = 0;
  const grouped = new Map<number, Delivery[]>();
  for (const d of active) {
    const over = Math.floor(legal / 6) + 1;
    grouped.set(over, [...(grouped.get(over) ?? []), d]);
    if (d.legal) legal++;
  }
  return (
    <section className={card}>
      <div className="flex items-center justify-between">
        <h2 className="font-black uppercase">Ball by ball</h2>
        <button
          onClick={() => setAll(!all)}
          className="text-xs font-bold text-emerald-500"
        >
          {all ? 'Recent' : 'Previous overs'}
        </button>
      </div>
      {[...grouped]
        .reverse()
        .filter(([over]) => all || over >= current - 1)
        .map(([over, ds]) => (
          <div key={over} className="mt-3 flex items-center gap-2">
            <span className="w-10 shrink-0 text-xs font-bold">OV {over}</span>
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {ds.map((d) => (
                <span
                  key={d.id}
                  className={`grid size-9 shrink-0 place-items-center rounded-full text-[10px] font-black ${d.kind === 'wicket' ? 'bg-red-500 text-white' : d.kind === 'wide' || d.kind === 'no_ball' ? 'bg-amber-500 text-black' : d.bat_runs === 6 ? 'bg-violet-500 text-white' : d.bat_runs === 4 ? 'bg-emerald-500 text-white' : 'bg-slate-200 dark:bg-slate-800'}`}
                >
                  {d.kind === 'wicket'
                    ? 'W'
                    : d.kind === 'wide'
                      ? 'WD'
                      : d.kind === 'no_ball'
                        ? 'NB'
                        : d.kind === 'bye'
                          ? 'B'
                          : d.kind === 'leg_bye'
                            ? 'LB'
                            : d.bat_runs}
                </span>
              ))}
            </div>
            <span className="text-xs font-bold">
              {ds.reduce((sum, d) => sum + d.total_runs, 0)} R
            </span>
          </div>
        ))}
      {active.length === 0 && (
        <p className="mt-3 text-sm text-slate-500">First delivery is ready.</p>
      )}
    </section>
  );
}

export function LiveCricketScoreboard() {
  const { id } = useParams();
  const { data, error, connection, userId, refresh, loading } = useRoom(id);
  const { busy, error: actionError, run } = useAction(refresh);
  const [tab, setTab] = useState<Tab>('Live');
  const [sheet, setSheet] = useState<
    'wide' | 'no_ball' | 'bye' | 'leg_bye' | 'wicket' | 'undo' | null
  >(null);
  const [batRuns, setBatRuns] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [dismissal, setDismissal] = useState('Bowled');
  const [dismissed, setDismissed] = useState('');
  const [incoming, setIncoming] = useState('');
  const [bowler, setBowler] = useState('');
  const [newScorer, setNewScorer] = useState('');
  useSeo({
    title: 'Live Score | ScoreRoom',
    description: 'Live cricket scorecard.',
    path: '/score-room/' + (id ?? '') + '/live',
    noindex: true,
  });
  const room = data?.room;
  const players = data?.players ?? [];
  const deliveries = useMemo(() => data?.deliveries ?? [], [data]);
  const stats = useMemo(
    () => deriveStats(deliveries, players, room?.innings ?? 1),
    [deliveries, players, room?.innings],
  );
  if (!room)
    return (
      <Shell>
        <Header title="Live score" back="/score-room" />
        <main className="p-4">
          {!loading && !userId ? (
            <SignInLink />
          ) : error ? (
            <Notice>{error}</Notice>
          ) : (
            <p role="status">Loading score…</p>
          )}
        </main>
      </Shell>
    );
  if (room.status === 'lobby')
    return <Navigate to={'/score-room/' + room.id} replace />;
  const isScorer = userId === room.scorer_id;
  const isHost = userId === room.host_id;
  const batTeam = room.innings === 1 ? 1 : 2;
  const bowlingTeam = room.innings === 1 ? 2 : 1;
  const eligible = players.filter(
    (p) =>
      p.team === batTeam &&
      p.id !== room.striker_id &&
      p.id !== room.non_striker_id &&
      !deliveries.some(
        (d) =>
          d.active && d.innings === room.innings && d.dismissed_id === p.id,
      ),
  );
  const openSheet = (
    next: 'wide' | 'no_ball' | 'bye' | 'leg_bye' | 'wicket' | 'undo',
  ) => {
    setBatRuns(0);
    setCompleted(0);
    setIncoming('');
    setDismissed(room.striker_id ?? '');
    setDismissal(room.free_hit ? 'Run Out' : 'Bowled');
    setSheet(next);
  };
  const score = async (kind: string, bat = 0, done = 0, dismissed?: string) => {
    const result = await run('score_room_record', {
      p_room: room.id,
      p_client_id: crypto.randomUUID(),
      p_version: room.version,
      p_kind: kind,
      p_bat_runs: bat,
      p_completed_runs: done,
      p_dismissal: kind === 'wicket' ? dismissal : null,
      p_dismissed: kind === 'wicket' ? dismissed : null,
      p_incoming: kind === 'wicket' ? incoming || null : null,
    });
    if (result !== null) setSheet(null);
  };
  const undo = async () => {
    if (
      (await run('score_room_undo', {
        p_room: room.id,
        p_version: room.version,
      })) !== null
    )
      setSheet(null);
  };
  const striker = stats.get(room.striker_id ?? '');
  const bowlerStats = stats.get(room.bowler_id ?? '');
  const last = deliveries.filter((d) => d.innings === room.innings).at(-1);
  const remaining = Math.max(0, room.max_overs * 6 - room.legal_balls);
  const availableScorers = players.filter(
    (p) => p.user_id && p.user_id !== room.scorer_id,
  );
  return (
    <Shell>
      <Header
        title={room.team_a + ' vs ' + room.team_b}
        subtitle={`${room.code} · ${connection === 'SUBSCRIBED' ? 'Synced' : 'Reconnecting'}`}
        back="/score-room"
        action={
          <span
            className={`rounded-full px-2 py-1 text-xs font-black uppercase ${room.status === 'live' ? 'bg-red-500 text-white' : 'bg-slate-200 dark:bg-slate-800'}`}
          >
            {room.status.replace('_', ' ')}
          </span>
        }
      />
      <main
        className={`grid gap-4 px-4 py-4 ${isScorer ? 'pb-48' : 'pb-10'} lg:grid-cols-[1.8fr_1fr]`}
      >
        <div className="min-w-0 space-y-4">
          {connection !== 'SUBSCRIBED' && (
            <Notice tone="info">
              <WifiOff className="mr-1 inline size-4" />
              {connection === 'CONNECTING'
                ? 'Connecting to live updates…'
                : 'Live updates disconnected. Checking for changes every 15 seconds.'}
            </Notice>
          )}
          {actionError && <Notice>{actionError}</Notice>}
          <section
            className={`${card} bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,.15),transparent_50%)]`}
          >
            <div className="flex justify-between text-xs font-black uppercase text-emerald-600 dark:text-emerald-400">
              <span>
                {room.innings === 1 ? '1st' : '2nd'} innings{' '}
                {room.target ? '· Target ' + room.target : ''}
              </span>
              <span>
                CRR{' '}
                {room.legal_balls
                  ? ((room.runs * 6) / room.legal_balls).toFixed(2)
                  : '0.00'}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-[1fr_1.25fr_1fr] items-center gap-2 text-center">
              <div className="min-w-0 rounded-xl bg-slate-100 p-2 text-left dark:bg-[#111815]">
                <Avatar name={playerName(players, room.bowler_id)} />
                <p className="mt-1 truncate text-xs font-bold">
                  {playerName(players, room.bowler_id)}
                </p>
                <p className="text-[11px] text-emerald-500">
                  {fmtOvers(bowlerStats?.bowlerBalls ?? 0)}-
                  {bowlerStats?.bowlerRuns ?? 0}-
                  {bowlerStats?.bowlerWickets ?? 0}
                </p>
              </div>
              <div>
                <p className="truncate text-[10px] font-black uppercase text-emerald-500">
                  {room.innings === 1 ? room.team_a : room.team_b}
                </p>
                <p className="text-[clamp(2.2rem,9vw,5rem)] font-black leading-none tabular-nums">
                  {room.runs}/{room.wickets}
                </p>
                <p className="mt-1 text-xs font-bold text-slate-500">
                  {fmtOvers(room.legal_balls)} / {room.max_overs} ov
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-emerald-500 bg-emerald-500/10 p-2 text-left">
                <Avatar name={playerName(players, room.striker_id)} />
                <p className="mt-1 truncate text-xs font-bold">
                  {playerName(players, room.striker_id)}*
                </p>
                <p className="text-[11px] text-emerald-500">
                  {striker?.runs ?? 0} ({striker?.balls ?? 0})
                </p>
              </div>
            </div>
            <div className="mt-4 rounded-xl bg-slate-100 p-3 text-center text-sm font-bold dark:bg-[#111815]">
              {room.target
                ? room.runs >= room.target
                  ? 'Target reached'
                  : `Need ${room.target - room.runs} runs from ${remaining} balls`
                : `${remaining} balls remaining · ${Math.max(0, players.filter((p) => p.team === batTeam).length - 1 - room.wickets)} wickets in hand`}
            </div>
            {room.free_hit && (
              <p className="mt-2 text-center text-xs font-black text-amber-500">
                FREE HIT
              </p>
            )}
          </section>
          <Timeline
            deliveries={deliveries.filter((d) => d.innings === room.innings)}
            balls={room.legal_balls}
          />
          <nav
            aria-label="Scorecard sections"
            className="flex gap-1 overflow-x-auto rounded-full bg-slate-200 p-1 dark:bg-[#111815]"
          >
            {(
              ['Live', 'Scorecard', 'Commentary', 'Teams', 'Stats'] as Tab[]
            ).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                aria-current={tab === t ? 'page' : undefined}
                className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-bold ${tab === t ? 'bg-emerald-600 text-white dark:bg-emerald-400 dark:text-black' : ''}`}
              >
                {t}
              </button>
            ))}
          </nav>
          {tab === 'Live' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <section className={card}>
                <h2 className="mb-2 font-black uppercase">At the crease</h2>
                {[room.striker_id, room.non_striker_id].map((pid) => (
                  <div
                    key={pid}
                    className="flex justify-between border-t border-slate-200 py-2 text-sm dark:border-slate-800"
                  >
                    <span>
                      {playerName(players, pid)}
                      {pid === room.striker_id ? ' *' : ''}
                    </span>
                    <strong>
                      {stats.get(pid ?? '')?.runs ?? 0} (
                      {stats.get(pid ?? '')?.balls ?? 0})
                    </strong>
                  </div>
                ))}
              </section>
              <section className={card}>
                <h2 className="mb-2 font-black uppercase">Bowling</h2>
                <p className="text-sm">
                  {playerName(players, room.bowler_id)} ·{' '}
                  {fmtOvers(bowlerStats?.bowlerBalls ?? 0)} ov ·{' '}
                  {bowlerStats?.bowlerRuns ?? 0} R ·{' '}
                  {bowlerStats?.bowlerWickets ?? 0} W
                </p>
              </section>
            </div>
          )}
          {tab === 'Scorecard' && (
            <div className="space-y-3">
              {(room.innings === 2 ? [2, 1] : [1]).map(innings => {
                const inningsStats = deriveStats(deliveries, players, innings);
                const total = innings === room.innings ? room.runs : room.first_runs;
                const wickets = innings === room.innings ? room.wickets : room.first_wickets;
                return (
                  <section className={card} key={innings}>
                    <h2 className="mb-3 font-black uppercase">{innings === 1 ? room.team_a : room.team_b} · {total}/{wickets}</h2>
                    <h3 className="text-xs font-bold text-slate-500">Batting · Runs (balls)</h3>
                    {players.filter(p => p.team === innings).map(p => {
                      const batting = inningsStats.get(p.id);
                      return <div key={p.id} className="flex justify-between gap-2 py-2 text-sm"><span>{p.display_name}{batting?.outs ? ' · out' : ''}</span><span className="shrink-0 tabular-nums">{batting?.runs ?? 0} ({batting?.balls ?? 0})</span></div>;
                    })}
                    <h3 className="mt-2 border-t border-slate-200 pt-3 text-xs font-bold text-slate-500 dark:border-slate-800">Bowling · Overs / runs / wickets</h3>
                    {players.filter(p => p.team > 0 && p.team !== innings).map(p => {
                      const bowling = inningsStats.get(p.id);
                      return <div key={p.id} className="flex justify-between gap-2 py-2 text-sm"><span>{p.display_name}</span><span className="shrink-0 tabular-nums">{fmtOvers(bowling?.bowlerBalls ?? 0)} / {bowling?.bowlerRuns ?? 0} / {bowling?.bowlerWickets ?? 0}</span></div>;
                    })}
                  </section>
                );
              })}
            </div>
          )}
          {tab === 'Commentary' && (
            <div className={card}>
              <h2 className="mb-2 font-black uppercase">Delivery log</h2>
              {deliveries
                .filter((d) => d.active)
                .slice()
                .reverse()
                .map((d) => (
                  <p
                    key={d.id}
                    className="border-t border-slate-200 py-2 text-sm dark:border-slate-800"
                  >
                    <strong>{d.sequence}.</strong>{' '}
                    {playerName(players, d.bowler_id)} to{' '}
                    {playerName(players, d.batter_id)} ·{' '}
                    {d.kind.replace('_', ' ')} · {d.total_runs} runs
                    {d.dismissal ? ' · ' + d.dismissal : ''}
                  </p>
                ))}
            </div>
          )}
          {tab === 'Teams' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {[1, 2].map((team) => (
                <div key={team} className={card}>
                  <h2 className="mb-2 font-black uppercase">
                    {team === 1 ? room.team_a : room.team_b}
                  </h2>
                  {players
                    .filter((p) => p.team === team)
                    .map((p) => (
                      <p
                        key={p.id}
                        className="border-t border-slate-200 py-2 text-sm dark:border-slate-800"
                      >
                        {p.display_name}
                      </p>
                    ))}
                </div>
              ))}
            </div>
          )}
          {tab === 'Stats' && (
            <div className="grid grid-cols-2 gap-3">
              {[
                [
                  'Run rate',
                  room.legal_balls
                    ? ((room.runs * 6) / room.legal_balls).toFixed(2)
                    : '0.00',
                ],
                ['Extras', room.extras],
                [
                  'Boundaries',
                  deliveries.filter(
                    (d) =>
                      d.active &&
                      d.innings === room.innings &&
                      (d.bat_runs === 4 || d.bat_runs === 6),
                  ).length,
                ],
                ['Legal balls', room.legal_balls],
              ].map(([label, value]) => (
                <div key={String(label)} className={card}>
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-2xl font-black">{value}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <aside className="space-y-3">
          {room.status === 'innings_break' && (
            <Notice tone="info">
              Innings break. {room.team_b} needs {room.runs + 1} to win.
            </Notice>
          )}
          {room.status === 'paused' && (
            <Notice tone="info">Scoring is paused by the host.</Notice>
          )}
          {room.status === 'abandoned' && (
            <Notice tone="info">This match was abandoned.</Notice>
          )}
          {room.status === 'innings_break' && userId === room.host_id && (
            <SetupLineup
              room={room}
              players={players}
              second
              onStarted={() => void refresh()}
            />
          )}
          {room.status === 'finished' && (
            <div className={card}>
              <Trophy className="size-8 text-amber-500" />
              <h2 className="mt-2 text-2xl font-black uppercase">
                Match complete
              </h2>
              <p className="text-sm">
                {room.runs === room.first_runs
                  ? 'Match tied'
                  : room.target && room.runs >= room.target
                    ? `${room.team_b} won by ${players.filter((p) => p.team === 2).length - 1 - room.wickets} wickets`
                    : `${room.team_a} won by ${(room.first_runs ?? 0) - room.runs} runs`}
              </p>
              <p className="mt-2 text-sm">
                {room.team_a} {room.first_runs}/{room.first_wickets} ·{' '}
                {room.team_b} {room.runs}/{room.wickets}
              </p>
            </div>
          )}
          {isScorer && room.status === 'live' && room.awaiting_bowler && (
            <div className={`${card} space-y-3`}>
              <h2 className="font-black uppercase">Over complete</h2>
              <p className="text-xs">Choose a different bowler to continue.</p>
              <PlayerSelect
                label="Next bowler"
                players={players.filter(
                  (p) => p.team === bowlingTeam && p.id !== room.bowler_id,
                )}
                value={bowler}
                onChange={setBowler}
              />
              <button
                className={`${primary} w-full`}
                disabled={!bowler || busy}
                onClick={() =>
                  void run('score_room_set_bowler', {
                    p_room: room.id,
                    p_bowler: bowler,
                  }).then((result) => {
                    if (result !== null) setBowler('');
                  })
                }
              >
                Continue match
              </button>
            </div>
          )}
          {isScorer && room.status === 'live' && !room.awaiting_bowler && (
            <div className={`${card} hidden lg:block`}>
              <h2 className="mb-3 font-black uppercase">Scorer console</h2>
              <ScoringButtons busy={busy} score={score} open={openSheet} />
            </div>
          )}
          {isScorer &&
            last &&
            (room.awaiting_bowler ||
              ['paused', 'innings_break', 'finished'].includes(
                room.status,
              )) && (
              <button
                className={`${secondary} w-full`}
                disabled={busy}
                onClick={() => openSheet('undo')}
              >
                Undo last delivery
              </button>
            )}
          {isHost && ['live', 'paused'].includes(room.status) && (
            <details className={card}>
              <summary className="cursor-pointer font-bold">
                Host controls
              </summary>
              <div className="mt-3 grid gap-3">
                <button
                  className={secondary}
                  disabled={busy}
                  onClick={() =>
                    void run('score_room_manage', {
                      p_room: room.id,
                      p_action: room.status === 'live' ? 'pause' : 'resume',
                    })
                  }
                >
                  {room.status === 'live' ? 'Pause scoring' : 'Resume scoring'}
                </button>
                {availableScorers.length > 0 && (
                  <>
                    <PlayerSelect
                      label="Assign scorer"
                      players={availableScorers}
                      value={newScorer}
                      onChange={setNewScorer}
                    />
                    <button
                      className={secondary}
                      disabled={busy || !newScorer}
                      onClick={() => {
                        const account = availableScorers.find(
                          (p) => p.id === newScorer,
                        )?.user_id;
                        if (account)
                          void run('score_room_manage', {
                            p_room: room.id,
                            p_action: 'transfer',
                            p_scorer: account,
                          }).then((result) => {
                            if (result !== null) setNewScorer('');
                          });
                      }}
                    >
                      Transfer scoring
                    </button>
                  </>
                )}
              </div>
            </details>
          )}
          {!isScorer && (
            <div className={card}>
              <Wifi className="mr-2 inline size-4 text-emerald-500" />
              Watching confirmed match updates
            </div>
          )}
        </aside>
      </main>
      {isScorer && room.status === 'live' && !room.awaiting_bowler && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-2 pb-[calc(8px+env(safe-area-inset-bottom))] backdrop-blur dark:border-slate-800 dark:bg-black/95 lg:hidden">
          <div className="mx-auto max-w-2xl">
            <p className="mb-1 text-[10px] font-black uppercase tracking-widest text-slate-500">
              Scorer controls
            </p>
            <ScoringButtons busy={busy} score={score} open={openSheet} />
          </div>
        </div>
      )}
      <Dialog
        open={Boolean(sheet) && isScorer}
        onOpenChange={(open) => {
          if (!open) setSheet(null);
        }}
      >
        {sheet && (
          <DialogContent
            aria-describedby={undefined}
            className="bottom-0 top-auto w-full max-w-xl translate-y-0 rounded-t-3xl p-5 pb-[calc(24px+env(safe-area-inset-bottom))] sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2"
          >
            <DialogTitle className="pr-8 text-xl font-black uppercase">
              {sheet === 'undo'
                ? 'Undo last delivery'
                : sheet === 'wicket'
                  ? 'Record wicket'
                  : sheet.replace('_', ' ')}
            </DialogTitle>
            {sheet === 'undo' ? (
              <>
                <p className="text-sm">
                  Remove {last?.kind ?? 'the last delivery'} and restore the
                  previous confirmed score?
                </p>
                <button
                  className={`${primary} w-full`}
                  disabled={!last || busy}
                  onClick={() => void undo()}
                >
                  Confirm undo
                </button>
              </>
            ) : sheet === 'wicket' ? (
              <>
                <label className="block text-sm font-bold">
                  Dismissal
                  <select
                    className={`${input} mt-1`}
                    value={dismissal}
                    onChange={(e) => {
                      const next = e.target.value;
                      setDismissal(next);
                      if (next !== 'Run Out') {
                        setCompleted(0);
                        setDismissed(room.striker_id ?? '');
                      }
                    }}
                  >
                    {(room.free_hit
                      ? ['Run Out']
                      : [
                          'Bowled',
                          'Caught',
                          'Run Out',
                          'LBW',
                          'Stumped',
                          'Hit Wicket',
                          'Retired Out',
                        ]
                    ).map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <PlayerSelect
                  label="Dismissed player"
                  players={players.filter(
                    (p) =>
                      p.id === room.striker_id ||
                      (dismissal === 'Run Out' && p.id === room.non_striker_id),
                  )}
                  value={dismissed}
                  onChange={setDismissed}
                />
                <PlayerSelect
                  label="Incoming batter"
                  players={eligible}
                  value={incoming}
                  onChange={setIncoming}
                />
                <label className="block text-sm font-bold">
                  Completed runs
                  <select
                    className={`${input} mt-1`}
                    value={completed}
                    disabled={dismissal !== 'Run Out'}
                    onChange={(e) => setCompleted(Number(e.target.value))}
                  >
                    {[0, 1, 2, 3, 4].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
                <button
                  className={`${primary} w-full`}
                  disabled={
                    busy || !dismissed || (eligible.length > 0 && !incoming)
                  }
                  onClick={() => void score('wicket', 0, completed, dismissed)}
                >
                  Confirm wicket
                </button>
              </>
            ) : (
              <>
                <p className="text-sm">
                  Choose runs completed on this delivery.
                </p>
                {sheet === 'no_ball' && (
                  <label className="block text-sm font-bold">
                    Runs off bat
                    <select
                      className={`${input} mt-1`}
                      value={batRuns}
                      onChange={(e) => {
                        setBatRuns(Number(e.target.value));
                        setCompleted(Number(e.target.value));
                      }}
                    >
                      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-sm font-bold">
                  {sheet === 'no_ball'
                    ? 'Total completed runs'
                    : 'Completed runs'}
                  <select
                    className={`${input} mt-1`}
                    value={completed}
                    onChange={(e) => setCompleted(Number(e.target.value))}
                  >
                    {[0, 1, 2, 3, 4, 5, 6]
                      .filter((n) => n >= batRuns)
                      .map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                  </select>
                </label>
                <p className="text-xs text-slate-500">
                  {sheet === 'wide' || sheet === 'no_ball'
                    ? 'Adds one penalty run and does not consume a legal ball.'
                    : 'Counts as a legal ball.'}
                </p>
                <button
                  className={`${primary} w-full`}
                  disabled={busy}
                  onClick={() =>
                    void score(
                      sheet,
                      sheet === 'no_ball' ? batRuns : 0,
                      completed,
                    )
                  }
                >
                  Confirm delivery
                </button>
              </>
            )}
            {actionError && <Notice>{actionError}</Notice>}
          </DialogContent>
        )}
      </Dialog>
    </Shell>
  );
}
function ScoringButtons({
  busy,
  score,
  open,
}: {
  busy: boolean;
  score: (kind: string, bat?: number, done?: number) => Promise<void>;
  open: (
    sheet: 'wide' | 'no_ball' | 'bye' | 'leg_bye' | 'wicket' | 'undo',
  ) => void;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5" aria-busy={busy}>
      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
        <button
          key={n}
          disabled={busy}
          onClick={() => void score('run', n, n)}
          className={`min-h-11 rounded-xl text-lg font-black active:scale-95 disabled:opacity-40 ${n === 4 ? 'bg-emerald-500 text-black' : n === 6 ? 'bg-violet-500 text-white' : 'bg-slate-200 dark:bg-[#1f2e28]'}`}
        >
          {n}
        </button>
      ))}
      {(
        [
          ['W', 'wicket'],
          ['WD', 'wide'],
          ['NB', 'no_ball'],
          ['B', 'bye'],
          ['LB', 'leg_bye'],
          ['Undo', 'undo'],
        ] as const
      ).map(([label, sheet]) => (
        <button
          key={sheet}
          disabled={busy}
          onClick={() => open(sheet)}
          className={`min-h-11 rounded-xl text-xs font-black active:scale-95 disabled:opacity-40 ${sheet === 'wicket' ? 'bg-red-500 text-white' : sheet === 'wide' || sheet === 'no_ball' ? 'bg-amber-500 text-black' : 'bg-slate-200 dark:bg-[#1f2e28]'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
