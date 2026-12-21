import { basename } from 'node:path';

import { TextAttributes } from '@opentui/core';
import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { usePane } from '@visor/cli-shared/app/pane';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import { staleLabel } from '@visor/cli-shared/features/proxy/proxy-routes';
import type {
  ProxyOverview,
  RoutedWorktree,
  ServiceRoute,
  StaleRoutes,
} from '@visor/cli-shared/features/proxy/proxy-routes';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { Screen, useRetryKeys } from '../dev-containers/parts';
import { useProxy } from './useProxy';
import type { ProxyController } from './useProxy';

const MENU_KEYS = [
  { key: 'j/k', label: 'Move' },
  { key: 'enter', label: 'Choose' },
  { key: 'h', label: 'Back' },
];

const OVERVIEW_KEYS = [...MENU_KEYS.slice(0, 2), { key: 'r', label: 'Refresh' }, MENU_KEYS[2]];

const RETRY_KEYS = [
  { key: 'r', label: 'Retry' },
  { key: 'h', label: 'Back' },
];

const CONFIRM_KEYS = [
  { key: 'y/n', label: 'Choose' },
  { key: 'enter', label: 'Confirm' },
];

const OVERVIEW_CHROME = 8;

const MODE_LABELS: Record<RoutedWorktree['mode'], string> = {
  host: 'host',
  new: 'host',
  container: 'dev container',
  vm: 'VM',
};

const STATE_LABELS: Record<string, string> = {
  running: 'running',
  exited: 'stopped',
  created: 'stopped',
  missing: 'not created',
};

type StepProps = { controller: ProxyController };

const ProxyState = ({ overview }: { overview: ProxyOverview }) => {
  const hex = useHex();

  const running = overview.state === 'running';

  return (
    <box flexDirection="column">
      <text wrapMode="none" truncate>
        <span fg={hex.info}>{`${icons.globe}  `}</span>
        <span fg={hex.text} attributes={TextAttributes.BOLD}>
          Proxy
        </span>
        <span fg={running ? hex.success : hex.warn}>
          {`  ${STATE_LABELS[overview.state] ?? overview.state}`}
        </span>
      </text>
      <text fg={hex.muted} wrapMode="none" truncate>
        {`Dashboard ${overview.dashboard}`}
      </text>
    </box>
  );
};

const Outcome = ({ controller }: StepProps) => {
  const hex = useHex();

  const { flash, error } = controller.state;

  return (
    <>
      {flash && <SuccessMessage message={flash} />}
      {error && <text fg={hex.error}>{`${icons.error} ${error}`}</text>}
    </>
  );
};

const worktreeStatus = (hex: CliColors, worktree: RoutedWorktree) => {
  if (worktree.error) return { label: 'status unknown', color: hex.error };

  return worktree.running.length
    ? { label: 'running', color: hex.primary }
    : { label: 'stopped', color: hex.muted };
};

