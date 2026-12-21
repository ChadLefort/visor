import { basename } from 'node:path';

import { TextAttributes } from '@opentui/core';
import type { View } from '@visor/cli-shared/app/view';
import { Confirm } from '@visor/cli-shared/components/Confirm';
import { PaneLoader } from '@visor/cli-shared/components/PaneLoader';
import { SelectMenu } from '@visor/cli-shared/components/SelectMenu';
import { SuccessMessage } from '@visor/cli-shared/components/SuccessMessage';
import type { DevWorktree } from '@visor/cli-shared/features/dev-containers/dev-containers';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import { WorktreeCreate } from '../worktrees/create/WorktreeCreate';
import { Endpoints, FailureDetails, Progress, Screen, useRetryKeys, WorktreeOption } from './parts';
import { ALL_SERVICES, NEW_WORKTREE, useDevContainers } from './useDevContainers';
import type { DevContainersController } from './useDevContainers';

const MENU_KEYS = [
  { key: 'j/k', label: 'Move' },
  { key: 'enter', label: 'Choose' },
  { key: 'h', label: 'Back' },
];

const RETRY_KEYS = [
  { key: 'r', label: 'Retry' },
  { key: 'h', label: 'Back' },
];

const CONFIRM_KEYS = [
  { key: 'y/n', label: 'Choose' },
  { key: 'enter', label: 'Confirm' },
];

const WorktreeTitle = ({ worktree }: { worktree: DevWorktree }) => {
  const hex = useHex();

  return (
    <box flexDirection="row" gap={1}>
      <text flexShrink={0} width={2} fg={hex.info}>
        {icons.docker}
      </text>
      <text fg={hex.text} attributes={TextAttributes.BOLD}>
        {worktree.name}
      </text>
    </box>
  );
};

type StepProps = { controller: DevContainersController };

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

const Pick = ({ controller }: StepProps) => {
  const hex = useHex();

  const { worktrees } = controller.state;
  const nameWidth = Math.max(0, ...worktrees.map(({ name }) => name.length));

  useViewKeyboard((event) => {
    if (event.eventType === 'press' && event.name === 'r') void controller.load();
  });

  return (
    <Screen hints={[...MENU_KEYS.slice(0, 2), { key: 'r', label: 'Refresh' }, MENU_KEYS[2]]}>
      <text fg={hex.secondary}>
        Run a worktree in a dev container, or start one in a new worktree.
      </text>
      <SelectMenu
        onBack={controller.onBack}
        onSelect={controller.choose}
        items={[
          {
            label: 'New worktree…',
            value: NEW_WORKTREE,
            icon: icons.worktree,
            iconColor: hex.purple,
          },
          ...worktrees.map((worktree) => ({
            label: worktree.name,
            value: worktree.path,
            icon: worktree.mode === 'container' ? icons.docker : icons.worktree,
            iconColor: worktree.mode === 'container' ? hex.info : hex.purple,
            renderLabel: (focused: boolean) => (
              <WorktreeOption worktree={worktree} nameWidth={nameWidth} focused={focused} />
            ),
          })),
        ]}
      />
    </Screen>
  );
};

const ELSEWHERE = {
  host: {
    title: 'runs on the host',
    reason: 'It has packages installed or managed services run on the host',
  },
  vm: { title: 'runs in a VM', reason: 'Its packages are installed in its VM' },
};

const WorktreeElsewhere = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  const { title, reason } = ELSEWHERE[worktree.mode === 'vm' ? 'vm' : 'host'];

  return (
    <Screen hints={MENU_KEYS}>
      <text fg={hex.warn} attributes={TextAttributes.BOLD}>
        {`${icons.warning}  ${worktree.name} ${title}`}
      </text>
      <text fg={hex.secondary}>
        {reason}, and a worktree keeps the runtime it started with, so it can't move into a dev
        container. Start one in a new worktree, or remove this one and set it up again.
      </text>
      <SelectMenu
        onBack={controller.toPick}
        onSelect={(value) => {
          if (value === NEW_WORKTREE) controller.choose(NEW_WORKTREE);
          else if (value === 'remove') controller.removeWorktree();
          else controller.toPick();
        }}
        items={[
          {
            label: 'New worktree…',
            value: NEW_WORKTREE,
            icon: icons.worktree,
            iconColor: hex.purple,
          },
          { label: 'Remove a worktree…', value: 'remove', icon: icons.trash, iconColor: hex.error },
          { label: 'Back', value: 'back', icon: icons.back, iconColor: hex.muted },
        ]}
      />
    </Screen>
  );
};

const Services = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  return (
    <Screen hints={MENU_KEYS}>
      <WorktreeTitle worktree={worktree} />
      <text fg={hex.secondary}>
        What should run in its container? Each service brings the ones it depends on.
      </text>
      <SelectMenu
        onBack={controller.toPick}
        onSelect={controller.chooseServices}
        items={[
          { label: 'All services', value: ALL_SERVICES, icon: icons.rocket, iconColor: hex.error },
          ...controller.state.catalog.map((service) => ({
            label: `${service.id}  ${service.kind}`,
            value: service.id,
            icon: service.kind === 'api' ? icons.terminal : icons.globe,
            iconColor: service.kind === 'api' ? hex.success : hex.blue,
          })),
        ]}
      />
    </Screen>
  );
};

