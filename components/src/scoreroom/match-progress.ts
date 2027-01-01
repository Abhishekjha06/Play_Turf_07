import type { Delivery, Room } from './api';

type ProgressDelivery = Pick<Delivery, 'id' | 'active' | 'innings' | 'sequence' | 'legal' | 'kind' | 'total_runs' | 'bat_runs'>;

export type ProgressPoint = {
  id: string;
  legalBalls: number;
  runs: number;
  wicket: boolean;
};

export type OverSummary = {
  over: number;
  legalBalls: number;
  runs: number;
  wickets: number;
  extras: number;
  fours: number;
  sixes: number;
  totalRuns: number;
  totalWickets: number;
};

export type InningsProgress = {
  points: ProgressPoint[];
  overs: OverSummary[];
  legalBalls: number;
  runs: number;
  wickets: number;
};

export function buildMatchProgress(deliveries: readonly ProgressDelivery[]): [InningsProgress, InningsProgress] {
  const innings = (): InningsProgress => ({ points: [], overs: [], legalBalls: 0, runs: 0, wickets: 0 });
  const series: [InningsProgress, InningsProgress] = [innings(), innings()];
  const active = deliveries.filter((delivery) => delivery.active).sort((a, b) => a.sequence - b.sequence);

  for (const delivery of active) {
    const current = series[delivery.innings - 1];
    if (!current) continue;
    const overIndex = Math.floor(current.legalBalls / 6);
    const over = current.overs[overIndex] ??= {
      over: overIndex + 1, runs: 0, legalBalls: 0, wickets: 0, extras: 0, fours: 0, sixes: 0, totalRuns: 0, totalWickets: 0,
    };
    const wicket = delivery.kind === 'wicket';
    current.legalBalls += Number(delivery.legal);
    current.runs += delivery.total_runs;
    current.wickets += Number(wicket);
    over.legalBalls += Number(delivery.legal);
    over.runs += delivery.total_runs;
    over.wickets += Number(wicket);
    over.extras += delivery.total_runs - delivery.bat_runs;
    over.fours += Number(delivery.bat_runs === 4);
    over.sixes += Number(delivery.bat_runs === 6);
    over.totalRuns = current.runs;
    over.totalWickets = current.wickets;
    current.points.push({ id: delivery.id, legalBalls: current.legalBalls, runs: current.runs, wicket });
  }

  return series;
}

export function formatOvers(legalBalls: number) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function chaseMetrics(room: Pick<Room, 'innings' | 'target' | 'runs' | 'legal_balls' | 'max_overs' | 'status'>) {
  const ballsLeft = Math.max(0, room.max_overs * 6 - room.legal_balls);
  const target = room.innings === 2 ? room.target : null;
  const runsNeeded = target === null ? null : Math.max(0, target - room.runs);
  const inProgress = room.status === 'live' || room.status === 'paused';
  const requiredRate = inProgress && runsNeeded !== null && runsNeeded > 0 && ballsLeft > 0
    ? (runsNeeded * 6 / ballsLeft).toFixed(2)
    : null;
  return { ballsLeft, target, runsNeeded, requiredRate };
}
