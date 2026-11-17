import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import {
  SERVER_RANGES,
  type ServerDetail,
  type ServerRange,
} from '@visor/shared/integrations/beszel';
import {
  formatBytes,
  formatPercent,
  formatRate,
  formatUsage,
  niceBytes,
  statusText,
  timeLabel,
} from '@visor/shared/integrations/beszel-format';
import { type ServerContainer } from '@visor/shared/integrations/beszel-system';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import { ChevronLeft } from 'lucide-react';
import { type FC, useState } from 'react';

import { ChartSkeleton, LineChart } from './charts';
import { RangePicker } from './parts';
import { serverOptions } from './queries';
import { ServerMeter, ServerMeterSkeleton } from './ServerMeter';
import { RANGE_SPANS } from './text';

import '@/web/panels/assets/panels.css';
import './assets/servers.css';

/** Containers shown before Show all. */
const CONTAINERS_SHOWN = 8;

const facts = ({ system }: ServerDetail) =>
  [
    system.os,
    system.cores && `${system.cores} ${system.cores === 1 ? 'core' : 'cores'}`,
    system.memory && formatBytes(system.memory.total),
    system.agent && `Beszel agent ${system.agent}`,
  ]
    .filter(Boolean)
    .join(' · ');

const NowMeters: FC<{ detail: ServerDetail }> = ({ detail: { system } }) => (
  <section className="server-panel" aria-labelledby="server-now">
    <h2 id="server-now">Now</h2>
    <div className="server-now">
      <ServerMeter
        label="CPU"
        percent={system.cpu}
        detail={[
          system.cores && `${system.cores} cores`,
          system.load && `load ${system.load[0].toFixed(1)}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      />
      <ServerMeter
        label="Memory"
        percent={system.memoryPercent}
        detail={system.memory && formatUsage(system.memory)}
      />
      <ServerMeter
        label="Disk"
        percent={system.diskPercent}
        detail={system.disk && formatUsage(system.disk)}
      />
      {system.swap && system.swap.total > 0 && (
        <ServerMeter
          label="Swap"
          percent={(system.swap.used / system.swap.total) * 100}
          detail={formatUsage(system.swap)}
        />
      )}
      {system.disks?.map((disk) => (
        <ServerMeter key={disk.name} label={disk.name} percent={disk.percent} />
      ))}
    </div>
  </section>
);

const span = (values: readonly number[]) =>
  values.length
    ? `between ${Math.round(Math.min(...values))} and ${Math.round(Math.max(...values))}`
    : 'with no readings yet';

const Charts: FC<{ detail: ServerDetail }> = ({ detail }) => {
  const { series, system, range } = detail;
  const time = timeLabel(range);
  const during = RANGE_SPANS[range];
  const memoryTop = system.memory?.total ?? niceBytes(Math.max(0, ...series.memory));
  const networkTop = niceBytes(Math.max(0, ...series.recv, ...series.sent));
  const diskTop = niceBytes(Math.max(0, ...series.read, ...series.write));
  const last = (values: readonly number[]) => values.at(-1) ?? 0;

  return (
    <div className="server-charts">
      <LineChart
        title="CPU"
        now={formatPercent(system.cpu)}
        at={series.at}
        series={[{ name: 'CPU', tone: 'first', values: series.cpu }]}
        max={100}
        format={formatPercent}
        time={time}
        summary={`CPU over the ${during}, ${span(series.cpu)} percent`}
      />
      <LineChart
        title="Memory"
        {...(system.memory ? { now: formatUsage(system.memory) } : {})}
        at={series.at}
        series={[{ name: 'Memory', tone: 'first', values: series.memory }]}
        max={memoryTop}
        format={formatBytes}
        time={time}
        summary={`Memory in use over the ${during}, now ${formatBytes(last(series.memory))}`}
      />
      <LineChart
        title="Network"
        at={series.at}
        series={[
          { name: 'Received', tone: 'first', values: series.recv },
          { name: 'Sent', tone: 'second', values: series.sent },
        ]}
        max={networkTop}
        format={formatRate}
        time={time}
        summary={`Network over the ${during}: received ${formatRate(last(series.recv))} and sent ${formatRate(last(series.sent))} now`}
      />
      <LineChart
        title="Disk I/O"
        at={series.at}
        series={[
          { name: 'Read', tone: 'first', values: series.read },
          { name: 'Write', tone: 'second', values: series.write },
        ]}
        max={diskTop}
        format={formatRate}
        time={time}
        summary={`Disk over the ${during}: reading ${formatRate(last(series.read))} and writing ${formatRate(last(series.write))} now`}
      />
    </div>
  );
};

// Bars measure against the busiest container, so the quiet ones still show how they compare.
const ContainerRow: FC<{ container: ServerContainer; busiest: number }> = ({
  container,
  busiest,
}) => (
  <tr>
    <th scope="row" className="mono">
      {container.name}
    </th>
    <td>
      <span className="server-container-cpu">
        <span className="server-meter-track" aria-hidden="true">
          <span style={{ width: `${Math.max(2, (container.cpu / (busiest || 1)) * 100)}%` }} />
        </span>
        <span>
          {container.cpu < 1 ? `${container.cpu.toFixed(1)}%` : formatPercent(container.cpu)}
        </span>
      </span>
    </td>
    <td className="server-number">{formatBytes(container.memory)}</td>
    <td className="server-number server-muted">
      <span aria-hidden="true">↓ </span>
      <span className="sr-only">Received </span>
      {formatRate(container.recv)}
      <span aria-hidden="true"> ↑ </span>
      <span className="sr-only">, sent </span>
      {formatRate(container.sent)}
    </td>
  </tr>
);

const Containers: FC<{ containers: readonly ServerContainer[] }> = ({ containers }) => {
  const [all, setAll] = useState(false);

  if (!containers.length) return null;

  const shown = all ? containers : containers.slice(0, CONTAINERS_SHOWN);

  return (
    <section className="server-panel" aria-labelledby="server-containers">
      <header className="server-panel-header">
        <h2 id="server-containers">Containers</h2>
        <span className="server-muted">{containers.length} running, busiest first</span>
      </header>
      <div className="server-table">
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">CPU</th>
              <th scope="col" className="server-number">
                Memory
              </th>
              <th scope="col" className="server-number">
                Network
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((container) => (
              <ContainerRow
                key={container.name}
                container={container}
                busiest={containers[0]?.cpu ?? 0}
              />
            ))}
          </tbody>
        </table>
      </div>
      {containers.length > CONTAINERS_SHOWN && (
        <Button className="button button-quiet" data-vim-stop onPress={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${containers.length}`}
        </Button>
      )}
    </section>
  );
};

