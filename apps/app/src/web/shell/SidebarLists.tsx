import type { Dashboard } from '@visor/shared/home/dashboard';
import { viewById } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { List } from 'lucide-react';
import { useState } from 'react';

import { ArchivedList } from '~/web/archive/ArchivedList';
import { useAutoArchive } from '~/web/archive/auto-archive';
import { ChatSidebarList } from '~/web/chats/ChatSidebarList';
import { useGlobalChatSearch } from '~/web/chats/search/global-chat-search';
import { GlobalChatResults } from '~/web/chats/search/GlobalChatResults';
import { GlobalChatSearch } from '~/web/chats/search/GlobalChatSearch';
import { CronSidebarList } from '~/web/crons/CronSidebarList';
import { GithubSidebarList } from '~/web/github/GithubSidebarList';
import { InstanceSwitcher } from '~/web/instances/InstanceSwitcher';
import { JiraSidebarList } from '~/web/jira/JiraSidebarList';
import { linkedRows } from '~/web/orchestration/fold';
import { PinnedList } from '~/web/pins/PinnedList';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SidebarSearchSlot } from '~/web/shared/sidebar-search-slot';
import { sidebarItems } from '~/web/tickets/filters';
import { useLinkedItems, useLinkedSplits } from '~/web/tickets/linked-items';
import { usePruneDismissals } from '~/web/tickets/need-dismissals';
import { itemNeed, useNeeds } from '~/web/tickets/needs-you';
import { PriorityList } from '~/web/tickets/PriorityList';
import { TicketsPanel } from '~/web/tickets/SidebarTickets';
import { SnoozedList } from '~/web/tickets/SnoozedList';
import { useViews } from '~/web/views/useViews';
import { usePaneJump } from '~/web/vim/usePaneJump';

import { useListsShape, useNeedsShape, useRememberLists, useRememberNeeds } from './sidebar-shape';
import { SidebarListSkeleton } from './SidebarListSkeleton';

const LIST_HEADINGS: Partial<Record<ViewId, string>> = {
  chat: 'Recent',
  projects: 'Projects',
  conversation: 'Tickets',
};

type SidebarListsProps = {
  dashboard?: Dashboard;
  view: ViewId;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
  remote: ReturnType<typeof useLinkedItems>;
  attentionKeys: ReadonlySet<string>;
  handoffs: NeedsYouItem[];
};

type SidebarWorkListProps = Omit<SidebarListsProps, 'remote' | 'attentionKeys' | 'handoffs'> & {
  contentId: string;
};

const ConversationLists = (props: SidebarListsProps) => {
  const search = useGlobalChatSearch(props.dashboard);
  const [content, setContent] = useState<HTMLElement | null>(null);

  useRememberLists(props.dashboard && !search.active ? content : null, props.view);

  return (
    <>
      <GlobalChatSearch search={search} />
      <div className="sidebar-content" ref={setContent}>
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

  if (props.view === 'jira') {
    return <JiraSidebarList handoffs={props.handoffs} onNavigate={props.onNavigate} />;
  }

  if (props.view === 'github') {
    return <GithubSidebarList handoffs={props.handoffs} onNavigate={props.onNavigate} />;
  }

  return <ConversationLists {...props} />;
};

const SidebarTopRow = ({ slot }: { slot: (element: HTMLElement | null) => void }) => (
  <div className="sidebar-instance" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
    <InstanceSwitcher />
    <div className="sidebar-search-slot" ref={slot} />
  </div>
);

export const SidebarWorkList = ({ contentId, ...props }: SidebarWorkListProps) => {
  const needs = useNeeds();
  const remote = useLinkedItems();
  const { attentionKeys, handoffs, dismissed, stale, dismiss } = needs;
  const last = useNeedsShape();
  const settled = Boolean(props.dashboard) && !needs.loading;

  useAutoArchive();
  usePruneDismissals(stale);
  useRememberNeeds(
    settled
      ? {
          rows: Math.min(needs.all.length, NEEDS_YOU_SHOWN),
          more: needs.all.length > NEEDS_YOU_SHOWN,
          dismissed: dismissed.length > 0,
        }
      : undefined,
  );

  const [searchSlot, setSearchSlot] = useState<HTMLElement | null>(null);

  const dashboard = needs.answered ? props.dashboard : undefined;

  const jump = usePaneJump({ leader: 'leader.go-sidebar', icon: List });

  return (
    <div className="sidebar-work-list" id={contentId}>
      <SidebarTopRow slot={setSearchSlot} />
      <div className="sidebar-priority" {...{ [VIM.pane]: 'sidebar-lists' }} {...jump}>
        <PriorityList
          needs={needs.all}
          dismissed={dismissed}
          onDismiss={dismiss}
          selected={props.selected}
          onSelect={props.onSelect}
          onNavigate={props.onNavigate}
          pending={settled ? undefined : last}
        />
      </div>
      <div className="sidebar-route-content" {...{ [VIM.pane]: 'sidebar-lists' }} {...jump}>
        <SidebarSearchSlot value={searchSlot}>
          <ScopedLists
            {...props}
            dashboard={dashboard}
            remote={remote}
            attentionKeys={attentionKeys}
            handoffs={handoffs}
          />
        </SidebarSearchSlot>
      </div>
    </div>
  );
};

export const ListsSkeleton = ({ view }: { view: ViewId }) => {
  const sections = useListsShape(view);
  const heading = LIST_HEADINGS[view];

  if (!sections) {
    return (
      heading && (
        <SidebarListSkeleton label="Loading your lists" heading={heading} search={false} action />
      )
    );
  }

  return sections.map((section, index) => (
    <SidebarListSkeleton
      // oxlint-disable-next-line react-doctor/no-array-index-as-key -- The remembered order is fixed.
      key={index}
      label={`Loading ${section.heading || 'your lists'}`}
      heading={section.heading}
      action={section.action}
      open={section.open}
      search={false}
      rows={section.rows}
      height={section.height}
    />
  ));
};

const SidebarLists = ({
  dashboard,
  view,
  selected,
  onSelect,
  onNavigate,
  remote,
  attentionKeys,
}: SidebarListsProps) => {
  const archivedFold = useSectionFold('archivedCollapsed');
  const workingFold = useSectionFold('workingCollapsed');
  const splits = useLinkedSplits(dashboard?.chats ?? []);

  if (!dashboard) return <ListsSkeleton view={view} />;

  const { priority, pins, excluded } = sidebarItems(
    dashboard,
    view,
    [...linkedRows(remote), ...splits.map(({ row }) => row)],
    attentionKeys,
  );

  const workingItems = [...priority.working, ...remote.working];

  const shownAbove = workingFold.collapsed
    ? undefined
    : new Set(workingItems.map((item) => item.key));

  return (
    <>
      <PriorityList working={workingItems.map(itemNeed)} selected={selected} onSelect={onSelect} />
      <PinnedList dashboard={{ ...dashboard, pins }} selected={selected} onSelect={onSelect} />
      {(view === 'chat' || view === 'projects') && (
        <ChatSidebarList
          view={view}
          dashboard={dashboard}
          excluded={excluded}
          shownAbove={shownAbove}
          splits={splits}
          selected={selected}
          onSelect={onSelect}
        />
      )}
      {view === 'conversation' && (
        <TicketsPanel
          dashboard={dashboard}
          excluded={excluded}
          onNavigate={onNavigate}
          selected={selected}
          onSelect={onSelect}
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
