import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { boardStatuses, orList } from '@visor/shared/jira/jira-panel';
import { call, errorText } from '@visor/ui/api';
import { IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Info, LoaderCircle, Play, RefreshCw } from 'lucide-react';
import { Button } from 'react-aria-components';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { conversations } from '~/web/data/conversations';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { updateDashboard } from '~/web/data/update-dashboard';
import { JIRA_ASSIGNED_KEY } from '~/web/jira/queries';
import { useDefaultJiraBoard } from '~/web/jira/useJiraBoard';
import { useStartJira } from '~/web/jira/useStartJira';
import { emptyListText } from '~/web/pins/hooks';
import { layout, setFold } from '~/web/preferences/layout';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { WorkspaceRuntimeChoice } from '~/web/runs/WorkspaceRuntimeChoice';
import { SectionToggle } from '~/web/shared/SectionToggle';

import { TicketItem } from './TicketItem';

const ASSIGNED_FRESH_MS = 60_000;

const useSidebarTickets = (dashboard: Dashboard, excluded: ReadonlySet<string>) => {
  const client = useQueryClient();
  const tickets = dashboard.tickets.filter((ticket) => !excluded.has(ticket.key));
  const autoRefresh = Boolean(dashboard.jira.panel);

  const assigned = useQuery({
    queryKey: JIRA_ASSIGNED_KEY,
    queryFn: async ({ signal }) => {
      const list = await call(conversations.jira.assigned.$get(undefined, { init: { signal } }));

      updateDashboard(client, (current) => ({
        ...current,
        jira: { ...current.jira, candidates: list },
      }));

      return list;
    },
    enabled: autoRefresh,
    staleTime: ASSIGNED_FRESH_MS,
    refetchInterval: autoRefresh ? ASSIGNED_FRESH_MS : false,
    refetchOnWindowFocus: autoRefresh,
    retry: false,
  });

  const admitted = new Set(conversationsOf(dashboard).map((item) => item.key));

  const candidates = (dashboard.jira.candidates ?? []).filter(
    (candidate) => !admitted.has(candidate.key),
  );

  const groupedTickets = dashboard.tickets.length - tickets.length;

  const read =
    assigned.isSuccess || (!dashboard.jira.error && dashboard.jira.candidates !== undefined);

  const refresh = async () => {
    const result = await assigned.refetch();

    if (!layout.getState().assignedCollapsed || !result.data?.length) return;

    const current = client.getQueryData<Dashboard>(DASHBOARD_KEY) ?? dashboard;
    const known = new Set(conversationsOf(current).map((item) => item.key));

    if (result.data.some((candidate) => !known.has(candidate.key))) {
      setFold('assignedCollapsed', false);
    }
  };

  return { tickets, assigned, candidates, read, groupedTickets, refresh };
};

type SidebarTickets = ReturnType<typeof useSidebarTickets>;

type TicketHeadingProps = {
  total: number;
  assigned: SidebarTickets['assigned'];
  onRefresh: () => void;
  collapsed: boolean;
  listId: string;
  onToggle: () => void;
};

const TicketHeading = ({
  total,
  assigned,
  onRefresh,
  collapsed,
  listId,
  onToggle,
}: TicketHeadingProps) => (
  <div className="ticket-heading" data-list-heading>
    <SectionToggle
      label="Tickets"
      count={total}
      collapsed={collapsed}
      controls={listId}
      onToggle={onToggle}
    />
    <div className="ticket-heading-actions" data-list-actions>
      <TooltipTrigger>
        <Button
          className="sidebar-toggle ticket-refresh"
          aria-label={
            assigned.isFetching ? 'Refreshing assigned tickets' : 'Refresh assigned tickets'
          }
          aria-busy={assigned.isFetching}
          onPress={onRefresh}
          isDisabled={assigned.isFetching}
        >
          <RefreshCw size={17} className={assigned.isFetching ? 'spin' : undefined} />
        </Button>
        <Tooltip placement="bottom">Refresh assigned tickets</Tooltip>
      </TooltipTrigger>
    </div>
  </div>
);

type JiraCandidatesProps = Pick<SidebarTickets, 'assigned' | 'candidates' | 'read'> & {
  onSelect: (key: string) => void;
  onNavigate?: () => void;
};

const emptyText = (building: string) =>
  building
    ? `No unstarted tickets assigned to you in ${building}. Move one there in Jira, then refresh.`
    : 'No Jira status maps to Building, so no ticket can start. Map one in Settings, Jira.';

