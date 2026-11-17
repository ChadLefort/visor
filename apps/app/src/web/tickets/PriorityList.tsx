import { NEEDS_YOU_SHOWN, type NeedsYouItem } from '@visor/shared/needs-you';
import type { NeedDismissal, NeedDismissalMode } from '@visor/shared/needs-you-dismissals';
import { isChat, type Project, type Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useState } from 'react';

import { ChatItem } from '@/web/chats/ChatItem';
import { useProjectOf } from '@/web/chats/projects/useProjectOf';
import { ConversationList } from '@/web/conversation-list/ConversationList';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { withoutLinkedRuns } from '@/web/orchestration/fold';
import { type LayoutFold } from '@/web/preferences/layout';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { SectionToggle } from '@/web/shared/SectionToggle';
import type { NeedsShape } from '@/web/shell/sidebar-shape';
import { SkeletonMore, SkeletonRows } from '@/web/shell/SidebarListSkeleton';

import { linkedRowKey, openRemoteWaiting } from './attention';
import { DismissedNeeds } from './DismissedNeeds';
import type { priorityItems } from './filters';
import type { RemoteItem, useLinkedItems } from './linked-items';
import { LinkedRow } from './LinkedRow';
import { NeedsYouRow } from './NeedsYouRow';
import { TicketItem } from './TicketItem';

// Needs you shows about this many rows, what's starting or due first, then the agents', and Show
// more has the rest.

type PriorityListProps = {
  items: Pick<ReturnType<typeof priorityItems<Ticket>>, 'waiting' | 'working'>;
  remote: ReturnType<typeof useLinkedItems>;
  /** Events starting soon and due to-dos before the agents' rows, then Jira handoffs and reviews. */
  handoffs?: NeedsYouItem[];
  /** What the owner put aside, for Show dismissed. */
  dismissed?: NeedDismissal[];
  onDismiss?: (item: NeedsYouItem, mode: NeedDismissalMode) => void;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
  /**
   * Needs you as it last settled, while a read it lists from is still coming: bones hold the rows
   * and buttons that haven't landed yet, so reads answering in any order move nothing below it.
   */
  pending?: NeedsShape;
  waiting?: boolean;
  working?: boolean;
};

type GroupProps = {
  title: string;
  items: Ticket[];
  remote: RemoteItem[];
  handoffs?: NeedsYouItem[];
  limit?: number;
  fold: Extract<LayoutFold, 'priorityCollapsed' | 'workingCollapsed'>;
  /** Marks each chat with its project, where chats from every project mix. */
  showProjects?: boolean;
} & Pick<
  PriorityListProps,
  'dismissed' | 'onDismiss' | 'selected' | 'onSelect' | 'onNavigate' | 'pending'
>;

type PendingProps = { pending: NeedsShape; shown: number; more: boolean; dismissed: boolean };

// What hasn't landed yet of what Needs you showed last time: its rows past those here, then Show
// more and Show dismissed when they aren't here yet.
const Pending: FC<PendingProps> = ({ pending, shown, more, dismissed }) => {
  const rows = Math.max(0, pending.rows - shown);

  return (
    <>
      {rows > 0 && (
        <SkeletonRows rows={rows} className="ticket-list needs-pending" label="Loading Needs you" />
      )}
      {pending.more && !more && <SkeletonMore />}
      {pending.dismissed && !dismissed && <SkeletonMore />}
    </>
  );
};

type Rows = Pick<GroupProps, 'items' | 'remote'> & { handoffs: NeedsYouItem[] };

// The rows that fit in `room`, in their order. An event about to start or a due to-do can't wait
// behind Show more.
const fitting = ({ handoffs, items, remote }: Rows, room: number) => {
  const timely = handoffs.filter((item) => item.kind === 'event' || item.kind === 'todo');
  const soon = timely.slice(0, room);
  const local = items.slice(0, room - soon.length);
  const linked = remote.slice(0, room - soon.length - local.length);

  const others = handoffs
    .filter((item) => item.kind !== 'event' && item.kind !== 'todo')
    .slice(0, room - soon.length - local.length - linked.length);

  return { soon, local, linked, others };
};

const holds = (pending?: NeedsShape) =>
  Boolean(pending && (pending.rows || pending.more || pending.dismissed));

