import { areaY, defineChart, lineY } from '@tanstack/charts';
import { crosshair } from '@tanstack/charts/crosshair';
import { Chart } from '@tanstack/charts/react';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { scaleUtc } from '@tanstack/charts/scales/time';
import { tooltip } from '@tanstack/charts/tooltip';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useId } from 'react';
import type { FC } from 'react';

type Reading = { at: Date; value: number; series: string };

type SparklineProps = { values: readonly number[]; label: string };

const sparkChart = (values: readonly number[]) => {
  const rows = values.map((value, index) => ({ index, value: Math.min(100, Math.max(0, value)) }));

  return defineChart({
    marks: [
      areaY(rows, { x: 'index', y: 'value', fillOpacity: 0.1 }),
      lineY(rows, { x: 'index', y: 'value', strokeWidth: 2 }),
    ],
    scales: {
      x: { scale: scaleLinear().domain([0, Math.max(1, rows.length - 1)]) },
      y: { scale: scaleLinear().domain([0, 100]) },
    },
    guides: false,
    margin: 0,
    focus: false,
  });
};

export const Sparkline: FC<SparklineProps> = ({ values, label }) => (
  <Chart
    definition={sparkChart(values)}
    className="server-spark"
    height={48}
    initialWidth={320}
    ariaLabel={label}
  />
);

export type ChartTone = 'first' | 'second' | 'third' | 'fourth' | 'fifth';

type ChartSeries = {
  name: string;
  tone: ChartTone;
  values: readonly number[];
};

type LineChartProps = {
  title: string;
  now?: string;
  at: readonly number[];
  series: readonly ChartSeries[];
  max: number;
  format: (value: number) => string;
  time: (at: number) => string;
  summary: string;
};

const HEIGHT = 220;
const TICKS = [0.1, 0.35, 0.6, 0.85];

const lineChart = ({ at, series, max, format, time }: LineChartProps) => {
  const first = at[0] ?? 0;
  const end = at.at(-1) ?? first;

  const rows: Reading[] = series.flatMap((item) =>
    item.values.map((value, index) => ({
      at: new Date(at[index] ?? first),
      value: Math.min(max, Math.max(0, value)),
      series: item.name,
    })),
  );

  return defineChart({
    marks: [
      ...(series.length === 1 ? [areaY(rows, { x: 'at', y: 'value', fillOpacity: 0.1 })] : []),
      lineY(rows, { x: 'at', y: 'value', z: 'series', color: 'series', strokeWidth: 2 }),
      crosshair({ x: true, y: false, marker: true }),
    ],
    scales: {
      x: {
        scale: scaleUtc().domain([first, Math.max(end, first + 1)]),
        axis: {
          line: false,
          ticks: {
            values:
              end > first ? TICKS.map((share) => new Date(first + (end - first) * share)) : [],
            size: 0,
            format: (value: Date) => time(value.getTime()),
          },
        },
      },
      y: {
        scale: scaleLinear().domain([0, max || 1]),
        grid: true,
        axis: { line: false, ticks: { values: [0, max / 2, max], size: 0, format } },
      },
    },
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
    tooltip: {
      use: tooltip,
      content: (points) => ({
        title: time(points[0] ? points[0].xValue.getTime() : first),
        rows: points.map((point) => ({
          label: series.length > 1 ? point.groupLabel : '',
          value: format(Number(point.yValue)),
          color: point.color,
        })),
      }),
    },
  });
};

export const LineChart: FC<LineChartProps> = (props) => {
  const { title, now, series, format, summary } = props;
  const heading = useId();

  return (
    <section className="server-chart" aria-labelledby={heading}>
      <header className="server-chart-header">
        <h2 id={heading}>{title}</h2>
        {now && <span className="server-chart-now">{now}</span>}
        {series.length > 1 && (
          <ul className="server-legend" aria-label={`${title} series`}>
            {series.map((item) => (
              <li key={item.name} data-tone={item.tone}>
                {item.name} {format(item.values.at(-1) ?? 0)}
              </li>
            ))}
          </ul>
        )}
      </header>
      <Chart
        definition={lineChart(props)}
        className="server-plot"
        height={HEIGHT}
        initialWidth={640}
        ariaLabel={summary}
      />
    </section>
  );
};

type ChartSkeletonProps = { title: string; legend?: number };

export const ChartSkeleton: FC<ChartSkeletonProps> = ({ title, legend }) => (
  <section className="server-chart">
    <header className="server-chart-header">
      <h2>{title}</h2>
      {legend ? <Bone width={legend} className="server-legend-bone" /> : <Bone width={60} />}
    </header>
    <div className="server-plot">
      <Bone height={HEIGHT} className="bone-box" />
    </div>
  </section>
);
