import type { Dashboard } from '@visor/shared/home/dashboard';
import { viewById } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import { itemNeed } from '@visor/shared/needs-you/listed-needs';
import { NEEDS_YOU_SHOWN } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { sectionItems } from '@visor/shared/sections/section-items';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { List } from 'lucide-react';
import { useRef, useState } from 'react';

import { ArchivedList } from '~/web/archive/ArchivedList';
import { ChatList } from '~/web/chats/ChatList';
import { GlobalChatResults } from '~/web/chats/search/GlobalChatResults';
import { GlobalChatSearch } from '~/web/chats/search/GlobalChatSearch';
import { useGlobalChatSearch } from '~/web/chats/search/useGlobalChatSearch';
import { CronSidebarList } from '~/web/crons/CronSidebarList';
import { GithubSidebarList } from '~/web/github/GithubSidebarList';
import { InstanceSwitcher } from '~/web/instances/InstanceSwitcher';
import { JiraSidebarList } from '~/web/jira/JiraSidebarList';
import { linkedRows } from '~/web/orchestration/fold';
import { usePaneWindow } from '~/web/panes/window/pane-window';
import { PinnedList } from '~/web/pins/PinnedList';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { usePullRefresh } from '~/web/pull-refresh/usePullRefresh';
import { RowOrderContext, useRowOrder } from '~/web/sections/row-order';
import { SidebarSearchSlot } from '~/web/shared/sidebar-search-slot';
import { sidebarItems } from '~/web/tickets/filters';
import { useLinkedItems, useLinkedSplits } from '~/web/tickets/linked-items';
import { useNeeds } from '~/web/tickets/needs-you';
import { PriorityList } from '~/web/tickets/PriorityList';
import { SnoozedList } from '~/web/tickets/SnoozedList';
import { useViews } from '~/web/views/useViews';
import { usePaneJump } from '~/web/vim/usePaneJump';
import { WorkList } from '~/web/work/WorkList';

import { useListsShape, useNeedsShape, useRememberLists, useRememberNeeds } from './sidebar-shape';
import { SidebarListSkeleton } from './SidebarListSkeleton';

const LIST_HEADINGS: Partial<Record<ViewId, string>> = {
  chat: 'Chats',
  work: 'Projects',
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
  const search = useGlobalChatSearch(props.dashboard, props.view);
  const [content, setContent] = useState<HTMLElement | null>(null);

  useRememberLists(props.dashboard && !search.active ? content : null, props.view);

  return (
    <>
      <GlobalChatSearch key={search.scope} search={search} />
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

const LISTED: ReadonlySet<ViewId> = new Set(['chat', 'work', 'bot', 'jira', 'github']);

// oxlint-disable-next-line visor/comments -- focus moving to a pane with no lists would drop these and their scroll
const useListView = (view: ViewId) => {
  const split = usePaneWindow((state) => Boolean(state.split));
  const [listed, setListed] = useState(view);

  if (view !== listed && (!split || LISTED.has(view))) setListed(view);

  return listed;
};

const ScopedLists = (props: SidebarListsProps) => {
  const { shown } = useViews();

  if (!shown(viewById(props.view))) return <ConversationLists {...props} />;

  if (props.view === 'bot') {
    return <CronSidebarList {...props} excluded={props.attentionKeys} />;
  }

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
  const { attentionKeys, handoffs, dismissed, dismiss } = needs;
  const last = useNeedsShape();
  const view = useListView(props.view);
  const settled = Boolean(props.dashboard) && !needs.loading;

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
  const list = useRef<HTMLDivElement>(null);
  const pull = usePullRefresh(list);

  return (
    <div ref={list} className="sidebar-work-list" id={contentId}>
      {pull}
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
            view={view}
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
  dashboard: read,
  view,
  selected,
  onSelect,
  onNavigate,
  remote,
  attentionKeys,
}: SidebarListsProps) => {
  const archivedFold = useSectionFold('archivedCollapsed');
  const rows = useRowOrder(read);
  const { dashboard } = rows;
  const splits = useLinkedSplits(dashboard?.chats ?? []);

  if (!dashboard) return <ListsSkeleton view={view} />;

  const { priority, pins, excluded } = sidebarItems(
    dashboard,
    view,
    [...linkedRows(remote), ...splits.map(({ row }) => row)],
    attentionKeys,
  );

  const workingItems = [...priority.working, ...remote.working];
  const chats = sectionItems(dashboard, 'chats', excluded);

  return (
    <>
      <PriorityList working={workingItems.map(itemNeed)} selected={selected} onSelect={onSelect} />
      <RowOrderContext value={rows.order(pins, excluded)}>
        <PinnedList dashboard={{ ...dashboard, pins }} selected={selected} onSelect={onSelect} />
        {view === 'chat' && (
          <ChatList
            chats={chats}
            hidden={sectionItems(dashboard, 'chats').length - chats.length}
            selected={selected}
            onSelect={onSelect}
          />
        )}
        {view === 'work' && (
          <WorkList
            dashboard={dashboard}
            excluded={excluded}
            splits={splits}
            selected={selected}
            onSelect={onSelect}
            onNavigate={onNavigate}
          />
        )}
      </RowOrderContext>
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