const GenericConfig = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  return (
    <Screen hints={CONFIRM_KEYS}>
      <WorktreeTitle worktree={worktree} />
      <text fg={hex.warn} attributes={TextAttributes.BOLD}>
        {`${icons.lightbulb}  ${basename(controller.repo)} has no dev container config`}
      </text>
      <text fg={hex.secondary}>
        visor starts its generic Node 24 container instead. It installs with the repository's
        lockfile and runs its dev script on port 3000. Add .devcontainer/devcontainer.json to use
        your own.
      </text>
      <Confirm
        message="Start the generic container?"
        onConfirm={controller.startGeneric}
        onCancel={controller.toPick}
      />
    </Screen>
  );
};

const managedActions = (hex: CliColors, worktree: DevWorktree) => [
  ...(worktree.status?.running
    ? [
        { label: 'Restart', value: 'restart', icon: icons.refresh, iconColor: hex.primary },
        { label: 'Stop', value: 'stop', icon: icons.stop, iconColor: hex.warn },
      ]
    : [{ label: 'Start', value: 'start', icon: icons.rocket, iconColor: hex.success }]),
  ...(worktree.error
    ? [{ label: 'Stop', value: 'stop', icon: icons.stop, iconColor: hex.warn }]
    : []),
  { label: 'Remove dev container…', value: 'remove', icon: icons.trash, iconColor: hex.error },
];

const Manage = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  const { flash, notes } = controller.state;
  const project = worktree.status?.container?.project;

  return (
    <Screen hints={MENU_KEYS}>
      <box flexDirection="column">
        <WorktreeTitle worktree={worktree} />
        <text fg={hex.muted}>
          {[
            worktree.status?.running ? 'Running' : 'Stopped',
            worktree.branch,
            project && `container ${project}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </text>
      </box>
      {flash && <SuccessMessage message={flash} />}
      {worktree.error && <text fg={hex.error}>{`${icons.error} ${worktree.error}`}</text>}
      {worktree.status?.running && worktree.status.services.length > 0 && (
        <Endpoints services={worktree.status.services} />
      )}
      {notes.length > 0 && <text fg={hex.muted}>{notes.join('\n')}</text>}
      <SelectMenu
        onBack={controller.toPick}
        onSelect={controller.manage}
        items={managedActions(hex, worktree)}
      />
    </Screen>
  );
};

const ConfirmRemove = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  return (
    <Screen hints={CONFIRM_KEYS}>
      <WorktreeTitle worktree={worktree} />
      <text fg={hex.secondary}>
        {`Docker removes its containers, network and data volumes, with any database in them. The worktree and its branch stay at ${worktree.path}.`}
      </text>
      <Confirm
        message={`Remove ${worktree.name}'s dev container?`}
        defaultValue={false}
        onConfirm={controller.remove}
        onCancel={controller.toManage}
      />
    </Screen>
  );
};

const Removed = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const hex = useHex();

  return (
    <Screen hints={MENU_KEYS}>
      <SuccessMessage message={`Removed ${worktree.name}'s dev container`} />
      <text fg={hex.secondary}>
        {`The worktree and its branch are still at ${worktree.path}. Its next start sets up a fresh container.`}
      </text>
      <SelectMenu
        onBack={() => void controller.load()}
        onSelect={(value) => {
          if (value === 'remove') controller.removeWorktree();
          else void controller.load();
        }}
        items={[
          {
            label: 'Remove the worktree too…',
            value: 'remove',
            icon: icons.trash,
            iconColor: hex.error,
          },
          {
            label: 'Back to dev containers',
            value: 'back',
            icon: icons.back,
            iconColor: hex.muted,
          },
        ]}
      />
    </Screen>
  );
};

const Failed = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  useRetryKeys(controller.retry, () => void controller.load());

  return (
    <Screen hints={RETRY_KEYS}>
      <WorktreeTitle worktree={worktree} />
      {controller.state.failure && <FailureDetails failure={controller.state.failure} />}
    </Screen>
  );
};

const WorktreeStep = ({ controller, worktree }: StepProps & { worktree: DevWorktree }) => {
  const { state } = controller;

  switch (state.step) {
    case 'elsewhere':
      return <WorktreeElsewhere controller={controller} worktree={worktree} />;
    case 'services':
      return <Services controller={controller} worktree={worktree} />;
    case 'generic-config':
      return <GenericConfig controller={controller} worktree={worktree} />;
    case 'running':
      return (
        <Screen hints={[]}>
          <WorktreeTitle worktree={worktree} />
          <Progress stages={state.stages} stage={state.stage} startedAt={state.startedAt} />
        </Screen>
      );
    case 'manage':
      return <Manage controller={controller} worktree={worktree} />;
    case 'confirm-remove':
      return <ConfirmRemove controller={controller} worktree={worktree} />;
    case 'removed':
      return <Removed controller={controller} worktree={worktree} />;
    case 'failed':
      return <Failed controller={controller} worktree={worktree} />;
    default:
      return null;
  }
};

type DevContainersProps = {
  onBack: () => void;
  onNavigate: (view: View) => void;
};

export const DevContainers = ({ onBack, onNavigate }: DevContainersProps) => {
  const controller = useDevContainers({ onBack, onNavigate });
  const { state } = controller;

  switch (state.step) {
    case 'loading':
      return <PaneLoader label="Checking Docker and worktrees..." />;
    case 'no-docker':
      return (
        <LoadFailed
          controller={controller}
          title="Docker isn't running"
          detail="Dev containers run in Docker. Start Docker Desktop, then press r to check again."
        />
      );
    case 'load-error':
      return <LoadFailed controller={controller} title={state.loadError} />;
    case 'pick':
      return <Pick controller={controller} />;
    case 'create':
      return <WorktreeCreate onBack={controller.toPick} onChosen={controller.created} />;
    default:
      return state.selected ? (
        <WorktreeStep controller={controller} worktree={state.selected} />
      ) : (
        <Pick controller={controller} />
      );
  }
};
