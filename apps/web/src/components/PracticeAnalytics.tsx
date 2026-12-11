import { Card } from '@/components/ui/card';
import { LabelHint } from '@/components/Common';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  difficultyBreakdown,
  difficultySuccessRates,
} from '@/activityAnalytics';
import type { Attempt, Difficulty } from '@/types';
import { usePracticeGoals } from '@/api/queries';
import { formatDate, formatDateTime } from '@/utils';

const breakdownColor = (name: string) =>
  difficultyColor[name as Difficulty] ?? 'var(--chart-secondary)';

const difficultyOrder: Difficulty[] = ['Easy', 'Medium', 'Hard'];
const difficultyColor: Record<Difficulty, string> = {
  Easy: 'var(--chart-easy)',
  Medium: 'var(--chart-medium)',
  Hard: 'var(--chart-hard)',
};

type TimedPoint = {
  name: string;
  difficulty: Difficulty;
  minutes: number;
  solved: boolean;
  at: number;
  /** Position in date order, so same-day attempts sit side by side. */
  index: number;
};

function TimedTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload: TimedPoint }[];
}) {
  const point = active ? payload?.[0]?.payload : undefined;
  if (!point) return null;
  return (
    <Card className="gap-1 p-3 text-sm">
      <span className="flex items-center gap-2 font-semibold">
        <span
          aria-hidden="true"
          className="size-2 rounded-full"
          style={{ background: difficultyColor[point.difficulty] }}
        />
        {point.name}
      </span>
      <span className="text-muted-foreground">
        {point.difficulty} · {point.minutes} min · {formatDateTime(point.at)}
      </span>
    </Card>
  );
}

