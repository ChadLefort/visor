import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { formatBytes } from '@visor/shared/bytes';
import { SERVER_RANGE_SPANS, SERVER_RANGES } from '@visor/shared/integrations/beszel';
import type { ContainerInspectInfo, ServerRange } from '@visor/shared/integrations/beszel';
import {
  CONTAINER_HEALTH_TEXT,
  formatContainerCpu,
  formatPercent,
  formatRate,
  niceBytes,
  shortImage,
  timeLabel,
} from '@visor/shared/integrations/beszel-format';
import type { ServerContainer } from '@visor/shared/integrations/beszel-system';
import {
  CopyButton,
  IconButton,
  Input,
  Modal,
  RefreshButton,
  SegmentTab,
} from '@visor/ui/controls/controls';
import { Bone } from '@visor/ui/feedback/Skeleton';
import { Empty } from '@visor/ui/feedback/ui';
import { ArrowUpCircle, Clock, Search, X } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Dialog,
  Heading,
  ModalOverlay,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components';

import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { ChartSkeleton, LineChart } from './charts';
import { NetworkRate, RangePicker } from './parts';
import { containerDetailOptions, containerInfoOptions, containerLogsOptions } from './queries';

import '@visor/ui/dialogs/assets/form-modal.css';

export type InspectedContainer = {
  systemId: string;
  systemName: string;
  container: ServerContainer;
};

type ContainerInspectorProps = {
  target: InspectedContainer;
  initialRange?: ServerRange;
  showHostLink?: boolean;
  onClose: () => void;
};

const TIMESTAMP_PREFIX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\s+/;

const cpuAxisTop = (values: readonly number[]) => {
  const peak = Math.max(10, ...values);

  if (peak <= 10) return 10;

  if (peak <= 25) return 25;

  return peak <= 50 ? 50 : Math.ceil(peak / 20) * 20;
};

const MetricsTab: FC<{
  target: InspectedContainer;
  range: ServerRange;
  onRangeChange: (range: ServerRange) => void;
}> = ({ target, range, onRangeChange }) => {
  const ref = target.container.id ?? target.container.name;
  const query = useQuery(containerDetailOptions(target.systemId, ref, range));
  const detail = query.data;
  const time = timeLabel(range);
  const during = SERVER_RANGE_SPANS[range];

  if (query.isPending) {
    return (
      <div className="container-inspector-section">
        <div className="container-inspector-toolbar">
          <RangePicker ranges={SERVER_RANGES} value={range} onChange={onRangeChange} />
        </div>
        <div className="container-inspector-charts">
          <ChartSkeleton title="CPU" />
          <ChartSkeleton title="Memory" />
          <ChartSkeleton title="Network" legend={200} />
        </div>
      </div>
    );
  }

  if (query.error || !detail) return <QueryErrorNotice query={query} />;

  const { series, container } = detail;
  const memMax = niceBytes(Math.max(container.memory, ...series.memory));

  const netMax = niceBytes(
    Math.max(container.recv, container.sent, ...series.recv, ...series.sent),
  );

  return (
    <div className="container-inspector-section">
      <div className="container-inspector-toolbar">
        <RangePicker ranges={SERVER_RANGES} value={range} onChange={onRangeChange} />
      </div>
      {series.at.length === 0 ? (
        <Empty title="No container history yet">
          Beszel has no recorded samples for this container over the {during}.
        </Empty>
      ) : (
        <div className="container-inspector-charts">
          <LineChart
            title="CPU"
            now={formatContainerCpu(container.cpu)}
            at={series.at}
            series={[{ name: 'CPU', tone: 'first', values: series.cpu }]}
            max={cpuAxisTop(series.cpu)}
            format={formatPercent}
            time={time}
            summary={`${container.name} CPU over the ${during}`}
          />
          <LineChart
            title="Memory"
            now={formatBytes(container.memory)}
            at={series.at}
            series={[{ name: 'Memory', tone: 'first', values: series.memory }]}
            max={memMax}
            format={formatBytes}
            time={time}
            summary={`${container.name} memory over the ${during}`}
          />
          <LineChart
            title="Network"
            at={series.at}
            series={[
              { name: 'Received', tone: 'first', values: series.recv },
              { name: 'Sent', tone: 'second', values: series.sent },
            ]}
            max={netMax}
            format={formatRate}
            time={time}
            summary={`${container.name} network over the ${during}`}
          />
        </div>
      )}
    </div>
  );
};

