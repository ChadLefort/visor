import { Link } from '@tanstack/react-router';
import { formatBytes } from '@visor/shared/bytes';
import { SERVER_RANGE_SPANS } from '@visor/shared/integrations/beszel';
import type { ServerRange } from '@visor/shared/integrations/beszel';
import {
  CONTAINER_HEALTH_TEXT,
  formatContainerCpu,
  formatPercent,
  formatRate,
  isContainerStopped,
  niceBytes,
  shortImage,
  statusUptimeSeconds,
  timeLabel,
} from '@visor/shared/integrations/beszel-format';
import type { ContainerHistory, ServerContainer } from '@visor/shared/integrations/beszel-system';
import { Input, Segment } from '@visor/ui/controls/controls';
import { SegmentedTrack } from '@visor/ui/feedback/SegmentedBar';
import { Empty } from '@visor/ui/feedback/ui';
import { ArrowUpCircle, Search } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import { Button, RadioGroup } from 'react-aria-components';

import { LineChart } from './charts';
import type { ChartTone } from './charts';
import { TONE_COLORS } from './tone-color';

type ContainerRowItem = ServerContainer & {
  systemId: string;
  system: string;
};

type ContainerFilter = 'all' | 'unhealthy' | 'updatable' | 'stopped';

type ContainerSort = 'cpu' | 'memory' | 'network' | 'name' | 'uptime';

type ContainerTableProps = {
  containers: readonly ContainerRowItem[];
  showHost?: boolean;
  hosts?: readonly { id: string; name: string }[];
  initialLimit?: number;
  onInspect: (item: ContainerRowItem) => void;
};

const CHART_TONES: readonly ChartTone[] = ['first', 'second', 'third', 'fourth', 'fifth'];

const SORT_LABELS: Record<ContainerSort, string> = {
  cpu: 'CPU',
  memory: 'Memory',
  network: 'Network',
  name: 'Name',
  uptime: 'Uptime',
};

const SORTS: readonly ContainerSort[] = ['cpu', 'memory', 'network', 'name', 'uptime'];

const compareContainers = (sort: ContainerSort) => (a: ContainerRowItem, b: ContainerRowItem) => {
  switch (sort) {
    case 'memory':
      return b.memory - a.memory || b.cpu - a.cpu || a.name.localeCompare(b.name);
    case 'network':
      return b.recv + b.sent - (a.recv + a.sent) || b.cpu - a.cpu || a.name.localeCompare(b.name);
    case 'name':
      return a.name.localeCompare(b.name) || a.system.localeCompare(b.system);
    case 'uptime':
      return (
        statusUptimeSeconds(b.status) - statusUptimeSeconds(a.status) ||
        a.name.localeCompare(b.name)
      );
    case 'cpu':
      return b.cpu - a.cpu || b.memory - a.memory || a.name.localeCompare(b.name);
  }
};

