import { worksInVm } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Run } from '@visor/shared/workflow/orchestration';
import type { WorkflowsForRuns } from '@visor/shared/workflow/run-workflows';
import { canStopRun, runDetail, runStatus } from '@visor/shared/workflow/runs';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import { StatusIcon } from '@visor/ui/feedback/ui';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { toast } from '@visor/ui/toasts/toast';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import {
  ArrowRightLeft,
  Ellipsis,
  ExternalLink,
  FastForward,
  Layers,
  Plus,
  Square,
} from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Link, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useProjectOf } from '~/web/chats/projects/useProjectOf';
import { ProgressSection } from '~/web/conversation/ProgressSection';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { LinkedInstanceBadge } from '~/web/instances/LinkedInstanceMark';

import { CarryOnDialog } from './CarryOnDialog';
import { CombineDialog } from './CombineDialog';
import { useRunPlace } from './instances';
import { MoveRunDialog } from './MoveRunDialog';
import { useRunWorkflows } from './run-workflows';
import { useStopRun } from './split-api';
import { useOpenRun } from './useOpenRun';
import './assets/runs-panel.css';

type Orchestrator = Pick<Ticket, 'key' | 'repository' | 'workspace'>;

type RunActions = {
  open: (run: Run) => void;
  carryOn: (run: Run) => void;
  move?: (run: Run) => void;
  stop: (run: Run) => void;
};

const runMenu = (run: Run, { open, carryOn, move, stop }: RunActions): ContextMenuSections => [
  [
    { id: 'open', label: 'Open', icon: ExternalLink, onAction: () => open(run) },
    Boolean(run.carryOn) && {
      id: 'carry-on',
      label: 'Carry on',
      icon: FastForward,
      onAction: () => carryOn(run),
    },
    move &&
      canStopRun(run) && {
        id: 'move',
        label: 'Move to another instance',
        icon: ArrowRightLeft,
        onAction: () => move(run),
      },
  ],
  [
    canStopRun(run) && {
      id: 'stop',
      label: 'Stop',
      icon: Square,
      tone: 'danger',
      onAction: () => stop(run),
    },
  ],
];

type RunMoreProps = { run: Run; sections: ContextMenuSections };

