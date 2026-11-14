import { useQueryClient } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { LocalTask } from '@visor/shared/tasks/local-tasks';
import type { BoardCard } from '@visor/shared/tasks/task-board';
import { supportsRepository, type WorkspaceRuntime } from '@visor/shared/types';
import { type ContextMenuItem, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button } from '@visor/ui/controls';
import { toast } from '@visor/ui/toast';
import { Status } from '@visor/ui/ui';
import { type FC, useState } from 'react';

import { refreshDashboard } from '@/web/data/update-dashboard';
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import { WorkspaceRuntimeChoice } from '@/web/runs/WorkspaceRuntimeChoice';
import { plainText } from '@/web/shared/plain-text';
import { JiraCandidate } from '@/web/tickets/SidebarTickets';

import { cardMenuSections } from './card-menu';
import { DeleteLocalTask } from './DeleteLocalTask';
import { useLocalTaskActions } from './hooks';
import { CODING_SCOPE, GENERAL_SCOPE } from './scopes';

type TaskCardProps = {
  card: BoardCard;
  dashboard: Dashboard;
  moveMenu: ContextMenuItem;
  onEdit: (task: LocalTask) => void;
  onSelect: (key: string) => void;
  onDeleted?: (id: string) => void;
};

type LocalTaskActions = ReturnType<typeof useLocalTaskActions>;

const useStartTask = (card: BoardCard, onSelect: (key: string) => void) => {
  const actions = useLocalTaskActions(card.id);
  const [workspaceRuntime, setWorkspaceRuntime] = useState<WorkspaceRuntime>('host');
  const client = useQueryClient();

  const start = () => {
    if (!card.task || actions.pending) return;

    actions
      .mutateAsync({ action: 'start', input: { revision: card.task.revision, workspaceRuntime } })
      .then(
        async (result) => {
          if (!result || !('key' in result)) return;

          // The dashboard decides where an item opens, so it has to list the new one first.
          await refreshDashboard(client);
          onSelect(result.key);
        },
        (error: unknown) => toast.error(`Couldn't start ${card.title}`, { error }),
      );
  };

  return { actions, start, workspaceRuntime, setWorkspaceRuntime };
};

type CardLabelsProps = {
  card: BoardCard;
};

const CardLabels: FC<CardLabelsProps> = ({ card }) => {
  const repository = card.task?.repository ?? card.ticket?.repository;

  return (
    <div className="board-card-labels">
      <span className="badge">{card.source === 'jira' ? 'Jira' : 'Local'}</span>
      {repository ? (
        <span className="badge" title={repository}>
          {repositoryName(repository)}
        </span>
      ) : (
        <span className="badge">{!supportsRepository(card) ? 'General' : 'Coding'}</span>
      )}
    </div>
  );
};

type PlanningNoteProps = {
  card: BoardCard;
};

const PlanningNote: FC<PlanningNoteProps> = ({ card }) => {
  if (!card.defaultColumn || card.defaultColumn === card.column) return null;

  return (
    <p className="board-planning-note">
      Planning lane · Default: {card.defaultColumn}. Execution unchanged.
    </p>
  );
};

type CardHeadingProps = {
  card: BoardCard;
  onSelect: (key: string) => void;
};

const CardHeading: FC<CardHeadingProps> = ({ card, onSelect }) => (
  <>
    <h3>
      {card.ticket ? (
        <Button className="board-card-open" onPress={() => onSelect(card.ticket?.key ?? card.id)}>
          {card.title}
        </Button>
      ) : (
        card.title
      )}
    </h3>
    <div className="board-card-meta">
      {card.source === 'jira' && <span className="board-card-id mono">{card.id}</span>}
      {card.ticket && <Status status={card.ticket.status} />}
      {card.task?.chat && (
        <Button className="text-button" onPress={() => onSelect(card.task?.chat ?? '')}>
          From chat
        </Button>
      )}
    </div>
  </>
);

