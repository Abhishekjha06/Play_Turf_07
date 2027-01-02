import type { TeamChoice } from '@/cricket/team-catalogue';
import { TossTime } from '@/home/TossTime';
import type { Room } from './api';
import { chaseMetrics, formatOvers } from './match-progress';
import { TeamCrest } from './TeamBranding';

export function LiveMatchSummary({
  room,
  teams,
  firstInningsBalls,
  batterCount,
  className,
}: {
  room: Room;
  teams: [TeamChoice, TeamChoice];
  firstInningsBalls: number;
  batterCount: number;
  className?: string;
}) {
  const chase = chaseMetrics(room);
  const isBatting = room.status === 'live' || room.status === 'paused';
  const wicketsInHand = Math.max(0, batterCount - 1 - room.wickets);
  const currentRate = room.legal_balls > 0 ? (room.runs * 6 / room.legal_balls).toFixed(2) : '—';
  const situation = room.status === 'finished'
    ? chase.runsNeeded === 0 ? 'Target reached' : 'Innings complete'
    : room.status === 'innings_break'
      ? `${room.team_b} need ${room.runs + 1} to win`
      : room.status === 'abandoned'
        ? 'Match abandoned'
        : chase.runsNeeded !== null
          ? `${chase.runsNeeded} ${chase.runsNeeded === 1 ? 'run' : 'runs'} needed from ${chase.ballsLeft} ${chase.ballsLeft === 1 ? 'ball' : 'balls'}`
          : `${chase.ballsLeft} balls remaining · ${wicketsInHand} wickets in hand`;

  return (
    <section aria-label="Match score" className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-extrabold uppercase tracking-wider text-primary">
          {room.status === 'innings_break' ? 'Innings break' : room.innings === 1 ? 'First innings' : 'Second innings'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted-foreground">{room.max_overs} overs per side</span>
          {room.toss_result && <TossTime compact sharedToss={{ result: room.toss_result }} />}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {teams.map((team, index) => {
          const batting = isBatting && index + 1 === room.innings;
          const current = index + 1 === room.innings;
          const completedFirst = index === 0 && room.innings === 2;
          return (
            <div key={index} className={`min-w-0 rounded-xl border px-2.5 py-3 sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-3 sm:px-4 ${batting ? 'border-primary/50 bg-primary/[.07]' : 'border-border bg-card/65'}`}>
              <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                <TeamCrest team={team} size="small" priority />
                <div className="min-w-0">
                  <h2 className="text-xs font-extrabold leading-tight [overflow-wrap:anywhere] sm:text-base">{team.name}</h2>
                  {batting && <p className="mt-0.5 text-xs font-bold text-primary">Batting</p>}
                </div>
              </div>
              {current || completedFirst ? (
                <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:mt-0 sm:justify-end sm:gap-x-3">
                  <strong className="text-[clamp(1.5rem,6vw,2.75rem)] font-black leading-none tracking-tight tabular-nums">
                    {current ? `${room.runs}/${room.wickets}` : `${room.first_runs ?? 0}/${room.first_wickets ?? 0}`}
                  </strong>
                  <span className="text-xs font-semibold tabular-nums text-muted-foreground">
                    {formatOvers(current ? room.legal_balls : firstInningsBalls)} ov
                  </span>
                </div>
              ) : (
                <p className="mt-2 text-sm font-semibold text-muted-foreground sm:mt-0">Yet to bat</p>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg bg-panel/65 px-3 py-2">
        <p className="min-w-0 text-sm font-extrabold [overflow-wrap:anywhere]">{situation}</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {room.free_hit && isBatting && <span className="rounded-full bg-primary/10 px-2 py-0.5 font-bold text-primary">Free hit</span>}
          <span>Run rate <strong className="tabular-nums text-foreground">{currentRate}</strong></span>
        </div>
      </div>
    </section>
  );
}
