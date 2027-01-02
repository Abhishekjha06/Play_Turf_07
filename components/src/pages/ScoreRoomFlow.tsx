import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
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
  Crown,
  Ellipsis,
  Moon,
  Play,
  Radio,
  Share2,
  Shield,
  ShieldCheck,
  Sun,
  Trophy,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useSeo } from '@/hooks/use-seo';
import { useAuth } from '@/hooks/use-auth';
import { useLuxuryTheme } from '@/luxury/LuxuryThemeProvider';
import { TossTime } from '@/home/TossTime';
import { business } from '@/config/business';
import { cn } from '@/lib/utils';
import {
  findInviteTeams,
  listRooms,
  loadRoom,
  rpc,
  watchRoom,
  watchRoomPresence,
  type BlockedPlayer,
  type Delivery,
  type Room,
  type RoomPlayer,
} from '@/scoreroom/api';
import { Matchup, TeamBranding, TeamCrest } from '@/scoreroom/TeamBranding';
import { LiveMatchSummary } from '@/scoreroom/LiveMatchSummary';
import { InviteSharing } from '@/scoreroom/InviteSharing';
import { copyInvite, rememberInviteJoin, takeInviteJoin } from '@/scoreroom/invitation';
import { inviteCode, inviteLink } from '@/scoreroom/invitation.shared.mjs';
import { defaultRoomName } from '@/scoreroom/room-name';
import { usePassportRoster, type RosterPassport } from '@/scoreroom/passport-api';
import { PassportHighlights, PlayerPassportSheet } from '@/scoreroom/PlayerPerformanceCard';
import { PlayerAvatar } from '@/ui/PlayerAvatar';
import { buildMatchProgress, chaseMetrics, formatOvers as fmtOvers, type InningsProgress } from '@/scoreroom/match-progress';
import { WormChart } from '@/scoreroom/WormChart';
import { savedTeam, teamCatalogue, type TeamChoice } from '@/cricket/team-catalogue';
import { Button } from '@/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/ui/dialog';

const card =
  'min-w-0 rounded-2xl border border-border bg-card p-4 text-card-foreground shadow-card';
const input =
  'min-h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const primary =
  'min-h-11 rounded-full bg-primary px-5 font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 motion-safe:transition-colors hover:enabled:bg-primary/90';
const secondary =
  'min-h-11 rounded-full border border-border bg-secondary px-4 font-bold text-secondary-foreground hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const stadium = 'relative isolate overflow-hidden bg-[radial-gradient(ellipse_at_0%_0%,hsl(var(--primary)/.13),transparent_48%),radial-gradient(ellipse_at_100%_0%,hsl(var(--accent)/.13),transparent_48%),var(--gradient-card)]';
const appName = 'PlayTurf ScoreRoom';
const sortedTeams = [...teamCatalogue].sort((a, b) => a.name.localeCompare(b.name));
const defaultTeamA = savedTeam('Cricket Titans');
const defaultTeamB = savedTeam('Night Riders');
const playerName = (players: RoomPlayer[], id: string | null) =>
  players.find((p) => p.id === id)?.display_name ?? 'Select player';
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
  return (
    <div
      data-score-room
      className="min-h-dvh bg-background font-sans text-foreground"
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
  const { isDark, setTheme } = useLuxuryTheme();
  return (
    <header className="sticky top-0 z-30 flex min-h-16 items-center gap-2 border-b border-border bg-background/95 px-3 py-2 backdrop-blur sm:gap-3 sm:px-5">
      <Button asChild variant="ghost" size="icon" className="shrink-0">
        <Link to={back} aria-label="Go back"><ArrowLeft /></Link>
      </Button>
      <img src={business.logoUrl} alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg object-contain" />
      <div className="min-w-0 flex-1">
        {title !== appName && <p className="text-xs font-bold text-primary">{appName}</p>}
        <h1 className="break-words text-base font-extrabold leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-xl">
          {title}
        </h1>
        {subtitle && (
          <p className="truncate text-xs text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
      {action}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0"
        aria-label={isDark ? 'Switch to Premium Teal' : 'Switch to AMOLED Black'}
        onClick={() => setTheme(isDark ? 'premium-teal' : 'amoled-black')}
      >
        {isDark ? <Sun /> : <Moon />}
      </Button>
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
      className={`rounded-xl border p-3 text-sm ${tone === 'error' ? 'border-destructive bg-[hsl(var(--color-danger-surface))] text-foreground' : 'border-primary bg-primary/10 text-foreground'}`}
    >
      {children}
    </p>
  );
}
function SignInLink({ from, onContinue }: { from?: string; onContinue?: () => void } = {}) {
  const { pathname, search } = useLocation();
  return (
    <Link
      className={`${primary} grid place-items-center`}
      to="/login"
      state={{ from: from ?? pathname + search }}
      onClick={onContinue}
    >
      Sign in
    </Link>
  );
}
function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}
const getOnline = () => navigator.onLine;
const getServerOnline = () => true;
const useOnline = () => useSyncExternalStore(subscribeOnline, getOnline, getServerOnline);

function useRoom(id?: string) {
  const [snapshot, setSnapshot] = useState<{ userId: string; data: RoomData } | null>(null);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('CONNECTING');
  const { user, loading } = useAuth();
  const online = useOnline();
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
    let subscription: AbortController | undefined;
    let connected = false;
    let needsRefresh = false;
    let lastConfirmed = 0;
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
            needsRefresh = false;
            lastConfirmed = Date.now();
            setSnapshot({ userId, data: result });
            setError('');
            ensureWatching();
          }
        } catch (e) {
          if (!signal.aborted) {
            const status = e instanceof Error && 'status' in e ? e.status : undefined;
            needsRefresh = status === 0 || !navigator.onLine || (typeof status === 'number' && status >= 500);
            if (!needsRefresh) {
              lastConfirmed = 0;
              stopWatching();
              setSnapshot(null);
            }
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

    function stopWatching() {
      subscription?.abort();
      subscription = undefined;
      cleanup?.();
      cleanup = undefined;
      connected = false;
    }
    function ensureWatching() {
      if (signal.aborted || subscription || !id) return;
      const watcher = new AbortController();
      subscription = watcher;
      void watchRoom(id, () => { if (!watcher.signal.aborted) void sync(); }, (status) => {
        if (watcher.signal.aborted) return;
        connected = status === 'SUBSCRIBED';
        setConnection(status);
      }, watcher.signal)
        .then((fn) => {
          if (watcher.signal.aborted) fn();
          else cleanup = fn;
        })
        .catch(() => {
          if (watcher.signal.aborted) return;
          stopWatching();
          setConnection('CHANNEL_ERROR');
        });
    }
    refreshRoom.current = sync;
    void sync();
    const reconnect = () => {
      if (!document.hidden) void sync();
    };
    window.addEventListener('online', reconnect);
    document.addEventListener('visibilitychange', reconnect);
    const poll = window.setInterval(() => {
      const accessCheckDue = lastConfirmed > 0 && Date.now() - lastConfirmed >= 30_000;
      if ((needsRefresh || (lastConfirmed > 0 && !connected) || accessCheckDue) && navigator.onLine) reconnect();
    }, 15000);
    return () => {
      lifetime.abort();
      stopWatching();
      window.removeEventListener('online', reconnect);
      document.removeEventListener('visibilitychange', reconnect);
      window.clearInterval(poll);
    };
  }, [id, userId]);
  return {
    data: snapshot && snapshot.userId === userId && snapshot.data.room.id === id ? snapshot.data : null,
    error,
    connection,
    online,
    userId,
    refresh,
    loading,
  };
}
function useRoomPresence(
  roomId: string | undefined,
  epoch: number,
  playerId: string | null,
  online: boolean,
  refresh: () => Promise<void>,
) {
  const [presence, setPresence] = useState<{
    roomId: string;
    epoch: number;
    playerId: string | null;
    present: ReadonlySet<string>;
  } | null>(null);
  useEffect(() => {
    setPresence(null);
    if (!roomId || !online) return;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    let stop: (() => void) | undefined;
    void watchRoomPresence(
      roomId,
      epoch,
      playerId,
      (present) => {
        if (!signal.aborted) setPresence(present ? { roomId, epoch, playerId, present } : null);
      },
      () => { void refresh(); },
      signal,
    ).then((cleanup) => {
      if (signal.aborted) cleanup();
      else stop = cleanup;
    }).catch(() => {
      if (!signal.aborted) setPresence(null);
    });
    return () => {
      lifetime.abort();
      stop?.();
    };
  }, [roomId, epoch, playerId, online, refresh]);
  return online && presence && presence.roomId === roomId && presence.epoch === epoch && presence.playerId === playerId
    ? presence.present : null;
}
function useAction(refresh?: () => Promise<void>) {
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (name: string, args: Record<string, unknown>) => {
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
  }, [refresh]);
  return { busy, error, run, setError };
}