const matchesQuery = (item: ContainerRowItem, terms: readonly string[]) => {
  if (!terms.length) return true;

  const haystack = [
    item.name,
    item.system,
    item.image ?? '',
    item.ports ?? '',
    item.status ?? '',
    item.health ? CONTAINER_HEALTH_TEXT[item.health] : '',
    item.id ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return terms.every((term) => haystack.includes(term));
};

const matchesFilter = (item: ContainerRowItem, filter: ContainerFilter) => {
  if (filter === 'unhealthy') return item.health === 'unhealthy';

  if (filter === 'updatable') return Boolean(item.updatable);

  if (filter === 'stopped') return isContainerStopped(item.status);

  return true;
};

const cpuAxisTop = (values: readonly number[]) => {
  const peak = Math.max(10, ...values);

  if (peak <= 10) return 10;

  if (peak <= 25) return 25;

  return peak <= 50 ? 50 : Math.ceil(peak / 20) * 20;
};

export const ContainerHistoryCharts: FC<{ history: ContainerHistory; range: ServerRange }> = ({
  history,
  range,
}) => {
  if (!history.at.length || !history.items.length) return null;

  const time = timeLabel(range);
  const during = SERVER_RANGE_SPANS[range];
  const cpuMax = cpuAxisTop(history.items.flatMap((item) => item.cpu));
  const memMax = niceBytes(Math.max(0, ...history.items.flatMap((item) => item.memory)));

  return (
    <div className="server-container-charts">
      <LineChart
        title="CPU by container"
        at={history.at}
        series={history.items.map((item, index) => ({
          name: item.name,
          tone: CHART_TONES[index % CHART_TONES.length] ?? 'first',
          values: item.cpu,
        }))}
        max={cpuMax}
        format={formatPercent}
        time={time}
        summary={`Top containers CPU over the ${during}`}
      />
      <LineChart
        title="Memory by container"
        at={history.at}
        series={history.items.map((item, index) => ({
          name: item.name,
          tone: CHART_TONES[index % CHART_TONES.length] ?? 'first',
          values: item.memory,
        }))}
        max={memMax}
        format={formatBytes}
        time={time}
        summary={`Top containers memory over the ${during}`}
      />
    </div>
  );
};

type ContainerCounts = {
  total: number;
  unhealthy: number;
  updatable: number;
  stopped: number;
};

const FilterPills: FC<{
  counts: ContainerCounts;
  filter: ContainerFilter;
  onFilter: (next: ContainerFilter) => void;
}> = ({ counts, filter, onFilter }) => {
  if (!counts.unhealthy && !counts.updatable && !counts.stopped) return null;

  return (
    <div className="server-filter-pills" role="group" aria-label="Container filters">
      <Button
        className={`button button-quiet server-filter-pill${filter === 'all' ? ' is-active' : ''}`}
        onPress={() => onFilter('all')}
      >
        All ({counts.total})
      </Button>
      {counts.unhealthy > 0 && (
        <Button
          className={`button button-quiet server-filter-pill server-filter-danger${filter === 'unhealthy' ? ' is-active' : ''}`}
          onPress={() => onFilter(filter === 'unhealthy' ? 'all' : 'unhealthy')}
        >
          Unhealthy ({counts.unhealthy})
        </Button>
      )}
      {counts.updatable > 0 && (
        <Button
          className={`button button-quiet server-filter-pill${filter === 'updatable' ? ' is-active' : ''}`}
          onPress={() => onFilter(filter === 'updatable' ? 'all' : 'updatable')}
        >
          Updates ({counts.updatable})
        </Button>
      )}
      {counts.stopped > 0 && (
        <Button
          className={`button button-quiet server-filter-pill${filter === 'stopped' ? ' is-active' : ''}`}
          onPress={() => onFilter(filter === 'stopped' ? 'all' : 'stopped')}
        >
          Stopped ({counts.stopped})
        </Button>
      )}
    </div>
  );
};

const ContainerControls: FC<{
  query: string;
  onQuery: (value: string) => void;
  filter: ContainerFilter;
  onFilter: (value: ContainerFilter) => void;
  sort: ContainerSort;
  onSort: (value: ContainerSort) => void;
  hostFilter: string;
  onHostFilter: (value: string) => void;
  showHost: boolean;
  hosts: readonly { id: string; name: string }[];
  counts: ContainerCounts;
}> = ({
  query,
  onQuery,
  filter,
  onFilter,
  sort,
  onSort,
  hostFilter,
  onHostFilter,
  showHost,
  hosts,
  counts,
}) => (
  <>
    <div className="server-containers-controls" data-vim-controls>
      <div className="server-containers-search">
        <Search size={14} aria-hidden="true" />
        <Input
          aria-label="Filter containers"
          className="input"
          placeholder={
            showHost
              ? 'Filter containers, hosts, images, ports…'
              : 'Filter containers, images, ports…'
          }
          value={query}
          onChange={(event) => onQuery(event.target.value)}
        />
      </div>
      <FilterPills counts={counts} filter={filter} onFilter={onFilter} />
      <RadioGroup
        aria-label="Sort containers"
        className="server-sort-group"
        orientation="horizontal"
        value={sort}
        onChange={(chosen) => {
          const next = SORTS.find((item) => item === chosen);

          if (next) onSort(next);
        }}
      >
        <div className="segmented server-sort-segmented">
          {SORTS.map((item) => (
            <Segment key={item} value={item}>
              {SORT_LABELS[item]}
            </Segment>
          ))}
        </div>
      </RadioGroup>
    </div>
    {showHost && hosts.length > 1 && (
      <div className="server-host-filters" role="group" aria-label="Filter by host">
        <Button
          className={`button button-quiet server-filter-pill${hostFilter === 'all' ? ' is-active' : ''}`}
          onPress={() => onHostFilter('all')}
        >
          All hosts
        </Button>
        {hosts.map((host) => (
          <Button
            key={host.id}
            className={`button button-quiet server-filter-pill${hostFilter === host.id ? ' is-active' : ''}`}
            onPress={() => onHostFilter(hostFilter === host.id ? 'all' : host.id)}
          >
            {host.name}
          </Button>
        ))}
      </div>
    )}
  </>
);

const ContainerRow: FC<{
  container: ContainerRowItem;
  busiest: number;
  showHost: boolean;
  hasMetadata: boolean;
  hasPorts: boolean;
  onInspect: (item: ContainerRowItem) => void;
}> = ({ container, busiest, showHost, hasMetadata, hasPorts, onInspect }) => {
  const health = container.health ?? 'none';

  return (
    <tr className="server-container-row">
      <th scope="row">
        <Button className="server-container-trigger" onPress={() => onInspect(container)}>
          <span
            className="container-health-dot"
            data-health={health}
            title={CONTAINER_HEALTH_TEXT[health]}
            aria-hidden="true"
          />
          <span className="mono server-container-name">{container.name}</span>
          {container.updatable && (
            <span
              className="container-update-icon"
              title="Image update available"
              aria-label="Image update available"
            >
              <ArrowUpCircle size={14} aria-hidden="true" />
            </span>
          )}
        </Button>
      </th>
      {showHost && (
        <td>
          <Link className="server-host-link" to="/servers/$id" params={{ id: container.systemId }}>
            {container.system}
          </Link>
        </td>
      )}
      {hasMetadata && (
        <td className="server-container-status" data-health={health} title={container.status}>
          {container.status ?? '—'}
        </td>
      )}
      {hasMetadata && (
        <td className="mono server-container-image" title={container.image}>
          {container.image ? shortImage(container.image) : '—'}
        </td>
      )}
      {hasPorts && (
        <td className="mono server-muted server-container-ports" title={container.ports}>
          {container.ports || '—'}
        </td>
      )}
      <td>
        <span className="server-container-cpu">
          <SegmentedTrack
            className="server-container-cpu-track"
            percent={Math.max(2, (container.cpu / busiest) * 100)}
            color={TONE_COLORS.normal}
          />
          <span>{formatContainerCpu(container.cpu)}</span>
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
};

const countContainers = (containers: readonly ContainerRowItem[]): ContainerCounts => ({
  total: containers.length,
  unhealthy: containers.filter((item) => item.health === 'unhealthy').length,
  updatable: containers.filter((item) => item.updatable).length,
  stopped: containers.filter((item) => isContainerStopped(item.status)).length,
});

const containerSummary = ({ total, unhealthy, updatable }: ContainerCounts) =>
  [
    `${total} ${total === 1 ? 'container' : 'containers'}`,
    unhealthy > 0 ? `${unhealthy} unhealthy` : undefined,
    updatable > 0 ? `${updatable} ${updatable === 1 ? 'update' : 'updates'}` : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

const ContainersGrid: FC<{
  containers: readonly ContainerRowItem[];
  busiest: number;
  showHost: boolean;
  hasMetadata: boolean;
  hasPorts: boolean;
  onInspect: (item: ContainerRowItem) => void;
}> = ({ containers, busiest, showHost, hasMetadata, hasPorts, onInspect }) => (
  <div className="server-table">
    <table>
      <thead>
        <tr>
          <th scope="col">Name</th>
          {showHost && <th scope="col">Host</th>}
          {hasMetadata && <th scope="col">Status</th>}
          {hasMetadata && <th scope="col">Image</th>}
          {hasPorts && <th scope="col">Ports</th>}
          <th scope="col">CPU</th>
          <th scope="col" className="server-number">
            Memory
          </th>
          <th scope="col" className="server-number">
            Network
          </th>
        </tr>
      </thead>
      <tbody data-vim-list="controls">
        {containers.map((container) => (
          <ContainerRow
            key={`${container.systemId}/${container.id ?? container.name}`}
            container={container}
            busiest={busiest}
            showHost={showHost}
            hasMetadata={hasMetadata}
            hasPorts={hasPorts}
            onInspect={onInspect}
          />
        ))}
      </tbody>
    </table>
  </div>
);

export const ContainerTable: FC<ContainerTableProps> = ({
  containers,
  showHost = false,
  hosts = [],
  initialLimit,
  onInspect,
}) => {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ContainerFilter>('all');
  const [hostFilter, setHostFilter] = useState<string>('all');
  const [sort, setSort] = useState<ContainerSort>('cpu');
  const [showAll, setShowAll] = useState(false);

  const titleId = useId();
  const counts = countContainers(containers);
  const hasMetadata = containers.some((item) => Boolean(item.image || item.status || item.health));
  const hasPorts = containers.some((item) => Boolean(item.ports));
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const filtered = containers
    .filter((item) => hostFilter === 'all' || item.systemId === hostFilter)
    .filter((item) => matchesFilter(item, filter))
    .filter((item) => matchesQuery(item, terms))
    .toSorted(compareContainers(sort));

  const isFiltered =
    Boolean(terms.length) || filter !== 'all' || hostFilter !== 'all' || sort !== 'cpu';

  const visible =
    initialLimit && !showAll && !isFiltered ? filtered.slice(0, initialLimit) : filtered;

  const busiest = Math.max(1, ...filtered.map((item) => item.cpu));

  return (
    <section className="server-panel" aria-labelledby={titleId}>
      <header className="server-panel-header">
        <h2 id={titleId}>Containers</h2>
        <span className="server-muted">{containerSummary(counts)}</span>
      </header>
      <ContainerControls
        query={query}
        onQuery={setQuery}
        filter={filter}
        onFilter={setFilter}
        sort={sort}
        onSort={setSort}
        hostFilter={hostFilter}
        onHostFilter={setHostFilter}
        showHost={showHost}
        hosts={hosts}
        counts={counts}
      />
      {visible.length === 0 ? (
        <Empty title="No matching containers">
          Try clearing a filter or searching for another container name or image.
        </Empty>
      ) : (
        <ContainersGrid
          containers={visible}
          busiest={busiest}
          showHost={showHost}
          hasMetadata={hasMetadata}
          hasPorts={hasPorts}
          onInspect={onInspect}
        />
      )}
      {initialLimit && !isFiltered && filtered.length > initialLimit && (
        <Button className="button button-quiet" data-vim-stop onPress={() => setShowAll(!showAll)}>
          {showAll ? 'Show fewer' : `Show all ${filtered.length}`}
        </Button>
      )}
    </section>
  );
};