const Group: FC<GroupProps> = ({
  title,
  items,
  remote,
  handoffs = [],
  dismissed = [],
  onDismiss,
  limit,
  fold,
  showProjects,
  selected,
  onSelect,
  onNavigate,
  pending,
}) => {
  const { collapsed, listId, onToggle } = useSectionFold(fold);
  const projectOf = useProjectOf();
  const [more, setMore] = useState(false);
  const total = items.length + remote.length + handoffs.length;

  if (!total && !dismissed.length && !holds(pending)) return null;

  const room = more || !limit ? total : limit;
  const { soon, local, linked, others } = fitting({ handoffs, items, remote }, room);

  return (
    <>
      <div className="ticket-heading">
        <SectionToggle
          label={title}
          count={total}
          collapsed={collapsed}
          controls={listId}
          onToggle={onToggle}
        />
      </div>
      <ConversationList
        id={listId}
        className="ticket-list priority-list"
        aria-label={title}
        hidden={collapsed}
        selected={selected}
        unselectable={[...remote.map(linkedRowKey), ...handoffs.map((item) => item.id)]}
      >
        {soon.map((item) => (
          <NeedsYouRow key={item.id} item={item} onNavigate={onNavigate} onDismiss={onDismiss} />
        ))}
        {local.map((item) => (
          <PriorityRow
            key={item.key}
            item={item}
            selected={selected}
            onSelect={onSelect}
            project={showProjects ? projectOf(item.repository) : undefined}
          />
        ))}
        {linked.map((item) => (
          <LinkedRow key={linkedRowKey(item)} item={item} onSelect={onSelect} />
        ))}
        {others.map((item) => (
          <NeedsYouRow key={item.id} item={item} onNavigate={onNavigate} onDismiss={onDismiss} />
        ))}
      </ConversationList>
      {pending && !collapsed && (
        <Pending
          pending={pending}
          shown={Math.min(total, room)}
          more={limit !== undefined && total > limit}
          dismissed={dismissed.length > 0}
        />
      )}
      {limit !== undefined && total > limit && !collapsed && (
        <MoreToggle
          list={listId}
          hidden={total - limit}
          more={more}
          onToggle={() => setMore(!more)}
        />
      )}
      {!collapsed && <DismissedNeeds dismissed={dismissed} handoffs={handoffs} grid={listId} />}
    </>
  );
};

type LocalRowProps = {
  item: Ticket;
  trailing?: ReactNode;
  notice?: ReactNode;
  project?: Project;
} & Pick<PriorityListProps, 'selected' | 'onSelect'>;

export const LocalRow: FC<LocalRowProps> = ({
  item,
  selected,
  onSelect,
  trailing,
  notice,
  project,
}) =>
  isChat(item) ? (
    <ChatItem
      chat={item}
      selected={selected === item.key}
      onSelect={onSelect}
      trailing={trailing}
      notice={notice}
      project={project}
    />
  ) : (
    <TicketItem
      ticket={item}
      selected={selected === item.key}
      onSelect={onSelect}
      trailing={trailing}
      notice={notice}
    />
  );

/**
 * A chat whose chat on another instance waits on the owner opens that one. When that instance
 * doesn't answer, the row says so and opens its own conversation here instead.
 */
const PriorityRow: FC<LocalRowProps> = ({ item, onSelect, ...row }) => {
  const { unanswered, open } = useOpenOnInstance();
  const waiting = item.remoteWaiting;

  return (
    <LocalRow
      {...row}
      item={item}
      onSelect={(key) => {
        if (waiting)
          void open(
            waiting.instance.name,
            () => openRemoteWaiting(waiting),
            () => onSelect(key),
          );
        else onSelect(key);
      }}
      notice={<InstanceUnanswered name={unanswered} />}
    />
  );
};

type MoreToggleProps = { list: string; hidden: number; more: boolean; onToggle: () => void };

const MoreToggle: FC<MoreToggleProps> = ({ list, hidden, more, onToggle }) => (
  <Button
    className="button button-quiet priority-more"
    aria-controls={list}
    aria-expanded={more}
    onPress={onToggle}
    {...{ [VIM.stop]: true }}
  >
    {more ? 'Show fewer' : `Show ${hidden} more`}
  </Button>
);

export const PriorityList: FC<PriorityListProps> = ({
  items,
  remote,
  handoffs,
  dismissed,
  onDismiss,
  selected,
  onSelect,
  onNavigate,
  pending,
  waiting = true,
  working = true,
}) => (
  <>
    {waiting && (
      <Group
        title="Needs you"
        items={withoutLinkedRuns(items.waiting, remote.waiting)}
        remote={remote.waiting}
        handoffs={handoffs}
        dismissed={dismissed}
        onDismiss={onDismiss}
        limit={NEEDS_YOU_SHOWN}
        fold="priorityCollapsed"
        selected={selected}
        onSelect={onSelect}
        onNavigate={onNavigate}
        pending={pending}
      />
    )}
    {working && (
      <Group
        title="Working"
        items={withoutLinkedRuns(items.working, remote.working)}
        remote={remote.working}
        fold="workingCollapsed"
        showProjects
        selected={selected}
        onSelect={onSelect}
      />
    )}
  </>
);