const LogsViewer: FC<{
  logs: string;
  truncated?: boolean;
  fetching: boolean;
  onRefresh: () => void;
}> = ({ logs, truncated, fetching, onRefresh }) => {
  const [filter, setFilter] = useState('');
  const [showTimestamps, setShowTimestamps] = useState(true);
  const rawLines = logs ? logs.split('\n') : [];
  const trimmedFilter = filter.trim().toLowerCase();

  const visibleLines = rawLines
    .map((line) => (showTimestamps ? line : line.replace(TIMESTAMP_PREFIX, '')))
    .filter((line) => !trimmedFilter || line.toLowerCase().includes(trimmedFilter));

  const output = visibleLines.join('\n');

  return (
    <div className="container-inspector-section">
      <div className="container-inspector-toolbar">
        <div className="search-field search-field-inline">
          <Search size={17} aria-hidden="true" />
          <Input
            aria-label="Filter logs"
            placeholder="Filter log lines…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </div>
        <div className="container-inspector-actions">
          <Button
            className={`button button-quiet${showTimestamps ? ' is-active' : ''}`}
            onPress={() => setShowTimestamps(!showTimestamps)}
          >
            <Clock size={14} aria-hidden="true" />
            Timestamps
          </Button>
          <CopyButton label="Copy logs" value={output} />
          <RefreshButton label="Refresh logs" fetching={fetching} onRefresh={onRefresh} />
        </div>
      </div>
      {truncated && (
        <p className="server-muted container-inspector-note">
          Showing the latest tail of container output.
        </p>
      )}
      {visibleLines.length === 0 ? (
        <Empty title={trimmedFilter ? 'No matching log lines' : 'No log output yet'}>
          {trimmedFilter
            ? `Nothing in the recent tail matched “${filter.trim()}”.`
            : 'This container has not written recent stdout or stderr lines.'}
        </Empty>
      ) : (
        <pre className="container-logs-output mono" data-vim-scroll>
          {output}
        </pre>
      )}
    </div>
  );
};

const LogsTab: FC<{ target: InspectedContainer }> = ({ target }) => {
  const containerId = target.container.id;

  const query = useQuery({
    ...containerLogsOptions(target.systemId, containerId ?? ''),
    enabled: Boolean(containerId),
  });

  if (!containerId) {
    return (
      <Empty title="Logs unavailable">
        This container has no Docker ID from Beszel. Update your Beszel hub and agent to view
        container logs.
      </Empty>
    );
  }

  if (query.isPending) {
    return (
      <div className="container-inspector-section">
        <Bone height={280} className="bone-box" />
      </div>
    );
  }

  if (query.error) return <QueryErrorNotice query={query} />;

  if (!query.data?.available) {
    return (
      <Empty title="Logs unavailable">
        {query.data?.reason ?? 'Beszel did not return logs for this container.'}
      </Empty>
    );
  }

  return (
    <LogsViewer
      logs={query.data.logs}
      truncated={query.data.truncated}
      fetching={query.isFetching}
      onRefresh={() => void query.refetch()}
    />
  );
};

