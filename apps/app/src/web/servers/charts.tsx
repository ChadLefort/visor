import { areaY, defineChart, lineY } from '@tanstack/charts';
import { crosshair } from '@tanstack/charts/crosshair';
import { Chart } from '@tanstack/charts/react';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { scaleUtc } from '@tanstack/charts/scales/time';
import { tooltip } from '@tanstack/charts/tooltip';
import { formatPercent, meterTone } from '@visor/shared/integrations/beszel-format';
import { Bone } from '@visor/ui/Skeleton';
import { type FC, useId } from 'react';
import { Label, Meter } from 'react-aria-components';

type ServerMeterProps = { label: string; percent: number; detail?: string };

/** A reading out of 100, yellow from 80% and red from 90%, with what it counts beneath. */
export const ServerMeter: FC<ServerMeterProps> = ({ label, percent, detail }) => (
  <Meter
    className="server-meter"
    value={Math.min(100, Math.max(0, percent))}
    valueLabel={detail ? `${formatPercent(percent)}, ${detail}` : formatPercent(percent)}
    data-tone={meterTone(percent)}
  >
    <Label className="server-meter-label">{label}</Label>
    <span className="server-meter-track" aria-hidden="true">
      <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </span>
    <span className="server-meter-value" aria-hidden="true">
      {formatPercent(percent)}
    </span>
    {detail && (
      <span className="server-meter-detail" aria-hidden="true">
        {detail}
      </span>
    )}
  </Meter>
);

/** A meter while its reading loads: its fixed name, with bones for the bar, the value and the detail. */
export const ServerMeterSkeleton: FC<{ label: string; detail?: boolean }> = ({ label, detail }) => (
  <span className="server-meter">
    <span className="server-meter-label">{label}</span>
    <Bone height={8} className="server-meter-track" />
    <span className="server-meter-value">
      <Bone width={32} />
    </span>
    {detail && (
      <span className="server-meter-detail">
        <Bone width={80} />
      </span>
    )}
  </span>
);

type Reading = { at: Date; value: number; series: string };

type SparklineProps = { values: readonly number[]; label: string };

// A spark's readings in order, 0 to 100%.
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

/** CPU over the range, 0 to 100%, as a thin line over a faint wash. */
export const Sparkline: FC<SparklineProps> = ({ values, label }) => (
  <Chart
    definition={sparkChart(values)}
    className="server-spark"
    height={48}
    initialWidth={320}
    ariaLabel={label}
  />
);

export type ChartSeries = {
  name: string;
  /** Which of the two series colors it wears; the first is the only one a single series needs. */
  tone: 'first' | 'second';
  values: readonly number[];
};

type LineChartProps = {
  title: string;
  /** The reading now, beside the title, for a single series. */
  now?: string;
  at: readonly number[];
  series: readonly ChartSeries[];
  max: number;
  format: (value: number) => string;
  /** Times along the bottom, as the range wants them. */
  time: (at: number) => string;
  /** What the chart says, for screen readers. */
  summary: string;
};

const HEIGHT = 190;
// Where the times along the bottom fall, as shares of the range.
const TICKS = [0.1, 0.35, 0.6, 0.85];

/**
 * The lines over the range, one axis from 0 to `max` with a grid at the top, middle and bottom; a
 * single series gets a wash. Hover or focus shows a crosshair and each series' reading there.
 */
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
        title: time(points[0] ? (points[0].xValue as Date).getTime() : first),
        rows: points.map((point) => ({
          label: series.length > 1 ? point.groupLabel : '',
          value: format(Number(point.yValue)),
          color: point.color,
        })),
      }),
    },
  });
};

/**
 * A chart over the range: one axis from 0 to `max`, a legend for two series, and a crosshair with
 * each series' reading under the pointer.
 */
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

/**
 * A chart while its readings load: its fixed title, a bone for the reading or for a legend about
 * `legend` wide, which wraps under the title where the real one would, and the plot's box.
 */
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
