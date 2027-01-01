import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/ui/button';
import type { InningsProgress, OverSummary } from './match-progress';

const firstColor = 'hsl(var(--primary))';
const secondColor = 'var(--gold-secondary)';
const gridColor = 'hsl(var(--border))';
const labelColor = 'hsl(var(--muted-foreground))';

function OverStats({ name, color, summary }: { name: string; color: string; summary?: OverSummary }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card px-2.5 py-2 sm:px-3">
      <p className="flex items-start gap-1.5 text-xs font-bold">
        <span aria-hidden className="mt-1 size-2 shrink-0 rounded-full" style={{ background: color }} />
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
      </p>
      {summary ? (
        <>
          <p className="mt-1 text-sm font-extrabold tabular-nums">{summary.totalRuns}/{summary.totalWickets} <span className="text-xs font-medium text-muted-foreground">cumulative</span></p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {summary.runs} {summary.runs === 1 ? 'run' : 'runs'} · {summary.wickets} {summary.wickets === 1 ? 'wicket' : 'wickets'} · {summary.extras} {summary.extras === 1 ? 'extra' : 'extras'}
            {summary.legalBalls < 6 && <span className="block">{summary.legalBalls}/6 legal balls</span>}
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">No deliveries this over</p>
      )}
    </div>
  );
}

