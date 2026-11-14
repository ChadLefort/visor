import type { Dashboard } from '@visor/shared/dashboard';
import { NEEDS_YOU_SHOWN, type NeedsYouItem } from '@visor/shared/needs-you';
import { viewById, type ViewId } from '@visor/shared/views';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { useState } from 'react';

import { ArchivedList } from '@/web/archive/ArchivedList';
import { useAutoArchive } from '@/web/archive/auto-archive';
import { ChatSidebarList } from '@/web/chats/ChatSidebarList';
import { useGlobalChatSearch } from '@/web/chats/search/global-chat-search';
import { GlobalChatResults } from '@/web/chats/search/GlobalChatResults';
import { GlobalChatSearch } from '@/web/chats/search/GlobalChatSearch';
import { CronSidebarList } from '@/web/crons/CronSidebarList';
import { GithubSidebarList } from '@/web/github/GithubSidebarList';
import { InstanceSwitcher } from '@/web/instances/InstanceSwitcher';
import { JiraSidebarList } from '@/web/jira/JiraSidebarList';
import { PinnedList } from '@/web/pins/PinnedList';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { SidebarSearchSlot } from '@/web/shared/sidebar-search-slot';
import { sidebarItems } from '@/web/tickets/filters';
import { useLinkedItems } from '@/web/tickets/linked-items';
import { usePruneDismissals } from '@/web/tickets/need-dismissals';
import { useNeeds } from '@/web/tickets/needs-you';
import { PriorityList } from '@/web/tickets/PriorityList';
import { TicketsPanel } from '@/web/tickets/SidebarTickets';
import { SnoozedList } from '@/web/tickets/SnoozedList';
import { useViews } from '@/web/views/useViews';

import { SidebarListSkeleton } from './SidebarListSkeleton';

const LIST_HEADINGS: Partial<Record<ViewId, string>> = {
  chat: 'Recent',
  projects: 'Projects',
  conversation: 'Tickets',
  board: 'Tickets',
};

type SidebarListsProps = {
  dashboard?: Dashboard;
  view: ViewId;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
  onCreate: () => void;
  remote: ReturnType<typeof useLinkedItems>;
  attentionKeys: ReadonlySet<string>;
  handoffs: NeedsYouItem[];
};

type SidebarWorkListProps = Omit<SidebarListsProps, 'remote' | 'attentionKeys' | 'handoffs'> & {
  contentId: string;
};

const ConversationLists = (props: SidebarListsProps) => {
  const search = useGlobalChatSearch(props.dashboard);

  return (
    <>
      <GlobalChatSearch search={search} />
      <div className="sidebar-content">
        {search.active ? (
          <GlobalChatResults search={search} selected={props.selected} onSelect={props.onSelect} />
        ) : (
          <SidebarLists {...props} />
        )}
      </div>
    </>
  );
};

const ScopedLists = (props: SidebarListsProps) => {
  const { shown } = useViews();

  if (!shown(viewById(props.view))) return <ConversationLists {...props} />;

  if (props.view === 'bot') return <CronSidebarList {...props} excluded={props.attentionKeys} />;

  if (props.view === 'jira')
    return <JiraSidebarList handoffs={props.handoffs} onNavigate={props.onNavigate} />;

  if (props.view === 'github')
    return <GithubSidebarList handoffs={props.handoffs} onNavigate={props.onNavigate} />;

  return <ConversationLists {...props} />;
};

// One row for the instance and whichever search the view has, so neither moves with the lists.
const SidebarTopRow = ({ slot }: { slot: (element: HTMLElement | null) => void }) => (
  <div className="sidebar-instance" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <InstanceSwitcher />
    <div className="sidebar-search-slot" ref={slot} />
  </div>
);

export const SidebarWorkList = ({ contentId, ...props }: SidebarWorkListProps) => {
  const { priority, remote, attentionKeys, handoffs, dismissed, stale, dismiss } = useNeeds();

  useAutoArchive();
  usePruneDismissals(stale);

  const [searchSlot, setSearchSlot] = useState<HTMLElement | null>(null);

  return (
    <div className="sidebar-work-list" id={contentId}>
      <SidebarTopRow slot={setSearchSlot} />
      {/* Needs you and the lists below read as one pane, so j and k run through them all. */}
      <div className="sidebar-priority" {...{ [VIM.pane]: 'sidebar-lists' }}>
        {props.dashboard ? (
          <PriorityList
            items={priority}
            remote={remote}
            handoffs={handoffs}
            dismissed={dismissed}
            onDismiss={dismiss}
            selected={props.selected}
            onSelect={props.onSelect}
            onNavigate={props.onNavigate}
            working={false}
          />
        ) : (
          <NeedsYouSkeleton />
        )}
      </div>
      <div className="sidebar-route-content" {...{ [VIM.pane]: 'sidebar-lists' }}>
        <SidebarSearchSlot value={searchSlot}>
          <ScopedLists
            {...props}
            remote={remote}
            attentionKeys={attentionKeys}
            handoffs={handoffs}
          />
        </SidebarSearchSlot>
      </div>
    </div>
  );
};

/**
 * Needs you before the dashboard lands: its heading and as many rows as it shows before Show more,
 * so a full list, the usual case, lands without moving what's below. A shorter one can only take
 * its room back once its length is known.
 */
const NeedsYouSkeleton = () => {
  const { collapsed } = useSectionFold('priorityCollapsed');

  return (
    <SidebarListSkeleton
      label="Loading Needs you"
      heading="Needs you"
      search={false}
      rows={collapsed ? 0 : NEEDS_YOU_SHOWN}
      more={!collapsed}
    />
  );
};

// The lists before the dashboard lands: Working with a row, then the view's own list, so each
// heading sits where it will. Pinned, Snoozed and Archived arrive below them.
const ListsSkeleton = ({ heading }: { heading?: string }) => {
  const working = useSectionFold('workingCollapsed');

  return (
    <>
      <SidebarListSkeleton
        label="Loading Working"
        heading="Working"
        search={false}
        rows={working.collapsed ? 0 : 1}
      />
      {heading && (
        <SidebarListSkeleton label="Loading your lists" heading={heading} search={false} action />
      )}
    </>
  );
};

const SidebarLists = ({
  dashboard,
  view,
  selected,
  onSelect,
  onNavigate,
  onCreate,
  remote,
}: SidebarListsProps) => {
  const heading = LIST_HEADINGS[view];
  const archivedFold = useSectionFold('archivedCollapsed');

  if (!dashboard) return <ListsSkeleton heading={heading} />;

  const { priority, pins, excluded } = sidebarItems(dashboard);

  return (
    <>
      <PriorityList
        items={priority}
        remote={remote}
        selected={selected}
        onSelect={onSelect}
        waiting={false}
      />
      <PinnedList dashboard={{ ...dashboard, pins }} selected={selected} onSelect={onSelect} />
      {(view === 'chat' || view === 'projects') && (
        <ChatSidebarList
          view={view}
          dashboard={dashboard}
          excluded={excluded}
          selected={selected}
          onSelect={onSelect}
        />
      )}
      {(view === 'conversation' || view === 'board') && (
        <TicketsPanel
          dashboard={dashboard}
          excluded={excluded}
          onNavigate={onNavigate}
          selected={selected}
          onSelect={onSelect}
          onCreate={onCreate}
        />
      )}
      <SnoozedList items={priority.snoozed} selected={selected} onSelect={onSelect} />
      <ArchivedList
        count={dashboard.archivedCount}
        fold={archivedFold}
        selected={selected}
        onSelect={onSelect}
      />
    </>
  );
};