const RunMore: FC<RunMoreProps> = ({ run, sections }) => {
  const items = sections.flat().filter((item) => item !== false && item !== undefined);

  return (
    <MenuTrigger>
      <IconButton label={`More for ${run.title}`} className="run-panel-more">
        <Ellipsis size={16} aria-hidden="true" />
      </IconButton>
      <ResponsivePopover title={run.title} className="popover" placement="bottom end">
        <Menu aria-label={run.title} className="run-actions-menu">
          {items.map(({ id, label, icon: Icon, tone, onAction }) => (
            <MenuItem key={id} id={id} textValue={label} onAction={onAction} data-tone={tone}>
              {Icon && <Icon size={16} aria-hidden="true" />}
              <Text slot="label">{label}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

type RunItemProps = {
  run: Run;
  orchestrator: Orchestrator;
  actions: RunActions;
  workflows?: WorkflowsForRuns;
};

const RunItem: FC<RunItemProps> = ({ run, orchestrator, actions, workflows }) => {
  const openMenu = useContextMenu();
  const projectOf = useProjectOf();
  const elsewhere = run.project !== orchestrator.repository;
  const project = run.project && elsewhere ? projectOf(run.project)?.name : undefined;
  const linkedPlace = useRunPlace(run.instance);
  const place = worksInVm(orchestrator) ? run.instance : linkedPlace;
  const { status, label } = runStatus(run);
  const detail = runDetail(run, { project, place: place?.name }, workflows?.stops(run));
  const sections = runMenu(run, actions);

  return (
    <li className={run.state === 'working' ? 'progress-active' : undefined}>
      <div
        className="run-panel-row"
        data-state={run.state}
        data-context-menu
        onContextMenu={(event) => openMenu?.(event, sections)}
      >
        <StatusIcon status={status} label={label} />
        {place && <LinkedInstanceBadge url={place.url} name={place.name} />}
        <span className="run-panel-text">
          <Link
            className="run-panel-title"
            aria-label={detail ? `${run.title}, ${detail}` : run.title}
            onPress={() => actions.open(run)}
            {...{ [VIM.item]: true }}
          >
            {run.title}
          </Link>
          {detail && <span className="run-panel-detail">{detail}</span>}
          {run.note && <span className="run-panel-note">{run.note}</span>}
        </span>
        <RunMore run={run} sections={sections} />
      </div>
    </li>
  );
};

const useRunActions = (key: string, dialogs: Pick<RunActions, 'carryOn' | 'move'>) => {
  const opener = useOpenRun();
  const stop = useStopRun(key);

  const actions: RunActions = {
    open: opener.open,
    ...dialogs,
    stop: (run) =>
      stop.mutate(run.key, {
        onError: (error) => toast.error(`Couldn't stop ${run.title}`, { error }),
      }),
  };

  return { actions, unanswered: opener.unanswered };
};

type RunsPanelProps = {
  orchestrator: Orchestrator;
  runs: readonly Run[];
  combinable?: readonly string[];
  onAddRun: () => void;
};

type PanelActionsProps = {
  combinable: readonly Run[];
  onCombine: () => void;
  onAddRun: () => void;
};

const PanelActions: FC<PanelActionsProps> = ({ combinable, onCombine, onAddRun }) => (
  <>
    {combinable.length > 0 && (
      <Button className="button button-quiet progress-action" onPress={onCombine}>
        <Layers size={14} aria-hidden="true" />
        Combine into one stack
      </Button>
    )}
    <Button className="button button-quiet progress-action" onPress={onAddRun}>
      <Plus size={14} aria-hidden="true" />
      Add a run
    </Button>
  </>
);

export const RunsPanel: FC<RunsPanelProps> = ({
  orchestrator,
  runs,
  combinable: combinableKeys,
  onAddRun,
}) => {
  const [moving, setMoving] = useState<Run>();
  const [carrying, setCarrying] = useState<Run>();
  const [combining, setCombining] = useState<readonly Run[]>();
  const workflows = useRunWorkflows();

  const { actions, unanswered } = useRunActions(orchestrator.key, {
    carryOn: setCarrying,
    move: worksInVm(orchestrator) ? undefined : setMoving,
  });

  const waiting = runs.filter((run) => run.state === 'waiting').length;
  const combinable = runs.filter((run) => combinableKeys?.includes(run.key));

  if (!runs.length) return null;

  return (
    <ProgressSection
      id="runs"
      label="Runs"
      openByDefault
      title={
        <>
          Runs{' '}
          <span>
            · {runs.length}
            {waiting > 0 && ` · ${waiting} ${waiting === 1 ? 'needs' : 'need'} you`}
          </span>
        </>
      }
      action={
        <PanelActions
          combinable={combinable}
          onCombine={() => setCombining(combinable)}
          onAddRun={onAddRun}
        />
      }
    >
      <ul className="progress-tree run-panel">
        {runs.map((run) => (
          <RunItem
            key={run.key}
            run={run}
            orchestrator={orchestrator}
            actions={actions}
            workflows={workflows}
          />
        ))}
      </ul>
      <InstanceUnanswered name={unanswered} />
      <MoveRunDialog
        orchestrator={orchestrator}
        run={moving}
        onClose={() => setMoving(undefined)}
      />
      <CarryOnDialog
        orchestrator={orchestrator.key}
        run={carrying}
        onClose={() => setCarrying(undefined)}
      />
      <CombineDialog
        orchestrator={orchestrator.key}
        runs={combining}
        onClose={() => setCombining(undefined)}
      />
    </ProgressSection>
  );
};
