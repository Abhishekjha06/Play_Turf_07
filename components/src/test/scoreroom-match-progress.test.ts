import { describe, expect, it } from 'vitest';
import { buildMatchProgress, chaseMetrics, formatOvers } from '@/scoreroom/match-progress';

type ProgressDelivery = Parameters<typeof buildMatchProgress>[0][number];
const delivery = (sequence: number, values: Partial<ProgressDelivery> = {}): ProgressDelivery => ({
  id: String(sequence), active: true, innings: 1, sequence, legal: true,
  kind: 'run', total_runs: 1, bat_runs: 1, ...values,
});

describe('ScoreRoom match progression', () => {
  it('counts extras without advancing the legal ball and marks wickets at their confirmed score', () => {
    const firstFive = Array.from({ length: 5 }, (_, index) => delivery(index + 1));
    const [first, second] = buildMatchProgress([
      delivery(11, { innings: 2, kind: 'wide', legal: false, total_runs: 1, bat_runs: 0 }),
      delivery(8, { kind: 'wide', legal: false, total_runs: 2, bat_runs: 0 }),
      ...firstFive,
      delivery(6, { kind: 'no_ball', legal: false, total_runs: 5, bat_runs: 4 }),
      delivery(7, { kind: 'wicket', total_runs: 0, bat_runs: 0 }),
      delivery(9, { kind: 'wicket', active: false, total_runs: 0, bat_runs: 0 }),
      delivery(10),
    ]);
    expect(first.overs).toEqual([
      { over: 1, runs: 10, legalBalls: 6, wickets: 1, extras: 1, fours: 1, sixes: 0, totalRuns: 10, totalWickets: 1 },
      { over: 2, runs: 3, legalBalls: 1, wickets: 0, extras: 2, fours: 0, sixes: 0, totalRuns: 13, totalWickets: 1 },
    ]);
    expect(first.points.slice(5)).toEqual([
      { id: '6', legalBalls: 5, runs: 10, wicket: false },
      { id: '7', legalBalls: 6, runs: 10, wicket: true },
      { id: '8', legalBalls: 6, runs: 12, wicket: false },
      { id: '10', legalBalls: 7, runs: 13, wicket: false },
    ]);
    expect(second.points).toEqual([{ id: '11', legalBalls: 0, runs: 1, wicket: false }]);
    expect(formatOvers(first.legalBalls)).toBe('1.1');
  });

  it('calculates the chase from remaining legal balls and omits undefined run rates', () => {
    const live = { innings: 2, target: 71, runs: 40, legal_balls: 20, max_overs: 6, status: 'live' as const };
    expect(chaseMetrics(live)).toEqual({ ballsLeft: 16, target: 71, runsNeeded: 31, requiredRate: '11.63' });
    expect(chaseMetrics({ ...live, legal_balls: 36 }).requiredRate).toBeNull();
    expect(chaseMetrics({ ...live, runs: 71 }).runsNeeded).toBe(0);
    expect(chaseMetrics({ ...live, status: 'finished' }).requiredRate).toBeNull();
    expect(chaseMetrics({ ...live, innings: 1, target: null }).target).toBeNull();
  });
});