// The name and the range, there from the first paint: the range is the page's own, and only the
// name waits on Beszel.
const Header: FC<{ id: string; name?: string; range: ServerRange }> = ({ id, name, range }) => {
  const navigate = useNavigate();

  return (
    <header className="page-header">
      <div className="page-title">
        <h1 id="server-title">
          {name ?? (
            <span className="skeleton-stack">
              <Bone width={90} />
            </span>
          )}
        </h1>
      </div>
      <RangePicker
        ranges={SERVER_RANGES}
        value={range}
        onChange={(next) =>
          void navigate({
            to: '/servers/$id',
            params: { id },
            search: next === '1h' ? {} : { range: next },
          })
        }
      />
    </header>
  );
};

// The page as it lands: the status line, the meters now and the four charts, their fixed names for
// real. Swap and extra disks, and the containers, come in below their places.
const ServerSkeleton: FC = () => (
  <>
    <p className="page-title-detail server-status" {...skeleton('Reading Beszel')}>
      <Bone width={103} height={26} />
      <Bone width={320} />
    </p>
    <section className="server-panel" aria-hidden="true" data-skeleton>
      <h2>Now</h2>
      <div className="server-now">
        {['CPU', 'Memory', 'Disk'].map((label) => (
          <ServerMeterSkeleton key={label} label={label} detail />
        ))}
      </div>
    </section>
    <div className="server-charts" aria-hidden="true" data-skeleton>
      <ChartSkeleton title="CPU" />
      <ChartSkeleton title="Memory" />
      <ChartSkeleton title="Network" legend={254} />
      <ChartSkeleton title="Disk I/O" legend={233} />
    </div>
  </>
);

/** One server: its readings now, its charts over the range and its containers. */
export const ServerPage: FC = () => {
  const id = useParams({ strict: false, select: (params) => params.id }) ?? '';
  const range = useSearch({ strict: false, select: (search) => search.range }) ?? '1h';
  const server = useQuery(serverOptions(id, range));
  const detail = server.data;

  return (
    <section className="page page-wide servers-view" aria-labelledby="server-title">
      <nav aria-label="Back">
        <Link className="text-button servers-back" to="/servers">
          <ChevronLeft size={16} aria-hidden="true" />
          Servers
        </Link>
      </nav>
      <Header id={id} name={detail?.system.name} range={range} />
      {server.isPending && <ServerSkeleton />}
      {server.error && (
        <ErrorNotice retry={() => void server.refetch()}>{errorText(server.error)}</ErrorNotice>
      )}
      {detail && (
        <>
          <p className="page-title-detail server-status">
            <span className="server-pill" data-status={detail.system.status}>
              <span className="server-dot" aria-hidden="true" />
              {statusText(detail.system)}
            </span>
            {facts(detail)}
          </p>
          <NowMeters detail={detail} />
          <Charts detail={detail} />
          <Containers containers={detail.containers} />
        </>
      )}
    </section>
  );
};
