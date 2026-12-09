import { basename } from 'node:path';

import { TextAttributes } from '@opentui/core';
import { usePaneFocused } from '@visor/cli-shared/app/focus';
import { usePane } from '@visor/cli-shared/app/pane';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import type { SelectMenuItem } from '@visor/cli-shared/components/SelectMenu';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import type { ProxyOverview, RoutedWorktree } from '@visor/cli-shared/features/proxy/proxy-routes';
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

  return worktree.status?.running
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
      <span fg={status.color}>{`  ${status.label}`}</span>
      <span fg={hex.muted}>{`  ${worktree.mode === 'container' ? 'dev container' : 'host'}`}</span>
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
    ...hostRows(hex, controller, worktree.path, worktree.hosts),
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
  ...overview.orphans.flatMap((orphan): Row[] => [
    {
      label: orphan.workspace
        ? `Orphaned routes from ${basename(orphan.workspace)}`
        : `Routes from an unknown worktree ${orphan.key.slice(0, 8)}`,
      value: `orphan:${orphan.key}`,
      icon: icons.warning,
      iconColor: hex.warn,
      choose: () => controller.chooseOrphan(orphan),
    },
    ...hostRows(hex, controller, `orphan:${orphan.key}`, orphan.hosts),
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

const ConfirmOrphan = ({ controller }: StepProps) => {
  const hex = useHex();

  const { orphan } = controller.state;
  const hosts = orphan?.hosts ?? [];

  return (
    <Screen hints={CONFIRM_KEYS}>
      <text fg={hex.secondary}>
        {orphan?.workspace
          ? `${orphan.workspace} is gone, so nothing uses these routes.`
          : `No worktree of ${basename(controller.repo)} uses these routes, and they don't say which worktree wrote them. A removed worktree may have left them, or another repository's worktree that hasn't started since may use them.`}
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

  const running = worktree.status?.running === true;

  return (
    <Screen hints={MENU_KEYS}>
      <box flexDirection="column">
        <text fg={hex.text} attributes={TextAttributes.BOLD}>
          {`${worktree.mode === 'container' ? icons.docker : icons.worktree}  ${worktree.name}`}
        </text>
        <text fg={hex.muted}>
          {[
            running ? 'Running' : 'Stopped',
            worktree.mode === 'container' ? 'dev container' : 'host',
            worktree.branch,
          ].join(' · ')}
        </text>
      </box>
      <Outcome controller={controller} />
      {worktree.error && <text fg={hex.error}>{`${icons.error} ${worktree.error}`}</text>}
      {worktree.hosts.length > 0 && (
        <text fg={hex.blue}>{worktree.hosts.map((host) => `http://${host}`).join('\n')}</text>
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

export const Proxy = ({ onBack }: { onBack: () => void }) => {
  const controller = useProxy({ onBack });
  const { state, selected } = controller;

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

      return state.overview ? <Overview controller={controller} overview={state.overview} /> : null;
  }
};
