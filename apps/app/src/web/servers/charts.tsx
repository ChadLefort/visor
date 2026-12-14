import { areaY, defineChart, lineY } from '@tanstack/charts';
import type { ChartGradient, ChartGradientStop } from '@tanstack/charts';
import { crosshair } from '@tanstack/charts/crosshair';
import { Chart } from '@tanstack/charts/react';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { scaleUtc } from '@tanstack/charts/scales/time';
import { tooltip } from '@tanstack/charts/tooltip';
import type { ThermalStop, ThermalTone } from '@visor/shared/integrations/beszel-format';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { useId } from 'react';
import type { FC, ReactNode } from 'react';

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
  nowTone?: ThermalTone;
  at: readonly number[];
  series: readonly ChartSeries[];
  max: number;
  format: (value: number) => string;
  time: (at: number) => string;
  summary: string;
  thermalStops?: readonly ThermalStop[];
  headerAction?: ReactNode;
  footer?: ReactNode;
};

const HEIGHT = 220;
const TICKS = [0.1, 0.35, 0.6, 0.85];

const cssToken = (token: string) => `var(--${token})`;

const mixTokens = (prev: ThermalStop, next: ThermalStop, value: number) => {
  const span = next.at - prev.at;
  const share = span > 0 ? Math.round(((value - prev.at) / span) * 100) : 100;

  if (share <= 0) return cssToken(prev.token);

  if (share >= 100) return cssToken(next.token);

  return `color-mix(in srgb, ${cssToken(next.token)} ${share}%, ${cssToken(prev.token)})`;
};

const thermalCssColor = (value: number, stops: readonly ThermalStop[]): string => {
  const first = stops[0];
  const last = stops.at(-1);

  if (!first || !last) return 'var(--series-first)';

  if (value <= first.at) return cssToken(first.token);

  if (value >= last.at) return cssToken(last.token);

  const upper = stops.findIndex((stop) => value <= stop.at);
  const prev = stops[upper - 1];
  const next = stops[upper];

  return prev && next ? mixTokens(prev, next, value) : cssToken(last.token);
};

const rangeStops = (
  low: number,
  high: number,
  stops: readonly ThermalStop[],
  fade?: { bottom: number; top: number },
): ChartGradientStop[] => {
  const span = high - low;

  const opacityFor = (offset: number) =>
    fade ? { opacity: fade.bottom + (fade.top - fade.bottom) * offset } : {};

  const middle = stops
    .filter((stop) => stop.at > low && stop.at < high)
    .map((stop) => {
      const offset = (stop.at - low) / span;

      return { offset, color: cssToken(stop.token), ...opacityFor(offset) };
    });

  return [
    { offset: 0, color: thermalCssColor(low, stops), ...opacityFor(0) },
    ...middle,
    { offset: 1, color: thermalCssColor(high, stops), ...opacityFor(1) },
  ];
};

const verticalGradient = (id: string, stops: ChartGradientStop[]): ChartGradient => ({
  id,
  type: 'linear',
  x1: 0,
  y1: 1,
  x2: 0,
  y2: 0,
  stops,
});

const thermalPaint = (values: readonly number[], stops: readonly ThermalStop[]) => {
  const first = stops[0];
  const last = stops.at(-1);

  if (!values.length || !first || !last) return undefined;

  const low = Math.min(...values);
  const high = Math.max(...values);
  const flatOrUniform = high - low < 0.01 || high <= first.at || low >= last.at;
  const hasArea = high > 0.01;

  const gradients = [
    ...(flatOrUniform ? [] : [verticalGradient('thermal-line', rangeStops(low, high, stops))]),
    ...(hasArea
      ? [verticalGradient('thermal-area', rangeStops(0, high, stops, { bottom: 0.02, top: 0.22 }))]
      : []),
  ];

  return {
    gradients,
    stroke: flatOrUniform ? thermalCssColor(high, stops) : 'url(#thermal-line)',
    areaFill: hasArea ? 'url(#thermal-area)' : thermalCssColor(0, stops),
    areaOpacity: hasArea ? 1 : 0.14,
  };
};

const lineMarks = (
  rows: readonly Reading[],
  single: boolean,
  thermal: ReturnType<typeof thermalPaint>,
) => [
  ...(single
    ? [
        areaY(rows, {
          x: 'at',
          y: 'value',
          ...(thermal ? { fill: thermal.areaFill } : {}),
          fillOpacity: thermal ? thermal.areaOpacity : 0.1,
        }),
      ]
    : []),
  lineY(rows, {
    x: 'at',
    y: 'value',
    z: 'series',
    color: 'series',
    ...(thermal ? { stroke: thermal.stroke } : {}),
    strokeWidth: 2,
  }),
  crosshair({ x: true, y: false, marker: thermal ? { stroke: 'var(--text)' } : true }),
];

const lineScales = (
  first: number,
  end: number,
  max: number,
  format: (value: number) => string,
  time: (at: number) => string,
) => ({
  x: {
    scale: scaleUtc().domain([first, Math.max(end, first + 1)]),
    axis: {
      line: false,
      ticks: {
        values: end > first ? TICKS.map((share) => new Date(first + (end - first) * share)) : [],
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
});

const lineChart = ({ at, series, max, format, time, thermalStops }: LineChartProps) => {
  const first = at[0] ?? 0;
  const end = at.at(-1) ?? first;

  const rows: Reading[] = series.flatMap((item) =>
    item.values.map((value, index) => ({
      at: new Date(at[index] ?? first),
      value: Math.min(max, Math.max(0, value)),
      series: item.name,
    })),
  );

  const clamped = series[0]?.values.map((value) => Math.min(max, Math.max(0, value)));

  const thermal =
    thermalStops && series.length === 1 && clamped
      ? thermalPaint(clamped, thermalStops)
      : undefined;

  return defineChart({
    ...(thermal?.gradients.length ? { gradients: thermal.gradients } : {}),
    marks: lineMarks(rows, series.length === 1, thermal),
    scales: lineScales(first, end, max, format, time),
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
    tooltip: {
      use: tooltip,
      content: (points) => ({
        title: time(points[0] ? points[0].xValue.getTime() : first),
        rows: points.map((point) => ({
          label: series.length > 1 ? point.groupLabel : '',
          value: format(Number(point.yValue)),
          color: thermalStops ? thermalCssColor(Number(point.yValue), thermalStops) : point.color,
        })),
      }),
    },
  });
};

export const LineChart: FC<LineChartProps> = (props) => {
  const { title, now, nowTone, series, format, summary, headerAction, footer } = props;
  const heading = useId();

  return (
    <section className="server-chart" aria-labelledby={heading}>
      <header className="server-chart-header">
        <h2 id={heading}>{title}</h2>
        {now && (
          <span className="server-chart-now" data-tone={nowTone}>
            {now}
          </span>
        )}
        {series.length > 1 && (
          <ul className="server-legend" aria-label={`${title} series`}>
            {series.map((item) => (
              <li key={item.name} data-tone={item.tone}>
                {item.name} {format(item.values.at(-1) ?? 0)}
              </li>
            ))}
          </ul>
        )}
        {headerAction}
      </header>
      <Chart
        definition={lineChart(props)}
        className="server-plot"
        height={HEIGHT}
        initialWidth={640}
        ariaLabel={summary}
      />
      {footer}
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