export function ScoreRoomHome() {
  useSeo({
    title: appName,
    description: 'Create and score live multiplayer cricket matches.',
    path: '/score-room',
    noindex: true,
  });
  const { user } = useAuth();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (user)
      void listRooms()
        .then(setRooms)
        .catch((e) => setError(message(e)));
  }, [user]);
  return (
    <Shell>
      <Header
        title={appName}
        back="/more"
        action={
          <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
            CRICKET LIVE
          </span>
        }
      />
      <main className="space-y-7 px-4 py-5 pb-28">
        <section className={`${card} ${stadium} grid items-center gap-4 p-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,15rem)_auto]`}>
          <div className="grid size-24 shrink-0 place-items-center rounded-full border border-border bg-background/60 p-2 sm:col-start-2 sm:row-start-1 sm:mx-4 sm:size-44 sm:p-3 lg:col-start-3">
            <img src={business.logoUrl} alt="PlayTurf logo" width={152} height={152} className="size-full rounded-full object-contain" />
          </div>
          <div className="min-w-0 sm:col-start-1 sm:row-start-1">
            <span className="text-xs font-black uppercase tracking-[.2em] text-primary">
              Squad arena
            </span>
            <h2 className="mt-3 text-4xl font-black uppercase leading-none tracking-tight sm:text-5xl">
              Squad up.
              <br />
              <span className="text-primary">Score live.</span>
            </h2>
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">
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
          </div>
          <div className="min-w-0 rounded-xl border border-border bg-background/60 p-3 sm:col-span-2 lg:col-span-1 lg:col-start-2 lg:row-start-1">
            <p className="mb-3 text-center text-xs font-bold text-muted-foreground">Example matchup</p>
            <Matchup teamA={defaultTeamA} teamB={defaultTeamB} priority />
          </div>
        </section>
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-black uppercase">Choose sport</h2>
            <span className="text-xs text-muted-foreground">Cricket available</span>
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
                className={`${card} ${enabled ? 'border-primary' : 'opacity-60'}`}
              >
                <span className="text-2xl">{icon}</span>
                <h3 className="mt-3 font-bold">{name}</h3>
                <p className="text-xs text-muted-foreground">{sub}</p>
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
                  className={`${card} block transition hover:border-primary`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-primary">
                      {room.code} · {room.status.replace('_', ' ')}
                    </span>
                    <ChevronRight className="size-4" />
                  </div>
                  <h3 className="mt-3 font-bold">{room.name}</h3>
                  <div className="mt-3"><Matchup teamA={savedTeam(room.team_a)} teamB={savedTeam(room.team_b)} /></div>
                  <p className="mt-2 text-sm text-muted-foreground">{room.max_overs} overs</p>
                  {room.status !== 'lobby' && (
                    <p className="mt-3 text-2xl font-black tabular-nums">
                      {room.runs}/{room.wickets}{' '}
                      <span className="text-sm font-normal text-muted-foreground">
                        ({fmtOvers(room.legal_balls)})
                      </span>
                    </p>
                  )}
                </Link>
              ))}
            </div>
          ) : (
            <div className={card}>
              <p className="text-sm text-muted-foreground">
                No rooms yet. Create one and invite your squad.
              </p>
            </div>
          )}
        </section>
      </main>
    </Shell>
  );
}

function TeamPicker({
  label,
  value,
  taken,
  onChange,
}: {
  label: string;
  value: TeamChoice;
  taken: TeamChoice['identity'];
  onChange: (value: TeamChoice) => void;
}) {
  return (
    <div aria-label={`${label} catalogue`} role="group" className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto overscroll-contain rounded-xl border border-border bg-panel p-2 min-[480px]:grid-cols-3 sm:grid-cols-4">
      {[null, ...sortedTeams].map((identity) => {
        const name = identity?.name ?? 'Custom team';
        const selected = value.identity?.id === identity?.id;
        return (
          <button
            type="button"
            key={identity?.id ?? 'custom'}
            aria-pressed={selected}
            disabled={identity !== null && identity.id === taken?.id}
            onClick={() => {
              if (!selected) onChange({ name: identity?.name ?? label, identity });
            }}
            className={`relative grid min-h-24 min-w-0 content-start justify-items-center gap-1 rounded-xl border p-2 text-center text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-45 motion-safe:transition-colors ${selected ? 'border-primary bg-primary/10 text-primary ring-1 ring-inset ring-primary' : 'border-border bg-card hover:border-primary'}`}
          >
            <TeamCrest team={{ name, identity }} />
            <span className="[overflow-wrap:anywhere]">{name}</span>
            {selected && <Check aria-hidden className="absolute right-1 top-1 size-4 rounded-full bg-primary p-0.5 text-primary-foreground" />}
          </button>
        );
      })}
    </div>
  );
}

