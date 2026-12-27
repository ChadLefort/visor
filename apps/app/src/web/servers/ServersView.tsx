import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { OVERVIEW_RANGES, SERVER_RANGE_SPANS } from '@visor/shared/integrations/beszel';
import type {
  ContainersOverview,
  ServerCard,
  ServerRange,
  ServersOverview,
} from '@visor/shared/integrations/beszel';
import {
  formatPercent,
  formatTemperature,
  formatUsage,
  statusText,
  temperatureTone,
} from '@visor/shared/integrations/beszel-format';
import { Segment } from '@visor/ui/controls/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Bone, range, skeleton, wave } from '@visor/ui/feedback/Skeleton';
import { Empty } from '@visor/ui/feedback/ui';
import { BeszelIcon } from '@visor/ui/marks/BrandIcons';
import { persistedStore } from '@visor/ui/state/persisted';
import { ExternalLink, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { FC } from 'react';
import { Button, RadioGroup } from 'react-aria-components';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { ConnectorDialog } from '~/web/connectors/ConnectorDialog';
import { Sparkline } from '~/web/shared/charts/Sparkline';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { useNow } from '~/web/shared/useNow';

import { ContainerInspector } from './ContainerInspector';
import type { InspectedContainer } from './ContainerInspector';
import { ContainerTable } from './ContainerTable';
import { NetworkRate, RangePicker } from './parts';
import { containersOptions, serversOptions } from './queries';
import { SERVERS_VIEWS } from './range-search';
import type { ServersTab } from './range-search';
import { ServerMeter, ServerMeterSkeleton } from './ServerMeter';

import '~/web/panels/assets/panels.css';
import './assets/servers.css';

const VIEW_LABELS: Record<ServersTab, string> = {
  systems: 'Systems',
  containers: 'Containers',
};

const ViewPicker: FC<{ value: ServersTab; onChange: (view: ServersTab) => void }> = ({
  value,
  onChange,
}) => (
  <RadioGroup
    aria-label="Servers view"
    orientation="horizontal"
    value={value}
    onChange={(chosen) => {
      const next = SERVERS_VIEWS.find((item) => item === chosen);

      if (next) onChange(next);
    }}
  >
    <div className="segmented">
      {SERVERS_VIEWS.map((view) => (
        <Segment key={view} value={view}>
          {VIEW_LABELS[view]}
        </Segment>
      ))}
    </div>
  </RadioGroup>
);

const peakOf = (card: ServerCard) => Math.max(0, ...card.spark.map(([, value]) => value));

const lowOf = (card: ServerCard) =>
  card.spark.length ? Math.min(...card.spark.map(([, value]) => value)) : 0;

const SystemFoot: FC<{ system: ServerCard }> = ({ system }) => {
  const facts: { text: string; tone?: 'warning' | 'danger' }[] = [];

  if (system.temperature !== undefined) {
    const tone = temperatureTone(system.temperature);

    facts.push({
      text: formatTemperature(system.temperature),
      ...(tone === 'normal' ? {} : { tone }),
    });
  }

  if (system.containers !== undefined) {
    facts.push({
      text: `${system.containers} ${system.containers === 1 ? 'container' : 'containers'}`,
    });
  } else if (system.load) {
    facts.push({ text: `load ${system.load[0].toFixed(1)}` });
  }

  if (system.unhealthyContainers) {
    facts.push({ text: `${system.unhealthyContainers} unhealthy`, tone: 'danger' });
  }

  return (
    <p className="server-card-foot">
      {system.network && <NetworkRate network={system.network} />}
      {facts.map((fact) => (
        <span key={fact.text} data-tone={fact.tone}>
          {' '}
          · {fact.text}
        </span>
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
          <span>CPU, {SERVER_RANGE_SPANS[range]}</span>
          <span>
            Now {formatPercent(system.cpu)}, peak {formatPercent(peakOf(system))}
          </span>
        </span>
        <Sparkline
          className="server-spark"
          max={100}
          height={48}
          values={system.spark.map(([, value]) => value)}
          label={`CPU over the ${SERVER_RANGE_SPANS[range]}, ${formatPercent(lowOf(system))} to ${formatPercent(peakOf(system))}`}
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
  if (!overview.notices.length) return null;

  return (
    <div className="notice notice-warning servers-notice" role="status" data-vim-pane>
      <TriangleAlert size={18} aria-hidden="true" />
      <ul>
        {overview.notices.map((notice) => (
          <li key={notice.text}>
            <span>{notice.text}</span>
            <Link className="text-button" to="/servers/$id" params={{ id: notice.system }}>
              Open {notice.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
};

const ShapeSchema = z.object({
  systems: z.int().check(z.nonnegative()),
  notices: z.int().check(z.nonnegative()),
});

type Shape = z.infer<typeof ShapeSchema>;

const shownShape = persistedStore<Shape>({
  key: 'visor:servers:shape',
  defaults: { systems: 5, notices: 1 },
  schema: z.partial(ShapeSchema),
});

const MOST_CARDS = 12;
const MOST_NOTICES = 6;

const useRememberedShape = (overview?: ServersOverview) => {
  const shape = useStore(shownShape, (state) => state);
  const systems = overview?.systems.length;
  const notices = overview?.notices.length;

  useEffect(() => {
    const current = shownShape.getState();

    if (
      systems !== undefined &&
      notices !== undefined &&
      (systems !== current.systems || notices !== current.notices)
    ) {
      shownShape.setState({ systems, notices });
    }
  }, [systems, notices]);

  return {
    systems: Math.min(Math.max(shape.systems, 1), MOST_CARDS),
    notices: Math.min(shape.notices, MOST_NOTICES),
  };
};

const CardSkeleton: FC<{ index: number }> = ({ index }) => (
  <li>
    <span className="server-card" style={wave(index * 3)}>
      <span className="server-card-title">
        <Bone width={10} height={10} className="bone-round" />
        <strong>
          <Bone width={index % 2 ? 50 : 70} />
        </strong>
        <span className="server-card-os">
          <Bone width={120} />
        </span>
        <span className="server-card-up">
          <Bone width={76} />
        </span>
      </span>
      <span className="server-card-spark">
        <span className="server-card-caption">
          <Bone width={80} />
          <Bone width={110} />
        </span>
        <span className="server-spark">
          <Bone height={48} className="bone-box" />
        </span>
      </span>
      <span className="server-meters">
        <ServerMeterSkeleton label="CPU" />
        <ServerMeterSkeleton label="Memory" detail />
        <ServerMeterSkeleton label="Disk" detail />
      </span>
      <span className="server-card-foot">
        <Bone width={220} />
      </span>
    </span>
  </li>
);

const ServersSkeleton: FC<Shape> = ({ systems, notices }) => (
  <>
    <p className="page-title-detail" {...skeleton('Reading Beszel')}>
      <Bone width={260} />
    </p>
    {notices > 0 && (
      <div className="notice servers-notice" aria-hidden="true" data-skeleton>
        <Bone width={18} height={18} className="bone-icon" />
        <ul>
          {range(notices).map((index) => (
            <li key={index}>
              <Bone width={index % 2 ? 196 : 234} />
              <span className="text-button">
                <Bone width={67} />
              </span>
            </li>
          ))}
        </ul>
      </div>
    )}
    <ul className="server-cards" aria-hidden="true" data-skeleton>
      {range(systems).map((index) => (
        <CardSkeleton key={index} index={index} />
      ))}
    </ul>
  </>
);

const OpenBeszel: FC<{ url: string }> = ({ url }) => (
  <a className="button" href={url} target="_blank" rel="noopener noreferrer">
    <BeszelIcon size={16} />
    Open Beszel
    <ExternalLink size={14} aria-hidden="true" />
  </a>
);

const ConnectBeszel: FC<{ label: string }> = ({ label }) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button className="button button-primary" onPress={() => setOpen(true)}>
        {label}
      </Button>
      {open && <ConnectorDialog connector="beszel" onClose={() => setOpen(false)} />}
    </>
  );
};

const NoSystems: FC<{ overview: ServersOverview }> = ({ overview }) => {
  if (overview.error) {
    return (
      <Empty title="Visor can't read Beszel" action={<ConnectBeszel label="Check Beszel" />}>
        {overview.error}
      </Empty>
    );
  }

  if (!overview.connected) {
    return (
      <Empty title="Your servers, here" action={<ConnectBeszel label="Connect Beszel" />}>
        Add your Beszel hub and an API token, and its systems show here.
      </Empty>
    );
  }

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

const FleetEmpty: FC<{ data: ContainersOverview }> = ({ data }) => {
  if (!data.connected) {
    return (
      <Empty
        title={data.error ? "Visor can't read Beszel" : 'Your containers, here'}
        action={<ConnectBeszel label={data.error ? 'Check Beszel' : 'Connect Beszel'} />}
      >
        {data.error ?? 'Add your Beszel hub and an API token, and its containers show here.'}
      </Empty>
    );
  }

  return (
    <Empty title="No containers yet" action={data.url && <OpenBeszel url={data.url} />}>
      Beszel reports no containers across your systems right now.
    </Empty>
  );
};

const FleetContainersList: FC<{ data: ContainersOverview; onRetry: () => void }> = ({
  data,
  onRetry,
}) => {
  const now = useNow(10_000);
  const [inspected, setInspected] = useState<InspectedContainer | null>(null);
  const hostCount = new Set(data.containers.map((item) => item.systemId)).size;

  const hosts = data.systems.filter((system) =>
    data.containers.some((item) => item.systemId === system.id),
  );

  return (
    <>
      <p className="page-title-detail">
        {data.containers.length} {data.containers.length === 1 ? 'container' : 'containers'} across{' '}
        {hostCount} {hostCount === 1 ? 'system' : 'systems'}
        {data.readAt && ` · updated ${relativeTime(data.readAt, now)}`}
      </p>
      {data.error && (
        <ErrorNotice retry={onRetry}>{data.error} These are its last readings.</ErrorNotice>
      )}
      <ContainerTable
        containers={data.containers}
        showHost
        hosts={hosts}
        onInspect={(item) =>
          setInspected({ systemId: item.systemId, systemName: item.system, container: item })
        }
      />
      {inspected && (
        <ContainerInspector
          key={`${inspected.systemId}/${inspected.container.id ?? inspected.container.name}`}
          target={inspected}
          showHostLink
          onClose={() => setInspected(null)}
        />
      )}
    </>
  );
};

const FleetContainers: FC = () => {
  const fleet = useQuery(containersOptions());

  if (fleet.isPending) {
    return (
      <>
        <p className="page-title-detail" {...skeleton('Reading containers')}>
          <Bone width={240} />
        </p>
        <section className="server-panel" aria-hidden="true" data-skeleton>
          <Bone height={320} className="bone-box" />
        </section>
      </>
    );
  }

  if (fleet.error) return <QueryErrorNotice query={fleet} />;

  if (!fleet.data) return null;

  return fleet.data.containers.length > 0 ? (
    <FleetContainersList data={fleet.data} onRetry={() => void fleet.refetch()} />
  ) : (
    <FleetEmpty data={fleet.data} />
  );
};

const SystemsOverviewBody: FC<{
  range: ServerRange;
  overview: ReturnType<typeof useQuery<ServersOverview>>;
}> = ({ range, overview }) => {
  const data = overview.data;
  const shape = useRememberedShape(data);

  return (
    <>
      {data?.connected && data.systems.length > 0 && <Subtitle overview={data} />}
      {overview.isPending && <ServersSkeleton {...shape} />}
      {overview.error && <QueryErrorNotice query={overview} />}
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
    </>
  );
};

export const ServersView: FC = () => {
  const titleId = useId();
  const range = useSearch({ strict: false, select: (search) => search.range }) ?? '1h';

  const view: ServersTab = useSearch({
    strict: false,
    select: (search) => (search.view === 'containers' ? 'containers' : 'systems'),
  });

  const navigate = useNavigate();
  const overview = useQuery(serversOptions(range));

  return (
    <section className="page page-wide servers-view" aria-labelledby={titleId}>
      <header className="page-header">
        <div className="page-title">
          <h1 id={titleId}>Servers</h1>
        </div>
        <div className="page-actions">
          <ViewPicker
            value={view}
            onChange={(next) =>
              void navigate({
                to: '/servers',
                search: {
                  ...(range !== '1h' ? { range } : {}),
                  ...(next === 'containers' ? { view: next } : {}),
                },
              })
            }
          />
          {view === 'systems' && (
            <RangePicker
              ranges={OVERVIEW_RANGES}
              value={range}
              onChange={(next) =>
                void navigate({ to: '/servers', search: next === '1h' ? {} : { range: next } })
              }
            />
          )}
          {overview.isPending && (
            <Bone width={158} height="var(--control-height)" className="bone-box" />
          )}
          {overview.data?.url && <OpenBeszel url={overview.data.url} />}
        </div>
      </header>
      {view === 'containers' ? (
        <FleetContainers />
      ) : (
        <SystemsOverviewBody range={range} overview={overview} />
      )}
    </section>
  );
};
