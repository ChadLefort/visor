import { defineChart, lineY } from '@tanstack/charts';
import { barY } from '@tanstack/charts/bar';
import { crosshair } from '@tanstack/charts/crosshair';
import { Chart } from '@tanstack/charts/react';
import { scaleBand } from '@tanstack/charts/scales/band';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { stack } from '@tanstack/charts/stack';
import { tooltip } from '@tanstack/charts/tooltip';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { CssVars } from '@visor/shared/appearance/css-vars';
import { Bone, TextBone } from '@visor/ui/feedback/Skeleton';
import { useId } from 'react';
import type { FC } from 'react';

import '~/web/shared/charts/assets/charts.css';

import { dayLabel } from './format';

type DailySeries = { name: string; tone: string; values: readonly number[] };

type Row = { day: string; value: number; series: string };

const HEIGHT = 220;

const AXIS_TICKS = 5;

const seriesVars = (series: readonly DailySeries[]): CssVars =>
  Object.fromEntries(series.map((item, index) => [`--ts-chart-${index + 1}`, item.tone]));

const rowsOf = (days: readonly string[], series: readonly DailySeries[]): Row[] =>
  series.flatMap((item) =>
    days.map((day, index) => ({ day, value: item.values[index] ?? 0, series: item.name })),
  );

const dayTicks = (days: readonly string[]) => {
  const step = Math.max(1, Math.round((days.length - 1) / (AXIS_TICKS - 1)));
  const last = days.length - 1;

  return days.filter(
    (_, index) => index === last || (index % step === 0 && last - index >= step / 2),
  );
};

const niceCeiling = (value: number) => {
  if (value <= 0) return 1;

  const power = 10 ** Math.floor(Math.log10(value));

  return ([1, 2, 4, 5, 10].find((step) => step * power >= value) ?? 10) * power;
};

const peakOf = (days: readonly string[], series: readonly DailySeries[], stacked: boolean) =>
  Math.max(
    0,
    ...days.map((_, index) => {
      const values = series.map((item) => item.values[index] ?? 0);

      return stacked ? values.reduce((total, value) => total + value, 0) : Math.max(0, ...values);
    }),
  );

type DailyChartProps = {
  title: string;
  summary: string;
  days: readonly string[];
  series: readonly DailySeries[];
  format: (value: number) => string;
  look: 'bars' | 'lines';
  height?: number;
};

const dailyChart = ({ days, series, format, look }: DailyChartProps) => {
  const rows = rowsOf(days, series);
  const max = niceCeiling(peakOf(days, series, look === 'bars'));

  return defineChart({
    marks:
      look === 'bars'
        ? [
            barY(rows, {
              x: 'day',
              y: 'value',
              color: 'series',
              layout: stack({ order: 'input' }),
              inset: 1,
              radius: 2,
            }),
          ]
        : [
            lineY(rows, { x: 'day', y: 'value', z: 'series', color: 'series', strokeWidth: 2 }),
            crosshair({ x: true, y: false, marker: true }),
          ],
    scales: {
      x: {
        scale: scaleBand().domain(days).padding(0.2),
        axis: { line: false, ticks: { values: dayTicks(days), size: 0, format: dayLabel } },
      },
      y: {
        scale: scaleLinear().domain([0, max]),
        grid: true,
        axis: { line: false, ticks: { values: [0, max / 2, max], size: 0, format } },
      },
    },
    focus: 'group-x',
    maxFocusDistance: Number.POSITIVE_INFINITY,
    tooltip: {
      use: tooltip,
      content: (points) => ({
        title: dayLabel(String(points[0]?.xValue ?? '')),
        rows: points.map((point) => ({
          label: point.groupLabel,
          value: format(point.datum.value),
          color: point.color,
        })),
      }),
    },
  });
};

export const DailyChart: FC<DailyChartProps> = (props) => {
  const { title, summary, series, height = HEIGHT } = props;
  const heading = useId();

  return (
    <section className="usage-chart" aria-labelledby={heading} style={cssVars(seriesVars(series))}>
      <header className="usage-chart-header">
        <h2 id={heading}>{title}</h2>
        {series.length > 1 && (
          <ul className="usage-legend" aria-label={`${title} series`}>
            {series.map((item) => (
              <li key={item.name} style={cssVars({ '--tone': item.tone })}>
                {item.name}
              </li>
            ))}
          </ul>
        )}
      </header>
      <Chart
        definition={dailyChart(props)}
        className="usage-plot chart-theme"
        height={height}
        initialWidth={960}
        ariaLabel={summary}
      />
    </section>
  );
};

export const DailyChartSkeleton: FC<{ title: string; height?: number }> = ({
  title,
  height = HEIGHT,
}) => (
  <section className="usage-chart" aria-hidden="true">
    <header className="usage-chart-header">
      <h2>{title}</h2>
      <ul className="usage-legend">
        <li>
          <TextBone text="Provider" />
        </li>
      </ul>
    </header>
    <div className="usage-plot">
      <Bone height={height} className="bone-box" />
    </div>
  </section>
);