const JiraCandidates = ({
  assigned,
  candidates,
  read,
  onSelect,
  onNavigate,
}: JiraCandidatesProps) => {
  const { collapsed, listId, onToggle } = useSectionFold('assignedCollapsed');
  // Intake reads the default board's building lanes, whichever board this device has open.
  const building = orList(boardStatuses(useDefaultJiraBoard(), 'building'));

  return (
    <section className="jira-candidates" aria-label={`Assigned Jira tickets in ${building}`}>
      <h2 className="jira-candidates-heading">
        <SectionToggle
          label="Assigned"
          count={read || candidates.length > 0 ? candidates.length : undefined}
          collapsed={collapsed}
          controls={listId}
          onToggle={onToggle}
        />
      </h2>
      <div id={listId} hidden={collapsed}>
        {assigned.error && (
          <p className="jira-candidate-error" role="alert">
            {errorText(assigned.error)}
          </p>
        )}
        {read && !assigned.error && candidates.length === 0 && (
          <p className="notice jira-candidates-empty" role="status">
            <Info size={15} aria-hidden="true" />
            {emptyText(building)}
          </p>
        )}
        {candidates.map((candidate) => (
          <JiraCandidate
            key={candidate.key}
            candidate={candidate}
            onSelect={onSelect}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </section>
  );
};

type TicketsPanelProps = {
  dashboard: Dashboard;
  excluded: ReadonlySet<string>;
  selected: string;
  onSelect: (key: string) => void;
  onNavigate?: () => void;
};

export const TicketsPanel = ({
  dashboard,
  excluded,
  selected,
  onSelect,
  onNavigate,
}: TicketsPanelProps) => {
  const { tickets, assigned, candidates, read, groupedTickets, refresh } = useSidebarTickets(
    dashboard,
    excluded,
  );

  const { collapsed, listId, onToggle } = useSectionFold('ticketsCollapsed');

  return (
    <>
      <TicketHeading
        total={tickets.length}
        assigned={assigned}
        onRefresh={() => {
          void refresh();
        }}
        collapsed={collapsed}
        listId={listId}
        onToggle={onToggle}
      />
      <div id={listId} className="ticket-section" hidden={collapsed}>
        <ConversationList
          className="ticket-list"
          aria-label="Tickets"
          selected={selected}
          renderEmptyState={() => (
            <p className="sidebar-empty">{emptyListText('tickets', groupedTickets)}</p>
          )}
        >
          {tickets.map((ticket) => (
            <TicketItem
              key={ticket.key}
              ticket={ticket}
              selected={selected === ticket.key}
              onSelect={onSelect}
            />
          ))}
        </ConversationList>
      </div>
      <JiraCandidates
        assigned={assigned}
        candidates={candidates}
        read={read}
        onSelect={onSelect}
        onNavigate={onNavigate}
      />
    </>
  );
};

type JiraCandidateProps = {
  candidate: { key: string; summary: string };
  onSelect: (key: string) => void;
  onNavigate?: () => void;
  isDisabled?: boolean;
};

const JiraCandidate = ({
  candidate,
  onSelect,
  onNavigate,
  isDisabled = false,
}: JiraCandidateProps) => {
  const start = useStartJira(candidate.key, onSelect);

  return (
    <div className="ticket-item jira-candidate" aria-busy={start.pending}>
      <Link
        to="/jira/$key"
        params={{ key: candidate.key }}
        search={(previous) => previous}
        className="jira-candidate-link"
        aria-label={`Open ${candidate.key}: ${candidate.summary}`}
        onClick={onNavigate}
        {...{ [VIM.item]: true }}
      >
        <span className="mono">{candidate.key}</span>
        <span className="ticket-summary">{candidate.summary}</span>
      </Link>
      <WorkspaceRuntimeChoice
        value={start.workspaceRuntime}
        onChange={start.setWorkspaceRuntime}
        isDisabled={isDisabled || start.pending}
        compact
      />
      <IconButton
        className="ticket-start"
        label={`Start ${candidate.key}: ${candidate.summary}`}
        onPress={start.start}
        isDisabled={isDisabled || start.pending}
      >
        {start.pending ? (
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
        ) : (
          <Play size={16} aria-hidden="true" />
        )}
      </IconButton>
    </div>
  );
};