export function CreateRoomWizard() {
  useSeo({
    title: 'Create Room | ' + appName,
    description: 'Create a live cricket room.',
    path: '/score-room/create',
    noindex: true,
  });
  const { user } = useAuth();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const online = useOnline();
  const [step, setStep] = useState(1);
  const [customName, setCustomName] = useState<string | null>(null);
  const name = customName ?? defaultRoomName();
  const [teamA, setTeamA] = useState(defaultTeamA);
  const [teamB, setTeamB] = useState(defaultTeamB);
  const [picking, setPicking] = useState<'a' | 'b'>('a');
  const [teamSize, setTeamSize] = useState(6);
  const [overs, setOvers] = useState(6);
  const [isPublic, setIsPublic] = useState(false);
  const [display, setDisplay] = useState(user?.name ?? '');
  const [roomId, setRoomId] = useState('');
  const [createdRoom, setCreatedRoom] = useState<Room | null>(null);
  const creating = busy || (Boolean(roomId) && step === 2);
  const create = async () => {
    if (!online || roomId) return;
    const id = await run('score_room_create', {
      p_name: customName ?? defaultRoomName(),
      p_team_a: teamA.name,
      p_team_b: teamB.name,
      p_team_size: teamSize,
      p_max_overs: overs,
      p_public: isPublic,
      p_display_name: display || user?.name || 'Host',
    });
    if (typeof id === 'string') {
      setRoomId(id);
      try {
        const result = await loadRoom(id);
        setCreatedRoom(result.room);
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
              className={`h-1.5 rounded-full ${step >= n ? 'bg-primary' : 'bg-panel'}`}
            />
          ))}
        </div>
        {step === 1 && (
          <>
            <div>
              <h2 className="text-3xl font-black uppercase">
                Choose your arena
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Cricket match rules and live scoring are ready.
              </p>
            </div>
            <div className={`${card} border-primary`}>
              <span className="text-3xl">🏏</span>
              <h3 className="mt-2 text-xl font-bold">Cricket</h3>
              <p className="text-sm text-muted-foreground">
                2–20 overs · 4–15 players per team · live scorecard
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
              <p className="mt-1 text-sm text-muted-foreground">
                These settings are saved with the room.
              </p>
            </div>
            <fieldset disabled={creating} className={`${card} space-y-4`}>
              <label className="block text-sm font-bold">
                Room name
                <input
                  className={`${input} mt-1`}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setCustomName(e.target.value)}
                />
              </label>
              <label className="block text-sm font-bold">
                Your display name
                <input
                  className={`${input} mt-1`}
                  value={display}
                  placeholder={user?.name || 'Host'}
                  maxLength={40}
                  onChange={(e) => setDisplay(e.target.value)}
                />
              </label>
              <div className={`${stadium} rounded-xl border border-border p-3`}>
                <Matchup teamA={teamA} teamB={teamB} priority />
              </div>
              <div role="group" aria-label="Choose a team to edit" className="grid grid-cols-2 gap-2">
                <Button type="button" variant={picking === 'a' ? 'default' : 'outline'} aria-pressed={picking === 'a'} onClick={() => setPicking('a')}>Team A</Button>
                <Button type="button" variant={picking === 'b' ? 'default' : 'outline'} aria-pressed={picking === 'b'} onClick={() => setPicking('b')}>Team B</Button>
              </div>
              <TeamPicker
                key={picking}
                label={picking === 'a' ? 'Team A' : 'Team B'}
                value={picking === 'a' ? teamA : teamB}
                taken={picking === 'a' ? teamB.identity : teamA.identity}
                onChange={picking === 'a' ? setTeamA : setTeamB}
              />
              <div className="grid grid-cols-2 gap-3">
                <label className="min-w-0 text-sm font-bold">
                  Team A name
                  <input className={`${input} mt-1`} value={teamA.name} maxLength={40} onChange={(e) => setTeamA({ ...teamA, name: e.target.value })} />
                </label>
                <label className="min-w-0 text-sm font-bold">
                  Team B name
                  <input className={`${input} mt-1`} value={teamB.name} maxLength={40} onChange={(e) => setTeamB({ ...teamB, name: e.target.value })} />
                </label>
              </div>
              {[teamA, teamB].some((team) => team.identity && savedTeam(team.name).identity !== team.identity) && (
                <p className="text-xs text-muted-foreground">Use the catalogue name to show its crest in shared rooms.</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm font-bold">
                  Players / team
                  <select
                    className={`${input} mt-1`}
                    value={teamSize}
                    onChange={(e) => setTeamSize(Number(e.target.value))}
                  >
                    {Array.from({ length: 12 }, (_, index) => index + 4).map((n) => (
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
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                />{' '}
                List this room publicly
              </label>
            </fieldset>
            {error && <Notice>{error}</Notice>}
            {!online && <Notice tone="info">Disconnected. Reconnect to create a room.</Notice>}
            {!user && (
              <Notice tone="info">Sign in before creating a room.</Notice>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button className={secondary} disabled={creating} onClick={() => setStep(1)}>
                Back
              </button>
              {user ? (
                <button
                  className={primary}
                  disabled={
                    creating || !online ||
                    name.trim().length < 3 ||
                    teamA.name.trim().length < 2 ||
                    teamB.name.trim().length < 2
                  }
                  onClick={() => void create()}
                >
                  {creating ? 'Creating…' : 'Create & invite'}
                </button>
              ) : (
                <SignInLink />
              )}
            </div>
          </>
        )}
        {step === 3 && createdRoom && (
          <div className={`${card} space-y-5 p-7 text-center`}>
            <span className="rounded-full bg-primary/10 px-3 py-1 text-xs font-black uppercase text-primary">
              Room ready
            </span>
            <h2 className="text-3xl font-black uppercase">Invite your squad</h2>
            <Matchup teamA={teamA} teamB={teamB} />
            <p className="text-sm text-muted-foreground">Room code</p>
            <p className="rounded-xl border border-primary bg-primary/10 p-3 font-mono text-2xl font-black tracking-[.2em] sm:text-4xl text-primary">
              {createdRoom.code}
            </p>
            <InviteSharing room={createdRoom} />
            <Button type="button" variant="ghost" onClick={() => void copyInvite(createdRoom.code, 'Room code copied')}>
              Copy code
            </Button>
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
    title: 'Join Room | ' + appName,
    description: 'Join a cricket match room.',
    path: '/score-room/join',
    noindex: true,
  });
  const { user } = useAuth();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const incomingCode = inviteCode(query.get('code'));
  const resumeAfterSignIn = query.get('join') === '1';
  const [code, setCode] = useState(
    incomingCode ?? query.get('code')?.toUpperCase().slice(0, 6) ?? '',
  );
  const [name, setName] = useState(user?.name ?? '');
  const [team, setTeam] = useState(0);
  const { busy, error, run } = useAction();
  const online = useOnline();
  const userId = user?.user_id;
  const [preview, setPreview] = useState<{
    userId: string;
    teams: NonNullable<Awaited<ReturnType<typeof findInviteTeams>>>;
  } | null>(null);
  useEffect(() => {
    if (!userId || !online || code.length !== 6) return;
    const request = new AbortController();
    void findInviteTeams(code, request.signal)
      .then((teams) => {
        if (!request.signal.aborted) setPreview(teams ? { userId, teams } : null);
      })
      .catch(() => {
        if (!request.signal.aborted) setPreview(null);
      });
    return () => request.abort();
  }, [code, online, userId]);
  const visibleTeams = preview?.userId === userId && preview?.teams.code === code ? preview.teams : null;
  const join = useCallback(async (entry: { code: string; name: string; team: number }, replace = false) => {
    if (!online || !user || !inviteCode(entry.code)) return;
    const id = await run('score_room_join', {
      p_code: entry.code,
      p_name: entry.name || user.name || 'Player',
      p_team: entry.team,
    });
    if (typeof id === 'string') navigate('/score-room/' + id, { replace });
  }, [navigate, online, run, user]);

  useEffect(() => {
    if (!userId || !online || !incomingCode || !resumeAfterSignIn) return;
    const entry = takeInviteJoin(incomingCode);
    if (!entry) return;
    setCode(entry.code);
    setName(entry.name);
    setTeam(entry.team);
    void join(entry, true);
  }, [incomingCode, join, online, resumeAfterSignIn, userId]);

  const validCode = inviteCode(code);
  const signInReturn = validCode ? inviteLink(validCode) + '&join=1' : undefined;
  return (
    <Shell narrow>
      <Header
        title="Join match room"
        subtitle="Enter your invite code"
        back="/score-room"
      />
      <main className="space-y-5 px-4 py-7">
        <div className={`${card} space-y-5 p-6`}>
          <label className="block text-xs font-black uppercase tracking-wider text-muted-foreground">
            6 character room code
            <input
              autoFocus
              className={`${input} mt-2 h-14 text-center font-mono text-xl font-black uppercase tracking-[.2em] text-primary`}
              value={code}
              maxLength={6}
              placeholder="ABC123"
              onChange={(e) =>
                setCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())
              }
            />
          </label>
          {visibleTeams && (
            <Matchup teamA={savedTeam(visibleTeams.team_a)} teamB={savedTeam(visibleTeams.team_b)} />
          )}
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
              <option value={1}>{visibleTeams?.team_a ?? 'Team A player'}</option>
              <option value={2}>{visibleTeams?.team_b ?? 'Team B player'}</option>
            </select>
          </label>
          {error && <Notice>{error}</Notice>}
          {!online && <Notice tone="info">Disconnected. Reconnect to join the room.</Notice>}
          {user ? (
            <button
              className={`${primary} w-full`}
              disabled={busy || !online || !validCode}
              onClick={() => void join({ code, name, team })}
            >
              {busy ? 'Joining…' : 'Enter lobby'}
            </button>
          ) : (
            <>
              <Notice tone="info">
                Sign in to continue with your selected role and display name.
              </Notice>
              <SignInLink
                from={signInReturn}
                onContinue={() => { if (validCode) rememberInviteJoin({ code: validCode, name, team }); }}
              />
            </>
          )}
        </div>
        <div className={`${card} flex gap-3`}>
          <ShieldCheck className="size-6 shrink-0 text-primary" />
          <p className="text-sm text-muted-foreground">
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
  passports,
  onChange,
}: {
  label: string;
  players: RoomPlayer[];
  value: string;
  passports?: Record<string, RosterPassport>;
  onChange: (value: string) => void;
}) {
  const selectId = useId();
  const selected = players.find((player) => player.id === value);
  return (
    <div className="text-sm font-bold">
      <label htmlFor={selectId}>{label}</label>
      <div className="flex items-center gap-2">
      {selected && <RosterAvatar player={selected} passport={passports?.[selected.id]} className="size-8" />}
      <select
        id={selectId}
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
      </div>
    </div>
  );
}
function SetupLineup({
  room,
  players,
  passports,
  second,
  action,
  online = true,
  onStarted,
}: {
  room: Room;
  players: RoomPlayer[];
  passports?: Record<string, RosterPassport>;
  second?: boolean;
  action: ReturnType<typeof useAction>;
  online?: boolean;
  onStarted?: () => void;
}) {
  const batters = players.filter((p) => p.team === (second ? 2 : 1));
  const bowlers = players.filter((p) => p.team === (second ? 1 : 2));
  const [striker, setStriker] = useState('');
  const [non, setNon] = useState('');
  const [bowler, setBowler] = useState('');
  const { busy, error, run } = action;
  const enoughPlayers = batters.length >= 2 && bowlers.length >= (second ? 1 : 2);
  const validLineup = enoughPlayers && striker !== non &&
    batters.some((player) => player.id === striker) &&
    batters.some((player) => player.id === non) &&
    bowlers.some((player) => player.id === bowler);
  const submit = async () => {
    if (!online || !validLineup) return;
    const result = await run(
      second ? 'score_room_next_innings' : 'score_room_start',
      {
        p_room: room.id,
        p_striker: striker,
        p_non_striker: non,
        p_bowler: bowler,
      },
    );
    if (result !== null) onStarted?.();
  };
  return (
    <div className={second ? `${card} space-y-3` : 'min-w-0 space-y-3'}>
      {second && <h3 className="text-xl font-black uppercase">Start second innings</h3>}
      <p className="text-sm text-muted-foreground">
        Select two {second ? room.team_b : room.team_a} batters and one{' '}
        {second ? room.team_a : room.team_b} bowler.
      </p>
      <PlayerSelect
        label="Striker"
        players={batters}
        passports={passports}
        value={striker}
        onChange={(next) => {
          setStriker(next);
          if (next === non) setNon('');
        }}
      />
      <PlayerSelect
        label="Non-striker"
        players={batters.filter((p) => p.id !== striker)}
        passports={passports}
        value={non}
        onChange={setNon}
      />
      <PlayerSelect
        label="Opening bowler"
        players={bowlers}
        passports={passports}
        value={bowler}
        onChange={setBowler}
      />
      {error && <Notice>{error}</Notice>}
      <button
        className={`${primary} w-full`}
        disabled={busy || !online || !validLineup}
        onClick={() => void submit()}
      >
        {busy ? 'Starting…' : second ? 'Start chase' : 'Start live scoring'}
      </button>
    </div>
  );
}
function RosterAvatar({ player, passport, className }: { player?: RoomPlayer; passport?: RosterPassport; className?: string }) {
  if (!player) return null;
  return <PlayerAvatar name={player.display_name} picture={passport?.picture} avatarId={passport?.avatar_id} guest={!player.user_id} className={className} />;
}
function PlayerStatus({ player, present }: { player: RoomPlayer; present: ReadonlySet<string> | null }) {
  return (
    <span className="grid w-[66px] shrink-0 justify-items-end gap-0.5 whitespace-nowrap text-[10px] leading-3 sm:w-[78px] sm:text-xs sm:leading-4">
      <span key={String(player.ready)} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-1 font-bold motion-safe:animate-scale-in ${player.ready ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
        {player.ready && <Check aria-hidden className="hidden size-3 sm:block" />}
        {player.ready ? 'Ready' : 'Not Ready'}
      </span>
      {player.user_id && present && (
        <span className={present.has(player.id) ? 'px-1 font-semibold text-primary' : 'px-1 text-muted-foreground'}>
          {present.has(player.id) ? 'Online' : 'Disconnected'}
        </span>
      )}
    </span>
  );
}

function LobbyRoster({
  title,
  team,
  players,
  room,
  userId,
  present,
  passports,
  managementColumn,
  manage,
  onManage,
  onPassport,
}: {
  title: string;
  team: TeamChoice;
  players: RoomPlayer[];
  room: Room;
  userId: string | null;
  present: ReadonlySet<string> | null;
  passports?: Record<string, RosterPassport>;
  managementColumn: boolean;
  manage: (player: RoomPlayer) => boolean;
  onManage: (player: RoomPlayer, trigger: HTMLButtonElement) => void;
  onPassport: (player: RoomPlayer, trigger: HTMLButtonElement) => void;
}) {
  const openSlots = Math.max(0, room.team_size - players.length);
  return (
    <section aria-label={title} className={cn(card, 'p-0')}>
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-border p-3 sm:p-4">
        <h2 className="min-w-0 text-base"><TeamBranding team={team} /></h2>
        <span className="shrink-0 rounded-full border border-border bg-panel px-2.5 py-1 text-xs font-black tabular-nums text-primary">
          {players.length}/{room.team_size} joined
        </span>
      </div>
      <ul className="space-y-1.5 p-2.5 [container-type:inline-size] sm:p-3">
        {players.map((player) => {
          const passport = passports?.[player.id];
          const isHost = player.user_id === room.host_id;
          const hasCareer = Boolean(passport?.stats?.matches);
          return (
          <li key={player.id} className="flex min-h-14 items-center gap-1 rounded-xl border border-border bg-panel-3 px-1.5 py-1 motion-safe:animate-fade-in sm:gap-2 sm:px-2.5">
            <button type="button" aria-haspopup="dialog" aria-label={`Open Player Passport for ${player.display_name}`}
              onClick={(event) => onPassport(player, event.currentTarget)}
              className="grid min-h-11 min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-1.5 rounded-md text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary sm:gap-x-2 [@container(max-width:340px)]:grid-cols-[auto_minmax(0,1fr)]">
              <span className="[@container(max-width:340px)]:row-span-2">
                <RosterAvatar player={player} passport={passport} className="sm:size-10" />
              </span>
              <span className="min-w-0">
                  <span className="block truncate text-xs font-bold leading-4 sm:text-sm sm:leading-4" title={player.display_name}>
                    {player.display_name}{player.user_id && player.user_id === userId ? ' (you)' : ''}
                  </span>
                  <span className="flex min-w-0 items-center gap-1 text-[10px] leading-3 sm:text-xs sm:leading-3">
                    {(isHost || player.is_captain) && (
                      <span className="flex shrink-0 items-center gap-1 text-[9px] font-bold leading-3 text-primary sm:text-[10px]">
                        <Crown aria-hidden className="hidden size-3 shrink-0 min-[370px]:block" />
                        <span>{isHost ? 'Host' : 'Captain'}</span>
                        {isHost && player.is_captain && <span>Captain</span>}
                      </span>
                    )}
                    <span className="truncate text-muted-foreground" title={passport?.role}>
                      {passport?.role ?? (player.user_id ? 'Player' : 'Guest')}
                    </span>
                  </span>
              </span>
              <span className="grid w-[90px] shrink-0 place-items-center text-center sm:w-[104px] [@container(max-width:340px)]:col-start-2 [@container(max-width:340px)]:w-auto [@container(max-width:340px)]:place-items-start">
                {hasCareer && passport?.stats ? <PassportHighlights stats={passport.stats} />
                  : passport?.visible ? <span className="rounded bg-primary/10 px-1 py-0.5 text-[9px] font-bold text-primary sm:text-[10px]">Debut Player</span>
                  : <span className="text-xs text-muted-foreground" aria-label="Career stats unavailable">—</span>}
              </span>
            </button>
            <PlayerStatus player={player} present={present} />
            {manage(player) ? (
              <Button type="button" variant="ghost" size="icon" className="h-11 w-8 shrink-0 sm:w-10" aria-label={`Manage ${player.display_name}`} onClick={(event) => onManage(player, event.currentTarget)}>
                <Ellipsis aria-hidden />
              </Button>
            ) : managementColumn && <span aria-hidden className="w-8 shrink-0 sm:w-10" />}
          </li>
          );
        })}
        {Array.from({ length: openSlots }, (_, index) => (
          <li key={index} className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-border bg-background/50 px-3 text-xs text-muted-foreground">
            <Users aria-hidden className="size-4 shrink-0" /> Open slot
          </li>
        ))}
      </ul>
    </section>
  );
}

function LobbyConnection({ online, connection, error }: { online: boolean; connection: string; error: string }) {
  const synced = online && connection === 'SUBSCRIBED' && !error;
  const Icon = online ? Wifi : WifiOff;
  return (
    <span role="status" className={`inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-bold ${synced ? 'bg-primary/10 text-primary' : 'bg-panel text-foreground'}`}>
      <Icon aria-hidden className={`size-3.5 ${online && !synced ? 'motion-safe:animate-pulse' : ''}`} />
      {synced ? 'Live sync' : !online ? 'Disconnected' : connection === 'CONNECTING' && !error ? 'Connecting' : 'Reconnecting'}
    </span>
  );
}

function RoomCode({ code }: { code: string }) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="shrink-0 rounded-lg font-mono font-extrabold tracking-wider text-primary"
      onClick={() => void copyInvite(code, 'Room code copied')}
      aria-label="Copy room code"
    >
      {code} <Copy aria-hidden />
    </Button>
  );
}

const lobbyDialog = 'rounded-2xl [&>button:last-child]:right-2 [&>button:last-child]:top-2 [&>button:last-child]:grid [&>button:last-child]:size-11 [&>button:last-child]:place-items-center';

type PlayerManagementAction = 'move' | 'remove' | 'block' | 'captain' | 'guest_name' | 'guest_ready';

function ManageRoomPlayer({
  player,
  room,
  isHost,
  available,
  disabled,
  error,
  submit,
}: {
  player: RoomPlayer;
  room: Room;
  isHost: boolean;
  available: boolean[];
  disabled: boolean;
  error: string;
  submit: (action: PlayerManagementAction, args?: Record<string, unknown>) => void;
}) {
  const [team, setTeam] = useState(player.team);
  const [name, setName] = useState(player.display_name);
  const [confirmAction, setConfirmAction] = useState<'remove' | 'block' | null>(null);
  const teamOptions = [
    { value: 1, label: room.team_a, enabled: available[0] || player.team === 1 },
    { value: 2, label: room.team_b, enabled: available[1] || player.team === 2 },
    { value: 0, label: 'Spectators', enabled: room.allow_spectators && Boolean(player.user_id) },
  ];
  return (
    <div className="grid gap-3">
      {isHost && (
        <form className="grid gap-2" onSubmit={(event) => {
          event.preventDefault();
          if (team !== player.team && teamOptions.some((option) => option.value === team && option.enabled)) {
            submit('move', { p_team: team });
          }
        }}>
          <label className="text-sm font-bold">
            Move to
            <select className={`${input} mt-1`} value={team} onChange={(event) => setTeam(Number(event.target.value))}>
              {teamOptions.map((option) => (
                <option key={option.value} value={option.value} disabled={!option.enabled}>
                  {option.label}{!option.enabled && option.value > 0 ? ' (full)' : ''}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="outline" disabled={disabled || team === player.team || !teamOptions.some((option) => option.value === team && option.enabled)}>
            Move player
          </Button>
        </form>
      )}
      {isHost && player.user_id && player.team > 0 && (
        <Button type="button" variant="outline" disabled={disabled} onClick={() => submit('captain', { p_flag: !player.is_captain })}>
          {player.is_captain ? 'Remove captain role' : 'Appoint captain'}
        </Button>
      )}
      {!player.user_id && (
        <>
          {isHost && (
            <form className="grid gap-2" onSubmit={(event) => {
              event.preventDefault();
              if (name.trim().length >= 2 && name.trim() !== player.display_name) submit('guest_name', { p_name: name.trim() });
            }}>
              <label className="text-sm font-bold">
                Guest display name
                <input className={`${input} mt-1`} value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
              </label>
              <Button type="submit" variant="outline" disabled={disabled || name.trim().length < 2 || name.trim() === player.display_name}>Save guest name</Button>
            </form>
          )}
          <Button type="button" variant="outline" disabled={disabled} onClick={() => submit('guest_ready', { p_flag: !player.ready })}>
            {player.ready ? 'Mark guest Not Ready' : 'Mark guest Ready'}
          </Button>
        </>
      )}
      {isHost && player.user_id !== room.host_id && (
        confirmAction ? (
          <div className="space-y-2">
            {confirmAction === 'block' && <p className="text-sm">Blocking closes this room to the player until you unblock them.</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={disabled} onClick={() => setConfirmAction(null)}>Keep player</Button>
              <Button type="button" variant="destructive" disabled={disabled} onClick={() => submit(confirmAction)}>
                {confirmAction === 'block' ? 'Confirm block' : 'Confirm removal'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={disabled} onClick={() => setConfirmAction('remove')}>Remove player</Button>
            {player.user_id && room.presence_epoch !== undefined && <Button type="button" variant="outline" disabled={disabled} onClick={() => setConfirmAction('block')}>Block player</Button>}
          </div>
        )
      )}
      {error && <Notice>{error}</Notice>}
    </div>
  );
}

function BlockedPlayers({ players, disabled, unblock }: {
  players: BlockedPlayer[];
  disabled: boolean;
  unblock: (userId: string) => void;
}) {
  if (players.length === 0) return null;
  return (
    <section aria-label="Blocked players" className={card}>
      <h2 className="mb-2 font-bold">Blocked players</h2>
      <ul className="space-y-2">
        {players.map((player) => (
          <li key={player.user_id} className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0 [overflow-wrap:anywhere]">{player.display_name}</span>
            <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={`Unblock ${player.display_name}`} onClick={() => unblock(player.user_id)}>
              Unblock
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BlockMatchPlayer({ players, disabled, error, block }: {
  players: RoomPlayer[];
  disabled: boolean;
  error: string;
  block: (playerId: string) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState('');
  if (players.length === 0) return null;
  return (
    <Dialog open={open} onOpenChange={(next) => { if (next) setSelected(''); setOpen(next); }}>
      <DialogTrigger asChild><Button type="button" variant="outline" disabled={disabled}>Block player</Button></DialogTrigger>
      <DialogContent aria-describedby="live-block-description" className={lobbyDialog}>
        <DialogTitle>Block player</DialogTitle>
        <p id="live-block-description" className="text-sm">Blocking closes this room to the player and preserves their match record.</p>
        <label className="text-sm font-bold">
          Player
          <select className={`${input} mt-1`} value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="">Choose a player</option>
            {players.map((player) => <option key={player.id} value={player.id}>{player.display_name}</option>)}
          </select>
        </label>
        {error && <Notice>{error}</Notice>}
        <Button type="button" variant="destructive" disabled={disabled || !players.some((player) => player.id === selected)} onClick={() => {
          void block(selected).then((result) => { if (result !== null) setOpen(false); });
        }}>Confirm block</Button>
      </DialogContent>
    </Dialog>
  );
}

export function MultiplayerLobby() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data, error, connection, online, userId, refresh, loading } = useRoom(id);
  const action = useAction(refresh);
  const { busy, error: actionError, run, setError } = action;
  const [guest, setGuest] = useState('');
  const [guestTeam, setGuestTeam] = useState(0);
  const [addingGuest, setAddingGuest] = useState(false);
  const guestRequest = useRef('');
  const [managedId, setManagedId] = useState<string | null>(null);
  const manageTrigger = useRef<HTMLButtonElement | null>(null);
  const [passportId, setPassportId] = useState<string | null>(null);
  const passportTrigger = useRef<HTMLButtonElement | null>(null);
  const passports = usePassportRoster(userId, data?.room.id, data?.players, true).data;
  const me = data?.players.find((player) => player.user_id === userId);
  const multiplayer = data?.players.some((player) => player.is_captain !== undefined);
  const present = useRoomPresence(multiplayer ? data?.room.id : undefined, data?.room.presence_epoch ?? 0, me?.id ?? null, online, refresh);
  useSeo({
    title: 'Match Lobby | ' + appName,
    description: 'Live match lobby.',
    path: '/score-room/' + (id ?? ''),
    noindex: true,
  });
  if (!data) {
    return (
      <Shell>
        <Header title="Match lobby" back="/score-room" />
        <main className="space-y-3 p-4">
          {!loading && !userId ? (
            <SignInLink />
          ) : error || !online ? (
            <div className={`${card} space-y-3`}>
              <LobbyConnection online={online} connection={connection} error={error} />
              <Notice>{online ? error : 'Reconnect to load the match lobby.'}</Notice>
              {online && <Button type="button" onClick={() => void refresh()}>Retry</Button>}
            </div>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">Loading room…</p>
          )}
        </main>
      </Shell>
    );
  }
  const { room, players } = data;
  if (room.status !== 'lobby') return <Navigate to={'/score-room/' + room.id + '/live'} replace />;

  const isHost = userId === room.host_id;
  const teamA = savedTeam(room.team_a);
  const teamB = savedTeam(room.team_b);
  const playersA = players.filter((player) => player.team === 1);
  const playersB = players.filter((player) => player.team === 2);
  const rostered = playersA.length + playersB.length;
  const ready = players.filter((player) => player.team > 0 && player.ready).length;
  const spectators = players.length - rostered;
  const available = [playersA.length < room.team_size, playersB.length < room.team_size];
  const destination = guestTeam || (available[0] ? 1 : 2);
  const canStart = playersA.length >= 2 && playersB.length >= 2;
  const canManage = (player: RoomPlayer) => Boolean(multiplayer && (isHost || (me?.is_captain && !player.user_id && player.team === me.team)));
  const managementColumn = players.some((player) => player.team > 0 && canManage(player));
  const managed = players.find((player) => player.id === managedId && canManage(player));
  const openManage = (player: RoomPlayer, trigger: HTMLButtonElement) => {
    manageTrigger.current = trigger;
    setError('');
    setManagedId(player.id);
  };
  const add = async () => {
    if (!isHost || !online || !available[destination - 1] || guest.trim().length < 2) return;
    guestRequest.current ||= crypto.randomUUID();
    const result = await run('score_room_add_guest', {
      p_room: room.id,
      p_name: guest.trim(),
      p_team: destination,
      ...(multiplayer ? { p_request_id: guestRequest.current } : {}),
    });
    if (result !== null) {
      setGuest('');
      setGuestTeam(0);
      guestRequest.current = '';
      setAddingGuest(false);
    }
  };

  return (
    <Shell>
      <Header title="Match lobby" back="/score-room" />
      <main className="space-y-4 px-3 py-4 pb-24 sm:space-y-5 sm:px-5 sm:py-6">
        <section aria-labelledby="room-name" className={`${card} ${stadium} grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:p-6`}>
          <div aria-hidden className="stadium-grid pointer-events-none absolute inset-0 -z-10 opacity-40 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <LobbyConnection online={online} connection={connection} error={error} />
              <p className="text-xs font-semibold text-muted-foreground">{room.is_public ? 'Public room' : 'Invite-only room'}</p>
            </div>
            <h2 id="room-name" className="text-2xl font-black uppercase leading-tight tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{room.name}</h2>
            <p className="text-sm font-semibold text-muted-foreground">Cricket · {room.max_overs} overs · {room.team_size}v{room.team_size}</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
              <span>{rostered}/{room.team_size * 2} slots filled</span>
              <span className="text-primary">{ready} ready</span>
              {spectators > 0 && <span className="text-muted-foreground">{spectators} watching</span>}
            </p>
          </div>
          <div className="self-center rounded-xl border border-border bg-background/55 px-2 py-3 sm:px-4">
            <Matchup teamA={teamA} teamB={teamB} />
          </div>
        </section>
        <section aria-label="Lobby controls" className={`${card} flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4`}>
          <div className="flex flex-wrap items-center gap-2">
            <RoomCode code={room.code} />
            <Dialog>
              <DialogTrigger asChild><Button type="button" variant="outline" size="sm"><Share2 aria-hidden /> Invite players</Button></DialogTrigger>
              <DialogContent aria-describedby={undefined} className={lobbyDialog}>
                <DialogTitle className="pr-10">Invite players</DialogTitle>
                <Matchup teamA={teamA} teamB={teamB} />
                <InviteSharing room={room} />
                <div className="flex justify-center"><RoomCode code={room.code} /></div>
              </DialogContent>
            </Dialog>
            <TossTime compact sharedToss={{
              result: room.toss_result,
              saveResult: isHost && online ? async (outcome) => {
                try {
                  return await rpc<typeof outcome>('score_room_save_toss', { p_room: room.id, p_result: outcome });
                } finally {
                  void refresh();
                }
              } : undefined,
            }} />
          </div>
          {isHost ? (
            <div className="flex flex-wrap gap-2">
              <Dialog open={addingGuest} onOpenChange={(open) => {
                if (open) {
                  setError('');
                  setGuestTeam((current) => current || (available[0] ? 1 : 2));
                }
                setAddingGuest(open);
              }}>
                <DialogTrigger asChild>
                  <Button type="button" variant="outline" size="sm" disabled={busy || !online || !available.includes(true)}><Users aria-hidden /> Add Guest</Button>
                </DialogTrigger>
                <DialogContent aria-describedby={undefined} className={lobbyDialog}>
                  <DialogTitle className="pr-10">Add guest player</DialogTitle>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); void add(); }}>
                    <label className="text-sm font-bold">
                      Player name
                      <input className={`${input} mt-1`} disabled={busy} value={guest} maxLength={40} onChange={(event) => {
                        guestRequest.current = '';
                        setGuest(event.target.value);
                      }} />
                    </label>
                    <label className="text-sm font-bold">
                      Guest team
                      <select className={`${input} mt-1`} disabled={busy} value={destination} onChange={(event) => {
                        guestRequest.current = '';
                        setGuestTeam(Number(event.target.value));
                      }}>
                        <option value={1} disabled={!available[0]}>{teamA.name}</option>
                        <option value={2} disabled={!available[1]}>{teamB.name}</option>
                      </select>
                    </label>
                    {actionError && <Notice>{actionError}</Notice>}
                    <Button type="submit" disabled={busy || !online || !available[destination - 1] || guest.trim().length < 2}>
                      {busy ? 'Adding guest…' : 'Add guest'}
                    </Button>
                  </form>
                </DialogContent>
              </Dialog>
              <Dialog onOpenChange={(open) => { if (open) setError(''); }}>
                <DialogTrigger asChild>
                  <Button type="button" size="sm" className="rounded-lg px-4 font-extrabold" disabled={busy || !online || !canStart}><Play aria-hidden /> Start Match</Button>
                </DialogTrigger>
                <DialogContent aria-describedby={undefined} className={lobbyDialog}>
                  <DialogTitle className="pr-10">Start Match</DialogTitle>
                  <SetupLineup room={room} players={players} passports={passports} action={action} online={online} onStarted={() => navigate('/score-room/' + room.id + '/live', { replace: true })} />
                </DialogContent>
              </Dialog>
            </div>
          ) : !me && room.is_public ? (
            <Button asChild>
              <Link to={inviteLink(room.code)}>Join room</Link>
            </Button>
          ) : null}
          {isHost && !canStart && <p className="basis-full text-xs text-muted-foreground">Each team needs at least two players to start.</p>}
        </section>
        {error && <Notice tone="info">Showing the last confirmed roster. Reconnecting to the room.</Notice>}
        {actionError && !managed && !addingGuest && <Notice>{actionError}</Notice>}
        {me && (
          <section aria-label="Your player controls" className={`${card} flex flex-wrap items-center gap-3 p-3 sm:p-4`}>
            {multiplayer && <label className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold">
              Your team
              <select
                className={`${input} max-w-64 sm:w-auto`}
                value={me.team}
                disabled={!online || busy}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (next > 0 && next !== me.team && available[next - 1]) {
                    void run('score_room_switch_team', { p_room: room.id, p_team: next });
                  }
                }}
              >
                {me.team === 0 && <option value={0}>Spectator</option>}
                <option value={1} disabled={me.team !== 1 && !available[0]}>{room.team_a}{me.team !== 1 && !available[0] ? ' (full)' : ''}</option>
                <option value={2} disabled={me.team !== 2 && !available[1]}>{room.team_b}{me.team !== 2 && !available[1] ? ' (full)' : ''}</option>
              </select>
            </label>}
            {me.team > 0 && (
              <Button type="button" disabled={busy || !online} onClick={() => void run('score_room_ready', { p_room: room.id, p_ready: !me.ready })}>
                {me.ready ? 'Cancel ready' : 'Ready up'}
              </Button>
            )}
          </section>
        )}
        <div className="grid min-w-0 gap-4 min-[660px]:grid-cols-2 sm:gap-5">
          {([['A', teamA, playersA], ['B', teamB, playersB]] as const).map(([side, team, roster]) => (
            <LobbyRoster key={side} title={`Team ${side} roster`} team={team} players={roster} room={room}
              userId={userId} present={present} passports={passports} managementColumn={managementColumn} manage={canManage} onManage={openManage}
              onPassport={(player, trigger) => { passportTrigger.current = trigger; setPassportId(player.id); }} />
          ))}
        </div>
        <PlayerPassportSheet player={players.find((player) => player.id === passportId && player.team > 0)}
          roomId={room.id} viewer={userId} identity={passportId ? passports?.[passportId] : undefined}
          trigger={passportTrigger.current} onClose={() => setPassportId(null)} />
        {multiplayer && isHost && spectators > 0 && (
          <section aria-label="Spectators" className={card}>
            <h2 className="font-bold">Spectators</h2>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {players.filter((player) => player.team === 0).map((player) => (
                <li key={player.id} className="flex min-w-0 items-center gap-2 rounded-xl border border-border px-2">
                  <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{player.display_name}</span>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Manage ${player.display_name}`} onClick={(event) => openManage(player, event.currentTarget)}><Ellipsis aria-hidden /></Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {isHost && <BlockedPlayers players={data.blocked_players ?? []} disabled={busy || !online} unblock={(blockedUser) => {
          void run('score_room_unblock_player', { p_room: room.id, p_user: blockedUser });
        }} />}
        <Dialog open={Boolean(managed)} onOpenChange={(open) => { if (!open) setManagedId(null); }}>
          <DialogContent aria-describedby={undefined} className={lobbyDialog} onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (manageTrigger.current?.isConnected) manageTrigger.current.focus();
          }}>
            {managed && (
              <>
                <DialogTitle className="pr-10 [overflow-wrap:anywhere]">Manage {managed.display_name}</DialogTitle>
                <ManageRoomPlayer
                  key={managed.id}
                  player={managed}
                  room={room}
                  isHost={isHost}
                  available={available}
                  disabled={!online || busy}
                  error={actionError}
                  submit={(playerAction, args) => {
                    if (!online || !canManage(managed)) return;
                    const request = playerAction === 'block'
                      ? run('score_room_block_player', { p_room: room.id, p_player: managed.id })
                      : run('score_room_manage_player', { p_room: room.id, p_player: managed.id, p_action: playerAction, ...args });
                    void request
                      .then((result) => { if (result !== null) setManagedId((current) => current === managed.id ? null : current); });
                  }}
                />
              </>
            )}
          </DialogContent>
        </Dialog>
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
      if (d.kind !== 'wide') bat.balls++;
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
        <h2 className="text-base font-extrabold">Ball by ball</h2>
        <button
          onClick={() => setAll(!all)}
          className="min-h-11 rounded-lg px-2 text-xs font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                  className={`grid size-9 shrink-0 place-items-center rounded-full text-xs font-black ${d.kind === 'wicket' ? 'bg-destructive text-destructive-foreground' : d.kind === 'wide' || d.kind === 'no_ball' ? 'bg-[hsl(var(--color-warning-surface))] text-foreground ring-1 ring-inset ring-[hsl(var(--color-warning))]' : d.bat_runs === 6 ? 'bg-accent text-accent-foreground ring-1 ring-inset ring-ring' : d.bat_runs === 4 ? 'bg-primary text-primary-foreground' : 'bg-panel'}`}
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
        <p className="mt-3 text-sm text-muted-foreground">First delivery is ready.</p>
      )}
    </section>
  );
}

function OverCommentary({ room, progress }: { room: Room; progress: [InningsProgress, InningsProgress] }) {
  const innings = room.innings === 2 && progress[1].overs.length > 0 ? 2 : 1;
  const over = progress[innings - 1].overs.at(-1);
  const inProgress = innings === room.innings && over?.legalBalls < 6 &&
    (room.status === 'live' || room.status === 'paused');
  const count = (value: number, singular: string, plural = singular + 's') =>
    `${value} ${value === 1 ? singular : plural}`;
  const highlights = over && [
    over.fours > 0 && count(over.fours, 'four'),
    over.sixes > 0 && count(over.sixes, 'six', 'sixes'),
    over.extras > 0 && count(over.extras, 'extra'),
  ].filter(Boolean);

  return (
    <section aria-label="Over commentary" className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-extrabold">Over commentary</h2>
        {over && <span className="rounded-full bg-panel px-2.5 py-1 text-xs font-bold text-muted-foreground">{innings === 1 ? 'First innings' : 'Second innings'}</span>}
      </div>
      {over ? (
        <div className="space-y-2 rounded-xl border border-border bg-panel/65 px-3 py-3" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h3 className="text-sm font-extrabold">Over {over.over}</h3>
            <span className="text-xs font-semibold tabular-nums text-muted-foreground">{over.legalBalls}/6 legal balls</span>
          </div>
          <p className="text-sm [overflow-wrap:anywhere]">
            <strong>{innings === 1 ? room.team_a : room.team_b}</strong> scored {count(over.runs, 'run')}{inProgress ? ' so far' : ''} · {count(over.wickets, 'wicket')}.
          </p>
          {highlights.length > 0 && <p className="text-xs text-muted-foreground">{highlights.join(' · ')}</p>}
          <p className="text-xs text-muted-foreground">Score <strong className="tabular-nums text-foreground">{over.totalRuns}/{over.totalWickets}</strong></p>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">The over summary will appear after the first delivery.</p>
      )}
    </section>
  );
}

export function LiveCricketScoreboard() {
  const { id } = useParams();
  const { data, error, connection, online, userId, refresh, loading } = useRoom(id);
  const action = useAction(refresh);
  const { busy, error: actionError, run } = action;
  const [search] = useSearchParams();
  const [tab, setTab] = useState<Tab>(search.get('tab') === 'scorecard' ? 'Scorecard' : 'Live');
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
  const queryClient = useQueryClient();
  useSeo({
    title: 'Live Score | ' + appName,
    description: 'Live cricket scorecard.',
    path: '/score-room/' + (id ?? '') + '/live',
    noindex: true,
  });
  const room = data?.room;
  const players = data?.players ?? [];
  const passports = usePassportRoster(userId, room?.id, data?.players, false).data;
  const previousStatus = useRef<Room['status']>();
  useEffect(() => {
    const status = room?.status;
    if (status === 'finished' || previousStatus.current === 'finished') {
      void queryClient.invalidateQueries({ queryKey: ['player-passport'] });
      void queryClient.invalidateQueries({ queryKey: ['passport-roster'] });
    }
    previousStatus.current = status;
  }, [queryClient, room?.status, room?.version]);
  const multiplayer = players.some((player) => player.is_captain !== undefined);
  const present = useRoomPresence(multiplayer ? room?.id : undefined, room?.presence_epoch ?? 0, players.find((player) => player.user_id === userId)?.id ?? null, online, refresh);
  const deliveries = useMemo(() => data?.deliveries ?? [], [data]);
  const progress = useMemo(() => buildMatchProgress(deliveries), [deliveries]);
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
  const teamA = savedTeam(room.team_a);
  const teamB = savedTeam(room.team_b);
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
  const bowlerStats = stats.get(room.bowler_id ?? '');
  const last = deliveries.filter((d) => d.innings === room.innings).at(-1);
  const chase = chaseMetrics(room);
  const mobileScorer = isScorer && room.status === 'live' && !room.awaiting_bowler;
  const blockedPlayers = data?.blocked_players ?? [];
  const blockedUsers = new Set(blockedPlayers.map((player) => player.user_id));
  const eligibleAccounts = players.filter((player) => player.user_id && !blockedUsers.has(player.user_id));
  const availableScorers = eligibleAccounts.filter((p) => p.user_id !== room.scorer_id);
  return (
    <Shell>
      <Header
        title={room.name}
        subtitle={`${room.code} · ${!online ? 'Disconnected' : connection === 'SUBSCRIBED' && !error ? 'Synced' : 'Reconnecting'}`}
        back="/score-room"
        action={
          <span
            className={`rounded-full px-2 py-1 text-xs font-black uppercase ${room.status === 'live' ? 'bg-destructive text-destructive-foreground' : 'bg-panel'}`}
          >
            {room.status.replace('_', ' ')}
          </span>
        }
      />
      <main
        className={`grid min-w-0 items-start gap-4 px-3 py-4 sm:px-5 ${mobileScorer ? 'pb-64 min-[370px]:pb-40 lg:pb-10' : 'pb-10'} lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]`}
      >
        <div className="min-w-0 space-y-3 lg:col-span-2">
          {(!online || connection !== 'SUBSCRIBED' || error) && (
            <Notice tone="info">
              <WifiOff className="mr-1 inline size-4" />
              {!online
                ? 'Disconnected. Showing the last confirmed score.'
                : connection === 'CONNECTING'
                ? 'Connecting to live updates…'
                : 'Reconnecting to live updates. Checking for changes every 15 seconds.'}
            </Notice>
          )}
          {actionError && <Notice>{actionError}</Notice>}
          <LiveMatchSummary
            room={room}
            teams={[teamA, teamB]}
            firstInningsBalls={progress[0].legalBalls}
            batterCount={players.filter((player) => player.team === batTeam).length}
            className={`${card} ${stadium}`}
          />
        </div>
        <div className="min-w-0 space-y-4">
          <nav
            aria-label="Scorecard sections"
            className="flex flex-wrap gap-1 rounded-xl border border-border bg-panel/65 p-1"
          >
            {(
              ['Live', 'Scorecard', 'Commentary', 'Teams', 'Stats'] as Tab[]
            ).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                aria-current={tab === t ? 'page' : undefined}
                className={`min-h-11 shrink-0 rounded-lg px-3 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4 ${tab === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-card hover:text-foreground'}`}
              >
                {t}
              </button>
            ))}
          </nav>
          {tab === 'Live' && (
            <>
              <WormChart
                teamNames={[room.team_a, room.team_b]}
                progress={progress}
                currentInnings={room.innings}
                maxOvers={room.max_overs}
                target={chase.target}
                requiredRate={chase.requiredRate}
              />
              <Timeline deliveries={deliveries.filter((delivery) => delivery.innings === room.innings)} balls={room.legal_balls} />
            </>
          )}
          {tab === 'Scorecard' && (
            <div className="space-y-3">
              {(room.innings === 2 ? [2, 1] : [1]).map(innings => {
                const inningsStats = deriveStats(deliveries, players, innings);
                const total = innings === room.innings ? room.runs : room.first_runs;
                const wickets = innings === room.innings ? room.wickets : room.first_wickets;
                return (
                  <section className={card} key={innings}>
                    <h2 className="mb-3 flex items-center justify-between gap-2">
                      <TeamBranding team={innings === 1 ? teamA : teamB} size="small" />
                      <span className="shrink-0 font-black tabular-nums">{total}/{wickets}</span>
                    </h2>
                    <table className="w-full table-fixed text-sm">
                      <thead className="bg-panel/65 text-xs text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-2 py-2 text-left">Batter</th>
                          {['R', 'B', '4s', '6s', 'SR'].map((metric) => <th scope="col" className={metric === 'SR' ? 'w-12 text-right pr-1' : 'w-7 text-right pr-1 sm:w-10'} key={metric}>{metric}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {players.filter((player) => player.team === innings).map((player) => {
                          const batting = inningsStats.get(player.id);
                          return (
                            <tr key={player.id} className="border-b border-border">
                              <th scope="row" className="px-2 py-2 text-left font-semibold [overflow-wrap:anywhere]"><span className="flex items-center gap-1.5"><RosterAvatar player={player} passport={passports?.[player.id]} className="size-6" /><span>{player.display_name}{batting?.outs ? ' · out' : ''}</span></span></th>
                              <td className="pr-1 text-right font-bold tabular-nums">{batting?.runs ?? 0}</td>
                              <td className="pr-1 text-right tabular-nums">{batting?.balls ?? 0}</td>
                              <td className="pr-1 text-right tabular-nums">{batting?.fours ?? 0}</td>
                              <td className="pr-1 text-right tabular-nums">{batting?.sixes ?? 0}</td>
                              <td className="pr-1 text-right tabular-nums">{batting?.balls ? (batting.runs * 100 / batting.balls).toFixed(1) : '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <table className="mt-4 w-full table-fixed text-sm">
                      <thead className="bg-panel/65 text-xs text-muted-foreground">
                        <tr>
                          <th scope="col" className="px-2 py-2 text-left">Bowler</th>
                          {['Overs', 'Runs', 'Wkts'].map((metric) => <th scope="col" className="w-12 pr-1 text-right" key={metric}>{metric}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {players.filter((player) => player.team > 0 && player.team !== innings).map((player) => {
                          const bowling = inningsStats.get(player.id);
                          return (
                            <tr key={player.id} className="border-b border-border">
                              <th scope="row" className="px-2 py-2 text-left font-semibold [overflow-wrap:anywhere]"><span className="flex items-center gap-1.5"><RosterAvatar player={player} passport={passports?.[player.id]} className="size-6" /><span>{player.display_name}</span></span></th>
                              <td className="pr-1 text-right tabular-nums">{fmtOvers(bowling?.bowlerBalls ?? 0)}</td>
                              <td className="pr-1 text-right tabular-nums">{bowling?.bowlerRuns ?? 0}</td>
                              <td className="pr-1 text-right font-bold tabular-nums">{bowling?.bowlerWickets ?? 0}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </section>
                );
              })}
            </div>
          )}
          {tab === 'Commentary' && <OverCommentary room={room} progress={progress} />}
          {tab === 'Teams' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {[1, 2].map((team) => (
                <div key={team} className={card}>
                  <h2 className="mb-2"><TeamBranding team={team === 1 ? teamA : teamB} size="small" /></h2>
                  {players
                    .filter((p) => p.team === team)
                    .map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 border-t border-border py-2 text-sm"
                      >
                        <span className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]">
                          <RosterAvatar player={p} passport={passports?.[p.id]} className="size-7" />
                          <span>{p.display_name}{p.is_captain && <span className="ml-1 text-xs font-bold text-primary">Captain</span>}</span>
                        </span>
                        <PlayerStatus player={p} present={present} />
                      </div>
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
                  <p className="text-xs text-muted-foreground">{label}</p>
                  <p className="mt-1 text-2xl font-black">{value}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <aside className="min-w-0 space-y-3">
          {mobileScorer && (
            <div className={`${card} hidden lg:block`}>
              <h2 className="mb-1 text-base font-extrabold">Scorer console</h2>
              <p className="mb-3 text-xs text-muted-foreground">Record runs, extras and wickets</p>
              <ScoringButtons busy={busy || !online} score={score} open={openSheet} />
            </div>
          )}
          {room.status === 'paused' && (
            <Notice tone="info">Scoring is paused by the host.</Notice>
          )}
          {room.status === 'innings_break' && userId === room.host_id && (
            <SetupLineup
              room={room}
              players={players}
              passports={passports}
              second
              action={action}
              online={online}
            />
          )}
          {room.status === 'finished' && (
            <div className={card}>
              <Trophy className="size-8 text-primary" />
              <h2 className="mt-2 text-2xl font-black uppercase">
                Match complete
              </h2>
              <div className="my-3"><Matchup teamA={teamA} teamB={teamB} /></div>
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
                passports={passports}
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
          {(room.status === 'live' || room.status === 'paused') && (
            <section className={card}>
              <h2 className="text-base font-extrabold">At the crease</h2>
              <div className="mt-2 space-y-1.5">
                {[room.striker_id, room.non_striker_id].filter(Boolean).map((playerId) => {
                  const batting = stats.get(playerId);
                  return (
                    <div key={playerId} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 ${playerId === room.striker_id ? 'bg-primary/10' : 'bg-panel/65'}`}>
                      <RosterAvatar player={players.find((player) => player.id === playerId)} passport={passports?.[playerId]} className="size-7" />
                      <span className="min-w-0 flex-1 text-sm font-bold [overflow-wrap:anywhere]">
                        {playerName(players, playerId)}
                        {playerId === room.striker_id && <span className="ml-1.5 text-xs font-semibold text-primary">On strike</span>}
                      </span>
                      <span className="shrink-0 text-sm font-extrabold tabular-nums">{batting?.runs ?? 0} <span className="text-xs font-semibold text-muted-foreground">({batting?.balls ?? 0})</span></span>
                    </div>
                  );
                })}
              </div>
              {room.bowler_id && (
                <div className="mt-3 border-t border-border pt-3">
                  <h3 className="text-xs font-bold text-muted-foreground">Bowler</h3>
                  <p className="flex items-center gap-2 text-sm font-bold [overflow-wrap:anywhere]"><RosterAvatar player={players.find((player) => player.id === room.bowler_id)} passport={passports?.[room.bowler_id]} className="size-7" />{playerName(players, room.bowler_id)}</p>
                  <p className="mt-1 text-xs font-semibold tabular-nums text-muted-foreground">
                    {fmtOvers(bowlerStats?.bowlerBalls ?? 0)} ov · {bowlerStats?.bowlerRuns ?? 0} {bowlerStats?.bowlerRuns === 1 ? 'run' : 'runs'} · {bowlerStats?.bowlerWickets ?? 0} {bowlerStats?.bowlerWickets === 1 ? 'wicket' : 'wickets'}
                  </p>
                </div>
              )}
            </section>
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
          {isHost && room.presence_epoch !== undefined && (
            <>
              <BlockMatchPlayer players={eligibleAccounts.filter((player) => player.user_id !== room.host_id)} disabled={busy || !online} error={actionError} block={(playerId) =>
                run('score_room_block_player', { p_room: room.id, p_player: playerId })
              } />
              <BlockedPlayers players={blockedPlayers} disabled={busy || !online} unblock={(blockedUser) => {
                void run('score_room_unblock_player', { p_room: room.id, p_user: blockedUser });
              }} />
            </>
          )}
          {!isScorer && (
            <div className={card}>
              <Wifi className="mr-2 inline size-4 text-primary" />
              Watching confirmed match updates
            </div>
          )}
        </aside>
      </main>
      {mobileScorer && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 p-2 pb-[calc(8px+env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <div className="mx-auto max-w-2xl">
            <p className="mb-1 text-xs font-black uppercase tracking-widest text-muted-foreground">
              Scorer controls
            </p>
            <ScoringButtons busy={busy || !online} score={score} open={openSheet} />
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
                <p className="text-xs text-muted-foreground">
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
    <div className="grid grid-cols-4 gap-1.5 min-[370px]:grid-cols-7" aria-busy={busy}>
      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
        <button
          key={n}
          disabled={busy}
          onClick={() => void score('run', n, n)}
          className={`min-h-11 rounded-xl text-lg font-black active:scale-95 disabled:opacity-40 ${n === 4 ? 'bg-primary text-primary-foreground' : n === 6 ? 'bg-accent text-accent-foreground ring-1 ring-inset ring-ring' : 'bg-panel'}`}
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
          className={`min-h-11 rounded-xl text-xs font-black active:scale-95 disabled:opacity-40 ${sheet === 'wicket' ? 'bg-destructive text-destructive-foreground' : sheet === 'wide' || sheet === 'no_ball' ? 'bg-[hsl(var(--color-warning-surface))] text-foreground ring-1 ring-inset ring-[hsl(var(--color-warning))]' : 'bg-panel'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
