import type { Dashboard } from '@visor/shared/dashboard';
import { NEEDS_YOU_SHOWN, type NeedsYouItem } from '@visor/shared/needs-you';
import { viewById, type ViewId } from '@visor/shared/views';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { List } from 'lucide-react';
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
import { linkedRows } from '@/web/orchestration/fold';
import { PinnedList } from '@/web/pins/PinnedList';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { SidebarSearchSlot } from '@/web/shared/sidebar-search-slot';
import { sidebarItems } from '@/web/tickets/filters';
import { useLinkedItems, useLinkedSplits } from '@/web/tickets/linked-items';
import { usePruneDismissals } from '@/web/tickets/need-dismissals';
import { itemNeed, useNeeds } from '@/web/tickets/needs-you';
import { PriorityList } from '@/web/tickets/PriorityList';
import { TicketsPanel } from '@/web/tickets/SidebarTickets';
import { SnoozedList } from '@/web/tickets/SnoozedList';
import { useViews } from '@/web/views/useViews';
import { usePaneJump } from '@/web/vim/usePaneJump';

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

  // The lists as they land and change, for the skeleton the next load shows.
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

  // The lists leave out the chats Needs you takes, so they wait for its first answer, or those
  // chats would show in them and then move up into it.
  const dashboard = needs.answered ? props.dashboard : undefined;

  const jump = usePaneJump({ leader: 'leader.go-sidebar', icon: List });

  return (
    <div className="sidebar-work-list" id={contentId}>
      <SidebarTopRow slot={setSearchSlot} />
      {/* Needs you and the lists below read as one pane, so j and k run through them all. */}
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

// The lists before the dashboard lands, as this view last showed them, each heading where it will
// be. Never seen here, it's the view's own list, if it has one.
export const ListsSkeleton = ({ view }: { view: ViewId }) => {
  const sections = useListsShape(view);
  const heading = LIST_HEADINGS[view];

  if (!sections)
    return (
      heading && (
        <SidebarListSkeleton label="Loading your lists" heading={heading} search={false} action />
      )
    );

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
  const splits = useLinkedSplits(dashboard?.chats ?? []);

  if (!dashboard) return <ListsSkeleton view={view} />;

  const { priority, pins, excluded } = sidebarItems(
    dashboard,
    view,
    [...linkedRows(remote), ...splits.map(({ row }) => row)],
    attentionKeys,
  );

  return (
    <>
      <PriorityList
        working={[...priority.working, ...remote.working].map(itemNeed)}
        selected={selected}
        onSelect={onSelect}
      />
      <PinnedList dashboard={{ ...dashboard, pins }} selected={selected} onSelect={onSelect} />
      {(view === 'chat' || view === 'projects') && (
        <ChatSidebarList
          view={view}
          dashboard={dashboard}
          excluded={excluded}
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
