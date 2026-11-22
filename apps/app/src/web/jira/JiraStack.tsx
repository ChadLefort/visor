import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createLink, useNavigate } from '@tanstack/react-router';
import {
  boardStatusNames,
  JIRA_KEY,
  type JiraIssue,
  type JiraLane,
  onLane,
} from '@visor/shared/jira-panel';
import { reachableStatuses } from '@visor/shared/jira-reachable';
import { errorText } from '@visor/ui/api';
import { Link2, ListChecks } from 'lucide-react';
import { type FC, useState } from 'react';
import { DropZone, isTextDropItem, Link as AriaLink, useDragAndDrop } from 'react-aria-components';

import { BoardCardList, BoardMoveControls } from '@/web/board/BoardColumn';

import { JiraStatus, JiraStatusDot } from './JiraStatus';
import { PersonAvatar } from './PersonAvatar';
import { transitionsOptions } from './queries';
import { useJiraBoard } from './useJiraBoard';

const CARD_TYPE = 'application/x-visor-jira-card';

// A router link that takes its own press, so following it inside a card doesn't open the card.
const CardLink = createLink(AriaLink);

/** A board column as Visor shows it: its name and the statuses it holds, in Jira's order. */
export type JiraBoardColumn = { title: string; lanes: JiraLane[] };

type JiraStackProps = {
  column: JiraBoardColumn;
  issues: JiraIssue[];
  linked: (issue: JiraIssue) => boolean;
  pending: boolean;
  onMove: (key: string, status: string) => void;
  /** While a card is dragged, the column's statuses it can be dropped into. */
  zones?: string[];
  /** Called with the dragged card's key as a drag starts, and with none as it ends. */
  onDrag: (key?: string) => void;
};

// Drag data can come from anywhere, so only a single issue key is read from it.
const droppedKey = async (items: Parameters<typeof isTextDropItem>[0][]) => {
  const [item] = items;

  if (items.length !== 1 || !item || !isTextDropItem(item) || !item.types.has(CARD_TYPE)) return;

  const key = await item.getText(CARD_TYPE).catch(() => '');

  return JIRA_KEY.test(key) ? key : undefined;
};

// Cards drag out of the stack; only the drop zones a drag opens take them.
const useCardDrag = (pending: boolean, onDrag: JiraStackProps['onDrag']) => {
  const { dragAndDropHooks } = useDragAndDrop<JiraIssue>({
    isDisabled: pending,
    getItems: (_keys, items) =>
      items.map((issue) => ({ [CARD_TYPE]: issue.key, 'text/plain': issue.key })),
    getAllowedDropOperations: () => ['move'],
    onDragStart: ({ keys }) => onDrag(String([...keys][0])),
    onDragEnd: () => onDrag(),
  });

  return dragAndDropHooks;
};

// One status a dragged card can move to, named as Jira names it.
const StatusZone: FC<{ status: string; onDrop: (key: string) => void }> = ({ status, onDrop }) => (
  <DropZone
    className="jira-drop-zone"
    aria-label={status}
    getDropOperation={(types) => (types.has(CARD_TYPE) ? 'move' : 'cancel')}
    onDrop={(event) => {
      void droppedKey(event.items).then((key) => key && onDrop(key));
    }}
  >
    <JiraStatusDot status={status} />
    {status}
  </DropZone>
);

type CardMovesProps = Pick<JiraStackProps, 'pending' | 'onMove'> & { issue: JiraIssue };

// The card's drag handle and Move menu, which reads the issue's transitions as it opens and offers
// the board's statuses they lead to, as a drag does.
const CardMoves: FC<CardMovesProps> = ({ issue, pending, onMove }) => {
  const [open, setOpen] = useState(false);
  const statuses = boardStatusNames(useJiraBoard());
  const transitions = useQuery({ ...transitionsOptions(issue.key, issue.status), enabled: open });

  const moves = transitions.data ? reachableStatuses(statuses, issue.status, transitions.data) : [];

  const empty = transitions.error
    ? errorText(transitions.error)
    : transitions.isPending
      ? 'Reading statuses…'
      : 'No other statuses from here.';

  return (
    <BoardMoveControls
      name={issue.key}
      pending={pending}
      moves={moves.map((status) => ({ id: status, label: `Move to ${status}` }))}
      onMove={(status) => onMove(issue.key, String(status))}
      onOpenChange={setOpen}
      empty={empty}
    />
  );
};