/** The difficulty colours, Easy to Hard: in a row, or stacked beside a chart. */
function DifficultyKey({ vertical = false }: { vertical?: boolean }) {
  return (
    <ul
      className={
        vertical
          ? 'grid content-center gap-2 text-sm text-muted-foreground'
          : 'flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground'
      }
    >
      {difficultyOrder.map((difficulty) => (
        <li key={difficulty} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2.5 rounded-full"
            style={{ background: difficultyColor[difficulty] }}
          />
          {difficulty}
        </li>
      ))}
    </ul>
  );
}
export function PracticeAnalytics({ attempts }: { attempts: Attempt[] }) {
  const [goals, setGoals] = useState(true);
  // Slices run Easy, Medium, Hard, the same order as the key beside them.
  const breakdown = [...difficultyBreakdown(attempts)].sort(
    (a, b) =>
      difficultyOrder.indexOf(a.name as Difficulty) -
      difficultyOrder.indexOf(b.name as Difficulty),
  );
  const practiceGoals = usePracticeGoals();
  const successRates = difficultySuccessRates(attempts, practiceGoals);
  // Each difficulty's share of the attempts, as the chart shows it.
  const totalAttempts = successRates.reduce((sum, item) => sum + item.count, 0);
  const points: TimedPoint[] = attempts
    .filter((a) => a.minutes !== null && a.difficulty)
    .map((a) => ({
      name: a.problem,
      difficulty: a.difficulty!,
      minutes: a.minutes!,
      solved: a.outcome === 'solved',
      at: Date.parse(a.attemptedAt),
    }))
    .sort((a, b) => a.at - b.at)
    .map((point, index) => ({ ...point, index }));
  // One even step per attempt rather than a time scale: attempts logged on the
  // same day (including bulk-migrated history) would otherwise overlap.
  const attemptAxis = {
    type: 'number' as const,
    dataKey: 'index',
    name: 'Attempt',
    domain: ['dataMin', 'dataMax'] as [string, string],
    allowDecimals: false,
    padding: { left: 16, right: 16 },
    tickFormatter: (value: number) =>
      points[value] ? formatDate(points[value].at) : '',
    tick: { fill: 'var(--text-muted)', fontSize: 12 },
    stroke: 'var(--border-strong)',
  };
  const minutesAxis = {
    type: 'number' as const,
    dataKey: 'minutes',
    name: 'Time',
    unit: ' min',
    domain: [0, 'auto'] as [number, string],
    tick: { fill: 'var(--text-muted)', fontSize: 12 },
    stroke: 'var(--border-strong)',
  };
  return (
    <section aria-label="Practice charts">
      <div className="grid gap-6">
        <div className="grid gap-6 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]">
          <Card
            role="region"
            aria-label="Difficulty breakdown"
            className="gap-3 p-4"
          >
            <h3 className="text-base font-semibold">Difficulty Breakdown</h3>
            {breakdown.length ? (
              <>
                <div className="mt-3 flex h-72 w-full min-w-0 items-stretch gap-6 max-[56rem]:h-56">
                  <div className="min-w-0 flex-1" aria-hidden="true">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart accessibilityLayer={false}>
                        <Pie
                          isAnimationActive={false}
                          data={breakdown}
                          dataKey="value"
                          nameKey="name"
                          innerRadius="45%"
                          outerRadius="75%"
                          stroke="var(--surface)"
                          strokeWidth={2}
                        >
                          {breakdown.map((item) => (
                            <Cell
                              key={item.name}
                              fill={breakdownColor(item.name)}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <DifficultyKey vertical />
                </div>
                <Table className="table-fixed tabular-nums">
                  <caption className="sr-only">
                    Success: solved within the practice goal.
                  </caption>
                  <colgroup>
                    <col className="w-28" />
                    {successRates.map(({ difficulty }) => (
                      <col key={difficulty} />
                    ))}
                  </colgroup>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead>
                        <span className="sr-only">Measure</span>
                      </TableHead>
                      {successRates.map(({ difficulty }) => (
                        <TableHead key={difficulty} scope="col">
                          {difficulty}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow className="hover:bg-transparent">
                      <TableHead scope="row">Count</TableHead>
                      {successRates.map(({ difficulty, count }) => (
                        <TableCell key={difficulty}>{count}</TableCell>
                      ))}
                    </TableRow>
                    <TableRow className="hover:bg-transparent">
                      <TableHead scope="row">Proportion</TableHead>
                      {successRates.map(({ difficulty, count }) => (
                        <TableCell key={difficulty}>
                          {totalAttempts
                            ? `${Math.round((count / totalAttempts) * 100)}%`
                            : '—'}
                        </TableCell>
                      ))}
                    </TableRow>
                    <TableRow className="hover:bg-transparent">
                      <TableHead scope="row">Success rate</TableHead>
                      {successRates.map(({ difficulty, count, successes }) => (
                        <TableCell key={difficulty}>
                          {count
                            ? `${Math.round((successes / count) * 100)}%`
                            : '—'}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableBody>
                </Table>
              </>
            ) : (
              <p>No attempts match these filters.</p>
            )}
          </Card>
          <Card
            role="region"
            aria-label="Time by difficulty"
            className="gap-3 p-4"
          >
            <h3 className="text-base font-semibold">Time by Difficulty</h3>
            <Label className="font-normal">
              <Checkbox
                checked={goals}
                onCheckedChange={(checked) => setGoals(checked)}
              />
              Show practice goals{' '}
              <LabelHint>
                {practiceGoals.Easy} / {practiceGoals.Medium} /{' '}
                {practiceGoals.Hard} minutes
              </LabelHint>
            </Label>
            {points.length ? (
              <>
                <div className="mt-3 grid flex-1 grid-rows-[auto_1fr] gap-2">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <DifficultyKey />
                    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
                      <span
                        aria-hidden="true"
                        className="size-2.5 rounded-full border-2 border-muted-foreground"
                      />
                      Not solved
                    </span>
                  </div>
                  <div
                    className="h-full min-h-72 w-full min-w-0 max-[56rem]:min-h-56"
                    aria-hidden="true"
                  >
                    <ResponsiveContainer width="100%" height="100%">
                      <ScatterChart
                        accessibilityLayer={false}
                        margin={{ top: 12, right: 24, bottom: 4, left: 0 }}
                      >
                        <CartesianGrid
                          stroke="var(--border)"
                          vertical={false}
                        />
                        <XAxis {...attemptAxis} />
                        <YAxis {...minutesAxis} />
                        <Tooltip
                          cursor={{ strokeDasharray: '3 3' }}
                          content={TimedTooltip}
                        />
                        {goals
                          ? difficultyOrder.map((difficulty) => (
                              <ReferenceLine
                                key={difficulty}
                                y={practiceGoals[difficulty]}
                                stroke={difficultyColor[difficulty]}
                                strokeOpacity={0.55}
                                strokeDasharray="4 4"
                                label={{
                                  value: `${difficulty} goal`,
                                  position: 'insideTopRight',
                                  fill: difficultyColor[difficulty],
                                  fontSize: 12,
                                }}
                                ifOverflow="extendDomain"
                              />
                            ))
                          : null}
                        {/* One series with per-point cells: multiple <Scatter>
                            series without distinct dataKeys collide in
                            Recharts' item tooltip lookup. Solved attempts are
                            filled; unsolved ones hollow, so only filled dots
                            under a goal line count as successes. */}
                        <Scatter
                          name="Attempts"
                          isAnimationActive={false}
                          data={points}
                        >
                          {points.map((point) => (
                            <Cell
                              key={point.index}
                              fill={
                                point.solved
                                  ? difficultyColor[point.difficulty]
                                  : 'var(--surface)'
                              }
                              stroke={
                                point.solved
                                  ? undefined
                                  : difficultyColor[point.difficulty]
                              }
                              strokeWidth={point.solved ? undefined : 2}
                            />
                          ))}
                        </Scatter>
                      </ScatterChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <p className="sr-only">
                  {points.length} attempts with recorded times. Lowest:{' '}
                  {Math.min(...points.map((p) => p.minutes))} min; highest:{' '}
                  {Math.max(...points.map((p) => p.minutes))} min. Individual
                  times appear in the table.
                </p>
              </>
            ) : (
              <p>No timed attempts match these filters.</p>
            )}
          </Card>
        </div>
      </div>
    </section>
  );
}
