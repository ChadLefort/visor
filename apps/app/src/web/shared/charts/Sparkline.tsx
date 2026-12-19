import { areaY, defineChart, lineY } from '@tanstack/charts';
import { Chart } from '@tanstack/charts/react';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import type { CSSProperties, FC } from 'react';

import './assets/charts.css';

type SparklineProps = {
  values: readonly number[];
  label: string;
  max: number;
  height: number;
  className: string;
  style?: CSSProperties;
};

const sparkChart = (values: readonly number[], max: number) => {
  const rows = values.map((value, index) => ({ index, value: Math.min(max, Math.max(0, value)) }));

  return defineChart({
    marks: [
      areaY(rows, { x: 'index', y: 'value', fillOpacity: 0.1 }),
      lineY(rows, { x: 'index', y: 'value', strokeWidth: 2 }),
    ],
    scales: {
      x: { scale: scaleLinear().domain([0, Math.max(1, rows.length - 1)]) },
      y: { scale: scaleLinear().domain([0, max || 1]) },
    },
    guides: false,
    margin: 0,
    focus: false,
  });
};

export const Sparkline: FC<SparklineProps> = ({ values, label, max, height, className, style }) => (
  <Chart
    definition={sparkChart(values, max)}
    className={`chart-theme ${className}`}
    style={style}
    height={height}
    initialWidth={320}
    ariaLabel={label}
  />
);