const WorktreeRow = ({ worktree, focused }: { worktree: RoutedWorktree; focused: boolean }) => {
  const hex = useHex();

  const active = usePaneFocused();
  const lit = focused && active;
  const status = worktreeStatus(hex, worktree);

  return (
    <text wrapMode="none" truncate>
      <span fg={lit ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
        {worktree.name}
      </span>
      <span fg={hex.blue}>{`  ${worktree.host ?? 'no name yet'}`}</span>
      <span fg={status.color}>{`  ${status.label}`}</span>
      <span fg={hex.muted}>{`  ${MODE_LABELS[worktree.mode]}`}</span>
    </text>
  );
};

type Row = SelectMenuItem & { choose: () => void };

const hostRows = (hex: CliColors, controller: ProxyController, owner: string, hosts: string[]) =>
  hosts.map((host): Row => ({
    label: `  http://${host}`,
    value: `${owner}:${host}`,
    icon: icons.globe,
    iconColor: hex.blue,
    choose: () => controller.open(`http://${host}`),
  }));

const SERVERS = { managed: 'managed', terminal: 'terminal run' } as const;

const ServiceRow = ({ route, focused }: { route: ServiceRoute; focused: boolean }) => {
  const hex = useHex();

  const active = usePaneFocused();

  return (
    <text wrapMode="none" truncate>
      <span fg={focused && active ? hex.primary : hex.blue}>
        {route.host ? `  http://${route.host}` : `  ${route.service}`}
      </span>
      {route.host && <span fg={hex.muted}>{`  ${route.service}`}</span>}
      <span fg={route.server ? hex.success : hex.muted}>
        {`  ${route.server ? SERVERS[route.server] : 'stopped'}`}
      </span>
    </text>
  );
};

const serviceRows = (hex: CliColors, controller: ProxyController, worktree: RoutedWorktree) =>
  worktree.services.map((route): Row => ({
    label: route.host ?? route.service,
    value: `${worktree.path}:${route.service}`,
    icon: route.server ? icons.globe : icons.stop,
    iconColor: route.server ? hex.blue : hex.muted,
    renderLabel: (focused: boolean) => <ServiceRow route={route} focused={focused} />,
    choose: () => controller.chooseService(worktree.path, route.service),
  }));

const proxyRows = (hex: CliColors, controller: ProxyController, overview: ProxyOverview): Row[] => [
  ...(overview.state === 'running'
    ? [
        {
          label: 'Restart the proxy',
          value: 'restart',
          icon: icons.refresh,
          iconColor: hex.primary,
          choose: controller.restartProxy,
        },
        {
          label: 'Stop the proxy…',
          value: 'stop',
          icon: icons.stop,
          iconColor: hex.warn,
          choose: controller.confirmStopProxy,
        },
      ]
    : [
        {
          label: 'Start the proxy',
          value: 'start',
          icon: icons.rocket,
          iconColor: hex.success,
          choose: controller.startProxy,
        },
      ]),
  {
    label: 'Open the dashboard',
    value: 'dashboard',
    icon: icons.gauge,
    iconColor: hex.blue,
    choose: () => controller.open(overview.dashboard),
  },
];

const routeRows = (hex: CliColors, controller: ProxyController, overview: ProxyOverview) => [
  ...overview.worktrees.flatMap((worktree): Row[] => [
    {
      label: worktree.name,
      value: worktree.path,
      icon: worktree.mode === 'container' ? icons.docker : icons.worktree,
      iconColor: worktree.mode === 'container' ? hex.info : hex.purple,
      renderLabel: (focused: boolean) => <WorktreeRow worktree={worktree} focused={focused} />,
      choose: () => controller.chooseWorktree(worktree.path),
    },
    ...serviceRows(hex, controller, worktree),
  ]),
  ...overview.others.flatMap((other): Row[] => [
    {
      label: `Another repository's worktree: ${other.workspace}`,
      value: `other:${other.key}`,
      icon: icons.worktree,
      iconColor: hex.muted,
      choose: () => controller.open(`http://${other.hosts[0]}`),
    },
    ...hostRows(hex, controller, `other:${other.key}`, other.hosts),
  ]),
  ...overview.stale.flatMap((stale): Row[] => [
    {
      label: staleLabel(stale),
      value: `stale:${stale.key}`,
      icon: icons.warning,
      iconColor: hex.warn,
      choose: () => controller.chooseOrphan(stale),
    },
    ...hostRows(hex, controller, `stale:${stale.key}`, stale.hosts),
  ]),
];

const Overview = ({ controller, overview }: StepProps & { overview: ProxyOverview }) => {
  const hex = useHex();

  const { height } = usePane();
  const routes = routeRows(hex, controller, overview);
  const rows = [...proxyRows(hex, controller, overview), ...routes];

  useViewKeyboard((event) => {
    if (event.eventType === 'press' && event.name === 'r') void controller.load();
  });

  return (
    <Screen hints={OVERVIEW_KEYS}>
      <ProxyState overview={overview} />
      <Outcome controller={controller} />
      <SelectMenu
        items={rows}
        visibleCount={Math.max(3, height - OVERVIEW_CHROME)}
        onBack={controller.onBack}
        onSelect={(value) => rows.find((row) => row.value === value)?.choose()}
      />
      {routes.length === 0 && <text fg={hex.muted}>No worktree routes yet</text>}
    </Screen>
  );
};

const LoadFailed = ({
  controller,
  title,
  detail,
}: StepProps & { title: string; detail?: string }) => {
  const hex = useHex();

  useRetryKeys(() => void controller.load(), controller.onBack);

  return (
    <Screen hints={RETRY_KEYS}>
      <text fg={hex.error} attributes={TextAttributes.BOLD}>
        {`${icons.error} ${title}`}
      </text>
      {detail && <text fg={hex.secondary}>{detail}</text>}
    </Screen>
  );
};

const ConfirmStop = ({ controller }: StepProps) => {
  const hex = useHex();

  return (
    <Screen hints={CONFIRM_KEYS}>
      <text fg={hex.secondary}>
        Every worktree loses its .localhost names until the proxy starts again. Their services keep
        running on their ports.
      </text>
      <Confirm
        message="Stop the proxy?"
        defaultValue={false}
        onConfirm={controller.stopProxy}
        onCancel={controller.toOverview}
      />
    </Screen>
  );
};

const STALE_REASONS: Record<StaleRoutes['reason'], (stale: StaleRoutes, repo: string) => string> = {
  stale: ({ workspace }) =>
    `Nothing serves these names any more: the run or stack in ${workspace} that wrote them has stopped.`,
  gone: ({ workspace }) => `${workspace} is gone, so nothing uses these routes.`,
  unknown: (_, repo) =>
    `No worktree of ${basename(repo)} uses these routes, and they don't say which worktree wrote them. A removed worktree may have left them, or another repository's worktree that hasn't started since may use them.`,
};

const ConfirmOrphan = ({ controller }: StepProps) => {
  const hex = useHex();

  const { orphan } = controller.state;
  const hosts = orphan?.hosts ?? [];

  return (
    <Screen hints={CONFIRM_KEYS}>
      <text fg={hex.secondary}>
        {orphan ? STALE_REASONS[orphan.reason](orphan, controller.repo) : ''}
      </text>
      {hosts.length > 0 && (
        <text fg={hex.blue}>{hosts.map((host) => `http://${host}`).join('\n')}</text>
      )}
      <Confirm
        message="Remove these routes?"
        defaultValue={false}
        onConfirm={controller.removeOrphan}
        onCancel={controller.toOverview}
      />
    </Screen>
  );
};

const Worktree = ({ controller, worktree }: StepProps & { worktree: RoutedWorktree }) => {
  const hex = useHex();

  const running = worktree.running.length > 0;

  return (
    <Screen hints={MENU_KEYS}>
      <box flexDirection="column">
        <text fg={hex.text} attributes={TextAttributes.BOLD}>
          {`${worktree.mode === 'container' ? icons.docker : icons.worktree}  ${worktree.name}`}
        </text>
        <text fg={hex.muted}>
          {[
            worktree.host ?? 'no name yet',
            running ? 'Running' : 'Stopped',
            MODE_LABELS[worktree.mode],
            worktree.branch,
          ].join(' · ')}
        </text>
      </box>
      <Outcome controller={controller} />
      {worktree.error && <text fg={hex.error}>{`${icons.error} ${worktree.error}`}</text>}
      {worktree.services.length > 0 && (
        <text fg={hex.blue}>
          {worktree.services
            .map(
              (route) =>
                `${route.host ? `http://${route.host}` : route.service}  ${route.server ? SERVERS[route.server] : 'stopped'}`,
            )
            .join('\n')}
        </text>
      )}
      <SelectMenu
        onBack={controller.toOverview}
        onSelect={(value) => {
          if (value === 'start') controller.startWorktree();
          else if (value === 'stop') controller.stopWorktree();
          else controller.toOverview();
        }}
        items={[
          running
            ? { label: 'Stop its services', value: 'stop', icon: icons.stop, iconColor: hex.warn }
            : {
                label: 'Start its services',
                value: 'start',
                icon: icons.rocket,
                iconColor: hex.success,
              },
          { label: 'Back', value: 'back', icon: icons.back, iconColor: hex.muted },
        ]}
      />
    </Screen>
  );
};

const serviceNote = (worktree: RoutedWorktree, route: ServiceRoute) => {
  if (route.server === 'terminal') {
    return `A terminal run serves it (process ${route.pid}). Stop it there.`;
  }

  if (worktree.mode === 'container') {
    return 'A dev container starts and stops as a whole, so choose the worktree to start or stop it.';
  }

  return route.host ? undefined : 'Starting it names the worktree.';
};

const serviceActions = (hex: CliColors, worktree: RoutedWorktree, route: ServiceRoute) => [
  ...(route.server && route.host
    ? [{ label: 'Open it', value: 'open', icon: icons.globe, iconColor: hex.blue }]
    : []),
  ...(worktree.mode === 'container' || route.server === 'terminal'
    ? []
    : route.server
      ? [{ label: 'Stop it', value: 'stop', icon: icons.stop, iconColor: hex.warn }]
      : [{ label: 'Start it', value: 'start', icon: icons.rocket, iconColor: hex.success }]),
  { label: 'Back', value: 'back', icon: icons.back, iconColor: hex.muted },
];

const Service = ({
  controller,
  worktree,
  route,
}: StepProps & { worktree: RoutedWorktree; route: ServiceRoute }) => {
  const hex = useHex();

  const note = serviceNote(worktree, route);

  return (
    <Screen hints={MENU_KEYS}>
      <box flexDirection="column">
        <text fg={hex.text} attributes={TextAttributes.BOLD}>
          {`${icons.globe}  ${route.host ? `http://${route.host}` : route.service}`}
        </text>
        <text fg={hex.muted}>
          {[
            route.service,
            worktree.name,
            route.server ? `served by ${SERVERS[route.server]}` : 'stopped',
          ].join(' · ')}
        </text>
      </box>
      <Outcome controller={controller} />
      {note && <text fg={hex.secondary}>{note}</text>}
      <SelectMenu
        onBack={controller.toOverview}
        onSelect={(value) => {
          if (value === 'open') controller.open(`http://${route.host}`);
          else if (value === 'start') controller.startService();
          else if (value === 'stop') controller.stopService();
          else controller.toOverview();
        }}
        items={serviceActions(hex, worktree, route)}
      />
    </Screen>
  );
};

export const Proxy = ({ onBack }: { onBack: () => void }) => {
  const controller = useProxy({ onBack });
  const { state, selected, selectedService } = controller;

  switch (state.step) {
    case 'loading':
      return <PaneLoader label="Checking Docker and the proxy..." />;
    case 'busy':
      return <PaneLoader label={state.busy} />;
    case 'no-docker':
      return (
        <LoadFailed
          controller={controller}
          title="Docker isn't running"
          detail="The proxy runs in Docker. Start Docker Desktop, then press r to check again."
        />
      );
    case 'load-error':
      return <LoadFailed controller={controller} title={state.loadError} />;
    case 'confirm-stop':
      return <ConfirmStop controller={controller} />;
    case 'confirm-orphan':
      return <ConfirmOrphan controller={controller} />;
    default:
      if (state.step === 'worktree' && selected) {
        return <Worktree controller={controller} worktree={selected} />;
      }

      if (state.step === 'service' && selected && selectedService) {
        return <Service controller={controller} worktree={selected} route={selectedService} />;
      }

      return state.overview ? <Overview controller={controller} overview={state.overview} /> : null;
  }
};
