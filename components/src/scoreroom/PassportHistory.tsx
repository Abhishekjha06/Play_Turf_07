import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { savedTeam } from '@/cricket/team-catalogue';
import { TeamBranding } from './TeamBranding';
import { formatOvers } from './match-progress';
import { passportRate } from './passport-format.shared.mjs';
import type { PassportMatch } from './passport-api';

const date = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

const chartMetrics = {
  runs: { title: 'Runs per match', value: (match: PassportMatch) => match.runs },
  wickets: { title: 'Wickets per match', value: (match: PassportMatch) => match.wickets },
  strikeRate: { title: 'Batting strike rate', value: (match: PassportMatch) => match.balls ? match.runs * 100 / match.balls : null },
  economy: { title: 'Bowling economy', value: (match: PassportMatch) => match.legal_balls ? match.conceded * 6 / match.legal_balls : null },
};

function PerformanceChart({ matches, metric }: { matches: PassportMatch[]; metric: keyof typeof chartMetrics }) {
  const id = useId();
  const [selected, setSelected] = useState<string>();
  const chart = chartMetrics[metric];
  const values = matches.map((match) => chart.value(match));
  const max = Math.max(1, ...values);
  const points = matches.flatMap((match, index) => {
    const value = values[index];
    return value == null ? [] : [{
      match, value, index,
      x: matches.length === 1 ? 160 : 14 + index / (matches.length - 1) * 292,
      y: 90 - value / max * 78,
    }];
  });
  const current = (points.find(({ match }) => match.room_id === selected) ?? points.at(-1))?.match;
  const batting = metric === 'runs' || metric === 'strikeRate';
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-border bg-panel/60 p-3">
      <h4 id={id} className="font-bold">{chart.title}</h4>
      <svg viewBox="0 0 320 100" className="my-2 w-full overflow-visible text-primary" aria-label={`${chart.title} by match number`}>
        <path d="M14 90 H306 M14 51 H306 M14 12 H306" stroke="hsl(var(--border))" fill="none" />
        <polyline points={points.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="2" />
        {points.map(({ match, x, y, value, index }) => (
          <circle key={match.room_id} cx={x} cy={y} r={match.room_id === current?.room_id ? 5 : 3}
            fill="currentColor" role="button" tabIndex={0}
            aria-label={`Match ${index + 1}, ${date(match.played_at)}: ${Number(value.toFixed(2))}`}
            onPointerEnter={() => setSelected(match.room_id)} onClick={() => setSelected(match.room_id)}
            onFocus={() => setSelected(match.room_id)}
            onKeyDown={(event) => { if (['Enter', ' '].includes(event.key)) { event.preventDefault(); setSelected(match.room_id); } }} />
        ))}
      </svg>
      {current && <div className="min-h-16 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">{date(current.played_at)} · {current.team_a} vs {current.team_b}</p>
        <p>{batting
          ? `${current.runs} runs · ${current.balls} balls · SR ${passportRate(current.runs, current.balls, 100)}`
          : `${current.wickets} wickets · ${formatOvers(current.legal_balls)} overs · ${current.conceded} conceded · economy ${passportRate(current.conceded, current.legal_balls, 6)}`}</p>
      </div>}
      {!current && <p className="text-xs text-muted-foreground">No figures for this selection.</p>}
    </section>
  );
}

const milestones = [
  { name: 'Debut Match', target: 1, measure: () => 1 },
  { name: 'Rising Star', target: 100, measure: (m: PassportMatch) => m.runs },
  { name: 'Run Machine', target: 500, measure: (m: PassportMatch) => m.runs },
  { name: 'Century Club', target: 1, measure: (m: PassportMatch) => Number(m.runs >= 100) },
  { name: 'Wicket Hunter', target: 25, measure: (m: PassportMatch) => m.wickets },
  { name: 'Bowling Master', target: 50, measure: (m: PassportMatch) => m.wickets },
  { name: 'Match Veteran', target: 50, measure: () => 1 },
  { name: 'Boundary King', target: 100, measure: (m: PassportMatch) => m.fours + m.sixes },
];

