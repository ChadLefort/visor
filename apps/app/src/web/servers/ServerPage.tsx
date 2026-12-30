import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { formatBytes } from '@visor/shared/bytes';
import { SERVER_RANGE_SPANS, SERVER_RANGES } from '@visor/shared/integrations/beszel';
import type { ServerDetail, ServerRange, ServersOverview } from '@visor/shared/integrations/beszel';
import {
  cpuDetail,
  formatPercent,
  formatRate,
  formatUsage,
  niceBytes,
  serverFacts,
  statusText,
  swapMeter,
  timeLabel,
} from '@visor/shared/integrations/beszel-format';
import type { ServerSystem } from '@visor/shared/integrations/beszel-system';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import { ChevronLeft } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { ChartSkeleton, LineChart } from './charts';
import { ContainerInspector } from './ContainerInspector';
import type { InspectedContainer } from './ContainerInspector';
import { ContainerHistoryCharts, ContainerTable } from './ContainerTable';
import { RangePicker } from './parts';
import { serverOptions, SERVERS_KEY } from './queries';
import { ServerMeter, ServerMeterSkeleton } from './ServerMeter';
import { TemperatureCard } from './ThermalCard';

import '~/web/panels/assets/panels.css';
import './assets/servers.css';

const CONTAINERS_SHOWN = 8;

const extraMetaBadges = (system: ServerSystem) => {
  const badges: { label: string; tone?: 'danger' | 'warning' }[] = [];

  if (system.kernel) badges.push({ label: `Linux ${system.kernel}` });

  if (system.podman) badges.push({ label: 'Podman' });

  if (system.services) {
    badges.push({
      label:
        system.services.failed > 0
          ? `${system.services.failed} failed of ${system.services.total} services`
          : `${system.services.total} services`,
      ...(system.services.failed > 0 ? { tone: 'danger' as const } : {}),
    });
  }

  if (system.updates) {
    const security = system.updates.security ? ` (${system.updates.security} security)` : '';

    badges.push({
      label: `${system.updates.total} ${system.updates.total === 1 ? 'update' : 'updates'}${security}`,
      ...(system.updates.security ? { tone: 'warning' as const } : {}),
    });
  }

  return badges;
};

const gpuDetail = (gpu: NonNullable<ServerSystem['gpus']>[number]) =>
  [
    gpu.memory && `VRAM ${formatUsage(gpu.memory)}`,
    gpu.power !== undefined && `${Math.round(gpu.power)} W`,
  ]
    .filter(Boolean)
    .join(' · ');

const NowMeters: FC<{ system: ServerSystem }> = ({ system }) => {
  const swap = swapMeter(system);
  const titleId = useId();

  return (
    <section className="server-panel" aria-labelledby={titleId}>
      <h2 id={titleId}>Now</h2>
      <div className="server-now">
        <ServerMeter label="CPU" percent={system.cpu} detail={cpuDetail(system)} />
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
        {swap && <ServerMeter label="Swap" {...swap} />}
        {system.disks?.map((disk) => (
          <ServerMeter
            key={disk.name}
            label={disk.name}
            percent={disk.percent}
            detail={
              disk.used !== undefined && disk.total !== undefined
                ? formatUsage({ used: disk.used, total: disk.total })
                : undefined
            }
          />
        ))}
        {system.gpus?.map((gpu) => (
          <ServerMeter
            key={gpu.id}
            label={gpu.name}
            percent={gpu.usage}
            detail={gpuDetail(gpu) || undefined}
          />
        ))}
      </div>
    </section>
  );
};

const span = (values: readonly number[]) =>
  values.length
    ? `between ${Math.round(Math.min(...values))} and ${Math.round(Math.max(...values))}`
    : 'with no readings yet';

const ExtraCharts: FC<{
  detail: ServerDetail;
  time: (at: number) => string;
  during: string;
}> = ({ detail: { series, system }, time, during }) => {
  const last = (values: readonly number[]) => values.at(-1) ?? 0;
  const gpuValues = series.gpu;

  return (
    <>
      <TemperatureCard
        system={system}
        {...(series.temperature ? { values: series.temperature } : {})}
        at={series.at}
        time={time}
        during={during}
      />
      {gpuValues && gpuValues.length > 0 && (
        <LineChart
          title="GPU"
          now={formatPercent(system.gpus?.[0]?.usage ?? last(gpuValues))}
          at={series.at}
          series={[{ name: 'GPU', tone: 'first', values: gpuValues }]}
          max={100}
          format={formatPercent}
          time={time}
          summary={`GPU over the ${during}, now ${formatPercent(last(gpuValues))}`}
        />
      )}
    </>
  );
};

