import type { Dashboard } from '@visor/shared/home/dashboard';
import { displayTime } from '@visor/shared/time/display-time';
import { TICKET_STATUS } from '@visor/ui/feedback/status-presentation';
import { useId, useState } from 'react';
import type { FC } from 'react';

import { useArchivedLookup } from '~/web/archive/archive';
import { chatMenu } from '~/web/chats/chat-menu';
import { ConversationRow } from '~/web/conversation-actions/ConversationRow';
import { ConversationList } from '~/web/conversation-list/ConversationList';
import { ConversationRowContent } from '~/web/conversation-list/ConversationRowContent';
import { RowMarks } from '~/web/conversation-list/RowMarks';
import { useOpenInPane } from '~/web/panes/picker/useOpenInPane';
import { useSidebarSearchState } from '~/web/router/sidebar-search-state';
import { SectionToggle } from '~/web/shared/SectionToggle';
import { SidebarFilters, SidebarSearch } from '~/web/shared/SidebarSearch';
import { SidebarListSkeleton } from '~/web/shell/SidebarListSkeleton';

import { cronRunChats, cronSidebar } from './sidebar-conversations';
import type { CronConversation } from './sidebar-conversations';

type CronRowProps = { item: CronConversation; selected: boolean; onSelect: (key: string) => void };

const CronRow: FC<CronRowProps> = ({ item: { chat, name, run }, selected, onSelect }) => {
  const time = run ? displayTime(run.at) : `Created ${displayTime(chat.createdAt)}`;

  const status = [TICKET_STATUS[chat.status].label, run?.status === 'failed' && 'Run failed']
    .filter(Boolean)
    .join(' · ');

  const label = [name, time, status].join(' · ');
  const openInPane = useOpenInPane();

  return (
    <ConversationRow
      ticket={chat}
      selected={selected}
      onSelect={onSelect}
      textValue={label}
      className="chat-item"
      details
      menu={(actions) => chatMenu(actions, openInPane(chat.key))}
    >
      <ConversationRowContent
        header={
          <>
            <span className="mono">{time}</span>
            <RowMarks
              item={chat}
              status={chat.status === 'waiting' ? 'completed' : chat.status}
              label={status}
            />
          </>
        }
        summary={name}
        title={label}
        detail={status}
      />
    </ConversationRow>
  );
};

type CronConversationGroupProps = {
  title: string;
  items: CronConversation[];
  selected: string;
  onSelect: (key: string) => void;
};

const CronConversationGroup: FC<CronConversationGroupProps> = ({
  title,
  items,
  selected,
  onSelect,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const listId = useId();

  return (
    <>
      <div className="ticket-heading" data-list-heading>
        <SectionToggle
          label={title}
          count={items.length}
          collapsed={collapsed}
          controls={listId}
          onToggle={() => setCollapsed(!collapsed)}
        />
      </div>
      <ConversationList
        id={listId}
        className="ticket-list"
        aria-label={title}
        hidden={collapsed}
        selected={selected}
      >
        {items.map((item) => (
          <CronRow
            key={item.chat.key}
            item={item}
            selected={selected === item.chat.key}
            onSelect={onSelect}
          />
        ))}
      </ConversationList>
    </>
  );
};

type CronGroupsProps = Pick<CronConversationGroupProps, 'selected' | 'onSelect'> & {
  lists: ReturnType<typeof cronSidebar>;
  filtered: boolean;
};

const CronGroups: FC<CronGroupsProps> = ({ lists, filtered, selected, onSelect }) => (
  <>
    {lists.attention.length > 0 && (
      <CronConversationGroup
        title="Needs attention"
        items={lists.attention}
        selected={selected}
        onSelect={onSelect}
      />
    )}
    <CronConversationGroup
      title="Recent runs"
      items={lists.recent}
      selected={selected}
      onSelect={onSelect}
    />
    {lists.matching === 0 && (
      <p className="sidebar-empty" role="status">
        {filtered ? 'No matching cron conversations.' : 'No cron conversations yet.'}
      </p>
    )}
  </>
);

type CronSidebarListProps = {
  dashboard?: Dashboard;
  selected: string;
  onSelect: (key: string) => void;
  excluded: ReadonlySet<string>;
};

export const CronSidebarList: FC<CronSidebarListProps> = ({
  dashboard,
  selected,
  onSelect,
  excluded,
}) => {
  const { query, setQuery, filter, setFilter } = useSidebarSearchState('bot');

  const archived = useArchivedLookup(dashboard, cronRunChats(dashboard));
  const lists = cronSidebar(dashboard, query, filter, excluded, archived);

  return (
    <>
      <SidebarSearch
        label="Search cron conversations"
        placeholder="Search cron conversations…"
        value={query}
        onChange={setQuery}
      >
        <SidebarFilters
          label="Filter cron conversations"
          options={lists.options}
          total={lists.total}
          value={filter}
          onChange={setFilter}
        />
      </SidebarSearch>
      <div className="sidebar-content">
        {!dashboard ? (
          <SidebarListSkeleton
            label="Loading cron conversations"
            heading="Recent runs"
            search={false}
          />
        ) : (
          <CronGroups
            lists={lists}
            filtered={Boolean(query || filter.length)}
            selected={selected}
            onSelect={onSelect}
          />
        )}
      </div>
    </>
  );
};