type CardDetailsProps = {
  card: BoardCard;
  draft?: LocalTask;
  actions: LocalTaskActions;
  deleting: boolean;
  onDeletingChange: (open: boolean) => void;
  onStart: () => void;
  workspaceRuntime: WorkspaceRuntime;
  onRuntimeChange: (mode: WorkspaceRuntime) => void;
  onEdit: (task: LocalTask) => void;
  onSelect: (key: string) => void;
  onDeleted?: (id: string) => void;
};

const CardDetails: FC<CardDetailsProps> = ({
  card,
  draft,
  actions,
  deleting,
  onDeletingChange,
  onStart,
  workspaceRuntime,
  onRuntimeChange,
  onEdit,
  onSelect,
  onDeleted,
}) => (
  <>
    <CardHeading card={card} onSelect={onSelect} />
    {draft?.body && <p className="board-card-body">{plainText(draft.body)}</p>}
    {draft && (
      <p className="task-scope">{!supportsRepository(card) ? GENERAL_SCOPE : CODING_SCOPE}</p>
    )}
    {card.task?.ticketKey && !card.ticket && (
      <p role="status">Started. Runtime state is unavailable; refresh to recover it.</p>
    )}
    <div className="board-card-actions">
      {draft && (
        <>
          <Button
            className="button button-quiet"
            isDisabled={actions.pending}
            onPress={() => onEdit(draft)}
          >
            Edit
          </Button>
          <WorkspaceRuntimeChoice
            value={workspaceRuntime}
            onChange={onRuntimeChange}
            isDisabled={actions.pending}
          />
          <Button className="button button-approve" isDisabled={actions.pending} onPress={onStart}>
            {actions.pending ? 'Starting...' : 'Start'}
          </Button>
        </>
      )}
      {card.source === 'local' && card.task && (
        <DeleteLocalTask
          task={card.task}
          onDeleted={onDeleted}
          isOpen={deleting}
          onOpenChange={onDeletingChange}
        />
      )}
    </div>
  </>
);

const useCardActions = (props: TaskCardProps) => {
  const { card, moveMenu, onEdit, onSelect } = props;
  const start = useStartTask(card, onSelect);
  const openMenu = useContextMenu();
  const [deleting, setDeleting] = useState(false);
  const draft = card.task && !card.task.ticketKey && !card.ticket ? card.task : undefined;

  const onContextMenu = (event: React.MouseEvent) =>
    openMenu?.(
      event,
      cardMenuSections({
        card,
        moveMenu,
        canStart: !start.actions.pending,
        onOpen: () => onSelect(card.ticket?.key ?? card.id),
        onStart: start.start,
        onEdit: () => {
          if (draft) onEdit(draft);
        },
        onDelete: () => setDeleting(true),
      }),
    );

  return { ...start, deleting, setDeleting, draft, onContextMenu };
};

export const TaskCard: FC<TaskCardProps> = (props) => {
  const { card, dashboard, onEdit, onSelect, onDeleted } = props;

  const {
    actions,
    start,
    workspaceRuntime,
    setWorkspaceRuntime,
    deleting,
    setDeleting,
    draft,
    onContextMenu,
  } = useCardActions(props);

  const jiraDisabled = !dashboard.jira.enabled || !dashboard.jira.baseline;

  return (
    <article
      className="board-card"
      aria-label={`${card.title}, ${card.source === 'jira' ? 'Jira' : 'Local'}, ${card.kind}`}
      onContextMenu={onContextMenu}
    >
      <CardLabels card={card} />
      <PlanningNote card={card} />
      {card.candidate ? (
        <JiraCandidate candidate={card.candidate} onSelect={onSelect} isDisabled={jiraDisabled} />
      ) : (
        <CardDetails
          card={card}
          draft={draft}
          actions={actions}
          deleting={deleting}
          onDeletingChange={setDeleting}
          onStart={start}
          workspaceRuntime={workspaceRuntime}
          onRuntimeChange={setWorkspaceRuntime}
          onEdit={onEdit}
          onSelect={onSelect}
          onDeleted={onDeleted}
        />
      )}
    </article>
  );
};