const Charts: FC<{ detail: ServerDetail }> = ({ detail }) => {
  const { series, system, range } = detail;
  const time = timeLabel(range);
  const during = SERVER_RANGE_SPANS[range];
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
      <ExtraCharts detail={detail} time={time} during={during} />
    </div>
  );
};

type HeaderProps = { id: string; titleId: string; name?: string; range: ServerRange };

const Header: FC<HeaderProps> = ({ id, titleId, name, range }) => {
  const navigate = useNavigate();

  return (
    <header className="page-header">
      <div className="page-title">
        <h1 id={titleId}>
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

const NowSkeleton: FC = () => (
  <section className="server-panel" aria-hidden="true" data-skeleton>
    <h2>Now</h2>
    <div className="server-now">
      {['CPU', 'Memory', 'Disk'].map((label) => (
        <ServerMeterSkeleton key={label} label={label} detail />
      ))}
    </div>
  </section>
);

const ServerSkeleton: FC<{ system: ServerSystem | undefined }> = ({ system }) => (
  <>
    <p className="page-title-detail server-status" {...skeleton('Reading Beszel')}>
      <Bone width={103} height={26} />
      <Bone width={320} />
    </p>
    {system ? <NowMeters system={system} /> : <NowSkeleton />}
    <div className="server-charts" aria-hidden="true" data-skeleton>
      <ChartSkeleton title="CPU" />
      <ChartSkeleton title="Memory" />
      <ChartSkeleton title="Network" legend={254} />
      <ChartSkeleton title="Disk I/O" legend={233} />
    </div>
  </>
);

export const ServerPage: FC = () => {
  const id = useParams({ strict: false, select: (params) => params.id }) ?? '';
  const range = useSearch({ strict: false, select: (search) => search.range }) ?? '1h';
  const server = useQuery(serverOptions(id, range));

  const client = useQueryClient();

  const listed = client
    .getQueriesData<ServersOverview>({ queryKey: [...SERVERS_KEY, 'overview'] })
    .flatMap(([, overview]) => overview?.systems ?? [])
    .find((system) => system.id === id);

  const [inspected, setInspected] = useState<InspectedContainer | null>(null);
  const detail = server.data;
  const badges = detail ? extraMetaBadges(detail.system) : [];
  const titleId = useId();

  return (
    <section className="page page-wide servers-view" aria-labelledby={titleId}>
      <nav aria-label="Back">
        <Link className="text-button servers-back" to="/servers">
          <ChevronLeft size={16} aria-hidden="true" />
          Servers
        </Link>
      </nav>
      <Header id={id} titleId={titleId} name={(detail?.system ?? listed)?.name} range={range} />
      {server.isPending && <ServerSkeleton system={listed} />}
      {server.error && <QueryErrorNotice query={server} />}
      {detail && (
        <>
          <p className="page-title-detail server-status">
            <span className="server-pill" data-status={detail.system.status}>
              <span className="server-dot" aria-hidden="true" />
              {statusText(detail.system)}
            </span>
            <span>{serverFacts(detail.system)}</span>
            {badges.map((badge) => (
              <span key={badge.label} className="server-meta-chip" data-tone={badge.tone}>
                {badge.label}
              </span>
            ))}
          </p>
          <NowMeters system={detail.system} />
          <Charts detail={detail} />
          {detail.containerSeries && detail.containerSeries.at.length > 0 && (
            <ContainerHistoryCharts history={detail.containerSeries} range={range} />
          )}
          {detail.containers.length > 0 && (
            <ContainerTable
              containers={detail.containers.map((container) => ({
                ...container,
                systemId: detail.system.id,
                system: detail.system.name,
              }))}
              initialLimit={CONTAINERS_SHOWN}
              onInspect={(container) =>
                setInspected({
                  systemId: detail.system.id,
                  systemName: detail.system.name,
                  container,
                })
              }
            />
          )}
          {inspected && (
            <ContainerInspector
              key={`${inspected.systemId}/${inspected.container.id ?? inspected.container.name}`}
              target={inspected}
              initialRange={range}
              onClose={() => setInspected(null)}
            />
          )}
        </>
      )}
    </section>
  );
};
