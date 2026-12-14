import { formatBytes } from '@visor/shared/bytes';
import { FRAME_COPY } from '@visor/shared/frame/frame-copy';
import type { FrameServer } from '@visor/shared/frame/frame-servers';
import {
  cpuDetail,
  formatPercent,
  formatRate,
  formatTemperature,
  formatUsage,
  niceBytes,
  SERVER_TEMP_STOPS,
  statusText,
  summarizeTemperatures,
  swapMeter,
  temperatureCeiling,
  temperatureTone,
} from '@visor/shared/integrations/beszel-format';
import type { ThermalTone, ThermalZone } from '@visor/shared/integrations/beszel-format';
import { useId } from 'react';
import type { ReactNode } from 'react';

import { GradientDefs } from '../cards/GradientDefs';
import { thresholdGradient } from '../cards/graph';
import { DetailHeader } from '../home/DetailHeader';
import { clock } from '../time/format';
import { serverFoot } from './foot';
import { Meter } from './Meter';
import { useServers } from './useServers';

import './servers.css';

type Series = { name: string; tone: 'first' | 'second'; values: readonly number[] };

const WIDTH = 600;
const HEIGHT = 200;

const yFor = (value: number, max: number) =>
  HEIGHT - (Math.min(max, Math.max(0, value)) / (max || 1)) * (HEIGHT - 2);

const line = (values: readonly number[], max: number) => {
  const step = values.length > 1 ? WIDTH / (values.length - 1) : 0;

  return values
    .map((value, index) => `${Math.round(index * step)},${Math.round(yFor(value, max))}`)
    .join(' ');
};

const area = (values: readonly number[], max: number) =>
  values.length > 1 ? `${line(values, max)} ${WIDTH},${HEIGHT} 0,${HEIGHT}` : '';

// The two series' colors, which the theme works out (theme/derived.ts).
const SERIES = { first: 'var(--series-first)', second: 'var(--series-second)' } as const;

const THERMAL_FILLS: Record<ThermalTone, string> = {
  normal: 'var(--series-first)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
};

const ThermalZones = ({ zones }: { zones: readonly ThermalZone[] }) => (
  <div className="sv-zones" role="group" aria-label="Thermal zones">
    {zones.slice(0, 6).map((zone) => {
      const tone = temperatureTone(zone.peak);
      const width = Math.min(100, Math.max(0, zone.peak));

      return (
        <div key={zone.name} className="sv-zone" data-tone={tone}>
          <div className="sv-zone-head">
            <span className="sv-zone-name">{zone.name}</span>
            <span className="sv-zone-value mono">{formatTemperature(zone.peak)}</span>
          </div>
          <span className="sv-zone-track" aria-hidden="true">
            <span style={{ width: `${width}%`, background: THERMAL_FILLS[tone] }} />
          </span>
          {zone.detail && <span className="sv-zone-detail">{zone.detail}</span>}
        </div>
      );
    })}
  </div>
);

