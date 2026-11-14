import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import {
  OVERVIEW_RANGES,
  type ServerCard,
  type ServerRange,
  type ServersOverview,
} from '@visor/shared/integrations/beszel';
import { formatPercent, formatUsage, statusText } from '@visor/shared/integrations/beszel-format';
import { errorText } from '@visor/ui/api';
import { BeszelIcon } from '@visor/ui/BrandIcons';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import { Empty } from '@visor/ui/ui';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

import { useNow } from '@/web/shared/useNow';

import { ServerMeter, Sparkline } from './charts';
import { NetworkRate, RangePicker } from './parts';
import { serversOptions } from './queries';
import { RANGE_SPANS, systemNotices } from './text';

import '@/web/panels/assets/panels.css';
import './assets/servers.css';

const peakOf = (card: ServerCard) => Math.max(0, ...card.spark.map(([, value]) => value));

const lowOf = (card: ServerCard) =>
  card.spark.length ? Math.min(...card.spark.map(([, value]) => value)) : 0;

const SystemFoot: FC<{ system: ServerCard }> = ({ system }) => {
  const facts = [
    system.temperature === undefined ? undefined : `${Math.round(system.temperature)} °C`,
    system.containers === undefined
      ? system.load && `load ${system.load[0].toFixed(1)}`
      : `${system.containers} ${system.containers === 1 ? 'container' : 'containers'}`,
  ].filter(Boolean);

  return (
    <p className="server-card-foot">
      {system.network && <NetworkRate network={system.network} />}
      {facts.map((fact) => (
        <span key={fact}> · {fact}</span>
      ))}
    </p>
  );
};

const SystemCard: FC<{ system: ServerCard; range: ServerRange }> = ({ system, range }) => (
  <li>
    <Link
      to="/servers/$id"
      params={{ id: system.id }}
      className="server-card"
      aria-label={`${system.name}, ${statusText(system)}`}
      data-status={system.status}
    >
      <span className="server-card-title">
        <span className="server-dot" aria-hidden="true" />
        <strong>{system.name}</strong>
        {system.os && <span className="server-card-os">{system.os}</span>}
        <span className="server-card-up">{statusText(system)}</span>
      </span>
      <span className="server-card-spark">
        <span className="server-card-caption">
          <span>CPU, {RANGE_SPANS[range]}</span>
          <span>
            Now {formatPercent(system.cpu)}, peak {formatPercent(peakOf(system))}
          </span>
        </span>
        <Sparkline
          values={system.spark.map(([, value]) => value)}
          label={`CPU over the ${RANGE_SPANS[range]}, ${formatPercent(lowOf(system))} to ${formatPercent(peakOf(system))}`}
        />
      </span>
      <span className="server-meters">
        <ServerMeter label="CPU" percent={system.cpu} />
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
      </span>
      <SystemFoot system={system} />
    </Link>
  </li>
);

const Notices: FC<{ overview: ServersOverview }> = ({ overview }) => {
  const notices = systemNotices(overview.systems);

  if (!notices.length) return null;

  return (
    <div className="notice notice-warning servers-notice" role="status" data-vim-pane>
      <TriangleAlert size={18} aria-hidden="true" />
      <ul>
        {notices.map(({ system, text }) => (
          <li key={text}>
            <span>{text}</span>
            <Link className="text-button" to="/servers/$id" params={{ id: system.id }}>
              Open {system.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};

const ServersSkeleton: FC = () => (
  <ul className="server-cards" {...skeleton('Reading Beszel')}>
    {[0, 1, 2].map((index) => (
      <li key={index} className="server-card" style={wave(index * 3)}>
        <Bone width={140} />
        <Bone height={48} width="100%" />
        <Bone width="100%" />
        <Bone width="100%" />
        <Bone width="100%" />
      </li>
    ))}
  </ul>
);

const OpenBeszel: FC<{ url: string }> = ({ url }) => (
  <a className="button" href={url} target="_blank" rel="noopener noreferrer">
    <BeszelIcon size={16} />
    Open Beszel
    <ExternalLink size={14} aria-hidden="true" />
  </a>
);

const ConnectorsLink: FC = () => (
  <Link className="button button-primary" to="/bot/connectors">
    Open Connectors
  </Link>
);

// Why there are no systems to show: Beszel can't be read, isn't connected, or has none yet. Only a
// saved hub that fails sends an error, so that comes first.
const NoSystems: FC<{ overview: ServersOverview }> = ({ overview }) => {
  if (overview.error)
    return (
      <Empty title="Visor can't read Beszel" action={<ConnectorsLink />}>
        {overview.error}
      </Empty>
    );

  if (!overview.connected)
    return (
      <Empty title="Connect Beszel" action={<ConnectorsLink />}>
        Add your Beszel hub and an API token in Connectors, and its systems show here.
      </Empty>
    );

  return (
    <Empty title="No systems yet" action={overview.url && <OpenBeszel url={overview.url} />}>
      Beszel is connected but has no systems. Add an agent in Beszel and it shows here.
    </Empty>
  );
};

const Subtitle: FC<{ overview: ServersOverview }> = ({ overview }) => {
  const now = useNow(10_000);
  const count = overview.systems.length;

  return (
    <p className="page-title-detail">
      {count} {count === 1 ? 'system' : 'systems'} from Beszel
      {overview.readAt && ` · updated ${relativeTime(overview.readAt, now)}`}
    </p>
  );
};

/** Every system Beszel reports: a card each with its CPU over the range and its meters now. */
export const ServersView: FC = () => {
  const range = useSearch({ strict: false, select: (search) => search.range }) ?? '1h';
  const navigate = useNavigate();
  const overview = useQuery(serversOptions(range));
  const data = overview.data;

  return (
    <section className="page page-wide servers-view" aria-labelledby="servers-title">
      <header className="page-header">
        <div className="page-title">
          <h1 id="servers-title">Servers</h1>
        </div>
        <div className="page-actions">
          <RangePicker
            ranges={OVERVIEW_RANGES}
            value={range}
            onChange={(next) =>
              void navigate({ to: '/servers', search: next === '1h' ? {} : { range: next } })
            }
          />
          {data?.url && <OpenBeszel url={data.url} />}
        </div>
      </header>
      {data?.connected && data.systems.length > 0 && <Subtitle overview={data} />}
      {overview.isPending && <ServersSkeleton />}
      {overview.error && (
        <ErrorNotice retry={() => void overview.refetch()}>{errorText(overview.error)}</ErrorNotice>
      )}
      {data && !data.systems.length && <NoSystems overview={data} />}
      {data?.error && data.systems.length > 0 && (
        <ErrorNotice retry={() => void overview.refetch()}>
          {data.error} These are its last readings.
        </ErrorNotice>
      )}
      {data && <Notices overview={data} />}
      {data && data.systems.length > 0 && (
        <ul className="server-cards" aria-label="Systems" data-vim-pane data-vim-list="controls">
          {data.systems.map((system) => (
            <SystemCard key={system.id} system={system} range={range} />
          ))}
        </ul>
      )}
    </section>
  );
};
