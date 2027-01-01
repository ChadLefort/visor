import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { machineOf } from '@visor/shared/link/vm-address';
import { handoffsOf, isEvent, isRemote } from '@visor/shared/needs-you/listed-needs';
import type { Need } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import type {
  DismissedNeed,
  NeedDismissalMode,
} from '@visor/shared/needs-you/needs-you-dismissals';
import { waitingPlace } from '@visor/shared/needs-you/remote-place';
import type { Project } from '@visor/shared/projects/projects';
import { reflow } from '@visor/ui/controls/disclosure-motion';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { ChatItem } from '~/web/chats/ChatItem';
import { useProjectOf } from '~/web/chats/projects/useProjectOf';
import { ConversationList } from '~/web/conversation-list/ConversationList';
import { InstanceUnanswered } from '~/web/instances/InstanceUnanswered';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';
import type { LayoutFold } from '~/web/preferences/layout';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SectionHeading } from '~/web/shared/SectionToggle';
import type { NeedsShape } from '~/web/shell/sidebar-shape';
import { SkeletonMore, SkeletonRows } from '~/web/shell/SidebarListSkeleton';

import { DismissedNeeds } from './DismissedNeeds';
import { LinkedRow } from './LinkedRow';
import { NeedsYouRow } from './NeedsYouRow';
import { TicketItem } from './TicketItem';

type PriorityListProps = {
  needs?: Need[];
  working?: Need[];
  dismissed?: DismissedNeed[];
  onDismiss?: (item: NeedsYouItem, mode: NeedDismissalMode) => void;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
  pending?: NeedsShape;
};

type GroupProps = {
  title: string;
  rows: Need[];
  limit?: number;
  fold: Extract<LayoutFold, 'priorityCollapsed' | 'workingCollapsed'>;
} & Pick<
  PriorityListProps,
  'dismissed' | 'onDismiss' | 'selected' | 'onSelect' | 'onNavigate' | 'pending'
>;

type PendingProps = { pending: NeedsShape; shown: number; more: boolean; dismissed: boolean };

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

const isLocal = (row: Need) => row.kind === 'item' && !isRemote(row.item);

type RowProps = { row: Need; project?: Project } & Pick<
  GroupProps,
  'onDismiss' | 'selected' | 'onSelect' | 'onNavigate'
>;

const Row: FC<RowProps> = ({ row, project, onDismiss, selected, onSelect, onNavigate }) => {
  if (row.kind === 'need') {
    return <NeedsYouRow item={row.need} onNavigate={onNavigate} onDismiss={onDismiss} />;
  }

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
  selected,
  onSelect,
  onNavigate,
  pending,
}) => {
  const section = useSectionFold(fold);
  const { collapsed, listId } = section;
  const projectOf = useProjectOf();
  const [more, setMore] = useState(false);
  const total = rows.length;

  if (!total && !dismissed.length && !holds(pending)) return null;

  const room = more || !limit ? total : limit;

  return (
    <>
      <SectionHeading label={title} count={total} {...section} />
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
              row.kind === 'item' && !isRemote(row.item)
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
        <DismissedNeeds dismissed={dismissed} handoffs={handoffsOf(rows)} grid={listId} />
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
      project={project}
    />
  );

type NextEventsProps = Pick<
  PriorityListProps,
  'onDismiss' | 'selected' | 'onSelect' | 'onNavigate'
> & {
  rows: Need[];
};

const NextEvents: FC<NextEventsProps> = ({ rows, ...row }) =>
  rows.length > 0 && (
    <ConversationList
      className="ticket-list next-events"
      aria-label="Coming up"
      selected={row.selected}
      unselectable={rows.map(({ id }) => id)}
    >
      {rows.map((need) => (
        <Row key={need.id} row={need} {...row} />
      ))}
    </ConversationList>
  );

const PriorityRow: FC<LocalRowProps> = ({ item, onSelect, ...row }) => {
  const { unanswered, open } = useOpenOnInstance();
  const waiting = item.remoteWaiting;

  return (
    <LocalRow
      {...row}
      item={item}
      onSelect={(key) => {
        if (waiting && !machineOf(waiting.instance.url)) onSelect(waiting.chat.key);
        else if (waiting) {
          void open(waitingPlace(waiting), () => onSelect(key));
        } else onSelect(key);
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
      <NextEvents
        rows={needs.filter(isEvent)}
        onDismiss={onDismiss}
        selected={selected}
        onSelect={onSelect}
        onNavigate={onNavigate}
      />
    )}
    {needs && (
      <Group
        title="Needs you"
        rows={needs.filter((row) => !isEvent(row))}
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
        selected={selected}
        onSelect={onSelect}
      />
    )}
  </>
);