const PlotSvg = ({
  series,
  max,
  thermal,
}: {
  series: readonly Series[];
  max: number;
  thermal?: boolean | undefined;
}) => {
  const gradId = useId();

  const gradient = thermal
    ? thresholdGradient(SERVER_TEMP_STOPS, (value) => HEIGHT - (value / (max || 1)) * (HEIGHT - 2))
    : undefined;

  const thermalPaint = gradient ? `url(#${gradId})` : undefined;

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
      {gradient && <GradientDefs id={gradId} gradient={gradient} />}
      {[1, HEIGHT / 2, HEIGHT - 1].map((y) => (
        <line key={y} x1="0" y1={y} x2={WIDTH} y2={y} style={{ stroke: 'var(--border-subtle)' }} />
      ))}
      {thermalPaint && series[0] && series[0].values.length > 1 && (
        <polygon points={area(series[0].values, max)} fill={thermalPaint} fillOpacity={0.18} />
      )}
      {series.map((item) => (
        <polyline
          key={item.name}
          points={line(item.values, max)}
          fill="none"
          strokeWidth={2.5}
          style={{ stroke: thermalPaint ?? SERIES[item.tone] }}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
};

const ChartPlot = ({
  at,
  series,
  max,
  format,
  thermal,
}: {
  at: readonly number[];
  series: readonly Series[];
  max: number;
  format: (value: number) => string;
  thermal?: boolean | undefined;
}) => {
  const first = at[0];
  const last = at.at(-1);

  return (
    <div className="sv-chart-main">
      <div className="sv-plot">
        <span className="sv-axis">
          <span>{format(max)}</span>
          <span>{format(max / 2)}</span>
          <span>0</span>
        </span>
        <PlotSvg series={series} max={max} thermal={thermal} />
      </div>
      {first !== undefined && last !== undefined && (
        <span className="sv-times">
          <span>{clock.format(first)}</span>
          <span>{clock.format(last)}</span>
        </span>
      )}
    </div>
  );
};

const Chart = ({
  title,
  now,
  nowTone,
  at,
  series,
  max,
  format,
  thermal,
  side,
}: {
  title: string;
  now?: string | undefined;
  nowTone?: ThermalTone | undefined;
  at: readonly number[];
  series: readonly Series[];
  max: number;
  format: (value: number) => string;
  thermal?: boolean | undefined;
  side?: ReactNode;
}) => {
  const plot = <ChartPlot at={at} series={series} max={max} format={format} thermal={thermal} />;

  return (
    <section className="card sv-chart" aria-label={title}>
      <div className="sv-head">
        <h2 className="card-title">{title}</h2>
        {now && (
          <span className="sv-chart-now" data-tone={nowTone}>
            {now}
          </span>
        )}
        {series.length > 1 && (
          <span className="sv-legend">
            {series.map((item) => (
              <span key={item.name}>
                <span className="sv-dot" style={{ background: SERIES[item.tone] }} /> {item.name}{' '}
                {format(item.values.at(-1) ?? 0)}
              </span>
            ))}
          </span>
        )}
      </div>
      {side ? (
        <div className="sv-chart-split">
          {plot}
          {side}
        </div>
      ) : (
        plot
      )}
    </section>
  );
};

const Now = ({ system }: { system: FrameServer }) => {
  const swap = swapMeter(system);

  return (
    <section className="card sv-now" aria-label="Now">
      <h2 className="card-title">Now</h2>
      <span className="sv-meters">
        <Meter label="CPU" percent={system.cpu} detail={cpuDetail(system)} />
        <Meter
          label="Memory"
          percent={system.memoryPercent}
          detail={system.memory && formatUsage(system.memory)}
        />
        <Meter
          label="Disk"
          percent={system.diskPercent}
          detail={system.disk && formatUsage(system.disk)}
        />
        {swap && <Meter label="Swap" {...swap} />}
      </span>
      <span className="sv-foot">{serverFoot(system)}</span>
    </section>
  );
};

const Charts = ({ system }: { system: FrameServer }) => {
  const { history } = system;
  const tempValues = history.temperature;
  const summary = summarizeTemperatures(system.temperatures ?? []);
  const hasTemp = Boolean(tempValues && tempValues.length > 0);
  const currentTemp = system.temperature ?? tempValues?.at(-1) ?? system.temperatures?.[0]?.celsius;

  return (
    <div className="sv-charts">
      <Chart
        title="CPU"
        now={formatPercent(system.cpu)}
        at={history.at}
        series={[{ name: 'CPU', tone: 'first', values: history.cpu }]}
        max={100}
        format={formatPercent}
      />
      <Chart
        title="Memory"
        now={system.memory && formatUsage(system.memory)}
        at={history.at}
        series={[{ name: 'Memory', tone: 'first', values: history.memory }]}
        max={system.memory?.total ?? niceBytes(Math.max(0, ...history.memory))}
        format={formatBytes}
      />
      <Chart
        title="Network"
        at={history.at}
        series={[
          { name: 'Received', tone: 'first', values: history.recv },
          { name: 'Sent', tone: 'second', values: history.sent },
        ]}
        max={niceBytes(Math.max(0, ...history.recv, ...history.sent))}
        format={formatRate}
      />
      <Chart
        title="Disk I/O"
        at={history.at}
        series={[
          { name: 'Read', tone: 'first', values: history.read },
          { name: 'Write', tone: 'second', values: history.write },
        ]}
        max={niceBytes(Math.max(0, ...history.read, ...history.write))}
        format={formatRate}
      />
      {hasTemp && tempValues && currentTemp !== undefined && (
        <Chart
          title="Temperature"
          now={formatTemperature(currentTemp)}
          nowTone={temperatureTone(currentTemp)}
          at={history.at}
          series={[{ name: 'Temperature', tone: 'first', values: tempValues }]}
          max={temperatureCeiling(tempValues)}
          format={formatTemperature}
          thermal
          side={summary.zones.length > 0 ? <ThermalZones zones={summary.zones} /> : undefined}
        />
      )}
    </div>
  );
};

export const ServerDetail = ({
  id,
  back,
  onBack,
}: {
  id: string;
  back: string;
  onBack: () => void;
}) => {
  const system = useServers()?.systems.find((item) => item.id === id);

  return (
    <div className="detail sv-detail">
      <DetailHeader
        title={system?.name ?? 'Server'}
        subtitle={system ? [statusText(system), system.os].filter(Boolean).join(' · ') : undefined}
        back={back}
        onBack={onBack}
      />
      {system ? (
        <div className="wd-body">
          <Now system={system} />
          <Charts system={system} />
        </div>
      ) : (
        <p className="row-ref">{FRAME_COPY.serverGone}</p>
      )}
    </div>
  );
};
