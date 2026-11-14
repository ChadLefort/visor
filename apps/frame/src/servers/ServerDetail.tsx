import type { FrameServer } from '@visor/shared/frame-servers';
import {
  formatBytes,
  formatPercent,
  formatRate,
  formatUsage,
  niceBytes,
  statusText,
} from '@visor/shared/integrations/beszel-format';

import { DetailHeader } from '../home/DetailHeader';
import { serverFoot } from './foot';
import { Meter } from './Meter';
import { useServers } from './useServers';

import './servers.css';

type Series = { name: string; tone: 'first' | 'second'; values: readonly number[] };

const WIDTH = 600;
const HEIGHT = 200;

const line = (values: readonly number[], max: number) => {
  const step = values.length > 1 ? WIDTH / (values.length - 1) : 0;

  return values
    .map((value, index) => {
      const y = HEIGHT - (Math.min(max, Math.max(0, value)) / (max || 1)) * (HEIGHT - 2);

      return `${Math.round(index * step)},${Math.round(y)}`;
    })
    .join(' ');
};

// The two series' colors, which the theme works out (theme/derived.ts).
const SERIES = { first: 'var(--series-first)', second: 'var(--series-second)' } as const;

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The last hour of one reading, or two with a legend, on one axis from 0 to `max`. */
const Chart = ({
  title,
  now,
  at,
  series,
  max,
  format,
}: {
  title: string;
  now?: string | undefined;
  at: readonly number[];
  series: readonly Series[];
  max: number;
  format: (value: number) => string;
}) => {
  const first = at[0];
  const last = at.at(-1);

  return (
    <section className="card sv-chart" aria-label={title}>
      <div className="sv-head">
        <h2 className="card-title">{title}</h2>
        {now && <span className="sv-chart-now">{now}</span>}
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
      <div className="sv-plot">
        <span className="sv-axis">
          <span>{format(max)}</span>
          <span>{format(max / 2)}</span>
          <span>0</span>
        </span>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
          {[1, HEIGHT / 2, HEIGHT - 1].map((y) => (
            <line
              key={y}
              x1="0"
              y1={y}
              x2={WIDTH}
              y2={y}
              style={{ stroke: 'var(--border-subtle)' }}
            />
          ))}
          {series.map((item) => (
            <polyline
              key={item.name}
              points={line(item.values, max)}
              fill="none"
              strokeWidth={2.5}
              style={{ stroke: SERIES[item.tone] }}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      </div>
      {first !== undefined && last !== undefined && (
        <span className="sv-times">
          <span>{clock.format(first)}</span>
          <span>{clock.format(last)}</span>
        </span>
      )}
    </section>
  );
};

const Now = ({ system }: { system: FrameServer }) => (
  <section className="card sv-now" aria-label="Now">
    <h2 className="card-title">Now</h2>
    <span className="sv-meters">
      <Meter
        label="CPU"
        percent={system.cpu}
        detail={[
          system.cores && `${system.cores} cores`,
          system.load && `load ${system.load[0].toFixed(1)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      />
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
      {system.swap && system.swap.total > 0 && (
        <Meter
          label="Swap"
          percent={(system.swap.used / system.swap.total) * 100}
          detail={formatUsage(system.swap)}
        />
      )}
    </span>
    <span className="sv-foot">{serverFoot(system)}</span>
  </section>
);

const Charts = ({ system }: { system: FrameServer }) => {
  const { history } = system;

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
    </div>
  );
};

/** One server's last hour: its meters now and its CPU, memory, network and disk charts. */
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
        <p className="row-ref">Beszel no longer reports this server.</p>
      )}
    </div>
  );
};