export function PassportHistory({ matches }: { matches: PassportMatch[] }) {
  const [limit, setLimit] = useState('10');
  const [format, setFormat] = useState('all');
  const formats = [...new Set(matches.map((match) => match.team_size))].sort((a, b) => a - b);
  const filtered = matches.filter((match) => format === 'all' || String(match.team_size) === format);
  const recent = (limit === 'all' ? filtered : filtered.slice(0, Number(limit))).reverse();
  const wins = recent.filter((match) => match.result === 'Win').length;
  const chronological = [...matches].reverse();
  const selectClass = 'min-h-10 rounded-lg border border-border bg-background px-2 text-sm';
  return (
    <div className="space-y-5">
      {matches.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <h3 className="text-lg font-black">Performance analytics</h3>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Recent matches" value={limit} onChange={(event) => setLimit(event.target.value)} className={selectClass}>
              <option value="5">Last 5 matches</option><option value="10">Last 10 matches</option><option value="20">Last 20 matches</option><option value="all">All-time</option>
            </select>
            <select aria-label="Match format" value={format} onChange={(event) => setFormat(event.target.value)} className={selectClass}>
              <option value="all">All formats</option>
              {formats.map((size) => <option key={size} value={size}>{size}v{size}</option>)}
            </select>
          </div>
          <p className="text-sm text-muted-foreground">
            {passportRate(wins, recent.length, 100)}% wins · Recent form {recent.slice(-5).map((match) => match.result).join(' · ')}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(['runs', 'wickets', 'strikeRate', 'economy'] as const).map((metric) => <PerformanceChart key={metric} matches={recent} metric={metric} />)}
          </div>
          <p className="text-xs text-muted-foreground">Select a point to compare batting strike rate or bowling economy for that match.</p>
        </section>
      )}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h3 className="text-lg font-black">Achievements</h3>
        <ul className="grid gap-2 sm:grid-cols-2">
          {milestones.map(({ name, target, measure }) => {
            let progress = 0;
            let unlocked: string | null = null;
            for (const match of chronological) {
              progress += measure(match);
              if (!unlocked && progress >= target) unlocked = match.played_at;
            }
            return <li key={name} className="rounded-xl border border-border p-2.5">
              <p className="text-sm font-bold">{name}</p>
              <p className="text-xs text-muted-foreground">{unlocked ? `Unlocked ${date(unlocked)}` : `${progress}/${target}`}</p>
            </li>;
          })}
        </ul>
      </section>
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4">
        <h3 className="text-lg font-black">Match history</h3>
        {matches.length ? <ul className="grid gap-3 sm:grid-cols-2">
          {matches.map((match) => <li key={match.room_id} className="min-w-0 space-y-2 rounded-xl border border-border p-3">
            <p className="text-xs text-muted-foreground">{date(match.played_at)} · {match.team_size}v{match.team_size} · {match.max_overs} overs</p>
            <p className="font-bold [overflow-wrap:anywhere]">{match.name} <span className="text-xs text-primary">{match.result}</span></p>
            <div className="grid grid-cols-2 gap-1 text-xs"><TeamBranding team={savedTeam(match.team_a)} size="small" /><TeamBranding team={savedTeam(match.team_b)} size="small" /></div>
            <p className="text-sm">
              {match.batting ? `${match.runs}${match.dismissed ? '' : '*'} (${match.balls})` : 'Did not bat'} · {match.bowling ? `${match.wickets}/${match.conceded} (${formatOvers(match.legal_balls)} ov)` : 'Did not bowl'}
            </p>
            <Link className="text-sm font-bold text-primary hover:underline" to={`/score-room/${match.room_id}/live?tab=scorecard`}>View Full Scorecard</Link>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">Your completed matches will appear here.</p>}
      </section>
    </div>
  );
}