const InspectFact: FC<{ label: string; value?: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => {
  if (!value) return null;

  return (
    <div className="container-inspect-row">
      <dt>{label}</dt>
      <dd className={mono ? 'mono' : undefined}>{value}</dd>
    </div>
  );
};

const InspectRuntimeCard: FC<{ info: ContainerInspectInfo }> = ({ info }) => {
  const command = [...(info.entrypoint ?? []), ...(info.command ?? [])].join(' ');

  const restartPolicy = info.restartPolicy?.name
    ? info.restartPolicy.maxRetries
      ? `${info.restartPolicy.name} (max ${info.restartPolicy.maxRetries})`
      : info.restartPolicy.name
    : undefined;

  return (
    <section className="container-inspect-card">
      <h3>Runtime</h3>
      <dl className="container-inspect-list">
        <InspectFact label="Container ID" value={info.id} mono />
        <InspectFact label="Image" value={info.image} mono />
        <InspectFact label="Image ID" value={info.imageId} mono />
        <InspectFact label="State" value={info.state?.status} />
        <InspectFact label="Health" value={info.state?.health} />
        <InspectFact
          label="Restarts"
          value={
            info.state?.restartCount !== undefined ? String(info.state.restartCount) : undefined
          }
        />
        <InspectFact label="Restart policy" value={restartPolicy} mono />
        <InspectFact label="Platform" value={info.platform} mono />
        <InspectFact label="User" value={info.user} mono />
        <InspectFact label="Working dir" value={info.workingDir} mono />
        <InspectFact label="Network mode" value={info.networkMode} mono />
        <InspectFact label="Command" value={command || undefined} mono />
      </dl>
    </section>
  );
};

const InspectDetails: FC<{ info: ContainerInspectInfo }> = ({ info }) => (
  <div className="container-inspect-grid">
    <InspectRuntimeCard info={info} />
    {info.compose && (
      <section className="container-inspect-card">
        <h3>Docker Compose</h3>
        <dl className="container-inspect-list">
          <InspectFact label="Project" value={info.compose.project} mono />
          <InspectFact label="Service" value={info.compose.service} mono />
          <InspectFact label="Directory" value={info.compose.workingDir} mono />
        </dl>
      </section>
    )}
    {info.ports.length > 0 && (
      <section className="container-inspect-card">
        <h3>Ports</h3>
        <ul className="container-inspect-items mono">
          {info.ports.map((port) => (
            <li key={`${port.hostIp ?? ''}:${port.hostPort ?? ''}->${port.containerPort}`}>
              {port.hostPort
                ? `${port.hostIp && port.hostIp !== '0.0.0.0' ? `${port.hostIp}:` : ''}${port.hostPort} → ${port.containerPort}`
                : port.containerPort}
            </li>
          ))}
        </ul>
      </section>
    )}
    {info.networks.length > 0 && (
      <section className="container-inspect-card">
        <h3>Networks</h3>
        <dl className="container-inspect-list">
          {info.networks.map((network) => (
            <InspectFact
              key={network.name}
              label={network.name}
              value={
                [network.ipAddress, network.gateway && `gw ${network.gateway}`]
                  .filter(Boolean)
                  .join(' · ') || 'Connected'
              }
              mono
            />
          ))}
        </dl>
      </section>
    )}
    {info.mounts.length > 0 && (
      <section className="container-inspect-card container-inspect-wide">
        <h3>Mounts</h3>
        <ul className="container-inspect-items mono">
          {info.mounts.map((mount) => (
            <li
              key={`${mount.type ?? ''}:${mount.source ?? ''}->${mount.destination}`}
              className="container-mount-item"
            >
              <span>
                {mount.source ? `${mount.source} → ${mount.destination}` : mount.destination}
              </span>
              <span className="server-muted">
                {[mount.type, mount.rw === false ? 'ro' : mount.rw === true ? 'rw' : undefined]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </section>
    )}
  </div>
);

const InspectTab: FC<{ target: InspectedContainer }> = ({ target }) => {
  const containerId = target.container.id;

  const query = useQuery({
    ...containerInfoOptions(target.systemId, containerId ?? ''),
    enabled: Boolean(containerId),
  });

  if (!containerId) {
    return (
      <Empty title="Inspect unavailable">
        This container has no Docker ID from Beszel. Update your Beszel hub and agent to inspect
        containers.
      </Empty>
    );
  }

  if (query.isPending) {
    return (
      <div className="container-inspector-section">
        <Bone height={220} className="bone-box" />
      </div>
    );
  }

  if (query.error) return <QueryErrorNotice query={query} />;

  if (!query.data?.available || !query.data.info) {
    return (
      <Empty title="Inspect unavailable">
        {query.data?.reason ?? 'Beszel did not return inspect details for this container.'}
      </Empty>
    );
  }

  return <InspectDetails info={query.data.info} />;
};

const InspectorHeader: FC<{
  target: InspectedContainer;
  showHostLink: boolean;
  onClose: () => void;
}> = ({ target: { container, systemId, systemName }, showHostLink, onClose }) => {
  const health = container.health ?? 'none';

  return (
    <header className="container-inspector-header">
      <div className="container-inspector-title">
        <div className="container-inspector-heading">
          <Heading slot="title" className="mono">
            {container.name}
          </Heading>
          {health !== 'none' && (
            <span className="container-health-pill" data-health={health}>
              <span className="container-health-dot" aria-hidden="true" />
              {CONTAINER_HEALTH_TEXT[health]}
            </span>
          )}
          {container.updatable && (
            <span className="container-update-pill">
              <ArrowUpCircle size={13} aria-hidden="true" />
              Update available
            </span>
          )}
        </div>
        <p className="container-inspector-subtitle">
          {showHostLink ? (
            <Link to="/servers/$id" params={{ id: systemId }} onClick={onClose}>
              {systemName}
            </Link>
          ) : (
            <span>{systemName}</span>
          )}
          {container.status && <span> · {container.status}</span>}
          {container.image && (
            <span className="mono" title={container.image}>
              {' '}
              · {shortImage(container.image)}
            </span>
          )}
        </p>
      </div>
      <div className="container-inspector-header-actions">
        {container.id && <CopyButton label="Copy container ID" value={container.id} />}
        <IconButton label="Close" slot="close" onPress={onClose}>
          <X size={20} />
        </IconButton>
      </div>
    </header>
  );
};

const InspectorSummary: FC<{ container: ServerContainer }> = ({ container }) => (
  <div className="container-inspector-summary">
    <div>
      <span className="container-stat-label">CPU</span>
      <strong className="mono">{formatContainerCpu(container.cpu)}</strong>
    </div>
    <div>
      <span className="container-stat-label">Memory</span>
      <strong className="mono">{formatBytes(container.memory)}</strong>
    </div>
    <div>
      <span className="container-stat-label">Network</span>
      <strong className="mono">
        <NetworkRate network={{ recv: container.recv, sent: container.sent }} />
      </strong>
    </div>
    {container.ports && (
      <div>
        <span className="container-stat-label">Ports</span>
        <strong className="mono">{container.ports}</strong>
      </div>
    )}
  </div>
);

export const ContainerInspector: FC<ContainerInspectorProps> = ({
  target,
  initialRange = '1h',
  showHostLink = false,
  onClose,
}) => {
  const [range, setRange] = useState<ServerRange>(initialRange);
  const [tab, setTab] = useState<'metrics' | 'logs' | 'inspect'>('metrics');

  return (
    <ModalOverlay
      className="form-modal-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Modal className="form-modal dialog-modal container-inspector-modal">
        <Dialog className="form-modal-dialog" aria-label={target.container.name}>
          <InspectorHeader target={target} showHostLink={showHostLink} onClose={onClose} />
          <InspectorSummary container={target.container} />
          <div className="form-modal-body container-inspector-body">
            <Tabs
              selectedKey={tab}
              onSelectionChange={(key) => {
                if (key === 'metrics' || key === 'logs' || key === 'inspect') setTab(key);
              }}
              className="container-inspector-tabs"
            >
              <TabList aria-label="Container views" className="segmented">
                <SegmentTab id="metrics">Metrics</SegmentTab>
                <SegmentTab id="logs">Logs</SegmentTab>
                <SegmentTab id="inspect">Inspect</SegmentTab>
              </TabList>
              <TabPanel id="metrics" className="container-inspector-panel">
                <MetricsTab target={target} range={range} onRangeChange={setRange} />
              </TabPanel>
              <TabPanel id="logs" className="container-inspector-panel">
                <LogsTab target={target} />
              </TabPanel>
              <TabPanel id="inspect" className="container-inspector-panel">
                <InspectTab target={target} />
              </TabPanel>
            </Tabs>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};