export function WormChart({
  teamNames,
  progress,
  currentInnings,
  maxOvers,
  target,
  requiredRate,
}: {
  teamNames: [string, string];
  progress: [InningsProgress, InningsProgress];
  currentInnings: number;
  maxOvers: number;
  target: number | null;
  requiredRate: string | null;
}) {
  const headingId = useId();
  const statsId = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  const [selected, setSelected] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!plot.current) return;
    const element = plot.current;
    const measure = () => setWidth(Math.max(180, Math.round(element.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const overs = Math.max(1, maxOvers);
  const lastOver = Math.max(progress[0].overs.length, progress[1].overs.length);
  const latest = progress[currentInnings === 2 ? 1 : 0].overs.length || lastOver;
  const selectedOver = selected && selected <= lastOver ? selected : latest;
  const visibleOver = hover && hover <= lastOver ? hover : selectedOver;
  const summaries = progress.map((series) => series.overs[visibleOver - 1]);
  const height = width >= 550 ? 196 : 182;
  const left = 31;
  const right = width - 12;
  const top = 19;
  const base = height - 35;
  const peak = Math.max(target ?? 0, progress[0].runs, progress[1].runs);
  const tick = [5, 10, 15, 20, 25, 40, 50, 75, 100, 150, 200, 250, 500].find((step) => step * 4 >= peak) ?? Math.ceil(peak / 4);
  const x = (over: number) => left + over / overs * (right - left);
  const y = (runs: number) => base - runs / (4 * tick) * (base - top);
  const xStep = Math.max(1, Math.ceil(overs / (width >= 550 ? 8 : 5)));
  const xTicks = [...Array.from({ length: Math.ceil(overs / xStep) }, (_, index) => index * xStep), overs];

  const moveSelection = (over: number) => {
    setHover(null);
    setSelected(Math.min(lastOver, Math.max(1, over)));
  };
  const navigatePlot = (event: KeyboardEvent<HTMLButtonElement>, over: number) => {
    const next = { ArrowLeft: over - 1, ArrowRight: over + 1, Home: 1, End: lastOver }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    moveSelection(next);
    const button = event.currentTarget.parentElement?.children[Math.min(lastOver, Math.max(1, next)) - 1];
    (button as HTMLButtonElement | undefined)?.focus();
  };

  return (
    <section aria-labelledby={headingId} className="min-w-0 rounded-2xl border border-border bg-card p-3 shadow-card sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={headingId} className="text-base font-extrabold tracking-tight">Match progression</h2>
          <p className="text-xs text-muted-foreground">Cumulative runs by over</p>
        </div>
        {target !== null && (
          <dl className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-panel px-3 py-1.5 text-xs">
            <div><dt className="text-muted-foreground">Target</dt><dd className="font-extrabold tabular-nums">{target}</dd></div>
            <div><dt className="text-muted-foreground">Required run rate</dt><dd className="font-extrabold tabular-nums">{requiredRate ?? '—'}</dd></div>
          </dl>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold">
        {teamNames.map((name, index) => (
          <span key={index} className="inline-flex min-w-0 items-center gap-1.5">
            <span aria-hidden className="w-5 shrink-0 border-t-2" style={{ borderColor: index === 0 ? firstColor : secondColor, borderStyle: index === 0 ? 'solid' : 'dashed' }} />
            <span className="[overflow-wrap:anywhere]">{name}</span>
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <span aria-hidden className="size-2 rotate-45 border border-current" /> Wicket
        </span>
        {target !== null && (
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span aria-hidden className="w-5 border-t-2 border-dotted border-current" /> Target line
          </span>
        )}
      </div>
      <div ref={plot} className="relative mt-1 min-w-0">
        <svg aria-hidden="true" viewBox={`0 0 ${width} ${height}`} width="100%" height={height} className="block overflow-visible">
          {Array.from({ length: 5 }, (_, index) => {
            const runs = index * tick;
            return (
              <g key={runs}>
                <line x1={left} x2={right} y1={y(runs)} y2={y(runs)} stroke={gridColor} />
                <text x={left - 7} y={y(runs)} dominantBaseline="middle" textAnchor="end" fontSize="10" fill={labelColor}>{runs}</text>
              </g>
            );
          })}
          <text x={0} y={9} fontSize="10" fill={labelColor}>Runs</text>
          {xTicks.map((over) => (
            <text key={over} x={x(over)} y={base + 13} textAnchor="middle" fontSize="10" fill={labelColor}>{over}</text>
          ))}
          <text x={(left + right) / 2} y={height - 6} textAnchor="middle" fontSize="10" fill={labelColor}>Overs</text>
          {visibleOver > 0 && (
            <rect x={x(visibleOver - 1)} y={top} width={x(1) - left} height={base - top} fill="hsl(var(--primary) / .09)" />
          )}
          {target !== null && (
            <line data-target-line x1={left} x2={right} y1={y(target)} y2={y(target)} stroke={labelColor} strokeDasharray="2 4" />
          )}
          {progress.map((series, index) => {
            if (!series.points.length) return null;
            const color = index === 0 ? firstColor : secondColor;
            const points = [`${left},${base}`, ...series.points.map((point) => `${x(point.legalBalls / 6)},${y(point.runs)}`)];
            const latestPoint = series.points.at(-1);
            return (
              <g key={index} data-innings-line={index + 1}>
                <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray={index === 1 ? '6 3' : undefined} />
                {latestPoint && <circle cx={x(latestPoint.legalBalls / 6)} cy={y(latestPoint.runs)} r={3.2} fill={color} />}
                {series.points.filter((point) => point.wicket).map((point) => {
                  const cx = x(point.legalBalls / 6);
                  const cy = y(point.runs);
                  const radius = index === 0 ? 4 : 6;
                  return (
                    <path data-wicket-marker key={point.id} d={`M${cx} ${cy - radius}l${radius} ${radius} -${radius} ${radius} -${radius} -${radius}Z`} fill={index === 0 ? color : 'none'} stroke={color} strokeWidth="1.5" />
                  );
                })}
              </g>
            );
          })}
        </svg>
        {lastOver > 0 && (
          <div
            role="group"
            aria-label="Explore match overs"
            className="absolute grid"
            style={{ top, left, right: width - right, height: base - top, gridTemplateColumns: `repeat(${overs}, minmax(0, 1fr))` }}
            onPointerLeave={() => setHover(null)}
          >
            {Array.from({ length: lastOver }, (_, index) => index + 1).map((over) => (
              <button
                type="button"
                key={over}
                tabIndex={over === selectedOver ? 0 : -1}
                aria-label={`Over ${over}`}
                aria-pressed={over === selectedOver}
                aria-controls={statsId}
                className="min-w-0 cursor-crosshair rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onPointerEnter={(event) => { if (event.pointerType === 'mouse') setHover(over); }}
                onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) moveSelection(over); }}
                onClick={() => moveSelection(over)}
                onKeyDown={(event) => navigatePlot(event, over)}
              />
            ))}
          </div>
        )}
      </div>
      {visibleOver > 0 ? (
        <div id={statsId} className="rounded-xl border border-border bg-panel/65 px-2.5 pb-2.5 sm:px-3 sm:pb-3" aria-label="Over statistics">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold">Over {visibleOver} breakdown</h3>
            <div className="flex gap-1">
              <Button type="button" variant="ghost" size="icon" aria-label="Previous over" disabled={visibleOver <= 1} onClick={() => moveSelection(visibleOver - 1)}><ChevronLeft /></Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Next over" disabled={visibleOver >= lastOver} onClick={() => moveSelection(visibleOver + 1)}><ChevronRight /></Button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <OverStats name={teamNames[0]} color={firstColor} summary={summaries[0]} />
            <OverStats name={teamNames[1]} color={secondColor} summary={summaries[1]} />
          </div>
        </div>
      ) : (
        <p className="rounded-lg bg-panel/65 px-3 py-2 text-xs text-muted-foreground">The chart starts with the first delivery.</p>
      )}
    </section>
  );
}
