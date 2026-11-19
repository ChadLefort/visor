import { canCarryOn, type Run } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';
import { type ContextMenuSections, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button, IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { toast } from '@visor/ui/toast';
import { StatusIcon } from '@visor/ui/ui';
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
import { type FC, useState } from 'react';
import { Link, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { useProjectOf } from '@/web/chats/projects/useProjectOf';
import { ProgressSection } from '@/web/conversation/ProgressSection';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { LinkedInstanceBadge } from '@/web/instances/LinkedInstanceMark';

import { CarryOnDialog } from './CarryOnDialog';
import { CombineDialog } from './CombineDialog';
import { useRunPlace } from './instances';
import { MoveRunDialog } from './MoveRunDialog';
import { type RunWorkflows, useRunWorkflows } from './run-workflows';
import { canStopRun, combinableRuns, runDetail, runStatus } from './runs';
import { useStopRun } from './split-api';
import { useOpenRun } from './useOpenRun';
import './assets/runs-panel.css';

type RunActions = {
  open: (run: Run) => void;
  carryOn: (run: Run) => void;
  move: (run: Run) => void;
  stop: (run: Run) => void;
};

// A run that moved is done here, so it only opens.
const runMenu = (run: Run, { open, carryOn, move, stop }: RunActions): ContextMenuSections => [
  [
    { id: 'open', label: 'Open', icon: ExternalLink, onAction: () => open(run) },
    canCarryOn(run) && {
      id: 'carry-on',
      label: 'Carry on',
      icon: FastForward,
      onAction: () => carryOn(run),
    },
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

// The same items as a right-click on the row, for touch and the keyboard.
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

type RunItemProps = { run: Run; home?: string; actions: RunActions; workflows?: RunWorkflows };

const RunItem: FC<RunItemProps> = ({ run, home, actions, workflows }) => {
  const openMenu = useContextMenu();
  const projectOf = useProjectOf();
  const project = run.project && run.project !== home ? projectOf(run.project)?.name : undefined;
  const place = useRunPlace(run.instance);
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
  orchestrator: Pick<Ticket, 'key' | 'repository'>;
  runs: readonly Run[];
  /** Puts "Add a run" in the composer, since the agent proposes runs and the owner starts them. */
  onAddRun: () => void;
};

/** An orchestrator's runs, first in its details: each one's state, where it is and its menu. */
type PanelActionsProps = {
  combinable: readonly Run[];
  onCombine: () => void;
  onAddRun: () => void;
};

// Combine shows once two runs or more of a chat handed back branches in one project.
const PanelActions: FC<PanelActionsProps> = ({ combinable, onCombine, onAddRun }) => (
  <>
    {combinable.length > 1 && (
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

export const RunsPanel: FC<RunsPanelProps> = ({ orchestrator, runs, onAddRun }) => {
  const [moving, setMoving] = useState<Run>();
  const [carrying, setCarrying] = useState<Run>();
  const [combining, setCombining] = useState<readonly Run[]>();
  const workflows = useRunWorkflows();

  const { actions, unanswered } = useRunActions(orchestrator.key, {
    carryOn: setCarrying,
    move: setMoving,
  });

  const waiting = runs.filter((run) => run.state === 'waiting').length;
  const combinable = combinableRuns(runs);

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
            home={orchestrator.repository}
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
