import { Link } from 'react-router-dom';
import { PlayerAvatar } from '@/ui/PlayerAvatar';
import { Sheet, SheetContent, SheetTitle } from '@/ui/sheet';
import { formatOvers } from './match-progress';
import { passportRate } from './passport-format.shared.mjs';
import { usePassport, type CareerHighlights, type Passport, type RosterPassport } from './passport-api';
import type { RoomPlayer } from './api';

export function PassportHighlights({ stats }: { stats: CareerHighlights }) {
  return (
    <span className="grid w-[90px] max-w-full grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] gap-1 text-center tabular-nums sm:w-[104px] sm:gap-2">
      {([['RUNS', stats.runs], ['SR', passportRate(stats.runs, stats.balls, 100)], ['WKTS', stats.wickets]] as const).map(([label, value]) => (
        <span key={label} className="grid min-w-0 gap-px">
          <span className="truncate text-[10px] font-black leading-none text-primary min-[370px]:text-xs" title={String(value)}>{value}</span>
          <span className="text-[8px] font-bold leading-[10px] text-muted-foreground min-[370px]:text-[9px]">{label}</span>
        </span>
      ))}
    </span>
  );
}

function StatSection({ title, values }: { title: string; values: [string, string | number | null | undefined][] }) {
  return (
    <section className="border-t border-border pt-4">
      <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-primary">{title}</h3>
      <dl className="grid grid-cols-3 gap-x-2 gap-y-3 min-[420px]:grid-cols-4">
        {values.map(([label, value]) => (
          <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-xl font-black tabular-nums">{value ?? '—'}</dd></div>
        ))}
      </dl>
    </section>
  );
}

export function PlayerPerformanceCard({ passport, player, own = false }: {
  passport: Passport; player?: RoomPlayer; own?: boolean;
}) {
  const stats = passport.stats;
  const name = player?.display_name ?? passport.name ?? 'Player';
  const guest = Boolean(player && !player.user_id);
  return (
    <article className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 text-card-foreground sm:p-6">
      <div className="flex min-w-0 items-center gap-3">
        <PlayerAvatar name={name} picture={passport.picture} avatarId={passport.avatar_id} guest={guest} className="size-16" />
        <div className="min-w-0">
          <h2 className="text-2xl font-black leading-tight [overflow-wrap:anywhere]">{name}</h2>
          <p className="text-sm font-semibold text-muted-foreground">
            {guest ? 'Guest' : passport.role ?? 'Player'}{stats && ` · ${stats.matches} ${stats.matches === 1 ? 'match' : 'matches'}`}
            {player?.is_captain && ' · Captain'}{player && ` · ${player.ready ? 'Ready' : 'Not Ready'}`}
          </p>
          {own && passport.player_id && <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">Player ID {passport.player_id}</p>}
        </div>
      </div>
      {!stats && (
        <div className="space-y-2 rounded-xl bg-primary/10 p-3">
          <p className="font-bold text-primary">{guest ? 'Guest player' : 'Debut Player'}</p>
          <p className="text-sm">{guest ? 'Guest performances appear in the match scorecard.' : own ? 'Your Cricket Journey Starts Here' : 'Career statistics appear after the first completed match.'}</p>
          {own && <div className="flex flex-wrap gap-4 text-sm font-bold text-primary">
            <Link to="/score-room/create">Create ScoreRoom</Link><Link to="/score-room/join">Join ScoreRoom</Link>
          </div>}
        </div>
      )}
      <StatSection title="Career batting" values={[
        ['Runs', stats?.runs], ['Strike rate', stats && passportRate(stats.runs, stats.balls, 100)],
        ['Average', stats && passportRate(stats.runs, stats.innings - stats.not_outs)],
        ['Best', stats?.highest != null ? `${stats.highest}${stats.highest_not_out ? '*' : ''}` : null],
        ['Innings', stats?.innings], ['Balls faced', stats?.balls], ['Not-outs', stats?.not_outs],
        ['Fours', stats?.fours], ['Sixes', stats?.sixes], ['Fifties', stats?.fifties], ['Hundreds', stats?.hundreds], ['Ducks', stats?.ducks],
      ]} />
      <StatSection title="Career bowling" values={[
        ['Wickets', stats?.wickets], ['Strike rate', stats && passportRate(stats.legal_balls, stats.wickets)],
        ['Economy', stats && passportRate(stats.conceded, stats.legal_balls, 6)],
        ['Best', stats?.best_wickets != null ? `${stats.best_wickets}/${stats.best_conceded}` : null],
        ['Innings', stats?.bowling_innings], ['Overs', stats && formatOvers(stats.legal_balls)],
        ['Legal balls', stats?.legal_balls], ['Runs conceded', stats?.conceded],
        ['Average', stats && passportRate(stats.conceded, stats.wickets)],
        ['Maidens', stats?.maidens], ['Wides', stats?.wides], ['No-balls', stats?.no_balls], ['Dot balls', stats?.dots],
        ['3 wickets', stats?.three_wickets], ['4 wickets', stats?.four_wickets], ['5+ wickets', stats?.five_wickets],
      ]} />
      <StatSection title="Career fielding" values={[['Catches', null], ['Run-outs', null], ['Stumpings', null], ['Total dismissals', null]]} />
      <p className="text-xs text-muted-foreground">ScoreRoom doesn’t record individual fielding credits yet.</p>
    </article>
  );
}

export function PlayerPassportSheet({ player, roomId, viewer, identity, onClose, trigger }: {
  player?: RoomPlayer; roomId: string; viewer: string | null; identity?: RosterPassport;
  onClose: () => void; trigger: HTMLButtonElement | null;
}) {
  const query = usePassport(viewer, roomId, player?.user_id ? player.id : undefined);
  const { data: detail } = query;
  return (
    <Sheet open={Boolean(player)} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="bottom" aria-describedby={undefined}
        className="max-h-[90dvh] overflow-y-auto p-3 pt-5 sm:max-w-2xl sm:p-6"
        onCloseAutoFocus={(event) => { if (trigger?.isConnected) { event.preventDefault(); trigger.focus(); } }}>
        <SheetTitle className="mb-3 pr-8">Player Passport</SheetTitle>
        {player && (player.user_id
          ? query.isPending
            ? <p role="status" className="animate-pulse rounded-xl bg-muted px-4 py-6 text-sm text-muted-foreground">Loading career statistics…</p>
            : detail && !query.isError
              ? <PlayerPerformanceCard player={player} passport={detail} />
              : <div className="flex items-center gap-3 rounded-xl border border-border p-4">
                  <PlayerAvatar name={player.display_name} picture={identity?.picture} avatarId={identity?.avatar_id} />
                  <div><p className="font-bold">{player.display_name}</p><p className="text-sm text-muted-foreground">{query.isError ? 'Career statistics unavailable' : 'Private Player Passport'}</p></div>
                </div>
          : <PlayerPerformanceCard player={player} passport={{ stats: null }} />)}
      </SheetContent>
    </Sheet>
  );
}