// Reads a card's transitions as a hand reaches for it, pressing on the card or focusing its drag
// handle or Move menu, so a drag usually opens with the zones it can reach rather than every one.
const usePrefetchMoves = (issues: JiraIssue[]) => {
  const client = useQueryClient();

  return (target: EventTarget, within = '[data-board-card]') => {
    const card = target instanceof Element ? target.closest(within) : null;
    const key = card?.closest('[data-board-card]')?.getAttribute('data-board-card');
    const issue = issues.find((item) => item.key === key);

    if (issue) void client.prefetchQuery(transitionsOptions(issue.key, issue.status));
  };
};

// What a card is called: its summary, then whose sub-task it is.
const cardName = ({ summary, parent }: JiraIssue) =>
  parent ? `${summary}, sub-task of ${parent.key} ${parent.summary}` : summary;

// A board column's cards in one stack, as Jira shows it. A card in any status but the column's
// first says which, and while a card is dragged the column splits into a zone per status it can
// reach.
export const JiraStack: FC<JiraStackProps> = ({
  column,
  issues,
  linked,
  pending,
  onMove,
  zones,
  onDrag,
}) => {
  const navigate = useNavigate();
  const board = useJiraBoard();
  const dragAndDropHooks = useCardDrag(pending, onDrag);
  const prefetch = usePrefetchMoves(issues);
  const [first] = column.lanes;
  const chip = (issue: JiraIssue) => first !== undefined && !onLane(board, first, issue);

  return (
    <div
      className="jira-stack"
      onPointerDown={(event) => prefetch(event.target)}
      onFocus={(event) => prefetch(event.target, '.board-move-controls')}
    >
      <BoardCardList
        label={`${column.title} issues`}
        cards={issues}
        idOf={(issue) => issue.key}
        textOf={cardName}
        dragAndDropHooks={dragAndDropHooks}
        empty="Nothing here"
        onOpen={(key) => {
          void navigate({ to: '/jira/$key', params: { key } });
        }}
        dependencies={[board, first, pending, linked, onMove]}
      >
        {(issue) => (
          <>
            <CardMoves issue={issue} pending={pending} onMove={onMove} />
            <JiraCard issue={issue} linked={linked(issue)} chip={chip(issue)} />
          </>
        )}
      </BoardCardList>
      {Boolean(zones?.length) && (
        <div className="jira-drop-zones">
          {zones?.map((status) => (
            <StatusZone key={status} status={status} onDrop={(key) => onMove(key, status)} />
          ))}
        </div>
      )}
    </div>
  );
};

type JiraCardProps = {
  issue: JiraIssue;
  linked: boolean;
  /** Whether the card names its status, being in one of its column's later ones. */
  chip: boolean;
};

// Names the issue a sub-task belongs to, its summary cut short to the card's width.
const SubtaskOf: FC<{ parent: NonNullable<JiraIssue['parent']> }> = ({ parent }) => (
  <span className="jira-card-parent">
    Sub-task of{' '}
    <CardLink className="mono jira-card-parent-key" to="/jira/$key" params={{ key: parent.key }}>
      {parent.key}
    </CardLink>{' '}
    <span className="jira-card-parent-summary" title={parent.summary}>
      {parent.summary}
    </span>
  </span>
);

const SubtaskCount: FC<{ count: NonNullable<JiraIssue['subtaskCount']> }> = ({
  count: { done, total },
}) => (
  <span className="jira-card-subtasks">
    <ListChecks size={14} aria-hidden="true" />
    {done} of {total} {total === 1 ? 'sub-task' : 'sub-tasks'} done
  </span>
);

const JiraCard: FC<JiraCardProps> = ({ issue, linked, chip }) => (
  <article className="board-card jira-card" data-mine={issue.mine || undefined}>
    <span className="jira-card-top">
      <span className="jira-card-key">
        <span className="mono board-card-id">{issue.key}</span>
        {chip && <JiraStatus status={issue.status} category={issue.statusCategory} />}
      </span>
      {linked && <Link2 size={14} aria-label="Linked to a chat" />}
    </span>
    {issue.parent && <SubtaskOf parent={issue.parent} />}
    <span className="jira-card-title">{issue.summary}</span>
    {issue.subtaskCount && <SubtaskCount count={issue.subtaskCount} />}
    <span className="jira-card-bottom">
      <span className="jira-card-assignee">
        <PersonAvatar person={issue.assignee} size={22} />
        {issue.assignee?.name ?? 'Unassigned'}
      </span>
      {issue.priority && <span className="jira-priority">{issue.priority}</span>}
    </span>
  </article>
);
