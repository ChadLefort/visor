import { NEEDS_YOU_SHOWN, type NeedsYouItem } from '@visor/shared/needs-you';
import type { NeedDismissal, NeedDismissalMode } from '@visor/shared/needs-you-dismissals';
import { isChat, type Project, type Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { reflow } from '@visor/ui/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { type FC, type ReactNode, useState } from 'react';

import { ChatItem } from '@/web/chats/ChatItem';
import { useProjectOf } from '@/web/chats/projects/useProjectOf';
import { ConversationList } from '@/web/conversation-list/ConversationList';
import { InstanceUnanswered } from '@/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { type LayoutFold } from '@/web/preferences/layout';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { SectionToggle } from '@/web/shared/SectionToggle';
import type { NeedsShape } from '@/web/shell/sidebar-shape';
import { SkeletonMore, SkeletonRows } from '@/web/shell/SidebarListSkeleton';

import { isRemote, openRemoteWaiting } from './attention';
import { DismissedNeeds } from './DismissedNeeds';
import { LinkedRow } from './LinkedRow';
import type { Need } from './needs-you';
import { NeedsYouRow } from './NeedsYouRow';
import { TicketItem } from './TicketItem';

type PriorityListProps = {
  /** Needs you in its order, or undefined to leave it out. */
  needs?: Need[];
  /** What's working here and on linked instances, or undefined to leave it out. */
  working?: Need[];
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
};

type GroupProps = {
  title: string;
  rows: Need[];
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

const holds = (pending?: NeedsShape) =>
  Boolean(pending && (pending.rows || pending.more || pending.dismissed));

// Only this instance's own conversations can be picked; the rest open where they live.
const isLocal = (row: Need) => row.kind === 'item' && !isRemote(row.item);

type RowProps = { row: Need; project?: Project } & Pick<
  GroupProps,
  'onDismiss' | 'selected' | 'onSelect' | 'onNavigate'
>;

const Row: FC<RowProps> = ({ row, project, onDismiss, selected, onSelect, onNavigate }) => {
  if (row.kind === 'need')
    return <NeedsYouRow item={row.need} onNavigate={onNavigate} onDismiss={onDismiss} />;

  const { item } = row;

  return isRemote(item) ? (
    <LinkedRow item={item} onSelect={onSelect} />
  ) : (
    <PriorityRow item={item} selected={selected} onSelect={onSelect} project={project} />
  );
};

const Group: FC<GroupProps> = ({
  title,
  rows,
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
  const total = rows.length;

  if (!total && !dismissed.length && !holds(pending)) return null;

  const room = more || !limit ? total : limit;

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
        unselectable={rows.filter((row) => !isLocal(row)).map(({ id }) => id)}
      >
        {rows.slice(0, room).map((row) => (
          <Row
            key={row.id}
            row={row}
            project={
              showProjects && row.kind === 'item' && !isRemote(row.item)
                ? projectOf(row.item.repository)
                : undefined
            }
            onDismiss={onDismiss}
            selected={selected}
            onSelect={onSelect}
            onNavigate={onNavigate}
          />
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
          onToggle={() => reflow(document.getElementById(listId), () => setMore(!more))}
        />
      )}
      {!collapsed && (
        <DismissedNeeds
          dismissed={dismissed}
          handoffs={rows.flatMap((row) => (row.kind === 'need' ? [row.need] : []))}
          grid={listId}
        />
      )}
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
  needs,
  working,
  dismissed,
  onDismiss,
  selected,
  onSelect,
  onNavigate,
  pending,
}) => (
  <>
    {needs && (
      <Group
        title="Needs you"
        rows={needs}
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
        rows={working}
        fold="workingCollapsed"
        showProjects
        selected={selected}
        onSelect={onSelect}
      />
    )}
  </>
);
